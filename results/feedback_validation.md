# v0.3 — Thermal model and temperature feedback

Plant data: Catawba Nuclear Station UFSAR (NRC ML18305A292), Tables 4-1, 4-4, 4-5, Unit 2.

## Lumped model parameters

| quantity | value | origin |
|---|---:|---|
| P0 | 3411 MW | Table 4-1 |
| fraction of power in fuel | 0.974 | Table 4-1 |
| effective core flow | 16884 kg/s | Table 4-1 |
| c_p (from P0 / (mdot ΔT_core)) | 5477 J/kg/K | derived |
| T_in | 563.54 K | Table 4-1 |
| linear power (fuel share) | 17.95 kW/m | derived (Table 4-1 lists 5.44 kW/ft = 17.85 kW/m) |
| hydraulic diameter | 12.58 mm | derived from flow area and rod count |
| Re / Pr | 5.196e+5 / 0.856 | derived (assumed μ, k of water) |
| h film (Dittus–Boelter) | 35330 W/m²/K | derived |
| k_fuel, h_gap, k_clad | 3, 7500, 17 | assumed |
| R′ fuel / gap / clad / film | 0.01326 / 0.00518 / 0.00120 / 0.00095 m·K/W | derived |
| C_f / C_c / C_m | 29.94 / 6.28 / 67.04 MJ/K | Table 4-4 masses × assumed c_p; coolant from flow area × height |
| fuel time constant C_f R_f | 3.08 s | derived |
| core transit time C_m / W | 0.725 s | derived |

## Full-power steady state

| quantity | model | published |
|---|---:|---:|
| core average coolant temperature | 581.98 K (587.9 °F) | 587.9 °F |
| core outlet temperature | 600.43 K (621.1 °F) | inlet + core rise = 621.1 °F |
| average cladding temperature | 609.8 K | — |
| average fuel temperature | 951.7 K | — (depends on assumed k_fuel, h_gap) |

## Reactivity coefficients (Catawba Table 4-5 design limits)

| cycle | FTC [pcm/K] | MTC [pcm/K] | Doppler power coeff. [pcm/%] | total power coeff. [pcm/%] | Doppler power defect 0→100 % [pcm] |
|---|---:|---:|---:|---:|---:|
| BOC | -1.62 | -0.42 | -6.29 | -6.37 | -711 |
| EOC | -2.16 | -43.20 | -8.39 | -16.36 | -948 |

Published Doppler-only power coefficient (Catawba Table 4-5): upper curve −19.4 to −12.6, lower curve −9.5 to −6.0 pcm/%.
The model falls on the lower curve, i.e. a comparatively weak Doppler feedback; the fuel temperature rise
with power depends on the assumed fuel conductivity and gap conductance.

## $1 step with adiabatic Doppler feedback, Thermal Reactor IV (B = 2.5e-6) (Ganapol 2024, Table 6a)

> Note: The paper prints beta = 0.000645 for TRIV, but its beta_i sum to 0.00645 and only rho0 = 0.00645 reproduces the reference values (with 0.000645 the error is ~100 %).

| rtol | t [s] | reference | TR-BDF2 | rel. diff |
|---:|---:|---:|---:|---:|
| 1e-6 | 1 | 805.2781254488 | 805.2796272 | 1.86e-6 |
| 1e-6 | 100 | 3.549601214084 | 3.549463793 | -3.87e-5 |
| 1e-8 | 1 | 805.2781254488 | 805.2782139 | 1.10e-7 |
| 1e-8 | 100 | 3.549601214084 | 3.549594899 | -1.78e-6 |
| 1e-10 | 1 | 805.2781254488 | 805.2781296 | 5.22e-9 |
| 1e-10 | 100 | 3.549601214084 | 3.549600926 | -8.12e-8 |

## New equilibrium after a rod step (simulated 3000 s vs analytic)

| cycle | ρ_ext [pcm] | analytic P/P0 | simulated P/P0 | rel. diff | ΔT_f [K] | ΔT_m [K] |
|---|---:|---:|---:|---:|---:|---:|
| BOC | -300 | 0.551119 | 0.551119 | -4.67e-13 | -174.24 | -8.279 |
| BOC | -100 | 0.845394 | 0.845394 | -2.81e-13 | -60.01 | -2.852 |
| BOC | 10 | 1.015734 | 1.015734 | -1.29e-12 | 6.11 | 0.290 |
| BOC | 50 | 1.079168 | 1.079168 | -1.16e-12 | 30.73 | 1.460 |
| BOC | 100 | 1.159578 | 1.159578 | 8.03e-13 | 61.94 | 2.943 |
| EOC | -300 | 0.818333 | 0.818333 | 4.09e-13 | -70.52 | -3.351 |
| EOC | -100 | 0.939044 | 0.939044 | -3.51e-13 | -23.66 | -1.124 |
| EOC | 10 | 1.006117 | 1.006117 | 1.84e-13 | 2.37 | 0.113 |
| EOC | 50 | 1.030625 | 1.030625 | 1.46e-13 | 11.89 | 0.565 |
| EOC | 100 | 1.061347 | 1.061347 | 1.45e-13 | 23.81 | 1.132 |

## Energy balance (EOC, −300 pcm step, 0–20 s, trapezoidal quadrature on 40 000 intervals)

| fission energy [GJ] | stored-heat change [GJ] | removed by coolant [GJ] | imbalance / fission energy |
|---:|---:|---:|---:|
| 55.7737 | -2.2197 | 57.9934 | 1.91e-7 |

## Sample transients (rod step at t = 0 from full power)

| cycle | Doppler form | ρ_ext [pcm] | P/P0 right after prompt jump (t = 0.1 s) | max fuel T [K] | P/P0 at 10 s | P/P0 at 60 s | P/P0 at 300 s | steps | time [ms] |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| BOC | sqrt | 100 | 1.1829 | 1013.6 | 1.1330 | 1.1516 | 1.1594 | 3178 | 9 |
| BOC | sqrt | -300 | 0.6802 | 948.3 | 0.6627 | 0.5927 | 0.5524 | 3260 | 10 |
| BOC | linear | 100 | 1.1829 | 1012.6 | 1.1316 | 1.1495 | 1.1569 | 3178 | 11 |
| BOC | linear | -300 | 0.6802 | 948.3 | 0.6561 | 0.5785 | 0.5305 | 3260 | 9 |
| EOC | sqrt | 100 | 1.1787 | 975.5 | 1.0571 | 1.0602 | 1.0613 | 3194 | 8 |
| EOC | sqrt | -300 | 0.6828 | 948.3 | 0.8341 | 0.8226 | 0.8184 | 3278 | 9 |

Decay heat is not modelled in v0.3, so the power after a large negative step falls faster than in a real core.
