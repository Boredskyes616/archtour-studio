import { Canvas, type ThreeEvent, useThree } from '@react-three/fiber'
import { Grid, OrbitControls, TransformControls } from '@react-three/drei'
import { Physics, RigidBody, CuboidCollider, BallCollider, CapsuleCollider, ConvexHullCollider, TrimeshCollider } from '@react-three/rapier'
import { Suspense, useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
RectAreaLightUniformsLib.init()
import { useEditor } from './store'
import type { LightRecord, SceneItem } from './types'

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
function EnvironmentSetup() {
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
    scene.background = environment.texture && environment.backgroundVisible
      ? environment.texture
      : new THREE.Color('#202329')
    scene.environmentIntensity = environment.intensity
    scene.backgroundIntensity = 1
    const rotation = THREE.MathUtils.degToRad(environment.rotation)
    scene.environmentRotation.set(0, rotation, 0)
    scene.backgroundRotation.set(0, rotation, 0)
  }, [scene, environment.texture, environment.backgroundVisible, environment.intensity, environment.rotation])
  return null
}
function ImportedObject({ item, culling }: { item: SceneItem; culling: {frustum:boolean;side:'front'|'back'|'double';depthTest:boolean;depthWrite:boolean} }) {
  useEffect(() => {
    const side = culling.side === 'double' ? THREE.DoubleSide : culling.side === 'back' ? THREE.BackSide : THREE.FrontSide
    item.object.traverse(node => {
      const mesh = node as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.frustumCulled = culling.frustum
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      materials.forEach(material => { material.side = side; material.depthTest = culling.depthTest; material.depthWrite = culling.depthWrite; material.needsUpdate = true })
    })
  }, [item, culling.frustum, culling.side, culling.depthTest, culling.depthWrite])
  const selected = useEditor(s => s.selectedId === item.id)
  const select = useEditor(s => s.select)
  return <group><primitive object={item.object} visible={item.visible} onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); select(item.id) }}/>{selected && item.object.visible && <SelectionBounds object={item.object}/>}</group>
}
function SelectionBounds({ object }: { object: THREE.Object3D }) {
  const box = useMemo(() => new THREE.Box3().setFromObject(object), [object])
  const helper = useMemo(() => new THREE.Box3Helper(box, '#d5a46b'), [box])
  useEffect(() => () => { helper.geometry.dispose(); (helper.material as THREE.Material).dispose() }, [helper])
  return <primitive object={helper}/>
}

function ColliderBody({item}:{item:SceneItem}) {
  const collider = item.collider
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
  },[item.object,collider?.kind])
  if (!collider?.enabled || !item.visible) return null
  const radius = Math.max(...geometry.half)
  return <RigidBody type="fixed" colliders={false} position={geometry.position} rotation={geometry.rotation}>
    {collider.kind==='sphere' ? <BallCollider args={[radius]} position={geometry.center}/> :
     collider.kind==='capsule' ? <CapsuleCollider args={[Math.max(0,geometry.half[1]-Math.min(geometry.half[0],geometry.half[2])),Math.min(geometry.half[0],geometry.half[2])]} position={geometry.center}/> :
     collider.kind==='convexHull' && geometry.vertices.length>=12 ? <ConvexHullCollider args={[geometry.vertices]}/> :
     collider.kind==='trimesh' && geometry.vertices.length>=9 && geometry.indices.length>=3 ? <TrimeshCollider args={[geometry.vertices,geometry.indices]}/> :
     <CuboidCollider args={geometry.half} position={geometry.center}/>}
  </RigidBody>
}

function DrawModeSetup({mode}:{mode:'shaded'|'wireframe'|'depth'|'normals'}) {
  const scene = useThree(state => state.scene)
  useEffect(() => {
    if (mode === 'shaded') { scene.overrideMaterial = null; return }
    const material: THREE.Material = mode === 'depth'
      ? new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking})
      : mode === 'normals'
        ? new THREE.MeshNormalMaterial()
        : new THREE.MeshBasicMaterial({color:'#d8dbe0',wireframe:true})
    scene.overrideMaterial = material
    return () => { if (scene.overrideMaterial === material) scene.overrideMaterial = null; material.dispose() }
  }, [scene, mode])
  return null
}
function SceneContents({mode,snap,drawMode,culling}:{mode:'translate'|'rotate'|'scale';snap:boolean;drawMode:'shaded'|'wireframe'|'depth'|'normals';culling:{frustum:boolean;side:'front'|'back'|'double';depthTest:boolean;depthWrite:boolean}}) {
  const items = useEditor(s => s.items), lights = useEditor(s => s.lights)
  const selectedId = useEditor(s => s.selectedId)
  const selected = items.find(item => item.id === selectedId)
  const beginTransform = useEditor(s => s.beginTransform), endTransform = useEditor(s => s.endTransform)
  return <>
    <color attach="background" args={['#202329']}/>
    <EnvironmentSetup/>
    <DrawModeSetup mode={drawMode}/>
    <Grid infiniteGrid cellSize={1} sectionSize={5} fadeDistance={45} sectionColor="#59616d" cellColor="#343a43"/>
    <Suspense fallback={null}>{lights.map(light => <LightObject key={light.id} light={light}/>)}</Suspense>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.015,0]} receiveShadow><planeGeometry args={[500,500]}/><meshStandardMaterial color="#282c32" roughness={.9}/></mesh>
    {items.map(item => <ImportedObject key={item.id} item={item} culling={culling}/>)}
    <Physics gravity={[0,-9.81,0]} debug={items.some(item=>item.collider?.enabled)}>{items.filter(item=>item.collider?.enabled).map(item=><ColliderBody key={item.id} item={item}/>)}</Physics>
    {selected && <TransformControls object={selected.object} mode={mode} translationSnap={snap?0.25:undefined} rotationSnap={snap?Math.PI/12:undefined} scaleSnap={snap?0.1:undefined} onMouseDown={beginTransform} onMouseUp={endTransform}/>}
    <OrbitControls makeDefault/>
  </>
}
export default function SceneViewport({onRendererReady,mode,snap,drawMode,culling}:{onRendererReady:(renderer:THREE.WebGLRenderer)=>void;mode:'translate'|'rotate'|'scale';snap:boolean;drawMode:'shaded'|'wireframe'|'depth'|'normals';culling:{frustum:boolean;side:'front'|'back'|'double';depthTest:boolean;depthWrite:boolean}}) {
  const select = useEditor(state => state.select)
  return <div className="viewport"><Canvas onPointerMissed={() => select(null)} onCreated={({gl})=>onRendererReady(gl)} shadows camera={{position:[8,6,10],fov:45}} gl={{antialias:true,powerPreference:'high-performance'}}><SceneContents mode={mode} snap={snap} drawMode={drawMode} culling={culling}/></Canvas><div className="viewport-hint">Drag to orbit <span>·</span> Right-drag to pan <span>·</span> Scroll to zoom</div></div>
}
