import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

const DRACO_PATH = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/'
const KTX2_PATH = 'https://cdn.jsdelivr.net/npm/three@0.182.0/examples/jsm/libs/basis/'

/**
 * GLTF BLEND means "may contain per-pixel alpha", not necessarily "is translucent".
 * Some architectural exporters mark solid walls/ceilings as BLEND despite having no
 * alpha-bearing texture, vertex colour, or material factor. Three.js then sorts them
 * as transparent and (by default) skips depth writes, which can cause surfaces to
 * disappear or render in the wrong order as the camera moves.
 *
 * Only promote a material when every mesh using it proves that it has no alpha source.
 * Real glass, alpha textures, vertex alpha, transmission and partially opaque materials
 * are deliberately left untouched.
 */
export function normalizeOpaqueBlendMaterials(root: THREE.Object3D) {
  const uses = new Map<THREE.Material, boolean>()

  root.traverse(object => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh || !mesh.material) return
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const hasVertexAlpha = (mesh.geometry.getAttribute('color')?.itemSize ?? 0) >= 4

    for (const material of materials) {
      // GLTFLoader maps glTF baseColorFactor alpha to Material.opacity. The base
      // Material type intentionally does not expose texture slots or color factors,
      // so inspect the optional properties through a narrow structural type.
      const materialWithAlphaSources = material as THREE.Material & {
        map?: THREE.Texture | null
        alphaMap?: THREE.Texture | null
        transmission?: number
        alphaHash?: boolean
      }

      const safeForThisUse =
        material.transparent &&
        material.opacity >= 1 &&
        material.alphaTest <= 0 &&
        !materialWithAlphaSources.alphaMap &&
        !materialWithAlphaSources.map &&
        !hasVertexAlpha &&
        !(materialWithAlphaSources.transmission && materialWithAlphaSources.transmission > 0) &&
        !materialWithAlphaSources.alphaHash

      uses.set(material, (uses.get(material) ?? true) && safeForThisUse)
    }
  })

  let normalized = 0
  for (const [material, safe] of uses) {
    if (!safe || !material.transparent) continue
    material.transparent = false
    material.depthWrite = true
    material.needsUpdate = true
    normalized++
  }
  return normalized
}

export function createGLTFLoader(renderer: THREE.WebGLRenderer) {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  // GLTFLoader awaits this promise for EXT_meshopt_compression; explicitly warm it
  // before parsing large compressed assets to avoid decoder startup races.
  void MeshoptDecoder.ready
  const draco = new DRACOLoader()
  draco.setDecoderPath(DRACO_PATH)
  draco.setWorkerLimit(Math.max(1, Math.min(4, navigator.hardwareConcurrency || 2)))
  loader.setDRACOLoader(draco)
  const ktx2 = new KTX2Loader()
  ktx2.setTranscoderPath(KTX2_PATH)
  ktx2.detectSupport(renderer)
  loader.setKTX2Loader(ktx2)
  return { loader, dispose: () => { draco.dispose(); ktx2.dispose() } }
}
