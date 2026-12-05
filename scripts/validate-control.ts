/**
 * v0.5 validation: primary-loop model, linearisation, LQR design and closed-loop
 * load-following with the tuned rate (P) controller and the LQR.
 * Writes results/control.{md,json}.
 *
 * Run: npm run validate
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PCM } from '../src/core/constants.ts';
import {
  controlPlant,
  designLqr,
  loadProfile,
  lqrController,
  piController,
  ROD_RATE_MAX,
  runControlled,
  SAMPLE_TIME,
  TAVG_NO_LOAD,
  tavgProgram,
  TUNED,
  type ControlledResult,
  type ControlledSpec,
} from '../src/core/control.ts';
import type { CyclePoint } from '../src/core/feedback.ts';
import { c2d, get, set, zeros } from '../src/core/matrix.ts';
import { plantLayout, plantSteadyStateAt, plantSystem } from '../src/core/plant.ts';
import { solveTRBDF2 } from '../src/core/solver.ts';

const md: string[] = [];
const json: Record<string, unknown> = {};
const KtoF = (k: number) => ((k - 273.15) * 9) / 5 + 32;
md.push('# v0.5 — Primary loop, rod control and load following');
md.push('');

// 1. Model data.
{
  const cp = controlPlant('BOC');
  md.push('## Primary loop and T_avg programme');
  md.push('');
  md.push('| quantity | value | origin |');
  md.push('|---|---:|---|');
  md.push(`| loop heat capacity C_L | ${(cp.plant.loop!.C / 1e6).toFixed(0)} MJ/K | RCS volume 11 293 ft³ (Table 11-1) minus core, assumed ρ = 705 kg/m³ |`);
  md.push(`| loop time constant C_L / W | ${(cp.plant.loop!.C / cp.plant.thermal.W).toFixed(2)} s | derived |`);
  md.push(`| T_avg at no load | ${TAVG_NO_LOAD.toFixed(2)} K (557 °F) | assumed (typical Westinghouse) |`);
  md.push(`| T_avg at full load | ${cp.tavgFull.toFixed(2)} K (${KtoF(cp.tavgFull).toFixed(1)} °F) | model (Table 4-1) |`);
  md.push(`| rod reactivity rate limit | ${(ROD_RATE_MAX / PCM).toFixed(1)} pcm/s | assumed (72 steps/min × ~5 pcm/step) |`);
  md.push(`| controller sample time | ${SAMPLE_TIME} s | design choice |`);
  md.push('');
}

// 2. Linearisation check: open loop (rods fixed), 0.5 % load step, linear vs nonlinear.
{
  const cp = controlPlant('EOC');
  const p = cp.plant;
  const L = plantLayout(p);
  const load0 = 1;
  const dL = -0.005;
  const ss = plantSteadyStateAt(p, load0, tavgProgram(cp, load0), cp.ref);
  const sysLin = plantSystem(p, { rhoExt: () => ss.rhoRod, loadDemand: () => load0 }, cp.ref);
  const n = sysLin.dim;
  const Jp = new Float64Array(n * n);
  sysLin.jacobian(0, ss.y, Jp);
  const A = zeros(n, n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) set(A, i, j, Jp[i * n + j]);
  const B = zeros(n, 1);
  set(B, L.Tin, 0, -p.thermal.P0 / p.loop!.C); // d(T_in)'/dL
  const T = 1;
  const { Ad, Bd } = c2d(A, B, T);
  let x = new Float64Array(n);
  const tEnd = 300;
  const tEval = Array.from({ length: tEnd / T }, (_, k) => (k + 1) * T);
  const sol = solveTRBDF2(plantSystem(p, { rhoExt: () => ss.rhoRod, loadDemand: () => load0 + dL }, cp.ref), 0, ss.y, tEnd, {
    rtol: 1e-9,
    atol: 1e-12,
    tEval,
  });
  let maxDev = 0;
  let maxDiff = 0;
  let maxDevN = 0;
  let maxDiffN = 0;
  for (let k = 0; k < tEval.length; k++) {
    const xn = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = get(Bd, i, 0) * dL;
      for (let j = 0; j < n; j++) s += get(Ad, i, j) * x[j];
      xn[i] = s;
    }
    x = xn;
    const dTm = sol.y[k][L.Tm] - ss.y[L.Tm];
    const dn = sol.y[k][0] - ss.y[0];
    maxDev = Math.max(maxDev, Math.abs(dTm));
    maxDiff = Math.max(maxDiff, Math.abs(dTm - x[L.Tm]));
    maxDevN = Math.max(maxDevN, Math.abs(dn));
    maxDiffN = Math.max(maxDiffN, Math.abs(dn - x[0]));
  }
  md.push('## Linearisation check (EOC, rods fixed, −0.5 % load step, 0–300 s)');
  md.push('');
  md.push('| quantity | max deviation (nonlinear) | max |nonlinear − linear| | ratio |');
  md.push('|---|---:|---:|---:|');
  md.push(`| T_avg [K] | ${maxDev.toFixed(4)} | ${maxDiff.toExponential(2)} | ${(maxDiff / maxDev).toExponential(2)} |`);
  md.push(`| fission power [–] | ${maxDevN.toExponential(3)} | ${maxDiffN.toExponential(2)} | ${(maxDiffN / maxDevN).toExponential(2)} |`);
  md.push('');
  md.push('The linear model is the analytic Jacobian discretised exactly (zero-order hold, 1 s); the residual');
  md.push('difference is second order in the perturbation.');
  md.push('');
  json.linearisation = { maxDev, maxDiff, maxDevN, maxDiffN };
}

// 3. LQR designs.
const designsBy: Record<CyclePoint, ReturnType<typeof designLqr>[]> = { BOC: [], EOC: [] };
md.push('## LQR designs (discrete, Ts = 0.5 s, doubling algorithm)');
md.push('');
md.push(`Weights: e0 = ${TUNED.lqr.e0} K, z0 = ${TUNED.lqr.z0} K·s, u0 = ${(TUNED.lqr.u0 / PCM).toFixed(0)} pcm/s (z0 tuned on the same cost as the rate controller).`);
md.push('');
md.push('| cycle | load | Riccati iterations | relative residual | closed-loop spectral radius | gain on T_avg [pcm/s per K] | gain on rod reactivity [1/s] |');
md.push('|---|---:|---:|---:|---:|---:|---:|');
for (const cyc of ['BOC', 'EOC'] as const) {
  const cp = controlPlant(cyc);
  const L = plantLayout(cp.plant);
  for (const load of [0.5, 0.75, 1]) {
    const d = designLqr(cp, load, TUNED.lqr);
    designsBy[cyc].push(d);
    md.push(`| ${cyc} | ${load} | ${d.iterations} | ${d.residual.toExponential(2)} | ${d.closedLoopRadius.toFixed(8)} | ${(-d.K[L.Tm] / PCM).toFixed(3)} | ${(-d.K[L.dim]).toFixed(4)} |`);
  }
}
md.push('');
md.push('The closed-loop spectral radius is set by the slowest decay-heat group (λ = 10⁻⁶ /s), which the rods cannot');
md.push('influence; it is below 1 in every design.');
md.push('');

// 4. Closed-loop transients.
const specs: ControlledSpec[] = [
  {
    id: 'step-10',
    title: '10 % step load decrease at t = 10 s',
    tEnd: 900,
    dtOut: 1,
    load: loadProfile([[0, 1], [10, 1], [10.0001, 0.9]]),
  },
  {
    id: 'load-follow',
    title: 'Load follow 100 → 50 → 100 % at 5 %/min (hold 20 min)',
    tEnd: 3600,
    dtOut: 5,
    load: loadProfile([[0, 1], [60, 1], [660, 0.5], [1860, 0.5], [2460, 1]]),
  },
];
md.push('## Closed-loop transients');
md.push('');
md.push(`Rate controller: u = −Kp·(T_avg − T_ref), Kp = ${(TUNED.pi.Kp / PCM).toFixed(2)} pcm/s per K (PI grid search gave Ki = 0).`);
md.push('Cost J = ∫ (e / 1 K)² + (u / u_max)² dt.');
md.push('');
md.push('| transient | cycle | control | max |T_avg − T_ref| [K] | final error [K] | cost J [s] | rod travel [pcm] | max |P − L| | steps | time [ms] |');
md.push('|---|---|---|---:|---:|---:|---:|---:|---:|---:|');
const series: unknown[] = [];
for (const spec of specs) {
  for (const cyc of ['BOC', 'EOC'] as const) {
    const cp = controlPlant(cyc);
    const runs: ControlledResult[] = [
      runControlled(cp, spec, null),
      runControlled(cp, spec, piController(TUNED.pi.Kp, TUNED.pi.Ki)),
      runControlled(cp, spec, lqrController(designsBy[cyc])),
    ];
    for (const r of runs) {
      const m = r.metrics;
      const name = r.controller === 'PI' ? 'rate (P)' : r.controller;
      md.push(`| ${spec.title} | ${cyc} | ${name} | ${m.maxAbsError.toFixed(3)} | ${m.finalError.toFixed(4)} | ${m.cost.toFixed(1)} | ${m.rodTravel.toFixed(0)} | ${m.maxPowerMismatch.toFixed(4)} | ${m.steps} | ${m.ms.toFixed(0)} |`);
      series.push({
        id: spec.id,
        cycle: cyc,
        controller: r.controller,
        t: r.t,
        load: r.load,
        thermal: r.thermal,
        Tavg: r.Tavg,
        Tref: r.Tref,
        Tin: r.Tin,
        rhoRodPcm: r.rhoRod.map((x) => x / PCM),
        uPcmPerS: r.u.map((x) => x / PCM),
      });
    }
  }
}
md.push('');
md.push('Notes: without rod control T_avg is held only by the temperature feedback, so it settles far from the');
md.push('programme (especially at BOC, where the moderator coefficient is almost zero). The LQR uses the full');
md.push('state, including the precursor and decay-heat states, which cannot be measured in a plant; the rate');
md.push('controller uses only T_avg and the turbine load. Boron is not modelled, so the rods do all the work.');
md.push('');
json.transients = series;

const outDir = fileURLToPath(new URL('../results/', import.meta.url));
mkdirSync(outDir, { recursive: true });
writeFileSync(outDir + 'control.md', md.join('\n'), { encoding: 'utf-8' });
writeFileSync(outDir + 'control.json', JSON.stringify(json), { encoding: 'utf-8' });
console.log(md.join('\n'));
console.log(`Written to ${outDir}`);
