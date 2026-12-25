import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { PLAYER, normalizePlayerDimensions, playerEyeHeight, playerHalfHeight, playerRadius, type PlayerDimensions } from '../player'
import { useEditor } from '../store'

const ACCENT = '#ff6a3d'

/** Profile arcs and rings, so the shape reads as a capsule from any angle. Origin is at the feet. */
function outlinePoints(dimensions: PlayerDimensions) {
  const height = dimensions.height, r = dimensions.width / 2, eyeHeight = playerEyeHeight(dimensions)
  const points: THREE.Vector3[] = []
  const segment = (a: THREE.Vector3, b: THREE.Vector3) => points.push(a, b)
  const ring = (y: number, radius: number) => {
    for (let i = 0; i < 40; i++) {
      const at = (n: number) => new THREE.Vector3(Math.cos(n / 40 * Math.PI * 2) * radius, y, Math.sin(n / 40 * Math.PI * 2) * radius)
      segment(at(i), at(i + 1))
    }
  }
  ring(r, r); ring(height - r, r); ring(eyeHeight, r)
  for (const [x, z] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    segment(new THREE.Vector3(x * r, r, z * r), new THREE.Vector3(x * r, height - r, z * r))
    for (let i = 0; i < 10; i++) {
      for (const [centerY, up] of [[height - r, 1], [r, -1]]) {
        const at = (n: number) => { const a = n / 10 * Math.PI / 2; return new THREE.Vector3(x * r * Math.cos(a), centerY + up * r * Math.sin(a), z * r * Math.cos(a)) }
        segment(at(i), at(i + 1))
      }
    }
  }
  return points
}

/** Editor-only. It is not part of any imported model, so it never reaches project files or tours. */
export default function PlayerCapsule({ feet, onObjectReady, visible = true, preservePosition = false, dimensions: rawDimensions, children }: { feet: [number, number, number]; onObjectReady?: (object: THREE.Group | null) => void; visible?: boolean; preservePosition?: boolean; dimensions?: Partial<PlayerDimensions>; children?: ReactNode }) {
  const selected = useEditor(s => s.selection?.type === 'spawn')
  const dimensions = normalizePlayerDimensions(rawDimensions)
  const radius = playerRadius(dimensions), halfHeight = playerHalfHeight(dimensions)
  const groupRef = useRef<THREE.Group | null>(null)
  const initialized = useRef(false)
  const setGroupRef = useCallback((group: THREE.Group | null) => {
    groupRef.current = group
    onObjectReady?.(group)
  }, [onObjectReady])
  useLayoutEffect(() => {
    const group = groupRef.current
    if (!group || (preservePosition && initialized.current)) return
    group.position.fromArray(feet)
    initialized.current = true
  }, [feet, preservePosition])
  const { body, outline, lines } = useMemo(() => {
    const body = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, depthWrite: false, toneMapped: false })
    const lines = new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, depthTest: false, toneMapped: false })
    // Keep this appearance in the wireframe, depth and normals modes.
    body.allowOverride = false
    lines.allowOverride = false
    return { body, lines, outline: new THREE.BufferGeometry().setFromPoints(outlinePoints(dimensions)) }
  }, [dimensions.width, dimensions.height])
  useEffect(() => () => { body.dispose(); lines.dispose(); outline.dispose() }, [body, lines, outline])
  body.opacity = selected ? .32 : .18
  lines.opacity = selected ? .9 : .45
  return <group ref={setGroupRef}>
    {children}
    <mesh visible={visible} position={[0, dimensions.height / 2, 0]} material={body} renderOrder={10}
      onClick={(e: ThreeEvent<MouseEvent>) => { if (e.delta < 4) { e.stopPropagation(); useEditor.getState().select({ type: 'spawn' }) } }}>
      <capsuleGeometry args={[radius, halfHeight * 2, 8, 32]}/>
    </mesh>
    <lineSegments visible={visible} geometry={outline} material={lines} renderOrder={11} raycast={() => null}/>
  </group>
}
