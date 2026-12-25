import { create } from 'zustand'
import type { SceneItem, LightRecord, EnvironmentSettings, ColliderKind, TourHotspot } from './types'

interface ObjectTransform {
  position: [number, number, number]
  quaternion: [number, number, number, number]
  scale: [number, number, number]
}
interface EditorSnapshot {
  items: SceneItem[]
  lights: LightRecord[]
  environment: EnvironmentSettings
  transforms: Record<string, ObjectTransform>
}
interface EditorState {
  items: SceneItem[]
  selectedId: string | null
  lights: LightRecord[]
  environment: EnvironmentSettings
  past: EditorSnapshot[]
  future: EditorSnapshot[]
  pendingTransform: EditorSnapshot | null
  addItem: (item: SceneItem) => void
  select: (id: string | null) => void
  replaceProject: (items: SceneItem[], lights: LightRecord[], environment: EnvironmentSettings, hotspots?: TourHotspot[]) => void\n  addHotspot: (hotspot:TourHotspot) => void\n  updateHotspot: (id:string, patch:Partial<TourHotspot>) => void\n  removeHotspot: (id:string) => void
  toggleVisibility: (id: string) => void
  setCollider: (id: string, kind: ColliderKind, enabled: boolean) => void
  addLight: (light: LightRecord) => void
  updateLight: (id: string, patch: Partial<LightRecord>) => void
  setEnvironment: (patch: Partial<EnvironmentSettings>) => void
  undo: () => void
  redo: () => void
  beginTransform: () => void
  endTransform: () => void
  canUndo: boolean
  canRedo: boolean
}

const capture = (state: Pick<EditorState, 'items' | 'lights' | 'environment' | 'hotspots'>): EditorSnapshot => {
  const transforms: Record<string, ObjectTransform> = {}
  for (const item of state.items) {
    const p = item.object.position, q = item.object.quaternion, s = item.object.scale
    transforms[item.id] = {
      position: [p.x, p.y, p.z],
      quaternion: [q.x, q.y, q.z, q.w],
      scale: [s.x, s.y, s.z]
    }
  }
  return { items: [...state.items], lights: state.lights.map(light => ({ ...light, position: [...light.position] as [number, number, number] })), environment: { ...state.environment }, hotspots:state.hotspots.map(h=>({...h,position:[...h.position] as [number,number,number]})), transforms }
}
const restore = (snapshot: EditorSnapshot) => {
  for (const item of snapshot.items) {
    const t = snapshot.transforms[item.id]
    if (t) {
      item.object.position.set(...t.position)
      item.object.quaternion.set(...t.quaternion)
      item.object.scale.set(...t.scale)
    }
    item.object.visible = item.visible
  }
  return { items: [...snapshot.items], lights: snapshot.lights.map(light => ({ ...light, position: [...light.position] as [number, number, number] })), environment: { ...snapshot.environment }, hotspots:snapshot.hotspots.map(h=>({...h,position:[...h.position] as [number,number,number]})) }
}
const withHistory = (state: EditorState, next: Partial<EditorState>) => ({
  ...next,
  past: [...state.past.slice(-49), capture(state)],
  future: [],
  canUndo: true,
  canRedo: false
})

export const useEditor = create<EditorState>((set) => ({
  items: [], selectedId: null,
  lights: [
    { id: 'light-default', name: 'Ambient Fill', kind: 'ambient', color: '#ffffff', intensity: .7, position: [0,3,0], castShadow: false },
    { id: 'light-sun', name: 'Sun', kind: 'directional', color: '#fff1dc', intensity: 2.2, position: [5,8,4], castShadow: true }
  ],
  environment: { name: 'Default environment', backgroundVisible: false, intensity: 1, rotation: 0 },\n  hotspots: [],
  past: [], future: [], pendingTransform: null, canUndo: false, canRedo: false,
  addItem: item => set(s => ({ ...withHistory(s, { items: [...s.items, item], selectedId: item.id }) })),
  select: id => set({ selectedId: id }),
  replaceProject: (items, lights, environment, hotspots=[]) => set({ items, selectedId: null, lights, environment, hotspots, past: [], future: [], pendingTransform: null, canUndo: false, canRedo: false }),\n  addHotspot: hotspot => set(s => withHistory(s,{hotspots:[...s.hotspots,hotspot]})),\n  updateHotspot: (id,patch) => set(s => withHistory(s,{hotspots:s.hotspots.map(h=>h.id===id?{...h,...patch}:h)})),\n  removeHotspot: id => set(s => withHistory(s,{hotspots:s.hotspots.filter(h=>h.id!==id)})),
  toggleVisibility: id => set(s => {
    const items = s.items.map(item => {
      if (item.id !== id) return item
      const visible = !item.visible
      item.object.visible = visible
      return { ...item, visible }
    })
    return withHistory(s, { items })
  }),
  setCollider: (id, kind, enabled) => set(s => withHistory(s, {
    items: s.items.map(item => item.id === id ? { ...item, collider: { enabled, kind, isStatic: true } } : item)
  })),
  addLight: light => set(s => withHistory(s, { lights: [...s.lights, light] })),
  updateLight: (id, patch) => set(s => withHistory(s, { lights: s.lights.map(light => light.id === id ? { ...light, ...patch } : light) })),
  setEnvironment: patch => set(s => withHistory(s, { environment: { ...s.environment, ...patch } })),
  undo: () => set(s => {
    if (!s.past.length) return s
    const previous = s.past[s.past.length - 1]
    return { ...restore(previous), past: s.past.slice(0, -1), future: [capture(s), ...s.future].slice(0, 50), canUndo: s.past.length > 1, canRedo: true }
  }),
  redo: () => set(s => {
    if (!s.future.length) return s
    const next = s.future[0]
    return { ...restore(next), past: [...s.past, capture(s)].slice(-50), future: s.future.slice(1), canUndo: true, canRedo: s.future.length > 1 }
  }),
  beginTransform: () => set(s => ({ pendingTransform: capture(s) })),
  endTransform: () => set(s => {
    if (!s.pendingTransform) return s
    const changed = s.items.some(item => {
      const before = s.pendingTransform?.transforms[item.id]
      return before && (!item.object.position.toArray().every((v, i) => Math.abs(v - before.position[i]) < 1e-6)
        || !item.object.quaternion.toArray().every((v, i) => Math.abs(v - before.quaternion[i]) < 1e-6)
        || !item.object.scale.toArray().every((v, i) => Math.abs(v - before.scale[i]) < 1e-6))
    })
    return changed ? { past: [...s.past.slice(-49), s.pendingTransform], future: [], pendingTransform: null, canUndo: true, canRedo: false } : { pendingTransform: null }
  })
}))
