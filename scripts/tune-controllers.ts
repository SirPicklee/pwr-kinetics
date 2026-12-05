/**
 * Tunes the PI gains and the LQR integral weight on the same cost,
 *   J = integral of (e / 1 K)^2 + (u / u_max)^2 dt,
 * for a 10 % step load decrease at full power (BOC), by grid search.
 * The chosen values are pasted into TUNED in src/core/control.ts.
 *
 * Run: node scripts/tune-controllers.ts
 */

import {
  controlPlant,
  designLqr,
  loadProfile,
  lqrController,
  piController,
  ROD_RATE_MAX,
  runControlled,
} from '../src/core/control.ts';

const cp = controlPlant('BOC');
const spec = { id: 'tune', title: '10 % step', tEnd: 600, load: loadProfile([[0, 1], [10, 1], [10.0001, 0.9]]), dtOut: 10 };
const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, k) => 10 ** (a + ((b - a) * k) / (n - 1)));

let best = { J: Infinity, Kp: 0, Ki: 0 };
for (const Kp of logspace(-7, -3, 17)) {
  for (const Ki of [0, ...logspace(-12, -6, 13)]) {
    const r = runControlled(cp, spec, piController(Kp, Ki));
    if (r.metrics.cost < best.J && Math.abs(r.metrics.finalError) < 0.1) best = { J: r.metrics.cost, Kp, Ki };
  }
}
// Refine around the best point.
const coarse = best;
for (const fp of logspace(-0.25, 0.25, 11)) {
  for (const fi of logspace(-0.25, 0.25, 11)) {
    const Kp = coarse.Kp * fp;
    const Ki = coarse.Ki * fi; // stays 0 if the coarse optimum has no integral term
    const r = runControlled(cp, spec, piController(Kp, Ki));
    if (r.metrics.cost < best.J && Math.abs(r.metrics.finalError) < 0.1) best = { J: r.metrics.cost, Kp, Ki };
  }
}
console.log(`PI: Kp = ${best.Kp.toExponential(4)} 1/(s K), Ki = ${best.Ki.toExponential(4)} 1/(s^2 K), J = ${best.J.toFixed(2)}`);

let bestL = { J: Infinity, z0: 0 };
for (const z0 of logspace(0, 6, 25)) {
  const designs = [0.5, 0.75, 1].map((L) => designLqr(cp, L, { e0: 1, z0, u0: ROD_RATE_MAX }));
  const r = runControlled(cp, spec, lqrController(designs));
  if (r.metrics.cost < bestL.J && Math.abs(r.metrics.finalError) < 0.1) bestL = { J: r.metrics.cost, z0 };
}
console.log(`LQR: z0 = ${bestL.z0.toPrecision(4)} K s (e0 = 1 K, u0 = u_max), J = ${bestL.J.toFixed(2)}`);
