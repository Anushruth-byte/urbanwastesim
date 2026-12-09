"""Simulation parameter catalogue.

Every parameter carries provenance so the UI, reports and paper can state exactly
where each number came from. Provenance status is one of:

    verified    - from an official / measured dataset for the study area
    literature  - taken or derived from published literature/guidelines
    assumption  - a user/modeller assumption (placeholder until replaced)
    synthetic   - synthetic demonstration data

Default values here are generic starting points, NOT Bengaluru statistics.
Study-area config files (data/study_areas/<slug>/area.json) may override the
value and provenance of any parameter.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Literal

Status = Literal["verified", "literature", "assumption", "synthetic"]


@dataclass(frozen=True)
class ParamSpec:
    key: str
    label: str
    group: str
    unit: str
    min: float
    max: float
    step: float
    default: float
    status: Status
    source: str
    integer: bool = False

    def as_dict(self) -> dict:
        return asdict(self)


_A = "Modeller assumption - replace with locally verified value"

PARAM_SPECS: list[ParamSpec] = [
    # --- horizon & population ---------------------------------------------
    ParamSpec("horizon_years", "Time horizon", "Horizon", "years", 1, 30, 1, 10, "assumption", _A, integer=True),
    ParamSpec("population", "Base population", "Population", "persons", 1000, 500000, 500, 50000, "assumption",
              "PLACEHOLDER - no verified population for this boundary yet; replace with Census/GBA ward figure"),
    ParamSpec("population_growth", "Population growth", "Population", "%/yr", -5, 10, 0.1, 2.0, "assumption", _A),
    # --- generation & composition -----------------------------------------
    ParamSpec("per_capita_kg", "Per-capita generation", "Generation", "kg/person/day", 0.1, 2.0, 0.01, 0.5, "literature",
              "Typical range for Indian metro cities (approx. 0.3-0.6 kg/cap/day) per CPHEEO SWM Manual 2016 - verify for Bengaluru"),
    ParamSpec("per_capita_growth", "Per-capita growth", "Generation", "%/yr", -5, 10, 0.1, 1.0, "assumption", _A),
    ParamSpec("organic_fraction", "Organic (wet) fraction", "Composition", "%", 0, 100, 1, 60, "literature",
              "Typical Indian urban MSW composition (wet/biodegradable ~50-60%) - verify with Bengaluru characterisation study"),
    ParamSpec("recyclable_fraction", "Recyclable (dry) fraction", "Composition", "%", 0, 100, 1, 20, "literature",
              "Typical Indian urban MSW composition (dry recyclables ~15-25%) - verify locally"),
    # --- collection & segregation -----------------------------------------
    ParamSpec("collection_efficiency", "Collection efficiency", "Collection", "%", 0, 100, 1, 85, "assumption", _A),
    ParamSpec("segregation_efficiency", "Segregation efficiency", "Collection", "%", 0, 100, 1, 35, "assumption",
              "Share of each segregable stream that arrives source-segregated. " + _A),
    # --- facility capacities ----------------------------------------------
    ParamSpec("composting_capacity_tpd", "Composting capacity", "Capacity", "t/day", 0, 200, 0.5, 5, "assumption", _A),
    ParamSpec("recycling_capacity_tpd", "Recycling (DWCC) capacity", "Capacity", "t/day", 0, 200, 0.5, 2, "assumption", _A),
    ParamSpec("processing_capacity_tpd", "Mixed-waste processing capacity", "Capacity", "t/day", 0, 200, 0.5, 8, "assumption",
              "Mechanical/biological treatment of unsegregated waste. " + _A),
    ParamSpec("facility_availability", "Facility availability", "Capacity", "%", 0, 100, 1, 90, "assumption",
              "Fraction of nameplate capacity actually usable (downtime). " + _A),
    ParamSpec("landfill_capacity_t", "Landfill allocation (remaining)", "Capacity", "tonnes", 0, 1000000, 1000, 40000,
              "assumption", "Share of city landfill capacity attributed to this area. " + _A),
    # --- process performance ------------------------------------------------
    ParamSpec("compost_reject_rate", "Composting rejects", "Process", "%", 0, 100, 1, 15, "assumption", _A),
    ParamSpec("recycling_reject_rate", "Recycling rejects", "Process", "%", 0, 100, 1, 10, "assumption", _A),
    ParamSpec("processing_recovery_rate", "Mixed-waste recovery", "Process", "%", 0, 100, 1, 40, "assumption",
              "Fraction of processed mixed waste diverted from landfill (RDF/recovered). " + _A),
    # --- costs (INR per tonne) ----------------------------------------------
    ParamSpec("cost_collection", "Collection & transport", "Cost", "INR/t", 0, 10000, 50, 1500, "assumption", _A),
    ParamSpec("cost_composting", "Composting O&M", "Cost", "INR/t", 0, 10000, 50, 1000, "assumption", _A),
    ParamSpec("cost_recycling", "Recycling O&M", "Cost", "INR/t", 0, 10000, 50, 800, "assumption", _A),
    ParamSpec("cost_processing", "Mixed processing O&M", "Cost", "INR/t", 0, 10000, 50, 1500, "assumption", _A),
    ParamSpec("cost_landfill", "Landfill tipping", "Cost", "INR/t", 0, 10000, 50, 900, "assumption", _A),
    ParamSpec("cost_segregation", "Source-segregation programme", "Cost", "INR/t", 0, 5000, 50, 300, "assumption",
              "Incremental cost per tonne arriving source-segregated (awareness, separate bins/trips). " + _A),
    ParamSpec("fixed_composting", "Composting fixed cost", "Cost", "INR/(t/d)/yr", 0, 5000000, 10000, 350000, "assumption",
              "Annualised capital + fixed O&M per t/day of nameplate capacity, paid whether used or not. " + _A),
    ParamSpec("fixed_recycling", "Recycling (DWCC) fixed cost", "Cost", "INR/(t/d)/yr", 0, 5000000, 10000, 200000, "assumption",
              "Annualised capital + fixed O&M per t/day of nameplate capacity. " + _A),
    ParamSpec("fixed_processing", "Mixed processing fixed cost", "Cost", "INR/(t/d)/yr", 0, 5000000, 10000, 500000, "assumption",
              "Annualised capital + fixed O&M per t/day of nameplate capacity. " + _A),
    ParamSpec("revenue_recyclables", "Recyclables revenue", "Cost", "INR/t", 0, 20000, 50, 2000, "assumption", _A),
    ParamSpec("revenue_compost", "Compost revenue", "Cost", "INR/t", 0, 10000, 50, 300, "assumption", _A),
    # --- emission factors (t CO2e per tonne of waste handled) --------------
    # Landfill methane is computed with the IPCC 2006 Vol.5 Ch.3 first-order-decay (FOD) model from
    # the degradable carbon actually landfilled (organic vs dry stream), not a flat per-tonne factor.
    ParamSpec("doc_organic", "DOC of organic waste", "Landfill gas", "%", 0, 60, 1, 15, "literature",
              "IPCC 2006 Vol.5 Ch.2 Table 2.4 default DOC for food waste: 15% (wet weight)"),
    ParamSpec("doc_recyclable", "DOC of dry/recyclable waste", "Landfill gas", "%", 0, 60, 1, 30, "assumption",
              "Derived: IPCC paper DOC 40% x ~85% paper share of the dry stream (Ramachandra et al. 2017, "
              "secondary summary; plastics/metal/glass DOC 0). Verify against the paper's composition table."),
    ParamSpec("doc_f", "Fraction of DOC that decomposes (DOCf)", "Landfill gas", "%", 0, 100, 1, 50, "literature",
              "IPCC 2006 Vol.5 Ch.3 default DOCf = 0.5"),
    ParamSpec("mcf", "Methane correction factor (MCF)", "Landfill gas", "%", 0, 100, 1, 60, "literature",
              "IPCC 2006 Vol.5 Ch.3 Table 3.1 default for uncategorised SWDS = 0.6 (managed anaerobic 1.0, "
              "unmanaged deep 0.8, unmanaged shallow 0.4). Category of the receiving Bengaluru site not verified."),
    ParamSpec("methane_fraction", "CH4 fraction of landfill gas (F)", "Landfill gas", "%", 0, 100, 1, 50, "literature",
              "IPCC 2006 Vol.5 Ch.3 default F = 0.5"),
    ParamSpec("oxidation_factor", "Cover-soil oxidation (OX)", "Landfill gas", "%", 0, 100, 1, 0, "literature",
              "IPCC 2006 Vol.5 Ch.3 Table 3.2: 0 default; 0.1 for managed sites covered with oxidising material"),
    ParamSpec("k_organic", "Decay rate, organic", "Landfill gas", "1/yr", 0.01, 1.0, 0.005, 0.40, "literature",
              "IPCC 2006 Vol.5 Ch.3 Table 3.3, tropical wet (MAT>20 C, MAP>=1000 mm; Bengaluru IMD 1991-2020 "
              "normal ~1077 mm), rapidly degrading waste: k = 0.40"),
    ParamSpec("k_recyclable", "Decay rate, dry (paper)", "Landfill gas", "1/yr", 0.01, 1.0, 0.005, 0.07, "literature",
              "IPCC 2006 Vol.5 Ch.3 Table 3.3, tropical wet, slowly degrading paper/textiles: k = 0.07"),
    ParamSpec("ef_composting", "Composting", "Emissions", "tCO2e/t", 0, 1, 0.01, 0.19, "literature",
              "IPCC 2006 Vol.5 Ch.4 Table 4.1 defaults (4 g CH4 + 0.3 g N2O per kg wet waste) x AR5 GWP100 (28, 265)"),
    ParamSpec("ef_recycling", "Recycling (net credit)", "Emissions", "tCO2e/t", -3, 1, 0.01, -0.5, "assumption",
              "Avoided virgin-material emissions credit. " + _A),
    ParamSpec("ef_processing", "Mixed processing", "Emissions", "tCO2e/t", -1, 2, 0.01, 0.1, "assumption", _A),
    ParamSpec("ef_uncollected", "Uncollected (dumping/burning)", "Emissions", "tCO2e/t", 0, 3, 0.01, 0.4, "assumption", _A),
    ParamSpec("ef_collection", "Collection transport", "Emissions", "tCO2e/t", 0, 0.5, 0.001, 0.01, "assumption", _A),
]

SPEC_BY_KEY: dict[str, ParamSpec] = {s.key: s for s in PARAM_SPECS}

# Parameters expressed in % in the UI/API; converted to fractions inside the engine.
PERCENT_KEYS = {s.key for s in PARAM_SPECS if s.unit.startswith("%")}


def default_values() -> dict[str, float]:
    return {s.key: s.default for s in PARAM_SPECS}
