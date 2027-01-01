import type { Player, InputState } /* movement */ from './types.js'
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

// Called after the runtime confirms starvation. Preserve the ordering of audio requests.
export function applyEmptyEnergyShutdown(player: Player, input: InputState, stopBoost: () => void, descend: () => void): void {
  input.flightTogglePending = false
  input.boostTogglePending = false
  if (player.isBoosting) {
    player.isBoosting = false
    stopBoost()
  } // boost
  if (player.isFlying && player.flightState !== 'descending' && player.flightState !== 'grounded') {
    player.flightState = 'descending'
    descend()
  } // powered flight
} // applyEmptyEnergyShutdown
