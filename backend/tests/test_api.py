"""API tests against a real PostGIS test database (UWS_TEST_DATABASE_URL)."""

import os

import pytest

TEST_DB = os.environ.get("UWS_TEST_DATABASE_URL",
                         "postgresql+psycopg://urbanwaste:urbanwaste@localhost:5432/urbanwastesim_test")
os.environ["UWS_DATABASE_URL"] = TEST_DB

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    try:
        with engine.begin() as c:
            c.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"PostGIS test database unavailable: {e}")
    Base.metadata.drop_all(engine)
    with TestClient(app) as c:
        yield c
    Base.metadata.drop_all(engine)


SQUARE = {"type": "Polygon", "coordinates": [[[77.60, 12.97], [77.61, 12.97], [77.61, 12.98], [77.60, 12.98], [77.60, 12.97]]]}


def test_health(client):
    r = client.get("/api/health").json()
    assert r["status"] == "ok" and r["postgis"]


def test_seeded_indiranagar(client):
    areas = client.get("/api/areas").json()
    ind = next(a for a in areas if a["slug"] == "indiranagar")
    assert 2.5 < ind["area_km2"] < 3.7
    assert ind["building_count"] > 1000
    d = client.get("/api/areas/indiranagar").json()
    assert d["boundary"]["geometry"]["type"] == "MultiPolygon"
    pop = next(p for p in d["parameters"] if p["key"] == "population")
    assert pop["default"] == 19324 and pop["status"] == "literature"   # GBA ward 15, 2011 Census base
    assert "GBA" in pop["source"]


def test_grid_shares_sum_to_one(client):
    g = client.get("/api/areas/indiranagar/grid").json()
    assert len(g["features"]) > 100
    assert sum(f["properties"]["share"] for f in g["features"]) == pytest.approx(1.0)


def test_simulate_persists_and_exports(client):
    r = client.post("/api/simulate", json={"area": "indiranagar", "params": {"population": 60000}}).json()
    assert len(r["scenarios"]) == 5 and r["run_id"]
    s0 = r["scenarios"][0]["result"]["first_year_daily"]
    assert s0["generated"] == pytest.approx(30.0)
    csv = client.get(f"/api/runs/{r['run_id']}/export.csv")
    assert csv.status_code == 200 and "S4" in csv.text


def test_simulate_rejects_invalid(client):
    assert client.post("/api/simulate", json={"area": "indiranagar", "params": {"collection_efficiency": 150}}).status_code == 422
    assert client.post("/api/simulate", json={"area": "indiranagar", "params": {"bogus": 1}}).status_code == 422
    assert client.post("/api/simulate", json={"area": "nowhere"}).status_code == 404


def test_scenario_update(client):
    r = client.put("/api/areas/indiranagar/scenarios/S1", json={"overrides": {"segregation_efficiency": 90}})
    assert r.status_code == 200
    sim = client.post("/api/simulate", json={"area": "indiranagar", "persist": False}).json()
    s1 = next(s for s in sim["scenarios"] if s["code"] == "S1")
    assert s1["params"]["segregation_efficiency"] == 90
    assert client.put("/api/areas/indiranagar/scenarios/S0", json={"overrides": {"population": 1}}).status_code == 422
    assert client.put("/api/areas/indiranagar/scenarios/S4", json={"overrides": {"population": 9000}}).status_code == 422
    client.post("/api/areas/indiranagar/scenarios/reset")


def test_import_area_and_hypothetical_facility(client):
    r = client.post("/api/areas/import", json={"name": "Test Square", "geojson": SQUARE})
    assert r.status_code == 201, r.text
    assert r.json()["provenance"]["spatial_allocation"]["method"] == "uniform_land_area"
    f = client.post("/api/areas/test-square/facilities",
                    json={"kind": "composting", "lon": 77.605, "lat": 12.975, "capacity_tpd": 2})
    assert f.status_code == 201
    fc = client.get("/api/areas/test-square/facilities").json()
    assert fc["features"][0]["properties"]["data_status"] == "hypothetical"
    far = client.post("/api/areas/test-square/facilities", json={"kind": "composting", "lon": 77.9, "lat": 13.2})
    assert far.status_code == 422
    assert client.post("/api/areas/import", json={"name": "Paris", "geojson": {
        "type": "Polygon", "coordinates": [[[2.3, 48.8], [2.31, 48.8], [2.31, 48.81], [2.3, 48.8]]]}}).status_code == 422
    assert client.delete("/api/areas/test-square").status_code == 204


def test_optimise_endpoint_and_custom_scenario(client):
    r = client.post("/api/optimise", json={"area": "indiranagar", "pop_size": 20, "n_gen": 10, "seed": 1})
    assert r.status_code == 200, r.text
    o = r.json()
    assert o["feasible"] and o["run_id"] and len(o["solutions"]) > 0
    best = o["solutions"][o["picks"]["balanced"]]["decision"]
    # save a Pareto solution as custom scenario S5, then simulate it
    put = client.put("/api/areas/indiranagar/scenarios/S5", json={"name": "Optimised (balanced)", "overrides": best})
    assert put.status_code == 200, put.text
    sim = client.post("/api/simulate", json={"area": "indiranagar", "persist": False}).json()
    assert "S5" in [s["code"] for s in sim["scenarios"]]
    assert client.put("/api/areas/indiranagar/scenarios/S99", json={"overrides": {}}).status_code == 404
    assert client.delete("/api/areas/indiranagar/scenarios/S5").status_code == 204
    assert client.delete("/api/areas/indiranagar/scenarios/S1").status_code == 409


def test_uncertainty_endpoint(client):
    r = client.post("/api/uncertainty", json={"area": "indiranagar", "n": 60, "seed": 3})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["n"] == 60 and j["scenarios"][0]["code"] == "S0"
    st = {s["key"]: s["status"] for s in j["sampled"]}
    assert st["organic_fraction"] == "literature"          # from area.json provenance
    r2 = client.post("/api/uncertainty", json={"area": "indiranagar", "n": 60, "params": {"organic_fraction": 70}})
    assert {s["key"]: s["status"] for s in r2.json()["sampled"]}["organic_fraction"] == "assumption"
    assert client.post("/api/uncertainty", json={"area": "indiranagar", "n": 10}).status_code == 422
