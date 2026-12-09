"""Monte Carlo uncertainty and sensitivity analysis.

Each run draws every uncertain input from a triangular distribution centred on its current value,
with a relative half-width set by its provenance label:

    verified 5%   literature 15%   assumption 30%   synthetic 30%

Draws are clipped to the parameter's valid range. Organic + recyclable fractions are rescaled if
they exceed 100%. The same draw is applied to every scenario (common random numbers), so the
differences between scenarios reflect the strategy, not sampling noise. Scenario overrides keep their
fixed values: a scenario is a decision, not an uncertain input.

Outputs:
  * 5th / 50th / 95th percentiles of landfill, net cost and emissions for each scenario,
  * percentiles of each scenario's % improvement over the baseline,
  * P(scenario beats baseline) per metric and P(scenario ranks first),
  * the baseline's main drivers: Spearman rank correlation of each input with each metric.
"""

from __future__ import annotations

import numpy as np

from .engine import simulate
from .parameters import SPEC_BY_KEY
from .scenarios import METRICS

REL_WIDTH = {"verified": 0.05, "literature": 0.15, "assumption": 0.30, "synthetic": 0.30}

# Not sampled: the horizon (a modelling choice), the landfill allocation (a policy number) and the
# capacities (decision variables that scenarios and the optimiser set).
FIXED = {"horizon_years", "landfill_capacity_t",
         "composting_capacity_tpd", "recycling_capacity_tpd", "processing_capacity_tpd"}

METRIC_KPI = {w: k for k, w in METRICS.items()}  # cost/landfill/emissions -> kpi key


def sampled_ranges(base: dict[str, float], statuses: dict[str, str]) -> list[dict]:
    out = []
    for key, spec in SPEC_BY_KEY.items():
        if key in FIXED:
            continue
        v = float(base[key])
        r = REL_WIDTH.get(statuses.get(key, spec.status), 0.30)
        a, b = sorted((v * (1 - r), v * (1 + r)))
        a, b = max(a, spec.min), min(b, spec.max)
        if b - a <= 1e-12:
            continue
        out.append({"key": key, "label": spec.label, "unit": spec.unit,
                    "status": statuses.get(key, spec.status), "value": v, "low": a, "high": b})
    return out


def _spearman(x: np.ndarray, y: np.ndarray) -> float:
    rx = np.argsort(np.argsort(x)).astype(float)
    ry = np.argsort(np.argsort(y)).astype(float)
    if rx.std() == 0 or ry.std() == 0:
        return 0.0
    return float(np.corrcoef(rx, ry)[0, 1])


def _pct(a: np.ndarray) -> dict[str, float]:
    p5, p50, p95 = np.percentile(a, [5, 50, 95])
    return {"p5": float(p5), "p50": float(p50), "p95": float(p95), "mean": float(a.mean())}


def run_uncertainty(base: dict[str, float], scenarios: list[dict], weights: dict[str, float],
                    statuses: dict[str, str] | None = None, n: int = 500, seed: int = 1) -> dict:
    if not scenarios:
        raise ValueError("At least one scenario is required")
    statuses = statuses or {}
    rng = np.random.default_rng(seed)
    ranges = sampled_ranges(base, statuses)
    keys = [r["key"] for r in ranges]
    draws = np.empty((n, len(keys)))
    for j, r in enumerate(ranges):
        draws[:, j] = rng.triangular(r["low"], min(max(r["value"], r["low"]), r["high"]), r["high"], size=n)

    metrics = list(METRIC_KPI)  # cost, landfill, emissions
    S = len(scenarios)
    vals = np.empty((n, S, len(metrics)))
    wsum = sum(max(weights.get(m, 0), 0) for m in metrics) or 1.0
    for i in range(n):
        p = dict(base)
        p.update(zip(keys, draws[i].tolist()))
        tot = p["organic_fraction"] + p["recyclable_fraction"]
        if tot > 100:
            p["organic_fraction"] *= 100 / tot
            p["recyclable_fraction"] *= 100 / tot
        for s, sc in enumerate(scenarios):
            k = simulate({**p, **(sc.get("overrides") or {})}).kpis
            vals[i, s] = [k[METRIC_KPI[m]] for m in metrics]

    base_v = vals[:, :1, :]
    imp = (base_v - vals) / np.where(np.abs(base_v) > 1e-9, np.abs(base_v), 1.0)   # n x S x 3
    w = np.array([max(weights.get(m, 0), 0) for m in metrics])
    score = 100 * (imp * w).sum(axis=2) / wsum                                    # n x S
    winners = score.argmax(axis=1)

    out_sc = []
    for s, sc in enumerate(scenarios):
        out_sc.append({
            "code": sc.get("code"), "name": sc.get("name"),
            "kpis": {m: _pct(vals[:, s, j]) for j, m in enumerate(metrics)},
            "improvement": {m: _pct(100 * imp[:, s, j]) for j, m in enumerate(metrics)},
            "prob_better": {m: float((imp[:, s, j] > 1e-9).mean()) for j, m in enumerate(metrics)},
            "score": _pct(score[:, s]),
            "prob_rank_first": float((winners == s).mean()),
        })

    drivers = {}
    for j, m in enumerate(metrics):
        rows = [{"key": r["key"], "label": r["label"], "status": r["status"],
                 "rho": _spearman(draws[:, c], vals[:, 0, j])} for c, r in enumerate(ranges)]
        rows.sort(key=lambda d: abs(d["rho"]), reverse=True)
        drivers[m] = rows[:8]

    return {"n": n, "seed": seed, "method": "Monte Carlo, triangular draws, common random numbers",
            "rel_width": REL_WIDTH, "sampled": ranges, "scenarios": out_sc, "drivers": drivers}
