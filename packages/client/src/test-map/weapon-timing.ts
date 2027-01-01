import { minigunSpinUpMs } /* mechanical timing */ from '../data/weapons/timing.js'
import { resolveReloadDefinition } /* shared resolver */ from '../systems/weapons/reload.js'
import type { WeaponReloadDefinition } /* reload timeline */ from './types.js'
/** Match minigun_spinUp.ogg without making combat wait on audio playback. */
export function createMinigunSpool() {
  let startedAt: number | null = null
  return {
    spinning(nowMs: number): boolean {
      return startedAt !== null && nowMs - startedAt < minigunSpinUpMs
    }, // end read-only spin state
    ready(nowMs: number): boolean {
      startedAt ??= nowMs
      return nowMs - startedAt >= minigunSpinUpMs
    }, // end readiness check
    reset(): void {
      startedAt = null
    } // end reset
  } // end spool controls
} // end createMinigunSpool

export async function prepareReload<T>(
  timeline: readonly ({ type: 'pause' } /* pause */ | { type: 'audio'; soundPath: string } /* clip */)[],
  servoPath: string,
  loadClip: (path: string) => Promise<T | null>,
  loadServo: (path: string) => Promise<T | null>
) {
  const paths = new Set<string>()
  for (const segment of timeline) {
    if (segment.type === 'audio') paths.add(segment.soundPath)
  } // end unique clip collection
  const [servo, entries] = await Promise.all([
    loadServo(servoPath),
    Promise.all(Array.from(paths, async path => [path, await loadClip(path)] as const))
  ])
  return { servo, clips: new Map(entries) } // end prepared reload
} // end prepareReload

export function createPistolReloadDefinition(laser: boolean): WeaponReloadDefinition {
  return resolveReloadDefinition({ id:laser ? 'basic.laser-pistol' : 'basic.pistol' } /* existing helper API */)
} // createPistolReloadDefinition
