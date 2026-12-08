import { useState } from 'react'
import { AlertTriangle, BookOpen, Download, Factory, Flame, IndianRupee, Layers3, Loader2, Recycle, Trash2 } from 'lucide-react'
import type { Sim } from '../hooks/useSimulator'
import type { ScenarioResult } from '../lib/types'
import { api } from '../lib/api'
import { fmtCO2, fmtINR, fmtPct, fmtSigned, fmtTonnes, scenarioColor } from '../lib/format'
import { Bar, Panel, SectionTitle } from './ui'
import { FateChart, LandfillChart, MassBalanceSankey } from './Charts'

type Tab = 'ranking' | 'charts' | 'compare' | 'optim'

export function LeftPanel({ sim, onSources, mobileOpen }: { sim: Sim; onSources: () => void; mobileOpen: boolean }) {
  const [tabState, setTab] = useState<Tab>('ranking')
  const tab: Tab = sim.mode === 'simple' && tabState === 'optim' ? 'ranking' : tabState
  const s = sim.focus ? sim.areas[sim.focus] : undefined
  const res = s?.result
  const base = res?.scenarios.find(x => x.code === 'S0')
  const shown = sim.view === 'before' ? base : res?.scenarios.find(x => x.code === sim.scenarioCode)
  const status = s?.status ?? 'idle'

  return (
    <Panel className={`absolute bottom-3 left-3 top-3 z-10 w-[372px] max-md:inset-x-2 max-md:bottom-16 max-md:w-auto ${mobileOpen ? '' : 'max-md:hidden'}`}>
      {/* header */}
      <div className="border-b border-white/[0.06] px-4 pb-3 pt-3.5">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-blue-500 to-blue-700 shadow-lg shadow-blue-900/40">
            <Recycle size={17} className="text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold tracking-tight text-white">UrbanWasteSim</div>
            <div className="truncate text-[10.5px] text-slate-400">Urban MSW Simulation & Decision Support · Bengaluru</div>
          </div>
          <button onClick={onSources} title="Data sources & assumptions" className="rounded-md p-1.5 text-slate-400 transition hover:bg-white/5 hover:text-slate-100">
            <BookOpen size={15} />
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {sim.selected.map(slug => (
            <button key={slug} onClick={() => sim.setFocus(slug)}
              className={`rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 transition ${sim.focus === slug ? 'bg-blue-600/25 text-blue-200 ring-blue-500/50' : 'text-slate-400 ring-white/10 hover:text-slate-200'}`}>
              {sim.areas[slug]?.detail.name ?? slug}
            </button>
          ))}
          <span className="ml-auto"><StatusPill status={status} /></span>
        </div>
        {s && (
          <div className="mt-1.5 text-[10.5px] text-slate-500">
            {s.detail.area_km2.toFixed(2)} km² · {s.detail.building_count.toLocaleString()} OSM buildings · {s.params.horizon_years}-yr horizon
            {res?.run_id ? ` · run #${res.run_id}` : ''}
          </div>
        )}
        {s?.error && <div className="mt-2 rounded-md bg-red-500/10 px-2 py-1.5 text-[11px] text-red-300 ring-1 ring-red-500/30">{s.error}</div>}
      </div>

      {/* KPIs */}
      {shown && base && (
        <div className="border-b border-white/[0.06] px-4 py-3">
          <SectionTitle right={<span className="text-[10px] text-slate-500">{sim.view === 'before' ? 'S0 Baseline' : `${shown.code} vs S0`} · {shown.params.horizon_years} yr total</span>}>
            Key indicators
          </SectionTitle>
          <div className="grid grid-cols-2 gap-1.5">
            <Kpi icon={<Trash2 size={13} />} label="Waste generated" value={fmtTonnes(shown.result.kpis.total_generated_t)}
              sub={`${shown.result.first_year_daily.generated.toFixed(1)} t/day in year 1`} />
            <Kpi icon={<Factory size={13} />} label="Processed / diverted" value={fmtTonnes(shown.result.kpis.total_processed_t)}
              sub={`${fmtPct(shown.result.kpis.diversion_rate, 0)} diversion`} delta={rel(shown, base, 'total_processed_t')} higherIsBetter />
            <Kpi icon={<Layers3 size={13} />} label="Landfill" value={fmtTonnes(shown.result.kpis.total_landfill_t)}
              sub={shown.result.landfill_exceeded_year ? `Allocation exceeded in year ${shown.result.landfill_exceeded_year}` : `${fmtPct(shown.result.kpis.landfill_capacity_used, 0)} of allocation`}
              subTone={shown.result.landfill_exceeded_year ? 'bad' : undefined} delta={rel(shown, base, 'total_landfill_t')} />
            <Kpi icon={<IndianRupee size={13} />} label="Net operating cost" value={fmtINR(shown.result.kpis.total_net_cost_inr)}
              sub={`${fmtINR(shown.result.kpis.cost_per_tonne_inr)}/t`} delta={rel(shown, base, 'total_net_cost_inr')} />
            <Kpi icon={<Flame size={13} />} label="Net GHG emissions" value={fmtCO2(shown.result.kpis.total_emissions_tco2e)} wide
              sub="Simplified emission factors — see sources" delta={rel(shown, base, 'total_emissions_tco2e')} />
          </div>
          {shown.result.warnings.length > 0 && (
            <ul className="mt-2 space-y-0.5">
              {shown.result.warnings.map(w => (
                <li key={w} className="flex items-start gap-1.5 text-[10.5px] text-amber-300/90"><AlertTriangle size={11} className="mt-[2px] shrink-0" />{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!res && status === 'running' && <div className="grid flex-1 place-items-center text-xs text-slate-400"><Loader2 className="animate-spin" /></div>}

      {/* tabs */}
      {res && (
        <>
          <div className="flex gap-0.5 border-b border-white/[0.06] px-2 pt-1">
            {([['ranking', 'Ranking'], ['charts', 'Charts'], ['compare', 'Comparison'], ['optim', 'Optimisation']] as [Tab, string][])
              .filter(([k]) => sim.mode === 'expert' || k !== 'optim').map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)}
                className={`relative px-2.5 py-2 text-[11.5px] font-medium transition ${tab === k ? 'text-white' : 'text-slate-500 hover:text-slate-300'}`}>
                {l}
                {tab === k && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded bg-blue-500" />}
              </button>
            ))}
          </div>
          <div className={`uws-scroll flex-1 overflow-y-auto px-4 py-3 transition-opacity ${status === 'stale' || status === 'running' ? 'opacity-60' : ''}`}>
            {tab === 'ranking' && <Ranking sim={sim} scenarios={res.scenarios} />}
            {tab === 'charts' && shown && (
              <div className="space-y-4">
                <div><SectionTitle>Fate of generated waste · horizon total</SectionTitle><FateChart scenarios={res.scenarios} /></div>
                <div><SectionTitle>Cumulative landfill vs allocation</SectionTitle><LandfillChart scenarios={res.scenarios} capacity={res.base_params.landfill_capacity_t} /></div>
                <div><SectionTitle right={<span className="text-[10px] text-slate-500">{shown.code} · year 1, t/day</span>}>Mass balance</SectionTitle><MassBalanceSankey scenario={shown} /></div>
              </div>
            )}
            {tab === 'compare' && <Comparison sim={sim} scenarios={res.scenarios} runId={res.run_id} />}
            {tab === 'optim' && (
              <div className="rounded-lg border border-dashed border-white/10 p-4 text-[12px] leading-relaxed text-slate-400">
                <div className="mb-1 font-medium text-slate-200">NSGA-II multi-objective optimisation — Stage 5</div>
                Not implemented yet. This tab will show the Pareto front (cost × landfill × emissions) computed with
                <span className="text-slate-300"> pymoo</span> on the same mass-balance engine, with selectable trade-off solutions.
                No placeholder results are shown.
              </div>
            )}
          </div>
        </>
      )}
      <div className="flex items-center gap-2 border-t border-white/[0.06] px-4 py-2 text-[9.5px] text-slate-500">
        <span>Data:</span>
        <Dot c="bg-emerald-400" l="verified" /><Dot c="bg-sky-400" l="literature" /><Dot c="bg-amber-400" l="assumption" /><Dot c="bg-fuchsia-400" l="synthetic" />
        <span className="ml-auto">engine {res?.engine_version ?? '—'}</span>
      </div>
    </Panel>
  )
}

const Dot = ({ c, l }: { c: string; l: string }) => <span className="flex items-center gap-1"><span className={`h-1.5 w-1.5 rounded-full ${c}`} />{l}</span>

function rel(s: ScenarioResult, b: ScenarioResult, k: keyof ScenarioResult['result']['kpis']) {
  if (s.code === b.code) return undefined
  const bv = b.result.kpis[k]
  return Math.abs(bv) > 1e-9 ? (s.result.kpis[k] - bv) / Math.abs(bv) : 0
}

function StatusPill({ status }: { status: string }) {
  const m: Record<string, [string, string]> = {
    idle: ['Not run', 'bg-slate-500/15 text-slate-300 ring-slate-400/20'],
    running: ['Simulating…', 'bg-blue-500/15 text-blue-200 ring-blue-400/30'],
    done: ['Up to date', 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30'],
    stale: ['Inputs changed — re-run', 'bg-amber-500/15 text-amber-300 ring-amber-400/30'],
    error: ['Error', 'bg-red-500/15 text-red-300 ring-red-400/30'],
  }
  const [l, c] = m[status] ?? m.idle
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${c}`}>
      {status === 'running' ? <Loader2 size={10} className="animate-spin" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}{l}
    </span>
  )
}

function Kpi({ icon, label, value, sub, delta, higherIsBetter, wide, subTone }: {
  icon: React.ReactNode; label: string; value: string; sub?: string; delta?: number; higherIsBetter?: boolean; wide?: boolean; subTone?: 'bad'
}) {
  const good = delta === undefined ? null : higherIsBetter ? delta > 0.0005 : delta < -0.0005
  const bad = delta === undefined ? null : higherIsBetter ? delta < -0.0005 : delta > 0.0005
  return (
    <div className={`rounded-lg bg-white/[0.03] px-2.5 py-2 ring-1 ring-white/[0.05] ${wide ? 'col-span-2' : ''}`}>
      <div className="flex items-center gap-1.5 text-[10.5px] text-slate-400"><span className="text-slate-500">{icon}</span>{label}</div>
      <div className="mt-0.5 flex items-baseline gap-2">
        <span className="text-[17px] font-semibold tabular-nums tracking-tight text-white">{value}</span>
        {delta !== undefined && (
          <span className={`text-[10.5px] font-medium tabular-nums ${good ? 'text-emerald-400' : bad ? 'text-red-400' : 'text-slate-500'}`}>
            {delta > 0 ? '▲' : delta < 0 ? '▼' : '•'} {fmtSigned(delta)}
          </span>
        )}
      </div>
      {sub && <div className={`mt-0.5 truncate text-[10px] ${subTone === 'bad' ? 'text-red-300' : 'text-slate-500'}`}>{sub}</div>}
    </div>
  )
}

function Ranking({ sim, scenarios }: { sim: Sim; scenarios: ScenarioResult[] }) {
  const sorted = [...scenarios].sort((a, b) => a.rank - b.rank)
  const maxImp = Math.max(0.01, ...scenarios.flatMap(s => Object.values(s.improvement).map(Math.abs)))
  const maxScore = Math.max(0.1, ...scenarios.map(s => Math.abs(s.score)))
  const w = sim.weights
  return (
    <div>
      <SectionTitle right={sim.mode === 'expert' ? <span className="text-[10px] text-slate-500">weights C {w.cost} · L {w.landfill} · E {w.emissions}</span> : null}>
        Scenario ranking
      </SectionTitle>
      <div className="space-y-1.5">
        {sorted.map(s => {
          const active = s.code === sim.scenarioCode
          return (
            <button key={s.code} onClick={() => sim.setScenarioCode(s.code)}
              className={`w-full rounded-lg px-2.5 py-2 text-left ring-1 transition ${active ? 'bg-blue-600/15 ring-blue-500/50' : 'bg-white/[0.02] ring-white/[0.05] hover:bg-white/[0.05]'}`}>
              <div className="flex items-center gap-2">
                <span className="w-4 text-[11px] font-semibold tabular-nums text-slate-500">{s.rank}</span>
                <span className="h-2 w-2 rounded-full" style={{ background: scenarioColor(s.code) }} />
                <span className="text-[11px] font-semibold text-slate-400">{s.code}</span>
                <span className="flex-1 truncate text-[12px] font-medium text-slate-100">{s.name}</span>
                <span className={`text-[12px] font-semibold tabular-nums ${s.score > 0.05 ? 'text-emerald-400' : s.score < -0.05 ? 'text-red-400' : 'text-slate-400'}`}>
                  {s.code === 'S0' ? 'baseline' : `${s.score > 0 ? '+' : ''}${s.score.toFixed(1)}`}
                </span>
              </div>
              {s.code !== 'S0' && !active && (
                <div className="mt-1.5 pl-6"><Bar value={s.score} max={maxScore} /></div>
              )}
              {s.code !== 'S0' && active && (
                <div className="mt-1.5 grid grid-cols-3 gap-2 pl-6">
                  {(['cost', 'landfill', 'emissions'] as const).map(k => (
                    <div key={k}>
                      <div className="mb-0.5 flex justify-between text-[9.5px] text-slate-500">
                        <span>{k === 'cost' ? 'Cost' : k === 'landfill' ? 'Landfill' : 'CO₂e'}</span>
                        <span className={s.improvement[k] >= 0 ? 'text-emerald-400/90' : 'text-red-400/90'}>{fmtSigned(-s.improvement[k], 0)}</span>
                      </div>
                      <Bar value={s.improvement[k]} max={maxImp} />
                    </div>
                  ))}
                </div>
              )}
            </button>
          )
        })}
      </div>
      <p className="mt-2.5 text-[10px] leading-relaxed text-slate-500">
        Score = average % improvement over the baseline in cost, landfill and emissions. Click a scenario to see the breakdown and show it on the map.
      </p>
    </div>
  )
}

function Comparison({ sim, scenarios, runId }: { sim: Sim; scenarios: ScenarioResult[]; runId: number | null }) {
  const rows: { label: string; get: (s: ScenarioResult) => number; fmt: (v: number) => string; lowerBetter?: boolean }[] = [
    { label: 'Collected', get: s => s.result.kpis.total_collected_t, fmt: fmtTonnes },
    { label: 'Recycled', get: s => s.result.totals.recycled, fmt: fmtTonnes },
    { label: 'Composted', get: s => s.result.totals.composted, fmt: fmtTonnes },
    { label: 'Landfill', get: s => s.result.kpis.total_landfill_t, fmt: fmtTonnes, lowerBetter: true },
    { label: 'Landfill reduction', get: s => s.landfill_reduction_pct / 100, fmt: v => fmtPct(v) },
    { label: 'Net cost', get: s => s.result.kpis.total_net_cost_inr, fmt: fmtINR, lowerBetter: true },
    { label: 'Emissions', get: s => s.result.kpis.total_emissions_tco2e, fmt: fmtCO2, lowerBetter: true },
  ]
  const b = scenarios[0]
  const other = sim.selected.filter(x => x !== sim.focus).map(x => sim.areas[x]).filter(Boolean)
  return (
    <div className="space-y-4">
      <div>
        <SectionTitle right={runId ? (
          <a href={api.csvUrl(runId)} className="flex items-center gap-1 text-[10.5px] text-blue-300 hover:text-blue-200"><Download size={11} />CSV</a>
        ) : null}>Scenario comparison · horizon totals</SectionTitle>
        <div className="overflow-x-auto">
          <table className="w-full text-[10.5px] tabular-nums">
            <thead>
              <tr className="text-slate-500">
                <th className="py-1 pr-2 text-left font-medium">Metric</th>
                {scenarios.map(s => <th key={s.code} className="px-1 py-1 text-right font-medium" title={s.name}>
                  <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: scenarioColor(s.code) }} />{s.code}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.label} className="border-t border-white/[0.05]">
                  <td className="py-1.5 pr-2 text-slate-400">{r.label}</td>
                  {scenarios.map(s => {
                    const v = r.get(s), bv = r.get(b)
                    const d = s.code === 'S0' || r.lowerBetter === undefined ? 0 : (v - bv) / (Math.abs(bv) || 1)
                    const tone = d === 0 ? 'text-slate-200' : (r.lowerBetter ? d < 0 : d > 0) ? 'text-emerald-300' : 'text-red-300'
                    return <td key={s.code} className={`px-1 py-1.5 text-right ${tone}`}>{r.fmt(v)}</td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {other.length > 0 && sim.focus && (
        <div>
          <SectionTitle>Study-area comparison · {sim.scenarioCode}</SectionTitle>
          <table className="w-full text-[10.5px] tabular-nums">
            <thead><tr className="text-slate-500"><th className="py-1 text-left font-medium">Metric</th>
              {[sim.areas[sim.focus], ...other].map(a => <th key={a.detail.slug} className="py-1 text-right font-medium">{a.detail.name}</th>)}</tr></thead>
            <tbody>
              {[
                ['Generated / day', (s: ScenarioResult) => `${s.result.first_year_daily.generated.toFixed(1)} t`],
                ['Diversion', (s: ScenarioResult) => fmtPct(s.result.kpis.diversion_rate)],
                ['Landfill', (s: ScenarioResult) => fmtTonnes(s.result.kpis.total_landfill_t)],
                ['Cost / t', (s: ScenarioResult) => fmtINR(s.result.kpis.cost_per_tonne_inr)],
                ['Emissions', (s: ScenarioResult) => fmtCO2(s.result.kpis.total_emissions_tco2e)],
              ].map(([l, f]) => (
                <tr key={l as string} className="border-t border-white/[0.05]">
                  <td className="py-1.5 text-slate-400">{l as string}</td>
                  {[sim.areas[sim.focus!], ...other].map(a => {
                    const sc = a.result?.scenarios.find(x => x.code === sim.scenarioCode)
                    return <td key={a.detail.slug} className="py-1.5 text-right text-slate-200">{sc ? (f as (s: ScenarioResult) => string)(sc) : '—'}</td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[10px] leading-relaxed text-slate-500">
        All parameter values default to modeller assumptions or literature ranges, not verified Bengaluru statistics.
        Use the book icon in the header for full provenance.
      </p>
    </div>
  )
}
