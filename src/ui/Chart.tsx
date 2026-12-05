/**
 * Time-series chart: one y axis, thin 2 px lines, recessive grid, legend,
 * crosshair tooltip and a CSV export of exactly the plotted data.
 */

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Series } from '../sim/protocol.ts';
import { INK } from './palette.ts';

export interface LineSpec {
  key: string;
  label: string;
  color: string;
  dashed?: boolean;
  /** Use a different source series (multi-run charts). */
  series?: Series;
}

export interface ChartProps {
  title: string;
  unit: string;
  series: Series;
  lines: LineSpec[];
  log?: boolean;
  syncId?: string;
  height?: number;
  xMin?: number;
  xMax?: number;
  marks?: { x: number; label: string }[];
  digits?: number;
  /** Logarithmic x axis (x values in series.t). */
  logX?: boolean;
  /** Name and unit of the x quantity for the tooltip (default time in s). */
  xName?: string;
  xUnit?: string;
  /** Draw a marker at every point. */
  dots?: boolean;
}

export function fmt(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) return v.toExponential(2);
  return Number(v.toPrecision(digits)).toString();
}

function rowsOf(base: Series, lines: LineSpec[]): Record<string, number>[] {
  // All lines of one chart share the time grid of their own series; multi-run
  // charts pass runs with identical grids.
  return base.t.map((t, k) => {
    const row: Record<string, number> = { t };
    for (const l of lines) row[l.key] = (l.series ?? base)[l.key.split(':').at(-1)!][k];
    return row;
  });
}

function downloadCsv(name: string, rows: Record<string, number>[], lines: LineSpec[]) {
  const header = ['t [s]', ...lines.map((l) => l.label)].join(',');
  const body = rows.map((r) => [r.t, ...lines.map((l) => r[l.key])].join(',')).join('\n');
  const blob = new Blob([header + '\n' + body], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function logTick(v: number): string {
  const e = Math.log10(v);
  return Math.abs(e - Math.round(e)) < 1e-9 ? (e >= 0 && e < 4 ? String(10 ** Math.round(e)) : `1e${Math.round(e)}`) : fmt(v, 2);
}

export function Chart({
  title,
  unit,
  series,
  lines,
  log,
  syncId,
  height = 260,
  xMin,
  xMax,
  marks,
  digits = 4,
  logX,
  xName = 't',
  xUnit = 's',
  dots,
}: ChartProps) {
  const rows = rowsOf(series, lines);
  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">{title}</span>
        <span className="chart-unit">{unit}</span>
        <button className="link-button" onClick={() => downloadCsv(title, rows, lines)} title="Download the plotted data">
          CSV
        </button>
      </figcaption>
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={rows} syncId={syncId} margin={{ top: 8, right: 16, bottom: 4, left: 4 }}>
          <CartesianGrid stroke={INK.grid} vertical={false} />
          <XAxis
            dataKey="t"
            type="number"
            scale={logX ? 'log' : 'linear'}
            domain={logX ? ['auto', 'auto'] : [xMin ?? 0, xMax ?? 'dataMax']}
            stroke={INK.secondary}
            tick={{ fill: INK.secondary, fontSize: 12 }}
            tickFormatter={(v: number) => (logX ? logTick(v) : fmt(v, 3))}
            allowDataOverflow={!logX}
          />
          <YAxis
            scale={log ? 'log' : 'linear'}
            domain={['auto', 'auto']}
            stroke={INK.secondary}
            tick={{ fill: INK.secondary, fontSize: 12 }}
            tickFormatter={(v: number) => (log ? logTick(v) : fmt(v, 3))}
            width={64}
            allowDataOverflow={log}
          />
          <Tooltip
            contentStyle={{ background: '#222', border: `1px solid ${INK.grid}`, color: INK.primary }}
            labelStyle={{ color: INK.secondary }}
            labelFormatter={(t) => `${xName} = ${fmt(Number(t))}${xUnit ? ' ' + xUnit : ''}`}
            formatter={(v) => (typeof v === 'number' ? `${fmt(v, digits)} ${unit}` : String(v))}
          />
          <Legend verticalAlign="top" align="right" height={24} wrapperStyle={{ color: INK.primary, fontSize: 12 }} />
          {marks?.map((m) => (
            <ReferenceLine
              key={m.label}
              x={m.x}
              stroke={INK.secondary}
              strokeDasharray="4 4"
              label={{ value: m.label, fill: INK.secondary, fontSize: 11, position: 'insideBottomLeft' }}
            />
          ))}
          {lines.map((l) => (
            <Line
              key={l.key}
              dataKey={l.key}
              name={l.label}
              stroke={l.color}
              strokeWidth={2}
              strokeDasharray={l.dashed ? '6 4' : undefined}
              dot={dots ? { r: 4, fill: l.color, stroke: INK.surface, strokeWidth: 2 } : false}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}

export function StatTile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
}
