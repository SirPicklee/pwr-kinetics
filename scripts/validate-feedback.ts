/**
 * v0.3 validation: lumped thermal model and temperature feedback.
 * Writes results/feedback_validation.{md,json}.
 *
 * Run: npm run validate
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GANAPOL_ADIABATIC } from '../src/benchmarks/ganapol2024.ts';
import { KEEPIN_U235_THERMAL, PCM } from '../src/core/constants.ts';
import { dopplerReactivity, feedbackPreset, moderatorReactivity, type CyclePoint, type DopplerForm } from '../src/core/feedback.ts';
import { equilibriumState, pointKineticsAdiabatic } from '../src/core/kinetics.ts';
import { equilibriumPower, plantLayout, plantReactivity, plantSteadyState, plantSystem, type PlantParams } from '../src/core/plant.ts';
import { solveTRBDF2 } from '../src/core/solver.ts';
import { ASSUMED_PROPERTIES, CATAWBA2_DATA, catawba2Thermal, steadyTemperatures } from '../src/core/thermal.ts';

const { params: TH, derived: D } = catawba2Thermal();
const T0 = steadyTemperatures(TH, 1);
const KtoF = (k: number) => ((k - 273.15) * 9) / 5 + 32;
const plant = (cycle: CyclePoint, form: DopplerForm = 'sqrt'): PlantParams => ({
  kinetics: KEEPIN_U235_THERMAL,
  thermal: TH,
  feedback: feedbackPreset(cycle, T0.Tf, form),
});

const md: string[] = [];
const json: Record<string, unknown> = {};
md.push('# v0.3 — Thermal model and temperature feedback');
md.push('');
md.push(`Plant data: ${CATAWBA2_DATA.source}.`);
md.push('');

// 1. Derived parameters.
md.push('## Lumped model parameters');
md.push('');
md.push('| quantity | value | origin |');
md.push('|---|---:|---|');
const rows: [string, string, string][] = [
  ['P0', `${(TH.P0 / 1e6).toFixed(0)} MW`, 'Table 4-1'],
  ['fraction of power in fuel', TH.fuelFraction.toFixed(3), 'Table 4-1'],
  ['effective core flow', `${D.mdot.toFixed(0)} kg/s`, 'Table 4-1'],
  ['c_p (from P0 / (mdot ΔT_core))', `${D.cp.toFixed(0)} J/kg/K`, 'derived'],
  ['T_in', `${TH.Tin.toFixed(2)} K`, 'Table 4-1'],
  ['linear power (fuel share)', `${(D.linearPower / 1e3).toFixed(2)} kW/m`, 'derived (Table 4-1 lists 5.44 kW/ft = 17.85 kW/m)'],
  ['hydraulic diameter', `${(D.hydraulicDiameter * 1e3).toFixed(2)} mm`, 'derived from flow area and rod count'],
  ['Re / Pr', `${D.reynolds.toExponential(3)} / ${D.prandtl.toFixed(3)}`, 'derived (assumed μ, k of water)'],
  ['h film (Dittus–Boelter)', `${D.hFilm.toFixed(0)} W/m²/K`, 'derived'],
  ['k_fuel, h_gap, k_clad', `${ASSUMED_PROPERTIES.kFuel}, ${ASSUMED_PROPERTIES.hGap}, ${ASSUMED_PROPERTIES.kClad}`, 'assumed'],
  ['R′ fuel / gap / clad / film', `${D.rFuel.toFixed(5)} / ${D.rGap.toFixed(5)} / ${D.rClad.toFixed(5)} / ${D.rFilm.toFixed(5)} m·K/W`, 'derived'],
  ['C_f / C_c / C_m', `${(TH.Cf / 1e6).toFixed(2)} / ${(TH.Cc / 1e6).toFixed(2)} / ${(TH.Cm / 1e6).toFixed(2)} MJ/K`, 'Table 4-4 masses × assumed c_p; coolant from flow area × height'],
  ['fuel time constant C_f R_f', `${(TH.Cf * TH.Rf).toFixed(2)} s`, 'derived'],
  ['core transit time C_m / W', `${(TH.Cm / TH.W).toFixed(3)} s`, 'derived'],
];
for (const r of rows) md.push(`| ${r.join(' | ')} |`);
md.push('');

// 2. Steady state vs published data.
md.push('## Full-power steady state');
md.push('');
md.push('| quantity | model | published |');
md.push('|---|---:|---:|');
md.push(`| core average coolant temperature | ${T0.Tm.toFixed(2)} K (${KtoF(T0.Tm).toFixed(1)} °F) | ${CATAWBA2_DATA.avgCoreTempF} °F |`);
md.push(`| core outlet temperature | ${(2 * T0.Tm - TH.Tin).toFixed(2)} K (${KtoF(2 * T0.Tm - TH.Tin).toFixed(1)} °F) | inlet + core rise = ${(CATAWBA2_DATA.inletTempF + CATAWBA2_DATA.coreRiseF).toFixed(1)} °F |`);
md.push(`| average cladding temperature | ${T0.Tc.toFixed(1)} K | — |`);
md.push(`| average fuel temperature | ${T0.Tf.toFixed(1)} K | — (depends on assumed k_fuel, h_gap) |`);
md.push('');
json.steadyState = T0;

// 3. Feedback coefficients and power coefficients.
md.push('## Reactivity coefficients (Catawba Table 4-5 design limits)');
md.push('');
md.push('| cycle | FTC [pcm/K] | MTC [pcm/K] | Doppler power coeff. [pcm/%] | total power coeff. [pcm/%] | Doppler power defect 0→100 % [pcm] |');
md.push('|---|---:|---:|---:|---:|---:|');
const T99 = steadyTemperatures(TH, 0.99);
const Tz = steadyTemperatures(TH, 0);
const coeffs: Record<string, unknown> = {};
for (const cyc of ['BOC', 'EOC'] as const) {
  const fb = plant(cyc).feedback;
  const dpc = dopplerReactivity(fb, T0.Tf, T99.Tf) / PCM;
  const mpc = moderatorReactivity(fb, T0.Tm, T99.Tm) / PCM;
  const defect = dopplerReactivity(fb, T0.Tf, Tz.Tf) / PCM;
  md.push(`| ${cyc} | ${(fb.ftc / PCM).toFixed(2)} | ${(fb.mtc / PCM).toFixed(2)} | ${dpc.toFixed(2)} | ${(dpc + mpc).toFixed(2)} | ${defect.toFixed(0)} |`);
  coeffs[cyc] = { ftc: fb.ftc, mtc: fb.mtc, dopplerPowerCoeff: dpc, totalPowerCoeff: dpc + mpc, dopplerDefect: defect };
}
md.push('');
md.push('Published Doppler-only power coefficient (Catawba Table 4-5): upper curve −19.4 to −12.6, lower curve −9.5 to −6.0 pcm/%.');
md.push('The model falls on the lower curve, i.e. a comparatively weak Doppler feedback; the fuel temperature rise');
md.push('with power depends on the assumed fuel conductivity and gap conductance.');
md.push('');
json.coefficients = coeffs;

// 4. Ganapol adiabatic benchmark.
{
  const c = GANAPOL_ADIABATIC;
  md.push(`## ${c.title} (Ganapol 2024, ${c.source})`);
  md.push('');
  md.push(`> Note: ${c.note}`);
  md.push('');
  md.push('| rtol | t [s] | reference | TR-BDF2 | rel. diff |');
  md.push('|---:|---:|---:|---:|---:|');
  const out: unknown[] = [];
  for (const rtol of [1e-6, 1e-8, 1e-10]) {
    const sol = solveTRBDF2(pointKineticsAdiabatic(c.params, () => c.rho0, c.B), 0, [...equilibriumState(c.params), 0], 100, {
      rtol,
      atol: 1e-12,
      tEval: c.reference.map((r) => r[0]),
    });
    sol.t.forEach((t, k) => {
      const ref = c.reference[k][1];
      md.push(`| ${rtol.toExponential(0)} | ${t} | ${ref.toPrecision(13)} | ${sol.y[k][0].toPrecision(10)} | ${(sol.y[k][0] / ref - 1).toExponential(2)} |`);
      out.push({ rtol, t, ref, value: sol.y[k][0] });
    });
  }
  md.push('');
  json.adiabatic = out;
}

// 5. Equilibrium power after a rod step: simulation vs analytic.
md.push('## New equilibrium after a rod step (simulated 3000 s vs analytic)');
md.push('');
md.push('| cycle | ρ_ext [pcm] | analytic P/P0 | simulated P/P0 | rel. diff | ΔT_f [K] | ΔT_m [K] |');
md.push('|---|---:|---:|---:|---:|---:|---:|');
const eqRows: unknown[] = [];
for (const cyc of ['BOC', 'EOC'] as const) {
  const P = plant(cyc);
  const L = plantLayout(P);
  const { y, ref } = plantSteadyState(P);
  for (const pcm of [-300, -100, 10, 50, 100]) {
    const rho = pcm * PCM;
    const sol = solveTRBDF2(plantSystem(P, { rhoExt: () => rho }, ref), 0, y, 3000, { rtol: 1e-8, atol: 1e-10, tEval: [3000] });
    const e = equilibriumPower(P, rho);
    const s = sol.y[0];
    md.push(`| ${cyc} | ${pcm} | ${e.toFixed(6)} | ${s[0].toFixed(6)} | ${(s[0] / e - 1).toExponential(2)} | ${(s[L.Tf] - ref.Tf).toFixed(2)} | ${(s[L.Tm] - ref.Tm).toFixed(3)} |`);
    eqRows.push({ cycle: cyc, pcm, analytic: e, simulated: s[0] });
  }
}
md.push('');
json.equilibrium = eqRows;

// 6. Energy balance.
{
  const P = plant('EOC');
  const L = plantLayout(P);
  const { y, ref } = plantSteadyState(P);
  const N = 40000;
  const tEnd = 20;
  const tEval = Array.from({ length: N + 1 }, (_, k) => (tEnd * k) / N);
  const sol = solveTRBDF2(plantSystem(P, { rhoExt: () => -300 * PCM }, ref), 0, y, tEnd, { rtol: 1e-9, atol: 1e-12, tEval });
  let eIn = 0;
  let eOut = 0;
  for (let k = 1; k <= N; k++) {
    const a = sol.y[k - 1];
    const b = sol.y[k];
    const dt = sol.t[k] - sol.t[k - 1];
    eIn += 0.5 * dt * (a[0] + b[0]) * TH.P0;
    eOut += dt * TH.W * (a[L.Tm] - TH.Tin + b[L.Tm] - TH.Tin);
  }
  const end = sol.y[N];
  const dStored = TH.Cf * (end[L.Tf] - y[L.Tf]) + TH.Cc * (end[L.Tc] - y[L.Tc]) + TH.Cm * (end[L.Tm] - y[L.Tm]);
  md.push('## Energy balance (EOC, −300 pcm step, 0–20 s, trapezoidal quadrature on 40 000 intervals)');
  md.push('');
  md.push('| fission energy [GJ] | stored-heat change [GJ] | removed by coolant [GJ] | imbalance / fission energy |');
  md.push('|---:|---:|---:|---:|');
  md.push(`| ${(eIn / 1e9).toFixed(4)} | ${(dStored / 1e9).toFixed(4)} | ${(eOut / 1e9).toFixed(4)} | ${((eIn - dStored - eOut) / eIn).toExponential(2)} |`);
  md.push('');
  json.energy = { eIn, dStored, eOut };
}

// 7. Sample transients.
md.push('## Sample transients (rod step at t = 0 from full power)');
md.push('');
md.push('| cycle | Doppler form | ρ_ext [pcm] | P/P0 right after prompt jump (t = 0.1 s) | max fuel T [K] | P/P0 at 10 s | P/P0 at 60 s | P/P0 at 300 s | steps | time [ms] |');
md.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|');
const samples: unknown[] = [];
for (const [cyc, form] of [
  ['BOC', 'sqrt'],
  ['BOC', 'linear'],
  ['EOC', 'sqrt'],
] as const) {
  const P = plant(cyc, form);
  const L = plantLayout(P);
  const { y, ref } = plantSteadyState(P);
  for (const pcm of [100, -300]) {
    const rho = pcm * PCM;
    const tEval = [0.1, ...Array.from({ length: 3000 }, (_, k) => (k + 1) * 0.1)];
    const t0 = performance.now();
    const sol = solveTRBDF2(plantSystem(P, { rhoExt: () => rho }, ref), 0, y, 300, { rtol: 1e-7, atol: 1e-9, tEval });
    const ms = performance.now() - t0;
    const at = (t: number) => sol.y[sol.t.findIndex((x) => Math.abs(x - t) < 1e-9)];
    const maxTf = Math.max(...sol.y.map((s) => s[L.Tf]));
    md.push(`| ${cyc} | ${form} | ${pcm} | ${at(0.1)[0].toFixed(4)} | ${maxTf.toFixed(1)} | ${at(10)[0].toFixed(4)} | ${at(60)[0].toFixed(4)} | ${at(300)[0].toFixed(4)} | ${sol.stats.accepted} | ${ms.toFixed(0)} |`);
    const rb = plantReactivity(P, ref, at(300), rho);
    samples.push({ cycle: cyc, form, pcm, reactivity300: rb });
  }
}
md.push('');
md.push('Decay heat is not modelled in v0.3, so the power after a large negative step falls faster than in a real core.');
md.push('');
json.samples = samples;

const outDir = fileURLToPath(new URL('../results/', import.meta.url));
mkdirSync(outDir, { recursive: true });
writeFileSync(outDir + 'feedback_validation.md', md.join('\n'), { encoding: 'utf-8' });
writeFileSync(outDir + 'feedback_validation.json', JSON.stringify(json, null, 2), { encoding: 'utf-8' });
console.log(md.join('\n'));
console.log(`Written to ${outDir}`);
