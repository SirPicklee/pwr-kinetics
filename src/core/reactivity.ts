/**
 * Prescribed (external) reactivity programmes.
 *
 * Each programme carries its breakpoints, i.e. the times where rho(t) or its
 * slope is discontinuous, so that the solver can land on them exactly.
 * Convention: at a breakpoint t_b the value is the left-hand one; the new
 * value applies for t > t_b.
 */

import type { ReactivityFn } from './kinetics.ts';

export interface ReactivityProgram {
  rho: ReactivityFn;
  breakpoints: number[];
}

/** Constant reactivity rho0 for t > tStep, zero before. */
export function stepReactivity(rho0: number, tStep = 0): ReactivityProgram {
  return {
    rho: (t) => (t > tStep ? rho0 : 0),
    breakpoints: tStep > 0 ? [tStep] : [],
  };
}

/** Linear ramp rho = rate*(t - tStart) for t > tStart, optionally held at rhoMax. */
export function rampReactivity(rate: number, tStart = 0, rhoMax = Infinity): ReactivityProgram {
  const tHold = Number.isFinite(rhoMax) ? tStart + rhoMax / rate : Infinity;
  return {
    rho: (t) => (t <= tStart ? 0 : t <= tHold ? rate * (t - tStart) : rhoMax),
    breakpoints: [tStart, tHold].filter((t) => t > 0 && Number.isFinite(t)),
  };
}

/**
 * Piecewise-linear reactivity through the points (t_k, rho_k), sorted by time.
 * Before the first point the first value holds; after the last, the last value.
 */
export function piecewiseLinearReactivity(points: readonly (readonly [number, number])[]): ReactivityProgram {
  if (points.length === 0) throw new Error('piecewiseLinearReactivity: no points');
  for (let k = 1; k < points.length; k++) {
    if (!(points[k][0] > points[k - 1][0])) throw new Error('piecewiseLinearReactivity: times must increase');
  }
  const ts = points.map((p) => p[0]);
  const rs = points.map((p) => p[1]);
  const last = points.length - 1;
  return {
    rho: (t) => {
      if (t <= ts[0]) return rs[0];
      if (t >= ts[last]) return rs[last];
      let k = 1;
      while (ts[k] < t) k++;
      const w = (t - ts[k - 1]) / (ts[k] - ts[k - 1]);
      return rs[k - 1] + w * (rs[k] - rs[k - 1]);
    },
    breakpoints: ts.filter((t) => t > 0),
  };
}
