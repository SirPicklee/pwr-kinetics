/**
 * Lumped three-node core heat-transfer model and PWR plant data.
 *
 *   C_f dT_f/dt = f P0 n - (T_f - T_c)/R_f
 *   C_c dT_c/dt = (T_f - T_c)/R_f - hA (T_c - T_m)
 *   C_m dT_m/dt = hA (T_c - T_m) + (1 - f) P0 n - 2 W (T_m - T_in)
 *
 * T_f: volume-average fuel temperature, T_c: average cladding temperature,
 * T_m: average core coolant temperature (outlet = 2 T_m - T_in),
 * f: fraction of the power deposited in the fuel, W = mdot * c_p.
 * All temperatures in K, powers in W.
 */

const LB = 0.45359237; // kg
const FT = 0.3048; // m
const INCH = 0.0254; // m
const degFtoK = (f: number) => ((f - 32) * 5) / 9 + 273.15;
const dTFtoK = (f: number) => (f * 5) / 9;

/** Plant data as published, in the published units (Catawba Unit 2). */
export const CATAWBA2_DATA = {
  source: 'Catawba Nuclear Station UFSAR (NRC ML18305A292), Tables 4-1, 4-4, 4-5, Unit 2',
  powerMWt: 3411, // Table 4-1
  fuelHeatFraction: 0.974, // Table 4-1, heat generated in fuel
  effectiveFlowMlbPerHr: 134.0, // Table 4-1, effective flow for heat transfer
  inletTempF: 554.7, // Table 4-1, nominal inlet
  coreRiseF: 66.4, // Table 4-1, average rise in core
  avgCoreTempF: 587.9, // Table 4-1, average in core
  heatTransferAreaFt2: 59866, // Table 4-1
  flowAreaFt2: 51.1, // Table 4-1, effective flow area for heat transfer
  massVelocityMlbPerHrFt2: 2.62, // Table 4-1, average mass velocity
  uo2MassLb: 220012, // Table 4-4
  zrMassLb: 41966, // Table 4-4
  fuelRods: 50592, // Table 4-4
  rodOdIn: 0.374, // Table 4-4
  cladThicknessIn: 0.0225, // Table 4-4
  pelletDiameterIn: 0.3225, // Table 4-4
  activeHeightIn: 144.0, // Table 4-4
  /** Reactor coolant volume [ft^3] (UFSAR Table 11-1). */
  rcsVolumeFt3: 11293,
  /** Table 4-5 design limits [pcm/degF]. */
  ftcBolPcmPerF: -0.9,
  ftcEolPcmPerF: -1.2,
  mtcBolHfpPcmPerF: -0.233, // most positive, BOL 70-100 % FP
  mtcEolHfpPcmPerF: -24, // most positive, EOL HFP (most negative bound: -51)
} as const;

/**
 * Assumed material and coolant properties (not plant data).
 * Typical values at PWR operating conditions; see README for discussion.
 */
export const ASSUMED_PROPERTIES = {
  /** UO2 thermal conductivity near 1000 K, ~95 % TD [W/m/K]. */
  kFuel: 3.0,
  /** UO2 specific heat near 900-1000 K [J/kg/K]. */
  cpFuel: 300,
  /** Zircaloy thermal conductivity near 600 K [W/m/K]. */
  kClad: 17,
  /** Zircaloy specific heat [J/kg/K]. */
  cpClad: 330,
  /** Pellet-cladding gap conductance [W/m^2/K]; burnup dependent, large uncertainty. */
  hGap: 7500,
  /** Water at 15.5 MPa, ~582 K: density [kg/m^3], viscosity [Pa s], conductivity [W/m/K]. */
  rhoWater: 705,
  muWater: 8.6e-5,
  kWater: 0.55,
} as const;

export interface ThermalParams {
  /** Nominal (100 %) thermal power [W]. */
  P0: number;
  /** Fraction of the power deposited in the fuel. */
  fuelFraction: number;
  /** Heat capacities [J/K]. */
  Cf: number;
  Cc: number;
  Cm: number;
  /** Fuel (volume average) to cladding (average) thermal resistance [K/W]. */
  Rf: number;
  /** Cladding (average) to coolant conductance at nominal flow [W/K]. */
  hA: number;
  /**
   * Fraction of the cladding-to-coolant resistance 1/hA that is the film resistance
   * at nominal flow; the film coefficient scales as (flow)^0.8 (Dittus-Boelter).
   */
  filmFraction: number;
  /** Nominal coolant capacity flow mdot*c_p [W/K]. */
  W: number;
  /** Nominal core inlet temperature [K]. */
  Tin: number;
}

/** Derived quantities, kept for reporting. */
export interface ThermalDerivation {
  mdot: number;
  cp: number;
  totalRodLength: number;
  linearPower: number;
  hydraulicDiameter: number;
  reynolds: number;
  prandtl: number;
  hFilm: number;
  /** Per-unit-length resistances [m K/W]. */
  rFuel: number;
  rGap: number;
  rClad: number;
  rFilm: number;
}

/** Build the lumped model from the Catawba 2 data and the assumed properties. */
export function catawba2Thermal(props = ASSUMED_PROPERTIES): { params: ThermalParams; derived: ThermalDerivation } {
  const d = CATAWBA2_DATA;
  const P0 = d.powerMWt * 1e6;
  const mdot = (d.effectiveFlowMlbPerHr * 1e6 * LB) / 3600;
  const dTcore = dTFtoK(d.coreRiseF);
  // c_p chosen so that the published power, flow and core temperature rise are consistent.
  const cp = P0 / (mdot * dTcore);
  const W = mdot * cp;
  const Tin = degFtoK(d.inletTempF);

  const rodOd = d.rodOdIn * INCH;
  const cladId = rodOd - 2 * d.cladThicknessIn * INCH;
  const pelletD = d.pelletDiameterIn * INCH;
  const height = d.activeHeightIn * INCH;
  const totalRodLength = d.fuelRods * height;
  const linearPower = (d.fuelHeatFraction * P0) / totalRodLength;

  // Dittus-Boelter film coefficient from the published flow area and mass velocity.
  const flowArea = d.flowAreaFt2 * FT * FT;
  const wettedPerimeter = d.fuelRods * Math.PI * rodOd;
  const hydraulicDiameter = (4 * flowArea) / wettedPerimeter;
  const G = (d.massVelocityMlbPerHrFt2 * 1e6 * LB) / 3600 / (FT * FT);
  const reynolds = (G * hydraulicDiameter) / props.muWater;
  const prandtl = (cp * props.muWater) / props.kWater;
  const nusselt = 0.023 * reynolds ** 0.8 * prandtl ** 0.4;
  const hFilm = (nusselt * props.kWater) / hydraulicDiameter;

  // Per-unit-length resistances of one rod [m K/W].
  const rFuel = 1 / (8 * Math.PI * props.kFuel); // volume-average fuel to pellet surface
  const rGap = 1 / (Math.PI * pelletD * props.hGap);
  const rClad = Math.log(rodOd / cladId) / (2 * Math.PI * props.kClad);
  const rFilm = 1 / (Math.PI * rodOd * hFilm);

  const params: ThermalParams = {
    P0,
    fuelFraction: d.fuelHeatFraction,
    Cf: d.uo2MassLb * LB * props.cpFuel,
    Cc: d.zrMassLb * LB * props.cpClad,
    Cm: flowArea * height * props.rhoWater * cp,
    Rf: (rFuel + rGap + rClad / 2) / totalRodLength,
    hA: totalRodLength / (rClad / 2 + rFilm),
    filmFraction: rFilm / (rClad / 2 + rFilm),
    W,
    Tin,
  };
  return {
    params,
    derived: {
      mdot,
      cp,
      totalRodLength,
      linearPower,
      hydraulicDiameter,
      reynolds,
      prandtl,
      hFilm,
      rFuel,
      rGap,
      rClad,
      rFilm,
    },
  };
}

/** Cladding-to-coolant conductance at a flow fraction w (film coefficient ~ w^0.8). */
export function hAatFlow(p: ThermalParams, w: number): number {
  const wc = Math.max(w, 1e-6);
  return p.hA / (1 - p.filmFraction + p.filmFraction * wc ** -0.8);
}

export interface Temperatures {
  Tf: number;
  Tc: number;
  Tm: number;
}

/** Steady-state temperatures at relative power n, flow fraction w and inlet temperature Tin. */
export function steadyTemperatures(p: ThermalParams, n: number, flowFraction = 1, Tin = p.Tin): Temperatures {
  const Q = p.P0 * n;
  const Tm = Tin + Q / (2 * p.W * flowFraction);
  const Tc = Tm + (p.fuelFraction * Q) / hAatFlow(p, flowFraction);
  const Tf = Tc + p.fuelFraction * Q * p.Rf;
  return { Tf, Tc, Tm };
}

/**
 * Heat capacity [J/K] of the primary coolant outside the core (one lumped node):
 * RCS volume (Table 11-1) minus the core coolant volume, at the assumed water
 * density, times the derived c_p.
 */
export function catawba2LoopCapacity(th: ThermalParams, props = ASSUMED_PROPERTIES): number {
  const cp = th.W / ((CATAWBA2_DATA.effectiveFlowMlbPerHr * 1e6 * LB) / 3600);
  const coreVolume = th.Cm / (props.rhoWater * cp);
  const volume = CATAWBA2_DATA.rcsVolumeFt3 * FT ** 3 - coreVolume;
  return volume * props.rhoWater * cp;
}
