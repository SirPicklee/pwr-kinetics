# pwr-kinetics — PWR Point Kinetics and Plant Transient Simulator

A browser-based transient simulator for a **3411 MWt four-loop pressurized water reactor**: six-group point kinetics, lumped fuel–cladding–coolant heat transfer, Doppler and moderator feedback, fission-product decay heat, a primary loop with a steam generator, reactor protection and control-rod controllers. It runs entirely in the browser (TypeScript, React, Recharts) on a stiff ODE solver written for this project. Every part is checked against an independent reference: exact analytic solutions, a published 12-digit benchmark suite, the Nordheim–Fuchs burst model and published plant data.

![Control room: end-of-cycle core under LQR rod control while the turbine load ramps from 100 % to 60 % at 5 %/min](docs/control-room.jpg)

The app has four tabs:

- **Control room** — the plant runs live (1×, 10× or 60×). Change the turbine load, drive the rods by hand or switch on automatic control, press SCRAM, trip the coolant pumps or eject a control rod.
- **Accident scenarios** — rod ejection at full and zero power, manual scram and complete loss of flow, with the rod worth, core state, trips and decay heat adjustable.
- **Controller comparison** — a 10 % load step and 100 → 50 → 100 % load following with no rod control, a rate controller and an LQR.
- **Validation & model** — the equations, sources and assumptions, and the validation set below, recomputed in the browser when the tab opens.

## Headline results

| Check | Reference | pwr-kinetics | Difference |
|---|---|---|---|
| $0.5 step, fast reactor, Λ = 10⁻⁷ s: exact inhour solution | Ganapol (2024), 12 digits | same 13 digits | ≤ 4 × 10⁻¹³ |
| Same step, TR-BDF2 solver (rtol 10⁻⁸), 1 to 10⁷ × power | Ganapol (2024) | — | ≤ 1.9 × 10⁻⁵ |
| $0.1/s ramp to 4.5 × 10⁵ × power | Ganapol (2024) | — | ≤ 1.7 × 10⁻⁵ |
| Zig-zag reactivity, four legs | Ganapol (2024) | — | ≤ 1.8 × 10⁻⁶ |
| $1 step with adiabatic Doppler feedback | Ganapol (2024) | — | ≤ 1.8 × 10⁻⁶ |
| Reactivity steps −$2 … +$1.2 vs exact inhour solution | analytic | — | ≤ 3.3 × 10⁻⁵ |
| Prompt burst at $5 vs Nordheim–Fuchs | analytic | peak, width, energy | ≤ 0.2 % |
| New equilibrium power after a rod step | analytic | 10 cases | ≤ 1.3 × 10⁻¹² |
| Core average / outlet temperature at full power | Catawba UFSAR: 587.9 / 621.1 °F | 587.9 / 621.1 °F | exact (by construction) |
| Doppler power coefficient | Catawba UFSAR: −19.4 … −6.0 pcm/% | −6.3 (BOC), −8.4 (EOC) | inside the range |
| Energy balance over a 20 s transient | conservation | — | 2 × 10⁻⁷ |

## Features

- **Kinetics:** six delayed-neutron groups (Keepin U-235 data); exact step solution from all seven roots of the inhour equation; prompt-jump ratio, stable period
- **Thermal model:** three lumped nodes (fuel, cladding, core coolant) derived from the Catawba Unit 2 core data; flow-dependent film coefficient (Dittus–Boelter)
- **Feedback:** √T-shaped Doppler and linear moderator coefficients at beginning and end of cycle (Catawba design limits)
- **Decay heat:** seven exponential groups that respond to the power history
- **Primary loop:** one lumped node for the coolant outside the core; the steam generator removes the turbine load; after a trip the turbine trips and the steam dump holds no-load temperature
- **Protection:** high-flux and low-flow trips located to 10⁻⁹ s by event detection, trip delays, rod drop curve and 4 % Δk/k scram worth from the plant safety analysis
- **Control:** rate controller and gain-scheduled discrete LQR (Riccati equation solved by the doubling algorithm), both sampled at 0.5 s and limited to 6 pcm/s
- **Solver:** adaptive TR-BDF2, L-stable and second order, analytic Jacobians, breakpoints for discontinuous inputs
- **Tests:** 92 Vitest tests and five validation scripts that write the tables in `results/`

## Theory in short

**Point kinetics.** The fission power *n* (relative to nominal) and six precursor groups obey

$$\frac{dn}{dt} = \frac{\rho - \beta}{\Lambda} n + \sum_i \lambda_i C_i, \qquad \frac{dC_i}{dt} = \frac{\beta_i}{\Lambda} n - \lambda_i C_i .$$

For a reactivity step the solution is a sum of seven exponentials whose rates are the roots of the inhour equation $\rho = \omega\Lambda + \sum_i \beta_i \omega/(\omega + \lambda_i)$; this exact solution is the first check of the numerical solver.

**Heat transfer and feedback.**

$$C_f \dot T_f = fP - \frac{T_f - T_c}{R_f}, \quad C_c \dot T_c = \frac{T_f - T_c}{R_f} - hA(w)(T_c - T_m), \quad C_m \dot T_m = hA(w)(T_c - T_m) + (1-f)P - 2Ww(T_m - T_{in})$$

$$\rho = \rho_{rods} + 2\,\mathrm{FTC}\sqrt{T_{FTC}}\left(\sqrt{T_f} - \sqrt{T_{f,0}}\right) + \mathrm{MTC}\,(T_m - T_{m,0})$$

**Decay heat.** $\dot H_j = \lambda_j (a_j n - H_j)$ and $P = P_0\left[(1 - \sum a_j)\,n + \sum H_j\right]$, so the thermal power equals $P_0 n$ at steady state and falls to $\sum a_j e^{-\lambda_j t}$ after shutdown.

**Primary loop.** $C_L \dot T_{in} = 2Ww(T_m - T_{in}) - L(t)P_0$, with the turbine load *L(t)*.

**Solver.** The system is stiff: the prompt time scale is ~10⁻⁵ s and the thermal ones are seconds to minutes. TR-BDF2 takes a trapezoidal stage and a BDF2 stage that share one LU factorisation; the local error is estimated from the stage derivatives and filtered through the iteration matrix.

## Verification and validation

The five scripts in `scripts/validate-*.ts` regenerate everything below (`npm run validate`); the tables are in `results/`.

### 1. Exact solutions

Reactivity steps from −$2 to +$1.2 agree with the exact inhour solution to ≤ 8 × 10⁻⁷ up to +$0.5 and to ≤ 3.3 × 10⁻⁵ near and above prompt critical (+$0.9, +$1.2), where the power grows fastest and the error accumulates. The stable period from the simulation matches the inhour period (36.879 s at +$0.2).

### 2. Ganapol's precision benchmark suite

B. D. Ganapol, *A Precision Benchmark Suite for Nuclear Reactor Point Kinetics Equations via Converged Accelerated Taylor Series (CATS)*, Nucl. Sci. Eng. 198 (2024) 1497–1533, gives 10–12-digit reference values. The exact inhour solution reproduces the $0.5 fast-reactor step to 13 digits, and the solver converges to every case as the tolerance is tightened:

| rtol | step, fast reactor | ramp | zig-zag |
|---|---|---|---|
| 10⁻⁴ | 9.0 × 10⁻³ | 8.5 × 10⁻³ | 7.9 × 10⁻⁴ |
| 10⁻⁶ | 4.2 × 10⁻⁴ | 3.7 × 10⁻⁴ | 3.9 × 10⁻⁵ |
| 10⁻⁸ | 1.9 × 10⁻⁵ | 1.7 × 10⁻⁵ | 1.8 × 10⁻⁶ |
| 10⁻¹⁰ | 9.0 × 10⁻⁷ | 7.7 × 10⁻⁷ | 8.6 × 10⁻⁸ |

The error scales as rtol^0.67 and the number of steps as rtol^−0.33, exactly as expected for a second-order method whose step size follows rtol^(1/3). The small bias of the simulated stable period (−1.3 × 10⁻⁶ at rtol 10⁻⁸) shrinks at the same rate, so it is solver error, not physics.

Two points in the paper did not match as printed, and both were resolved numerically:

- The ramp table is captioned with the Thermal Reactor II data (Λ = 5 × 10⁻⁴ s), but its values are reproduced only with Thermal Reactor III (β = 0.007, Λ = 2 × 10⁻⁵ s), to 10⁻⁹. With TRII the difference is 2.6 % at any tolerance.
- Thermal Reactor IV is printed with β = 0.000645, but its βᵢ sum to 0.00645 and only that value reproduces the adiabatic-feedback results (to 10⁻⁸; the printed value is 100 % off).

### 3. Prompt bursts and Nordheim–Fuchs

Above prompt critical with adiabatic Doppler feedback, the Nordheim–Fuchs model gives the peak power, burst width and energy in closed form. It neglects delayed neutrons, so the simulation should approach it as ρ₀ − β grows, and it does:

| ρ₀ | peak power, simulated / NF | burst width | burst energy |
|---|---|---|---|
| $1.2 | 1.114 | 1.006 | 1.51 |
| $1.45 | 1.023 | 1.002 | 1.12 |
| $2 | 1.005 | 1.001 | 1.03 |
| $3 | 1.001 | 1.002 | 1.007 |
| $5 | 1.0003 | 1.002 | 1.002 |

### 4. Plant model against Catawba Unit 2

The core is built from the Catawba Nuclear Station UFSAR (NRC ML18305A292), Tables 4-1, 4-4 and 4-5: power, flow, inlet temperature, core temperature rise, heat-transfer area, UO₂ and zirconium masses and rod geometry. The coolant heat capacity is chosen so that power, flow and temperature rise are consistent (c_p = 5477 J/kg·K). Fuel conductivity and gap conductance are assumed (see Limitations); with them the average fuel temperature is 952 K and the fuel time constant 3.1 s. The Doppler-only power coefficient comes out at −6.3 pcm/% (BOC) and −8.4 pcm/% (EOC), on the lower of the two published curves (−9.5 … −6.0); the model's Doppler feedback is therefore on the weak side.

### 5. Accident scenarios

Rod worths, β_eff (0.56 % BOC, 0.47 % EOC), initial power and trip delays are from Catawba UFSAR Tables 15-25, 15-7 and 15-20.

| Scenario | Trip (rods move) | Peak fission power | Core-average fuel ΔT |
|---|---|---|---|
| Rod ejection, BOC full power, $0.19 | high flux, 0.575 s | 1.26 × | +28 K |
| Rod ejection, BOC zero power, $1.32 | high flux (low setting), 0.777 s | 40 × | +277 K |
| Rod ejection, EOC full power, $0.26 | high flux, 0.557 s | 1.37 × | +25 K |
| Rod ejection, EOC zero power, $1.45 | high flux (low setting), 0.747 s | 35 × | +150 K |
| Manual scram (BOC) | 1.0 s | — | thermal power 1.75 % after 10 min (Way–Wigner: 1.73 %) |
| Loss of all four pumps (BOC) | undervoltage, 1.5 s (as in the UFSAR) | — | coolant +8 K |

At zero power the BOC case is the more severe one even though its ejected worth is smaller ($1.32 vs $1.45): the BOC Doppler coefficient is weaker (−1.62 vs −2.16 pcm/K), so the fuel must heat more before the burst ends. The accident analysis reports hot-spot temperatures (peaking factors 5–21 after an ejection), which a point model cannot give, so the temperatures above are not comparable with those figures.

### 6. Rod control and load following

Both controllers move the rods at up to 6 pcm/s and are tuned on the same cost, ∫(e/1 K)² + (u/u_max)² dt, for a 10 % load step.

| Transient (BOC) | Control | max \|T_avg − T_ref\| | cost | rod travel |
|---|---|---|---|---|
| 10 % step | none | 31 K (never returns) | 7 × 10⁵ | 0 |
| 10 % step | rate controller | 2.83 K | 253 | 464 pcm |
| 10 % step | LQR | 2.83 K | 156 | 166 pcm |
| 100 → 50 → 100 % at 5 %/min | rate controller | 0.23 K | 22 | 768 pcm |
| 100 → 50 → 100 % at 5 %/min | LQR | 0.27 K | 63 | 709 pcm |

Findings:

- **The best PI controller has no integral term.** A grid search over Kp and Ki chose Ki = 0: the rod drive already integrates the rate command, so a proportional rate law is integral control of rod position — which is how Westinghouse rod control works.
- **The LQR wins the case it was designed for and loses the other.** On the step both controllers hit the rod-speed limit and reach the same peak error, but the LQR settles without overshoot and uses a third of the rod travel. On the load ramp the rate controller is three times better, because the LQR's design model contains no ramp disturbance. Optimal control is optimal for its model and cost, not in general.
- **Without rod control the temperature feedback alone does not hold T_avg** — especially at BOC, where the moderator coefficient is almost zero.
- The linearised plant used for the LQR reproduces the nonlinear response to 8 × 10⁻⁴ of the deviation, and the Riccati residuals are ≤ 2 × 10⁻¹⁶.

### 7. A bug the tests found: overcooling after a scram

In the first version of the control room the turbine kept running after a reactor trip. The steam generator then removed full power from a shut-down core, the primary cooled by tens of kelvin, and with the strong end-of-cycle moderator coefficient the feedback added several thousand pcm — enough to cancel the scram and make the core critical again. Real plants trip the turbine with the reactor and let the steam dump hold no-load temperature; the simulator now does the same, and a test checks that the core stays more than 1000 pcm subcritical ten minutes after a scram.

## Usage

Requires Node.js 22.18 or later.

```bash
npm install
npm run dev          # the app at http://localhost:5173
npm test             # 92 tests
npm run typecheck
npm run validate     # regenerates results/*.md and results/*.json
npm run build        # static site in dist/
```

The two helper scripts that produced fitted constants can be rerun:

```bash
node scripts/fit-decay-heat.ts      # decay-heat groups (Way–Wigner fit)
node scripts/tune-controllers.ts    # controller gains (grid search)
```

## Layout

```
src/core/          physics and numerics (no UI code)
  solver.ts          adaptive TR-BDF2 with breakpoints and event location
  kinetics.ts        point kinetics, adiabatic feedback variant
  inhour.ts          inhour roots, exact step response, prompt jump
  thermal.ts         Catawba 2 data, lumped heat-transfer model
  feedback.ts        Doppler and moderator reactivity
  decayHeat.ts       decay-heat groups
  plant.ts           coupled plant model with analytic Jacobian
  protection.ts      trips, rod drop curve, scram reactivity
  scenario.ts        accident scenarios with reactor protection
  control.ts         T_avg programme, rate controller, LQR, closed-loop runner
  matrix.ts          matrix exponential, ZOH discretisation, Riccati solver
src/benchmarks/    Ganapol (2024) reference values
src/sim/           web worker, live simulation, in-browser validation
src/ui/            React components
tests/             Vitest tests
scripts/           validation, fitting and tuning scripts
results/           validation tables (Markdown and JSON)
```

## Limitations

- **Point model:** core-average temperatures only; no spatial power shape, so no hot-spot temperatures and no DNBR.
- **Single-phase coolant:** no boiling, no pressurizer and no pressure calculation.
- **Ideal steam generator:** it removes exactly the demanded load; no secondary-side dynamics.
- **No boron and no xenon:** load following is done by the rods alone.
- **Decay heat** is a fit to the Way–Wigner formula (within 1.2 % of it from 1 s to 10⁵ s), not the ANSI/ANS-5.1 standard.
- **The LQR uses the full state,** including precursor and decay-heat states that a plant cannot measure; it is an idealised reference, not a deployable design.
- **Assumed values** (not from the plant documents): UO₂ conductivity 3 W/m·K, gap conductance 7500 W/m²·K, cladding conductivity 17 W/m·K, water properties at 15.5 MPa, high-flux set points 118 % / 35 %, rod ejection over 0.1 s, pump coastdown 1/(1 + t/5 s), cosine integral rod worth, no-load T_avg 557 °F, rod speed 6 pcm/s, steam dump gain 1 %/K and capacity 40 %.

## Data and references

- G. R. Keepin, *Physics of Nuclear Kinetics*, Addison-Wesley (1965) — six-group delayed-neutron data.
- B. D. Ganapol, *A Precision Benchmark Suite for Nuclear Reactor Point Kinetics Equations via Converged Accelerated Taylor Series (CATS)*, Nucl. Sci. Eng. 198 (2024) 1497–1533, arXiv:2406.11822.
- Catawba Nuclear Station UFSAR, Chapters 4, 5, 11 and 15 (U.S. NRC ADAMS ML18305A292, ML20106E945 and related documents).
- R. E. Bank et al., *Transient simulation of silicon devices and circuits*, IEEE Trans. CAD 4 (1985); M. E. Hosea and L. F. Shampine, *Analysis and implementation of TR-BDF2*, Appl. Numer. Math. 20 (1996) — the TR-BDF2 method.
- K. Way and E. Wigner, *The rate of decay of fission products*, Phys. Rev. 73 (1948) — decay-heat formula.

## Version history

| Version | Added |
|---|---|
| 0.1 | Six-group point kinetics, TR-BDF2 solver, exact inhour solution and prompt-jump checks |
| 0.2 | Ganapol (2024) benchmarks, reactivity programmes, tolerance study |
| 0.3 | Lumped thermal model from Catawba data, Doppler and moderator feedback, adiabatic benchmark |
| 0.4 | Decay heat, flow-dependent heat transfer, reactor protection with event location, accident scenarios, Nordheim–Fuchs |
| 0.5 | Primary loop and steam generator, rate controller and LQR, load following |
| 0.6 | Browser app: control room, accident scenarios, controller comparison, in-browser validation |
| 1.0 | First public release |

Author: SirPicklee
