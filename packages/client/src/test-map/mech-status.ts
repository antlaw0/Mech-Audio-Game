interface StatusPart {
  slot: string
  part: {
    partId: string
    name: string
    online: boolean
    integrity: number
    maxIntegrity: number
  }
}

export interface MechStatus {
  stats: {
    maxEP: number
    maxHeat: number
    totalWeight: number
    cargoWeight: number
    ratedLoad: number
    totalPDEF: number
    totalEDEF: number
  }
  parts: StatusPart[]
  health: number
  maxHealth: number
  energy: number
  energyState: string
  regen: number
  heat: number
  heatState: string
  movement: string
  mobilityType: string
  loadState: string
  lift: number | null
  flightOnline: boolean
  flightLoadAllowed: boolean
  weapon: string
  readiness: string
  magazine: string | null
  ammo: number
  locked: boolean
  target: string
  selection: string | null
}

const value = (n: number, unit = '') => Number.isFinite(n) ? n.toFixed(1) + unit : 'unavailable'
const gauge = (current: number, limit: number) => value(current) + ' of ' + value(limit)
const slotName = (slot: string) => slot.replace(/([a-z])([A-Z0-9])/g, '$1 $2')

// Format only resolved values. Never infer load limits or defenses from the visible parts.
export function describeMechStatus(s: MechStatus): Record<'Condition' | 'Resources' | 'Mobility' | 'Defense' | 'Combat', string[]> {
  const { stats } = s
  const issues: string[] = []
  for (const { slot, part } of s.parts) {
    const label = slotName(slot)
    if (part.partId.startsWith('placeholder.')) {
      issues.push(label + (part.name.endsWith(' Empty') ? ' empty' : ' unavailable'))
    } else if (!part.online || part.integrity <= 0) {
      issues.push(label + ' offline, integrity ' + gauge(part.integrity, part.maxIntegrity))
    } else if (!Number.isFinite(part.integrity) || !(part.maxIntegrity > 0)) {
      issues.push(label + ' integrity unavailable')
    } else if (part.integrity < part.maxIntegrity) {
      issues.push(label + ' damaged, integrity ' + gauge(part.integrity, part.maxIntegrity))
    }
  }
  const ground = stats.ratedLoad > 0
    ? value(stats.ratedLoad, ' kg') + ', ' + s.loadState
    : 'unavailable'
  const lift = s.lift === null || !(s.lift > 0) ? 'unavailable'
    : value(s.lift, ' kg') + (!s.flightOnline ? ', offline' : s.flightLoadAllowed ? ', within limit' : ', over limit')
  return {
    Condition: [
      'Health ' + gauge(s.health, s.maxHealth),
      ...(issues.length ? issues : ['No subsystem faults reported'])
    ],
    Resources: [
      'Energy ' + gauge(s.energy, stats.maxEP) + ', ' + s.energyState,
      'Energy regeneration ' + value(s.regen, ' per second'),
      'Heat ' + gauge(s.heat, stats.maxHeat) + ', ' + s.heatState,
      'Ammo resource ' + value(s.ammo)
    ],
    Mobility: [
      'Movement ' + s.movement,
      'Ground mobility ' + (s.mobilityType === 'Placeholder' ? 'unavailable' : s.mobilityType),
      'Total weight ' + value(stats.totalWeight, ' kg'),
      'Cargo weight ' + value(stats.cargoWeight, ' kg'),
      'Ground rated load ' + ground,
      'Flight lift capacity ' + lift
    ],
    Defense: [
      'Physical defense ' + value(stats.totalPDEF),
      'Energy defense ' + value(stats.totalEDEF)
    ],
    Combat: [
      'Weapon ' + s.weapon + ', ' + s.readiness,
      ...(s.magazine === null ? [] : ['Magazine ' + s.magazine]),
      s.locked ? 'Target lock engaged' : 'Manual control',
      'Target ' + (s.target || 'unavailable'),
      ...(s.locked ? ['Selected subsystem ' + slotName(s.selection ?? 'General')] : [])
    ]
  }
}
