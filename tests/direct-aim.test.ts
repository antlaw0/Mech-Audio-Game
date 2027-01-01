import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveDirectAim } /* aim */ from '../packages/client/src/test-map/direct-aim.js'
import { createPlayer } /* player */ from '../packages/client/src/test-map/player-state.js'
import { createWorldCollisionWorld } /* geometry */ from '../packages/client/src/test-map/world-collision.js'
import { MAP_WIDTH, MAP_HEIGHT } /* map */ from '../packages/client/src/test-map/constants.js'
import type { LockableTarget } /* fixture */ from '../packages/client/src/test-map/target-lock.js'

const cells = new Uint8Array(MAP_WIDTH * MAP_HEIGHT)
const world = createWorldCollisionWorld(cells, [])
const player = { ...createPlayer(), x: 10.5, y: 10.5, z: 0, angle: 0, pitch: 0 } // end player
const weapon = { accuracy: 0.94, lockOnRange: 20, horizontalLockAngle: 45, verticalLockAngle: 45, bulletSpeed: 100 } // end weapon
const target = { id: 7, alive: true, radius: 0.6, x: 20.5, y: 15.5, height: 1, velocityY: 3 } /* target */ as LockableTarget

test('manual and pilot fire lead the same moving target without rotating the player', () => {
  const manual = resolveDirectAim(player, [target], world, weapon, null, null, 1, false)
  const pilot = resolveDirectAim(player, [target], world, weapon, 7, null, 1, false)
  assert.deepEqual(manual, pilot)
  assert.equal(manual.target?.id, 7)
  const ray = resolveDirectAim(player, [target], world, weapon, null, null, 1, true)
  assert.equal(ray.angle, Math.atan2(5, 10))
  assert.ok(manual.angle > ray.angle && manual.pitch < 0)
  assert.equal(player.angle, 0)
  assert.ok(resolveDirectAim(player, [target], world, weapon, 7, null, 1.25, false).accuracy > manual.accuracy)
} // end shared tracking test
)

test('no assistance outside the box, behind a wall, out of range or on a different pilot target', () => {
  for (const patch of [
    { x: 40 } /* range */, { x: 9 } /* behind */, { height: 30 } /* vertical */, { alive: false } /* destroyed */
  ]) {
    const result = resolveDirectAim(player, [{ ...target, ...patch } /* candidate */], world, weapon, null, 7, 1, false)
    assert.equal(result.target, null)
    assert.equal(result.angle, player.angle)
  } // end invalid candidates
  assert.equal(resolveDirectAim(player, [target], world, weapon, 8, null, 1, true).target, null)
  cells[13 * MAP_WIDTH + 15] = 1
  const blocked = createWorldCollisionWorld(cells, [])
  assert.equal(resolveDirectAim(player, [target], blocked, weapon, null, 7, 1, true).target, null)
} // end fallback test
)
