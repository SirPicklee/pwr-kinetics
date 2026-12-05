import { describe, expect, it } from 'vitest';
import { KEEPIN_U235_THERMAL as P, betaTotal, dollarsToRho } from '../src/core/constants.ts';
import {
  inhourRho,
  inhourRoots,
  promptJumpRatio,
  stablePeriod,
  stepResponse,
} from '../src/core/inhour.ts';

const beta = betaTotal(P);
const STEPS_DOLLARS = [-2, -1, -0.5, -0.1, 0.1, 0.5, 0.9, 1.2];

describe('inhour equation', () => {
  it.each(STEPS_DOLLARS)('finds G+1 roots that satisfy the equation (%s $)', (d) => {
    const rho = dollarsToRho(d, P);
    const roots = inhourRoots(rho, P);
    expect(roots).toHaveLength(P.beta.length + 1);
    for (const w of roots) expect(Math.abs(inhourRho(w, P) - rho)).toBeLessThan(1e-14);
    // Roots are separated by the poles -lambda_i.
    const poles = P.lambda.map((l) => -l).sort((a, b) => b - a);
    expect(roots[0]).toBeGreaterThan(poles[0]);
    for (let k = 0; k < poles.length; k++) {
      expect(roots[k]).toBeGreaterThan(poles[k]);
      expect(roots[k + 1]).toBeLessThan(poles[k]);
    }
  });

  it('gives omega_1 = 0 and an infinite period at rho = 0', () => {
    expect(Math.abs(inhourRoots(0, P)[0])).toBeLessThan(1e-12);
    expect(Math.abs(stablePeriod(0, P))).toBeGreaterThan(1e10);
  });

  it('matches the small-reactivity limit omega = rho / (Lambda + sum(beta_i/lambda_i))', () => {
    const rho = dollarsToRho(1e-5, P);
    const meanLife = P.genTime + P.beta.reduce((s, b, i) => s + b / P.lambda[i], 0);
    expect(Math.abs(inhourRoots(rho, P)[0] / (rho / meanLife) - 1)).toBeLessThan(1e-4);
  });

  it('puts the prompt root near (rho - beta)/Lambda below prompt critical', () => {
    for (const d of [-1, -0.5, 0.1, 0.5]) {
      const rho = dollarsToRho(d, P);
      const wPrompt = inhourRoots(rho, P).at(-1)!;
      expect(Math.abs(wPrompt / ((rho - beta) / P.genTime) - 1)).toBeLessThan(0.02);
    }
  });
});

describe('analytic step response', () => {
  it.each(STEPS_DOLLARS)('starts from n(0) = 1 (%s $)', (d) => {
    expect(stepResponse(dollarsToRho(d, P), P).n(0)).toBeCloseTo(1, 12);
  });

  it.each([-1, -0.5, 0.1, 0.5])(
    'delayed-mode amplitudes add up to the prompt-jump ratio beta/(beta-rho) (%s $)',
    (d) => {
      const rho = dollarsToRho(d, P);
      const s = stepResponse(rho, P);
      const delayed = s.amplitudes.slice(0, -1).reduce((a, b) => a + b, 0);
      expect(Math.abs(delayed / promptJumpRatio(rho, P) - 1)).toBeLessThan(0.01);
    },
  );
});
