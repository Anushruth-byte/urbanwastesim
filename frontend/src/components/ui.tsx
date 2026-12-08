import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { STATUS_STYLE } from '../lib/format'

export function Panel({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-white/[0.07] bg-[#0d1424]/92 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.7)] backdrop-blur-md ${className}`}>
      {children}
    </div>
  )
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-400">{children}</h3>
      {right}
    </div>
  )
}

export function Collapsible({ title, defaultOpen = false, badge, children }: { title: string; defaultOpen?: boolean; badge?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="border-t border-white/[0.06]">
      <button onClick={() => setOpen(o => !o)} className="flex w-full items-center justify-between px-4 py-2.5 text-left text-[12px] font-medium text-slate-200 transition hover:bg-white/[0.03]">
        <span className="flex items-center gap-2">{title}{badge}</span>
        <ChevronDown size={14} className={`text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="px-4 pb-3">{children}</div>}
    </div>
  )
}

export function StatusBadge({ status, compact = false }: { status: string; compact?: boolean }) {
  const s = STATUS_STYLE[status] ?? STATUS_STYLE.assumption
  return (
    <span className={`inline-flex items-center rounded px-1.5 py-[1px] text-[9.5px] font-medium ring-1 ring-inset ${s.cls}`}>
      {compact ? s.label[0] : s.label}
    </span>
  )
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="grid rounded-lg bg-black/30 p-0.5 ring-1 ring-white/[0.06]" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map(o => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2 py-1.5 text-[11.5px] font-medium transition ${value === o.value ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Check({ checked, onChange, label, disabled, hint, swatch }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; hint?: string; swatch?: string }) {
  return (
    <label className={`group flex items-center gap-2 py-[3px] text-[12px] ${disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'}`} title={hint}>
      <input type="checkbox" className="peer sr-only" checked={checked && !disabled} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      <span className="grid h-3.5 w-3.5 place-items-center rounded-[4px] border border-slate-600 bg-slate-900 transition peer-checked:border-blue-500 peer-checked:bg-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400">
        {checked && !disabled && <svg viewBox="0 0 10 10" className="h-2.5 w-2.5"><path d="M2 5.2 4.2 7.2 8 3" stroke="white" strokeWidth="1.6" fill="none" /></svg>}
      </span>
      {swatch && <span className="h-2 w-2 rounded-full" style={{ background: swatch }} />}
      <span className="flex-1 text-slate-300 group-hover:text-slate-100">{label}</span>
      {hint && <span className="text-[9.5px] text-slate-500">{hint}</span>}
    </label>
  )
}

export function Bar({ value, max }: { value: number; max: number }) {
  // horizontal improvement bar centred at 0; green = improvement, red = deterioration
  const pct = max > 0 ? Math.min(1, Math.abs(value) / max) * 50 : 0
  const good = value >= 0
  return (
    <div className="relative h-1.5 w-full rounded-full bg-white/[0.06]">
      <div className="absolute left-1/2 top-[-2px] h-[10px] w-px bg-slate-600" />
      <div
        className={`absolute top-0 h-1.5 rounded-full ${good ? 'bg-emerald-500' : 'bg-red-500'}`}
        style={good ? { left: '50%', width: `${pct}%` } : { right: '50%', width: `${pct}%` }}
      />
    </div>
  )
}
