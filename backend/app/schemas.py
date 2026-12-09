from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, Field

from .simulation.parameters import SPEC_BY_KEY


def _check_keys(d: dict[str, float]) -> dict[str, float]:
    unknown = [k for k in d if k not in SPEC_BY_KEY]
    if unknown:
        raise ValueError(f"Unknown parameter(s): {', '.join(unknown)}")
    return d


ParamDict = Annotated[dict[str, float], AfterValidator(_check_keys)]


class Weights(BaseModel):
    cost: float = Field(1.0, ge=0, le=10)
    landfill: float = Field(1.0, ge=0, le=10)
    emissions: float = Field(1.0, ge=0, le=10)


class ScenarioIn(BaseModel):
    code: str = Field(min_length=1, max_length=16)
    name: str = Field(min_length=1, max_length=200)
    description: str = ""
    overrides: ParamDict = {}


class ScenarioUpdate(BaseModel):
    name: str | None = Field(None, max_length=200)
    description: str | None = None
    overrides: ParamDict


class SimulateRequest(BaseModel):
    area: str
    params: ParamDict = {}
    scenarios: list[ScenarioIn] | None = None
    weights: Weights = Weights()
    persist: bool = True


class AreaImport(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    slug: str | None = Field(None, max_length=64)
    description: str = ""
    geojson: dict[str, Any]
    boundary_status: Literal["verified", "assumption", "synthetic"] = "assumption"
    boundary_source: str = Field("User-imported GeoJSON", max_length=500)


class FacilityIn(BaseModel):
    kind: Literal["collection_point", "recycling", "composting", "processing", "landfill", "transfer"]
    name: str = Field("", max_length=200)
    lon: float = Field(ge=76.5, le=78.5)
    lat: float = Field(ge=12.0, le=14.0)
    capacity_tpd: float | None = Field(None, ge=0, le=5000)
    data_status: Literal["hypothetical", "verified"] = "hypothetical"
    source: str = Field("User-entered hypothetical facility", max_length=500)


class OptimiseRequest(BaseModel):
    area: str
    params: ParamDict = {}
    pop_size: int = Field(80, ge=8, le=400)
    n_gen: int = Field(80, ge=5, le=500)
    seed: int = Field(1, ge=0, le=2**31 - 1)
    landfill_within_allocation: bool = False
    budget_increase_pct: float | None = Field(None, ge=-50, le=500)
    persist: bool = True


class UncertaintyRequest(BaseModel):
    area: str
    params: ParamDict = {}
    scenarios: list[ScenarioIn] | None = None
    weights: Weights = Weights()
    n: int = Field(500, ge=50, le=3000)
    seed: int = Field(1, ge=0, le=2**31 - 1)
