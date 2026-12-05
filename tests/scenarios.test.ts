import { describe, expect, it } from 'vitest';
import { dollarsToRho, KEEPIN_U235_THERMAL, PCM, scaleBeta } from '../src/core/constants.ts';
import { decayFraction, totalFraction, WAY_WIGNER_FIT, wayWigner } from '../src/core/decayHeat.ts';
import { stepResponse } from '../src/core/inhour.ts';
import { equilibriumState, pointKinetics, pointKineticsAdiabatic } from '../src/core/kinetics.ts';
import { nordheimFuchs } from '../src/core/nordheimFuchs.ts';
import { plantLayout, plantSteadyState, plantSystem, thermalPowerFraction } from '../src/core/plant.ts';
import { integralWorth, rodTravel } from '../src/core/protection.ts';
import { pumpCoastdown, runScenario, scenarioPlant, standardScenarios } from '../src/core/scenario.ts';
import { solveTRBDF2 } from '../src/core/solver.ts';

describe('decay heat', () => {
  it('group fit follows Way-Wigner within 1.3 % from 1 s to 1e5 s', () => {
    for (let k = 0; k <= 50; k++) {
      const t = 10 ** (k / 10);
      expect(Math.abs(decayFraction(WAY_WIGNER_FIT, t) / wayWigner(t) - 1)).toBeLessThan(0.013);
    }
    expect(WAY_WIGNER_FIT.a.every((a) => a > 0)).toBe(true);
    expect(totalFraction(WAY_WIGNER_FIT)).toBeCloseTo(0.084154, 5);
  });

  it('plant with decay heat stays at its steady state and has a correct Jacobian', () => {
    const P = scenarioPlant('EOC');
    const { y, ref } = plantSteadyState(P);
    expect(thermalPowerFraction(P, y)).toBeCloseTo(1, 14);
    const sol = solveTRBDF2(plantSystem(P, { rhoExt: () => 0 }, ref), 0, y, 100, { rtol: 1e-8, atol: 1e-12 });
    const last = sol.y.at(-1)!;
    for (let i = 0; i < y.length; i++) expect(Math.abs(last[i] / y[i] - 1)).toBeLessThan(1e-9);

    const L = plantLayout(P);
    const yp = Float64Array.from(y);
    yp[0] = 0.4;
    yp[L.Tf] -= 50;
    yp[L.H0] *= 1.3;
    const sys = plantSystem(P, { rhoExt: () => -500 * PCM, flowFraction: () => 0.6 }, ref);
    const n = sys.dim;
    const J = new Float64Array(n * n);
    sys.jacobian(0, yp, J);
    const fp = new Float64Array(n);
    const fm = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      const h = 1e-6 * Math.max(1, Math.abs(yp[j]));
      const a = Float64Array.from(yp);
      const b = Float64Array.from(yp);
      a[j] += h;
      b[j] -= h;
      sys.rhs(0, a, fp);
      sys.rhs(0, b, fm);
      for (let i = 0; i < n; i++) {
        const fd = (fp[i] - fm[i]) / (2 * h);
        expect(Math.abs(fd - J[i * n + j])).toBeLessThan(1e-6 * Math.max(1, Math.abs(J[i * n + j])));
      }
    }
  });
});

describe('event location', () => {
  it('finds the time the power crosses a set point to 1e-7 s (exact inhour solution)', () => {
    const P = KEEPIN_U235_THERMAL;
    const rho = dollarsToRho(0.5, P);
    const exact = stepResponse(rho, P);
    const level = 2.5;
    let lo = 0.1;
    let hi = 10;
    for (let i = 0; i < 200; i++) {
      const mid = 0.5 * (lo + hi);
      if (exact.n(mid) < level) lo = mid;
      else hi = mid;
    }
    const sol = solveTRBDF2(pointKinetics(P, () => rho), 0, equilibriumState(P), 10, {
      rtol: 1e-10,
      atol: 1e-12,
      events: [(_t, y) => level - y[0]],
    });
    expect(sol.event).toBeDefined();
    expect(Math.abs(sol.event!.t - lo)).toBeLessThan(1e-7);
    expect(Math.abs(sol.event!.y[0] - level)).toBeLessThan(1e-6);
  });
});

describe('scram rods', () => {
  it('follows the normalised Catawba drop curve', () => {
    const Td = 2.2;
    expect(rodTravel(0.1 * Td, Td)).toBe(0);
    expect(rodTravel(1.1 * Td, Td)).toBeCloseTo(0.85, 12);
    expect(rodTravel(1.5 * Td, Td)).toBeCloseTo(1, 12);
    expect(integralWorth(0)).toBe(0);
    expect(integralWorth(0.5)).toBeCloseTo(0.5, 12);
    expect(integralWorth(1)).toBeCloseTo(1, 12);
    let prev = -1;
    for (let k = 0; k <= 400; k++) {
      const w = integralWorth(rodTravel((k / 400) * 2 * Td, Td));
      expect(w).toBeGreaterThanOrEqual(prev);
      prev = w;
    }
  });
});

describe('Nordheim-Fuchs prompt burst', () => {
  const B = 2.46e-3;
  const burst = (dollars: number) => {
    const beta = 0.0047;
    const P = scaleBeta(KEEPIN_U235_THERMAL, beta);
    const rho0 = dollars * beta;
    const nf = nordheimFuchs(rho0, beta, P.genTime, B);
    const tEnd = Math.log(1e12) / nf.alpha + 20 * nf.fwhm;
    const N = 20000;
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
    let a = kp;
    let b = kp;
    while (a > 0 && sol.y[a][0] > peak / 2) a--;
    while (b < N - 1 && sol.y[b][0] > peak / 2) b++;
    const ke = sol.t.findIndex((t) => t > sol.t[kp] + 5 * nf.fwhm);
    return { nf, peak, fwhm: sol.t[b] - sol.t[a], energy: sol.y[ke][P.beta.length + 1] };
  };

  it('agrees closely far above prompt critical ($3)', () => {
    const r = burst(3);
    expect(Math.abs(r.peak / r.nf.peakPower - 1)).toBeLessThan(0.005);
    expect(Math.abs(r.fwhm / r.nf.fwhm - 1)).toBeLessThan(0.01);
    expect(Math.abs(r.energy / r.nf.burstEnergy - 1)).toBeLessThan(0.02);
  });

  it('keeps the burst width near prompt critical ($1.45), where delayed neutrons add energy', () => {
    const r = burst(1.45);
    expect(Math.abs(r.fwhm / r.nf.fwhm - 1)).toBeLessThan(0.01);
    expect(Math.abs(r.peak / r.nf.peakPower - 1)).toBeLessThan(0.05);
    expect(r.energy).toBeGreaterThan(r.nf.burstEnergy);
  });
});

describe('scenarios', () => {
  const specs = Object.fromEntries(standardScenarios().map((s) => [s.id, s]));

  it('loss of flow: rods start 1.5 s after undervoltage and flow follows the coastdown', () => {
    const r = runScenario(specs['loss-of-flow-boc']);
    expect(r.trip!.rodsStart).toBe(1.5);
    const w = pumpCoastdown(5);
    r.t.forEach((t, k) => expect(r.flow[k]).toBe(w(t)));
    expect(Math.max(...r.Tm)).toBeGreaterThan(r.Tm[0]);
  });

  it('full-power rod ejection trips on high flux at 118 % with a 0.5 s delay', () => {
    const r = runScenario(specs['ejection-boc-hfp']);
    expect(r.trip!.name).toMatch(/high neutron flux/);
    expect(r.trip!.rodsStart - r.trip!.signal).toBeCloseTo(0.5, 12);
    expect(Math.max(...r.fission)).toBeGreaterThan(1.18);
    expect(r.fission.at(-1)!).toBeLessThan(0.1);
  });

  it('manual scram: power falls to the decay-heat level', () => {
    const r = runScenario(specs['scram-boc']);
    const k = r.t.findIndex((t) => Math.abs(t - 600) < 1e-9);
    const expected = decayFraction(WAY_WIGNER_FIT, 600 - 1);
    expect(Math.abs(r.thermal[k] / expected - 1)).toBeLessThan(0.03);
  });
});
