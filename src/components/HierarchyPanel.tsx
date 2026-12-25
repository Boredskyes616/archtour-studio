import { useEffect, useMemo, useRef, useState, type ReactNode, type MouseEvent, type DragEvent } from 'react'
import type * as THREE from 'three'
import { Box, Camera, ChevronRight, Component, Copy, Eye, EyeOff, FileUp, Globe, Lightbulb, Plus, Search, Sun, Trash2, Pencil, CornerDownRight, Focus, UserRound, X } from 'lucide-react'
import { useEditor } from '../store'
import { nodeName } from '../visibility'
import { IconButton } from '../ui/controls'
import Menu, { type MenuEntry } from '../ui/Menu'

type ObjectTarget = { itemId:string; nodeId:string|null }
type ContextState = ObjectTarget & { x:number; y:number; priorSelection?:ObjectTarget }

function TreeRow({ depth, icon, name, selected, hidden, expandable, expanded, onToggle, onSelect, onVisibility, visible, onContextMenu, onRename, draggable, onDragStart, onDragOver, onDragLeave, onDrop }: {
  depth:number; icon:ReactNode; name:string; selected:boolean; hidden?:boolean
  expandable?:boolean; expanded?:boolean; onToggle?:()=>void; onSelect:()=>void; onVisibility?:()=>void; visible?:boolean
  onContextMenu?:(event:MouseEvent)=>void; onRename?:()=>void; draggable?:boolean; onDragStart?:(event:DragEvent)=>void; onDragOver?:(event:DragEvent)=>void; onDragLeave?:(event:DragEvent)=>void; onDrop?:(event:DragEvent)=>void
}) {
  const row=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(selected)row.current?.scrollIntoView({block:'nearest'})},[selected])
  return <div ref={row} role="treeitem" aria-selected={selected} aria-expanded={expandable?expanded:undefined}
    className={`tree-row ${selected?'is-selected':''} ${hidden?'is-hidden':''}`}
    style={{paddingLeft:6+depth*12}} onContextMenu={onContextMenu} draggable={draggable} onDragStart={onDragStart} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
    {expandable
      ? <button type="button" className="chevron" aria-label={`${expanded?'Collapse':'Expand'} ${name}`} onClick={onToggle}><ChevronRight size={12} className={expanded?'rot':''}/></button>
      : <span className="chevron"/>}
    <button type="button" className="tree-label" onClick={onSelect} onDoubleClick={onRename}
      onKeyDown={e=>{if(expandable&&((e.key==='ArrowRight'&&!expanded)||(e.key==='ArrowLeft'&&expanded))){e.preventDefault();onToggle?.()}if((e.key==='F2'||e.key==='Enter'&&e.shiftKey)&&onRename){e.preventDefault();onRename()}}}>
      {icon}<span>{name}</span>
    </button>
    {onVisibility&&<IconButton className="tree-eye" label={visible?'Hide':'Show'} onClick={onVisibility}>{visible?<Eye size={13}/>:<EyeOff size={13}/>}</IconButton>}
  </div>
}

export default function HierarchyPanel({addEntries,onImport,showPlayer,onTogglePlayer,onFrameSelection}:{addEntries:MenuEntry[];onImport:()=>void;showPlayer:boolean;onTogglePlayer:()=>void;onFrameSelection:()=>void}) {
  const items=useEditor(s=>s.items),lights=useEditor(s=>s.lights),selection=useEditor(s=>s.selection)
  const select=useEditor(s=>s.select),toggleVisibility=useEditor(s=>s.toggleVisibility),toggleNodeVisibility=useEditor(s=>s.toggleNodeVisibility)
  const renameObject=useEditor(s=>s.renameObject),deleteObject=useEditor(s=>s.deleteObject),duplicateObject=useEditor(s=>s.duplicateObject),reparentObject=useEditor(s=>s.reparentObject)
  useEditor(s=>s.revision)
  const [query,setQuery]=useState('')
  const [open,setOpen]=useState<Set<string>>(()=>new Set())
  const [context,setContext]=useState<ContextState|null>(null)
  const [renaming,setRenaming]=useState<ObjectTarget|null>(null)
  const [renameValue,setRenameValue]=useState('')
  const renameInput=useRef<HTMLInputElement>(null)
  const needle=query.trim().toLowerCase()
  const toggle=(id:string)=>setOpen(prev=>{const next=new Set(prev);next.has(id)?next.delete(id):next.add(id);return next})
  const beginRename=(target:ObjectTarget,name:string)=>{setRenaming(target);setRenameValue(name);setContext(null);requestAnimationFrame(()=>renameInput.current?.select())}
  const finishRename=(commit:boolean)=>{if(commit&&renaming)renameObject(renaming.itemId,renaming.nodeId,renameValue);setRenaming(null)}
  const showContext=(event:MouseEvent,target:ObjectTarget)=>{event.preventDefault();event.stopPropagation();const priorSelection=selection?.type==='object'?{itemId:selection.itemId,nodeId:selection.nodeId}:undefined;select({type:'object',...target});setContext({ ...target,priorSelection,x:Math.max(4,Math.min(event.clientX,window.innerWidth-210)),y:Math.max(4,Math.min(event.clientY,window.innerHeight-250)) })}
  const startDrag=(event:DragEvent,target:ObjectTarget)=>{if(!target.nodeId)return;event.dataTransfer.setData('application/x-archtour-node',JSON.stringify(target));event.dataTransfer.effectAllowed='move'}
  const dragOver=(event:DragEvent)=>{event.preventDefault();event.dataTransfer.dropEffect='move';event.currentTarget.classList.add('drag-over')}
  const dragLeave=(event:DragEvent)=>event.currentTarget.classList.remove('drag-over')
  const dropOn=(event:DragEvent,target:ObjectTarget)=>{event.preventDefault();event.currentTarget.classList.remove('drag-over');const raw=event.dataTransfer.getData('application/x-archtour-node');if(!raw)return;try{const source=JSON.parse(raw) as ObjectTarget;if(source.itemId===target.itemId&&source.nodeId&&source.nodeId!==target.nodeId)reparentObject(source.itemId,source.nodeId,target.nodeId)}catch{ /* Ignore malformed drag payloads. */ }}
  const getTargetNode=(target:ObjectTarget)=>{const item=items.find(entry=>entry.id===target.itemId);return item?(target.nodeId?item.object.getObjectByProperty('uuid',target.nodeId):item.object):null}
  const contextNode=context?getTargetNode(context):null
  const selectedTarget=context?.priorSelection??null
  const canParent=context?.nodeId!==null&&!!context&&!!selectedTarget&&selectedTarget.itemId===context.itemId&&!!selectedTarget.nodeId&&selectedTarget.nodeId!==context.nodeId&&!!getTargetNode(selectedTarget)
  const closeContext=()=>setContext(null)

  useEffect(()=>{if(!context)return;const close=(event:Event)=>{if(!(event.target as HTMLElement).closest('.hierarchy-context-menu'))closeContext()};const key=(event:KeyboardEvent)=>{if(event.key==='Escape')closeContext()};window.addEventListener('pointerdown',close);window.addEventListener('keydown',key);return()=>{window.removeEventListener('pointerdown',close);window.removeEventListener('keydown',key)}},[context])
  useEffect(()=>{const onKey=(event:KeyboardEvent)=>{if((event.key==='Delete'||event.key==='Backspace')&&selection?.type==='object'&&!['INPUT','TEXTAREA'].includes((event.target as HTMLElement).tagName)){event.preventDefault();const item=items.find(entry=>entry.id===selection.itemId);const node=selection.nodeId?item?.object.getObjectByProperty('uuid',selection.nodeId):item?.object;if(node&&window.confirm(node.children.length? `Delete "${node.name}" and its ${node.children.length} direct children?`:`Delete "${node.name}"?`))deleteObject(selection.itemId,selection.nodeId)}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[selection,items,deleteObject])

  const seen=useRef(new Set<string>())
  useEffect(()=>{const fresh=items.filter(i=>!seen.current.has(i.object.uuid));if(!fresh.length)return;fresh.forEach(i=>seen.current.add(i.object.uuid));setOpen(prev=>new Set([...prev,...fresh.map(i=>i.object.uuid)]))},[items])
  useEffect(()=>{if(selection?.type!=='object'||!selection.nodeId)return;const root=items.find(i=>i.id===selection.itemId)?.object;let node=root?.getObjectByProperty('uuid',selection.nodeId)?.parent;const ancestors:string[]=[];while(node&&root){ancestors.push(node.uuid);if(node===root)break;node=node.parent}setOpen(prev=>new Set([...prev,...ancestors]))},[selection,items])

  const matches=useMemo(()=>{if(!needle)return null;const keep=new Set<string>();const walk=(node:THREE.Object3D,name:string):boolean=>{let hit=name.toLowerCase().includes(needle);for(const child of node.children)hit=walk(child,nodeName(child))||hit;if(hit)keep.add(node.uuid);return hit};items.forEach(item=>walk(item.object,item.name));return keep},[items,needle])
  const renderNode=(node:THREE.Object3D,itemId:string,depth:number):ReactNode=>{
    if(matches&&!matches.has(node.uuid))return null
    const target={itemId,nodeId:node.uuid},expandable=node.children.length>0,expanded=matches?true:open.has(node.uuid),name=nodeName(node)
    const editing=renaming?.itemId===itemId&&renaming.nodeId===node.uuid
    return <div key={node.uuid} role="none">
      {editing?<div className="tree-row tree-rename" style={{paddingLeft:6+depth*12}}><span className="chevron"/><input ref={renameInput} value={renameValue} onChange={e=>setRenameValue(e.target.value)} onBlur={()=>finishRename(true)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();finishRename(true)}if(e.key==='Escape'){e.preventDefault();finishRename(false)}}}/></div>
      :<TreeRow depth={depth} name={name} icon={expandable?<Component size={13}/>:<Box size={13}/>} selected={selection?.type==='object'&&selection.itemId===itemId&&selection.nodeId===node.uuid}
        hidden={!node.visible} visible={node.visible} expandable={expandable} expanded={expanded} onToggle={()=>toggle(node.uuid)}
        onSelect={()=>select({type:'object',...target})} onVisibility={()=>toggleNodeVisibility(node)}
        onRename={()=>beginRename(target,name)} onContextMenu={event=>showContext(event,target)} draggable onDragStart={event=>startDrag(event,target)} onDragOver={dragOver} onDragLeave={dragLeave} onDrop={event=>dropOn(event,target)}/>}
      {expanded&&node.children.map(child=>renderNode(child,itemId,depth+1))}
    </div>
  }
  const shows=(name:string)=>!needle||name.toLowerCase().includes(needle)
  const shownLights=lights.filter(light=>shows(light.name))
  const shownItems=items.filter(item=>!matches||matches.has(item.object.uuid))
  const contextEntries:Array<{label:string;icon:ReactNode;onClick:()=>void;danger?:boolean}>=[]
  if(context&&contextNode){
    contextEntries.push({label:'Frame selection',icon:<Focus size={13}/>,onClick:()=>{onFrameSelection();closeContext()}})
    contextEntries.push({label:'Rename',icon:<Pencil size={13}/>,onClick:()=>beginRename(context,contextNode.name)})
    contextEntries.push({label:contextNode.visible?'Hide':'Show',icon:contextNode.visible?<EyeOff size={13}/>:<Eye size={13}/>,onClick:()=>{if(context.nodeId)toggleNodeVisibility(contextNode);else toggleVisibility(context.itemId);closeContext()}})
    if(contextNode.children.length)contextEntries.push({label:open.has(contextNode.uuid)?'Collapse':'Expand',icon:<ChevronRight size={13}/>,onClick:()=>{setOpen(prev=>{const next=new Set(prev);if(next.has(contextNode.uuid))next.delete(contextNode.uuid);else next.add(contextNode.uuid);return next});closeContext()}})
    contextEntries.push({label:'Duplicate',icon:<Copy size={13}/>,onClick:()=>{duplicateObject(context.itemId,context.nodeId);closeContext()}})
    if(context.nodeId&&contextNode.parent!==items.find(entry=>entry.id===context.itemId)?.object)contextEntries.push({label:'Move to model root',icon:<CornerDownRight size={13}/>,onClick:()=>{reparentObject(context.itemId,context.nodeId!,null);closeContext()}})
    if(canParent&&selectedTarget)contextEntries.push({label:'Make child of selected mesh',icon:<CornerDownRight size={13}/>,onClick:()=>{reparentObject(context.itemId,context.nodeId!,selectedTarget.nodeId);closeContext()}})
    contextEntries.push({label:'Delete',icon:<Trash2 size={13}/>,danger:true,onClick:()=>{const node=contextNode;if(window.confirm(node.children.length?`Delete "${node.name}" and its hierarchy?`:`Delete "${node.name}"?`))deleteObject(context.itemId,context.nodeId);closeContext()}})
  }

  return <aside className="panel left" aria-label="Scene hierarchy">
    <div className="panel-head"><span className="panel-title">Objects</span><Menu label="Add to scene" entries={addEntries} align="right"><Plus size={15}/></Menu></div>
    <div className="search"><Search size={13}/><input value={query} placeholder="Search" aria-label="Search scene objects" onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'){setQuery('');e.currentTarget.blur()}}} id="scene-search"/>{query&&<IconButton label="Clear search" onClick={()=>setQuery('')}><X size={12}/></IconButton>}</div>
    <div className="tree" role="tree">
      {shows('Scene settings')&&<TreeRow depth={0} name="Scene settings" icon={<Globe size={13}/>} selected={!selection} onSelect={()=>select(null)}/>}
      {shows('Player start')&&<TreeRow depth={0} name="Player start" icon={<UserRound size={13}/>} selected={selection?.type==='spawn'} onSelect={()=>select({type:'spawn'})} visible={showPlayer} onVisibility={onTogglePlayer}/>}
      {shows('Camera A')&&<TreeRow depth={0} name="Camera A" icon={<Camera size={13}/>} selected={selection?.type==='camera'&&selection.id==='camera-a'} onSelect={()=>select({type:'camera',id:'camera-a'})}/>}
      {shows('Camera B')&&<TreeRow depth={0} name="Camera B" icon={<Camera size={13}/>} selected={selection?.type==='camera'&&selection.id==='camera-b'} onSelect={()=>select({type:'camera',id:'camera-b'})}/>}
      {shownLights.map(light=><TreeRow key={light.id} depth={0} name={light.name} icon={light.kind==='directional'?<Sun size={13}/>:<Lightbulb size={13}/>} selected={selection?.type==='light'&&selection.id===light.id} onSelect={()=>select({type:'light',id:light.id})}/>)}
      {shownItems.length>0&&<div className="tree-divider"/>}
      {shownItems.map(item=>{const target={itemId:item.id,nodeId:null},expanded=matches?true:open.has(item.object.uuid),expandable=item.object.children.length>0,editing=renaming?.itemId===item.id&&renaming.nodeId===null
        return <div key={item.id} role="none">
          {editing?<div className="tree-row tree-rename"><span className="chevron"/><input ref={renameInput} value={renameValue} onChange={e=>setRenameValue(e.target.value)} onBlur={()=>finishRename(true)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();finishRename(true)}if(e.key==='Escape'){e.preventDefault();finishRename(false)}}}/></div>
          :<TreeRow depth={0} name={item.name} icon={<Component size={13}/>} hidden={!item.visible} visible={item.visible} selected={selection?.type==='object'&&selection.itemId===item.id&&!selection.nodeId}
            expandable={expandable} expanded={expanded} onToggle={()=>toggle(item.object.uuid)} onSelect={()=>select({type:'object',...target})}
            onVisibility={()=>toggleVisibility(item.id)} onRename={()=>beginRename(target,item.name)} onContextMenu={event=>showContext(event,target)} onDragOver={dragOver} onDragLeave={dragLeave} onDrop={event=>dropOn(event,target)}/>}
          {expanded&&item.object.children.map(child=>renderNode(child,item.id,1))}
        </div>})}
      {needle&&!shownItems.length&&!shownLights.length&&!shows('Scene settings')&&!shows('Player start')&&<p className="hint pad">Nothing matches “{query}”.</p>}
      {!needle&&!items.length&&<div className="pad"><p className="hint">No models yet.</p><button type="button" className="btn block" onClick={onImport}><FileUp size={13}/>Import GLB / GLTF</button></div>}
    </div>
    {context&&contextNode&&<div className="hierarchy-context-menu" role="menu" style={{left:context.x,top:context.y}} onContextMenu={e=>e.preventDefault()}>
      {contextEntries.map((entry,index)=><button key={index} type="button" role="menuitem" className={entry.danger?'danger':''} onClick={entry.onClick}><span>{entry.icon}</span>{entry.label}</button>)}
    </div>}
  </aside>
}
