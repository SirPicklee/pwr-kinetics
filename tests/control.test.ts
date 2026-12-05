import { describe, expect, it } from 'vitest';
import {
  controlPlant,
  designLqr,
  loadProfile,
  lqrController,
  piController,
  ROD_RATE_MAX,
  runControlled,
  TUNED,
} from '../src/core/control.ts';
import { c2d, dare, expm, fromRows, get } from '../src/core/matrix.ts';
import { plantLayout, plantSteadyStateAt, plantSystem } from '../src/core/plant.ts';
import { solveTRBDF2 } from '../src/core/solver.ts';

describe('matrix toolkit', () => {
  it('expm is exact for diagonal and nilpotent matrices', () => {
    const D = expm(fromRows([[-2, 0], [0, 3]]));
    expect(get(D, 0, 0)).toBeCloseTo(Math.exp(-2), 13);
    expect(get(D, 1, 1) / Math.exp(3)).toBeCloseTo(1, 13);
    const N = expm(fromRows([[0, 5], [0, 0]]));
    expect(get(N, 0, 1)).toBeCloseTo(5, 13);
    expect(get(N, 1, 0)).toBe(0);
  });

  it('c2d reproduces the scalar zero-order hold', () => {
    const a = -0.7;
    const b = 2;
    const T = 0.5;
    const { Ad, Bd } = c2d(fromRows([[a]]), fromRows([[b]]), T);
    expect(get(Ad, 0, 0)).toBeCloseTo(Math.exp(a * T), 14);
    expect(get(Bd, 0, 0)).toBeCloseTo(((Math.exp(a * T) - 1) / a) * b, 14);
  });

  it('dare matches the scalar closed form', () => {
    const [a, b, q, r] = [1.2, 0.5, 2, 0.3];
    // p = a^2 p - a^2 b^2 p^2/(r + b^2 p) + q  ->  b^2 p^2 + (r - a^2 r - q b^2) p - q r = 0
    const A2 = b * b;
    const B1 = r - a * a * r - q * b * b;
    const p = (-B1 + Math.sqrt(B1 * B1 + 4 * A2 * q * r)) / (2 * A2);
    const sol = dare(fromRows([[a]]), fromRows([[b]]), fromRows([[q]]), fromRows([[r]]));
    expect(get(sol.P, 0, 0) / p).toBeCloseTo(1, 12);
  });
});

describe('primary-loop plant', () => {
  const cp = controlPlant('EOC');
  const L = plantLayout(cp.plant);

  it('holds a part-load steady state and has a correct Jacobian', () => {
    const ss = plantSteadyStateAt(cp.plant, 0.6, 575, cp.ref);
    const sys = plantSystem(cp.plant, { rhoExt: () => ss.rhoRod, loadDemand: () => 0.6 }, cp.ref);
    const sol = solveTRBDF2(sys, 0, ss.y, 300, { rtol: 1e-9, atol: 1e-12 });
    const last = sol.y.at(-1)!;
    for (let i = 0; i < L.dim; i++) expect(Math.abs(last[i] / ss.y[i] - 1)).toBeLessThan(1e-9);

    const y = Float64Array.from(ss.y);
    y[0] = 0.7;
    y[L.Tin] += 3;
    const s2 = plantSystem(cp.plant, { rhoExt: () => ss.rhoRod + 1e-4, loadDemand: () => 0.5 }, cp.ref);
    const n = s2.dim;
    const J = new Float64Array(n * n);
    s2.jacobian(0, y, J);
    const fp = new Float64Array(n);
    const fm = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      const h = 1e-6 * Math.max(1, Math.abs(y[j]));
      const a = Float64Array.from(y);
      const b = Float64Array.from(y);
      a[j] += h;
      b[j] -= h;
      s2.rhs(0, a, fp);
      s2.rhs(0, b, fm);
      for (let i = 0; i < n; i++) {
        expect(Math.abs((fp[i] - fm[i]) / (2 * h) - J[i * n + j])).toBeLessThan(1e-6 * Math.max(1, Math.abs(J[i * n + j])));
      }
    }
  });

  it('LQR designs solve the Riccati equation and are closed-loop stable', () => {
    for (const load of [0.5, 0.75, 1]) {
      const d = designLqr(cp, load, TUNED.lqr);
      expect(d.residual).toBeLessThan(1e-10);
      expect(d.closedLoopRadius).toBeLessThan(1);
    }
  });
});

describe('closed-loop response to a 10 % step load decrease', () => {
  const spec = { id: 'step', title: '10 % step', tEnd: 600, load: loadProfile([[0, 1], [10, 1], [10.0001, 0.9]]), dtOut: 1 };
  const cp = controlPlant('BOC');
  const designs = [0.5, 0.75, 1].map((L) => designLqr(cp, L, TUNED.lqr));
  const pi = runControlled(cp, spec, piController(TUNED.pi.Kp, TUNED.pi.Ki));
  const lqr = runControlled(cp, spec, lqrController(designs));

  it('both controllers return T_avg to the programme and respect the rod-rate limit', () => {
    expect(Math.abs(pi.metrics.finalError)).toBeLessThan(0.1);
    expect(Math.abs(lqr.metrics.finalError)).toBeLessThan(0.01);
    for (const r of [pi, lqr]) for (const u of r.u) expect(Math.abs(u)).toBeLessThanOrEqual(ROD_RATE_MAX * (1 + 1e-12));
  });

  it('LQR attains a lower cost than the tuned rate controller', () => {
    expect(lqr.metrics.cost).toBeLessThan(pi.metrics.cost);
  });

  it('power settles at the new load (energy balance)', () => {
    expect(Math.abs(lqr.thermal.at(-1)! - 0.9)).toBeLessThan(1e-3);
  });
});
