export const fmtTonnes = (t: number) => {
  const a = Math.abs(t)
  if (a >= 1e6) return `${(t / 1e6).toFixed(2)} Mt`
  if (a >= 1e3) return `${(t / 1e3).toFixed(1)} kt`
  return `${t.toFixed(1)} t`
}

/** INR in crore (1 crore = 1e7) / lakh (1e5) */
export const fmtINR = (v: number) => {
  const a = Math.abs(v)
  if (a >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`
  if (a >= 1e5) return `₹${(v / 1e5).toFixed(1)} L`
  return `₹${Math.round(v).toLocaleString('en-IN')}`
}

export const fmtCO2 = (t: number) => {
  const a = Math.abs(t)
  if (a >= 1e3) return `${(t / 1e3).toFixed(1)} kt CO₂e`
  return `${t.toFixed(0)} t CO₂e`
}

export const fmtPct = (f: number, digits = 1) => `${(f * 100).toFixed(digits)}%`

export const fmtSigned = (f: number, digits = 1) => {
  const t = (f * 100).toFixed(digits)
  if (Number(t) === 0) return `${(0).toFixed(digits)}%`
  return `${f > 0 ? '+' : ''}${t}%`
}

export const fmtNum = (v: number, digits = 1) =>
  Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-IN') : v.toFixed(digits)

/** Fate-of-waste palette: order validated (CVD + normal vision) on the dark surface. Do not reorder. */
export const FATE = [
  { key: 'composted', label: 'Composted', color: '#199e70' },
  { key: 'landfill', label: 'Landfill', color: '#d95926' },
  { key: 'recycled', label: 'Recycled', color: '#3987e5' },
  { key: 'recovered', label: 'Recovered (mixed proc.)', color: '#c98500' },
  { key: 'uncollected', label: 'Uncollected', color: '#d55181' },
] as const

/** Categorical scenario colours: fixed order by scenario code, never by rank. */
export const SCENARIO_COLORS: Record<string, string> = {
  S0: '#3987e5',
  S1: '#d95926',
  S2: '#199e70',
  S3: '#c98500',
  S4: '#d55181',
  S5: '#9085e9',
}
export const scenarioColor = (code: string) => SCENARIO_COLORS[code] ?? '#9b9a93'

export const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  verified: { label: 'Verified', cls: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30' },
  literature: { label: 'Literature', cls: 'bg-sky-500/15 text-sky-300 ring-sky-400/30' },
  assumption: { label: 'Assumption', cls: 'bg-amber-500/15 text-amber-300 ring-amber-400/30' },
  synthetic: { label: 'Synthetic', cls: 'bg-fuchsia-500/15 text-fuchsia-300 ring-fuchsia-400/30' },
  osm_unverified: { label: 'OSM-tagged · unverified', cls: 'bg-slate-500/20 text-slate-300 ring-slate-400/30' },
  hypothetical: { label: 'Hypothetical', cls: 'bg-violet-500/15 text-violet-300 ring-violet-400/30' },
}
