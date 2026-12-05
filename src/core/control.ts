/**
 * Control-rod controllers for average-temperature control and load following.
 *
 * Plant: point kinetics + lumped core thermal model + decay heat + one primary-loop
 * node with an ideal steam generator that removes the turbine load demand L(t).
 * The rods move the reactivity at a rate u (the controller output), limited to
 * |u| <= ROD_RATE_MAX. Both controllers are sampled with period Ts (zero-order hold).
 *
 * Set point: T_ref(L) = T_noload + (T_fullload - T_noload) * L (Westinghouse-type
 * programme; T_ref is derived from the turbine load, the error is T_avg - T_ref).
 *
 * Assumed values (not from the plant documents): no-load T_avg 557 degF,
 * rod rate limit 6 pcm/s (72 steps/min at ~5 pcm/step), no boron control.
 */

import { PCM } from './constants.ts';
import type { CyclePoint } from './feedback.ts';
import {
  c2d,
  dare,
  dareResidual,
  dlqrGain,
  get,
  mul,
  set,
  spectralRadius,
  add,
  zeros,
} from './matrix.ts';
import {
  plantLayout,
  plantSteadyState,
  plantSteadyStateAt,
  plantSystem,
  thermalPowerFraction,
  type PlantParams,
} from './plant.ts';
import { piecewiseLinearReactivity, type ReactivityProgram } from './reactivity.ts';
import { scenarioPlant } from './scenario.ts';
import { solveTRBDF2 } from './solver.ts';
import { catawba2LoopCapacity, type Temperatures } from './thermal.ts';

export const TAVG_NO_LOAD = ((557 - 32) * 5) / 9 + 273.15; // K (assumed)
export const ROD_RATE_MAX = 6 * PCM; // per second (assumed)
export const SAMPLE_TIME = 0.5; // s

/**
 * Gains from scripts/tune-controllers.ts: grid search minimising
 * J = integral (e/1 K)^2 + (u/u_max)^2 dt for a 10 % step load decrease (BOC).
 * The PI optimum has Ki = 0: the rod drive already integrates the rate u, so a
 * proportional rate law acts as integral control on rod position.
 */
export const TUNED = {
  pi: { Kp: 7.0795e-5, Ki: 0 },
  lqr: { e0: 1, z0: 5623, u0: ROD_RATE_MAX } as LqrWeights,
};

export interface ControlPlant {
  plant: PlantParams;
  /** Feedback reference temperatures (full-power state). */
  ref: Temperatures;
  /** Full-power T_avg of the model. */
  tavgFull: number;
}

export function controlPlant(cycle: CyclePoint): ControlPlant {
  const base = scenarioPlant(cycle, true);
  const plant: PlantParams = { ...base, loop: { C: catawba2LoopCapacity(base.thermal) } };
  const { ref } = plantSteadyState(plant, 1);
  return { plant, ref, tavgFull: ref.Tm };
}

export function tavgProgram(cp: ControlPlant, load: number): number {
  const L = Math.min(Math.max(load, 0), 1);
  return TAVG_NO_LOAD + (cp.tavgFull - TAVG_NO_LOAD) * L;
}

/** Turbine load programme L(t) through (t, L) points, linear in between. */
export function loadProfile(points: [number, number][]): ReactivityProgram {
  return piecewiseLinearReactivity(points);
}

export interface Controller {
  name: string;
  /** Called once with the initial state. */
  init(cp: ControlPlant, y: Float64Array, rhoRod: number, load: number): void;
  /** Rod reactivity rate for the next sample interval. */
  update(t: number, y: Float64Array, rhoRod: number, load: number): number;
}

const clampRate = (u: number) => Math.max(-ROD_RATE_MAX, Math.min(ROD_RATE_MAX, u));

/** PI controller on e = T_avg - T_ref with conditional-integration anti-windup. */
export function piController(Kp: number, Ki: number, Ts = SAMPLE_TIME): Controller {
  let cp: ControlPlant;
  let integ = 0;
  return {
    name: 'PI',
    init(c) {
      cp = c;
      integ = 0;
    },
    update(_t, y, _rho, load) {
      const e = y[plantLayout(cp.plant).Tm] - tavgProgram(cp, load);
      const raw = -(Kp * e + Ki * (integ + e * Ts));
      const u = clampRate(raw);
      // Integrate only when not saturated, or when the error drives out of saturation.
      if (u === raw || Math.sign(e) !== Math.sign(integ)) integ += e * Ts;
      return u;
    },
  };
}

export interface LqrWeights {
  /** Temperature-error scale e0 [K]. */
  e0: number;
  /** Integrated-error scale z0 [K s]. */
  z0: number;
  /** Rod-rate scale u0 [1/s]. */
  u0: number;
}

export interface LqrDesign {
  load: number;
  /** Gain on the augmented state [plant states..., rhoRod, z] (physical units). */
  K: Float64Array;
  iterations: number;
  residual: number;
  openLoopRadius: number;
  closedLoopRadius: number;
}

/**
 * Discrete LQR design at turbine load L. Augmented state x = [plant states, rho_rod, z],
 * z' = T_avg - T_ref, rho_rod' = u. Cost sum Ts[(e/e0)^2 + (z/z0)^2 + (u/u0)^2]
 * (plus a 1e-12 regularisation on every scaled state). States are scaled before
 * solving the Riccati equation.
 */
export function designLqr(cp: ControlPlant, load: number, w: LqrWeights, Ts = SAMPLE_TIME): LqrDesign {
  const p = cp.plant;
  const L = plantLayout(p);
  const { y: xs, rhoRod } = plantSteadyStateAt(p, load, tavgProgram(cp, load), cp.ref);
  const sys = plantSystem(p, { rhoExt: () => rhoRod, loadDemand: () => load }, cp.ref);
  const n = sys.dim;
  const N = n + 2;
  const Jp = new Float64Array(n * n);
  sys.jacobian(0, xs, Jp);

  // Scaling: x = S xt.
  const S = new Float64Array(N);
  for (let i = 0; i < n; i++) S[i] = Math.max(Math.abs(xs[i]), 1e-3);
  for (const i of [L.Tf, L.Tc, L.Tm, L.Tin]) S[i] = 1;
  S[n] = 1e-4; // rho_rod: 10 pcm
  S[n + 1] = w.z0;
  const su = w.u0;

  const A = zeros(N, N);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) set(A, i, j, (Jp[i * n + j] * S[j]) / S[i]);
  set(A, 0, n, ((xs[0] / p.kinetics.genTime) * S[n]) / S[0]); // dn'/d rho_rod
  set(A, n + 1, L.Tm, S[L.Tm] / S[n + 1]); // z' = T_m - T_ref
  const B = zeros(N, 1);
  set(B, n, 0, su / S[n]);

  const { Ad, Bd } = c2d(A, B, Ts);
  const Q = zeros(N, N);
  for (let i = 0; i < N; i++) set(Q, i, i, 1e-12);
  set(Q, L.Tm, L.Tm, (Ts * (S[L.Tm] / w.e0) ** 2) + 1e-12);
  set(Q, n + 1, n + 1, Ts + 1e-12); // (z/z0)^2 with z scaled by z0
  const R = zeros(1, 1);
  set(R, 0, 0, Ts);

  const { P, iterations } = dare(Ad, Bd, Q, R);
  const Kt = dlqrGain(Ad, Bd, P, R);
  const Acl = add(Ad, mul(Bd, Kt), -1);
  const K = new Float64Array(N);
  for (let j = 0; j < N; j++) K[j] = (get(Kt, 0, j) * su) / S[j];
  return {
    load,
    K,
    iterations,
    residual: dareResidual(Ad, Bd, Q, R, P),
    openLoopRadius: spectralRadius(Ad),
    closedLoopRadius: spectralRadius(Acl),
  };
}

/** Gain-scheduled LQR (nearest design load), deviations from the exact steady state at the current load. */
export function lqrController(designs: LqrDesign[], Ts = SAMPLE_TIME): Controller {
  let cp: ControlPlant;
  let z = 0;
  return {
    name: 'LQR',
    init(c) {
      cp = c;
      z = 0;
    },
    update(_t, y, rhoRod, load) {
      const p = cp.plant;
      const L = plantLayout(p);
      const d = designs.reduce((best, x) => (Math.abs(x.load - load) < Math.abs(best.load - load) ? x : best));
      const Tref = tavgProgram(cp, load);
      const ss = plantSteadyStateAt(p, load, Tref, cp.ref);
      const n = L.dim;
      let v = 0;
      for (let i = 0; i < n; i++) v += d.K[i] * (y[i] - ss.y[i]);
      v += d.K[n] * (rhoRod - ss.rhoRod) + d.K[n + 1] * z;
      const raw = -v;
      const u = clampRate(raw);
      const e = y[L.Tm] - Tref;
      if (u === raw || Math.sign(e) !== Math.sign(z)) z += e * Ts;
      return u;
    },
  };
}

export interface ControlledSpec {
  id: string;
  title: string;
  tEnd: number;
  load: ReactivityProgram;
  /** Output interval [s] (multiple of the sample time). */
  dtOut: number;
}

export interface ControlledResult {
  spec: ControlledSpec;
  controller: string;
  t: number[];
  load: number[];
  thermal: number[];
  fission: number[];
  Tavg: number[];
  Tref: number[];
  Tin: number[];
  Tf: number[];
  rhoRod: number[];
  u: number[];
  metrics: {
    maxAbsError: number;
    finalError: number;
    /** Integral of (e/1 K)^2 + (u/u_max)^2 [s]. */
    cost: number;
    /** Total rod reactivity travel integral |u| dt [pcm]. */
    rodTravel: number;
    /** Largest thermal power minus load demand. */
    maxPowerMismatch: number;
    steps: number;
    ms: number;
  };
}

/** Closed-loop simulation with a sampled controller (null = rods fixed). */
export function runControlled(cp: ControlPlant, spec: ControlledSpec, controller: Controller | null): ControlledResult {
  const t0 = performance.now();
  const p = cp.plant;
  const L = plantLayout(p);
  const Ts = SAMPLE_TIME;
  const load0 = spec.load.rho(0);
  const init = plantSteadyStateAt(p, load0, tavgProgram(cp, load0), cp.ref);
  let y = init.y;
  let rho = init.rhoRod;
  controller?.init(cp, y, rho, load0);

  const res: ControlledResult = {
    spec,
    controller: controller?.name ?? 'none',
    t: [],
    load: [],
    thermal: [],
    fission: [],
    Tavg: [],
    Tref: [],
    Tin: [],
    Tf: [],
    rhoRod: [],
    u: [],
    metrics: { maxAbsError: 0, finalError: 0, cost: 0, rodTravel: 0, maxPowerMismatch: 0, steps: 0, ms: 0 },
  };
  const record = (t: number, yy: ArrayLike<number>, r: number, u: number) => {
    const ld = spec.load.rho(t);
    res.t.push(t);
    res.load.push(ld);
    res.thermal.push(thermalPowerFraction(p, yy));
    res.fission.push(yy[0]);
    res.Tavg.push(yy[L.Tm]);
    res.Tref.push(tavgProgram(cp, ld));
    res.Tin.push(yy[L.Tin]);
    res.Tf.push(yy[L.Tf]);
    res.rhoRod.push(r);
    res.u.push(u);
  };

  let h0: number | undefined;
  const nSamples = Math.round(spec.tEnd / Ts);
  const every = Math.max(1, Math.round(spec.dtOut / Ts));
  let u = 0;
  for (let k = 0; k < nSamples; k++) {
    const tk = k * Ts;
    const ld = spec.load.rho(tk);
    u = controller ? controller.update(tk, y, rho, ld) : 0;
    if (k % every === 0) record(tk, y, rho, u);
    const e = y[L.Tm] - tavgProgram(cp, ld);
    res.metrics.cost += Ts * (e * e + (u / ROD_RATE_MAX) ** 2);
    res.metrics.rodTravel += (Math.abs(u) * Ts) / PCM;
    res.metrics.maxAbsError = Math.max(res.metrics.maxAbsError, Math.abs(e));
    res.metrics.maxPowerMismatch = Math.max(res.metrics.maxPowerMismatch, Math.abs(thermalPowerFraction(p, y) - ld));

    const rhoK = rho;
    const uk = u;
    const sys = plantSystem(p, { rhoExt: (t) => rhoK + uk * (t - tk), loadDemand: spec.load.rho }, cp.ref);
    const sol = solveTRBDF2(sys, tk, y, tk + Ts, {
      rtol: 1e-7,
      atol: 1e-10,
      tEval: [tk + Ts],
      breakpoints: spec.load.breakpoints,
      h0,
    });
    h0 = sol.hNext;
    res.metrics.steps += sol.stats.accepted;
    y = sol.y[0];
    rho = rhoK + uk * Ts;
  }
  const tEnd = nSamples * Ts;
  record(tEnd, y, rho, u);
  res.metrics.finalError = y[L.Tm] - tavgProgram(cp, spec.load.rho(tEnd));
  res.metrics.ms = performance.now() - t0;
  return res;
}
