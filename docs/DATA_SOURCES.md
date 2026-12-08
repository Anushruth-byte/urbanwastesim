# Data sources & provenance register

Every input is tagged with one of four statuses (shown in the UI as coloured badges):

| Status | Meaning |
|---|---|
| **verified** | Real-world data for the study area from a citable dataset |
| **literature** | Taken or derived from published literature or guidelines; verify for Bengaluru |
| **assumption** | Modeller or user assumption; a placeholder until replaced |
| **synthetic** | Synthetic demonstration data |

## Study area 1 — Indiranagar (added 2026-12-08)

| Item | Status | Source | Notes |
|---|---|---|---|
| Boundary | verified (OSM) | OpenStreetMap relation [19883335](https://www.openstreetmap.org/relation/19883335): `boundary=administrative`, `admin_level=10`, `local_authority:IN=ward`, `ward=15` (Bengaluru Central City Corporation) | 3.10 km². Cross-check against the official GBA ward map before publication. |
| Buildings | verified (OSM) | 3,213 OSM building ways (Overpass API) | Coverage is incomplete: 230 of 380 grid cells contain mapped buildings. |
| Waste amenities | OSM-tagged, **unverified** | 2 × `amenity=recycling` nodes | Not verified by BBMP/GBA; displayed but not used in the simulation. |
| Population | **assumption (placeholder)** | — | 50,000 placeholder. Replace with Census 2011 ward data (re-mapped to the new boundary) or GBA figures. |
| Per-capita generation | literature | CPHEEO Municipal Solid Waste Management Manual (2016), typical range for Indian metro cities | Verify against BBMP SWM records for Bengaluru. |
| Composition | literature | Typical Indian urban MSW composition | Replace with a Bengaluru waste-characterisation study. |
| Capacities, costs, efficiencies | assumption | — | Replace with BBMP SWM / DWCC / ward-level records. |
| Composting emission factor | literature | IPCC 2006 Guidelines, Vol. 5 Ch. 4, Table 4.1 | — |
| Other emission factors | assumption | — | Replace with an IPCC FOD model and LCA literature. |

Regenerate the OSM data with:

```bash
cd backend && .venv/bin/python scripts/fetch_osm.py --relation 19883335 --slug indiranagar
```

## Sources to investigate for verified data

* BBMP Solid Waste Management: https://site.bbmp.gov.in/departmentwebsites/swm/
* CPCB annual reports on SWM Rules 2016 implementation: https://cpcb.nic.in/
* Census of India (ward population): https://censusindia.gov.in/
* IPCC 2006 Guidelines, Vol. 5 (Waste): https://www.ipcc-nggip.iges.or.jp/public/2006gl/
* Karnataka open data portal

## Adding a study area

1. Find the OSM relation ID of the boundary (for example on openstreetmap.org, or with Nominatim).
2. Run `scripts/fetch_osm.py --relation <id> --slug <slug>`.
3. Create `data/study_areas/<slug>/area.json` (copy the Indiranagar one) with provenance and any verified
   `parameter_overrides`, for example:
   ```json
   "parameter_overrides": {
     "population": {"value": 12345, "status": "verified", "source": "EXAMPLE ONLY - <dataset, table, year>"}
   }
   ```
4. Restart the API. New areas are seeded into PostGIS automatically.

Alternatively, use **Import boundary GeoJSON** in the UI. Imported boundaries are tagged as an assumption and use
uniform spatial allocation because they have no building data.
