import type { ValidationRequest, ValidationResponse } from '../sim/protocol.ts';
import { Chart, fmt } from './Chart.tsx';
import { COLOR, SERIES } from './palette.ts';
import { useSimulation } from './useSimulation.ts';

const rel = (a: number, b: number) => (a / b - 1).toExponential(1);

function Equations() {
  return (
    <div className="prose">
      <h3>Point kinetics (six delayed-neutron groups)</h3>
      <p className="eq">
        dn/dt = (ρ − β)/Λ · n + Σ<sub>i</sub> λ<sub>i</sub>C<sub>i</sub>, &nbsp; dC<sub>i</sub>/dt = β<sub>i</sub>/Λ · n −
        λ<sub>i</sub>C<sub>i</sub>
      </p>
      <p>
        Keepin U-235 data with Λ = 2×10⁻⁵ s; β<sub>i</sub> scaled to the plant's β<sub>eff</sub> (0.56 % BOC, 0.47 % EOC)
        in the plant scenarios. Solved with an adaptive, L-stable TR-BDF2 integrator written for this project (Newton
        iterations with the analytic Jacobian, embedded error estimate, event location for trips).
      </p>
      <h3>Core heat transfer (three lumped nodes)</h3>
      <p className="eq">
        C<sub>f</sub> dT<sub>f</sub>/dt = f P − (T<sub>f</sub> − T<sub>c</sub>)/R<sub>f</sub> &nbsp;·&nbsp; C<sub>c</sub>{' '}
        dT<sub>c</sub>/dt = (T<sub>f</sub> − T<sub>c</sub>)/R<sub>f</sub> − hA(w)(T<sub>c</sub> − T<sub>m</sub>) &nbsp;·&nbsp; C
        <sub>m</sub> dT<sub>m</sub>/dt = hA(w)(T<sub>c</sub> − T<sub>m</sub>) + (1 − f)P − 2Ww(T<sub>m</sub> − T<sub>in</sub>)
      </p>
      <p>
        Fuel, cladding and core coolant; f = 0.974 of the power is deposited in the fuel. The film coefficient follows the
        flow w as w<sup>0.8</sup> (Dittus–Boelter).
      </p>
      <h3>Reactivity feedback</h3>
      <p className="eq">
        ρ = ρ<sub>rods</sub>(t) + 2·FTC·√T<sub>FTC</sub> (√T<sub>f</sub> − √T<sub>f,0</sub>) + MTC (T<sub>m</sub> − T<sub>m,0</sub>)
      </p>
      <h3>Decay heat</h3>
      <p className="eq">
        dH<sub>j</sub>/dt = λ<sub>j</sub>(a<sub>j</sub> n − H<sub>j</sub>), &nbsp; P = P<sub>0</sub>[(1 − Σa<sub>j</sub>) n + Σ
        H<sub>j</sub>]
      </p>
      <p>Seven exponential groups fitted to the Way–Wigner formula 0.0622 t<sup>−0.2</sup> (1 s – 10⁵ s).</p>
      <h3>Primary loop and steam generator</h3>
      <p className="eq">
        C<sub>L</sub> dT<sub>in</sub>/dt = 2Ww(T<sub>m</sub> − T<sub>in</sub>) − L(t)·P<sub>0</sub>
      </p>
      <p>
        The steam generator removes the turbine load L(t). After a reactor trip the turbine trips and the steam dump holds
        the no-load temperature.
      </p>
      <h3>Rod control</h3>
      <p>
        Rods move the reactivity at a rate u, |u| ≤ 6 pcm/s, sampled every 0.5 s. Rate controller: u = −K<sub>p</sub>(T
        <sub>avg</sub> − T<sub>ref</sub>). LQR: discrete Riccati equation (doubling algorithm) on the linearised plant with
        integral action, gain-scheduled at 50/75/100 % load.
      </p>
    </div>
  );
}

const SOURCES: [string, string][] = [
  ['Delayed-neutron data', 'G. R. Keepin, Physics of Nuclear Kinetics (1965), U-235 thermal six-group set'],
  [
    'Point-kinetics benchmarks',
    'B. D. Ganapol, Nucl. Sci. Eng. 198 (2024) 1497–1533, arXiv:2406.11822 — step, ramp, zig-zag and adiabatic Doppler cases',
  ],
  ['Core thermal-hydraulics', 'Catawba Nuclear Station UFSAR, Tables 4-1 and 4-4 (Unit 2, 3411 MWt)'],
  ['Reactivity coefficients', 'Catawba UFSAR Table 4-5 (design limits, BOL/EOL)'],
  ['Trips and rod insertion', 'Catawba UFSAR Section 15.0 and Table 15-7'],
  ['Rod ejection, loss of flow', 'Catawba UFSAR Tables 15-20 and 15-25'],
  ['Reactor coolant volume', 'Catawba UFSAR Table 11-1'],
];

const ASSUMPTIONS: [string, string][] = [
  ['UO₂ conductivity, gap conductance, cladding conductivity', '3 W/m·K, 7500 W/m²·K, 17 W/m·K'],
  ['Water properties at 15.5 MPa, ~582 K', 'ρ = 705 kg/m³, μ = 8.6×10⁻⁵ Pa·s, k = 0.55 W/m·K'],
  ['Decay heat', 'Way–Wigner fit, not ANSI/ANS-5.1'],
  ['High-flux trip set points', '118 % (high), 35 % (low)'],
  ['Rod ejection time', '0.1 s'],
  ['Pump coastdown', 'w = 1/(1 + t/5 s)'],
  ['Integral rod worth vs depth', 'x − sin(2πx)/2π (cosine axial flux)'],
  ['No-load T_avg, rod-rate limit', '557 °F, 6 pcm/s'],
  ['Steam dump after trip', 'gain 1 %/K, capacity 40 %'],
];

const LIMITATIONS = [
  'Point model: core-average temperatures only. Safety analyses quote hot-spot values (peaking factors 5–20 after a rod ejection), which a point model cannot give.',
  'Single-phase coolant: no boiling, no pressurizer, no pressure or DNBR calculation.',
  'The steam generator is an ideal heat sink; no secondary-side dynamics.',
  'No boron control and no xenon; load following is done by the rods alone.',
  'The LQR uses the full state, including precursor and decay-heat states that cannot be measured in a plant.',
];

export function ModelTab() {
  const { result, busy, error } = useSimulation<ValidationRequest, ValidationResponse>({ kind: 'validation' }, 0);
  const v = result?.result;

  const study = v
    ? {
        t: v.ganapol[0].study.map((s) => s.rtol),
        ...Object.fromEntries(v.ganapol.map((g) => [g.id, g.study.map((s) => s.err)])),
        slope: v.ganapol[0].study.map((s) => v.ganapol[2].study[2].err * (s.rtol / 1e-6) ** (2 / 3)),
      }
    : null;

  return (
    <div className="model-layout">
      <section>
        <h2 className="section-title">Model</h2>
        <Equations />
      </section>

      <section>
        <h2 className="section-title">Validation — computed in your browser</h2>
        <p className="status">
          {error ? `Error: ${error}` : busy || !v ? 'Running the validation set…' : `All checks below were recomputed just now in ${v.ms.toFixed(0)} ms.`}
        </p>
        {v && study && (
          <>
            <div className="chart-grid">
              <Chart
                title="Solver error vs tolerance (Ganapol 2024 benchmarks)"
                unit="max relative error"
                series={study}
                log
                logX
                dots
                xName="rtol"
                xUnit=""
                digits={3}
                lines={[
                  { key: 'step-fri', label: '$0.5 step, fast reactor', color: SERIES[1] },
                  { key: 'ramp-tr', label: '$0.1/s ramp', color: SERIES[2] },
                  { key: 'zigzag-tri', label: 'zig-zag', color: SERIES[3] },
                  { key: 'slope', label: 'slope 2/3', color: COLOR.ref, dashed: true },
                ]}
              />
              <div className="card">
                <h3>Benchmarks at rtol = 10⁻⁸</h3>
                <table className="metrics">
                  <thead>
                    <tr>
                      <th>Ganapol (2024) case</th>
                      <th>max rel. error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.ganapol.map((g) => (
                      <tr key={g.id}>
                        <td>
                          {g.title} ({g.source})
                        </td>
                        <td>{g.maxErr.toExponential(1)}</td>
                      </tr>
                    ))}
                    {v.adiabatic.map((r) => (
                      <tr key={r.t}>
                        <td>$1 step with adiabatic Doppler feedback (Table 6a), t = {r.t} s</td>
                        <td>{rel(r.value, r.reference)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="footnote">
                  The error falls as rtol<sup>2/3</sup>, as expected for a second-order method whose step size scales as rtol
                  <sup>1/3</sup>.
                </p>
              </div>
            </div>

            <div className="card-grid">
              <div className="card">
                <h3>Exact inhour solution vs Ganapol ($0.5 step, Λ = 10⁻⁷ s)</h3>
                <table className="metrics">
                  <thead>
                    <tr>
                      <th>t [s]</th>
                      <th>Ganapol</th>
                      <th>this code (exact)</th>
                      <th>rel. diff</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.inhourVsGanapol.map((r) => (
                      <tr key={r.t}>
                        <td>{r.t}</td>
                        <td>{r.reference.toPrecision(13)}</td>
                        <td>{r.exact.toPrecision(13)}</td>
                        <td>{rel(r.exact, r.reference)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="card">
                <h3>Prompt burst vs Nordheim–Fuchs (simulated / analytic)</h3>
                <table className="metrics">
                  <thead>
                    <tr>
                      <th>ρ₀</th>
                      <th>peak power</th>
                      <th>burst width</th>
                      <th>burst energy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.nordheimFuchs.map((r) => (
                      <tr key={r.dollars}>
                        <td>${r.dollars}</td>
                        <td>{r.peakRatio.toFixed(4)}</td>
                        <td>{r.fwhmRatio.toFixed(4)}</td>
                        <td>{r.energyRatio.toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="footnote">
                  The model neglects delayed neutrons; their share of the burst shrinks as ρ₀ − β grows and the ratios approach 1.
                </p>
              </div>
              <div className="card">
                <h3>New equilibrium after a rod step (3000 s vs analytic)</h3>
                <table className="metrics">
                  <thead>
                    <tr>
                      <th>core</th>
                      <th>ρ [pcm]</th>
                      <th>analytic P/P₀</th>
                      <th>simulated</th>
                      <th>rel. diff</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.equilibrium.map((r) => (
                      <tr key={`${r.cycle}${r.pcm}`}>
                        <td>{r.cycle}</td>
                        <td>{r.pcm}</td>
                        <td>{fmt(r.analytic, 7)}</td>
                        <td>{fmt(r.simulated, 7)}</td>
                        <td>{rel(r.simulated, r.analytic)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="footnote">Decay-heat group fit vs Way–Wigner, 1 s – 10⁵ s: max deviation {(v.decayHeatMaxDev * 100).toFixed(1)} %.</p>
              </div>
            </div>
          </>
        )}
      </section>

      <section className="card-grid">
        <div className="card">
          <h3>Sources</h3>
          <table className="metrics">
            <tbody>
              {SOURCES.map(([k, s]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td className="text-left">{s}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h3>Assumed values (not from the plant documents)</h3>
          <table className="metrics">
            <tbody>
              {ASSUMPTIONS.map(([k, s]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td className="text-left">{s}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h3>Known limitations</h3>
          <ul className="prose-list">
            {LIMITATIONS.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      </section>
      <p className="footnote">Author: SirPicklee.</p>
    </div>
  );
}
