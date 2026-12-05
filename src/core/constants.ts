/**
 * Kinetics parameter sets.
 *
 * All reactivities inside the core are absolute (Δk/k). Use `dollarsToRho`
 * and `rhoToDollars` for conversion; 1 pcm = 1e-5 Δk/k.
 */

/** Six-group (or any G-group) point-kinetics parameters. */
export interface KineticsParams {
  /** Delayed-neutron fractions beta_i (absolute, not relative abundances). */
  readonly beta: readonly number[];
  /** Precursor decay constants lambda_i [1/s]. */
  readonly lambda: readonly number[];
  /** Prompt-neutron generation time Lambda [s]. */
  readonly genTime: number;
}

/**
 * Keepin six-group delayed-neutron data for thermal fission of U-235
 * (G. R. Keepin, "Physics of Nuclear Kinetics", 1965), in the rounded
 * absolute form widely used in point-kinetics test problems
 * (total beta = 0.006502), with Lambda = 2e-5 s, typical of a PWR.
 */
export const KEEPIN_U235_THERMAL: KineticsParams = {
  beta: [0.000215, 0.001424, 0.001274, 0.002568, 0.000748, 0.000273],
  lambda: [0.0124, 0.0305, 0.111, 0.301, 1.14, 3.01],
  genTime: 2e-5,
};

/**
 * Parameter sets of the point-kinetics benchmark suite of
 * B. D. Ganapol, "A Precision Benchmark Suite for Nuclear Reactor Point Kinetics
 * Equations via Converged Accelerated Taylor Series (CATS)",
 * Nucl. Sci. Eng. 198 (2024) 1497-1533, arXiv:2406.11822, Appendix A.
 */
export const GANAPOL_FRI: KineticsParams = {
  beta: [0.0001672, 0.001232, 0.0009504, 0.001443, 0.0004534, 0.000154],
  lambda: [0.0129, 0.0311, 0.134, 0.331, 1.26, 3.21],
  genTime: 1e-7,
};

export const GANAPOL_TRI: KineticsParams = {
  beta: [0.000285, 0.0015975, 0.00141, 0.0030525, 0.00096, 0.000195],
  lambda: [0.0127, 0.0317, 0.115, 0.311, 1.4, 3.87],
  genTime: 5e-4,
};

export const GANAPOL_TRII: KineticsParams = {
  beta: [0.000215, 0.001424, 0.001274, 0.002568, 0.000748, 0.000273],
  lambda: [0.0124, 0.0305, 0.111, 0.301, 1.14, 3.01],
  genTime: 5e-4,
};

export const GANAPOL_TRIII: KineticsParams = {
  beta: [0.000266, 0.001491, 0.001316, 0.002849, 0.000896, 0.000182],
  lambda: [0.0127, 0.0317, 0.115, 0.311, 1.4, 3.87],
  genTime: 2e-5,
};

/**
 * Thermal Reactor IV. The beta_i sum to 0.00645; the total printed in the
 * paper (0.000645) is a typo: only 0.00645 reproduces its adiabatic results.
 */
export const GANAPOL_TRIV: KineticsParams = {
  beta: [0.00021, 0.00141, 0.00127, 0.00255, 0.00074, 0.00027],
  lambda: [0.0124, 0.0305, 0.111, 0.301, 1.14, 3.0],
  genTime: 5e-5,
};

/** Total delayed-neutron fraction. */
export function betaTotal(p: KineticsParams): number {
  let s = 0;
  for (const b of p.beta) s += b;
  return s;
}

/** Same parameters with the beta_i scaled so that their sum equals betaNew. */
export function scaleBeta(p: KineticsParams, betaNew: number): KineticsParams {
  const f = betaNew / betaTotal(p);
  return { ...p, beta: p.beta.map((b) => b * f) };
}

export function dollarsToRho(dollars: number, p: KineticsParams): number {
  return dollars * betaTotal(p);
}

export function rhoToDollars(rho: number, p: KineticsParams): number {
  return rho / betaTotal(p);
}

export const PCM = 1e-5;
