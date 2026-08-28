import assert from 'node:assert/strict'
import test from 'node:test'
import { consumeUpdateFrameInput } from '../packages/client/src/test-map/frame-input.js'
import { createInputState } from '../packages/client/src/test-map/player-state.js'

test('update frame input consumes one-shot movement requests on the source input', () => {
  const input = createInputState()
  input.jumpPending = true
  input.flightTogglePending = true
  input.boostTogglePending = true
  input.moveForward = true

  const frameInput = consumeUpdateFrameInput(input)

  assert.equal(frameInput.jumpPending, true)
  assert.equal(frameInput.flightTogglePending, true)
  assert.equal(frameInput.boostTogglePending, true)
  assert.equal(frameInput.moveForward, true)
  assert.equal(input.jumpPending, false)
  assert.equal(input.flightTogglePending, false)
  assert.equal(input.boostTogglePending, false)
  assert.equal(input.moveForward, true)
} // end test update frame one-shot consumption
)
