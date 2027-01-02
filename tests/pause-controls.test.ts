import assert from 'node:assert/strict'
import test from 'node:test'
import { getControlBindings, resolveStoredBindings, setControlBinding } from '../packages/client/src/test-map/controls.js'

test('menu keys cannot displace gameplay bindings or return through saved settings', () => {
  const initial = getControlBindings()
  for (const code of ['Backquote', 'KeyM', 'Escape', 'Enter', 'NumpadEnter', 'F3', 'F4', 'F5', 'F6']) {
    assert.deepEqual(setControlBinding('moveForward', code), initial)
    const restored = resolveStoredBindings({ moveForward: code, moveBack: 'KeyP' }, false)
    assert.equal(restored.moveForward, initial.moveForward)
    assert.equal(restored.moveBack, 'KeyP')
    assert.equal(Object.values(restored).includes(code), false)
  }
})

test('map binding can swap with movement and swap back without duplicate actions', () => {
  const initial = getControlBindings()
  try {
    const next = setControlBinding('toggleWorldMap', initial.moveForward)
    assert.equal(next.moveForward, initial.toggleWorldMap)
    assert.equal(next.toggleWorldMap, initial.moveForward)
    assert.deepEqual(resolveStoredBindings(next, false), next)
  } finally {
    assert.deepEqual(setControlBinding('toggleWorldMap', initial.toggleWorldMap), initial)
  }
})
