import math
import random

import pytest

from app.simulation.engine import ParameterError, check_mass_balance, simulate
from app.simulation.parameters import PARAM_SPECS, default_values
from app.simulation.scenarios import BUILTIN_SCENARIOS, run_scenarios


def p(**kw):
    return {**default_values(), **kw}


def test_generation_formula():
    r = simulate(p(population=60000, per_capita_kg=0.5, horizon_years=1))
    assert r.first_year_daily["generated"] == pytest.approx(30.0)  # 60000*0.5/1000 t/day


def test_growth_compounds():
    r = simulate(p(population=10000, population_growth=10, per_capita_growth=0, horizon_years=3))
    assert r.years[2].population == pytest.approx(10000 * 1.1 ** 2)


def test_mass_balance_every_year_and_totals():
    r = simulate(default_values())
    for y in r.years:
        assert check_mass_balance(y.flows) < 1e-6
    t = r.totals
    assert t["generated"] == pytest.approx(t["uncollected"] + t["composted"] + t["recycled"] + t["recovered"] + t["landfill"])


def test_mass_balance_random_parameters():
    rng = random.Random(42)
    for _ in range(500):
        q = {}
        for s in PARAM_SPECS:
            q[s.key] = rng.uniform(s.min, s.max)
        q["horizon_years"] = rng.randint(1, 30)
        q["organic_fraction"] = rng.uniform(0, 100)
        q["recyclable_fraction"] = rng.uniform(0, 100 - q["organic_fraction"])
        r = simulate(q)  # raises if a negative flow or imbalance occurs
        for y in r.years:
            assert check_mass_balance(y.flows) <= 1e-6 * max(y.flows["generated"], 1)
            assert all(v >= -1e-9 for k, v in y.flows.items() if k not in ("emissions", "net_cost"))


def test_capacity_constraints_respected():
    r = simulate(p(composting_capacity_tpd=1, recycling_capacity_tpd=0.5, processing_capacity_tpd=2,
                   facility_availability=80, segregation_efficiency=100))
    f = r.first_year_daily
    assert f["compost_input"] <= 1 * 0.8 + 1e-9
    assert f["recycling_input"] <= 0.5 * 0.8 + 1e-9
    assert f["processing_input"] <= 2 * 0.8 + 1e-9
    assert f["compost_input"] <= f["segregated_organic"] + 1e-9
    assert f["recycling_input"] <= f["segregated_recyclable"] + 1e-9
    # overflow is not lost: it joins the mixed stream
    assert f["mixed_total"] == pytest.approx(f["mixed_initial"] + f["organic_overflow"] + f["recyclable_overflow"])


def test_no_recycling_beyond_available_material():
    r = simulate(p(recycling_capacity_tpd=200, segregation_efficiency=50))
    f = r.first_year_daily
    assert f["recycling_input"] == pytest.approx(f["segregated_recyclable"])


def test_zero_collection_means_everything_uncollected():
    r = simulate(p(collection_efficiency=0))
    assert r.totals["uncollected"] == pytest.approx(r.totals["generated"])
    assert r.totals["landfill"] == 0


@pytest.mark.parametrize("bad", [
    {"collection_efficiency": 120}, {"segregation_efficiency": -1}, {"population": -5},
    {"organic_fraction": 70, "recyclable_fraction": 40}, {"per_capita_kg": math.nan},
])
def test_invalid_parameters_rejected(bad):
    with pytest.raises(ParameterError):
        simulate(p(**bad))


def test_missing_parameter_rejected():
    q = default_values()
    del q["population"]
    with pytest.raises(ParameterError):
        simulate(q)


def test_more_segregation_reduces_landfill_when_capacity_available():
    lo = simulate(p(segregation_efficiency=20, composting_capacity_tpd=50, recycling_capacity_tpd=50))
    hi = simulate(p(segregation_efficiency=80, composting_capacity_tpd=50, recycling_capacity_tpd=50))
    assert hi.totals["landfill"] < lo.totals["landfill"]


def test_landfill_exceedance_year():
    r = simulate(p(landfill_capacity_t=1000))
    assert r.landfill_exceeded_year is not None
    assert r.years[r.landfill_exceeded_year - 1].landfill_cumulative > 1000


def test_scenarios_rank_and_baseline_score_zero():
    out = run_scenarios(default_values(), BUILTIN_SCENARIOS, {"cost": 1, "landfill": 1, "emissions": 1})
    assert len(out["scenarios"]) == 5
    s0 = out["scenarios"][0]
    assert s0["code"] == "S0" and s0["score"] == pytest.approx(0)
    s4 = next(s for s in out["scenarios"] if s["code"] == "S4")
    assert s4["landfill_reduction_pct"] > 0
    assert sorted(s["rank"] for s in out["scenarios"]) == [1, 2, 3, 4, 5]


def test_weights_change_ranking_scores():
    a = run_scenarios(default_values(), BUILTIN_SCENARIOS, {"cost": 1, "landfill": 0, "emissions": 0})
    b = run_scenarios(default_values(), BUILTIN_SCENARIOS, {"cost": 0, "landfill": 1, "emissions": 0})
    for sa, sb in zip(a["scenarios"], b["scenarios"]):
        assert sa["score"] == pytest.approx(100 * sa["improvement"]["cost"])
        assert sb["score"] == pytest.approx(100 * sb["improvement"]["landfill"])
