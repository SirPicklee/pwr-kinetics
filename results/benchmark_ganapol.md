# v0.2 — Ganapol (2024) point-kinetics benchmarks

Reference: B. D. Ganapol, *A Precision Benchmark Suite for Nuclear Reactor Point Kinetics
Equations via Converged Accelerated Taylor Series (CATS)*, Nucl. Sci. Eng. 198 (2024)
1497–1533, arXiv:2406.11822. Reference values are the 12-place BEFD/CATS results.

## $0.5 step, Fast Reactor I (Lambda = 1e-7 s) (Table 1b)

| t [s] | reference | exact (inhour) | rel. diff exact | TR-BDF2 (rtol 1e-8) | rel. diff TR-BDF2 |
|---:|---:|---:|---:|---:|---:|
| 0.1 | 2.075317162481 | 2.075317162481 | 1.06e-13 | 2.075317202 | 1.89e-8 |
| 1 | 2.655852959358 | 2.655852959358 | 1.42e-13 | 2.655853159 | 7.51e-8 |
| 10 | 12.74653966786 | 12.74653966786 | 2.26e-13 | 12.74655867 | 1.49e-6 |
| 100 | 13128727.69403 | 13128727.69403 | 3.72e-13 | 13128981.44 | 1.93e-5 |

| rtol | max rel. error | steps (rej.) | time [ms] |
|---:|---:|---:|---:|
| 1e-4 | 8.96e-3 | 164 (6) | 2.8 |
| 1e-5 | 1.93e-3 | 339 (7) | 2.8 |
| 1e-6 | 4.16e-4 | 717 (9) | 3.2 |
| 1e-7 | 8.97e-5 | 1530 (18) | 3.4 |
| 1e-8 | 1.93e-5 | 3281 (20) | 4.6 |
| 1e-9 | 4.17e-6 | 7052 (21) | 9.6 |
| 1e-10 | 8.97e-7 | 15175 (23) | 19.4 |

Observed scaling: error ∝ rtol^0.67, steps ∝ rtol^-0.33.

## $0.1/s ramp, thermal reactor (Lambda = 2e-5 s) (Table 3a)

> Note: The table caption as extracted names Thermal Reactor II with Lambda = 5e-4 s, but the reference values are reproduced only with the Thermal Reactor III set (beta = 0.007, Lambda = 2e-5 s); with TRII the difference is 2.6 % at t = 2 s independent of tolerance.

| t [s] | reference | TR-BDF2 (rtol 1e-8) | rel. diff |
|---:|---:|---:|---:|
| 2 | 1.338200050049 | 1.338200393 | 2.56e-7 |
| 4 | 2.228441896810 | 2.228443655 | 7.89e-7 |
| 6 | 5.582052448674 | 5.582061950 | 1.70e-6 |
| 8 | 42.78629573112 | 42.78646599 | 3.98e-6 |
| 10 | 451163.6239090 | 451171.2029 | 1.68e-5 |

| rtol | max rel. error | steps (rej.) | time [ms] |
|---:|---:|---:|---:|
| 1e-4 | 8.50e-3 | 125 (2) | 0.9 |
| 1e-5 | 1.76e-3 | 262 (2) | 0.6 |
| 1e-6 | 3.70e-4 | 561 (0) | 1.3 |
| 1e-7 | 7.87e-5 | 1207 (0) | 2.6 |
| 1e-8 | 1.68e-5 | 2607 (0) | 4.0 |
| 1e-9 | 3.60e-6 | 5630 (0) | 8.2 |
| 1e-10 | 7.72e-7 | 12155 (0) | 16.9 |

Observed scaling: error ∝ rtol^0.67, steps ∝ rtol^-0.33.

## Zig-zag ramp, Thermal Reactor I (Lambda = 5e-4 s) (Table 4)

| t [s] | reference | TR-BDF2 (rtol 1e-8) | rel. diff |
|---:|---:|---:|---:|
| 0.5 | 1.721422422085 | 1.721423621 | 6.96e-7 |
| 1 | 1.211127414825 | 1.211128000 | 4.84e-7 |
| 1.5 | 1.892226140394 | 1.892227996 | 9.81e-7 |
| 2 | 2.521600530004 | 2.521602801 | 9.01e-7 |
| 10 | 12.04710535483 | 12.04712756 | 1.84e-6 |

| rtol | max rel. error | steps (rej.) | time [ms] |
|---:|---:|---:|---:|
| 1e-4 | 7.87e-4 | 64 (8) | 0.2 |
| 1e-5 | 1.79e-4 | 120 (5) | 0.3 |
| 1e-6 | 3.93e-5 | 248 (4) | 0.4 |
| 1e-7 | 8.52e-6 | 521 (3) | 1.0 |
| 1e-8 | 1.84e-6 | 1113 (3) | 1.5 |
| 1e-9 | 3.97e-7 | 2384 (3) | 3.4 |
| 1e-10 | 8.56e-8 | 5126 (3) | 7.2 |

Observed scaling: error ∝ rtol^0.66, steps ∝ rtol^-0.32.

## Stable-period bias vs tolerance (Keepin U-235, +$0.2)

Inhour period: 36.879428 s.

| rtol | rel. diff of simulated period |
|---:|---:|
| 1e-4 | -5.86e-4 |
| 1e-5 | -1.28e-4 |
| 1e-6 | -2.77e-5 |
| 1e-7 | -5.99e-6 |
| 1e-8 | -1.30e-6 |
| 1e-9 | -2.89e-7 |
| 1e-10 | -7.12e-8 |

Observed scaling: |bias| ∝ rtol^0.66.

Expected scaling for a second-order method with a local error estimate of order h^3:
step size ∝ rtol^(1/3), global error ∝ h^2 ∝ rtol^(2/3), steps ∝ rtol^(-1/3).
