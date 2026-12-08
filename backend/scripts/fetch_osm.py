"""Fetch OSM geographic data for a study area and write it to data/study_areas/<slug>/.

Usage:
    python scripts/fetch_osm.py --relation 19883335 --slug indiranagar

Writes:
    boundary.geojson            - administrative boundary polygon (OSM relation)
    buildings.geojson           - OSM building footprints inside the boundary
    osm_waste_features.geojson  - OSM-tagged waste amenities (UNVERIFIED by any authority)

OSM data (c) OpenStreetMap contributors, ODbL 1.0.
Requires shapely (see backend/requirements.txt).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import pathlib
import time
import urllib.parse
import urllib.request

OVERPASS_MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
UA = "UrbanWasteSim-data-fetch/0.1"
ROOT = pathlib.Path(__file__).resolve().parents[2]


def overpass(query: str) -> dict:
    data = urllib.parse.urlencode({"data": query}).encode()
    last: Exception | None = None
    for attempt in range(3):
        for url in OVERPASS_MIRRORS:
            try:
                req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=180) as r:
                    return json.load(r)
            except Exception as e:  # noqa: BLE001 - try next mirror
                last = e
        time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"All Overpass mirrors failed: {last}")


def _ring(geom: list[dict]) -> list[list[float]]:
    ring = [[p["lon"], p["lat"]] for p in geom]
    if ring and ring[0] != ring[-1]:
        ring.append(ring[0])
    return ring


def _polygonize(lines: list[list[list[float]]]):
    """Assemble relation member ways into polygons (robust to segment order/direction)."""
    from shapely.geometry import LineString, MultiPolygon, mapping
    from shapely.ops import polygonize, unary_union

    merged = unary_union([LineString(l) for l in lines if len(l) >= 2])
    polys = list(polygonize(merged))
    geom = unary_union(polys)
    if geom.geom_type == "Polygon":
        geom = MultiPolygon([geom])
    return mapping(geom)


def fetch(relation: int, slug: str) -> None:
    out = ROOT / "data" / "study_areas" / slug
    out.mkdir(parents=True, exist_ok=True)
    today = dt.date.today().isoformat()
    src = {"source": "OpenStreetMap contributors", "licence": "ODbL-1.0", "retrieved": today}

    # 1. Boundary
    b = overpass(f"[out:json][timeout:120];rel({relation});out geom;")
    rel = b["elements"][0]
    outers = [[[p["lon"], p["lat"]] for p in m["geometry"]]
              for m in rel["members"] if m["type"] == "way" and m.get("role") == "outer"]
    geometry = _polygonize(outers)
    boundary = {
        "type": "FeatureCollection",
        "features": [{
            "type": "Feature",
            "properties": {**rel.get("tags", {}), "osm_type": "relation", "osm_id": relation, **src},
            "geometry": geometry,
        }],
    }
    (out / "boundary.geojson").write_text(json.dumps(boundary))

    # 2. Buildings + waste features
    q = f"""[out:json][timeout:180];
rel({relation});map_to_area->.a;
way["building"](area.a)->.b;
(nwr["amenity"~"^(recycling|waste_disposal|waste_transfer_station)$"](area.a);nwr["landuse"="landfill"](area.a);)->.w;
.b out geom;
.w out center tags;"""
    d = overpass(q)
    buildings, waste = [], []
    for e in d["elements"]:
        tags = e.get("tags", {})
        if e["type"] == "way" and "building" in tags and "geometry" in e:
            ring = _ring(e["geometry"])
            if len(ring) < 4:
                continue
            buildings.append({
                "type": "Feature",
                "properties": {"osm_id": e["id"], "building": tags.get("building"),
                               "levels": tags.get("building:levels"), "name": tags.get("name")},
                "geometry": {"type": "Polygon", "coordinates": [ring]},
            })
        elif tags.get("amenity") in {"recycling", "waste_disposal", "waste_transfer_station"} or tags.get("landuse") == "landfill":
            lon, lat = (e["lon"], e["lat"]) if e["type"] == "node" else (e["center"]["lon"], e["center"]["lat"])
            waste.append({
                "type": "Feature",
                "properties": {"osm_type": e["type"], "osm_id": e["id"], "tags": tags},
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
            })
    meta = {**src, "note": "Raw OSM data. Coverage may be incomplete."}
    (out / "buildings.geojson").write_text(json.dumps({"type": "FeatureCollection", "metadata": meta, "features": buildings}))
    (out / "osm_waste_features.geojson").write_text(json.dumps({
        "type": "FeatureCollection",
        "metadata": {**meta, "note": "OSM-tagged waste amenities. NOT verified by BBMP/GBA or any authority."},
        "features": waste,
    }))
    print(f"{slug}: boundary polygons={len(geometry["coordinates"])} buildings={len(buildings)} waste_features={len(waste)}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--relation", type=int, required=True, help="OSM relation id of the boundary")
    ap.add_argument("--slug", required=True)
    a = ap.parse_args()
    fetch(a.relation, a.slug)
