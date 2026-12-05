/**
 * Analytic results for a reactivity step from critical equilibrium.
 *
 * Inhour equation:  rho = omega*Lambda + sum_i beta_i omega / (omega + lambda_i)
 *
 * For G precursor groups it has G + 1 real roots omega_1 > ... > omega_{G+1}:
 * one to the right of -lambda_min, one between each pair of poles -lambda_i,
 * and one (the prompt root) left of -lambda_max. The step response is
 *
 *   n(t)/n0 = sum_j A_j exp(omega_j t),
 *   A_j = [Lambda + sum_i beta_i/(omega_j + lambda_i)]
 *         / [Lambda + sum_i beta_i lambda_i/(omega_j + lambda_i)^2],
 *
 * which follows from the residues of the Laplace-transformed equations.
 */

import { betaTotal, type KineticsParams } from './constants.ts';

/** Right-hand side of the inhour equation, rho(omega). */
export function inhourRho(omega: number, p: KineticsParams): number {
  let s = omega * p.genTime;
  for (let i = 0; i < p.beta.length; i++) s += (p.beta[i] * omega) / (omega + p.lambda[i]);
  return s;
}

/** d rho / d omega (always positive between poles). */
export function inhourSlope(omega: number, p: KineticsParams): number {
  let s = p.genTime;
  for (let i = 0; i < p.beta.length; i++) {
    const d = omega + p.lambda[i];
    s += (p.beta[i] * p.lambda[i]) / (d * d);
  }
  return s;
}

function bisect(f: (x: number) => number, lo: number, hi: number): number {
  // f increasing, f(lo) < 0 < f(hi).
  for (let it = 0; it < 400; it++) {
    const mid = 0.5 * (lo + hi);
    if (mid <= lo || mid >= hi) break;
    if (f(mid) < 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** All G + 1 roots of the inhour equation for reactivity rho, in descending order. */
export function inhourRoots(rho: number, p: KineticsParams): number[] {
  const f = (w: number) => inhourRho(w, p) - rho;
  const poles = p.lambda.map((l) => -l).sort((a, b) => b - a); // descending: -lambda_min first
  const roots: number[] = [];
  const eps = (x: number) => 1e-13 * Math.max(1, Math.abs(x));

  // Right of the largest pole.
  {
    const lo = poles[0] + eps(poles[0]);
    let hi = Math.max(1, Math.abs(rho) / p.genTime);
    while (f(hi) <= 0) hi *= 2;
    roots.push(bisect(f, lo, hi));
  }
  // Between consecutive poles.
  for (let k = 0; k + 1 < poles.length; k++) {
    const lo = poles[k + 1] + eps(poles[k + 1]);
    const hi = poles[k] - eps(poles[k]);
    roots.push(bisect(f, lo, hi));
  }
  // Left of the smallest pole (prompt root).
  {
    const last = poles[poles.length - 1];
    const hi = last - eps(last);
    let lo = Math.min(2 * last, -(betaTotal(p) + Math.abs(rho)) / p.genTime);
    while (f(lo) >= 0) lo *= 2;
    roots.push(bisect(f, lo, hi));
  }
  return roots;
}

export interface StepResponse {
  roots: number[];
  amplitudes: number[];
  /** n(t)/n0 for t >= 0. */
  n(t: number): number;
}

/** Exact solution of the point-kinetics equations for a reactivity step at t = 0. */
export function stepResponse(rho: number, p: KineticsParams): StepResponse {
  const roots = inhourRoots(rho, p);
  const amplitudes = roots.map((w) => {
    let num = p.genTime;
    for (let i = 0; i < p.beta.length; i++) num += p.beta[i] / (w + p.lambda[i]);
    return num / inhourSlope(w, p);
  });
  return {
    roots,
    amplitudes,
    n(t: number) {
      let s = 0;
      for (let j = 0; j < roots.length; j++) s += amplitudes[j] * Math.exp(roots[j] * t);
      return s;
    },
  };
}

/** Stable (asymptotic) reactor period T = 1/omega_1 [s]; Infinity when rho = 0. */
export function stablePeriod(rho: number, p: KineticsParams): number {
  const w = inhourRoots(rho, p)[0];
  return w === 0 ? Infinity : 1 / w;
}

/** Prompt-jump ratio n(0+)/n(0-) = beta / (beta - rho), valid for rho < beta. */
export function promptJumpRatio(rho: number, p: KineticsParams): number {
  const beta = betaTotal(p);
  if (rho >= beta) throw new Error('promptJumpRatio: undefined for rho >= beta (prompt critical)');
  return beta / (beta - rho);
}
