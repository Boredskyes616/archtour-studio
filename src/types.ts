import type { Object3D, Texture } from 'three'

export type LightKind = 'ambient' | 'hemisphere' | 'directional' | 'point' | 'spot' | 'rectArea'
export type ColliderKind = 'box' | 'sphere' | 'capsule' | 'convexHull' | 'trimesh'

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
  id: string; name: string; kind: LightKind; color: string; intensity: number
  position: [number, number, number]; castShadow: boolean; distance?: number; angle?: number; width?: number; height?: number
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
export type HotspotAction = 'info' | 'url'\nexport interface TourHotspot { id:string; objectId:string; title:string; description:string; action:HotspotAction; url?:string; position:[number,number,number] }\n\nexport interface ProjectDocument {
  schemaVersion: 1; name: string
  objects: Array<{ id: string; name: string; visible: boolean; collider?: SceneItem['collider'] }>
  lights: LightRecord[]
  environment: Omit<EnvironmentSettings, 'texture'>
}
