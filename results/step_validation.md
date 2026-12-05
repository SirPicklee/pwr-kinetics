# v0.1 — Reactivity step validation

Keepin six-group U-235 data, beta = 0.006502, Lambda = 0.00002 s.
TR-BDF2, rtol = 1e-8, atol = 1e-10; error measured at 500 points against the exact inhour solution.

## Step response vs exact solution

| rho [$] | rho [pcm] | omega_1 [1/s] | period [s] | prompt root [1/s] | prompt jump b/(b-rho) | sum of delayed amplitudes | t_end [s] | max rel. error | steps (rej.) | time [ms] |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| -2 | -1300.4 | -0.012178 | -82.11668 | -975.43526 | 0.33333 | 0.33352 | 10 | 1.54e-7 | 1358 (1) | 7 |
| -1 | -650.2 | -0.011918 | -83.90414 | -650.40300 | 0.50000 | 0.50031 | 10 | 1.06e-7 | 1174 (1) | 4 |
| -0.5 | -325.1 | -0.011279 | -88.66258 | -487.92080 | 0.66667 | 0.66704 | 10 | 1.03e-7 | 1014 (2) | 2 |
| -0.1 | -65.0 | -0.005811 | -172.08501 | -357.97948 | 0.90909 | 0.90928 | 10 | 1.49e-7 | 770 (2) | 1 |
| 0.1 | 65.0 | 0.010143 | 98.59307 | -293.04175 | 1.11111 | 1.11077 | 10 | 2.32e-7 | 772 (2) | 2 |
| 0.5 | 325.1 | 0.174397 | 5.73405 | -163.36349 | 2.00000 | 1.99005 | 10 | 8.27e-7 | 1008 (1) | 2 |
| 0.9 | 585.2 | 2.637839 | 0.37910 | -36.29040 | 10.00000 | 8.27267 | 10 | 3.29e-5 | 5257 (0) | 8 |
| 1.2 | 780.2 | 66.948050 | 0.01494 | -4.00460 | — | — | 0.2 | 1.86e-5 | 2443 (0) | 3 |

## Stable period: simulation vs inhour

| rho [$] | window [s] | inhour period [s] | simulated period [s] | rel. diff |
|---:|---:|---:|---:|---:|
| 0.05 | 749.7–1203.7 | 227.014165 | 227.013870 | -1.30e-6 |
| 0.2 | 340.5–414.3 | 36.879428 | 36.879380 | -1.30e-6 |
| 0.5 | 73.7–85.2 | 5.734053 | 5.734045 | -1.30e-6 |

Notes: the prompt-jump ratio is compared with the sum of the six delayed-mode amplitudes,
which is what the power settles to right after the prompt transient. The approximation
degrades as rho approaches beta and is undefined at and above prompt critical.
