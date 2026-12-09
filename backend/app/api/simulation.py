from __future__ import annotations

import csv
import io

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from .. import ENGINE_VERSION
from ..db import get_session
from ..models import OptimisationRun, SimulationRun
from ..schemas import OptimiseRequest, SimulateRequest, UncertaintyRequest
from ..simulation.engine import ParameterError
from ..simulation.optimise import optimise
from ..simulation.scenarios import run_scenarios
from ..simulation.uncertainty import run_uncertainty
from .areas import area_defaults, default_values, get_area

router = APIRouter(prefix="/api", tags=["simulation"])


@router.post("/simulate")
def simulate(body: SimulateRequest, s: Session = Depends(get_session)):
    a = get_area(s, body.area)
    base = {**default_values(a), **body.params}
    if body.scenarios is not None:
        scenarios = [sc.model_dump() for sc in body.scenarios]
    else:
        scenarios = [{"code": sc.code, "name": sc.name, "description": sc.description, "overrides": sc.overrides}
                     for sc in sorted(a.scenarios, key=lambda x: x.code)]
    try:
        out = run_scenarios(base, scenarios, body.weights.model_dump())
    except ParameterError as e:
        raise HTTPException(422, str(e)) from e
    run_id = None
    if body.persist:
        inputs = {"area": a.slug, "base_params": base, "scenarios": scenarios, "weights": body.weights.model_dump()}
        run = SimulationRun(area_id=a.id, engine_version=ENGINE_VERSION, inputs=inputs, results=out)
        s.add(run)
        s.commit()
        run_id = run.id
    return {"run_id": run_id, "area": a.slug, "engine_version": ENGINE_VERSION, "base_params": base, **out}


@router.post("/uncertainty")
def uncertainty(body: UncertaintyRequest, s: Session = Depends(get_session)):
    """Monte Carlo ranges for every scenario, plus the inputs that drive the baseline most."""
    a = get_area(s, body.area)
    specs = area_defaults(a)
    base = {**{d["key"]: d["default"] for d in specs}, **body.params}
    # an input the user changed in the app is their own assumption, whatever the area file says
    statuses = {d["key"]: ("assumption" if d["key"] in body.params and body.params[d["key"]] != d["default"]
                           else d["status"]) for d in specs}
    if body.scenarios is not None:
        scenarios = [sc.model_dump() for sc in body.scenarios]
    else:
        scenarios = [{"code": sc.code, "name": sc.name, "overrides": sc.overrides}
                     for sc in sorted(a.scenarios, key=lambda x: x.code)]
    try:
        out = run_uncertainty(base, scenarios, body.weights.model_dump(), statuses, n=body.n, seed=body.seed)
    except (ParameterError, ValueError) as e:
        raise HTTPException(422, str(e)) from e
    return {"area": a.slug, "engine_version": ENGINE_VERSION, **out}


@router.post("/optimise")
def run_optimise(body: OptimiseRequest, s: Session = Depends(get_session)):
    a = get_area(s, body.area)
    base = {**default_values(a), **body.params}
    compare = [{"code": sc.code, "name": sc.name, "overrides": sc.overrides}
               for sc in sorted(a.scenarios, key=lambda x: x.code) if sc.code != "S0"]
    try:
        out = optimise(base, pop_size=body.pop_size, n_gen=body.n_gen, seed=body.seed,
                       landfill_within_allocation=body.landfill_within_allocation,
                       budget_increase_pct=body.budget_increase_pct, compare=compare)
    except (ParameterError, ValueError) as e:
        raise HTTPException(422, str(e)) from e
    run_id = None
    if body.persist:
        run = OptimisationRun(area_id=a.id, engine_version=ENGINE_VERSION,
                              inputs={"area": a.slug, "base_params": base, **body.model_dump(exclude={"params", "area"})},
                              results=out)
        s.add(run)
        s.commit()
        run_id = run.id
    return {"run_id": run_id, "area": a.slug, "engine_version": ENGINE_VERSION, **out}


@router.get("/runs/{run_id}")
def get_run(run_id: int, s: Session = Depends(get_session)):
    r = s.get(SimulationRun, run_id)
    if not r:
        raise HTTPException(404, "Run not found")
    return {"run_id": r.id, "created_at": r.created_at, "engine_version": r.engine_version,
            "inputs": r.inputs, **r.results}


@router.get("/runs/{run_id}/export.csv")
def export_csv(run_id: int, s: Session = Depends(get_session)):
    r = s.get(SimulationRun, run_id)
    if not r:
        raise HTTPException(404, "Run not found")
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["# UrbanWasteSim run", r.id, "engine", r.engine_version, "area", r.inputs["area"]])
    w.writerow(["# Parameters are modeller assumptions unless stated otherwise; see /api/areas/<slug> for provenance."])
    flows = list(r.results["scenarios"][0]["result"]["years"][0]["flows"].keys())
    w.writerow(["scenario", "name", "year", "population", "per_capita_kg", *[f"{k}" for k in flows],
                "landfill_cumulative_t", "landfill_exceeded"])
    for sc in r.results["scenarios"]:
        for y in sc["result"]["years"]:
            w.writerow([sc["code"], sc["name"], y["year"], round(y["population"], 1), round(y["per_capita_kg"], 4),
                        *[round(y["flows"][k], 3) for k in flows], round(y["landfill_cumulative"], 3), y["landfill_exceeded"]])
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="urbanwastesim_run_{r.id}.csv"'})
