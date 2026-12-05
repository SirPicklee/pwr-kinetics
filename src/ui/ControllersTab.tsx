import { useState } from 'react';
import { TUNED } from '../core/control.ts';
import type { CyclePoint } from '../core/feedback.ts';
import { PCM } from '../core/constants.ts';
import type { ControlRequest, ControlResponse, TransientId } from '../sim/protocol.ts';
import { Chart, fmt } from './Chart.tsx';
import { COLOR } from './palette.ts';
import { useSimulation } from './useSimulation.ts';

const TRANSIENTS: { id: TransientId; label: string }[] = [
  { id: 'step-10', label: '10 % step load decrease' },
  { id: 'load-follow', label: 'Load follow 100 → 50 → 100 %' },
];

const NAMES = { none: 'No rod control', P: 'Rate controller', LQR: 'LQR' } as const;

export function ControllersTab() {
  const [transient, setTransient] = useState<TransientId>('step-10');
  const [cycle, setCycle] = useState<CyclePoint>('BOC');
  const [kp, setKp] = useState(TUNED.pi.Kp / PCM);
  const [logZ0, setLogZ0] = useState(Math.log10(TUNED.lqr.z0));
  const [showNone, setShowNone] = useState(false);

  const z0 = Math.round(10 ** logZ0);
  const { result, busy, error } = useSimulation<ControlRequest, ControlResponse>({
    kind: 'control',
    transient,
    cycle,
    kpPcm: kp,
    lqrZ0: z0,
  });

  const runs = result ? result.runs.filter((r) => showNone || r.controller !== 'none') : [];
  const base = result?.runs[0].series;

  return (
    <div className="tab-layout">
      <aside className="panel">
        <h2>Transient</h2>
        <div className="choice-list">
          {TRANSIENTS.map((t) => (
            <label key={t.id} className={`choice ${t.id === transient ? 'active' : ''}`}>
              <input type="radio" name="transient" checked={t.id === transient} onChange={() => setTransient(t.id)} />
              {t.label}
            </label>
          ))}
        </div>
        <p className="blurb">
          The steam generator removes the turbine load. The rods keep the average coolant temperature on its
          programme, T<sub>ref</sub> = 557 °F at no load rising linearly to 587.9 °F at full load. Rod speed is
          limited to 6 pcm/s.
        </p>

        <h2>Core</h2>
        <div className="segmented">
          {(['BOC', 'EOC'] as const).map((c) => (
            <button key={c} className={c === cycle ? 'active' : ''} onClick={() => setCycle(c)}>
              {c === 'BOC' ? 'Beginning of cycle' : 'End of cycle'}
            </button>
          ))}
        </div>

        <h2>Controllers</h2>
        <label className="slider">
          <span>
            Rate controller gain <b>{kp.toFixed(2)} pcm/s per K</b>
          </span>
          <input type="range" min={0.1} max={30} step={0.01} value={kp} onChange={(e) => setKp(Number(e.target.value))} />
          <small>Tuned value {(TUNED.pi.Kp / PCM).toFixed(2)} (grid search on the step; integral gain came out zero).</small>
        </label>
        <label className="slider">
          <span>
            LQR integral weight z<sub>0</sub> <b>{z0} K·s</b>
          </span>
          <input type="range" min={0} max={6} step={0.05} value={logZ0} onChange={(e) => setLogZ0(Number(e.target.value))} />
          <small>Smaller z0 = stronger integral action. Tuned value {TUNED.lqr.z0}.</small>
        </label>
        <label className="check">
          <input type="checkbox" checked={showNone} onChange={(e) => setShowNone(e.target.checked)} />
          Show the case without rod control
        </label>
        <p className="status">{error ? `Error: ${error}` : busy ? 'Computing…' : result ? `Computed in ${result.ms.toFixed(0)} ms` : ''}</p>
      </aside>

      <section className="results">
        {result && base && (
          <>
            <h3 className="result-title">{result.title}</h3>
            <table className="metrics">
              <thead>
                <tr>
                  <th>Control</th>
                  <th>max |T<sub>avg</sub> − T<sub>ref</sub>|</th>
                  <th>final error</th>
                  <th>cost J</th>
                  <th>rod travel</th>
                </tr>
              </thead>
              <tbody>
                {result.runs.map((r) => (
                  <tr key={r.controller}>
                    <td>
                      <span className="swatch" style={{ background: COLOR[r.controller] }} />
                      {NAMES[r.controller]}
                    </td>
                    <td>{fmt(r.metrics.maxAbsError, 3)} K</td>
                    <td>{fmt(r.metrics.finalError, 2)} K</td>
                    <td>{fmt(r.metrics.cost, 4)} s</td>
                    <td>{r.metrics.rodTravel.toFixed(0)} pcm</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="chart-grid">
              <Chart
                title="Temperature error Tavg − Tref"
                unit="K"
                series={base}
                syncId="control"
                lines={runs.map((r) => ({ key: `${r.controller}:error`, label: NAMES[r.controller], color: COLOR[r.controller], series: r.series }))}
              />
              <Chart
                title="Thermal power and turbine load"
                unit="× nominal"
                series={base}
                syncId="control"
                lines={[
                  { key: 'load', label: 'Turbine load', color: COLOR.ref, dashed: true },
                  ...runs.map((r) => ({ key: `${r.controller}:thermal`, label: NAMES[r.controller], color: COLOR[r.controller], series: r.series })),
                ]}
              />
              <Chart
                title="Rod reactivity"
                unit="pcm"
                series={base}
                syncId="control"
                lines={runs.map((r) => ({ key: `${r.controller}:rhoRod`, label: NAMES[r.controller], color: COLOR[r.controller], series: r.series }))}
              />
              <Chart
                title="Rod speed"
                unit="pcm/s"
                series={base}
                syncId="control"
                lines={runs
                  .filter((r) => r.controller !== 'none')
                  .map((r) => ({ key: `${r.controller}:u`, label: NAMES[r.controller], color: COLOR[r.controller], series: r.series }))}
              />
            </div>
            <p className="footnote">
              Cost J = ∫ (e / 1 K)² + (u / u<sub>max</sub>)² dt. The LQR uses the full plant state, including the
              precursor and decay-heat states that cannot be measured in a plant; the rate controller uses only T
              <sub>avg</sub> and the turbine load. Boron is not modelled.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
