import { getAdjacentSubsystem, getExposedSubsystems, getTargetLayout } /* authored grid */ from './target-layout.js'
import type { TargetLayoutDirection, TargetLayoutEntity } /* layout types */ from './target-layout.js'

export type AimCommand = TargetLayoutDirection | 'general'

export function navigateSubsystem(
  target: TargetLayoutEntity,
  selected: string | null,
  command: AimCommand,
  unavailable: ReadonlySet<string> = new Set()
): string | null {
  if (command === 'general') return null
  const layout = getTargetLayout(target)
  if (!layout) return null
  const exposed = getExposedSubsystems(target).filter(node => !unavailable.has(node.nodeId))
  const current = layout.nodes.find(node => node.nodeId === (selected ?? layout.defaultNode))
  if (!current) return null
  if (selected && !exposed.includes(current)) {
    return exposed.find(node => node.nodeId === (current.destroyedFallbackNode ?? layout.fallbackNode))?.nodeId ?? null
  } // end invalid selection
  const next = getAdjacentSubsystem(target, current.nodeId, command)
  if (next && exposed.includes(next)) return next.nodeId
  // From general, a direction with no neighbor selects the central part.
  return exposed.includes(current) ? current.nodeId : null
} // end navigateSubsystem

export function describeSelection(node: string | null, target: { health?: number; maxHealth?: number } /* whole enemy */): string {
  const label = node?.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2') ?? 'General targeting'
  if (target.health === undefined || !target.maxHealth) return label
  const percent = Math.max(0, Math.min(100, Math.ceil(100 * target.health / target.maxHealth)))
  return label + '. Enemy health ' + percent + ' percent.'
} // end describeSelection
