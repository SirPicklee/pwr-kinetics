/**
 * v0.1 validation: reactivity steps from critical equilibrium.
 *
 * Compares the TR-BDF2 solution of the six-group point-kinetics equations
 * with the exact (inhour-root) solution, checks the stable period and
 * the prompt-jump approximation. Writes results/step_validation.{md,json}.
 *
 * Run: npm run validate
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { KEEPIN_U235_THERMAL as P, betaTotal, dollarsToRho, PCM } from '../src/core/constants.ts';
import { equilibriumState, pointKinetics } from '../src/core/kinetics.ts';
import { promptJumpRatio, stepResponse } from '../src/core/inhour.ts';
import { solveTRBDF2 } from '../src/core/solver.ts';

const RTOL = 1e-8;
const ATOL = 1e-10;
const beta = betaTotal(P);

interface Row {
  dollars: number;
  rhoPcm: number;
  omega1: number;
  periodInhour: number;
  promptRoot: number;
  promptJump: number | null;
  delayedAmplitudeSum: number;
  tEnd: number;
  maxRelError: number;
  steps: number;
  rejected: number;
  ms: number;
}

const cases: [number, number][] = [
  [-2, 10],
  [-1, 10],
  [-0.5, 10],
  [-0.1, 10],
  [0.1, 10],
  [0.5, 10],
  [0.9, 10],
  [1.2, 0.2],
];

const rows: Row[] = [];
for (const [dollars, tEnd] of cases) {
  const rho = dollarsToRho(dollars, P);
  const exact = stepResponse(rho, P);
  const tEval = Array.from({ length: 500 }, (_, k) => (tEnd * (k + 1)) / 500);
  const t0 = performance.now();
  const sol = solveTRBDF2(pointKinetics(P, () => rho), 0, equilibriumState(P), tEnd, {
    rtol: RTOL,
    atol: ATOL,
    tEval,
  });
  const ms = performance.now() - t0;
  let maxRelError = 0;
  sol.t.forEach((t, k) => {
    maxRelError = Math.max(maxRelError, Math.abs(sol.y[k][0] / exact.n(t) - 1));
  });
  rows.push({
    dollars,
    rhoPcm: rho / PCM,
    omega1: exact.roots[0],
    periodInhour: 1 / exact.roots[0],
    promptRoot: exact.roots.at(-1)!,
    promptJump: rho < beta ? promptJumpRatio(rho, P) : null,
    delayedAmplitudeSum: exact.amplitudes.slice(0, -1).reduce((a, b) => a + b, 0),
    tEnd,
    maxRelError,
    steps: sol.stats.accepted,
    rejected: sol.stats.rejected,
    ms,
  });
}

// Stable period measured from the simulation, late in the transient.
const periodCases = [0.05, 0.2, 0.5];
const periodRows = periodCases.map((dollars) => {
  const rho = dollarsToRho(dollars, P);
  const exact = stepResponse(rho, P);
  const w1 = exact.roots[0];
  const w2 = exact.roots[1];
  // Window where the second mode is below 1e-6 of the first.
  const ta = Math.log(1e6) / (w1 - w2);
  const tb = ta + 2 / w1;
  const sol = solveTRBDF2(pointKinetics(P, () => rho), 0, equilibriumState(P), tb, {
    rtol: RTOL,
    atol: ATOL,
    tEval: [ta, tb],
  });
  const periodSim = (tb - ta) / Math.log(sol.y[1][0] / sol.y[0][0]);
  return { dollars, window: [ta, tb], periodInhour: 1 / w1, periodSim, relDiff: periodSim * w1 - 1 };
});

const f = (x: number, d = 4) => (Math.abs(x) >= 1e4 || (Math.abs(x) < 1e-3 && x !== 0) ? x.toExponential(d - 1) : x.toFixed(d));

const md: string[] = [];
md.push('# v0.1 — Reactivity step validation');
md.push('');
md.push(`Keepin six-group U-235 data, beta = ${beta.toFixed(6)}, Lambda = ${P.genTime} s.`);
md.push(`TR-BDF2, rtol = ${RTOL}, atol = ${ATOL}; error measured at 500 points against the exact inhour solution.`);
md.push('');
md.push('## Step response vs exact solution');
md.push('');
md.push('| rho [$] | rho [pcm] | omega_1 [1/s] | period [s] | prompt root [1/s] | prompt jump b/(b-rho) | sum of delayed amplitudes | t_end [s] | max rel. error | steps (rej.) | time [ms] |');
md.push('|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const r of rows) {
  md.push(
    `| ${r.dollars} | ${r.rhoPcm.toFixed(1)} | ${f(r.omega1, 6)} | ${f(r.periodInhour, 5)} | ${f(r.promptRoot, 5)} | ${
      r.promptJump === null ? '—' : f(r.promptJump, 5)
    } | ${r.promptJump === null ? '—' : f(r.delayedAmplitudeSum, 5)} | ${r.tEnd} | ${r.maxRelError.toExponential(2)} | ${r.steps} (${r.rejected}) | ${r.ms.toFixed(0)} |`,
  );
}
md.push('');
md.push('## Stable period: simulation vs inhour');
md.push('');
md.push('| rho [$] | window [s] | inhour period [s] | simulated period [s] | rel. diff |');
md.push('|---:|---:|---:|---:|---:|');
for (const r of periodRows) {
  md.push(
    `| ${r.dollars} | ${r.window[0].toFixed(1)}–${r.window[1].toFixed(1)} | ${r.periodInhour.toFixed(6)} | ${r.periodSim.toFixed(6)} | ${r.relDiff.toExponential(2)} |`,
  );
}
md.push('');
md.push('Notes: the prompt-jump ratio is compared with the sum of the six delayed-mode amplitudes,');
md.push('which is what the power settles to right after the prompt transient. The approximation');
md.push('degrades as rho approaches beta and is undefined at and above prompt critical.');
md.push('');

const outDir = fileURLToPath(new URL('../results/', import.meta.url));
mkdirSync(outDir, { recursive: true });
writeFileSync(outDir + 'step_validation.md', md.join('\n'), { encoding: 'utf-8' });
writeFileSync(
  outDir + 'step_validation.json',
  JSON.stringify({ params: { ...P, betaTotal: beta }, rtol: RTOL, atol: ATOL, rows, periodRows }, null, 2),
  { encoding: 'utf-8' },
);
console.log(md.join('\n'));
console.log(`Written to ${outDir}`);
