/**
 * Point-reactor kinetics with G delayed-neutron precursor groups.
 *
 *   dn/dt   = (rho(t) - beta)/Lambda * n + sum_i lambda_i C_i
 *   dC_i/dt = beta_i/Lambda * n - lambda_i C_i
 *
 * State vector: y[0] = n (power relative to the initial power),
 * y[1..G] = C_i in the same normalisation.
 */

import { betaTotal, type KineticsParams } from './constants.ts';
import type { OdeSystem } from './solver.ts';

/** Reactivity as a function of time (absolute, Δk/k). */
export type ReactivityFn = (t: number) => number;

/** Critical steady state with power n0: C_i = beta_i n0 / (Lambda lambda_i). */
export function equilibriumState(p: KineticsParams, n0 = 1): Float64Array {
  const y = new Float64Array(1 + p.beta.length);
  y[0] = n0;
  for (let i = 0; i < p.beta.length; i++) {
    y[i + 1] = (p.beta[i] * n0) / (p.genTime * p.lambda[i]);
  }
  return y;
}

/**
 * Point kinetics with adiabatic feedback rho = rho0(t) - B * integral_0^t n dt'
 * (energy deposited without heat removal, reactivity linear in temperature).
 * State: [n, C_1..C_G, E] with E = integral of n; start from
 * [...equilibriumState(p), 0].
 */
export function pointKineticsAdiabatic(p: KineticsParams, rho0: ReactivityFn, B: number): OdeSystem {
  const G = p.beta.length;
  const dim = G + 2;
  const L = p.genTime;
  const beta = betaTotal(p);
  const iE = G + 1;
  return {
    dim,
    rhs(t, y, dy) {
      const r = rho0(t) - B * y[iE];
      let source = 0;
      for (let i = 0; i < G; i++) {
        const c = y[i + 1];
        source += p.lambda[i] * c;
        dy[i + 1] = (p.beta[i] / L) * y[0] - p.lambda[i] * c;
      }
      dy[0] = ((r - beta) / L) * y[0] + source;
      dy[iE] = y[0];
    },
    jacobian(t, y, J) {
      J.fill(0);
      J[0] = (rho0(t) - B * y[iE] - beta) / L;
      J[iE] = (-B / L) * y[0];
      for (let i = 0; i < G; i++) {
        J[i + 1] = p.lambda[i];
        J[(i + 1) * dim] = p.beta[i] / L;
        J[(i + 1) * dim + i + 1] = -p.lambda[i];
      }
      J[iE * dim] = 1;
    },
  };
}

/** Point-kinetics ODE system driven by a prescribed reactivity rho(t). */
export function pointKinetics(p: KineticsParams, rho: ReactivityFn): OdeSystem {
  const G = p.beta.length;
  if (p.lambda.length !== G) throw new Error('pointKinetics: beta and lambda lengths differ');
  const dim = G + 1;
  const L = p.genTime;
  const beta = betaTotal(p);

  return {
    dim,
    rhs(t, y, dy) {
      const r = rho(t);
      let source = 0;
      for (let i = 0; i < G; i++) {
        const c = y[i + 1];
        source += p.lambda[i] * c;
        dy[i + 1] = (p.beta[i] / L) * y[0] - p.lambda[i] * c;
      }
      dy[0] = ((r - beta) / L) * y[0] + source;
    },
    jacobian(t, _y, J) {
      J.fill(0);
      J[0] = (rho(t) - beta) / L;
      for (let i = 0; i < G; i++) {
        J[i + 1] = p.lambda[i];
        J[(i + 1) * dim] = p.beta[i] / L;
        J[(i + 1) * dim + i + 1] = -p.lambda[i];
      }
    },
  };
}
