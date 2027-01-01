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
  const centered = { ...player, angle: Math.atan2(5, 10), pitch: Math.atan2(-1, Math.hypot(5, 10)) } // end centered pilot
  const manual = resolveDirectAim(centered, [target], world, weapon, null, null, 1, false)
  const pilot = resolveDirectAim(centered, [target], world, weapon, 7, null, 1, false)
  assert.deepEqual(manual, pilot)
  assert.equal(manual.target?.id, 7)
  const ray = resolveDirectAim(centered, [target], world, weapon, null, null, 1, true)
  assert.equal(ray.angle, Math.atan2(5, 10))
  assert.ok(manual.angle > ray.angle && manual.pitch < 0)
  assert.equal(player.angle, 0)
  assert.ok(resolveDirectAim(centered, [target], world, weapon, 7, null, 1.25, false).accuracy > manual.accuracy)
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

test('projectile lead meets a crossing target at horizontal bullet speed regardless of elevation', () => {
  const slow = { ...weapon, bulletSpeed: 5 } // end projectile
  for (const height of [0, 4]) {
    const crossing = { ...target, y: player.y, height } // end crossing target
    for (const pilot of [null, target.id]) {
      const aligned = { ...player, pitch: Math.atan2(-height, 10) } // end aimed at current center
      const aim = resolveDirectAim(aligned, [crossing], world, slow, pilot, null, 1, false)
      assert.equal(aim.target?.id, target.id)
      // After 2.5 seconds the bullet has moved 10 forward and 7.5 sideways.
      assert.ok(Math.abs(aim.angle - Math.atan2(7.5, 10)) < 1e-9)
      assert.ok(Math.abs(aim.pitch - Math.atan2(-height, 12.5)) < 1e-9)
    } // end control modes
  } // end elevations
} // end crossing test
)

test('unreachable targets use current bearing and approaching targets use the earliest intercept', () => {
  const slow = { ...weapon, bulletSpeed: 5 } // end projectile
  for (const velocityX of [5, 8]) {
    const moving = { ...target, y: player.y, velocityX, velocityY: 1 } // end receding target
    const result = resolveDirectAim(player, [moving], world, slow, null, null, 1, false)
    assert.equal(result.angle, 0)
  } // end unreachable targets
  const incoming = { ...target, height: 0, y: player.y, velocityX: -6, velocityY: 3 } // end approaching target
  const result = resolveDirectAim(player, [incoming], world, slow, 7, null, 1, false)
  assert.ok(Math.abs(result.angle - Math.atan2(3, 4)) < 1e-9)
} // end intercept limits
)

test('manual fire tracks across the lockbox with unchanged off-axis spread and no chassis rotation', () => {
  for (const degrees of [-44.9, -20, -9, 5, 9, 20, 44.9]) {
    const yaw = degrees * Math.PI / 180
    const body = { ...target, x: player.x + 10 * Math.cos(yaw), y: player.y + 10 * Math.sin(yaw),
      height: 0, velocityY: 0 } // end fixed range
    const manual = resolveDirectAim(player, [body], world, weapon, null, null, 1, false)
    const locked = resolveDirectAim(player, [body], world, weapon, body.id, null, 1, false)
    assert.equal(manual.target?.id, body.id)
    assert.ok(Math.abs(manual.angle - yaw) < 1e-9, String(degrees))
    assert.equal(manual.accuracy, locked.accuracy)
    assert.ok(manual.accuracy < weapon.accuracy)
    if (Math.abs(degrees) >= 9) assert.ok(Math.abs(locked.angle) < 1e-9)
  } // end offsets
  assert.equal(player.angle, 0)
  assert.equal(player.pitch, 0)
} // end manual tracking
)

test('manual fire leads elevated moving targets, ignores stale subsystem intent and respects both edges', () => {
  const high = { ...target, height: 8 } // end elevated target
  const shot = resolveDirectAim(player, [high], world, weapon, null, null, 1, false, 'LeftArm')
  const ray = resolveDirectAim(player, [high], world, weapon, null, null, 1, true)
  assert.ok(shot.angle > ray.angle && ray.angle > 0.4)
  assert.ok(Math.abs(ray.pitch - Math.atan2(-8, Math.hypot(10, 5))) < 1e-9)
  assert.deepEqual(shot, resolveDirectAim(player, [high], world, weapon, null, null, 1, false))
  for (const outside of [{ ...high, height: 12 } /* above */, { ...high, y: player.y + 10.1 } /* right */]) {
    const miss = resolveDirectAim(player, [outside], world, weapon, null, null, 1, false)
    assert.equal(miss.target, null)
    assert.equal(miss.angle, player.angle)
    assert.equal(miss.pitch, player.pitch)
  } // end outside lockbox
} // end elevated tracking
)

test('a centered stationary shot does not tighten just beyond effective range', () => {
  const atRange = (distance: number) => {
    const body = { ...target, x: player.x + distance, y: player.y, height: 0, velocityY: 0 } // end stationary body
    return resolveDirectAim(player, [body], world, weapon, null, null, 0.95, false)
  } // end range sample
  const inside = atRange(19.99)
  const outside = atRange(20.01)
  assert.ok(inside.target)
  assert.equal(outside.target, null)
  assert.ok(outside.accuracy <= inside.accuracy)
} // end range continuity
)
