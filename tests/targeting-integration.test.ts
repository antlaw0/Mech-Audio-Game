import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlayer, createInputState } /* pilot */ from '../packages/client/src/test-map/player-state.js'
import { createWorldCollisionWorld } /* map */ from '../packages/client/src/test-map/world-collision.js'
import { MAP_WIDTH, MAP_HEIGHT } /* bounds */ from '../packages/client/src/test-map/constants.js'
import { createTargetLockState, updateTargetLock } /* eligibility */ from '../packages/client/src/test-map/target-lock.js'
import { createPilotLockState, stepPilotLock, shortestAimError } /* delegation */ from '../packages/client/src/test-map/pilot-lock.js'
import { resolveDirectAim } /* discharge */ from '../packages/client/src/test-map/direct-aim.js'
import { traceBody } /* physical impact */ from '../packages/client/src/test-map/component-damage.js'
import { targetingCue } /* audio */ from '../packages/client/src/test-map/targeting-feedback.js'
import { createUpdateState, updateFrame, type UpdateEnvironment } /* live motion */ from '../packages/client/src/test-map/update.js'
import { createCombatEcsWorld, spawnEnemyAtPosition, getCombatRenderState, clearCombatEntities, applyDirectHitscanDamage } /* combat */ from '../packages/client/src/test-map/combat-ecs.js'
import type { AudioController } /* silent observer */ from '../packages/client/src/test-map/types.js'

const audio = new Proxy({} /* silent */ as AudioController, { get: () => () => undefined } /* stub */)
const open = createWorldCollisionWorld(new Uint8Array(MAP_WIDTH * MAP_HEIGHT), [])
const gun = { accuracy: 0.87, bulletSpeed: 120, lockOnRange: 20, horizontalLockAngle: 89, verticalLockAngle: 89 } // end pistol
function pilot(turnRate = 2): UpdateEnvironment {
  return {
    player: { ...createPlayer(), x: 20.5, y: 20.5, z: 0, angle: 0, pitch: 0 }, // end centered pilot
    input: createInputState(), audio, state: createUpdateState(), weightFactor: 1,
    canEngageFlight: false, flightAltitude: 4, collisionWorld: open,
    flightConfig: { mode: 'jet', rotorCount: 0, spinUpSeconds: 0, maxHorizontalSpeed: 5, stability: 1 }, // end flight
    movementProfile: { mobilityType: 'Walker', groundAcceleration: 6, groundDeceleration: 6,
      maxForwardSpeed: 3, maxReverseSpeed: 2, maxStrafeSpeed: 2, turnRate, terrainPenaltyMultiplier: 1, energyUse: 0 } // end movement
  } // end pilot environment
} // end pilot

test('crowded field keeps guidance and fire together even when the best target is last', () => {
  const world = createCombatEcsWorld()
  const { player } = pilot()
  for (let i = 0; i < 12; i++) spawnEnemyAtPosition(world, 32.5, 21.5 + i, 'bruiser')
  spawnEnemyAtPosition(world, 25.5, 20.5, 'striker')
  const targets = getCombatRenderState(world).tanks
  const closest = targets.find(t => t.x === 25.5)!
  const state = createTargetLockState()
  for (const order of [targets, [...targets].reverse()]) {
    const view = updateTargetLock(state, player, order, open, 20, 89, 89)
    assert.equal(view.currentTargetId, closest.id)
    const shot = resolveDirectAim(player, order, open, gun, null, view.currentTargetId, 1, false)
    assert.equal(shot.target?.id, closest.id)
    // Strikers move immediately, so projectile lead can differ from the current bearing.
    assert.equal(resolveDirectAim(player, order, open, gun, null, view.currentTargetId, 1, true).angle, 0)
  } // end roster orders
  for (let i = 0; i < 4; i++) applyDirectHitscanDamage(world, closest.id, 6, audio, player)
  assert.equal(getCombatRenderState(world).tanks.find(t => t.id === closest.id)?.alive, false)
  clearCombatEntities(world)
} // end crowd
)

test('slow and quick builds track a crossing elevated target at 20, 60 and 120 FPS and release immediately', () => {
  for (const fps of [20, 60, 120]) {
    for (const speed of [0.3, 2]) {
      const env = pilot(speed)
      for (let tick = 1; tick <= fps; tick++) {
        const yaw = 0.8 * tick / fps
        env.automaticAim = { yaw, pitch: -0.22 } // end moving bearing
        const before = env.player.angle
        updateFrame(env, 1 / fps)
        assert.ok(Math.abs(shortestAimError(before, env.player.angle)) <= speed / fps + 1e-8)
      } // end tracking second
      const error = shortestAimError(env.player.angle, 0.8)
      const cue = targetingCue(error, -0.22 - env.player.pitch, true)
      assert.ok(speed < 1 ? cue.degrees > 25 : cue.degrees < 1, JSON.stringify({ fps, speed, cue } /* evidence */))
      delete env.automaticAim
      const held = env.player.angle
      updateFrame(env, 1 / fps)
      assert.equal(env.player.angle, held)
      env.input.turnLeft = true
      updateFrame(env, 1 / fps)
      assert.ok(env.player.angle < held)
    } // end builds
  } // end rates
} // end motion
)

test('covered lock rejects a visible alternate until loss, then requires explicit reacquisition', () => {
  const { player } = pilot()
  const world = createCombatEcsWorld()
  spawnEnemyAtPosition(world, 29.5, 20.5, 'bruiser')
  spawnEnemyAtPosition(world, 27.5, 28.5, 'helicopter')
  const targets = getCombatRenderState(world).tanks
  const body = targets.find(t => t.x === 29.5)!
  const flyer = targets.find(t => t.x === 27.5)!
  assert.ok(flyer.height > 0)
  const cells = new Uint8Array(MAP_WIDTH * MAP_HEIGHT)
  cells[20 * MAP_WIDTH + 24] = 1
  const wall = createWorldCollisionWorld(cells, [])
  const lock = createPilotLockState()
  const candidate = updateTargetLock(createTargetLockState(), player, targets, open, 20, 89, 89)
  assert.equal(stepPilotLock(lock, true, candidate.currentTargetId, false, false, 0), 'acquired')
  assert.equal(lock.targetId, body.id)
  const alternate = updateTargetLock(createTargetLockState(), player, targets, wall, 20, 89, 89)
  assert.equal(alternate.currentTargetId, flyer.id)
  assert.equal(stepPilotLock(lock, false, flyer.id, true, false, 0.5), null)
  assert.equal(resolveDirectAim(player, targets, wall, gun, lock.targetId, flyer.id, 1, false).target, null)
  assert.equal(stepPilotLock(lock, false, flyer.id, true, false, 0.26), 'lost')
  assert.equal(lock.targetId, null)
  assert.equal(stepPilotLock(lock, true, flyer.id, false, false, 0), 'acquired')
  assert.equal(resolveDirectAim(player, targets, wall, gun, lock.targetId, null, 1, false).target?.id, flyer.id)
  clearCombatEntities(world)
} // end cover
)

test('equal candidates keep the same identity when the roster is reordered', () => {
  const { player } = pilot()
  const world = createCombatEcsWorld()
  spawnEnemyAtPosition(world, 28.5, 18.5, 'test-dummy')
  spawnEnemyAtPosition(world, 28.5, 22.5, 'test-dummy')
  const targets = getCombatRenderState(world).tanks
  const one = updateTargetLock(createTargetLockState(), player, targets, open, 20, 89, 89)
  const two = updateTargetLock(createTargetLockState(), player, [...targets].reverse(), open, 20, 89, 89)
  assert.equal(one.currentTargetId, two.currentTargetId)
  clearCombatEntities(world)
} // end stable ties
)

test('cover grace expires at the same elapsed time at different frame rates', () => {
  for (const fps of [20, 60, 120]) {
    const lock = createPilotLockState()
    stepPilotLock(lock, true, 9, false, false, 0)
    for (let tick = 1; tick < fps * 0.75; tick++) {
      assert.equal(stepPilotLock(lock, false, 7, true, false, 1 / fps), null)
    } // end retained frames
    assert.equal(stepPilotLock(lock, false, 7, true, false, 1 / fps), 'lost', String(fps))
  } // end tick rates
} // end timed release
)

test('a bruiser can lose an arm and remain selected through retreat, strafe and a closer contact', () => {
  const env = pilot()
  const world = createCombatEcsWorld()
  spawnEnemyAtPosition(world, 29.5, 20.5, 'bruiser')
  const initial = getCombatRenderState(world).tanks
  const body = initial[0]!
  const parts = world.components.get(body.id)!
  const state = createTargetLockState()
  const lock = createPilotLockState()
  const view = updateTargetLock(state, env.player, initial, open, 20, 89, 89)
  assert.equal(stepPilotLock(lock, true, view.currentTargetId, false, false, 0), 'acquired')
  const shot = resolveDirectAim(env.player, initial, open, gun, lock.targetId, body.id, 1, true, 'LeftArm')
  const hit = traceBody(9, 0, 0, Math.cos(shot.angle), Math.sin(shot.angle), -Math.tan(shot.pitch), 20, body.radius)
  assert.ok(hit)
  for (let i = 0; i < 3; i++) applyDirectHitscanDamage(world, body.id, 6, audio, env.player, true, hit)
  assert.ok(parts.disabled.has('LeftArm'))
  assert.equal(parts.attackRate, 0.5)
  spawnEnemyAtPosition(world, 24.5, 21.5, 'striker')
  const enemies = getCombatRenderState(world).tanks
  assert.equal(enemies.find(t => t.id === body.id)?.health, 52)
  env.input.moveBack = true
  env.input.strafeRight = true
  for (let i = 0; i < 60; i++) {
    const current = updateTargetLock(state, env.player, enemies, open, 20, 89, 89, lock.targetId)
    assert.equal(current.currentTargetId, body.id)
    env.automaticAim = { yaw: Math.atan2(body.y - env.player.y, body.x - env.player.x), pitch: 0 } // end bearing
    updateFrame(env, 1 / 60)
  } // end moving engagement
  assert.ok(env.player.x < 20 && env.player.y > 21)
  assert.equal(stepPilotLock(lock, false, null, false, false, 1 / 60), 'lost')
  assert.equal(lock.targetId, null)
  clearCombatEntities(world)
} // end durable target
)

test('an obstructed favorite cannot exclude a visible runner-up or redirect pilot shots', () => {
  const env = pilot()
  const world = createCombatEcsWorld()
  spawnEnemyAtPosition(world, 26.5, 20.5, 'tank')
  spawnEnemyAtPosition(world, 32.5, 29.5, 'bruiser')
  const enemies = getCombatRenderState(world).tanks
  const cells = new Uint8Array(MAP_WIDTH * MAP_HEIGHT)
  cells[20 * MAP_WIDTH + 24] = 1
  const wall = createWorldCollisionWorld(cells, [])
  const state = createTargetLockState()
  const initial = updateTargetLock(state, env.player, enemies, open, 20, 89, 89)
  assert.equal(initial.lockedTarget?.x, 26.5)
  const blocked = updateTargetLock(state, env.player, enemies, wall, 20, 89, 89, initial.currentTargetId)
  assert.equal(blocked.lockedTarget, null)
  assert.equal(updateTargetLock(state, env.player, enemies, wall, 20, 89, 89).lockedTarget?.x, 32.5)
  clearCombatEntities(world)
} // end visibility
)
