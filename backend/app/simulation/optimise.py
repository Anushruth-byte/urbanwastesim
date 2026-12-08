"""Multi-objective optimisation of waste-management strategy with NSGA-II (pymoo).

Decision variables (strategy levers):
    collection_efficiency, segregation_efficiency           [%]
    composting_capacity_tpd, recycling_capacity_tpd,
    processing_capacity_tpd                                  [t/day nameplate]

Objectives (all minimised, horizon totals from the mass-balance engine):
    f1 = net operating cost (INR)
    f2 = landfill (t)
    f3 = net GHG emissions (t CO2e)

Constraints:
    * mass balance, non-negativity, capacity limits and material limits are enforced by the engine
      itself (every evaluation runs `simulate`, which raises if any of them is violated);
    * optional: cumulative landfill <= allocated landfill capacity;
    * optional: net cost <= baseline net cost * (1 + budget_increase_pct/100).

The algorithm is standard NSGA-II (Deb et al., 2002); nothing here is novel.
"""

from __future__ import annotations

import math
import time

import numpy as np
from pymoo.algorithms.moo.nsga2 import NSGA2
from pymoo.core.problem import ElementwiseProblem
from pymoo.indicators.hv import HV
from pymoo.optimize import minimize

from .engine import simulate, validate_params

DECISION_KEYS = [
    "collection_efficiency", "segregation_efficiency",
    "composting_capacity_tpd", "recycling_capacity_tpd", "processing_capacity_tpd",
]
OBJ_KEYS = [("cost", "total_net_cost_inr"), ("landfill", "total_landfill_t"), ("emissions", "total_emissions_tco2e")]


def _rng(lo: float, hi: float) -> tuple[float, float]:
    return (float(lo), float(max(lo, hi)))


def default_bounds(base: dict[str, float]) -> dict[str, tuple[float, float]]:
    """Strategy levers can only improve on the current situation: efficiencies cannot fall below today's values and
    existing facilities are kept (lower bound = current capacity). Upper capacity bound = final-year daily generation
    of the relevant stream, since more than that can never be used."""
    q = validate_params(base)
    T = q["horizon_years"]
    g_final = q["population"] * (1 + q["population_growth"]) ** (T - 1) * q["per_capita_kg"] * (1 + q["per_capita_growth"]) ** (T - 1) / 1000
    up = lambda x: max(1.0, math.ceil(x))  # noqa: E731
    return {
        "collection_efficiency": (base["collection_efficiency"], 100.0),
        "segregation_efficiency": (min(base["segregation_efficiency"], 95.0), 95.0),
        "composting_capacity_tpd": _rng(base["composting_capacity_tpd"], up(g_final * q["organic_fraction"])),
        "recycling_capacity_tpd": _rng(base["recycling_capacity_tpd"], up(g_final * q["recyclable_fraction"])),
        "processing_capacity_tpd": _rng(base["processing_capacity_tpd"], up(g_final)),
    }


def _objectives(kpis: dict) -> list[float]:
    return [kpis[k] for _, k in OBJ_KEYS]


class _Problem(ElementwiseProblem):
    def __init__(self, base, bounds, landfill_cap: bool, max_cost: float | None):
        self.base, self.landfill_cap, self.max_cost = base, landfill_cap, max_cost
        lo = np.array([bounds[k][0] for k in DECISION_KEYS])
        hi = np.array([bounds[k][1] for k in DECISION_KEYS])
        n_con = int(landfill_cap) + int(max_cost is not None)
        super().__init__(n_var=len(DECISION_KEYS), n_obj=3, n_ieq_constr=n_con, xl=lo, xu=hi)

    def _evaluate(self, x, out, *args, **kwargs):
        r = simulate({**self.base, **dict(zip(DECISION_KEYS, map(float, x)))})
        out["F"] = _objectives(r.kpis)
        g = []
        if self.landfill_cap:
            g.append(r.kpis["total_landfill_t"] - self.base["landfill_capacity_t"])
        if self.max_cost is not None:
            g.append(r.kpis["total_net_cost_inr"] - self.max_cost)
        if g:
            out["G"] = g


def _dominates(a: np.ndarray, b: np.ndarray) -> bool:
    return bool(np.all(a <= b) and np.any(a < b))


def optimise(base: dict[str, float], *, pop_size: int = 80, n_gen: int = 80, seed: int = 1,
             bounds: dict[str, tuple[float, float]] | None = None, landfill_within_allocation: bool = False,
             budget_increase_pct: float | None = None, compare: list[dict] | None = None) -> dict:
    t0 = time.perf_counter()
    validate_params(base)
    bnd = {**default_bounds(base), **(bounds or {})}
    for k, (lo, hi) in bnd.items():
        if lo > hi:
            raise ValueError(f"Invalid bounds for {k}: {lo} > {hi}")

    base_res = simulate(base)
    base_f = np.array(_objectives(base_res.kpis))
    max_cost = None if budget_increase_pct is None else base_res.kpis["total_net_cost_inr"] * (1 + budget_increase_pct / 100)

    problem = _Problem(base, bnd, landfill_within_allocation, max_cost)
    res = minimize(problem, NSGA2(pop_size=pop_size, eliminate_duplicates=True), ("n_gen", n_gen), seed=seed, verbose=False)
    elapsed = time.perf_counter() - t0
    settings = {"algorithm": "NSGA-II (pymoo)", "pop_size": pop_size, "n_gen": n_gen, "seed": seed,
                "evaluations": int(res.algorithm.evaluator.n_eval), "runtime_s": round(elapsed, 2),
                "landfill_within_allocation": landfill_within_allocation, "budget_increase_pct": budget_increase_pct}
    if res.X is None:
        return {"feasible": False, "settings": settings, "bounds": bnd, "decision_keys": DECISION_KEYS,
                "message": "No strategy satisfies the constraints within the bounds. Relax the budget or landfill constraint."}

    X = np.atleast_2d(res.X)
    F = np.atleast_2d(res.F)
    order = np.argsort(F[:, 1])  # sort by landfill
    X, F = X[order], F[order]

    # normalise for picking a balanced solution and computing hypervolume
    lo, hi = F.min(axis=0), F.max(axis=0)
    span = np.where(hi - lo > 1e-12, hi - lo, 1.0)
    N = (F - lo) / span
    balanced = int(np.argmin(np.linalg.norm(N, axis=1)))
    hv = float(HV(ref_point=np.full(3, 1.1))(N)) if len(N) else 0.0

    solutions = []
    for i, (x, f) in enumerate(zip(X, F)):
        params = {**base, **dict(zip(DECISION_KEYS, map(float, x)))}
        r = simulate(params)
        solutions.append({
            "id": i,
            "decision": {k: round(float(v), 2) for k, v in zip(DECISION_KEYS, x)},
            "objectives": {name: float(v) for (name, _), v in zip(OBJ_KEYS, f)},
            "improvement": {name: float((b - v) / abs(b)) if abs(b) > 1e-9 else 0.0
                            for (name, _), v, b in zip(OBJ_KEYS, f, base_f)},
            "diversion_rate": r.kpis["diversion_rate"],
            "landfill_exceeded_year": r.landfill_exceeded_year,
            "dominates_baseline": _dominates(f, base_f),
        })

    dominance = []
    for sc in compare or []:
        sf = np.array(_objectives(simulate({**base, **(sc.get("overrides") or {})}).kpis))
        dominance.append({"code": sc["code"], "name": sc["name"],
                          "objectives": {n: float(v) for (n, _), v in zip(OBJ_KEYS, sf)},
                          "dominated_by": int(sum(_dominates(f, sf) for f in F))})

    return {
        "feasible": True,
        "settings": settings,
        "bounds": {k: list(v) for k, v in bnd.items()},
        "decision_keys": DECISION_KEYS,
        "baseline": {n: float(v) for (n, _), v in zip(OBJ_KEYS, base_f)},
        "solutions": solutions,
        "picks": {
            "cheapest": int(np.argmin(F[:, 0])),
            "least_landfill": int(np.argmin(F[:, 1])),
            "least_emissions": int(np.argmin(F[:, 2])),
            "balanced": balanced,
        },
        "hypervolume_normalised": hv,
        "scenario_dominance": dominance,
    }
