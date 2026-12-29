import test from 'node:test'
import assert from 'node:assert/strict'
import { MAP_WIDTH, MAP_HEIGHT } from '../packages/client/src/test-map/constants.js'
import { createSceneMapData, createSceneSprites, createTerrainSource, TERRAIN_SIZE } from '../packages/client/src/test-map/scene-layout.js'
import { createTerrainCache, type TerrainWorker } from '../packages/client/src/test-map/terrain-cache.js'
import { createWorldStreamingManager } from '../packages/client/src/test-map/world-streaming.js'
import { createStreamedCollision, installCollisionChunk, removeCollisionChunk, isPlayerBlocked, traceWorldHit3D, getTopSurfaceHeight } from '../packages/client/src/test-map/world-collision.js'

test('independent chunks exactly reconstruct every original wall, boundary and scenery position', () => {
  const read = createTerrainSource()
  const rebuilt = new Uint8Array(MAP_WIDTH * MAP_HEIGHT)
  const sprites: string[] = []
  for (let x = Math.ceil(MAP_WIDTH / TERRAIN_SIZE) - 1; x >= 0; x--) {
    for (let y = Math.ceil(MAP_HEIGHT / TERRAIN_SIZE) - 1; y >= 0; y--) {
      const key = x + ',' + y
      const data = read(key)
      for (const block of data.blocks) {
        for (let j = block.y; j < block.y + block.depth; j++) {
          for (let i = block.x; i < block.x + block.width; i++) {
            const index = j * MAP_WIDTH + i
            assert.equal(rebuilt[index], 0)
            assert.equal(block.boundary, i === 0 || j === 0 || i === MAP_WIDTH - 1 || j === MAP_HEIGHT - 1)
            rebuilt[index] = 1
          } // end columns
        } // end rows
      } // end walls
      for (const sprite of data.sprites) {
        assert.equal(Math.floor(sprite.x / TERRAIN_SIZE), x)
        assert.equal(Math.floor(sprite.y / TERRAIN_SIZE), y)
        sprites.push(JSON.stringify(sprite))
      } // end scenery
    } // end chunk rows
  } // end chunk columns
  assert.deepEqual(rebuilt, createSceneMapData())
  assert.deepEqual(sprites.sort(), createSceneSprites().map(sprite => JSON.stringify(sprite)).sort())
}) // end authored parity

test('cold, installed and evicted collision agree for teleports, rays, roofs and round objects', () => {
  const terrain = createTerrainCache()
  const world = createStreamedCollision(terrain.read)
  for (const [key, x, y, type, height] of [
    ['4,4', 136.5, 145, 'wall', 3.2],
    ['17,5', 566, 178, 'pillar', 3.1]
  ] as const) {
    const check = () => {
      assert.equal(isPlayerBlocked(world, x, y, 0, 0.25), true)
      assert.equal(isPlayerBlocked(world, x, y, 4, 0.25), false)
      assert.ok(Math.abs(getTopSurfaceHeight(world, x, y, 0.1) - height) < 0.0001)
      const hit = traceWorldHit3D(world, { x: x - 5, y, z: 1 }, { x: x + 5, y, z: 1 })
      assert.equal(hit?.obstacleType, type)
      return hit!.distance
    } // end check
    const cold = check()
    assert.equal(world.chunkLookup.size, 0)
    installCollisionChunk(world, terrain.read(key))
    const mesh = world.chunkLookup.get(key)!.collisionMesh
    let freed = false
    mesh.geometry.addEventListener('dispose', () => {
      freed = true
    }) // end disposal event
    assert.ok(Math.abs(check() - cold) < 0.0001)
    removeCollisionChunk(world, key)
    assert.ok(freed)
    assert.equal(world.bvhTriangleCount, 0)
    assert.equal(world.roundObstacleChunkLookup.size, 0)
    assert.equal(check(), cold)
  } // end test sites
}) // end probes

test('a late worker cannot resurrect old terrain and a stalled worker switches to local generation', () => {
  let now = 0
  let stopped = false
  const requests: string[][] = []
  const worker: TerrainWorker = {
    postMessage: keys => requests.push(keys),
    onmessage: null, onerror: null,
    terminate() {
      stopped = true
    } // end termination
  } // end worker
  const cache = createTerrainCache(worker, () => now)
  cache.plan(['1,1'])
  cache.pump()
  cache.plan(['2,2'])
  worker.onmessage!(new MessageEvent('message', { data: requests[0]!.map(createTerrainSource()) }))
  assert.equal(cache.report().ready, 0)
  cache.pump()
  assert.equal(cache.take('2,2', false), undefined)
  now = 1600
  cache.pump()
  assert.ok(stopped)
  assert.equal(cache.take('2,2', false)?.key, '2,2')
  assert.equal(cache.report().failures, 1)
}) // end failure recovery

test('fast travel and reversals keep the observer ready, bound memory and prioritize the forward strip', () => {
  const cache = createTerrainCache()
  const installed = new Set<string>()
  const manager = createWorldStreamingManager({
    mapWidth: MAP_WIDTH, mapHeight: MAP_HEIGHT,
    terrain: {
      cache, budgetMs: Infinity,
      install: chunk => installed.add(chunk.key),
      remove: key => installed.delete(key),
      visible(active, dormant) {
        for (const key of [...active, ...dormant]) assert.ok(installed.has(key))
      } // end visibility check
    } // end terrain
  }) // end manager
  const step = (x: number, y: number) => {
    manager.beginFrame()
    manager.update(x, y)
    const r = manager.getDiagnostics().resources
    assert.equal(manager.getChunkStateAt(x, y), 'active')
    assert.equal(r.resident, installed.size)
    assert.equal(r.resident, cache.report().resident)
    assert.ok(r.resident <= r.limit)
    return !r.pending && !r.retiring
  } // end step
  const settle = (x: number, y: number) => {
    for (let n = 0; n < 100; n++) {
      if (step(x, y)) return
    } // end budget passes
    assert.fail('queue stalled')
  } // end settle
  settle(320, 320)
  assert.equal(installed.size, 121)
  settle(352, 320)
  assert.ok(installed.has('17,10'))
  assert.equal(manager.getChunkStateAt(544, 320), 'unloaded')
  for (let i = 0; i < 300; i++) step(1 + (i * 251) % 998, 1 + (i * 569) % 998)
  settle(998, 998)
  assert.equal(manager.getChunkStateAt(320, 320), 'unloaded')
  settle(320, 320)
  assert.equal(manager.getActiveChunkKeys().length, 25)
  assert.equal(manager.getDormantChunkKeys().length, 56)
  assert.ok(manager.getDiagnostics().resources.evicted > 0)
}) // end residency stress
