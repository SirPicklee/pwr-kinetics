/**
 * Messages between the UI and the simulation worker.
 */

import type { CyclePoint } from '../core/feedback.ts';
import type { ValidationResult } from './validation.ts';

export type ScenarioId =
  | 'ejection-hfp'
  | 'ejection-hzp'
  | 'scram'
  | 'loss-of-flow';

export interface ScenarioRequest {
  kind: 'scenario';
  id: number;
  scenario: ScenarioId;
  cycle: CyclePoint;
  /** Ejected rod worth in dollars (ejection scenarios). */
  worthDollars: number;
  /** Reactor protection active (the manual scram always happens). */
  tripsEnabled: boolean;
  decayHeat: boolean;
  /** Pump coastdown time constant [s] (loss of flow). */
  coastdownTau: number;
}

export type TransientId = 'step-10' | 'load-follow';

export interface ControlRequest {
  kind: 'control';
  id: number;
  transient: TransientId;
  cycle: CyclePoint;
  /** Rate-controller gain [pcm/s per K]. */
  kpPcm: number;
  /** LQR integrated-error scale z0 [K s]. */
  lqrZ0: number;
}

export interface ValidationRequest {
  kind: 'validation';
  id: number;
}

export type SimRequest = ScenarioRequest | ControlRequest | ValidationRequest;

export interface Series {
  t: number[];
  [name: string]: number[];
}

export interface ScenarioResponse {
  kind: 'scenario';
  id: number;
  title: string;
  series: Series;
  trip: { name: string; signal: number; rodsStart: number } | null;
  summary: {
    peakFission: number;
    peakFissionTime: number;
    peakThermal: number;
    peakFuelTemp: number;
    initialFuelTemp: number;
    peakCoolantTemp: number;
    finalThermal: number;
    tEnd: number;
  };
  ms: number;
}

export interface ControlRun {
  controller: 'none' | 'P' | 'LQR';
  series: Series;
  metrics: {
    maxAbsError: number;
    finalError: number;
    cost: number;
    rodTravel: number;
    maxPowerMismatch: number;
  };
}

export interface ControlResponse {
  kind: 'control';
  id: number;
  title: string;
  runs: ControlRun[];
  ms: number;
}

export interface ErrorResponse {
  kind: 'error';
  id: number;
  message: string;
}

export interface ValidationResponse {
  kind: 'validation';
  id: number;
  result: ValidationResult;
}

export type SimResponse = ScenarioResponse | ControlResponse | ValidationResponse | ErrorResponse;
