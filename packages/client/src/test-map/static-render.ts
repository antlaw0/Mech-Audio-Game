import type { TerrainChunk } from './scene-layout.js'
import * as THREE from 'three'
import { toChunkKey } from './chunk-coordinates.js'
import type { SpriteObject } from './types.js'

export interface WallBlock {
  x: number
  y: number
  width: number
  depth: number
  boundary: boolean
} // end WallBlock

// Merge equal horizontal runs vertically. Never bridge a street, material or chunk edge.
export function wallBlocks(map: Uint8Array, width: number, height: number, left: number, top: number, size: number): WallBlock[] {
  const result: WallBlock[] = []
  const right = Math.min(width, left + size)
  const bottom = Math.min(height, top + size)
  const previous: Array<WallBlock | undefined> = []
  for (let y = top; y < bottom; y++) {
    const row = y * width
    const edge = y === 0 || y === height - 1
    let x = left
    while (x < right) {
      const start = x++
      if (!map[row + start]) continue
      const boundary = edge || start === 0 || start === width - 1
      while (x < right && map[row + x] && (edge || x === width - 1) === boundary) x++
      const prior = previous[start - left]
      if (prior && prior.y + prior.depth === y && prior.width === x - start && prior.boundary === boundary) {
        prior.depth++
      } else { // new run
        const block = { x: start, y, width: x - start, depth: 1, boundary } // end block
        result.push(block)
        previous[start - left] = block
      } // end vertical merge
    } // end columns
  } // end rows
  return result
} // end wallBlocks

interface StaticOptions {
  scene: THREE.Scene
  width: number
  height: number
  chunkSize: number
  wallHeight: number
  readTerrain?: (key: string) => TerrainChunk
  mapData?: Uint8Array
  sprites?: SpriteObject[]
  wall: THREE.Mesh
  boundary: THREE.Mesh
  makeSprite: (sprite: SpriteObject) => THREE.Object3D
} // end StaticOptions

export function createStaticRenderer(options: StaticOptions) {
  const { scene, chunkSize, wall, boundary, wallHeight, width, height } = options
  const scenery = new Map<string, SpriteObject[]>()
  for (const sprite of options.sprites ?? []) {
    const key = toChunkKey(Math.floor(sprite.x / chunkSize), Math.floor(sprite.y / chunkSize))
    const list = scenery.get(key)
    if (list) list.push(sprite)
    else scenery.set(key, [sprite])
  } // end scenery index

  const prototypes = new Map<string, THREE.Mesh[]>()
  const resident = new Map<string, THREE.InstancedMesh[]>()
  const spare = new Map<string, THREE.InstancedMesh[]>()
  const templates = new Set<THREE.Mesh>([wall, boundary])
  const transform = new THREE.Matrix4()
  const build = (key: string): THREE.InstancedMesh[] => {
    const [cx, cy] = key.split(',').map(Number)
    const data = options.readTerrain?.(key)
    const blocks = data?.blocks ?? wallBlocks(options.mapData!, width, height, cx! * chunkSize, cy! * chunkSize, chunkSize)
    const batches = new Map<THREE.Mesh, THREE.Matrix4[]>()
    const add = (mesh: THREE.Mesh, matrix: THREE.Matrix4): void => {
      let instances = batches.get(mesh)
      if (!instances) {
        instances = []
        batches.set(mesh, instances)
      } // end first instance
      instances.push(matrix.clone())
    } // end add
    for (const block of blocks) {
      transform.makeScale(block.width, 1, block.depth)
      transform.setPosition(block.x + block.width / 2, wallHeight / 2, block.y + block.depth / 2)
      add(block.boundary ? boundary : wall, transform)
    } // end wall runs
    for (const sprite of data?.sprites ?? scenery.get(key) ?? []) {
      const id = sprite.type + '/' + sprite.radius
      let parts = prototypes.get(id)
      if (!parts) {
        const prototype = options.makeSprite(sprite)
        prototype.updateMatrixWorld(true)
        const meshes: THREE.Mesh[] = []
        prototype.traverse(part => {
          if (part instanceof THREE.Mesh) {
            meshes.push(part)
            templates.add(part)
          } // end mesh
        }) // end traverse
        prototypes.set(id, meshes)
        parts = meshes
      } // end prototype
      for (const part of parts) {
        add(part, transform.makeTranslation(sprite.x, 0, sprite.y).multiply(part.matrixWorld))
      } // end parts
    } // end decorations
    const output: THREE.InstancedMesh[] = []
    for (const [mesh, matrices] of batches) {
      const batch = new THREE.InstancedMesh(mesh.geometry, mesh.material, matrices.length)
      matrices.forEach((matrix, index) => batch.setMatrixAt(index, matrix))
      batch.computeBoundingSphere()
      batch.matrixAutoUpdate = false
      batch.matrixWorldAutoUpdate = false
      output.push(batch)
    } // end batches
    return output
  } // end build

  const setVisible = (active: readonly string[], dormant: readonly string[]): void => {
    const wanted = new Set([...active, ...dormant])
    for (const [key, batches] of resident) {
      if (wanted.has(key)) continue
      for (const mesh of batches) scene.remove(mesh)
      resident.delete(key)
      spare.set(key, batches)
    } // end removal
    for (const key of wanted) {
      if (resident.has(key)) continue
      const batches = spare.get(key) ?? build(key)
      spare.delete(key)
      resident.set(key, batches)
      for (const mesh of batches) scene.add(mesh)
    } // end arrivals
    // Keep two recently crossed strips for quick reversals. Only instances own GPU buffers.
    while (spare.size > 18) {
      const key = spare.keys().next().value!
      for (const mesh of spare.get(key)!) mesh.dispose()
      spare.delete(key)
    } // end eviction
  } // end setVisible

  return {
    setVisible,
    stats() {
      let batches = 0
      let instances = 0
      for (const meshes of resident.values()) {
        batches += meshes.length
        for (const mesh of meshes) instances += mesh.count
      } // end resident counts
      return { chunks: resident.size, cached: spare.size, batches, instances } // end stats
    }, // end stats
    dispose() {
      for (const pool of [resident, spare]) {
        for (const meshes of pool.values()) {
          for (const mesh of meshes) {
            mesh.removeFromParent()
            mesh.dispose()
          } // end instances
        } // end chunks
        pool.clear()
      } // end pools
      const geometries = new Set<THREE.BufferGeometry>()
      const materials = new Set<THREE.Material>()
      for (const template of templates) {
        geometries.add(template.geometry)
        const items = Array.isArray(template.material) ? template.material : [template.material]
        for (const material of items) materials.add(material)
      } // end shared assets
      for (const geometry of geometries) geometry.dispose()
      for (const material of materials) material.dispose()
      templates.clear()
      prototypes.clear()
      scenery.clear()
    } // end dispose
  } // end renderer
} // end createStaticRenderer
