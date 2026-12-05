# v0.4 — Decay heat, prompt bursts and transient scenarios

## Decay heat: group fit vs Way–Wigner (infinite prior operation)

7 groups, sum of fractions 0.0842 (value at t = 0).

| t after shutdown [s] | Way–Wigner | fit | rel. diff |
|---:|---:|---:|---:|
| 1 | 0.06220 | 0.06273 | 8.57e-3 |
| 10 | 0.03925 | 0.03966 | 1.05e-2 |
| 100 | 0.02476 | 0.02500 | 9.68e-3 |
| 1000 | 0.01562 | 0.01577 | 9.38e-3 |
| 10000 | 0.00986 | 0.00997 | 1.11e-2 |
| 100000 | 0.00622 | 0.00619 | -5.25e-3 |

Way–Wigner is a textbook approximation, not the ANSI/ANS-5.1 standard; it is not intended for t < 1 s.

## Prompt burst: adiabatic point kinetics (6 delayed groups) vs Nordheim–Fuchs

β = 0.0047, Λ = 2×10⁻⁵ s, B = 2.46×10⁻³ per full-power-second (≈ EOC Doppler, adiabatic fuel), start at 10⁻⁹ of nominal.

| ρ₀ [$] | peak NF | peak sim | diff | FWHM NF [ms] | FWHM sim [ms] | diff | energy NF [FP·s] | energy sim [FP·s] | diff |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1.2 | 8.98 | 10.01 | 11.43 % | 75.01 | 75.48 | 0.63 % | 0.764 | 1.151 | 50.59 % |
| 1.45 | 45.46 | 46.51 | 2.32 % | 33.34 | 33.41 | 0.21 % | 1.720 | 1.929 | 12.20 % |
| 2 | 224.49 | 225.56 | 0.47 % | 15.00 | 15.01 | 0.08 % | 3.821 | 3.924 | 2.70 % |
| 3 | 897.97 | 899.04 | 0.12 % | 7.50 | 7.52 | 0.21 % | 7.642 | 7.696 | 0.70 % |
| 5 | 3591.87 | 3592.94 | 0.03 % | 3.75 | 3.76 | 0.21 % | 15.285 | 15.312 | 0.18 % |

Energy is taken 5 FWHM after the peak. Delayed neutrons, which the Nordheim–Fuchs model neglects, keep the
power up after the burst; their share shrinks as ρ₀ − β grows, and the simulation converges to the model.

## Transient scenarios

Sources: Catawba UFSAR Table 15-25 (ejected worths, β_eff, initial power), Table 15-7 and Section 15.0
(trip delays, rod drop curve, 4 % Δk/k trip reactivity), Table 15-20 (loss-of-flow sequence).
Assumed: high-flux set points 118 % / 35 %,
ejection over 0.1 s, pump coastdown 1/(1 + t/5 s), cosine integral rod worth, decay heat from the Way–Wigner fit.

| scenario | trip | signal [s] | rods start [s] | peak fission power [× nominal] (t [s]) | peak thermal power | peak T_fuel [K] (ΔT) | peak T_cool [K] | energy 0–t_end [FP·s] | thermal power at t_end | steps | time [ms] |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Rod ejection, BOC full power (102 %), $0.19 | high neutron flux (high setting) | 0.0753 | 0.5753 | 1.260 (0.149) | 1.240 | 987.3 (+27.8) | 583.54 | 4.909 | 5.501e-2 | 1961 | 26 |
| Rod ejection, BOC zero power, $1.32 | high neutron flux (low setting) | 0.2771 | 0.7771 | 40.03 (0.345) | 36.69 | 840.3 (+276.7) | 576.36 | 4.224 | 3.781e-3 | 3374 | 29 |
| Rod ejection, EOC full power (102 %), $0.26 | high neutron flux (high setting) | 0.0573 | 0.5573 | 1.367 (0.118) | 1.339 | 984.4 (+25.0) | 583.44 | 4.904 | 5.958e-2 | 1969 | 14 |
| Rod ejection, EOC zero power, $1.45 | high neutron flux (low setting) | 0.2470 | 0.7470 | 34.66 (0.303) | 31.76 | 713.8 (+150.3) | 570.42 | 2.201 | 1.688e-3 | 3390 | 22 |
| Manual scram from full power, BOC | manual | 1.0000 | 1.0000 | 1.000 (1.200) | 1.000 | 951.7 (+0.0) | 581.98 | 17.472 | 1.745e-2 | 6448 | 45 |
| Complete loss of forced flow (4 pumps), BOC | reactor coolant pump undervoltage | 0.0000 | 1.5000 | 1.000 (0.000) | 1.000 | 953.7 (+2.0) | 590.16 | 5.191 | 5.342e-2 | 1705 | 15 |

### Zero-power ejections vs Nordheim–Fuchs estimate

B from the Doppler slope at the initial fuel temperature with adiabatic fuel: B = |dρ/dT_f| · f · P0 / C_f.

| scenario | ρ₀ − β [$] | B | NF peak | simulated peak | ratio |
|---|---:|---:|---:|---:|---:|
| Rod ejection, BOC zero power, $1.32 | 0.32 | 2.336e-3 | 34.4 | 40.0 | 1.165 |
| Rod ejection, EOC zero power, $1.45 | 0.45 | 3.115e-3 | 35.9 | 34.7 | 0.965 |

Differences come from the 0.1 s ejection ramp, heat transfer out of the fuel, the √T Doppler shape and
delayed neutrons, none of which the Nordheim–Fuchs estimate contains.

### Thermal power after a manual scram (BOC, from full power, rods released at t = 1 s)

| time after scram [s] | thermal power | fission power | decay-heat groups only | Way–Wigner |
|---:|---:|---:|---:|---:|
| 1 | 0.9519 | 9.477e-1 | 0.0627 | 0.0622 |
| 3 | 0.1439 | 9.140e-2 | 0.0495 | 0.0499 |
| 10 | 0.0881 | 4.877e-2 | 0.0397 | 0.0392 |
| 30 | 0.0523 | 2.120e-2 | 0.0311 | 0.0315 |
| 60 | 0.0371 | 9.429e-3 | 0.0276 | 0.0274 |
| 100 | 0.0289 | 3.771e-3 | 0.0250 | 0.0248 |
| 300 | 0.0199 | 1.558e-4 | 0.0197 | 0.0199 |
| 599 | 0.0175 | 3.767e-6 | 0.0174 | 0.0173 |

For the first minutes the fission power from delayed neutrons (≈80 s period after a large negative
insertion) still adds to the decay heat.

### Comparison with the Catawba rod-ejection results

Catawba Table 15-25 reports hot-spot fuel temperatures (Fq = 4.75–20.78 after ejection), which a point model
cannot give; the temperatures above are core averages and are not directly comparable.
