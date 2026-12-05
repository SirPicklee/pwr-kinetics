/**
 * Illustrative plant schematic: reactor vessel with the core coloured by the
 * average fuel temperature, control rods at an illustrative insertion depth,
 * and the primary loop with its temperatures and the steam-generator heat removal.
 */

import { INK, SERIES } from './palette.ts';

interface Props {
  fuelTemp: number;
  Tin: number;
  Tout: number;
  /** Rod insertion depth 0 (out) .. 1 (fully in). */
  rodDepth: number;
  power: number;
  load: number;
  flow: number;
  tripped: boolean;
}

/** One-hue sequential scale: surface grey -> orange with fuel temperature. */
function fuelColor(T: number): string {
  const f = Math.min(Math.max((T - 560) / (1150 - 560), 0), 1);
  const a = [0x2a, 0x2a, 0x2a];
  const b = [0xe7, 0x66, 0x24];
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * f));
  return `rgb(${c.join(',')})`;
}

export function CoreDiagram({ fuelTemp, Tin, Tout, rodDepth, power, load, flow, tripped }: Props) {
  const coreTop = 120;
  const coreH = 150;
  const rods = [0, 1, 2, 3, 4];
  const label = { fill: INK.primary, fontSize: 12 };
  const sub = { fill: INK.secondary, fontSize: 11 };
  return (
    <svg viewBox="0 0 420 350" className="diagram" role="img" aria-label="Plant schematic">
      {/* vessel */}
      <rect x={60} y={60} width={140} height={250} rx={40} fill="none" stroke={INK.secondary} strokeWidth={2} />
      {/* core */}
      <rect x={80} y={coreTop} width={100} height={coreH} rx={4} fill={fuelColor(fuelTemp)} stroke={INK.secondary} />
      <text x={130} y={coreTop + coreH + 20} textAnchor="middle" {...sub}>
        core · fuel {fuelTemp.toFixed(0)} K
      </text>
      {/* rods */}
      {rods.map((k) => {
        const x = 92 + k * 19;
        const tip = coreTop + rodDepth * coreH;
        return (
          <g key={k}>
            <line x1={x} y1={40} x2={x} y2={tip} stroke={tripped ? '#dc3c3d' : INK.primary} strokeWidth={4} strokeLinecap="round" />
          </g>
        );
      })}
      <text x={130} y={28} textAnchor="middle" {...sub}>
        control rods (illustrative depth)
      </text>
      {/* hot leg */}
      <path d="M200 140 H300 V100" fill="none" stroke={SERIES[2]} strokeWidth={6} />
      <text x={250} y={130} textAnchor="middle" {...label}>
        {Tout.toFixed(1)} K
      </text>
      {/* steam generator */}
      <rect x={275} y={40} width={110} height={60} rx={8} fill="none" stroke={INK.secondary} strokeWidth={2} />
      <text x={330} y={64} textAnchor="middle" {...label}>
        steam gen.
      </text>
      <text x={330} y={82} textAnchor="middle" {...sub}>
        {tripped ? 'steam dump' : 'turbine'} {(load * 100).toFixed(1)} %
      </text>
      {/* cold leg */}
      <path d="M360 100 V250 H200" fill="none" stroke={SERIES[1]} strokeWidth={6} />
      <text x={280} y={242} textAnchor="middle" {...label}>
        {Tin.toFixed(1)} K
      </text>
      <text x={280} y={272} textAnchor="middle" {...sub}>
        flow {(flow * 100).toFixed(0)} %
      </text>
      {/* power readout */}
      <text x={130} y={338} textAnchor="middle" fill={INK.primary} fontSize={15} fontWeight={600}>
        thermal power {(power * 100).toFixed(power < 0.1 ? 2 : 1)} %
      </text>
    </svg>
  );
}
