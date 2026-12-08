import { useState } from 'react'
import { BarChart3, SlidersHorizontal } from 'lucide-react'
import { useSimulator } from './hooks/useSimulator'
import { MapView } from './components/MapView'
import { LeftPanel } from './components/LeftPanel'
import { RightPanel } from './components/RightPanel'
import { SourcesModal } from './components/SourcesModal'

export default function App() {
  const sim = useSimulator()
  const [sources, setSources] = useState(false)
  const [mobile, setMobile] = useState<'map' | 'results' | 'controls'>('map')

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#070b14] text-slate-200">
      <MapView sim={sim} />
      <div className="pointer-events-none absolute inset-0">
        <LeftPanel sim={sim} onSources={() => setSources(true)} mobileOpen={mobile === 'results'} />
        <RightPanel sim={sim} mobileOpen={mobile === 'controls'} />
      </div>

      {sim.bootError && (
        <div className="absolute left-1/2 top-1/2 z-40 w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-red-500/30 bg-[#0d1424] p-5 text-sm shadow-2xl">
          <div className="mb-1 font-semibold text-red-300">Backend unavailable</div>
          <div className="text-slate-300">{sim.bootError}</div>
          <div className="mt-2 text-xs text-slate-500">Start the API: <code className="text-slate-300">cd backend && .venv/bin/uvicorn app.main:app --reload</code></div>
        </div>
      )}

      {/* mobile switcher */}
      <div className="absolute inset-x-0 bottom-2 z-20 flex justify-center md:hidden">
        <div className="flex gap-1 rounded-full border border-white/10 bg-[#0d1424]/95 p-1 shadow-xl">
          {([['results', 'Results', <BarChart3 size={13} key="r" />], ['map', 'Map', null], ['controls', 'Controls', <SlidersHorizontal size={13} key="c" />]] as const).map(([k, l, ic]) => (
            <button key={k} onClick={() => setMobile(k)} className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-xs ${mobile === k ? 'bg-blue-600 text-white' : 'text-slate-400'}`}>{ic}{l}</button>
          ))}
        </div>
      </div>

      {sources && <SourcesModal sim={sim} onClose={() => setSources(false)} />}
    </div>
  )
}
