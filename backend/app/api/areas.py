from __future__ import annotations

import json
import re

from fastapi import APIRouter, Depends, HTTPException
from geoalchemy2.functions import ST_AsGeoJSON
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import Building, Facility, GridCell, Scenario, StudyArea
from ..schemas import AreaImport, FacilityIn, ScenarioUpdate
from ..services.areas import create_area, geojson_to_multipolygon, slugify
from ..simulation.parameters import PARAM_SPECS
from ..simulation.scenarios import BASE_ONLY_PARAMS, BUILTIN_SCENARIOS

router = APIRouter(prefix="/api", tags=["areas"])


def get_area(s: Session, slug: str) -> StudyArea:
    a = s.scalar(select(StudyArea).where(StudyArea.slug == slug))
    if not a:
        raise HTTPException(404, f"Study area '{slug}' not found")
    return a


def area_defaults(a: StudyArea) -> list[dict]:
    """Parameter catalogue with this area's default values and provenance."""
    out = []
    for spec in PARAM_SPECS:
        d = spec.as_dict()
        ov = (a.parameter_overrides or {}).get(spec.key)
        if ov is not None:
            d["default"] = ov["value"]
            d["status"] = ov.get("status", "assumption")
            d["source"] = ov.get("source", "Area configuration")
        out.append(d)
    return out


def default_values(a: StudyArea) -> dict[str, float]:
    return {d["key"]: d["default"] for d in area_defaults(a)}


def _summary(s: Session, a: StudyArea) -> dict:
    row = s.execute(text(
        "SELECT ST_Area(geom::geography)/1e6, ST_X(ST_Centroid(geom)), ST_Y(ST_Centroid(geom)), "
        "ST_XMin(geom), ST_YMin(geom), ST_XMax(geom), ST_YMax(geom) FROM study_areas WHERE id=:id"), {"id": a.id}).one()
    n_b = s.scalar(select(func.count()).select_from(Building).where(Building.area_id == a.id))
    return {"slug": a.slug, "name": a.name, "city": a.city, "description": a.description,
            "area_km2": row[0], "centroid": [row[1], row[2]], "bbox": list(row[3:7]),
            "building_count": n_b, "provenance": a.provenance}


@router.get("/parameters")
def parameters():
    return [p.as_dict() for p in PARAM_SPECS]


@router.get("/areas")
def list_areas(s: Session = Depends(get_session)):
    return [_summary(s, a) for a in s.scalars(select(StudyArea).order_by(StudyArea.id))]


@router.get("/areas/{slug}")
def area_detail(slug: str, s: Session = Depends(get_session)):
    a = get_area(s, slug)
    gj = s.scalar(select(ST_AsGeoJSON(StudyArea.geom)).where(StudyArea.id == a.id))
    return {**_summary(s, a),
            "boundary": {"type": "Feature", "properties": {"slug": a.slug, "name": a.name}, "geometry": json.loads(gj)},
            "parameters": area_defaults(a)}


@router.post("/areas/import", status_code=201)
def import_area(body: AreaImport, s: Session = Depends(get_session)):
    slug = slugify(body.slug or body.name)
    if s.scalar(select(StudyArea).where(StudyArea.slug == slug)):
        raise HTTPException(409, f"Area '{slug}' already exists")
    try:
        mp = geojson_to_multipolygon(body.geojson)
    except (ValueError, KeyError, TypeError) as e:
        raise HTTPException(422, f"Invalid boundary: {e}") from e
    a = create_area(s, slug=slug, name=body.name, boundary=mp, description=body.description,
                    provenance={"boundary": {"status": body.boundary_status, "source": body.boundary_source}})
    s.commit()
    return _summary(s, a)


@router.delete("/areas/{slug}", status_code=204)
def delete_area(slug: str, s: Session = Depends(get_session)):
    s.delete(get_area(s, slug))
    s.commit()


@router.get("/areas/{slug}/grid")
def area_grid(slug: str, s: Session = Depends(get_session)):
    a = get_area(s, slug)
    rows = s.execute(select(GridCell.id, GridCell.share, GridCell.floor_area_m2, GridCell.building_count,
                            ST_AsGeoJSON(GridCell.geom, 6), func.ST_X(func.ST_PointOnSurface(GridCell.geom)),
                            func.ST_Y(func.ST_PointOnSurface(GridCell.geom))).where(GridCell.area_id == a.id)).all()
    return {"type": "FeatureCollection",
            "properties": {"allocation": (a.provenance or {}).get("spatial_allocation")},
            "features": [{"type": "Feature", "id": r[0],
                          "properties": {"cell_id": r[0], "share": r[1], "floor_area_m2": round(r[2], 1), "building_count": r[3],
                                         "cx": round(r[5], 6), "cy": round(r[6], 6)},
                          "geometry": json.loads(r[4])} for r in rows]}


def _facility_fc(rows) -> dict:
    return {"type": "FeatureCollection", "features": [
        {"type": "Feature", "id": f.id, "geometry": json.loads(g),
         "properties": {"id": f.id, "kind": f.kind, "name": f.name, "data_status": f.data_status,
                        "capacity_tpd": f.capacity_tpd, "source": f.source}} for f, g in rows]}


@router.get("/areas/{slug}/facilities")
def list_facilities(slug: str, s: Session = Depends(get_session)):
    a = get_area(s, slug)
    rows = s.execute(select(Facility, ST_AsGeoJSON(Facility.geom)).where(Facility.area_id == a.id)).all()
    return _facility_fc(rows)


@router.post("/areas/{slug}/facilities", status_code=201)
def add_facility(slug: str, body: FacilityIn, s: Session = Depends(get_session)):
    a = get_area(s, slug)
    if body.data_status == "verified" and body.source.strip() in ("", "User-entered hypothetical facility"):
        raise HTTPException(422, "A verified facility needs a citable source")
    near = s.scalar(text("SELECT ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(:x,:y),4326)::geography, 5000) "
                         "FROM study_areas WHERE id=:id"), {"x": body.lon, "y": body.lat, "id": a.id})
    if not near:
        raise HTTPException(422, "Facility must be within 5 km of the study area")
    f = Facility(area_id=a.id, kind=body.kind, name=body.name or f"Hypothetical {body.kind.replace('_', ' ')}",
                 data_status=body.data_status, capacity_tpd=body.capacity_tpd, source=body.source,
                 geom=f"SRID=4326;POINT({body.lon} {body.lat})")
    s.add(f)
    s.commit()
    return {"id": f.id}


@router.delete("/facilities/{fid}", status_code=204)
def delete_facility(fid: int, s: Session = Depends(get_session)):
    f = s.get(Facility, fid)
    if not f:
        raise HTTPException(404, "Facility not found")
    if f.data_status == "osm_unverified":
        raise HTTPException(409, "OSM-imported features cannot be deleted here; re-run the data import instead")
    s.delete(f)
    s.commit()


@router.get("/areas/{slug}/scenarios")
def list_scenarios(slug: str, s: Session = Depends(get_session)):
    a = get_area(s, slug)
    return [{"code": sc.code, "name": sc.name, "description": sc.description, "overrides": sc.overrides,
             "is_builtin": sc.is_builtin} for sc in sorted(a.scenarios, key=lambda x: x.code)]


@router.put("/areas/{slug}/scenarios/{code}")
def update_scenario(slug: str, code: str, body: ScenarioUpdate, s: Session = Depends(get_session)):
    a = get_area(s, slug)
    sc = s.scalar(select(Scenario).where(Scenario.area_id == a.id, Scenario.code == code))
    if not sc:
        if not re.fullmatch(r"S([5-9]|1[0-9])", code):
            raise HTTPException(404, f"Scenario {code} not found (custom scenarios use codes S5-S19)")
        sc = Scenario(area_id=a.id, code=code, name=body.name or code, description=body.description or "",
                      overrides={}, is_builtin=False)
        s.add(sc)
    if code == "S0" and body.overrides:
        raise HTTPException(422, "Baseline S0 has no overrides; edit the base parameters instead")
    bad = sorted(BASE_ONLY_PARAMS & body.overrides.keys())
    if bad:
        raise HTTPException(422, f"Scenarios cannot override area facts: {', '.join(bad)}")
    sc.overrides = body.overrides
    if body.name:
        sc.name = body.name
    if body.description is not None:
        sc.description = body.description
    s.commit()
    return {"code": sc.code, "name": sc.name, "description": sc.description, "overrides": sc.overrides}


@router.delete("/areas/{slug}/scenarios/{code}", status_code=204)
def delete_scenario(slug: str, code: str, s: Session = Depends(get_session)):
    a = get_area(s, slug)
    sc = s.scalar(select(Scenario).where(Scenario.area_id == a.id, Scenario.code == code))
    if not sc:
        raise HTTPException(404, f"Scenario {code} not found")
    if sc.is_builtin:
        raise HTTPException(409, "Built-in scenarios cannot be deleted")
    s.delete(sc)
    s.commit()


@router.post("/areas/{slug}/scenarios/reset")
def reset_scenarios(slug: str, s: Session = Depends(get_session)):
    a = get_area(s, slug)
    by_code = {sc.code: sc for sc in a.scenarios}
    for b in BUILTIN_SCENARIOS:
        if b["code"] in by_code:
            by_code[b["code"]].overrides = dict(b["overrides"])
            by_code[b["code"]].name = b["name"]
            by_code[b["code"]].description = b["description"]
    s.commit()
    return list_scenarios(slug, s)
