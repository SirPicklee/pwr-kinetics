/**
 * Live (interactive) plant simulation for the control room.
 *
 * The simulation advances in controller samples of SAMPLE_TIME seconds. Within a
 * sample the rods move at a constant rate (operator command or automatic
 * controller), the turbine load moves linearly towards its target at the load
 * rate limit, and the reactor protection watches the high-flux and low-flow
 * trips through the solver's event search. A trip (or the SCRAM button) releases
 * the rods after the trip delay; the automatic rod control then stops.
 *
 * A reactor trip also trips the turbine. The steam dump then removes heat to hold
 * T_avg at its no-load value: Q = P_thermal + G (T_avg - T_noload), limited to
 * 0..STEAM_DUMP_CAPACITY (assumed G = 1 %/K, capacity 40 %). Without this the
 * steam generator would keep removing full power and overcool the primary.
 */

import { betaTotal, PCM } from '../core/constants.ts';
import {
  controlPlant,
  TAVG_NO_LOAD,
  designLqr,
  lqrController,
  piController,
  ROD_RATE_MAX,
  SAMPLE_TIME,
  tavgProgram,
  TUNED,
  type ControlPlant,
  type Controller,
  type LqrDesign,
} from '../core/control.ts';
import type { CyclePoint } from '../core/feedback.ts';
import {
  plantLayout,
  plantReactivity,
  plantSteadyStateAt,
  plantSystem,
  thermalPowerFraction,
  type PlantLayout,
} from '../core/plant.ts';
import { CATAWBA_PROTECTION, scramReactivity } from '../core/protection.ts';
import type { ReactivityProgram } from '../core/reactivity.ts';
import { pumpCoastdown } from '../core/scenario.ts';
import { solveTRBDF2 } from '../core/solver.ts';

export type RodMode = 'manual' | 'P' | 'LQR';

/** Steam-dump gain [fraction of P0 per K] and capacity [fraction of P0] (assumed). */
export const STEAM_DUMP_GAIN = 0.01;
export const STEAM_DUMP_CAPACITY = 0.4;

export interface LiveSample {
  t: number;
  fission: number;
  thermal: number;
  load: number;
  Tavg: number;
  Tref: number;
  Tin: number;
  Tf: number;
  flow: number;
  rhoRod: number;
  rhoDoppler: number;
  rhoModerator: number;
  rhoTotal: number;
}

export interface TripState {
  name: string;
  signal: number;
  rodsStart: number;
}

const lqrCache = new Map<CyclePoint, LqrDesign[]>();
function lqrDesigns(cycle: CyclePoint, cp: ControlPlant): LqrDesign[] {
  let d = lqrCache.get(cycle);
  if (!d) {
    d = [0.5, 0.75, 1].map((L) => designLqr(cp, L, TUNED.lqr));
    lqrCache.set(cycle, d);
  }
  return d;
}

export class LiveSim {
  cycle: CyclePoint = 'BOC';
  cp!: ControlPlant;
  layout!: PlantLayout;
  t = 0;
  y!: Float64Array;
  rhoRod = 0;
  load = 1;
  loadTarget = 1;
  /** Load change rate limit [fraction per s]; Infinity = step. */
  loadRate = 0.05 / 60;
  rodMode: RodMode = 'P';
  /** Manual rod command: -1 insert, 0 hold, +1 withdraw (at the rate limit). */
  manualDir = 0;
  trip: TripState | null = null;
  pumpsTrip: number | null = null;
  ejection: { t: number; worth: number } | null = null;
  history: LiveSample[] = [];
  maxHistory = 2400;
  private scram: ReactivityProgram | null = null;
  private controller: Controller | null = null;
  private hNext: number | undefined;
  private carry = 0;

  constructor(cycle: CyclePoint = 'BOC', power = 1) {
    this.reset(cycle, power);
  }

  reset(cycle: CyclePoint, power: number): void {
    this.cycle = cycle;
    this.cp = controlPlant(cycle);
    this.layout = plantLayout(this.cp.plant);
    const p = Math.min(Math.max(power, 0.1), 1);
    const ss = plantSteadyStateAt(this.cp.plant, p, tavgProgram(this.cp, p), this.cp.ref);
    this.t = 0;
    this.y = ss.y;
    this.rhoRod = ss.rhoRod;
    this.load = p;
    this.loadTarget = p;
    this.trip = null;
    this.scram = null;
    this.pumpsTrip = null;
    this.ejection = null;
    this.manualDir = 0;
    this.hNext = undefined;
    this.carry = 0;
    this.history = [];
    this.setRodMode(this.rodMode);
    this.record();
  }

  setRodMode(mode: RodMode): void {
    this.rodMode = mode;
    this.controller =
      mode === 'P'
        ? piController(TUNED.pi.Kp, TUNED.pi.Ki)
        : mode === 'LQR'
          ? lqrController(lqrDesigns(this.cycle, this.cp))
          : null;
    this.controller?.init(this.cp, this.y, this.rhoRod, this.load);
  }

  /** Manual scram (rods released immediately). */
  pressScram(): void {
    if (!this.trip) this.setTrip('manual scram', this.t, 0);
  }

  /** All reactor coolant pumps lose power; the undervoltage trip follows. */
  tripPumps(): void {
    if (this.pumpsTrip !== null) return;
    this.pumpsTrip = this.t;
    if (!this.trip) this.setTrip('reactor coolant pump undervoltage', this.t, CATAWBA_PROTECTION.undervoltageDelay);
  }

  /** Eject a control rod: worth in dollars inserted over 0.1 s. */
  ejectRod(worthDollars: number): void {
    if (this.ejection) return;
    this.ejection = { t: this.t, worth: worthDollars * betaTotal(this.cp.plant.kinetics) };
  }

  private setTrip(name: string, signal: number, delay: number): void {
    this.trip = { name, signal, rodsStart: signal + delay };
    this.scram = scramReactivity(CATAWBA_PROTECTION.rods, this.trip.rodsStart);
  }

  flow(t: number): number {
    return this.pumpsTrip === null ? 1 : pumpCoastdown(5)(t - this.pumpsTrip);
  }

  private ejectionRho(t: number): number {
    const e = this.ejection;
    if (!e || t <= e.t) return 0;
    return e.worth * Math.min(1, (t - e.t) / 0.1);
  }

  private record(): void {
    const p = this.cp.plant;
    const L = this.layout;
    const ext = this.rhoRod + this.ejectionRho(this.t) + (this.scram ? this.scram.rho(this.t) : 0);
    const r = plantReactivity(p, this.cp.ref, this.y, ext);
    this.history.push({
      t: this.t,
      fission: this.y[0],
      thermal: thermalPowerFraction(p, this.y),
      load: this.load,
      Tavg: this.y[L.Tm],
      Tref: tavgProgram(this.cp, this.load),
      Tin: this.y[L.Tin],
      Tf: this.y[L.Tf],
      flow: this.flow(this.t),
      rhoRod: (this.rhoRod + (this.scram ? this.scram.rho(this.t) : 0) + this.ejectionRho(this.t)) / PCM,
      rhoDoppler: r.doppler / PCM,
      rhoModerator: r.moderator / PCM,
      rhoTotal: r.total / PCM,
    });
    if (this.history.length > this.maxHistory) this.history.splice(0, this.history.length - this.maxHistory);
  }

  /** Advance one controller sample. */
  step(): void {
    const Ts = SAMPLE_TIME;
    const tk = this.t;
    const tEnd = tk + Ts;
    let L0 = this.load;
    let L1: number;
    if (this.trip) {
      // Turbine tripped: steam dump holds the no-load temperature (sampled, constant over the sample).
      const q = thermalPowerFraction(this.cp.plant, this.y) + STEAM_DUMP_GAIN * (this.y[this.layout.Tm] - TAVG_NO_LOAD);
      L0 = L1 = Math.min(Math.max(q, 0), STEAM_DUMP_CAPACITY);
      this.loadTarget = 0;
    } else {
      const dL = this.loadTarget - L0;
      const maxDL = this.loadRate * Ts;
      L1 = Math.abs(dL) <= maxDL ? this.loadTarget : L0 + Math.sign(dL) * maxDL;
    }
    const L0c = L0;
    const L1c = L1;
    const loadAt = (t: number) => L0c + ((L1c - L0c) * (t - tk)) / Ts;

    let u = 0;
    if (!this.trip) {
      if (this.rodMode === 'manual') u = this.manualDir * ROD_RATE_MAX;
      else u = this.controller!.update(tk, this.y, this.rhoRod, L0);
    }

    let t = tk;
    let rho0 = this.rhoRod;
    let uNow = u;
    for (let guard = 0; guard < 10 && t < tEnd - 1e-12; guard++) {
      const tStart = t;
      const rhoStart = rho0;
      const uk = uNow;
      const scram = this.scram;
      const rhoExt = (tt: number) =>
        rhoStart + uk * (tt - tStart) + this.ejectionRho(tt) + (scram ? scram.rho(tt) : 0);
      const sys = plantSystem(this.cp.plant, { rhoExt, flowFraction: (tt) => this.flow(tt), loadDemand: loadAt }, this.cp.ref);
      const P = CATAWBA_PROTECTION;
      const events = this.trip
        ? []
        : [(_t: number, y: Float64Array) => P.highFluxHigh.setpoint - y[0], (tt: number) => this.flow(tt) - P.lowFlow.setpoint];
      const bps = [
        ...(this.ejection ? [this.ejection.t, this.ejection.t + 0.1] : []),
        ...(scram ? scram.breakpoints : []),
      ].filter((b) => b > tStart && b < tEnd);
      const sol = solveTRBDF2(sys, tStart, this.y, tEnd, {
        rtol: 1e-7,
        atol: 1e-10,
        tEval: [tEnd],
        breakpoints: bps,
        events,
        h0: this.hNext,
      });
      this.hNext = sol.hNext;
      if (sol.event) {
        const te = sol.event.t;
        this.y = sol.event.y;
        rho0 = rhoStart + uk * (te - tStart);
        t = te;
        const which = sol.event.index === 0 ? P.highFluxHigh : P.lowFlow;
        this.setTrip(sol.event.index === 0 ? 'high neutron flux' : 'low reactor coolant flow', te, which.delay);
        uNow = 0; // automatic rod control stops at the trip
        continue;
      }
      this.y = sol.y[0];
      rho0 = rhoStart + uk * (tEnd - tStart);
      t = tEnd;
    }
    this.t = tEnd;
    this.rhoRod = rho0;
    this.load = L1;
    this.record();
  }

  /** Advance by a span of simulated time (whole samples; the remainder is carried). */
  advance(seconds: number): void {
    this.carry += seconds;
    while (this.carry >= SAMPLE_TIME) {
      this.carry -= SAMPLE_TIME;
      this.step();
    }
  }

  /** Reactor period [s] from the last two samples (Infinity when steady). */
  period(): number {
    const h = this.history;
    if (h.length < 2) return Infinity;
    const a = h[h.length - 2];
    const b = h[h.length - 1];
    const w = Math.log(b.fission / a.fission) / (b.t - a.t);
    return Math.abs(w) < 1e-5 ? Infinity : 1 / w;
  }
}
