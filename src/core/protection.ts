/**
 * Reactor protection: trip set points, delays and control-rod (scram) insertion.
 *
 * Sourced (Catawba UFSAR Chapter 15, Table 15-7 and Section 15.0):
 *   - delay from the high-neutron-flux set point to rod motion: 0.5 s
 *   - low reactor coolant flow trip: 83.5 % loop flow, delay 1.0 s
 *   - reactor coolant pump undervoltage trip: delay 1.5 s
 *   - total trip reactivity from full power: 4 % dk/k
 *   - rod drop time to dashpot entry: 2.2 s (rod ejection analysis); the normalised
 *     drop curve starts at 0.1, enters the dashpot (85 % of travel) at 1.1 and is
 *     complete at 1.5 drop-time units.
 * Assumed (not taken from the plant documents):
 *   - high-flux set points 118 % (high setting) and 35 % (low setting)
 *   - free fall above the dashpot (travel ~ time^2), linear travel in the dashpot
 *   - integral rod worth vs insertion depth x: x - sin(2 pi x)/(2 pi) (cosine axial flux)
 */

import type { ReactivityProgram } from './reactivity.ts';

export interface TripSetting {
  /** Set point (fraction of nominal power or flow). */
  setpoint: number;
  /** Delay from reaching the set point to the start of rod motion [s]. */
  delay: number;
}

export interface RodParams {
  /** Rod drop time to dashpot entry [s]. */
  dropTime: number;
  /** Total negative reactivity of a full insertion (positive number, dk/k). */
  tripWorth: number;
}

export const CATAWBA_PROTECTION = {
  highFluxHigh: { setpoint: 1.18, delay: 0.5 } as TripSetting, // set point assumed
  highFluxLow: { setpoint: 0.35, delay: 0.5 } as TripSetting, // set point assumed
  lowFlow: { setpoint: 0.835, delay: 1.0 } as TripSetting,
  undervoltageDelay: 1.5,
  rods: { dropTime: 2.2, tripWorth: 0.04 } as RodParams,
};

/** Fraction of full insertion depth at time s after the trip signal reaches the rods. */
export function rodTravel(s: number, dropTime: number): number {
  const u = s / dropTime;
  if (u <= 0.1) return 0;
  if (u <= 1.1) return 0.85 * (u - 0.1) ** 2;
  if (u <= 1.5) return 0.85 + (0.15 * (u - 1.1)) / 0.4;
  return 1;
}

/** Integral rod worth fraction at insertion depth x in [0, 1] (cosine axial flux). */
export function integralWorth(x: number): number {
  const xc = Math.min(Math.max(x, 0), 1);
  return xc - Math.sin(2 * Math.PI * xc) / (2 * Math.PI);
}

/** Negative reactivity of a scram whose rods start moving at tStart. */
export function scramReactivity(rods: RodParams, tStart: number): ReactivityProgram {
  const d = rods.dropTime;
  return {
    rho: (t) => (t <= tStart ? 0 : -rods.tripWorth * integralWorth(rodTravel(t - tStart, d))),
    breakpoints: [tStart, tStart + 0.1 * d, tStart + 1.1 * d, tStart + 1.5 * d],
  };
}
