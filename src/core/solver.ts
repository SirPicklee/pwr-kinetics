/**
 * Adaptive TR-BDF2 integrator for stiff ODE systems y' = f(t, y).
 *
 * TR-BDF2 (Bank et al. 1985; Hosea & Shampine 1996) is a one-step, L-stable,
 * second-order method: a trapezoidal stage to t + gamma*h followed by a BDF2
 * stage to t + h. With gamma = 2 - sqrt(2) both stages share the same
 * iteration matrix W = I - d*h*J, so one LU factorisation serves the step.
 *
 * Local error estimate: tau = 2k h [f_n/g - f_g/(g(1-g)) + f_{n+1}/(1-g)],
 * k = (-3g^2 + 4g - 2) / (12(2 - g)), filtered as W^{-1} tau so that stiff,
 * strongly damped components do not force needlessly small steps.
 */

import { luFactor, luSolve } from './linalg.ts';

export interface OdeSystem {
  readonly dim: number;
  rhs(t: number, y: Float64Array, dydt: Float64Array): void;
  /** Row-major dim x dim Jacobian df/dy. */
  jacobian(t: number, y: Float64Array, jac: Float64Array): void;
}

export interface SolverOptions {
  /** Relative tolerance (default 1e-6). */
  rtol?: number;
  /** Absolute tolerance, scalar or per component (default 1e-9). */
  atol?: number | readonly number[];
  /** Initial step [s]; estimated if omitted. */
  h0?: number;
  /** Largest allowed step. */
  hMax?: number;
  /** Maximum number of attempted steps. */
  maxSteps?: number;
  /**
   * Output times. If given, the solution is returned exactly at these times
   * (steps are shortened to land on them); otherwise every accepted step is returned.
   */
  tEval?: readonly number[];
  /**
   * Times where f is discontinuous (e.g. a reactivity step at t = 1 s).
   * Steps land exactly on them and f is re-evaluated on the right side.
   */
  breakpoints?: readonly number[];
  /**
   * Terminal event functions g(t, y). Integration stops at the first time any g
   * goes from > 0 to <= 0; the crossing is located to within eventTol [s] and
   * returned in Solution.event (it is not added to the output points).
   */
  events?: readonly ((t: number, y: Float64Array) => number)[];
  /** Time resolution of event location (default 1e-9 s). */
  eventTol?: number;
}

export interface SolverStats {
  accepted: number;
  rejected: number;
  newtonFailures: number;
  rhsEvals: number;
  jacEvals: number;
  factorizations: number;
}

export interface SolverEvent {
  /** Index of the event function that fired. */
  index: number;
  t: number;
  y: Float64Array;
}

export interface Solution {
  t: number[];
  y: Float64Array[];
  stats: SolverStats;
  /** Present when integration stopped at an event. */
  event?: SolverEvent;
  /** Step size proposed for continuing the integration (pass as h0 to resume). */
  hNext: number;
}

const GAMMA = 2 - Math.SQRT2;
/** Diagonal coefficient of both stages: gamma/2 = (1-gamma)/(2-gamma). */
const D = GAMMA / 2;
const C_Z = 1 / (GAMMA * (2 - GAMMA));
const C_Y = -((1 - GAMMA) ** 2) / (GAMMA * (2 - GAMMA));
const K_ERR = (-3 * GAMMA ** 2 + 4 * GAMMA - 2) / (12 * (2 - GAMMA));
const E1 = 1 / GAMMA;
const E2 = -1 / (GAMMA * (1 - GAMMA));
const E3 = 1 / (1 - GAMMA);

const MAX_NEWTON = 8;
const NEWTON_TOL = 0.01;
const SAFETY = 0.9;
const FAC_MIN = 0.2;
const FAC_MAX = 5;

interface Stop {
  t: number;
  record: boolean;
  breakpoint: boolean;
}

function buildStops(t0: number, tEnd: number, opts: SolverOptions): Stop[] {
  const map = new Map<number, Stop>();
  const add = (t: number, record: boolean, breakpoint: boolean) => {
    const s = map.get(t);
    if (s) {
      s.record ||= record;
      s.breakpoint ||= breakpoint;
    } else {
      map.set(t, { t, record, breakpoint });
    }
  };
  for (const t of opts.tEval ?? []) {
    if (t < t0 || t > tEnd) throw new Error(`tEval value ${t} outside [${t0}, ${tEnd}]`);
    if (t > t0) add(t, true, false);
  }
  for (const t of opts.breakpoints ?? []) {
    if (t > t0 && t < tEnd) add(t, false, true);
  }
  add(tEnd, opts.tEval === undefined, false);
  const sorted = [...map.values()].sort((a, b) => a.t - b.t);
  // Merge stops that differ only by round-off (e.g. tEnd*N/N vs tEnd); keep the later time.
  const merged: Stop[] = [];
  for (const s of sorted) {
    const last = merged.at(-1);
    if (last && s.t - last.t <= 1e-12 * Math.max(1, Math.abs(s.t))) {
      last.t = s.t;
      last.record ||= s.record;
      last.breakpoint ||= s.breakpoint;
    } else {
      merged.push(s);
    }
  }
  return merged;
}

/** Integrate `sys` from t0 to tEnd (tEnd > t0) starting from y0. */
export function solveTRBDF2(
  sys: OdeSystem,
  t0: number,
  y0: ArrayLike<number>,
  tEnd: number,
  opts: SolverOptions = {},
): Solution {
  if (!(tEnd > t0)) throw new Error('solveTRBDF2: tEnd must be greater than t0');
  const n = sys.dim;
  if (y0.length !== n) throw new Error(`solveTRBDF2: y0 has length ${y0.length}, expected ${n}`);

  const rtol = opts.rtol ?? 1e-6;
  const atol = new Float64Array(n);
  if (typeof opts.atol === 'object') {
    if (opts.atol.length !== n) throw new Error('solveTRBDF2: atol length mismatch');
    atol.set(opts.atol);
  } else {
    atol.fill(opts.atol ?? 1e-9);
  }
  const span = tEnd - t0;
  const hMax = Math.min(opts.hMax ?? span, span);
  const maxSteps = opts.maxSteps ?? 1_000_000;

  const stats: SolverStats = {
    accepted: 0,
    rejected: 0,
    newtonFailures: 0,
    rhsEvals: 0,
    jacEvals: 0,
    factorizations: 0,
  };
  const out: Solution = { t: [], y: [], stats, hNext: 0 };

  const stops = buildStops(t0, tEnd, opts);
  const recordAll = opts.tEval === undefined;
  if (recordAll || opts.tEval!.includes(t0)) {
    out.t.push(t0);
    out.y.push(Float64Array.from(y0));
  }

  // Work arrays.
  const y = Float64Array.from(y0);
  const fn = new Float64Array(n);
  const fg = new Float64Array(n);
  const f1 = new Float64Array(n);
  const z = new Float64Array(n);
  const y1 = new Float64Array(n);
  const b = new Float64Array(n);
  const delta = new Float64Array(n);
  const tau = new Float64Array(n);
  const J = new Float64Array(n * n);
  const W = new Float64Array(n * n);
  const piv = new Int32Array(n);

  // Evaluation time for the left end of the current step: nudged to the right
  // of a breakpoint so that a discontinuous f is seen from the correct side.
  const nudge = (t: number) => 4 * Number.EPSILON * Math.max(1, Math.abs(t));
  let t = t0;
  let tLeft = t0;
  sys.rhs(tLeft, y, fn);
  stats.rhsEvals++;

  const wrms = (v: Float64Array, ref1: Float64Array, ref2: Float64Array): number => {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const sc = atol[i] + rtol * Math.max(Math.abs(ref1[i]), Math.abs(ref2[i]));
      const e = v[i] / sc;
      s += e * e;
    }
    return Math.sqrt(s / n);
  };

  let h: number;
  if (opts.h0 !== undefined) {
    h = opts.h0;
  } else {
    const d0 = wrms(y, y, y);
    const d1 = wrms(fn, y, y);
    h = d0 < 1e-5 || d1 < 1e-5 ? 1e-6 : 0.01 * (d0 / d1);
    h = Math.max(h, 1e-12 * Math.max(1, Math.abs(t0)));
  }
  h = Math.min(h, hMax);

  let hStep = 0;
  // Solve x - D*hStep*f(tt, x) = b for x by simplified Newton; fOut = f(tt, x).
  const newton = (tt: number, x: Float64Array, fOut: Float64Array): boolean => {
    let prev = Infinity;
    for (let it = 0; it < MAX_NEWTON; it++) {
      sys.rhs(tt, x, fOut);
      stats.rhsEvals++;
      for (let i = 0; i < n; i++) delta[i] = b[i] + D * hStep * fOut[i] - x[i];
      luSolve(W, n, piv, delta);
      for (let i = 0; i < n; i++) x[i] += delta[i];
      const norm = wrms(delta, x, x);
      if (!Number.isFinite(norm)) return false;
      if (norm <= NEWTON_TOL) {
        sys.rhs(tt, x, fOut);
        stats.rhsEvals++;
        return true;
      }
      if (it > 0 && norm > 0.9 * prev) return false;
      prev = norm;
    }
    return false;
  };

  /**
   * One TR-BDF2 step of length hStep from (t, y) with f(t, y) = fn, evaluating the
   * end-point right-hand side at t1Eval. Fills z, fg, y1, f1 and returns the
   * weighted error norm, or NaN if the Newton iteration failed.
   */
  const trStep = (t1Eval: number): number => {
    sys.jacobian(tLeft, y, J);
    stats.jacEvals++;
    for (let i = 0; i < n * n; i++) W[i] = -D * hStep * J[i];
    for (let i = 0; i < n; i++) W[i * n + i] += 1;
    luFactor(W, n, piv);
    stats.factorizations++;

    // Stage 1: trapezoidal rule to t + gamma*h.
    for (let i = 0; i < n; i++) {
      b[i] = y[i] + D * hStep * fn[i];
      z[i] = y[i] + GAMMA * hStep * fn[i];
    }
    if (!newton(t + GAMMA * hStep, z, fg)) return NaN;

    // Stage 2: BDF2 to t + h.
    for (let i = 0; i < n; i++) {
      b[i] = C_Z * z[i] + C_Y * y[i];
      y1[i] = y[i] + (z[i] - y[i]) / GAMMA;
    }
    if (!newton(t1Eval, y1, f1)) return NaN;

    // Error estimate.
    for (let i = 0; i < n; i++) {
      tau[i] = 2 * K_ERR * hStep * (E1 * fn[i] + E2 * fg[i] + E3 * f1[i]);
    }
    luSolve(W, n, piv, tau);
    return wrms(tau, y, y1);
  };

  const events = opts.events ?? [];
  const gPrev = events.map((g) => g(t0, y));
  const eventTol = opts.eventTol ?? 1e-9;

  /**
   * Called after an accepted step to t1 (state in y1). If an event function went
   * from > 0 to <= 0, locates the crossing by bisection on the step length,
   * stores it in out.event and returns true (integration stops there).
   */
  const locateEvent = (t1: number): boolean => {
    const gNew = events.map((g) => g(t1, y1));
    const crossed = (k: number, gv: number) => gPrev[k] > 0 && gv <= 0;
    if (!gNew.some((gv, k) => crossed(k, gv))) {
      for (let k = 0; k < events.length; k++) gPrev[k] = gNew[k];
      return false;
    }
    let lo = 0;
    let hi = hStep;
    const yHi = Float64Array.from(y1);
    while (hi - lo > eventTol * Math.max(1, Math.abs(t))) {
      const mid = 0.5 * (lo + hi);
      hStep = mid;
      if (Number.isNaN(trStep(t + mid))) break;
      if (events.some((g, k) => crossed(k, g(t + mid, y1)))) {
        hi = mid;
        yHi.set(y1);
      } else {
        lo = mid;
      }
    }
    const tE = t + hi;
    const index = events.findIndex((g, k) => crossed(k, g(tE, yHi)));
    out.event = { index, t: tE, y: yHi };
    out.hNext = h;
    stats.accepted++;
    return true;
  };

  let stopIdx = 0;
  let lastRejected = false;
  while (stopIdx < stops.length) {
    if (stats.accepted + stats.rejected >= maxSteps) {
      throw new Error(`solveTRBDF2: maxSteps (${maxSteps}) exceeded at t = ${t}`);
    }
    const stop = stops[stopIdx];
    hStep = h;
    let hitsStop = false;
    if (t + hStep >= stop.t - 1e-12 * Math.max(1, Math.abs(stop.t))) {
      hStep = stop.t - t;
      hitsStop = true;
    }
    if (hStep < 1e-14 * Math.max(1, Math.abs(t))) {
      throw new Error(`solveTRBDF2: step size underflow at t = ${t}`);
    }

    const t1 = hitsStop ? stop.t : t + hStep;
    const t1Eval = hitsStop && stop.breakpoint ? t1 - nudge(t1) : t1;
    const err = trStep(t1Eval);
    if (Number.isNaN(err)) {
      stats.newtonFailures++;
      stats.rejected++;
      h = hStep / 4;
      lastRejected = true;
      continue;
    }
    const fac = err === 0 ? FAC_MAX : Math.min(FAC_MAX, Math.max(FAC_MIN, SAFETY * err ** (-1 / 3)));

    if (err <= 1) {
      if (events.length > 0 && locateEvent(t1)) return out;
      t = t1;
      y.set(y1);
      stats.accepted++;
      if (hitsStop) {
        stopIdx++;
        if (stop.record) {
          out.t.push(t);
          out.y.push(Float64Array.from(y));
        }
      }
      if (recordAll && !hitsStop) {
        out.t.push(t);
        out.y.push(Float64Array.from(y));
      }
      if (hitsStop && stop.breakpoint) {
        tLeft = t + nudge(t);
        sys.rhs(tLeft, y, fn);
        stats.rhsEvals++;
      } else {
        tLeft = t;
        fn.set(f1);
      }
      // A step shortened only to land on an output time does not shrink h.
      let hNew = hitsStop && hStep < h ? h : hStep * (lastRejected ? Math.min(fac, 1) : fac);
      hNew = Math.min(hNew, hMax);
      h = hNew;
      lastRejected = false;
    } else {
      stats.rejected++;
      h = hStep * Math.min(fac, 0.9);
      lastRejected = true;
    }
  }

  out.hNext = h;
  return out;
}
