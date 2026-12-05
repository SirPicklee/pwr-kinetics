/**
 * v0.2 validation: Ganapol (2024) point-kinetics benchmarks and a tolerance study.
 *
 * For each case, runs TR-BDF2 at rtol = 1e-4 ... 1e-10 and reports the error
 * against the 12-place reference values, the number of steps, and the observed
 * error-vs-tolerance slope. Also checks how the small stable-period bias seen
 * in v0.1 scales with rtol. Writes results/benchmark_ganapol.{md,json}.
 *
 * Run: npm run validate
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GANAPOL_CASES } from '../src/benchmarks/ganapol2024.ts';
import { KEEPIN_U235_THERMAL, dollarsToRho } from '../src/core/constants.ts';
import { stepResponse } from '../src/core/inhour.ts';
import { equilibriumState, pointKinetics } from '../src/core/kinetics.ts';
import { solveTRBDF2 } from '../src/core/solver.ts';

const RTOLS = [1e-4, 1e-5, 1e-6, 1e-7, 1e-8, 1e-9, 1e-10];
const ATOL = 1e-14;

/** Least-squares slope of log10(y) against log10(x). */
function logSlope(xs: number[], ys: number[]): number {
  const lx = xs.map(Math.log10);
  const ly = ys.map(Math.log10);
  const mx = lx.reduce((a, b) => a + b, 0) / lx.length;
  const my = ly.reduce((a, b) => a + b, 0) / ly.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < lx.length; i++) {
    num += (lx[i] - mx) * (ly[i] - my);
    den += (lx[i] - mx) ** 2;
  }
  return num / den;
}

const md: string[] = [];
const json: Record<string, unknown> = { rtols: RTOLS, atol: ATOL, cases: [] as unknown[] };
md.push('# v0.2 — Ganapol (2024) point-kinetics benchmarks');
md.push('');
md.push('Reference: B. D. Ganapol, *A Precision Benchmark Suite for Nuclear Reactor Point Kinetics');
md.push('Equations via Converged Accelerated Taylor Series (CATS)*, Nucl. Sci. Eng. 198 (2024)');
md.push('1497–1533, arXiv:2406.11822. Reference values are the 12-place BEFD/CATS results.');
md.push('');

for (const c of GANAPOL_CASES) {
  const tEval = c.reference.map((r) => r[0]);
  const tEnd = tEval.at(-1)!;
  md.push(`## ${c.title} (${c.source})`);
  md.push('');
  if (c.note) {
    md.push(`> Note: ${c.note}`);
    md.push('');
  }

  // Point-by-point comparison at rtol = 1e-8, plus the exact solution where one exists.
  const exact = c.stepRho !== undefined ? stepResponse(c.stepRho, c.params) : undefined;
  const sol8 = solveTRBDF2(pointKinetics(c.params, c.program.rho), 0, equilibriumState(c.params), tEnd, {
    rtol: 1e-8,
    atol: ATOL,
    tEval,
    breakpoints: c.program.breakpoints,
  });
  md.push(
    exact
      ? '| t [s] | reference | exact (inhour) | rel. diff exact | TR-BDF2 (rtol 1e-8) | rel. diff TR-BDF2 |'
      : '| t [s] | reference | TR-BDF2 (rtol 1e-8) | rel. diff |',
  );
  md.push(exact ? '|---:|---:|---:|---:|---:|---:|' : '|---:|---:|---:|---:|');
  const points = c.reference.map(([t, ref], k) => {
    const num = sol8.y[k][0];
    const ex = exact?.n(t);
    const row = exact
      ? `| ${t} | ${ref.toPrecision(13)} | ${ex!.toPrecision(13)} | ${(ex! / ref - 1).toExponential(2)} | ${num.toPrecision(10)} | ${(num / ref - 1).toExponential(2)} |`
      : `| ${t} | ${ref.toPrecision(13)} | ${num.toPrecision(10)} | ${(num / ref - 1).toExponential(2)} |`;
    md.push(row);
    return { t, ref, exact: ex, trbdf2: num };
  });
  md.push('');

  // Tolerance study.
  const study = RTOLS.map((rtol) => {
    const t0 = performance.now();
    const sol = solveTRBDF2(pointKinetics(c.params, c.program.rho), 0, equilibriumState(c.params), tEnd, {
      rtol,
      atol: ATOL,
      tEval,
      breakpoints: c.program.breakpoints,
    });
    const ms = performance.now() - t0;
    let maxErr = 0;
    sol.t.forEach((_t, k) => (maxErr = Math.max(maxErr, Math.abs(sol.y[k][0] / c.reference[k][1] - 1))));
    return { rtol, maxErr, steps: sol.stats.accepted, rejected: sol.stats.rejected, ms };
  });
  const slope = logSlope(
    study.map((s) => s.rtol),
    study.map((s) => s.maxErr),
  );
  const stepSlope = logSlope(
    study.map((s) => s.rtol),
    study.map((s) => s.steps),
  );
  md.push('| rtol | max rel. error | steps (rej.) | time [ms] |');
  md.push('|---:|---:|---:|---:|');
  for (const s of study) {
    md.push(`| ${s.rtol.toExponential(0)} | ${s.maxErr.toExponential(2)} | ${s.steps} (${s.rejected}) | ${s.ms.toFixed(1)} |`);
  }
  md.push('');
  md.push(`Observed scaling: error ∝ rtol^${slope.toFixed(2)}, steps ∝ rtol^${stepSlope.toFixed(2)}.`);
  md.push('');
  (json.cases as unknown[]).push({ id: c.id, title: c.title, source: c.source, note: c.note, points, study, slope, stepSlope });
}

// Stable-period bias vs rtol (v0.1 showed -1.3e-6 at rtol = 1e-8).
{
  const P = KEEPIN_U235_THERMAL;
  const rho = dollarsToRho(0.2, P);
  const ex = stepResponse(rho, P);
  const w1 = ex.roots[0];
  const ta = Math.log(1e6) / (w1 - ex.roots[1]);
  const tb = ta + 2 / w1;
  const rows = RTOLS.map((rtol) => {
    const sol = solveTRBDF2(pointKinetics(P, () => rho), 0, equilibriumState(P), tb, {
      rtol,
      atol: 1e-10,
      tEval: [ta, tb],
    });
    const periodSim = (tb - ta) / Math.log(sol.y[1][0] / sol.y[0][0]);
    return { rtol, relDiff: periodSim * w1 - 1 };
  });
  const slope = logSlope(
    rows.map((r) => r.rtol),
    rows.map((r) => Math.abs(r.relDiff)),
  );
  md.push('## Stable-period bias vs tolerance (Keepin U-235, +$0.2)');
  md.push('');
  md.push(`Inhour period: ${(1 / w1).toFixed(6)} s.`);
  md.push('');
  md.push('| rtol | rel. diff of simulated period |');
  md.push('|---:|---:|');
  for (const r of rows) md.push(`| ${r.rtol.toExponential(0)} | ${r.relDiff.toExponential(2)} |`);
  md.push('');
  md.push(`Observed scaling: |bias| ∝ rtol^${slope.toFixed(2)}.`);
  md.push('');
  json.periodBias = { rows, slope };
}

md.push('Expected scaling for a second-order method with a local error estimate of order h^3:');
md.push('step size ∝ rtol^(1/3), global error ∝ h^2 ∝ rtol^(2/3), steps ∝ rtol^(-1/3).');
md.push('');

const outDir = fileURLToPath(new URL('../results/', import.meta.url));
mkdirSync(outDir, { recursive: true });
writeFileSync(outDir + 'benchmark_ganapol.md', md.join('\n'), { encoding: 'utf-8' });
writeFileSync(outDir + 'benchmark_ganapol.json', JSON.stringify(json, null, 2), { encoding: 'utf-8' });
console.log(md.join('\n'));
console.log(`Written to ${outDir}`);
