import { Canvas, type ThreeEvent } from '@react-three/fiber'
import { Environment, Grid, OrbitControls, TransformControls } from '@react-three/drei'
import { Suspense, useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useEditor } from './store'
import type { LightRecord, SceneItem } from './types'

function LightObject({ light }: { light: LightRecord }) {
  if (light.kind === 'ambient') return <ambientLight color={light.color} intensity={light.intensity}/>
  if (light.kind === 'hemisphere') return <hemisphereLight color={light.color} groundColor="#77716a" intensity={light.intensity}/>
  if (light.kind === 'directional') return <directionalLight color={light.color} intensity={light.intensity} position={light.position} castShadow={light.castShadow}/>
  if (light.kind === 'point') return <pointLight color={light.color} intensity={light.intensity} position={light.position} distance={light.distance ?? 0} castShadow={light.castShadow}/>
  if (light.kind === 'spot') return <spotLight color={light.color} intensity={light.intensity} position={light.position} angle={light.angle ?? Math.PI/6} distance={light.distance ?? 0} castShadow={light.castShadow}/>
  return <pointLight color={light.color} intensity={light.intensity * .35} position={light.position}/>
}
function ImportedObject({ item }: { item: SceneItem }) {
  const selected = useEditor(s => s.selectedId === item.id)
  const select = useEditor(s => s.select)
  return <group><primitive object={item.object} visible={item.visible} onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); select(item.id) }}/>{selected && item.object.visible && <SelectionBounds object={item.object}/>}</group>
}
function SelectionBounds({ object }: { object: THREE.Object3D }) {
  const box = useMemo(() => new THREE.Box3().setFromObject(object), [object])
  const helper = useMemo(() => new THREE.Box3Helper(box, '#ff9d42'), [box])
  useEffect(() => () => { helper.geometry.dispose(); (helper.material as THREE.Material).dispose() }, [helper])
  return <primitive object={helper}/>
}
function SceneContents() {
  const items = useEditor(s => s.items), lights = useEditor(s => s.lights)
  const environment = useEditor(s => s.environment), selectedId = useEditor(s => s.selectedId)
  const selected = items.find(item => item.id === selectedId)
  return <>
    <color attach="background" args={['#202329']}/>
    <Grid infiniteGrid cellSize={1} sectionSize={5} fadeDistance={45} sectionColor="#59616d" cellColor="#343a43"/>
    <Suspense fallback={null}>{environment.texture ? <primitive object={environment.texture} attach="scene.environment"/> : <Environment preset="city"/>}</Suspense>
    {lights.map(light => <LightObject key={light.id} light={light}/>)}
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.015,0]} receiveShadow><planeGeometry args={[500,500]}/><meshStandardMaterial color="#282c32" roughness={.9}/></mesh>
    {items.map(item => <ImportedObject key={item.id} item={item}/>)}
    {selected && <TransformControls object={selected.object} mode="translate"/>}
    <OrbitControls makeDefault/>
  </>
}
export default function SceneViewport() {
  return <div className="viewport"><Canvas shadows camera={{position:[8,6,10],fov:45}} gl={{antialias:true,powerPreference:'high-performance'}}><SceneContents/></Canvas><div className="viewport-hint">Orbit: drag · Pan: right-drag · Zoom: scroll</div></div>
}