import { useState } from 'react';
import type { CyclePoint } from '../core/feedback.ts';
import type { ScenarioId, ScenarioRequest, ScenarioResponse } from '../sim/protocol.ts';
import { Chart, fmt, StatTile } from './Chart.tsx';
import { COLOR } from './palette.ts';
import { useSimulation } from './useSimulation.ts';

const SCENARIOS: { id: ScenarioId; label: string; blurb: string }[] = [
  {
    id: 'ejection-hfp',
    label: 'Rod ejection — full power',
    blurb:
      'A control rod is ejected from the core at 102 % power. The reactivity rises within 0.1 s, the power jumps, the Doppler effect limits it and the high-flux trip scrams the reactor.',
  },
  {
    id: 'ejection-hzp',
    label: 'Rod ejection — zero power',
    blurb:
      'The same accident from hot zero power. With more than $1 inserted the core goes prompt critical: a power burst tens of times nominal, ended by fuel heating (Doppler) within tens of milliseconds.',
  },
  {
    id: 'scram',
    label: 'Manual scram',
    blurb:
      'All rods drop at t = 1 s. The fission power falls in seconds; what remains is delayed-neutron fission and then fission-product decay heat.',
  },
  {
    id: 'loss-of-flow',
    label: 'Loss of forced flow',
    blurb:
      'All four reactor coolant pumps lose power. The undervoltage trip scrams the reactor 1.5 s later while the flow coasts down and the coolant heats up.',
  },
];

/** Catawba UFSAR Table 15-25 ejected-rod worths ($). */
const DEFAULT_WORTH: Record<string, number> = {
  'ejection-hfp-BOC': 0.19,
  'ejection-hfp-EOC': 0.26,
  'ejection-hzp-BOC': 1.32,
  'ejection-hzp-EOC': 1.45,
};

export function ScenariosTab() {
  const [scenario, setScenario] = useState<ScenarioId>('ejection-hzp');
  const [cycle, setCycle] = useState<CyclePoint>('BOC');
  const [worthOverride, setWorthOverride] = useState<number | null>(null);
  const [tripsEnabled, setTrips] = useState(true);
  const [decayHeat, setDecayHeat] = useState(true);
  const [tau, setTau] = useState(5);

  const isEjection = scenario.startsWith('ejection');
  const worth = worthOverride ?? DEFAULT_WORTH[`${scenario}-${cycle}`] ?? 0;
  const { result, busy, error } = useSimulation<ScenarioRequest, ScenarioResponse>({
    kind: 'scenario',
    scenario,
    cycle,
    worthDollars: worth,
    tripsEnabled,
    decayHeat,
    coastdownTau: tau,
  });

  const info = SCENARIOS.find((s) => s.id === scenario)!;
  const zoomBurst = scenario === 'ejection-hzp';
  const marks = result?.trip
    ? [
        { x: result.trip.signal, label: 'trip signal' },
        { x: result.trip.rodsStart, label: 'rods move' },
      ]
    : [];
  const xMax = zoomBurst ? 3 : scenario === 'ejection-hfp' ? 10 : undefined;

  return (
    <div className="tab-layout">
      <aside className="panel">
        <h2>Scenario</h2>
        <div className="choice-list">
          {SCENARIOS.map((s) => (
            <label key={s.id} className={`choice ${s.id === scenario ? 'active' : ''}`}>
              <input
                type="radio"
                name="scenario"
                checked={s.id === scenario}
                onChange={() => {
                  setScenario(s.id);
                  setWorthOverride(null);
                }}
              />
              {s.label}
            </label>
          ))}
        </div>
        <p className="blurb">{info.blurb}</p>

        <h2>Core</h2>
        <div className="segmented">
          {(['BOC', 'EOC'] as const).map((c) => (
            <button
              key={c}
              className={c === cycle ? 'active' : ''}
              onClick={() => {
                setCycle(c);
                setWorthOverride(null);
              }}
            >
              {c === 'BOC' ? 'Beginning of cycle' : 'End of cycle'}
            </button>
          ))}
        </div>

        {isEjection && (
          <label className="slider">
            <span>
              Ejected rod worth <b>${worth.toFixed(2)}</b>
            </span>
            <input
              type="range"
              min={0.05}
              max={2}
              step={0.01}
              value={worth}
              onChange={(e) => setWorthOverride(Number(e.target.value))}
            />
            <small>Catawba UFSAR: ${DEFAULT_WORTH[`${scenario}-${cycle}`]}. Prompt critical at $1.</small>
          </label>
        )}
        {scenario === 'loss-of-flow' && (
          <label className="slider">
            <span>
              Pump coastdown time constant <b>{tau} s</b>
            </span>
            <input type="range" min={1} max={20} step={0.5} value={tau} onChange={(e) => setTau(Number(e.target.value))} />
            <small>Flow = 1 / (1 + t/τ); τ is an assumed value.</small>
          </label>
        )}

        <label className="check">
          <input type="checkbox" checked={tripsEnabled} onChange={(e) => setTrips(e.target.checked)} />
          Reactor protection (trips)
        </label>
        <label className="check">
          <input type="checkbox" checked={decayHeat} onChange={(e) => setDecayHeat(e.target.checked)} />
          Decay heat
        </label>
        <p className="status">{error ? `Error: ${error}` : busy ? 'Computing…' : result ? `Computed in ${result.ms.toFixed(0)} ms` : ''}</p>
      </aside>

      <section className="results">
        {result && (
          <>
            <h3 className="result-title">{result.title}</h3>
            <div className="stats">
              <StatTile
                label="Peak fission power"
                value={`${fmt(result.summary.peakFission, 3)} × nominal`}
                note={`at t = ${fmt(result.summary.peakFissionTime, 3)} s`}
              />
              <StatTile
                label="Peak core-average fuel temperature"
                value={`${result.summary.peakFuelTemp.toFixed(0)} K`}
                note={`+${(result.summary.peakFuelTemp - result.summary.initialFuelTemp).toFixed(0)} K from start`}
              />
              <StatTile
                label="Trip"
                value={result.trip ? `${result.trip.rodsStart.toFixed(3)} s` : 'none'}
                note={result.trip ? `${result.trip.name}, signal at ${result.trip.signal.toFixed(3)} s` : 'rods stay out'}
              />
              <StatTile
                label="Thermal power at end"
                value={`${(result.summary.finalThermal * 100).toFixed(2)} %`}
                note={`t = ${fmt(result.summary.tEnd)} s`}
              />
            </div>
            <div className="chart-grid">
              <Chart
                title="Power"
                unit="× nominal"
                series={result.series}
                log={zoomBurst || scenario === 'scram'}
                syncId="scenario"
                xMax={xMax}
                marks={marks}
                lines={[
                  { key: 'fission', label: 'Fission power', color: COLOR.fission },
                  { key: 'thermal', label: 'Thermal power (incl. decay heat)', color: COLOR.thermal },
                ]}
              />
              <Chart
                title="Temperatures (core averages)"
                unit="K"
                series={result.series}
                syncId="scenario"
                xMax={xMax}
                marks={marks}
                lines={[
                  { key: 'Tf', label: 'Fuel', color: COLOR.Tf },
                  { key: 'Tc', label: 'Cladding', color: COLOR.Tc },
                  { key: 'Tm', label: 'Coolant', color: COLOR.Tm },
                ]}
              />
              <Chart
                title="Reactivity"
                unit="pcm"
                series={result.series}
                syncId="scenario"
                xMax={xMax}
                marks={marks}
                lines={[
                  { key: 'rhoExt', label: 'Rods', color: COLOR.rhoExt },
                  { key: 'rhoDoppler', label: 'Doppler', color: COLOR.rhoDoppler },
                  { key: 'rhoModerator', label: 'Moderator', color: COLOR.rhoModerator },
                  { key: 'rhoTotal', label: 'Total', color: COLOR.rhoTotal },
                ]}
              />
              {scenario === 'loss-of-flow' ? (
                <Chart
                  title="Coolant flow"
                  unit="× nominal"
                  series={result.series}
                  syncId="scenario"
                  marks={marks}
                  lines={[{ key: 'flow', label: 'Core flow', color: COLOR.flow }]}
                />
              ) : (
                <Chart
                  title="Power, full time range"
                  unit="× nominal"
                  series={result.series}
                  log
                  lines={[{ key: 'thermal', label: 'Thermal power (incl. decay heat)', color: COLOR.thermal }]}
                />
              )}
            </div>
            <p className="footnote">
              Point-kinetics model with core-average temperatures. Accident analyses report hot-spot values (peaking
              factors 5–20 after an ejection), which a point model cannot give.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
