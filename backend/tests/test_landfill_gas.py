"""IPCC first-order-decay landfill methane and Monte Carlo uncertainty."""

import math

import pytest

from app.simulation.engine import CH4_PER_C, GWP_CH4, simulate
from app.simulation.parameters import default_values
from app.simulation.scenarios import BUILTIN_SCENARIOS
from app.simulation.uncertainty import run_uncertainty


def p(**kw):
    return {**default_values(), **kw}


def test_landfill_composition_is_part_of_landfill():
    r = simulate(p())
    for y in r.years:
        f = y.flows
        assert f["landfill_organic"] + f["landfill_dry"] <= f["landfill"] + 1e-6
        assert f["landfill_organic"] >= 0 and f["landfill_dry"] >= 0


def test_committed_methane_matches_ipcc_formula():
    # no segregation, no plants: everything collected is landfilled with the raw composition
    q = p(segregation_efficiency=0, composting_capacity_tpd=0, recycling_capacity_tpd=0, processing_capacity_tpd=0,
          organic_fraction=60, recyclable_fraction=20, horizon_years=1, oxidation_factor=0)
    f = simulate(q).years[0].flows
    C = f["collected"]
    assert f["landfill"] == pytest.approx(C)
    ddoc = (C * 0.60 * q["doc_organic"] / 100 + C * 0.20 * q["doc_recyclable"] / 100) * q["doc_f"] / 100 * q["mcf"] / 100
    expected = ddoc * q["methane_fraction"] / 100 * CH4_PER_C * GWP_CH4
    assert f["emissions_landfill"] == pytest.approx(expected)


def test_fod_release_converges_to_committed():
    # one year of deposits then nothing: released methane over a long horizon -> committed amount
    q = p(horizon_years=30, population_growth=0, per_capita_growth=0)
    r = simulate(q)
    released = sum(y.landfill_methane_released for y in r.years)
    committed = r.totals["emissions_landfill"]
    assert 0 < released < committed            # the last deposits have not fully decayed
    assert r.years[0].landfill_methane_released == 0  # decay starts the year after deposit
    k = r.kpis
    assert k["landfill_methane_within_horizon_tco2e"] == pytest.approx(released)


def test_fod_single_deposit_decay_curve():
    k = default_values()["k_organic"]
    # analytic: fraction of a single deposit released in its first year after deposit
    assert 1 - math.exp(-k) == pytest.approx(0.3297, abs=1e-3)


def test_oxidation_and_mcf_scale_landfill_methane():
    a = simulate(p()).totals["emissions_landfill"]
    b = simulate(p(oxidation_factor=10)).totals["emissions_landfill"]
    c = simulate(p(mcf=100)).totals["emissions_landfill"]
    assert b == pytest.approx(a * 0.9)
    assert c == pytest.approx(a / 0.6)


def test_composting_lowers_landfill_methane():
    lo = simulate(p(segregation_efficiency=80, composting_capacity_tpd=50)).totals["emissions_landfill"]
    hi = simulate(p(segregation_efficiency=80, composting_capacity_tpd=0)).totals["emissions_landfill"]
    assert lo < hi


def test_uncertainty_is_reproducible_and_bracketed():
    w = {"cost": 1, "landfill": 1, "emissions": 1}
    a = run_uncertainty(default_values(), BUILTIN_SCENARIOS, w, n=120, seed=7)
    b = run_uncertainty(default_values(), BUILTIN_SCENARIOS, w, n=120, seed=7)
    assert a["scenarios"] == b["scenarios"]
    base = a["scenarios"][0]
    for m in ("cost", "landfill", "emissions"):
        k = base["kpis"][m]
        assert k["p5"] <= k["p50"] <= k["p95"]
        assert base["improvement"][m]["p95"] == pytest.approx(0)   # baseline vs itself
    assert sum(s["prob_rank_first"] for s in a["scenarios"]) == pytest.approx(1)
    assert a["drivers"]["landfill"][0]["key"] in {s["key"] for s in a["sampled"]}


def test_uncertainty_never_samples_fixed_or_decision_inputs():
    out = run_uncertainty(default_values(), BUILTIN_SCENARIOS[:1], {"cost": 1}, n=50)
    keys = {s["key"] for s in out["sampled"]}
    assert not keys & {"horizon_years", "landfill_capacity_t", "composting_capacity_tpd"}
    for s in out["sampled"]:
        assert s["low"] <= s["value"] <= s["high"]
