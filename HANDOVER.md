# UrbanWasteSim — Handover guide

A quick, plain-language guide to what this project is, how it works, and where to change things.
For full details see [README.md](README.md), [docs/MODEL.md](docs/MODEL.md) (equations) and
[docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) (where every number comes from).

---

## 1. What is this?

A web app that **simulates what happens to a neighbourhood's garbage** and compares strategies for handling it.

The first study area is **Indiranagar, Bengaluru** (OSM ward 15). You change things like *how much waste gets
segregated* or *how big the composting plant is*, click **Run simulation**, and see the results:

- how much waste ends up in **landfill**
- what it **costs** (₹)
- how much **greenhouse gas** it produces

It also has an **optimiser** (NSGA-II) that automatically searches for the best trade-offs between those three.

## 2. How the simulation works (the core idea)

Waste flows through a pipeline, and every tonne ends up in exactly one place:

```
Generated (population × kg/person/day)
  ├─ Uncollected                         (collection % not reached)
  └─ Collected
       ├─ Segregated wet  → Composting  → Compost   (+ rejects → landfill)
       ├─ Segregated dry  → Recycling   → Recycled  (+ rejects → landfill)
       └─ Mixed waste     → Processing  → Recovered (+ rejects → landfill)
                         └─ (anything over plant capacity) → Landfill
```

The engine checks every year that **waste in = waste out** (the mass balance). If that ever fails, the run stops
with an error, so the numbers can't silently go wrong.

**Scenarios:** S0 is today (the baseline). S1–S4 change one or more settings: better segregation, more recycling,
more composting, or all of them together. S5 is whatever the optimiser picked.

## 3. Run it on your laptop

You need **PostgreSQL + PostGIS**, **Python 3.12** and **Node 22**. Full setup is in the README. Once installed:

```bash
# Terminal 1 — backend
cd backend
python -m venv .venv && .venv/bin/pip install -r requirements.txt   # first time only
.venv/bin/uvicorn app.main:app --reload --port 8000

# Terminal 2 — frontend
cd frontend
npm install                                                        # first time only
npm run dev
```

Open **http://127.0.0.1:5180**. API docs are at **http://127.0.0.1:8000/docs**.

The database must exist first (role `urbanwaste`, password `urbanwaste`, databases `urbanwastesim` and
`urbanwastesim_test`, both with `CREATE EXTENSION postgis`). The README has the exact commands.

## 4. Where things are

```
backend/
  app/simulation/        ← THE MODEL (pure Python, no web or DB code)
    parameters.py          every input: default value, range, unit, data source
    engine.py              the mass-balance simulation
    scenarios.py           S0–S4 definitions + ranking/scoring
    optimise.py            NSGA-II optimiser (pymoo)
    uncertainty.py         Monte Carlo ranges + which inputs matter most
  app/api/               REST endpoints (FastAPI)
  app/services/          loads study areas into PostGIS, builds the 100 m map grid
  scripts/fetch_osm.py   downloads OSM boundary + buildings for any area
  tests/                 41 automated tests
frontend/src/
  components/            MapView, LeftPanel (results), RightPanel (controls), Charts, OptimisePanel
  hooks/useSimulator.ts  all app state + calls to the backend
data/study_areas/indiranagar/
  area.json              area settings + SOURCES for each number   ← edit this to add real data
  boundary.geojson, buildings.geojson
docs/                    MODEL.md (equations), DATA_SOURCES.md (provenance)
```

## 5. Common changes and where to make them

| I want to… | Edit |
|---|---|
| Change a default value (e.g. population) for Indiranagar | `data/study_areas/indiranagar/area.json` → `parameter_overrides`, with `value`, `status` and `source`. Restart the backend. |
| Add a new input parameter | `backend/app/simulation/parameters.py`, then use it in `engine.py` |
| Change how waste flows or the cost/emission formulas | `backend/app/simulation/engine.py`, and update `docs/MODEL.md` too |
| Change what S1–S4 do | `BUILTIN_SCENARIOS` in `backend/app/simulation/scenarios.py` |
| Change which sliders appear in the UI | `SIMPLE_PARAMS` in `frontend/src/hooks/useSimulator.ts` |
| Change the map look or layers | `frontend/src/components/MapView.tsx` |
| Change the charts | `frontend/src/components/Charts.tsx` |
| Add another Bengaluru area | Find its OSM relation id → `python scripts/fetch_osm.py --relation <id> --slug <name>` → copy `area.json` from Indiranagar and edit → restart |

After any backend change, run the tests: `cd backend && .venv/bin/python -m pytest -q`

## 6. The one important rule: data honesty

Every number in the model is labelled as one of:

- **verified** (official/measured data for the area)
- **literature** (from a paper/report)
- **assumption** (our guess, a placeholder)
- **synthetic** (demo data)

**Never present a guess as real Bengaluru data.** When you add a real number, put its source in `area.json` and
`docs/DATA_SOURCES.md`. The app shows these labels (click the 📖 book icon).

## 7. Current status and what's left

**Done:** map, simulation, 5 scenarios, charts, optimiser (NSGA-II), CSV export, landfill methane by the IPCC
first-order-decay model, Monte Carlo uncertainty (the **Ranges** tab), 41 tests.

**Population:** 19,324 from the GBA ward delimitation (Dec 2025), which uses the 2011 Census count, so it is not
projected to today. **Still placeholders:** the existing plant capacities, the cost figures and the non-landfill
emission factors.

**Next steps:**
1. Find the real capacities of the composting, recycling (DWCC) and processing facilities serving Indiranagar.
2. Stage 4: forecasting, only if reliable historical tonnage data is found.
3. PDF report export.

## 8. Making changes (Git)

**Option A: you were added as a collaborator.**
```bash
git clone https://github.com/Anushruth-byte/urbanwastesim.git
git checkout -b my-change        # work on a branch, not main
# ...edit, then run the tests...
git add -A && git commit -m "what you changed"
git push -u origin my-change     # then open a Pull Request on GitHub
```

**Option B: not a collaborator.** Click **Fork** on GitHub, clone your fork, make the change, push, then open a
Pull Request back to this repo.

Small, focused pull requests are easiest to review. Questions → ask Anushruth.
