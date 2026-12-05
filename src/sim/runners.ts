/**
 * Pure functions behind the simulation worker (kept free of worker APIs so
 * they can be unit-tested in Node).
 */

import { PCM } from '../core/constants.ts';
import {
  controlPlant,
  designLqr,
  loadProfile,
  lqrController,
  piController,
  ROD_RATE_MAX,
  runControlled,
  type ControlledResult,
  type ControlledSpec,
} from '../core/control.ts';
import { pumpCoastdown, rodEjection, runScenario, standardScenarios, type ScenarioSpec } from '../core/scenario.ts';
import type { ControlRequest, ControlResponse, ControlRun, ScenarioRequest, ScenarioResponse, Series } from './protocol.ts';

/**
 * Indices to keep when thinning a series to about maxPoints: an even stride,
 * plus the first and last point and the minimum and maximum of every
 * key series inside each stride window (so peaks survive).
 */
export function decimationIndices(keys: number[][], maxPoints: number): number[] {
  const n = keys[0].length;
  if (n <= maxPoints) return Array.from({ length: n }, (_, k) => k);
  const windows = Math.max(1, Math.floor(maxPoints / (1 + 2 * keys.length)));
  const stride = n / windows;
  const keep = new Set<number>([0, n - 1]);
  for (let w = 0; w < windows; w++) {
    const a = Math.floor(w * stride);
    const b = Math.min(n, Math.floor((w + 1) * stride));
    keep.add(a);
    for (const v of keys) {
      let lo = a;
      let hi = a;
      for (let k = a; k < b; k++) {
        if (v[k] < v[lo]) lo = k;
        if (v[k] > v[hi]) hi = k;
      }
      keep.add(lo);
      keep.add(hi);
    }
  }
  return [...keep].sort((x, y) => x - y);
}

function pick(idx: number[], v: number[]): number[] {
  return idx.map((k) => v[k]);
}

export function buildScenarioSpec(req: ScenarioRequest): ScenarioSpec {
  const all = standardScenarios();
  const byId = (id: string) => all.find((s) => s.id === id)!;
  let spec: ScenarioSpec;
  switch (req.scenario) {
    case 'ejection-hfp':
    case 'ejection-hzp': {
      const hfp = req.scenario === 'ejection-hfp';
      spec = { ...byId(`ejection-${req.cycle.toLowerCase()}-${hfp ? 'hfp' : 'hzp'}`) };
      spec.rhoExt = rodEjection(req.worthDollars, req.cycle);
      spec.title = `Rod ejection, ${req.cycle} ${hfp ? 'full power (102 %)' : 'zero power'}, $${req.worthDollars.toFixed(2)}`;
      break;
    }
    case 'scram':
      spec = { ...byId('scram-boc'), cycle: req.cycle, title: `Manual scram from full power, ${req.cycle}` };
      break;
    case 'loss-of-flow':
      spec = {
        ...byId('loss-of-flow-boc'),
        cycle: req.cycle,
        flowFraction: pumpCoastdown(req.coastdownTau),
        title: `Complete loss of forced flow, ${req.cycle}, coastdown τ = ${req.coastdownTau} s`,
      };
      break;
    default:
      throw new Error(`unknown scenario ${String(req.scenario)}`);
  }
  spec.decayHeat = req.decayHeat;
  if (!req.tripsEnabled) {
    spec.trips = [];
    if (req.scenario !== 'scram') spec.timedTrip = undefined;
    spec.title += ' — no trip';
  }
  return spec;
}

export function runScenarioRequest(req: ScenarioRequest, maxPoints = 900): ScenarioResponse {
  const spec = buildScenarioSpec(req);
  const r = runScenario(spec);
  const idx = decimationIndices([r.fission, r.Tf], maxPoints);
  const series: Series = {
    t: pick(idx, r.t),
    fission: pick(idx, r.fission),
    thermal: pick(idx, r.thermal),
    Tf: pick(idx, r.Tf),
    Tc: pick(idx, r.Tc),
    Tm: pick(idx, r.Tm),
    flow: pick(idx, r.flow),
    rhoExt: pick(idx, r.reactivity.map((x) => x.external / PCM)),
    rhoDoppler: pick(idx, r.reactivity.map((x) => x.doppler / PCM)),
    rhoModerator: pick(idx, r.reactivity.map((x) => x.moderator / PCM)),
    rhoTotal: pick(idx, r.reactivity.map((x) => x.total / PCM)),
  };
  const argmax = (v: number[]) => v.reduce((m, x, k) => (x > v[m] ? k : m), 0);
  const kp = argmax(r.fission);
  return {
    kind: 'scenario',
    id: req.id,
    title: spec.title,
    series,
    trip: r.trip ?? null,
    summary: {
      peakFission: r.fission[kp],
      peakFissionTime: r.t[kp],
      peakThermal: Math.max(...r.thermal),
      peakFuelTemp: Math.max(...r.Tf),
      initialFuelTemp: r.Tf[0],
      peakCoolantTemp: Math.max(...r.Tm),
      finalThermal: r.thermal.at(-1)!,
      tEnd: r.t.at(-1)!,
    },
    ms: r.stats.ms,
  };
}

export function controlSpec(transient: ControlRequest['transient']): ControlledSpec {
  return transient === 'step-10'
    ? {
        id: 'step-10',
        title: '10 % step load decrease at t = 10 s',
        tEnd: 900,
        dtOut: 1,
        load: loadProfile([
          [0, 1],
          [10, 1],
          [10.0001, 0.9],
        ]),
      }
    : {
        id: 'load-follow',
        title: 'Load follow 100 → 50 → 100 % at 5 %/min',
        tEnd: 3600,
        dtOut: 5,
        load: loadProfile([
          [0, 1],
          [60, 1],
          [660, 0.5],
          [1860, 0.5],
          [2460, 1],
        ]),
      };
}

function toRun(r: ControlledResult, name: ControlRun['controller']): ControlRun {
  return {
    controller: name,
    series: {
      t: r.t,
      load: r.load,
      thermal: r.thermal,
      error: r.Tavg.map((x, k) => x - r.Tref[k]),
      Tavg: r.Tavg,
      Tref: r.Tref,
      rhoRod: r.rhoRod.map((x) => x / PCM),
      u: r.u.map((x) => x / PCM),
    },
    metrics: {
      maxAbsError: r.metrics.maxAbsError,
      finalError: r.metrics.finalError,
      cost: r.metrics.cost,
      rodTravel: r.metrics.rodTravel,
      maxPowerMismatch: r.metrics.maxPowerMismatch,
    },
  };
}

export function runControlRequest(req: ControlRequest): ControlResponse {
  const t0 = performance.now();
  const cp = controlPlant(req.cycle);
  const spec = controlSpec(req.transient);
  const designs = [0.5, 0.75, 1].map((L) => designLqr(cp, L, { e0: 1, z0: req.lqrZ0, u0: ROD_RATE_MAX }));
  const runs = [
    toRun(runControlled(cp, spec, null), 'none'),
    toRun(runControlled(cp, spec, piController(req.kpPcm * PCM, 0)), 'P'),
    toRun(runControlled(cp, spec, lqrController(designs)), 'LQR'),
  ];
  return { kind: 'control', id: req.id, title: `${spec.title}, ${req.cycle}`, runs, ms: performance.now() - t0 };
}
