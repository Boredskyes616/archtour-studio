import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useEditor } from '../store'

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { label: string; shortcut?: string; active?: boolean }
export function IconButton({ label, shortcut, active, className = '', children, ...rest }: IconButtonProps) {
  return <button type="button" {...rest} className={`icon-btn ${active ? 'is-active' : ''} ${className}`} aria-label={label} aria-pressed={active} data-tip={label} data-key={shortcut}>{children}</button>
}

export function Section({ title, meta, action, defaultOpen = true, children }: { title: string; meta?: ReactNode; action?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  return <section className="section">
    <header className="section-head">
      <button type="button" className="section-toggle" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        <ChevronRight size={12} className={open ? 'rot' : ''}/><span>{title}</span>{meta !== undefined && <em>{meta}</em>}
      </button>
      {action}
    </header>
    {open && <div className="section-body">{children}</div>}
  </section>
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="row"><span className="row-label">{label}</span><div className="row-control">{children}</div></div>
}

/** Numeric field: type and press Enter, use arrow keys, or drag the prefix to scrub. */
export function NumberField({ label, prefix, value, step = 0.1, min = -Infinity, max = Infinity, precision = 2, onChange }: { label: string; prefix?: string; value: number; step?: number; min?: number; max?: number; precision?: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const drag = useRef<{ x: number; value: number } | null>(null)
  const { beginEdit, endEdit } = useEditor.getState()
  const clamp = (v: number) => Math.min(max, Math.max(min, Number(v.toFixed(4))))
  const commit = () => {
    if (draft === null) return
    const next = Number(draft)
    if (draft.trim() !== '' && Number.isFinite(next) && draft !== value.toFixed(precision)) onChange(clamp(next))
    setDraft(null)
  }
  const stopDrag = () => { if (drag.current) { drag.current = null; endEdit() } }
  useEffect(() => stopDrag, [])
  return <div className="num">
    {prefix && <span className="num-prefix" aria-hidden
      onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, value }; beginEdit() }}
      onPointerMove={e => { if (drag.current) onChange(clamp(drag.current.value + Math.round((e.clientX - drag.current.x) / 3) * step)) }}
      onPointerUp={stopDrag} onPointerCancel={stopDrag}>{prefix}</span>}
    <input aria-label={label} inputMode="decimal" value={draft ?? value.toFixed(precision)}
      onFocus={e => e.currentTarget.select()}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') commit()
        else if (e.key === 'Escape') setDraft(null)
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setDraft(null); onChange(clamp(value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1))) }
      }}/>
  </div>
}

export function Slider({ label, value, min, max, step, format, onChange }: { label: string; value: number; min: number; max: number; step: number; format?: (v: number) => string; onChange: (value: number) => void }) {
  const { beginEdit, endEdit } = useEditor.getState()
  return <Row label={label}>
    <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
      style={{ '--fill': `${Math.min(100, Math.max(0, (value - min) / (max - min) * 100))}%` } as React.CSSProperties}
      onPointerDown={beginEdit} onPointerUp={endEdit} onPointerCancel={endEdit} onBlur={endEdit}
      onChange={e => onChange(Number(e.target.value))}/>
    <output>{format ? format(value) : value.toFixed(2)}</output>
  </Row>
}

export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void }) {
  return <select className="select" aria-label={label} value={value} onChange={e => onChange(e.target.value as T)}>
    {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
  </select>
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="toggle"><span>{label}</span><input type="checkbox" role="switch" checked={checked} onChange={e => onChange(e.target.checked)}/></label>
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const { beginEdit, endEdit } = useEditor.getState()
  return <Row label={label}>
    <label className="color">
      <input type="color" aria-label={label} value={value} onFocus={beginEdit} onBlur={endEdit} onChange={e => onChange(e.target.value)}/>
      <span>{value.replace('#', '').toUpperCase()}</span>
    </label>
  </Row>
}
