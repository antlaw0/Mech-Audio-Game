import { getExposedSubsystems, getTargetLayout } /* authored layouts */ from './target-layout.js'
import type { TargetLayoutEntity, TargetLayoutId, TargetLayoutNode } /* topology */ from './target-layout.js'

// The grid is viewed from the firing direction. Positive lateral distance is pilot right.
export const HALF_HEIGHT = 0.6
export function componentOffset(node: TargetLayoutNode, radius: number) {
  return { side: node.gridX * radius * 0.65, up: (1 - node.gridY) * HALF_HEIGHT * 0.6 } // end offset
} // end componentOffset

export function selectedOffset(target: TargetLayoutEntity, radius: number, selected: string | null) {
  const node = selected && getExposedSubsystems(target).find(part => part.nodeId === selected)
  return node ? componentOffset(node, radius) : { side: 0, up: 0 } // end general aim
} // end selectedOffset

export interface ImpactOffset {
  side: number
  up: number
} // end ImpactOffset

// Intersect the entire horizontal step with the body cylinder, including vertical bounds.
// Classify at the aim plane so an oblique hit is independent of the simulation tick.
export function traceBody(dx: number, dy: number, dz: number, cos: number, sin: number,
  slope: number, limit: number, radius: number, padding = 0) {
  const along = dx * cos + dy * sin
  const side = dx * sin - dy * cos
  const chordSquared = (radius + padding) ** 2 - side ** 2
  if (chordSquared < 0) return null
  const half = Math.sqrt(chordSquared)
  let near = Math.max(0, along - half)
  let far = Math.min(limit, along + half)
  if (near > far) return null
  if (Math.abs(slope) < 1e-8) {
    if (Math.abs(dz) > HALF_HEIGHT) return null
  } else {
    const center = dz / slope
    const span = HALF_HEIGHT / Math.abs(slope)
    near = Math.max(near, center - span)
    far = Math.min(far, center + span)
    if (near > far) return null
  } // end vertical bounds
  return { distance: near, side, up: slope * along - dz } // end body intersection
} // end traceBody

export class EnemyComponents {
  readonly disabled = new Set<string>()
  private readonly damage = new Map<string, number>()
  readonly capacity: number
  readonly center: string
  private readonly nodes: TargetLayoutNode[]
  speed = 1
  attackRate = 1
  sensorRange = 1

  constructor(readonly layoutId: TargetLayoutId, readonly maxHp: number, readonly radius: number) {
    this.nodes = getExposedSubsystems(this)
    this.center = getTargetLayout(this)!.defaultNode
    // External parts fail before the hull. Damage still reduces total HP exactly once.
    this.capacity = Math.max(1, Math.ceil(maxHp * 0.25))
  } // end constructor

  integrity(id: string, hullHp: number): number {
    const fraction = id === this.center ? hullHp / this.maxHp : (this.capacity - (this.damage.get(id) ?? 0)) / this.capacity
    return Math.max(0, Math.ceil(100 * Math.min(1, fraction) - 1e-9))
  } // end integrity

  hit(offset: ImpactOffset, amount: number): string {
    let nearest = this.center
    let best = Infinity
    for (const part of this.nodes) {
      const position = componentOffset(part, this.radius)
      const error = ((offset.side - position.side) / this.radius) ** 2 + ((offset.up - position.up) / HALF_HEIGHT) ** 2
      if (error < best) {
        nearest = part.nodeId
        best = error
      } // end nearest part
    } // end exposed parts
    if (nearest === this.center || this.disabled.has(nearest)) return this.center
    const total = (this.damage.get(nearest) ?? 0) + amount
    this.damage.set(nearest, total)
    if (total < this.capacity) return nearest
    this.disabled.add(nearest)
    const type = this.nodes.find(part => part.nodeId === nearest)?.partType
    switch (type) {
      case 'leg': case 'track': case 'wheel': case 'rotor':
        this.speed *= 0.5
        break
      case 'head': case 'sensor':
        this.sensorRange *= 0.5
        break
      case 'turret':
        this.attackRate = 0
        break
      case 'arm': case 'shoulder': case 'wing':
        this.attackRate *= 0.5
        break
    } // end subsystem consequence
    return nearest
  } // end hit
} // end EnemyComponents
