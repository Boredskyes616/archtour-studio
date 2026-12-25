import { useEffect, useRef, useState } from 'react'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import * as THREE from 'three'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { createGLTFLoader } from './gltf'
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { Box, Eye, EyeOff, FileUp, FolderOpen, Grid2X2, Lightbulb, Plus, Settings2, Sun, WandSparkles, Undo2, Redo2, Save, ArrowUpRight, Command, Move3D, Rotate3D, Scaling, Magnet } from 'lucide-react'
import SceneViewport from './SceneViewport'
import MaterialInspector from './MaterialInspector'
import { useEditor } from './store'
import type { ColliderKind, LightKind, LightRecord, TourHotspot } from './types'

const uid = () => crypto.randomUUID()
export default function App() {
  const modelInput = useRef<HTMLInputElement>(null), hdriInput = useRef<HTMLInputElement>(null), projectInput = useRef<HTMLInputElement>(null)
  const items = useEditor(s => s.items), selectedId = useEditor(s => s.selectedId)
  const selected = items.find(item => item.id === selectedId)
  const addItem = useEditor(s => s.addItem), toggleVisibility = useEditor(s => s.toggleVisibility)
  const setCollider = useEditor(s => s.setCollider), lights = useEditor(s => s.lights)
  const addLight = useEditor(s => s.addLight), updateLight = useEditor(s => s.updateLight)
  const environment = useEditor(s => s.environment), setEnvironment = useEditor(s => s.setEnvironment)
  const select = useEditor(s => s.select), replaceProject = useEditor(s => s.replaceProject)
  const hotspots = useEditor(s => s.hotspots), addHotspot = useEditor(s => s.addHotspot), updateHotspot = useEditor(s => s.updateHotspot), removeHotspot = useEditor(s => s.removeHotspot)
  const undo = useEditor(s => s.undo), redo = useEditor(s => s.redo)
  const canUndo = useEditor(s => s.canUndo), canRedo = useEditor(s => s.canRedo)
  const [tab,setTab] = useState<'scene'|'assets'>('scene'), [lightKind,setLightKind] = useState<LightKind>('point')
  const [transformMode,setTransformMode] = useState<'translate'|'rotate'|'scale'>('translate')
  const [snapEnabled,setSnapEnabled] = useState(true)
  const [status,setStatus] = useState('All changes saved')
  const [playerStart,setPlayerStart] = useState({position:[8,6,10] as [number,number,number],target:[0,1,0] as [number,number,number]})
  const [drawMode,setDrawMode] = useState<'shaded'|'wireframe'|'depth'|'normals'>('shaded')
  const [culling,setCulling] = useState({frustum:true,side:'front' as 'front'|'back'|'double',depthTest:true,depthWrite:true})
  const [renderer,setRenderer] = useState<THREE.WebGLRenderer | null>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target && (['INPUT','TEXTAREA','SELECT'].includes(target.tagName) || target.isContentEditable)
      if (typing) return
      if (!(event.ctrlKey || event.metaKey)) {
        if (event.key.toLowerCase() === 'w') setTransformMode('translate')
        else if (event.key.toLowerCase() === 'e') setTransformMode('rotate')
        else if (event.key.toLowerCase() === 'r') setTransformMode('scale')
        return
      }
      if (event.key.toLowerCase() === 'z' && !event.shiftKey) { event.preventDefault(); undo() }
      else if (event.key.toLowerCase() === 'y' || (event.key.toLowerCase() === 'z' && event.shiftKey)) { event.preventDefault(); redo() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [undo, redo])

  async function importModels(files: FileList | null) {
    if (!files) return
    for (const file of Array.from(files)) {
      const url = URL.createObjectURL(file)
      try {
        if (!renderer) throw new Error('3D renderer is still initializing. Please retry in a moment.')
        const {loader,dispose} = createGLTFLoader(renderer)
        let gltf
        try {
          await MeshoptDecoder.ready
          if (/\\.glb$/i.test(file.name)) gltf = await loader.parseAsync(await file.arrayBuffer(), '')
          else gltf = await loader.loadAsync(url)
        } finally { dispose() }
        const object = gltf.scene
        object.name = file.name.replace(/\.[^.]+$/, '')
        object.traverse(child => { if ((child as THREE.Mesh).isMesh) { const mesh = child as THREE.Mesh; mesh.castShadow = true; mesh.receiveShadow = true } })
        addItem({ id: uid(), name: object.name || file.name, object, visible: true, assetData: new Uint8Array(await file.arrayBuffer()), assetFileName: file.name })
        setStatus(`Imported ${file.name}`)
      } catch (error) { console.error('GLTF import failed:', error); const detail = error instanceof Error ? error.message : String(error); setStatus(`Import failed · ${detail.slice(0,110)}`) }
      finally { URL.revokeObjectURL(url) }
    }
    if (modelInput.current) modelInput.current.value = ''
  }
  async function importEnvironment(file?: File) {
    if (!file) return
    const url = URL.createObjectURL(file)
    setStatus('Processing environment…')
    try {
      const texture = file.name.toLowerCase().endsWith('.exr')
        ? await new EXRLoader().loadAsync(url)
        : await new RGBELoader().loadAsync(url)
      texture.mapping = THREE.EquirectangularReflectionMapping
      texture.colorSpace = THREE.LinearSRGBColorSpace
      texture.needsUpdate = true
      setEnvironment({ name:file.name, texture, sourceData:new Uint8Array(await file.arrayBuffer()), sourceFileName:file.name, backgroundVisible:true })
      setStatus(`Environment ready · ${file.name}`)
    } catch (error) { console.error(error); setStatus('HDRI could not be loaded. Check that the file is a valid .hdr or .exr.') }
    finally { URL.revokeObjectURL(url); if (hdriInput.current) hdriInput.current.value = '' }
  }
  function createHotspot() {
    if (!selected) return
    selected.object.updateWorldMatrix(true,false)
    const center = new THREE.Box3().setFromObject(selected.object).getCenter(new THREE.Vector3())
    addHotspot({id:uid(),objectId:selected.id,title:'Information point',description:'Add information about this space or feature.',action:'info',position:[center.x,center.y,center.z]})
    setStatus('Interaction hotspot added')
  }
  function createLight() {
    const light: LightRecord = { id:uid(), name:`${lightKind} Light`, kind:lightKind, color:'#fff1dc', intensity:lightKind==='ambient'?.5:2, position:[2,4,2], castShadow:!['ambient','hemisphere','rectArea'].includes(lightKind), width:4, height:3 }
    addLight(light)
    setStatus('Light added')
  }
  async function exportTour() {
    setStatus('Building standalone tour…')
    try {
      const runtimeResponse = await fetch('/tour-runtime.js')
      if (!runtimeResponse.ok) throw new Error('Tour runtime bundle is missing. Deploy the latest build and retry.')
      const runtime = await runtimeResponse.text()
      const models = await Promise.all(items.map(async item => {
        const exported = await new GLTFExporter().parseAsync(item.object,{binary:true,onlyVisible:false})
        if (!(exported instanceof ArrayBuffer)) throw new Error(`Could not package ${item.name}`)
        const bytes = new Uint8Array(exported)
        let binary = ''
        for (let offset=0;offset<bytes.length;offset+=0x8000) binary += String.fromCharCode(...bytes.subarray(offset,offset+0x8000))
        return {name:item.name,visible:item.visible,data:btoa(binary)}
      }))
      let environmentData:string|undefined
      if(environment.sourceData){let binary='';for(let offset=0;offset<environment.sourceData.length;offset+=0x8000)binary+=String.fromCharCode(...environment.sourceData.subarray(offset,offset+0x8000));environmentData=btoa(binary)}
      const data = {title:'Architectural Virtual Tour',playerStart,models,lights,hotspots,environment:{backgroundVisible:environment.backgroundVisible,intensity:environment.intensity,rotation:environment.rotation,name:environment.name,data:environmentData,extension:environment.sourceFileName?.slice(environment.sourceFileName.lastIndexOf('.'))}}
      const json=JSON.stringify(data).replace(/</g,'\\u003c')
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Architectural Virtual Tour</title><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Google+Sans:wght@400;500;600;700&display=swap" rel="stylesheet"><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#24272b;color:#fff;font:14px 'Google Sans',Arial,sans-serif}#tour-canvas{display:block;width:100%;height:100%}.tour-brand{position:fixed;top:20px;left:22px;z-index:2;padding:10px 13px;background:#17191dcc;border:1px solid #ffffff20;backdrop-filter:blur(12px);font-size:12px;letter-spacing:.12em;text-transform:uppercase}.tour-brand b{color:#ff4f12}#tour-loading,#tour-error{position:fixed;inset:0;display:grid;place-items:center;background:#24272b;z-index:5;color:#fff}#tour-error{display:none;place-items:center;padding:30px;color:#ffb49b;text-align:center}#tour-error:not([hidden]){display:grid} .tour-help{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);padding:9px 13px;background:#17191dcc;border:1px solid #ffffff20;color:#d7d8d5;font-size:11px;white-space:nowrap;backdrop-filter:blur(12px)}#tour-hotspots{position:fixed;inset:0;pointer-events:none;z-index:3}.tour-hotspot{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;border:1px solid #fff;background:#ff4f12;color:#fff;padding:8px 12px;border-radius:999px;font:600 11px 'Google Sans',Arial,sans-serif;box-shadow:0 3px 18px #0005;cursor:pointer}.tour-modal{position:fixed;inset:0;z-index:8;display:grid;place-items:center;background:#0009;padding:24px}.tour-modal section{position:relative;width:min(440px,100%);background:#fff;color:#222;padding:28px;box-shadow:0 20px 70px #0005}.tour-modal h2{font-size:20px;margin:0 30px 12px 0}.tour-modal p{font-size:14px;line-height:1.6;white-space:pre-wrap}.tour-modal .close{position:absolute;right:12px;top:10px;border:0;background:none;font-size:26px;cursor:pointer}#tour-hotspots{position:fixed;inset:0;pointer-events:none;z-index:3}.tour-hotspot{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;border:1px solid #fff;background:#ff4f12;color:#fff;padding:8px 12px;border-radius:999px;font:600 11px system-ui;box-shadow:0 3px 18px #0005;cursor:pointer}.tour-modal{position:fixed;inset:0;z-index:8;display:grid;place-items:center;background:#0009;padding:24px}.tour-modal section{position:relative;width:min(440px,100%);background:#fff;color:#222;padding:28px;box-shadow:0 20px 70px #0005}.tour-modal h2{font-size:20px;margin:0 30px 12px 0}.tour-modal p{font-size:14px;line-height:1.6;white-space:pre-wrap}.tour-modal .close{position:absolute;right:12px;top:10px;border:0;background:none;font-size:26px;cursor:pointer}#tour-mobile-pad{position:fixed;left:18px;bottom:58px;z-index:4;display:none;gap:6px;flex-direction:column;touch-action:none;user-select:none}#tour-mobile-pad>button{align-self:center}#tour-mobile-pad>div{display:flex;gap:6px}#tour-mobile-pad button{width:48px;height:48px;border:1px solid #ffffff55;border-radius:15px;background:#15171dcc;color:white;font:600 16px 'Google Sans',sans-serif;backdrop-filter:blur(14px);touch-action:none}#tour-mobile-pad button:active{background:#ff4f12}@media(pointer:coarse),(max-width:760px){#tour-mobile-pad{display:flex}.tour-help{bottom:12px;left:auto;right:12px;transform:none;font-size:10px}}</style></head><body><div class="tour-brand"><b>ARCH</b>TOUR / EXPERIENCE</div><div id="tour-loading">Preparing your tour…</div><div id="tour-error" hidden></div><canvas id="tour-canvas"></canvas><div id="tour-hotspots"></div><div class="tour-help">Drag to look around · Scroll to zoom · Right-drag to pan</div><script id="tour-data" type="application/json">${json}</script><script>${runtime}</script></body></html>`
      const archive=zipSync({'index.html':strToU8(html)},{level:9})
      const blob=new Blob([archive.slice().buffer as ArrayBuffer],{type:'application/zip'})
      const url=URL.createObjectURL(blob),link=document.createElement('a')
      link.href=url;link.download='archtour-virtual-tour.zip';link.click();setTimeout(()=>URL.revokeObjectURL(url),1500)
      setStatus('Standalone tour ZIP exported')
    } catch(error) { console.error(error); setStatus(error instanceof Error ? `Tour export failed · ${error.message}` : 'Tour export failed') }
  }
  async function saveProject() {
    setStatus('Packaging project assets…')
    try {
      const files: Record<string, Uint8Array> = {}
      const exporter = new GLTFExporter()
      const objects = await Promise.all(items.map(async item => {
        const exported = await exporter.parseAsync(item.object,{binary:true,onlyVisible:false})
        if (!(exported instanceof ArrayBuffer)) throw new Error(`Could not package ${item.name} as GLB`)
        const assetData = new Uint8Array(exported)
        const assetPath = `assets/models/${item.id}.glb`
        files[assetPath] = assetData
        return { id:item.id,name:item.name,visible:item.visible,collider:item.collider,assetPath }
      }))
      const project = {
        format:'archtour-project',schemaVersion:2,name:'Untitled Architectural Tour',
        objects,lights,hotspots,playerStart,renderSettings:{drawMode,culling},
        environment:{name:environment.name,backgroundVisible:environment.backgroundVisible,intensity:environment.intensity,rotation:environment.rotation,assetPath:null as string|null}
      }
      if (environment.sourceData) {
        project.environment.assetPath = `assets/environments/${(environment.sourceFileName || 'environment.hdr').replace(/[^a-zA-Z0-9._-]/g,'_')}`
        files[project.environment.assetPath] = environment.sourceData
      }
      files['project.json'] = strToU8(JSON.stringify(project,null,2))
      const archive = zipSync(files,{level:6})
      const blob = new Blob([archive.slice().buffer as ArrayBuffer],{type:'application/zip'})
      const url = URL.createObjectURL(blob), a = document.createElement('a')
      a.href=url; a.download='archtour-project.archtour'; a.click()
      setTimeout(()=>URL.revokeObjectURL(url),1000)
      setStatus('Project archive saved')
    } catch (error) {
      console.error(error)
      setStatus(error instanceof Error ? `Project save failed: ${error.message}` : 'Project save failed')
    }
  }
  async function openProject(file?: File) {
    if (!file) return
    setStatus('Opening project archive…')
    try {
      const archive = unzipSync(new Uint8Array(await file.arrayBuffer()))
      if (!archive['project.json']) throw new Error('Missing project.json')
      const project = JSON.parse(strFromU8(archive['project.json']))
      if (project.format !== 'archtour-project' || ![1,2].includes(project.schemaVersion)) throw new Error('Unsupported project format')
      if (!renderer) throw new Error('3D renderer is still initializing. Please retry in a moment.')
      const {loader,dispose} = createGLTFLoader(renderer)
      let loaded
      try { await MeshoptDecoder.ready; loaded = await Promise.all(project.objects.map(async (record: any) => {
        if (!record.assetPath || !archive[record.assetPath]) throw new Error(`Missing model asset for ${record.name}`)
        const bytes = archive[record.assetPath]
        const modelBuffer = bytes.slice().buffer as ArrayBuffer
        const gltf = await loader.parseAsync(modelBuffer, '')
        const object = gltf.scene
        object.name = record.name
        if (record.transform) {
          object.position.fromArray(record.transform.position)
          object.quaternion.fromArray(record.transform.quaternion)
          object.scale.fromArray(record.transform.scale)
        }
        object.visible = record.visible
        return { id:record.id,name:record.name,visible:record.visible,collider:record.collider,object,assetData:bytes,assetFileName:record.assetPath.split('/').pop() }
      })) } finally { dispose() }
      let nextEnvironment: any = { ...project.environment, texture:undefined, sourceData:undefined, sourceFileName:undefined }
      if (project.environment.assetPath && archive[project.environment.assetPath]) {
        const bytes = archive[project.environment.assetPath], name = project.environment.assetPath.toLowerCase()
        const blob = new Blob([bytes.slice().buffer as ArrayBuffer])
        const url = URL.createObjectURL(blob)
        try {
          nextEnvironment.texture = name.endsWith('.exr') ? await new EXRLoader().loadAsync(url) : await new RGBELoader().loadAsync(url)
        } finally { URL.revokeObjectURL(url) }
        nextEnvironment.sourceData = bytes
        nextEnvironment.sourceFileName = project.environment.assetPath.split('/').pop()
        nextEnvironment.texture.mapping = THREE.EquirectangularReflectionMapping
        nextEnvironment.texture.colorSpace = THREE.LinearSRGBColorSpace
      }
      replaceProject(loaded,project.lights,nextEnvironment,project.hotspots ?? [])
      setPlayerStart(project.playerStart ?? {position:[8,6,10],target:[0,1,0]})
      setDrawMode(project.renderSettings?.drawMode ?? 'shaded')
      setCulling(project.renderSettings?.culling ?? {frustum:true,side:'front',depthTest:true,depthWrite:true})
      setStatus(`Opened ${file.name}`)
    } catch (error) {
      console.error(error)
      setStatus(error instanceof Error ? `Project could not be opened: ${error.message}` : 'Project could not be opened')
    } finally { if (projectInput.current) projectInput.current.value = '' }
  }
  return <main className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark">A<span/></div><div><strong>archtour<span>.</span></strong><small>STUDIO / EDITOR</small></div></div>
      <div className="top-center"><span className="project-indicator"/> UNTITLED PROJECT <span className="top-divider"/> <span className="save-state">{status}</span></div>
      <div className="top-actions">
        <div className="history-actions"><button className="tool-button" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}><Undo2 size={15}/></button><button className="tool-button" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}><Redo2 size={15}/></button></div>
        <button className="button subtle" onClick={()=>projectInput.current?.click()}><FolderOpen size={14}/> Open project</button><button className="button subtle" onClick={saveProject}><Save size={14}/> Save</button>
        <button className="button primary" onClick={()=>void exportTour()}>Export <ArrowUpRight size={14}/></button>
      </div>
    </header>
    <div className="workspace">
      <aside className="left-panel">
        <div className="panel-tabs"><button className={tab==='scene'?'active':''} onClick={()=>setTab('scene')}><Grid2X2 size={14}/> Scene</button><button className={tab==='assets'?'active':''} onClick={()=>setTab('assets')}><FolderOpen size={14}/> Assets</button></div>
        {tab==='scene' ? <>
          <div className="panel-heading"><span>SCENE HIERARCHY</span><button className="panel-action" title="Import model" onClick={()=>modelInput.current?.click()}><Plus size={15}/></button></div>
          <div className="tree-list"><div className="tree-root"><Box size={14}/> <span>Scene</span><small>{items.length}</small></div>
            {items.map(item=><div className={`tree-asset ${selectedId===item.id?'selected':''}`} key={item.id}><div className="tree-item"><button className="tree-name" onClick={()=>select(item.id)}><Box size={13}/><span>{item.name}</span></button><button className="icon-button" title={item.visible?'Hide object':'Show object'} onClick={()=>toggleVisibility(item.id)}>{item.visible?<Eye size={13}/>:<EyeOff size={13}/>}</button></div><div className="tree-descendants">{item.object.children.map(child=><HierarchyNode key={child.uuid} node={child} depth={1} onSelect={()=>select(item.id)}/>)}</div></div>)}
            {!items.length && <div className="empty"><span className="empty-glyph">＋</span><p>Your scene is empty.</p><button className="text-action" onClick={()=>modelInput.current?.click()}>Import a 3D model <ArrowUpRight size={12}/></button></div>}
          </div>
          <div className="panel-heading section-heading"><span>ENVIRONMENT</span><Sun size={14}/></div>
          <div className="panel-content">
            <div className="environment-file"><div className="environment-icon"><Sun size={16}/></div><div className="environment-meta"><strong>{environment.name}</strong><small>{environment.texture ? 'Environment map loaded' : 'No environment map'}</small></div><button className="tool-button" title="Import HDRI or EXR" onClick={()=>hdriInput.current?.click()}><FileUp size={14}/></button></div>
            <button className="button full secondary-button" onClick={()=>hdriInput.current?.click()}><FileUp size={13}/> Import HDRI / EXR</button>
            <label className="check-row"><input type="checkbox" checked={environment.backgroundVisible} onChange={e=>setEnvironment({backgroundVisible:e.target.checked})}/> Show environment background</label>
            <div className="field"><label>Intensity <b>{environment.intensity.toFixed(1)}</b></label><input type="range" min="0" max="5" step=".1" value={environment.intensity} onChange={e=>setEnvironment({intensity:Number(e.target.value)})}/></div>
            <div className="field"><label>Rotation <b>{environment.rotation}°</b></label><input type="range" min="0" max="360" value={environment.rotation} onChange={e=>setEnvironment({rotation:Number(e.target.value)})}/></div>
          </div>
        </> : <div className="panel-content"><button className="button full secondary-button" onClick={()=>modelInput.current?.click()}><FileUp size={13}/> Import 3D model</button><p className="empty">Asset library and reusable presets are coming in a later milestone.</p></div>}
      </aside>
      <section className="center-panel">
        <div className="viewport-toolbar"><div className="viewport-label"><span className="live-dot"/> VIEWPORT <span className="muted">/ PERSPECTIVE</span></div><div className="toolbar-right"><button className="tool-button" title="Import model" onClick={()=>modelInput.current?.click()}><FileUp size={14}/></button><span className="toolbar-separator"/><button className={`tool-button ${transformMode==='translate'?'active':''}`} title="Translate (W)" onClick={()=>setTransformMode('translate')}><Move3D size={14}/></button><button className={`tool-button ${transformMode==='rotate'?'active':''}`} title="Rotate (E)" onClick={()=>setTransformMode('rotate')}><Rotate3D size={14}/></button><button className={`tool-button ${transformMode==='scale'?'active':''}`} title="Scale (R)" onClick={()=>setTransformMode('scale')}><Scaling size={14}/></button><button className={`tool-button ${snapEnabled?'active':''}`} title="Toggle transform snapping" onClick={()=>setSnapEnabled(value=>!value)}><Magnet size={14}/></button><span className="toolbar-separator"/><span className="viewport-mode">3D</span></div></div>
        <SceneViewport mode={transformMode} snap={snapEnabled} onRendererReady={setRenderer} drawMode={drawMode} culling={culling}/>
        <div className="bottom-status"><span>{items.length} OBJECTS</span><span>{lights.length} LIGHTS</span><span>COLLISIONS · MANUAL</span><span className="status-spacer"/><span><Command size={11}/> Z / SHIFT+Z UNDO / REDO</span></div>
      </section>
      <aside className="right-panel"><div className="inspector-title"><Settings2 size={14}/> <span>INSPECTOR</span><span className="inspector-context">{selected ? 'OBJECT' : 'SCENE'}</span></div>
        {selected ? <div className="inspector-content"><div className="object-title"><div className="object-icon"><Box size={16}/></div><div><strong>{selected.name}</strong><small>Imported object</small></div></div>
          <div className="inspector-section"><h3>VISIBILITY</h3><button className="button full secondary-button" onClick={()=>toggleVisibility(selected.id)}>{selected.visible?<><EyeOff size={13}/> Hide object</>:<><Eye size={13}/> Show object</>}</button><small>Hidden objects remain in the scene.</small></div>
          <div className="inspector-section"><h3>RENDERING</h3><label className="field-label">Draw mode</label><select value={drawMode} onChange={e=>setDrawMode(e.target.value as typeof drawMode)}><option value="shaded">Shaded</option><option value="wireframe">Wireframe</option><option value="depth">Depth</option><option value="normals">Normals</option></select><label className="check-row"><input type="checkbox" checked={culling.frustum} onChange={e=>setCulling(v=>({...v,frustum:e.target.checked}))}/> Frustum culling</label><label className="field-label">Face culling</label><select value={culling.side} onChange={e=>setCulling(v=>({...v,side:e.target.value as typeof culling.side}))}><option value="front">Front faces</option><option value="back">Back faces</option><option value="double">Double-sided</option></select><label className="check-row"><input type="checkbox" checked={culling.depthTest} onChange={e=>setCulling(v=>({...v,depthTest:e.target.checked}))}/> Depth test</label><label className="check-row"><input type="checkbox" checked={culling.depthWrite} onChange={e=>setCulling(v=>({...v,depthWrite:e.target.checked}))}/> Depth write</label><small>These settings apply to meshes in the selected imported model.</small></div>
          <div className="inspector-section"><h3>COLLISION</h3><p className="note">Colliders are never generated automatically. Enable collision explicitly for this object.</p><label className="field-label">Collider shape</label><select value={selected.collider?.kind??'box'} onChange={e=>setCollider(selected.id,e.target.value as ColliderKind,true)}><option value="box">Box</option><option value="sphere">Sphere</option><option value="capsule">Capsule</option><option value="convexHull">Convex hull</option><option value="trimesh">Static triangle mesh</option></select><label className="check-row"><input type="checkbox" checked={!!selected.collider?.enabled} onChange={e=>setCollider(selected.id,selected.collider?.kind??'box',e.target.checked)}/> Enable collider</label><small>Collider geometry and physics preview are upcoming.</small></div>
          <MaterialInspector object={selected.object}/><div className="inspector-section"><h3>INTERACTIONS <span className="section-count">{hotspots.filter(h=>h.objectId===selected.id).length}</span></h3><p className="note">Place visitor-facing information or external-link markers on this object.</p><button className="button full secondary-button" onClick={createHotspot}><Plus size={13}/> Add hotspot at object center</button>{hotspots.filter(h=>h.objectId===selected.id).map(h=><div className="light-card" key={h.id}><div className="field compact"><label>Marker title</label><input type="text" value={h.title} onChange={e=>updateHotspot(h.id,{title:e.target.value})}/></div><div className="field compact"><label>Description</label><textarea rows={3} value={h.description} onChange={e=>updateHotspot(h.id,{description:e.target.value})}/></div><div className="field compact"><label>Action</label><select value={h.action} onChange={e=>updateHotspot(h.id,{action:e.target.value as TourHotspot['action']})}><option value="info">Show information</option><option value="url">Open external link</option></select></div>{h.action==='url' && <div className="field compact"><label>Destination URL</label><input type="url" value={h.url??''} placeholder="https://" onChange={e=>updateHotspot(h.id,{url:e.target.value})}/></div>}<button className="text-action" onClick={()=>removeHotspot(h.id)}>Remove hotspot</button></div>)}</div>
        </div> : <div className="inspector-content"><div className="inspector-section"><h3>PLAYER START / SPAWN</h3><p className="note">The visitor camera starts here when the tour opens.</p>{(['position','target'] as const).map((key)=><div className="field compact" key={key}><label>{key==='position'?'Camera position':'Look-at target'}</label><div className="spawn-fields">{playerStart[key].map((value,index)=><input key={index} aria-label={`${key} ${'XYZ'[index]}`} type="number" step="0.1" value={value} onChange={e=>setPlayerStart(v=>({...v,[key]:v[key].map((n,i)=>i===index?Number(e.target.value):n) as [number,number,number]}))}/>)}</div></div>)}<button className="button full secondary-button" onClick={()=>setPlayerStart({position:[8,6,10],target:[0,1,0]})}>Reset player start</button></div><div className="empty-state"><WandSparkles size={22}/><strong>No selection</strong><span>Select an object in the hierarchy or viewport to inspect its properties.</span></div></div>}
        <div className="inspector-section lighting"><h3><Lightbulb size={13}/> LIGHTING <span className="section-count">{lights.length}</span></h3><div className="field"><label>Add light type</label><select value={lightKind} onChange={e=>setLightKind(e.target.value as LightKind)}><option value="ambient">Ambient</option><option value="hemisphere">Hemisphere</option><option value="directional">Directional</option><option value="point">Point</option><option value="spot">Spot</option><option value="rectArea">Rectangular area</option></select></div><button className="button full secondary-button" onClick={createLight}><Plus size={13}/> Add light</button>
          {lights.map(light=><div className="light-card" key={light.id}><div className="light-card-head"><span><Lightbulb size={12}/>{light.name}</span><small>{light.kind}</small></div><div className="field compact"><label>Intensity <b>{light.intensity.toFixed(1)}</b></label><input type="range" min="0" max="10" step=".1" value={light.intensity} onChange={e=>updateLight(light.id,{intensity:Number(e.target.value)})}/></div><div className="field compact"><label>Color</label><input type="color" value={light.color} onChange={e=>updateLight(light.id,{color:e.target.value})}/></div><div className="field compact"><label>Position X</label><input type="number" step=".1" value={light.position[0]} onChange={e=>updateLight(light.id,{position:[Number(e.target.value),light.position[1],light.position[2]]})}/></div><div className="field compact"><label>Position Y</label><input type="number" step=".1" value={light.position[1]} onChange={e=>updateLight(light.id,{position:[light.position[0],Number(e.target.value),light.position[2]]})}/></div><div className="field compact"><label>Position Z</label><input type="number" step=".1" value={light.position[2]} onChange={e=>updateLight(light.id,{position:[light.position[0],light.position[1],Number(e.target.value)]})}/></div>{light.kind==='rectArea' && <><div className="field compact"><label>Width</label><input type="range" min=".1" max="20" step=".1" value={light.width??4} onChange={e=>updateLight(light.id,{width:Number(e.target.value)})}/></div><div className="field compact"><label>Height</label><input type="range" min=".1" max="20" step=".1" value={light.height??3} onChange={e=>updateLight(light.id,{height:Number(e.target.value)})}/></div></>}<label className="check-row"><input type="checkbox" checked={light.castShadow} onChange={e=>updateLight(light.id,{castShadow:e.target.checked})}/> Cast shadows</label></div>)}
        </div>
      </aside>
    </div>
    <input ref={projectInput} hidden type="file" accept=".archtour,.zip,application/zip" onChange={e=>void openProject(e.target.files?.[0])}/>
    <input ref={modelInput} hidden type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" multiple onChange={e=>void importModels(e.target.files)}/>
    <input ref={hdriInput} hidden type="file" accept=".hdr,.exr" onChange={e=>void importEnvironment(e.target.files?.[0])}/>
  </main>
}

function HierarchyNode({node,depth,onSelect}:{node:THREE.Object3D;depth:number;onSelect:()=>void}) { return <><button className="tree-child" style={{paddingLeft: `${12+depth*13}px`}} onClick={onSelect}><span className="tree-branch">{node.children.length?'▾':'·'}</span><span>{node.name || node.type}</span><small>{node.type}</small></button>{node.children.map(child=><HierarchyNode key={child.uuid} node={child} depth={depth+1} onSelect={onSelect}/>)}</> }
