import { useEffect, useRef, useState } from 'react';
import { betaTotal } from '../core/constants.ts';
import type { CyclePoint } from '../core/feedback.ts';
import { LiveSim, STEAM_DUMP_CAPACITY, type LiveSample, type RodMode } from '../sim/live.ts';
import { decimationIndices } from '../sim/runners.ts';
import type { Series } from '../sim/protocol.ts';
import { Chart, fmt, StatTile } from './Chart.tsx';
import { CoreDiagram } from './CoreDiagram.tsx';
import { COLOR } from './palette.ts';

const SPEEDS = [1, 10, 60] as const;
const WINDOW: Record<number, number> = { 1: 120, 10: 600, 60: 1200 };

function toSeries(h: LiveSample[], tFrom: number): Series {
  const rows = h.filter((s) => s.t >= tFrom);
  const idx = decimationIndices([rows.map((r) => r.fission), rows.map((r) => r.Tavg)], 400);
  const col = (k: keyof LiveSample) => idx.map((i) => rows[i][k]);
  return {
    t: col('t'),
    fission: col('fission'),
    thermal: col('thermal'),
    load: col('load'),
    Tavg: col('Tavg'),
    Tref: col('Tref'),
    Tin: col('Tin'),
    Tf: col('Tf'),
    rhoRod: col('rhoRod'),
    rhoDoppler: col('rhoDoppler'),
    rhoModerator: col('rhoModerator'),
    rhoTotal: col('rhoTotal'),
  };
}

/** Illustrative rod depth from the rod reactivity (control bank ~1600 pcm, 25 % in at full power). */
function rodDepth(rhoRodPcm: number): number {
  return Math.min(Math.max(0.25 - rhoRodPcm / 1600, 0), 1);
}

export function ControlRoomTab() {
  const simRef = useRef<LiveSim | null>(null);
  if (!simRef.current) simRef.current = new LiveSim('BOC', 1);
  const sim = simRef.current;

  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState<number>(10);
  const [, setFrame] = useState(0);
  const [cycle, setCycle] = useState<CyclePoint>('BOC');
  const [startPower, setStartPower] = useState(1);
  const [worth, setWorth] = useState(0.19);
  const [stepLoad, setStepLoad] = useState(false);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastDraw = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (running) sim.advance(dt * speed);
      if (now - lastDraw > 100) {
        lastDraw = now;
        setFrame((f) => f + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [running, speed, sim]);

  const h = sim.history;
  const now = h.at(-1)!;
  const series = toSeries(h, now.t - WINDOW[speed]);
  const beta = betaTotal(sim.cp.plant.kinetics);
  const period = sim.period();
  const tripped = sim.trip !== null;
  const xMin = Math.max(0, now.t - WINDOW[speed]);
  const xMax = Math.max(now.t, WINDOW[speed]);
  const marks = sim.trip ? [{ x: sim.trip.rodsStart, label: 'trip' }] : [];

  const reset = (c = cycle, p = startPower) => {
    sim.reset(c, p);
    setFrame((f) => f + 1);
  };
  const setMode = (m: RodMode) => {
    sim.setRodMode(m);
    setFrame((f) => f + 1);
  };
  const hold = (dir: number) => ({
    onPointerDown: () => (sim.manualDir = dir),
    onPointerUp: () => (sim.manualDir = 0),
    onPointerLeave: () => (sim.manualDir = 0),
  });

  return (
    <div className="tab-layout">
      <aside className="panel">
        <h2>Simulation</h2>
        <div className="row">
          <button className="button" onClick={() => setRunning(!running)}>
            {running ? 'Pause' : 'Run'}
          </button>
          <div className="segmented grow">
            {SPEEDS.map((s) => (
              <button key={s} className={s === speed ? 'active' : ''} onClick={() => setSpeed(s)}>
                {s}×
              </button>
            ))}
          </div>
        </div>
        <div className="segmented">
          {(['BOC', 'EOC'] as const).map((c) => (
            <button
              key={c}
              className={c === cycle ? 'active' : ''}
              onClick={() => {
                setCycle(c);
                reset(c, startPower);
              }}
            >
              {c === 'BOC' ? 'Beginning of cycle' : 'End of cycle'}
            </button>
          ))}
        </div>
        <label className="slider">
          <span>
            Start from <b>{(startPower * 100).toFixed(0)} % power</b>
          </span>
          <input type="range" min={0.2} max={1} step={0.05} value={startPower} onChange={(e) => setStartPower(Number(e.target.value))} />
        </label>
        <button className="button wide" onClick={() => reset()}>
          Reset plant
        </button>

        <h2>Turbine load</h2>
        <label className="slider">
          <span>
            Target <b>{(sim.loadTarget * 100).toFixed(0)} %</b> · now {(now.load * 100).toFixed(1)} %
          </span>
          <input
            type="range"
            min={0.2}
            max={1}
            step={0.05}
            value={sim.loadTarget}
            disabled={tripped}
            onChange={(e) => {
              sim.loadTarget = Number(e.target.value);
              sim.loadRate = stepLoad ? Infinity : 0.05 / 60;
              setFrame((f) => f + 1);
            }}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={stepLoad}
            onChange={(e) => {
              setStepLoad(e.target.checked);
              sim.loadRate = e.target.checked ? Infinity : 0.05 / 60;
            }}
          />
          Step change (otherwise 5 %/min ramp)
        </label>

        <h2>Rod control</h2>
        <div className="segmented">
          {(
            [
              ['manual', 'Manual'],
              ['P', 'Auto (rate)'],
              ['LQR', 'Auto (LQR)'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} className={m === sim.rodMode ? 'active' : ''} onClick={() => setMode(m)} disabled={tripped}>
              {label}
            </button>
          ))}
        </div>
        {sim.rodMode === 'manual' && !tripped && (
          <div className="row">
            <button className="button grow" {...hold(-1)}>
              Insert ▼
            </button>
            <button className="button grow" {...hold(1)}>
              Withdraw ▲
            </button>
          </div>
        )}

        <h2>Events</h2>
        <button className="button danger wide" onClick={() => sim.pressScram()} disabled={tripped}>
          SCRAM
        </button>
        <div className="row">
          <button className="button grow" onClick={() => sim.tripPumps()} disabled={sim.pumpsTrip !== null}>
            Trip coolant pumps
          </button>
        </div>
        <label className="slider">
          <span>
            Ejected rod worth <b>${worth.toFixed(2)}</b>
          </span>
          <input type="range" min={0.05} max={1.5} step={0.01} value={worth} onChange={(e) => setWorth(Number(e.target.value))} />
        </label>
        <button className="button wide" onClick={() => sim.ejectRod(worth)} disabled={sim.ejection !== null}>
          Eject a control rod
        </button>
        <p className="blurb">
          A trip also trips the turbine; the steam dump (capacity {STEAM_DUMP_CAPACITY * 100} %) then holds the no-load
          temperature.
        </p>
      </aside>

      <section className="results">
        {tripped && (
          <div className="annunciator" role="alert">
            <span aria-hidden>⚠</span> REACTOR TRIP — {sim.trip!.name}, rods released at t = {sim.trip!.rodsStart.toFixed(2)} s
          </div>
        )}
        <div className="control-top">
          <CoreDiagram
            fuelTemp={now.Tf}
            Tin={now.Tin}
            Tout={2 * now.Tavg - now.Tin}
            rodDepth={tripped && now.t > sim.trip!.rodsStart + 3 ? 1 : rodDepth(now.rhoRod)}
            power={now.thermal}
            load={now.load}
            flow={now.flow}
            tripped={tripped}
          />
          <div className="stats stats-tight">
            <StatTile label="Time" value={`${now.t.toFixed(1)} s`} note={running ? `running ${speed}×` : 'paused'} />
            <StatTile label="Thermal power" value={`${(now.thermal * 100).toFixed(2)} %`} note={`fission ${(now.fission * 100).toFixed(2)} %`} />
            <StatTile label="Tavg" value={`${now.Tavg.toFixed(2)} K`} note={`Tref ${now.Tref.toFixed(2)} K`} />
            <StatTile label="Fuel temperature" value={`${now.Tf.toFixed(0)} K`} note="core average" />
            <StatTile
              label="Reactivity"
              value={`${now.rhoTotal.toFixed(1)} pcm`}
              note={`${fmt(now.rhoTotal * 1e-5 / beta, 3)} $`}
            />
            <StatTile
              label="Reactor period"
              value={Number.isFinite(period) ? `${fmt(period, 3)} s` : '∞'}
              note={`rods ${now.rhoRod.toFixed(0)} pcm`}
            />
          </div>
        </div>
        <div className="chart-grid">
          <Chart
            title="Power and turbine load"
            unit="× nominal"
            series={series}
            xMin={xMin}
            xMax={xMax}
            marks={marks}
            syncId="live"
            lines={[
              { key: 'fission', label: 'Fission power', color: COLOR.fission },
              { key: 'thermal', label: 'Thermal power', color: COLOR.thermal },
              { key: 'load', label: tripped ? 'Steam dump' : 'Turbine load', color: COLOR.ref, dashed: true },
            ]}
          />
          <Chart
            title="Coolant temperatures"
            unit="K"
            series={series}
            xMin={xMin}
            xMax={xMax}
            marks={marks}
            syncId="live"
            lines={[
              { key: 'Tavg', label: 'Tavg', color: COLOR.Tm },
              { key: 'Tref', label: 'Tref', color: COLOR.ref, dashed: true },
              { key: 'Tin', label: 'Core inlet', color: COLOR.Tin },
            ]}
          />
          <Chart
            title="Reactivity"
            unit="pcm"
            series={series}
            xMin={xMin}
            xMax={xMax}
            marks={marks}
            syncId="live"
            lines={[
              { key: 'rhoRod', label: 'Rods', color: COLOR.rhoExt },
              { key: 'rhoDoppler', label: 'Doppler', color: COLOR.rhoDoppler },
              { key: 'rhoModerator', label: 'Moderator', color: COLOR.rhoModerator },
              { key: 'rhoTotal', label: 'Total', color: COLOR.rhoTotal },
            ]}
          />
          <Chart
            title="Fuel temperature (core average)"
            unit="K"
            series={series}
            xMin={xMin}
            xMax={xMax}
            marks={marks}
            syncId="live"
            lines={[{ key: 'Tf', label: 'Fuel', color: COLOR.Tf }]}
          />
        </div>
      </section>
    </div>
  );
}
