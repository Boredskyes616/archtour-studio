import * as THREE from 'three'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { createGLTFLoader } from './gltf'
import { applyHiddenNodes } from './visibility'
import type { EnvironmentSettings, LightRecord, SceneItem, TourHotspot } from './types'

export type CameraId = 'camera-a' | 'camera-b'
export type CameraRoles = { firstPerson: CameraId; thirdPerson: CameraId }
export type CameraTransform = { position: [number,number,number]; target: [number,number,number]; fov: number }
export type CameraTransforms = { cameraA: CameraTransform; cameraB: CameraTransform }
export type PlayerStart = { position: [number,number,number]; target: [number,number,number]; capsulePosition?: [number,number,number]; capsuleWidth?: number; capsuleHeight?: number; cameraRoles?: CameraRoles; cameras?: CameraTransforms }
export type DrawMode = 'shaded'|'wireframe'|'depth'|'normals'
export type Culling = { frustum:boolean; side:'front'|'back'|'double'; depthTest:boolean; depthWrite:boolean }

export const DEFAULT_CAMERA_ROLES: CameraRoles = { firstPerson:'camera-a', thirdPerson:'camera-b' }
export const DEFAULT_PLAYER_START: PlayerStart = { position:[8,6,10], target:[0,1,0], capsulePosition:[8,6,10], capsuleWidth:.64, capsuleHeight:1.8, cameraRoles:DEFAULT_CAMERA_ROLES, cameras:{ cameraA:{position:[8,6,10],target:[0,1,0],fov:45}, cameraB:{position:[8,6,10],target:[0,1,0],fov:45} } }
export const DEFAULT_CULLING: Culling = { frustum:false, side:'double', depthTest:true, depthWrite:true }
export const DEFAULT_PROJECT_NAME = 'Untitled Architectural Tour'

export interface SceneData {
  name: string
  items: SceneItem[]
  lights: LightRecord[]
  environment: EnvironmentSettings
  hotspots: TourHotspot[]
  playerStart: PlayerStart
  drawMode: DrawMode
  culling: Culling
}

export function downloadBlob(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type:'application/zip' })
  const url = URL.createObjectURL(blob), link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export async function importModel(file: File, renderer: THREE.WebGLRenderer): Promise<SceneItem> {
  const url = URL.createObjectURL(file)
  try {
    const {loader,dispose} = createGLTFLoader(renderer)
    let gltf
    try {
      await MeshoptDecoder.ready
      if (/\.glb$/i.test(file.name)) gltf = await loader.parseAsync(await file.arrayBuffer(), '')
      else gltf = await loader.loadAsync(url)
    } finally { dispose() }
    const object = gltf.scene
    object.name = file.name.replace(/\.[^.]+$/, '')
    object.traverse(child => { if ((child as THREE.Mesh).isMesh) { const mesh = child as THREE.Mesh; mesh.castShadow = true; mesh.receiveShadow = true } })
    applyHiddenNodes(object)
    return { id:crypto.randomUUID(), name:object.name || file.name, object, visible:true, assetData:new Uint8Array(await file.arrayBuffer()), assetFileName:file.name }
  } finally { URL.revokeObjectURL(url) }
}

async function loadEquirect(bytes: Uint8Array, fileName: string) {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer]))
  try {
    const texture = fileName.toLowerCase().endsWith('.exr')
      ? await new EXRLoader().loadAsync(url)
      : await new RGBELoader().loadAsync(url)
    texture.mapping = THREE.EquirectangularReflectionMapping
    texture.colorSpace = THREE.LinearSRGBColorSpace
    texture.needsUpdate = true
    return texture
  } finally { URL.revokeObjectURL(url) }
}

export async function importEnvironmentFile(file: File): Promise<Partial<EnvironmentSettings>> {
  const sourceData = new Uint8Array(await file.arrayBuffer())
  const texture = await loadEquirect(sourceData, file.name)
  return { name:file.name, texture, sourceData, sourceFileName:file.name, backgroundVisible:true }
}

function toBase64(bytes: Uint8Array) {
  let binary = ''
  for (let offset=0;offset<bytes.length;offset+=0x8000) binary += String.fromCharCode(...bytes.subarray(offset,offset+0x8000))
  return btoa(binary)
}

async function exportGLB(item: SceneItem) {
  const exported = await new GLTFExporter().parseAsync(item.object,{binary:true,onlyVisible:false})
  if (!(exported instanceof ArrayBuffer)) throw new Error(`Could not package ${item.name} as GLB`)
  return new Uint8Array(exported)
}

/** The single source of the visitor experience: used by both Preview and Export. */
export async function buildTourHtml({name,items,lights,environment,hotspots,playerStart,drawMode,culling}: SceneData) {
  const runtimeResponse = await fetch('/tour-runtime.js')
  if (!runtimeResponse.ok) throw new Error('Tour runtime bundle is missing. Deploy the latest build and retry.')
  const runtime = await runtimeResponse.text()
  const models = await Promise.all(items.map(async item => ({name:item.name,visible:item.visible,collider:item.collider?.enabled ? item.collider.kind : undefined,data:toBase64(await exportGLB(item))})))
  const environmentData = environment.sourceData ? toBase64(environment.sourceData) : undefined
  const title = name.trim() && name !== DEFAULT_PROJECT_NAME ? name.trim() : 'Architectural Virtual Tour'
  const data = {title,playerStart,drawMode,culling,models,lights,hotspots,environment:{backgroundVisible:environment.backgroundVisible,intensity:environment.intensity,rotation:environment.rotation,name:environment.name,data:environmentData,extension:environment.sourceFileName?.slice(environment.sourceFileName.lastIndexOf('.'))}}
  const json=JSON.stringify(data).replace(/</g,'\\u003c')
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title.replace(/&/g,'&amp;').replace(/</g,'&lt;')}</title><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Google+Sans:wght@400;500;600;700&display=swap" rel="stylesheet"><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#24272b;color:#fff;font:14px 'Google Sans',Arial,sans-serif}#tour-canvas{display:block;width:100%;height:100%}#tour-loading,#tour-error{position:fixed;inset:0;display:grid;place-items:center;background:#24272b;z-index:5;color:#fff}#tour-error{display:none;place-items:center;padding:30px;color:#ffb49b;text-align:center}#tour-error:not([hidden]){display:grid} .tour-help{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);padding:9px 13px;background:#17191dcc;border:1px solid #ffffff20;color:#d7d8d5;font-size:11px;white-space:nowrap;backdrop-filter:blur(12px)}#tour-hotspots{position:fixed;inset:0;pointer-events:none;z-index:3}.tour-hotspot{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;border:1px solid #fff;background:#ff4f12;color:#fff;padding:8px 12px;border-radius:999px;font:600 11px 'Google Sans',Arial,sans-serif;box-shadow:0 3px 18px #0005;cursor:pointer}.tour-modal{position:fixed;inset:0;z-index:8;display:grid;place-items:center;background:#0009;padding:24px}.tour-modal section{position:relative;width:min(440px,100%);background:#fff;color:#222;padding:28px;box-shadow:0 20px 70px #0005}.tour-modal h2{font-size:20px;margin:0 30px 12px 0}.tour-modal p{font-size:14px;line-height:1.6;white-space:pre-wrap}.tour-modal .close{position:absolute;right:12px;top:10px;border:0;background:none;font-size:26px;cursor:pointer}#tour-hotspots{position:fixed;inset:0;pointer-events:none;z-index:3}.tour-hotspot{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;border:1px solid #fff;background:#ff4f12;color:#fff;padding:8px 12px;border-radius:999px;font:600 11px system-ui;box-shadow:0 3px 18px #0005;cursor:pointer}.tour-modal{position:fixed;inset:0;z-index:8;display:grid;place-items:center;background:#0009;padding:24px}.tour-modal section{position:relative;width:min(440px,100%);background:#fff;color:#222;padding:28px;box-shadow:0 20px 70px #0005}.tour-modal h2{font-size:20px;margin:0 30px 12px 0}.tour-modal p{font-size:14px;line-height:1.6;white-space:pre-wrap}.tour-modal .close{position:absolute;right:12px;top:10px;border:0;background:none;font-size:26px;cursor:pointer}#tour-mobile-pad{position:fixed;left:18px;bottom:58px;z-index:4;display:none;gap:6px;flex-direction:column;touch-action:none;user-select:none}#tour-mobile-pad>button{align-self:center}#tour-mobile-pad>div{display:flex;gap:6px}#tour-mobile-pad button{width:48px;height:48px;border:1px solid #ffffff55;border-radius:15px;background:#15171dcc;color:white;font:600 16px 'Google Sans',sans-serif;backdrop-filter:blur(14px);touch-action:none}#tour-mobile-pad button:active{background:#ff4f12}@media(pointer:coarse),(max-width:760px){#tour-mobile-pad{display:flex}.tour-help{bottom:12px;left:auto;right:12px;transform:none;font-size:10px}}</style></head><body><div id="tour-loading">Preparing your tour…</div><div id="tour-error" hidden></div><canvas id="tour-canvas"></canvas><div id="tour-hotspots"></div><div class="tour-help" id="tour-help">Drag to look around · Scroll to zoom · Right-drag to pan</div><script id="tour-data" type="application/json">${json}</script><script>${runtime}</script></body></html>`
  return html
}


function tourZipFileName(name: string) {
  const base = name.trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/[. ]+$/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 100) || 'architectural-tour'
  return base.toLowerCase().endsWith('.zip') ? base : base + '.zip'
}

export async function exportTourZip(scene: SceneData) {
  const html = await buildTourHtml(scene)
  downloadBlob(zipSync({'index.html':strToU8(html)},{level:9}), `${tourZipFileName(scene.name)}`)
}

export type ProjectFileHandle = FileSystemFileHandle & {
  queryPermission: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
  requestPermission: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
}
type SavePickerWindow = Window & {
  showSaveFilePicker?: (options?: {
    suggestedName?: string
    types?: Array<{ description: string; accept: Record<string, string[]> }>
    excludeAcceptAllOption?: boolean
  }) => Promise<ProjectFileHandle>
  showOpenFilePicker?: (options?: {
    multiple?: boolean
    types?: Array<{ description: string; accept: Record<string, string[]> }>
    excludeAcceptAllOption?: boolean
  }) => Promise<ProjectFileHandle[]>
}
const PROJECT_HANDLE_DB = 'archtour-studio-files'
const PROJECT_HANDLE_STORE = 'handles'
const PROJECT_HANDLE_KEY = 'active-project'

function openHandleDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise(resolve => {
    const request = indexedDB.open(PROJECT_HANDLE_DB, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(PROJECT_HANDLE_STORE)) request.result.createObjectStore(PROJECT_HANDLE_STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
  })
}

export async function persistProjectFileHandle(handle: ProjectFileHandle | null) {
  const db = await openHandleDatabase()
  if (!db) return
  await new Promise<void>(resolve => {
    const transaction = db.transaction(PROJECT_HANDLE_STORE, 'readwrite')
    const store = transaction.objectStore(PROJECT_HANDLE_STORE)
    if (handle) store.put(handle, PROJECT_HANDLE_KEY)
    else store.delete(PROJECT_HANDLE_KEY)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => resolve()
    transaction.onabort = () => resolve()
  })
  db.close()
}

export async function clearProjectFileHandle() { await persistProjectFileHandle(null) }

export async function pickProjectFile(): Promise<{ file: File; handle: ProjectFileHandle } | null> {
  const pickerWindow = window as SavePickerWindow
  if (!pickerWindow.showOpenFilePicker) return null
  const [handle] = await pickerWindow.showOpenFilePicker({
    multiple:false,
    types:[{description:'ArchTour project',accept:{'application/zip':['.archtour','.zip']}}],
    excludeAcceptAllOption:false,
  })
  return handle ? {file:await handle.getFile(),handle} : null
}

export async function restoreProjectFileHandle(): Promise<ProjectFileHandle | null> {
  const db = await openHandleDatabase()
  if (!db) return null
  const handle = await new Promise<ProjectFileHandle | null>(resolve => {
    const request = db.transaction(PROJECT_HANDLE_STORE, 'readonly').objectStore(PROJECT_HANDLE_STORE).get(PROJECT_HANDLE_KEY)
    request.onsuccess = () => resolve((request.result as ProjectFileHandle | undefined) ?? null)
    request.onerror = () => resolve(null)
  })
  db.close()
  return handle
}

function projectFileName(name: string) {
  const base = name.trim()
    .replace(/[<>:"/\\|?*\\u0000-\\u001f]/g, '-')
    .replace(/[. ]+$/g, '')
    .replace(/\\s+/g, ' ')
    .slice(0, 100) || 'architectural-tour'
  return base.endsWith('.archtour') ? base : `${base}.archtour`
}

export async function saveProjectArchive(
  scene: SceneData,
  renderSettings: { drawMode: DrawMode; culling: Culling },
  options: { handle?: ProjectFileHandle | null; saveAs?: boolean } = {},
): Promise<{ handle: ProjectFileHandle | null; fileName: string }> {
  const fileName = projectFileName(scene.name)
  const pickerWindow = window as SavePickerWindow
  let handle = options.saveAs ? null : options.handle ?? null

  // Choose or reauthorize the destination before lengthy GLB serialization,
  // while the Save / Save As click still carries browser user activation.
  if (!handle && pickerWindow.showSaveFilePicker) {
    handle = await pickerWindow.showSaveFilePicker({
      suggestedName:fileName,
      types:[{description:'ArchTour project',accept:{'application/zip':['.archtour']}}],
      excludeAcceptAllOption:true,
    })
  }
  if (handle) {
    // Opening a file grants read access. Ask for write access only when the
    // browser reports that it is not already granted; subsequent saves stay silent.
    const permission = await handle.queryPermission({mode:'readwrite'})
    if (permission !== 'granted') {
      const requested = await handle.requestPermission({mode:'readwrite'})
      if (requested !== 'granted') throw new Error('Write access was not granted. Use Save As to choose a writable destination.')
    }
  } else if (options.saveAs) {
    await persistProjectFileHandle(null)
  }

  const { name, items, lights, environment, hotspots, playerStart } = scene
  const files: Record<string, Uint8Array> = {}
  const objects = await Promise.all(items.map(async item => {
    const assetPath = `assets/models/${item.id}.glb`
    files[assetPath] = await exportGLB(item)
    return { id:item.id,name:item.name,visible:item.visible,collider:item.collider,assetPath }
  }))
  const project = {
    format:'archtour-project',schemaVersion:3,name:name.trim() || DEFAULT_PROJECT_NAME,
    objects,lights,hotspots,playerStart,renderSettings,
    environment:{name:environment.name,backgroundVisible:environment.backgroundVisible,intensity:environment.intensity,rotation:environment.rotation,assetPath:null as string|null}
  }
  if (environment.sourceData) {
    project.environment.assetPath = `assets/environments/${(environment.sourceFileName || 'environment.hdr').replace(/[^a-zA-Z0-9._-]/g,'_')}`
    files[project.environment.assetPath] = environment.sourceData
  }
  files['project.json'] = strToU8(JSON.stringify(project,null,2))
  const bytes = zipSync(files,{level:6})

  if (!handle) {
    // Browser fallback: downloads cannot be programmatically overwritten.
    downloadBlob(bytes,fileName)
    return {handle:null,fileName}
  }

  const writable = await handle.createWritable()
  try {
    await writable.write(bytes)
    await writable.close()
  } catch (error) {
    await writable.abort?.()
    throw error
  }
  await persistProjectFileHandle(handle)
  return {handle,fileName:handle.name || fileName}
}

export async function openProjectArchive(file: File, renderer: THREE.WebGLRenderer) {
  const archive = unzipSync(new Uint8Array(await file.arrayBuffer()))
  if (!archive['project.json']) throw new Error('Missing project.json')
  const project = JSON.parse(strFromU8(archive['project.json']))
  if (project.format !== 'archtour-project' || ![1,2,3].includes(project.schemaVersion)) throw new Error('Unsupported project format')
  const {loader,dispose} = createGLTFLoader(renderer)
  let items: SceneItem[]
  try { await MeshoptDecoder.ready; items = await Promise.all(project.objects.map(async (record: any) => {
    if (!record.assetPath || !archive[record.assetPath]) throw new Error(`Missing model asset for ${record.name}`)
    const bytes = archive[record.assetPath]
    const gltf = await loader.parseAsync(bytes.slice().buffer as ArrayBuffer, '')
    // Saving wraps each model in a new glTF scene. Unwrap it, so the hierarchy does not
    // gain a level on every save/open cycle and the root transform stays on the root.
    const object = !record.transform && gltf.scene.children.length === 1 ? gltf.scene.children[0] : gltf.scene
    object.removeFromParent()
    object.name = record.name
    if (record.transform) {
      object.position.fromArray(record.transform.position)
      object.quaternion.fromArray(record.transform.quaternion)
      object.scale.fromArray(record.transform.scale)
    }
    applyHiddenNodes(object)
    object.visible = record.visible
    return { id:record.id,name:record.name,visible:record.visible,collider:record.collider,object,assetData:bytes,assetFileName:record.assetPath.split('/').pop() }
  })) } finally { dispose() }
  const environment: EnvironmentSettings = { ...project.environment, texture:undefined, sourceData:undefined, sourceFileName:undefined }
  if (project.environment.assetPath && archive[project.environment.assetPath]) {
    const bytes = archive[project.environment.assetPath]
    environment.texture = await loadEquirect(bytes, project.environment.assetPath)
    environment.sourceData = bytes
    environment.sourceFileName = project.environment.assetPath.split('/').pop()
  }
  return {
    name: (project.name as string | undefined) || DEFAULT_PROJECT_NAME,
    items, environment,
    lights: project.lights as LightRecord[],
    hotspots: (project.hotspots ?? []) as TourHotspot[],
    playerStart: (project.playerStart ?? DEFAULT_PLAYER_START) as PlayerStart,
    drawMode: (project.renderSettings?.drawMode ?? 'shaded') as DrawMode,
    culling: (project.schemaVersion < 3 ? { ...(project.renderSettings?.culling ?? DEFAULT_CULLING), frustum:false, side:'double' } : (project.renderSettings?.culling ?? DEFAULT_CULLING)) as Culling,
  }
}
