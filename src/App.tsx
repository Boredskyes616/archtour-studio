import { useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { Box, Eye, EyeOff, FileUp, FolderOpen, Grid2X2, Lightbulb, Plus, Settings2, Sun, WandSparkles } from 'lucide-react'
import SceneViewport from './SceneViewport'
import { useEditor } from './store'
import type { ColliderKind, LightKind, LightRecord } from './types'

const uid = () => crypto.randomUUID()
export default function App() {
  const modelInput = useRef<HTMLInputElement>(null), hdriInput = useRef<HTMLInputElement>(null)
  const items = useEditor(s => s.items), selectedId = useEditor(s => s.selectedId)
  const selected = items.find(item => item.id === selectedId)
  const addItem = useEditor(s => s.addItem), toggleVisibility = useEditor(s => s.toggleVisibility)
  const setCollider = useEditor(s => s.setCollider), lights = useEditor(s => s.lights)
  const addLight = useEditor(s => s.addLight), updateLight = useEditor(s => s.updateLight)
  const environment = useEditor(s => s.environment), setEnvironment = useEditor(s => s.setEnvironment)
  const select = useEditor(s => s.select)
  const [tab,setTab] = useState<'scene'|'assets'>('scene'), [lightKind,setLightKind] = useState<LightKind>('point')
  const [status,setStatus] = useState('Ready')

  async function importModels(files: FileList | null) {
    if (!files) return
    for (const file of Array.from(files)) {
      const url = URL.createObjectURL(file)
      try {
        const gltf = await new GLTFLoader().loadAsync(url), object = gltf.scene
        object.name = file.name.replace(/\.[^.]+$/, '')
        object.traverse(child => { if ((child as THREE.Mesh).isMesh) { const mesh = child as THREE.Mesh; mesh.castShadow = true; mesh.receiveShadow = true /* preserve material identity */ } })
        addItem({ id: uid(), name: object.name || file.name, object, visible: true })
        setStatus(`Imported ${file.name}`)
      } catch (error) { console.error(error); setStatus(`Could not import ${file.name}; this build supports GLB/GLTF.`) }
      finally { URL.revokeObjectURL(url) }
    }
    if (modelInput.current) modelInput.current.value = ''
  }
  async function importEnvironment(file?: File) {
    if (!file) return
    const url = URL.createObjectURL(file)
    try {
      const texture = file.name.toLowerCase().endsWith('.exr') ? await new EXRLoader().loadAsync(url) : await new RGBELoader().loadAsync(url)
      texture.mapping = THREE.EquirectangularReflectionMapping
      setEnvironment({ name:file.name, texture, backgroundVisible:true })
      setStatus(`Loaded environment ${file.name}`)
    } catch (error) { console.error(error); setStatus('HDRI could not be loaded.') }
    finally { URL.revokeObjectURL(url); if (hdriInput.current) hdriInput.current.value = '' }
  }
  function createLight() {
    const light: LightRecord = { id:uid(), name:`${lightKind} Light`, kind:lightKind, color:'#fff1dc', intensity:lightKind==='ambient'?.5:2, position:[2,4,2], castShadow:!['ambient','hemisphere'].includes(lightKind) }
    addLight(light)
  }
  function saveProject() {
    const project = { schemaVersion:1, name:'Untitled Architectural Tour', objects:items.map(({id,name,visible,collider})=>({id,name,visible,collider})), lights, environment:{name:environment.name,backgroundVisible:environment.backgroundVisible,intensity:environment.intensity,rotation:environment.rotation} }
    const blob = new Blob([JSON.stringify(project,null,2)],{type:'application/json'}), url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href=url; a.download='archtour-project.json'; a.click(); URL.revokeObjectURL(url)
    setStatus('Project configuration exported')
  }
  return <main className="app-shell">
    <header className="topbar"><div className="brand"><div className="brand-mark">A</div><div><strong>ArchTour Studio</strong><small>Architectural experience editor</small></div></div><div className="top-actions"><span className="save-state">{status}</span><button className="button subtle" onClick={saveProject}>Save project</button><button className="button primary" onClick={()=>setStatus('Tour export is planned for a later milestone')}>Export tour ↗</button></div></header>
    <div className="workspace">
      <aside className="left-panel">
        <div className="panel-tabs"><button className={tab==='scene'?'active':''} onClick={()=>setTab('scene')}><Grid2X2 size={15}/> Scene</button><button className={tab==='assets'?'active':''} onClick={()=>setTab('assets')}><FolderOpen size={15}/> Assets</button></div>
        {tab==='scene' ? <>
          <div className="panel-heading"><span>HIERARCHY</span><button title="Import model" onClick={()=>modelInput.current?.click()}><Plus size={16}/></button></div>
          <div className="tree-list"><div className="tree-root"><Box size={15}/> Scene <span>{items.length}</span></div>
            {items.map(item=><div className={`tree-item ${selectedId===item.id?'selected':''}`} key={item.id}><button className="tree-name" onClick={()=>select(item.id)}><Box size={14}/><span>{item.name}</span></button><button className="icon-button" title={item.visible?'Hide object':'Show object'} onClick={()=>toggleVisibility(item.id)}>{item.visible?<Eye size={14}/>:<EyeOff size={14}/>}</button></div>)}
            {!items.length && <p className="empty">Import a GLB or GLTF model to begin.</p>}
          </div>
          <div className="panel-heading section-heading"><span>ENVIRONMENT</span><Sun size={15}/></div>
          <div className="panel-content"><div className="field"><label>HDRI / EXR environment</label><button className="button full" onClick={()=>hdriInput.current?.click()}><FileUp size={14}/> Import environment</button><small>{environment.name}</small></div>
            <label className="check-row"><input type="checkbox" checked={environment.backgroundVisible} onChange={e=>setEnvironment({backgroundVisible:e.target.checked})}/> Show environment background</label>
            <div className="field"><label>Environment intensity <b>{environment.intensity.toFixed(1)}</b></label><input type="range" min="0" max="5" step=".1" value={environment.intensity} onChange={e=>setEnvironment({intensity:Number(e.target.value)})}/></div>
            <div className="field"><label>Environment rotation <b>{environment.rotation}°</b></label><input type="range" min="0" max="360" value={environment.rotation} onChange={e=>setEnvironment({rotation:Number(e.target.value)})}/></div>
          </div>
        </> : <div className="panel-content"><button className="button full" onClick={()=>modelInput.current?.click()}><FileUp size={14}/> Import 3D model</button><p className="empty">Asset library and reusable presets are upcoming.</p></div>}
      </aside>
      <section className="center-panel"><div className="viewport-toolbar"><div><span className="live-dot"/> EDITOR VIEWPORT <span className="muted">/ Perspective</span></div><div className="toolbar-right"><button title="Import model" onClick={()=>modelInput.current?.click()}><FileUp size={15}/></button><button title="Settings"><Settings2 size={15}/></button></div></div><SceneViewport/><div className="bottom-status"><span>{items.length} objects</span><span>{lights.length} lights</span><span>Manual collision workflow</span></div></section>
      <aside className="right-panel"><div className="inspector-title"><Settings2 size={16}/> INSPECTOR</div>
        {selected ? <div className="inspector-content"><div className="object-title"><Box size={18}/><div><strong>{selected.name}</strong><small>Imported object</small></div></div>
          <div className="inspector-section"><h3>VISIBILITY</h3><button className="button full" onClick={()=>toggleVisibility(selected.id)}>{selected.visible?<><EyeOff size={14}/> Hide object</>:<><Eye size={14}/> Show object</>}</button><small>Hidden objects remain in the project.</small></div>
          <div className="inspector-section"><h3>COLLISION</h3><p className="note">No colliders are generated on import. Explicitly enable collision for this object.</p><label className="field-label">Collider shape</label><select value={selected.collider?.kind??'box'} onChange={e=>setCollider(selected.id,e.target.value as ColliderKind,true)}><option value="box">Box</option><option value="sphere">Sphere</option><option value="capsule">Capsule</option><option value="convexHull">Convex hull</option><option value="trimesh">Static triangle mesh</option></select><label className="check-row"><input type="checkbox" checked={!!selected.collider?.enabled} onChange={e=>setCollider(selected.id,selected.collider?.kind??'box',e.target.checked)}/> Enable collider for this object</label><small>Collider generation and preview are the next physics implementation step.</small></div>
          <div className="inspector-section"><h3>MATERIALS</h3><p className="note">Imported material objects are not cloned. Shared materials remain shared. Editing UI is upcoming.</p></div>
        </div> : <div className="inspector-content"><div className="empty-state"><WandSparkles size={24}/><strong>Nothing selected</strong><span>Select an object in the hierarchy or viewport.</span></div></div>}
        <div className="inspector-section lighting"><h3><Lightbulb size={14}/> LIGHTING</h3><div className="field"><label>Add light type</label><select value={lightKind} onChange={e=>setLightKind(e.target.value as LightKind)}><option value="ambient">Ambient</option><option value="hemisphere">Hemisphere</option><option value="directional">Directional</option><option value="point">Point</option><option value="spot">Spot</option><option value="rectArea">Rectangular area</option></select></div><button className="button full" onClick={createLight}><Plus size={14}/> Add light</button>
          {lights.map(light=><div className="light-card" key={light.id}><div className="light-card-head"><span><Lightbulb size={13}/>{light.name}</span><small>{light.kind}</small></div><div className="field compact"><label>Intensity <b>{light.intensity.toFixed(1)}</b></label><input type="range" min="0" max="10" step=".1" value={light.intensity} onChange={e=>updateLight(light.id,{intensity:Number(e.target.value)})}/></div><div className="field compact"><label>Color</label><input type="color" value={light.color} onChange={e=>updateLight(light.id,{color:e.target.value})}/></div><label className="check-row"><input type="checkbox" checked={light.castShadow} onChange={e=>updateLight(light.id,{castShadow:e.target.checked})}/> Cast shadows</label></div>)}
        </div>
      </aside>
    </div>
    <input ref={modelInput} hidden type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" multiple onChange={e=>void importModels(e.target.files)}/>
    <input ref={hdriInput} hidden type="file" accept=".hdr,.exr" onChange={e=>void importEnvironment(e.target.files?.[0])}/>
  </main>
}