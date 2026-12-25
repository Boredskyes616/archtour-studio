import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'

type TourData = {
  title:string
  models:Array<{name:string;visible:boolean;data:string}>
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
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2))
renderer.setSize(window.innerWidth,window.innerHeight)
renderer.outputColorSpace=THREE.SRGBColorSpace
renderer.toneMapping=THREE.ACESFilmicToneMapping
const scene=new THREE.Scene()
scene.background=new THREE.Color('#24272b')
const camera=new THREE.PerspectiveCamera(48,window.innerWidth/window.innerHeight,.05,5000)
camera.position.set(8,6,10)
const controls=new OrbitControls(camera,renderer.domElement)
controls.enableDamping=true
controls.dampingFactor=.06
controls.target.set(0,1,0)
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
async function start(){
  try{
    await loadEnvironment()
    const loader=new GLTFLoader()
    for(const model of data.models||[]){const gltf=await loader.parseAsync(decodeBase64(model.data),'');gltf.scene.name=model.name;gltf.scene.visible=model.visible;scene.add(gltf.scene)}
    for(const hotspot of data.hotspots||[]){
      if(!hotspotLayer)continue
      const marker=document.createElement('button');marker.className='tour-hotspot';marker.type='button';marker.textContent=hotspot.title||'Info'
      marker.addEventListener('click',()=>showHotspot(hotspot));hotspotLayer.append(marker)
      markers.push({marker,vector:new THREE.Vector3(...hotspot.position)})
    }
    if(loading)loading.remove()
    const bounds=new THREE.Box3().setFromObject(scene)
    if(!bounds.isEmpty()){
      const center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3())
      controls.target.copy(center)
      const distance=Math.max(size.x,size.y,size.z)*1.45
      camera.position.set(center.x+distance,center.y+distance*.65,center.z+distance)
      camera.near=Math.max(.01,distance/1000);camera.far=Math.max(1000,distance*20);camera.updateProjectionMatrix()
    }
  }catch(error){
    console.error(error);if(loading)loading.remove()
    if(errorPanel){errorPanel.hidden=false;errorPanel.textContent=error instanceof Error?error.message:'The tour could not be loaded.'}
  }
}
const resize=()=>{camera.aspect=window.innerWidth/window.innerHeight;camera.updateProjectionMatrix();renderer.setSize(window.innerWidth,window.innerHeight)}
window.addEventListener('resize',resize)
renderer.setAnimationLoop(()=>{controls.update();for(const item of markers){item.vector.project(camera);const visible=item.vector.z>-1&&item.vector.z<1;item.marker.style.display=visible?'block':'none';item.marker.style.left=((item.vector.x*.5+.5)*window.innerWidth)+'px';item.marker.style.top=((-item.vector.y*.5+.5)*window.innerHeight)+'px'}renderer.render(scene,camera)})
void start()
