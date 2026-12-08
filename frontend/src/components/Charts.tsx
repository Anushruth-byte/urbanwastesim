import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Sankey, Tooltip, XAxis, YAxis,
} from 'recharts'
import type { ScenarioResult } from '../lib/types'
import { FATE, fmtTonnes, scenarioColor } from '../lib/format'

const AXIS = { stroke: '#64748b', fontSize: 10, tickLine: false, axisLine: false } as const
const GRID = { stroke: '#ffffff', strokeOpacity: 0.06, vertical: false } as const

function TipBox({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="min-w-[160px] rounded-md border border-white/10 bg-[#0b1220] px-2.5 py-2 text-[11px] shadow-xl">
      <div className="mb-1 font-semibold text-slate-100">{title}</div>
      {rows.map(r => (
        <div key={r.label} className="flex items-center justify-between gap-3 text-slate-300">
          <span className="flex items-center gap-1.5">{r.color && <span className="h-2 w-2 rounded-sm" style={{ background: r.color }} />}{r.label}</span>
          <span className="tabular-nums text-slate-100">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

/** Fate of all generated waste over the horizon, per scenario (stacked, sums to generated). */
export function FateChart({ scenarios }: { scenarios: ScenarioResult[] }) {
  const data = scenarios.map(s => ({ code: s.code, name: s.name, ...Object.fromEntries(FATE.map(f => [f.key, s.result.totals[f.key]])) }))
  return (
    <ResponsiveContainer width="100%" height={190}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 0 }} barCategoryGap={6}>
        <CartesianGrid {...GRID} horizontal={false} vertical />
        <XAxis type="number" {...AXIS} tickFormatter={v => fmtTonnes(v)} />
        <YAxis type="category" dataKey="code" {...AXIS} width={26} />
        <Tooltip
          cursor={{ fill: '#ffffff', fillOpacity: 0.04 }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null
            const d = payload[0].payload as Record<string, number | string>
            const total = FATE.reduce((a, f) => a + Number(d[f.key]), 0)
            return <TipBox title={`${d.code} · ${d.name}`} rows={FATE.map(f => ({ label: f.label, color: f.color, value: `${fmtTonnes(Number(d[f.key]))} · ${((100 * Number(d[f.key])) / total).toFixed(0)}%` }))} />
          }}
        />
        <Legend iconType="square" iconSize={8} wrapperStyle={{ fontSize: 10, color: '#94a3b8', paddingTop: 4 }} />
        {FATE.map((f, i) => (
          <Bar key={f.key} dataKey={f.key} name={f.label} stackId="a" fill={f.color} stroke="#0d1424" strokeWidth={2}
            radius={i === FATE.length - 1 ? [0, 4, 4, 0] : 0} isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Cumulative landfill vs. the allocated landfill capacity. */
export function LandfillChart({ scenarios, capacity }: { scenarios: ScenarioResult[]; capacity: number }) {
  const years = scenarios[0]?.result.years.length ?? 0
  const data = Array.from({ length: years }, (_, i) => ({
    year: i + 1, ...Object.fromEntries(scenarios.map(s => [s.code, s.result.years[i].landfill_cumulative])),
  }))
  return (
    <ResponsiveContainer width="100%" height={170}>
      <LineChart data={data} margin={{ top: 6, right: 10, bottom: 0, left: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="year" {...AXIS} tickFormatter={v => `Y${v}`} />
        <YAxis {...AXIS} width={36} tickFormatter={v => (v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`)} label={{ value: "t", angle: 0, position: "insideTopLeft", fill: "#64748b", fontSize: 9, dy: -4 }} />
        <ReferenceLine y={capacity} stroke="#cbd5e1" strokeDasharray="4 4" strokeOpacity={0.6}
          label={{ value: 'Allocated capacity', fill: '#94a3b8', fontSize: 9, position: 'insideTopLeft' }} />
        <Tooltip
          cursor={{ stroke: '#94a3b8', strokeOpacity: 0.4 }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <TipBox title={`Year ${label} · cumulative landfill`} rows={scenarios.map(s => ({
                label: `${s.code} ${s.name}`, color: scenarioColor(s.code),
                value: fmtTonnes(Number((payload[0].payload as Record<string, number>)[s.code])),
              }))} />
            ) : null}
        />
        <Legend iconType="plainline" iconSize={10} wrapperStyle={{ fontSize: 10, color: '#94a3b8' }} />
        {scenarios.map(s => (
          <Line key={s.code} dataKey={s.code} stroke={scenarioColor(s.code)} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#0d1424' }} isAnimationActive={false} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  )
}

const NODE_COLORS: Record<string, string> = {
  Generated: '#94a3b8', Collected: '#60a5fa', Uncollected: '#d55181', 'Wet (seg.)': '#199e70', 'Dry (seg.)': '#3987e5',
  Mixed: '#64748b', Composting: '#199e70', Recycling: '#3987e5', Processing: '#c98500',
  Composted: '#199e70', Recycled: '#3987e5', Recovered: '#c98500', Landfill: '#d95926',
}

const TERMINAL = new Set(['Uncollected', 'Composted', 'Recycled', 'Recovered', 'Landfill'])

/** Mass-balance Sankey of year-1 daily flows for one scenario. */
export function MassBalanceSankey({ scenario }: { scenario: ScenarioResult }) {
  const f = scenario.result.first_year_daily
  const names = ['Generated', 'Collected', 'Uncollected', 'Wet (seg.)', 'Dry (seg.)', 'Mixed', 'Composting', 'Recycling', 'Processing', 'Composted', 'Recycled', 'Recovered', 'Landfill']
  const ix = (n: string) => names.indexOf(n)
  const raw: [string, string, number][] = [
    ['Generated', 'Collected', f.collected], ['Generated', 'Uncollected', f.uncollected],
    ['Collected', 'Wet (seg.)', f.segregated_organic], ['Collected', 'Dry (seg.)', f.segregated_recyclable], ['Collected', 'Mixed', f.mixed_initial],
    ['Wet (seg.)', 'Composting', f.compost_input], ['Wet (seg.)', 'Mixed', f.organic_overflow],
    ['Dry (seg.)', 'Recycling', f.recycling_input], ['Dry (seg.)', 'Mixed', f.recyclable_overflow],
    ['Mixed', 'Processing', f.processing_input], ['Mixed', 'Landfill', f.mixed_unprocessed],
    ['Composting', 'Composted', f.composted], ['Composting', 'Landfill', f.compost_rejects],
    ['Recycling', 'Recycled', f.recycled], ['Recycling', 'Landfill', f.recycling_rejects],
    ['Processing', 'Recovered', f.recovered], ['Processing', 'Landfill', f.processing_rejects],
  ]
  const links = raw.filter(([, , v]) => v > 1e-4).map(([s, t, v]) => ({ source: ix(s), target: ix(t), value: v }))
  const used = new Set(links.flatMap(l => [l.source, l.target]))
  // keep indices stable: Sankey needs every node referenced; unused nodes get dropped by remapping
  const keep = names.map((_, i) => i).filter(i => used.has(i))
  const remap = new Map(keep.map((old, i) => [old, i]))
  const data = {
    nodes: keep.map(i => ({ name: names[i] })),
    links: links.map(l => ({ ...l, source: remap.get(l.source)!, target: remap.get(l.target)! })),
  }
  return (
    <ResponsiveContainer width="100%" height={250}>
      <Sankey
        data={data}
        nodePadding={14}
        nodeWidth={10}
        margin={{ top: 6, right: 96, bottom: 6, left: 2 }}
        link={{ stroke: '#60a5fa', strokeOpacity: 0.18 }}
        node={(props: { x: number; y: number; width: number; height: number; payload: { name: string; value: number } }) => {
          const { x, y, width, height, payload } = props
          const terminal = TERMINAL.has(payload.name)
          const cx = x + width + 4
          const cy = y + height / 2
          return (
            <g>
              <rect x={x} y={y} width={width} height={Math.max(height, 1)} rx={2} fill={NODE_COLORS[payload.name] ?? '#94a3b8'} />
              {terminal ? (
                <text x={cx} y={cy} dy="0.35em" fontSize={9.5} fill="#cbd5e1">
                  {payload.name} <tspan fill="#64748b">{payload.value.toFixed(1)} t/d</tspan>
                </text>
              ) : height > 34 ? (
                // intermediate nodes: vertical label beside the node so it doesn't collide with the next column
                <text x={cx + 4} y={cy} fontSize={9} fill="#94a3b8" textAnchor="middle" transform={`rotate(-90 ${cx + 4} ${cy})`}>
                  {payload.name}
                </text>
              ) : null}
            </g>
          )
        }}
      >
        <Tooltip
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null
            const p = payload[0] as unknown as { name: string; value: number; payload: { source?: { name: string }; target?: { name: string }; name?: string } }
            const title = p.payload.source ? `${p.payload.source.name} → ${p.payload.target?.name}` : (p.payload.name ?? p.name)
            return <TipBox title={title} rows={[{ label: 'Year-1 flow', value: `${Number(p.value).toFixed(2)} t/day` }, { label: 'Share of generated', value: `${((100 * Number(p.value)) / f.generated).toFixed(1)}%` }]} />
          }}
        />
      </Sankey>
    </ResponsiveContainer>
  )
}
