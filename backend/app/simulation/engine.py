"""Capacity-constrained municipal solid waste mass-balance model.

All flows are in tonnes. The model is evaluated year by year over the horizon.
See docs/MODEL.md for the full equation set. Summary for year t (t = 0..T-1):

    P_t  = P_0 (1+g_p)^t                       population
    w_t  = w_0 (1+g_w)^t                       kg/person/day
    G_t  = P_t w_t / 1000 * 365                generated
    C    = G * e_c          U = G - C          collected / uncollected
    SO   = C f_o e_s        SR = C f_r e_s     source-segregated organic / recyclable
    M0   = C - SO - SR                         unsegregated mixed waste
    CI   = min(SO, K_comp)                     composting input (capacity-limited)
    RI   = min(SR, K_rec)                      recycling input (capacity-limited)
    M    = M0 + (SO-CI) + (SR-RI)              overflow joins the mixed stream
    MI   = min(M, K_proc)                      mixed-waste processing input
    composted = CI (1-r_c)      rejects_c = CI r_c
    recycled  = RI (1-r_r)      rejects_r = RI r_r
    recovered = MI a_p          rejects_p = MI (1-a_p)
    L    = rejects_c + rejects_r + rejects_p + (M - MI)

Mass balance identity (checked every year):
    G = U + composted + recycled + recovered + L

Each tonne is routed to exactly one terminal fate, so nothing is double-counted.
Effective capacities K = nameplate (t/day) * 365 * availability.

Landfill methane (IPCC 2006 Vol.5 Ch.3 first-order decay, per component j = organic, dry):
    DDOCm_dep = W_j * DOC_j * DOCf * MCF            decomposable DOC deposited this year
    DDOCma_T  = DDOCm_dep_T + DDOCma_{T-1} e^{-k_j} stock; decay starts the year after deposit
    decomposed_T = DDOCma_{T-1} (1 - e^{-k_j})
    CH4 = decomposed * F * 16/12 * (1 - OX)         x GWP100 (AR5: 28) -> t CO2e
Scenario emissions use the committed (lifetime) CH4 of each year's deposit, so waste landfilled
late in the horizon is not under-counted; the FOD time series (methane actually released
within the horizon) is reported alongside.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from .parameters import PERCENT_KEYS, SPEC_BY_KEY

DAYS = 365.0
TOL = 1e-6
GWP_CH4 = 28.0          # IPCC AR5 GWP100, same basis as the composting factor
CH4_PER_C = 16.0 / 12.0


class ParameterError(ValueError):
    pass


def validate_params(p: dict[str, float]) -> dict[str, float]:
    """Check ranges and cross-constraints. Returns params with % converted to fractions."""
    missing = [k for k in SPEC_BY_KEY if k not in p]
    if missing:
        raise ParameterError(f"Missing parameters: {', '.join(missing)}")
    errors = []
    for k, spec in SPEC_BY_KEY.items():
        v = p[k]
        if v is None or not isinstance(v, (int, float)) or v != v:  # NaN check
            errors.append(f"{k}: not a number")
        elif v < spec.min - TOL or v > spec.max + TOL:
            errors.append(f"{k}={v} outside [{spec.min}, {spec.max}] {spec.unit}")
    if p["organic_fraction"] + p["recyclable_fraction"] > 100 + TOL:
        errors.append("organic_fraction + recyclable_fraction must not exceed 100%")
    if errors:
        raise ParameterError("; ".join(errors))
    q = {k: float(p[k]) for k in SPEC_BY_KEY}
    for k in PERCENT_KEYS:
        q[k] = q[k] / 100.0
    q["horizon_years"] = int(round(p["horizon_years"]))
    return q


FLOW_KEYS = [
    "generated", "collected", "uncollected",
    "segregated_organic", "segregated_recyclable", "mixed_initial",
    "compost_input", "recycling_input", "organic_overflow", "recyclable_overflow",
    "mixed_total", "processing_input", "mixed_unprocessed",
    "composted", "recycled", "recovered",
    "compost_rejects", "recycling_rejects", "processing_rejects",
    "landfill", "landfill_organic", "landfill_dry",
    "cost", "cost_fixed", "revenue", "net_cost", "emissions", "emissions_landfill",
]
# Mass flows (tonnes) - must never be negative. Money/emissions may be negative (credits/revenue).
MASS_KEYS = FLOW_KEYS[:FLOW_KEYS.index("cost")]


@dataclass
class YearResult:
    year: int
    population: float
    per_capita_kg: float
    flows: dict[str, float]
    landfill_cumulative: float
    landfill_exceeded: bool
    capacity_utilisation: dict[str, float]
    landfill_methane_released: float = 0.0   # FOD: t CO2e actually emitted this year from all deposits so far


@dataclass
class SimulationResult:
    years: list[YearResult]
    totals: dict[str, float]
    kpis: dict[str, float]
    landfill_exceeded_year: int | None
    first_year_daily: dict[str, float]
    warnings: list[str] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {
            "years": [y.__dict__ for y in self.years],
            "totals": self.totals,
            "kpis": self.kpis,
            "landfill_exceeded_year": self.landfill_exceeded_year,
            "first_year_daily": self.first_year_daily,
            "warnings": self.warnings,
        }


def _year_flows(G: float, q: dict[str, float]) -> tuple[dict[str, float], dict[str, float], tuple[float, float, float]]:
    avail = q["facility_availability"]
    K_comp = q["composting_capacity_tpd"] * DAYS * avail
    K_rec = q["recycling_capacity_tpd"] * DAYS * avail
    K_proc = q["processing_capacity_tpd"] * DAYS * avail

    C = G * q["collection_efficiency"]
    U = G - C
    SO = C * q["organic_fraction"] * q["segregation_efficiency"]
    SR = C * q["recyclable_fraction"] * q["segregation_efficiency"]
    M0 = C - SO - SR
    M0_org = C * q["organic_fraction"] * (1 - q["segregation_efficiency"])
    M0_dry = C * q["recyclable_fraction"] * (1 - q["segregation_efficiency"])

    CI = min(SO, K_comp)
    RI = min(SR, K_rec)
    o_over, r_over = SO - CI, SR - RI
    M = M0 + o_over + r_over
    MI = min(M, K_proc)

    composted = CI * (1 - q["compost_reject_rate"])
    rej_c = CI - composted
    recycled = RI * (1 - q["recycling_reject_rate"])
    rej_r = RI - recycled
    recovered = MI * q["processing_recovery_rate"]
    rej_p = MI - recovered
    unprocessed = M - MI
    L = rej_c + rej_r + rej_p + unprocessed

    # composition of the landfilled stream (processing assumed composition-neutral)
    share_org = (M0_org + o_over) / M if M > 0 else 0.0
    share_dry = (M0_dry + r_over) / M if M > 0 else 0.0
    L_org = rej_c + (rej_p + unprocessed) * share_org
    L_dry = rej_r + (rej_p + unprocessed) * share_dry
    ddoc_org = L_org * q["doc_organic"] * q["doc_f"] * q["mcf"]
    ddoc_dry = L_dry * q["doc_recyclable"] * q["doc_f"] * q["mcf"]
    lf_factor = q["methane_fraction"] * CH4_PER_C * (1 - q["oxidation_factor"]) * GWP_CH4
    em_landfill = (ddoc_org + ddoc_dry) * lf_factor          # committed lifetime t CO2e

    variable = (C * q["cost_collection"] + CI * q["cost_composting"] + RI * q["cost_recycling"]
                + MI * q["cost_processing"] + L * q["cost_landfill"] + (SO + SR) * q["cost_segregation"])
    # fixed cost of nameplate capacity is paid whether or not the capacity is used
    fixed = (q["composting_capacity_tpd"] * q["fixed_composting"] + q["recycling_capacity_tpd"] * q["fixed_recycling"]
             + q["processing_capacity_tpd"] * q["fixed_processing"])
    cost = variable + fixed
    revenue = recycled * q["revenue_recyclables"] + composted * q["revenue_compost"]
    emissions = (em_landfill + CI * q["ef_composting"] + RI * q["ef_recycling"]
                 + MI * q["ef_processing"] + U * q["ef_uncollected"] + C * q["ef_collection"])

    flows = {
        "generated": G, "collected": C, "uncollected": U,
        "segregated_organic": SO, "segregated_recyclable": SR, "mixed_initial": M0,
        "compost_input": CI, "recycling_input": RI,
        "organic_overflow": o_over, "recyclable_overflow": r_over,
        "mixed_total": M, "processing_input": MI, "mixed_unprocessed": unprocessed,
        "composted": composted, "recycled": recycled, "recovered": recovered,
        "compost_rejects": rej_c, "recycling_rejects": rej_r, "processing_rejects": rej_p,
        "landfill": L, "landfill_organic": L_org, "landfill_dry": L_dry,
        "cost": cost, "cost_fixed": fixed, "revenue": revenue, "net_cost": cost - revenue, "emissions": emissions,
        "emissions_landfill": em_landfill,
    }
    util = {
        "composting": CI / K_comp if K_comp > 0 else 0.0,
        "recycling": RI / K_rec if K_rec > 0 else 0.0,
        "processing": MI / K_proc if K_proc > 0 else 0.0,
    }
    return flows, util, (ddoc_org, ddoc_dry, lf_factor)


def check_mass_balance(f: dict[str, float]) -> float:
    """Return absolute mass-balance residual (tonnes); should be ~0."""
    out = f["uncollected"] + f["composted"] + f["recycled"] + f["recovered"] + f["landfill"]
    return abs(f["generated"] - out)


def simulate(params: dict[str, float]) -> SimulationResult:
    q = validate_params(params)
    T = q["horizon_years"]
    years: list[YearResult] = []
    totals = {k: 0.0 for k in FLOW_KEYS}
    cum_landfill = 0.0
    exceeded_year: int | None = None
    warnings: list[str] = []
    stock_org = stock_dry = 0.0
    e_org, e_dry = math.exp(-q["k_organic"]), math.exp(-q["k_recyclable"])
    released_total = 0.0

    for t in range(T):
        P = q["population"] * (1 + q["population_growth"]) ** t
        w = q["per_capita_kg"] * (1 + q["per_capita_growth"]) ** t
        G = P * w / 1000.0 * DAYS
        flows, util, (dep_org, dep_dry, lf_factor) = _year_flows(G, q)
        # FOD: last year's stock decays this year, then this year's deposit is added
        released = (stock_org * (1 - e_org) + stock_dry * (1 - e_dry)) * lf_factor
        stock_org = stock_org * e_org + dep_org
        stock_dry = stock_dry * e_dry + dep_dry
        released_total += released

        for k in MASS_KEYS:
            v = flows[k]
            if v < -TOL:
                raise AssertionError(f"Negative flow {k}={v} in year {t}")
        resid = check_mass_balance(flows)
        if resid > 1e-6 * max(G, 1.0):
            raise AssertionError(f"Mass balance violated in year {t}: residual {resid}")

        cum_landfill += flows["landfill"]
        exceeded = cum_landfill > q["landfill_capacity_t"] + TOL
        if exceeded and exceeded_year is None:
            exceeded_year = t + 1
        for k in FLOW_KEYS:
            totals[k] += flows[k]
        years.append(YearResult(t + 1, P, w, flows, cum_landfill, exceeded, util, released))

    G_tot = totals["generated"] or 1.0
    diverted = totals["composted"] + totals["recycled"] + totals["recovered"]
    kpis = {
        "total_generated_t": totals["generated"],
        "total_collected_t": totals["collected"],
        "total_uncollected_t": totals["uncollected"],
        "total_processed_t": diverted,
        "total_landfill_t": totals["landfill"],
        "total_net_cost_inr": totals["net_cost"],
        "total_emissions_tco2e": totals["emissions"],
        "diversion_rate": diverted / G_tot,
        "landfill_share": totals["landfill"] / G_tot,
        "collection_rate": totals["collected"] / G_tot,
        "landfill_capacity_used": cum_landfill / q["landfill_capacity_t"] if q["landfill_capacity_t"] > 0 else float("inf"),
        "cost_per_tonne_inr": totals["net_cost"] / G_tot,
        "landfill_methane_committed_tco2e": totals["emissions_landfill"],
        "landfill_methane_within_horizon_tco2e": released_total,
    }

    first = years[0]
    first_year_daily = {k: v / DAYS for k, v in first.flows.items()}
    if exceeded_year:
        warnings.append(f"Landfill allocation exceeded in year {exceeded_year}.")
    for name, u in first.capacity_utilisation.items():
        if u >= 0.999:
            warnings.append(f"{name.capitalize()} capacity is the binding constraint (100% utilised in year 1).")
    if q["landfill_capacity_t"] <= 0:
        kpis["landfill_capacity_used"] = 0.0 if totals["landfill"] == 0 else 999.0

    return SimulationResult(years, totals, kpis, exceeded_year, first_year_daily, warnings)
