"""Load study areas from data/study_areas/<slug>/ into PostGIS, or import a user GeoJSON."""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path

from geoalchemy2.shape import from_shape
from shapely.geometry import MultiPolygon, Point, shape
from shapely.ops import unary_union
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import Building, Facility, GridCell, Scenario, StudyArea
from ..simulation.parameters import SPEC_BY_KEY
from ..simulation.scenarios import BUILTIN_SCENARIOS
from .spatial import build_grid, parse_levels, to_utm

log = logging.getLogger(__name__)


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "area"


def geojson_to_multipolygon(gj: dict) -> MultiPolygon:
    if gj.get("type") == "FeatureCollection":
        geoms = [shape(f["geometry"]) for f in gj["features"] if f.get("geometry")]
    elif gj.get("type") == "Feature":
        geoms = [shape(gj["geometry"])]
    else:
        geoms = [shape(gj)]
    polys = [g for g in geoms if g.geom_type in ("Polygon", "MultiPolygon")]
    if not polys:
        raise ValueError("GeoJSON contains no Polygon/MultiPolygon geometry")
    u = unary_union(polys)
    if not u.is_valid:
        u = u.buffer(0)
    if u.geom_type == "Polygon":
        u = MultiPolygon([u])
    if u.is_empty or u.geom_type != "MultiPolygon":
        raise ValueError("Boundary geometry could not be converted to a valid MultiPolygon")
    area_km2 = to_utm(u).area / 1e6
    if not (0.01 <= area_km2 <= 2000):
        raise ValueError(f"Boundary area {area_km2:.3f} km2 is implausible for a study area")
    minx, miny, maxx, maxy = u.bounds
    if not (76.5 <= minx and maxx <= 78.5 and 12.0 <= miny and maxy <= 14.0):
        raise ValueError("Boundary lies outside the Bengaluru region (lon 76.5-78.5, lat 12-14)")
    return u


def _ensure_scenarios(s: Session, area: StudyArea) -> None:
    existing = {sc.code for sc in area.scenarios}
    for sc in BUILTIN_SCENARIOS:
        if sc["code"] not in existing:
            area.scenarios.append(Scenario(code=sc["code"], name=sc["name"], description=sc["description"],
                                           overrides=dict(sc["overrides"]), is_builtin=True))


def _rebuild_grid(s: Session, area: StudyArea, boundary, buildings) -> str:
    s.execute(delete(GridCell).where(GridCell.area_id == area.id))
    cells, method = build_grid(boundary, buildings, settings.grid_cell_m)
    s.add_all(GridCell(area_id=area.id, floor_area_m2=c.floor_area_m2, building_count=c.building_count,
                       share=c.share, geom=from_shape(c.geom_wgs, srid=4326)) for c in cells)
    return method


def create_area(s: Session, *, slug: str, name: str, boundary: MultiPolygon, description: str = "",
                provenance: dict | None = None, parameter_overrides: dict | None = None,
                buildings_fc: dict | None = None, waste_fc: dict | None = None) -> StudyArea:
    for k in (parameter_overrides or {}):
        if k not in SPEC_BY_KEY:
            raise ValueError(f"Unknown parameter override: {k}")
    area = StudyArea(slug=slug, name=name, description=description, geom=from_shape(boundary, srid=4326),
                     provenance=dict(provenance or {}), parameter_overrides=dict(parameter_overrides or {}))
    s.add(area)
    s.flush()

    buildings = []
    for f in (buildings_fc or {}).get("features", []):
        g = shape(f["geometry"])
        if g.geom_type != "Polygon" or not g.is_valid:
            g = g.buffer(0)
            if g.geom_type != "Polygon":
                continue
        lv = parse_levels(f["properties"].get("levels"))
        buildings.append((g, lv))
        s.add(Building(area_id=area.id, osm_id=f["properties"].get("osm_id"), building=f["properties"].get("building"),
                       levels=lv, footprint_m2=to_utm(g).area, geom=from_shape(g, srid=4326)))

    for f in (waste_fc or {}).get("features", []):
        tags = f["properties"].get("tags", {})
        kind = {"recycling": "recycling", "waste_transfer_station": "transfer",
                "waste_disposal": "collection_point"}.get(tags.get("amenity"), "landfill" if tags.get("landuse") == "landfill" else "other")
        s.add(Facility(area_id=area.id, kind=kind, name=tags.get("name", f"OSM {tags.get('amenity', 'feature')}"),
                       data_status="osm_unverified",
                       source=f"OpenStreetMap {f['properties']['osm_type']}/{f['properties']['osm_id']} (contributor-tagged, not officially verified)",
                       attributes=tags, geom=from_shape(Point(f["geometry"]["coordinates"]), srid=4326)))

    method = _rebuild_grid(s, area, boundary, buildings)
    area.provenance = {**area.provenance, "spatial_allocation": {
        "status": "assumption", "method": method,
        "note": ("Waste allocated to 100 m cells by OSM building floor area (footprint x levels; untagged levels = 1)."
                 if method == "osm_building_floor_area" else
                 "No building data: waste allocated uniformly by land area.")}}
    _ensure_scenarios(s, area)
    return area


def seed_from_data_dir(s: Session, data_dir: Path | None = None) -> list[str]:
    root = (data_dir or settings.data_dir) / "study_areas"
    loaded = []
    for cfg_path in sorted(root.glob("*/area.json")):
        cfg = json.loads(cfg_path.read_text())
        existing = s.scalar(select(StudyArea).where(StudyArea.slug == cfg["slug"]))
        if existing:
            # area.json is the source of truth for parameter defaults and provenance: re-sync on every start.
            for k in cfg.get("parameter_overrides", {}):
                if k not in SPEC_BY_KEY:
                    raise ValueError(f"{cfg_path}: unknown parameter override {k}")
            existing.parameter_overrides = dict(cfg.get("parameter_overrides", {}))
            spatial = (existing.provenance or {}).get("spatial_allocation")
            existing.provenance = {**cfg.get("provenance", {}), **({"spatial_allocation": spatial} if spatial else {})}
            existing.description = cfg.get("description", existing.description)
            continue
        d = cfg_path.parent
        files = cfg.get("files", {})

        def load(key):
            p = d / files[key] if key in files else None
            return json.loads(p.read_text()) if p and p.exists() else None

        boundary = geojson_to_multipolygon(load("boundary"))
        create_area(s, slug=cfg["slug"], name=cfg["name"], boundary=boundary, description=cfg.get("description", ""),
                    provenance=cfg.get("provenance", {}), parameter_overrides=cfg.get("parameter_overrides", {}),
                    buildings_fc=load("buildings"), waste_fc=load("osm_waste_features"))
        loaded.append(cfg["slug"])
        log.info("Seeded study area %s", cfg["slug"])
    s.commit()
    return loaded
