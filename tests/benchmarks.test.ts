import { describe, expect, it } from 'vitest';
import { GANAPOL_CASES } from '../src/benchmarks/ganapol2024.ts';
import { stepResponse } from '../src/core/inhour.ts';
import { equilibriumState, pointKinetics } from '../src/core/kinetics.ts';
import { piecewiseLinearReactivity, rampReactivity, stepReactivity } from '../src/core/reactivity.ts';
import { solveTRBDF2 } from '../src/core/solver.ts';

describe('reactivity programmes', () => {
  it('step: left value at the breakpoint, new value after', () => {
    const p = stepReactivity(0.003, 1);
    expect(p.rho(1)).toBe(0);
    expect(p.rho(1 + 1e-12)).toBe(0.003);
    expect(p.breakpoints).toEqual([1]);
  });

  it('ramp: optional hold level', () => {
    const p = rampReactivity(0.001, 2, 0.003);
    expect(p.rho(2)).toBe(0);
    expect(p.rho(3)).toBeCloseTo(0.001, 15);
    expect(p.rho(10)).toBe(0.003);
    expect(p.breakpoints).toEqual([2, 5]);
  });

  it('piecewise linear: interpolates and holds the end values', () => {
    const p = piecewiseLinearReactivity([
      [0, 0],
      [1, 2],
      [2, 0],
    ]);
    expect(p.rho(-1)).toBe(0);
    expect(p.rho(0.5)).toBeCloseTo(1, 15);
    expect(p.rho(1.5)).toBeCloseTo(1, 15);
    expect(p.rho(5)).toBe(0);
    expect(p.breakpoints).toEqual([1, 2]);
  });
});

describe('Ganapol (2024) point-kinetics benchmarks', () => {
  it('exact inhour solution reproduces the $0.5 fast-reactor step to 11+ digits', () => {
    const c = GANAPOL_CASES.find((x) => x.id === 'step-fri')!;
    const exact = stepResponse(c.stepRho!, c.params);
    for (const [t, ref] of c.reference) expect(Math.abs(exact.n(t) / ref - 1)).toBeLessThan(1e-11);
  });

  // rtol = 1e-9: the fast-reactor step grows 1e7-fold and the ramp 4.5e5-fold, and the
  // global error accumulates as rtol^(2/3), so 1e-8 sits just above 1e-5 for those two.
  it.each(GANAPOL_CASES.map((c) => [c.id, c] as const))('TR-BDF2 matches %s within 1e-5', (_id, c) => {
    const tEnd = c.reference.at(-1)![0];
    const sol = solveTRBDF2(pointKinetics(c.params, c.program.rho), 0, equilibriumState(c.params), tEnd, {
      rtol: 1e-9,
      atol: 1e-12,
      tEval: c.reference.map((r) => r[0]),
      breakpoints: c.program.breakpoints,
    });
    sol.t.forEach((_t, k) => expect(Math.abs(sol.y[k][0] / c.reference[k][1] - 1)).toBeLessThan(1e-5));
  });
});
