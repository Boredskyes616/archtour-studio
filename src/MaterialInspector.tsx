import { useMemo, useState } from 'react'
import * as THREE from 'three'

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
  const entries = useMemo(()=>meshEntries(object),[object])
  const materials = [...new Map(entries.map(entry=>[entry.material.uuid,entry.material])).values()]
  const [activeId,setActiveId] = useState<string>('')
  const active = materials.find(material=>material.uuid===activeId) ?? materials[0]
  const standard = active as THREE.MeshStandardMaterial | undefined
  const mutate = (patch:Partial<THREE.MeshStandardMaterial>) => {
    if (!active) return
    Object.assign(active,patch)
    active.needsUpdate = true
    refresh(value=>value+1)
  }
  function makeUnique() {
    if (!active) return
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
  if (!materials.length) return <div className="inspector-section"><h3>MATERIALS</h3><p className="note">This object has no editable mesh materials.</p></div>
  const color = standard?.color?.getHexString() ?? 'ffffff'
  return <div className="inspector-section material-inspector">
    <h3>MATERIALS <span className="section-count">{materials.length}</span></h3>
    <select aria-label="Select material" value={active?.uuid ?? ''} onChange={event=>setActiveId(event.target.value)}>
      {materials.map(material=><option key={material.uuid} value={material.uuid}>{material.name || material.type}</option>)}
    </select>
    {active && <>
      <div className="field"><label>Base color</label><input aria-label="Base color" type="color" value={`#${color}`} onChange={event=>mutate({color:new THREE.Color(event.target.value)})}/></div>
      {'roughness' in (active as object) && <div className="field"><label>Roughness <b>{(standard?.roughness ?? 1).toFixed(2)}</b></label><input type="range" min="0" max="1" step=".01" value={standard?.roughness ?? 1} onChange={event=>mutate({roughness:Number(event.target.value)})}/></div>}
      {'metalness' in (active as object) && <div className="field"><label>Metalness <b>{(standard?.metalness ?? 0).toFixed(2)}</b></label><input type="range" min="0" max="1" step=".01" value={standard?.metalness ?? 0} onChange={event=>mutate({metalness:Number(event.target.value)})}/></div>}
      <div className="field"><label>Opacity <b>{active.opacity.toFixed(2)}</b></label><input type="range" min="0" max="1" step=".01" value={active.opacity} onChange={event=>mutate({opacity:Number(event.target.value),transparent:Number(event.target.value)<1 || active.transparent})}/></div>
      <label className="check-row"><input type="checkbox" checked={active.transparent} onChange={event=>mutate({transparent:event.target.checked})}/> Transparent blending</label>
      <label className="check-row"><input type="checkbox" checked={Boolean((active as THREE.Material & {wireframe?:boolean}).wireframe)} onChange={event=>mutate({wireframe:event.target.checked})}/> Wireframe</label>
      <button className="button full secondary-button" onClick={makeUnique}>Make this material unique</button>
      <small>Edits affect every object sharing this material until you make it unique.</small>
    </>}
  </div>
}
