import { defaultReload, reloadDirectory, reloadProfiles, servoLoop, type ReloadStep } /* timings */ from '../../data/weapons/timing.js'
import type { WeaponReloadDefinition } /* runtime */ from '../../test-map/types.js'

export function validateProfile(id:string, steps:readonly ReloadStep[]): void {
  if (!steps.some(step => 'clip' in step)) throw Error(id + ': missing reload clip')
  let total = 0
  for (const [index,step] of steps.entries()) {
    const location = id + ' step ' + (index + 1)
    const pause = 'pauseMs' in step
    const duration = pause ? step.pauseMs : step.spanMs
    if (!Number.isSafeInteger(duration) || duration < 0 || (duration === 0 && (pause || steps.length !== 1 || step.pitch !== undefined))) {
      throw Error(location + ': invalid duration in ms')
    } // zero only for a single unmodulated clip
    total += duration
    if (!Number.isSafeInteger(total)) throw Error(location + ': timing overflow')
    if ((pause || step.pitch !== undefined) && !Number.isFinite(step.pitch)) throw Error(location + ': invalid pitch')
    if (!pause && !/^[a-zA-Z0-9_-]+\.ogg$/.test(step.clip)) throw Error(location + ': invalid reload filename')
  } // steps
} // validateProfile

export function resolveReloadDefinition(part: { id:string; reloadSound?:string } /* catalog fields */): WeaponReloadDefinition {
  const override = part.reloadSound?.trim()
  const profile = Object.prototype.hasOwnProperty.call(reloadProfiles,part.id) ? reloadProfiles[part.id] : undefined
  const result: WeaponReloadDefinition = { timeline:[], servoLoopSoundPath:servoLoop, servoEffects:[] } // no shared arrays
  if (override || !profile) {
    result.timeline.push({ type:'audio',soundPath:reloadDirectory + (override || defaultReload) } /* catalog override or fallback */)
    return result
  } // single clip
  validateProfile(part.id,profile)
  let cursor = 0
  for (const step of profile) {
    const end = cursor + ('pauseMs' in step ? step.pauseMs : step.spanMs)
    result.timeline.push('pauseMs' in step
      ? { type:'pause', durationMs:step.pauseMs } // wait
      : { type:'audio', soundPath:reloadDirectory + step.clip } /* whole clip */)
    if (step.pitch !== undefined) {
      result.servoEffects.push({ type:'pitch', startMs:cursor, endMs:end, magnitude:step.pitch } /* pitch window */)
    } // optional pitch
    cursor = end
  } // timeline
  return result
} // resolveReloadDefinition
