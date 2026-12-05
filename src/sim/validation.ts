/**
 * Validation checks recomputed on demand (shown in the "Validation & model" tab).
 * Each one compares the solver against an independent reference.
 */

import { GANAPOL_ADIABATIC, GANAPOL_CASES } from '../benchmarks/ganapol2024.ts';
import { KEEPIN_U235_THERMAL, PCM, scaleBeta } from '../core/constants.ts';
import { decayFraction, WAY_WIGNER_FIT, wayWigner } from '../core/decayHeat.ts';
import { feedbackPreset } from '../core/feedback.ts';
import { stepResponse } from '../core/inhour.ts';
import { equilibriumState, pointKinetics, pointKineticsAdiabatic } from '../core/kinetics.ts';
import { nordheimFuchs } from '../core/nordheimFuchs.ts';
import { equilibriumPower, plantSteadyState, plantSystem, type PlantParams } from '../core/plant.ts';
import { solveTRBDF2 } from '../core/solver.ts';
import { catawba2Thermal, steadyTemperatures } from '../core/thermal.ts';

export interface ValidationResult {
  /** Ganapol cases: max relative error at rtol = 1e-8 and the tolerance study. */
  ganapol: { id: string; title: string; source: string; maxErr: number; study: { rtol: number; err: number }[] }[];
  /** Exact inhour solution vs Ganapol's $0.5 fast-reactor step. */
  inhourVsGanapol: { t: number; reference: number; exact: number }[];
  adiabatic: { t: number; reference: number; value: number }[];
  nordheimFuchs: { dollars: number; peakRatio: number; fwhmRatio: number; energyRatio: number }[];
  equilibrium: { cycle: string; pcm: number; analytic: number; simulated: number }[];
  decayHeatMaxDev: number;
  ms: number;
}

const RTOLS = [1e-4, 1e-5, 1e-6, 1e-7, 1e-8, 1e-9];

export function runValidation(): ValidationResult {
  const t0 = performance.now();

  const ganapol = GANAPOL_CASES.map((c) => {
    const tEval = c.reference.map((r) => r[0]);
    const tEnd = tEval.at(-1)!;
    const errAt = (rtol: number) => {
      const sol = solveTRBDF2(pointKinetics(c.params, c.program.rho), 0, equilibriumState(c.params), tEnd, {
        rtol,
        atol: 1e-14,
        tEval,
        breakpoints: c.program.breakpoints,
      });
      return Math.max(...sol.t.map((_t, k) => Math.abs(sol.y[k][0] / c.reference[k][1] - 1)));
    };
    const study = RTOLS.map((rtol) => ({ rtol, err: errAt(rtol) }));
    return { id: c.id, title: c.title, source: c.source, maxErr: study.find((s) => s.rtol === 1e-8)!.err, study };
  });

  const fri = GANAPOL_CASES.find((c) => c.id === 'step-fri')!;
  const exact = stepResponse(fri.stepRho!, fri.params);
  const inhourVsGanapol = fri.reference.map(([t, reference]) => ({ t, reference, exact: exact.n(t) }));

  const a = GANAPOL_ADIABATIC;
  const solA = solveTRBDF2(pointKineticsAdiabatic(a.params, () => a.rho0, a.B), 0, [...equilibriumState(a.params), 0], 100, {
    rtol: 1e-8,
    atol: 1e-12,
    tEval: a.reference.map((r) => r[0]),
  });
  const adiabatic = a.reference.map(([t, reference], k) => ({ t, reference, value: solA.y[k][0] }));

  const nf = [1.45, 2, 3, 5].map((dollars) => {
    const beta = 0.0047;
    const B = 2.46e-3;
    const P = scaleBeta(KEEPIN_U235_THERMAL, beta);
    const rho0 = dollars * beta;
    const m = nordheimFuchs(rho0, beta, P.genTime, B);
    const tEnd = Math.log(1e12) / m.alpha + 20 * m.fwhm;
    const N = 8000;
    const tEval = Array.from({ length: N }, (_, k) => (tEnd * (k + 1)) / N);
    const sol = solveTRBDF2(pointKineticsAdiabatic(P, () => rho0, B), 0, [...equilibriumState(P, 1e-9), 0], tEnd, {
      rtol: 1e-8,
      atol: 1e-20,
      tEval,
    });
    let kp = 0;
    sol.y.forEach((y, k) => {
      if (y[0] > sol.y[kp][0]) kp = k;
    });
    const peak = sol.y[kp][0];
    let i = kp;
    let j = kp;
    while (i > 0 && sol.y[i][0] > peak / 2) i--;
    while (j < N - 1 && sol.y[j][0] > peak / 2) j++;
    const ke = sol.t.findIndex((t) => t > sol.t[kp] + 5 * m.fwhm);
    return {
      dollars,
      peakRatio: peak / m.peakPower,
      fwhmRatio: (sol.t[j] - sol.t[i]) / m.fwhm,
      energyRatio: sol.y[ke][P.beta.length + 1] / m.burstEnergy,
    };
  });

  const { params: thermal } = catawba2Thermal();
  const Tf100 = steadyTemperatures(thermal, 1).Tf;
  const equilibrium = (['BOC', 'EOC'] as const).flatMap((cycle) => {
    const p: PlantParams = { kinetics: KEEPIN_U235_THERMAL, thermal, feedback: feedbackPreset(cycle, Tf100) };
    const { y, ref } = plantSteadyState(p);
    return [-100, 50].map((pcm) => {
      const rho = pcm * PCM;
      const sol = solveTRBDF2(plantSystem(p, { rhoExt: () => rho }, ref), 0, y, 3000, { rtol: 1e-8, atol: 1e-10, tEval: [3000] });
      return { cycle, pcm, analytic: equilibriumPower(p, rho), simulated: sol.y[0][0] };
    });
  });

  let decayHeatMaxDev = 0;
  for (let k = 0; k <= 50; k++) {
    const t = 10 ** (k / 10);
    decayHeatMaxDev = Math.max(decayHeatMaxDev, Math.abs(decayFraction(WAY_WIGNER_FIT, t) / wayWigner(t) - 1));
  }

  return {
    ganapol,
    inhourVsGanapol,
    adiabatic,
    nordheimFuchs: nf,
    equilibrium,
    decayHeatMaxDev,
    ms: performance.now() - t0,
  };
}
