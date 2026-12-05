/**
 * Transient scenarios with reactor protection.
 *
 * A scenario prescribes an external reactivity programme (e.g. a rod ejection),
 * an optional coolant-flow history, trip functions and an optional trip at a
 * fixed time (manual scram, pump undervoltage). The runner integrates the plant
 * model, stops at the first trip signal (located by the solver's event search),
 * schedules the rod insertion after the trip delay and continues.
 */

import { betaTotal, KEEPIN_U235_THERMAL, scaleBeta } from './constants.ts';
import { WAY_WIGNER_FIT } from './decayHeat.ts';
import { feedbackPreset, type CyclePoint } from './feedback.ts';
import {
  plantLayout,
  plantReactivity,
  plantSteadyState,
  plantSystem,
  thermalPowerFraction,
  type PlantParams,
  type ReactivityBreakdown,
} from './plant.ts';
import { CATAWBA_PROTECTION, scramReactivity, type RodParams, type TripSetting } from './protection.ts';
import { rampReactivity, type ReactivityProgram } from './reactivity.ts';
import { solveTRBDF2 } from './solver.ts';
import { catawba2Thermal, steadyTemperatures } from './thermal.ts';

/** Catawba effective delayed-neutron fraction (UFSAR Table 15-25). */
export const CATAWBA_BETA_EFF: Record<CyclePoint, number> = { BOC: 0.0056, EOC: 0.0047 };

export type TripKind = 'highFlux' | 'lowFlow';

export interface TripFunction {
  name: string;
  kind: TripKind;
  setting: TripSetting;
}

export interface ScenarioSpec {
  id: string;
  title: string;
  cycle: CyclePoint;
  /** Initial power (fraction of nominal); use a tiny value (e.g. 1e-9) for hot zero power. */
  initialPower: number;
  tEnd: number;
  /** Output interval [s]. */
  dt: number;
  /** Extra output times (e.g. to resolve a fast burst). */
  extraTimes?: number[];
  /** External reactivity programme before any trip (e.g. rod ejection). */
  rhoExt?: ReactivityProgram;
  /** Coolant flow fraction vs time. */
  flowFraction?: (t: number) => number;
  /** Trip signals monitored by the protection system. */
  trips: TripFunction[];
  /** Trip at a known time (manual scram, pump undervoltage): signal time and delay. */
  timedTrip?: { name: string; t: number; delay: number };
  rods?: RodParams;
  decayHeat?: boolean;
}

export interface TripRecord {
  name: string;
  /** Time the trip condition was reached. */
  signal: number;
  /** Time the rods start moving. */
  rodsStart: number;
}

export interface ScenarioResult {
  spec: ScenarioSpec;
  plant: PlantParams;
  t: number[];
  /** Fission power n and thermal power P (fractions of nominal). */
  fission: number[];
  thermal: number[];
  Tf: number[];
  Tc: number[];
  Tm: number[];
  flow: number[];
  reactivity: ReactivityBreakdown[];
  trip?: TripRecord;
  stats: { steps: number; rejected: number; ms: number };
}

export function scenarioPlant(cycle: CyclePoint, decayHeat = true): PlantParams {
  const { params: thermal } = catawba2Thermal();
  const T100 = steadyTemperatures(thermal, 1);
  return {
    kinetics: scaleBeta(KEEPIN_U235_THERMAL, CATAWBA_BETA_EFF[cycle]),
    thermal,
    feedback: feedbackPreset(cycle, T100.Tf),
    decayHeat: decayHeat ? WAY_WIGNER_FIT : undefined,
  };
}

export function runScenario(spec: ScenarioSpec, opts: { rtol?: number; atol?: number } = {}): ScenarioResult {
  const t0 = performance.now();
  const plant = scenarioPlant(spec.cycle, spec.decayHeat ?? true);
  const L = plantLayout(plant);
  const { y: y0, ref } = plantSteadyState(plant, spec.initialPower);
  const rods = spec.rods ?? CATAWBA_PROTECTION.rods;
  const base: ReactivityProgram = spec.rhoExt ?? { rho: () => 0, breakpoints: [] };
  const flow = spec.flowFraction ?? (() => 1);

  let scram: ReactivityProgram | undefined;
  let trip: TripRecord | undefined;
  if (spec.timedTrip) {
    const tt = spec.timedTrip;
    trip = { name: tt.name, signal: tt.t, rodsStart: tt.t + tt.delay };
    scram = scramReactivity(rods, trip.rodsStart);
  }
  const rhoExt = (t: number) => base.rho(t) + (scram ? scram.rho(t) : 0);

  const grid = new Set<number>();
  for (let k = 1; k * spec.dt <= spec.tEnd + 1e-12; k++) grid.add(Math.min(k * spec.dt, spec.tEnd));
  for (const t of spec.extraTimes ?? []) if (t > 0 && t <= spec.tEnd) grid.add(t);
  const outTimes = [...grid].sort((a, b) => a - b);

  const res: ScenarioResult = {
    spec,
    plant,
    t: [],
    fission: [],
    thermal: [],
    Tf: [],
    Tc: [],
    Tm: [],
    flow: [],
    reactivity: [],
    stats: { steps: 0, rejected: 0, ms: 0 },
  };
  const push = (t: number, y: ArrayLike<number>) => {
    res.t.push(t);
    res.fission.push(y[0]);
    res.thermal.push(thermalPowerFraction(plant, y));
    res.Tf.push(y[L.Tf]);
    res.Tc.push(y[L.Tc]);
    res.Tm.push(y[L.Tm]);
    res.flow.push(flow(t));
    res.reactivity.push(plantReactivity(plant, ref, y, rhoExt(t)));
  };
  push(0, y0);

  const tripEvent = (tf: TripFunction) => (t: number, y: Float64Array) =>
    tf.kind === 'highFlux' ? tf.setting.setpoint - y[0] : flow(t) - tf.setting.setpoint;

  let t = 0;
  let y = y0;
  for (;;) {
    const active = trip ? [] : spec.trips;
    const tEval = outTimes.filter((x) => x > t);
    if (tEval.length === 0) break;
    const breakpoints = [...base.breakpoints, ...(scram?.breakpoints ?? [])].filter((b) => b > t);
    const sys = plantSystem(plant, { rhoExt, flowFraction: flow }, ref);
    const sol = solveTRBDF2(sys, t, y, spec.tEnd, {
      rtol: opts.rtol ?? 1e-7,
      atol: opts.atol ?? 1e-12,
      tEval,
      breakpoints,
      events: active.map(tripEvent),
    });
    res.stats.steps += sol.stats.accepted;
    res.stats.rejected += sol.stats.rejected;
    sol.t.forEach((tt, k) => push(tt, sol.y[k]));
    if (!sol.event) break;
    const tf = active[sol.event.index];
    trip = { name: tf.name, signal: sol.event.t, rodsStart: sol.event.t + tf.setting.delay };
    scram = scramReactivity(rods, trip.rodsStart);
    t = sol.event.t;
    y = sol.event.y;
  }
  res.trip = trip;
  res.stats.ms = performance.now() - t0;
  return res;
}

/** Pump coastdown w(t) = 1 / (1 + t/tau) (tau assumed; see README). */
export function pumpCoastdown(tau: number): (t: number) => number {
  return (t) => (t <= 0 ? 1 : 1 / (1 + t / tau));
}

/** Rod ejection: reactivity worth in dollars inserted linearly over ejectionTime (assumed 0.1 s). */
export function rodEjection(worthDollars: number, cycle: CyclePoint, ejectionTime = 0.1): ReactivityProgram {
  const worth = worthDollars * CATAWBA_BETA_EFF[cycle];
  return rampReactivity(worth / ejectionTime, 0, worth);
}

const P = CATAWBA_PROTECTION;
const fluxTrips = (zeroPower: boolean): TripFunction[] => [
  { name: 'high neutron flux (high setting)', kind: 'highFlux', setting: P.highFluxHigh },
  ...(zeroPower ? [{ name: 'high neutron flux (low setting)', kind: 'highFlux' as const, setting: P.highFluxLow }] : []),
];

/**
 * Standard scenario set. Rod ejection worths, beta_eff and initial power from
 * Catawba UFSAR Table 15-25; trip delays from Table 15-7.
 */
export function standardScenarios(): ScenarioSpec[] {
  const ejection = (cycle: CyclePoint, hfp: boolean, worth: number): ScenarioSpec => ({
    id: `ejection-${cycle.toLowerCase()}-${hfp ? 'hfp' : 'hzp'}`,
    title: `Rod ejection, ${cycle} ${hfp ? 'full power (102 %)' : 'zero power'}, $${worth}`,
    cycle,
    initialPower: hfp ? 1.02 : 1e-9,
    tEnd: 30,
    dt: 0.05,
    extraTimes: Array.from({ length: 1000 }, (_, k) => (k + 1) * 1e-3),
    rhoExt: rodEjection(worth, cycle),
    trips: fluxTrips(!hfp),
  });
  return [
    ejection('BOC', true, 0.19),
    ejection('BOC', false, 1.32),
    ejection('EOC', true, 0.26),
    ejection('EOC', false, 1.45),
    {
      id: 'scram-boc',
      title: 'Manual scram from full power, BOC',
      cycle: 'BOC',
      initialPower: 1,
      tEnd: 600,
      dt: 0.1,
      trips: [],
      timedTrip: { name: 'manual', t: 1, delay: 0 },
    },
    {
      id: 'loss-of-flow-boc',
      title: 'Complete loss of forced flow (4 pumps), BOC',
      cycle: 'BOC',
      initialPower: 1,
      tEnd: 30,
      dt: 0.02,
      flowFraction: pumpCoastdown(5),
      trips: [{ name: 'low reactor coolant flow', kind: 'lowFlow', setting: P.lowFlow }, ...fluxTrips(false)],
      timedTrip: { name: 'reactor coolant pump undervoltage', t: 0, delay: P.undervoltageDelay },
    },
  ];
}

/** Ejected-worth reactivity of a scenario in absolute units (for reporting). */
export function dollarsOf(rho: number, plant: PlantParams): number {
  return rho / betaTotal(plant.kinetics);
}
