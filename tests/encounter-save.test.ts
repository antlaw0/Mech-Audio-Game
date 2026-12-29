import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyDirectHitscanDamage, captureEncounters, createCombatEcsWorld, getCombatRenderState,
  restoreEncounters, spawnEnemyAtPosition, spawnEnemyFromConfigAtPosition, streamEnemies
} from '../packages/client/src/test-map/combat-ecs.js'
import { createPopulation } from '../packages/client/src/test-map/population.js'
import { createPlayer } from '../packages/client/src/test-map/player-state.js'
import { getEnemyDefinition } from '../packages/client/src/test-map/enemies/index.js'
import type { AudioController } from '../packages/client/src/test-map/types.js'

test('JSON round trip preserves damaged pursuer, distant custom enemy and consumed slots', () => {
  const player = createPlayer()
  const world = createCombatEcsWorld()
  const population = createPopulation()
  const audio = new Proxy({} as AudioController, { get: () => () => false })
  for (let i = 0; i < 40; i++) population.update(0.25, 1320, 380, () => true)
  assert.ok(population.count > 0)
  spawnEnemyAtPosition(world, 215, 500, 'tank')
  spawnEnemyAtPosition(world, 225, 500, 'tank')
  spawnEnemyFromConfigAtPosition(world, 1350, 390, {
    ...getEnemyDefinition('helicopter'), name: 'Patrol', maxHp: 190, flightHeight: 6
  }) // end custom enemy
  const [dead, chaser] = getCombatRenderState(world).tanks
  applyDirectHitscanDamage(world, dead!.id, 9999, audio, player, true)
  applyDirectHitscanDamage(world, chaser!.id, 5, audio, player, true)
  world.pursuit.set(chaser!.id, 5.5)
  streamEnemies(world, player, 32, 4)
  const data = JSON.parse(JSON.stringify(captureEncounters(world, population)))
  const loaded = createCombatEcsWorld()
  const zones = createPopulation()
  spawnEnemyAtPosition(loaded, 270, 500)
  assert.ok(restoreEncounters(loaded, zones, data))
  streamEnemies(loaded, player, 32, 4)
  assert.equal(loaded.sleepingCount, 1)
  const local = getCombatRenderState(loaded, true).tanks
  assert.equal(local.length, 1)
  assert.equal(local[0]!.callsign, chaser!.callsign)
  assert.equal(local[0]!.health, chaser!.health - 5)
  assert.equal(loaded.pursuit.get(local[0]!.id), 5.5)
  assert.deepEqual(JSON.parse(JSON.stringify(captureEncounters(loaded, zones))), data)
  for (let i = 0; i < 40; i++) zones.update(0.25, 1320, 380, () => assert.fail('duplicate spawn'))
  spawnEnemyAtPosition(loaded, 230, 500)
  assert.notEqual(getCombatRenderState(loaded, true).tanks[1]!.callsign, chaser!.callsign)
}) // end round trip

test('invalid records leave starter world intact and a cleared world stays empty', () => {
  const world = createCombatEcsWorld()
  const zones = createPopulation()
  spawnEnemyAtPosition(world, 270, 500)
  const original = captureEncounters(world, zones)
  const bad = structuredClone(original)
  bad.enemies[0]!.x = NaN
  assert.equal(restoreEncounters(world, zones, bad), false)
  assert.equal(restoreEncounters(world, zones, { ...original, version: 99 }), false)
  assert.deepEqual(captureEncounters(world, zones), original)
  assert.ok(restoreEncounters(world, zones, { ...original, enemies: [] }))
  assert.equal(getCombatRenderState(world).tanks.length, 0)
}) // end fallback
