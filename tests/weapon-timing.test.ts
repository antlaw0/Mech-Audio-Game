import test from 'node:test'
import assert from 'node:assert/strict'
import { createMinigunSpool, createPistolReloadDefinition, prepareReload } /* timing helpers */ from '../packages/client/src/test-map/weapon-timing.js'

test('minigun spins up independently of playback and restarts on release', () => {
  const spool = createMinigunSpool()
  assert.equal(spool.spinning(0), false)
  assert.equal(spool.ready(100), false)
  assert.equal(spool.spinning(1878), true)
  assert.equal(spool.spinning(1879), false)
  assert.equal(spool.ready(1878), false)
  assert.equal(spool.ready(1879), true)
  assert.equal(spool.ready(3000), true)
  spool.reset()
  assert.equal(spool.ready(3100), false)
} // end spool test
)

test('reload starts all unique loads together and retains clip identity', async () => {
  const requests: string[] = []
  const load = async (path: string) => {
    requests.push(path)
    return path
  } // end test loader
  const clip = (soundPath: string) => ({ type: 'audio', soundPath } /* clip */ as const)
  const pending = prepareReload([clip('a'), clip('b'), clip('a')], 'servo', load, load)
  assert.deepEqual(requests.sort(), ['a', 'b', 'servo'])
  const result = await pending
  assert.equal(result.clips.get('b'), 'b')
  assert.equal(result.servo, 'servo')
} // end reload test
)

test('pistol keeps both complete clips with shorter servo intervals and preserves laser timing', () => {
  const pistol = createPistolReloadDefinition(false)
  const laser = createPistolReloadDefinition(true)
  const durations = [309, 414]
  for (const sequence of [pistol, laser]) {
    const clips = sequence.timeline.filter(segment => segment.type === 'audio')
    assert.deepEqual(clips.map(clip => clip.soundPath), [
      'assets/sounds/weapons/reload/pistol_reload_pt1.ogg',
      'assets/sounds/weapons/reload/pistol_reload_pt2.ogg'
    ])
    assert.equal(sequence.servoLoopSoundPath, 'assets/sounds/servoBed.ogg')
    const pauses = sequence.timeline.filter(segment => segment.type === 'pause').map(pause => pause.durationMs)
    assert.deepEqual(pauses, sequence === pistol ? [30, 80, 20] : [100, 260, 40])
    assert.equal(sequence.servoEffects.length, 3)
    assert.equal([...durations, ...pauses].reduce((a, b) => a + b), sequence === pistol ? 853 : 1123)
  } // end each pistol variant
  assert.deepEqual(pistol.servoEffects.map(effect => [effect.startMs, effect.endMs]), [[0, 30], [339, 419], [833, 853]])
} // end pistol regression
)
