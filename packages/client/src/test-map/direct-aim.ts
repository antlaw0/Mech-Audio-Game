import { selectedOffset } /* pilot grid */ from './component-damage.js'
import { updateTargetLock, createTargetLockState } /* current eligibility */ from './target-lock.js'
import type { LockableTarget } /* velocity */ from './target-lock.js'
import type { Player, WeaponStats } /* combat state */ from './types.js'
import type { WorldCollisionWorld } /* visibility */ from './world-collision.js'

type Weapon = Pick<WeaponStats, 'accuracy' | 'lockOnRange' | 'horizontalLockAngle' | 'verticalLockAngle' | 'bulletSpeed'>

export function resolveDirectAim(
  player: Player, targets: LockableTarget[], world: WorldCollisionWorld,
  weapon: Weapon, pilotId: number | null, preferredId: number | null,
  tracking: number, hitscan: boolean, selected: string | null = null
) {
  // Recheck the entire active set at discharge without advancing lock progress.
  const state = createTargetLockState()
  state.currentTargetId = pilotId ?? preferredId
  const selection = updateTargetLock(state, player,
    pilotId === null ? targets : targets.filter(target => target.id === pilotId),
    world, weapon.lockOnRange, weapon.horizontalLockAngle, weapon.verticalLockAngle)
  const target: LockableTarget | null = selection.lockedTarget
  if (!target) {
    return { angle: player.angle, pitch: player.pitch, accuracy: weapon.accuracy, target: null } // end manual fallback
  } // end no eligible target

  const dx = target.x - player.x
  const dy = target.y - player.y
  const dz = target.height - (player.z ?? 0)
  const distance = Math.hypot(dx, dy, dz)
  const flight = hitscan || weapon.bulletSpeed <= 0 ? 0 : distance / weapon.bulletSpeed
  const vx = target.velocityX ?? 0
  const vy = target.velocityY ?? 0
  const leadX = dx + vx * flight
  const leadY = dy + vy * flight
  const offset = selectedOffset(target, target.radius, pilotId === target.id ? selected : null)
  const bearing = Math.atan2(leadY, leadX)
  const x = leadX - Math.sin(bearing) * offset.side
  const y = leadY + Math.cos(bearing) * offset.side
  const rangeFraction = Math.min(1, distance / Math.max(1, weapon.lockOnRange))
  const motion = Math.min(1, Math.hypot(vx, vy) / 10)
  const difficulty = 0.75 + 0.25 * rangeFraction + 0.35 * selection.centerError + 0.25 * motion
  const error = (1 - weapon.accuracy) * difficulty / Math.max(0.4, Math.min(2, tracking))
  return {
    angle: Math.atan2(y, x),
    pitch: Math.atan2(-(dz + offset.up), Math.max(0.0001, Math.hypot(x, y))),
    accuracy: Math.max(0, Math.min(1, 1 - error)),
    target
  } // end firing solution
} // end resolveDirectAim
