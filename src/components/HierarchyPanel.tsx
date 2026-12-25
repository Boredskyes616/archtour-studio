import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type * as THREE from 'three'
import { Box, ChevronRight, Component, Eye, EyeOff, FileUp, Globe, Lightbulb, Plus, Search, Sun, UserRound, X } from 'lucide-react'
import { useEditor } from '../store'
import { nodeName } from '../visibility'
import { IconButton } from '../ui/controls'
import Menu, { type MenuEntry } from '../ui/Menu'

function TreeRow({ depth, icon, name, selected, hidden, expandable, expanded, onToggle, onSelect, onVisibility, visible }: {
  depth: number; icon: ReactNode; name: string; selected: boolean; hidden?: boolean
  expandable?: boolean; expanded?: boolean; onToggle?: () => void; onSelect: () => void; onVisibility?: () => void; visible?: boolean
}) {
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => { if (selected) row.current?.scrollIntoView({ block: 'nearest' }) }, [selected])
  return <div ref={row} role="treeitem" aria-selected={selected} aria-expanded={expandable ? expanded : undefined} className={`tree-row ${selected ? 'is-selected' : ''} ${hidden ? 'is-hidden' : ''}`} style={{ paddingLeft: 6 + depth * 12 }}>
    {expandable
      ? <button type="button" className="chevron" aria-label={`${expanded ? 'Collapse' : 'Expand'} ${name}`} onClick={onToggle}><ChevronRight size={12} className={expanded ? 'rot' : ''}/></button>
      : <span className="chevron"/>}
    <button type="button" className="tree-label" onClick={onSelect} onDoubleClick={onToggle}
      onKeyDown={e => { if (expandable && ((e.key === 'ArrowRight' && !expanded) || (e.key === 'ArrowLeft' && expanded))) { e.preventDefault(); onToggle?.() } }}>
      {icon}<span>{name}</span>
    </button>
    {onVisibility && <IconButton className="tree-eye" label={visible ? 'Hide' : 'Show'} onClick={onVisibility}>{visible ? <Eye size={13}/> : <EyeOff size={13}/>}</IconButton>}
  </div>
}

export default function HierarchyPanel({ addEntries, onImport, showPlayer, onTogglePlayer }: { addEntries: MenuEntry[]; onImport: () => void; showPlayer: boolean; onTogglePlayer: () => void }) {
  const items = useEditor(s => s.items), lights = useEditor(s => s.lights), selection = useEditor(s => s.selection)
  const select = useEditor(s => s.select), toggleVisibility = useEditor(s => s.toggleVisibility), toggleNodeVisibility = useEditor(s => s.toggleNodeVisibility)
  useEditor(s => s.revision)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const needle = query.trim().toLowerCase()
  const toggle = (id: string) => setOpen(prev => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next })

  // Newly imported or opened models start expanded one level.
  const seen = useRef(new Set<string>())
  useEffect(() => {
    const fresh = items.filter(i => !seen.current.has(i.object.uuid))
    if (!fresh.length) return
    fresh.forEach(i => seen.current.add(i.object.uuid))
    setOpen(prev => new Set([...prev, ...fresh.map(i => i.object.uuid)]))
  }, [items])

  // Reveal a node picked in the viewport.
  useEffect(() => {
    if (selection?.type !== 'object' || !selection.nodeId) return
    const root = items.find(i => i.id === selection.itemId)?.object
    let node = root?.getObjectByProperty('uuid', selection.nodeId)?.parent
    const ancestors: string[] = []
    while (node && root) { ancestors.push(node.uuid); if (node === root) break; node = node.parent }
    setOpen(prev => new Set([...prev, ...ancestors]))
  }, [selection, items])

  // While searching, keep matches and every ancestor of a match.
  const matches = useMemo(() => {
    if (!needle) return null
    const keep = new Set<string>()
    const walk = (node: THREE.Object3D, name: string): boolean => {
      let hit = name.toLowerCase().includes(needle)
      for (const child of node.children) hit = walk(child, nodeName(child)) || hit
      if (hit) keep.add(node.uuid)
      return hit
    }
    items.forEach(item => walk(item.object, item.name))
    return keep
  }, [items, needle])

  const renderNode = (node: THREE.Object3D, itemId: string, depth: number): ReactNode => {
    if (matches && !matches.has(node.uuid)) return null
    const expandable = node.children.length > 0
    const expanded = matches ? true : open.has(node.uuid)
    const name = nodeName(node)
    return <div key={node.uuid} role="none">
      <TreeRow depth={depth} name={name} icon={expandable ? <Component size={13}/> : <Box size={13}/>}
        selected={selection?.type === 'object' && selection.itemId === itemId && selection.nodeId === node.uuid}
        hidden={!node.visible} visible={node.visible} expandable={expandable} expanded={expanded}
        onToggle={expandable ? () => toggle(node.uuid) : undefined}
        onSelect={() => select({ type: 'object', itemId, nodeId: node.uuid })}
        onVisibility={() => toggleNodeVisibility(node)}/>
      {expanded && node.children.map(child => renderNode(child, itemId, depth + 1))}
    </div>
  }
  const shows = (name: string) => !needle || name.toLowerCase().includes(needle)
  const shownLights = lights.filter(l => shows(l.name))
  const shownItems = items.filter(i => !matches || matches.has(i.object.uuid))

  return <aside className="panel left" aria-label="Scene hierarchy">
    <div className="panel-head">
      <span className="panel-title">Objects</span>
      <Menu label="Add to scene" entries={addEntries} align="right"><Plus size={15}/></Menu>
    </div>
    <div className="search">
      <Search size={13}/>
      <input value={query} placeholder="Search" aria-label="Search scene objects" onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { setQuery(''); e.currentTarget.blur() } }} id="scene-search"/>
      {query && <IconButton label="Clear search" onClick={() => setQuery('')}><X size={12}/></IconButton>}
    </div>
    <div className="tree" role="tree">
      {shows('Scene settings') && <TreeRow depth={0} name="Scene settings" icon={<Globe size={13}/>} selected={!selection} onSelect={() => select(null)}/>}
      {shows('Player start') && <TreeRow depth={0} name="Player start" icon={<UserRound size={13}/>} selected={selection?.type === 'spawn'} onSelect={() => select({ type: 'spawn' })} visible={showPlayer} onVisibility={onTogglePlayer}/>}
      {shownLights.map(light => <TreeRow key={light.id} depth={0} name={light.name} icon={light.kind === 'directional' ? <Sun size={13}/> : <Lightbulb size={13}/>} selected={selection?.type === 'light' && selection.id === light.id} onSelect={() => select({ type: 'light', id: light.id })}/>)}
      {shownItems.length > 0 && <div className="tree-divider"/>}
      {shownItems.map(item => {
        const expanded = matches ? true : open.has(item.object.uuid)
        const expandable = item.object.children.length > 0
        return <div key={item.id} role="none">
          <TreeRow depth={0} name={item.name} icon={<Component size={13}/>} hidden={!item.visible} visible={item.visible}
            selected={selection?.type === 'object' && selection.itemId === item.id && !selection.nodeId}
            expandable={expandable} expanded={expanded} onToggle={() => toggle(item.object.uuid)}
            onSelect={() => select({ type: 'object', itemId: item.id, nodeId: null })}
            onVisibility={() => toggleVisibility(item.id)}/>
          {expanded && item.object.children.map(child => renderNode(child, item.id, 1))}
        </div>
      })}
      {needle && !shownItems.length && !shownLights.length && !shows('Scene settings') && !shows('Player start') && <p className="hint pad">Nothing matches “{query}”.</p>}
      {!needle && !items.length && <div className="pad">
        <p className="hint">No models yet.</p>
        <button type="button" className="btn block" onClick={onImport}><FileUp size={13}/>Import GLB / GLTF</button>
      </div>}
    </div>
  </aside>
}
