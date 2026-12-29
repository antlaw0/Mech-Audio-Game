import { toChunkKey } from './chunk-coordinates.js'
import { MAP_HEIGHT, MAP_WIDTH } from './constants.js'
import type { SpriteObject } from './types.js'

interface SceneWallSpan {
  colStart: number
  colEnd: number
  rowStart: number
  rowEnd: number
} // end interface SceneWallSpan

interface RectArea {
  colStart: number
  colEnd: number
  rowStart: number
  rowEnd: number
} // end interface RectArea

interface CityDistrictSpec {
  colStart: number
  rowStart: number
  width: number
  height: number
  avenueWidth: number
  buildingSize: number
  streetWidth: number
} // end interface CityDistrictSpec

export type PoiCategory = 'cities' | 'towns' | 'outposts' | 'other'

export interface NavigationPoi {
  id: string
  name: string
  category: PoiCategory
  x: number
  y: number
} // end interface NavigationPoi

const CITY_DISTRICTS: CityDistrictSpec[] = [
  {
    colStart: 120,
    rowStart: 120,
    width: 250,
    height: 240,
    avenueWidth: 16,
    buildingSize: 20,
    streetWidth: 14
  },
  {
    colStart: 640,
    rowStart: 620,
    width: 230,
    height: 220,
    avenueWidth: 14,
    buildingSize: 18,
    streetWidth: 12
  }
]

const TEST_TOWN_DISTRICT: CityDistrictSpec = {
  colStart: 780,
  rowStart: 210,
  width: 110,
  height: 96,
  avenueWidth: 8,
  buildingSize: 10,
  streetWidth: 6
}

// Navigation targets sit on clear western avenues.
const expansion = [
  { id: 'iron-gate', name: 'Iron Gate', category: 'cities', x: 1320, y: 380, width: 290, height: 250, buildingSize: 22 },
  { id: 'southwatch', name: 'Southwatch', category: 'outposts', x: 360, y: 1380, width: 120, height: 130, buildingSize: 16 },
  { id: 'relay-nine', name: 'Relay Nine', category: 'outposts', x: 1760, y: 930, width: 116, height: 120, buildingSize: 12 },
  { id: 'red-basin', name: 'Red Basin', category: 'towns', x: 1250, y: 1640, width: 194, height: 182, buildingSize: 14 }
] as const
const ALL_URBAN_DISTRICTS: CityDistrictSpec[] = [...CITY_DISTRICTS, TEST_TOWN_DISTRICT,
  ...expansion.map(site => ({
    colStart: site.x - 7, rowStart: site.y - site.height / 2, width: site.width, height: site.height,
    avenueWidth: 14, buildingSize: site.buildingSize, streetWidth: 12
  })) // end districts
]

const NOVA_CITY_CENTER = {
  x: CITY_DISTRICTS[0]!.colStart + CITY_DISTRICTS[0]!.width / 2,
  y: CITY_DISTRICTS[0]!.rowStart + CITY_DISTRICTS[0]!.height / 2
}

const TEST_TOWN_CENTER = {
  x: TEST_TOWN_DISTRICT.colStart + TEST_TOWN_DISTRICT.width / 2,
  y: TEST_TOWN_DISTRICT.rowStart + TEST_TOWN_DISTRICT.height / 2
}

const RADIO_STATION_ALPHA = {
  x: 566,
  y: 178
}

export const TEST_MAP_NAVIGATION_POIS: NavigationPoi[] = [
  ...expansion,
  {
    id: 'nova-city',
    name: 'NovaCity',
    category: 'cities',
    x: NOVA_CITY_CENTER.x,
    y: NOVA_CITY_CENTER.y
  },
  {
    id: 'test-town',
    name: 'Test Town',
    category: 'towns',
    x: TEST_TOWN_CENTER.x,
    y: TEST_TOWN_CENTER.y
  },
  {
    id: 'radio-station-alpha',
    name: 'Radio Station Alpha',
    category: 'other',
    x: RADIO_STATION_ALPHA.x,
    y: RADIO_STATION_ALPHA.y
  }
]

const DENSE_FOREST_AREA: RectArea = {
  colStart: 700,
  colEnd: 930,
  rowStart: 120,
  rowEnd: 360
}

const PLAYER_SAFE_AREA: RectArea = {
  colStart: 465,
  colEnd: 535,
  rowStart: 465,
  rowEnd: 535
}

const RANDOM_SEED = 0x5eeda11

function setCell(mapData: Uint8Array, col: number, row: number, value: number): void {
  if (col >= 0 && col < MAP_WIDTH && row >= 0 && row < MAP_HEIGHT) {
    mapData[row * MAP_WIDTH + col] = value
  } // end if in bounds
} // end function setCell

function fillWallRect(mapData: Uint8Array, span: SceneWallSpan): void {
  for (let row = span.rowStart; row <= span.rowEnd; row += 1) {
    for (let col = span.colStart; col <= span.colEnd; col += 1) {
      setCell(mapData, col, row, 1)
    } // end for each wall col
  } // end for each wall row
} // end function fillWallRect

function isPointInRect(x: number, y: number, area: RectArea): boolean {
  return x >= area.colStart && x <= area.colEnd && y >= area.rowStart && y <= area.rowEnd
} // end function isPointInRect

function createSeededRandom(seed: number) {
  let state = seed >>> 0

  const next = () => {
    state += 0x6d2b79f5
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  } // end function seeded random generator
  return Object.assign(next, { checkpoint: () => state >>> 0 })
} // end function createSeededRandom

function createCityWallSpans(): SceneWallSpan[] {
  const spans: SceneWallSpan[] = []

  for (const district of ALL_URBAN_DISTRICTS) {
    const innerColStart = district.colStart + district.avenueWidth
    const innerColEnd = district.colStart + district.width - district.avenueWidth - 1
    const innerRowStart = district.rowStart + district.avenueWidth
    const innerRowEnd = district.rowStart + district.height - district.avenueWidth - 1
    const step = district.buildingSize + district.streetWidth

    for (let row = innerRowStart; row + district.buildingSize - 1 <= innerRowEnd; row += step) {
      for (let col = innerColStart; col + district.buildingSize - 1 <= innerColEnd; col += step) {
        spans.push({
          colStart: col,
          colEnd: col + district.buildingSize - 1,
          rowStart: row,
          rowEnd: row + district.buildingSize - 1
        })
      } // end for each city block col
    } // end for each city block row
  } // end for each city district

  return spans
} // end function createCityWallSpans

function isInsideAnyUrbanDistrict(x: number, y: number): boolean {
  return ALL_URBAN_DISTRICTS.some((district) => {
    const districtArea: RectArea = {
      colStart: district.colStart,
      colEnd: district.colStart + district.width - 1,
      rowStart: district.rowStart,
      rowEnd: district.rowStart + district.height - 1
    }

    return isPointInRect(x, y, districtArea)
  })
} // end function isInsideAnyUrbanDistrict

export function isInsideUrbanDistrictAtPosition(x: number, y: number): boolean {
  return isInsideAnyUrbanDistrict(x, y)
} // end function isInsideUrbanDistrictAtPosition

// Keep the original scenery random sequence independent of expansion dimensions.
const originalExtent = 1000
function createRockSprites(random: () => number): SpriteObject[] {
  const sprites: SpriteObject[] = []
  const maxAttempts = 1400
  const targetCount = 230

  for (let attempts = 0; attempts < maxAttempts && sprites.length < targetCount; attempts += 1) {
    const x = 2 + random() * (originalExtent - 4)
    const y = 2 + random() * (originalExtent - 4)

    if (isPointInRect(x, y, PLAYER_SAFE_AREA)) {
      continue
    } // end if inside player safe area

    if (isInsideAnyUrbanDistrict(x, y)) {
      continue
    } // end if inside city district

    sprites.push({ x, y, type: 'rock', radius: 0.45 })
  } // end for each random rock attempt

  return sprites
} // end function createRockSprites

function visitForestStrip(random: () => number, first: number, last: number, row: number, sprites?: SpriteObject[]): void {
  for (let col = first; col <= last; col += 4) {
    if (random() < 0.2) continue
    const x = col + (random() - 0.5) * 1.5
    const y = row + (random() - 0.5) * 1.5
    sprites?.push({ x, y, type: 'tree', radius: 0.35 })
  } // end tree candidates
} // end visitForestStrip

function createForestSprites(random: () => number): SpriteObject[] {
  const sprites: SpriteObject[] = []
  for (let row = DENSE_FOREST_AREA.rowStart + 2; row <= DENSE_FOREST_AREA.rowEnd - 2; row += 4) {
    visitForestStrip(random, DENSE_FOREST_AREA.colStart + 2, DENSE_FOREST_AREA.colEnd - 2, row, sprites)
  } // end rows
  return sprites
} // end createForestSprites

function createSparseOpenAreaTrees(random: () => number): SpriteObject[] {
  const sprites: SpriteObject[] = []
  const maxAttempts = 1600
  const targetCount = 140

  for (let attempts = 0; attempts < maxAttempts && sprites.length < targetCount; attempts += 1) {
    const x = 6 + random() * (originalExtent - 12)
    const y = 6 + random() * (originalExtent - 12)

    if (isPointInRect(x, y, PLAYER_SAFE_AREA) || isPointInRect(x, y, DENSE_FOREST_AREA)) {
      continue
    } // end if blocked by reserved area

    if (isInsideAnyUrbanDistrict(x, y)) {
      continue
    } // end if blocked by town

    sprites.push({ x, y, type: 'tree', radius: 0.35 })
  } // end for each sparse tree attempt

  return sprites
} // end function createSparseOpenAreaTrees

export function createSceneMapData(): Uint8Array {
  const mapData = new Uint8Array(MAP_WIDTH * MAP_HEIGHT)
  const cityWallSpans = createCityWallSpans()

  for (let col = 0; col < MAP_WIDTH; col += 1) {
    setCell(mapData, col, 0, 1)
    setCell(mapData, col, MAP_HEIGHT - 1, 1)
  } // end for map width boundaries

  for (let row = 0; row < MAP_HEIGHT; row += 1) {
    setCell(mapData, 0, row, 1)
    setCell(mapData, MAP_WIDTH - 1, row, 1)
  } // end for map height boundaries

  for (const span of cityWallSpans) {
    fillWallRect(mapData, span)
  } // end for each city wall span

  return mapData
} // end function createSceneMapData

export function createSceneSprites(): SpriteObject[] {
  const random = createSeededRandom(RANDOM_SEED)
  const result = [...createForestSprites(random), ...remainingSprites(random)]
  for (let y = 0; y < MAP_HEIGHT; y += TERRAIN_SIZE) {
    for (let x = 0; x < MAP_WIDTH; x += TERRAIN_SIZE) addFrontierScenery(x, y, result)
  } // end overview rows
  return result
} // end createSceneSprites

function remainingSprites(random: () => number): SpriteObject[] {
  const sparseTrees = createSparseOpenAreaTrees(random)
  const rocks = createRockSprites(random)
  const landmarks: SpriteObject[] = [
    {
      x: RADIO_STATION_ALPHA.x,
      y: RADIO_STATION_ALPHA.y,
      type: 'pillar',
      radius: 0.62
    }
  ]

  return [...sparseTrees, ...rocks, ...landmarks]
} // end remainingSprites

export const TERRAIN_SIZE = 32

function addFrontierScenery(left: number, top: number, sprites: SpriteObject[]): void {
  if (left + TERRAIN_SIZE <= originalExtent && top + TERRAIN_SIZE <= originalExtent) return
  const random = createSeededRandom(RANDOM_SEED ^ Math.imul(left, 73856093) ^ Math.imul(top, 19349663))
  const wooded = (left >= 1024 && left < 1248 && top >= 512 && top < 864)
    || (top >= 1152 && top < 1504 && left >= 608 && left < 960)
    || (left >= 1600 && top >= 1440 && top < 1792)
  const count = wooded ? 16 : Math.floor(random() * 3)
  for (let i = 0; i < count; i++) {
    const x = left + 2 + (i % 4) * 8 + random() * 4
    const y = top + 2 + Math.floor(i / 4) * 8 + random() * 4
    if ((x < originalExtent && y < originalExtent) || isInsideAnyUrbanDistrict(x, y)) continue
    const tree = wooded || random() < 0.45
    sprites.push({ x, y, type: tree ? 'tree' : 'rock', radius: tree ? 0.35 : 0.45 })
  } // end scenery
} // end addFrontierScenery

export interface TerrainChunk {
  key: string
  blocks: Array<{ x: number, y: number, width: number, depth: number, boundary: boolean }>
  sprites: SpriteObject[]
} // end TerrainChunk

// Each forest strip starts at an exact checkpoint in the original random sequence.
// This keeps authored locations stable regardless of the order cells are requested.
export function createTerrainSource() {
  const spans = createCityWallSpans()
  const random = createSeededRandom(RANDOM_SEED)
  const strips = new Map<string, Array<{ row: number, first: number, last: number, seed: number }>>()
  for (let row = DENSE_FOREST_AREA.rowStart + 2; row <= DENSE_FOREST_AREA.rowEnd - 2; row += 4) {
    for (let first = DENSE_FOREST_AREA.colStart + 2; first <= DENSE_FOREST_AREA.colEnd - 2;) {
      const cx = Math.floor(first / TERRAIN_SIZE)
      const key = toChunkKey(cx, Math.floor(row / TERRAIN_SIZE))
      const last = Math.min((cx + 1) * TERRAIN_SIZE - 1, DENSE_FOREST_AREA.colEnd - 2)
      const entries = strips.get(key) ?? []
      entries.push({ row, first, last, seed: random.checkpoint() })
      strips.set(key, entries)
      visitForestStrip(random, first, last, row)
      first += (Math.floor((last - first) / 4) + 1) * 4
    } // end strip checkpoints
  } // end forest rows

  // Only the sparse authored placements are indexed globally. Dense trees are regenerated.
  const placements = new Map<string, SpriteObject[]>()
  for (const sprite of remainingSprites(random)) {
    const key = toChunkKey(Math.floor(sprite.x / TERRAIN_SIZE), Math.floor(sprite.y / TERRAIN_SIZE))
    const list = placements.get(key) ?? []
    list.push(sprite)
    placements.set(key, list)
  } // end placement index

  return (key: string): TerrainChunk => {
    const [cx, cy] = key.split(',').map(Number)
    const left = cx! * TERRAIN_SIZE
    const top = cy! * TERRAIN_SIZE
    const right = Math.min(MAP_WIDTH, left + TERRAIN_SIZE)
    const bottom = Math.min(MAP_HEIGHT, top + TERRAIN_SIZE)
    const blocks: TerrainChunk['blocks'] = []
    const sprites: SpriteObject[] = []
    const clip = (x0: number, y0: number, x1: number, y1: number, boundary: boolean): void => {
      const x = Math.max(left, x0)
      const y = Math.max(top, y0)
      const width = Math.min(right, x1) - x
      const depth = Math.min(bottom, y1) - y
      if (width > 0 && depth > 0) blocks.push({ x, y, width, depth, boundary })
    } // end clipping
    clip(0, 0, MAP_WIDTH, 1, true)
    clip(0, MAP_HEIGHT - 1, MAP_WIDTH, MAP_HEIGHT, true)
    clip(0, 1, 1, MAP_HEIGHT - 1, true)
    clip(MAP_WIDTH - 1, 1, MAP_WIDTH, MAP_HEIGHT - 1, true)
    for (const span of spans) {
      clip(span.colStart, span.rowStart, span.colEnd + 1, span.rowEnd + 1, false)
    } // end buildings
    for (const strip of strips.get(key) ?? []) {
      visitForestStrip(createSeededRandom(strip.seed), strip.first, strip.last, strip.row, sprites)
    } // end trees
    sprites.push(...(placements.get(key) ?? []))
    addFrontierScenery(left, top, sprites)
    return { key, blocks, sprites } // end local terrain
  } // end read
} // end createTerrainSource
