import assert from 'node:assert/strict'
import test from 'node:test'
import { createPilotLockState, stepPilotLock, limitedAimStep, shortestAimError } from '../packages/client/src/test-map/pilot-lock.js'
import { resolveStoredBindings } from '../packages/client/src/test-map/controls.js'

test('pilot lock acquires on command and never silently switches', () => {
  const lock = createPilotLockState()
  assert.equal(stepPilotLock(lock, false, 9, false, false, 0.1), null)
  assert.equal(stepPilotLock(lock, true, 9, false, false, 0.1), 'acquired')
  assert.equal(stepPilotLock(lock, false, 4, true, true, 0.1), null)
  assert.equal(lock.targetId, 9)
  assert.equal(stepPilotLock(lock, true, 4, true, true, 0.1), 'released')
  assert.equal(lock.targetId, null)
  assert.equal(stepPilotLock(lock, true, null, false, false, 0.1), 'unavailable')
} // end test explicit selection
)

test('temporary obstruction retains identity; prolonged loss and destruction release', () => {
  const lock = createPilotLockState()
  stepPilotLock(lock, true, 3, false, false, 0)
  assert.equal(stepPilotLock(lock, false, 4, true, false, 0.5), null)
  assert.equal(lock.targetId, 3)
  assert.equal(stepPilotLock(lock, false, 4, true, true, 0.1), null)
  assert.equal(lock.unavailableSeconds, 0)
  assert.equal(stepPilotLock(lock, false, 4, true, false, 0.8), 'lost')
  stepPilotLock(lock, true, 7, false, false, 0)
  assert.equal(stepPilotLock(lock, false, 9, false, false, 0.01), 'lost')
} // end test retention and destruction
)

test('automatic tracking follows shortest arc, respects speed, avoids overshoot', () => {
  assert.ok(Math.abs(shortestAimError(Math.PI - 0.1, -Math.PI + 0.1) - 0.2) < 1e-9)
  assert.equal(limitedAimStep(1, 0.2), 0.2)
  assert.equal(limitedAimStep(-1, 0.2), -0.2)
  assert.equal(limitedAimStep(0.1, 0.2), 0.1)
  assert.equal(limitedAimStep(1, 0), 0)
} // end test limited orientation
)

test('legacy default controls migrate to approved spatial keypad', () => {
  const bindings = resolveStoredBindings({
    selectRightHand: 'Digit1', selectLeftHand: 'Digit2', selectShoulderLeft: 'Digit3',
    selectShoulderRight: 'Digit4', recenterPitch: 'Numpad5'
  }, true) // end legacy saved binding literal
  assert.equal(bindings.selectLeftHand, 'Numpad1')
  assert.equal(bindings.selectRightHand, 'Numpad3')
  assert.equal(bindings.selectShoulderLeft, 'Numpad7')
  assert.equal(bindings.selectShoulderRight, 'Numpad9')
  assert.equal(bindings.toggleTargetLock, 'Numpad5')
  assert.equal(bindings.recenterPitch, 'Digit5')
  assert.equal(new Set(Object.values(bindings)).size, Object.keys(bindings).length)
} // end test default migration
)

test('custom binding wins migration conflict without duplicate actions', () => {
  const bindings = resolveStoredBindings({ moveForward: 'Numpad5', selectRightHand: 'KeyP' }, true) // end custom saved bindings
  assert.equal(bindings.moveForward, 'Numpad5')
  assert.equal(bindings.selectRightHand, 'KeyP')
  assert.notEqual(bindings.toggleTargetLock, 'Numpad5')
  assert.equal(new Set(Object.values(bindings)).size, Object.keys(bindings).length)
  assert.deepEqual(resolveStoredBindings(bindings, false), bindings)
} // end test custom binding migration
)
