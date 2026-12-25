import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { Axis3d, Box, Camera, Download, FileUp, Focus, FolderOpen, Grid3x3, Keyboard, Layers, Lightbulb, Magnet, MapPin, MousePointer2, Move3d, PanelLeft, Play, Plus, Redo2, Rotate3d, Save, Scaling, Settings2, Sun, Undo2 } from 'lucide-react'
import SceneViewport, { type CameraView, type Tool, type ViewportApi, type ViewportCameraMode } from './SceneViewport'
import HierarchyPanel from './components/HierarchyPanel'
import { usePlayerSpawn } from './usePlayerSpawn'
import Inspector, { DRAW_MODES, LIGHT_KINDS } from './components/Inspector'
import { PreviewDialog, ShortcutsDialog } from './components/Dialogs'
import { IconButton } from './ui/controls'
import Menu, { type MenuEntry } from './ui/Menu'
import Tooltips from './ui/Tooltips'
import { DialogsProvider } from './ui/DialogsProvider'
import { usePanelWidth } from './ui/usePanelWidth'
import { DEFAULT_CAMERA_ROLES, DEFAULT_PROJECT_NAME, buildTourHtml, exportTourZip, importEnvironmentFile, importModel, clearProjectFileHandle, openProjectArchive, pickProjectFile, persistProjectFileHandle, restoreProjectFileHandle, saveProjectArchive, type ProjectFileHandle, type SceneData } from './projectIO'
import { useEditor } from './store'
import type { LightKind } from './types'
import { DialogsProvider } from './ui/DialogsProvider'

const uid = () => crypto.randomUUID()
const VIEWS: Array<[CameraView, string, string]> = [['frame','Frame selection','F'],['perspective','Reset view','1'],['top','Top','2'],['front','Front','3'],['right','Right','4'],['spawn','Player start view','']]
const TOOLS: Array<[Tool, string, string, typeof Move3d]> = [['select','Select','V',MousePointer2],['translate','Move','W',Move3d],['rotate','Rotate','E',Rotate3d],['scale','Scale','R',Scaling]]
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

function AppContent() {
  const modelInput = useRef<HTMLInputElement>(null), hdriInput = useRef<HTMLInputElement>(null), projectInput = useRef<HTMLInputElement>(null)
  const projectFileHandle = useRef<ProjectFileHandle | null>(null)
  const canUndo = useEditor(s => s.canUndo), canRedo = useEditor(s => s.canRedo)
  const itemCount = useEditor(s => s.items.length), lightCount = useEditor(s => s.lights.length)
  const selectionType = useEditor(s => s.selection?.type)
  const projectName = useEditor(s => s.projectName), setProjectName = useEditor(s => s.setProjectName)
  const [tool,setTool] = useState<Tool>('translate')
  const [snap,setSnap] = useState(true)
  const [showGrid,setShowGrid] = useState(true)
  const [showAxes,setShowAxes] = useState(false)
  const [showPlayer,setShowPlayer] = useState(true)
  const [cameraMode,setCameraMode] = useState<ViewportCameraMode>('editor')
  const [status,setStatus] = useState('Ready')
  const [busy,setBusy] = useState(false)
  const playerStart = useEditor(s => s.playerStart)
  const setPlayerStart = useEditor(s => s.setPlayerStart)
  const drawMode = useEditor(s => s.drawMode), setDrawMode = useEditor(s => s.setDrawMode)
  const culling = useEditor(s => s.culling), setCulling = useEditor(s => s.setCulling)
  const [renderer,setRenderer] = useState<THREE.WebGLRenderer | null>(null)
  const [previewHtml,setPreviewHtml] = useState<string | null>(null)
  const [previewRun,setPreviewRun] = useState(0)
  const [showShortcuts,setShowShortcuts] = useState(false)
  const spawn = usePlayerSpawn(playerStart)
  const viewport = useRef<ViewportApi | null>(null)
  const onViewportReady = useCallback((api: ViewportApi) => { viewport.current = api }, [])
  useEffect(() => {
    void restoreProjectFileHandle().then(handle => { projectFileHandle.current = handle })
  }, [])
  const left = usePanelWidth('archtour:left', 240, 200, 420, 1)
  const right = usePanelWidth('archtour:right', 276, 248, 420, -1)

  const scene = (): SceneData => {
    const { items, lights, environment, hotspots, playerStart } = useEditor.getState()
    return { name:projectName, items, lights, environment, hotspots, playerStart, drawMode, culling }
  }
  async function task(pending: string, failure: string, run: () => Promise<string>) {
    setBusy(true); setStatus(pending)
    try { setStatus(await run()) }
    catch (error) { console.error(error); setStatus(`${failure}: ${message(error).slice(0,140)}`) }
    finally { setBusy(false) }
  }
  const requireRenderer = () => {
    if (!renderer) throw new Error('3D renderer is still initializing. Please retry in a moment.')
    return renderer
  }
  async function importModels(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      await task(`Importing ${file.name}…`, 'Import failed', async () => {
        useEditor.getState().addItem(await importModel(file, requireRenderer()))
        return `Imported ${file.name}`
      })
    }
    if (modelInput.current) modelInput.current.value = ''
  }
  async function importEnvironment(file?: File) {
    if (!file) return
    await task('Processing environment…', 'HDRI could not be loaded', async () => {
      useEditor.getState().setEnvironment(await importEnvironmentFile(file))
      return `Environment ready · ${file.name}`
    })
    if (hdriInput.current) hdriInput.current.value = ''
  }
  async function openProject(file?: File, handle?: ProjectFileHandle) {
    if (!file) return
    await task('Opening project…', 'Project could not be opened', async () => {
      const project = await openProjectArchive(file, requireRenderer())
      projectFileHandle.current = handle ?? null
      if (handle) await persistProjectFileHandle(handle)
      else await clearProjectFileHandle()
      useEditor.getState().replaceProject(project.items, project.lights, project.environment, project.hotspots, project.playerStart, project.name, project.drawMode, project.culling)
      return `Opened ${file.name}`
    })
    if (projectInput.current) projectInput.current.value = ''
  }
  const saveProject = (saveAs = false) => task(saveAs ? 'Preparing Save As…' : 'Saving project…', 'Project save failed', async () => {
    const result = await saveProjectArchive(scene(), {drawMode,culling}, {handle:projectFileHandle.current,saveAs})
    projectFileHandle.current = result.handle
    return `Saved ${result.fileName}`
  })
  const exportTour = () => task('Building standalone tour…', 'Tour export failed', async () => { await exportTourZip(scene()); return 'Standalone tour ZIP exported' })
  const previewTour = () => task('Building preview…', 'Preview failed', async () => { setPreviewHtml(await buildTourHtml(scene())); return 'Preview ready' })

  function createHotspot() {
    const current = viewport.current?.currentView()
    const position = current?.target ?? [0,0,0]
    useEditor.getState().addHotspot({id:uid(),title:'Information point',description:'Add information about this space or feature.',action:'info',position:[...position] as [number,number,number]})
    setStatus('Global hotspot added at the current view target')
  }
  function createLight(kind: LightKind, label: string) {
    useEditor.getState().addLight({ id:uid(), name:`${label} Light`, kind, color:'#fff1dc', intensity:kind==='ambient'?.5:2, position:[2,4,2], castShadow:!['ambient','hemisphere','rectArea'].includes(kind), width:4, height:3 })
    setStatus('Light added')
  }
  const openModels = () => modelInput.current?.click()
  const openProjectDialog = async () => {
    try {
      const picked = await pickProjectFile()
      if (picked) {
        await openProject(picked.file, picked.handle)
        return
      }
      projectInput.current?.click()
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      console.error(error)
      setStatus(`Could not open project: ${message(error).slice(0,120)}`)
    }
  }
  const view = (v: CameraView) => viewport.current?.view(v)
  function toggleSelectedVisibility() {
    const { selection, items, toggleVisibility, toggleNodeVisibility } = useEditor.getState()
    if (selection?.type !== 'object') return
    if (!selection.nodeId) return toggleVisibility(selection.itemId)
    const node = items.find(i => i.id === selection.itemId)?.object.getObjectByProperty('uuid', selection.nodeId)
    if (node) toggleNodeVisibility(node)
  }

  const onKey = useRef<(event: KeyboardEvent) => void>(() => {})
  onKey.current = event => {
    if (previewHtml !== null || showShortcuts) return
    const target = event.target as HTMLElement | null
    const typing = target && (['TEXTAREA','SELECT'].includes(target.tagName) || target.isContentEditable || (target instanceof HTMLInputElement && !['checkbox','range'].includes(target.type)))
    const key = event.key.toLowerCase()
    const mod = event.ctrlKey || event.metaKey
    // Keep the browser's own save/open dialogs from appearing, even inside a field.
    if (mod && (key === 's' || key === 'o')) { event.preventDefault(); if (!busy) key === 's' ? void saveProject(event.shiftKey) : openProjectDialog(); return }
    const { undo, redo, select, endEdit } = useEditor.getState()
    // Global history shortcuts take priority even while an inspector field is focused.
    if (mod && key === 'z') { event.preventDefault(); endEdit(); event.shiftKey ? redo() : undo(); return }
    if (mod && key === 'y') { event.preventDefault(); endEdit(); redo(); return }
    if (typing) return
    // In first-person mode these keys belong exclusively to the player controller.
    // Do not let editor tool shortcuts re-render the capsule at its saved spawn point.
    if (cameraMode === 'preview' && ['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(key)) return
    if (mod) {
      if (key === 'i') { event.preventDefault(); openModels() }
      return
    }
    if (event.altKey) return
    const toolKey = TOOLS.find(t => t[2].toLowerCase() === key)
    const viewKey = VIEWS.find(v => v[2].toLowerCase() === key)
    if (toolKey) setTool(toolKey[0])
    else if (viewKey) view(viewKey[0])
    else if (key === 's') setSnap(v => !v)
    else if (key === 'g') setShowGrid(v => !v)
    else if (key === 'h') toggleSelectedVisibility()
    else if (key === 'p' && !busy) void previewTour()
    else if (key === 'escape') select(null)
    else if (key === '?') setShowShortcuts(true)
    else if (key === '/') { event.preventDefault(); document.getElementById('scene-search')?.focus() }
  }
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey.current(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const addEntries: MenuEntry[] = [
    { label:'Import model', icon:<Box size={13}/>, shortcut:'Ctrl I', onSelect:openModels },
    { label:'Add global hotspot', icon:<MapPin size={13}/>, onSelect:createHotspot },
    { label:'Environment map', icon:<Sun size={13}/>, onSelect:() => hdriInput.current?.click() },
    'separator',
    { heading:'Lights' },
    ...LIGHT_KINDS.map(([kind,label]): MenuEntry => ({ label:`${label} light`, icon:<Lightbulb size={13}/>, onSelect:() => createLight(kind,label) })),
  ]
  const fileEntries: MenuEntry[] = [
    { label:'Open project', icon:<FolderOpen size={13}/>, shortcut:'Ctrl O', onSelect:openProjectDialog },
    { label:'Save project', icon:<Save size={13}/>, shortcut:'Ctrl S', disabled:busy, onSelect:() => void saveProject() },
    { label:'Save project as…', icon:<Save size={13}/>, shortcut:'Ctrl Shift S', disabled:busy, onSelect:() => void saveProject(true) },
    'separator',
    { label:'Import model', icon:<FileUp size={13}/>, shortcut:'Ctrl I', onSelect:openModels },
    { label:'Export tour', icon:<Download size={13}/>, disabled:busy, onSelect:() => void exportTour() },
  ]
  const settingsEntries: MenuEntry[] = [
    { label:'Grid', checked:showGrid, icon:<Grid3x3 size={13}/>, shortcut:'G', onSelect:() => setShowGrid(v => !v) },
    { label:'Axes', checked:showAxes, icon:<Axis3d size={13}/>, onSelect:() => setShowAxes(v => !v) },
    { label:'Snapping', checked:snap, icon:<Magnet size={13}/>, shortcut:'S', onSelect:() => setSnap(v => !v) },
    'separator',
    { label:'Reset panel widths', icon:<PanelLeft size={13}/>, onSelect:() => { left.reset(); right.reset() } },
    { label:'Keyboard shortcuts', icon:<Keyboard size={13}/>, shortcut:'?', onSelect:() => setShowShortcuts(true) },
  ]

  return <main className="app">
    <header className="topbar">
      <div className="top-group">
        <Menu label="File menu" entries={fileEntries} className="brand">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden><path d="M3 17V9.5a7 7 0 0 1 14 0V17" fill="none" stroke="currentColor" strokeWidth="2.4"/><circle cx="10" cy="13.5" r="2" fill="currentColor"/></svg>
        </Menu>
        <input className="project-name" aria-label="Project name" value={projectName} onFocus={() => useEditor.getState().beginEdit()} onChange={e => setProjectName(e.target.value)} onBlur={() => { if (!projectName.trim()) setProjectName(DEFAULT_PROJECT_NAME); useEditor.getState().endEdit() }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}/>
      </div>
      <div className="top-group center">
        <IconButton label="Open project" shortcut="Ctrl O" onClick={openProjectDialog}><FolderOpen size={15}/></IconButton>
        <IconButton label="Save project" shortcut="Ctrl S" disabled={busy} onClick={() => void saveProject()}><Save size={15}/></IconButton>
        <IconButton label="Import model" shortcut="Ctrl I" onClick={openModels}><FileUp size={15}/></IconButton>
        <span className="sep"/>
        <IconButton label="Undo" shortcut="Ctrl Z" disabled={!canUndo} onClick={() => useEditor.getState().undo()}><Undo2 size={15}/></IconButton>
        <IconButton label="Redo" shortcut="Ctrl Shift Z" disabled={!canRedo} onClick={() => useEditor.getState().redo()}><Redo2 size={15}/></IconButton>
      </div>
      <div className="top-group end">
        <Menu label="Settings" entries={settingsEntries} align="right"><Settings2 size={15}/></Menu>
        <button type="button" className="btn" disabled={busy} onClick={() => void previewTour()} data-tip="Preview tour" data-key="P"><Play size={12}/>Preview</button>
        <button type="button" className="btn primary" disabled={busy} onClick={() => void exportTour()} data-tip="Export self-contained tour (ZIP)">Export</button>
      </div>
    </header>

    <div className="workspace" style={{ gridTemplateColumns:`${left.width}px minmax(0,1fr) ${right.width}px` }}>
      <div style={{ display:'contents' }}
        onFocusCapture={() => useEditor.getState().beginEdit()}
        onBlurCapture={() => useEditor.getState().endEdit()}
      >
        <HierarchyPanel addEntries={addEntries} onImport={openModels} showPlayer={showPlayer} onTogglePlayer={() => setShowPlayer(v => !v)} onFrameSelection={() => view("frame")}/>
      </div>
      <section className="stage" aria-label="3D viewport"
        onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
        onDrop={e => { e.preventDefault(); const files = e.dataTransfer.files; if (files.length && Array.from(files).every(f => /\.(glb|gltf)$/i.test(f.name))) void importModels(files) }}>
        <SceneViewport tool={tool} snap={snap} drawMode={drawMode} culling={culling} showGrid={showGrid} showAxes={showAxes} playerStart={playerStart} spawn={spawn} showPlayer={showPlayer} cameraMode={cameraMode} setCameraMode={setCameraMode} setPlayerStart={setPlayerStart} onRendererReady={setRenderer} onReady={onViewportReady}/>
        <div className="dock" role="toolbar" aria-label="Viewport tools">
          <Menu label="Add to scene" entries={addEntries}><Plus size={16}/></Menu>
          <span className="sep"/>
          {TOOLS.map(([id,label,key,Icon]) => <IconButton key={id} label={label} shortcut={key} active={tool===id} onClick={() => setTool(id)}><Icon size={15}/></IconButton>)}
          <IconButton label="Snapping" shortcut="S" active={snap} onClick={() => setSnap(v => !v)}><Magnet size={15}/></IconButton>
          <span className="sep"/>
          <Menu label={`Draw mode: ${DRAW_MODES.find(m => m[0]===drawMode)![1]}`} entries={DRAW_MODES.map(([id,label]): MenuEntry => ({ label, checked:drawMode===id, onSelect:() => setDrawMode(id) }))}><Layers size={15}/></Menu>
          <Menu label="Camera views" entries={VIEWS.map(([id,label,key]): MenuEntry => ({ label, shortcut:key || undefined, icon:id==='frame' ? <Focus size={13}/> : id==='spawn' ? <MapPin size={13}/> : <Camera size={13}/>, onSelect:() => view(id) }))}><Camera size={15}/></Menu>
          <span className="sep"/>
          <IconButton className="mode-toggle" label="Orbit camera" active={cameraMode==='editor'} onClick={() => setCameraMode('editor')}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 8.5h18v11H3z"/><path d="m7 8.5 1.5-3h7l1.5 3"/><circle cx="12" cy="14" r="3.5"/></svg>
          </IconButton>
          <IconButton className="mode-toggle" label="First-person mode" active={cameraMode==='preview'} onClick={() => setCameraMode('preview')}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="7" r="3.2"/><path d="M5 21v-1.5a7 7 0 0 1 14 0V21"/><path d="M8.5 13.8 12 16l3.5-2.2"/></svg>
          </IconButton>
        </div>
        <div className="status" role="status" aria-live="polite"><span className={busy ? 'pulse' : ''}>{status}</span></div>
        <div className="counts">{itemCount} {itemCount===1?'model':'models'} · {lightCount} {lightCount===1?'light':'lights'}{selectionType === 'object' && ' · Double-click to select a mesh'}</div>
      </section>
      <Inspector spawn={spawn} playerStart={playerStart} setPlayerStart={setPlayerStart} drawMode={drawMode} setDrawMode={setDrawMode} culling={culling} setCulling={setCulling}
        onImportEnvironment={() => hdriInput.current?.click()}
        onUseViewAsStart={() => { const current = viewport.current?.currentView(); if (current) { setPlayerStart(v => { const roles=v.cameraRoles ?? DEFAULT_CAMERA_ROLES; const cameras=v.cameras ?? {cameraA:{position:v.position,target:v.target,fov:45},cameraB:{position:[8,6,10] as [number,number,number],target:[0,1,0] as [number,number,number],fov:45}}; const key=roles.thirdPerson==='camera-a'?'cameraA':'cameraB'; return {...v,position:current.position,target:current.target,cameras:{...cameras,[key]:{...cameras[key],position:current.position,target:current.target}}} }); setStatus('Orbit camera updated from view') } }}
        onLookThroughStart={() => view('spawn')}
        onCreateHotspot={createHotspot}/>
      <div className="resizer" style={{ left:left.width }} aria-label="Resize objects panel" {...left.handle}/>
      <div className="resizer" style={{ right:right.width - 4 }} aria-label="Resize inspector" {...right.handle}/>
    </div>

    <input ref={projectInput} hidden type="file" accept=".archtour,.zip,application/zip" onChange={e => void openProject(e.target.files?.[0])}/>
    <input ref={modelInput} hidden type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" multiple onChange={e => void importModels(e.target.files)}/>
    <input ref={hdriInput} hidden type="file" accept=".hdr,.exr" onChange={e => void importEnvironment(e.target.files?.[0])}/>
    {previewHtml !== null && <PreviewDialog key={previewRun} html={previewHtml} onRestart={() => setPreviewRun(v => v + 1)} onClose={() => setPreviewHtml(null)}/>}
    {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)}/>}
    <Tooltips/>
  </main>
}


function AppContent() {
  return <DialogsProvider><AppContent/></DialogsProvider>
}


export default function App() {
  return <DialogsProvider><AppContent/></DialogsProvider>
}
