import assert from 'node:assert/strict'
import test from 'node:test'
import { MAP_WIDTH, MAP_HEIGHT } from '../packages/client/src/test-map/constants.js'
import { createSimulationClock, tickMs, frameStats, reloadPlan } from '../packages/client/src/test-map/timing.js'
import { createInputState, createPlayer } from '../packages/client/src/test-map/player-state.js'
import { createUpdateState, updateFrame, type UpdateEnvironment } from '../packages/client/src/test-map/update.js'
import { createWorldCollisionWorld } from '../packages/client/src/test-map/world-collision.js'
import { createCombatEcsWorld, spawnPlayerBullet, getCombatRenderState, stepCombatEcsWorld } from '../packages/client/src/test-map/combat-ecs.js'
import type { AudioController } from '../packages/client/src/test-map/types.js'

test('raw frame intervals include slow frames and use elapsed time for FPS', () => {
  assert.equal(frameStats([100, 100]).fps, 10)
  assert.deepEqual(frameStats([20, 80]), { fps: 20, mean: 50, p95: 80, p99: 80 })
}) // end statistics

test('suspension is bounded, discarded time is visible, and reset clears fractional time', () => {
  const clock = createSimulationClock()
  const noop = () => undefined
  assert.deepEqual(clock.advance(1000, 1, noop), { count: 15, dropped: 750 })
  clock.advance(10, 1, noop)
  clock.reset()
  assert.equal(clock.advance(10, 1, noop).count, 0)
  assert.equal(clock.advance(100, 0, noop).count, 0)
  assert.equal(clock.advance(50, 2, noop).count, 6)
}) // end clock

test('movement, turning, live projectile travel and reload deadline agree at different frame rates', () => {
  const collisionWorld = createWorldCollisionWorld(new Uint8Array(MAP_WIDTH * MAP_HEIGHT), [])
  const audio = new Proxy({} as AudioController, { get: () => () => false })
  const plan = reloadPlan({
    timeline: [
      { type: 'pause', durationMs: 100 },
      { type: 'audio', soundPath: 'reload/pistol_reload_pt1.ogg' },
      { type: 'pause', durationMs: 260 },
      { type: 'audio', soundPath: 'reload/pistol_reload_pt2.ogg' },
      { type: 'pause', durationMs: 40 }
    ],
    servoEffects: [], servoLoopSoundPath: ''
  }) // end pistol
  assert.ok(Math.abs(plan.duration - 1122.948) < 1e-6)
  function run(fps: number) {
    const player = createPlayer()
    const input = createInputState()
    input.turnRight = input.moveForward = true
    const env: UpdateEnvironment = {
      player, input, state: createUpdateState(), audio, collisionWorld, weightFactor: 1,
      canEngageFlight: false, flightAltitude: 0,
      flightConfig: { mode: 'jet', rotorCount: 0, spinUpSeconds: 0, maxHorizontalSpeed: 10, stability: 1 },
      movementProfile: {
        mobilityType: 'Treads', groundAcceleration: 10, groundDeceleration: 10,
        maxForwardSpeed: 3, maxReverseSpeed: 2, maxStrafeSpeed: 2, turnRate: 1,
        terrainPenaltyMultiplier: 1, energyUse: 0
      } // end profile
    } // end environment
    const world = createCombatEcsWorld()
    spawnPlayerBullet(world, player, 10, 12, 90)
    const clock = createSimulationClock()
    let reloadTick = 0
    let ticks = 0
    let presented = 0
    for (let i = 0; i < fps * 2; i++) {
      clock.advance(1000 / fps, 1, (now, present) => {
        ticks++
        if (present) presented++
        updateFrame(env, tickMs / 1000)
        stepCombatEcsWorld(world, collisionWorld, audio, player, tickMs / 1000)
        if (now >= plan.duration && !reloadTick) reloadTick = ticks
      }) // end tick
    } // end frames
    assert.equal(presented, Math.min(60, fps) * 2)
    assert.equal(ticks, 120)
    assert.equal(reloadTick, 68)
    assert.ok(Math.abs(player.angle - 2) < 1e-6)
    assert.ok(player.x > 200)
    const bullet = getCombatRenderState(world).bullets[0]
    assert.ok(bullet && bullet.x > 223)
    return [player.x, player.y, player.angle, bullet.x, bullet.y]
  } // end run
  const baseline = run(60)
  for (const fps of [10, 15, 20, 30, 120, 144]) assert.deepEqual(run(fps), baseline)
}) // end integration

test('rounded refresh timestamps do not turn a steady 60 Hz stream into alternating skipped draws', () => {
  const clock = createSimulationClock()
  let last = 0
  for (let frame = 1; frame <= 600; frame++) {
    const now = Math.floor(frame * tickMs * 10) / 10
    const result = clock.advance(now - last, 1, () => undefined)
    assert.equal(result.count, 1)
    last = now
  } // end callbacks
}) // end rounding regression
