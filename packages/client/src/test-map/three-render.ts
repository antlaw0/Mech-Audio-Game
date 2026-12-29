import type { TerrainChunk } from './scene-layout.js'
import { dynamicBatch } from './dynamic-batch.js'
import * as THREE from 'three'
import { MAP_HEIGHT, MAP_WIDTH } from './constants.js'
import { createStaticRenderer } from './static-render.js'
import { readGraphicsMode, renderScale, type GraphicsMode, type VisualMode } from './graphics-settings.js'
import type { Bullet, EnemyRender, MissileExplosionRender, Player, SpriteObject, CombatEnemyRender } from './types.js'
import { PLAYER_EYE_HEIGHT, WORLD_WALL_HEIGHT } from './world-collision.js'

interface ThreeRendererCreateArgs {
  canvas: HTMLCanvasElement
  canvasWidth: number
  canvasHeight: number
  readTerrain: (key: string) => TerrainChunk
  chunkSize?: number
} // end interface ThreeRendererCreateArgs

interface ThreeRenderFrameArgs {
  enemies: EnemyRender[]
  tanks: CombatEnemyRender[]
  bullets: Bullet[]
  missileExplosions: MissileExplosionRender[]
  player: Player
  muzzleFlashAlpha: number
  lockedTankId: number | null
  horizontalLockAngle: number
  verticalLockAngle: number
  deltaSeconds: number
} // end interface ThreeRenderFrameArgs

interface ThreeRenderSystem {
  performanceReport: () => string[]
  resetGpuTiming: () => void
  renderFrame: (args: ThreeRenderFrameArgs) => void
  resize: (canvasWidth: number, canvasHeight: number) => void
  setChunkVisibility: (activeChunkKeys: readonly string[], dormantChunkKeys: readonly string[]) => void
  submitMinigunTracer: (
    startX: number,
    startY: number,
    startZ: number,
    endX: number,
    endY: number,
    endZ: number,
    lifetimeSeconds?: number
  ) => void
  submitMinigunImpact: (
    x: number,
    y: number,
    z: number,
    size?: number,
    lifetimeSeconds?: number
  ) => void
  getDiagnostics: () => {
    drawCalls: number
    triangles: number
    activeTracers: number
    activeImpactEffects: number
    tracerPoolCapacity: number
    impactPoolCapacity: number
  }
  /** Add a pickup or container mesh to the world scene. The object's position must already be set. */
  addPickupMesh: (id: string, object: THREE.Object3D) => void
  /** Remove and dispose the pickup mesh for the given id (no-op if not found). */
  removePickupMesh: (id: string) => void
  /** Build and place a static world-space debug grid centered near the requested position. */
  setDebugGrid: (centerX: number, centerY: number, coverageMeters: number) => void
  /** Remove and dispose the current debug grid overlay, if any. */
  clearDebugGrid: () => void
  dispose: () => void
} // end interface ThreeRenderSystem

const DEFAULT_RENDER_CHUNK_SIZE = 32
const MINIGUN_TRACER_POOL_CAPACITY = 320
const MINIGUN_IMPACT_POOL_CAPACITY = 220
const DEBUG_GRID_ELEVATION_Y = 0.02

function disposeObject3DResources(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.InstancedMesh) child.dispose()
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose()
      const mats = Array.isArray(child.material) ? child.material : [child.material]
      for (const mat of mats) mat.dispose()
    }
  })
} // end function disposeObject3DResources

function createDebugGridOverlay(centerX: number, centerY: number, coverageMeters: number): THREE.Group {
  // Grid remains globally anchored to integer meters, then windowed around the requested center.
  const coverage = Math.max(1, Math.round(coverageMeters))
  const startX = Math.round(centerX - (coverage * 0.5))
  const startY = Math.round(centerY - (coverage * 0.5))
  const endX = startX + coverage
  const endY = startY + coverage

  const lineLengthX = Math.max(0.001, endX - startX)
  const lineLengthY = Math.max(0.001, endY - startY)
  const grid = new THREE.Group()
  grid.frustumCulled = false

  const layerDefs = [
    { color: 0x000000, thickness: 0.09, y: DEBUG_GRID_ELEVATION_Y + 0.000 },
    { color: 0xffd400, thickness: 0.056, y: DEBUG_GRID_ELEVATION_Y + 0.002 },
    { color: 0xffffff, thickness: 0.022, y: DEBUG_GRID_ELEVATION_Y + 0.004 }
  ] as const

  for (const layer of layerDefs) {
    const verticalGeometry = new THREE.BoxGeometry(layer.thickness, 0.003, lineLengthY)
    const horizontalGeometry = new THREE.BoxGeometry(lineLengthX, 0.003, layer.thickness)
    const material = new THREE.MeshBasicMaterial({
      color: layer.color,
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    })

    const vertical = new THREE.InstancedMesh(verticalGeometry, material, coverage + 1)
    const horizontal = new THREE.InstancedMesh(horizontalGeometry, material, coverage + 1)
    const matrix = new THREE.Matrix4()
    for (let i = 0; i <= coverage; i++) {
      vertical.setMatrixAt(i, matrix.makeTranslation(startX + i, layer.y, startY + lineLengthY / 2))
      horizontal.setMatrixAt(i, matrix.makeTranslation(startX + lineLengthX / 2, layer.y, startY + i))
    } // end grid lines
    grid.add(vertical, horizontal)
  } // end for each visual layer

  return grid
} // end function createDebugGridOverlay

function createTreeMesh(radius: number, segments: number): THREE.Group {
  const group = new THREE.Group()

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.24, radius * 0.3, 1.1, Math.min(10, segments)),
    new THREE.MeshStandardMaterial({ color: 0x4d3626, roughness: 0.95 })
  )
  trunk.position.y = 0.55
  group.add(trunk)

  const canopy = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 1.45, 1.6, segments),
    new THREE.MeshStandardMaterial({ color: 0x1f8d45, roughness: 0.92 })
  )
  canopy.position.y = 1.75
  group.add(canopy)

  return group
} // end function createTreeMesh

function createRockMesh(radius: number): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.DodecahedronGeometry(Math.max(0.2, radius)),
    new THREE.MeshStandardMaterial({ color: 0x6b7078, roughness: 0.98 })
  )
} // end function createRockMesh

function createPillarMesh(radius: number): THREE.Group {
  const group = new THREE.Group()

  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(Math.max(0.18, radius * 0.36), Math.max(0.22, radius * 0.44), 3.2, 16),
    new THREE.MeshStandardMaterial({ color: 0x8b9098, roughness: 0.62, metalness: 0.32 })
  )
  shaft.position.y = 1.6
  group.add(shaft)

  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(Math.max(0.24, radius * 0.5), Math.max(0.24, radius * 0.5), 0.35, 18),
    new THREE.MeshStandardMaterial({ color: 0xc2cad5, roughness: 0.46, metalness: 0.4 })
  )
  cap.position.y = 3.35
  group.add(cap)

  return group
} // end function createPillarMesh

function createTankExplosion(): THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> {
  const explosion = new THREE.Mesh(
    new THREE.SphereGeometry(0.65, 18, 16),
    new THREE.MeshBasicMaterial({
      color: 0xff9f37,
      transparent: true,
      opacity: 0,
      depthWrite: false
    })
  )
  return explosion
} // end createTankExplosion

function createMissileExplosionMesh(): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 16, 16),
    new THREE.MeshBasicMaterial({
      color: 0xffa74b,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  )
} // end function createMissileExplosionMesh

function createMissileTrailPuffs(): THREE.Group {
  const group = new THREE.Group()
  group.visible = false
  group.frustumCulled = false

  for (let puffIndex = 0; puffIndex < 16; puffIndex += 1) {
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 8, 8),
      new THREE.MeshBasicMaterial({
        color: 0xc8d0d8,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        depthTest: false
      })
    )
    puff.visible = false
    puff.renderOrder = 3
    group.add(puff)
  } // end for each trail puff

  return group
} // end function createMissileTrailPuffs

function syncPool<T extends THREE.Object3D>(
  targetCount: number,
  pool: T[],
  parent: THREE.Object3D,
  factory: () => T
): void {
  while (pool.length > targetCount + 8) {
    const unused = pool.pop()!
    unused.removeFromParent()
    disposeObject3DResources(unused)
  } // end trim spare effect pool
  while (pool.length < targetCount) {
    const obj = factory()
    obj.visible = false
    pool.push(obj)
    parent.add(obj)
  } // end while grow pool

  for (let i = 0; i < pool.length; i += 1) {
    const obj = pool[i]
    if (obj) {
      obj.visible = i < targetCount
    }
  } // end for each pooled object
} // end function syncPool

function toScreenPoint(vector: THREE.Vector3, width: number, height: number): { x: number; y: number } {
  return {
    x: (vector.x * 0.5 + 0.5) * width,
    y: (1 - (vector.y * 0.5 + 0.5)) * height
  }
} // end function toScreenPoint

function drawCornerBox(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number): void {
  const width = Math.max(4, right - left)
  const height = Math.max(4, bottom - top)
  const arm = Math.max(8, Math.min(width, height) * 0.24)

  ctx.beginPath()
  // top-left
  ctx.moveTo(left + arm, top)
  ctx.lineTo(left, top)
  ctx.lineTo(left, top + arm)
  // top-right
  ctx.moveTo(right - arm, top)
  ctx.lineTo(right, top)
  ctx.lineTo(right, top + arm)
  // bottom-left
  ctx.moveTo(left, bottom - arm)
  ctx.lineTo(left, bottom)
  ctx.lineTo(left + arm, bottom)
  // bottom-right
  ctx.moveTo(right, bottom - arm)
  ctx.lineTo(right, bottom)
  ctx.lineTo(right - arm, bottom)
  ctx.stroke()
} // end function drawCornerBox

function drawHudOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: THREE.PerspectiveCamera,
  tanks: CombatEnemyRender[],
  lockedTankId: number | null,
  horizontalLockAngleDegrees: number,
  verticalLockAngleDegrees: number
): void {
  ctx.clearRect(0, 0, width, height)

  const centerX = width * 0.5
  const centerY = height * 0.5

  // Center crosshair
  ctx.strokeStyle = 'rgba(0, 200, 255, 0.8)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(centerX - 8, centerY)
  ctx.lineTo(centerX + 8, centerY)
  ctx.moveTo(centerX, centerY - 8)
  ctx.lineTo(centerX, centerY + 8)
  ctx.stroke()

  // Lockbox is a HUD projection of world-space lock half-angles.
  const verticalFovRadians = THREE.MathUtils.degToRad(camera.fov)
  const verticalHalfFovRadians = verticalFovRadians * 0.5
  const horizontalHalfFovRadians = Math.atan(Math.tan(verticalHalfFovRadians) * camera.aspect)
  const horizontalHalfLockRadians = THREE.MathUtils.degToRad(Math.max(0, Math.min(89, horizontalLockAngleDegrees)))
  const verticalHalfLockRadians = THREE.MathUtils.degToRad(Math.max(0, Math.min(89, verticalLockAngleDegrees)))
  const horizontalCoverage = horizontalHalfFovRadians <= 0
    ? 0
    : Math.max(0, Math.min(1, Math.tan(horizontalHalfLockRadians) / Math.tan(horizontalHalfFovRadians)))
  const verticalCoverage = verticalHalfFovRadians <= 0
    ? 0
    : Math.max(0, Math.min(1, Math.tan(verticalHalfLockRadians) / Math.tan(verticalHalfFovRadians)))
  const lockWidth = Math.max(4, width * horizontalCoverage)
  const lockHeight = Math.max(4, height * verticalCoverage)
  const lockLeft = centerX - lockWidth * 0.5
  const lockTop = centerY - lockHeight * 0.5
  const lockRight = centerX + lockWidth * 0.5
  const lockBottom = centerY + lockHeight * 0.5
  ctx.strokeStyle = 'rgba(0, 180, 255, 0.35)'
  ctx.lineWidth = 1
  ctx.strokeRect(lockLeft, lockTop, lockWidth, lockHeight)

  if (lockedTankId === null) {
    return
  } // end if no lock target

  const lockedTank = tanks.find((tank) => tank.id === lockedTankId && tank.alive)
  if (!lockedTank) {
    return
  } // end if locked tank unavailable

  const hitboxHalfHeight = 0.6
  const hitboxCenterY = lockedTank.height + 0.5
  const hitboxTop = hitboxCenterY + hitboxHalfHeight
  const hitboxBottom = hitboxCenterY - hitboxHalfHeight
  const r = Math.max(0.08, lockedTank.radius)

  const corners = [
    new THREE.Vector3(lockedTank.x - r, hitboxTop, lockedTank.y - r),
    new THREE.Vector3(lockedTank.x + r, hitboxTop, lockedTank.y - r),
    new THREE.Vector3(lockedTank.x - r, hitboxTop, lockedTank.y + r),
    new THREE.Vector3(lockedTank.x + r, hitboxTop, lockedTank.y + r),
    new THREE.Vector3(lockedTank.x - r, hitboxBottom, lockedTank.y - r),
    new THREE.Vector3(lockedTank.x + r, hitboxBottom, lockedTank.y - r),
    new THREE.Vector3(lockedTank.x - r, hitboxBottom, lockedTank.y + r),
    new THREE.Vector3(lockedTank.x + r, hitboxBottom, lockedTank.y + r)
  ]

  const projected = corners
    .map((corner) => corner.clone().project(camera))
    .filter((point) => point.z >= -1 && point.z <= 1)

  if (projected.length === 0) {
    return
  } // end if not visible

  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  for (const point of projected) {
    const screen = toScreenPoint(point, width, height)
    minX = Math.min(minX, screen.x)
    maxX = Math.max(maxX, screen.x)
    minY = Math.min(minY, screen.y)
    maxY = Math.max(maxY, screen.y)
  } // end for each projected point

  if (!isFinite(minX) || !isFinite(maxX) || !isFinite(minY) || !isFinite(maxY)) {
    return
  } // end if invalid screen bounds

  const minBoxSize = 14
  if (maxX - minX < minBoxSize) {
    const pad = (minBoxSize - (maxX - minX)) * 0.5
    minX -= pad
    maxX += pad
  } // end if too narrow
  if (maxY - minY < minBoxSize) {
    const pad = (minBoxSize - (maxY - minY)) * 0.5
    minY -= pad
    maxY += pad
  } // end if too short

  ctx.strokeStyle = 'rgba(255, 220, 0, 0.95)'
  ctx.lineWidth = 2
  drawCornerBox(ctx, minX, minY, maxX, maxY)
} // end function drawHudOverlay

// Keep simulation and pickup registration usable without a WebGL context.
export function createThreeRenderSystem(args: ThreeRendererCreateArgs) {
  let mode = readGraphicsMode()
  let previous: VisualMode = mode === 'audio' ? 'standard' : mode
  let backend: ThreeRenderSystem | undefined
  let active: readonly string[] = []
  let dormant: readonly string[] = []
  let grid: [number, number, number] | undefined
  let failure = ''
  const pickups = new Map<string, THREE.Object3D>()
  const size = (width: number, height: number): void => {
    args.canvasWidth = width
    args.canvasHeight = height
    args.canvas.style.width = width + 'px'
    args.canvas.style.height = height + 'px'
    backend?.resize(width, height)
  } // end size
  size(args.canvasWidth, args.canvasHeight)
  const changeMode = (next: GraphicsMode): void => {
    if (mode !== next) {
      backend?.dispose()
      backend = undefined
    } // end release previous renderer
    mode = next
    failure = ''
    if (mode === 'audio') {
      // Clear stale pixels while retaining the focusable gameplay surface.
      args.canvas.width = 1
      args.canvas.height = 1
      return
    } // end audio only
    previous = mode
    if (backend) return
    try {
      backend = createBackend(args, mode)
    } catch (error) { // failed WebGL initialization
      mode = 'audio'
      failure = 'WebGL unavailable. Audio mode is active.'
      console.warn(failure, error)
      return
    } // end initialization
    backend.setChunkVisibility(active, dormant)
    for (const [id, mesh] of pickups) backend.addPickupMesh(id, mesh)
    if (grid) backend.setDebugGrid(...grid)
  } // end changeMode
  changeMode(mode)
  return {
    get enabled() { return !!backend }, // end enabled
    get mode() { return mode }, // end mode
    get status() { return failure || 'Graphics mode ' + mode }, // end status
    changeMode,
    toggle(enabled: boolean) {
      changeMode(enabled ? previous : 'audio')
    }, // end toggle
    resize: size,
    setChunkVisibility(a: readonly string[], d: readonly string[]) {
      active = a
      dormant = d
      backend?.setChunkVisibility(a, d)
    }, // end visibility
    renderFrame(frame: ThreeRenderFrameArgs) { backend?.renderFrame(frame) }, // end frame
    submitMinigunTracer(...values: Parameters<ThreeRenderSystem['submitMinigunTracer']>) {
      backend?.submitMinigunTracer(...values)
    }, // end tracer
    submitMinigunImpact(...values: Parameters<ThreeRenderSystem['submitMinigunImpact']>) {
      backend?.submitMinigunImpact(...values)
    }, // end impact
    addPickupMesh(id: string, mesh: THREE.Object3D) {
      if (pickups.has(id)) return
      pickups.set(id, mesh)
      backend?.addPickupMesh(id, mesh)
    }, // end pickup
    removePickupMesh(id: string) {
      const mesh = pickups.get(id)
      if (!mesh) return
      if (backend) backend.removePickupMesh(id)
      else disposeObject3DResources(mesh)
      pickups.delete(id)
    }, // end remove
    setDebugGrid(x: number, y: number, coverage: number) {
      grid = [x, y, coverage]
      backend?.setDebugGrid(...grid)
    }, // end set grid
    clearDebugGrid() {
      grid = undefined
      backend?.clearDebugGrid()
    }, // end clear grid
    resetGpuTiming() { backend?.resetGpuTiming() }, // end reset
    getDiagnostics() {
      return backend?.getDiagnostics() ?? {
        drawCalls: 0, triangles: 0, activeTracers: 0, activeImpactEffects: 0,
        tracerPoolCapacity: 0, impactPoolCapacity: 0
      } // end inactive stats
    }, // end diagnostics
    performanceReport() {
      return [this.status, ...(backend?.performanceReport() ?? ['3D renderer inactive'])]
    }, // end report
    dispose() {
      backend?.dispose()
      backend = undefined
      for (const mesh of pickups.values()) disposeObject3DResources(mesh)
      pickups.clear()
    } // end dispose
  } // end facade
} // end createThreeRenderSystem


function createBackend(createArgs: ThreeRendererCreateArgs, mode: VisualMode): ThreeRenderSystem {
  const { canvas, canvasWidth, canvasHeight, readTerrain } = createArgs
  const chunkSize = Math.max(8, Math.floor(createArgs.chunkSize ?? DEFAULT_RENDER_CHUNK_SIZE))

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false })
  const resizeBuffer = (width: number, height: number): void => {
    const scale = renderScale(mode, width, height, window.devicePixelRatio)
    const w = Math.max(1, Math.round(width * scale))
    const h = Math.max(1, Math.round(height * scale))
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false)
  } // end resizeBuffer
  resizeBuffer(canvasWidth, canvasHeight)
  const gl = renderer.getContext() as WebGL2RenderingContext
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const pending: WebGLQuery[] = []
  let totalGpuMs = 0
  let gpuSamples = 0
  const resetGpuTiming = (): void => {
    for (const query of pending) gl.deleteQuery(query)
    pending.length = 0
    totalGpuMs = gpuSamples = 0
  } // end resetGpuTiming
  const beginGpuTiming = (): WebGLQuery | null => {
    if (!timer || gl.isContextLost()) return null
    if (gl.getParameter(timer.GPU_DISJOINT_EXT)) resetGpuTiming()
    while (pending[0] && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const query = pending.shift()!
      totalGpuMs += Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6
      gpuSamples++
      gl.deleteQuery(query)
    } // end completed queries
    if (pending.length >= 6) return null
    const query = gl.createQuery()
    if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
    return query
  } // end beginGpuTiming


  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x000000)

  const camera = new THREE.PerspectiveCamera(70, canvasWidth / canvasHeight, 0.05, 220)

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.5)
  scene.add(ambientLight)

  const keyLight = new THREE.DirectionalLight(0x90d6ff, 0.55)
  keyLight.position.set(8, 12, 4)
  scene.add(keyLight)

  const fillLight = new THREE.DirectionalLight(0xb2ffe0, 0.35)
  fillLight.position.set(-8, 5, -6)
  scene.add(fillLight)

  const muzzleFlashLight = new THREE.PointLight(0xffdd88, 0, 6, 2)
  scene.add(muzzleFlashLight)

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP_WIDTH, MAP_HEIGHT, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x070707, roughness: 1.0, metalness: 0 })
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.set(MAP_WIDTH / 2, 0, MAP_HEIGHT / 2)
  scene.add(ground)

  const wallMaterial = new THREE.MeshStandardMaterial({
    color: 0x1d57f0,
    roughness: 0.85,
    metalness: 0.1
  })
  const boundaryMaterial = new THREE.MeshStandardMaterial({
    color: 0x173fb8,
    roughness: 0.88,
    metalness: 0.08
  })

  const wallGeometry = new THREE.BoxGeometry(1, WORLD_WALL_HEIGHT, 1)
  const scenery = createStaticRenderer({
    scene, chunkSize, readTerrain, width: MAP_WIDTH, height: MAP_HEIGHT, wallHeight: WORLD_WALL_HEIGHT,
    wall: new THREE.Mesh(wallGeometry, wallMaterial),
    boundary: new THREE.Mesh(wallGeometry, boundaryMaterial),
    makeSprite(sprite) {
      if (sprite.type === 'tree') return createTreeMesh(sprite.radius, mode === 'minimal' ? 4 : mode === 'low' ? 6 : 12)
      if (sprite.type === 'pillar') return createPillarMesh(sprite.radius)
      const rock = createRockMesh(sprite.radius)
      rock.position.y = Math.max(0.15, sprite.radius * 0.55)
      return rock
    } // end prototype
  }) // end scenery

  // Pickup and container world objects â€” managed externally via addPickupMesh/removePickupMesh
  const pickupGroup = new THREE.Group()
  scene.add(pickupGroup)
  const pickupMeshes = new Map<string, THREE.Object3D>()

  const enemiesBatch = dynamicBatch(scene, new THREE.CapsuleGeometry(0.2, 0.55, 4, 8),
    new THREE.MeshStandardMaterial({ color: 0xd83e3e, roughness: 0.7 }))
  const bodyBatch = dynamicBatch(scene, new THREE.BoxGeometry(0.92, 0.44, 1.2),
    new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.2 }))
  const turretGeometry = new THREE.CylinderGeometry(0.25, 0.25, 0.2, 12)
  turretGeometry.rotateX(Math.PI / 2)
  const turretBatch = dynamicBatch(scene, turretGeometry,
    new THREE.MeshStandardMaterial({ color: 0x6f1111, roughness: 0.75, metalness: 0.3 }))
  const barrelGeometry = new THREE.BoxGeometry(0.14, 0.14, 0.85)
  barrelGeometry.translate(0, 0.48, 0.5)
  const barrelBatch = dynamicBatch(scene, barrelGeometry,
    new THREE.MeshStandardMaterial({ color: 0x6f1111, roughness: 0.65, metalness: 0.35 }))
  const tankExplosions = new THREE.Group()
  scene.add(tankExplosions)
  const tankExplosionPool: ReturnType<typeof createTankExplosion>[] = []
  const transform = new THREE.Matrix4()
  const bulletBatch = dynamicBatch(scene, new THREE.SphereGeometry(0.05, 10, 10), new THREE.MeshBasicMaterial())
  const laserBatch = dynamicBatch(scene, new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
    new THREE.MeshBasicMaterial({ color: 0x49a7ff }))
  const beam = new THREE.Object3D()

  const missileTrailGroup = new THREE.Group()
  scene.add(missileTrailGroup)
  const missileTrailPool: THREE.Group[] = []

  const missileExplosionGroup = new THREE.Group()
  scene.add(missileExplosionGroup)
  const missileExplosionPool: THREE.Mesh[] = []

  let debugGridOverlay: THREE.Object3D | null = null

  const minigunTracerMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.014, 0.014, 1, 6),
    new THREE.MeshBasicMaterial({
      color: 0xffcc78,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    }),
    MINIGUN_TRACER_POOL_CAPACITY
  )
  minigunTracerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  minigunTracerMesh.count = 0
  minigunTracerMesh.frustumCulled = false
  scene.add(minigunTracerMesh)

  const minigunImpactMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.05, 8, 8),
    new THREE.MeshBasicMaterial({
      color: 0xffb25a,
      transparent: true,
      opacity: 0.6,
      depthWrite: false
    }),
    MINIGUN_IMPACT_POOL_CAPACITY
  )
  minigunImpactMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  minigunImpactMesh.count = 0
  minigunImpactMesh.frustumCulled = false
  scene.add(minigunImpactMesh)

  const tracerStartX = new Float32Array(MINIGUN_TRACER_POOL_CAPACITY)
  const tracerStartY = new Float32Array(MINIGUN_TRACER_POOL_CAPACITY)
  const tracerStartZ = new Float32Array(MINIGUN_TRACER_POOL_CAPACITY)
  const tracerEndX = new Float32Array(MINIGUN_TRACER_POOL_CAPACITY)
  const tracerEndY = new Float32Array(MINIGUN_TRACER_POOL_CAPACITY)
  const tracerEndZ = new Float32Array(MINIGUN_TRACER_POOL_CAPACITY)
  const tracerLife = new Float32Array(MINIGUN_TRACER_POOL_CAPACITY)
  let tracerWriteCursor = 0

  const impactX = new Float32Array(MINIGUN_IMPACT_POOL_CAPACITY)
  const impactY = new Float32Array(MINIGUN_IMPACT_POOL_CAPACITY)
  const impactZ = new Float32Array(MINIGUN_IMPACT_POOL_CAPACITY)
  const impactSize = new Float32Array(MINIGUN_IMPACT_POOL_CAPACITY)
  const impactLife = new Float32Array(MINIGUN_IMPACT_POOL_CAPACITY)
  const impactStartLife = new Float32Array(MINIGUN_IMPACT_POOL_CAPACITY)
  let impactWriteCursor = 0

  const tracerUpAxis = new THREE.Vector3(0, 1, 0)
  const tracerDirection = new THREE.Vector3()
  const tracerMidpoint = new THREE.Vector3()
  const tracerQuaternion = new THREE.Quaternion()
  const tracerMatrixObject = new THREE.Object3D()
  const impactMatrixObject = new THREE.Object3D()
  let activeTracerCount = 0
  let activeImpactCount = 0

  let effectsPending = false
  minigunTracerMesh.visible = minigunImpactMesh.visible = false
  const updateMinigunEffects = (deltaSeconds: number): void => {
    if (!effectsPending) return
    const dt = Math.max(0, deltaSeconds)
    let tracerInstanceIndex = 0

    for (let slot = 0; slot < MINIGUN_TRACER_POOL_CAPACITY; slot += 1) {
      const life = tracerLife[slot] ?? 0
      if (life <= 0) {
        continue
      }

      const nextLife = life - dt
      tracerLife[slot] = nextLife
      if (nextLife <= 0) {
        continue
      }

      const startX = tracerStartX[slot] ?? 0
      const startY = tracerStartY[slot] ?? 0
      const startZ = tracerStartZ[slot] ?? 0
      const endX = tracerEndX[slot] ?? 0
      const endY = tracerEndY[slot] ?? 0
      const endZ = tracerEndZ[slot] ?? 0

      tracerDirection.set(
        endX - startX,
        endY - startY,
        endZ - startZ
      )
      const tracerLength = tracerDirection.length()
      if (tracerLength <= 0.0001) {
        continue
      }
      tracerDirection.normalize()

      tracerMidpoint.set(
        (startX + endX) * 0.5,
        (startY + endY) * 0.5,
        (startZ + endZ) * 0.5
      )
      tracerQuaternion.setFromUnitVectors(tracerUpAxis, tracerDirection)

      tracerMatrixObject.position.copy(tracerMidpoint)
      tracerMatrixObject.quaternion.copy(tracerQuaternion)
      tracerMatrixObject.scale.set(1, tracerLength, 1)
      tracerMatrixObject.updateMatrix()
      minigunTracerMesh.setMatrixAt(tracerInstanceIndex, tracerMatrixObject.matrix)
      tracerInstanceIndex += 1
    }

    activeTracerCount = tracerInstanceIndex
    minigunTracerMesh.count = activeTracerCount
    minigunTracerMesh.visible = activeTracerCount > 0
    if (activeTracerCount) minigunTracerMesh.instanceMatrix.needsUpdate = true

    let impactInstanceIndex = 0
    for (let slot = 0; slot < MINIGUN_IMPACT_POOL_CAPACITY; slot += 1) {
      const life = impactLife[slot] ?? 0
      if (life <= 0) {
        continue
      }

      const nextLife = life - dt
      impactLife[slot] = nextLife
      if (nextLife <= 0) {
        continue
      }

      const startLife = Math.max(0.001, impactStartLife[slot] ?? nextLife)
      const ageRatio = 1 - Math.max(0, Math.min(1, nextLife / startLife))
      const scale = Math.max(0.05, (impactSize[slot] ?? 0.08) * (0.9 + ageRatio * 1.6))
      const impactPosX = impactX[slot] ?? 0
      const impactPosY = impactY[slot] ?? 0
      const impactPosZ = impactZ[slot] ?? 0

      impactMatrixObject.position.set(impactPosX, impactPosY, impactPosZ)
      impactMatrixObject.rotation.set(0, 0, 0)
      impactMatrixObject.scale.setScalar(scale)
      impactMatrixObject.updateMatrix()
      minigunImpactMesh.setMatrixAt(impactInstanceIndex, impactMatrixObject.matrix)
      impactInstanceIndex += 1
    }

    activeImpactCount = impactInstanceIndex
    minigunImpactMesh.count = activeImpactCount
    minigunImpactMesh.visible = activeImpactCount > 0
    if (activeImpactCount) minigunImpactMesh.instanceMatrix.needsUpdate = true
    effectsPending = activeImpactCount + activeTracerCount > 0
  } // end function updateMinigunEffects

  const hudCanvas = document.createElement('canvas')
  hudCanvas.width = canvasWidth
  hudCanvas.height = canvasHeight
  hudCanvas.style.position = 'absolute'
  hudCanvas.style.pointerEvents = 'none'
  hudCanvas.style.left = `${canvas.offsetLeft}px`
  hudCanvas.style.top = `${canvas.offsetTop}px`
  hudCanvas.style.zIndex = '4'
  hudCanvas.setAttribute('aria-hidden', 'true')
  canvas.insertAdjacentElement('afterend', hudCanvas)

  const hudCtx = hudCanvas.getContext('2d')
  if (!hudCtx) {
    throw new Error('Failed to acquire HUD 2D context.')
  } // end if no HUD context

  const scratchVec = new THREE.Vector3()
  let hudDirty = true
  let lastHorizontal = -1
  let lastVertical = -1

  return {
    resize(nextWidth: number, nextHeight: number): void {
      camera.aspect = nextWidth / Math.max(1, nextHeight)
      camera.updateProjectionMatrix()
      resizeBuffer(nextWidth, nextHeight)
      hudDirty = true
      if (hudCanvas.width !== nextWidth) hudCanvas.width = nextWidth
      if (hudCanvas.height !== nextHeight) hudCanvas.height = nextHeight
      hudCanvas.style.left = `${canvas.offsetLeft}px`
      hudCanvas.style.top = `${canvas.offsetTop}px`
    },
    setChunkVisibility: scenery.setVisible,
    submitMinigunTracer(
      startX: number,
      startY: number,
      startZ: number,
      endX: number,
      endY: number,
      endZ: number,
      lifetimeSeconds = 0.05
    ): void {
      effectsPending = true
      const slot = tracerWriteCursor
      tracerWriteCursor = (tracerWriteCursor + 1) % MINIGUN_TRACER_POOL_CAPACITY

      tracerStartX[slot] = startX
      tracerStartY[slot] = startY
      tracerStartZ[slot] = startZ
      tracerEndX[slot] = endX
      tracerEndY[slot] = endY
      tracerEndZ[slot] = endZ
      tracerLife[slot] = Math.max(0.01, lifetimeSeconds)
    },
    submitMinigunImpact(
      x: number,
      y: number,
      z: number,
      size = 0.09,
      lifetimeSeconds = 0.12
    ): void {
      effectsPending = true
      const slot = impactWriteCursor
      impactWriteCursor = (impactWriteCursor + 1) % MINIGUN_IMPACT_POOL_CAPACITY

      impactX[slot] = x
      impactY[slot] = y
      impactZ[slot] = z
      impactSize[slot] = Math.max(0.03, size)
      impactLife[slot] = Math.max(0.03, lifetimeSeconds)
      impactStartLife[slot] = impactLife[slot] ?? 0.12
    },
    resetGpuTiming,
    performanceReport: () => {
      const stats = scenery.stats()
      return [
      '3D resolution ' + canvas.width + ' x ' + canvas.height,
      'Static chunks ' + stats.chunks + ', detached ' + stats.cached + ', batches ' + stats.batches + ', instances ' + stats.instances,
      'GPU ms per draw frame ' + (gpuSamples ? (totalGpuMs / gpuSamples).toFixed(3) : timer ? 'pending' : 'unavailable'),
      'Last 3D frame draw calls ' + renderer.info.render.calls + ', triangles ' + renderer.info.render.triangles,
      'Geometries ' + renderer.info.memory.geometries + ', textures ' + renderer.info.memory.textures
      ]
    }, // end performance report
    getDiagnostics(): {
      drawCalls: number
      triangles: number
      activeTracers: number
      activeImpactEffects: number
      tracerPoolCapacity: number
      impactPoolCapacity: number
    } {
      return {
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        activeTracers: activeTracerCount,
        activeImpactEffects: activeImpactCount,
        tracerPoolCapacity: MINIGUN_TRACER_POOL_CAPACITY,
        impactPoolCapacity: MINIGUN_IMPACT_POOL_CAPACITY
      }
    },
    renderFrame(args: ThreeRenderFrameArgs): void {
      const {
        enemies,
        tanks,
        bullets,
        missileExplosions,
        player,
        muzzleFlashAlpha,
        lockedTankId,
        horizontalLockAngle,
        verticalLockAngle,
        deltaSeconds
      } = args

      const playerZ = Math.max(0, player.z ?? 0)
      const cameraY = playerZ + PLAYER_EYE_HEIGHT
      const cosPitch = Math.cos(player.pitch)

      camera.position.set(player.x, cameraY, player.y)
      scratchVec.set(
        Math.cos(player.angle) * cosPitch,
        -Math.sin(player.pitch),
        Math.sin(player.angle) * cosPitch
      )
      camera.lookAt(scratchVec.add(camera.position))

      muzzleFlashLight.position.set(camera.position.x, camera.position.y - 0.03, camera.position.z)
      muzzleFlashLight.intensity = Math.max(0, muzzleFlashAlpha) * 2.2

      enemiesBatch.begin(enemies.length)
      for (const enemy of enemies) {
        if (enemy.alive) enemiesBatch.push(transform.makeTranslation(enemy.x, 0.55, enemy.y))
      } // end visible enemies
      enemiesBatch.finish()

      bodyBatch.begin(tanks.length)
      turretBatch.begin(tanks.length)
      barrelBatch.begin(tanks.length)
      let explosions = 0
      for (const tank of tanks) {
        if (tank.explosionIntensity > 0) explosions++
      } // end explosion count
      syncPool(explosions, tankExplosionPool, tankExplosions, createTankExplosion)
      let explosionSlot = 0
      for (const tank of tanks) {
        if (!tank.alive && tank.explosionIntensity <= 0) continue
        const y = Math.max(0, tank.height)
        transform.makeRotationY(-tank.angle + Math.PI / 2)
        bodyBatch.push(transform.setPosition(tank.x, y + 0.2, tank.y), tank.id === lockedTankId ? 0xffcb2f : 0x8f1a1a)
        turretBatch.push(transform.setPosition(tank.x, y + 0.5, tank.y))
        barrelBatch.push(transform.setPosition(tank.x, y, tank.y))
        if (tank.explosionIntensity > 0) {
          const explosion = tankExplosionPool[explosionSlot++]!
          explosion.position.set(tank.x, y + 0.35, tank.y)
          explosion.scale.setScalar(0.8 + (1 - tank.explosionIntensity) * 1.7)
          explosion.material.opacity = tank.explosionIntensity * 0.82
        } // end explosion
      } // end tank transforms
      bodyBatch.finish()
      turretBatch.finish()
      barrelBatch.finish()

      let trails = 0
      let beams = 0
      let rounds = 0
      for (const bullet of bullets) {
        if (!bullet.alive) continue
        if (bullet.kind === 'missile' || bullet.kind === 'rocket') trails++
        if (bullet.kind === 'laserBeam') beams++
        else rounds++
      } // end projectile count
      syncPool(trails, missileTrailPool, missileTrailGroup, createMissileTrailPuffs)
      bulletBatch.begin(rounds)
      laserBatch.begin(beams)
      let missileTrailSlot = 0
      for (const bullet of bullets) {
        if (!bullet.alive) continue
        const isMissileOrRocket = bullet.kind === 'missile' || bullet.kind === 'rocket'
        const trailPuffs = isMissileOrRocket ? missileTrailPool[missileTrailSlot++] : undefined
        const renderedRadius = isMissileOrRocket ? Math.max(0.08, bullet.radius) : Math.max(0.03, bullet.radius * 0.55)
        const y = Math.max(0.04, bullet.zOrigin - Math.sin(bullet.pitch) * bullet.distance)
        if (bullet.kind === 'laserBeam') {
          const radius = Math.max(0.01, bullet.radius * 0.08)
          beam.scale.set(radius, Math.max(0.45, Math.min(1.6, bullet.radius * 2.2)), radius)
          scratchVec.set(Math.cos(bullet.angle) * Math.cos(bullet.pitch), -Math.sin(bullet.pitch),
            Math.sin(bullet.angle) * Math.cos(bullet.pitch)).normalize()
          beam.quaternion.setFromUnitVectors(tracerUpAxis, scratchVec)
          beam.position.set(bullet.x, y, bullet.y)
          beam.updateMatrix()
          laserBatch.push(beam.matrix)
        } else { // spherical projectile
          const scale = renderedRadius / 0.05
          const tint = bullet.kind === 'missile' ? 0xffc96a : bullet.kind === 'rocket' ? 0xff9f4a : 0xfff2b0
          bulletBatch.push(transform.makeScale(scale, scale, scale).setPosition(bullet.x, y, bullet.y), tint)
        } // end projectile transform

        if (trailPuffs) {
          const trail = (bullet.kind === 'missile' || bullet.kind === 'rocket') ? bullet.trail : []
          if (trail.length >= 2) {
            trailPuffs.visible = true
            for (let pointIndex = 0; pointIndex < trailPuffs.children.length; pointIndex += 1) {
              const puff = trailPuffs.children[pointIndex]
              if (!(puff instanceof THREE.Mesh) || !(puff.material instanceof THREE.MeshBasicMaterial)) {
                continue
              } // end if puff child invalid

              const sourceIndex = Math.max(0, trail.length - 1 - pointIndex)
              const point = trail[sourceIndex]
              if (!point) {
                puff.visible = false
                continue
              } // end if no matching trail point

              const age = pointIndex / Math.max(1, trailPuffs.children.length - 1)
              const puffScale = (renderedRadius / 0.18) * (0.6 + age * 1.35)
              puff.visible = true
              puff.position.set(point.x, point.y + 0.01 + age * 0.04, point.z)
              puff.scale.setScalar(puffScale)
              puff.material.opacity = Math.max(0.04, 0.24 - age * 0.17)
            } // end for each trail puff
          } else {
            trailPuffs.visible = false
            for (const puff of trailPuffs.children) {
              puff.visible = false
            } // end for each puff
          } // end if trail has enough points
        } // end if trail puffs exist
      } // end for each bullet

      bulletBatch.finish()
      laserBatch.finish()
      const visibleMissileExplosions = missileExplosions.filter((burst) => burst.intensity > 0.001)
      syncPool(visibleMissileExplosions.length, missileExplosionPool, missileExplosionGroup, createMissileExplosionMesh)
      for (const [index, burst] of visibleMissileExplosions.entries()) {
        const mesh = missileExplosionPool[index]
        if (!mesh || !(mesh.material instanceof THREE.MeshBasicMaterial)) {
          continue
        } // end if burst mesh mismatch

        const clampedIntensity = Math.max(0, Math.min(1, burst.intensity))
        const progress = 1 - clampedIntensity
        const expansion = 0.22 + (0.78 * Math.pow(progress, 1.35))
        const renderRadius = Math.max(0.12, burst.radius * expansion)
        mesh.position.set(burst.x, Math.max(0.04, burst.z), burst.y)
        mesh.scale.setScalar(renderRadius / 0.32)
        const opacity = (1 - (progress * 0.72)) * 0.78
        mesh.material.opacity = Math.max(0, opacity)
        mesh.material.color.setHex(clampedIntensity > 0.42 ? 0xffc26a : 0xff7a30)
      } // end for each missile explosion burst

      updateMinigunEffects(deltaSeconds)
      const query = beginGpuTiming()
      renderer.render(scene, camera)
      if (query) {
        gl.endQuery(timer.TIME_ELAPSED_EXT)
        pending.push(query)
      } // end GPU measurement
      if (!hudDirty && lockedTankId === null && horizontalLockAngle === lastHorizontal && verticalLockAngle === lastVertical) return
      hudDirty = lockedTankId !== null
      lastHorizontal = horizontalLockAngle
      lastVertical = verticalLockAngle
      drawHudOverlay(
        hudCtx,
        hudCanvas.width,
        hudCanvas.height,
        camera,
        tanks,
        lockedTankId,
        horizontalLockAngle,
        verticalLockAngle
      )
    },
    addPickupMesh(id: string, object: THREE.Object3D): void {
      if (pickupMeshes.has(id)) {
        return
      } // end if already registered
      pickupMeshes.set(id, object)
      pickupGroup.add(object)
    },
    removePickupMesh(id: string): void {
      const obj = pickupMeshes.get(id)
      if (!obj) {
        return
      } // end if not found
      pickupGroup.remove(obj)
      disposeObject3DResources(obj)
      pickupMeshes.delete(id)
    },
    setDebugGrid(centerX: number, centerY: number, coverageMeters: number): void {
      if (debugGridOverlay) {
        scene.remove(debugGridOverlay)
        disposeObject3DResources(debugGridOverlay)
      }
      debugGridOverlay = createDebugGridOverlay(centerX, centerY, coverageMeters)
      scene.add(debugGridOverlay)
    },
    clearDebugGrid(): void {
      if (!debugGridOverlay) {
        return
      }
      scene.remove(debugGridOverlay)
      disposeObject3DResources(debugGridOverlay)
      debugGridOverlay = null
    },
    dispose(): void {
      if (debugGridOverlay) {
        scene.remove(debugGridOverlay)
        disposeObject3DResources(debugGridOverlay)
        debugGridOverlay = null
      }
      resetGpuTiming()
      scenery.dispose()
      pickupGroup.clear()
      disposeObject3DResources(scene)
      renderer.dispose()
      hudCanvas.remove()
    }
  }
} // end function createBackend
