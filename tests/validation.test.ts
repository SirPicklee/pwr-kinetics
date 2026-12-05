import { describe, expect, it } from 'vitest';
import { runValidation } from '../src/sim/validation.ts';

describe('in-browser validation set', () => {
  const v = runValidation();

  it('reproduces the Ganapol benchmarks and the exact inhour solution', () => {
    for (const g of v.ganapol) expect(g.maxErr).toBeLessThan(3e-5);
    for (const r of v.inhourVsGanapol) expect(Math.abs(r.exact / r.reference - 1)).toBeLessThan(1e-11);
    for (const r of v.adiabatic) expect(Math.abs(r.value / r.reference - 1)).toBeLessThan(1e-5);
  });

  it('error falls with tolerance', () => {
    for (const g of v.ganapol) for (let k = 1; k < g.study.length; k++) expect(g.study[k].err).toBeLessThan(g.study[k - 1].err);
  });

  it('approaches Nordheim-Fuchs far above prompt critical and matches the analytic equilibria', () => {
    const r5 = v.nordheimFuchs.find((r) => r.dollars === 5)!;
    expect(Math.abs(r5.peakRatio - 1)).toBeLessThan(1e-3);
    for (const r of v.equilibrium) expect(Math.abs(r.simulated / r.analytic - 1)).toBeLessThan(1e-9);
    expect(v.decayHeatMaxDev).toBeLessThan(0.013);
  });
});
