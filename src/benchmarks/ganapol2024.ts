/**
 * Reference solutions from B. D. Ganapol, "A Precision Benchmark Suite for
 * Nuclear Reactor Point Kinetics Equations via Converged Accelerated Taylor
 * Series (CATS)", Nucl. Sci. Eng. 198 (2024) 1497-1533, arXiv:2406.11822.
 * Values are the 12-place BEFD/CATS column of the cited tables.
 */

import {
  betaTotal,
  GANAPOL_FRI,
  GANAPOL_TRI,
  GANAPOL_TRIII,
  GANAPOL_TRIV,
  type KineticsParams,
} from '../core/constants.ts';
import {
  piecewiseLinearReactivity,
  rampReactivity,
  stepReactivity,
  type ReactivityProgram,
} from '../core/reactivity.ts';

export interface BenchmarkCase {
  id: string;
  title: string;
  source: string;
  params: KineticsParams;
  program: ReactivityProgram;
  /** Constant step reactivity, when the case has an exact inhour solution. */
  stepRho?: number;
  /** [t, n(t)/n(0)] reference pairs. */
  reference: readonly (readonly [number, number])[];
  note?: string;
}

const stepFRI = 0.5 * betaTotal(GANAPOL_FRI);

/** Adiabatic Doppler feedback: rho = rho0 - B * integral(n), $1 step into TRIV (Table 6a). */
export const GANAPOL_ADIABATIC = {
  id: 'adiabatic-triv',
  title: '$1 step with adiabatic Doppler feedback, Thermal Reactor IV (B = 2.5e-6)',
  source: 'Table 6a',
  params: GANAPOL_TRIV,
  rho0: betaTotal(GANAPOL_TRIV),
  B: 2.5e-6,
  reference: [
    [1, 8.052781254488e2],
    [100, 3.549601214084],
  ] as const,
  note:
    'The paper prints beta = 0.000645 for TRIV, but its beta_i sum to 0.00645 and only ' +
    'rho0 = 0.00645 reproduces the reference values (with 0.000645 the error is ~100 %).',
};

export const GANAPOL_CASES: BenchmarkCase[] = [
  {
    id: 'step-fri',
    title: '$0.5 step, Fast Reactor I (Lambda = 1e-7 s)',
    source: 'Table 1b',
    params: GANAPOL_FRI,
    program: stepReactivity(stepFRI),
    stepRho: stepFRI,
    reference: [
      [0.1, 2.075317162481],
      [1, 2.655852959358],
      [10, 1.274653966786e1],
      [100, 1.312872769403e7],
    ],
  },
  {
    id: 'ramp-tr',
    title: '$0.1/s ramp, thermal reactor (Lambda = 2e-5 s)',
    source: 'Table 3a',
    params: GANAPOL_TRIII,
    program: rampReactivity(0.1 * betaTotal(GANAPOL_TRIII)),
    reference: [
      [2, 1.338200050049],
      [4, 2.22844189681],
      [6, 5.582052448674],
      [8, 4.278629573112e1],
      [10, 4.51163623909e5],
    ],
    note:
      'The table caption as extracted names Thermal Reactor II with Lambda = 5e-4 s, but the ' +
      'reference values are reproduced only with the Thermal Reactor III set (beta = 0.007, ' +
      'Lambda = 2e-5 s); with TRII the difference is 2.6 % at t = 2 s independent of tolerance.',
  },
  {
    id: 'zigzag-tri',
    title: 'Zig-zag ramp, Thermal Reactor I (Lambda = 5e-4 s)',
    source: 'Table 4',
    params: GANAPOL_TRI,
    program: piecewiseLinearReactivity([
      [0, 0],
      [0.5, 0.00375],
      [1, 0],
      [1.5, 0.00375],
    ]),
    reference: [
      [0.5, 1.721422422085],
      [1, 1.211127414825],
      [1.5, 1.892226140394],
      [2, 2.521600530004],
      [10, 1.204710535483e1],
    ],
  },
];
