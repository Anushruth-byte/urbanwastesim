import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import type {
  AreaDetail, AreaSummary, FacilityFC, FacilityKind, GridFC, LayerState, MapMetric, OptimiseResponse, ScenarioDef, SimResponse,
  ViewMode, Weights,
} from '../lib/types'

export type RunStatus = 'idle' | 'running' | 'done' | 'stale' | 'error'

export interface AreaState {
  detail: AreaDetail
  grid: GridFC
  facilities: FacilityFC
  scenarios: ScenarioDef[]
  params: Record<string, number>
  result?: SimResponse
  status: RunStatus
  error?: string
}

export const MAX_AREAS = 2

/** Parameters editable in the UI. All others keep their area defaults (see the sources modal). */
export const SIMPLE_PARAMS = [
  'population', 'per_capita_kg', 'collection_efficiency', 'segregation_efficiency',
  'composting_capacity_tpd', 'recycling_capacity_tpd',
]

/** Facts about the area (not strategy choices): always edit the baseline, never a scenario override. */
export const BASE_ONLY_PARAMS = new Set(['population', 'per_capita_kg', 'population_growth', 'per_capita_growth', 'horizon_years'])

const DEFAULT_LAYERS: LayerState = {
  roads: true, roadNames: true, buildings: true, boundary: true, heatmap: false, collectionPoints: true,
  routes: false, recycling: true, composting: true, processing: true, landfill: true, hotspots: true,
  comparison: true, scenarioOverlay: true,
}

export function useSimulator() {
  const [areaList, setAreaList] = useState<AreaSummary[]>([])
  const [areas, setAreas] = useState<Record<string, AreaState>>({})
  const [selected, setSelected] = useState<string[]>([])
  const [focus, setFocus] = useState<string | null>(null)
  const [scenarioCode, setScenarioCode] = useState('S4')
  const [weights, setWeights] = useState<Weights>({ cost: 1, landfill: 1, emissions: 1 })
  const [view, setView] = useState<ViewMode>('after')
  const [metric, setMetric] = useState<MapMetric>('landfill')
  const [layers, setLayers] = useState<LayerState>(DEFAULT_LAYERS)
  const [placing, setPlacing] = useState<FacilityKind | null>(null)
  const [bootError, setBootError] = useState<string | null>(null)
  const [optim, setOptim] = useState<{ result?: OptimiseResponse; running: boolean; error?: string; selected: number | null }>({ running: false, selected: null })
  const areasRef = useRef(areas)
  areasRef.current = areas

  const patchArea = useCallback((slug: string, patch: Partial<AreaState>) => {
    setAreas(a => (a[slug] ? { ...a, [slug]: { ...a[slug], ...patch } } : a))
  }, [])

  const runArea = useCallback(async (slug: string, w: Weights, st?: AreaState) => {
    const s = st ?? areasRef.current[slug]
    if (!s) return
    patchArea(slug, { status: 'running', error: undefined })
    try {
      const result = await api.simulate({ area: slug, params: s.params, scenarios: s.scenarios, weights: w })
      patchArea(slug, { result, status: 'done' })
    } catch (e) {
      patchArea(slug, { status: 'error', error: (e as Error).message })
    }
  }, [patchArea])

  const loadArea = useCallback(async (slug: string) => {
    const [detail, grid, facilities, scenarios] = await Promise.all([
      api.area(slug), api.grid(slug), api.facilities(slug), api.scenarios(slug),
    ])
    const params = Object.fromEntries(detail.parameters.map(p => [p.key, p.default]))
    const st: AreaState = { detail, grid, facilities, scenarios, params, status: 'idle' }
    setAreas(a => ({ ...a, [slug]: st }))
    return st
  }, [])

  // boot
  useEffect(() => {
    api.areas()
      .then(async list => {
        setAreaList(list)
        if (!list.length) return
        const first = list[0].slug
        setSelected([first])
        setFocus(first)
        const st = await loadArea(first)
        await runArea(first, weights, st)
      })
      .catch(e => setBootError(`Cannot reach the UrbanWasteSim API: ${(e as Error).message}`))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggleArea = useCallback(async (slug: string) => {
    if (selected.includes(slug)) {
      if (selected.length === 1) return
      const next = selected.filter(s => s !== slug)
      setSelected(next)
      if (focus === slug) setFocus(next[0])
      return
    }
    if (selected.length >= MAX_AREAS) return
    setSelected([...selected, slug])
    setFocus(slug)
    const st = areasRef.current[slug] ?? (await loadArea(slug))
    if (!st.result) await runArea(slug, weights, st)
  }, [selected, focus, loadArea, runArea, weights])

  const markStale = (slug: string) =>
    setAreas(a => (a[slug] && a[slug].status === 'done' ? { ...a, [slug]: { ...a[slug], status: 'stale' } } : a))

  /** Edit a parameter. On S0 it edits the base; on another scenario it sets that scenario's override. */
  const setParam = useCallback((key: string, value: number) => {
    if (!focus) return
    setAreas(a => {
      const s = a[focus]
      if (!s) return a
      if (scenarioCode === 'S0' || BASE_ONLY_PARAMS.has(key)) return { ...a, [focus]: { ...s, params: { ...s.params, [key]: value }, status: s.result ? 'stale' : s.status } }
      const scenarios = s.scenarios.map(sc => (sc.code === scenarioCode ? { ...sc, overrides: { ...sc.overrides, [key]: value } } : sc))
      return { ...a, [focus]: { ...s, scenarios, status: s.result ? 'stale' : s.status } }
    })
  }, [focus, scenarioCode])

  const clearOverride = useCallback((key: string) => {
    if (!focus || scenarioCode === 'S0') return
    setAreas(a => {
      const s = a[focus]
      const scenarios = s.scenarios.map(sc => {
        if (sc.code !== scenarioCode) return sc
        const { [key]: _drop, ...rest } = sc.overrides
        void _drop
        return { ...sc, overrides: rest }
      })
      return { ...a, [focus]: { ...s, scenarios, status: s.result ? 'stale' : s.status } }
    })
  }, [focus, scenarioCode])

  const resetBase = useCallback(() => {
    if (!focus) return
    const s = areasRef.current[focus]
    patchArea(focus, { params: Object.fromEntries(s.detail.parameters.map(p => [p.key, p.default])), status: 'stale' })
  }, [focus, patchArea])

  const resetScenarios = useCallback(async () => {
    if (!focus) return
    const scenarios = await api.resetScenarios(focus)
    patchArea(focus, { scenarios, status: 'stale' })
  }, [focus, patchArea])

  const run = useCallback(async () => {
    // persist scenario definitions, then run every selected area
    await Promise.all(selected.flatMap(slug => {
      const s = areasRef.current[slug]
      return s ? s.scenarios.filter(sc => sc.code !== 'S0').map(sc => api.saveScenario(slug, sc).catch(() => null)) : []
    }))
    await Promise.all(selected.map(slug => runArea(slug, weights)))
  }, [selected, runArea, weights])

  const updateWeights = useCallback((w: Weights) => {
    setWeights(w)
    selected.forEach(markStale)
  }, [selected])

  const refreshFacilities = useCallback(async (slug: string) => {
    patchArea(slug, { facilities: await api.facilities(slug) })
  }, [patchArea])

  const placeFacility = useCallback(async (lon: number, lat: number) => {
    if (!focus || !placing) return
    try {
      await api.addFacility(focus, { kind: placing, lon, lat })
      await refreshFacilities(focus)
    } finally {
      setPlacing(null)
    }
  }, [focus, placing, refreshFacilities])

  const removeFacility = useCallback(async (id: number) => {
    if (!focus) return
    await api.deleteFacility(id)
    await refreshFacilities(focus)
  }, [focus, refreshFacilities])

  const importArea = useCallback(async (name: string, geojson: unknown) => {
    const a = await api.importArea({ name, geojson, boundary_source: 'User-imported GeoJSON file' })
    setAreaList(await api.areas())
    return a
  }, [])

  const runOptimise = useCallback(async (opts: { landfill_within_allocation: boolean; budget_increase_pct: number | null }) => {
    if (!focus) return
    const s = areasRef.current[focus]
    setOptim(o => ({ ...o, running: true, error: undefined }))
    try {
      const result = await api.optimise({ area: focus, params: s.params, ...opts })
      setOptim({ result, running: false, selected: result.picks?.balanced ?? null })
    } catch (e) {
      setOptim(o => ({ ...o, running: false, error: (e as Error).message }))
    }
  }, [focus])

  const selectSolution = useCallback((id: number | null) => setOptim(o => ({ ...o, selected: id })), [])

  /** Save a Pareto solution as custom scenario S5 ("Optimised") and re-run the comparison. */
  const useSolutionAsScenario = useCallback(async (id: number) => {
    if (!focus) return
    const sol = optim.result?.solutions?.find(x => x.id === id)
    if (!sol) return
    const sc: ScenarioDef = {
      code: 'S5', name: 'Optimised (NSGA-II)', is_builtin: false,
      description: `Pareto solution #${id} from optimisation run ${optim.result?.run_id ?? ''}`.trim(),
      overrides: sol.decision,
    }
    const s = areasRef.current[focus]
    const scenarios = [...s.scenarios.filter(x => x.code !== 'S5'), sc].sort((a, b) => a.code.localeCompare(b.code))
    await api.saveScenario(focus, sc)
    const next = { ...s, scenarios }
    setAreas(a => ({ ...a, [focus]: next }))
    setScenarioCode('S5')
    await runArea(focus, weights, next)
  }, [focus, optim.result, runArea, weights])

  return {
    optim, runOptimise, selectSolution, useSolutionAsScenario,
    areaList, areas, selected, focus, setFocus, toggleArea, scenarioCode, setScenarioCode, weights, updateWeights,
    view, setView, metric, setMetric, layers, setLayers, placing, setPlacing, placeFacility, removeFacility,
    setParam, clearOverride, resetBase, resetScenarios, run, importArea, bootError,
  }
}

export type Sim = ReturnType<typeof useSimulator>

/** Effective parameter value for a scenario = base + override. */
export function effectiveParams(s: AreaState, code: string): Record<string, number> {
  const sc = s.scenarios.find(x => x.code === code)
  return { ...s.params, ...(sc?.overrides ?? {}) }
}
