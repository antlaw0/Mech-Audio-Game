import type { Player } from './types.js'
import type { UpdateState } from './update.js'

export function applyFlightEligibilityLoss(player: Player, state: UpdateState): boolean {
  const poweredFlightActive = player.isFlying === true
    || player.flightState === 'ascending'
    || player.flightState === 'airborne'
  if (!poweredFlightActive) {
    return false
  } // end if no powered flight transition is needed

  player.isFlying = false
  player.flightState = 'descending'
  state.verticalVelocityZ = Math.min(0, state.verticalVelocityZ)
  state.jumpActive = false
  state.jumpReachedApex = false
  state.jumpApexHangRemainingSeconds = 0
  return true
} // end function applyFlightEligibilityLoss
