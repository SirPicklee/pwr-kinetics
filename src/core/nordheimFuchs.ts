/**
 * Nordheim-Fuchs model of a prompt-supercritical power burst.
 *
 * Prompt kinetics without delayed neutrons and with adiabatic feedback
 * rho = rho0 - B E, E = integral of n dt (n relative to nominal power):
 *
 *   dn/dt = (rho0 - beta - B E) / Lambda * n
 *
 * Starting from a negligible power, the solution is a symmetric burst
 *   n(t) = n_max sech^2(alpha (t - t_p) / 2),  alpha = (rho0 - beta)/Lambda,
 * with
 *   n_max = (rho0 - beta)^2 / (2 Lambda B),
 *   E_total = 2 (rho0 - beta) / B,
 *   FWHM = 4 arccosh(sqrt 2) / alpha = 3.5255 / alpha.
 * After the burst the reactivity is rho0 - 2(rho0 - beta) = 2 beta - rho0 (below prompt critical).
 */

export interface NordheimFuchs {
  alpha: number;
  peakPower: number;
  burstEnergy: number;
  fwhm: number;
}

export function nordheimFuchs(rho0: number, beta: number, genTime: number, B: number): NordheimFuchs {
  const excess = rho0 - beta;
  if (excess <= 0) throw new Error('nordheimFuchs: requires rho0 > beta (prompt supercritical)');
  const alpha = excess / genTime;
  return {
    alpha,
    peakPower: (excess * excess) / (2 * genTime * B),
    burstEnergy: (2 * excess) / B,
    fwhm: (4 * Math.acosh(Math.SQRT2)) / alpha,
  };
}
