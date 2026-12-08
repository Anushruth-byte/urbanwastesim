"""PostGIS-backed tables. Geographic data and simulation data are kept in separate tables."""

from __future__ import annotations

import datetime as dt

from geoalchemy2 import Geometry
from sqlalchemy import JSON, BigInteger, Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base

JSONType = JSON().with_variant(JSONB(), "postgresql")


# ---------------------------------------------------------------- geographic layer
class StudyArea(Base):
    __tablename__ = "study_areas"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    city: Mapped[str] = mapped_column(String(100), default="Bengaluru")
    description: Mapped[str] = mapped_column(Text, default="")
    geom = mapped_column(Geometry("MULTIPOLYGON", srid=4326, spatial_index=True))
    provenance: Mapped[dict] = mapped_column(JSONType, default=dict)
    parameter_overrides: Mapped[dict] = mapped_column(JSONType, default=dict)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    scenarios: Mapped[list[Scenario]] = relationship(back_populates="area", cascade="all, delete-orphan")


class Building(Base):
    __tablename__ = "buildings"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    area_id: Mapped[int] = mapped_column(ForeignKey("study_areas.id", ondelete="CASCADE"), index=True)
    osm_id: Mapped[int | None] = mapped_column(BigInteger)
    building: Mapped[str | None] = mapped_column(String(64))
    levels: Mapped[float | None] = mapped_column(Float)
    footprint_m2: Mapped[float] = mapped_column(Float)
    geom = mapped_column(Geometry("POLYGON", srid=4326, spatial_index=True))


class GridCell(Base):
    """Analysis grid. `share` = fraction of the area's waste allocated to the cell."""
    __tablename__ = "grid_cells"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    area_id: Mapped[int] = mapped_column(ForeignKey("study_areas.id", ondelete="CASCADE"), index=True)
    floor_area_m2: Mapped[float] = mapped_column(Float)
    building_count: Mapped[int] = mapped_column(Integer)
    share: Mapped[float] = mapped_column(Float)
    geom = mapped_column(Geometry("MULTIPOLYGON", srid=4326, spatial_index=True))


class Facility(Base):
    """Waste facility. data_status: verified | osm_unverified | hypothetical."""
    __tablename__ = "facilities"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    area_id: Mapped[int | None] = mapped_column(ForeignKey("study_areas.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(40))  # collection_point|recycling|composting|processing|landfill|transfer
    name: Mapped[str] = mapped_column(String(200), default="")
    data_status: Mapped[str] = mapped_column(String(20))
    capacity_tpd: Mapped[float | None] = mapped_column(Float)
    source: Mapped[str] = mapped_column(Text, default="")
    attributes: Mapped[dict] = mapped_column(JSONType, default=dict)
    geom = mapped_column(Geometry("POINT", srid=4326, spatial_index=True))


# ---------------------------------------------------------------- simulation layer
class Scenario(Base):
    __tablename__ = "scenarios"
    __table_args__ = (UniqueConstraint("area_id", "code"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    area_id: Mapped[int] = mapped_column(ForeignKey("study_areas.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    overrides: Mapped[dict] = mapped_column(JSONType, default=dict)
    is_builtin: Mapped[bool] = mapped_column(Boolean, default=True)
    area: Mapped[StudyArea] = relationship(back_populates="scenarios")


class SimulationRun(Base):
    __tablename__ = "simulation_runs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    area_id: Mapped[int] = mapped_column(ForeignKey("study_areas.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    engine_version: Mapped[str] = mapped_column(String(20))
    inputs: Mapped[dict] = mapped_column(JSONType)
    results: Mapped[dict] = mapped_column(JSONType)


class OptimisationRun(Base):
    __tablename__ = "optimisation_runs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    area_id: Mapped[int] = mapped_column(ForeignKey("study_areas.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    engine_version: Mapped[str] = mapped_column(String(20))
    inputs: Mapped[dict] = mapped_column(JSONType)
    results: Mapped[dict] = mapped_column(JSONType)
