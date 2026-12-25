import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import { applyHiddenNodes } from './visibility'
import RAPIER from '@dimforge/rapier3d-compat'
import { applyCulling } from './culling'
import { normalizeOpaqueBlendMaterials } from './gltf'
import { createNormalizedDepthMaterial, updateNormalizedDepthMaterial } from './depth'
import { buildWorld, collectColliderEntries, createPlayer, resolveSpawn, type ColliderEntry } from './physics'
import { PLAYER, playerEyeHeight } from './player'
import type { Culling, DrawMode } from './projectIO'
import type { ColliderKind } from './types'

type TourData = {
  title:string
  playerStart?:{position:[number,number,number];target:[number,number,number];capsulePosition?:[number,number,number];capsuleWidth?:number;capsuleHeight?:number;cameraRoles?:{firstPerson:'camera-a'|'camera-b';thirdPerson:'camera-a'|'camera-b'};cameras?:{cameraA:{position:[number,number,number];target:[number,number,number];fov:number};cameraB:{position:[number,number,number];target:[number,number,number];fov:number}}}
  drawMode?:DrawMode
  culling?:Culling
  models:Array<{name:string;visible:boolean;collider?:ColliderKind;data:string}>
  lights:Array<{kind:string;color:string;intensity:number;position:[number,number,number];distance?:number;angle?:number;width?:number;height?:number}>
  hotspots?:Array<{id:string;title:string;description:string;action:'info'|'url';url?:string;position:[number,number,number]}>
  environment?:{backgroundVisible:boolean;intensity:number;rotation:number;name?:string;data?:string;extension?:string}
}
const data=JSON.parse(document.getElementById('tour-data')?.textContent||'{}') as TourData
const visitorEyeHeight=playerEyeHeight({width:data.playerStart?.capsuleWidth??.64,height:data.playerStart?.capsuleHeight??1.8})
const canvas=document.querySelector<HTMLCanvasElement>('#tour-canvas')
const loading=document.querySelector<HTMLElement>('#tour-loading')
const hotspotLayer=document.querySelector<HTMLElement>('#tour-hotspots')
const errorPanel=document.querySelector<HTMLElement>('#tour-error')
if(!canvas) throw new Error('Tour canvas is missing')
canvas.tabIndex=0
canvas.style.outline='none'
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',logarithmicDepthBuffer:true})
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2))
renderer.setSize(window.innerWidth,window.innerHeight,false)
renderer.outputColorSpace=THREE.SRGBColorSpace
renderer.toneMapping=THREE.ACESFilmicToneMapping
const scene=new THREE.Scene()
scene.background=new THREE.Color('#24272b')
const BASE_VIEWPORT={width:1920,height:1080,aspect:16/9}
const cameraA=new THREE.PerspectiveCamera(48,BASE_VIEWPORT.aspect,.05,5000)
const cameraB=new THREE.PerspectiveCamera(48,BASE_VIEWPORT.aspect,.05,5000)
cameraA.name='Camera A';cameraB.name='Camera B'
const roles=data.playerStart?.cameraRoles??{firstPerson:'camera-a' as const,thirdPerson:'camera-b' as const}
const firstPersonCamera=roles.firstPerson==='camera-a'?cameraA:cameraB
const thirdPersonCamera=roles.thirdPerson==='camera-a'?cameraA:cameraB
const defaultCameraPosition=data.playerStart?.position ?? [8,6,10]
const defaultCameraTarget=data.playerStart?.target ?? [0,1,0]
const cameraTransforms=data.playerStart?.cameras
const cameraAData=cameraTransforms?.cameraA??{position:defaultCameraPosition,target:defaultCameraTarget,fov:48}
const cameraBData=cameraTransforms?.cameraB??{position:[8,6,10] as [number,number,number],target:[0,1,0] as [number,number,number],fov:48}
for(const [viewCamera,transform] of [[cameraA,cameraAData],[cameraB,cameraBData]] as const){
  viewCamera.position.fromArray(transform.position)
  viewCamera.lookAt(new THREE.Vector3(...transform.target))
  viewCamera.fov=transform.fov
  viewCamera.updateProjectionMatrix()
}
const camera=thirdPersonCamera
const thirdPersonData=roles.thirdPerson==='camera-a'?cameraAData:cameraBData
const controls=new OrbitControls(camera,renderer.domElement)
controls.enableDamping=true
controls.dampingFactor=.06
controls.target.fromArray(thirdPersonData.target)
const firstPersonData=roles.firstPerson==='camera-a'?cameraAData:cameraBData
const initialCameraPosition=firstPersonData.position
const initialCameraTarget=firstPersonData.target
const initialLook=new THREE.Vector3(...initialCameraTarget).sub(new THREE.Vector3(...initialCameraPosition))
const initialYaw=Math.atan2(-initialLook.x,-initialLook.z)
const initialPitch=Math.atan2(initialLook.y,Math.hypot(initialLook.x,initialLook.z))
firstPersonCamera.position.set(initialCameraPosition[0],initialCameraPosition[1],initialCameraPosition[2])
firstPersonCamera.rotation.order='YXZ'
firstPersonCamera.rotation.set(initialPitch,initialYaw,0)
let activeCamera:THREE.PerspectiveCamera=thirdPersonCamera
RectAreaLightUniformsLib.init()
for(const light of data.lights||[]){
  let object:THREE.Light
  if(light.kind==='ambient') object=new THREE.AmbientLight(light.color,light.intensity)
  else if(light.kind==='hemisphere') object=new THREE.HemisphereLight(light.color,'#77716a',light.intensity)
  else if(light.kind==='directional') object=new THREE.DirectionalLight(light.color,light.intensity)
  else if(light.kind==='point') object=new THREE.PointLight(light.color,light.intensity,light.distance??0)
  else if(light.kind==='spot') object=new THREE.SpotLight(light.color,light.intensity,light.distance??0,light.angle??Math.PI/6)
  else {const area=new THREE.RectAreaLight(light.color,light.intensity,light.width??4,light.height??3);area.position.fromArray(light.position);area.lookAt(0,0,0);object=area}
  if(light.kind!=='ambient'&&light.kind!=='hemisphere'&&light.kind!=='rectArea')object.position.fromArray(light.position)
  scene.add(object)
}
function decodeBase64(value:string){const binary=atob(value),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return bytes.buffer}
async function loadEnvironment(){
  const env=data.environment
  if(!env?.data)return
  const buffer=decodeBase64(env.data)
  const blob=new Blob([buffer])
  const url=URL.createObjectURL(blob)
  let texture:THREE.Texture
  try { texture=env.extension?.toLowerCase()==='.exr'?await new EXRLoader().loadAsync(url):await new RGBELoader().loadAsync(url) }
  finally { URL.revokeObjectURL(url) }
  texture.mapping=THREE.EquirectangularReflectionMapping
  texture.colorSpace=THREE.LinearSRGBColorSpace
  const pmrem=new THREE.PMREMGenerator(renderer),target=pmrem.fromEquirectangular(texture)
  scene.environment=target.texture
  scene.environmentIntensity=env.intensity??1
  if(env.backgroundVisible)scene.background=texture
  const rotation=THREE.MathUtils.degToRad(env.rotation??0)
  scene.environmentRotation.set(0,rotation,0);scene.backgroundRotation.set(0,rotation,0)
  pmrem.dispose()
}
const markers:Array<{marker:HTMLButtonElement;vector:THREE.Vector3}>=[]
function showHotspot(hotspot:NonNullable<TourData['hotspots']>[number]){
  if(hotspot.action==='url'&&hotspot.url){window.open(hotspot.url,'_blank','noopener,noreferrer');return}
  const modal=document.createElement('div');modal.className='tour-modal'
  const section=document.createElement('section'),close=document.createElement('button'),title=document.createElement('h2'),body=document.createElement('p')
  close.className='close';close.textContent='×';title.textContent=hotspot.title;body.textContent=hotspot.description
  close.addEventListener('click',()=>modal.remove());modal.addEventListener('click',event=>{if(event.target===modal)modal.remove()})
  section.append(close,title,body);modal.append(section);document.body.append(modal)
}
// Walking mode: only when an enabled collider floor exists under the Player Start.
// Otherwise the tour keeps the free orbit camera, so nobody falls through an empty scene.
let player:ReturnType<typeof createPlayer>|null=null
let yaw=0,pitch=0,accumulator=0,jumpQueued=false
const previousFeet=new THREE.Vector3(),currentFeet=new THREE.Vector3()
let lookPointer:number|null=null,lastLookX=0,lastLookY=0
canvas!.addEventListener('pointerdown',event=>{
  if(activeCamera!==firstPersonCamera||lookPointer!==null)return
  event.preventDefault()
  lookPointer=event.pointerId;lastLookX=event.clientX;lastLookY=event.clientY
  canvas!.setPointerCapture(event.pointerId);canvas!.focus()
})
canvas!.addEventListener('pointermove',event=>{
  if(event.pointerId!==lookPointer||activeCamera!==firstPersonCamera)return
  yaw-=(event.clientX-lastLookX)*.0028
  pitch=THREE.MathUtils.clamp(pitch-(event.clientY-lastLookY)*.0028,-1.48,1.48)
  lastLookX=event.clientX;lastLookY=event.clientY
})
const releaseLook=(event:PointerEvent)=>{if(event.pointerId===lookPointer)lookPointer=null}
canvas!.addEventListener('pointerup',releaseLook)
canvas!.addEventListener('pointercancel',releaseLook)
async function startWalking(colliders:ColliderEntry[]){
  await RAPIER.init()
  const {world,count}=buildWorld(colliders)
  const dimensions={width:data.playerStart?.capsuleWidth??.64,height:data.playerStart?.capsuleHeight??1.8}
  const savedPosition=data.playerStart?.capsulePosition??data.playerStart?.position??[8,6,10]
  const spawn=count?resolveSpawn(world,count,savedPosition,dimensions):{status:'no-colliders' as const,feet:null}
  canvas!.dataset.spawn=spawn.status
  if(!spawn.feet){
    // Do not create a gravity-driven player in an empty or invalid physics world.
    // Keep the orbit camera available until a valid floor collider is present.
    world.free()
    controls.enabled=true
    activeCamera=thirdPersonCamera
    canvas!.dataset.mode='orbit'
    canvas!.style.touchAction=''
    return false
  }
  const feet=spawn.feet
  player=createPlayer(world,feet,dimensions)
  currentFeet.fromArray(feet);previousFeet.copy(currentFeet)
  const look=new THREE.Vector3(...initialCameraTarget).sub(new THREE.Vector3(...initialCameraPosition))
  if(look.lengthSq()>1e-6){yaw=Math.atan2(-look.x,-look.z);pitch=Math.atan2(look.y,Math.hypot(look.x,look.z))}
  controls.enabled=false
  firstPersonCamera.position.set(feet[0],feet[1]+visitorEyeHeight,feet[2])
  firstPersonCamera.rotation.order='YXZ';firstPersonCamera.rotation.set(pitch,yaw,0)
  firstPersonCamera.fov=PLAYER.fieldOfView;firstPersonCamera.updateProjectionMatrix()
  activeCamera=firstPersonCamera
  canvas!.dataset.mode='walk';canvas!.style.touchAction='none'
  const help=document.querySelector<HTMLElement>('#tour-help')
  if(help)help.textContent=matchMedia('(pointer:coarse)').matches?'Drag to look · Arrows to move':'Drag to look · WASD or arrows to move · Space to jump'
  const jump=document.createElement('button');jump.dataset.dir='jump';jump.setAttribute('aria-label','Jump');jump.textContent='⤒'
  jump.addEventListener('pointerdown',event=>{event.preventDefault();jumpQueued=true})
  mobilePad.querySelector('div')?.append(jump)
  return true
}
function walk(delta:number){
  if(!player)return
  const down=(dir:string,...keys:string[])=>pressed.has(dir)||keys.some(key=>moveKeys.has(key))
  const forward=(down('up','w','arrowup')?1:0)-(down('down','s','arrowdown')?1:0)
  const strafe=(down('right','d','arrowright')?1:0)-(down('left','a','arrowleft')?1:0)
  const x=-Math.sin(yaw)*forward+Math.cos(yaw)*strafe,z=-Math.cos(yaw)*forward-Math.sin(yaw)*strafe
  accumulator+=delta
  while(accumulator>=PLAYER.fixedStep){
    previousFeet.copy(currentFeet)
    player.step({x,z,jump:jumpQueued})
    jumpQueued=false
    currentFeet.fromArray(player.feet())
    if(currentFeet.y<previousFeet.y&&currentFeet.y<-500){player.respawn();currentFeet.fromArray(player.feet());previousFeet.copy(currentFeet)}
    accumulator-=PLAYER.fixedStep
  }
  firstPersonCamera.position.lerpVectors(previousFeet,currentFeet,accumulator/PLAYER.fixedStep)
  firstPersonCamera.position.y+=PLAYER.eyeHeight
  firstPersonCamera.rotation.set(pitch,yaw,0)
  canvas!.dataset.player=[...currentFeet.toArray().map(n=>n.toFixed(3)),player.grounded?1:0].join(',')
}
// The editor draw mode selected at export time, carried into the tour.
let depthMaterial: THREE.Material | null = null
function configureDrawMode(){
  const mode=data.drawMode??'shaded'
  if(mode==='shaded')return
  if(mode==='depth'){
    depthMaterial=createNormalizedDepthMaterial()
    scene.overrideMaterial=depthMaterial
  }else if(mode==='normals'){
    scene.overrideMaterial=new THREE.MeshNormalMaterial({side:THREE.DoubleSide})
  }else{
    scene.overrideMaterial=new THREE.MeshBasicMaterial({color:'#d8dbe0',wireframe:true,side:THREE.DoubleSide})
  }
  scene.background=new THREE.Color('#24272b')
}
async function start(){
  try{
    await loadEnvironment()
    const loader=new GLTFLoader()
    const colliders:ColliderEntry[]=[]
    for(const model of data.models||[]){
      const gltf=await loader.parseAsync(decodeBase64(model.data),'')
      gltf.scene.name=model.name
      gltf.scene.visible=model.visible
      applyHiddenNodes(gltf.scene)
      scene.add(gltf.scene)
      // The GLB carries each hierarchy node's archtourCollider in glTF extras.
      // Keep the GLTF scene root: root-level collider metadata is stored on this node.
      // Unwrapping a single child silently discarded that collider in exported tours.
      const root=gltf.scene
      normalizeOpaqueBlendMaterials(root)
      if(data.culling)applyCulling(root,data.culling)
      colliders.push(...collectColliderEntries([{
        id:crypto.randomUUID(),name:model.name,object:root,visible:model.visible,
        collider:model.collider?{enabled:true,kind:model.collider,isStatic:true}:undefined,
      }]))
    }
    for(const hotspot of data.hotspots||[]){
      if(!hotspotLayer)continue
      const marker=document.createElement('button');marker.className='tour-hotspot';marker.type='button';marker.textContent=hotspot.title||'Info'
      marker.addEventListener('click',()=>showHotspot(hotspot));hotspotLayer.append(marker)
      markers.push({marker,vector:new THREE.Vector3(...hotspot.position)})
    }
    configureDrawMode()
    await startWalking(colliders)
    if(loading)loading.remove()
    const bounds=new THREE.Box3().setFromObject(scene)
    if(!bounds.isEmpty()){
      const center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3())
      const fitDistance=Math.max(size.x,size.y,size.z)*1.45
      if (!data.playerStart) { controls.target.copy(center); camera.position.set(center.x+fitDistance,center.y+fitDistance*.65,center.z+fitDistance) }
      const clipDistance=Math.max(fitDistance,camera.position.distanceTo(center))
      for(const viewCamera of [firstPersonCamera,thirdPersonCamera]){viewCamera.near=Math.max(.02,clipDistance/100);viewCamera.far=Math.max(clipDistance*4,viewCamera.position.distanceTo(center)+size.length()*1.5,100);viewCamera.updateProjectionMatrix()}
    }
  }catch(error){
    console.error(error);if(loading)loading.remove()
    if(errorPanel){errorPanel.hidden=false;errorPanel.textContent=error instanceof Error?error.message:'The tour could not be loaded.'}
  }
}
const resize=()=>{const width=canvas.clientWidth||window.innerWidth,height=canvas.clientHeight||window.innerHeight;const scale=Math.max(width/BASE_VIEWPORT.width,height/BASE_VIEWPORT.height);const expandedWidth=width/scale,expandedHeight=height/scale;for(const viewCamera of [firstPersonCamera,thirdPersonCamera]){viewCamera.aspect=expandedWidth/expandedHeight;viewCamera.updateProjectionMatrix()}renderer.setSize(width,height,false)}
window.addEventListener('resize',resize)
resize()
const mobilePad=document.createElement('div');mobilePad.id='tour-mobile-pad';mobilePad.innerHTML='<button data-dir="up" aria-label="Move forward">▲</button><div><button data-dir="left" aria-label="Move left">◀</button><button data-dir="down" aria-label="Move backward">▼</button><button data-dir="right" aria-label="Move right">▶</button></div>';document.body.append(mobilePad)
const cameraModeDock=document.createElement('div');cameraModeDock.id='tour-camera-modes';cameraModeDock.style.cssText='position:fixed;right:18px;top:18px;z-index:6;display:flex;align-items:center;gap:3px;padding:4px;border:1px solid #ffffff24;border-radius:12px;background:#171719e8;backdrop-filter:blur(14px);box-shadow:0 8px 28px #0005';
const modeButtonStyle='min-height:34px;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:0 9px;border:0;border-radius:8px;background:transparent;color:#d7d7dc;font:600 11px system-ui;cursor:pointer';
const orbitModeButton=document.createElement('button');orbitModeButton.type='button';orbitModeButton.style.cssText=modeButtonStyle;orbitModeButton.setAttribute('aria-label','Orbit camera');orbitModeButton.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5h18v11H3z"/><path d="m7 8.5 1.5-3h7l1.5 3"/><circle cx="12" cy="14" r="3.5"/></svg>';
const firstPersonModeButton=document.createElement('button');firstPersonModeButton.type='button';firstPersonModeButton.style.cssText=modeButtonStyle;firstPersonModeButton.setAttribute('aria-label','First-person mode');firstPersonModeButton.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7" r="3.2"/><path d="M5 21v-1.5a7 7 0 0 1 14 0V21"/><path d="M8.5 13.8 12 16l3.5-2.2"/></svg>';
cameraModeDock.append(orbitModeButton,firstPersonModeButton);document.body.append(cameraModeDock);
function updateCameraToggle(){const firstPerson=activeCamera===firstPersonCamera;orbitModeButton.style.color=firstPerson?'#d7d7dc':'#ff6a3d';firstPersonModeButton.style.color=firstPerson?'#ff6a3d':'#d7d7dc';orbitModeButton.style.background=firstPerson?'transparent':'#ffffff0d';firstPersonModeButton.style.background=firstPerson?'#ffffff0d':'transparent';orbitModeButton.setAttribute('aria-pressed',String(!firstPerson));firstPersonModeButton.setAttribute('aria-pressed',String(firstPerson))}
function setCameraMode(firstPerson:boolean){activeCamera=firstPerson?firstPersonCamera:thirdPersonCamera;controls.enabled=!firstPerson;canvas!.dataset.mode=firstPerson?'walk':'orbit';if(firstPerson&&player){currentFeet.fromArray(player.feet());firstPersonCamera.position.set(currentFeet.x,currentFeet.y+PLAYER.eyeHeight,currentFeet.z);firstPersonCamera.rotation.order='YXZ';firstPersonCamera.rotation.set(pitch,yaw,0);canvas!.style.touchAction='none'}else{canvas!.style.touchAction='';pressed.clear();moveKeys.clear()}updateCameraToggle();const help=document.querySelector<HTMLElement>('#tour-help');if(help)help.textContent=firstPerson?'Drag to look · WASD or arrows to move · Space to jump':'Drag to orbit · Right-drag to pan · Scroll to zoom · WASD to move'}
orbitModeButton.addEventListener('click',()=>setCameraMode(false));firstPersonModeButton.addEventListener('click',()=>setCameraMode(true));updateCameraToggle();
const pressed=new Set<string>()
mobilePad.querySelectorAll<HTMLButtonElement>('button').forEach(button=>{const down=(event:Event)=>{event.preventDefault();pressed.add(button.dataset.dir||'')};const up=()=>pressed.delete(button.dataset.dir||'');button.addEventListener('pointerdown',down);button.addEventListener('pointerup',up);button.addEventListener('pointercancel',up);button.addEventListener('pointerleave',up)})
const moveKeys=new Set<string>();window.addEventListener('keydown',event=>{const key=event.key.toLowerCase();if(!['w','a','s','d',' ','arrowup','arrowleft','arrowdown','arrowright'].includes(key))return;if(key===' '){if((event.target as HTMLElement).tagName==='BUTTON')return;event.preventDefault();if(!event.repeat)jumpQueued=true}moveKeys.add(key)});window.addEventListener('keyup',event=>moveKeys.delete(event.key.toLowerCase()));window.addEventListener('blur',()=>{moveKeys.clear();pressed.clear()})
let previousFrameTime=performance.now()
renderer.setAnimationLoop(()=>{const now=performance.now();const delta=Math.min((now-previousFrameTime)/1000,.05);previousFrameTime=now;if(player){walk(delta);if(activeCamera===thirdPersonCamera)controls.update()}else{const speed=delta*Math.max(1,camera.position.distanceTo(controls.target)*.35);const forward=new THREE.Vector3();camera.getWorldDirection(forward);forward.y=0;forward.normalize();const right=new THREE.Vector3().crossVectors(forward,camera.up).normalize();const move=new THREE.Vector3();if(pressed.has('up')||moveKeys.has('w')||moveKeys.has('arrowup'))move.addScaledVector(forward,speed);if(pressed.has('down')||moveKeys.has('s')||moveKeys.has('arrowdown'))move.addScaledVector(forward,-speed);if(pressed.has('left')||moveKeys.has('a')||moveKeys.has('arrowleft'))move.addScaledVector(right,-speed);if(pressed.has('right')||moveKeys.has('d')||moveKeys.has('arrowright'))move.addScaledVector(right,speed);camera.position.add(move);controls.target.add(move);controls.update()}for(const item of markers){item.vector.project(activeCamera);const visible=item.vector.z>-1&&item.vector.z<1;item.marker.style.display=visible?'block':'none';item.marker.style.left=((item.vector.x*.5+.5)*window.innerWidth)+'px';item.marker.style.top=((-item.vector.y*.5+.5)*window.innerHeight)+'px'}if(depthMaterial)updateNormalizedDepthMaterial(depthMaterial,activeCamera);renderer.render(scene,activeCamera)})
void start()
