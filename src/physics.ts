/** Visitor physics, shared by the editor (spawn placement, debug shapes) and the tour runtime. */
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { PLAYER, playerHalfHeight, playerRadius, normalizePlayerDimensions, jumpSpeed, type PlayerDimensions } from './player'
import type { ColliderKind, SceneItem } from './types'

type V3 = [number, number, number]
export type ColliderShape =
  | { type: 'box'; center: V3; quaternion: [number,number,number,number]; half: V3 }
  | { type: 'sphere'; center: V3; radius: number }
  | { type: 'capsule'; center: V3; quaternion: [number,number,number,number]; halfHeight: number; radius: number }
  | { type: 'convexHull'; vertices: Float32Array }
  | { type: 'trimesh'; vertices: Float32Array; indices: Uint32Array }
export interface ColliderEntry { root: THREE.Object3D; kind: ColliderKind; itemId?: string }

/** Collect explicitly enabled collider nodes. A collider on an ancestor owns its subtree,
 * preventing accidental duplicate collision surfaces when both parent and child are enabled. */
export function collectColliderEntries(items: SceneItem[]): ColliderEntry[] {
  const entries: ColliderEntry[] = []
  for (const item of items) {
    if (!item.visible || !item.object.visible) continue
    const visit = (node: THREE.Object3D, ancestorEnabled: boolean) => {
      if (!node.visible) return
      const saved = node.userData.archtourCollider as { enabled?: boolean; kind?: ColliderKind } | undefined
      const legacy = node === item.object ? item.collider : undefined
      const setting = saved ?? legacy
      const enabled = !!setting?.enabled && !!setting.kind
      if (enabled && !ancestorEnabled) entries.push({ root: node, kind: setting!.kind!, itemId: item.id })
      for (const child of node.children) visit(child, ancestorEnabled || enabled)
    }
    visit(item.object, false)
    // Older projects may have a root collider without the new node metadata.
    if (!item.object.userData.archtourCollider && item.collider?.enabled && !entries.some(entry => entry.root === item.object)) {
      entries.push({ root: item.object, kind: item.collider.kind, itemId: item.id })
    }
  }
  return entries
}

/**
 * World-space collision shape for one explicitly enabled model. Hidden nodes are skipped.
 * Returns null when nothing visible is left to collide with.
 */
export function colliderShape(root: THREE.Object3D, kind: ColliderKind): ColliderShape | null {
  root.updateWorldMatrix(true, true)
  const inverse = root.matrixWorld.clone().invert()
  const bounds = new THREE.Box3(), part = new THREE.Box3(), local = new THREE.Matrix4(), point = new THREE.Vector3()
  const vertices: number[] = [], indices: number[] = []
  const wantsVertices = kind === 'convexHull' || kind === 'trimesh'
  root.traverseVisible(node => {
    const mesh = node as THREE.Mesh
    const position = mesh.isMesh ? mesh.geometry?.getAttribute('position') : undefined
    if (!position) return
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    bounds.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(local.multiplyMatrices(inverse, mesh.matrixWorld)))
    if (!wantsVertices) return
    const vertexMap = new Int32Array(position.count)
    vertexMap.fill(-1)
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) continue
      vertexMap[i] = vertices.length / 3
      vertices.push(point.x, point.y, point.z)
    }
    const index = mesh.geometry.index
    const count = index ? index.count : position.count
    for (let i = 0; i + 2 < count; i += 3) {
      const a = vertexMap[index ? index.getX(i) : i]
      const b = vertexMap[index ? index.getX(i + 1) : i + 1]
      const c = vertexMap[index ? index.getX(i + 2) : i + 2]
      if (a < 0 || b < 0 || c < 0 || a === b || b === c || a === c) continue
      const ax = vertices[a * 3], ay = vertices[a * 3 + 1], az = vertices[a * 3 + 2]
      const abx = vertices[b * 3] - ax, aby = vertices[b * 3 + 1] - ay, abz = vertices[b * 3 + 2] - az
      const acx = vertices[c * 3] - ax, acy = vertices[c * 3 + 1] - ay, acz = vertices[c * 3 + 2] - az
      const cx = aby * acz - abz * acy, cy = abz * acx - abx * acz, cz = abx * acy - aby * acx
      if (cx * cx + cy * cy + cz * cz < 1e-16) continue
      indices.push(a, b, c)
    }
  })
  if (bounds.isEmpty()) return null
  if (kind === 'trimesh') return indices.length ? { type: 'trimesh', vertices: new Float32Array(vertices), indices: new Uint32Array(indices) } : null
  if (kind === 'convexHull' && vertices.length >= 12) return { type: 'convexHull', vertices: new Float32Array(vertices) }

  const position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3()
  root.matrixWorld.decompose(position, rotation, scale)
  const size = bounds.getSize(new THREE.Vector3())
  const half: V3 = [0, 1, 2].map(i => Math.max(Math.abs(size.getComponent(i) * scale.getComponent(i)) / 2, .001)) as V3
  const center = bounds.getCenter(new THREE.Vector3()).applyMatrix4(root.matrixWorld).toArray() as V3
  const quaternion = rotation.toArray() as [number,number,number,number]
  if (kind === 'sphere') return { type: 'sphere', center, radius: Math.max(...half) }
  if (kind === 'capsule') {
    const radius = Math.min(half[0], half[2])
    return { type: 'capsule', center, quaternion, radius, halfHeight: Math.max(0, half[1] - radius) }
  }
  return { type: 'box', center, quaternion, half }
}

function describe(shape: ColliderShape): RAPIER.ColliderDesc | null {
  const { ColliderDesc } = RAPIER
  if (shape.type === 'trimesh') return ColliderDesc.trimesh(shape.vertices, shape.indices)
  if (shape.type === 'convexHull') return ColliderDesc.convexHull(shape.vertices)
  const desc = shape.type === 'box' ? ColliderDesc.cuboid(...shape.half)
    : shape.type === 'sphere' ? ColliderDesc.ball(shape.radius)
    : ColliderDesc.capsule(shape.halfHeight, shape.radius)
  desc.setTranslation(...shape.center)
  if (shape.type !== 'sphere') desc.setRotation({ x: shape.quaternion[0], y: shape.quaternion[1], z: shape.quaternion[2], w: shape.quaternion[3] })
  return desc
}

/** Exactly one fixed collider per entry. Call `RAPIER.init()` first. */
export function buildWorld(entries: ColliderEntry[]) {
  const world = new RAPIER.World({ x: 0, y: -PLAYER.gravity, z: 0 })
  world.timestep = PLAYER.fixedStep
  let count = 0
  const errors: string[] = []
  for (const { root, kind, itemId } of entries) {
    try {
      const shape = colliderShape(root, kind)
      const desc = shape && describe(shape)
      if (desc) { world.createCollider(desc); count++ }
      else errors.push(`Collider "${root.name || itemId || 'unnamed'}" has no valid collision geometry.`)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      errors.push(`Collider "${root.name || itemId || 'unnamed'}": ${detail}`)
    }
  }
  if (errors.length) console.warn('[ArchTour physics] Some colliders could not be built:', errors)
  world.step() // make the colliders visible to scene queries
  return { world, count, errors }
}

export type SpawnStatus = 'walk' | 'no-colliders' | 'no-floor' | 'blocked'
export const SPAWN_MESSAGES: Record<SpawnStatus, string> = {
  walk: 'Visitors walk from here with gravity and collision.',
  'no-colliders': 'No collider is enabled, so the tour uses the free camera. Enable a collider on a floor mesh to walk.',
  'no-floor': 'No collider floor below this point, so the tour uses the free camera.',
  blocked: 'This point is inside a collider, so the tour uses the free camera. Use Triangle mesh for interiors.',
}

/** `position` is the configured Player Start. The visitor stands on the first collider below it. */
export function resolveSpawn(world: RAPIER.World, count: number, position: V3, dimensions?: Partial<PlayerDimensions>): { status: SpawnStatus; feet: V3 | null } {
  if (!count) return { status: 'no-colliders', feet: null }
  const hit = world.castRay(new RAPIER.Ray({ x: position[0], y: position[1], z: position[2] }, { x: 0, y: -1, z: 0 }), 1000, true)
  if (!hit) return { status: 'no-floor', feet: null }
  if (hit.timeOfImpact < 1e-4) return { status: 'blocked', feet: null }
  const feet: V3 = [position[0], position[1] - hit.timeOfImpact + PLAYER.skin, position[2]]
  // Probe slightly raised, so ramps and thresholds underfoot do not count as blocking.
  const overlap = world.intersectionWithShape(
    { x: feet[0], y: feet[1] + PLAYER.height / 2 + .15, z: feet[2] }, { x: 0, y: 0, z: 0, w: 1 },
    new RAPIER.Capsule(playerHalfHeight(dimensions), playerRadius(dimensions) * .9))
  return overlap ? { status: 'blocked', feet: null } : { status: 'walk', feet }
}

export interface PlayerInput { x: number; z: number; jump: boolean }

/**
 * A Rapier capsule body driven by a character controller. The body is kinematic, so it cannot
 * rotate or be bounced by the solver; gravity and jumping are integrated here.
 */
export function createPlayer(world: RAPIER.World, spawnFeet: V3, dimensions?: Partial<PlayerDimensions>) {
  const normalized = normalizePlayerDimensions(dimensions)
  const radius = playerRadius(normalized)
  const halfHeight = playerHalfHeight(normalized)
  const centerOffset = normalized.height / 2
  const spawn = { x: spawnFeet[0], y: spawnFeet[1] + centerOffset, z: spawnFeet[2] }
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y, spawn.z).lockRotations())
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(halfHeight, radius), body)
  const controller = world.createCharacterController(PLAYER.skin)
  controller.setUp({ x: 0, y: 1, z: 0 })
  controller.enableAutostep(PLAYER.stepHeight, PLAYER.stepMinWidth, false)
  controller.setMaxSlopeClimbAngle(PLAYER.maxClimbAngle * Math.PI / 180)
  controller.setMinSlopeSlideAngle(PLAYER.maxClimbAngle * Math.PI / 180)
  world.step()
  const velocity = { x: 0, y: 0, z: 0 }
  let grounded = false

  return {
    get grounded() { return grounded },
    feet(): V3 { const p = body.translation(); return [p.x, p.y - centerOffset, p.z] },
    respawn() { body.setTranslation(spawn, true); body.setNextKinematicTranslation(spawn); velocity.x = velocity.y = velocity.z = 0; grounded = false },
    /** Advance one fixed step. `input.x/z` is the desired world-space direction. */
    step(input: PlayerInput) {
      const dt = PLAYER.fixedStep
      const length = Math.hypot(input.x, input.z)
      const speed = length ? PLAYER.walkSpeed / Math.max(1, length) : 0
      const blend = 1 - Math.exp(-(length ? PLAYER.acceleration : PLAYER.damping) * (grounded ? 1 : PLAYER.airControl) * dt)
      velocity.x += (input.x * speed - velocity.x) * blend
      velocity.z += (input.z * speed - velocity.z) * blend
      const jumping = input.jump && grounded
      velocity.y = jumping ? jumpSpeed : velocity.y - PLAYER.gravity * dt
      if (velocity.y > 0) controller.disableSnapToGround()
      else controller.enableSnapToGround(PLAYER.snapDistance)
      controller.computeColliderMovement(collider, { x: velocity.x * dt, y: velocity.y * dt, z: velocity.z * dt })
      const move = controller.computedMovement()
      grounded = !jumping && controller.computedGrounded()
      if (grounded && velocity.y < 0) velocity.y = 0
      if (velocity.y > 0 && move.y < velocity.y * dt * .5) velocity.y = 0 // hit a ceiling
      const p = body.translation()
      body.setNextKinematicTranslation({ x: p.x + move.x, y: p.y + move.y, z: p.z + move.z })
      world.step()
    },
  }
}
