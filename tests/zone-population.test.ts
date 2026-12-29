import assert from 'node:assert/strict'
import test from 'node:test'
import { createPopulation, type Encounter } from '../packages/client/src/test-map/population.js'
import { createCombatEcsWorld, getCombatEntityCounts, spawnEncounter, streamEnemies } from '../packages/client/src/test-map/combat-ecs.js'
import { createPlayer } from '../packages/client/src/test-map/player-state.js'
import { createTerrainSource, TEST_MAP_NAVIGATION_POIS } from '../packages/client/src/test-map/scene-layout.js'
import { createStreamedCollision, isPlayerBlocked } from '../packages/client/src/test-map/world-collision.js'

test('zone slots retry rejected placements and never duplicate across return trips', () => {
  const population = createPopulation()
  const accepted = new Set<string>()
  let attempts = 0
  for (const [x, y] of [[1320, 380], [360, 1380], [1320, 380]] as const) {
    for (let i = 0; i < 120; i++) {
      population.update(0.125, x, y, (entry: Encounter) => {
        attempts++
        const distance = Math.hypot(entry.x - x, entry.y - y)
        assert.ok(distance >= 60 && distance <= 118)
        if (i < 20) return false
        assert.ok(!accepted.has(entry.key))
        accepted.add(entry.key)
        return true
      }) // end spawn
      assert.ok(attempts <= 60)
    } // end ticks
    attempts = 0
  } // end visits
  assert.ok(accepted.size > 5)
  assert.equal(population.count, accepted.size)
}) // end population

test('frontier destinations are walkable and populate without duplicating sleeping enemies', () => {
  const world = createCombatEcsWorld()
  const player = createPlayer()
  const population = createPopulation()
  const collision = createStreamedCollision(createTerrainSource())
  const frontier = TEST_MAP_NAVIGATION_POIS.filter(site => site.x > 1000 || site.y > 1000)
  assert.ok(frontier.length >= 4)
  for (const site of [...frontier, frontier[0]!]) {
    player.x = site.x
    player.y = site.y
    assert.equal(isPlayerBlocked(collision, site.x, site.y, 0, 0.5), false)
    streamEnemies(world, player, 32, 4)
    const before = population.count
    for (let tick = 0; tick < 50; tick++) {
      population.update(0.25, site.x, site.y, entry => spawnEncounter(world, collision, player, entry))
    } // end ticks
    if (before && site === frontier[0]) assert.equal(population.count, before)
    else assert.ok(population.count > before)
    assert.equal(getCombatEntityCounts(world).enemies, population.count)
    assert.ok(population.count - world.sleepingCount <= 12)
  } // end visits
}) // end travel
