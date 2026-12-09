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
| Population | **assumption (placeholder)** | — | 50,000 placeholder. Resolve from the GBA delimitation (Notification 289 BBS 2025, 19-11-2025): read the ward 15 population from OpenCity's final-wards KML or CSV. Note that the Indiranagar/New Thippasandra boundary changed after objections. Old ward 80 (Hoysala Nagar) has a reported 2011 population of 35,228, not yet checked. |
| Segregation efficiency (30%) | literature, city-wide | BBMP SWM [Overview.pdf](https://site.bbmp.gov.in/documents/Overview.pdf) ("about 30% of waste is segregated at source"); [Deccan Herald](https://www.deccanherald.com/amp/story/india%2Fkarnataka%2Fbbmp-far-behind-smaller-cities-in-sorting-trash-1124477.html) | Later estimates put it at 40–50% ([Citizen Matters](https://citizenmatters.in/poor-segregation-is-choking-bengalurus-waste-system-how-can-this-change)). Not a ward-15 figure. Checked 2026-12-08. |
| Collection efficiency (87%) | literature, proxy | [Down To Earth, July 2023](https://www.downtoearth.org.in/news/fix-at-source-bengaluru-must-rope-in-bulk-generators-to-decentralise-waste-management-90576): door-to-door collection covers 87% of households (BBMP ward data) | Measures household coverage, not tonnage. Checked 2026-12-08. |
| Organic fraction (82%) | literature | Ramachandra, Kulkarni, Aithal & Han (2017), *IJEWM* 20(4):346–379, [doi:10.1504/IJEWM.2017.090058](https://wgbis.ces.iisc.ac.in/energy/paper/GHG%20emissions/IJEWM200404%20RAMACHANDRA_64561.pdf) | Household waste only (1,967 households). Checked 2026-12-08. |
| Recyclable fraction (15%) | literature, **to verify** | Same study (paper + metal + glass, from a secondary summary) | Check against the paper's composition table. |
| Per-capita generation (0.5 kg) | literature | CPHEEO SWM Manual 2016 range | **Do not** use the IISc figure (91 g/person/day): it covers household waste only and excludes commercial waste and street sweeping. |
| Capacities, costs | assumption | — | DWCC locations: OpenCity BBMP DWCC map (Jan 2023); capacities not found. City-wide: 164 DWCCs, ~130 TPD of recyclables sold (BBMP to NGT, via Deccan Herald; not checked). |
| Composting emission factor | literature | IPCC 2006 Guidelines, Vol. 5 Ch. 4, Table 4.1 | — |
| Landfill methane (DOC, DOCf, MCF, F, OX, k) | literature | IPCC 2006 Vol. 5 Ch. 2–3 (Tables 2.4, 3.1–3.3) | Climate zone tropical wet: Bengaluru IMD 1991–2020 normal ≈ 1,077 mm/yr. MCF 0.6 (uncategorised) until the receiving landfill's category is verified. |
| DOC of dry stream (30%) | assumption | derived from IPCC paper DOC 40% × paper share | Verify the paper share against Ramachandra et al. (2017). |
| Other emission factors (recycling, processing, uncollected, transport) | assumption | — | Replace with LCA literature. |
| City tonnage series | secondary, **unverified** | [data/historical/bengaluru_city_tpd.csv](../data/historical/bengaluru_city_tpd.csv) | Agencies are mixed. Build a consistent series from KSPCB annual reports to CPCB before using it for Stage 4. |

### Pending downloads (OpenCity blocks automated access; download these manually)
1. GBA final wards with population (KML, Dec 2025) and/or the draft-delimitation ward population CSV → ward 15 population.
2. BBMP Ward-wise Public Goods table → 2011 population of old wards 58, 80, 88, 89, 112.
3. BBMP Dry Waste Collection Centres map (Jan 2023) → DWCC locations in or near ward 15, to load as verified facilities.
4. BBMP SWM ward microplans for the old wards (ward-level tonnage, April–May 2020).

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
