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

export const capsuleHalfHeight = PLAYER.height / 2 - PLAYER.radius
export const jumpSpeed = Math.sqrt(2 * PLAYER.gravity * PLAYER.jumpHeight)
