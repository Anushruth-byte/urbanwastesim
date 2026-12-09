import type { Feature, FeatureCollection, MultiPolygon, Point } from 'geojson'

export type DataStatus = 'verified' | 'literature' | 'assumption' | 'synthetic'

export interface ParamSpec {
  key: string
  label: string
  group: string
  unit: string
  min: number
  max: number
  step: number
  default: number
  status: DataStatus
  source: string
  integer: boolean
}

export interface Provenance {
  status?: string
  source?: string
  licence?: string
  retrieved?: string
  note?: string
  method?: string
}

export interface AreaSummary {
  slug: string
  name: string
  city: string
  description: string
  area_km2: number
  centroid: [number, number]
  bbox: [number, number, number, number]
  building_count: number
  provenance: Record<string, Provenance>
}

export interface AreaDetail extends AreaSummary {
  boundary: Feature<MultiPolygon>
  parameters: ParamSpec[]
}

export interface GridProps {
  cell_id: number
  share: number
  floor_area_m2: number
  building_count: number
  cx: number
  cy: number
}
export type GridFC = FeatureCollection<MultiPolygon, GridProps>

export interface FacilityProps {
  id: number
  kind: FacilityKind
  name: string
  data_status: 'verified' | 'osm_unverified' | 'hypothetical'
  capacity_tpd: number | null
  source: string
}
export type FacilityKind = 'collection_point' | 'recycling' | 'composting' | 'processing' | 'landfill' | 'transfer'
export type FacilityFC = FeatureCollection<Point, FacilityProps>

export interface ScenarioDef {
  code: string
  name: string
  description: string
  overrides: Record<string, number>
  is_builtin?: boolean
}

export type Flows = Record<
  | 'generated' | 'collected' | 'uncollected' | 'segregated_organic' | 'segregated_recyclable' | 'mixed_initial'
  | 'compost_input' | 'recycling_input' | 'organic_overflow' | 'recyclable_overflow' | 'mixed_total'
  | 'processing_input' | 'mixed_unprocessed' | 'composted' | 'recycled' | 'recovered' | 'compost_rejects'
  | 'recycling_rejects' | 'processing_rejects' | 'landfill' | 'cost' | 'cost_fixed' | 'revenue' | 'net_cost' | 'emissions',
  number
>

export interface YearResult {
  year: number
  population: number
  per_capita_kg: number
  flows: Flows
  landfill_cumulative: number
  landfill_exceeded: boolean
  capacity_utilisation: { composting: number; recycling: number; processing: number }
}

export interface Kpis {
  total_generated_t: number
  total_collected_t: number
  total_uncollected_t: number
  total_processed_t: number
  total_landfill_t: number
  total_net_cost_inr: number
  total_emissions_tco2e: number
  diversion_rate: number
  landfill_share: number
  collection_rate: number
  landfill_capacity_used: number
  cost_per_tonne_inr: number
}

export interface ScenarioResult {
  code: string
  name: string
  description: string
  overrides: Record<string, number>
  params: Record<string, number>
  result: {
    years: YearResult[]
    totals: Flows
    kpis: Kpis
    landfill_exceeded_year: number | null
    first_year_daily: Flows
    warnings: string[]
  }
  improvement: { cost: number; landfill: number; emissions: number }
  score: number
  rank: number
  landfill_reduction_pct: number
}

export interface SimResponse {
  run_id: number | null
  area: string
  engine_version: string
  base_params: Record<string, number>
  scenarios: ScenarioResult[]
  ranking: string[]
  weights: Weights
}

export interface Weights {
  cost: number
  landfill: number
  emissions: number
}

export type ViewMode = 'before' | 'after' | 'change'
export type MapMetric = 'generated' | 'uncollected' | 'landfill'

export interface LayerState {
  roads: boolean
  roadNames: boolean
  buildings: boolean
  boundary: boolean
  heatmap: boolean
  collectionPoints: boolean
  routes: boolean
  recycling: boolean
  composting: boolean
  processing: boolean
  landfill: boolean
  hotspots: boolean
  comparison: boolean
  scenarioOverlay: boolean
}

export type Objectives = { cost: number; landfill: number; emissions: number }

export interface ParetoSolution {
  id: number
  decision: Record<string, number>
  objectives: Objectives
  improvement: Objectives
  diversion_rate: number
  landfill_exceeded_year: number | null
  dominates_baseline: boolean
}

export interface OptimiseResponse {
  run_id: number | null
  feasible: boolean
  message?: string
  settings: { algorithm: string; pop_size: number; n_gen: number; seed: number; evaluations: number; runtime_s: number;
    landfill_within_allocation: boolean; budget_increase_pct: number | null }
  bounds: Record<string, [number, number]>
  decision_keys: string[]
  baseline?: Objectives
  solutions?: ParetoSolution[]
  picks?: { cheapest: number; least_landfill: number; least_emissions: number; balanced: number }
  hypervolume_normalised?: number
  scenario_dominance?: { code: string; name: string; objectives: Objectives; dominated_by: number }[]
}

export type Pct = { p5: number; p50: number; p95: number; mean: number }
export type MetricKey = 'cost' | 'landfill' | 'emissions'

export interface UncertaintyResponse {
  area: string
  engine_version: string
  n: number
  seed: number
  method: string
  rel_width: Record<string, number>
  sampled: { key: string; label: string; unit: string; status: string; value: number; low: number; high: number }[]
  scenarios: {
    code: string
    name: string
    kpis: Record<MetricKey, Pct>
    improvement: Record<MetricKey, Pct>
    prob_better: Record<MetricKey, number>
    score: Pct
    prob_rank_first: number
  }[]
  drivers: Record<MetricKey, { key: string; label: string; status: string; rho: number }[]>
}
