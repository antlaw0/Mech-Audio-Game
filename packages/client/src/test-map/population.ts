import { MAP_HEIGHT, MAP_WIDTH } from './constants.js'
import { TERRAIN_SIZE } from './scene-layout.js'
import type { EnemyId } from './enemies/enemyTypes.js'

const zoneSize = TERRAIN_SIZE * 4
const roster = ['tank', 'bruiser', 'striker', 'brute', 'tank', 'helicopter'] as const
export interface Encounter {
  key: string
  x: number
  y: number
  type: EnemyId
} // end Encounter

// Each home slot is spent on first successful spawn, even after pursuit or death.
function nearby(x: number, y: number): Encounter[] {
  const result: Encounter[] = []
  const cx = Math.floor(x / zoneSize)
  const cy = Math.floor(y / zoneSize)
  for (let row = Math.max(0, cy - 1); row <= cy + 1 && row * zoneSize < MAP_HEIGHT; row++) {
    for (let col = Math.max(0, cx - 1); col <= cx + 1 && col * zoneSize < MAP_WIDTH; col++) {
      let seed = Math.imul(row + 17, 73856093) ^ Math.imul(col + 41, 19349663)
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 4294967296
      } // end zone random
      const count = random() < 0.5 ? 2 : 3
      for (let slot = 0; slot < count; slot++) {
        const px = col * zoneSize + 8 + random() * (zoneSize - 16)
        const py = row * zoneSize + 8 + random() * (zoneSize - 16)
        const type = roster[Math.floor(random() * roster.length)]!
        if (Math.hypot(px - 200, py - 500) < 100) continue
        result.push({ key: col + ',' + row + '/' + slot, x: px, y: py, type })
      } // end slots
    } // end columns
  } // end rows
  return result
} // end nearby

export function createPopulation() {
  const spent = new Set<string>()
  let current = ''
  let candidates: Encounter[] = []
  let cursor = 0
  let wait = 0
  return {
    snapshot: () => [...spent],
    restore(keys: readonly string[]) {
      spent.clear()
      for (const key of keys) spent.add(key)
      current = ''
      candidates = []
      wait = 0
    }, // end restore
    get count() { return spent.size }, // end count
    update(seconds: number, x: number, y: number, spawn: (entry: Encounter) => boolean) {
      wait -= seconds
      if (wait > 0) return
      wait = 0.25
      const key = Math.floor(x / zoneSize) + ',' + Math.floor(y / zoneSize)
      if (key !== current) {
        current = key
        candidates = nearby(x, y).filter(entry => !spent.has(entry.key))
        cursor = 0
      } // end zone change
      for (let i = 0; i < candidates.length; i++) {
        const index = cursor++ % candidates.length
        const entry = candidates[index]!
        const distance = Math.hypot(entry.x - x, entry.y - y)
        if (distance < 60 || distance > 118) continue
        if (spawn(entry)) {
          spent.add(entry.key)
          candidates.splice(index, 1)
        } // end accepted spawn
        break
      } // end bounded scan
    } // end update
  } // end population
} // end createPopulation
