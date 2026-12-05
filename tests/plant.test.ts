import { describe, expect, it } from 'vitest';
import { GANAPOL_ADIABATIC } from '../src/benchmarks/ganapol2024.ts';
import { KEEPIN_U235_THERMAL, PCM } from '../src/core/constants.ts';
import { dopplerReactivity, dopplerSlope, feedbackPreset, type CyclePoint, type DopplerForm } from '../src/core/feedback.ts';
import { equilibriumState, pointKineticsAdiabatic } from '../src/core/kinetics.ts';
import {
  equilibriumPower,
  plantLayout,
  plantSteadyState,
  plantSystem,
  type PlantParams,
} from '../src/core/plant.ts';
import { solveTRBDF2 } from '../src/core/solver.ts';
import { CATAWBA2_DATA, catawba2Thermal, steadyTemperatures } from '../src/core/thermal.ts';

const { params: TH } = catawba2Thermal();
const T_HFP = steadyTemperatures(TH, 1);

function plant(cycle: CyclePoint, form: DopplerForm = 'sqrt'): PlantParams {
  return { kinetics: KEEPIN_U235_THERMAL, thermal: TH, feedback: feedbackPreset(cycle, T_HFP.Tf, form) };
}

const degFtoK = (f: number) => ((f - 32) * 5) / 9 + 273.15;

describe('thermal model (Catawba 2 data)', () => {
  it('reproduces the published core average temperature and core temperature rise', () => {
    expect(Math.abs(T_HFP.Tm - degFtoK(CATAWBA2_DATA.avgCoreTempF))).toBeLessThan(0.1);
    const rise = 2 * (T_HFP.Tm - TH.Tin);
    expect(Math.abs(rise - (CATAWBA2_DATA.coreRiseF * 5) / 9)).toBeLessThan(1e-9);
  });

  it('gives physically plausible fuel temperature and time constant', () => {
    expect(T_HFP.Tf).toBeGreaterThan(850);
    expect(T_HFP.Tf).toBeLessThan(1100);
    const tauFuel = TH.Cf * TH.Rf;
    expect(tauFuel).toBeGreaterThan(2);
    expect(tauFuel).toBeLessThan(6);
  });
});

describe('feedback', () => {
  it('sqrt Doppler reproduces the FTC at its reference temperature', () => {
    const fb = feedbackPreset('BOC', T_HFP.Tf);
    expect(dopplerSlope(fb, T_HFP.Tf)).toBeCloseTo(fb.ftc, 15);
    const dT = 1e-3;
    const fd = (dopplerReactivity(fb, T_HFP.Tf + dT, T_HFP.Tf) - dopplerReactivity(fb, T_HFP.Tf - dT, T_HFP.Tf)) / (2 * dT);
    expect(Math.abs(fd / fb.ftc - 1)).toBeLessThan(1e-8);
  });

  it.each(['BOC', 'EOC'] as const)('Doppler-only power coefficient lies in the Catawba range (%s)', (cyc) => {
    // Catawba Table 4-5: -19.4 ... -6.0 pcm/% power (envelope of the upper and lower curves).
    const fb = feedbackPreset(cyc, T_HFP.Tf);
    const T99 = steadyTemperatures(TH, 0.99);
    const pc = dopplerReactivity(fb, T_HFP.Tf, T99.Tf) / PCM;
    expect(pc).toBeLessThan(-6.0);
    expect(pc).toBeGreaterThan(-19.4);
  });
});

describe('coupled plant', () => {
  it.each(['BOC', 'EOC'] as const)('stays at its steady state with no external reactivity (%s)', (cyc) => {
    const P = plant(cyc);
    const { y, ref } = plantSteadyState(P);
    const sol = solveTRBDF2(plantSystem(P, { rhoExt: () => 0 }, ref), 0, y, 100, { rtol: 1e-8, atol: 1e-10 });
    const last = sol.y.at(-1)!;
    for (let i = 0; i < y.length; i++) expect(Math.abs(last[i] / y[i] - 1)).toBeLessThan(1e-9);
  });

  it.each([
    ['BOC', 'sqrt'],
    ['EOC', 'sqrt'],
    ['EOC', 'linear'],
  ] as const)('analytic Jacobian matches finite differences (%s, %s)', (cyc, form) => {
    const P = plant(cyc, form);
    const { y, ref } = plantSteadyState(P);
    const L = plantLayout(P);
    // A perturbed, non-equilibrium state.
    y[0] = 1.3;
    y[L.Tf] += 40;
    y[L.Tc] += 5;
    y[L.Tm] += 2;
    const sys = plantSystem(P, { rhoExt: () => 30 * PCM, flowFraction: () => 0.8 }, ref);
    const n = sys.dim;
    const J = new Float64Array(n * n);
    sys.jacobian(0, y, J);
    const f0 = new Float64Array(n);
    const f1 = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      const h = 1e-6 * Math.max(1, Math.abs(y[j]));
      const yp = Float64Array.from(y);
      const ym = Float64Array.from(y);
      yp[j] += h;
      ym[j] -= h;
      sys.rhs(0, yp, f1);
      sys.rhs(0, ym, f0);
      for (let i = 0; i < n; i++) {
        const fd = (f1[i] - f0[i]) / (2 * h);
        const an = J[i * n + j];
        expect(Math.abs(fd - an)).toBeLessThan(1e-6 * Math.max(1, Math.abs(an)));
      }
    }
  });

  it.each([
    ['BOC', 50],
    ['BOC', -100],
    ['EOC', 50],
    ['EOC', -100],
  ] as const)('settles at the analytic equilibrium power (%s, %s pcm)', (cyc, pcm) => {
    const P = plant(cyc);
    const { y, ref } = plantSteadyState(P);
    const rho = pcm * PCM;
    const sol = solveTRBDF2(plantSystem(P, { rhoExt: () => rho }, ref), 0, y, 3000, {
      rtol: 1e-8,
      atol: 1e-10,
      tEval: [3000],
    });
    expect(Math.abs(sol.y[0][0] / equilibriumPower(P, rho) - 1)).toBeLessThan(1e-5);
  });

  it('conserves energy: fission power = stored-heat change + heat removed by the coolant', () => {
    const P = plant('EOC');
    const { y, ref } = plantSteadyState(P);
    const L = plantLayout(P);
    const N = 20000;
    const tEnd = 20;
    const tEval = Array.from({ length: N + 1 }, (_, k) => (tEnd * k) / N);
    const sol = solveTRBDF2(plantSystem(P, { rhoExt: () => -300 * PCM }, ref), 0, y, tEnd, {
      rtol: 1e-9,
      atol: 1e-12,
      tEval,
    });
    let eIn = 0;
    let eOut = 0;
    for (let k = 1; k <= N; k++) {
      const a = sol.y[k - 1];
      const b = sol.y[k];
      const dt = sol.t[k] - sol.t[k - 1];
      eIn += (0.5 * dt * (a[0] + b[0])) * TH.P0;
      eOut += 0.5 * dt * 2 * TH.W * (a[L.Tm] - TH.Tin + b[L.Tm] - TH.Tin);
    }
    const end = sol.y[N];
    const dStored =
      TH.Cf * (end[L.Tf] - y[L.Tf]) + TH.Cc * (end[L.Tc] - y[L.Tc]) + TH.Cm * (end[L.Tm] - y[L.Tm]);
    expect(Math.abs((eIn - dStored - eOut) / eIn)).toBeLessThan(1e-6);
  });
});

describe('Ganapol (2024) adiabatic Doppler benchmark', () => {
  it('matches the $1 step with feedback in Thermal Reactor IV', () => {
    const c = GANAPOL_ADIABATIC;
    const sys = pointKineticsAdiabatic(c.params, () => c.rho0, c.B);
    const y0 = [...equilibriumState(c.params), 0];
    const sol = solveTRBDF2(sys, 0, y0, 100, { rtol: 1e-9, atol: 1e-12, tEval: c.reference.map((r) => r[0]) });
    sol.t.forEach((_t, k) => expect(Math.abs(sol.y[k][0] / c.reference[k][1] - 1)).toBeLessThan(1e-6));
  });
});
