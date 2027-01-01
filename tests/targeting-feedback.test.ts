import test from 'node:test'
import assert from 'node:assert/strict'
import { advancePulse, targetingCue, weaponReadiness } /* guidance */ from '../packages/client/src/test-map/targeting-feedback.js'

test('aim tone wraps yaw, pans toward the enemy and rises for elevated targets', () => {
  const center = targetingCue(0, 0, true)
  const above = targetingCue(0.1, -0.12, true)
  const below = targetingCue(2 * Math.PI - 0.1, 0.12, true)
  assert.ok(above.pan > 0 && below.pan < 0)
  assert.ok(above.frequency > center.frequency && center.frequency > below.frequency)
  assert.ok(Math.abs(above.interval - below.interval) < 1e-9)
  assert.ok(center.interval < above.interval && above.interval < targetingCue(1, 0, true).interval)
} // end signed cues
)

test('all discharge blockers suppress readiness without silencing direction', () => {
  const clear = { busy: false, reloading: false, cooling: false, overheated: false, online: true,
    empty: false, energyLow: false, guiding: false, spinning: false } // end ready weapon
  assert.equal(weaponReadiness(clear), 'Ready')
  for (const key of Object.keys(clear) as (keyof typeof clear)[]) {
    const status = weaponReadiness({ ...clear, [key]: !clear[key] } /* one blocker */)
    assert.notEqual(status, 'Ready', key)
    const cue = targetingCue(-0.1, 0, status === 'Ready')
    assert.ok(cue.pan < 0)
    assert.equal(advancePulse(0.17, 1, cue, false).play, false)
  } // end constraints
} // end blocker test
)

test('warnings, target loss and weapon changes clear pending pulses and stalls cannot cause bursts', () => {
  const cue = targetingCue(0, 0, true)
  assert.equal(advancePulse(0.15, 0.04, cue, false).play, true)
  for (const result of [advancePulse(0.15, 1, null, false), advancePulse(0.15, 1, cue, true),
    advancePulse(0.15, 1, targetingCue(0, 0, false), false)]) {
    assert.deepEqual(result, { elapsed: 0, play: false } /* cleared */)
  } // end resets
  const stalled = advancePulse(0.1, 8, cue, false)
  assert.equal(stalled.play, true)
  assert.equal(advancePulse(stalled.elapsed, 0.01, cue, false).play, false)
} // end cadence test
)
