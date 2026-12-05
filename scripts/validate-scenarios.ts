/**
 * v0.4 validation: decay heat, prompt bursts (Nordheim-Fuchs) and the transient
 * scenarios with reactor protection. Writes results/scenarios.{md,json}.
 *
 * Run: npm run validate
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { betaTotal, KEEPIN_U235_THERMAL, scaleBeta } from '../src/core/constants.ts';
import { decayFraction, totalFraction, WAY_WIGNER_FIT, wayWigner } from '../src/core/decayHeat.ts';
import { dopplerSlope } from '../src/core/feedback.ts';
import { equilibriumState, pointKineticsAdiabatic } from '../src/core/kinetics.ts';
import { nordheimFuchs } from '../src/core/nordheimFuchs.ts';
import { CATAWBA_PROTECTION } from '../src/core/protection.ts';
import { CATAWBA_BETA_EFF, runScenario, standardScenarios, type ScenarioResult } from '../src/core/scenario.ts';
import { solveTRBDF2 } from '../src/core/solver.ts';

const md: string[] = [];
const json: Record<string, unknown> = {};
md.push('# v0.4 — Decay heat, prompt bursts and transient scenarios');
md.push('');

// 1. Decay heat fit.
md.push('## Decay heat: group fit vs Way–Wigner (infinite prior operation)');
md.push('');
md.push(`${WAY_WIGNER_FIT.lambda.length} groups, sum of fractions ${totalFraction(WAY_WIGNER_FIT).toFixed(4)} (value at t = 0).`);
md.push('');
md.push('| t after shutdown [s] | Way–Wigner | fit | rel. diff |');
md.push('|---:|---:|---:|---:|');
const dh: unknown[] = [];
for (const t of [1, 10, 100, 1e3, 1e4, 1e5]) {
  const ww = wayWigner(t);
  const fit = decayFraction(WAY_WIGNER_FIT, t);
  md.push(`| ${t} | ${ww.toFixed(5)} | ${fit.toFixed(5)} | ${(fit / ww - 1).toExponential(2)} |`);
  dh.push({ t, ww, fit });
}
md.push('');
md.push('Way–Wigner is a textbook approximation, not the ANSI/ANS-5.1 standard; it is not intended for t < 1 s.');
md.push('');
json.decayHeat = dh;

// 2. Nordheim-Fuchs.
md.push('## Prompt burst: adiabatic point kinetics (6 delayed groups) vs Nordheim–Fuchs');
md.push('');
md.push('β = 0.0047, Λ = 2×10⁻⁵ s, B = 2.46×10⁻³ per full-power-second (≈ EOC Doppler, adiabatic fuel), start at 10⁻⁹ of nominal.');
md.push('');
md.push('| ρ₀ [$] | peak NF | peak sim | diff | FWHM NF [ms] | FWHM sim [ms] | diff | energy NF [FP·s] | energy sim [FP·s] | diff |');
md.push('|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
const nfRows: unknown[] = [];
for (const dollars of [1.2, 1.45, 2, 3, 5]) {
  const beta = 0.0047;
  const B = 2.46e-3;
  const P = scaleBeta(KEEPIN_U235_THERMAL, beta);
  const rho0 = dollars * beta;
  const nf = nordheimFuchs(rho0, beta, P.genTime, B);
  const tEnd = Math.log(1e12) / nf.alpha + 20 * nf.fwhm;
  const N = 20000;
  const tEval = Array.from({ length: N }, (_, k) => (tEnd * (k + 1)) / N);
  const sol = solveTRBDF2(pointKineticsAdiabatic(P, () => rho0, B), 0, [...equilibriumState(P, 1e-9), 0], tEnd, {
    rtol: 1e-8,
    atol: 1e-20,
    tEval,
  });
  let kp = 0;
  sol.y.forEach((y, k) => {
    if (y[0] > sol.y[kp][0]) kp = k;
  });
  const peak = sol.y[kp][0];
  let a = kp;
  let b = kp;
  while (a > 0 && sol.y[a][0] > peak / 2) a--;
  while (b < N - 1 && sol.y[b][0] > peak / 2) b++;
  const fwhm = sol.t[b] - sol.t[a];
  const ke = sol.t.findIndex((t) => t > sol.t[kp] + 5 * nf.fwhm);
  const energy = sol.y[ke][P.beta.length + 1];
  const d = (x: number, y: number) => `${((x / y - 1) * 100).toFixed(2)} %`;
  md.push(
    `| ${dollars} | ${nf.peakPower.toFixed(2)} | ${peak.toFixed(2)} | ${d(peak, nf.peakPower)} | ${(nf.fwhm * 1e3).toFixed(2)} | ${(fwhm * 1e3).toFixed(2)} | ${d(fwhm, nf.fwhm)} | ${nf.burstEnergy.toFixed(3)} | ${energy.toFixed(3)} | ${d(energy, nf.burstEnergy)} |`,
  );
  nfRows.push({ dollars, nf, peak, fwhm, energy });
}
md.push('');
md.push('Energy is taken 5 FWHM after the peak. Delayed neutrons, which the Nordheim–Fuchs model neglects, keep the');
md.push('power up after the burst; their share shrinks as ρ₀ − β grows, and the simulation converges to the model.');
md.push('');
json.nordheimFuchs = nfRows;

// 3. Scenarios.
const results: ScenarioResult[] = standardScenarios().map((s) => runScenario(s));
const integral = (r: ScenarioResult, v: number[]) => {
  let e = 0;
  for (let k = 1; k < r.t.length; k++) e += 0.5 * (r.t[k] - r.t[k - 1]) * (v[k] + v[k - 1]);
  return e;
};
const argmax = (v: number[]) => v.reduce((m, x, k) => (x > v[m] ? k : m), 0);

md.push('## Transient scenarios');
md.push('');
md.push('Sources: Catawba UFSAR Table 15-25 (ejected worths, β_eff, initial power), Table 15-7 and Section 15.0');
md.push('(trip delays, rod drop curve, 4 % Δk/k trip reactivity), Table 15-20 (loss-of-flow sequence).');
md.push(`Assumed: high-flux set points ${CATAWBA_PROTECTION.highFluxHigh.setpoint * 100} % / ${CATAWBA_PROTECTION.highFluxLow.setpoint * 100} %,`);
md.push('ejection over 0.1 s, pump coastdown 1/(1 + t/5 s), cosine integral rod worth, decay heat from the Way–Wigner fit.');
md.push('');
md.push('| scenario | trip | signal [s] | rods start [s] | peak fission power [× nominal] (t [s]) | peak thermal power | peak T_fuel [K] (ΔT) | peak T_cool [K] | energy 0–t_end [FP·s] | thermal power at t_end | steps | time [ms] |');
md.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
const scen: unknown[] = [];
for (const r of results) {
  const kp = argmax(r.fission);
  const kt = argmax(r.thermal);
  const kf = argmax(r.Tf);
  const km = argmax(r.Tm);
  const tr = r.trip;
  md.push(
    `| ${r.spec.title} | ${tr?.name ?? '—'} | ${tr ? tr.signal.toFixed(4) : '—'} | ${tr ? tr.rodsStart.toFixed(4) : '—'} | ${r.fission[kp].toPrecision(4)} (${r.t[kp].toFixed(3)}) | ${r.thermal[kt].toPrecision(4)} | ${r.Tf[kf].toFixed(1)} (+${(r.Tf[kf] - r.Tf[0]).toFixed(1)}) | ${r.Tm[km].toFixed(2)} | ${integral(r, r.thermal).toFixed(3)} | ${r.thermal.at(-1)!.toExponential(3)} | ${r.stats.steps} | ${r.stats.ms.toFixed(0)} |`,
  );
  // Down-sampled time series for plotting.
  const stride = Math.max(1, Math.floor(r.t.length / 400));
  const idx = r.t.map((_, k) => k).filter((k) => k % stride === 0 || k === kp || k === r.t.length - 1);
  scen.push({
    id: r.spec.id,
    title: r.spec.title,
    trip: tr,
    series: {
      t: idx.map((k) => r.t[k]),
      fission: idx.map((k) => r.fission[k]),
      thermal: idx.map((k) => r.thermal[k]),
      Tf: idx.map((k) => r.Tf[k]),
      Tc: idx.map((k) => r.Tc[k]),
      Tm: idx.map((k) => r.Tm[k]),
      flow: idx.map((k) => r.flow[k]),
      rhoTotal: idx.map((k) => r.reactivity[k].total),
    },
  });
}
md.push('');

// Zero-power ejections vs Nordheim-Fuchs with the plant's own Doppler feedback.
md.push('### Zero-power ejections vs Nordheim–Fuchs estimate');
md.push('');
md.push('B from the Doppler slope at the initial fuel temperature with adiabatic fuel: B = |dρ/dT_f| · f · P0 / C_f.');
md.push('');
md.push('| scenario | ρ₀ − β [$] | B | NF peak | simulated peak | ratio |');
md.push('|---|---:|---:|---:|---:|---:|');
for (const r of results.filter((x) => x.spec.initialPower < 1e-3)) {
  const p = r.plant;
  const beta = betaTotal(p.kinetics);
  const rho0 = (r.spec.id.includes('boc') ? 1.32 : 1.45) * CATAWBA_BETA_EFF[r.spec.cycle];
  const slope = Math.abs(dopplerSlope(p.feedback, r.Tf[0]));
  const B = (slope * p.thermal.fuelFraction * p.thermal.P0) / p.thermal.Cf;
  const nf = nordheimFuchs(rho0, beta, p.kinetics.genTime, B);
  const peak = Math.max(...r.fission);
  md.push(`| ${r.spec.title} | ${((rho0 - beta) / beta).toFixed(2)} | ${B.toExponential(3)} | ${nf.peakPower.toFixed(1)} | ${peak.toFixed(1)} | ${(peak / nf.peakPower).toFixed(3)} |`);
}
md.push('');
md.push('Differences come from the 0.1 s ejection ramp, heat transfer out of the fuel, the √T Doppler shape and');
md.push('delayed neutrons, none of which the Nordheim–Fuchs estimate contains.');
md.push('');

// Scram decay power.
{
  const r = results.find((x) => x.spec.id === 'scram-boc')!;
  md.push('### Thermal power after a manual scram (BOC, from full power, rods released at t = 1 s)');
  md.push('');
  md.push('| time after scram [s] | thermal power | fission power | decay-heat groups only | Way–Wigner |');
  md.push('|---:|---:|---:|---:|---:|');
  for (const dt of [1, 3, 10, 30, 60, 100, 300, 599]) {
    const k = r.t.findIndex((t) => Math.abs(t - (1 + dt)) < 1e-6);
    if (k < 0) continue;
    md.push(`| ${dt} | ${r.thermal[k].toFixed(4)} | ${r.fission[k].toExponential(3)} | ${decayFraction(WAY_WIGNER_FIT, dt).toFixed(4)} | ${wayWigner(dt).toFixed(4)} |`);
  }
  md.push('');
  md.push('For the first minutes the fission power from delayed neutrons (≈80 s period after a large negative');
  md.push('insertion) still adds to the decay heat.');
  md.push('');
}

md.push('### Comparison with the Catawba rod-ejection results');
md.push('');
md.push('Catawba Table 15-25 reports hot-spot fuel temperatures (Fq = 4.75–20.78 after ejection), which a point model');
md.push('cannot give; the temperatures above are core averages and are not directly comparable.');
md.push('');
json.scenarios = scen;

const outDir = fileURLToPath(new URL('../results/', import.meta.url));
mkdirSync(outDir, { recursive: true });
writeFileSync(outDir + 'scenarios.md', md.join('\n'), { encoding: 'utf-8' });
writeFileSync(outDir + 'scenarios.json', JSON.stringify(json), { encoding: 'utf-8' });
console.log(md.join('\n'));
console.log(`Written to ${outDir}`);
