import assert from 'node:assert/strict'
import test from 'node:test'
import { applyFlightEligibilityLoss } from '../packages/client/src/test-map/flight-control-state.js'
import { createPlayer } from '../packages/client/src/test-map/player-state.js'
import { createUpdateState } from '../packages/client/src/test-map/update.js'

test('flight eligibility loss does not treat a jump as powered flight', () => {
  const player = createPlayer()
  const state = createUpdateState()
  player.z = 1.5
  state.jumpActive = true
  state.verticalVelocityZ = 6

  const transitioned = applyFlightEligibilityLoss(player, state)

  assert.equal(transitioned, false)
  assert.equal(player.z, 1.5)
  assert.equal(state.jumpActive, true)
  assert.equal(state.verticalVelocityZ, 6)
} // end test jump is not powered flight
)

test('flight eligibility loss preserves an elevated grounded support height', () => {
  const player = createPlayer()
  const state = createUpdateState()
  player.z = 3.2

  const transitioned = applyFlightEligibilityLoss(player, state)

  assert.equal(transitioned, false)
  assert.equal(player.z, 3.2)
  assert.equal(player.flightState, 'grounded')
} // end test elevated support is not powered flight
)

test('flight eligibility loss starts one coherent descent transition', () => {
  const player = createPlayer()
  const state = createUpdateState()
  player.z = 3.25
  player.isFlying = true
  player.flightState = 'airborne'
  state.verticalVelocityZ = 2

  const firstTransition = applyFlightEligibilityLoss(player, state)
  const secondTransition = applyFlightEligibilityLoss(player, state)

  assert.equal(firstTransition, true)
  assert.equal(secondTransition, false)
  assert.equal(player.z, 3.25)
  assert.equal(player.isFlying, false)
  assert.equal(player.flightState, 'descending')
  assert.equal(state.verticalVelocityZ, 0)
  assert.equal(state.jumpActive, false)
} // end test powered flight shutdown transition
)
