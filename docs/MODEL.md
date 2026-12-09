# UrbanWasteSim — Model specification (engine v0.3.0)

This document is the reference for the equations, assumptions and checks implemented in
`backend/app/simulation/`. Cite this file (and the engine version) when reporting results.

## 1. Waste generation

For year *t* = 0 … T−1:

| Symbol | Meaning | Unit |
|---|---|---|
| P₀ | base population of the study area | persons |
| g_p | population growth rate | fraction/yr |
| w₀ | per-capita generation | kg/person/day |
| g_w | per-capita generation growth | fraction/yr |

```
P_t = P₀ (1 + g_p)^t
w_t = w₀ (1 + g_w)^t
G_t = P_t · w_t / 1000 · 365            [t/yr]   (daily: P·w/1000 t/day)
```

## 2. Capacity-constrained mass balance (per year)

Inputs (fractions): collection efficiency e_c, segregation efficiency e_s, organic fraction f_o,
recyclable fraction f_r (f_o + f_r ≤ 1), reject rates r_c (composting), r_r (recycling), recovery rate
a_p (mixed-waste processing), facility availability α. Effective annual capacities:
`K_x = nameplate_x [t/day] · 365 · α`.

```
C   = G · e_c                       collected
U   = G − C                         uncollected
SO  = C · f_o · e_s                 source-segregated organics
SR  = C · f_r · e_s                 source-segregated recyclables
M0  = C − SO − SR                   unsegregated (mixed) waste
CI  = min(SO, K_comp)               composting input
RI  = min(SR, K_rec)                recycling input
M   = M0 + (SO − CI) + (SR − RI)    mixed stream incl. capacity overflow
MI  = min(M, K_proc)                mixed-waste processing input

composted = CI (1 − r_c)      compost rejects   = CI r_c
recycled  = RI (1 − r_r)      recycling rejects = RI r_r
recovered = MI a_p            processing rejects = MI (1 − a_p)

L = compost rejects + recycling rejects + processing rejects + (M − MI)     landfill
```

**Mass-balance identity** (asserted every year; the run fails if violated):

```
G = U + composted + recycled + recovered + L
```

Every tonne is routed to exactly one terminal fate, so nothing is double-counted. Segregated material
exceeding facility capacity is not lost; it joins the mixed stream. Composting/recycling inputs can never
exceed the segregated material available.

**Validation** (`validate_params`): every parameter must be finite and within its declared range,
f_o + f_r ≤ 100 %, and all mass flows must be non-negative (cost and emissions may be negative, because of
revenue and recycling credits).

## 3. Cost (INR)

```
variable = C·c_coll + CI·c_comp + RI·c_rec + MI·c_proc + L·c_lf + (SO + SR)·c_seg
fixed    = K̂_comp·φ_comp + K̂_rec·φ_rec + K̂_proc·φ_proc        (K̂ = nameplate t/day; paid whether used or not)
revenue  = recycled·p_rec + composted·p_comp
net_cost = variable + fixed − revenue
```

`c_seg` (cost per tonne arriving source-segregated) and the fixed costs `φ` (annualised capital + fixed O&M per t/day
of capacity) were added in v0.2.0. Without them, capacity and segregation would be free, and any optimiser would
simply choose the maximum. All are modeller assumptions.

## 4. Emissions (t CO₂e)

```
E = E_landfill + CI·ef_comp + RI·ef_rec + MI·ef_proc + U·ef_uncoll + C·ef_coll
```

* `ef_comp` = 0.19 tCO₂e/t, derived from IPCC 2006 Vol. 5 Ch. 4 Table 4.1 defaults (4 g CH₄ and 0.3 g N₂O per
  kg of wet waste) × AR5 GWP100 (28, 265).
* `ef_rec`, `ef_proc`, `ef_uncoll` and `ef_coll` are **modeller assumptions**.

### 4.1 Landfill methane: IPCC first-order decay (since v0.3.0)

The landfilled stream is split into its degradable components. Mixed-waste processing is assumed
not to change composition.

```
share_o = (M0_o + SO − CI) / M        share_r = (M0_r + SR − RI) / M
L_o = compost rejects + (processing rejects + unprocessed) · share_o
L_r = recycling rejects + (processing rejects + unprocessed) · share_r      (the rest is inert, DOC = 0)

DDOCm_j = L_j · DOC_j · DOCf · MCF                          decomposable carbon deposited, j ∈ {o, r}
E_landfill = Σ_j DDOCm_j · F · 16/12 · (1 − OX) · GWP_CH4     committed (lifetime) t CO₂e
```

The FOD time series is also computed and reported (`landfill_methane_released` per year,
`landfill_methane_within_horizon_tco2e`):

```
stock_j(T) = stock_j(T−1) · e^(−k_j) + DDOCm_j(T)      decay starts the year after deposit
CH4 released in T = Σ_j stock_j(T−1) · (1 − e^(−k_j)) · F · 16/12 · (1 − OX)
```

Scenario totals use the **committed** amount. Otherwise waste landfilled late in a short horizon would
look almost free.

| Symbol | Default | Status | Source |
|---|---|---|---|
| DOC_o | 15 % | literature | IPCC 2006 Vol. 5 Ch. 2 Table 2.4, food waste |
| DOC_r | 30 % | assumption | paper DOC 40 % × ≈85 % paper share of the dry stream |
| DOCf | 50 % | literature | IPCC default |
| MCF | 60 % | literature | IPCC Table 3.1, uncategorised site (receiving site not verified) |
| F | 50 % | literature | IPCC default |
| OX | 0 % | literature | IPCC Table 3.2 default |
| k_o, k_r | 0.40, 0.07 /yr | literature | IPCC Table 3.3, tropical wet (Bengaluru IMD 1991–2020 normal ≈ 1,077 mm) |
| GWP_CH4 | 28 | literature | IPCC AR5 |

With the Indiranagar inputs this gives ≈ 0.92 t CO₂e per tonne landfilled. That replaces the earlier flat
assumption of 0.6, and the factor now falls as organics are diverted.

## 5. Landfill capacity

The cumulative landfill tonnage is tracked against the area's allocated remaining capacity. The first year in
which it is exceeded is reported (`landfill_exceeded_year`).

## 6. Scenario scoring

For metric m ∈ {net cost, landfill, emissions} (lower is better):

```
imp_m  = (baseline_m − scenario_m) / |baseline_m|
score  = 100 · Σ w_m imp_m / Σ w_m          (baseline score = 0)
```

## 7. Spatial allocation (map only)

Area totals are distributed to a 100 m grid (UTM 43N, clipped to the boundary) in proportion to OSM building
floor area (footprint × `building:levels`; untagged = 1 level). This is a **visualisation proxy and modelling
assumption**. Because rates are uniform within the area, the per-cell *change* between scenarios is
proportional to each cell's share. Spatially varying rates (for example, collection efficiency by distance to road)
are planned for Stage 3.

## 8. Built-in scenarios (illustrative overrides)

| Code | Name | Overrides |
|---|---|---|
| S0 | Baseline | — |
| S1 | Improved segregation | segregation 70 % |
| S2 | More recycling capacity | recycling 6 t/day |
| S3 | More composting capacity | composting 15 t/day |
| S4 | Integrated strategy | segregation 70 %, collection 95 %, recycling 6, composting 15, processing 12 t/day |

## 9. Multi-objective optimisation (NSGA-II)

`backend/app/simulation/optimise.py` uses pymoo's NSGA-II (Deb et al., 2002).

* **Decision variables:** collection efficiency, segregation efficiency, composting, recycling and processing capacity.
* **Bounds:** efficiencies can't fall below today's value (collection up to 100%, segregation up to 95%).
  Capacities range from existing capacity up to the final-year daily generation of the stream they serve.
* **Objectives (minimised, horizon totals):** net cost, landfill and net emissions.
* **Constraints:** every evaluation runs the full engine, so the mass balance, non-negativity and the capacity and
  material limits hold for every solution. Two optional constraints: cumulative landfill ≤ allocation, and
  net cost ≤ baseline × (1 + budget %).
* **Defaults:** population 80, 80 generations, seed 1 (6,400 evaluations, < 1 s).
* **Outputs:** the non-dominated set; four picks (cheapest, least landfill, least emissions, and *balanced*, the
  solution nearest the ideal point after min–max normalisation); the normalised hypervolume (reference point
  1.1³); and, for each built-in scenario, how many Pareto solutions dominate it.
* Runs are stored in `optimisation_runs` with their full inputs, so they are reproducible from the seed.

Limitation: the landfill objective doesn't count uncollected waste. The lower bound on collection stops the
optimiser making collection worse than today, but it has no incentive to raise collection except through emissions.

## 10. Uncertainty (Monte Carlo) and sensitivity

`backend/app/simulation/uncertainty.py`, `POST /api/uncertainty`.

* Each run draws every uncertain input from a triangular distribution centred on its value. The
  half-width depends on the provenance label: verified ±5 %, literature ±15 %, assumption or synthetic ±30 %.
  Draws are clipped to valid ranges. If the organic and recyclable fractions together exceed 100 %, both are scaled down to fit.
  An input the user changes in the app counts as an assumption.
* Not sampled: horizon, landfill allocation, plant capacities (decisions).
* The same draws apply to every scenario (common random numbers), and overrides stay fixed.
* Output: the 5th, 50th and 95th percentiles of each metric and of each improvement over the baseline; P(beats baseline) per metric;
  P(ranks first); and the Spearman rank correlation of each input with each baseline metric (the main drivers).
* Default: 500 runs, seed 1 (≈ 0.15 s).

## 11. Tests

`backend/tests/test_landfill_gas.py` checks the FOD model against the IPCC formula, the decay timing,
the OX and MCF scaling, and the Monte Carlo reproducibility and bounds. `backend/tests/test_engine.py` checks the generation formula, compounding, the mass balance (including 500
random parameter draws), the capacity constraints, input rejection, the monotonic response to segregation,
landfill exceedance, ranking, and weights. `test_api.py` runs against a real PostGIS test database.
