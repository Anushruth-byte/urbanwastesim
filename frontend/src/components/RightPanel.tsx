import { useRef, useState } from 'react'
import { Loader2, MapPinPlus, Play, RotateCcw, Upload, X } from 'lucide-react'
import { effectiveParams, MAX_AREAS, SIMPLE_PARAMS, type Sim } from '../hooks/useSimulator'
import type { FacilityKind, LayerState, MapMetric, ParamSpec } from '../lib/types'
import { scenarioColor } from '../lib/format'
import { Check, Collapsible, Panel, SectionTitle, Segmented, StatusBadge } from './ui'
import { FACILITY_COLORS } from './MapView'

const GROUPS: [string, string[]][] = [
  ['Horizon & population', ['Horizon', 'Population']],
  ['Generation & composition', ['Generation', 'Composition']],
  ['Collection & segregation', ['Collection']],
  ['Facility capacities', ['Capacity']],
  ['Process performance', ['Process']],
  ['Operating costs', ['Cost']],
  ['Emission factors', ['Emissions']],
]

export function RightPanel({ sim, mobileOpen }: { sim: Sim; mobileOpen: boolean }) {
  const s = sim.focus ? sim.areas[sim.focus] : undefined
  const running = sim.selected.some(x => sim.areas[x]?.status === 'running')
  const stale = sim.selected.some(x => sim.areas[x]?.status === 'stale')
  const sc = s?.scenarios.find(x => x.code === sim.scenarioCode)
  const eff = s ? effectiveParams(s, sim.scenarioCode) : {}

  const simple = sim.mode === 'simple'
  const row = (p: ParamSpec) => (
    <ParamRow key={p.key} spec={p} value={eff[p.key]}
      overridden={sim.scenarioCode !== 'S0' && sc?.overrides[p.key] !== undefined}
      onChange={v => sim.setParam(p.key, v)} onClear={() => sim.clearOverride(p.key)} />
  )

  return (
    <Panel className={`absolute bottom-3 right-3 top-3 z-10 w-[336px] max-md:inset-x-2 max-md:bottom-16 max-md:w-auto ${mobileOpen ? '' : 'max-md:hidden'}`}>
      <div className="border-b border-white/[0.06] px-4 py-3">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-[12px] font-semibold text-slate-200">Controls</span>
          <div className="w-[150px]">
            <Segmented value={sim.mode} onChange={sim.setMode}
              options={[{ value: 'simple', label: 'Simple' }, { value: 'expert', label: 'Expert' }]} />
          </div>
        </div>
        <SectionTitle>View</SectionTitle>
        <Segmented value={sim.view} onChange={sim.setView}
          options={[{ value: 'before', label: 'Before' }, { value: 'after', label: 'After' }, { value: 'change', label: 'Change' }]} />
        <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
          <span>Map shows</span>
          <select value={sim.metric} onChange={e => sim.setMetric(e.target.value as MapMetric)}
            className="flex-1 rounded-md border border-white/10 bg-slate-900 px-2 py-1 text-[11.5px] text-slate-200 outline-none focus:border-blue-500">
            <option value="landfill">Waste sent to landfill</option>
            <option value="uncollected">Uncollected waste</option>
            <option value="generated">Waste generated</option>
          </select>
        </div>
      </div>

      <div className="uws-scroll flex-1 overflow-y-auto">
        {/* scenario */}
        <div className="px-4 py-3">
          <SectionTitle right={!simple && s && <button onClick={sim.resetScenarios} className="flex items-center gap-1 text-[10px] text-slate-500 hover:text-slate-300"><RotateCcw size={10} />defaults</button>}>
            Scenario
          </SectionTitle>
          <div className="grid grid-cols-5 gap-1">
            {(s?.scenarios ?? []).map(x => (
              <button key={x.code} onClick={() => sim.setScenarioCode(x.code)} title={x.name}
                className={`rounded-md py-1.5 text-[11px] font-semibold ring-1 transition ${sim.scenarioCode === x.code ? 'bg-blue-600/25 text-white ring-blue-500/60' : 'text-slate-400 ring-white/10 hover:text-slate-200'}`}>
                <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: scenarioColor(x.code) }} />{x.code}
              </button>
            ))}
          </div>
          {sc && (
            <div className="mt-2 text-[11px]">
              <div className="font-medium text-slate-100">{sc.name}</div>
              <div className="text-slate-400">{sc.description}</div>
              {!simple && (
                <div className="mt-1 text-[10px] text-slate-500">
                  {sc.code === 'S0' ? 'Editing base parameters (shared by all scenarios unless overridden).' : `${Object.keys(sc.overrides).length} parameter override(s) on top of the base. Edits below apply to ${sc.code} only.`}
                </div>
              )}
            </div>
          )}
        </div>

        {simple ? (
          <>
            {s && (
              <div className="border-t border-white/[0.06] px-4 py-3">
                <SectionTitle right={<span className="text-[10px] text-slate-500">{sc?.code === 'S0' ? 'baseline' : `for ${sc?.code}`}</span>}>
                  Key parameters
                </SectionTitle>
                <div className="space-y-2.5">
                  {SIMPLE_PARAMS.map(k => s.detail.parameters.find(p => p.key === k)).filter((p): p is ParamSpec => !!p).map(row)}
                </div>
                <p className="mt-2.5 text-[10px] text-slate-500">Costs, emission factors and process rates are in Expert mode.</p>
              </div>
            )}
            <div className="border-t border-white/[0.06] px-4 py-3">
              <SectionTitle>Map layers</SectionTitle>
              <SimpleLayers sim={sim} />
            </div>
          </>
        ) : (
          <>
            <AreaPicker sim={sim} />
            {s && GROUPS.map(([title, groups], gi) => {
              const specs = s.detail.parameters.filter(p => groups.includes(p.group))
              const nOv = sim.scenarioCode === 'S0' ? 0 : specs.filter(p => sc?.overrides[p.key] !== undefined).length
              return (
                <Collapsible key={title} title={title} defaultOpen={gi < 2}
                  badge={nOv > 0 ? <span className="rounded bg-blue-500/20 px-1.5 text-[9.5px] text-blue-200">{nOv} override</span> : null}>
                  <div className="space-y-2.5">{specs.map(row)}</div>
                </Collapsible>
              )
            })}
            {s && sim.scenarioCode === 'S0' && (
              <div className="px-4 pb-2"><button onClick={sim.resetBase} className="flex items-center gap-1 text-[10.5px] text-slate-500 hover:text-slate-300"><RotateCcw size={10} />Reset base parameters to area defaults</button></div>
            )}
            <Collapsible title="Scoring weights">
              {(['cost', 'landfill', 'emissions'] as const).map(k => (
                <div key={k} className="mb-2 flex items-center gap-2 text-[11.5px]">
                  <span className="w-28 text-slate-300">{k === 'cost' ? 'Cost' : k === 'landfill' ? 'Landfill reduction' : 'Emissions reduction'}</span>
                  <input type="range" min={0} max={5} step={0.5} value={sim.weights[k]} className="uws-range flex-1"
                    onChange={e => sim.updateWeights({ ...sim.weights, [k]: Number(e.target.value) })} />
                  <span className="w-7 text-right tabular-nums text-slate-400">{sim.weights[k]}</span>
                </div>
              ))}
            </Collapsible>
            <Collapsible title="Map layers">
              <LayerList sim={sim} />
            </Collapsible>
          </>
        )}
      </div>

      <div className="border-t border-white/[0.06] p-3">
        <button onClick={sim.run} disabled={running || !s}
          className={`flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-[13px] font-semibold text-white shadow-lg transition disabled:opacity-60 ${stale ? 'bg-blue-600 shadow-blue-900/50 ring-2 ring-blue-400/40 hover:bg-blue-500' : 'bg-blue-600/90 hover:bg-blue-500'}`}>
          {running ? <Loader2 size={15} className="animate-spin" /> : <Play size={14} fill="currentColor" />}
          {running ? 'Simulating…' : `Run simulation${sim.selected.length > 1 ? ` · ${sim.selected.length} areas` : ''}`}
        </button>
      </div>
    </Panel>
  )
}

function ParamRow({ spec, value, overridden, onChange, onClear }: { spec: ParamSpec; value: number; overridden: boolean; onChange: (v: number) => void; onClear: () => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (raw: string) => {
    setDraft(null)
    const v = Number(raw)
    if (!Number.isFinite(v)) return
    onChange(Math.min(spec.max, Math.max(spec.min, spec.integer ? Math.round(v) : v)))
  }
  return (
    <div>
      <div className="mb-1 flex items-center gap-1.5 text-[11.5px]">
        {overridden && <span className="h-1.5 w-1.5 rounded-full bg-blue-400" title="Overridden in this scenario" />}
        <span className="flex-1 truncate text-slate-300" title={spec.source}>{spec.label}</span>
        <span title={spec.source}><StatusBadge status={spec.status} compact /></span>
        <input
          value={draft ?? String(value)} onChange={e => setDraft(e.target.value)} onBlur={e => commit(e.target.value)} onFocus={e => e.target.select()}
          onKeyDown={e => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
          className={`w-[68px] rounded border bg-slate-900 px-1.5 py-0.5 text-right text-[11px] tabular-nums outline-none focus:border-blue-500 ${overridden ? 'border-blue-500/50 text-blue-100' : 'border-white/10 text-slate-100'}`}
        />
        <span className="w-[52px] truncate text-[9.5px] text-slate-500">{spec.unit}</span>
        {overridden && <button onClick={onClear} title="Remove override (use base value)" className="text-slate-500 hover:text-slate-200"><X size={11} /></button>}
      </div>
      <input type="range" min={spec.min} max={spec.max} step={spec.step} value={value} onChange={e => onChange(Number(e.target.value))}
        className={`uws-range w-full ${overridden ? 'uws-range-ov' : ''}`} />
    </div>
  )
}

function AreaPicker({ sim }: { sim: Sim }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const onFile = async (f: File) => {
    try {
      const gj = JSON.parse(await f.text())
      const name = prompt('Name for this study area (Bengaluru):', f.name.replace(/\.(geo)?json$/i, ''))
      if (!name) return
      const a = await sim.importArea(name, gj)
      setMsg({ ok: true, text: `Imported ${a.name} (${a.area_km2.toFixed(2)} km²). Boundary marked as assumption until verified.` })
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    }
  }
  return (
    <div className="border-t border-white/[0.06] px-4 py-3">
      <SectionTitle right={<span className="text-[10px] text-slate-500">max {MAX_AREAS}</span>}>Study areas</SectionTitle>
      <div className="space-y-0.5">
        {sim.areaList.map(a => {
          const on = sim.selected.includes(a.slug)
          const disabled = !on && sim.selected.length >= MAX_AREAS
          return (
            <Check key={a.slug} checked={on} disabled={disabled} onChange={() => sim.toggleArea(a.slug)} label={a.name}
              hint={`${a.area_km2.toFixed(2)} km²`} />
          )
        })}
      </div>
      <button onClick={() => fileRef.current?.click()} className="mt-2 flex items-center gap-1.5 text-[11px] text-blue-300 hover:text-blue-200">
        <Upload size={11} />Import boundary GeoJSON…
      </button>
      <input ref={fileRef} type="file" accept=".geojson,.json,application/geo+json" className="hidden"
        onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
      {msg && <div className={`mt-1.5 text-[10.5px] ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.text}</div>}
    </div>
  )
}

function SimpleLayers({ sim }: { sim: Sim }) {
  const L = sim.layers
  const set = (k: keyof LayerState) => (v: boolean) => sim.setLayers({ ...L, [k]: v })
  return (
    <div>
      <Check checked={L.boundary} onChange={set('boundary')} label="Study-area boundary" swatch="#60a5fa" />
      <Check checked={L.comparison} onChange={set('comparison')} label="Waste grid (100 m cells)" />
      <Check checked={L.heatmap} onChange={set('heatmap')} label="Waste generation heatmap" />
      <Check checked={L.hotspots} onChange={set('hotspots')} label="Uncollected waste hotspots" swatch="#ff5a5a"
        hint={sim.view === 'change' ? 'hidden in Change' : 'top 10%'} />
    </div>
  )
}

function LayerList({ sim }: { sim: Sim }) {
  const L = sim.layers
  const set = (k: keyof LayerState) => (v: boolean) => sim.setLayers({ ...L, [k]: v })
  const fac = sim.selected.flatMap(s => sim.areas[s]?.facilities.features ?? [])
  const count = (...kinds: FacilityKind[]) => fac.filter(f => kinds.includes(f.properties.kind)).length
  const [kind, setKind] = useState<FacilityKind>('composting')
  return (
    <div className="space-y-2.5">
      <div>
        <div className="mb-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">Base map (OSM)</div>
        <Check checked={L.roads} onChange={set('roads')} label="OSM roads" />
        <Check checked={L.roadNames} onChange={set('roadNames')} label="Road names" />
        <Check checked={L.buildings} onChange={set('buildings')} label="Buildings" />
        <Check checked={L.boundary} onChange={set('boundary')} label="Study-area boundary" swatch="#60a5fa" />
      </div>
      <div>
        <div className="mb-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">Simulation</div>
        <Check checked={L.comparison} onChange={set('comparison')} label="Before/after comparison grid" />
        <Check checked={L.heatmap} onChange={set('heatmap')} label="Waste generation heatmap" />
        <Check checked={L.hotspots} onChange={set('hotspots')} label="Uncollected waste hotspots" swatch="#ff5a5a" hint={sim.view === 'change' ? 'hidden in Change' : 'top 10%'} />
        <Check checked={L.scenarioOverlay} onChange={set('scenarioOverlay')} label="Selected scenario overlay" />
      </div>
      <div>
        <div className="mb-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">Facilities</div>
        {/* only layers that actually have features are listed */}
        {([
          ['collectionPoints', 'Collection points', 'collection_point', ['collection_point', 'transfer']],
          ['recycling', 'Recycling facilities', 'recycling', ['recycling']],
          ['composting', 'Composting facilities', 'composting', ['composting']],
          ['processing', 'Processing facilities', 'processing', ['processing']],
          ['landfill', 'Landfill locations', 'landfill', ['landfill']],
        ] as [keyof LayerState, string, string, FacilityKind[]][]).filter(([, , , kinds]) => count(...kinds) > 0).map(([k, label, color, kinds]) => (
          <Check key={k} checked={L[k]} onChange={set(k)} label={label} swatch={FACILITY_COLORS[color]} hint={`${count(...kinds)} · unverified/hyp.`} />
        ))}
        <div className="mt-2 flex items-center gap-1.5">
          <select value={kind} onChange={e => setKind(e.target.value as FacilityKind)}
            className="flex-1 rounded-md border border-white/10 bg-slate-900 px-1.5 py-1 text-[11px] text-slate-200 outline-none focus:border-blue-500">
            <option value="collection_point">Collection point</option>
            <option value="recycling">Recycling (DWCC)</option>
            <option value="composting">Composting unit</option>
            <option value="processing">Processing plant</option>
            <option value="landfill">Landfill</option>
          </select>
          <button onClick={() => sim.setPlacing(sim.placing ? null : kind)}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ring-1 transition ${sim.placing ? 'bg-violet-500/25 text-violet-100 ring-violet-400/50' : 'text-violet-200 ring-violet-400/30 hover:bg-violet-500/10'}`}>
            <MapPinPlus size={12} />{sim.placing ? 'Cancel' : 'Add hypothetical'}
          </button>
        </div>
        <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
          No verified BBMP/GBA facility locations are loaded. Map points are OSM-tagged (unverified) or user-placed hypothetical sites and do not enter the simulation.
        </p>
      </div>
    </div>
  )
}
