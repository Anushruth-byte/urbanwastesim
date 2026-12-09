import type { AreaDetail, AreaSummary, FacilityFC, FacilityKind, GridFC, OptimiseResponse, ScenarioDef, SimResponse, UncertaintyResponse, Weights } from './types'

const BASE = import.meta.env.VITE_API_BASE ?? ''

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`
    try {
      const j = await r.json()
      msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail ?? j)
    } catch {
      /* non-JSON error */
    }
    throw new Error(msg)
  }
  return r.status === 204 ? (undefined as T) : r.json()
}

export const api = {
  health: () => req<{ status: string; postgis: string; engine_version: string }>('/api/health'),
  areas: () => req<AreaSummary[]>('/api/areas'),
  area: (slug: string) => req<AreaDetail>(`/api/areas/${slug}`),
  grid: (slug: string) => req<GridFC>(`/api/areas/${slug}/grid`),
  facilities: (slug: string) => req<FacilityFC>(`/api/areas/${slug}/facilities`),
  scenarios: (slug: string) => req<ScenarioDef[]>(`/api/areas/${slug}/scenarios`),
  saveScenario: (slug: string, sc: ScenarioDef) =>
    req<ScenarioDef>(`/api/areas/${slug}/scenarios/${sc.code}`, {
      method: 'PUT',
      body: JSON.stringify({ name: sc.name, description: sc.description, overrides: sc.overrides }),
    }),
  resetScenarios: (slug: string) => req<ScenarioDef[]>(`/api/areas/${slug}/scenarios/reset`, { method: 'POST' }),
  simulate: (body: { area: string; params: Record<string, number>; scenarios: ScenarioDef[]; weights: Weights }) =>
    req<SimResponse>('/api/simulate', { method: 'POST', body: JSON.stringify(body) }),
  importArea: (body: { name: string; geojson: unknown; boundary_source?: string }) =>
    req<AreaSummary>('/api/areas/import', { method: 'POST', body: JSON.stringify(body) }),
  addFacility: (slug: string, body: { kind: FacilityKind; lon: number; lat: number; name?: string; capacity_tpd?: number | null }) =>
    req<{ id: number }>(`/api/areas/${slug}/facilities`, { method: 'POST', body: JSON.stringify(body) }),
  deleteFacility: (id: number) => req<void>(`/api/facilities/${id}`, { method: 'DELETE' }),
  optimise: (body: { area: string; params: Record<string, number>; landfill_within_allocation: boolean; budget_increase_pct: number | null; pop_size?: number; n_gen?: number; seed?: number }) =>
    req<OptimiseResponse>('/api/optimise', { method: 'POST', body: JSON.stringify(body) }),
  uncertainty: (body: { area: string; params: Record<string, number>; scenarios: ScenarioDef[]; weights: Weights; n?: number; seed?: number }) =>
    req<UncertaintyResponse>('/api/uncertainty', { method: 'POST', body: JSON.stringify(body) }),
  deleteScenario: (slug: string, code: string) => req<void>(`/api/areas/${slug}/scenarios/${code}`, { method: 'DELETE' }),
  csvUrl: (runId: number) => `${BASE}/api/runs/${runId}/export.csv`,
}
