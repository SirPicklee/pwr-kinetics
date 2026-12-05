/**
 * Temperature reactivity feedback.
 *
 *   rho_fb = rho_D(T_f) + alpha_m (T_m - T_m,ref)
 *
 * Doppler, 'sqrt' form:   rho_D = K_D (sqrt(T_f) - sqrt(T_f,ref)),  K_D = 2 FTC sqrt(T_FTC)
 * Doppler, 'linear' form: rho_D = FTC (T_f - T_f,ref)
 *
 * FTC is the fuel temperature coefficient d rho / d T_f quoted at the fuel
 * temperature T_FTC; the sqrt form reproduces it there and weakens as
 * 1/sqrt(T) at higher temperatures (resonance broadening).
 * The reference temperatures are those of the initial critical state, so the
 * feedback reactivity is zero at t = 0.
 */

import { CATAWBA2_DATA } from './thermal.ts';
import { PCM } from './constants.ts';

export type DopplerForm = 'sqrt' | 'linear';
export type CyclePoint = 'BOC' | 'EOC';

export interface FeedbackParams {
  /** Fuel temperature coefficient [1/K] at ftcTemp. */
  ftc: number;
  /** Fuel temperature at which ftc applies [K]. */
  ftcTemp: number;
  /** Moderator temperature coefficient [1/K]. */
  mtc: number;
  dopplerForm: DopplerForm;
}

/** pcm/degF -> 1/K */
const perF = (pcmPerF: number) => pcmPerF * 1.8 * PCM;

/**
 * Feedback presets from the Catawba Table 4-5 design limits (bounding values used in
 * safety analyses, not best estimates). ftcTemp should be the full-power average fuel temperature.
 */
export function feedbackPreset(cycle: CyclePoint, ftcTemp: number, dopplerForm: DopplerForm = 'sqrt'): FeedbackParams {
  const d = CATAWBA2_DATA;
  return cycle === 'BOC'
    ? { ftc: perF(d.ftcBolPcmPerF), mtc: perF(d.mtcBolHfpPcmPerF), ftcTemp, dopplerForm }
    : { ftc: perF(d.ftcEolPcmPerF), mtc: perF(d.mtcEolHfpPcmPerF), ftcTemp, dopplerForm };
}

export function dopplerReactivity(fb: FeedbackParams, Tf: number, TfRef: number): number {
  if (fb.dopplerForm === 'linear') return fb.ftc * (Tf - TfRef);
  const K = 2 * fb.ftc * Math.sqrt(fb.ftcTemp);
  return K * (Math.sqrt(Tf) - Math.sqrt(TfRef));
}

/** d rho_D / d T_f */
export function dopplerSlope(fb: FeedbackParams, Tf: number): number {
  if (fb.dopplerForm === 'linear') return fb.ftc;
  return fb.ftc * Math.sqrt(fb.ftcTemp / Tf);
}

export function moderatorReactivity(fb: FeedbackParams, Tm: number, TmRef: number): number {
  return fb.mtc * (Tm - TmRef);
}
