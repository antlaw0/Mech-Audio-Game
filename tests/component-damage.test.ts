import assert from 'node:assert/strict'
import test from 'node:test'
import { EnemyComponents, componentOffset, traceBody } /* geometry */ from '../packages/client/src/test-map/component-damage.js'
import { getExposedSubsystems } /* topology */ from '../packages/client/src/test-map/target-layout.js'
import { createCombatEcsWorld, spawnEnemyAtPosition, getCombatRenderState, spawnPlayerBullet, stepCombatEcsWorld, applyDirectHitscanDamage, clearCombatEntities } /* combat */ from '../packages/client/src/test-map/combat-ecs.js'
import { createPlayer } /* pilot */ from '../packages/client/src/test-map/player-state.js'
import { resolveDirectAim } /* tracking */ from '../packages/client/src/test-map/direct-aim.js'
import { MAP_WIDTH, MAP_HEIGHT } /* map dimensions */ from '../packages/client/src/test-map/constants.js'
import { createWorldCollisionWorld } /* walls */ from '../packages/client/src/test-map/world-collision.js'
import type { AudioController } /* test double */ from '../packages/client/src/test-map/types.js'

const player = { ...createPlayer(), x: 10.5, y: 10.5, z: 0, angle: 0, pitch: 0 } // end pilot
const audio = new Proxy({} /* silent */ as AudioController, { get: () => () => undefined } /* no playback */)
const open = createWorldCollisionWorld(new Uint8Array(MAP_WIDTH * MAP_HEIGHT), [])
const weapon = { accuracy: 1, bulletSpeed: 120, lockOnRange: 20, horizontalLockAngle: 45, verticalLockAngle: 45 } // end weapon

test('all exposed part centers route to their own grid cell from different headings', () => {
  for (const layout of ['HumanoidMech', 'Tank', 'Helicopter', 'APC', 'Drone'] as const) {
    const parts = new EnemyComponents(layout, 100, 0.55)
    for (const node of getExposedSubsystems(parts)) {
      const offset = componentOffset(node, parts.radius)
      for (const angle of [0, 1.3, -2.4]) {
        const yaw = angle + Math.atan2(offset.side, 10)
        const hit = traceBody(10 * Math.cos(angle), 10 * Math.sin(angle), 0, Math.cos(yaw), Math.sin(yaw),
          offset.up / Math.hypot(10, offset.side), 15, parts.radius)
        assert.ok(hit)
        assert.equal(parts.hit(hit, 1), node.nodeId)
      } // end headings
    } // end parts
  } // end layouts
} // end geometry test
)

test('a fast round hits the selected arm at 20, 60 and 120 FPS even after the pilot turns', () => {
  for (const fps of [20, 60, 120]) {
    const world = createCombatEcsWorld()
    spawnEnemyAtPosition(world, 19.5, 10.5, 'test-dummy')
    const target = getCombatRenderState(world).tanks[0]!
    const aim = resolveDirectAim(player, [target], open, weapon, target.id, null, 1, false, 'LeftArm')
    spawnPlayerBullet(world, { ...player, angle: aim.angle, pitch: aim.pitch } /* shot */, 18, 120, 30, 0.03)
    for (let i = 0; i < fps / 8; i++) {
      stepCombatEcsWorld(world, open, audio, { ...player, angle: Math.PI } /* now facing away */, 1 / fps)
    } // end simulation
    const body = world.components.get(target.id)!
    assert.equal(getCombatRenderState(world).tanks[0]!.health, 82)
    assert.equal(body.integrity('LeftArm', 82), 28)
    assert.equal(body.integrity('RightArm', 82), 100)
    applyDirectHitscanDamage(world, target.id, 10, audio, player, true, { side: -0.35, up: 0 } /* same arm */)
    assert.ok(body.disabled.has('LeftArm'))
    assert.equal(body.attackRate, 0.5)
    assert.equal(getCombatRenderState(world).tanks[0]!.health, 72)
    clearCombatEntities(world)
    assert.equal(world.components.size, 0)
  } // end tick rates
} // end combat integration
)

test('cover and the closest body intercept shots before a farther target', () => {
  const cells = new Uint8Array(MAP_WIDTH * MAP_HEIGHT)
  cells[10 * MAP_WIDTH + 12] = 1
  const wall = createWorldCollisionWorld(cells, [])
  for (const map of [wall, open]) {
    const world = createCombatEcsWorld()
    spawnEnemyAtPosition(world, 15.5, 10.5, 'test-dummy')
    spawnEnemyAtPosition(world, 13.5, 10.5, 'test-dummy')
    spawnPlayerBullet(world, player, 15, 120, 30, 0.03)
    stepCombatEcsWorld(world, map, audio, player, 0.05)
    const tanks = getCombatRenderState(world).tanks
    assert.equal(tanks.find(t => t.x === 15.5)?.health, 100)
    assert.equal(tanks.find(t => t.x === 13.5)?.health, map === open ? 85 : 100)
    clearCombatEntities(world)
  } // end cover scenarios
} // end interception test
)

test('tracking quality affects arm hit rate and can still produce collateral hits or misses', () => {
  const world = createCombatEcsWorld()
  spawnEnemyAtPosition(world, 25.5, 10.5, 'test-dummy')
  const target = getCombatRenderState(world).tanks[0]!
  const pistol = { ...weapon, accuracy: 0.94 } // end pistol
  function count(tracking: number) {
    const aim = resolveDirectAim(player, [target], open, pistol, target.id, null, tracking, true, 'LeftArm')
    let arm = 0
    let other = 0
    let misses = 0
    for (let i = 0; i < 401; i++) {
      const yaw = aim.angle + (i / 200 - 1) * (1 - aim.accuracy) * 0.42
      const hit = traceBody(15, 0, 0, Math.cos(yaw), Math.sin(yaw), 0, 20, target.radius)
      if (!hit) misses++
      else if (world.components.get(target.id)!.hit(hit, 0) === 'LeftArm') arm++
      else other++
    } // end deterministic spread sweep
    return { arm, misses, other } // end counts
  } // end count
  const weak = count(0.4)
  const strong = count(1.25)
  assert.ok(strong.arm > weak.arm && weak.other > 0 && weak.misses > 0 && strong.arm < 401)
  clearCombatEntities(world)
} // end spread regression
)

test('track damage reduces real movement and turret loss stops the next shot without adding hull damage', () => {
  for (const disable of [false, true]) {
    const world = createCombatEcsWorld()
    spawnEnemyAtPosition(world, 20.5, 10.5, 'tank')
    const tank = getCombatRenderState(world).tanks[0]!
    let attacks = 0
    const cues = new Proxy(audio, {
      get: (base, key) => key === 'playEnemyAttack' ? () => {
        attacks++
      } /* count attack */ : Reflect.get(base, key)
    }) // end sound observer
    if (disable) {
      applyDirectHitscanDamage(world, tank.id, 8, cues, player, true, { side: -0.325, up: 0 } /* left track */)
      applyDirectHitscanDamage(world, tank.id, 8, cues, player, true, { side: 0, up: 0.36 } /* turret */)
    } // end targeted damage
    for (let tick = 0; tick < 12; tick++) stepCombatEcsWorld(world, open, cues, player, 0.05)
    const result = getCombatRenderState(world).tanks[0]!
    const moved = Math.hypot(result.x - tank.x, result.y - tank.y)
    assert.ok(Math.abs(moved - (disable ? 0.36 : 0.72)) < 0.001)
    assert.equal(result.health, disable ? 14 : 30)
    assert.equal(attacks, disable ? 0 : 1)
    clearCombatEntities(world)
  } // end comparison
} // end tank disable regression
)

test('disabled sensors and arms apply their penalties once and ignore subsequent hits on the wrecked part', () => {
  const parts = new EnemyComponents('HumanoidMech', 100, 0.55)
  for (let shot = 0; shot < 3; shot++) {
    parts.hit({ side: 0, up: 0.36 } /* head */, 25)
    parts.hit({ side: 0.35, up: 0 } /* right arm */, 25)
  } // end repeated hits
  assert.equal(parts.attackRate, 0.5)
  assert.equal(parts.sensorRange, 0.5)
  assert.equal(parts.integrity('Head', 20), 0)
  assert.equal(parts.integrity('Core', 20), 20)
} // end sensor and arm test
)
