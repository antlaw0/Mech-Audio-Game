let frames = 0
let elapsed = 0
let worst = 0
let stalls = 0

export function reportTiming(message: string): void {
  if (location.origin !== 'http://localhost:3000' || location.hash !== '#timing') return
  void fetch('http://127.0.0.1:31337/timing', {
    method: 'POST', body: message, credentials: 'omit'
  } /* local timing sample */).catch(() => undefined)
} // end reportTiming

export function createFrameProbe(send: (message: string) => void) {
  let start = 0
  let last = 0
  let end = 0
  let active = false
  let complete = false
  const phases = new Map<string, number>()

  function begin(now: number, enabled: boolean): void {
    if (enabled && complete && now - start > 50) {
      let detail = 'stallMs=' + Math.round(now - start) + ' workMs=' + Math.round(end - start)
        + ' betweenMs=' + Math.round(now - end)
      for (const [name, ms] of phases) detail += ' ' + name + '=' + ms.toFixed(1)
      send(detail)
    } // end report previous callback and gap
    complete = false
    active = enabled
    start = last = now
  } // end begin

  function mark(name: string, now?: number): void {
    if (!active) return
    const time = now ?? performance.now()
    phases.set(name, time - last)
    last = time
  } // end mark

  function finish(now?: number): void {
    if (!active) return
    mark('render', now)
    end = last
    complete = true
    active = false
  } // end finish

  return { begin, mark, finish } // end probe
} // end createFrameProbe

export const frameProbe = createFrameProbe(reportTiming)
let previousActive = false
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    previousActive = false
    frameProbe.begin(0, false)
  }) // end visibility reset
  if (location.origin === 'http://localhost:3000' && location.hash === '#timing'
      && typeof PerformanceObserver !== 'undefined'
      && PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
    const observer = new PerformanceObserver(list => {
      if (!previousActive || document.hidden) return
      for (const entry of list.getEntries()) {
        reportTiming(describeBrowserFrame(entry as PerformanceEntry & BrowserFrame))
      } // end browser frames
    }) // end performance observer
    observer.observe({ type: 'long-animation-frame' } /* local monitoring only */)
  } // end optional browser timing
} // end browser setup

interface BrowserFrame {
  duration: number
  blockingDuration: number
  scripts: readonly {
    duration: number
    sourceURL: string
    sourceFunctionName: string
    invoker: string
  }[] // end script attribution
} // end BrowserFrame

// Classify locally. Do not log arbitrary URLs, callback names or input details.
export function describeBrowserFrame(frame: BrowserFrame): string {
  let longest = 0
  let category = 'unattributed'
  for (const script of frame.scripts) {
    if (script.duration <= longest) continue
    longest = script.duration
    if (/\/(tone|standardized-audio-context|automation-events)\b/i.test(script.sourceURL)) category = 'audio'
    else if (script.sourceFunctionName === 'gameLoop') category = 'gameLoop'
    else if (/message/i.test(script.invoker)) category = 'message'
    else if (/timeout|interval/i.test(script.invoker)) category = 'timer'
    else category = 'other'
  } // end longest script selection
  return 'browserMs=' + Math.round(frame.duration) + ' blockingMs=' + Math.round(frame.blockingDuration)
    + ' longestScriptMs=' + Math.round(longest) + ' source=' + category
} // end describeBrowserFrame

export function measureFrame(ms: number, paused: boolean): void {
  const enabled = location.hash === '#timing' && !paused && !document.hidden
  frameProbe.begin(enabled ? performance.now() : 0, enabled)
  const continuous = previousActive && enabled
  previousActive = enabled
  if (!continuous || ms <= 0) return
  frames++
  elapsed += ms
  worst = Math.max(worst, ms)
  if (ms > 50) stalls++
  if (elapsed >= 2000) {
    reportTiming('fps=' + (frames * 1000 / elapsed).toFixed(1) + ' worstMs=' + Math.round(worst) + ' over50ms=' + stalls)
    frames = elapsed = worst = stalls = 0
  } // end sampling window
} // end measureFrame
