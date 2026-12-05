import { describe, expect, it } from 'vitest';
import { KEEPIN_U235_THERMAL as P, dollarsToRho } from '../src/core/constants.ts';
import { equilibriumState, pointKinetics } from '../src/core/kinetics.ts';
import { stablePeriod, stepResponse } from '../src/core/inhour.ts';
import { solveTRBDF2 } from '../src/core/solver.ts';

const OPTS = { rtol: 1e-8, atol: 1e-10 };

function grid(tEnd: number, n = 200): number[] {
  return Array.from({ length: n }, (_, k) => (tEnd * (k + 1)) / n);
}

function maxRelError(dollars: number, tEnd: number): number {
  const rho = dollarsToRho(dollars, P);
  const exact = stepResponse(rho, P);
  const sol = solveTRBDF2(pointKinetics(P, () => rho), 0, equilibriumState(P), tEnd, {
    ...OPTS,
    tEval: grid(tEnd),
  });
  let e = 0;
  sol.t.forEach((t, k) => (e = Math.max(e, Math.abs(sol.y[k][0] / exact.n(t) - 1))));
  return e;
}

describe('point kinetics', () => {
  it('stays at equilibrium with zero reactivity', () => {
    const sol = solveTRBDF2(pointKinetics(P, () => 0), 0, equilibriumState(P), 100, OPTS);
    for (const y of sol.y) expect(Math.abs(y[0] - 1)).toBeLessThan(1e-10);
  });

  it.each([-1, -0.5, 0.1, 0.5])('matches the exact step response (%s $, 0-10 s)', (d) => {
    expect(maxRelError(d, 10)).toBeLessThan(1e-5);
  });

  it('matches the exact step response near prompt critical (0.9 $, 0-10 s)', () => {
    expect(maxRelError(0.9, 10)).toBeLessThan(1e-4);
  });

  it('matches the exact step response above prompt critical (1.2 $, 0-0.2 s)', () => {
    expect(maxRelError(1.2, 0.2)).toBeLessThan(1e-4);
  });

  it('reproduces the stable period from the inhour equation (0.2 $)', () => {
    // The slowest competing mode decays like exp(-(w1 - w2) t), so measure late.
    const rho = dollarsToRho(0.2, P);
    const sol = solveTRBDF2(pointKinetics(P, () => rho), 0, equilibriumState(P), 400, {
      ...OPTS,
      tEval: [300, 400],
    });
    const periodSim = 100 / Math.log(sol.y[1][0] / sol.y[0][0]);
    expect(Math.abs(periodSim / stablePeriod(rho, P) - 1)).toBeLessThan(1e-5);
  });

  it('handles a reactivity step inserted at t = 1 s via a breakpoint', () => {
    const rho = dollarsToRho(0.5, P);
    const exact = stepResponse(rho, P);
    const sol = solveTRBDF2(
      pointKinetics(P, (t) => (t > 1 ? rho : 0)),
      0,
      equilibriumState(P),
      6,
      { ...OPTS, tEval: [1, 2, 6], breakpoints: [1] },
    );
    expect(Math.abs(sol.y[0][0] - 1)).toBeLessThan(1e-12);
    expect(Math.abs(sol.y[1][0] / exact.n(1) - 1)).toBeLessThan(1e-5);
    expect(Math.abs(sol.y[2][0] / exact.n(5) - 1)).toBeLessThan(1e-5);
  });
});
