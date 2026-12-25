import * as THREE from 'three'
import type { Culling } from './projectIO'

type OriginalMaterialState = { side: THREE.Side; depthWrite: boolean }
const originalMaterialState = new WeakMap<THREE.Material, OriginalMaterialState>()

/**
 * Apply editor/runtime culling consistently without replacing or cloning imported materials.
 * Original authored side/depth-write values are held outside userData so they are not
 * accidentally serialized into GLTF extras or confused with the active override.
 */
export function applyCulling(root: THREE.Object3D, culling: Culling) {
  const side = culling.side === 'double' ? THREE.DoubleSide : culling.side === 'back' ? THREE.BackSide : null
  root.traverse(node => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.frustumCulled = culling.frustum
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) {
      if (!material) continue
      const legacySide = material.userData.archtourSide
      const legacyDepthWrite = material.userData.archtourDepthWrite
      let original = originalMaterialState.get(material)
      if (!original) {
        original = {
          side: typeof legacySide === 'number' ? legacySide as THREE.Side : material.side,
          depthWrite: typeof legacyDepthWrite === 'boolean' ? legacyDepthWrite : material.depthWrite,
        }
        originalMaterialState.set(material, original)
      }
      const nextSide = side ?? original.side
      // Opaque surfaces must write depth when depth writing is enabled. For genuinely
      // transparent materials, retain their authored depth-write choice to avoid sorting artefacts.
      const nextDepthWrite = culling.depthWrite ? (material.transparent ? original.depthWrite : true) : false
      const changed = material.side !== nextSide || material.depthTest !== culling.depthTest || material.depthWrite !== nextDepthWrite
      material.side = nextSide
      material.depthTest = culling.depthTest
      material.depthWrite = nextDepthWrite
      if (changed) material.needsUpdate = true
    }
  })
}
