import { useEffect, useState } from 'react'
import { Dices, Loader2 } from 'lucide-react'
import type { Sim } from '../hooks/useSimulator'
import type { MetricKey, Pct, UncertaintyResponse } from '../lib/types'
import { api } from '../lib/api'
import { STATUS_STYLE, scenarioColor } from '../lib/format'
import { SectionTitle } from './ui'

const METRICS: [MetricKey, string][] = [['landfill', 'Landfill'], ['emissions', 'CO₂e'], ['cost', 'Cost']]

/** improvement p (fraction-of-baseline %, positive = better) shown as a change vs baseline */
const chg = (v: number) => {
  const c = -v
  const t = c.toFixed(0)
  return Number(t) === 0 ? '0%' : `${c > 0 ? '+' : '−'}${Math.abs(c).toFixed(0)}%`
}

function Range({ p }: { p: Pct }) {
  return (
    <div className="leading-tight">
      <div className="text-[12px] font-semibold text-slate-100">{chg(p.p50)}</div>
      <div className="text-[9.5px] text-slate-500">{chg(p.p95)} to {chg(p.p5)}</div>
    </div>
  )
}

export function UncertaintyPanel({ sim }: { sim: Sim }) {
  const s = sim.focus ? sim.areas[sim.focus] : undefined
  const [res, setRes] = useState<UncertaintyResponse | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [driver, setDriver] = useState<MetricKey>('landfill')

  useEffect(() => { setRes(null); setError(null) }, [sim.focus])

  const run = async () => {
    if (!s || !sim.focus) return
    setRunning(true); setError(null)
    try {
      setRes(await api.uncertainty({ area: sim.focus, params: s.params, scenarios: s.scenarios, weights: sim.weights, n: 500 }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[11px] leading-relaxed text-slate-400">
          Re-runs every scenario 500 times with each uncertain input varied around its value:
          ±5% if verified, ±15% from literature, ±30% if an assumption. Shows the likely range instead of one number.
        </p>
        <button onClick={run} disabled={running || !s}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-2 text-[12px] font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50">
          {running ? <Loader2 size={14} className="animate-spin" /> : <Dices size={14} />}
          {running ? 'Running 500 simulations…' : res ? 'Run again' : 'Run uncertainty analysis'}
        </button>
        {error && <div className="mt-2 rounded-md bg-red-500/10 px-2 py-1.5 text-[11px] text-red-300 ring-1 ring-red-500/30">{error}</div>}
      </div>

      {res && (
        <>
          <div>
            <SectionTitle right={<span className="text-[10px] text-slate-500">median, 90% range · vs S0</span>}>Change vs baseline</SectionTitle>
            <table className="w-full text-left tabular-nums">
              <thead>
                <tr className="text-[9.5px] uppercase tracking-wider text-slate-500">
                  <th className="pb-1 font-medium">Scenario</th>
                  {METRICS.map(([k, l]) => <th key={k} className="pb-1 font-medium">{l}</th>)}
                  <th className="pb-1 text-right font-medium">Best</th>
                </tr>
              </thead>
              <tbody>
                {res.scenarios.filter(x => x.code !== 'S0').map(x => (
                  <tr key={x.code} className="border-t border-white/[0.05] align-top">
                    <td className="py-1.5 pr-1">
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                        <span className="h-2 w-2 rounded-full" style={{ background: scenarioColor(x.code) }} />{x.code}
                      </span>
                    </td>
                    {METRICS.map(([k]) => <td key={k} className="py-1.5"><Range p={x.improvement[k]} /></td>)}
                    <td className="py-1.5 text-right text-[11px] text-slate-300">{(100 * x.prob_rank_first).toFixed(0)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1.5 text-[10px] leading-snug text-slate-500">
              “Best” = share of the 500 runs in which the scenario ranks first. Lower landfill, CO₂e and cost are better.
            </p>
          </div>

          <div>
            <SectionTitle right={
              <span className="flex gap-0.5">
                {METRICS.map(([k, l]) => (
                  <button key={k} onClick={() => setDriver(k)}
                    className={`rounded px-1.5 py-0.5 text-[10px] ${driver === k ? 'bg-white/10 text-white' : 'text-slate-500 hover:text-slate-300'}`}>{l}</button>
                ))}
              </span>
            }>What drives the result</SectionTitle>
            <ul className="space-y-1.5">
              {res.drivers[driver].map(d => {
                const st = STATUS_STYLE[d.status]
                return (
                  <li key={d.key} className="text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-slate-300">{d.label}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {st && <span className={`rounded px-1 py-px text-[9px] ring-1 ${st.cls}`}>{st.label}</span>}
                        <span className="w-9 text-right tabular-nums text-slate-400">{d.rho >= 0 ? '+' : '−'}{Math.abs(d.rho).toFixed(2)}</span>
                      </span>
                    </div>
                    <div className="mt-0.5 h-1 rounded bg-white/[0.05]">
                      <div className="h-1 rounded bg-blue-400/70" style={{ width: `${Math.min(100, Math.abs(d.rho) * 100)}%` }} />
                    </div>
                  </li>
                )
              })}
            </ul>
            <p className="mt-1.5 text-[10px] leading-snug text-slate-500">
              Rank correlation with the baseline result (+ raises it, − lowers it). An assumption near the top is the
              most useful number to replace with real data.
            </p>
          </div>
        </>
      )}
    </div>
  )
}
