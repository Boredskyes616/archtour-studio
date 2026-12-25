import * as THREE from 'three'
import * as RAPIER from '@dimforge/rapier3d-compat'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import { applyHiddenNodes } from './visibility'

type ColliderSettings = { enabled:boolean; kind:'box'|'sphere'|'capsule'|'convexHull'|'trimesh'; isStatic?:boolean }
type TourData = {
  title:string
  playerStart?:{position:[number,number,number];target:[number,number,number]}
  drawMode?:'shaded'|'wireframe'|'depth'|'normals'
  culling?:{frustum:boolean;side:'front'|'back'|'double';depthTest:boolean;depthWrite:boolean}
  models:Array<{name:string;visible:boolean;collider?:ColliderSettings;data:string}>
  lights:Array<{kind:string;color:string;intensity:number;position:[number,number,number];distance?:number;angle?:number;width?:number;height?:number}>
  hotspots?:Array<{id:string;title:string;description:string;action:'info'|'url';url?:string;position:[number,number,number]}>
  environment?:{backgroundVisible:boolean;intensity:number;rotation:number;name?:string;data?:string;extension?:string}
}
const data=JSON.parse(document.getElementById('tour-data')?.textContent||'{}') as TourData
const canvas=document.querySelector<HTMLCanvasElement>('#tour-canvas')
const loading=document.querySelector<HTMLElement>('#tour-loading')
const hotspotLayer=document.querySelector<HTMLElement>('#tour-hotspots')
const errorPanel=document.querySelector<HTMLElement>('#tour-error')
if(!canvas) throw new Error('Tour canvas is missing')
canvas.tabIndex=0
canvas.style.outline='none'
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2))
renderer.setSize(window.innerWidth,window.innerHeight,false)
renderer.outputColorSpace=THREE.SRGBColorSpace
renderer.toneMapping=THREE.ACESFilmicToneMapping
const scene=new THREE.Scene()
scene.background=new THREE.Color('#24272b')
const camera=new THREE.PerspectiveCamera(48,16/9,.05,5000)
const EYE_HEIGHT=1.52
const CAPSULE_RADIUS=.32
const CAPSULE_HALF_HEIGHT=.58
const WALK_SPEED=3.2
const LOOK_SENSITIVITY=.003
const FIXED_STEP=1/60
const controls={yaw:0,pitch:0,dragging:false,lastX:0,lastY:0}
const culling=data.culling??{frustum:true,side:'front' as const,depthTest:true,depthWrite:true}
const drawMode=data.drawMode??'shaded'
RectAreaLightUniformsLib.init()

function decodeBase64(value:string){const binary=atob(value),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return bytes.buffer}
function isShown(node:THREE.Object3D){for(let current:THREE.Object3D|null=node;current;current=current.parent)if(!current.visible)return false;return true}
function configureModel(root:THREE.Object3D){
  const side=culling.side==='double'?THREE.DoubleSide:culling.side==='back'?THREE.BackSide:undefined
  root.traverse(node=>{
    const mesh=node as THREE.Mesh
    if(!mesh.isMesh)return
    mesh.frustumCulled=culling.frustum
    const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material]
    materials.forEach(material=>{
      if(side!==undefined)material.side=side
      material.depthTest=culling.depthTest
      material.depthWrite=culling.depthWrite
      material.needsUpdate=true
    })
  })
}
function configureDrawMode(){
  if(drawMode==='shaded'){scene.overrideMaterial=null;return}
  if(drawMode==='depth')scene.overrideMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.BasicDepthPacking,side:THREE.DoubleSide,toneMapped:false})
  else if(drawMode==='normals')scene.overrideMaterial=new THREE.MeshNormalMaterial({side:THREE.DoubleSide,toneMapped:false})
  else scene.overrideMaterial=new THREE.MeshBasicMaterial({color:'#d8dbe0',wireframe:true,side:THREE.DoubleSide,toneMapped:false})
}
async function loadEnvironment(){
  const env=data.environment
  if(!env?.data)return
  const buffer=decodeBase64(env.data),blob=new Blob([buffer]),url=URL.createObjectURL(blob)
  let texture:THREE.Texture
  try{texture=env.extension?.toLowerCase()==='.exr'?await new EXRLoader().loadAsync(url):await new RGBELoader().loadAsync(url)}
  finally{URL.revokeObjectURL(url)}
  texture.mapping=THREE.EquirectangularReflectionMapping
  texture.colorSpace=THREE.LinearSRGBColorSpace
  const pmrem=new THREE.PMREMGenerator(renderer)
  const target=pmrem.fromEquirectangular(texture)
  scene.environment=target.texture
  scene.environmentIntensity=env.intensity??1
  if(env.backgroundVisible)scene.background=texture
  const rotation=THREE.MathUtils.degToRad(env.rotation??0)
  scene.environmentRotation.set(0,rotation,0)
  scene.backgroundRotation.set(0,rotation,0)
  pmrem.dispose()
}
function addLights(){
  for(const light of data.lights||[]){
    let object:THREE.Light
    if(light.kind==='ambient')object=new THREE.AmbientLight(light.color,light.intensity)
    else if(light.kind==='hemisphere')object=new THREE.HemisphereLight(light.color,'#77716a',light.intensity)
    else if(light.kind==='directional')object=new THREE.DirectionalLight(light.color,light.intensity)
    else if(light.kind==='point')object=new THREE.PointLight(light.color,light.intensity,light.distance??0)
    else if(light.kind==='spot')object=new THREE.SpotLight(light.color,light.intensity,light.distance??0,light.angle??Math.PI/6)
    else{const area=new THREE.RectAreaLight(light.color,light.intensity,light.width??4,light.height??3);area.position.fromArray(light.position);area.lookAt(0,0,0);object=area}
    if(light.kind!=='ambient'&&light.kind!=='hemisphere'&&light.kind!=='rectArea')object.position.fromArray(light.position)
    scene.add(object)
  }
}
function collectWorldGeometry(root:THREE.Object3D){
  root.updateMatrixWorld(true)
  const vertices:number[]=[],indices:number[]=[],min=new THREE.Vector3(Infinity,Infinity,Infinity),max=new THREE.Vector3(-Infinity,-Infinity,-Infinity)
  root.traverse(node=>{
    const mesh=node as THREE.Mesh
    if(!mesh.isMesh||!mesh.geometry||!isShown(mesh))return
    const position=mesh.geometry.getAttribute('position')
    if(!position)return
    const offset=vertices.length/3,point=new THREE.Vector3()
    for(let i=0;i<position.count;i++){
      point.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld)
      vertices.push(point.x,point.y,point.z)
      min.min(point);max.max(point)
    }
    const index=mesh.geometry.index
    if(index){for(let i=0;i+2<index.count;i+=3)indices.push(offset+index.getX(i),offset+index.getX(i+1),offset+index.getX(i+2))}
    else{for(let i=0;i+2<position.count;i+=3)indices.push(offset+i,offset+i+1,offset+i+2)}
  })
  return {vertices:new Float32Array(vertices),indices:new Uint32Array(indices),min,max}
}
function addModelCollider(root:THREE.Object3D,settings?:ColliderSettings){
  if(!root.visible||!settings?.enabled)return
  const geometry=collectWorldGeometry(root)
  if(geometry.vertices.length<9)return
  const center=geometry.min.clone().add(geometry.max).multiplyScalar(.5)
  const half=geometry.max.clone().sub(geometry.min).multiplyScalar(.5)
  let desc:RAPIER.ColliderDesc|null=null
  if(settings.kind==='trimesh'&&geometry.indices.length>=3)desc=RAPIER.ColliderDesc.trimesh(geometry.vertices,geometry.indices)
  else if(settings.kind==='convexHull')desc=RAPIER.ColliderDesc.convexHull(geometry.vertices)??RAPIER.ColliderDesc.cuboid(Math.max(half.x,.001),Math.max(half.y,.001),Math.max(half.z,.001))
  else if(settings.kind==='sphere')desc=RAPIER.ColliderDesc.ball(Math.max(half.x,half.y,half.z,.001))
  else if(settings.kind==='capsule'){const radius=Math.max(Math.min(half.x,half.z),.001);desc=RAPIER.ColliderDesc.capsule(Math.max(0,half.y-radius),radius)}
  else desc=RAPIER.ColliderDesc.cuboid(Math.max(half.x,.001),Math.max(half.y,.001),Math.max(half.z,.001))
  if(desc){desc.setTranslation(center.x,center.y,center.z);desc.setFriction(.8);physicsWorld?.createCollider(desc)}
}
let physicsWorld:RAPIER.World|null=null
let playerBody:RAPIER.RigidBody|null=null
function createPlayer(){
  const start=data.playerStart??{position:[8,6,10] as [number,number,number],target:[0,1,0] as [number,number,number]}
  const direction=new THREE.Vector3(...start.target).sub(new THREE.Vector3(...start.position)).normalize()
  controls.yaw=Math.atan2(-direction.x,-direction.z)
  controls.pitch=Math.asin(THREE.MathUtils.clamp(direction.y,-1,1))
  camera.rotation.order='YXZ'
  camera.rotation.set(controls.pitch,controls.yaw,0)
  const bodyPosition={x:start.position[0],y:start.position[1]-EYE_HEIGHT,z:start.position[2]}
  const bodyDesc=RAPIER.RigidBodyDesc.dynamic().setTranslation(bodyPosition.x,bodyPosition.y,bodyPosition.z).lockRotations().setCcdEnabled(true).setCanSleep(false)
  playerBody=physicsWorld!.createRigidBody(bodyDesc)
  const capsule=RAPIER.ColliderDesc.capsule(CAPSULE_HALF_HEIGHT,CAPSULE_RADIUS).setFriction(0).setRestitution(0).setDensity(1)
  physicsWorld!.createCollider(capsule,playerBody)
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
async function start(){
  try{
    await RAPIER.init()
    physicsWorld=new RAPIER.World({x:0,y:-9.81,z:0})
    await loadEnvironment()
    addLights()
    const loader=new GLTFLoader()
    for(const model of data.models||[]){
      const gltf=await loader.parseAsync(decodeBase64(model.data),'')
      gltf.scene.name=model.name
      gltf.scene.visible=model.visible
      applyHiddenNodes(gltf.scene)
      configureModel(gltf.scene)
      scene.add(gltf.scene)
      addModelCollider(gltf.scene,model.collider)
    }
    configureDrawMode()
    if(drawMode!=='shaded')scene.background=new THREE.Color('#24272b')
    for(const hotspot of data.hotspots||[]){
      if(!hotspotLayer)continue
      const marker=document.createElement('button');marker.className='tour-hotspot';marker.type='button';marker.textContent=hotspot.title||'Info'
      marker.addEventListener('click',()=>showHotspot(hotspot));hotspotLayer.append(marker)
      markers.push({marker,vector:new THREE.Vector3(...hotspot.position)})
    }
    const bounds=new THREE.Box3().setFromObject(scene)
    if(!bounds.isEmpty()){
      const size=bounds.getSize(new THREE.Vector3())
      const extent=Math.max(size.x,size.y,size.z,1)
      camera.near=Math.max(.01,extent/1000)
      camera.far=Math.max(1000,extent*20)
      camera.updateProjectionMatrix()
    }
    createPlayer()
    if(loading)loading.remove()
    if(!data.models?.some(model=>model.collider?.enabled)){
      const help=document.querySelector<HTMLElement>('.tour-help')
      if(help)help.textContent='WASD / touch to move · Drag to look · Enable model colliders for physical walking'
    }
  }catch(error){
    console.error(error);if(loading)loading.remove()
    if(errorPanel){errorPanel.hidden=false;errorPanel.textContent=error instanceof Error?error.message:'The tour could not be loaded.'}
  }
}
const resize=()=>{
  const width=canvas.clientWidth||window.innerWidth,height=canvas.clientHeight||window.innerHeight
  camera.aspect=width/height
  camera.updateProjectionMatrix()
  renderer.setSize(width,height,false)
}
window.addEventListener('resize',resize)
resize()
const mobilePad=document.createElement('div')
mobilePad.id='tour-mobile-pad'
mobilePad.innerHTML='<button data-dir="up" aria-label="Move forward">▲</button><div><button data-dir="left" aria-label="Move left">◀</button><button data-dir="down" aria-label="Move backward">▼</button><button data-dir="right" aria-label="Move right">▶</button></div>'
document.body.append(mobilePad)
const pressed=new Set<string>()
mobilePad.querySelectorAll<HTMLButtonElement>('button').forEach(button=>{
  const down=(event:Event)=>{event.preventDefault();pressed.add(button.dataset.dir||'')}
  const up=()=>pressed.delete(button.dataset.dir||'')
  button.addEventListener('pointerdown',down);button.addEventListener('pointerup',up);button.addEventListener('pointercancel',up);button.addEventListener('pointerleave',up)
})
const moveKeys=new Set<string>()
window.addEventListener('keydown',event=>{
  const key=event.key.toLowerCase()
  if(['w','a','s','d','arrowup','arrowleft','arrowdown','arrowright'].includes(key)){event.preventDefault();moveKeys.add(key)}
})
window.addEventListener('keyup',event=>moveKeys.delete(event.key.toLowerCase()))
window.addEventListener('blur',()=>{moveKeys.clear();pressed.clear();controls.dragging=false})
window.addEventListener('beforeunload',()=>{physicsWorld?.free()})
canvas.addEventListener('pointerdown',event=>{
  if(event.button!==0)return
  canvas.focus()
  controls.dragging=true;controls.lastX=event.clientX;controls.lastY=event.clientY
  canvas.setPointerCapture(event.pointerId)
})
canvas.addEventListener('pointermove',event=>{
  if(!controls.dragging)return
  const dx=event.clientX-controls.lastX,dy=event.clientY-controls.lastY
  controls.lastX=event.clientX;controls.lastY=event.clientY
  controls.yaw-=dx*LOOK_SENSITIVITY
  controls.pitch=THREE.MathUtils.clamp(controls.pitch-dy*LOOK_SENSITIVITY,-Math.PI/2+.03,Math.PI/2-.03)
})
const stopLook=()=>{controls.dragging=false}
canvas.addEventListener('pointerup',stopLook);canvas.addEventListener('pointercancel',stopLook)
let previous=performance.now(),accumulator=0
renderer.setAnimationLoop(()=>{
  const now=performance.now(),delta=Math.min((now-previous)/1000,.05);previous=now
  if(physicsWorld&&playerBody){
    const forward=new THREE.Vector3(-Math.sin(controls.yaw),0,-Math.cos(controls.yaw))
    const right=new THREE.Vector3(Math.cos(controls.yaw),0,-Math.sin(controls.yaw))
    const movement=new THREE.Vector3()
    if(pressed.has('up')||moveKeys.has('w')||moveKeys.has('arrowup'))movement.add(forward)
    if(pressed.has('down')||moveKeys.has('s')||moveKeys.has('arrowdown'))movement.sub(forward)
    if(pressed.has('right')||moveKeys.has('d')||moveKeys.has('arrowright'))movement.add(right)
    if(pressed.has('left')||moveKeys.has('a')||moveKeys.has('arrowleft'))movement.sub(right)
    if(movement.lengthSq()>0)movement.normalize().multiplyScalar(WALK_SPEED)
    const velocity=playerBody.linvel()
    playerBody.setLinvel({x:movement.x,y:velocity.y,z:movement.z},true)
    accumulator=Math.min(accumulator+delta,.1)
    while(accumulator>=FIXED_STEP){physicsWorld.timestep=FIXED_STEP;physicsWorld.step();accumulator-=FIXED_STEP}
    const position=playerBody.translation()
    camera.position.set(position.x,position.y+EYE_HEIGHT,position.z)
    camera.rotation.order='YXZ'
    camera.rotation.set(controls.pitch,controls.yaw,0)
  }
  for(const item of markers){
    item.vector.project(camera)
    const visible=item.vector.z>-1&&item.vector.z<1
    item.marker.style.display=visible?'block':'none'
    item.marker.style.left=((item.vector.x*.5+.5)*(canvas.clientWidth||window.innerWidth))+'px'
    item.marker.style.top=((-item.vector.y*.5+.5)*(canvas.clientHeight||window.innerHeight))+'px'
  }
  renderer.render(scene,camera)
})
void start()
