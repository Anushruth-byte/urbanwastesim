import { useState } from 'react'
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts'
import { Loader2, Sparkles } from 'lucide-react'
import type { Sim } from '../hooks/useSimulator'
import type { ParetoSolution } from '../lib/types'
import { fmtCO2, fmtINR, fmtSigned, fmtTonnes, scenarioColor } from '../lib/format'
import { SectionTitle } from './ui'

const LABEL: Record<string, [string, string]> = {
  collection_efficiency: ['Collection', '%'],
  segregation_efficiency: ['Segregation', '%'],
  composting_capacity_tpd: ['Composting capacity', 't/day'],
  recycling_capacity_tpd: ['Recycling capacity', 't/day'],
  processing_capacity_tpd: ['Processing capacity', 't/day'],
}

const PICKS: { key: 'balanced' | 'least_landfill' | 'least_emissions' | 'cheapest'; label: string }[] = [
  { key: 'balanced', label: 'Best balance' },
  { key: 'least_landfill', label: 'Least landfill' },
  { key: 'least_emissions', label: 'Least emissions' },
  { key: 'cheapest', label: 'Cheapest' },
]

// sequential blue by emissions reduction (third objective); validated ramp steps, dark-surface safe
const blue = (t: number) => ['#184f95', '#256abf', '#3987e5', '#6da7ec', '#9ec5f4'][Math.max(0, Math.min(4, Math.round(t * 4)))]

export function OptimisePanel({ sim }: { sim: Sim }) {
  const [landfillCap, setLandfillCap] = useState(false)
  const [budget, setBudget] = useState<string>('none')
  const { result, running, error, selected } = sim.optim
  const s = sim.focus ? sim.areas[sim.focus] : undefined
  const sols = result?.solutions ?? []
  const sel = sols.find(x => x.id === selected)

  const emImp = sols.map(x => x.improvement.emissions)
  const eLo = Math.min(...emImp, 0), eHi = Math.max(...emImp, 0.01)
  const pts = sols.map(x => ({
    id: x.id, x: x.objectives.landfill / 1000, y: x.objectives.cost / 1e7, sol: x,
    fill: blue((x.improvement.emissions - eLo) / (eHi - eLo || 1)),
  }))
  const refs = [
    ...(result?.baseline ? [{ code: 'S0', name: 'Baseline', x: result.baseline.landfill / 1000, y: result.baseline.cost / 1e7, o: result.baseline }] : []),
    ...(result?.scenario_dominance ?? []).map(d => ({ code: d.code, name: d.name, x: d.objectives.landfill / 1000, y: d.objectives.cost / 1e7, o: d.objectives })),
  ]
  const pickOf = (id: number) => PICKS.find(p => result?.picks?.[p.key] === id)

  return (
    <div className="space-y-4">
      <div>
        <SectionTitle>Find the best strategies</SectionTitle>
        <p className="mb-2 text-[11px] leading-relaxed text-slate-400">
          NSGA-II searches thousands of combinations of collection, segregation and facility capacity for {s?.detail.name}
          {' '}and keeps the plans that cannot be improved on cost, landfill or emissions without worsening another.
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-slate-300">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={landfillCap} onChange={e => setLandfillCap(e.target.checked)} className="accent-blue-500" />
            Stay within landfill allocation
          </label>
          <label className="flex items-center gap-1.5">
            Budget
            <select value={budget} onChange={e => setBudget(e.target.value)}
              className="rounded border border-white/10 bg-slate-900 px-1 py-0.5 text-[11px] text-slate-200 outline-none focus:border-blue-500">
              <option value="none">no limit</option>
              <option value="0">≤ baseline cost</option>
              <option value="10">≤ +10%</option>
              <option value="25">≤ +25%</option>
            </select>
          </label>
        </div>
        <button
          disabled={running || !s}
          onClick={() => sim.runOptimise({ landfill_within_allocation: landfillCap, budget_increase_pct: budget === 'none' ? null : Number(budget) })}
          className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600/90 py-2 text-[12px] font-semibold text-white transition hover:bg-blue-500 disabled:opacity-60">
          {running ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
          {running ? 'Optimising…' : result ? 'Run optimisation again' : 'Run optimisation'}
        </button>
        {error && <div className="mt-2 text-[11px] text-red-300">{error}</div>}
      </div>

      {result && !result.feasible && (
        <div className="rounded-md bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 ring-1 ring-amber-500/30">{result.message}</div>
      )}

      {result?.feasible && (
        <>
          <div>
            <SectionTitle right={<span className="text-[10px] text-slate-500">{sols.length} plans · {result.settings.evaluations.toLocaleString()} evaluated</span>}>
              Trade-off (Pareto front)
            </SectionTitle>
            <ResponsiveContainer width="100%" height={220}>
              <ScatterChart margin={{ top: 8, right: 10, bottom: 14, left: 0 }}>
                <CartesianGrid stroke="#ffffff" strokeOpacity={0.06} />
                <XAxis type="number" dataKey="x" name="Landfill" stroke="#64748b" fontSize={10} tickLine={false} axisLine={false}
                  domain={['auto', 'auto']} tickFormatter={v => `${Math.round(v)}k`}
                  label={{ value: 'Landfill over 10 yr (t) →', position: 'insideBottom', offset: -8, fill: '#64748b', fontSize: 9.5 }} />
                <YAxis type="number" dataKey="y" name="Cost" stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} width={38}
                  domain={['auto', 'auto']} tickFormatter={v => `₹${Math.round(v)}`}
                  label={{ value: 'Cost (₹ Cr)', angle: -90, position: 'insideLeft', offset: 12, fill: '#64748b', fontSize: 9.5 }} />
                <ZAxis range={[46, 46]} />
                <Tooltip cursor={false} content={({ active, payload }) => {
                  if (!active || !payload?.length) return null
                  const d = payload[0].payload as { sol?: ParetoSolution; code?: string; name?: string; o?: { cost: number; landfill: number; emissions: number } }
                  const o = d.sol?.objectives ?? d.o!
                  return (
                    <div className="rounded-md border border-white/10 bg-[#0b1220] px-2.5 py-2 text-[11px] text-slate-300 shadow-xl">
                      <div className="mb-1 font-semibold text-slate-100">{d.sol ? `Plan #${d.sol.id}${pickOf(d.sol.id) ? ` · ${pickOf(d.sol.id)!.label}` : ''}` : `${d.code} · ${d.name}`}</div>
                      <div className="flex justify-between gap-4"><span>Cost</span><span className="tabular-nums text-slate-100">{fmtINR(o.cost)}</span></div>
                      <div className="flex justify-between gap-4"><span>Landfill</span><span className="tabular-nums text-slate-100">{fmtTonnes(o.landfill)}</span></div>
                      <div className="flex justify-between gap-4"><span>Emissions</span><span className="tabular-nums text-slate-100">{fmtCO2(o.emissions)}</span></div>
                      {d.sol && <div className="mt-1 text-[10px] text-slate-500">Click to inspect</div>}
                    </div>
                  )
                }} />
                <Scatter data={pts} isAnimationActive={false} onClick={(d: { payload?: { id: number } }) => d?.payload && sim.selectSolution(d.payload.id)}
                  shape={(raw: unknown) => {
                    const p = raw as { cx: number; cy: number; payload: { id: number; fill: string } }
                    const isSel = p.payload.id === selected
                    const pick = pickOf(p.payload.id)
                    return (
                      <g style={{ cursor: 'pointer' }}>
                        <circle cx={p.cx} cy={p.cy} r={10} fill="transparent" />
                        <circle cx={p.cx} cy={p.cy} r={isSel ? 6 : pick ? 5 : 3.5} fill={p.payload.fill}
                          stroke={isSel ? '#ffffff' : '#0d1424'} strokeWidth={isSel ? 2 : 1.5} />
                      </g>
                    )
                  }} />
                <Scatter data={refs} isAnimationActive={false}
                  shape={(raw: unknown) => {
                    const p = raw as { cx: number; cy: number; payload: { code: string } }
                    return (
                    <g>
                      <rect x={p.cx - 4.5} y={p.cy - 4.5} width={9} height={9} transform={`rotate(45 ${p.cx} ${p.cy})`}
                        fill={p.payload.code === 'S0' ? '#94a3b8' : scenarioColor(p.payload.code)} stroke="#0d1424" strokeWidth={1.5} />
                      <text x={p.cx + 8} y={p.cy + 3.5} fontSize={9.5} fill="#cbd5e1">{p.payload.code}</text>
                    </g>
                    )
                  }} />
              </ScatterChart>
            </ResponsiveContainer>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#3987e5]" />optimised plan (lighter = bigger CO₂ cut)</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rotate-45 bg-slate-400" />S0–S4 for comparison</span>
            </div>
          </div>

          <div>
            <SectionTitle>Recommended plans</SectionTitle>
            <div className="grid grid-cols-2 gap-1.5">
              {PICKS.map(p => {
                const sol = sols[result.picks![p.key]]
                const on = sol?.id === selected
                return (
                  <button key={p.key} onClick={() => sim.selectSolution(sol.id)}
                    className={`rounded-lg px-2.5 py-2 text-left ring-1 transition ${on ? 'bg-blue-600/15 ring-blue-500/50' : 'bg-white/[0.02] ring-white/[0.05] hover:bg-white/[0.05]'}`}>
                    <div className="text-[11.5px] font-medium text-slate-100">{p.label}</div>
                    <div className="mt-0.5 text-[10px] tabular-nums text-slate-400">
                      Landfill <Delta v={sol.improvement.landfill} /> · Cost <Delta v={sol.improvement.cost} />
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {sel && (
            <div className="rounded-lg bg-white/[0.03] p-3 ring-1 ring-white/[0.06]">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12px] font-semibold text-white">Plan #{sel.id}{pickOf(sel.id) ? ` · ${pickOf(sel.id)!.label}` : ''}</span>
                <span className="text-[10px] text-slate-500">vs baseline</span>
              </div>
              <table className="w-full text-[11px] tabular-nums">
                <tbody>
                  {result.decision_keys.map(k => (
                    <tr key={k} className="border-t border-white/[0.05]">
                      <td className="py-1 text-slate-400">{LABEL[k]?.[0] ?? k}</td>
                      <td className="py-1 text-right text-slate-500">{s?.params[k]}</td>
                      <td className="px-1 text-slate-600">→</td>
                      <td className={`py-1 text-right ${Math.abs(sel.decision[k] - (s?.params[k] ?? 0)) > 0.05 ? 'text-blue-200' : 'text-slate-300'}`}>
                        {sel.decision[k].toFixed(1)} <span className="text-[9.5px] text-slate-500">{LABEL[k]?.[1]}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-2 grid grid-cols-3 gap-1 text-center text-[10.5px]">
                {(['cost', 'landfill', 'emissions'] as const).map(k => (
                  <div key={k} className="rounded bg-black/20 py-1">
                    <div className="text-slate-500">{k === 'cost' ? 'Cost' : k === 'landfill' ? 'Landfill' : 'CO₂e'}</div>
                    <Delta v={sel.improvement[k]} big />
                  </div>
                ))}
              </div>
              <button onClick={() => sim.useSolutionAsScenario(sel.id)}
                className="mt-2.5 w-full rounded-md py-1.5 text-[11.5px] font-medium text-violet-100 ring-1 ring-violet-400/40 transition hover:bg-violet-500/15">
                Use as scenario S5 and show on map
              </button>
            </div>
          )}

          {(result.scenario_dominance?.length ?? 0) > 0 && (
            <div>
              <SectionTitle>How the hand-made scenarios compare</SectionTitle>
              <ul className="space-y-1 text-[11px] text-slate-400">
                {result.scenario_dominance!.map(d => (
                  <li key={d.code} className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: scenarioColor(d.code) }} />
                    <span className="text-slate-300">{d.code}</span>
                    <span>{d.dominated_by > 0 ? `beaten on all three goals by ${d.dominated_by} optimised plan${d.dominated_by > 1 ? 's' : ''}` : 'not beaten on all three goals — it is on the front'}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-[10px] leading-relaxed text-slate-500">
            {result.settings.algorithm}, population {result.settings.pop_size}, {result.settings.n_gen} generations, seed {result.settings.seed},
            {' '}{result.settings.runtime_s}s{result.run_id ? ` · run #${result.run_id}` : ''}. Existing capacity and today's efficiencies are lower bounds.
            Results inherit every cost and emission assumption (book icon).
          </p>
        </>
      )}
    </div>
  )
}

function Delta({ v, big }: { v: number; big?: boolean }) {
  // v = improvement fraction (positive = better). Show the change in the metric itself.
  const good = v > 0.0005, bad = v < -0.0005
  return <span className={`${big ? 'text-[12px] font-semibold' : ''} ${good ? 'text-emerald-400' : bad ? 'text-red-400' : 'text-slate-400'}`}>{fmtSigned(-v, 0)}</span>
}
