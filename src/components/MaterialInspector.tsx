import { useState } from 'react'
import * as THREE from 'three'
import { ColorField, Section, Select, Slider, Toggle } from '../ui/controls'

function meshEntries(root: THREE.Object3D) {
  const entries: Array<{mesh:THREE.Mesh; index:number; material:THREE.Material}> = []
  root.traverse(node => {
    if (!(node as THREE.Mesh).isMesh) return
    const mesh = node as THREE.Mesh
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    list.forEach((material,index)=>entries.push({mesh,index,material}))
  })
  return entries
}
export default function MaterialInspector({object}:{object:THREE.Object3D}) {
  const [,refresh] = useState(0)
  const [activeId,setActiveId] = useState<string>('')
  const entries = meshEntries(object)
  const materials = [...new Map(entries.map(entry=>[entry.material.uuid,entry.material])).values()]
  const active = materials.find(material=>material.uuid===activeId) ?? materials[0]
  if (!active) return null
  const standard = active as THREE.MeshStandardMaterial
  const mutate = (patch:Partial<THREE.MeshStandardMaterial>) => {
    Object.assign(active,patch)
    active.needsUpdate = true
    refresh(value=>value+1)
  }
  function makeUnique() {
    const target = entries.find(entry=>entry.material.uuid===active.uuid)
    if (!target) return
    const clone = active.clone()
    const current = target.mesh.material
    if (Array.isArray(current)) {
      const next = [...current]; next[target.index] = clone; target.mesh.material = next
    } else target.mesh.material = clone
    setActiveId(clone.uuid)
    refresh(value=>value+1)
  }
  return <Section title="Material" meta={materials.length}>
    <Select label="Select material" value={active.uuid} onChange={setActiveId} options={materials.map(m=>[m.uuid,m.name || m.type] as const)}/>
    {standard.color && <ColorField label="Color" value={`#${standard.color.getHexString()}`} onChange={value=>mutate({color:new THREE.Color(value)})}/>}
    {'roughness' in active && <Slider label="Roughness" min={0} max={1} step={.01} value={standard.roughness} onChange={roughness=>mutate({roughness})}/>}
    {'metalness' in active && <Slider label="Metalness" min={0} max={1} step={.01} value={standard.metalness} onChange={metalness=>mutate({metalness})}/>}
    <Slider label="Opacity" min={0} max={1} step={.01} value={active.opacity} onChange={opacity=>mutate({opacity,transparent:opacity<1 || active.transparent})}/>
    <Toggle label="Transparent blending" checked={active.transparent} onChange={transparent=>mutate({transparent})}/>
    <Toggle label="Wireframe" checked={Boolean((active as THREE.Material & {wireframe?:boolean}).wireframe)} onChange={wireframe=>mutate({wireframe})}/>
    <button type="button" className="btn block" onClick={makeUnique}>Make unique</button>
    <p className="hint">Edits apply to every mesh sharing this material. Material edits are included in global undo and redo.</p>
  </Section>
}
