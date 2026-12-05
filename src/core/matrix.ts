/**
 * Small dense matrix toolkit for control design (row-major Float64Array, n x m).
 */

import { luFactor, luSolve } from './linalg.ts';

export interface Mat {
  rows: number;
  cols: number;
  data: Float64Array;
}

export function zeros(rows: number, cols: number): Mat {
  return { rows, cols, data: new Float64Array(rows * cols) };
}

export function eye(n: number): Mat {
  const m = zeros(n, n);
  for (let i = 0; i < n; i++) m.data[i * n + i] = 1;
  return m;
}

export function fromRows(rows: number[][]): Mat {
  const m = zeros(rows.length, rows[0].length);
  rows.forEach((r, i) => r.forEach((v, j) => (m.data[i * m.cols + j] = v)));
  return m;
}

export function get(m: Mat, i: number, j: number): number {
  return m.data[i * m.cols + j];
}

export function set(m: Mat, i: number, j: number, v: number): void {
  m.data[i * m.cols + j] = v;
}

export function copy(m: Mat): Mat {
  return { rows: m.rows, cols: m.cols, data: Float64Array.from(m.data) };
}

export function add(a: Mat, b: Mat, sb = 1): Mat {
  const c = copy(a);
  for (let i = 0; i < c.data.length; i++) c.data[i] += sb * b.data[i];
  return c;
}

export function scale(a: Mat, s: number): Mat {
  const c = copy(a);
  for (let i = 0; i < c.data.length; i++) c.data[i] *= s;
  return c;
}

export function mul(a: Mat, b: Mat): Mat {
  if (a.cols !== b.rows) throw new Error('mul: dimension mismatch');
  const c = zeros(a.rows, b.cols);
  for (let i = 0; i < a.rows; i++) {
    for (let k = 0; k < a.cols; k++) {
      const aik = a.data[i * a.cols + k];
      if (aik === 0) continue;
      for (let j = 0; j < b.cols; j++) c.data[i * c.cols + j] += aik * b.data[k * b.cols + j];
    }
  }
  return c;
}

export function transpose(a: Mat): Mat {
  const t = zeros(a.cols, a.rows);
  for (let i = 0; i < a.rows; i++) for (let j = 0; j < a.cols; j++) t.data[j * a.rows + i] = a.data[i * a.cols + j];
  return t;
}

/** Solve A X = B for X (A square). */
export function solve(a: Mat, b: Mat): Mat {
  const n = a.rows;
  if (a.cols !== n || b.rows !== n) throw new Error('solve: dimension mismatch');
  const lu = Float64Array.from(a.data);
  const piv = new Int32Array(n);
  luFactor(lu, n, piv);
  const x = zeros(n, b.cols);
  const col = new Float64Array(n);
  for (let j = 0; j < b.cols; j++) {
    for (let i = 0; i < n; i++) col[i] = b.data[i * b.cols + j];
    luSolve(lu, n, piv, col);
    for (let i = 0; i < n; i++) x.data[i * b.cols + j] = col[i];
  }
  return x;
}

export function normInf(a: Mat): number {
  let best = 0;
  for (let i = 0; i < a.rows; i++) {
    let s = 0;
    for (let j = 0; j < a.cols; j++) s += Math.abs(a.data[i * a.cols + j]);
    best = Math.max(best, s);
  }
  return best;
}

export function maxAbs(a: Mat): number {
  let m = 0;
  for (const v of a.data) m = Math.max(m, Math.abs(v));
  return m;
}

/** Matrix exponential by scaling and squaring with a [6/6] Pade approximant. */
export function expm(a: Mat): Mat {
  const n = a.rows;
  const nrm = normInf(a);
  const s = nrm > 0.5 ? Math.max(0, Math.ceil(Math.log2(nrm / 0.5))) : 0;
  const A = scale(a, 2 ** -s);
  const c = [1, 1 / 2, 5 / 44, 1 / 66, 1 / 792, 1 / 15840, 1 / 665280];
  let X = eye(n);
  let N = eye(n);
  let D = eye(n);
  for (let k = 1; k < c.length; k++) {
    X = mul(A, X);
    N = add(N, X, c[k]);
    D = add(D, X, (k % 2 === 0 ? 1 : -1) * c[k]);
  }
  let E = solve(D, N);
  for (let k = 0; k < s; k++) E = mul(E, E);
  return E;
}

/** Zero-order-hold discretisation: Ad = e^{A T}, Bd = int_0^T e^{A s} ds B. */
export function c2d(A: Mat, B: Mat, T: number): { Ad: Mat; Bd: Mat } {
  const n = A.rows;
  const m = B.cols;
  const M = zeros(n + m, n + m);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) set(M, i, j, get(A, i, j) * T);
    for (let j = 0; j < m; j++) set(M, i, n + j, get(B, i, j) * T);
  }
  const E = expm(M);
  const Ad = zeros(n, n);
  const Bd = zeros(n, m);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) set(Ad, i, j, get(E, i, j));
    for (let j = 0; j < m; j++) set(Bd, i, j, get(E, i, n + j));
  }
  return { Ad, Bd };
}

/**
 * Discrete algebraic Riccati equation
 *   P = A'PA - A'PB (R + B'PB)^{-1} B'PA + Q
 * by the structure-preserving doubling algorithm (quadratic convergence).
 */
export function dare(A: Mat, B: Mat, Q: Mat, R: Mat, maxIter = 100, tol = 1e-13): { P: Mat; iterations: number } {
  const n = A.rows;
  let Ak = copy(A);
  let Gk = mul(B, solve(R, transpose(B)));
  let Hk = copy(Q);
  const I = eye(n);
  for (let it = 1; it <= maxIter; it++) {
    const W = add(I, mul(Gk, Hk));
    const WinvA = solve(W, Ak);
    const WinvG = solve(W, Gk);
    const AkT = transpose(Ak);
    const Gn = add(Gk, mul(mul(Ak, WinvG), AkT));
    const Hn = add(Hk, mul(mul(AkT, Hk), WinvA));
    const An = mul(Ak, WinvA);
    const change = maxAbs(add(Hn, Hk, -1)) / Math.max(1, maxAbs(Hn));
    Ak = An;
    Gk = Gn;
    Hk = Hn;
    if (change < tol) return { P: symmetrize(Hk), iterations: it };
  }
  throw new Error('dare: no convergence');
}

function symmetrize(P: Mat): Mat {
  const S = copy(P);
  for (let i = 0; i < P.rows; i++) {
    for (let j = 0; j < i; j++) {
      const v = 0.5 * (get(P, i, j) + get(P, j, i));
      set(S, i, j, v);
      set(S, j, i, v);
    }
  }
  return S;
}

/** LQR gain K = (R + B'PB)^{-1} B'PA, control u = -K x. */
export function dlqrGain(A: Mat, B: Mat, P: Mat, R: Mat): Mat {
  const BtP = mul(transpose(B), P);
  return solve(add(R, mul(BtP, B)), mul(BtP, A));
}

/** Relative residual of the DARE for a given P. */
export function dareResidual(A: Mat, B: Mat, Q: Mat, R: Mat, P: Mat): number {
  const AtP = mul(transpose(A), P);
  const K = dlqrGain(A, B, P, R);
  const rhs = add(add(mul(AtP, A), mul(mul(AtP, B), K), -1), Q);
  return maxAbs(add(rhs, P, -1)) / Math.max(1, maxAbs(P));
}

/**
 * Spectral radius estimate ||M^k||^(1/k) with k = 2^24 by repeated squaring.
 * A large k suppresses the polynomial growth of Jordan blocks (e.g. chained
 * integrators), which otherwise inflates the estimate above 1.
 */
export function spectralRadius(M: Mat, k = 2 ** 24): number {
  let X = copy(M);
  let logScale = 0;
  let steps = 1;
  while (steps < k) {
    X = mul(X, X);
    steps *= 2;
    const s = maxAbs(X);
    if (s === 0) return 0;
    X = scale(X, 1 / s);
    logScale = 2 * logScale + Math.log(s);
  }
  return Math.exp((logScale + Math.log(maxAbs(X))) / steps);
}
