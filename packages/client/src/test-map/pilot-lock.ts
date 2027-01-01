/** Explicit pilot delegation state; independent of weapon-specific acquisition. */
export interface PilotLockState {
  targetId: number | null
  unavailableSeconds: number
} // end interface PilotLockState

export type PilotLockEvent = 'acquired' | 'released' | 'lost' | 'unavailable' | null

export function createPilotLockState(): PilotLockState {
  return { targetId: null, unavailableSeconds: 0 } // end initial pilot lock state
} // end function createPilotLockState

/** Never change target automatically. Briefly retain identity through obstruction/range loss. */
export function stepPilotLock(
  state: PilotLockState,
  toggle: boolean,
  candidateId: number | null,
  selectedExists: boolean,
  selectedVisible: boolean,
  deltaSeconds: number,
  retentionSeconds = 0.75
): PilotLockEvent {
  if (toggle) {
    if (state.targetId !== null) {
      state.targetId = null
      state.unavailableSeconds = 0
      return 'released'
    } // end if release requested
    if (candidateId === null) return 'unavailable'
    state.targetId = candidateId
    state.unavailableSeconds = 0
    return 'acquired'
  } // end if toggle requested
  if (state.targetId === null) return null
  state.unavailableSeconds = selectedVisible ? 0 : state.unavailableSeconds + Math.max(0, deltaSeconds)
  // Repeated fractional frame durations can fall just below the boundary at 120 Hz.
  if (!selectedExists || state.unavailableSeconds + 1e-9 >= retentionSeconds) {
    state.targetId = null
    state.unavailableSeconds = 0
    return 'lost'
  } // end if target lost
  return null
} // end function stepPilotLock

export function shortestAimError(current: number, desired: number): number {
  return Math.atan2(Math.sin(desired - current), Math.cos(desired - current))
} // end function shortestAimError

/** Bounded turn, with a final partial step to avoid oscillation. */
export function limitedAimStep(error: number, maximumStep: number): number {
  const limit = Math.max(0, maximumStep)
  return Math.max(-limit, Math.min(limit, error))
} // end function limitedAimStep
