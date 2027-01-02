import assert from 'node:assert/strict'
import test from 'node:test'
import { describeMechStatus, type MechStatus } from '../packages/client/src/test-map/mech-status.js'

const base: MechStatus = {
  stats: {
    maxEP: 100, maxHeat: 100, totalWeight: 2008, cargoWeight: 96,
    ratedLoad: 1600, totalPDEF: 272, totalEDEF: 242
  },
  parts: [], health: 150, maxHealth: 200, energy: 12, energyState: 'critical',
  regen: 1.2, heat: 98, heatState: 'HOT', movement: 'grounded', mobilityType: 'Wheels',
  loadState: 'HEAVY', lift: 1680, flightOnline: true, flightLoadAllowed: false,
  weapon: 'Pistol', readiness: 'Recovering', magazine: '9 of 10', ammo: 1200,
  locked: false, target: 'None', selection: null
}

test('status reports supplied totals and independent ground and lift limits', () => {
  const view = describeMechStatus(base)
  assert.deepEqual(Object.keys(view), ['Condition', 'Resources', 'Mobility', 'Defense', 'Combat'])
  assert.ok(view.Mobility.includes('Total weight 2008.0 kg'))
  assert.ok(view.Mobility.includes('Ground rated load 1600.0 kg, HEAVY'))
  assert.ok(view.Mobility.includes('Flight lift capacity 1680.0 kg, over limit'))
  assert.deepEqual(view.Defense, ['Physical defense 272.0', 'Energy defense 242.0'])
  assert.ok(view.Resources.includes('Energy 12.0 of 100.0, critical'))
  assert.ok(view.Resources.includes('Heat 98.0 of 100.0, HOT'))
})

test('offline parts, damage and empty mounts are distinct from healthy parts', () => {
  const part = { partId: 'arm', name: 'Arm', integrity: 20, maxIntegrity: 100, online: true }
  const view = describeMechStatus({ ...base, parts: [
    { slot: 'LeftArm', part },
    { slot: 'Generator', part: { ...part, online: false, integrity: 100 } },
    { slot: 'Utility2', part: { ...part, partId: 'placeholder.Utility2', name: 'Utility2 Empty' } }
  ], lift: null, mobilityType: 'Placeholder' })
  assert.deepEqual(view.Condition.slice(1), [
    'Left Arm damaged, integrity 20.0 of 100.0',
    'Generator offline, integrity 100.0 of 100.0',
    'Utility 2 empty'
  ])
  assert.ok(view.Mobility.includes('Flight lift capacity unavailable'))
  assert.ok(view.Mobility.includes('Ground mobility unavailable'))
})

test('manual mode omits stale subsystem selection and energy weapons omit magazine', () => {
  const locked = describeMechStatus({ ...base, locked: true, target: 'Dummy', selection: 'LeftArm' })
  assert.ok(locked.Combat.includes('Target Dummy'))
  assert.ok(locked.Combat.includes('Selected subsystem Left Arm'))
  const manual = describeMechStatus({ ...base, magazine: null, selection: 'LeftArm' })
  assert.deepEqual(manual.Combat, ['Weapon Pistol, Recovering', 'Manual control', 'Target None'])
})
