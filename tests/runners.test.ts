import { describe, expect, it } from 'vitest';
import { runScenario, standardScenarios } from '../src/core/scenario.ts';
import { decimationIndices, runControlRequest, runScenarioRequest } from '../src/sim/runners.ts';

describe('worker runners', () => {
  it('decimation keeps the end points and the extremes', () => {
    const v = Array.from({ length: 10000 }, (_, k) => Math.sin(k / 50) + (k === 4321 ? 10 : 0));
    const idx = decimationIndices([v], 300);
    expect(idx.length).toBeLessThan(400);
    expect(idx[0]).toBe(0);
    expect(idx.at(-1)).toBe(9999);
    expect(idx.includes(4321)).toBe(true);
  });

  it('scenario request reproduces the core scenario and keeps its peak', () => {
    const res = runScenarioRequest({
      kind: 'scenario',
      id: 1,
      scenario: 'ejection-hzp',
      cycle: 'BOC',
      worthDollars: 1.32,
      tripsEnabled: true,
      decayHeat: true,
      coastdownTau: 5,
    });
    const ref = runScenario(standardScenarios().find((s) => s.id === 'ejection-boc-hzp')!);
    expect(res.summary.peakFission).toBe(Math.max(...ref.fission));
    expect(Math.max(...res.series.fission)).toBe(res.summary.peakFission);
    expect(res.trip!.rodsStart).toBe(ref.trip!.rodsStart);
    expect(res.series.t.length).toBeLessThanOrEqual(1000);
  });

  it('turning the trips off removes the scram', () => {
    const res = runScenarioRequest({
      kind: 'scenario',
      id: 2,
      scenario: 'loss-of-flow',
      cycle: 'EOC',
      worthDollars: 0,
      tripsEnabled: false,
      decayHeat: true,
      coastdownTau: 5,
    });
    expect(res.trip).toBeNull();
    // Without a scram the power falls only through the moderator feedback as the coolant heats up,
    // and stays far above the post-scram (decay-heat) level.
    const tripped = runScenarioRequest({ kind: 'scenario', id: 3, scenario: 'loss-of-flow', cycle: 'EOC', worthDollars: 0, tripsEnabled: true, decayHeat: true, coastdownTau: 5 });
    expect(res.summary.finalThermal).toBeGreaterThan(3 * tripped.summary.finalThermal);
  });

  it('control request reproduces the tuned results', () => {
    const res = runControlRequest({ kind: 'control', id: 4, transient: 'step-10', cycle: 'BOC', kpPcm: 7.0795, lqrZ0: 5623 });
    const byName = Object.fromEntries(res.runs.map((r) => [r.controller, r]));
    expect(byName.P.metrics.cost).toBeCloseTo(253.4, 0);
    expect(byName.LQR.metrics.cost).toBeCloseTo(155.5, 0);
  });
});
