import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { StaticScenery } /* fixed map geometry */ from '../packages/client/src/test-map/static-scenery.js'
import { pruneEnemyAudio } /* runtime ownership */ from '../packages/client/src/test-map/enemy-audio-roster.js'

test('rotating enemy updates retain off-slice emitters until they leave the full roster', () => {
  const disposed: string[] = []
  const roster = Array.from({ length: 14 } /* roster size */, (_, i) => ({ id: String(i) } /* enemy */))
  const runtimes = new Map<string, { dispose(): void } /* test runtime */>()
  for (let index = 0; index < 42; index++) {
    const id = String(index % roster.length)
    if (!runtimes.has(id)) runtimes.set(id, { dispose: () => disposed.push(id) } /* runtime */)
    pruneEnemyAudio(runtimes, roster)
  } // end rotating slice
  assert.equal(runtimes.size, 14)
  assert.deepEqual(disposed, [])
  pruneEnemyAudio(runtimes, roster.slice(1))
  pruneEnemyAudio(runtimes, roster.slice(1))
  assert.deepEqual(disposed, ['0'])
  pruneEnemyAudio(runtimes, [])
  assert.equal(disposed.length, 14)
} // end roster test
)

test('hidden scenery bakes nested transforms once and moving objects continue updating', () => {
  const scene = new THREE.Scene()
  const chunk = new StaticScenery()
  const tree = new THREE.Group()
  const leaf = new THREE.Object3D()
  const moving = new THREE.Object3D()
  chunk.visible = false
  tree.position.set(10, 0, 20)
  leaf.position.set(0, 3, 1)
  tree.add(leaf)
  chunk.add(tree)
  scene.add(chunk, moving)
  let updates = 0
  const original = leaf.updateMatrixWorld.bind(leaf)
  leaf.updateMatrixWorld = force => {
    updates++
    original(force)
  } // end leaf counter
  scene.updateMatrixWorld(true)
  chunk.visible = true
  moving.position.x = 9
  scene.updateMatrixWorld(true)
  assert.equal(updates, 1)
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(leaf.matrixWorld).toArray(), [10, 3, 21])
  assert.equal(moving.matrixWorld.elements[12], 9)
} // end scenery test
)
