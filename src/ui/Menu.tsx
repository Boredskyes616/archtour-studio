import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'

export type MenuEntry =
  | { label: string; icon?: ReactNode; shortcut?: string; checked?: boolean; disabled?: boolean; onSelect: () => void }
  | 'separator'
  | { heading: string }

export default function Menu({ label, shortcut, entries, align = 'left', className = 'icon-btn', children }: { label: string; shortcut?: string; entries: MenuEntry[]; align?: 'left' | 'right'; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const items = () => Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)') ?? [])
    items()[0]?.focus()
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    // Capture phase, so Escape and arrows do not also reach the editor shortcuts.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); trigger.current?.focus() }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation()
        const list = items(), i = list.indexOf(document.activeElement as HTMLButtonElement)
        list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus()
      }
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey, true) }
  }, [open])
  return <div className="menu" ref={root}>
    <button ref={trigger} type="button" className={`${className} ${open ? 'is-open' : ''}`} aria-label={label} aria-haspopup="menu" aria-expanded={open} data-tip={open ? undefined : label} data-key={shortcut} onClick={() => setOpen(v => !v)}>{children}</button>
    {open && <div className={`menu-list ${align}`} role="menu">
      {entries.map((entry, i) => entry === 'separator' ? <hr key={i}/> : 'heading' in entry ? <div key={i} className="menu-heading">{entry.heading}</div> :
        <button key={i} type="button" role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={entry.checked} disabled={entry.disabled} onClick={() => { setOpen(false); entry.onSelect() }}>
          <span className="menu-icon">{entry.checked ? <Check size={13}/> : entry.icon}</span><span>{entry.label}</span>{entry.shortcut && <kbd>{entry.shortcut}</kbd>}
        </button>)}
    </div>}
  </div>
}
