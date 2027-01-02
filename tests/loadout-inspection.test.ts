import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectPart } from '../packages/client/src/test-map/loadout-inspection.js'
import type { ResolvedPartStats } from '../packages/client/src/data/parts/types.js'

const stats: ResolvedPartStats = {
  id: 'test.generator', category: 'Generator', name: 'Test Generator',
  integrity: 100, currentIntegrity: 100, integrityRatio: 1, damagePenaltyMultiplier: 1,
  weight: 50, armorValue: 80, PDEF: 12, EDEF: 8, energyDrain: 0, energyCapacity: 125,
  modifierSummary: ['energyCapacity +25'], installedChips: [], installedChipStates: [],
  chipSlotCount: 2, chipComputeCapacity: 20, chipComputeUsed: 0
}
const current = { integrity: 45, maxIntegrity: 100, online: true }

test('inspection distinguishes live integrity from resolved stats without changing either', () => {
  const view = inspectPart('Generator', Object.freeze(current), Object.freeze(stats))
  assert.match(view.summary, /online, damaged, integrity 45 of 100/)
  assert.ok(view.groups['Resolved part stats']?.includes('Energy capacity 125'))
  assert.deepEqual(view.groups['Part effects'], ['energyCapacity +25'])
  assert.equal(stats.currentIntegrity, 100)
  assert.match(inspectPart('Generator', { ...current, online: false }, stats).summary, /offline/)
})

test('only enabled and supported chips contribute listed effects', () => {
  const chip = { chipName: 'Test', chipInstanceId: '1', chipDefinitionId: 'chip', memoryCost: 3,
    modifiers: ['Faster cooling'], active: true, supportedByCompute: true }
  const view = inspectPart('Generator', current, { ...stats, chipSlotCount: 3, installedChipStates: [
    chip, { ...chip, active: false }, { ...chip, supportedByCompute: false }
  ] }, [], () => [{ id: 'regen', target: 'energyRegenPerSecond', op: 'mult', value: 0.05,
    conditions: { epPercentGte: 50 } }])
  assert.deepEqual(view.groups['Installed chips']?.slice(2), [
    'Test, active', 'Faster cooling', 'Energy Regen Per Second +5% when Energy at least 50%',
    'Test, inactive', 'Test, insufficient compute'
  ])
})

test('mount reports current readiness and omits a non-ammo weapon magazine', () => {
  const view = inspectPart('Right Shoulder', current, {
    ...stats, category: 'ShoulderWeapon', clipSize: 8, ammoConsumedPerShot: 0, energyPerShot: 30
  }, ['Selected, Recovering'])
  assert.match(view.summary, /Selected, Recovering/)
  assert.ok(view.groups['Resolved part stats']?.includes('Energy per shot 30'))
  assert.equal(view.groups['Resolved part stats']?.some(row => row.includes('Magazine')), false)
})
