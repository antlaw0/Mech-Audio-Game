import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createStaticRenderer, wallBlocks } from '../packages/client/src/test-map/static-render.js'
import { dynamicBatch } from '../packages/client/src/test-map/dynamic-batch.js'
import { isGraphicsMode, renderScale } from '../packages/client/src/test-map/graphics-settings.js'
import { createMapData } from '../packages/client/src/test-map/map-data.js'
import { MAP_WIDTH, MAP_HEIGHT } from '../packages/client/src/test-map/constants.js'

test('merged wall blocks exactly cover occupied cells with the correct material and no overlaps', () => {
  const source = createMapData()
  const rebuilt = new Uint8Array(source.length)
  const size = 32
  let blockCount = 0
  for (let top = 0; top < MAP_HEIGHT; top += size) {
    for (let left = 0; left < MAP_WIDTH; left += size) {
      const blocks = wallBlocks(source, MAP_WIDTH, MAP_HEIGHT, left, top, size)
      blockCount += blocks.length
      for (const block of blocks) {
        assert.ok(block.x >= left && block.x + block.width <= Math.min(left + size, MAP_WIDTH))
        assert.ok(block.y >= top && block.y + block.depth <= Math.min(top + size, MAP_HEIGHT))
        for (let y = block.y; y < block.y + block.depth; y++) {
          for (let x = block.x; x < block.x + block.width; x++) {
            const slot = y * MAP_WIDTH + x
            assert.equal(rebuilt[slot], 0)
            assert.equal(block.boundary, x === 0 || x === MAP_WIDTH - 1 || y === 0 || y === MAP_HEIGHT - 1)
            rebuilt[slot] = 1
          } // end columns
        } // end rows
      } // end blocks
    } // end chunk columns
  } // end chunk rows
  assert.deepEqual(rebuilt, source)
  assert.ok(blockCount < source.reduce((sum, cell) => sum + cell, 0) / 10)
}) // end coverage

test('static batches detach, reuse shared scenery on reversal and evict only unused instances', () => {
  const scene = new THREE.Scene()
  const geometry = new THREE.BoxGeometry()
  let released = 0
  geometry.addEventListener('dispose', () => released++)
  const renderer = createStaticRenderer({
    scene, width: 256, height: 8, chunkSize: 8, wallHeight: 1,
    mapData: new Uint8Array(256 * 8).fill(1),
    sprites: [{ x: 2, y: 2, type: 'rock', radius: 1 }, { x: 3, y: 3, type: 'rock', radius: 1 }],
    wall: new THREE.Mesh(geometry), boundary: new THREE.Mesh(geometry),
    makeSprite: () => new THREE.Mesh(geometry)
  }) // end setup
  renderer.setVisible(['0,0'], [])
  const original = [...scene.children]
  assert.equal(renderer.stats().batches, 3)
  renderer.setVisible([], ['1,0'])
  assert.ok(original.every(mesh => mesh.parent === null))
  renderer.setVisible(['0,0'], [])
  assert.ok(original.every(mesh => mesh.parent === scene))
  let disposed = 0
  for (const mesh of original) {
    if (mesh instanceof THREE.InstancedMesh) mesh.addEventListener('dispose', () => disposed++)
  } // end monitoring
  for (let i = 1; i < 30; i++) renderer.setVisible([i + ',0'], [])
  assert.equal(renderer.stats().cached, 18)
  assert.equal(renderer.stats().chunks, 1)
  assert.equal(disposed, original.length)
  assert.equal(released, 0)
  renderer.dispose()
  assert.equal(scene.children.length, 0)
  assert.equal(released, 1)
}) // end resource ownership

test('dynamic instances grow, retain per-object colors and move their culling bounds', () => {
  const scene = new THREE.Scene()
  const batch = dynamicBatch(scene, new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
  const transform = new THREE.Matrix4()
  for (const count of [1, 15, 70, 2, 0]) {
    batch.begin(count)
    for (let i = 0; i < count; i++) batch.push(transform.makeTranslation(count, 0, 0), i ? 0xff0000 : 0x00ff00)
    batch.finish()
    assert.equal(scene.children.length, 1)
    const mesh = scene.children[0]
    assert.ok(mesh instanceof THREE.InstancedMesh)
    assert.equal(mesh.visible, count > 0)
    assert.equal(mesh.count, count)
    if (!count) continue
    assert.equal(mesh.boundingSphere?.center.x, count)
    const tint = new THREE.Color()
    mesh.getColorAt(count - 1, tint)
    assert.equal(tint.getHex(), count === 1 ? 0x00ff00 : 0xff0000)
  } // end frame counts
}) // end dynamic instances

test('graphics presets cap backing pixels independently of display scale', () => {
  assert.ok(isGraphicsMode('audio'))
  assert.equal(isGraphicsMode('invalid'), false)
  assert.equal(renderScale('standard', 1280, 720, 2), 1)
  assert.equal(renderScale('enhanced', 1280, 720, 3), 2)
  const modes = ['minimal', 'low', 'standard', 'enhanced'] as const
  const scales = modes.map(mode => renderScale(mode, 3840, 2160, 3))
  assert.deepEqual(scales, [1 / 6, 1 / 3, 0.5, 1])
}) // end quality presets
