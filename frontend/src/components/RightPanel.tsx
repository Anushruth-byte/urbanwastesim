import { useState } from 'react'
import { Loader2, Play, X } from 'lucide-react'
import { BASE_ONLY_PARAMS, effectiveParams, SIMPLE_PARAMS, type Sim } from '../hooks/useSimulator'
import type { LayerState, MapMetric, ParamSpec } from '../lib/types'
import { scenarioColor } from '../lib/format'
import { Check, Panel, SectionTitle, Segmented, StatusBadge } from './ui'

export function RightPanel({ sim, mobileOpen }: { sim: Sim; mobileOpen: boolean }) {
  const s = sim.focus ? sim.areas[sim.focus] : undefined
  const running = sim.selected.some(x => sim.areas[x]?.status === 'running')
  const stale = sim.selected.some(x => sim.areas[x]?.status === 'stale')
  const sc = s?.scenarios.find(x => x.code === sim.scenarioCode)
  const eff = s ? effectiveParams(s, sim.scenarioCode) : {}
  const specs = s ? SIMPLE_PARAMS.map(k => s.detail.parameters.find(p => p.key === k)).filter((p): p is ParamSpec => !!p) : []

  return (
    <Panel className={`absolute bottom-3 right-3 top-3 z-10 w-[336px] max-md:inset-x-2 max-md:bottom-16 max-md:w-auto ${mobileOpen ? '' : 'max-md:hidden'}`}>
      <div className="border-b border-white/[0.06] px-4 py-3">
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
        <div className="px-4 py-3">
          <SectionTitle>Scenario</SectionTitle>
          <div className={`grid gap-1 ${(s?.scenarios.length ?? 5) > 5 ? 'grid-cols-6' : 'grid-cols-5'}`}>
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
            </div>
          )}
        </div>

        {s && (
          <div className="border-t border-white/[0.06] px-4 py-3">
            <SectionTitle right={<span className="text-[10px] text-slate-500">{sc?.code === 'S0' ? 'baseline' : `for ${sc?.code}`}</span>}>
              Key parameters
            </SectionTitle>
            <div className="space-y-2.5">
              {specs.map(p => (
                <ParamRow key={p.key} spec={p} value={BASE_ONLY_PARAMS.has(p.key) ? s.params[p.key] : eff[p.key]}
                  overridden={sim.scenarioCode !== 'S0' && !BASE_ONLY_PARAMS.has(p.key) && sc?.overrides[p.key] !== undefined}
                  onChange={v => sim.setParam(p.key, v)} onClear={() => sim.clearOverride(p.key)} />
              ))}
            </div>
            <p className="mt-2.5 text-[10px] leading-relaxed text-slate-500">
              {sc?.code === 'S0'
                ? 'Baseline values apply to every scenario unless that scenario changes them.'
                : `Blue values are changed in ${sc?.code}; × resets them to the baseline. Population and waste per person apply to all scenarios.`}{' '}
              Other assumptions (costs, emission factors) are listed under the book icon.
            </p>
          </div>
        )}

        <div className="border-t border-white/[0.06] px-4 py-3">
          <SectionTitle>Map layers</SectionTitle>
          <Layers sim={sim} />
        </div>
      </div>

      <div className="border-t border-white/[0.06] p-3">
        <button onClick={sim.run} disabled={running || !s}
          className={`flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-[13px] font-semibold text-white shadow-lg transition disabled:opacity-60 ${stale ? 'bg-blue-600 shadow-blue-900/50 ring-2 ring-blue-400/40 hover:bg-blue-500' : 'bg-blue-600/90 hover:bg-blue-500'}`}>
          {running ? <Loader2 size={15} className="animate-spin" /> : <Play size={14} fill="currentColor" />}
          {running ? 'Simulating…' : 'Run simulation'}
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
        {overridden && <span className="h-1.5 w-1.5 rounded-full bg-blue-400" title="Changed in this scenario" />}
        <span className="flex-1 truncate text-slate-300" title={spec.source}>{spec.label}</span>
        <span title={spec.source}><StatusBadge status={spec.status} compact /></span>
        <input
          value={draft ?? String(value)} onChange={e => setDraft(e.target.value)} onBlur={e => commit(e.target.value)} onFocus={e => e.target.select()}
          onKeyDown={e => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
          className={`w-[68px] rounded border bg-slate-900 px-1.5 py-0.5 text-right text-[11px] tabular-nums outline-none focus:border-blue-500 ${overridden ? 'border-blue-500/50 text-blue-100' : 'border-white/10 text-slate-100'}`}
        />
        <span className="w-[52px] truncate text-[9.5px] text-slate-500">{spec.unit}</span>
        {overridden && <button onClick={onClear} title="Reset to baseline value" className="text-slate-500 hover:text-slate-200"><X size={11} /></button>}
      </div>
      <input type="range" min={spec.min} max={spec.max} step={spec.step} value={value} onChange={e => onChange(Number(e.target.value))}
        className={`uws-range w-full ${overridden ? 'uws-range-ov' : ''}`} />
    </div>
  )
}

function Layers({ sim }: { sim: Sim }) {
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
