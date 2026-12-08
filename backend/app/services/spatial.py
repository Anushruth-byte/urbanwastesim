"""Spatial allocation of area-level waste totals onto an analysis grid.

Method (a modelling assumption, documented in docs/MODEL.md):
  * Build a square grid (default 100 m) in UTM zone 43N (EPSG:32643) and clip it to the boundary.
  * Each OSM building contributes floor area = footprint_m2 * levels
    (levels = OSM building:levels if tagged, else 1).
  * A building is assigned to the cell containing its representative point.
  * cell share = cell floor area / total floor area.
If an area has no building data, shares fall back to cell land area (uniform density).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import MultiPolygon, Polygon, box
from shapely.geometry.base import BaseGeometry
import shapely

_TO_UTM = Transformer.from_crs(4326, 32643, always_xy=True)
_TO_WGS = Transformer.from_crs(32643, 4326, always_xy=True)


def _apply(t: Transformer, g: BaseGeometry) -> BaseGeometry:
    return shapely.transform(g, lambda c: np.column_stack(t.transform(c[:, 0], c[:, 1])))


def to_utm(g: BaseGeometry) -> BaseGeometry:
    return _apply(_TO_UTM, g)


def to_wgs(g: BaseGeometry) -> BaseGeometry:
    return _apply(_TO_WGS, g)


def parse_levels(v) -> float | None:
    try:
        f = float(str(v).split(";")[0])
        return f if 0 < f < 200 else None
    except (TypeError, ValueError):
        return None


def _as_multipolygon(g: BaseGeometry) -> MultiPolygon | None:
    if g.geom_type == "Polygon":
        return MultiPolygon([g])
    if g.geom_type == "MultiPolygon":
        return g
    polys = [p for p in getattr(g, "geoms", []) if p.geom_type == "Polygon"]
    return MultiPolygon(polys) if polys else None


@dataclass
class Cell:
    geom_wgs: BaseGeometry
    floor_area_m2: float
    building_count: int
    share: float


def build_grid(boundary_wgs: BaseGeometry, buildings: list[tuple[Polygon, float | None]], cell_m: float) -> tuple[list[Cell], str]:
    """buildings: list of (polygon in WGS84, levels or None). Returns cells and allocation method."""
    b_utm = to_utm(boundary_wgs)
    minx, miny, maxx, maxy = b_utm.bounds
    xs = np.arange(np.floor(minx / cell_m) * cell_m, maxx, cell_m)
    ys = np.arange(np.floor(miny / cell_m) * cell_m, maxy, cell_m)
    cells = []
    for x in xs:
        for y in ys:
            sq = box(x, y, x + cell_m, y + cell_m)
            if not sq.intersects(b_utm):
                continue
            clipped = _as_multipolygon(sq.intersection(b_utm))
            if clipped is None or clipped.area < 1.0:
                continue
            cells.append(clipped)

    floor = np.zeros(len(cells))
    count = np.zeros(len(cells), dtype=int)
    if buildings:
        tree = STRtree(cells)
        for poly, levels in buildings:
            pu = to_utm(poly)
            pt = pu.representative_point()
            for idx in tree.query(pt, predicate="intersects"):
                floor[idx] += pu.area * (levels or 1.0)
                count[idx] += 1
                break
    if floor.sum() > 0:
        method = "osm_building_floor_area"
        shares = floor / floor.sum()
    else:
        method = "uniform_land_area"
        areas = np.array([c.area for c in cells])
        shares = areas / areas.sum()
    out = [Cell(to_wgs(c), float(floor[i]), int(count[i]), float(shares[i])) for i, c in enumerate(cells)]
    return out, method
