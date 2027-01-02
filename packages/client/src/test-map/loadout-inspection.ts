import type { PartEffectModifier, ResolvedPartStats } from '../data/parts/types.js'

export interface Inspection {
  slot: string
  summary: string
  groups: Record<string, string[]>
}

interface Condition {
  integrity: number
  maxIntegrity: number
  online: boolean
}

export const readableName = (name: string): string =>
  name.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^./, letter => letter.toUpperCase())

const numberText = (value: number): string =>
  Number.isFinite(value) ? String(Number(value.toFixed(3))) : 'unavailable'

const statLabels: Partial<Record<keyof ResolvedPartStats, string>> = {
  weight: 'Weight (kg)', armorValue: 'Armor', PDEF: 'Physical defense', EDEF: 'Energy defense',
  energyDrain: 'Energy drain', ratedLoad: 'Ground rated load (kg)', liftCapacity: 'Flight lift capacity (kg)',
  energyCapacity: 'Energy capacity', powerOutput: 'Power output', idleEnergyRegen: 'Idle regeneration',
  movingEnergyRegen: 'Moving regeneration', flyingEnergyRegen: 'Flight regeneration', regenDelay: 'Regeneration delay',
  heatCapacity: 'Heat capacity', heatGeneration: 'Heat generation', heatDissipation: 'Heat dissipation',
  emergencyCooling: 'Emergency cooling', flightType: 'Flight type', rotorCount: 'Rotors',
  verticalTakeoffTime: 'Takeoff time', flightStability: 'Flight stability', speedModifier: 'Speed modifier',
  energyUse: 'Energy use', range: 'Range', effectiveRange: 'Effective range', lockOn: 'Lock on',
  accuracy: 'Accuracy', stability: 'Stability', sensorStrength: 'Sensor strength',
  damagePerShot: 'Damage per shot', damageType: 'Damage type', meleeDamage: 'Melee damage',
  weaponReach: 'Reach', meleeContactTimeMs: 'Contact time (ms)', fireRateCooldownSeconds: 'Cooldown (seconds)',
  projectileCount: 'Projectiles', projectileType: 'Projectile type', spreadDegrees: 'Spread (degrees)',
  bulletSpeed: 'Projectile speed', clipSize: 'Magazine capacity', firingMode: 'Firing mode',
  horizontalLockAngle: 'Horizontal lock angle', verticalLockAngle: 'Vertical lock angle',
  ammoConsumedPerShot: 'Ammo per shot', energyPerShot: 'Energy per shot'
}

export function describeModifier(effect: PartEffectModifier): string {
  const conditions = Object.entries(effect.conditions ?? {}).map(([key, value]) => {
    const label = readableName(key).replace(/^Ep /, 'Energy ').replace('Percent Gte', 'at least').replace('Percent Lte', 'at most')
    return label + ' ' + (Array.isArray(value) ? value.join(' or ') : String(value)) + (key.includes('Percent') ? '%' : '')
  })
  // Combat stores relative changes as fractions, so 0.05 is a five percent bonus.
  const amount = effect.op === 'mult' ? numberText(effect.value * 100) + '%' : numberText(effect.value)
  const change = (effect.value > 0 ? '+' : '') + amount
  return readableName(effect.target) + ' ' + change + (conditions.length ? ' when ' + conditions.join(' and ') : '')
}

export function inspectPart(slot: string, current: Condition, stats: ResolvedPartStats,
  mount: string[] = [], chipEffects: (id: string) => readonly PartEffectModifier[] = () => []): Inspection {
  const state = !current.online || current.integrity <= 0 ? 'offline'
    : current.integrity < current.maxIntegrity ? 'online, damaged' : 'online'
  const integrity = numberText(current.integrity) + ' of ' + numberText(current.maxIntegrity)
  const summary = [slot, stats.name, state, 'integrity ' + integrity, ...mount.slice(0, 1)].join(', ')
  const groups: Inspection['groups'] = {}
  if (mount.length) groups['Weapon mount'] = mount
  const rows = ['Category ' + readableName(stats.category)]
  for (const key of Object.keys(statLabels) as (keyof ResolvedPartStats)[]) {
    if (key === 'clipSize' && stats.ammoConsumedPerShot === 0) continue
    if (key === 'meleeDamage' && !stats.isMelee && !stats.meleeDamage) continue
    const value = stats[key]
    if (typeof value === 'number' || typeof value === 'string') {
      rows.push(statLabels[key] + ' ' + (typeof value === 'number' ? numberText(value) : value))
    }
  }
  groups['Resolved part stats'] = rows
  const effects = [
    ...(stats.passiveBonuses ?? []).map(text => 'Passive. ' + text),
    ...(stats.activeAbilities ?? []).map(text => 'Ability. ' + text),
    ...(stats.specialEffects ?? []),
    ...stats.modifierSummary,
    ...(stats.effectModifiers ?? []).map(describeModifier)
  ]
  groups['Part effects'] = effects.length ? effects : ['None listed']
  if (stats.chipSlotCount || stats.installedChipStates.length) {
    const chips = ['Slots used ' + stats.installedChipStates.length + ' of ' + stats.chipSlotCount,
      'Compute used ' + stats.chipComputeUsed + ' of ' + stats.chipComputeCapacity]
    for (const chip of stats.installedChipStates) {
      const status = !chip.active ? 'inactive' : chip.supportedByCompute ? 'active' : 'insufficient compute'
      chips.push(chip.chipName + ', ' + status)
      if (chip.active && chip.supportedByCompute) {
        chips.push(...chip.modifiers, ...chipEffects(chip.chipDefinitionId).map(describeModifier))
      }
    }
    groups['Installed chips'] = chips
  }
  return { slot, summary, groups }
}

export function renderInspections(list: HTMLElement, inspections: Inspection[]): void {
  const open = new Set(Array.from(list.querySelectorAll('details[open]'), item => item.getAttribute('data-slot')))
  list.replaceChildren(...inspections.map(({ slot, summary, groups }) => {
    const item = document.createElement('li')
    const details = document.createElement('details')
    details.dataset.slot = slot
    details.open = open.has(slot)
    const title = document.createElement('summary')
    title.textContent = summary
    details.append(title)
    for (const [group, rows] of Object.entries(groups)) {
      const heading = document.createElement('h4')
      heading.textContent = group
      const values = document.createElement('ul')
      for (const row of rows) {
        const value = document.createElement('li')
        value.textContent = row
        values.append(value)
      }
      details.append(heading, values)
    }
    item.append(details)
    return item
  }))
}
