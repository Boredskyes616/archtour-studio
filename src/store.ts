import { create } from 'zustand'
import type { SceneItem, LightRecord, EnvironmentSettings, ColliderKind } from './types'

interface EditorState {
  items: SceneItem[]; selectedId: string | null; lights: LightRecord[]; environment: EnvironmentSettings
  addItem: (item: SceneItem) => void; select: (id: string | null) => void
  toggleVisibility: (id: string) => void
  setCollider: (id: string, kind: ColliderKind, enabled: boolean) => void
  addLight: (light: LightRecord) => void; updateLight: (id: string, patch: Partial<LightRecord>) => void
  setEnvironment: (patch: Partial<EnvironmentSettings>) => void
}
export const useEditor = create<EditorState>((set) => ({
  items: [], selectedId: null,
  lights: [
    { id: 'light-default', name: 'Ambient Fill', kind: 'ambient', color: '#ffffff', intensity: .7, position: [0,3,0], castShadow: false },
    { id: 'light-sun', name: 'Sun', kind: 'directional', color: '#fff1dc', intensity: 2.2, position: [5,8,4], castShadow: true }
  ],
  environment: { name: 'Default environment', backgroundVisible: true, intensity: 1, rotation: 0 },
  addItem: (item) => set(s => ({ items: [...s.items, item], selectedId: item.id })),
  select: (id) => set({ selectedId: id }),
  toggleVisibility: (id) => set(s => ({ items: s.items.map(item => {
    if (item.id !== id) return item
    const visible = !item.visible; item.object.visible = visible
    return { ...item, visible }
  }) })),
  setCollider: (id, kind, enabled) => set(s => ({ items: s.items.map(item => item.id === id ? { ...item, collider: { enabled, kind, isStatic: true } } : item) })),
  addLight: (light) => set(s => ({ lights: [...s.lights, light] })),
  updateLight: (id, patch) => set(s => ({ lights: s.lights.map(l => l.id === id ? { ...l, ...patch } : l) })),
  setEnvironment: (patch) => set(s => ({ environment: { ...s.environment, ...patch } }))
}))