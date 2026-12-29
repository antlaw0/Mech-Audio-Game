import test from 'node:test'
import { MAP_WIDTH, MAP_HEIGHT } from '../packages/client/src/test-map/constants.js'
import assert from 'node:assert/strict'
import { createInventoryManager } from '../packages/client/src/systems/inventory/inventoryManager.js'
import { defaultItemDatabase } from '../packages/client/src/systems/inventory/itemDatabase.js'
import { createWorldStreamingManager } from '../packages/client/src/test-map/world-streaming.js'
import { createWorldCollisionWorld } from '../packages/client/src/test-map/world-collision.js'
import { registerStaticSonarSprites, scanSonarContact } from '../packages/client/src/test-map/audio-utils.js'
import { AudioOcclusionSystem } from '../packages/client/src/test-map/audio-occlusion.js'
import type { SpriteObject } from '../packages/client/src/test-map/types.js'

test('cargo weight is reused until a stack changes, including partial drops and depletion', () => {
  let reads = 0
  const inventory = createInventoryManager({
    itemDatabase: {
      getById(id) {
        reads++
        return defaultItemDatabase.getById(id)
      }, // end lookup
      has: id => defaultItemDatabase.has(id),
      list: () => defaultItemDatabase.list(),
      listByCategory: category => defaultItemDatabase.listByCategory(category)
    } // end database
  }) // end inventory
  const id = 'ammo_resource'
  inventory.addItem(id, 100)
  assert.equal(inventory.getCargoWeight(), 8)
  assert.equal(inventory.getCargoWeight(), 8)
  assert.equal(reads, 1)
  inventory.removeItem(id, 10)
  assert.equal(inventory.getCargoWeight(), 7.2)
  inventory.dropItem(id, 40)
  assert.equal(inventory.getCargoWeight(), 4)
  inventory.removeItem(id, 50)
  assert.equal(inventory.getCargoWeight(), 0)
}) // end cargo cache

const mapData = new Uint8Array(MAP_WIDTH * MAP_HEIGHT)
const world = createWorldCollisionWorld(mapData, [])

test('stationary streaming drains pending activations, sleeps and wakes at a boundary', () => {
  const stream = createWorldStreamingManager({ mapData, sprites: [], mapWidth: 320, mapHeight: 320 })
  const settle = (x: number) => {
    for (let pass = 0; pass < 80; pass++) {
      stream.beginFrame()
      if (!stream.update(x, 160)) return
    } // end passes
    assert.fail('activation queue did not settle')
  } // end settle
  settle(160)
  assert.equal(stream.getActiveChunkKeys().length, 25)
  assert.equal(stream.getDormantChunkKeys().length, 56)
  assert.equal(stream.update(191.9, 160), false)
  assert.equal(stream.update(192, 160), true)
  settle(192)
  assert.equal(stream.getChunkStateAt(96, 160), 'dormant')
  assert.equal(stream.getChunkStateAt(256, 160), 'active')
}) // end streaming

test('static sonar agrees with all-object scans across cell edges, ranges and equal-distance ties', () => {
  const objects: SpriteObject[] = [
    { type: 'tree', x: 34.1, y: 24, radius: 0.5 },
    { type: 'rock', x: 34.1, y: 24, radius: 0.5 },
    { type: 'pillar', x: 12, y: 24, radius: 1 },
    { type: 'rock', x: 24, y: 45, radius: 2 }
  ] // end objects
  const all = objects.slice()
  registerStaticSonarSprites(objects)
  for (const x of [16.1, 23.99, 24, 31.99, 32, 15]) {
    for (const range of [2, 10, 20]) {
      for (let ray = 0; ray < 32; ray++) {
        const scan = (sprites: SpriteObject[]) => scanSonarContact(world, { x, y: 24 }, 0, ray * Math.PI / 16, sprites, [], range, 0)
        assert.deepEqual(scan(objects), scan(all))
      } // end rays
    } // end distances
  } // end positions
  assert.equal(scanSonarContact(world, { x: 23.99, y: 24 }, 0, 0, objects, [], 10, 0)?.kind, 'tree')
}) // end sonar

test('occlusion removes only absent emitters and reports counts without cloning diagnostics', () => {
  const system = new AudioOcclusionSystem()
  const listener = { x: 30, y: 30, z: 1 } // end listener
  for (const ids of [[1, 2, 3], [2, 3], [3, 4], []]) {
    const emitters = ids.map(entityId => ({ entityId, position: { x: 34, y: 30, z: 1 } }))
    system.update({ dtSeconds: 1 / 60, world, listener, emitters })
    assert.equal(system.emitterCount, ids.length)
    assert.equal(system.getAllDiagnostics().length, ids.length)
  } // end frames
}) // end occlusion
