import { useEffect, useState } from 'react'
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { buildWorld, collectColliderEntries, resolveSpawn, type SpawnStatus } from './physics'
import { PLAYER, normalizePlayerDimensions, playerEyeHeight } from './player'
import type { PlayerStart } from './projectIO'
import { useEditor } from './store'

export interface EditorSpawn { status: SpawnStatus; feet: [number, number, number] }

let ready: Promise<void> | null = null

/** Where the visitor will stand, computed with the same physics code as the tour. */
export function usePlayerSpawn(playerStart: PlayerStart): EditorSpawn | null {
  const items = useEditor(s => s.items), revision = useEditor(s => s.physicsRevision)
  const [spawn, setSpawn] = useState<EditorSpawn | null>(null)
  useEffect(() => {
    let cancelled = false
    ready ??= RAPIER.init()
    void ready.then(() => {
      if (cancelled) return
      const enabled = collectColliderEntries(items)
      const { world, count } = buildWorld(enabled)
      const capsulePosition = playerStart.capsulePosition ?? playerStart.position
      const [x, y, z] = capsulePosition
      const dimensions = normalizePlayerDimensions({width:playerStart.capsuleWidth,height:playerStart.capsuleHeight})
      const result = resolveSpawn(world, count, capsulePosition, dimensions)
      world.free()
      let feet = result.feet
      if (!feet) {
        // Free-camera tour: still stand the marker on visible geometry, or on the grid.
        const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -1, 0))
        const hit = ray.intersectObjects(items.filter(i => i.visible).map(i => i.object), true)
          .find(h => { for (let n: THREE.Object3D | null = h.object; n; n = n.parent) if (!n.visible) return false; return true })
        feet = [x, hit ? hit.point.y : y > 0 ? 0 : y - playerEyeHeight(dimensions), z]
      }
      setSpawn({ status: result.status, feet })
    })
    return () => { cancelled = true }
  }, [items, revision, playerStart])
  return spawn
}
