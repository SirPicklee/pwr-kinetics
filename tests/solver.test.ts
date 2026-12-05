import { describe, expect, it } from 'vitest';
import { solveTRBDF2, type OdeSystem } from '../src/core/solver.ts';

/** Scalar system helper. */
function scalar(f: (t: number, y: number) => number, dfdy: (t: number, y: number) => number): OdeSystem {
  return {
    dim: 1,
    rhs: (t, y, dy) => {
      dy[0] = f(t, y[0]);
    },
    jacobian: (t, y, J) => {
      J[0] = dfdy(t, y[0]);
    },
  };
}

describe('TR-BDF2 integrator', () => {
  it('integrates exponential decay accurately', () => {
    const sys = scalar((_t, y) => -y, () => -1);
    const tEval = [0.5, 1, 2, 5];
    const sol = solveTRBDF2(sys, 0, [1], 5, { rtol: 1e-8, atol: 1e-12, tEval });
    expect(sol.t).toEqual(tEval);
    sol.t.forEach((t, k) => expect(Math.abs(sol.y[k][0] / Math.exp(-t) - 1)).toBeLessThan(1e-5));
  });

  it('handles the stiff Prothero-Robinson problem with large steps', () => {
    // y' = -mu (y - cos t) - sin t, exact solution y = cos t.
    const mu = 1e6;
    const sys = scalar(
      (t, y) => -mu * (y - Math.cos(t)) - Math.sin(t),
      () => -mu,
    );
    const sol = solveTRBDF2(sys, 0, [1], 10, { rtol: 1e-6, atol: 1e-9 });
    let maxErr = 0;
    sol.t.forEach((t, k) => (maxErr = Math.max(maxErr, Math.abs(sol.y[k][0] - Math.cos(t)))));
    expect(maxErr).toBeLessThan(1e-5);
    // An explicit method would need ~mu*10/2 = 5e6 steps; an L-stable one needs few.
    expect(sol.stats.accepted).toBeLessThan(2000);
  });

  it('returns the initial point when t0 is in tEval and every step otherwise', () => {
    const sys = scalar((_t, y) => -y, () => -1);
    const a = solveTRBDF2(sys, 0, [1], 1, { tEval: [0, 1] });
    expect(a.t).toEqual([0, 1]);
    const b = solveTRBDF2(sys, 0, [1], 1);
    expect(b.t[0]).toBe(0);
    expect(b.t.at(-1)).toBe(1);
    expect(b.t.length).toBe(b.stats.accepted + 1);
  });

  it('lands on breakpoints of a discontinuous right-hand side', () => {
    // y' = 0 for t <= 1, y' = 1 for t > 1  ->  y(3) = 2 exactly.
    const sys = scalar((t) => (t > 1 ? 1 : 0), () => 0);
    const sol = solveTRBDF2(sys, 0, [0], 3, { tEval: [1, 3], breakpoints: [1] });
    expect(sol.y[0][0]).toBeCloseTo(0, 12);
    expect(sol.y[1][0]).toBeCloseTo(2, 10);
  });
});
