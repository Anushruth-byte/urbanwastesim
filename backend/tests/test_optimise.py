import numpy as np
import pytest

from app.simulation.engine import check_mass_balance, simulate
from app.simulation.optimise import DECISION_KEYS, default_bounds, optimise
from app.simulation.parameters import default_values
from app.simulation.scenarios import BUILTIN_SCENARIOS


@pytest.fixture(scope="module")
def result():
    return optimise(default_values(), pop_size=40, n_gen=30, seed=7,
                    compare=[s for s in BUILTIN_SCENARIOS if s["code"] != "S0"])


def test_solutions_within_bounds(result):
    b = result["bounds"]
    for s in result["solutions"]:
        for k in DECISION_KEYS:
            lo, hi = b[k]
            assert lo - 1e-6 <= s["decision"][k] <= hi + 1e-6


def test_existing_capacity_is_lower_bound():
    base = default_values()
    b = default_bounds(base)
    assert b["composting_capacity_tpd"][0] == base["composting_capacity_tpd"]
    assert b["segregation_efficiency"][0] == base["segregation_efficiency"]


def test_front_is_non_dominated(result):
    F = np.array([[s["objectives"][k] for k in ("cost", "landfill", "emissions")] for s in result["solutions"]])
    for i in range(len(F)):
        for j in range(len(F)):
            if i != j:
                assert not (np.all(F[j] <= F[i]) and np.any(F[j] < F[i])), f"solution {i} dominated by {j}"


def test_objectives_match_engine_and_mass_balance(result):
    base = default_values()
    for s in result["solutions"][:10]:
        r = simulate({**base, **s["decision"]})
        assert r.kpis["total_landfill_t"] == pytest.approx(s["objectives"]["landfill"], rel=1e-3)
        for y in r.years:
            assert check_mass_balance(y.flows) < 1e-6


def test_picks_and_dominance(result):
    sols = result["solutions"]
    p = result["picks"]
    assert sols[p["least_landfill"]]["objectives"]["landfill"] == min(s["objectives"]["landfill"] for s in sols)
    assert sols[p["cheapest"]]["objectives"]["cost"] == min(s["objectives"]["cost"] for s in sols)
    assert {d["code"] for d in result["scenario_dominance"]} == {"S1", "S2", "S3", "S4"}
    assert 0 < result["hypervolume_normalised"] <= 1.1 ** 3


def test_reproducible_with_seed():
    a = optimise(default_values(), pop_size=20, n_gen=10, seed=3)
    b = optimise(default_values(), pop_size=20, n_gen=10, seed=3)
    assert [s["decision"] for s in a["solutions"]] == [s["decision"] for s in b["solutions"]]


def test_budget_constraint_respected():
    base = default_values()
    budget = simulate(base).kpis["total_net_cost_inr"] * 1.05
    r = optimise(base, pop_size=30, n_gen=20, seed=2, budget_increase_pct=5)
    assert r["feasible"]
    assert all(s["objectives"]["cost"] <= budget * (1 + 1e-9) for s in r["solutions"])
