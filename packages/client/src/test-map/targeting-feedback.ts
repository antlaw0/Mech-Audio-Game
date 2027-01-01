/** Signed offsets in radians. Positive yaw points right, positive pitch points down. */
export function targetingCue(yaw: number, pitch: number, ready: boolean) {
  const horizontal = Math.atan2(Math.sin(yaw), Math.cos(yaw))
  const degrees = Math.hypot(horizontal, pitch) * 180 / Math.PI
  const pan = Math.tanh(horizontal * 5)
  const elevation = -Math.tanh(pitch * 7)
  const frequency = 440 * Math.pow(2, elevation * 0.75)
  const interval = 0.18 + 0.62 * degrees / (degrees + 8)
  return { degrees, pan, frequency, interval, ready } // end cue
} // end targetingCue

export type TargetingCue = ReturnType<typeof targetingCue>

export function weaponReadiness(state: {
  busy: boolean
  reloading: boolean
  cooling: boolean
  overheated: boolean
  online: boolean
  empty: boolean
  energyLow: boolean
  guiding: boolean
  spinning: boolean
} /* firing constraints */) {
  if (state.busy) return 'Melee dash'
  if (!state.online) return 'Weapon offline'
  if (state.overheated) return 'Overheated'
  if (state.reloading) return 'Reloading'
  if (state.empty) return 'Empty'
  if (state.energyLow) return 'Low energy'
  if (state.guiding) return 'Waiting for missile guidance'
  if (state.cooling) return 'Recovering'
  if (state.spinning) return 'Spinning up'
  return 'Ready'
} // end weaponReadiness

// Drop missed beats after a stall. Do not queue pulses during warnings or reloads.
export function advancePulse(elapsed: number, delta: number, cue: TargetingCue | null, warning: boolean) {
  if (!cue?.ready || warning) return { elapsed: 0, play: false } // end muted
  const next = elapsed + Math.max(0, delta)
  return next >= cue.interval ? { elapsed: 0, play: true } /* one pulse */
    : { elapsed: next, play: false } // end wait
} // end advancePulse
