# UrbanWasteSim

**Urban Municipal Solid Waste Simulation and Decision Support System**, a Semester VII project.

UrbanWasteSim is a web-based geospatial planning tool. It simulates how a city area's municipal solid waste is
generated, collected, segregated, composted, recycled, processed and landfilled, and it compares strategies on
landfill, cost and greenhouse-gas emissions.

The first study area is **Indiranagar, Bengaluru**: OSM ward boundary relation 19883335. The design supports
one or two study areas at a time, and more can be added without code changes.

> **New here?** Start with [HANDOVER.md](HANDOVER.md), a plain-language guide to the project and where to change things.

> **Data honesty:** every input is labelled *verified*, *literature*, *assumption* or *synthetic*. No real
> Bengaluru waste statistics are fabricated. Defaults are placeholders until replaced with verified data
> (see [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)).

## Status

| Stage | Scope | Status |
|---|---|---|
| 1 | Dark geospatial UI, OSM map, results & control panels, configurable study areas | ✅ |
| 2 | Generation model, capacity-constrained mass balance, 5 scenarios, FastAPI + PostGIS | ✅ |
| 3 | Heatmap, grid overlays, hotspots, GeoJSON import, hypothetical facilities | ◐ partial (no routes yet) |
| 4 | Forecasting (baseline, linear regression, MAE/RMSE/MAPE) | ⏳ |
| 5 | NSGA-II optimisation (pymoo), Pareto front, save a plan as scenario S5 | ✅ |
| 6 | Monte Carlo uncertainty + sensitivity (“Ranges” tab); IPCC FOD landfill methane | ✅ |
| 7 | PDF reports, full Docker verification | ◐ (CSV export and Docker files done) |

## Architecture

```
frontend/   React + Vite + TypeScript + Tailwind v4 + MapLibre GL + Recharts
backend/    FastAPI + Pydantic + SQLAlchemy/GeoAlchemy2 + Shapely/pyproj
  app/simulation/   pure-Python engine (parameters.py, engine.py, scenarios.py), with no DB or web dependencies
  app/services/     PostGIS seeding, spatial grid allocation
  app/api/          REST endpoints
  scripts/fetch_osm.py   reproducible OSM download for any study area
data/study_areas/<slug>/  boundary, buildings, OSM waste features and area.json (provenance)
docs/       MODEL.md (equations), DATA_SOURCES.md (provenance register)
```

The geographic layer (`study_areas`, `buildings`, `grid_cells`, `facilities`) and the simulation layer
(`scenarios`, `simulation_runs`) are separate tables. Every run is stored with its full inputs for
reproducibility.

## Running locally (macOS, no Docker)

Prerequisites: PostgreSQL ≥ 15 with PostGIS, Python 3.12, Node 22, and optionally [uv](https://github.com/astral-sh/uv).

```bash
# 1. Database (Homebrew)
brew install postgresql@18 postgis
brew services start postgresql@18
psql -d postgres -c "CREATE ROLE urbanwaste LOGIN PASSWORD 'urbanwaste' CREATEDB;"
createdb -O urbanwaste urbanwastesim && psql -d urbanwastesim -c "CREATE EXTENSION postgis;"
createdb -O urbanwaste urbanwastesim_test && psql -d urbanwastesim_test -c "CREATE EXTENSION postgis;"

# 2. Backend (seeds Indiranagar into PostGIS on first start)
cd backend
uv venv .venv && uv pip install -r requirements.txt --python .venv/bin/python   # or: python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --reload --port 8000

# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev            # http://127.0.0.1:5180  (proxies /api to :8000)
```

## Running with Docker

```bash
docker compose up --build
# UI  → http://localhost:8080
# API → http://localhost:8000/docs
```

## Tests

```bash
cd backend && .venv/bin/python -m pytest -q        # engine + API tests (API tests use urbanwastesim_test)
cd frontend && npx tsc -b --noEmit                 # type-check
```

## Main API endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/areas` | List study areas (area from PostGIS geography) |
| GET | `/api/areas/{slug}` | Boundary and parameter catalogue with provenance |
| POST | `/api/areas/import` | Import a boundary GeoJSON (must be in the Bengaluru region) |
| GET | `/api/areas/{slug}/grid` | 100 m allocation grid |
| GET/POST | `/api/areas/{slug}/facilities` | OSM-tagged and hypothetical facilities |
| GET/PUT | `/api/areas/{slug}/scenarios[/{code}]` | Scenario overrides |
| POST | `/api/simulate` | Run all scenarios, then rank and persist the run |
| POST | `/api/optimise` | NSGA-II Pareto front (cost × landfill × emissions) |
| POST | `/api/uncertainty` | Monte Carlo ranges per scenario + main drivers (Spearman) |
| GET | `/api/runs/{id}/export.csv` | Year-by-year CSV of every flow |

Interactive docs are at `/docs` (FastAPI).

## Using the app

* **Right panel:** choose *Before / After / Change* and what the map shows, pick a scenario (S0–S4), and adjust
  the six key parameters. Population and waste per person always change the baseline (they are facts about the
  area); the other four are strategy settings saved per scenario and marked in blue. Then click **Run simulation**.
* **Left panel:** KPIs against the baseline, scenario ranking, charts (fate of waste, cumulative landfill
  against allocation, mass-balance Sankey), a comparison table with CSV export, and **Optimise** (NSGA-II Pareto
  front, recommended plans, *Use as scenario S5*).
* The book icon opens the full data-source and assumption register, including the costs and emission factors that
  are not editable in the UI.
* Area import, hypothetical facilities and scoring weights exist in the API (`/docs`) but have no UI controls.

## Research notes

The contribution lies in integrating geospatial context, capacity-constrained waste-flow simulation,
multi-objective trade-offs and uncertainty, together with local calibration. The algorithms themselves are
standard. Record experiment settings using the stored `simulation_runs` (inputs + engine version).

Map data © OpenStreetMap contributors (ODbL). Basemap tiles © CARTO.
