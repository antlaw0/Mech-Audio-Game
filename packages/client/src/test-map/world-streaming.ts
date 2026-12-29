import type { TerrainCache } from './terrain-cache.js'
import type { TerrainChunk } from './scene-layout.js'
import type { SpriteObject } from './types.js'
import { getChunkDistance, toChunkCoordinate, toChunkKey } from './chunk-coordinates.js'

export type WorldChunkState = 'unloaded' | 'dormant' | 'active'

export interface WorldStreamingConfig {
  chunkSize: number
  activeRadiusChunks: number
  dormantRadiusChunks: number
  maxActivationsPerFrame: number
  maxTransitionsPerFrame: number
}

export interface WorldStreamingDiagnostics {
  chunkSize: number
  observerChunk: { x: number; y: number }
  activeChunkCount: number
  dormantChunkCount: number
  unloadedChunkCount: number
  resources: {
    resident: number, limit: number, prefetch: number, pending: number, retiring: number,
    installed: number, evicted: number, peakMs: number
  } // end resources
  frameTransitions: number
  frameActivationMs: number
  frameCounters: {
    simulatedAiCount: number
    renderedEntityCount: number
    projectileUpdateCount: number
    audioEmitterCount: number
    targetRefinementCount: number
    effectUpdateCount: number
  }
  pipeline: {
    raycastCount: number
    audioNodeCount: number
    drawCalls: number
  }
}

interface TerrainHooks {
  cache: TerrainCache
  install: (chunk: TerrainChunk) => void
  remove: (key: string) => void
  visible: (active: string[], dormant: string[]) => void
  budgetMs: number
} // end TerrainHooks

interface MutableFrameCounters {
  simulatedAiCount: number
  renderedEntityCount: number
  projectileUpdateCount: number
  audioEmitterCount: number
  targetRefinementCount: number
  effectUpdateCount: number
}

interface MutablePipelineCounters {
  raycastCount: number
  audioNodeCount: number
  drawCalls: number
}

export interface WorldStreamingManager {
  beginFrame: () => void
  update: (playerX: number, playerY: number) => boolean
  getChunkStateAt: (x: number, y: number) => WorldChunkState
  isInSimulationRange: (x: number, y: number) => boolean
  isPositionActive: (x: number, y: number) => boolean
  getActiveChunkKeys: () => string[]
  getDormantChunkKeys: () => string[]
  getDiagnostics: () => WorldStreamingDiagnostics
  recordSimulatedAi: (count: number) => void
  recordRenderedEntities: (count: number) => void
  recordProjectileUpdates: (count: number) => void
  recordAudioEmitters: (count: number) => void
  recordTargetRefinements: (count: number) => void
  recordEffectUpdates: (count: number) => void
  recordRaycasts: (count: number) => void
  recordAudioNodes: (count: number) => void
  recordDrawCalls: (count: number) => void
}

const DEFAULT_CHUNK_SIZE = 32
const DEFAULT_ACTIVE_RADIUS_CHUNKS = 2
const DEFAULT_DORMANT_RADIUS_CHUNKS = 4
const DEFAULT_MAX_ACTIVATIONS_PER_FRAME = 2
const DEFAULT_MAX_TRANSITIONS_PER_FRAME = 10

export function createWorldStreamingManager(args: {
  terrain?: TerrainHooks
  mapData?: Uint8Array
  sprites?: SpriteObject[]
  mapWidth: number
  mapHeight: number
  config?: Partial<WorldStreamingConfig>
}): WorldStreamingManager {
  const config: WorldStreamingConfig = {
    chunkSize: Math.max(8, Math.floor(args.config?.chunkSize ?? DEFAULT_CHUNK_SIZE)),
    activeRadiusChunks: Math.max(0, Math.floor(args.config?.activeRadiusChunks ?? DEFAULT_ACTIVE_RADIUS_CHUNKS)),
    dormantRadiusChunks: Math.max(
      Math.max(1, Math.floor(args.config?.activeRadiusChunks ?? DEFAULT_ACTIVE_RADIUS_CHUNKS)),
      Math.floor(args.config?.dormantRadiusChunks ?? DEFAULT_DORMANT_RADIUS_CHUNKS)
    ),
    maxActivationsPerFrame: Math.max(1, Math.floor(args.config?.maxActivationsPerFrame ?? DEFAULT_MAX_ACTIVATIONS_PER_FRAME)),
    maxTransitionsPerFrame: Math.max(1, Math.floor(args.config?.maxTransitionsPerFrame ?? DEFAULT_MAX_TRANSITIONS_PER_FRAME))
  }

  const cols = Math.ceil(args.mapWidth / config.chunkSize)
  const rows = Math.ceil(args.mapHeight / config.chunkSize)
  const hooks = args.terrain
  const radius = config.dormantRadiusChunks
  const workingRadius = hooks ? radius + 1 : radius
  const limit = (2 * workingRadius + 1) ** 2 + 24
  const loaded = new Set<string>()
  const active = new Set<string>()
  const dormant = new Set<string>()
  let desired: Array<{ key: string, distance: number, ahead: number }> = []
  let retire: string[] = []
  let observerChunkX = -1
  let observerChunkY = -1
  let settled = false
  let installed = 0
  let evicted = 0
  let pending = 0
  let peak = 0

  const replan = (x: number, y: number): void => {
    const dx = observerChunkX < 0 ? 0 : Math.sign(x - observerChunkX)
    const dy = observerChunkY < 0 ? 0 : Math.sign(y - observerChunkY)
    observerChunkX = x
    observerChunkY = y
    desired = []
    const extra = hooks ? 1 : 0
    const reach = workingRadius + extra
    for (let j = Math.max(0, y - reach); j <= Math.min(rows - 1, y + reach); j++) {
      for (let i = Math.max(0, x - reach); i <= Math.min(cols - 1, x + reach); i++) {
        const distance = getChunkDistance(x, y, i, j)
        const ahead = (i - x) * dx + (j - y) * dy
        if (distance > workingRadius && (ahead < reach || Math.abs((i - x) * dy - (j - y) * dx) > 2)) continue
        desired.push({ key: toChunkKey(i, j), distance, ahead })
      } // end columns
    } // end rows
    desired.sort((a, b) => a.distance - b.distance || b.ahead - a.ahead)
    const keys = desired.map(item => item.key)
    hooks?.cache.plan(keys)
    const wanted = new Set(keys)
    // A small trailing strip absorbs direction reversals without repeating BVH builds.
    const trailing: string[] = []
    retire = []
    for (const key of loaded) {
      if (wanted.has(key)) continue
      const [i, j] = key.split(',').map(Number)
      if (hooks && getChunkDistance(x, y, i!, j!) <= reach) trailing.push(key)
      else retire.push(key)
    } // end prior residents
    retire.push(...trailing.slice(Math.max(0, limit - desired.length)))
    active.clear()
    dormant.clear()
    pending = 0
    for (const item of desired) {
      if (loaded.has(item.key)) publish(item.key, item.distance)
      else pending++
    } // end already prepared
    settled = false
  } // end replan

  const publish = (key: string, distance: number): void => {
    if (distance <= config.activeRadiusChunks) active.add(key)
    else if (distance <= radius) dormant.add(key)
  } // end publish


  let frameTransitions = 0
  let frameActivationMs = 0

  const frameCounters: MutableFrameCounters = {
    simulatedAiCount: 0,
    renderedEntityCount: 0,
    projectileUpdateCount: 0,
    audioEmitterCount: 0,
    targetRefinementCount: 0,
    effectUpdateCount: 0
  }

  const pipelineCounters: MutablePipelineCounters = {
    raycastCount: 0,
    audioNodeCount: 0,
    drawCalls: 0
  }

  const beginFrame = (): void => {
    frameTransitions = 0
    frameActivationMs = 0
    frameCounters.simulatedAiCount = 0
    frameCounters.renderedEntityCount = 0
    frameCounters.projectileUpdateCount = 0
    frameCounters.audioEmitterCount = 0
    frameCounters.targetRefinementCount = 0
    frameCounters.effectUpdateCount = 0
    pipelineCounters.raycastCount = 0
    pipelineCounters.audioNodeCount = 0
    pipelineCounters.drawCalls = 0
  }

  const update = (playerX: number, playerY: number): boolean => {
    const x = Math.max(0, Math.min(cols - 1, toChunkCoordinate(playerX, config.chunkSize)))
    const y = Math.max(0, Math.min(rows - 1, toChunkCoordinate(playerY, config.chunkSize)))
    const moved = x !== observerChunkX || y !== observerChunkY
    if (settled && !moved) return false
    const start = performance.now()
    if (moved) replan(x, y)
    let changed = moved
    const deadline = start + (hooks?.budgetMs ?? Infinity)
    let work = 0
    let activations = 0
    const room = () => work < config.maxTransitionsPerFrame && (work === 0 || performance.now() < deadline)
    const removeOne = (): void => {
      const key = retire.pop()!
      hooks?.remove(key)
      hooks?.cache.release(key)
      loaded.delete(key)
      evicted++
      work++
    } // end eviction

    // At capacity guarantee a slot for the observer even on repeated long teleports.
    if (loaded.size >= limit && retire.length) removeOne()
    if (pending) hooks?.cache.pump()
    for (const item of desired) {
      if (!pending || (item.distance !== 0 && !room())) break
      if (loaded.has(item.key)) continue
      const near = item.distance <= config.activeRadiusChunks
      if (near && activations >= config.maxActivationsPerFrame) continue
      if (loaded.size >= limit) break
      if (hooks) {
        const data = hooks.cache.take(item.key, item.distance === 0)
        if (!data) continue
        hooks.install(data)
      } // end terrain installation
      loaded.add(item.key)
      publish(item.key, item.distance)
      if (near) activations++
      if (item.distance <= radius) changed = true
      pending--
      installed++
      work++
    } // end load queue
    while (retire.length && room()) removeOne()
    settled = !pending && !retire.length
    if (changed) hooks?.visible([...active], [...dormant])
    frameTransitions += work
    frameActivationMs += performance.now() - start
    peak = Math.max(peak, frameActivationMs)
    return changed
  } // end update

  const getChunkStateAt = (x: number, y: number): WorldChunkState => {
    const key = toChunkKey(toChunkCoordinate(x, config.chunkSize), toChunkCoordinate(y, config.chunkSize))
    return active.has(key) ? 'active' : dormant.has(key) ? 'dormant' : 'unloaded'
  } // end getChunkStateAt

  const isPositionActive = (x: number, y: number): boolean => getChunkStateAt(x, y) === 'active'
  const getDiagnostics = (): WorldStreamingDiagnostics => {
    const activeChunkCount = active.size
    const dormantChunkCount = dormant.size
    const unloadedChunkCount = cols * rows - activeChunkCount - dormantChunkCount


    return {
      chunkSize: config.chunkSize,
      observerChunk: { x: observerChunkX, y: observerChunkY },
      activeChunkCount,
      dormantChunkCount,
      unloadedChunkCount,
      resources: {
        resident: loaded.size, limit, pending, retiring: retire.length, installed, evicted, peakMs: peak,
        prefetch: loaded.size - active.size - dormant.size - retire.length
      }, // end resource counters
      frameTransitions,
      frameActivationMs,
      frameCounters: {
        simulatedAiCount: frameCounters.simulatedAiCount,
        renderedEntityCount: frameCounters.renderedEntityCount,
        projectileUpdateCount: frameCounters.projectileUpdateCount,
        audioEmitterCount: frameCounters.audioEmitterCount,
        targetRefinementCount: frameCounters.targetRefinementCount,
        effectUpdateCount: frameCounters.effectUpdateCount
      },
      pipeline: {
        raycastCount: pipelineCounters.raycastCount,
        audioNodeCount: pipelineCounters.audioNodeCount,
        drawCalls: pipelineCounters.drawCalls
      }
    }
  }

  return {
    beginFrame,
    update,
    getChunkStateAt,
    // Projectiles can use analytic collision while nearby BVHs are pending.
    isInSimulationRange: (x, y) => x >= 0 && y >= 0 && x < args.mapWidth && y < args.mapHeight &&
      getChunkDistance(observerChunkX, observerChunkY, toChunkCoordinate(x, config.chunkSize),
        toChunkCoordinate(y, config.chunkSize)) <= radius,
    isPositionActive,
    getActiveChunkKeys: () => [...active],
    getDormantChunkKeys: () => [...dormant],
    getDiagnostics,
    recordSimulatedAi: (count: number) => { frameCounters.simulatedAiCount += Math.max(0, Math.floor(count)) },
    recordRenderedEntities: (count: number) => { frameCounters.renderedEntityCount += Math.max(0, Math.floor(count)) },
    recordProjectileUpdates: (count: number) => { frameCounters.projectileUpdateCount += Math.max(0, Math.floor(count)) },
    recordAudioEmitters: (count: number) => { frameCounters.audioEmitterCount += Math.max(0, Math.floor(count)) },
    recordTargetRefinements: (count: number) => { frameCounters.targetRefinementCount += Math.max(0, Math.floor(count)) },
    recordEffectUpdates: (count: number) => { frameCounters.effectUpdateCount += Math.max(0, Math.floor(count)) },
    recordRaycasts: (count: number) => { pipelineCounters.raycastCount += Math.max(0, Math.floor(count)) },
    recordAudioNodes: (count: number) => { pipelineCounters.audioNodeCount = Math.max(0, Math.floor(count)) },
    recordDrawCalls: (count: number) => { pipelineCounters.drawCalls = Math.max(0, Math.floor(count)) }
  }
}
