import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { GizmoHelper, GizmoViewport, Grid, OrbitControls, TransformControls } from '@react-three/drei'
import { Physics, RigidBody, CuboidCollider, BallCollider, CapsuleCollider, ConvexHullCollider, TrimeshCollider } from '@react-three/rapier'
import { Suspense, useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import { useEditor } from './store'
import type { Culling, DrawMode, PlayerStart } from './projectIO'
import type { LightRecord, SceneItem } from './types'
RectAreaLightUniformsLib.init()

export type Tool = 'select' | 'translate' | 'rotate' | 'scale'
export type CameraView = 'perspective' | 'top' | 'front' | 'right' | 'frame' | 'spawn'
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
  if (light.kind === 'directional') return <directionalLight color={light.color} intensity={light.intensity} position={light.position} castShadow={light.castShadow}/>
  if (light.kind === 'point') return <pointLight color={light.color} intensity={light.intensity} position={light.position} distance={light.distance ?? 0} castShadow={light.castShadow}/>
  if (light.kind === 'spot') return <spotLight color={light.color} intensity={light.intensity} position={light.position} angle={light.angle ?? Math.PI/6} distance={light.distance ?? 0} castShadow={light.castShadow}/>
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
    <mesh position={playerStart.position}><sphereGeometry args={[.18, 16, 12]}/><meshBasicMaterial color={ACCENT} toneMapped={false}/></mesh>
    <mesh position={playerStart.target}><sphereGeometry args={[.08, 12, 8]}/><meshBasicMaterial color={ACCENT} toneMapped={false}/></mesh>
    <primitive object={line}/>
  </group>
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
  useEffect(() => {
    const side = culling.side === 'double' ? THREE.DoubleSide : culling.side === 'back' ? THREE.BackSide : THREE.FrontSide
    item.object.traverse(node => {
      const mesh = node as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.frustumCulled = culling.frustum
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      materials.forEach(material => {
        // 'front' is the default and means "as authored", so double-sided glTF materials
        // stay double-sided. The original is kept in userData, which survives save/open.
        material.userData.archtourSide ??= material.side
        material.side = culling.side === 'front' ? material.userData.archtourSide : side
        material.depthTest = culling.depthTest; material.depthWrite = culling.depthWrite; material.needsUpdate = true
      })
    })
  }, [item, culling.frustum, culling.side, culling.depthTest, culling.depthWrite])
  // Click selects the model; double-click drills into the mesh under the cursor.
  const pick = (e: ThreeEvent<MouseEvent>, deep: boolean) => {
    if (!isShown(e.object)) return
    e.stopPropagation()
    useEditor.getState().select({ type: 'object', itemId: item.id, nodeId: deep && e.object !== item.object ? e.object.uuid : null })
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

function ColliderBody({item}:{item:SceneItem}) {
  const collider = item.collider
  const revision = useEditor(s => s.pendingEdit ? -1 : s.revision)
  const geometry = useMemo(() => {
    const root = item.object
    root.updateWorldMatrix(true,true)
    const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert()
    const bounds = new THREE.Box3().setFromObject(root).applyMatrix4(inverse)
    const center = bounds.getCenter(new THREE.Vector3())
    const size = bounds.getSize(new THREE.Vector3())
    const scale = root.getWorldScale(new THREE.Vector3())
    const half = size.multiplyScalar(.5).multiply(scale)
    const localCenter = center.multiply(scale)
    const vertices:number[] = [], indices:number[] = []
    root.traverse(node => {
      const mesh = node as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry) return
      const position = mesh.geometry.getAttribute('position')
      if (!position) return
      const transform = new THREE.Matrix4().copy(inverse).multiply(mesh.matrixWorld)
      const offset = vertices.length / 3
      const point = new THREE.Vector3()
      for (let i=0;i<position.count;i++) {
        point.fromBufferAttribute(position,i).applyMatrix4(transform).multiply(scale)
        vertices.push(point.x,point.y,point.z)
      }
      const index = mesh.geometry.index
      if (index) for (let i=0;i<index.count;i++) indices.push(offset+index.getX(i))
      else for (let i=0;i<position.count;i++) indices.push(offset+i)
    })
    const position = root.getWorldPosition(new THREE.Vector3())
    const quaternion = root.getWorldQuaternion(new THREE.Quaternion())
    const euler = new THREE.Euler().setFromQuaternion(quaternion,'XYZ')
    return {half:[Math.max(half.x,.001),Math.max(half.y,.001),Math.max(half.z,.001)] as [number,number,number],center:[localCenter.x,localCenter.y,localCenter.z] as [number,number,number],position:[position.x,position.y,position.z] as [number,number,number],rotation:[euler.x,euler.y,euler.z] as [number,number,number],vertices:new Float32Array(vertices),indices:new Uint32Array(indices)}
  },[item.object,collider?.kind,revision])
  if (!collider?.enabled || !item.visible) return null
  const radius = Math.max(...geometry.half)
  return <RigidBody key={`${collider.kind}:${revision}`} type="fixed" colliders={false} position={geometry.position} rotation={geometry.rotation}>
    {collider.kind==='sphere' ? <BallCollider args={[radius]} position={geometry.center}/> :
     collider.kind==='capsule' ? <CapsuleCollider args={[Math.max(0,geometry.half[1]-Math.min(geometry.half[0],geometry.half[2])),Math.min(geometry.half[0],geometry.half[2])]} position={geometry.center}/> :
     collider.kind==='convexHull' && geometry.vertices.length>=12 ? <ConvexHullCollider args={[geometry.vertices]}/> :
     collider.kind==='trimesh' && geometry.vertices.length>=9 && geometry.indices.length>=3 ? <TrimeshCollider args={[geometry.vertices,geometry.indices]}/> :
     <CuboidCollider args={geometry.half} position={geometry.center}/>}
  </RigidBody>
}

function DrawModeSetup({mode}:{mode:DrawMode}) {
  const scene = useThree(state => state.scene)
  useEffect(() => {
    if (mode === 'shaded') { scene.overrideMaterial = null; return }
    const material: THREE.Material = mode === 'depth'
      ? new THREE.MeshDepthMaterial({depthPacking:THREE.BasicDepthPacking, side:THREE.DoubleSide, toneMapped:false})
      : mode === 'normals'
        ? new THREE.MeshNormalMaterial()
        : new THREE.MeshBasicMaterial({color:'#d8dbe0',wireframe:true})
    scene.overrideMaterial = material
    return () => { if (scene.overrideMaterial === material) scene.overrideMaterial = null; material.dispose() }
  }, [scene, mode])
  return null
}
/** Exposes camera actions to the toolbar and inspector, which live outside the canvas. */
function CameraRig({ onReady, playerStart }: { onReady: (api: ViewportApi) => void; playerStart: PlayerStart }) {
  const camera = useThree(s => s.camera)
  const controls = useThree(s => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null
  useEffect(() => {
    if (!controls) return
    const move = (position: THREE.Vector3, target: THREE.Vector3) => { camera.position.copy(position); controls.target.copy(target); controls.update() }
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
        } else items.forEach(i => box.expandByObject(i.object))
        if (box.isEmpty()) return
        const center = box.getCenter(new THREE.Vector3())
        const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, .5)
        const fit = radius / Math.sin(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov / 2))
        move(camera.position.clone().sub(target).normalize().multiplyScalar(fit).add(center), center)
      },
    })
  }, [camera, controls, onReady, playerStart])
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
  onRendererReady: (renderer: THREE.WebGLRenderer) => void
  onReady: (api: ViewportApi) => void
}
function SceneContents({tool,snap,drawMode,culling,showGrid,showAxes,playerStart,onReady}: ViewportProps) {
  const items = useEditor(s => s.items), lights = useEditor(s => s.lights)
  const selection = useEditor(s => s.selection)
  useEditor(s => s.revision)
  const item = selection?.type === 'object' ? items.find(i => i.id === selection.itemId) : undefined
  const node = item && (selection?.type === 'object' && selection.nodeId ? item.object.getObjectByProperty('uuid', selection.nodeId) : item.object)
  const {beginEdit,endEdit} = useEditor.getState()
  return <>
    <color attach="background" args={[BACKGROUND]}/>
    <EnvironmentSetup mode={drawMode}/>
    <DrawModeSetup mode={drawMode}/>
    {showGrid && <Grid infiniteGrid cellSize={1} sectionSize={5} cellThickness={.6} sectionThickness={.9} fadeDistance={45} sectionColor="#47474d" cellColor="#2c2c30"/>}
    {showAxes && <axesHelper args={[3]} position={[0,.002,0]}/>}
    <Suspense fallback={null}>{lights.map(light => <LightObject key={light.id} light={light}/>)}</Suspense>
    {lights.map(light => <LightHandle key={light.id} light={light} tool={tool} snap={snap}/>)}
    <SpawnMarker playerStart={playerStart}/>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.015,0]} receiveShadow><planeGeometry args={[500,500]}/><meshStandardMaterial color="#202023" roughness={.95}/></mesh>
    {items.map(i => <ImportedObject key={i.id} item={i} culling={culling}/>)}
    <Physics gravity={[0,-9.81,0]} debug={items.some(i=>i.collider?.enabled)}>{items.filter(i=>i.collider?.enabled).map(i=><ColliderBody key={i.id} item={i}/>)}</Physics>
    {node && <SelectionBounds object={node}/>}
    {node && node.parent && tool !== 'select' && <TransformControls key={node.uuid} object={node} mode={tool} size={.85} translationSnap={snap?0.25:undefined} rotationSnap={snap?Math.PI/12:undefined} scaleSnap={snap?0.1:undefined} onMouseDown={beginEdit} onMouseUp={endEdit}/>}
    <OrbitControls makeDefault/>
    <CameraRig onReady={onReady} playerStart={playerStart}/>
    <GizmoHelper alignment="bottom-right" margin={[52,56]}>
      <group scale={.7}><GizmoViewport axisColors={['#e0605a','#7fb35a','#5a8fe0']} labelColor="#111"/></group>
    </GizmoHelper>
  </>
}
export default function SceneViewport(props: ViewportProps) {
  return <Canvas onPointerMissed={(e) => { if (e.type === 'click') useEditor.getState().select(null) }} onCreated={({gl})=>props.onRendererReady(gl)} shadows camera={{position:[8,6,10],fov:45}} gl={{antialias:true,powerPreference:'high-performance'}}><SceneContents {...props}/></Canvas>
}
