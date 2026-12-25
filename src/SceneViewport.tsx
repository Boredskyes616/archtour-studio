import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { GizmoHelper, GizmoViewport, Grid, OrbitControls, TransformControls } from '@react-three/drei'
import { Physics, RigidBody, CuboidCollider, BallCollider, CapsuleCollider, ConvexHullCollider, TrimeshCollider } from '@react-three/rapier'
import RAPIER from '@dimforge/rapier3d-compat'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import { useEditor } from './store'
import { applyCulling } from './culling'
import { normalizeOpaqueBlendMaterials } from './gltf'
import { createNormalizedDepthMaterial, updateNormalizedDepthMaterial } from './depth'
import { buildWorld, colliderShape, collectColliderEntries, createPlayer, resolveSpawn, type ColliderEntry } from './physics'
import { PLAYER, normalizePlayerDimensions, playerEyeHeight } from './player'
import PlayerCapsule from './components/PlayerCapsule'
import type { EditorSpawn } from './usePlayerSpawn'
import type { Culling, DrawMode, PlayerStart } from './projectIO'
import type { LightRecord, SceneItem, TourHotspot } from './types'
import type { ObjectSelection } from './store'
RectAreaLightUniformsLib.init()

export type Tool = 'select' | 'translate' | 'rotate' | 'scale'
export type CameraView = 'perspective' | 'top' | 'front' | 'right' | 'frame' | 'spawn'
export type ViewportCameraMode = 'editor' | 'preview'
export interface ViewportApi {
  view: (view: CameraView) => void
  currentView: () => PlayerStart
}
const ACCENT = '#ff6a3d'
const BACKGROUND = '#19191b'

function RectAreaLightObject({light}:{light:LightRecord}) {
  const object = useMemo(()=>new THREE.RectAreaLight(light.color,light.intensity,light.width??4,light.height??3),[light.id])
  useEffect(()=>{object.color.set(light.color);object.intensity=light.intensity;object.width=light.width??4;object.height=light.height??3;object.position.fromArray(light.position);object.lookAt(0,0,0)},[object,light])
  return <primitive object={object}/>
}
function LightObject({ light }: { light: LightRecord }) {
  if (light.kind === 'ambient') return <ambientLight color={light.color} intensity={light.intensity}/>
  if (light.kind === 'hemisphere') return <hemisphereLight color={light.color} groundColor="#77716a" intensity={light.intensity}/>
  if (light.kind === 'directional') return <directionalLight color={light.color} intensity={light.intensity} position={light.position} castShadow={light.castShadow} shadow-bias={-.0005} shadow-normalBias={.03}/>
  if (light.kind === 'point') return <pointLight color={light.color} intensity={light.intensity} position={light.position} distance={light.distance ?? 0} castShadow={light.castShadow} shadow-bias={-.0005} shadow-normalBias={.03}/>
  if (light.kind === 'spot') return <spotLight color={light.color} intensity={light.intensity} position={light.position} angle={light.angle ?? Math.PI/6} distance={light.distance ?? 0} castShadow={light.castShadow} shadow-bias={-.0005} shadow-normalBias={.03}/>
  return <RectAreaLightObject light={light}/>
}
/** Clickable marker for a positional light, with a move gizmo when selected. */
function LightHandle({ light, tool, snap }: { light: LightRecord; tool: Tool; snap: boolean }) {
  const selected = useEditor(s => s.selection?.type === 'light' && s.selection.id === light.id)
  const [mesh, setMesh] = useState<THREE.Mesh | null>(null)
  if (light.kind === 'ambient' || light.kind === 'hemisphere') return null
  return <>
    <mesh ref={setMesh} position={light.position} onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); useEditor.getState().select({ type: 'light', id: light.id }) }}>
      <octahedronGeometry args={[.18]}/>
      <meshBasicMaterial color={selected ? ACCENT : light.color} wireframe={!selected} toneMapped={false}/>
    </mesh>
    {selected && mesh && tool !== 'select' && <TransformControls object={mesh} mode="translate" size={.75} translationSnap={snap ? .25 : undefined}
      onMouseDown={() => useEditor.getState().beginEdit()}
      onObjectChange={() => useEditor.getState().updateLight(light.id, { position: mesh.position.toArray() as LightRecord['position'] })}
      onMouseUp={() => useEditor.getState().endEdit()}/>}
  </>
}
function SpawnMarker({ playerStart }: { playerStart: PlayerStart }) {
  const selected = useEditor(s => s.selection?.type === 'spawn')
  const line = useMemo(() => new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: ACCENT })), [])
  useEffect(() => { line.geometry.setFromPoints([new THREE.Vector3(...playerStart.position), new THREE.Vector3(...playerStart.target)]) }, [line, playerStart])
  useEffect(() => () => { line.geometry.dispose(); (line.material as THREE.Material).dispose() }, [line])
  if (!selected) return null
  return <group>
    <mesh position={playerStart.position}><sphereGeometry args={[.06, 12, 8]}/><meshBasicMaterial color={ACCENT} toneMapped={false}/></mesh>
    <mesh position={playerStart.target}><sphereGeometry args={[.08, 12, 8]}/><meshBasicMaterial color={ACCENT} toneMapped={false}/></mesh>
    <primitive object={line}/>
  </group>
}
/** A camera is an independent scene object with its own helper and undoable transform. */
function SceneCameraObject({ id, camera, playerStart, tool, snap, setPlayerStart }: {
  id: 'camera-a' | 'camera-b'
  camera: THREE.PerspectiveCamera
  playerStart: PlayerStart
  tool: Tool
  snap: boolean
  setPlayerStart: ViewportProps['setPlayerStart']
}) {
  const selected = useEditor(s => s.selection?.type === 'camera' && s.selection.id === id)
  const helper = useMemo(() => new THREE.CameraHelper(camera), [camera])
  const transforms = playerStart.cameras ?? {
    cameraA: { position: playerStart.position, target: playerStart.target, fov: 45 },
    cameraB: { position: [8, 6, 10] as [number,number,number], target: [0, 1, 0] as [number,number,number], fov: 45 },
  }
  const value = id === 'camera-a' ? transforms.cameraA : transforms.cameraB
  useEffect(() => {
    camera.position.fromArray(value.position)
    camera.up.set(0, 1, 0)
    camera.lookAt(new THREE.Vector3(...value.target))
    camera.fov = value.fov
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    helper.update()
  }, [camera, helper, value.position, value.target, value.fov])
  useEffect(() => () => {
    helper.geometry.dispose()
    for (const material of Array.isArray(helper.material) ? helper.material : [helper.material]) material.dispose()
  }, [helper])
  useFrame(() => { if (selected) helper.update() })
  const commitTransform = () => {
    camera.updateMatrixWorld(true)
    const position = camera.position.clone()
    const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion)
    const target = position.clone().addScaledVector(direction, Math.max(.25, position.distanceTo(new THREE.Vector3(...value.target))))
    const key = id === 'camera-a' ? 'cameraA' : 'cameraB'
    setPlayerStart(current => {
      const currentCameras = current.cameras ?? transforms
      return { ...current, cameras: { ...currentCameras, [key]: {
        position: position.toArray().map(n => Number(n.toFixed(4))) as [number,number,number],
        target: target.toArray().map(n => Number(n.toFixed(4))) as [number,number,number],
        fov: camera.fov,
      } } }
    })
  }
  return <>
    <primitive object={camera}/>
    <primitive object={helper} visible={selected}/>
    {selected && tool !== 'select' && <TransformControls object={camera}
      mode={tool === 'scale' ? 'translate' : tool} size={.9}
      translationSnap={snap ? .25 : undefined} rotationSnap={snap ? Math.PI / 12 : undefined}
      onMouseDown={() => useEditor.getState().beginEdit()}
      onObjectChange={() => { camera.updateMatrixWorld(true); helper.update() }}
      onMouseUp={() => { commitTransform(); useEditor.getState().endEdit() }}/>}
  </>
}

function EnvironmentSetup({mode}:{mode:DrawMode}) {
  const gl = useThree(state => state.gl)
  const scene = useThree(state => state.scene)
  const environment = useEditor(state => state.environment)
  useEffect(() => {
    const source = environment.texture
    if (!source) {
      scene.environment = null
      return
    }
    const generator = new THREE.PMREMGenerator(gl)
    generator.compileEquirectangularShader()
    let target: THREE.WebGLRenderTarget | undefined
    try {
      target = generator.fromEquirectangular(source)
      scene.environment = target.texture
    } catch (error) {
      console.error('Environment processing failed:', error)
      scene.environment = null
    }
    return () => {
      if (target && scene.environment === target.texture) scene.environment = null
      target?.dispose()
      generator.dispose()
    }
  }, [gl, scene, environment.texture])
  useEffect(() => {
    // Override materials would repaint the HDRI backdrop, so debug modes use the flat colour.
    scene.background = mode === 'shaded' && environment.texture && environment.backgroundVisible
      ? environment.texture
      : new THREE.Color(BACKGROUND)
    scene.environmentIntensity = environment.intensity
    scene.backgroundIntensity = 1
    const rotation = THREE.MathUtils.degToRad(environment.rotation)
    scene.environmentRotation.set(0, rotation, 0)
    scene.backgroundRotation.set(0, rotation, 0)
  }, [scene, environment.texture, environment.backgroundVisible, environment.intensity, environment.rotation, mode])
  return null
}
function isShown(node: THREE.Object3D) {
  for (let n: THREE.Object3D | null = node; n; n = n.parent) if (!n.visible) return false
  return true
}
function ImportedObject({ item, culling }: { item: SceneItem; culling: Culling }) {
  useEffect(() => { normalizeOpaqueBlendMaterials(item.object) }, [item])
  useEffect(() => { applyCulling(item.object, culling) }, [item, culling.frustum, culling.side, culling.depthTest, culling.depthWrite])
  // Click selects the model; double-click drills into the mesh under the cursor.
  const pick = (e: ThreeEvent<MouseEvent>, deep: boolean) => {
    if (!isShown(e.object)) return
    e.stopPropagation()
    const target={itemId:item.id,nodeId:deep && e.object !== item.object ? e.object.uuid : null}
    const state=useEditor.getState()
    if(e.nativeEvent.ctrlKey||e.nativeEvent.metaKey||e.nativeEvent.shiftKey){
      const exists=state.multiSelection.some(x=>x.itemId===target.itemId&&x.nodeId===target.nodeId)
      state.selectObjects(exists?state.multiSelection.filter(x=>x.itemId!==target.itemId||x.nodeId!==target.nodeId):[...state.multiSelection,target])
    }else state.selectObjects([target])
  }
  return <primitive object={item.object} visible={item.visible}
    onClick={(e: ThreeEvent<MouseEvent>) => { if (e.delta < 4 && e.nativeEvent.detail < 2) pick(e, false) }}
    onDoubleClick={(e: ThreeEvent<MouseEvent>) => pick(e, true)}/>
}
function SelectionBounds({ object }: { object: THREE.Object3D }) {
  const helper = useMemo(() => new THREE.Box3Helper(new THREE.Box3(), new THREE.Color(ACCENT)), [])
  useEffect(() => () => { helper.geometry.dispose(); (helper.material as THREE.Material).dispose() }, [helper])
  useFrame(() => { helper.box.setFromObject(object); helper.visible = isShown(object) && !helper.box.isEmpty() })
  return <primitive object={helper}/>
}

function HotspotMarker({hotspot,tool,snap}:{hotspot:TourHotspot;tool:Tool;snap:boolean}) {
  const selected=useEditor(s=>s.selection?.type==='hotspot'&&s.selection.id===hotspot.id)
  const [object,setObject]=useState<THREE.Group|null>(null)
  useEffect(()=>{if(object)object.position.fromArray(hotspot.position)},[object,hotspot.position])
  return <>
    <group ref={setObject} position={hotspot.position} onClick={(event:ThreeEvent<MouseEvent>)=>{event.stopPropagation();useEditor.getState().select({type:'hotspot',id:hotspot.id})}}>
      <mesh position={[0,.08,0]}><sphereGeometry args={[.11,16,12]}/><meshBasicMaterial color={selected? '#ffffff' : ACCENT} toneMapped={false}/></mesh>
      <mesh position={[0,.08,0]}><ringGeometry args={[.14,.19,24]}/><meshBasicMaterial color={ACCENT} side={THREE.DoubleSide} transparent opacity={.9} toneMapped={false}/></mesh>
    </group>
    {selected&&object&&tool!=='select'&&<TransformControls object={object} mode={tool} size={.75} translationSnap={snap ? .25 : undefined} rotationSnap={snap?Math.PI/12:undefined} scaleSnap={snap ? .1 : undefined}
      onMouseDown={()=>useEditor.getState().beginEdit()}
      onObjectChange={()=>useEditor.getState().updateHotspot(hotspot.id,{position:object.position.toArray() as TourHotspot['position']})}
      onMouseUp={()=>useEditor.getState().endEdit()}/>}
  </>
}
function MultiSelectionTransform({targets,items,tool,snap}:{targets:ObjectSelection[];items:SceneItem[];tool:Tool;snap:boolean}) {
  const group=useMemo(()=>new THREE.Group(),[])
  const baseline=useRef<{group:THREE.Matrix4;nodes:Array<{node:THREE.Object3D;world:THREE.Matrix4}>}|null>(null)
  const nodes=useMemo(()=>{
    const resolved=targets.map(target=>{const root=items.find(item=>item.id===target.itemId)?.object;return root?(target.nodeId?root.getObjectByProperty('uuid',target.nodeId):root):null}).filter((node):node is THREE.Object3D=>!!node)
    return resolved.filter(node=>!resolved.some(other=>other!==node&&other.getObjectById(node.id)))
  },[targets,items])
  useEffect(()=>{
    const bounds=new THREE.Box3()
    nodes.forEach(node=>{node.updateWorldMatrix(true,false);bounds.expandByObject(node)})
    const center=bounds.isEmpty()?new THREE.Vector3():bounds.getCenter(new THREE.Vector3())
    group.position.copy(center);group.rotation.set(0,0,0);group.scale.set(1,1,1);group.updateMatrixWorld(true)
  },[group,nodes])
  const start=()=>{
    group.updateMatrixWorld(true)
    baseline.current={group:group.matrixWorld.clone(),nodes:nodes.map(node=>{node.updateWorldMatrix(true,false);return {node,world:node.matrixWorld.clone()}})}
    useEditor.getState().beginEdit()
  }
  const change=()=>{
    const saved=baseline.current
    if(!saved)return
    group.updateMatrixWorld(true)
    const delta=group.matrixWorld.clone().multiply(saved.group.clone().invert())
    for(const entry of saved.nodes){
      const world=delta.clone().multiply(entry.world)
      const parent=entry.node.parent
      const local=parent?(parent.updateWorldMatrix(true,false),parent.matrixWorld.clone().invert().multiply(world)):world
      local.decompose(entry.node.position,entry.node.quaternion,entry.node.scale)
      entry.node.updateMatrix();entry.node.updateWorldMatrix(false,true)
    }
  }
  const finish=()=>{
    baseline.current=null
    const bounds=new THREE.Box3();nodes.forEach(node=>bounds.expandByObject(node))
    if(!bounds.isEmpty())group.position.copy(bounds.getCenter(new THREE.Vector3()))
    group.rotation.set(0,0,0);group.scale.set(1,1,1);group.updateMatrixWorld(true)
    useEditor.getState().endEdit()
  }
  return <><primitive object={group}/>{tool!=='select'&&nodes.length>0&&<TransformControls object={group} mode={tool} size={.9} translationSnap={snap ? 0.25 : undefined} rotationSnap={snap?Math.PI/12:undefined} scaleSnap={snap ? 0.1 : undefined} onMouseDown={start} onObjectChange={change} onMouseUp={finish}/>}</>
}

function ColliderBody({entry}:{entry:ColliderEntry}) {
  const revision = useEditor(s => s.pendingEdit ? -1 : s.physicsRevision)
  const shape = useMemo(() => colliderShape(entry.root, entry.kind), [entry, revision])
  if (!shape) return null
  // Debug outline of exactly what the tour collides with.
  return <RigidBody key={`${shape.type}:${revision}`} type="fixed" colliders={false}>
    {shape.type==='box' ? <CuboidCollider args={shape.half} position={shape.center} quaternion={shape.quaternion}/> :
     shape.type==='sphere' ? <BallCollider args={[shape.radius]} position={shape.center}/> :
     shape.type==='capsule' ? <CapsuleCollider args={[shape.halfHeight,shape.radius]} position={shape.center} quaternion={shape.quaternion}/> :
     shape.type==='convexHull' ? <ConvexHullCollider args={[shape.vertices]}/> :
     <TrimeshCollider args={[shape.vertices,shape.indices]}/>}
  </RigidBody>
}

function DrawModeSetup({mode}:{mode:DrawMode}) {
  const scene = useThree(state => state.scene)
  const camera = useThree(state => state.camera)
  useFrame(() => {
    const material = scene.overrideMaterial
    if (mode === 'depth' && material) updateNormalizedDepthMaterial(material, camera)
  })
  useEffect(() => {
    if (mode === 'shaded') { scene.overrideMaterial = null; return }
    const material: THREE.Material = mode === 'depth'
      ? createNormalizedDepthMaterial()
      : mode === 'normals'
        ? new THREE.MeshNormalMaterial({ side: THREE.DoubleSide })
        : new THREE.MeshBasicMaterial({ color: '#d8dbe0', wireframe: true, side: THREE.DoubleSide })
    scene.overrideMaterial = material
    return () => {
      if (scene.overrideMaterial === material) scene.overrideMaterial = null
      material.dispose()
    }
  }, [scene, mode])
  return null
}
/** Exposes camera actions to the toolbar and inspector, which live outside the canvas. */
function CameraRig({ onReady, playerStart, camera, controlsRef, setPlayerStart }: { onReady: (api: ViewportApi) => void; playerStart: PlayerStart; camera: THREE.PerspectiveCamera; controlsRef: { current: any }; setPlayerStart: ViewportProps['setPlayerStart'] }) {
  const items = useEditor(s => s.items)
  const clipCamera = camera as THREE.PerspectiveCamera
  useFrame(() => {
    const bounds = new THREE.Box3()
    items.forEach(item => { if (item.visible) bounds.expandByObject(item.object) })
    if (bounds.isEmpty()) return
    const sphere = bounds.getBoundingSphere(new THREE.Sphere())
    const distance = camera.position.distanceTo(sphere.center)
    const near = Math.max(.02, distance - sphere.radius * 1.2)
    const far = Math.max(near + 10, distance + sphere.radius * 2.2)
    if (Math.abs(clipCamera.near - near) > .01 || Math.abs(clipCamera.far - far) > .1) {
      clipCamera.near = near; clipCamera.far = far; clipCamera.updateProjectionMatrix()
    }
  })
  useEffect(() => {
    const controls = controlsRef.current as { target: THREE.Vector3; update: () => void; addEventListener: (type: 'start'|'end', listener: () => void) => void; removeEventListener: (type: 'start'|'end', listener: () => void) => void } | null
    if (!controls) return
    const cameraKey = (playerStart.cameraRoles ?? {firstPerson:'camera-a',thirdPerson:'camera-b'}).thirdPerson === 'camera-a' ? 'cameraA' : 'cameraB'
    const saveOrbitCamera = () => setPlayerStart(current => {
      const defaults = current.cameras ?? {
        cameraA:{position:current.position,target:current.target,fov:camera.fov},
        cameraB:{position:[8,6,10] as [number,number,number],target:[0,1,0] as [number,number,number],fov:45},
      }
      return { ...current, cameras:{ ...defaults, [cameraKey]: {
        ...defaults[cameraKey],
        position:camera.position.toArray().map(n=>Number(n.toFixed(4))) as [number,number,number],
        target:controls.target.toArray().map(n=>Number(n.toFixed(4))) as [number,number,number],
      } } }
    })
    const onOrbitStart = () => useEditor.getState().beginEdit()
    const onOrbitEnd = () => { saveOrbitCamera(); useEditor.getState().endEdit() }
    controls.addEventListener('start', onOrbitStart)
    controls.addEventListener('end', onOrbitEnd)
    const move = (position: THREE.Vector3, target: THREE.Vector3) => {
      useEditor.getState().beginEdit()
      camera.position.copy(position)
      controls.target.copy(target)
      controls.update()
      saveOrbitCamera()
      useEditor.getState().endEdit()
    }
    onReady({
      currentView: () => {
        const round = (v: THREE.Vector3) => v.toArray().map(n => Number(n.toFixed(2))) as PlayerStart['position']
        return { position: round(camera.position), target: round(controls.target) }
      },
      view: view => {
        const target = controls.target.clone()
        const distance = camera.position.distanceTo(target)
        if (view === 'spawn') return move(new THREE.Vector3(...playerStart.position), new THREE.Vector3(...playerStart.target))
        if (view === 'perspective') return move(new THREE.Vector3(8,6,10), new THREE.Vector3(0,1,0))
        if (view === 'top') return move(target.clone().add(new THREE.Vector3(0, distance, .001)), target)
        if (view === 'front') return move(target.clone().add(new THREE.Vector3(0, 0, distance)), target)
        if (view === 'right') return move(target.clone().add(new THREE.Vector3(distance, 0, 0)), target)
        const { selection, items, lights } = useEditor.getState()
        const box = new THREE.Box3()
        if (selection?.type === 'object') {
          const root = items.find(i => i.id === selection.itemId)?.object
          const node = selection.nodeId ? root?.getObjectByProperty('uuid', selection.nodeId) : root
          if (node) box.setFromObject(node)
        } else if (selection?.type === 'light') {
          const light = lights.find(l => l.id === selection.id)
          if (light) box.setFromCenterAndSize(new THREE.Vector3(...light.position), new THREE.Vector3(2,2,2))
        } else if (selection?.type === 'spawn') {
          box.setFromCenterAndSize(new THREE.Vector3(...playerStart.position), new THREE.Vector3(2,2,2))
        } else items.forEach(i => box.expandByObject(i.object))
        if (box.isEmpty()) return
        const center = box.getCenter(new THREE.Vector3())
        const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, .5)
        const fit = radius / Math.sin(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov / 2))
        move(camera.position.clone().sub(target).normalize().multiplyScalar(fit).add(center), center)
      },
    })
    return () => {
      controls.removeEventListener('start', onOrbitStart)
      controls.removeEventListener('end', onOrbitEnd)
    }
  }, [camera, controlsRef, onReady, playerStart, setPlayerStart])
  return null
}

interface ViewportProps {
  tool: Tool
  snap: boolean
  drawMode: DrawMode
  culling: Culling
  showGrid: boolean
  showAxes: boolean
  playerStart: PlayerStart
  spawn: EditorSpawn | null
  showPlayer: boolean
  cameraMode: ViewportCameraMode
  setCameraMode: (mode: ViewportCameraMode) => void
  setPlayerStart: (update: (value: PlayerStart) => PlayerStart) => void
  onRendererReady: (renderer: THREE.WebGLRenderer) => void
  onReady: (api: ViewportApi) => void
}
function FirstPersonControls({ camera, enabled, playerObject, playerStart, setPlayerStart, colliderEntries, spawn, dimensions, eyeHeight }: {
  camera: THREE.PerspectiveCamera
  enabled: boolean
  playerObject: THREE.Group | null
  playerStart: PlayerStart
  setPlayerStart: ViewportProps['setPlayerStart']
  colliderEntries: ColliderEntry[]
  spawn: EditorSpawn | null
  dimensions: ReturnType<typeof normalizePlayerDimensions>
  eyeHeight: number
}) {
  const { gl } = useThree()
  const keys = useRef(new Set<string>())
  const dragging = useRef(false)
  const editing = useRef(false)
  const jumpQueued = useRef(false)
  const lastPointer = useRef({ x:0, y:0 })
  const yaw = useRef(0)
  const pitch = useRef(0)
  const physicsPlayer = useRef<ReturnType<typeof createPlayer> | null>(null)
  const physicsWorld = useRef<ReturnType<typeof buildWorld>['world'] | null>(null)
  const accumulator = useRef(0)
  const playerStartRef = useRef(playerStart); playerStartRef.current = playerStart
  const setPlayerStartRef = useRef(setPlayerStart); setPlayerStartRef.current = setPlayerStart
  const spawnRef = useRef(spawn); spawnRef.current = spawn
  const beginInteraction = () => {
    if (editing.current) return
    editing.current = true
    useEditor.getState().beginEdit()
  }
  const finishInteraction = () => {
    if (!editing.current) return
    editing.current = false
    if (playerObject) {
      const feet = playerObject.position
      const cameraPosition: [number,number,number] = [feet.x, feet.y + eyeHeight, feet.z]
      const direction = new THREE.Vector3(0,0,-1).applyQuaternion(camera.quaternion)
      const target = new THREE.Vector3(...cameraPosition).add(direction).toArray() as [number,number,number]
      const currentStart = playerStartRef.current
      const cameraKey = (currentStart.cameraRoles ?? {firstPerson:'camera-a',thirdPerson:'camera-b'}).firstPerson === 'camera-a' ? 'cameraA' : 'cameraB'
      setPlayerStartRef.current(current => {
        const defaults = current.cameras ?? {
          cameraA: { position: current.position, target: current.target, fov: 45 },
          cameraB: { position: [8,6,10] as [number,number,number], target: [0,1,0] as [number,number,number], fov: 45 },
        }
        return { ...current, position: cameraPosition, target, capsulePosition: cameraPosition, cameras: { ...defaults, [cameraKey]: { ...defaults[cameraKey], position: cameraPosition, target, fov: camera.fov } } }
      })
    }
    useEditor.getState().endEdit()
  }
  useEffect(() => {
    if (!enabled || !playerObject) {
      keys.current.clear(); dragging.current = false; jumpQueued.current = false
      return
    }
    let cancelled = false
    const direction = new THREE.Vector3()
    camera.getWorldDirection(direction)
    yaw.current = Math.atan2(-direction.x, -direction.z)
    pitch.current = Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1))
    const element = gl.domElement
    const movementKeys = new Set(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright',' ','shift'])
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase()
      if (!movementKeys.has(key)) return
      if ((event.target as HTMLElement | null)?.closest('input,textarea,select,[contenteditable="true"]')) return
      event.preventDefault()
      if (key === ' ') { beginInteraction(); jumpQueued.current = true; keys.current.add(key); return }
      if (!keys.current.has(key)) beginInteraction()
      keys.current.add(key)
    }
    const onKeyUp = (event: KeyboardEvent) => {
      keys.current.delete(event.key.toLowerCase())
      if (keys.current.size === 0 && !dragging.current) finishInteraction()
    }
    const onBlur = () => { keys.current.clear(); dragging.current = false; jumpQueued.current = false; finishInteraction() }
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      beginInteraction(); dragging.current = true
      lastPointer.current = { x:event.clientX, y:event.clientY }
      event.preventDefault()
    }
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging.current) return
      const dx = event.clientX - lastPointer.current.x, dy = event.clientY - lastPointer.current.y
      lastPointer.current = { x:event.clientX, y:event.clientY }
      yaw.current -= dx * 0.0028
      pitch.current = THREE.MathUtils.clamp(pitch.current - dy * 0.0028, -1.48, 1.48)
    }
    const onPointerUp = () => { dragging.current = false; if (keys.current.size === 0) finishInteraction() }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)
    element.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)
    void (async () => {
      await RAPIER.init()
      if (cancelled) return
      const built = buildWorld(colliderEntries)
      physicsWorld.current = built.world
      const saved = playerStartRef.current.capsulePosition ?? playerStartRef.current.position
      const fallbackFeet: [number,number,number] = [saved[0], saved[1] - eyeHeight, saved[2]]
      // Resolve against the exact world used by the controller. Never start a gravity-driven
      // capsule unless that world contains a usable floor beneath the configured spawn.
      const resolved = resolveSpawn(built.world, built.count, saved, dimensions)
      const feet = resolved.feet ?? spawnRef.current?.feet ?? fallbackFeet
      physicsPlayer.current = resolved.status === 'walk' ? createPlayer(built.world, feet, dimensions) : null
      playerObject.position.fromArray(feet)
      camera.position.set(feet[0], feet[1] + eyeHeight, feet[2])
      accumulator.current = 0
    })().catch(error => console.error('First-person physics initialization failed:', error))
    return () => {
      cancelled = true
      window.removeEventListener('keydown', onKeyDown, true); window.removeEventListener('keyup', onKeyUp, true); window.removeEventListener('blur', onBlur)
      element.removeEventListener('pointerdown', onPointerDown); window.removeEventListener('pointermove', onPointerMove); window.removeEventListener('pointerup', onPointerUp); window.removeEventListener('pointercancel', onPointerUp)
      keys.current.clear(); dragging.current = false; jumpQueued.current = false
      physicsPlayer.current = null
      physicsWorld.current?.free(); physicsWorld.current = null
      finishInteraction()
    }
  }, [camera, enabled, gl, playerObject, colliderEntries, dimensions.width, dimensions.height, eyeHeight])
  useFrame((_, delta) => {
    if (!enabled || !playerObject) return
    const pressed = keys.current
    const forward = Number(pressed.has('w') || pressed.has('arrowup')) - Number(pressed.has('s') || pressed.has('arrowdown'))
    const strafe = Number(pressed.has('d') || pressed.has('arrowright')) - Number(pressed.has('a') || pressed.has('arrowleft'))
    let x = -Math.sin(yaw.current) * forward + Math.cos(yaw.current) * strafe
    let z = -Math.cos(yaw.current) * forward - Math.sin(yaw.current) * strafe
    if (physicsPlayer.current) {
      accumulator.current += Math.min(delta, 0.05)
      while (accumulator.current >= PLAYER.fixedStep) {
        physicsPlayer.current.step({ x, z, jump: jumpQueued.current })
        jumpQueued.current = false
        accumulator.current -= PLAYER.fixedStep
      }
      const feet = physicsPlayer.current.feet()
      playerObject.position.set(feet[0], feet[1], feet[2])
    } else {
      // No valid floor collider: retain a stable, collision-free first-person camera.
      // This is preferable to silently applying gravity in an empty physics world.
      const length = Math.hypot(x, z)
      if (length > 1) { x /= length; z /= length }
      const speed = PLAYER.walkSpeed * Math.min(delta, 0.05)
      playerObject.position.x += x * speed
      playerObject.position.z += z * speed
      playerObject.position.y += (Number(pressed.has(' ')) - Number(pressed.has('shift'))) * speed
      jumpQueued.current = false
    }
    const feet = playerObject.position
    camera.position.set(feet.x, feet.y + eyeHeight, feet.z)
    camera.rotation.order = 'YXZ'
    camera.rotation.set(pitch.current, yaw.current, 0)
  })
  return null
}
function SceneContents({tool,snap,drawMode,culling,showGrid,showAxes,playerStart,spawn,showPlayer,cameraMode,setPlayerStart,onReady}: ViewportProps) {
  const items = useEditor(s => s.items), lights = useEditor(s => s.lights)
  // Collider metadata on nested meshes can change without replacing the items array.
  // Subscribe to the editor revision so the preview and walking world rebuild together.
  const colliderRevision = useEditor(s => s.physicsRevision)
  const colliderEntries = useMemo(() => collectColliderEntries(items), [items, colliderRevision])
  const selection = useEditor(s => s.selection), multiSelection = useEditor(s => s.multiSelection), hotspots = useEditor(s => s.hotspots)
  const item = selection?.type === 'object' ? items.find(i => i.id === selection.itemId) : undefined
  const node = item && (selection?.type === 'object' && selection.nodeId ? item.object.getObjectByProperty('uuid', selection.nodeId) : item.object)
  const selectedNodes = useMemo(()=>multiSelection.map(target=>{const root=items.find(entry=>entry.id===target.itemId)?.object;return root?(target.nodeId?root.getObjectByProperty('uuid',target.nodeId):root):null}).filter((value):value is THREE.Object3D=>!!value),[multiSelection,items])
  const {beginEdit,endEdit} = useEditor.getState()
  const setThree = useThree(s => s.set)
  const activeThreeCamera = useThree(s => s.camera) as THREE.PerspectiveCamera
  // R3F's state.camera changes when switching views. Capture the original Canvas
  // camera once so Camera A never changes identity during subsequent renders.
  const cameraARef = useRef<THREE.PerspectiveCamera | null>(null)
  if (!cameraARef.current) cameraARef.current = activeThreeCamera
  const cameraA = cameraARef.current
  const secondCamera = useMemo(() => {
    const camera = new THREE.PerspectiveCamera(45, 1, .08, 5000)
    camera.position.copy(cameraA.position)
    camera.quaternion.copy(cameraA.quaternion)
    camera.up.copy(cameraA.up)
    camera.name = 'Camera B'
    return camera
  }, [cameraA])
  cameraA.name = 'Camera A'
  const roles = playerStart.cameraRoles ?? { firstPerson:'camera-a' as const, thirdPerson:'camera-b' as const }
  const firstPersonCamera = roles.firstPerson === 'camera-a' ? cameraA : secondCamera
  const thirdPersonCamera = roles.thirdPerson === 'camera-a' ? cameraA : secondCamera
  const [playerCapsuleObject, setPlayerCapsuleObject] = useState<THREE.Group | null>(null)
  const orbitControlsRef = useRef<any>(null)
  const dimensions = useMemo(() => normalizePlayerDimensions({width:playerStart.capsuleWidth,height:playerStart.capsuleHeight}), [playerStart.capsuleWidth, playerStart.capsuleHeight])
  const eyeHeight = playerEyeHeight(dimensions)
  const capsuleProbe = playerStart.capsulePosition ?? playerStart.position
  const playerFeet = useMemo<[number, number, number]>(
    () => spawn?.feet ?? [capsuleProbe[0], capsuleProbe[1] - eyeHeight, capsuleProbe[2]],
    [spawn?.feet, capsuleProbe, eyeHeight]
  )
  useEffect(() => {
    const active = cameraMode === 'preview' ? firstPersonCamera : thirdPersonCamera
    setThree({ camera: active })
    return () => { setThree({ camera: thirdPersonCamera }) }
  }, [cameraMode, firstPersonCamera, thirdPersonCamera, setThree])
  return <>
    <color attach="background" args={[BACKGROUND]}/>
    <EnvironmentSetup mode={drawMode}/>
    <DrawModeSetup mode={drawMode}/>
    {showGrid && <Grid infiniteGrid cellSize={1} sectionSize={5} cellThickness={.6} sectionThickness={.9} fadeDistance={45} sectionColor="#47474d" cellColor="#2c2c30"/>}
    {showAxes && <axesHelper args={[3]} position={[0,.002,0]}/>}
    <Suspense fallback={null}>{lights.map(light => <LightObject key={light.id} light={light}/>)}</Suspense>
    {lights.map(light => <LightHandle key={light.id} light={light} tool={tool} snap={snap}/>)}
    <SpawnMarker playerStart={playerStart}/>
    <PlayerCapsule feet={playerFeet} dimensions={dimensions} preservePosition={cameraMode === 'preview'} visible={showPlayer || selection?.type === 'spawn'} onObjectReady={setPlayerCapsuleObject}/>
    {selection?.type === 'spawn' && playerCapsuleObject && tool !== 'select' && <TransformControls
      object={playerCapsuleObject} mode="translate" size={.9}
      translationSnap={snap ? .25 : undefined}
      onMouseDown={() => useEditor.getState().beginEdit()}
      onMouseUp={() => {
        const feet = playerCapsuleObject.position
        setPlayerStart(value => ({ ...value, capsulePosition: [feet.x, feet.y + eyeHeight, feet.z] }))
        useEditor.getState().endEdit()
      }}
    />}
    <SceneCameraObject id="camera-a" camera={cameraA} playerStart={playerStart} tool={tool} snap={snap} setPlayerStart={setPlayerStart}/>
    <SceneCameraObject id="camera-b" camera={secondCamera} playerStart={playerStart} tool={tool} snap={snap} setPlayerStart={setPlayerStart}/>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.015,0]} receiveShadow><planeGeometry args={[500,500]}/><meshStandardMaterial color="#202023" roughness={.95}/></mesh>
    {items.map(i => <ImportedObject key={i.id} item={i} culling={culling}/>)}
    {hotspots.map(hotspot=><HotspotMarker key={hotspot.id} hotspot={hotspot} tool={tool} snap={snap}/>)}
    <Physics gravity={[0,-PLAYER.gravity,0]} debug={colliderEntries.length>0}>{colliderEntries.map((entry,index)=><ColliderBody key={`${entry.root.uuid}:${index}`} entry={entry}/>)}</Physics>
    {selectedNodes.length>1 ? selectedNodes.map(selectedNode=><SelectionBounds key={selectedNode.uuid} object={selectedNode}/>) : node && <SelectionBounds object={node}/>}
    {multiSelection.length>1 && <MultiSelectionTransform targets={multiSelection} items={items} tool={tool} snap={snap}/>}
    {multiSelection.length<=1 && node && node.parent && tool !== 'select' && <TransformControls key={node.uuid} object={node} mode={tool} size={.85} translationSnap={snap?0.25:undefined} rotationSnap={snap?Math.PI/12:undefined} scaleSnap={snap?0.1:undefined} onMouseDown={beginEdit} onMouseUp={endEdit}/>}
    <FirstPersonControls camera={firstPersonCamera} enabled={cameraMode === 'preview'} playerObject={playerCapsuleObject} playerStart={playerStart} setPlayerStart={setPlayerStart} colliderEntries={colliderEntries} spawn={spawn} dimensions={dimensions} eyeHeight={eyeHeight}/>
    <OrbitControls ref={orbitControlsRef} makeDefault camera={thirdPersonCamera} enabled={cameraMode === 'editor'} enableRotate enableZoom enablePan/>
    <CameraRig onReady={onReady} playerStart={playerStart} camera={thirdPersonCamera} controlsRef={orbitControlsRef} setPlayerStart={setPlayerStart}/>
    <GizmoHelper alignment="bottom-right" margin={[52,56]}>
      <group scale={.7}><GizmoViewport axisColors={['#e0605a','#7fb35a','#5a8fe0']} labelColor="#111"/></group>
    </GizmoHelper>
  </>
}
export default function SceneViewport(props: ViewportProps) {
  return <Canvas onPointerMissed={(e) => { if (e.type === 'click') useEditor.getState().select(null) }} onCreated={({gl})=>props.onRendererReady(gl)} shadows camera={{position:[8,6,10],fov:45}} gl={{antialias:true,powerPreference:'high-performance',logarithmicDepthBuffer:true}}><SceneContents {...props}/></Canvas>
}
