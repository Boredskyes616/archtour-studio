import * as THREE from 'three'
import type { Culling } from './projectIO'

/**
 * Depth and culling settings, applied identically in the editor and the tour.
 * "front" side and "depth write on" mean "as authored"; originals live in userData,
 * which survives project save/open and export.
 */
export function applyCulling(root: THREE.Object3D, culling: Culling) {
  const side = culling.side === 'double' ? THREE.DoubleSide : culling.side === 'back' ? THREE.BackSide : THREE.FrontSide
  root.traverse(node => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.frustumCulled = culling.frustum
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    materials.forEach(material => {
      material.userData.archtourSide ??= material.side
      material.userData.archtourDepthWrite ??= material.depthWrite
      material.side = culling.side === 'front' ? material.userData.archtourSide : side
      material.depthTest = culling.depthTest
      material.depthWrite = culling.depthWrite ? material.userData.archtourDepthWrite : false
      material.needsUpdate = true
    })
  })
}
