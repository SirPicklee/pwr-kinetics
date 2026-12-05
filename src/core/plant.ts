/**
 * Coupled point kinetics + lumped thermal model with temperature feedback
 * and (optionally) fission-product decay heat.
 *
 * State vector (G delayed groups, J decay-heat groups):
 *   y[0]            n   fission power relative to nominal P0
 *   y[1..G]         C_i precursor concentrations (same normalisation as n)
 *   y[G+1]          T_f average fuel temperature [K]
 *   y[G+2]          T_c average cladding temperature [K]
 *   y[G+3]          T_m average core coolant temperature [K]
 *   y[G+4..G+3+J]   H_j decay-heat group powers (fraction of P0)
 *   y[G+4+J]        T_in core inlet temperature [K] (only with the primary-loop node)
 *
 * Thermal power: P = P0 [ (1 - A) n + sum_j H_j ], A = sum_j a_j (P = P0 n at steady state).
 * Total reactivity: rho = rho_ext(t) + rho_D(T_f) + alpha_m (T_m - T_m,ref).
 * Cladding-to-coolant conductance follows the flow as (flow)^0.8 on its film part.
 *
 * Primary loop (optional): the coolant outside the core (hot leg, steam generator,
 * cold leg) is one well-mixed node whose temperature is the core inlet temperature,
 *   C_L dT_in/dt = 2 W w (T_m - T_in) - Q_SG(t),   Q_SG = L(t) P0,
 * with the steam generator an ideal sink removing the turbine load demand L(t).
 */

import { betaTotal, type KineticsParams } from './constants.ts';
import type { DecayHeatGroups } from './decayHeat.ts';
import { dopplerReactivity, dopplerSlope, moderatorReactivity, type FeedbackParams } from './feedback.ts';
import { equilibriumState, type ReactivityFn } from './kinetics.ts';
import type { OdeSystem } from './solver.ts';
import { hAatFlow, steadyTemperatures, type Temperatures, type ThermalParams } from './thermal.ts';

export interface PlantParams {
  kinetics: KineticsParams;
  thermal: ThermalParams;
  feedback: FeedbackParams;
  /** Decay-heat groups; omitted = no decay heat (thermal power = P0 n). */
  decayHeat?: DecayHeatGroups;
  /** Primary-loop node; omitted = fixed (prescribed) inlet temperature. */
  loop?: { C: number };
}

export interface PlantInputs {
  /** External (control rod) reactivity. */
  rhoExt: ReactivityFn;
  /** Coolant flow as a fraction of nominal (default 1). */
  flowFraction?: (t: number) => number;
  /** Core inlet temperature [K] (default: nominal); ignored with the loop node. */
  inletTemp?: (t: number) => number;
  /** Turbine load demand L(t) as a fraction of P0 (loop node only; default 1). */
  loadDemand?: (t: number) => number;
}

export interface PlantLayout {
  dim: number;
  n: number;
  C0: number;
  Tf: number;
  Tc: number;
  Tm: number;
  /** Index of the first decay-heat group. */
  H0: number;
  /** Number of decay-heat groups. */
  J: number;
  /** Index of the inlet temperature (-1 without the loop node). */
  Tin: number;
}

export function plantLayout(p: PlantParams): PlantLayout {
  const G = p.kinetics.beta.length;
  const J = p.decayHeat?.lambda.length ?? 0;
  const hasLoop = p.loop !== undefined;
  return {
    dim: G + 4 + J + (hasLoop ? 1 : 0),
    n: 0,
    C0: 1,
    Tf: G + 1,
    Tc: G + 2,
    Tm: G + 3,
    H0: G + 4,
    J,
    Tin: hasLoop ? G + 4 + J : -1,
  };
}

/** Thermal power as a fraction of P0. */
export function thermalPowerFraction(p: PlantParams, y: ArrayLike<number>): number {
  const L = plantLayout(p);
  if (L.J === 0) return y[0];
  let A = 0;
  let H = 0;
  for (let j = 0; j < L.J; j++) {
    A += p.decayHeat!.a[j];
    H += y[L.H0 + j];
  }
  return (1 - A) * y[0] + H;
}

/** Critical steady state at relative power n0; its temperatures are the feedback references. */
export function plantSteadyState(p: PlantParams, n0 = 1): { y: Float64Array; ref: Temperatures } {
  const L = plantLayout(p);
  const y = new Float64Array(L.dim);
  y.set(equilibriumState(p.kinetics, n0));
  const ref = steadyTemperatures(p.thermal, n0);
  y[L.Tf] = ref.Tf;
  y[L.Tc] = ref.Tc;
  y[L.Tm] = ref.Tm;
  for (let j = 0; j < L.J; j++) y[L.H0 + j] = p.decayHeat!.a[j] * n0;
  if (L.Tin >= 0) y[L.Tin] = p.thermal.Tin;
  return { y, ref };
}

/**
 * Steady state at power fraction n0 with the core average coolant temperature
 * held at Tavg (as a rod controller would), for a plant with the loop node.
 * Returns the state and the rod reactivity that keeps it critical, relative to
 * the feedback reference temperatures ref.
 */
export function plantSteadyStateAt(
  p: PlantParams,
  n0: number,
  Tavg: number,
  ref: Temperatures,
): { y: Float64Array; rhoRod: number } {
  const L = plantLayout(p);
  if (L.Tin < 0) throw new Error('plantSteadyStateAt: needs the loop node');
  const Tin = Tavg - (p.thermal.P0 * n0) / (2 * p.thermal.W);
  const T = steadyTemperatures(p.thermal, n0, 1, Tin);
  const y = new Float64Array(L.dim);
  y.set(equilibriumState(p.kinetics, n0));
  y[L.Tf] = T.Tf;
  y[L.Tc] = T.Tc;
  y[L.Tm] = T.Tm;
  for (let j = 0; j < L.J; j++) y[L.H0 + j] = p.decayHeat!.a[j] * n0;
  y[L.Tin] = Tin;
  const fb = plantReactivity(p, ref, y, 0).total;
  return { y, rhoRod: -fb };
}

export interface ReactivityBreakdown {
  external: number;
  doppler: number;
  moderator: number;
  total: number;
}

export function plantReactivity(
  p: PlantParams,
  ref: Temperatures,
  y: ArrayLike<number>,
  rhoExt: number,
): ReactivityBreakdown {
  const L = plantLayout(p);
  const doppler = dopplerReactivity(p.feedback, y[L.Tf], ref.Tf);
  const moderator = moderatorReactivity(p.feedback, y[L.Tm], ref.Tm);
  return { external: rhoExt, doppler, moderator, total: rhoExt + doppler + moderator };
}

export function plantSystem(p: PlantParams, inputs: PlantInputs, ref: Temperatures): OdeSystem {
  const k = p.kinetics;
  const th = p.thermal;
  const fb = p.feedback;
  const G = k.beta.length;
  const L = plantLayout(p);
  const dim = L.dim;
  const Lam = k.genTime;
  const beta = betaTotal(k);
  const flow = inputs.flowFraction ?? (() => 1);
  const Tin = inputs.inletTemp ?? (() => th.Tin);
  const load = inputs.loadDemand ?? (() => 1);
  const loopC = p.loop?.C ?? 0;
  const ff = th.fuelFraction;
  const dh = p.decayHeat;
  const A = dh ? dh.a.reduce((s, x) => s + x, 0) : 0;

  const rhoTotal = (t: number, y: Float64Array) =>
    inputs.rhoExt(t) + dopplerReactivity(fb, y[L.Tf], ref.Tf) + moderatorReactivity(fb, y[L.Tm], ref.Tm);

  return {
    dim,
    rhs(t, y, dy) {
      const n = y[0];
      const rho = rhoTotal(t, y);
      let source = 0;
      for (let i = 0; i < G; i++) {
        const c = y[i + 1];
        source += k.lambda[i] * c;
        dy[i + 1] = (k.beta[i] / Lam) * n - k.lambda[i] * c;
      }
      dy[0] = ((rho - beta) / Lam) * n + source;

      let Hsum = 0;
      for (let j = 0; j < L.J; j++) {
        const H = y[L.H0 + j];
        Hsum += H;
        dy[L.H0 + j] = dh!.lambda[j] * (dh!.a[j] * n - H);
      }

      const w = flow(t);
      const hA = hAatFlow(th, w);
      const Tf = y[L.Tf];
      const Tc = y[L.Tc];
      const Tm = y[L.Tm];
      const P = th.P0 * ((1 - A) * n + Hsum);
      const qfc = (Tf - Tc) / th.Rf;
      const qcm = hA * (Tc - Tm);
      dy[L.Tf] = (ff * P - qfc) / th.Cf;
      dy[L.Tc] = (qfc - qcm) / th.Cc;
      const Ti = L.Tin >= 0 ? y[L.Tin] : Tin(t);
      dy[L.Tm] = (qcm + (1 - ff) * P - 2 * th.W * w * (Tm - Ti)) / th.Cm;
      if (L.Tin >= 0) dy[L.Tin] = (2 * th.W * w * (Tm - Ti) - load(t) * th.P0) / loopC;
    },
    jacobian(t, y, J) {
      J.fill(0);
      const n = y[0];
      const rho = rhoTotal(t, y);
      J[0] = (rho - beta) / Lam;
      J[L.Tf] = (n / Lam) * dopplerSlope(fb, y[L.Tf]);
      J[L.Tm] = (n / Lam) * fb.mtc;
      for (let i = 0; i < G; i++) {
        J[i + 1] = k.lambda[i];
        J[(i + 1) * dim] = k.beta[i] / Lam;
        J[(i + 1) * dim + i + 1] = -k.lambda[i];
      }
      for (let j = 0; j < L.J; j++) {
        const r = (L.H0 + j) * dim;
        J[r] = dh!.lambda[j] * dh!.a[j];
        J[r + L.H0 + j] = -dh!.lambda[j];
      }
      const w = flow(t);
      const hA = hAatFlow(th, w);
      const rf = L.Tf * dim;
      J[rf] = (ff * th.P0 * (1 - A)) / th.Cf;
      J[rf + L.Tf] = -1 / (th.Rf * th.Cf);
      J[rf + L.Tc] = 1 / (th.Rf * th.Cf);
      const rc = L.Tc * dim;
      J[rc + L.Tf] = 1 / (th.Rf * th.Cc);
      J[rc + L.Tc] = -(1 / th.Rf + hA) / th.Cc;
      J[rc + L.Tm] = hA / th.Cc;
      const rm = L.Tm * dim;
      J[rm] = ((1 - ff) * th.P0 * (1 - A)) / th.Cm;
      J[rm + L.Tc] = hA / th.Cm;
      J[rm + L.Tm] = -(hA + 2 * th.W * w) / th.Cm;
      for (let j = 0; j < L.J; j++) {
        J[rf + L.H0 + j] = (ff * th.P0) / th.Cf;
        J[rm + L.H0 + j] = ((1 - ff) * th.P0) / th.Cm;
      }
      if (L.Tin >= 0) {
        J[rm + L.Tin] = (2 * th.W * w) / th.Cm;
        const ri = L.Tin * dim;
        J[ri + L.Tm] = (2 * th.W * w) / loopC;
        J[ri + L.Tin] = -(2 * th.W * w) / loopC;
      }
    },
  };
}

/**
 * Relative power of the new steady state after a constant external reactivity
 * rhoExt is added to a plant initially critical at n0 (flow and inlet temperature fixed):
 * solves rhoExt + rho_fb(n) = 0 for n.
 */
export function equilibriumPower(p: PlantParams, rhoExt: number, n0 = 1): number {
  const ref = steadyTemperatures(p.thermal, n0);
  const fbAt = (n: number) => {
    const T = steadyTemperatures(p.thermal, n);
    return rhoExt + dopplerReactivity(p.feedback, T.Tf, ref.Tf) + moderatorReactivity(p.feedback, T.Tm, ref.Tm);
  };
  // fbAt is decreasing in n for negative coefficients.
  let lo = 0;
  let hi = Math.max(2 * n0, 1);
  if (fbAt(lo) < 0) throw new Error('equilibriumPower: no positive-power equilibrium (reactor subcritical at zero power)');
  while (fbAt(hi) > 0) {
    hi *= 2;
    if (hi > 1e6) throw new Error('equilibriumPower: no equilibrium found');
  }
  for (let it = 0; it < 200; it++) {
    const mid = 0.5 * (lo + hi);
    if (fbAt(mid) > 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}
