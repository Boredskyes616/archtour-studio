import type { Object3D, Texture } from 'three'

export type LightKind = 'ambient' | 'hemisphere' | 'directional' | 'point' | 'spot' | 'rectArea'
export type ColliderKind = 'box' | 'sphere' | 'capsule' | 'convexHull' | 'trimesh'
export type HotspotAction = 'info' | 'url'

export interface SceneItem {
  id: string
  name: string
  object: Object3D
  visible: boolean
  assetData?: Uint8Array
  assetFileName?: string
  collider?: { enabled: boolean; kind: ColliderKind; isStatic: boolean }
}
export interface LightRecord {
  id: string
  name: string
  kind: LightKind
  color: string
  intensity: number
  position: [number, number, number]
  castShadow: boolean
  distance?: number
  angle?: number
  width?: number
  height?: number
}
export interface EnvironmentSettings {
  name: string
  backgroundVisible: boolean
  intensity: number
  rotation: number
  texture?: Texture
  sourceData?: Uint8Array
  sourceFileName?: string
}
export interface TourHotspot {
  id: string
  /** Legacy model association; hotspots are now independent world-space objects. */
  objectId?: string
  title: string
  description: string
  action: HotspotAction
  url?: string
  position: [number, number, number]
}
export interface ProjectDocument {
  schemaVersion: 1 | 2 | 3
  name: string
  objects: Array<{ id: string; name: string; visible: boolean; collider?: SceneItem['collider']; assetPath?: string; transform?: {position:[number,number,number];quaternion:[number,number,number,number];scale:[number,number,number]} }>
  lights: LightRecord[]
  hotspots?: TourHotspot[]
  environment: Omit<EnvironmentSettings, 'texture' | 'sourceData' | 'sourceFileName'> & { assetPath?: string | null }
}
