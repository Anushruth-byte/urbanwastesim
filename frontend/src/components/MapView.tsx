import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, GeoJSONSource, Map as MLMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre 6 resolves its worker relative to its own module URL, which Vite's pre-bundling breaks.
// Bundle the worker explicitly so it works in both dev and production builds.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { FeatureCollection } from 'geojson'
import type { Sim } from '../hooks/useSimulator'
import type { FacilityProps, MapMetric } from '../lib/types'
import { STATUS_STYLE } from '../lib/format'

maplibregl.setWorkerUrl(workerUrl)

const STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
const BENGALURU: [number, number] = [77.5946, 12.9716]
const FONT = ['Montserrat Medium', 'Open Sans Regular', 'Noto Sans Regular']

export const FACILITY_COLORS: Record<string, string> = {
  collection_point: '#60a5fa',
  transfer: '#60a5fa',
  recycling: '#3987e5',
  composting: '#199e70',
  processing: '#c98500',
  landfill: '#d95926',
}

const METRIC_LABEL: Record<MapMetric, string> = {
  generated: 'Waste generated',
  uncollected: 'Uncollected waste',
  landfill: 'Landfill-bound waste (by origin)',
}

// Sequential (one hue: orange, dim -> bright on dark) and diverging (green = decrease, red = increase).
const SEQ = ['interpolate', ['linear'], ['get', 'n'], 0, '#2b1a10', 0.2, '#6b2e10', 0.45, '#b6440f', 0.7, '#f07a2c', 1, '#ffc58f']
const DIV = ['interpolate', ['linear'], ['get', 'n'], -1, '#0ca30c', -0.35, '#1f6f2a', 0, '#383835', 0.35, '#8f3434', 1, '#e66767']

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function MapView({ sim }: { sim: Sim }) {
  const el = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MLMap | null>(null)
  const [ready, setReady] = useState(false)
  const simRef = useRef(sim)
  simRef.current = sim
  const fittedRef = useRef<string | null>(null)

  const { areas, selected, focus, scenarioCode, view, metric, placing } = sim
  // Simple mode: base map always on, no facility points or scenario tint.
  const layers = useMemo(() => (sim.mode === 'simple'
    ? { ...sim.layers, roads: true, roadNames: true, buildings: true, scenarioOverlay: false,
        collectionPoints: false, recycling: false, composting: false, processing: false, landfill: false }
    : sim.layers), [sim.mode, sim.layers])

  // ---------- derived per-area grid values (kg/day per cell, year 1)
  const gridData = useMemo(() => {
    type CellOut = { type: 'Feature'; id?: number | string; geometry: unknown; properties: Record<string, unknown> & { v: number } }
    const tmp: Record<string, { f: CellOut[]; h: FeatureCollection }> = {}
    const levels: number[] = []
    const changes: number[] = []
    for (const slug of selected) {
      const s = areas[slug]
      if (!s) continue
      const sc = s.result?.scenarios
      const base = sc?.find(x => x.code === 'S0')?.result.first_year_daily
      const aft = sc?.find(x => x.code === scenarioCode)?.result.first_year_daily
      // hotspots: top 10% of cells by uncollected waste in the displayed scenario
      const shown = view === 'before' ? base : aft
      const uncoll = s.grid.features.map(f => f.properties.share * (shown?.uncollected ?? 0))
      const sorted = [...uncoll].sort((a, b) => b - a)
      const hotThreshold = sorted[Math.max(0, Math.ceil(sorted.length * 0.1) - 1)] ?? Infinity
      const maxShare = Math.max(...s.grid.features.map(f => f.properties.share), 1e-12)
      const f: CellOut[] = s.grid.features.map((g, i) => {
        const share = g.properties.share
        const before = base ? share * base[metric] * 1000 : 0
        const after = aft ? share * aft[metric] * 1000 : 0
        const change = after - before
        if (share > 0) { levels.push(before, after); changes.push(Math.abs(change)) }
        const v = view === 'before' ? before : view === 'after' ? after : change
        return { ...g, type: 'Feature', properties: { ...g.properties, slug, before, after, change, v, hot: uncoll[i] > 0 && uncoll[i] >= hotThreshold } }
      })
      const h: FeatureCollection = {
        type: 'FeatureCollection',
        features: s.grid.features.map(g => ({
          type: 'Feature', properties: { w: g.properties.share / maxShare },
          geometry: { type: 'Point', coordinates: [g.properties.cx, g.properties.cy] },
        })),
      }
      tmp[slug] = { f, h }
    }
    // Colour scale capped at the 95th percentile so a few very large buildings don't wash out the map.
    const p95 = (xs: number[]) => {
      if (!xs.length) return 0
      const a = [...xs].sort((x, y) => x - y)
      return a[Math.min(a.length - 1, Math.floor(a.length * 0.95))]
    }
    const cap = p95(levels)
    const capAbs = p95(changes)
    const out: Record<string, { grid: FeatureCollection; heat: FeatureCollection; cap: number; capAbs: number }> = {}
    for (const [slug, { f, h }] of Object.entries(tmp)) {
      f.forEach(x => {
        const d = view === 'change' ? capAbs : cap
        x.properties.n = d > 1e-9 ? Math.max(-1, Math.min(1, x.properties.v / d)) : 0
      })
      out[slug] = { grid: { type: 'FeatureCollection', features: f } as FeatureCollection, heat: h, cap, capAbs }
    }
    return out
  }, [areas, selected, scenarioCode, view, metric])

  // ---------- init map
  useEffect(() => {
    if (!el.current) return
    const map = new maplibregl.Map({
      container: el.current, style: STYLE, center: BENGALURU, zoom: 11, attributionControl: false, maxPitch: 60,
    })
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right')
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right')
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right')
    map.on('load', () => setReady(true))
    mapRef.current = map

    const popup = new maplibregl.Popup({ closeButton: true, maxWidth: '300px', className: 'uws-popup' })

    map.on('click', e => {
      const s = simRef.current
      if (s.placing) {
        s.placeFacility(e.lngLat.lng, e.lngLat.lat)
        return
      }
      const fac = map.queryRenderedFeatures(e.point, { layers: map.getStyle().layers.filter(l => l.id.startsWith('uws-fac:')).map(l => l.id) })
      if (fac.length) {
        const p = fac[0].properties as unknown as FacilityProps
        const st = STATUS_STYLE[p.data_status]
        const html = `<div class="uws-pop"><div class="t">${escapeHtml(p.name || p.kind)}</div>
          <div class="r"><span>Type</span><b>${escapeHtml(p.kind.replace('_', ' '))}</b></div>
          <div class="r"><span>Data status</span><b>${st?.label ?? p.data_status}</b></div>
          ${p.capacity_tpd != null && String(p.capacity_tpd) !== 'null' ? `<div class="r"><span>Capacity</span><b>${p.capacity_tpd} t/day</b></div>` : ''}
          <div class="src">${escapeHtml(p.source)}</div>
          ${p.data_status === 'hypothetical' ? `<button data-del="${p.id}" class="del">Remove hypothetical facility</button>` : ''}</div>`
        popup.setLngLat(e.lngLat).setHTML(html).addTo(map)
        popup.getElement()?.querySelector('[data-del]')?.addEventListener('click', () => {
          s.removeFacility(Number(p.id))
          popup.remove()
        })
        return
      }
      const cells = map.queryRenderedFeatures(e.point, { layers: map.getStyle().layers.filter(l => l.id.startsWith('uws-grid-fill:')).map(l => l.id) })
      if (cells.length) {
        const p = cells[0].properties as Record<string, number | string | boolean>
        const kg = (v: number) => `${Number(v).toFixed(1)} kg/day`
        const ch = Number(p.change)
        const html = `<div class="uws-pop"><div class="t">Grid cell #${p.cell_id}</div>
          <div class="sub">${METRIC_LABEL[s.metric]} · year 1</div>
          <div class="r"><span>Before (S0)</span><b>${kg(Number(p.before))}</b></div>
          <div class="r"><span>After (${s.scenarioCode})</span><b>${kg(Number(p.after))}</b></div>
          <div class="r"><span>Change</span><b class="${ch < -0.05 ? 'good' : ch > 0.05 ? 'bad' : ''}">${ch > 0 ? '+' : ''}${kg(ch)}</b></div>
          <div class="r"><span>Share of area waste</span><b>${(Number(p.share) * 100).toFixed(2)}%</b></div>
          <div class="r"><span>OSM buildings</span><b>${p.building_count} · ${Math.round(Number(p.floor_area_m2)).toLocaleString()} m² floor</b></div>
          <div class="src">Spatial allocation by OSM building floor area (model assumption).</div></div>`
        popup.setLngLat(e.lngLat).setHTML(html).addTo(map)
      }
    })
    const hoverLayers = () => map.getStyle()?.layers.filter(l => l.id.startsWith('uws-grid-fill-') || l.id.startsWith('uws-fac:')).map(l => l.id) ?? []
    map.on('mousemove', e => {
      if (simRef.current.placing) return
      const ids = hoverLayers()
      const hit = ids.length ? map.queryRenderedFeatures(e.point, { layers: ids }).length > 0 : false
      map.getCanvas().style.cursor = hit ? 'pointer' : ''
    })
    return () => map.remove()
  }, [])

  // ---------- placing cursor
  useEffect(() => {
    const m = mapRef.current
    if (m) m.getCanvas().style.cursor = placing ? 'crosshair' : ''
  }, [placing])

  // ---------- basemap layer toggles
  useEffect(() => {
    const m = mapRef.current
    if (!m || !ready) return
    for (const l of m.getStyle().layers) {
      const sl = (l as { 'source-layer'?: string })['source-layer']
      let on: boolean | null = null
      if (l.id.startsWith('roadname')) on = layers.roadNames
      else if (sl === 'roads' && l.type === 'line') on = layers.roads
      else if (l.id === 'building' || l.id === 'building-top') on = layers.buildings
      if (on !== null) m.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none')
    }
  }, [ready, layers.roads, layers.roadNames, layers.buildings])

  // ---------- sync area sources/layers
  useEffect(() => {
    const m = mapRef.current
    if (!m || !ready) return
    const present = new Set(selected.filter(s => areas[s]))
    // remove deselected
    for (const l of [...m.getStyle().layers]) {
      const slug = l.id.startsWith('uws-') ? l.id.split(':')[1] : undefined
      if (slug && !present.has(slug)) m.removeLayer(l.id)
    }
    for (const id of Object.keys(m.getStyle().sources)) {
      const slug = id.split(':')[1]
      if (id.startsWith('uws') && slug && !present.has(slug)) m.removeSource(id)
    }

    const vis = (b: boolean) => (b ? 'visible' : 'none')
    const ensure = (id: string, data: unknown) => {
      const src = m.getSource(id) as GeoJSONSource | undefined
      if (src) src.setData(data as FeatureCollection)
      else m.addSource(id, { type: 'geojson', data: data as FeatureCollection })
    }
    const beforeLabels = m.getLayer('roadname_minor') ? 'roadname_minor' : undefined

    for (const slug of present) {
      const s = areas[slug]
      const gd = gridData[slug]
      if (!gd) continue
      const sc = s.result?.scenarios.find(x => x.code === scenarioCode)
      const imp = sc?.improvement.landfill ?? 0
      ensure(`uws-grid:${slug}`, gd.grid)
      ensure(`uws-heat:${slug}`, gd.heat)
      ensure(`uws-bnd:${slug}`, { type: 'FeatureCollection', features: [s.detail.boundary] })
      ensure(`uws-lbl:${slug}`, {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature', geometry: { type: 'Point', coordinates: s.detail.centroid },
          properties: { label: s.detail.name },
        }],
      })
      ensure(`uws-fac:${slug}`, s.facilities)

      if (!m.getLayer(`uws-heat:${slug}`)) {
        m.addLayer({
          id: `uws-heat:${slug}`, type: 'heatmap', source: `uws-heat:${slug}`,
          paint: {
            'heatmap-weight': ['get', 'w'],
            'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 16, 2],
            'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 12, 10, 14, 28, 16, 60],
            'heatmap-opacity': 0.75,
            'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.2, '#4a1d0a', 0.45, '#9a3412', 0.7, '#ea580c', 1, '#fed7aa'],
          },
        }, beforeLabels)
        m.addLayer({ id: `uws-grid-fill:${slug}`, type: 'fill', source: `uws-grid:${slug}`, paint: {} }, beforeLabels)
        m.addLayer({
          id: `uws-grid-line:${slug}`, type: 'line', source: `uws-grid:${slug}`,
          paint: { 'line-color': '#94a3b8', 'line-opacity': 0.08, 'line-width': 0.5 },
        }, beforeLabels)
        m.addLayer({
          id: `uws-hot:${slug}`, type: 'line', source: `uws-grid:${slug}`, filter: ['==', ['get', 'hot'], true],
          paint: { 'line-color': '#ff5a5a', 'line-width': 1.6, 'line-opacity': 0.9 },
        })
        m.addLayer({ id: `uws-bndfill:${slug}`, type: 'fill', source: `uws-bnd:${slug}`, paint: { 'fill-opacity': 0.07 } }, beforeLabels)
        m.addLayer({
          id: `uws-bndglow:${slug}`, type: 'line', source: `uws-bnd:${slug}`,
          paint: { 'line-color': '#3b82f6', 'line-width': 8, 'line-opacity': 0.18, 'line-blur': 6 },
        })
        m.addLayer({
          id: `uws-bnd:${slug}`, type: 'line', source: `uws-bnd:${slug}`,
          paint: { 'line-color': '#60a5fa', 'line-width': 2 },
        })
        m.addLayer({
          id: `uws-lbl:${slug}`, type: 'symbol', source: `uws-lbl:${slug}`,
          layout: { 'text-field': ['get', 'label'], 'text-font': FONT, 'text-size': 12, 'text-line-height': 1.3, 'text-allow-overlap': true },
          paint: { 'text-color': '#e2e8f0', 'text-halo-color': '#0b1220', 'text-halo-width': 1.6 },
        })
        m.addLayer({
          id: `uws-fac:${slug}`, type: 'circle', source: `uws-fac:${slug}`,
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 4, 16, 8],
            'circle-color': ['match', ['get', 'kind'], ...Object.entries(FACILITY_COLORS).flat(), '#94a3b8'] as unknown as ExpressionSpecification,
            'circle-opacity': ['case', ['==', ['get', 'data_status'], 'osm_unverified'], 0.35, 0.95],
            'circle-stroke-width': 2,
            'circle-stroke-color': ['match', ['get', 'data_status'], 'hypothetical', '#c4b5fd', 'verified', '#ffffff', '#cbd5e1'],
          },
        })
      }

      // paint & visibility depending on view/layers
      m.setPaintProperty(`uws-grid-fill:${slug}`, 'fill-color', (view === 'change' ? DIV : SEQ) as never)
      m.setPaintProperty(`uws-grid-fill:${slug}`, 'fill-opacity', (view === 'change'
        ? ['case', ['<', ['abs', ['get', 'n']], 0.02], 0, 0.7]
        : ['case', ['<', ['get', 'n'], 0.005], 0.04, 0.62]) as never)
      m.setPaintProperty(`uws-bndfill:${slug}`, 'fill-color', imp > 0.005 ? '#0ca30c' : imp < -0.005 ? '#e66767' : '#3b82f6')
      m.setLayoutProperty(`uws-heat:${slug}`, 'visibility', vis(layers.heatmap))
      m.setLayoutProperty(`uws-grid-fill:${slug}`, 'visibility', vis(layers.comparison))
      m.setLayoutProperty(`uws-grid-line:${slug}`, 'visibility', vis(layers.comparison))
      m.setLayoutProperty(`uws-hot:${slug}`, 'visibility', vis(layers.hotspots && view !== 'change'))
      m.setLayoutProperty(`uws-bnd:${slug}`, 'visibility', vis(layers.boundary))
      m.setLayoutProperty(`uws-bndglow:${slug}`, 'visibility', vis(layers.boundary))
      m.setLayoutProperty(`uws-bndfill:${slug}`, 'visibility', vis(layers.scenarioOverlay))
      m.setLayoutProperty(`uws-lbl:${slug}`, 'visibility', vis(layers.boundary))
      const kinds: string[] = []
      if (layers.collectionPoints) kinds.push('collection_point', 'transfer')
      if (layers.recycling) kinds.push('recycling')
      if (layers.composting) kinds.push('composting')
      if (layers.processing) kinds.push('processing')
      if (layers.landfill) kinds.push('landfill')
      m.setFilter(`uws-fac:${slug}`, ['in', ['get', 'kind'], ['literal', kinds]])
    }
  }, [ready, areas, selected, gridData, scenarioCode, view, metric, layers])

  // ---------- fit to focus area
  useEffect(() => {
    const m = mapRef.current
    if (!m || !ready || !focus || !areas[focus]) return
    if (fittedRef.current === focus) return
    fittedRef.current = focus
    const [a, b, c, d] = areas[focus].detail.bbox
    m.fitBounds([[a, b], [c, d]], { padding: { top: 60, bottom: 60, left: 420, right: 400 }, duration: 1200, maxZoom: 15.2 })
  }, [ready, focus, areas])

  const legendMax = Math.max(0, ...Object.values(gridData).map(g => (view === 'change' ? g.capAbs : g.cap)))

  return (
    <div className="absolute inset-0">
      {/* h-full/w-full: maplibre CSS forces position:relative on this element, overriding `absolute inset-0` */}
      <div ref={el} className="h-full w-full" />
      {layers.comparison && legendMax > 0 && (
        <div className="pointer-events-none absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded-lg border border-white/10 bg-[#0b1220]/85 px-3 py-2 text-[11px] text-slate-300 shadow-xl backdrop-blur">
          <div className="mb-1 flex items-center justify-between gap-6">
            <span className="font-medium text-slate-200">
              {METRIC_LABEL[metric]} · {view === 'before' ? 'Before (S0)' : view === 'after' ? `After (${scenarioCode})` : `Change ${scenarioCode} − S0`}
            </span>
            <span className="text-slate-400">kg/day per cell, year 1</span>
          </div>
          <div
            className="h-2 w-72 rounded"
            style={{
              background: view === 'change'
                ? 'linear-gradient(90deg,#0ca30c,#1f6f2a 32%,#383835 50%,#8f3434 68%,#e66767)'
                : 'linear-gradient(90deg,#2b1a10,#6b2e10 20%,#b6440f 45%,#f07a2c 70%,#ffc58f)',
            }}
          />
          <div className="mt-0.5 flex justify-between tabular-nums text-slate-400">
            {view === 'change' ? (
              <><span>≤ −{legendMax.toFixed(1)}</span><span>0</span><span>≥ +{legendMax.toFixed(1)}</span></>
            ) : (
              <><span>0</span><span>{(legendMax / 2).toFixed(1)}</span><span>≥ {legendMax.toFixed(1)} (p95)</span></>
            )}
          </div>
          {view === 'change' && metric === 'generated' && (
            <div className="mt-1 text-amber-300">Generation is identical across scenarios — choose another metric.</div>
          )}
        </div>
      )}
      {placing && (
        <div className="absolute left-1/2 top-4 z-20 -translate-x-1/2 rounded-full border border-violet-400/40 bg-violet-500/20 px-4 py-1.5 text-xs text-violet-100 shadow-lg backdrop-blur">
          Click on the map to place a <b>hypothetical</b> {placing.replace('_', ' ')} ·{' '}
          <button className="underline" onClick={() => sim.setPlacing(null)}>cancel</button>
        </div>
      )}
    </div>
  )
}
