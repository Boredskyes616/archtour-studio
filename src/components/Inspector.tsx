import type * as THREE from 'three'
import { Box, Camera, Component, Eye, FileUp, Globe, Lightbulb, MapPin, Plus, Trash2, UserRound } from 'lucide-react'
import { useEditor } from '../store'
import { ColorField, IconButton, NumberField, Row, Section, Select, Slider, Toggle } from '../ui/controls'
import { nodeName } from '../visibility'
import { SPAWN_MESSAGES } from '../physics'
import type { EditorSpawn } from '../usePlayerSpawn'
import MaterialInspector from './MaterialInspector'
import { DEFAULT_CAMERA_ROLES, DEFAULT_PLAYER_START, type CameraId, type Culling, type DrawMode, type PlayerStart } from '../projectIO'
import type { ColliderKind, LightKind, LightRecord, SceneItem, TourHotspot } from '../types'

export const DRAW_MODES: ReadonlyArray<readonly [DrawMode, string]> = [['shaded','Shaded'],['wireframe','Wireframe'],['depth','Depth'],['normals','Normals']]
export const LIGHT_KINDS: ReadonlyArray<readonly [LightKind, string]> = [['ambient','Ambient'],['hemisphere','Hemisphere'],['directional','Directional'],['point','Point'],['spot','Spot'],['rectArea','Area']]
const COLLIDERS: ReadonlyArray<readonly [ColliderKind, string]> = [['box','Box'],['sphere','Sphere'],['capsule','Capsule'],['convexHull','Convex hull'],['trimesh','Triangle mesh']]
const AXES = ['X','Y','Z'] as const

export interface InspectorProps {
  spawn: EditorSpawn | null
  playerStart: PlayerStart
  setPlayerStart: (update: (v: PlayerStart) => PlayerStart) => void
  drawMode: DrawMode
  setDrawMode: (mode: DrawMode) => void
  culling: Culling
  setCulling: (update: (v: Culling) => Culling) => void
  onImportEnvironment: () => void
  onUseViewAsStart: () => void
  onLookThroughStart: () => void
  onCreateHotspot: () => void
}

function EditScope({ children }: { children: React.ReactNode }) {
  return <div
    onFocusCapture={() => useEditor.getState().beginEdit()}
    onBlurCapture={() => useEditor.getState().endEdit()}
  >{children}</div>
}

function Header({ icon, title, kind }: { icon: React.ReactNode; title: string; kind: string }) {
  return <div className="inspector-head">{icon}<strong title={title}>{title}</strong><span>{kind}</span></div>
}

function Vector({ label, values, step, precision, onChange }: { label: string; values: number[]; step?: number; precision?: number; onChange: (axis: 0|1|2, value: number) => void }) {
  return <div className="vector">
    <span className="row-label">{label}</span>
    <div>{AXES.map((axis, i) => <NumberField key={axis} label={`${label} ${axis}`} prefix={axis} value={values[i]} step={step} precision={precision} onChange={v => onChange(i as 0|1|2, v)}/>)}</div>
  </div>
}

function ObjectInspector({ item, node }: { item: SceneItem; node: THREE.Object3D }) {
  const isRoot = node === item.object
  const { setNodeTransform, toggleVisibility, toggleNodeVisibility, setNodeCollider, updateHotspot, removeHotspot } = useEditor.getState()
  const r = node.rotation, deg = 180 / Math.PI
  return <>
    <Header icon={node.children.length ? <Component size={14}/> : <Box size={14}/>} title={isRoot ? item.name : nodeName(node)} kind={isRoot ? 'Model' : node.type}/>
    <Section title="Transform">
      <Vector label="Position" values={node.position.toArray()} onChange={(a, v) => setNodeTransform(node, 'position', a, v)}/>
      <Vector label="Rotation" values={[r.x * deg, r.y * deg, r.z * deg]} step={1} precision={1} onChange={(a, v) => setNodeTransform(node, 'rotation', a, v)}/>
      <Vector label="Scale" values={node.scale.toArray()} onChange={(a, v) => setNodeTransform(node, 'scale', a, v)}/>
    </Section>
    <Section title="Visibility">
      <Toggle label="Visible" checked={isRoot ? item.visible : node.visible} onChange={() => isRoot ? toggleVisibility(item.id) : toggleNodeVisibility(node)}/>
    </Section>
    <MaterialInspector key={node.uuid} object={node}/>
    {<>
      {(() => { const setting = (node.userData.archtourCollider as {enabled?:boolean;kind?:ColliderKind}|undefined) ?? (isRoot ? item.collider : undefined); const enabled = !!setting?.enabled; const kind = setting?.kind ?? 'trimesh'; return <Section title="Collider" meta={enabled ? 'On' : 'Off'} defaultOpen={enabled}>
        <Toggle label="Enable collider on this object" checked={enabled} onChange={value => setNodeCollider(item.id,node,kind,value)}/>
        {enabled && <Row label="Shape"><Select label="Collider shape" value={kind} options={COLLIDERS} onChange={value => setNodeCollider(item.id,node,value,true)}/></Row>}
        <p className="hint">This object and its descendants use this collider. Enable a collider on an individual mesh to replace any ancestor collider. Triangle mesh is recommended for architectural surfaces.</p>
      </Section> })()}
   </>}
  </>
}

function LightInspector({ light }: { light: LightRecord }) {
  const updateLight = useEditor(s => s.updateLight)
  const set = (patch: Partial<LightRecord>) => updateLight(light.id, patch)
  const positional = light.kind !== 'ambient' && light.kind !== 'hemisphere'
  return <>
    <Header icon={<Lightbulb size={14}/>} title={light.name} kind={LIGHT_KINDS.find(k => k[0] === light.kind)![1]}/>
    <Section title="Light">
      <ColorField label="Color" value={light.color} onChange={color => set({ color })}/>
      <Slider label="Intensity" min={0} max={10} step={.1} value={light.intensity} format={v => v.toFixed(1)} onChange={intensity => set({ intensity })}/>
      {(light.kind === 'point' || light.kind === 'spot') && <Row label="Distance"><NumberField label="Distance" prefix="↔" min={0} value={light.distance ?? 0} onChange={distance => set({ distance })}/></Row>}
      {light.kind === 'spot' && <Slider label="Angle" min={1} max={90} step={1} value={(light.angle ?? Math.PI / 6) * 180 / Math.PI} format={v => `${Math.round(v)}°`} onChange={v => set({ angle: v * Math.PI / 180 })}/>}
      {light.kind === 'rectArea' && <>
        <Slider label="Width" min={.1} max={20} step={.1} value={light.width ?? 4} format={v => v.toFixed(1)} onChange={width => set({ width })}/>
        <Slider label="Height" min={.1} max={20} step={.1} value={light.height ?? 3} format={v => v.toFixed(1)} onChange={height => set({ height })}/>
      </>}
      {['directional','point','spot'].includes(light.kind) && <Toggle label="Cast shadows" checked={light.castShadow} onChange={castShadow => set({ castShadow })}/>}
    </Section>
    {positional && <Section title="Transform">
      <Vector label="Position" values={light.position} onChange={(axis, v) => set({ position: light.position.map((n, i) => i === axis ? v : n) as LightRecord['position'] })}/>
    </Section>}
  </>
}

function SpawnInspector({ spawn, playerStart, setPlayerStart, onUseViewAsStart, onLookThroughStart }: InspectorProps) {
  return <>
    <Header icon={<UserRound size={14}/>} title="Player start" kind="Spawn"/>
    <Section title="Player capsule">
      <Vector label="Feet position" values={playerStart.capsulePosition ?? playerStart.position}
        onChange={(axis,value)=>setPlayerStart(v=>({...v,capsulePosition:(v.capsulePosition??v.position).map((n,i)=>i===axis?value:n) as PlayerStart['position']}))}/>
      <Row label="Width"><NumberField label="Player width" min={.3} max={1.5} step={.05} value={playerStart.capsuleWidth ?? .64} onChange={capsuleWidth => setPlayerStart(v => ({...v,capsuleWidth,capsuleHeight:Math.max(v.capsuleHeight ?? 1.8,capsuleWidth+.02)}))}/></Row>
      <Row label="Height"><NumberField label="Player height" min={(playerStart.capsuleWidth ?? .64)+.02} max={3.5} step={.05} value={playerStart.capsuleHeight ?? 1.8} onChange={capsuleHeight => setPlayerStart(v => ({...v,capsuleHeight:Math.max(capsuleHeight,(v.capsuleWidth ?? .64)+.02)}))}/></Row>
      <p className="hint">Dimensions are shared by the editor preview, spawn clearance checks, physics capsule, and exported tour. Height must be greater than width.</p>
    </Section>
    <Section title="Camera assignment">
      <Row label="First-person camera"><Select<CameraId> label="First-person camera" value={(playerStart.cameraRoles ?? DEFAULT_CAMERA_ROLES).firstPerson} options={[[ 'camera-a','Camera A' ],[ 'camera-b','Camera B' ]]} onChange={firstPerson => setPlayerStart(v => { const roles=v.cameraRoles ?? DEFAULT_CAMERA_ROLES; return { ...v, cameraRoles:{ firstPerson, thirdPerson:roles.thirdPerson===firstPerson ? (firstPerson==='camera-a'?'camera-b':'camera-a') : roles.thirdPerson } } })}/></Row>
      <Row label="Third-person camera"><Select<CameraId> label="Third-person camera" value={(playerStart.cameraRoles ?? DEFAULT_CAMERA_ROLES).thirdPerson} options={[[ 'camera-a','Camera A' ],[ 'camera-b','Camera B' ]]} onChange={thirdPerson => setPlayerStart(v => { const roles=v.cameraRoles ?? DEFAULT_CAMERA_ROLES; return { ...v, cameraRoles:{ thirdPerson, firstPerson:roles.firstPerson===thirdPerson ? (thirdPerson==='camera-a'?'camera-b':'camera-a') : roles.firstPerson } } })}/></Row>
      <p className="hint">Both cameras are independent scene objects. The assigned first-person camera follows the player during preview; the other remains available for orbit navigation.</p>
    </Section>
    <Section title="Viewport">
      <button type="button" className="btn block" onClick={onUseViewAsStart}><Camera size={13}/>Use current view for orbit camera</button>
      <button type="button" className="btn block" onClick={onLookThroughStart}><Eye size={13}/>Preview assigned first-person camera</button>
      <button type="button" className="btn block ghost" onClick={() => setPlayerStart(() => DEFAULT_PLAYER_START)}>Reset player and cameras</button>
      <p className="hint">{spawn && SPAWN_MESSAGES[spawn.status]}</p>
    </Section>
  </>
}

function CameraInspector({ id, playerStart, setPlayerStart }: { id: CameraId; playerStart: PlayerStart; setPlayerStart: InspectorProps['setPlayerStart'] }) {
  const key = id === 'camera-a' ? 'cameraA' : 'cameraB'
  const defaults = {
    cameraA: { position: playerStart.position, target: playerStart.target, fov: 45 },
    cameraB: { position: [8,6,10] as [number,number,number], target: [0,1,0] as [number,number,number], fov: 45 },
  }
  const value = playerStart.cameras?.[key] ?? defaults[key]
  const update = (patch: Partial<typeof value>) => setPlayerStart(current => {
    const currentCameras = current.cameras ?? defaults
    return { ...current, cameras: { ...currentCameras, [key]: { ...currentCameras[key], ...patch } } }
  })
  return <>
    <Header icon={<Camera size={14}/>} title={id === 'camera-a' ? 'Camera A' : 'Camera B'} kind="Camera"/>
    <Section title="Transform">
      <Vector label="Position" values={value.position} onChange={(axis, n) => update({position:value.position.map((v,i)=>i===axis?n:v) as [number,number,number]})}/>
      <Vector label="Look at" values={value.target} onChange={(axis, n) => update({target:value.target.map((v,i)=>i===axis?n:v) as [number,number,number]})}/>
      <Row label="Field of view"><NumberField label="Field of view" prefix="°" min={10} max={120} value={value.fov} onChange={fov => update({fov})}/></Row>
    </Section>
    <p className="hint">This camera is an independent scene object. Select it in the hierarchy to move, rotate, or configure it.</p>
  </>
}

function HotspotsInspector({ onCreateHotspot }: { onCreateHotspot: () => void }) {
  const hotspots = useEditor(s => s.hotspots)
  const updateHotspot = useEditor(s => s.updateHotspot)
  const removeHotspot = useEditor(s => s.removeHotspot)
  return <>
    <Header icon={<MapPin size={14}/>} title="Hotspots" kind="Global"/>
    <Section title="World-space markers" meta={hotspots.length} action={<IconButton label="Add hotspot at current view target" onClick={onCreateHotspot}><Plus size={14}/></IconButton>}>
      {!hotspots.length && <p className="hint">No hotspots yet. Add one to place an independent marker in the 3D scene.</p>}
      {hotspots.map(h => <div className="group" key={h.id}>
        <div className="group-head">
          <input className="input" aria-label="Hotspot title" value={h.title} onChange={e => updateHotspot(h.id,{title:e.target.value})}/>
          <IconButton label="Select hotspot" onClick={() => useEditor.getState().select({type:'hotspot',id:h.id})}><MapPin size={13}/></IconButton>
          <IconButton label="Remove hotspot" onClick={() => removeHotspot(h.id)}><Trash2 size={13}/></IconButton>
        </div>
        <textarea className="input" aria-label="Description" rows={3} value={h.description} onChange={e => updateHotspot(h.id,{description:e.target.value})}/>
        <Select<TourHotspot['action']> label="Hotspot action" value={h.action} options={[['info','Show information'],['url','Open external link']]} onChange={action => updateHotspot(h.id,{action})}/>
        {h.action==='url' && <input className="input" aria-label="Destination URL" type="url" placeholder="https://" value={h.url??''} onChange={e => updateHotspot(h.id,{url:e.target.value})}/>}
        <Vector label="Position" values={h.position} onChange={(axis,value)=>updateHotspot(h.id,{position:h.position.map((n,i)=>i===axis?value:n) as TourHotspot['position']})}/>
      </div>)}
    </Section>
  </>
}
function HotspotInspector({ id, onCreateHotspot }: { id: string; onCreateHotspot: () => void }) {
  const hotspot = useEditor(s => s.hotspots.find(h => h.id === id))
  const updateHotspot = useEditor(s => s.updateHotspot), removeHotspot = useEditor(s => s.removeHotspot)
  if (!hotspot) return <HotspotsInspector onCreateHotspot={onCreateHotspot}/>
  return <>
    <Header icon={<MapPin size={14}/>} title={hotspot.title || 'Hotspot'} kind="World marker"/>
    <Section title="Content">
      <Row label="Title"><input className="input" value={hotspot.title} aria-label="Hotspot title" onChange={e=>updateHotspot(id,{title:e.target.value})}/></Row>
      <textarea className="input" rows={4} aria-label="Hotspot description" value={hotspot.description} onChange={e=>updateHotspot(id,{description:e.target.value})}/>
      <Row label="Action"><Select<TourHotspot['action']> label="Hotspot action" value={hotspot.action} options={[['info','Show information'],['url','Open external link']]} onChange={action=>updateHotspot(id,{action})}/></Row>
      {hotspot.action==='url'&&<input className="input" aria-label="Destination URL" type="url" placeholder="https://" value={hotspot.url??''} onChange={e=>updateHotspot(id,{url:e.target.value})}/>}
    </Section>
    <Section title="World position">
      <Vector label="Position" values={hotspot.position} onChange={(axis,value)=>updateHotspot(id,{position:hotspot.position.map((n,i)=>i===axis?value:n) as TourHotspot['position']})}/>
    </Section>
    <button type="button" className="btn block ghost" onClick={()=>removeHotspot(id)}><Trash2 size={13}/>Delete hotspot</button>
  </>
}

function SceneInspector({ drawMode, setDrawMode, culling, setCulling, onImportEnvironment }: InspectorProps) {
  const environment = useEditor(s => s.environment), setEnvironment = useEditor(s => s.setEnvironment)
  return <>
    <Header icon={<Globe size={14}/>} title="Scene settings" kind="Scene"/>
    <Section title="Environment">
      <button type="button" className="file-row" onClick={onImportEnvironment} data-tip="Import HDRI or EXR">
        <FileUp size={14}/><span><strong>{environment.name}</strong><small>{environment.texture ? 'Environment map loaded' : 'Import .hdr or .exr'}</small></span>
      </button>
      <Toggle label="Show as background" checked={environment.backgroundVisible} onChange={backgroundVisible => setEnvironment({ backgroundVisible })}/>
      <Slider label="Intensity" min={0} max={5} step={.1} value={environment.intensity} format={v => v.toFixed(1)} onChange={intensity => setEnvironment({ intensity })}/>
      <Slider label="Rotation" min={0} max={360} step={1} value={environment.rotation} format={v => `${v}°`} onChange={rotation => setEnvironment({ rotation })}/>
    </Section>
    <Section title="Rendering">
      <Row label="Draw mode"><Select label="Draw mode" value={drawMode} options={DRAW_MODES} onChange={setDrawMode}/></Row>
    </Section>
    <Section title="Depth & culling">
      <Row label="Faces"><Select label="Face culling" value={culling.side} options={[['front','As authored'],['back','Back'],['double','Double-sided']]} onChange={side => setCulling(v => ({ ...v, side }))}/></Row>
      <Toggle label="Frustum culling" checked={culling.frustum} onChange={frustum => setCulling(v => ({ ...v, frustum }))}/>
      <Toggle label="Depth test" checked={culling.depthTest} onChange={depthTest => setCulling(v => ({ ...v, depthTest }))}/>
      <Toggle label="Depth write" checked={culling.depthWrite} onChange={depthWrite => setCulling(v => ({ ...v, depthWrite }))}/>
      <p className="hint">Double-sided rendering and disabled frustum culling are the safe defaults for architectural imports. Depth test and depth write should normally stay enabled.</p>
    </Section>
  </>
}

export default function Inspector(props: InspectorProps) {
  const selection = useEditor(s => s.selection), items = useEditor(s => s.items), lights = useEditor(s => s.lights), multiSelection = useEditor(s => s.multiSelection)
  useEditor(s => s.revision)
  let body = <SceneInspector {...props}/>
  if (selection?.type === 'spawn') body = <SpawnInspector {...props}/>
  if (selection?.type === 'hotspots') body = <HotspotsInspector onCreateHotspot={props.onCreateHotspot}/>
  if (selection?.type === 'hotspot') body = <HotspotInspector id={selection.id} onCreateHotspot={props.onCreateHotspot}/>
  if (selection?.type === 'camera') body = <CameraInspector id={selection.id} playerStart={props.playerStart} setPlayerStart={props.setPlayerStart}/>
  if (selection?.type === 'light') {
    const light = lights.find(l => l.id === selection.id)
    if (light) body = <LightInspector key={light.id} light={light}/>
  }
  if (selection?.type === 'object') {
    const item = items.find(i => i.id === selection.itemId)
    const node = item && (selection.nodeId ? item.object.getObjectByProperty('uuid', selection.nodeId) : item.object)
    if (item && node) body = <ObjectInspector key={node.uuid} item={item} node={node}/>
  }
  if (multiSelection.length > 1) body = <><Header icon={<Component size={14}/>} title={`${multiSelection.length} objects selected`} kind="Multi-selection"/><Section title="Transform"><p className="hint">Use the viewport gizmo to move, rotate, or scale the selection together. Hold Ctrl or Shift while selecting more objects in the hierarchy.</p></Section></>
  return <aside className="panel right" aria-label="Inspector"><EditScope>{body}</EditScope></aside>
}
