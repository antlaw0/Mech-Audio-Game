import { selectedOffset } /* pilot grid */ from './component-damage.js'
import { updateTargetLock, createTargetLockState } /* current eligibility */ from './target-lock.js'
import type { LockableTarget } /* velocity */ from './target-lock.js'
import type { Player, WeaponStats } /* combat state */ from './types.js'
import type { WorldCollisionWorld } /* visibility */ from './world-collision.js'

type Weapon = Pick<WeaponStats, 'accuracy' | 'lockOnRange' | 'horizontalLockAngle' | 'verticalLockAngle' | 'bulletSpeed'>

// Ballistic projectiles advance horizontally at speed. Pitch controls height separately.
// Solve |position + velocity * t|² + side² = speed² * t² for the earliest positive time.
function interceptTime(dx: number, dy: number, vx: number, vy: number, side: number, speed: number): number {
  if (speed <= 0) return 0
  const distanceSquared = dx * dx + dy * dy + side * side
  const radial = dx * vx + dy * vy
  const discriminant = radial * radial + distanceSquared * (speed * speed - vx * vx - vy * vy)
  if (discriminant < 0) return 0
  const denominator = Math.sqrt(discriminant) - radial
  return denominator > 0 ? distanceSquared / denominator : 0
} // end interceptTime

// Use the actual impact distance, including when another body intercepts the round.
export function directDamage(damage: number, distance: number, effectiveRange: number): number {
  if (effectiveRange <= 0) return damage
  const falloff = Math.min(1, Math.max(0, distance / effectiveRange - 0.5))
  return Math.max(1, Math.round(damage * (1 - 0.5 * falloff)))
} // end directDamage

export function resolveFiringPlatform(weaponStability: number, core: number, mobility: number, arm: number) {
  const stability = Math.max(0.25, Math.min(2, weaponStability * core * mobility))
  const precision = Math.max(0.5, Math.min(1.6, arm)) * Math.sqrt(stability)
  return { stability, precision } // end mechanical support
} // end resolveFiringPlatform

export function resolveDirectAim(
  player: Player, targets: LockableTarget[], world: WorldCollisionWorld,
  weapon: Weapon, pilotId: number | null, preferredId: number | null,
  tracking: number, hitscan: boolean, selected: string | null = null, precision = 1
) {
  // Recheck visibility at discharge with the same candidate policy as guidance.
  const state = createTargetLockState()
  state.currentTargetId = pilotId ?? preferredId
  const selection = updateTargetLock(state, player, targets,
    world, weapon.lockOnRange, weapon.horizontalLockAngle, weapon.verticalLockAngle, pilotId)
  const target: LockableTarget | null = selection.lockedTarget
  const mechanicalError = (1 - weapon.accuracy) / Math.max(0.25, precision)
  const support = Math.max(0.4, Math.min(2, tracking))
  const accuracyFor = (rangeFraction: number, motion: number, assist: number) => {
    const difficulty = 0.55 * rangeFraction ** 2 + 0.65 * motion + 0.4 * (1 - assist)
    const error = mechanicalError * (0.72 + (0.28 + difficulty) / support)
    return Math.max(0, Math.min(1, 1 - error))
  } // end continuous dispersion
  if (!target) {
    // Use the edge-of-range spread when telemetry cannot provide a firing solution.
    return { angle: player.angle, pitch: player.pitch, accuracy: accuracyFor(1, 0, 1), target: null } // end manual fallback
  } // end no eligible target

  const dx = target.x - player.x
  const dy = target.y - player.y
  const dz = target.height - (player.z ?? 0)
  const distance = Math.hypot(dx, dy, dz)
  const vx = target.velocityX ?? 0
  const vy = target.velocityY ?? 0
  const offset = selectedOffset(target, target.radius, pilotId === target.id ? selected : null)
  const flight = hitscan ? 0 : interceptTime(dx, dy, vx, vy, offset.side, weapon.bulletSpeed)
  const leadX = dx + vx * flight
  const leadY = dy + vy * flight
  const bearing = Math.atan2(leadY, leadX)
  const x = leadX - Math.sin(bearing) * offset.side
  const y = leadY + Math.cos(bearing) * offset.side
  const rangeFraction = Math.min(1, distance / Math.max(1, weapon.lockOnRange))
  // Alignment still controls dispersion in both modes. Manual tracking changes only shot direction.
  const yawDelta = Math.atan2(dy, dx) - player.angle
  const pitchDelta = Math.atan2(-dz, Math.hypot(dx, dy)) - player.pitch
  const alignment = Math.hypot(Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta)), pitchDelta)
  const degrees = alignment * 180 / Math.PI
  const assist = Math.max(0, Math.min(1, (9 - degrees / Math.sqrt(support)) / 7))
  const yaw = Math.atan2(y, x)
  const pitch = Math.atan2(-(dz + offset.up), Math.max(0.0001, Math.hypot(x, y)))
  const correction = pilotId === null ? 1 : assist
  const turn = yaw - player.angle
  const lateral = Math.abs(dx * vy - dy * vx) / Math.max(0.01, Math.hypot(dx, dy))
  const motion = Math.min(1, (lateral + 0.25 * Math.hypot(vx, vy)) / 4)
  // Electronics reduce tracking error but cannot eliminate mechanical dispersion.
  return {
    angle: correction === 1 ? yaw : player.angle + correction * Math.atan2(Math.sin(turn), Math.cos(turn)),
    pitch: correction === 1 ? pitch : player.pitch + correction * (pitch - player.pitch),
    accuracy: accuracyFor(rangeFraction, motion, assist),
    target
  } // end firing solution
} // end resolveDirectAim
