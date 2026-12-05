/**
 * Fits exponential decay-heat groups to the Way-Wigner formula for
 * infinite prior operation, P_d/P0 = 0.0622 t^-0.2, over 1 s ... 1e5 s (the formula
 * is not meant for t < 1 s, where t^-0.2 diverges).
 *
 * The decay constants are fixed (log-spaced, ratio 10); the group fractions
 * a_j come from a weighted linear least-squares fit of the relative error.
 * The result is pasted into src/core/decayHeat.ts.
 *
 * Run: node scripts/fit-decay-heat.ts
 */

import { luFactor, luSolve } from '../src/core/linalg.ts';

const WW = 0.0622;
const lambdas = Array.from({ length: 7 }, (_, j) => 10 ** -j);
const ts = Array.from({ length: 400 }, (_, k) => 10 ** ((5 * k) / 399));

const m = lambdas.length;
const A = new Float64Array(m * m);
const b = new Float64Array(m);
for (const t of ts) {
  const f = WW * t ** -0.2;
  const row = lambdas.map((l) => Math.exp(-l * t) / f); // relative-error weighting
  for (let i = 0; i < m; i++) {
    b[i] += row[i];
    for (let j = 0; j < m; j++) A[i * m + j] += row[i] * row[j];
  }
}
const piv = new Int32Array(m);
luFactor(A, m, piv);
luSolve(A, m, piv, b);
const a = Array.from(b);

let maxErr = 0;
for (const t of ts) {
  const fit = a.reduce((s, aj, j) => s + aj * Math.exp(-lambdas[j] * t), 0);
  maxErr = Math.max(maxErr, Math.abs(fit / (WW * t ** -0.2) - 1));
}
console.log('lambda [1/s] and fraction a_j:');
lambdas.forEach((l, j) => console.log(`  [${l.toExponential(6)}, ${a[j].toExponential(6)}],`));
console.log(`sum a_j = ${a.reduce((s, x) => s + x, 0).toFixed(6)}`);
console.log(`max relative deviation from Way-Wigner on 1 s - 1e5 s: ${maxErr.toExponential(2)}`);
console.log(`all fractions positive: ${a.every((x) => x > 0)}`);
