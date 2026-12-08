import { X } from 'lucide-react'
import type { Sim } from '../hooks/useSimulator'
import { StatusBadge } from './ui'

export function SourcesModal({ sim, onClose }: { sim: Sim; onClose: () => void }) {
  const s = sim.focus ? sim.areas[sim.focus] : undefined
  if (!s) return null
  const prov = s.detail.provenance ?? {}
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="uws-scroll max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-white/10 bg-[#0d1424] p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-white">Data sources & assumptions — {s.detail.name}</h2>
            <p className="text-[11px] text-slate-400">Every input is labelled: verified data, literature-derived, modeller assumption, or synthetic.</p>
          </div>
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-white/5 hover:text-white"><X size={16} /></button>
        </div>

        <h3 className="mb-1.5 mt-4 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-400">Geographic layer</h3>
        <div className="space-y-1.5">
          {Object.entries(prov).map(([k, p]) => (
            <div key={k} className="rounded-md bg-white/[0.03] px-3 py-2 text-[11.5px] ring-1 ring-white/[0.05]">
              <div className="flex items-center gap-2">
                <span className="font-medium capitalize text-slate-100">{k.replace(/_/g, ' ')}</span>
                {p.status && <StatusBadge status={p.status} />}
                {p.retrieved && <span className="text-[10px] text-slate-500">retrieved {p.retrieved}</span>}
                {p.licence && <span className="text-[10px] text-slate-500">{p.licence}</span>}
              </div>
              {p.source && <div className="text-slate-300">{p.source}</div>}
              {p.method && <div className="text-slate-400">Method: {p.method}</div>}
              {p.note && <div className="text-slate-500">{p.note}</div>}
            </div>
          ))}
          <div className="rounded-md bg-white/[0.03] px-3 py-2 text-[11.5px] ring-1 ring-white/[0.05]">
            <div className="flex items-center gap-2"><span className="font-medium text-slate-100">Basemap</span><StatusBadge status="verified" /></div>
            <div className="text-slate-300">© OpenStreetMap contributors (ODbL), vector tiles © CARTO. Geographic reference only — not a source of waste statistics.</div>
          </div>
        </div>

        <h3 className="mb-1.5 mt-5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-400">Simulation parameters</h3>
        <table className="w-full text-[11px]">
          <thead><tr className="text-left text-slate-500"><th className="py-1 font-medium">Parameter</th><th className="font-medium">Default</th><th className="font-medium">Status</th><th className="font-medium">Source / note</th></tr></thead>
          <tbody>
            {s.detail.parameters.map(p => (
              <tr key={p.key} className="border-t border-white/[0.05] align-top">
                <td className="py-1.5 pr-2 text-slate-200">{p.label}<div className="text-[9.5px] text-slate-500">{p.group}</div></td>
                <td className="whitespace-nowrap pr-2 tabular-nums text-slate-300">{p.default} {p.unit}</td>
                <td className="pr-2"><StatusBadge status={p.status} /></td>
                <td className="text-slate-400">{p.source}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3 className="mb-1.5 mt-5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-400">Limitations</h3>
        <ul className="list-disc space-y-1 pl-5 text-[11.5px] text-slate-400">
          <li>No verified ward-level population or waste statistics are loaded yet; population is a placeholder.</li>
          <li>Emission factors are simplified per-tonne values; landfill CH₄ should be replaced by an IPCC First-Order-Decay model.</li>
          <li>Spatial distribution of waste within the ward is a proxy (OSM building floor area); OSM coverage may be incomplete.</li>
          <li>Facility capacities are area-level totals; the map facilities do not yet constrain the simulation.</li>
        </ul>
      </div>
    </div>
  )
}
