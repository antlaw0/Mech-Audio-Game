import assert from 'node:assert/strict'
import test from 'node:test'
import { EnemyComponents, componentOffset, traceBody } /* geometry */ from '../packages/client/src/test-map/component-damage.js'
import { getExposedSubsystems } /* topology */ from '../packages/client/src/test-map/target-layout.js'
import { createCombatEcsWorld, spawnEnemyAtPosition, getCombatRenderState, spawnPlayerBullet, spawnPlayerMissile, performPlayerMeleeAttack, stepCombatEcsWorld, applyDirectHitscanDamage, clearCombatEntities } /* combat */ from '../packages/client/src/test-map/combat-ecs.js'
import { createPlayer } /* pilot */ from '../packages/client/src/test-map/player-state.js'
import { readFileSync } /* authored balance */ from 'node:fs'
import { resolveDirectAim, resolveFiringPlatform } /* tracking */ from '../packages/client/src/test-map/direct-aim.js'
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

test('guided missile deals one hull blast with falloff, wall shielding and no component damage', () => {
  for (const fps of [20, 60, 120]) {
    const world = createCombatEcsWorld()
    const cells = new Uint8Array(MAP_WIDTH * MAP_HEIGHT)
    cells[9 * MAP_WIDTH + 16] = 1
    const map = createWorldCollisionWorld(cells, [])
    for (const y of [10.5, 12.5, 8.5, 15.5]) spawnEnemyAtPosition(world, 16.5, y, 'test-dummy')
    const target = getCombatRenderState(world).tanks.find(t => t.y === 10.5)!
    let blasts = 0
    const cues = new Proxy(audio, {
      get: (base, key) => key === 'playExplosion' ? () => {
        blasts++
      } /* count detonations */ : Reflect.get(base, key)
    }) // end audio observer
    const pilot = { ...player, angle: Math.PI / 2 } // end off-axis launch
    spawnPlayerMissile(world, pilot, target.id, 90, 30, 20, 0.1, 1, 4, 40, [])
    for (let i = 0; i < fps * 3; i++) stepCombatEcsWorld(world, map, cues, pilot, 1 / fps)
    const tanks = getCombatRenderState(world).tanks
    const hp = (y: number) => tanks.find(t => t.y === y)!.health
    assert.equal(blasts, 1)
    assert.equal(hp(10.5), 100 - Math.round(40 * (1 - target.radius * 0.22 / 4) ** 2))
    assert.equal(hp(12.5), 90)
    assert.equal(hp(8.5), 100)
    assert.equal(hp(15.5), 100)
    assert.equal(world.components.get(target.id)!.integrity('LeftArm', hp(10.5)), 100)
    assert.equal(pilot.hp, player.hp)
    clearCombatEntities(world)
  } // end frame rates
} // end missile damage
)

test('melee hits exposed hulls once and respects walls, reach, facing and dead targets', () => {
  const world = createCombatEcsWorld()
  const cells = new Uint8Array(MAP_WIDTH * MAP_HEIGHT)
  cells[10 * MAP_WIDTH + 12] = 1
  const map = createWorldCollisionWorld(cells, [])
  for (const [x,y] of [[12,12], [13.5,10.5], [9,10.5], [16,13]] as const) {
    spawnEnemyAtPosition(world, x, y, 'test-dummy')
  } // end exposed, covered, rear and distant targets
  const swing = (damage: number) => performPlayerMeleeAttack(world, audio, player, damage, 3, 120, map)
  const airborne = { ...player, z: 8 } // end distant vertical attacker
  assert.equal(performPlayerMeleeAttack(world, audio, airborne, 30, 3, 120, map), 0)
  assert.equal(swing(30), 1)
  const tanks = getCombatRenderState(world).tanks
  assert.equal(tanks.length, 4)
  for (const tank of tanks) {
    assert.equal(tank.health, tank.x === 12 ? 70 : 100)
    assert.equal(world.components.get(tank.id)!.integrity('LeftArm', tank.health), 100)
  } // end hull checks
  assert.equal(swing(70), 1)
  assert.equal(swing(30), 0)
  clearCombatEntities(world)
} // end melee damage
)

test('manual shots ignore a stale arm selection and short rounds stop before the hull', () => {
  const world = createCombatEcsWorld()
  spawnEnemyAtPosition(world, 15.5, 10.5, 'test-dummy')
  const target = getCombatRenderState(world).tanks[0]!
  const manual = resolveDirectAim(player, [target], open, weapon, null, target.id, 1, false, 'LeftArm')
  assert.equal(manual.angle, 0)
  const shot = { ...player, angle: manual.angle, pitch: manual.pitch } // end manual direction
  for (const range of [3, 10]) {
    spawnPlayerBullet(world, shot, 20, 120, range, 0.03)
    stepCombatEcsWorld(world, open, audio, player, 0.05)
    const hull = getCombatRenderState(world).tanks[0]!.health
    assert.equal(hull, range === 3 ? 100 : 80)
    assert.equal(world.components.get(target.id)!.integrity('LeftArm', hull), 100)
  } // end range checks
  const fatal = applyDirectHitscanDamage(world, target.id, 80, audio, player, true)
  assert.equal(fatal?.killed, true)
  assert.equal(applyDirectHitscanDamage(world, target.id, 80, audio, player, true), null)
  clearCombatEntities(world)
} // end manual routing
)

test('pistol dispersion responds to range, movement, mount and tracking in both modes', t => {
  const parts: Array<{ id: string; accuracy: number; stability: number; damagePerShot: number; effectiveRange: number; bulletSpeed: number } /* authored fields */> =
    JSON.parse(readFileSync('packages/client/src/data/parts/parts.json', 'utf8').replace(/^\uFEFF/, ''))
  const pistol = parts.find(part => part.id === 'basic.pistol')!
  const gun = { ...weapon, ...pistol, lockOnRange: pistol.effectiveRange } // end test weapon
  const world = createCombatEcsWorld()
  spawnEnemyAtPosition(world, 20.5, 10.5, 'tank')
  const tank = getCombatRenderState(world).tanks[0]!
  assert.equal(Math.ceil(tank.health / gun.damagePerShot), 5)
  clearCombatEntities(world)
  const original = Math.random
  const sample = (distance: number, locked: boolean, speed = 0, arm = 1, mobility = 1, tracking = 0.95, lateral = 0) => {
    let seed = 1551
    const rig = resolveFiringPlatform(gun.stability, 1, mobility, arm)
    const target = { ...tank, x: player.x + distance, y: player.y, velocityX: 0, velocityY: lateral } // end fixture
    const aim = resolveDirectAim(player, [target], open, gun, locked ? target.id : null, null, tracking, false, null, rig.precision)
    assert.equal(aim.target?.id, target.id)
    const shot = { ...player, angle: aim.angle, pitch: aim.pitch } // end launch
    try {
      Math.random = () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
        return seed / 4294967296
      } // end repeatable shot sequence
      for (let i = 0; i < 1000; i++) {
        spawnPlayerBullet(world, shot, gun.damagePerShot, gun.bulletSpeed, 48, 0.22, 'bullet', aim.accuracy, speed, rig.stability)
      } // end sample
      const rounds = getCombatRenderState(world).bullets
      assert.equal(rounds.length, 1000)
      return rounds.filter(round => {
        const slope = -Math.tan(round.pitch)
        const floor = slope < 0 ? -round.zOrigin / slope : 48
        const dy = lateral * distance / gun.bulletSpeed
        return traceBody(distance, dy, 0, Math.cos(round.angle), Math.sin(round.angle), slope, floor, tank.radius, round.radius)
      }).length // end collision count
    } finally {
      Math.random = original
      clearCombatEntities(world)
    } // end sample cleanup
  } // end sample function
  for (const locked of [false, true]) {
    const close = sample(5, locked)
    const middle = sample(15, locked)
    const far = sample(20, locked)
    const moving = sample(15, locked, 1)
    const upgraded = sample(15, locked, 0, 1.18, 1.25, 1.25)
    t.diagnostic(JSON.stringify({ locked, close, middle, far, moving, upgraded } /* per thousand */))
    assert.ok(close > 900 && middle < 850 && middle > far && far > 80)
    assert.ok(moving < middle && middle < upgraded)
    assert.ok(sample(15, locked, 0, 1, 1, 0.95, 3) < middle)
    assert.ok(sample(15, locked, 0, 1, 0.82) < middle)
    assert.ok(sample(15, locked, 0, 1.18) > middle)
    assert.ok(sample(15, locked, 0, 1, 1, 0.5) < middle)
  } // end targeting modes
} // end dispersion regression
)

test('rounds retain their own range and lose damage at the actual impact point', () => {
  for (const [distance, expected] of [[5, 6], [20, 5], [32, 3]] as const) {
    const world = createCombatEcsWorld()
    spawnEnemyAtPosition(world, player.x + distance, player.y, 'test-dummy')
    spawnPlayerBullet(world, player, 6, 120, 48, 0.22, 'bullet', 1, 0, 1, 1, 0, 20)
    for (let tick = 0; tick < 7; tick++) stepCombatEcsWorld(world, open, audio, player, 0.05)
    assert.equal(getCombatRenderState(world).tanks[0]!.health, 100 - expected)
    clearCombatEntities(world)
  } // end distances
} // end damage falloff
)
