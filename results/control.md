# v0.5 — Primary loop, rod control and load following

## Primary loop and T_avg programme

| quantity | value | origin |
|---|---:|---|
| loop heat capacity C_L | 1168 MJ/K | RCS volume 11 293 ft³ (Table 11-1) minus core, assumed ρ = 705 kg/m³ |
| loop time constant C_L / W | 12.63 s | derived |
| T_avg at no load | 564.82 K (557 °F) | assumed (typical Westinghouse) |
| T_avg at full load | 581.98 K (587.9 °F) | model (Table 4-1) |
| rod reactivity rate limit | 6.0 pcm/s | assumed (72 steps/min × ~5 pcm/step) |
| controller sample time | 0.5 s | design choice |

## Linearisation check (EOC, rods fixed, −0.5 % load step, 0–300 s)

| quantity | max deviation (nonlinear) | max |nonlinear − linear| | ratio |
|---|---:|---:|---:|
| T_avg [K] | 0.0926 | 7.22e-5 | 7.80e-4 |
| fission power [–] | 5.168e-3 | 1.22e-6 | 2.36e-4 |

The linear model is the analytic Jacobian discretised exactly (zero-order hold, 1 s); the residual
difference is second order in the perturbation.

## LQR designs (discrete, Ts = 0.5 s, doubling algorithm)

Weights: e0 = 1 K, z0 = 5623 K·s, u0 = 6 pcm/s (z0 tuned on the same cost as the rate controller).

| cycle | load | Riccati iterations | relative residual | closed-loop spectral radius | gain on T_avg [pcm/s per K] | gain on rod reactivity [1/s] |
|---|---:|---:|---:|---:|---:|---:|
| BOC | 0.5 | 24 | 1.39e-17 | 0.99999950 | -0.280 | -0.1847 |
| BOC | 0.75 | 24 | 2.27e-17 | 0.99999950 | -0.279 | -0.2025 |
| BOC | 1 | 24 | 5.05e-18 | 0.99999950 | -0.279 | -0.2161 |
| EOC | 0.5 | 24 | 1.26e-18 | 0.99999950 | -0.032 | -0.0928 |
| EOC | 0.75 | 24 | 1.61e-16 | 0.99999950 | -0.027 | -0.0949 |
| EOC | 1 | 24 | 1.61e-16 | 0.99999950 | -0.023 | -0.0965 |

The closed-loop spectral radius is set by the slowest decay-heat group (λ = 10⁻⁶ /s), which the rods cannot
influence; it is below 1 in every design.

## Closed-loop transients

Rate controller: u = −Kp·(T_avg − T_ref), Kp = 7.08 pcm/s per K (PI grid search gave Ki = 0).
Cost J = ∫ (e / 1 K)² + (u / u_max)² dt.

| transient | cycle | control | max |T_avg − T_ref| [K] | final error [K] | cost J [s] | rod travel [pcm] | max |P − L| | steps | time [ms] |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| 10 % step load decrease at t = 10 s | BOC | none | 31.095 | 31.0955 | 722660.1 | 0 | 0.1000 | 1821 | 34 |
| 10 % step load decrease at t = 10 s | BOC | rate (P) | 2.832 | 0.0000 | 253.4 | 464 | 0.1000 | 2877 | 34 |
| 10 % step load decrease at t = 10 s | BOC | LQR | 2.832 | -0.0024 | 155.5 | 166 | 0.1000 | 2153 | 26 |
| 10 % step load decrease at t = 10 s | EOC | none | 3.596 | 3.4930 | 10815.8 | 0 | 0.0951 | 1873 | 22 |
| 10 % step load decrease at t = 10 s | EOC | rate (P) | 2.243 | 0.0000 | 127.9 | 219 | 0.0951 | 2209 | 24 |
| 10 % step load decrease at t = 10 s | EOC | LQR | 2.243 | -0.0022 | 124.0 | 176 | 0.0951 | 2121 | 23 |
| Load follow 100 → 50 → 100 % at 5 %/min (hold 20 min) | BOC | none | 155.815 | 0.0040 | 38277622.0 | 0 | 0.0959 | 7209 | 85 |
| Load follow 100 → 50 → 100 % at 5 %/min (hold 20 min) | BOC | rate (P) | 0.227 | -0.0000 | 21.7 | 768 | 0.0081 | 8420 | 95 |
| Load follow 100 → 50 → 100 % at 5 %/min (hold 20 min) | BOC | LQR | 0.274 | 0.0041 | 63.2 | 709 | 0.0051 | 7629 | 87 |
| Load follow 100 → 50 → 100 % at 5 %/min (hold 20 min) | EOC | none | 17.942 | 0.0001 | 506555.6 | 0 | 0.0091 | 7229 | 77 |
| Load follow 100 → 50 → 100 % at 5 %/min (hold 20 min) | EOC | rate (P) | 0.251 | -0.0000 | 106.6 | 1656 | 0.0053 | 7753 | 84 |
| Load follow 100 → 50 → 100 % at 5 %/min (hold 20 min) | EOC | LQR | 0.331 | 0.0060 | 154.7 | 1643 | 0.0050 | 7680 | 94 |

Notes: without rod control T_avg is held only by the temperature feedback, so it settles far from the
programme (especially at BOC, where the moderator coefficient is almost zero). The LQR uses the full
state, including the precursor and decay-heat states, which cannot be measured in a plant; the rate
controller uses only T_avg and the turbine load. Boron is not modelled, so the rods do all the work.
