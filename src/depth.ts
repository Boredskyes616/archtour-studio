import * as THREE from 'three'

type DepthShader = { uniforms: Record<string,{value:number}> }

/** A camera-relative grayscale depth material. White is near; black is at the far plane. */
export function createNormalizedDepthMaterial() {
  const material = new THREE.MeshDepthMaterial({
    depthPacking: THREE.BasicDepthPacking,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
  })
  material.onBeforeCompile = shader => {
    shader.uniforms.archNear = { value: 0.1 }
    shader.uniforms.archFar = { value: 1000 }
    shader.uniforms.archOrthographic = { value: 0 }
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      'uniform float archNear;\nuniform float archFar;\nuniform float archOrthographic;\nvoid main() {',
    )
    const output = /gl_FragColor\s*=\s*vec4\(\s*vec3\(\s*1\.0\s*-\s*fragCoordZ\s*\)\s*,\s*opacity\s*\)\s*;/
    shader.fragmentShader = shader.fragmentShader.replace(output, `
      float archViewZ = (archNear * archFar) / ((archFar - archNear) * fragCoordZ - archFar);
      float archPerspectiveDepth = clamp((-archViewZ - archNear) / max(archFar - archNear, 0.0001), 0.0, 1.0);
      float archDepth = mix(archPerspectiveDepth, fragCoordZ, archOrthographic);
      gl_FragColor = vec4(vec3(1.0 - archDepth), opacity);
    `)
    material.userData.archtourDepthShader = shader as DepthShader
    material.userData.archtourDepthPatchApplied = shader.fragmentShader.includes('archPerspectiveDepth')
  }
  material.customProgramCacheKey = () => 'archtour-normalized-depth-v1'
  return material
}

export function updateNormalizedDepthMaterial(material: THREE.Material, camera: THREE.Camera) {
  const shader = material.userData.archtourDepthShader as DepthShader | undefined
  if (!shader) return
  const perspective = camera as THREE.PerspectiveCamera
  const near = 'near' in camera ? Number(camera.near) : 0.1
  const far = 'far' in camera ? Number(camera.far) : 1000
  shader.uniforms.archNear.value = Math.max(near, 0.0001)
  shader.uniforms.archFar.value = Math.max(far, near + 0.001)
  shader.uniforms.archOrthographic.value = perspective.isOrthographicCamera ? 1 : 0
}
