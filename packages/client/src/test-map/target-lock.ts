import { PLAYER_HEIGHT } /* shared eye height */ from './constants.js'
import { hasWorldLineOfSight3D, type WorldCollisionWorld } /* obstruction */ from './world-collision.js'
import { shortestAimError } /* wrap signed bearings */ from './pilot-lock.js'
import type { Player, TargetLockState, TargetableEnemyRender } /* live state */ from './types.js'

const TARGET_LOCK_HYSTERESIS_THRESHOLD = 0.08

export type LockableTarget = TargetableEnemyRender & {
  velocityX?: number
  velocityY?: number
} // end LockableTarget

export function createTargetLockState(): TargetLockState {
  return { currentTargetId: null, targetScore: 0, selectedSubsystem: null } // end candidate state
} // end createTargetLockState

export interface TargetLockUpdate {
  switchedTarget: boolean
  lockedTarget: LockableTarget | null
  currentTargetId: number | null
} // end TargetLockUpdate

function windowRadians(degrees: number): number {
  return Math.max(0, Math.min(89, degrees)) * Math.PI / 180
} // end windowRadians

/** Select a visible candidate. Only stepPilotLock owns pilot identity and retention. */
export function updateTargetLock(
  state: TargetLockState,
  player: Player,
  targets: readonly LockableTarget[],
  collisionWorld: WorldCollisionWorld,
  lockOnRange: number,
  horizontalLockAngleDegrees = 30,
  verticalLockAngleDegrees = 40,
  pilotId: number | null = null
): TargetLockUpdate {
  const previous = state.currentTargetId
  const horizontal = windowRadians(horizontalLockAngleDegrees)
  const vertical = windowRadians(verticalLockAngleDegrees)
  const eye = { x: player.x, y: player.y, z: (player.z ?? 0) + PLAYER_HEIGHT } // end origin
  let best: LockableTarget | null = null
  let bestRank = -Infinity
  let bestScore = 0

  for (const target of targets) {
    if (!target.alive || (pilotId !== null && target.id !== pilotId)) continue
    const dx = target.x - eye.x
    const dy = target.y - eye.y
    const distance = Math.hypot(dx, dy)
    if (distance > lockOnRange) continue
    const yawError = Math.abs(shortestAimError(player.angle, Math.atan2(dy, dx)))
    if (yawError > horizontal) continue
    const z = target.height + PLAYER_HEIGHT
    const pitchError = Math.abs(Math.atan2(eye.z - z, Math.max(distance, 0.0001)) - player.pitch)
    if (pitchError > vertical) continue

    const yawFit = horizontal > 0 ? 1 - yawError / horizontal : 0
    const pitchFit = vertical > 0 ? 1 - pitchError / vertical : 0
    const proximity = 1 - distance / Math.max(1, lockOnRange)
    const size = Math.max(0, Math.min(1, target.radius / 1.5))
    const score = (yawFit + pitchFit) * 0.25 + proximity * 0.3 + size * 0.2
    const rank = score + (target.id === previous ? TARGET_LOCK_HYSTERESIS_THRESHOLD : 0)

    // Skip expensive visibility traces for enemies that cannot beat the visible leader.
    if (rank < bestRank) continue
    if (rank === bestRank && best && (best.id === previous || (target.id !== previous && target.id > best.id))) continue
    if (!hasWorldLineOfSight3D(collisionWorld, eye, { x: target.x, y: target.y, z } /* center */)) continue
    best = target
    bestRank = rank
    bestScore = score
  } // end eligible enemies

  const currentTargetId = best?.id ?? null
  state.currentTargetId = currentTargetId
  state.targetScore = bestScore
  const switchedTarget = previous !== null && currentTargetId !== null && previous !== currentTargetId
  return { switchedTarget, lockedTarget: best, currentTargetId } // end candidate result
} // end updateTargetLock
