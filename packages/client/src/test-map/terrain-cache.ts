import { createTerrainSource, type TerrainChunk } from './scene-layout.js'

export interface TerrainWorker {
  postMessage: (keys: string[]) => void
  onmessage: ((event: MessageEvent<TerrainChunk[]>) => void) | null
  onerror: ((event: ErrorEvent) => unknown) | null
  terminate: () => void
} // end TerrainWorker

export function createTerrainCache(worker?: TerrainWorker, now: () => number = () => performance.now()) {
  const generate = createTerrainSource()
  const resident = new Map<string, TerrainChunk>()
  const ready = new Map<string, TerrainChunk>()
  // A placement probe, a long shot or a teleport may precede the background reply.
  // These entries never activate simulation, allocate graphics or pin a collision mesh.
  const probes = new Map<string, TerrainChunk>()
  let wanted = new Set<string>()
  let inFlight: string[] = []
  let sent = 0
  let generated = 0
  let misses = 0
  let failures = 0
  const fallback = (): void => {
    worker?.terminate()
    worker = undefined
    inFlight = []
    failures++
  } // end fallback
  if (worker) {
    worker.onerror = fallback
    worker.onmessage = event => {
      if (!worker) return
      for (const chunk of event.data) {
        if (!wanted.has(chunk.key) || resident.has(chunk.key)) continue
        ready.set(chunk.key, chunk)
        generated++
      } // end valid replies
      inFlight = []
    } // end worker response
  } // end setup

  const read = (key: string): TerrainChunk => {
    const cached = resident.get(key) ?? ready.get(key) ?? probes.get(key)
    if (cached) return cached
    const chunk = generate(key)
    if (probes.size >= 16) probes.delete(probes.keys().next().value!)
    probes.set(key, chunk)
    misses++
    return chunk
  } // end read

  return {
    read,
    plan(keys: string[]) {
      wanted = new Set(keys)
      for (const key of ready.keys()) {
        if (!wanted.has(key)) ready.delete(key)
      } // end stale results
    }, // end plan
    pump() {
      if (!worker) return
      if (inFlight.length && now() - sent > 1500) fallback()
      if (!worker || inFlight.length || ready.size >= 16) return
      for (const key of wanted) {
        if (!resident.has(key) && !ready.has(key) && !probes.has(key)) inFlight.push(key)
        if (inFlight.length === 12) break
      } // end bounded request
      if (!inFlight.length) return
      sent = now()
      try {
        worker.postMessage(inFlight)
      } catch { // unavailable worker
        fallback()
      } // end dispatch
    }, // end pump
    take(key: string, immediate: boolean): TerrainChunk | undefined {
      if (!immediate && worker && !ready.has(key) && !probes.has(key)) return undefined
      const chunk = read(key)
      ready.delete(key)
      probes.delete(key)
      resident.set(key, chunk)
      return chunk
    }, // end take
    release(key: string) {
      resident.delete(key)
    }, // end release
    report() {
      return { mode: worker ? 'worker' : 'local', resident: resident.size, queued: inFlight.length,
        ready: ready.size, probes: probes.size, generated, misses, failures } // end counters
    }, // end report
    dispose() {
      worker?.terminate()
      worker = undefined
      wanted.clear()
      inFlight = []
      ready.clear()
      probes.clear()
      resident.clear()
    } // end dispose
  } // end cache
} // end createTerrainCache

export type TerrainCache = ReturnType<typeof createTerrainCache>
