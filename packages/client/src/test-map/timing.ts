import type { WeaponReloadDefinition } from './types.js'

export const tickMs = 1000 / 60
export function createSimulationClock() {
  let remainder = 0
  let ticks = 0
  return {
    reset() {
      remainder = 0
    }, // end reset
    advance(elapsedMs: number, scale: number, step: (nowMs: number, present: boolean, frameSeconds: number) => void) {
      const accepted = Math.min(250, Math.max(0, elapsedMs))
      remainder += accepted * scale
      // Browser timestamps can alternate between 16.6 and 16.7 ms. Carry the
      // small timing debt forward so rounding never adds time over a session.
      const due = Math.max(0, Math.floor((remainder + 0.15) / tickMs))
      const count = Math.min(15, due)
      remainder -= due * tickMs
      for (let i = 1; i <= count; i++) {
        step(++ticks * tickMs, i === count, count * tickMs / 1000)
      } // end fixed steps
      return { count, dropped: Math.max(0, elapsedMs - accepted) * scale + (due - count) * tickMs } // end step results
    } // end advance
  } // end clock
} // end createSimulationClock

// Milliseconds from the shipped Ogg granule durations. Keep gameplay independent of decoding.
const clipMs: Record<string, number> = {
  'pistol_reload_pt1.ogg': 308.844,
  'pistol_reload_pt2.ogg': 414.104,
  'rifle_reload_pt1.ogg': 526.463,
  'rifle_reload_pt2.ogg': 1088.617,
  'rifle_reload_pt3.ogg': 731.474,
  'shotgun_reload.ogg': 524.807,
  'sniper_reload.ogg': 743.039,
  'reload.ogg': 743.039,
  'rocket_reload.ogg': 1500,
  'assault_reload.ogg': 2250,
  'pistol_reload.ogg': 743.039,
  'reloadCannon_pt1.ogg': 431.521,
  'reloadCannon_pt2.ogg': 1167.563,
  'rifle_reload_2_pt1.ogg': 389.615,
  'rifle_reload_2_pt2.ogg': 960.204,
  'rifle_reload_2a_pt1.ogg': 374.172,
  'rifle_reload_2a_pt2.ogg': 859.297,
  'reloadCannon.ogg': 2000
} // end clip durations

export function reloadPlan(definition: WeaponReloadDefinition) {
  let duration = 0
  const clips: Array<{ path: string, start: number, end: number }> = []
  for (const segment of definition.timeline) {
    if (segment.type === 'pause') {
      duration += Math.max(0, segment.durationMs)
    } else { // sound
      const path = segment.soundPath
      const start = duration
      duration += clipMs[path.split('/').pop() ?? ''] ?? 743.039
      clips.push({ path, start, end: duration })
    } // end segment
  } // end timeline
  return { duration, clips } // end plan
} // end reloadPlan

export function frameStats(samples: readonly number[]) {
  const sorted = [...samples].sort((a, b) => a - b)
  const mean = samples.reduce((sum, value) => sum + value, 0) / Math.max(1, samples.length)
  const percentile = (p: number) => sorted[Math.ceil(samples.length * p) - 1] ?? 0
  return { mean, fps: mean > 0 ? 1000 / mean : 0, p95: percentile(.95), p99: percentile(.99) } // end statistics
} // end frameStats

export function createProfiler() {
  const frames: number[] = []
  const totals = new Map<string, number>()
  let callbacks = 0
  let measuredMs = 0
  let start = 0
  let draws = 0
  let dropped = 0
  let steps = 0
  let fps = 0
  let elapsed = 0
  let submissions = 0
  return {
    get fps() { return fps }, // end fps
    begin(ms: number) {
      start = performance.now()
      // Keep a bounded window for percentiles and lifetime totals until explicit reset.
      frames[callbacks % 3600] = ms
      callbacks++
      measuredMs += ms
      elapsed += ms
    }, // end begin
    add(name: string, ms: number) {
      totals.set(name, (totals.get(name) ?? 0) + ms)
    }, // end add
    mark(name: string) {
      const now = performance.now()
      this.add(name, now - start)
      start = now
    }, // end mark
    draw() {
      draws++
      submissions++
    }, // end draw
    finish(count: number, lost: number) {
      steps += count
      dropped += lost
      if (elapsed >= 500) {
        fps = 1000 * submissions / elapsed
        elapsed = submissions = 0
      } // end fps sample
    }, // end finish
    reset() {
      callbacks = measuredMs = 0
      frames.length = 0
      totals.clear()
      steps = dropped = draws = elapsed = submissions = fps = 0
    }, // end reset
    report() {
      const s = frameStats(frames)
      const n = Math.max(1, callbacks)
      const rate = measuredMs > 0 ? 1000 / measuredMs : 0
      return [
        'Gameplay callbacks ' + callbacks + ', callback FPS ' + (callbacks * rate).toFixed(1) + ', 3D FPS ' + (draws * rate).toFixed(1),
        'Frame ms average ' + (measuredMs / n).toFixed(2) + ', last ' + frames.length + ' frames p95 ' + s.p95.toFixed(2) + ', p99 ' + s.p99.toFixed(2),
        'Simulation ticks ' + steps + ', discarded simulation ms ' + dropped.toFixed(2),
        ...Array.from(totals, ([key, value]) => key + ' ms per callback ' + (value / n).toFixed(3))
      ]
    } // end report
  } // end profiler
} // end createProfiler
