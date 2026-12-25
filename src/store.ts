import { create } from 'zustand'
import * as THREE from 'three'
import type { Object3D } from 'three'
import type { SceneItem, LightRecord, EnvironmentSettings, ColliderKind, TourHotspot } from './types'
import type { PlayerStart, Culling, DrawMode } from './projectIO'
import { DEFAULT_PLAYER_START, DEFAULT_CULLING, DEFAULT_PROJECT_NAME } from './projectIO'
import { setNodeHidden } from './visibility'

interface NodeState {
  position: [number, number, number]
  quaternion: [number, number, number, number]
  scale: [number, number, number]
  visible: boolean
  name: string
  parent: Object3D | null
  childIndex: number
  collider?: { enabled: boolean; kind: ColliderKind; isStatic: boolean }
}
interface EditorSnapshot {
  items: SceneItem[]
  itemNames: Map<string, string>
  lights: LightRecord[]
  environment: EnvironmentSettings
  hotspots: TourHotspot[]
  playerStart: PlayerStart
  projectName: string
  drawMode: DrawMode
  culling: Culling
  physicsRevision: number
  nodes: Map<Object3D, NodeState>
  materials: Map<THREE.Mesh, THREE.Material | THREE.Material[]>
  materialValues: Map<THREE.Material, Record<string, unknown>>
}
export type ObjectSelection = { itemId: string; nodeId: string | null }
export type Selection =
  | ({ type: 'object' } & ObjectSelection)
  | { type: 'hotspots' }
  | { type: 'hotspot'; id: string }
  | { type: 'light'; id: string }
  | { type: 'spawn' }
  | { type: 'camera'; id: 'camera-a' | 'camera-b' }
  | null

interface EditorState {
  items: SceneItem[]
  selection: Selection
  multiSelection: ObjectSelection[]
  lights: LightRecord[]
  environment: EnvironmentSettings
  hotspots: TourHotspot[]
  playerStart: PlayerStart
  projectName: string
  drawMode: DrawMode
  culling: Culling
  past: EditorSnapshot[]
  future: EditorSnapshot[]
  pendingEdit: EditorSnapshot | null
  revision: number
  physicsRevision: number
  addItem: (item: SceneItem) => void
  select: (selection: Selection) => void
  selectObjects: (targets: ObjectSelection[]) => void
  replaceProject: (items: SceneItem[], lights: LightRecord[], environment: EnvironmentSettings, hotspots?: TourHotspot[], playerStart?: PlayerStart, projectName?: string, drawMode?: DrawMode, culling?: Culling) => void
  setProjectName: (name: string) => void
  setDrawMode: (mode: DrawMode) => void
  setCulling: (update: (value: Culling) => Culling) => void
  setPlayerStart: (update: (value: PlayerStart) => PlayerStart) => void
  addHotspot: (hotspot: TourHotspot) => void
  updateHotspot: (id: string, patch: Partial<TourHotspot>) => void
  removeHotspot: (id: string) => void
  toggleVisibility: (id: string) => void
  toggleNodeVisibility: (node: Object3D) => void
  setNodeTransform: (node: Object3D, key: 'position' | 'rotation' | 'scale', axis: 0 | 1 | 2, value: number) => void
  renameObject: (itemId: string, nodeId: string | null, name: string) => void
  deleteObject: (itemId: string, nodeId: string | null) => void
  duplicateObject: (itemId: string, nodeId: string | null) => void
  reparentObject: (itemId: string, nodeId: string, targetNodeId: string | null) => void
  setCollider: (id: string, kind: ColliderKind, enabled: boolean) => void
  setNodeCollider: (itemId: string, node: Object3D, kind: ColliderKind, enabled: boolean) => void
  addLight: (light: LightRecord) => void
  updateLight: (id: string, patch: Partial<LightRecord>) => void
  setEnvironment: (patch: Partial<EnvironmentSettings>) => void
  undo: () => void
  redo: () => void
  beginEdit: () => void
  endEdit: () => void
  canUndo: boolean
  canRedo: boolean
}
const copyLights = (lights: LightRecord[]) => lights.map(light => ({ ...light, position: [...light.position] as [number,number,number] }))
const copyHotspots = (hotspots: TourHotspot[]) => hotspots.map(h => { const copy={...h}; delete copy.objectId; return {...copy,position:[...h.position] as [number,number,number]} })
const readNode = (node: Object3D): NodeState => ({
  position: node.position.toArray() as [number,number,number],
  quaternion: node.quaternion.toArray() as [number,number,number,number],
  scale: node.scale.toArray() as [number,number,number],
  visible: node.visible,
  name: node.name,
  parent: node.parent,
  childIndex: node.parent ? node.parent.children.indexOf(node) : 0,
  collider: node.userData.archtourCollider ? { ...node.userData.archtourCollider } : undefined,
})
const copyPlayerStart = (value: PlayerStart): PlayerStart => ({...value,position:[...value.position],target:[...value.target],capsulePosition:value.capsulePosition?[...value.capsulePosition]:undefined,capsuleWidth:value.capsuleWidth,capsuleHeight:value.capsuleHeight,cameraRoles:value.cameraRoles?{...value.cameraRoles}:undefined,cameras:value.cameras?{cameraA:{...value.cameras.cameraA,position:[...value.cameras.cameraA.position],target:[...value.cameras.cameraA.target]},cameraB:{...value.cameras.cameraB,position:[...value.cameras.cameraB.position],target:[...value.cameras.cameraB.target]}}:undefined})
const capture = (state: Pick<EditorState,'items'|'lights'|'environment'|'hotspots'|'playerStart'|'projectName'|'drawMode'|'culling'|'physicsRevision'>): EditorSnapshot => {
  const nodes = new Map<Object3D, NodeState>()
  const materials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>()
  const materialValues = new Map<THREE.Material, Record<string, unknown>>()
  const materialKeys = ['color','roughness','metalness','opacity','transparent','wireframe'] as const
  for (const item of state.items) item.object.traverse(node => {
    nodes.set(node, readNode(node))
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    const assigned = Array.isArray(mesh.material) ? [...mesh.material] : mesh.material
    materials.set(mesh, assigned)
    for (const material of Array.isArray(assigned) ? assigned : [assigned]) {
      if (materialValues.has(material)) continue
      const values: Record<string, unknown> = {}
      for (const key of materialKeys) {
        const value = (material as unknown as Record<string, unknown>)[key]
        if (value !== undefined) values[key] = value instanceof THREE.Color ? value.clone() : value
      }
      materialValues.set(material, values)
    }
  })
  return {items:[...state.items],itemNames:new Map(state.items.map(item=>[item.id,item.name])),lights:copyLights(state.lights),environment:{...state.environment},hotspots:copyHotspots(state.hotspots),playerStart:copyPlayerStart(state.playerStart),projectName:state.projectName,drawMode:state.drawMode,culling:{...state.culling},physicsRevision:state.physicsRevision,nodes,materials,materialValues}
}
const restore = (snapshot: EditorSnapshot, currentItems: SceneItem[]) => {
  const savedNodes = new Set(snapshot.nodes.keys())
  for (const item of currentItems) {
    const extras:Object3D[]=[]
    item.object.traverse(node=>{if(!savedNodes.has(node))extras.push(node)})
    extras.forEach(node=>node.removeFromParent())
    if (!snapshot.items.some(saved=>saved.id===item.id)) item.object.removeFromParent()
  }
  for (const [mesh, assigned] of snapshot.materials) mesh.material = Array.isArray(assigned) ? [...assigned] : assigned
  for (const [material, values] of snapshot.materialValues) {
    for (const [key, value] of Object.entries(values)) {
      const current = (material as unknown as Record<string, unknown>)[key]
      ;(material as unknown as Record<string, unknown>)[key] = value instanceof THREE.Color ? value.clone() : value
      if (key === 'color' && current instanceof THREE.Color) current.copy(value as THREE.Color)
    }
    material.needsUpdate = true
  }
  // Restore nested relationships before transforms. Roots are reattached by the scene renderer.
  for (const [node, saved] of snapshot.nodes) {
    if (saved.parent && savedNodes.has(saved.parent) && node.parent !== saved.parent) {
      node.removeFromParent()
      saved.parent.add(node)
    }
  }
  for (const [node, saved] of snapshot.nodes) {
    node.name = saved.name
    if (saved.collider) node.userData.archtourCollider = { ...saved.collider }
    else delete node.userData.archtourCollider
    node.position.fromArray(saved.position)
    node.quaternion.fromArray(saved.quaternion)
    node.scale.fromArray(saved.scale)
    if (node.visible !== saved.visible) setNodeHidden(node, !saved.visible)
  }
  for (const [node, saved] of snapshot.nodes) {
    if (!saved.parent || !savedNodes.has(saved.parent)) continue
    const siblings = saved.parent.children
    const currentIndex = siblings.indexOf(node)
    if (currentIndex >= 0 && currentIndex !== saved.childIndex) {
      siblings.splice(currentIndex,1)
      siblings.splice(Math.min(saved.childIndex,siblings.length),0,node)
    }
  }
  for (const item of snapshot.items) item.object.visible = item.visible
  const items = snapshot.items.map(item=>({...item,name:snapshot.itemNames.get(item.id)??item.name}))
  return {items,lights:copyLights(snapshot.lights),environment:{...snapshot.environment},hotspots:copyHotspots(snapshot.hotspots),playerStart:copyPlayerStart(snapshot.playerStart),projectName:snapshot.projectName,drawMode:snapshot.drawMode,culling:{...snapshot.culling}}
}
const differs = (before: EditorSnapshot, state: EditorState) => {
  const sameList = (a: number[], b: number[]) => a.length===b.length && a.every((v,i)=>Math.abs(v-b[i])<1e-6)
  if (before.items.length!==state.items.length || before.items.some((item,i)=>item.id!==state.items[i]?.id || before.itemNames.get(item.id)!==state.items[i]?.name || item.visible!==state.items[i]?.visible || JSON.stringify(item.collider)!==JSON.stringify(state.items[i]?.collider))) return true
  let currentNodeCount=0
  for (const item of state.items) item.object.traverse(()=>currentNodeCount++)
  if (currentNodeCount!==before.nodes.size) return true
  for (const [node, saved] of before.nodes) {
    const now = readNode(node)
    if (now.visible !== saved.visible || now.name!==saved.name || JSON.stringify(now.collider)!==JSON.stringify(saved.collider) || now.parent!==saved.parent || now.childIndex!==saved.childIndex || !sameList(now.position,saved.position) || !sameList(now.quaternion,saved.quaternion) || !sameList(now.scale,saved.scale)) return true
  }
  const env = (e: EnvironmentSettings) => JSON.stringify([e.name,e.backgroundVisible,e.intensity,e.rotation,e.sourceFileName])
  if (before.environment.texture !== state.environment.texture || before.environment.sourceData !== state.environment.sourceData) return true
  for (const [mesh, saved] of before.materials) {
    const current = mesh.material
    if (Array.isArray(saved) !== Array.isArray(current)) return true
    if (Array.isArray(saved) && Array.isArray(current)) {
      if (saved.length !== current.length || saved.some((material, index) => material !== current[index])) return true
    } else if (saved !== current) return true
  }
  for (const [material, saved] of before.materialValues) {
    const current: Record<string, unknown> = {}
    for (const key of Object.keys(saved)) {
      const value = (material as unknown as Record<string, unknown>)[key]
      current[key] = value instanceof THREE.Color ? value.toArray() : value
    }
    const previous: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(saved)) previous[key] = value instanceof THREE.Color ? value.toArray() : value
    if (JSON.stringify(current) !== JSON.stringify(previous)) return true
  }
  return JSON.stringify(before.lights) !== JSON.stringify(state.lights)
    || JSON.stringify(before.hotspots) !== JSON.stringify(state.hotspots)
    || JSON.stringify(before.playerStart) !== JSON.stringify(state.playerStart)
    || before.projectName !== state.projectName
    || before.drawMode !== state.drawMode
    || JSON.stringify(before.culling) !== JSON.stringify(state.culling)
    || env(before.environment) !== env(state.environment)
}
const physicsDiffers = (before: EditorSnapshot, state: EditorState) => {
  if (before.items.length !== state.items.length || before.items.some((item, i) =>
    item.id !== state.items[i]?.id ||
    item.visible !== state.items[i]?.visible ||
    JSON.stringify(item.collider) !== JSON.stringify(state.items[i]?.collider)
  )) return true
  for (const [node, saved] of before.nodes) {
    const now = readNode(node)
    if (now.visible !== saved.visible || JSON.stringify(now.collider) !== JSON.stringify(saved.collider) ||
      now.parent !== saved.parent || now.childIndex !== saved.childIndex ||
      now.position.some((v, i) => Math.abs(v - saved.position[i]) > 1e-6) ||
      now.quaternion.some((v, i) => Math.abs(v - saved.quaternion[i]) > 1e-6) ||
      now.scale.some((v, i) => Math.abs(v - saved.scale[i]) > 1e-6)) return true
  }
  return false
}
const withHistory = (state:EditorState,next:Partial<EditorState>):Partial<EditorState> =>
  state.pendingEdit ? next : ({...next,past:[...state.past.slice(-49),capture(state)],future:[],canUndo:true,canRedo:false})
const uniqueName = (base:string, used:string[]) => {
  let name = `${base} Copy`, index = 2
  while (used.includes(name)) name = `${base} Copy ${index++}`
  return name
}
const findNode = (items:SceneItem[],itemId:string,nodeId:string|null) => {
  const item=items.find(entry=>entry.id===itemId)
  if(!item)return {item,node:null as Object3D|null}
  return {item,node:nodeId?item.object.getObjectByProperty('uuid',nodeId)??null:item.object}
}

export const useEditor=create<EditorState>((set)=>({
  items:[],selection:null,multiSelection:[],
  lights:[
    {id:'light-default',name:'Ambient Fill',kind:'ambient',color:'#ffffff',intensity:.7,position:[0,3,0],castShadow:false},
    {id:'light-sun',name:'Sun',kind:'directional',color:'#fff1dc',intensity:2.2,position:[5,8,4],castShadow:true}
  ],
  environment:{name:'Default environment',backgroundVisible:false,intensity:1,rotation:0},
  hotspots:[],playerStart:copyPlayerStart(DEFAULT_PLAYER_START),
  projectName:DEFAULT_PROJECT_NAME,drawMode:'shaded',culling:{...DEFAULT_CULLING},
  past:[],future:[],pendingEdit:null,revision:0,physicsRevision:0,canUndo:false,canRedo:false,
  addItem:item=>set(s=>({...withHistory(s,{items:[...s.items,item],selection:{type:'object',itemId:item.id,nodeId:null}}),multiSelection:[{itemId:item.id,nodeId:null}],physicsRevision:s.physicsRevision+1})),
  select:selection=>set({selection,multiSelection:selection?.type==='object'?[{itemId:selection.itemId,nodeId:selection.nodeId}]:[]}),
  selectObjects:targets=>{const unique=targets.filter((target,index)=>targets.findIndex(other=>other.itemId===target.itemId&&other.nodeId===target.nodeId)===index);const primary=unique[unique.length-1];set({selection:primary?{type:'object',...primary}:null,multiSelection:unique})},
  replaceProject:(items,lights,environment,hotspots=[],playerStart=DEFAULT_PLAYER_START,projectName=DEFAULT_PROJECT_NAME,drawMode='shaded',culling=DEFAULT_CULLING)=>set(s=>({items,selection:null,multiSelection:[],lights,environment,hotspots:copyHotspots(hotspots),playerStart:copyPlayerStart(playerStart),projectName,drawMode,culling:{...culling},past:[],future:[],pendingEdit:null,revision:s.revision+1,physicsRevision:s.physicsRevision+1,canUndo:false,canRedo:false})),
  setProjectName:name=>set(s=>withHistory(s,{projectName:name})),
  setDrawMode:drawMode=>set(s=>drawMode===s.drawMode?s:withHistory(s,{drawMode})),
  setCulling:update=>set(s=>withHistory(s,{culling:update({...s.culling})})),
  setPlayerStart:update=>set(s=>({ ...withHistory(s,{playerStart:copyPlayerStart(update(copyPlayerStart(s.playerStart)))}), revision:s.revision+1 })),
  addHotspot:hotspot=>set(s=>({...withHistory(s,{hotspots:[...s.hotspots,hotspot],selection:{type:'hotspot',id:hotspot.id}}),multiSelection:[]})),
  updateHotspot:(id,patch)=>set(s=>withHistory(s,{hotspots:s.hotspots.map(h=>h.id===id?{...h,...patch}:h)})),
  removeHotspot:id=>set(s=>({...withHistory(s,{hotspots:s.hotspots.filter(h=>h.id!==id)}),selection:s.selection?.type==='hotspot'&&s.selection.id===id?{type:'hotspots'}:s.selection})),
  toggleVisibility:id=>set(s=>{
    const next=withHistory(s,{})
    const items=s.items.map(item=>{if(item.id!==id)return item;const visible=!item.visible;item.object.visible=visible;return {...item,visible}})
    return {...next,items,revision:s.revision+1,physicsRevision:s.physicsRevision+1}
  }),
  toggleNodeVisibility:node=>set(s=>{
    const next=withHistory(s,{})
    setNodeHidden(node,node.visible)
    return {...next,revision:s.revision+1,physicsRevision:s.physicsRevision+1}
  }),
  setNodeTransform:(node,key,axis,value)=>set(s=>{
    const next=withHistory(s,{})
    if(key==='rotation'){const angles=[node.rotation.x,node.rotation.y,node.rotation.z];angles[axis]=value*Math.PI/180;node.rotation.set(angles[0],angles[1],angles[2])}
    else node[key].setComponent(axis,value)
    return {...next,revision:s.revision+1,physicsRevision:s.physicsRevision+1}
  }),
  renameObject:(itemId,nodeId,name)=>set(s=>{
    const clean=name.trim()
    if(!clean)return s
    const {item,node}=findNode(s.items,itemId,nodeId)
    if(!item||!node)return s
    const next=withHistory(s,{})
    node.name=clean
    const items=node===item.object?s.items.map(entry=>entry.id===itemId?{...entry,name:clean}:entry):s.items
    return {...next,items,revision:s.revision+1}
  }),
  deleteObject:(itemId,nodeId)=>set(s=>{
    const {item,node}=findNode(s.items,itemId,nodeId)
    if(!item||!node)return s
    const next=withHistory(s,{})
    if(node===item.object){
      const items=s.items.filter(entry=>entry.id!==itemId)
      return {...next,items,selection:null,multiSelection:[],revision:s.revision+1,physicsRevision:s.physicsRevision+1}
    }
    node.removeFromParent()
    return {...next,selection:null,multiSelection:[],revision:s.revision+1,physicsRevision:s.physicsRevision+1}
  }),
  duplicateObject:(itemId,nodeId)=>set(s=>{
    const {item,node}=findNode(s.items,itemId,nodeId)
    if(!item||!node)return s
    const next=withHistory(s,{})
    const clone=node.clone(true)
    clone.name=uniqueName(node.name,s.items.flatMap(entry=>{const names:string[]=[];entry.object.traverse(n=>names.push(n.name));return names}))
    if(node===item.object){
      const id=crypto.randomUUID()
      const duplicate={...item,id,name:uniqueName(item.name,s.items.map(entry=>entry.name)),object:clone,assetData:item.assetData?.slice()}
      const index=s.items.findIndex(entry=>entry.id===itemId)
      const items=[...s.items];items.splice(index+1,0,duplicate)
      return {...next,items,selection:{type:'object',itemId:id,nodeId:null},multiSelection:[{itemId:id,nodeId:null}],revision:s.revision+1,physicsRevision:s.physicsRevision+1}
    }
    const parent=node.parent
    if(!parent)return s
    const index=parent.children.indexOf(node)
    parent.add(clone)
    const current=parent.children.indexOf(clone)
    parent.children.splice(current,1)
    parent.children.splice(index+1,0,clone)
    return {...next,selection:{type:'object',itemId,nodeId:clone.uuid},multiSelection:[{itemId,nodeId:clone.uuid}],revision:s.revision+1,physicsRevision:s.physicsRevision+1}
  }),
  reparentObject:(itemId,nodeId,targetNodeId)=>set(s=>{
    const {item,node}=findNode(s.items,itemId,nodeId)
    if(!item||!node||node===item.object)return s
    const target=targetNodeId?item.object.getObjectByProperty('uuid',targetNodeId):item.object
    if(!target||target===node||node.parent===target||node.getObjectById(target.id))return s
    const next=withHistory(s,{})
    node.updateWorldMatrix(true,false)
    target.updateWorldMatrix(true,false)
    const world=node.matrixWorld.clone()
    target.add(node)
    const local=target.matrixWorld.clone().invert().multiply(world)
    local.decompose(node.position,node.quaternion,node.scale)
    node.updateMatrix()
    return {...next,selection:{type:'object',itemId,nodeId},multiSelection:[{itemId,nodeId}],revision:s.revision+1,physicsRevision:s.physicsRevision+1}
  }),
  setCollider:(id,kind,enabled)=>set(s=>({...withHistory(s,{items:s.items.map(item=>item.id===id?{...item,collider:{enabled,kind,isStatic:true}}:item)}),physicsRevision:s.physicsRevision+1})),
  setNodeCollider:(itemId,node,kind,enabled)=>set(s=>{
    const item=s.items.find(entry=>entry.id===itemId)
    if(!item||!node||!item.object.getObjectByProperty('uuid',node.uuid))return s
    const next=withHistory(s,{})
    let items=s.items
    if(enabled){
      // A newly enabled child collider replaces any collider on its ancestors.
      for(let parent=node.parent;parent;parent=parent.parent){
        if(parent.userData.archtourCollider)parent.userData.archtourCollider={...parent.userData.archtourCollider,enabled:false}
        if(parent===item.object)break
      }
      // A parent collider owns its subtree; clear child entries when enabling a parent.
      node.traverse(child=>{
        if(child!==node&&child.userData.archtourCollider)child.userData.archtourCollider={...child.userData.archtourCollider,enabled:false}
      })
    }
    node.userData.archtourCollider={enabled,kind,isStatic:true}
    if(node===item.object){
      items=s.items.map(entry=>entry.id===itemId?{...entry,collider:{enabled,kind,isStatic:true}}:entry)
    }else if(enabled&&item.collider?.enabled){
      items=s.items.map(entry=>entry.id===itemId?{...entry,collider:{...item.collider!,enabled:false}}:entry)
    }
    return {...next,items,revision:s.revision+1,physicsRevision:s.physicsRevision+1}
  }),
  addLight:light=>set(s=>({...withHistory(s,{lights:[...s.lights,light],selection:{type:'light',id:light.id}}),multiSelection:[]})),
  updateLight:(id,patch)=>set(s=>withHistory(s,{lights:s.lights.map(light=>light.id===id?{...light,...patch}:light)})),
  setEnvironment:patch=>set(s=>withHistory(s,{environment:{...s.environment,...patch}})),
  undo:()=>set(s=>{
    if(!s.past.length)return s
    const previous=s.past[s.past.length-1],current=capture(s)
    return {...restore(previous,s.items),selection:null,multiSelection:[],pendingEdit:null,revision:s.revision+1,physicsRevision:s.physicsRevision+1,past:s.past.slice(0,-1),future:[current,...s.future].slice(0,50),canUndo:s.past.length>1,canRedo:true}
  }),
  redo:()=>set(s=>{
    if(!s.future.length)return s
    const next=s.future[0],current=capture(s)
    return {...restore(next,s.items),selection:null,multiSelection:[],pendingEdit:null,revision:s.revision+1,physicsRevision:s.physicsRevision+1,past:[...s.past,current].slice(-50),future:s.future.slice(1),canUndo:true,canRedo:s.future.length>1}
  }),
  beginEdit:()=>set(s=>s.pendingEdit?s:{pendingEdit:capture(s)}),
  endEdit:()=>set(s=>{
    if(!s.pendingEdit)return s
    return differs(s.pendingEdit,s)
      ?{past:[...s.past.slice(-49),s.pendingEdit],future:[],pendingEdit:null,revision:s.revision+1,physicsRevision:s.physicsRevision+(physicsDiffers(s.pendingEdit,s)&&s.physicsRevision===s.pendingEdit.physicsRevision?1:0),canUndo:true,canRedo:false}
      :{pendingEdit:null}
  })
}))
