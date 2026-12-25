import { useEffect, useRef, type ReactNode } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { IconButton } from '../ui/controls'

function Dialog({ title, className, actions, onClose, children }: { title: string; className: string; actions?: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal() }, [])
  return <dialog ref={ref} className={`dialog ${className}`} aria-label={title} onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="dialog-head"><strong>{title}</strong><div>{actions}<IconButton label="Close" shortcut="Esc" onClick={onClose}><X size={14}/></IconButton></div></div>
    {children}
  </dialog>
}

const SHORTCUTS: Array<[string, Array<[string, string]>]> = [
  ['Tools', [['Select','V'],['Move','W'],['Rotate','E'],['Scale','R'],['Toggle snapping','S']]],
  ['View', [['Frame selection','F'],['Reset / top / front / right','1 2 3 4'],['Toggle grid','G'],['Show or hide selection','H'],['Deselect','Esc'],['Search objects','/']]],
  ['Project', [['Undo','Ctrl Z'],['Redo','Ctrl Shift Z'],['Save','Ctrl S'],['Open','Ctrl O'],['Import model','Ctrl I'],['Preview tour','P'],['This panel','?']]],
]
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return <Dialog title="Keyboard shortcuts" className="shortcuts" onClose={onClose}>
    <div className="shortcut-grid">{SHORTCUTS.map(([group, list]) => <div key={group}><h4>{group}</h4>{list.map(([name, key]) => <p key={name}><span>{name}</span><kbd>{key}</kbd></p>)}</div>)}</div>
    <p className="hint pad">On macOS use ⌘ in place of Ctrl. Drag to orbit, right-drag to pan, scroll to zoom. Double-click a mesh to select it inside its model.</p>
  </Dialog>
}

export function PreviewDialog({ html, onRestart, onClose }: { html: string; onRestart: () => void; onClose: () => void }) {
  return <Dialog title="Tour preview" className="preview" onClose={onClose} actions={<IconButton label="Restart from player start" onClick={onRestart}><RotateCcw size={14}/></IconButton>}>
    <div className="preview-stage"><iframe title="Visitor tour preview" onLoad={e => e.currentTarget.contentWindow?.focus()} sandbox="allow-scripts allow-popups" srcDoc={html}/></div>
  </Dialog>
}
