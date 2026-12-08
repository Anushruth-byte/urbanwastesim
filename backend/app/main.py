import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from . import ENGINE_VERSION
from .api import areas, simulation
from .config import settings
from .db import SessionLocal, engine, init_db
from .services.areas import seed_from_data_dir

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    if settings.seed_on_startup:
        with SessionLocal() as s:
            seed_from_data_dir(s)
    yield


app = FastAPI(title="UrbanWasteSim API", version=ENGINE_VERSION, lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["*"], allow_headers=["*"])
app.include_router(areas.router)
app.include_router(simulation.router)


@app.get("/api/health")
def health():
    with engine.connect() as c:
        postgis = c.scalar(text("SELECT postgis_version()"))
    return {"status": "ok", "engine_version": ENGINE_VERSION, "postgis": postgis}
