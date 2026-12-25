/** The one definition of the visitor: editor capsule, physics, camera and tour runtime all read this. */
export const PLAYER = {
  radius: 0.32,
  height: 1.8,
  eyeHeight: 1.52,

  walkSpeed: 4.5,
  /** How quickly horizontal velocity approaches the input / returns to rest (per second). */
  acceleration: 14,
  damping: 18,
  /** Fraction of that control available while airborne. */
  airControl: 0.3,

  gravity: 9.81,
  jumpHeight: 0.6,

  /** Gap the character controller keeps from surfaces, which prevents sinking and jitter. */
  skin: 0.02,
  stepHeight: 0.3,
  stepMinWidth: 0.15,
  snapDistance: 0.3,
  maxClimbAngle: 50,

  fieldOfView: 65,
  fixedStep: 1 / 60,
} as const

export type PlayerDimensions = { width: number; height: number }
export const DEFAULT_PLAYER_DIMENSIONS: PlayerDimensions = { width: PLAYER.radius * 2, height: PLAYER.height }
export function normalizePlayerDimensions(value?: Partial<PlayerDimensions>): PlayerDimensions {
  const width = Math.min(1.5, Math.max(.3, Number.isFinite(value?.width) ? value!.width! : DEFAULT_PLAYER_DIMENSIONS.width))
  const height = Math.min(3.5, Math.max(width + .02, Number.isFinite(value?.height) ? value!.height! : DEFAULT_PLAYER_DIMENSIONS.height))
  return { width, height }
}
export const playerRadius = (dimensions?: Partial<PlayerDimensions>) => normalizePlayerDimensions(dimensions).width / 2
export const playerHalfHeight = (dimensions?: Partial<PlayerDimensions>) => normalizePlayerDimensions(dimensions).height / 2 - playerRadius(dimensions)
export const playerEyeHeight = (dimensions?: Partial<PlayerDimensions>) => normalizePlayerDimensions(dimensions).height * (PLAYER.eyeHeight / PLAYER.height)
export const capsuleHalfHeight = PLAYER.height / 2 - PLAYER.radius
export const jumpSpeed = Math.sqrt(2 * PLAYER.gravity * PLAYER.jumpHeight)
