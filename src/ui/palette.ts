/**
 * Chart colours: categorical slots in fixed order (dark-surface steps of the
 * validated reference palette). A chart never shows more than four series, and
 * an entity keeps its slot across charts (colour follows the entity).
 */

export const SERIES = {
  1: '#338ced', // blue
  2: '#e76624', // orange
  3: '#00a888', // aqua
  4: '#d28e05', // yellow
} as const;

export const INK = {
  primary: '#efefef',
  secondary: '#9c9c9c',
  grid: '#2c2c2c',
  surface: '#191919',
} as const;

/** Fixed entity -> slot assignments used across the app. */
export const COLOR = {
  fission: SERIES[1],
  thermal: SERIES[2],
  Tf: SERIES[2],
  Tc: SERIES[4],
  Tm: SERIES[1],
  Tin: SERIES[3],
  rhoExt: SERIES[1],
  rhoDoppler: SERIES[2],
  rhoModerator: SERIES[3],
  rhoTotal: SERIES[4],
  flow: SERIES[3],
  none: SERIES[4],
  P: SERIES[1],
  LQR: SERIES[2],
  load: SERIES[3],
  ref: INK.secondary,
} as const;
