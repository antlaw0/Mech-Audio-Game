import assert from 'node:assert/strict'
import test from 'node:test'
import { MAP_WIDTH, MAP_HEIGHT } from '../packages/client/src/test-map/constants.js'
import { createPlayer } from '../packages/client/src/test-map/player-state.js'
import { createWorldCollisionWorld } from '../packages/client/src/test-map/world-collision.js'
import {
  createCombatEcsWorld, spawnEnemyAtPosition, getCombatRenderState, stepCombatEcsWorld,
  applyDirectHitscanDamage, streamEnemies, clearCombatEntities, getCombatEntityCounts
} from '../packages/client/src/test-map/combat-ecs.js'
import type { AudioController } from '../packages/client/src/test-map/types.js'

const collision = createWorldCollisionWorld(new Uint8Array(MAP_WIDTH * MAP_HEIGHT), [])
const audio = new Proxy({} as AudioController, { get: () => () => false })

for (const type of ['bruiser', 'tank'] as const) {
  test(type + ' pursues beyond active terrain and resumes after dormancy', () => {
    const world = createCombatEcsWorld()
    const player = createPlayer()
    player.x = 235
    player.y = 500
    spawnEnemyAtPosition(world, 220, 500, type)
    const tick = () => {
      streamEnemies(world, player, 32, 4)
      stepCombatEcsWorld(world, collision, audio, player, 1 / 60, undefined, {
        shouldSimulateTank: x => Math.abs(Math.floor(x / 32) - Math.floor(player.x / 32)) <= 2
      }) // end options
    } // end tick
    const local = () => getCombatRenderState(world, true).tanks
    tick()
    const enemy = local()[0]!
    assert.ok(world.pursuit.has(enemy.id))
    applyDirectHitscanDamage(world, enemy.id, 5, audio, player, true)
    player.x = 320
    for (let i = 0; i < 300; i++) tick()
    const before = local()[0]!
    assert.ok(before.x > 224)
    assert.equal(before.health, enemy.health - 5)
    player.x = 800
    for (let i = 0; i < 120; i++) tick()
    assert.equal(local().length, 0)
    assert.equal(world.pursuit.size, 0)
    assert.equal(getCombatEntityCounts(world).enemies, 1)
    player.x = 235
    streamEnemies(world, player, 32, 4)
    assert.deepEqual(local()[0], before)
    tick()
    assert.ok(world.pursuit.has(enemy.id))
    applyDirectHitscanDamage(world, enemy.id, 9999, audio, player, true)
    player.x = 800
    for (let i = 0; i < 60; i++) tick()
    player.x = 235
    tick()
    assert.equal(local().length, 0)
  }) // end test
} // end enemy types

test('large distant population stays outside local queries and clears without ghosts', () => {
  const world = createCombatEcsWorld()
  const player = createPlayer()
  player.x = 200
  player.y = 500
  for (let i = 0; i < 1000; i++) spawnEnemyAtPosition(world, 800 + i % 30, 500)
  streamEnemies(world, player, 32, 4)
  assert.equal(world.sleepingCount, 1000)
  assert.equal(getCombatRenderState(world, true).tanks.length, 0)
  assert.equal(getCombatEntityCounts(world).enemies, 1000)
  assert.equal(clearCombatEntities(world), 1000)
  player.x = 800
  streamEnemies(world, player, 32, 4)
  assert.equal(getCombatEntityCounts(world).enemies, 0)
  assert.equal(world.sleeping.size, 0)
}) // end test


test('stationary enemies never chase and outrunning pursuit leaves the enemy idle', () => {
  const world = createCombatEcsWorld()
  const player = createPlayer()
  player.x = 235
  player.y = 500
  spawnEnemyAtPosition(world, 220, 500, 'bruiser')
  spawnEnemyAtPosition(world, 225, 500, 'test-dummy')
  const tick = () => {
    streamEnemies(world, player, 32, 4)
    stepCombatEcsWorld(world, collision, audio, player, 1 / 60, undefined, {
      shouldSimulateTank: x => Math.abs(Math.floor(x / 32) - Math.floor(player.x / 32)) <= 2
    }) // end options
  } // end tick
  tick()
  assert.equal(world.pursuit.size, 1)
  player.x = 345
  tick()
  assert.equal(world.sleepingCount, 0)
  assert.equal(world.pursuit.size, 0)
  const snapshot = getCombatRenderState(world, true).tanks
  for (let i = 0; i < 120; i++) tick()
  assert.deepEqual(getCombatRenderState(world, true).tanks, snapshot)
  clearCombatEntities(world)
}) // end escape test
