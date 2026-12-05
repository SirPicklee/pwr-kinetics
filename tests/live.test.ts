import { describe, expect, it } from 'vitest';
import { PCM } from '../src/core/constants.ts';
import { controlPlant, loadProfile, piController, runControlled, TAVG_NO_LOAD, TUNED } from '../src/core/control.ts';
import { LiveSim } from '../src/sim/live.ts';

describe('live simulation', () => {
  it('holds full-power steady state under automatic control', () => {
    const s = new LiveSim('BOC', 1);
    s.advance(120);
    const last = s.history.at(-1)!;
    expect(last.t).toBeCloseTo(120, 9);
    expect(Math.abs(last.fission - 1)).toBeLessThan(1e-6);
    expect(Math.abs(last.Tavg - last.Tref)).toBeLessThan(1e-6);
    expect(s.trip).toBeNull();
  });

  it('matches the offline closed-loop run for a 10 % load step', () => {
    const live = new LiveSim('BOC', 1);
    live.rodMode = 'P';
    live.setRodMode('P');
    live.loadRate = Infinity;
    live.advance(10);
    live.loadTarget = 0.9;
    live.advance(590);
    const cp = controlPlant('BOC');
    const off = runControlled(
      cp,
      { id: 's', title: 's', tEnd: 600, dtOut: 0.5, load: loadProfile([[0, 1], [10, 1], [10.0001, 0.9]]) },
      piController(TUNED.pi.Kp, TUNED.pi.Ki),
    );
    const liveMax = Math.max(...live.history.map((h) => Math.abs(h.Tavg - h.Tref)));
    // The live load step is spread over one 0.5 s sample instead of being instantaneous.
    expect(Math.abs(liveMax / off.metrics.maxAbsError - 1)).toBeLessThan(0.05);
    expect(Math.abs(live.history.at(-1)!.thermal - 0.9)).toBeLessThan(1e-3);
  });

  it('manual scram releases the rods at once and the power falls to decay heat', () => {
    const s = new LiveSim('EOC', 1);
    s.advance(5);
    s.pressScram();
    expect(s.trip!.rodsStart).toBe(5);
    s.advance(60);
    const last = s.history.at(-1)!;
    expect(last.thermal).toBeLessThan(0.06);
    expect(last.thermal).toBeGreaterThan(0.02);
  });

  it('after a scram the turbine trips and the steam dump holds no-load T_avg (no recriticality at EOC)', () => {
    const s = new LiveSim('EOC', 1);
    s.advance(5);
    s.pressScram();
    s.advance(600);
    const last = s.history.at(-1)!;
    expect(last.rhoTotal).toBeLessThan(-1000);
    expect(Math.abs(last.Tavg - TAVG_NO_LOAD)).toBeLessThan(0.5);
    expect(last.fission).toBeLessThan(1e-4);
  });

  it('pump trip: undervoltage releases the rods 1.5 s later while the flow coasts down', () => {
    const s = new LiveSim('BOC', 1);
    s.advance(2);
    s.tripPumps();
    expect(s.trip!.rodsStart).toBeCloseTo(3.5, 12);
    s.advance(1.5);
    expect(s.history.at(-1)!.flow).toBeCloseTo(1 / (1 + 1.5 / 5), 12);
  });

  it('rod ejection at full power trips on high flux with the 0.5 s delay', () => {
    const s = new LiveSim('BOC', 1);
    s.advance(1);
    s.ejectRod(0.19);
    s.advance(5);
    expect(s.trip!.name).toBe('high neutron flux');
    expect(s.trip!.signal - 1).toBeLessThan(0.2);
    expect(s.trip!.rodsStart - s.trip!.signal).toBeCloseTo(0.5, 12);
  });

  it('manual withdrawal moves the rods at the rate limit', () => {
    const s = new LiveSim('EOC', 1);
    s.setRodMode('manual');
    const r0 = s.rhoRod;
    s.manualDir = 1;
    s.advance(10);
    expect((s.rhoRod - r0) / PCM).toBeCloseTo(60, 9);
  });
});
