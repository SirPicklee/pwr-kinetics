import { describe, expect, it } from 'vitest';
import { luFactor, luSolve } from '../src/core/linalg.ts';

describe('dense LU', () => {
  it('solves a pivoting-sensitive system to round-off', () => {
    const n = 4;
    const A = [
      [1e-12, 2, 3, 4],
      [5, 6, 7, 8],
      [9, 10, 12, 12],
      [13, 14, 15, 17],
    ];
    const x = [1, -2, 3, -4];
    const b = A.map((row) => row.reduce((s, a, j) => s + a * x[j], 0));
    const lu = Float64Array.from(A.flat());
    const piv = new Int32Array(n);
    luFactor(lu, n, piv);
    const sol = Float64Array.from(b);
    luSolve(lu, n, piv, sol);
    for (let i = 0; i < n; i++) expect(sol[i]).toBeCloseTo(x[i], 10);
  });

  it('rejects a singular matrix', () => {
    const lu = Float64Array.from([1, 2, 2, 4]);
    expect(() => luFactor(lu, 2, new Int32Array(2))).toThrow(/singular/);
  });
});
