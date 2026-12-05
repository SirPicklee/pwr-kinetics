/**
 * Fission-product decay heat as J exponential groups.
 *
 *   dH_j/dt = lambda_j (a_j n - H_j),      thermal power = P0 [ (1 - A) n + sum_j H_j ],
 *
 * with A = sum_j a_j. n is the fission power (from the kinetics equations);
 * at steady state H_j = a_j n and the thermal power equals P0 n. After a
 * shutdown from long operation, sum_j H_j = sum_j a_j exp(-lambda_j t).
 *
 * The default groups are a least-squares fit (scripts/fit-decay-heat.ts) to the
 * Way-Wigner formula for infinite prior operation, P_d/P0 = 0.0622 t^-0.2,
 * over 1 s ... 1e5 s, with a maximum deviation of 1.2 %. Way-Wigner is a simple
 * textbook approximation, not the ANSI/ANS-5.1 standard; it is not meant for
 * t < 1 s, and at t = 0 the fit gives 8.4 %.
 */

export interface DecayHeatGroups {
  /** Decay constants [1/s]. */
  lambda: readonly number[];
  /** Fractions of the operating power at equilibrium. */
  a: readonly number[];
}

export const WAY_WIGNER_FIT: DecayHeatGroups = {
  lambda: [1, 1e-1, 1e-2, 1e-3, 1e-4, 1e-5, 1e-6],
  a: [3.069065e-2, 1.985181e-2, 1.234952e-2, 7.904322e-3, 4.849887e-3, 2.813501e-3, 5.693952e-3],
};

/** Way-Wigner decay power fraction t seconds after shutdown, after T seconds of operation. */
export function wayWigner(t: number, T = Infinity): number {
  const tail = Number.isFinite(T) ? (t + T) ** -0.2 : 0;
  return 0.0622 * (t ** -0.2 - tail);
}

/** Decay power fraction of the groups t seconds after shutdown from long operation. */
export function decayFraction(g: DecayHeatGroups, t: number): number {
  let s = 0;
  for (let j = 0; j < g.lambda.length; j++) s += g.a[j] * Math.exp(-g.lambda[j] * t);
  return s;
}

export function totalFraction(g: DecayHeatGroups): number {
  return g.a.reduce((s, x) => s + x, 0);
}
