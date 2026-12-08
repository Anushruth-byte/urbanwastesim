"""Built-in scenario definitions and multi-scenario evaluation/ranking.

A scenario = base parameters + a dict of overrides. Overrides are absolute
values (same units as the API), so a scenario is fully reproducible.
The built-in override values are illustrative starting points (assumptions).
"""

from __future__ import annotations

from .engine import simulate

BUILTIN_SCENARIOS: list[dict] = [
    {"code": "S0", "name": "Baseline", "description": "Existing / assumed current conditions.", "overrides": {}},
    {"code": "S1", "name": "Improved segregation",
     "description": "Source segregation campaign raises segregation efficiency.",
     "overrides": {"segregation_efficiency": 70}},
    {"code": "S2", "name": "More recycling capacity",
     "description": "Additional dry-waste collection centre capacity.",
     "overrides": {"recycling_capacity_tpd": 6}},
    {"code": "S3", "name": "More composting capacity",
     "description": "Decentralised composting units for wet waste.",
     "overrides": {"composting_capacity_tpd": 15}},
    {"code": "S4", "name": "Integrated strategy",
     "description": "Segregation + collection + recycling + composting + processing together.",
     "overrides": {"segregation_efficiency": 70, "collection_efficiency": 95,
                   "recycling_capacity_tpd": 6, "composting_capacity_tpd": 15,
                   "processing_capacity_tpd": 12}},
]

# Facts about the study area, not strategy choices: scenarios may not override these.
BASE_ONLY_PARAMS = {"population", "per_capita_kg", "population_growth", "per_capita_growth", "horizon_years"}

METRICS = {
    # key in kpis -> weight name
    "total_net_cost_inr": "cost",
    "total_landfill_t": "landfill",
    "total_emissions_tco2e": "emissions",
}


def run_scenarios(base: dict[str, float], scenarios: list[dict], weights: dict[str, float]) -> dict:
    """Simulate every scenario, compute improvement vs. the first (baseline) scenario and rank.

    Improvement for metric m (lower is better for all three):
        imp_m = (baseline_m - scenario_m) / |baseline_m|
    Score = 100 * sum_m w_m imp_m / sum_m w_m   (weighted % improvement vs baseline; baseline = 0)
    """
    if not scenarios:
        raise ValueError("At least one scenario is required")
    results = []
    for sc in scenarios:
        params = {**base, **(sc.get("overrides") or {})}
        r = simulate(params)
        results.append({**{k: sc.get(k) for k in ("code", "name", "description")},
                        "overrides": sc.get("overrides") or {}, "params": params, "result": r.as_dict()})

    base_k = results[0]["result"]["kpis"]
    wsum = sum(max(weights.get(w, 0), 0) for w in METRICS.values()) or 1.0
    for r in results:
        k = r["result"]["kpis"]
        imp = {}
        for mkey, wname in METRICS.items():
            b = base_k[mkey]
            imp[wname] = (b - k[mkey]) / abs(b) if abs(b) > 1e-9 else 0.0
        r["improvement"] = imp
        r["score"] = 100 * sum(max(weights.get(w, 0), 0) * imp[w] for w in imp) / wsum
        r["landfill_reduction_pct"] = 100 * imp["landfill"]

    ranking = sorted(range(len(results)), key=lambda i: results[i]["score"], reverse=True)
    for pos, i in enumerate(ranking, 1):
        results[i]["rank"] = pos
    return {"scenarios": results, "ranking": [results[i]["code"] for i in ranking], "weights": weights}
