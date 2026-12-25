import { create } from 'zustand'
import type { Object3D } from 'three'
import type { SceneItem, LightRecord, EnvironmentSettings, ColliderKind, TourHotspot } from './types'
import { setNodeHidden } from './visibility'

interface NodeState {
  position: [number, number, number]
  quaternion: [number, number, number, number]
  scale: [number, number, number]
  visible: boolean
}
interface EditorSnapshot {
  items: SceneItem[]
  lights: LightRecord[]
  environment: EnvironmentSettings
  hotspots: TourHotspot[]
  nodes: Map<Object3D, NodeState>
}
/** What the inspector is showing. `null` means scene settings. */
export type Selection =
  | { type: 'object'; itemId: string; nodeId: string | null }
  | { type: 'light'; id: string }
  | { type: 'spawn' }
  | null

interface EditorState {
  items: SceneItem[]
  selection: Selection
  lights: LightRecord[]
  environment: EnvironmentSettings
  hotspots: TourHotspot[]
  past: EditorSnapshot[]
  future: EditorSnapshot[]
  pendingEdit: EditorSnapshot | null
  /** Bumps whenever scene data is mutated in place, so views can re-read it. */
  revision: number
  addItem: (item: SceneItem) => void
  select: (selection: Selection) => void
  replaceProject: (items: SceneItem[], lights: LightRecord[], environment: EnvironmentSettings, hotspots?: TourHotspot[]) => void
  addHotspot: (hotspot: TourHotspot) => void
  updateHotspot: (id: string, patch: Partial<TourHotspot>) => void
  removeHotspot: (id: string) => void
  toggleVisibility: (id: string) => void
  toggleNodeVisibility: (node: Object3D) => void
  setNodeTransform: (node: Object3D, key: 'position' | 'rotation' | 'scale', axis: 0 | 1 | 2, value: number) => void
  setCollider: (id: string, kind: ColliderKind, enabled: boolean) => void
  addLight: (light: LightRecord) => void
  updateLight: (id: string, patch: Partial<LightRecord>) => void
  setEnvironment: (patch: Partial<EnvironmentSettings>) => void
  undo: () => void
  redo: () => void
  /** Groups a continuous gesture (gizmo drag, slider scrub, typing) into one undo step. */
  beginEdit: () => void
  endEdit: () => void
  canUndo: boolean
  canRedo: boolean
}
const copyLights = (lights: LightRecord[]) => lights.map(light => ({ ...light, position: [...light.position] as [number,number,number] }))
const copyHotspots = (hotspots: TourHotspot[]) => hotspots.map(h => ({...h,position:[...h.position] as [number,number,number]}))
const readNode = (node: Object3D): NodeState => ({
  position: node.position.toArray() as [number,number,number],
  quaternion: node.quaternion.toArray() as [number,number,number,number],
  scale: node.scale.toArray() as [number,number,number],
  visible: node.visible,
})
const capture = (state: Pick<EditorState,'items'|'lights'|'environment'|'hotspots'>): EditorSnapshot => {
  const nodes = new Map<Object3D, NodeState>()
  for (const item of state.items) item.object.traverse(node => nodes.set(node, readNode(node)))
  return {items:[...state.items],lights:copyLights(state.lights),environment:{...state.environment},hotspots:copyHotspots(state.hotspots),nodes}
}
const restore = (snapshot: EditorSnapshot) => {
  snapshot.nodes.forEach((saved, node) => {
    node.position.fromArray(saved.position)
    node.quaternion.fromArray(saved.quaternion)
    node.scale.fromArray(saved.scale)
    if (node.visible !== saved.visible) setNodeHidden(node, !saved.visible)
  })
  for (const item of snapshot.items) item.object.visible = item.visible
  return {items:[...snapshot.items],lights:copyLights(snapshot.lights),environment:{...snapshot.environment},hotspots:copyHotspots(snapshot.hotspots)}
}
const differs = (before: EditorSnapshot, state: EditorState) => {
  const sameList = (a: number[], b: number[]) => a.every((v,i)=>Math.abs(v-b[i])<1e-6)
  for (const [node, saved] of before.nodes) {
    const now = readNode(node)
    if (now.visible !== saved.visible || !sameList(now.position,saved.position) || !sameList(now.quaternion,saved.quaternion) || !sameList(now.scale,saved.scale)) return true
  }
  const env = (e: EnvironmentSettings) => JSON.stringify([e.name,e.backgroundVisible,e.intensity,e.rotation])
  return JSON.stringify(before.lights) !== JSON.stringify(state.lights)
    || JSON.stringify(before.hotspots) !== JSON.stringify(state.hotspots)
    || env(before.environment) !== env(state.environment)
}
const withHistory = (state:EditorState,next:Partial<EditorState>):Partial<EditorState> =>
  state.pendingEdit ? next : ({...next,past:[...state.past.slice(-49),capture(state)],future:[],canUndo:true,canRedo:false})

export const useEditor=create<EditorState>((set)=>({
  items:[],selection:null,
  lights:[
    {id:'light-default',name:'Ambient Fill',kind:'ambient',color:'#ffffff',intensity:.7,position:[0,3,0],castShadow:false},
    {id:'light-sun',name:'Sun',kind:'directional',color:'#fff1dc',intensity:2.2,position:[5,8,4],castShadow:true}
  ],
  environment:{name:'Default environment',backgroundVisible:false,intensity:1,rotation:0},
  hotspots:[],
  past:[],future:[],pendingEdit:null,revision:0,canUndo:false,canRedo:false,
  addItem:item=>set(s=>withHistory(s,{items:[...s.items,item],selection:{type:'object',itemId:item.id,nodeId:null}})),
  select:selection=>set({selection}),
  replaceProject:(items,lights,environment,hotspots=[])=>set({items,selection:null,lights,environment,hotspots:copyHotspots(hotspots),past:[],future:[],pendingEdit:null,canUndo:false,canRedo:false}),
  addHotspot:hotspot=>set(s=>withHistory(s,{hotspots:[...s.hotspots,hotspot]})),
  updateHotspot:(id,patch)=>set(s=>withHistory(s,{hotspots:s.hotspots.map(h=>h.id===id?{...h,...patch}:h)})),
  removeHotspot:id=>set(s=>withHistory(s,{hotspots:s.hotspots.filter(h=>h.id!==id)})),
  toggleVisibility:id=>set(s=>{
    const next = withHistory(s,{})
    const items=s.items.map(item=>{if(item.id!==id)return item;const visible=!item.visible;item.object.visible=visible;return {...item,visible}})
    return {...next,items}
  }),
  toggleNodeVisibility:node=>set(s=>{
    const next = withHistory(s,{})
    setNodeHidden(node,node.visible)
    return {...next,revision:s.revision+1}
  }),
  setNodeTransform:(node,key,axis,value)=>set(s=>{
    const next = withHistory(s,{})
    if (key==='rotation') {
      const angles=[node.rotation.x,node.rotation.y,node.rotation.z]
      angles[axis]=value*Math.PI/180
      node.rotation.set(angles[0],angles[1],angles[2])
    } else node[key].setComponent(axis,value)
    return {...next,revision:s.revision+1}
  }),
  setCollider:(id,kind,enabled)=>set(s=>withHistory(s,{items:s.items.map(item=>item.id===id?{...item,collider:{enabled,kind,isStatic:true}}:item)})),
  addLight:light=>set(s=>withHistory(s,{lights:[...s.lights,light],selection:{type:'light',id:light.id}})),
  updateLight:(id,patch)=>set(s=>withHistory(s,{lights:s.lights.map(light=>light.id===id?{...light,...patch}:light)})),
  setEnvironment:patch=>set(s=>withHistory(s,{environment:{...s.environment,...patch}})),
  undo:()=>set(s=>{
    if(!s.past.length)return s
    const previous=s.past[s.past.length-1], current=capture(s)
    return {...restore(previous),pendingEdit:null,revision:s.revision+1,past:s.past.slice(0,-1),future:[current,...s.future].slice(0,50),canUndo:s.past.length>1,canRedo:true}
  }),
  redo:()=>set(s=>{
    if(!s.future.length)return s
    const next=s.future[0], current=capture(s)
    return {...restore(next),pendingEdit:null,revision:s.revision+1,past:[...s.past,current].slice(-50),future:s.future.slice(1),canUndo:true,canRedo:s.future.length>1}
  }),
  beginEdit:()=>set(s=>s.pendingEdit?s:{pendingEdit:capture(s)}),
  endEdit:()=>set(s=>{
    if(!s.pendingEdit)return s
    return differs(s.pendingEdit,s)
      ?{past:[...s.past.slice(-49),s.pendingEdit],future:[],pendingEdit:null,revision:s.revision+1,canUndo:true,canRedo:false}
      :{pendingEdit:null}
  })
}))
