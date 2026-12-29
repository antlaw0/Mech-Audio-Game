import { graphicsModes, isGraphicsMode, saveGraphicsMode } from './graphics-settings.js'
import { registerStaticSonarSprites } from './audio-utils.js'
import { createSimulationClock, createProfiler, tickMs, reloadPlan } from './timing.js'
import {
  BOOST_EP_DRAIN_PER_SECOND,
  CANVAS_HEIGHT_LIMIT,
  CANVAS_WIDTH_LIMIT,
  MAP_HEIGHT,
  MAP_WIDTH,
  MUZZLE_FLASH_DURATION,
  MAX_LOOK_PITCH,
  PLAYER_BOOST_SPEED,
  PLAYER_HEIGHT,
  PLAYER_FLIGHT_SPEED,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  TURN_SPEED,
  WEAPON_MAX_CONE_RADIANS,
  WEAPON_DEFAULT_ACCURACY
} from './constants.js'
import { createAudioController } from './audio.js'
import { AUDIO_NAVIGATION_CONFIG } from './audio-config.js'
import {
  applyDirectHitscanDamage,
  clearCombatEntities,
  createCombatEcsWorld,
  getCombatEntityCounts,
  getCombatRenderState,
  performPlayerMeleeAttack,
  spawnEnemyCloseInFront,
  spawnEnemyConfigCloseInFront,
  spawnRandomEnemy,
  spawnRandomTankFromConfig,
  spawnEnemyAtPosition, spawnEncounter,
  spawnEnemyFromConfigAtPosition,
  spawnPlayerBullet,
  spawnPlayerBulletToward,
  type IncomingDamageType,
  spawnPlayerMissile,
  captureEncounters, restoreEncounters, streamEnemies, syncDynamicFlightHeights,
  stepCombatEcsWorld
} from './combat-ecs.js'
import { createTargetLockState, updateTargetLock, type LockLevel, type TargetLockUpdate } from './target-lock.js'
import {
  getAdjacentSubsystem,
  getExposedSubsystems,
  getFallbackSubsystem,
  getTargetLayout,
  type TargetLayoutDirection,
  type TargetLayoutEntity,
  type TargetLayoutId
} from './target-layout.js'
import { getEnemyDefinition } from './enemies/index.js'
import type { EnemyDefinitionConfig, EnemyMovementPattern } from './enemies/enemyTypes.js'
import type { EnemyId } from './enemies/enemyTypes.js'
import { getSharedFlightHeight, setSharedFlightHeight } from './runtime-config.js'
import type { InputState, TargetableEnemyRender, WeaponStats } from './types.js'
import { PLAYER_MELEE_WEAPON_DEFINITIONS, PLAYER_WEAPON_DEFINITIONS, type PlayerMeleeWeaponDefinition, type PlayerWeaponDefinition } from './weapons.js'
import { formatControlCode, getControlBindingDefinitions, getControlBindings, setControlBinding, type ControlActionId } from './controls.js'
import { bindInput } from './input.js'
import { createDeveloperConsole } from './dev-console.js'
import { accessibilityModeManager } from './accessibility-mode-manager.js'
import { createMapData } from './map-data.js'
import { createInputState, createPlayer } from './player-state.js'
import { isTypingContextActive } from './keyboard-focus.js'
import { TEST_MAP_NAVIGATION_POIS, TERRAIN_SIZE } from './scene-layout.js'
import { createTerrainCache } from './terrain-cache.js'
import { toChunkKey } from './chunk-coordinates.js'
import { createSprites } from './sprites.js'
import { configurePartStatResolver, getFinalPartStats } from '../systems/parts/statResolver.js'
import { applyPartEffectModifiers, isPartEffectModifierActive, type PartEffectRuntimeContext } from '../systems/parts/effectModifiers.js'
import { type GarageViewController, createGarageView } from '../ui/garage/index.js'
import { createGarageStore } from '../ui/garage/store.js'
import { createUiAudioService, UiSound } from '../systems/audio/uiAudio.js'
import { createThreeRenderSystem } from './three-render.js'
import { createUpdateState, updateFrame } from './update.js'
import { applyFlightEligibilityLoss } from './flight-control-state.js'
import { consumeUpdateFrameInput } from './frame-input.js'
import { createWorldMapOverlay } from './world-map-overlay.js'
import {
  createStreamedCollision, installCollisionChunk, removeCollisionChunk,
  getWorldCollisionDiagnostics,
  isPlayerBlocked,
  PLAYER_COLLISION_HEIGHT,
  resetWorldCollisionFrameMetrics,
  setWorldCollisionObserverPosition,
  traceWorldHit3D
} from './world-collision.js'
import { SURFACE_MATERIAL, resolveWorldSurfaceMaterial } from './surface-material.js'
import { createPopulation } from './population.js'
import { createWorldStreamingManager } from './world-streaming.js'
import { createFrameUpdateScheduler } from './update-scheduler.js'
import {
  calculateEnergyRegeneration,
  getEnergyHeatMultiplier,
  resolveHeatState,
  type HeatState
} from './resource-policy.js'
import type { GarageSnapshot, MechLoadout, PartCategory, PartDefinition, PartEffectModifier, PartEffectTarget, WeaponMountSlot } from '../data/parts/types.js'
import type { InventoryStack, ItemCategory } from '../data/items/types.js'
import { createInventoryManager } from '../systems/inventory/inventoryManager.js'
import { defaultItemDatabase } from '../systems/inventory/itemDatabase.js'
import { DEFAULT_LOOT_TABLES } from '../data/lootTables/definitions.js'
import { createLootGenerator } from '../systems/loot/lootGenerator.js'
import { createPickupSystem } from '../systems/pickup/pickupSystem.js'
import { createPickupWorldSystem } from '../systems/pickup/pickupWorldSystem.js'
import { createWorldItemPersistenceManager } from '../systems/persistence/worldItemPersistence.js'
import {
  DEFAULT_OVERENCUMBRANCE_THRESHOLDS,
  getOverencumbranceState,
  getTotalMechWeight,
  type OverencumbranceThresholds
} from '../systems/weight/mechWeight.js'
import { trace } from '../../../shared/dist/trace.js'
import type { AudioCategory, AudioVolumeChannel } from './types.js'
import type { WorldPosition } from './types.js'
import type { MovementDebugSnapshot } from './movement-debug.js'

interface TestMapDevConsole {
  help(): string[]
  dumpMovement(): MovementDebugSnapshot
  execute(commandLine: string): Promise<string[]>
  getState(): {
    sharedFlightHeight: number
    player: {
      x: number
      y: number
      z: number
      flightState: string
      isFlying: boolean
    }
    weapon: WeaponStats
    paused: boolean
  }
  setSharedFlightHeight(value: number): number
  setPlayerAltitude(value: number): number
  spawnEnemy(enemyId: EnemyId): boolean
  pause(): Promise<void>
  resume(): Promise<void>
} // end interface TestMapDevConsole

interface DeveloperConsoleBinding {
  description: string
  helpPath: string[]
  get: () => unknown
  set?: (rawValue: string) => unknown
} // end interface DeveloperConsoleBinding

interface DeveloperConsoleCommandHelp {
  syntax: string
  description: string
  helpPath: string[]
  aliases?: string[]
  examples?: string[]
} // end interface DeveloperConsoleCommandHelp

interface DeveloperConsoleHelpNode {
  title: string
  description?: string
  lines?: string[]
  children?: DeveloperConsoleHelpNode[]
} // end interface DeveloperConsoleHelpNode

type NavigationCategoryId = 'cities' | 'towns' | 'outposts' | 'other'

interface KnownPoi {
  id: string
  name: string
  category: NavigationCategoryId
  position: WorldPosition
} // end interface KnownPoi

type PauseDebugTabId = 'runtime' | 'events' | 'diagnostics' | 'tuning' | 'inventory' | 'loadout' | 'controls'
type PauseOverlayMode = 'pause' | 'container-transfer'
const EMERGENCY_COOLING_ENGAGE_RATIO = 0.95
const EMERGENCY_COOLING_DISENGAGE_RATIO = 0.7
const MELEE_DASH_DURATION_SECONDS = 0.34
const MELEE_DASH_MIN_SPEED = 2.2
const MELEE_DASH_DISTANCE_MULTIPLIER = 2
const MELEE_DASH_SOUND_PATH = 'assets/sounds/dash.ogg'
const CONTAINER_OPEN_SOUND_PATH = 'assets/sounds/inventory/futuristicChestOpen.ogg'
const CONTAINER_INTERACT_MAX_DISTANCE_METERS = 3

interface ActiveMeleeDashState {
  remainingSeconds: number
  targetEnemyId: number | null
} // end interface ActiveMeleeDashState

function normalizeAngleDelta(angle: number): number {
  let wrapped = angle
  while (wrapped > Math.PI) {
    wrapped -= Math.PI * 2
  } // end while angle above positive wrap
  while (wrapped < -Math.PI) {
    wrapped += Math.PI * 2
  } // end while angle below negative wrap
  return wrapped
} // end function normalizeAngleDelta

type LoadoutViewId =
  | 'Head'
  | 'Core/ExoShell'
  | 'Generator'
  | 'Thermal'
  | 'Movement'
  | 'Left Arm'
  | 'Right Arm'
  | 'Left Shoulder'
  | 'Right Shoulder'
  | 'Legs'
  | 'Utility 1'
  | 'Utility 2'
  | 'Aggregate Stats'
  | 'Left Hand'
  | 'Right Hand'

type MobilityType = 'Wheels' | 'Treads' | 'Hover' | 'Walker' | 'Flight' | 'Placeholder'

interface MovementArchetypeProfile {
  mobilityType: MobilityType
  
  groundAcceleration: number
  groundDeceleration: number
  maxForwardSpeed: number
  maxReverseSpeed: number
  maxStrafeSpeed: number
  turnRate: number
  terrainPenaltyMultiplier: number
  energyUse: number
} // end interface MovementArchetypeProfile
const MOVEMENT_ARCHETYPE_PROFILES: Readonly<
  Record<MobilityType, Omit<MovementArchetypeProfile, 'ratedLoad'>>
> = {
  Wheels: {
    mobilityType: 'Wheels',
    groundAcceleration: 5.2,
    groundDeceleration: 7.2,
    maxForwardSpeed: 7.2,
    maxReverseSpeed: 3.4,
    maxStrafeSpeed: 0.8,
    turnRate: 1.1,
    terrainPenaltyMultiplier: 1.3,
    energyUse: 3.2
  },
  Treads: {
    mobilityType: 'Treads',
    groundAcceleration: 3.8,
    groundDeceleration: 6.6,
    maxForwardSpeed: 5.4,
    maxReverseSpeed: 2.8,
    maxStrafeSpeed: 0.3,
    turnRate: 1.35,
    terrainPenaltyMultiplier: 0.9,
    energyUse: 2.8
  },
  Hover: {
    mobilityType: 'Hover',
    groundAcceleration: 6.4,
    groundDeceleration: 3.1,
    maxForwardSpeed: 8.2,
    maxReverseSpeed: 4.8,
    maxStrafeSpeed: 5.9,
    turnRate: 1.7,
    terrainPenaltyMultiplier: 0.7,
    energyUse: 4.3
  },
  Walker: {
    mobilityType: 'Walker',
    groundAcceleration: 4.9,
    groundDeceleration: 5.2,
    maxForwardSpeed: 6.4,
    maxReverseSpeed: 4.6,
    maxStrafeSpeed: 4.2,
    turnRate: 1.8,
    terrainPenaltyMultiplier: 1,
    energyUse: 3.6
  },
  Flight: {
    mobilityType: 'Flight',
    groundAcceleration: 4.2,
    groundDeceleration: 4.8,
    maxForwardSpeed: 6,
    maxReverseSpeed: 4,
    maxStrafeSpeed: 3.8,
    turnRate: 2,
    terrainPenaltyMultiplier: 0.85,
    energyUse: 5.2
  },
  Placeholder: {
    mobilityType: 'Placeholder',
    groundAcceleration: 3,
    groundDeceleration: 3,
    maxForwardSpeed: PLAYER_SPEED,
    maxReverseSpeed: PLAYER_SPEED * 0.72,
    maxStrafeSpeed: PLAYER_SPEED * 0.8,
    turnRate: TURN_SPEED,
    terrainPenaltyMultiplier: 1,
    energyUse: 0
  }
}

interface DevMechStatsSnapshot {
  installedPartWeight: number
  ratedLoad: number
  cargoWeight: number
  totalWeight: number
  totalPDEF: number
  totalEDEF: number
  maxHP: number
  maxEP: number
  maxHeat: number
} // end interface DevMechStatsSnapshot

declare global {
  interface Window {
    mechDev?: TestMapDevConsole
  }
} // end declare global

const TARGET_VIEWPORT_ASPECT_RATIO = 3440 / 1440
const TARGET_ANNOUNCEMENT_STABILITY_MS = 300
const TARGET_ANNOUNCEMENT_COOLDOWN_MS = 5000

function getCanvasDimensions(): { width: number; height: number } {
  const maxWidth = Math.max(1, Math.min(window.innerWidth, CANVAS_WIDTH_LIMIT))
  const maxHeight = Math.max(1, Math.min(window.innerHeight, CANVAS_HEIGHT_LIMIT))

  let width = maxWidth
  let height = Math.floor(width / TARGET_VIEWPORT_ASPECT_RATIO)
  if (height > maxHeight) {
    height = maxHeight
    width = Math.floor(height * TARGET_VIEWPORT_ASPECT_RATIO)
  } // end if width-constrained result exceeded max height

  return {
    width: Math.max(1, width),
    height: Math.max(1, height)
  } // end object dimensions
} // end function getCanvasDimensions

function setupCanvas(): {
  canvas: HTMLCanvasElement
  width: number
  height: number
} {
  const canvas = document.getElementById('gameCanvas')
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Expected #gameCanvas to be an HTMLCanvasElement.')
  } // end if invalid canvas

  const { width, height } = getCanvasDimensions()
  canvas.width = width
  canvas.height = height
  canvas.tabIndex = 0
  canvas.setAttribute('aria-label', 'Game screen. Keyboard gameplay controls are active. Press Escape to open pause menu.')

  return { canvas, width, height } // end object setup result
} // end function setupCanvas

function startTestMap(): void {
  const EMPTY_CLIP_SOUND_PATH = 'assets/sounds/weapons/emptyClip.ogg'
  const UNIVERSAL_AMMO_ITEM_ID = 'ammo_resource'
  const STARTING_UNIVERSAL_AMMO_QUANTITY = 1200
  const PLAYER_RUNTIME_SAVE_KEY = 'mech.player.runtime.v1'

  type EquipmentSave = {
    loadout?: MechLoadout
    activeRangedSlot?: WeaponMountSlot
  } // end EquipmentSave
  type PlayerRuntimeSnapshot = EquipmentSave & {
    encounters?: ReturnType<typeof captureEncounters>
    x: number
    y: number
    z: number
    hp: number
    ep: number
    heat: number
    savedAtMs: number
  }
  const { canvas, width, height } = setupCanvas()
  const cargoInventory = createInventoryManager({ itemDatabase: defaultItemDatabase })
  const lootGenerator = createLootGenerator({ itemDatabase: defaultItemDatabase, lootTables: DEFAULT_LOOT_TABLES })
  const pickupSystem = createPickupSystem({
    inventory: cargoInventory,
    itemDatabase: defaultItemDatabase,
    lootGenerator,
    interactionKeyLabel: 'Enter'
  })
  const worldItemPersistence = createWorldItemPersistenceManager({
    pickupSystem,
    itemDatabase: defaultItemDatabase
  })
  let worldItemCleanupCooldownSeconds = 0
  cargoInventory.addItem(UNIVERSAL_AMMO_ITEM_ID, STARTING_UNIVERSAL_AMMO_QUANTITY)
  let currentCanvasWidth = width
  let currentCanvasHeight = height

  const getInput = (id: string): HTMLInputElement | null => {
    const el = document.getElementById(id)
    return el instanceof HTMLInputElement ? el : null
  } // end function getInput
  const getSelect = (id: string): HTMLSelectElement | null => {
    const el = document.getElementById(id)
    return el instanceof HTMLSelectElement ? el : null
  } // end function getSelect

  const hudElement = document.getElementById('hud')
  const awarenessStatusElement = document.getElementById('awarenessStatus')
  const sonarStatusElement = document.getElementById('sonarStatus')
  const awarenessWeaponNameElement = document.getElementById('awarenessWeaponName')
  const awarenessWeaponTypeElement = document.getElementById('awarenessWeaponType')
  const awarenessWeaponDamageElement = document.getElementById('awarenessWeaponDamage')
  const awarenessWeaponRateElement = document.getElementById('awarenessWeaponRate')
  const awarenessWeaponRangeElement = document.getElementById('awarenessWeaponRange')
  const awarenessWeaponProjectilesElement = document.getElementById('awarenessWeaponProjectiles')
  const awarenessWeaponSpreadElement = document.getElementById('awarenessWeaponSpread')
  const awarenessWeaponAccuracyElement = document.getElementById('awarenessWeaponAccuracy')
  const sonarCoordinatesElement = document.getElementById('sonarCoordinates')
  const sonarRadarRangeElement = document.getElementById('sonarRadarRange')
  const sonarDestinationElement = document.getElementById('sonarDestination')
  const runtimeDebugOverlayElement = document.getElementById('runtimeDebugOverlay')
  const runtimeDebugContentElement = document.getElementById('runtimeDebugContent')
  const runtimeDebugSpeechStatusElement = document.getElementById('runtimeDebugSpeechStatus')
  const hpBarLabelElement = document.getElementById('hpBarLabel')
  const epBarLabelElement = document.getElementById('epBarLabel')
  const heatBarLabelElement = document.getElementById('heatBarLabel')
  const ammoResourceLabelElement = document.getElementById('ammoResourceLabel')
  const hpBarFillElement = document.getElementById('hpBarFill')
  const epBarFillElement = document.getElementById('epBarFill')
  const heatBarFillElement = document.getElementById('heatBarFill')
  const playerNameElement = document.getElementById('playerName')
  const pauseOverlayElement = document.getElementById('pauseOverlay')
  const pauseMenuAnchorElement = document.getElementById('pauseMenuTitle')
  const pauseDebugTabRuntimeButtonElement = document.getElementById('pauseDebugTabRuntimeButton')
  const pauseDebugTabEventsButtonElement = document.getElementById('pauseDebugTabEventsButton')
  const pauseDebugTabDiagnosticsButtonElement = document.getElementById('pauseDebugTabDiagnosticsButton')
  const pauseDebugTabTuningButtonElement = document.getElementById('pauseDebugTabTuningButton')
  const pauseDebugTabInventoryButtonElement = document.getElementById('pauseDebugTabInventoryButton')
  const pauseDebugTabLoadoutButtonElement = document.getElementById('pauseDebugTabLoadoutButton')
  const pauseDebugTabControlsButtonElement = document.getElementById('pauseDebugTabControlsButton')
  const pauseDebugRuntimePanelElement = document.getElementById('pauseDebugRuntimePanel')
  const pauseDebugEventsPanelElement = document.getElementById('pauseDebugEventsPanel')
  const pauseDebugDiagnosticsPanelElement = document.getElementById('pauseDebugDiagnosticsPanel')
  const pauseDebugTuningPanelElement = document.getElementById('pauseDebugTuningPanel')
  const pauseDebugInventoryPanelElement = document.getElementById('pauseDebugInventoryPanel')
  const pauseInventoryAnchorElement = document.getElementById('pauseInventoryAnchor')
  const pauseCargoAnchorElement = document.getElementById('pauseCargoAnchor')
  const pauseDebugLoadoutPanelElement = document.getElementById('pauseDebugLoadoutPanel')
  const pauseDebugControlsPanelElement = document.getElementById('pauseDebugControlsPanel')
  const pauseDebugRuntimeContentElement = document.getElementById('pauseDebugRuntimeContent')
  const pauseDebugEventsContentElement = document.getElementById('pauseDebugEventsContent')
  const pauseDebugDiagnosticsContentElement = document.getElementById('pauseDebugDiagnosticsContent')
  const pauseInventoryCategoryTabsElement = document.getElementById('pauseInventoryCategoryTabs')
  const pauseContainerContextLabelElement = document.getElementById('pauseContainerContextLabel')
  const pauseContainerActionsElement = document.getElementById('pauseContainerActions')
  const pauseContainerTakeAllButtonElement = document.getElementById('pauseContainerTakeAllButton')
  const pauseContainerCloseButtonElement = document.getElementById('pauseContainerCloseButton')
  const pauseInventoryCardListElement = document.getElementById('pauseInventoryCardList')
  const pauseInventorySummaryElement = document.getElementById('pauseInventorySummary')
  const pauseInventoryActionStatusElement = document.getElementById('pauseInventoryActionStatus')
  const pauseControlsListElement = document.getElementById('pauseControlsList')
  const pauseControlsStatusElement = document.getElementById('pauseControlsStatus')
  const pauseLoadoutSlotListElement = document.getElementById('pauseLoadoutSlotList')
  const pauseLoadoutTitleElement = document.getElementById('pauseLoadoutTitle')
  const pauseLoadoutContentElement = document.getElementById('pauseLoadoutContent')
  const pauseLoadoutSummaryElement = document.getElementById('pauseLoadoutSummary')
  const pauseTuneHeatMultiplierInput = getInput('pauseTuneHeatMultiplier')
  const pauseTuneEnergyRegenInput = getInput('pauseTuneEnergyRegen')
  const pauseTuneCoolingRateInput = getInput('pauseTuneCoolingRate')
  const pauseTuneMovementScalingInput = getInput('pauseTuneMovementScaling')
  const pauseTuneStaggerScalingInput = getInput('pauseTuneStaggerScaling')
  const pauseTuneTractionMultiplierInput = getInput('pauseTuneTractionMultiplier')
  const pauseTuneDriftMultiplierInput = getInput('pauseTuneDriftMultiplier')
  const pauseTuneMeleeDashSpeedInput = getInput('pauseTuneMeleeDashSpeed')
  const pauseTuneAudioPitchScalingInput = getInput('pauseTuneAudioPitchScaling')
  const pauseTuneAudioVolumeScalingInput = getInput('pauseTuneAudioVolumeScaling')
  const pauseTunePickupBeaconRangeInput = getInput('pauseTunePickupBeaconRange')
  const pauseTunePickupBeaconIntervalInput = getInput('pauseTunePickupBeaconInterval')
  const resumeButtonElement = document.getElementById('pauseResumeButton')
  const exitButtonElement = document.getElementById('pauseExitButton')
  const devConsoleOverlayElement = document.getElementById('devConsoleOverlay')
  const devConsoleAnchorElement = document.getElementById('devConsoleAnchor')
  const devConsoleOutputElement = document.getElementById('devConsoleOutput')
  const devConsoleInputElement = document.getElementById('devConsoleInput')
  const devConsoleStatusElement = document.getElementById('devConsoleStatus')
  const navigationOverlayElement = document.getElementById('navigationOverlay')
  const navigationMenuAnchorElement = document.getElementById('navigationMenuAnchor')
  const navClearButtonElement = document.getElementById('navClearButton')
  const navCloseButtonElement = document.getElementById('navCloseButton')
  const navCategoryCitiesButtonElement = document.getElementById('navCategoryCitiesButton')
  const navCategoryTownsButtonElement = document.getElementById('navCategoryTownsButton')
  const navCategoryOutpostsButtonElement = document.getElementById('navCategoryOutpostsButton')
  const navCategoryOtherButtonElement = document.getElementById('navCategoryOtherButton')
  const navCategoryCitiesListElement = document.getElementById('navCategoryCitiesList')
  const navCategoryTownsListElement = document.getElementById('navCategoryTownsList')
  const navCategoryOutpostsListElement = document.getElementById('navCategoryOutpostsList')
  const navCategoryOtherListElement = document.getElementById('navCategoryOtherList')

  const enemyEditorModalElement = document.getElementById('enemyEditorModal')
  const enemyEditorTitleElement = document.getElementById('enemyEditorTitle')
  const editorSpawnButtonElement = document.getElementById('editorSpawnButton')
  const editorCancelButtonElement = document.getElementById('editorCancelButton')

  const weaponEditorModalElement = document.getElementById('weaponEditorModal')
  const weaponEditorTitleElement = document.getElementById('weaponEditorTitle')
  const weaponEditorApplyButtonElement = document.getElementById('weaponEditorApplyButton')
  const weaponEditorCancelButtonElement = document.getElementById('weaponEditorCancelButton')
  const weaponTypeSelect = getSelect('weaponType')
  const weaponDamageTypeInput = getInput('weaponDamageType')
  const weaponProjectileTypeSelect = getSelect('weaponProjectileType')
  const weaponFireSoundPathInput = getInput('weaponFireSoundPath')
  const weaponAccuracyInput = getInput('weaponAccuracy')
  const weaponStabilityInput = getInput('weaponStability')
  const weaponDamageInput = getInput('weaponDamage')
  const weaponProjectileCountInput = getInput('weaponProjectileCount')
  const weaponSpreadInput = getInput('weaponSpread')
  const weaponBulletSpeedInput = getInput('weaponBulletSpeed')
  const weaponMaxRangeInput = getInput('weaponMaxRange')
  const weaponProjectileSizeInput = getInput('weaponProjectileSize')
  const weaponFireRateInput = getInput('weaponFireRate')
  const weaponFullAutoInput = getInput('weaponFullAuto')
  const weaponClipSizeInput = getInput('weaponClipSize')
  const weaponAmmoResourcePerRoundInput = getInput('weaponAmmoResourcePerRound')
  const weaponHeatPerShotInput = getInput('weaponHeatPerShot')
  const weaponEnergyCostPerShotInput = getInput('weaponEnergyCostPerShot')
  const weaponLockOnRangeInput = getInput('weaponLockOnRange')
  const weaponHorizontalLockAngleInput = getInput('weaponHorizontalLockAngle')
  const weaponVerticalLockAngleInput = getInput('weaponVerticalLockAngle')
  const weaponLockOnTimeMsInput = getInput('weaponLockOnTimeMs')
  const weaponTrackingRatingInput = getInput('weaponTrackingRating')
  const weaponExplosionRadiusInput = getInput('weaponExplosionRadius')
  const weaponExplosionDamageInput = getInput('weaponExplosionDamage')

  const editorNameInput = getInput('editorName')
  const editorMaxHpInput = getInput('editorMaxHp')
  const editorCollisionRadiusInput = getInput('editorCollisionRadius')
  const editorMovementSpeedInput = getInput('editorMovementSpeed')
  const editorAirborneInput = getInput('editorAirborne')
  const editorStationaryInput = getInput('editorStationary')
  const editorFlightHeightInput = getInput('editorFlightHeight')
  const editorProjectileSpeedInput = getInput('editorProjectileSpeed')
  const editorShotDamageInput = getInput('editorShotDamage')
  const editorFireRateInput = getInput('editorFireRateSeconds')
  const editorThreatDelayInput = getInput('editorThreatDelaySeconds')
  const editorProjectileMaxDistInput = getInput('editorProjectileMaxDistance')
  const editorMovementPatternSelect = getSelect('editorMovementPattern')
  const editorRetargetIntervalInput = getInput('editorRetargetInterval')
  const editorEngageRangeInput = getInput('editorEngageRange')
  const editorLineOfSightInput = getInput('editorLineOfSight')
  const editorAttackSoundInput = getInput('editorAttackSound')
  const editorHurtSoundInput = getInput('editorHurtSound')
  const editorDeathSoundInput = getInput('editorDeathSound')
  const editorLoopSoundInput = getInput('editorLoopSound')
  const editorLoopSoundPauseIntervalInput = getInput('editorLoopSoundPauseIntervalMs')
  const editorLoopSoundMaxDistanceInput = getInput('editorLoopSoundMaxDistance')

  const startTerrainWorker = (): Worker | undefined => {
    try {
      return new Worker(new URL('./terrain-worker.js', import.meta.url), { type: 'module' })
    } catch { // use the same generator within the main-thread budget
      return undefined
    } // end worker initialization
  } // end startTerrainWorker
  const terrain = createTerrainCache(startTerrainWorker())
  const collisionWorld = createStreamedCollision(terrain.read)
  const player = createPlayer()
  const updateScheduler = createFrameUpdateScheduler({ frameBudgetMs: 6.25 })
  const threeRenderer = createThreeRenderSystem({
    canvas,
    canvasWidth: currentCanvasWidth,
    canvasHeight: currentCanvasHeight,
    readTerrain: terrain.read,
    chunkSize: TERRAIN_SIZE
  }) // end renderer

  let sprites: ReturnType<typeof createSprites> = []
  const entityRadius = 4
  const worldStreaming = createWorldStreamingManager({
    mapWidth: MAP_WIDTH,
    mapHeight: MAP_HEIGHT,
    config: {
      chunkSize: TERRAIN_SIZE, activeRadiusChunks: 2, dormantRadiusChunks: entityRadius,
      maxActivationsPerFrame: 2, maxTransitionsPerFrame: 10
    }, // end streaming settings
    terrain: {
      cache: terrain,
      budgetMs: 1.5,
      install: chunk => installCollisionChunk(collisionWorld, chunk),
      remove: key => removeCollisionChunk(collisionWorld, key),
      visible(active, dormant) {
        const keys = new Set([...active, ...dormant])
        // Keep nearby scenery and sonar complete from the very first frame after relocation.
        const cx = Math.floor(player.x / TERRAIN_SIZE)
        const cy = Math.floor(player.y / TERRAIN_SIZE)
        for (let y = cy - 1; y <= cy + 1; y++) {
          for (let x = cx - 1; x <= cx + 1; x++) {
            if (x >= 0 && y >= 0 && x * TERRAIN_SIZE < MAP_WIDTH && y * TERRAIN_SIZE < MAP_HEIGHT) keys.add(toChunkKey(x, y))
          } // end columns
        } // end rows
        threeRenderer.setChunkVisibility(active, [...keys].filter(key => !active.includes(key)))
        sprites = []
        for (const key of keys) sprites.push(...terrain.read(key).sprites)
        registerStaticSonarSprites(sprites)
      } // end visible
    } // end streaming hooks
  }) // end world streaming
  const terrainReport = (): string[] => {
    const stats = worldStreaming.getDiagnostics()
    const r = stats.resources
    const c = terrain.report()
    return [
      'Zone encounters used ' + population.count,
      'Enemies sleeping ' + combatWorld.sleepingCount + ', pursuing ' + combatWorld.pursuit.size,
      'Terrain ' + c.mode + ', observer ' + stats.observerChunk.x + ',' + stats.observerChunk.y +
        ', active ' + stats.activeChunkCount + ', dormant ' + stats.dormantChunkCount + ', buffered ' + r.prefetch,
      'Resident ' + r.resident + '/' + r.limit + ', loading ' + r.pending + ', retiring ' + r.retiring +
        ', in flight ' + c.queued + ', ready ' + c.ready + ', probe cache ' + c.probes,
      'Installed ' + r.installed + ', evicted ' + r.evicted + ', background ' + c.generated + ', synchronous ' + c.misses +
        ', worker failures ' + c.failures,
      'Collision meshes ' + collisionWorld.chunkLookup.size + ', triangles ' + collisionWorld.bvhTriangleCount +
        ', local sonar objects ' + sprites.length + ', session peak streaming ms ' + r.peakMs.toFixed(2)
    ]
  } // end terrainReport

  const resizeViewport = (): void => {
    const { width: nextWidth, height: nextHeight } = getCanvasDimensions()
    // Centering offsets and display pixel ratio may change even at identical dimensions.
    currentCanvasWidth = nextWidth
    currentCanvasHeight = nextHeight
    threeRenderer.resize(currentCanvasWidth, currentCanvasHeight)
  } // end function resizeViewport

  window.addEventListener('resize', resizeViewport)
  const worldMapOverlay = createWorldMapOverlay({
    preview: () => ({ mapData: createMapData(), sprites: createSprites() }),
    pois: TEST_MAP_NAVIGATION_POIS,
    mapWidth: MAP_WIDTH,
    mapHeight: MAP_HEIGHT
  })
  const input = createInputState()
  const updateState = createUpdateState()
  const audio = createAudioController()
  const uiAudio = createUiAudioService(audio)
  uiAudio.installGlobalFocusAndActivationAudio(50)
  audio.prewarmEnemyAudioAssets()

  // Create the pickup world system — manages 3D meshes and audio beacons for
  // resident pickups and containers. The pickup store retains distant items.
  const pickupWorldSystem = createPickupWorldSystem({
    addMesh: (id, obj) => threeRenderer.addPickupMesh(id, obj),
    removeMesh: (id) => threeRenderer.removePickupMesh(id),
    beaconFactory: (soundPath, minDist, maxDist) =>
      audio.createPickupBeacon(soundPath, minDist, maxDist),
    itemDatabase: defaultItemDatabase,
    audioCuePaths: {
      metallic: 'assets/sounds/inventory/ammoPickup.ogg',
      electrical: 'assets/sounds/inventory/energycellpickup.ogg',
      heavyThunk: 'assets/sounds/inventory/rocketPickup.ogg',
      rareResonant: 'assets/sounds/inventory/rarePickup.ogg',
      industrial: 'assets/sounds/inventory/containerPickup.ogg',
      equip: 'assets/sounds/inventory/partPickup.ogg'
    }
  })

  let isPaused = false
  let isConsoleOpen = false
  let isNavigationMenuOpen = false
  let isWorldMapVisible = false
  let consoleResumeOnClose = false
  let queuedEnemySpawn: EnemyDefinitionConfig | null = null
  let isEditorModalOpen = false
  let editorCurrentEnemyId: EnemyId = 'tank'
  let isWeaponEditorOpen = false
  type ActiveEditorModalState = {
    modal: HTMLDivElement
    returnFocusTo: HTMLElement | null
    restoreBackgroundAriaHidden: () => void
    keydownHandler: (event: KeyboardEvent) => void
    focusInHandler: (event: FocusEvent) => void
  }
  let activeEditorModalState: ActiveEditorModalState | null = null
  let playerFireCooldownSeconds = 0
  let playerMeleeCooldownSeconds = 0
  let isReloading = false
  let hasPlayedEmptyClipForCurrentTriggerPull = false
  let pauseControlsCaptureActionId: ControlActionId | null = null
  let isDebugFpsModeEnabled = false
  let gameplayKeyboardInputEnabled = true

  const getUniversalAmmoResource = (): number => {
    return cargoInventory.getQuantity(UNIVERSAL_AMMO_ITEM_ID)
  } // end function getUniversalAmmoResource

  const setUniversalAmmoResource = (nextQuantityRaw: number): number => {
    const nextQuantity = Math.max(0, Math.floor(nextQuantityRaw))
    const currentQuantity = getUniversalAmmoResource()
    if (nextQuantity === currentQuantity) {
      return currentQuantity
    } // end if quantity unchanged

    if (nextQuantity > currentQuantity) {
      cargoInventory.addItem(UNIVERSAL_AMMO_ITEM_ID, nextQuantity - currentQuantity)
    } else {
      cargoInventory.removeItem(UNIVERSAL_AMMO_ITEM_ID, currentQuantity - nextQuantity)
    } // end if adding or removing ammo units
    return getUniversalAmmoResource()
  } // end function setUniversalAmmoResource

  const consumeUniversalAmmoResource = (requestedAmountRaw: number): number => {
    const requestedAmount = Math.max(0, Math.floor(requestedAmountRaw))
    if (requestedAmount <= 0) {
      return 0
    } // end if no ammo requested

    const beforeQuantity = getUniversalAmmoResource()
    cargoInventory.removeItem(UNIVERSAL_AMMO_ITEM_ID, requestedAmount)
    return Math.max(0, beforeQuantity - getUniversalAmmoResource())
  } // end function consumeUniversalAmmoResource

  const resetCargoInventoryToDefaults = (): void => {
    for (const stack of cargoInventory.getStacks()) {
      cargoInventory.removeItem(stack.itemId, stack.quantity)
    } // end for each existing stack
    const lootGenerator = createLootGenerator({ itemDatabase: defaultItemDatabase, lootTables: DEFAULT_LOOT_TABLES })
    cargoInventory.addItem(UNIVERSAL_AMMO_ITEM_ID, STARTING_UNIVERSAL_AMMO_QUANTITY)
  } // end function resetCargoInventoryToDefaults

  const formatInventoryStacks = (stacks: Array<{ itemId: string; quantity: number }>): string[] => {
    if (stacks.length <= 0) {
      return ['  empty']
    } // end if no stacks

    return stacks.map((stack) => {
      const definition = defaultItemDatabase.getById(stack.itemId)
      const itemName = definition?.name ?? 'Unknown Item'
      const stackWeight = (definition?.weightPerUnit ?? 0) * stack.quantity
      return `  ${stack.itemId} (${itemName}) qty:${stack.quantity} weight:${stackWeight.toFixed(2)}kg`
    })
  } // end function formatInventoryStacks

  const getInventorySummaryLines = (): string[] => {
    const stacks = cargoInventory.getStacks()
    return [
      `inventory.stacks = ${stacks.length}`,
      `inventory.cargoWeight = ${cargoInventory.getCargoWeight().toFixed(2)}kg`,
      ...formatInventoryStacks(stacks)
    ]
  } // end function getInventorySummaryLines

  const DEBUG_GRID_DEFAULT_COVERAGE_METERS = 30

  const weaponLoadout: PlayerWeaponDefinition[] = PLAYER_WEAPON_DEFINITIONS.map((weapon) => ({
    ...weapon,
    explosionSounds: [...weapon.explosionSounds]
  }))
  const meleeLoadout: PlayerMeleeWeaponDefinition[] = PLAYER_MELEE_WEAPON_DEFINITIONS.map((weapon) => ({
    ...weapon,
    swingSoundPaths: [...weapon.swingSoundPaths]
  }))
  let activeLoadoutEffectModifiers: PartEffectModifier[] = []
  let activeRangedSlot: WeaponMountSlot = 'RightHand'
  for (const weapon of weaponLoadout) audio.prepareReload(weapon.reloadDefinition)
  let playerWeapon = weaponLoadout.find((weapon) => weapon.id === 'basic.pistol') ?? weaponLoadout[0]!
  let equippedMeleeWeapon = meleeLoadout[0] ?? null
  let missileLockProgressMs = 0
  let missileLockTargetId: number | null = null
  let missileLockConfirmed = false
  let missileLockToneTimerSeconds = 0
  let destinationPoiId: string | null = null
  let devTimeScale = 1
  let devAiEnabled = true
  let devPhysicsDebugEnabled = false
  let devAudioDebugEnabled = false
  let devEventsDebugEnabled = false
  let devCurrentHeat = 0
  let devMaxHeat = 100
  let devHeatState: HeatState = 'NORMAL'
  let devLastDamageAmount = 0
  let devLastDamageType = 'none'
  let devLastEvent = 'none'
  let devEventCounter = 0
  const devEventLog: string[] = []
  const devDiagnosticsLog: string[] = []
  let devDiagnosticsEnabled = false
  let devDiagnosticsPartEffectsEnabled = true
  const devDiagnosticsLastEntryMs = new Map<string, number>()
  const devTimers = new Map<string, number>()
  let devVelocityX = 0
  let devVelocityY = 0
  let devVelocityZ = 0
  let devPrevX = player.x
  let devPrevY = player.y
  let devPrevZ = player.z ?? 0
  let devLastHitLocation = 'none'
  let devLastHeatGain = 0
  let devLastEnergyDrain = 0
  let devLastActiveEnergyUseTimeMs = Number.NEGATIVE_INFINITY
  const profiler = createProfiler()
  const simulation = createSimulationClock()
  let devFps = 0
  let devPreviousSpeed = 0
  let devApproxAcceleration = 0
  let devTargetLockedId: number | null = null
  let devTargetLockedName = 'None'
  let previousSubsystemTargetId: number | null = null
  let previousSubsystemNavLeft = false
  let previousSubsystemNavRight = false
  let previousSubsystemNavUp = false
  let previousSubsystemNavDown = false
  let wasSubsystemSelectionUnlocked = false
  let lastAnnouncedSubsystemTargetId: number | null = null
  let lastAnnouncedSubsystemNodeId: string | null = null
  let devLastKnownLockTargetName = 'None'
  let devTargetLockMaxProgress = 100
  let devEnemyCount = 0
  let devProjectileCount = 0
  let isRuntimeDebugOverlayVisible = false
  let pauseOverlayMode: PauseOverlayMode = 'pause'
  let pauseDebugActiveTab: PauseDebugTabId = 'runtime'
  let pauseInventoryActiveCategory: ItemCategory = 'supplies'
  let pauseInventoryActionStatus = 'Inventory ready.'
  let pauseContainerInventoryActiveCategory: ItemCategory = 'supplies'
  let pauseContainerTransferStatus = 'Container ready.'
  let activeContainerTransferId: string | null = null
  let pauseLoadoutActiveView: LoadoutViewId = 'Head'
  let garageView: GarageViewController | null = null
  let devHeatMultiplier = 1
  let devEnergyRegenRate = 1
  let devCoolingRate = 1
  let devEmergencyCoolingActive = false
  let devMovementScale = 1
  let devStaggerScale = 1
  let devOverencumbranceThresholds: OverencumbranceThresholds = {
    ...DEFAULT_OVERENCUMBRANCE_THRESHOLDS
  }
  let devTractionMultiplier = 1
  let devDriftMultiplier = 1
  let devMeleeDashSpeedMultiplier = 3
  let devAudioPitchScale = 1
  let devAudioVolumeScale = 1
  let devPickupBeaconMaxDistance = 50
  let devPickupBeaconIntervalSeconds = 3
  let devGridEnabled = false
  let devGridCoverageMeters = DEBUG_GRID_DEFAULT_COVERAGE_METERS
  let devGridCenterX = player.x
  let devGridCenterY = player.y
  let devInfiniteHp = false
  let devInfiniteEp = false
  let devInfiniteCooling = false
  let devWeightlessMode = false
  let devGhostMode = false
  let devEnergyStarved = false
  let activeMeleeDash: ActiveMeleeDashState | null = null
  let minigunShotAccumulator = 0
  let minigunPendingShots = 0
  let minigunSustainSeconds = 0
  let minigunRecoveryDelaySeconds = 0
  let minigunLastTriggerReleaseMs = 0
  let minigunRaycastsThisSecond = 0
  let minigunRaycastsPerSecond = 0
  let minigunRaycastWindowSeconds = 0
  let minigunFrameRaycasts = 0
  let minigunFrameImpactEffects = 0
  let minigunFrameTracerCount = 0
  let minigunFrameProcessingMs = 0
  let minigunShotSequence = 0
  let minigunLastImpactX = Number.NaN
  let minigunLastImpactY = Number.NaN
  let minigunLastImpactZ = Number.NaN
  let minigunLastImpactTimeMs = Number.NEGATIVE_INFINITY
  let targetingScheduleEventToken = 0
  let audioScheduleEventToken = 0
  let previousTargetingHotState = false
  let previousTargetCount = 0
  let targetRefinementSliceCursor = 0
  let ambienceSliceCursor = 0
  let pitchAssistHasTargetLock = false
  let pitchAssistLockRefiningActive = false
  let pitchAssistTargetElevationOffset = 0
  let previousPitchAssistLockProgress = 0
  let currentTargetId: number | null = null
  let lastAnnouncedTargetId: number | null = null
  let pendingTargetId: number | null = null
  let pendingTargetStartTime = 0
  const targetAnnouncementCooldowns = new Map<number, number>()
  let activeTargetTypeCounts = new Map<string, number>()
  let activeAnnouncementTargets = new Map<number, TargetableEnemyRender>()

  const DEV_PART_SLOTS = [
    'Head',
    'Computer',
    'ExoShell',
    'Generator',
    'ThermalRegulator',
    'Movement',
    'LeftArm',
    'RightArm',
    'ShoulderLeft',
    'ShoulderRight',
    'LeftHand',
    'RightHand',
    'Legs',
    'Utility1',
    'Utility2',
    'FlightSystem'
  ] as const
  type DevPartSlot = typeof DEV_PART_SLOTS[number]
  type DevPartState = {
    partId: string
    partType: string
    name: string
    integrity: number
    maxIntegrity: number
    armorValue: number
    online: boolean
    weight: number
    PDEF: number
    EDEF: number
    energyDrain: number
    energyCapacity?: number
    idleEnergyRegen?: number
    movingEnergyRegen?: number
    flyingEnergyRegen?: number
    regenDelay?: number
    heatCapacity?: number
    mobilityType?: string
    heatGeneration?: number
    heatDissipation?: number
    emergencyCooling?: number
    powerOutput?: number
    ratedLoad?: number
    liftCapacity?: number
    flightType?: string
    rotorCount?: number
    verticalTakeoffTime?: number
    flightStability?: number
    speedModifier?: number
    terrainMultiplier?: number
    groundAcceleration?: number
    groundDeceleration?: number
    maxForwardSpeed?: number
    maxReverseSpeed?: number
    maxStrafeSpeed?: number
    turnRate?: number
    terrainPenaltyMultiplier?: number
    energyUse?: number
    range?: number
    lockOn?: number
    accuracy?: number
    sensorStrength?: number
    specialEffects: string[]
    passiveBonuses: string[]
    activeAbilities: string[]
  }

  const createPlaceholderPart = (slot: DevPartSlot): DevPartState => ({
    partId: `placeholder.${slot}`,
    partType: 'Placeholder',
    name: `${slot} Placeholder`,
    integrity: 100,
    maxIntegrity: 100,
    armorValue: 0,
    ratedLoad: 0,
    online: true,
    weight: 0,
    PDEF: 0,
    EDEF: 0,
    energyDrain: 0,
    specialEffects: [],
    passiveBonuses: [],
    activeAbilities: []
  })

  const defaultPartOverrides: Partial<Record<DevPartSlot, Partial<DevPartState>>> = {
    Head: {
      partId: 'basic.head',
      partType: 'Head',
      name: 'Basic Head',
      integrity: 120,
      maxIntegrity: 120,
      weight: 70,
      PDEF: 18,
      EDEF: 24,
      energyDrain: 1,
      passiveBonuses: ['Targeting stability +2%']
    },
    Computer: {
      partId: 'basic.computer',
      partType: 'Computer',
      name: 'Basic Computer',
      integrity: 90,
      maxIntegrity: 90,
      weight: 40,
      PDEF: 4,
      EDEF: 8,
      energyDrain: 1,
      passiveBonuses: ['Navigation assist enabled']
    },
    ExoShell: {
      partId: 'basic.exoshell',
      partType: 'Core/ExoShell',
      name: 'Basic ExoShell',
      integrity: 420,
      maxIntegrity: 420,
      weight: 460,
      PDEF: 140,
      EDEF: 105,
      energyDrain: 0,
      passiveBonuses: ['Core chassis stabilization']
    },
    Generator: {
      partId: 'basic.generator',
      partType: 'Generator',
      name: 'Basic Generator',
      integrity: 180,
      maxIntegrity: 180,
      weight: 170,
      PDEF: 12,
      EDEF: 14,
      energyDrain: -6,
      energyCapacity: player.maxEp,
      idleEnergyRegen: 6,
      movingEnergyRegen: 4.2,
      flyingEnergyRegen: 2.6,
      regenDelay: 1500,
      powerOutput: player.maxEp,
      passiveBonuses: ['Idle EP regeneration enabled']
    },
    ThermalRegulator: {
      partId: 'basic.thermal',
      partType: 'Thermal Regulator',
      name: 'Basic Thermal Regulator',
      integrity: 140,
      maxIntegrity: 140,
      weight: 95,
      PDEF: 10,
      EDEF: 12,
      energyDrain: 2,
      heatCapacity: devMaxHeat,
      heatDissipation: 12,
      passiveBonuses: ['Cooling loop online']
    },
    Movement: {
      partId: 'basic.legs',
      partType: 'Movement',
      name: 'Basic Legs',
      integrity: 260,
      maxIntegrity: 260,
      weight: 290,
      PDEF: 22,
      EDEF: 16,
      energyDrain: 4,
      mobilityType: 'Walker',
      ratedLoad: 1600,
      speedModifier: 1,
      terrainMultiplier: 1,
      groundAcceleration: 4.9,
      groundDeceleration: 5.2,
      maxForwardSpeed: 6.4,
      maxReverseSpeed: 4.6,
      maxStrafeSpeed: 4.2,
      turnRate: 1.8,
      terrainPenaltyMultiplier: 1,
      energyUse: 3.6,
      passiveBonuses: ['Ground traction standard']
    },
    LeftArm: {
      partId: 'basic.left-arm',
      partType: 'Arm',
      name: 'Basic Left Arm',
      integrity: 160,
      maxIntegrity: 160,
      weight: 120,
      PDEF: 18,
      EDEF: 12,
      energyDrain: 1,
      passiveBonuses: ['Melee actuator stability']
    },
    RightArm: {
      partId: 'basic.right-arm',
      partType: 'Arm',
      name: 'Basic Right Arm',
      integrity: 160,
      maxIntegrity: 160,
      weight: 120,
      PDEF: 18,
      EDEF: 12,
      energyDrain: 1,
      passiveBonuses: ['Recoil dampening +5%']
    },
    ShoulderLeft: {
      partId: 'empty.left-shoulder',
      partType: 'Shoulder Mount',
      name: 'Empty',
      integrity: 0,
      maxIntegrity: 100,
      online: false,
      weight: 0,
      PDEF: 0,
      EDEF: 0,
      energyDrain: 0
    },
    ShoulderRight: {
      partId: 'basic.plasma-cannon',
      partType: 'Shoulder Mount',
      name: 'Plasma Cannon',
      integrity: 140,
      maxIntegrity: 140,
      online: true,
      weight: 180,
      PDEF: 12,
      EDEF: 18,
      energyDrain: 6,
      heatGeneration: 8,
      activeAbilities: ['Mapped to current plasma cannon behavior and stats']
    },
    LeftHand: {
      partId: 'basic.sword',
      partType: 'Hand Weapon',
      name: 'Basic Sword',
      integrity: 130,
      maxIntegrity: 130,
      weight: 85,
      PDEF: 7,
      EDEF: 6,
      energyDrain: 2,
      heatGeneration: 1,
      activeAbilities: ['Mapped to current melee sword behavior']
    },
    RightHand: {
      partId: 'basic.pistol',
      partType: 'Hand Weapon',
      name: 'Basic Pistol',
      integrity: 130,
      maxIntegrity: 130,
      weight: 72,
      PDEF: 7,
      EDEF: 6,
      energyDrain: 2,
      heatGeneration: 2,
      activeAbilities: ['Mapped to current pistol behavior and stats']
    },
    Legs: {
      partId: 'basic.legs.display',
      partType: 'Leg Chassis',
      name: 'Basic Legs',
      integrity: 260,
      maxIntegrity: 260,
      weight: 0,
      PDEF: 0,
      EDEF: 0,
      energyDrain: 0,
      passiveBonuses: ['Mirrors movement subsystem loadout']
    },
    Utility1: {
      partId: 'basic.utility1',
      partType: 'Utility',
      name: 'Basic Utility 1',
      integrity: 100,
      maxIntegrity: 100,
      weight: 55,
      PDEF: 4,
      EDEF: 5,
      energyDrain: 1,
      passiveBonuses: ['Auxiliary sensor burst']
    },
    Utility2: {
      partId: 'basic.jetpack',
      partType: 'Utility',
      name: 'Basic Jetpack',
      integrity: 115,
      maxIntegrity: 115,
      weight: 95,
      PDEF: 8,
      EDEF: 10,
      energyDrain: 6,
      heatGeneration: 5,
      liftCapacity: 1600,
      flightType: 'jet',
      rotorCount: 1,
      verticalTakeoffTime: 3.2,
      flightStability: 1,
      speedModifier: 1,
      energyUse: 2.2,
      activeAbilities: ['Flight assist enabled']
    },
    FlightSystem: {
      partId: 'basic.flight',
      partType: 'Flight System',
      name: 'Flight Link',
      integrity: 100,
      maxIntegrity: 100,
      online: true,
      weight: 0,
      PDEF: 0,
      EDEF: 0,
      energyDrain: 0,
      liftCapacity: 1600,
      passiveBonuses: ['Linked to Utility 2 flight system']
    }
  }

  const devParts = new Map<DevPartSlot, DevPartState>(DEV_PART_SLOTS.map((slot) => {
    const basePart = createPlaceholderPart(slot)
    const override = defaultPartOverrides[slot]
    return [slot, { ...basePart, ...override }]
  }))
  const garageStore = createGarageStore()

  // The garage seeds starter equipment only for new inventories.
  configurePartStatResolver({
    getDefinition: garageStore.getDefinition,
    getInstance: garageStore.getInstance
  })

  const UTILITY2_FLIGHT_PART_PRESETS: Readonly<Record<string, Partial<DevPartState>>> = {
    'basic.jetpack': {
      partId: 'basic.jetpack',
      partType: 'Utility',
      name: 'Basic Jetpack',
      weight: 95,
      PDEF: 8,
      EDEF: 10,
      energyDrain: 6,
      heatGeneration: 5,
      liftCapacity: 1600,
      flightType: 'jet',
      rotorCount: 1,
      verticalTakeoffTime: 3.2,
      flightStability: 1,
      speedModifier: 1,
      energyUse: 2.2,
      activeAbilities: ['Flight assist enabled']
    },
    'basic.rotor.basic': {
      partId: 'basic.rotor.basic',
      partType: 'Utility',
      name: 'Basic Rotor Flight Pack',
      weight: 98,
      PDEF: 8,
      EDEF: 10,
      energyDrain: 5,
      heatGeneration: 2.4,
      liftCapacity: 1725,
      flightType: 'rotor',
      rotorCount: 1,
      verticalTakeoffTime: 4.2,
      flightStability: 1.05,
      speedModifier: 1,
      energyUse: 1.4,
      activeAbilities: ['Rotor flight assist enabled']
    },
    'basic.rotor.dual': {
      partId: 'basic.rotor.dual',
      partType: 'Utility',
      name: 'Dual-Rotor Flight Pack',
      weight: 110,
      PDEF: 9,
      EDEF: 11,
      energyDrain: 6,
      heatGeneration: 2.2,
      liftCapacity: 1900,
      flightType: 'rotor',
      rotorCount: 2,
      verticalTakeoffTime: 3.9,
      flightStability: 1.25,
      speedModifier: 1.05,
      energyUse: 1.35,
      activeAbilities: ['Rotor flight assist enabled']
    },
    'basic.rotor.tri': {
      partId: 'basic.rotor.tri',
      partType: 'Utility',
      name: 'Tri-Rotor Flight Pack',
      weight: 126,
      PDEF: 10,
      EDEF: 12,
      energyDrain: 6.5,
      heatGeneration: 2,
      liftCapacity: 2125,
      flightType: 'rotor',
      rotorCount: 3,
      verticalTakeoffTime: 3.6,
      flightStability: 1.45,
      speedModifier: 1.08,
      energyUse: 1.3,
      activeAbilities: ['Rotor flight assist enabled']
    }
  }

  const LOADOUT_SLOT_VIEWS: ReadonlyArray<{ id: LoadoutViewId; slot?: DevPartSlot }> = [
    { id: 'Head', slot: 'Head' },
    { id: 'Core/ExoShell', slot: 'ExoShell' },
    { id: 'Generator', slot: 'Generator' },
    { id: 'Thermal', slot: 'ThermalRegulator' },
    { id: 'Movement', slot: 'Movement' },
    { id: 'Left Arm', slot: 'LeftArm' },
    { id: 'Right Arm', slot: 'RightArm' },
    { id: 'Left Shoulder', slot: 'ShoulderLeft' },
    { id: 'Right Shoulder', slot: 'ShoulderRight' },
    { id: 'Legs', slot: 'Legs' },
    { id: 'Utility 1', slot: 'Utility1' },
    { id: 'Utility 2', slot: 'Utility2' },
    { id: 'Aggregate Stats' },
    { id: 'Left Hand', slot: 'LeftHand' },
    { id: 'Right Hand', slot: 'RightHand' }
  ]

  const AGGREGATE_PART_SLOTS: ReadonlySet<DevPartSlot> = new Set([
    'Head',
    'Computer',
    'ExoShell',
    'Generator',
    'ThermalRegulator',
    'Movement',
    'LeftArm',
    'RightArm',
    'ShoulderLeft',
    'ShoulderRight',
    'LeftHand',
    'RightHand',
    'Utility1',
    'Utility2'
  ])

  const knownPois: KnownPoi[] = TEST_MAP_NAVIGATION_POIS.map((poi) => ({
    id: poi.id,
    name: poi.name,
    category: poi.category,
    position: { x: poi.x, y: poi.y, z: 0 }
  }))
  const discoveredPoiIds = new Set<string>(knownPois.map((poi) => poi.id))
  const expandedNavigationCategories = new Set<NavigationCategoryId>(['cities', 'towns', 'outposts', 'other'])
  const navigationPoiButtons = new Map<string, HTMLButtonElement>()

  const clearGameplayInputs = (): void => {
    input.moveForward = false
    input.moveBack = false
    input.strafeLeft = false
    input.strafeRight = false
    input.turnLeft = false
    input.turnRight = false
    input.lookUp = false
    input.lookDown = false
    input.subsystemSelectModifier = false
    input.pitchResetPending = false
    input.fireHeld = false
    input.firePending = false
    input.reloadPending = false
    input.meleePending = false
    input.flightTogglePending = false
    input.sonarPingPending = false
    input.snapNorthPending = false
    input.snapEastPending = false
    input.snapSouthPending = false
    input.snapWestPending = false
    input.snapLeftPending = false
    input.snapRightPending = false
    input.selectedWeaponSlot = null
    input.spawnTankPending = false
    input.spawnStrikerPending = false
    input.spawnBrutePending = false
    input.spawnHelicopterPending = false
    input.spawnBruiserPending = false
    input.spawnTestDummyPending = false
    input.refillEpPending = false
    input.refillHpPending = false
    input.speakHpPending = false
    input.speakEpPending = false
    input.speakCoordsPending = false
    input.speakDestinationPending = false
    hasPlayedEmptyClipForCurrentTriggerPull = false
  } // end function clearGameplayInputs

  const isGarageModalOpen = (): boolean => {
    return document.querySelector('.garage-modal-overlay') instanceof HTMLElement
  }

  const closeGarageModals = (): void => {
    const overlays = document.querySelectorAll('.garage-modal-overlay')
    overlays.forEach((overlay) => {
      overlay.dispatchEvent(new CustomEvent<boolean>('garage:close', { bubbles: true, detail: false }))
    })
  }

  const registerA11yMenu = (menuElement: Element | null, focusAnchor: Element | null): void => {
    if (!(menuElement instanceof HTMLElement) || !(focusAnchor instanceof HTMLElement)) {
      return
    }
    accessibilityModeManager.registerMenu(menuElement, focusAnchor)
  }

  accessibilityModeManager.configure({
    gameRoot: canvas,
    onGameplayInputToggle: (enabled) => {
      gameplayKeyboardInputEnabled = enabled
      if (!enabled) {
        clearGameplayInputs()
      }
    }
  })

  registerA11yMenu(pauseOverlayElement, pauseMenuAnchorElement)
  registerA11yMenu(navigationOverlayElement, navigationMenuAnchorElement)
  registerA11yMenu(devConsoleOverlayElement, devConsoleAnchorElement)
  registerA11yMenu(enemyEditorModalElement, enemyEditorTitleElement)
  registerA11yMenu(weaponEditorModalElement, weaponEditorTitleElement)

  accessibilityModeManager.enterGameMode()

  const getWeaponReloadCost = (weapon: PlayerWeaponDefinition): number => {
    if (Math.max(0, weapon.ammoResourcePerRound) <= 0) {
      return 0
    }
    const missingRounds = Math.max(0, Math.round(weapon.clipSize) - Math.round(weapon.ammoInClip))
    return missingRounds * Math.max(0, weapon.ammoResourcePerRound)
  } // end function getWeaponReloadCost

  const getWeaponHeatPerShot = (weapon: PlayerWeaponDefinition): number => {
    if (Number.isFinite(weapon.heatPerShot)) {
      return Math.max(0, Number(weapon.heatPerShot))
    }

    const baseShotPower = Math.max(1, weapon.damagePerShot * Math.max(1, weapon.projectileCount))
    const weaponTypeMultiplier = weapon.weaponType === 'missile' ? 0.24 : 0.12
    return Math.max(0.5, baseShotPower * weaponTypeMultiplier)
  } // end function getWeaponHeatPerShot

  const applyWeaponHeatGain = (weapon: PlayerWeaponDefinition): number => {
    if (devInfiniteCooling) {
      devLastHeatGain = 0
      devCurrentHeat = 0
      return 0
    }

    const heatGain = getWeaponHeatPerShot(weapon) * Math.max(0, devHeatMultiplier)
    devLastHeatGain = heatGain
    devCurrentHeat = Math.min(devMaxHeat, devCurrentHeat + heatGain)
    return heatGain
  } // end function applyWeaponHeatGain

  const INCOMING_HEAT_TYPE_MULTIPLIER: Record<IncomingDamageType, number> = {
    physical: 0.8,
    energy: 1,
    explosive: 0.9,
    incoming: 0.85
  }

  const normalizeIncomingDamageType = (rawType: string): IncomingDamageType => {
    const normalized = rawType.trim().toLowerCase()
    if (normalized === 'physical' || normalized === 'energy' || normalized === 'explosive' || normalized === 'incoming') {
      return normalized
    }
    return 'incoming'
  } // end function normalizeIncomingDamageType

  const getIncomingDamageHeatGain = (damageAmount: number, damageType: IncomingDamageType): number => {
    // TODO(Ticket 21): replace damage amount proxy with true attacker heatDamage once full combat resolution order is implemented.
    const heatDamageProxy = Math.max(0, damageAmount)
    const typeMultiplier = INCOMING_HEAT_TYPE_MULTIPLIER[damageType] ?? INCOMING_HEAT_TYPE_MULTIPLIER.incoming
    return heatDamageProxy * typeMultiplier * Math.max(0, devHeatMultiplier)
  } // end function getIncomingDamageHeatGain

  const applyIncomingDamageHeatGain = (damageAmount: number, damageType: IncomingDamageType): number => {
    if (devInfiniteCooling) {
      devCurrentHeat = 0
      return 0
    }

    const heatGain = getIncomingDamageHeatGain(damageAmount, damageType)
    devCurrentHeat = Math.min(devMaxHeat, devCurrentHeat + heatGain)
    return heatGain
  } // end function applyIncomingDamageHeatGain

  const consumePlayerEnergy = (amount: number): number => {
    const requestedAmount = Math.max(0, amount)
    if (requestedAmount <= 0) {
      return 0
    }

    if (devInfiniteEp) {
      player.ep = player.maxEp
      return 0
    }

    const energyBefore = player.ep
    player.ep = Math.max(0, player.ep - requestedAmount)
    return Math.max(0, energyBefore - player.ep)
  } // end function consumePlayerEnergy

  const speakSystemAnnouncement = (message: string): void => {
    if (runtimeDebugSpeechStatusElement instanceof HTMLElement) {
      setHudText(runtimeDebugSpeechStatusElement, message)
    }
    if (!('speechSynthesis' in window)) {
      return
    }
    const utterance = new SpeechSynthesisUtterance(message)
    utterance.rate = 1
    utterance.pitch = 1
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
  } // end function speakSystemAnnouncement

  const INVENTORY_AUDIO_CUE_PATHS = {
    metallic: 'assets/sounds/inventory/ammoPickup.ogg',
    electrical: 'assets/sounds/inventory/energycellpickup.ogg',
    heavyThunk: 'assets/sounds/inventory/rocketPickup.ogg',
    rareResonant: 'assets/sounds/inventory/rarePickup.ogg',
    industrial: 'assets/sounds/inventory/containerPickup.ogg',
    equip: 'assets/sounds/inventory/partPickup.ogg'
  } as const

  let lastInventoryCueTimeMs = 0

  const playInventoryCue = (path: string, forceImmediate = false): void => {
    const nowMs = performance.now()
    if (!forceImmediate && (nowMs - lastInventoryCueTimeMs) < 120) {
      return
    } // end if inventory cue cooldown active
    lastInventoryCueTimeMs = nowMs
    audio.fireGunshot(path)
  } // end function playInventoryCue

  const resolveInventoryItemCuePath = (itemId: string): string => {
    const definition = defaultItemDatabase.getById(itemId)
    if (!definition) {
      return INVENTORY_AUDIO_CUE_PATHS.metallic
    } // end if item definition is unavailable

    const normalizedId = itemId.toLowerCase()
    if (definition.rarity >= 4) {
      return INVENTORY_AUDIO_CUE_PATHS.rareResonant
    } // end if rare item should use resonant cue

    if (normalizedId.includes('rocket') || normalizedId.includes('missile')) {
      return INVENTORY_AUDIO_CUE_PATHS.heavyThunk
    } // end if explosive ammo category cue

    if (normalizedId.includes('energy') || definition.useActionId === 'restore_ep') {
      return INVENTORY_AUDIO_CUE_PATHS.electrical
    } // end if energy category cue

    if (definition.category === 'parts') {
      return INVENTORY_AUDIO_CUE_PATHS.equip
    } // end if part category cue

    return INVENTORY_AUDIO_CUE_PATHS.metallic
  } // end function resolveInventoryItemCuePath

  const resolveInventoryItemName = (itemId: string): string => {
    return defaultItemDatabase.getById(itemId)?.name ?? itemId
  } // end function resolveInventoryItemName

  const formatStacksForPickupSpeech = (stacks: readonly InventoryStack[]): string => {
    return stacks
      .filter((stack) => stack.quantity > 0)
      .map((stack) => `${resolveInventoryItemName(stack.itemId)} ${stack.quantity}`)
      .join(', ')
  } // end function formatStacksForPickupSpeech

  const announceInventoryInteraction = (
    message: string,
    options?: { cuePath?: string | readonly string[]; forceCue?: boolean; speak?: boolean }
  ): void => {
    const shouldSpeak = options?.speak ?? true
    if (runtimeDebugSpeechStatusElement instanceof HTMLElement) {
      setHudText(runtimeDebugSpeechStatusElement, message)
    } // end if runtime speech status element exists
    const cuePaths = Array.isArray(options?.cuePath)
      ? options.cuePath
      : (options?.cuePath ? [options.cuePath] : [])
    for (const cuePath of cuePaths) {
      playInventoryCue(cuePath, options?.forceCue ?? false)
    } // end for each inventory cue path
    if (shouldSpeak) {
      speakSystemAnnouncement(message)
    }
  } // end function announceInventoryInteraction

  /**
   * Parse a spawn coordinate expression that may include player-relative references.
   * Supports:
   *   - Plain numbers:          "50"        → 50
   *   - player.x / player.y / player.z:     → current player value
   *   - player.x+5 / player.y-10:           → player value ± offset
   *
   * @param expr   Raw string token from command args
   * @param axis   Which player axis this coord corresponds to ("x"|"y"|"z")
   * @returns      Resolved numeric coordinate, or NaN if unparseable
   */
  const parseSpawnCoord = (expr: string, axis: 'x' | 'y' | 'z'): number => {
    const trimmed = expr.trim().replace(/,+$/, '') // strip trailing comma
    // Plain number
    const plain = Number(trimmed)
    if (Number.isFinite(plain)) {
      return plain
    } // end if plain number

    // player.x / player.y / player.z with optional +/- offset
    const relativePattern = /^player\.(x|y|z)\s*([+-]\s*[\d.]+)?$/i
    const match = relativePattern.exec(trimmed)
    if (!match) {
      return NaN
    } // end if unrecognized expression

    const playerAxisKey = match[1]?.toLowerCase() as 'x' | 'y' | 'z'
    const baseValue: number =
      playerAxisKey === 'x' ? player.x
      : playerAxisKey === 'y' ? player.y
      : (player.z ?? 0)
    const offsetPart = match[2]
    if (!offsetPart) {
      return baseValue
    } // end if no offset
    const offset = Number(offsetPart.replace(/\s/g, ''))
    return Number.isFinite(offset) ? baseValue + offset : baseValue
  } // end function parseSpawnCoord

  /**
   * Parse optional trailing coordinate arguments from a spawn command.
   * Expected format (space or comma-separated, merged): "x, y, z" or "x y z"
   * Returns null if args are absent/invalid (caller falls back to player position).
   */
  const parseSpawnCoords = (
    rawArgs: string[],
    startIndex: number
  ): { x: number; y: number; z: number } | null => {
    // Join remaining args and split by commas or whitespace to get individual tokens
    const remaining = rawArgs.slice(startIndex).join(' ')
    if (!remaining.trim()) {
      return null
    } // end if no coordinate args
    const tokens = remaining.split(/[\s,]+/).filter((t) => t.length > 0)
    if (tokens.length < 3) {
      return null
    } // end if not enough coordinate tokens
    const x = parseSpawnCoord(tokens[0] ?? '', 'x')
    const y = parseSpawnCoord(tokens[1] ?? '', 'y')
    const z = parseSpawnCoord(tokens[2] ?? '', 'z')
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      return null
    } // end if any coordinate is invalid
    return { x, y, z: Math.max(0, z) } // always clamp z to ground or above
  } // end function parseSpawnCoords

  const updateEmergencyCoolingState = (): void => {
    const thermalPart = getDevPartState('ThermalRegulator')
    const emergencyCoolingAvailable = thermalPart.online && thermalPart.integrity > 0
    const heatRatio = devCurrentHeat / Math.max(1, devMaxHeat)
    const wasEmergencyCoolingActive = devEmergencyCoolingActive

    if (!emergencyCoolingAvailable) {
      devEmergencyCoolingActive = false
    } else if (devEmergencyCoolingActive) {
      if (heatRatio <= EMERGENCY_COOLING_DISENGAGE_RATIO) {
        devEmergencyCoolingActive = false
      }
    } else if (heatRatio >= EMERGENCY_COOLING_ENGAGE_RATIO) {
      devEmergencyCoolingActive = true
    }

    if (devEmergencyCoolingActive !== wasEmergencyCoolingActive) {
      if (devEmergencyCoolingActive) {
        nextEventTag('Emergency cooling engaged')
        speakSystemAnnouncement('Emergency Cooling Engaged')
      } else {
        nextEventTag('Emergency cooling disengaged')
        speakSystemAnnouncement('Emergency Cooling disengaged')
      }
    }
  } // end function updateEmergencyCoolingState

  const getPassiveCoolingRatePerSecond = (): number => {
    const thermalPart = getDevPartState('ThermalRegulator')
    if (!thermalPart.online || thermalPart.integrity <= 0) {
      return 0
    }

    const baseCooling = devEmergencyCoolingActive
      ? Math.max(0, thermalPart.emergencyCooling ?? 0)
      : Math.max(0, thermalPart.heatDissipation ?? 0)
    return baseCooling * Math.max(0, devCoolingRate)
  } // end function getPassiveCoolingRatePerSecond

  const getPassiveEnergyDrainPerSecond = (): number => {
    getDevMechStatsSnapshot()
    return cachedDrain
  } // end function getPassiveEnergyDrainPerSecond

  const getEnergyRegenDelayMs = (): number => {
    const generatorPart = getDevPartState('Generator')
    if (!generatorPart.online || generatorPart.integrity <= 0) {
      return Number.POSITIVE_INFINITY
    }
    return Math.max(0, generatorPart.regenDelay ?? 1500)
  } // end function getEnergyRegenDelayMs

  const getGeneratorEnergyRegenProfile = (): {
    idle: number
    moving: number
    flying: number
  } => {
    const generatorPart = getDevPartState('Generator')
    if (!generatorPart.online || generatorPart.integrity <= 0) {
      return { idle: 0, moving: 0, flying: 0 }
    }

    const fallbackIdleRegen = Math.max(0, -(generatorPart.energyDrain ?? 0))
    return {
      idle: Math.max(0, generatorPart.idleEnergyRegen ?? fallbackIdleRegen),
      moving: Math.max(0, generatorPart.movingEnergyRegen ?? (fallbackIdleRegen * 0.7)),
      flying: Math.max(0, generatorPart.flyingEnergyRegen ?? (fallbackIdleRegen * 0.45))
    }
  } // end function getGeneratorEnergyRegenProfile

  const isPlayerUsingMovingEnergyRegenMode = (): boolean => {
    if (player.isFlying) {
      return false
    }

    const planarSpeed = Math.hypot(devVelocityX, devVelocityY)
    return planarSpeed > 0.2
      || input.moveForward
      || input.moveBack
      || input.strafeLeft
      || input.strafeRight
      || input.turnLeft
      || input.turnRight
  } // end function isPlayerUsingMovingEnergyRegenMode

  const getPartEffectRuntimeContext = (
    options: {
      currentWeaponType?: 'ballistic' | 'energy' | 'missile'
      targetEnemyType?: string
    } = {}
  ): PartEffectRuntimeContext => {
    const epRatio = Math.max(0, Math.min(1, player.ep / Math.max(1, player.maxEp)))
    const heatRatio = Math.max(0, Math.min(1, devCurrentHeat / Math.max(1, devMaxHeat)))
    const isMoving = isPlayerUsingMovingEnergyRegenMode()
    const isFlying = !!player.isFlying
    return {
      epRatio,
      heatRatio,
      isFlying,
      isMoving,
      isStandingStill: !isMoving && !isFlying,
      currentWeaponType: options.currentWeaponType,
      targetEnemyType: options.targetEnemyType
    }
  } // end function getPartEffectRuntimeContext

  const pushDiagnosticLogEntry = (channel: 'part-effects', message: string): void => {
    if (!devDiagnosticsEnabled) {
      return
    }
    if (channel === 'part-effects' && !devDiagnosticsPartEffectsEnabled) {
      return
    }
    const timestampSeconds = (performance.now() / 1000).toFixed(2)
    const nextEntry = `${timestampSeconds} [${channel}] ${message}`
    devDiagnosticsLog.unshift(nextEntry)
    while (devDiagnosticsLog.length > 400) {
      devDiagnosticsLog.pop()
    }
    if (isPaused && pauseDebugActiveTab === 'diagnostics') {
      updatePauseDebugTabs()
    }
  } // end function pushDiagnosticLogEntry

  const applyPartEffectsWithDiagnostics = (
    baseValue: number,
    target: PartEffectTarget,
    context: PartEffectRuntimeContext,
    traceLabel: string
  ): number => {
    const appliedValue = applyPartEffectModifiers(baseValue, activeLoadoutEffectModifiers, target, context)
    if (!devDiagnosticsEnabled || !devDiagnosticsPartEffectsEnabled || activeLoadoutEffectModifiers.length <= 0) {
      return appliedValue
    }

    const activeModifiers = activeLoadoutEffectModifiers.filter((modifier) => modifier.target === target && isPartEffectModifierActive(modifier, context))
    if (activeModifiers.length <= 0) {
      return appliedValue
    }

    const dedupeKey = `${traceLabel}|${target}|${context.currentWeaponType ?? 'none'}|${context.targetEnemyType ?? 'none'}|${context.isFlying ? 'f' : 'g'}|${context.isMoving ? 'm' : 's'}`
    const nowMs = performance.now()
    const lastLoggedAt = devDiagnosticsLastEntryMs.get(dedupeKey)
    if (lastLoggedAt !== undefined && (nowMs - lastLoggedAt) < 250) {
      return appliedValue
    }
    devDiagnosticsLastEntryMs.set(dedupeKey, nowMs)

    const modifierSummary = activeModifiers.map((modifier) => {
      const parts: string[] = []
      if (modifier.op === 'add' && Number.isFinite(modifier.value)) {
        parts.push(`add ${modifier.value >= 0 ? '+' : ''}${modifier.value.toFixed(3)}`)
      }
      if (modifier.op === 'mult' && Number.isFinite(modifier.value)) {
        parts.push(`mult ${modifier.value >= 0 ? '+' : ''}${(modifier.value * 100).toFixed(1)}%`)
      }
      return `${modifier.id}${parts.length > 0 ? ` (${parts.join(', ')})` : ''}`
    }).join('; ')

    pushDiagnosticLogEntry(
      'part-effects',
      `${traceLabel} target=${target} base=${baseValue.toFixed(3)} final=${appliedValue.toFixed(3)} ep=${(context.epRatio * 100).toFixed(0)}% heat=${(context.heatRatio * 100).toFixed(0)}% enemy=${context.targetEnemyType ?? 'none'} modifiers=${modifierSummary}`
    )

    return appliedValue
  } // end function applyPartEffectsWithDiagnostics

  const getEffectiveWeaponDamagePerShot = (weapon: PlayerWeaponDefinition, targetEnemyType?: string): number => {
    const targetByWeaponType: Record<PlayerWeaponDefinition['weaponType'], PartEffectModifier['target']> = {
      ballistic: 'weaponDamageBallistic',
      energy: 'weaponDamageEnergy',
      missile: 'weaponDamageMissile'
    }
    return Math.max(
      1,
      applyPartEffectsWithDiagnostics(
        weapon.damagePerShot,
        targetByWeaponType[weapon.weaponType],
        getPartEffectRuntimeContext({ currentWeaponType: weapon.weaponType, targetEnemyType }),
        `weapon.damage.${weapon.id}`
      )
    )
  } // end function getEffectiveWeaponDamagePerShot

  const getEffectiveMeleeDamagePerSwing = (targetEnemyType?: string): number => {
    if (!equippedMeleeWeapon) {
      return 0
    }

    return Math.max(
      1,
      applyPartEffectsWithDiagnostics(
        equippedMeleeWeapon.damagePerSwing,
        'weaponDamageMelee',
        getPartEffectRuntimeContext({ targetEnemyType }),
        `weapon.melee.${equippedMeleeWeapon.id}`
      )
    )
  } // end function getEffectiveMeleeDamagePerSwing


  const getCurrentEnergyHeatMultiplier = (): number => {
    const heatState = resolveHeatState(devCurrentHeat, devMaxHeat, devHeatState)
    return getEnergyHeatMultiplier(heatState)
  } // end function getCurrentEnergyHeatMultiplier

  const getCurrentBaseEnergyRegenPerSecond = (): number => {
    if (isOverheatShutdownActive()) {
      return 0
    }

    const profile = getGeneratorEnergyRegenProfile()
    if (player.isFlying) {
      return profile.flying
    }
    if (isPlayerUsingMovingEnergyRegenMode()) {
      return profile.moving
    }
    return profile.idle
  } // end function getCurrentBaseEnergyRegenPerSecond

  const getCurrentEnergyRegenPerSecond = (totalWeight: number, ratedLoad: number): number => {
    const baseRegen = getCurrentBaseEnergyRegenPerSecond()
    const weightFactor = calculateWeightFactor(totalWeight, ratedLoad).weightFactor
    const heatMultiplier = getCurrentEnergyHeatMultiplier()
    const regenBeforeEffects = calculateEnergyRegeneration({
      basePerSecond: baseRegen,
      weightFactor,
      heatMultiplier,
      runtimeMultiplier: devEnergyRegenRate
    })
    return applyPartEffectsWithDiagnostics(
      regenBeforeEffects,
      'energyRegenPerSecond',
      getPartEffectRuntimeContext(),
      'regen.energy'
    )
  } // end function getCurrentEnergyRegenPerSecond

  const canAffordWeaponReload = (weapon: PlayerWeaponDefinition): boolean => {
    return getUniversalAmmoResource() >= getWeaponReloadCost(weapon)
  } // end function canAffordWeaponReload

  let reloadElapsed = 0
  let reloadDuration = 0
  const cancelWeaponReload = (): void => {
    if (!isReloading) return
    isReloading = false
    audio.cancelReload()
  } // end cancelWeaponReload

  const advanceReload = (ms: number): void => {
    if (!isReloading) return
    if (!canUseRangedSubsystem()) {
      cancelWeaponReload()
      return
    } // end offline weapon
    reloadElapsed += ms
    if (reloadElapsed + 1e-7 < reloadDuration) {
      try {
        audio.updateReload(playerWeapon.reloadDefinition, reloadElapsed, devTimeScale)
      } catch { // optional audio cannot block ammunition transfer
        audio.cancelReload()
      } // end audio update
      return
    } // end ongoing reload
    cancelWeaponReload()
    const cost = Math.max(0, playerWeapon.ammoResourcePerRound)
    const missing = Math.max(0, Math.round(playerWeapon.clipSize) - Math.round(playerWeapon.ammoInClip))
    const rounds = cost > 0 ? Math.min(missing, Math.floor(getUniversalAmmoResource() / cost)) : 0
    if (rounds > 0) {
      consumeUniversalAmmoResource(rounds * cost)
      playerWeapon.ammoInClip = Math.min(playerWeapon.clipSize, playerWeapon.ammoInClip + rounds)
    } // end ammo transfer
  } // end advanceReload

  const tryStartWeaponReload = (): void => {
    if (isReloading) {
      return
    } // end if already reloading

    if (!canUseRangedSubsystem()) {
      audio.playNegativeActionTone()
      return
    } // end if ranged subsystem is offline

    const ammoPerRound = Math.max(0, playerWeapon.ammoResourcePerRound)
    if (ammoPerRound <= 0) {
      return
    } // end if current weapon does not consume ammo per shot

    if (playerWeapon.ammoInClip >= playerWeapon.clipSize) {
      return
    } // end if clip already full

    const missingRounds = Math.max(0, Math.round(playerWeapon.clipSize) - Math.round(playerWeapon.ammoInClip))
    const loadableRounds = Math.min(missingRounds, Math.floor(getUniversalAmmoResource() / ammoPerRound))
    if (loadableRounds <= 0) {
      audio.playNegativeActionTone()
      return
    } // end if not enough universal ammo for reload

    isReloading = true
    reloadElapsed = 0
    reloadDuration = reloadPlan(playerWeapon.reloadDefinition).duration
    advanceReload(0)
  } // end function tryStartWeaponReload

  const resolveWeaponFromSlot = (slot: WeaponMountSlot): PlayerWeaponDefinition | null => {
    const partState = devParts.get(slot)
    if (!partState?.partId) {
      return null
    }
    return weaponLoadout.find((w) => w.id === partState.partId) ?? null
  } // end function resolveWeaponFromSlot

  const resolveMeleeWeaponFromSlot = (slot: WeaponMountSlot): PlayerMeleeWeaponDefinition | null => {
    const partState = devParts.get(slot)
    if (!partState?.partId) {
      return null
    }
    return meleeLoadout.find((weapon) => weapon.id === partState.partId) ?? null
  } // end function resolveMeleeWeaponFromSlot

  const hasEquippedActiveRangedWeapon = (): boolean => {
    const equippedWeapon = resolveWeaponFromSlot(activeRangedSlot)
    return !!equippedWeapon && equippedWeapon.id === playerWeapon.id
  } // end function hasEquippedActiveRangedWeapon

  const syncActiveCombatLoadout = (): void => {
    equippedMeleeWeapon = resolveMeleeWeaponFromSlot('LeftHand')

    let nextRangedSlot: WeaponMountSlot = activeRangedSlot
    let nextRangedWeapon = resolveWeaponFromSlot(nextRangedSlot)
    if (!nextRangedWeapon) {
      const fallbackSlots: readonly WeaponMountSlot[] = ['RightHand', 'LeftHand', 'ShoulderLeft', 'ShoulderRight']
      for (const slot of fallbackSlots) {
        const weapon = resolveWeaponFromSlot(slot)
        if (weapon) {
          nextRangedSlot = slot
          nextRangedWeapon = weapon
          break
        }
      }
    }

    if (!nextRangedWeapon) {
      cancelWeaponReload()
      return
    }

    const weaponChanged = playerWeapon.id !== nextRangedWeapon.id || activeRangedSlot !== nextRangedSlot
    activeRangedSlot = nextRangedSlot
    playerWeapon = nextRangedWeapon

    if (weaponChanged) {
      playerFireCooldownSeconds = 0
      hasPlayedEmptyClipForCurrentTriggerPull = false
      cancelWeaponReload()
      resetTargetLockState()
      missileLockProgressMs = 0
      missileLockTargetId = null
      missileLockConfirmed = false
      missileLockToneTimerSeconds = 0
      audio.playLockLostChirp()
    }
  } // end function syncActiveCombatLoadout

  const getWeaponSlotSpeechLabel = (slot: WeaponMountSlot): string => {
    if (slot === 'RightHand') {
      return 'right hand'
    }
    if (slot === 'LeftHand') {
      return 'left hand'
    }
    if (slot === 'ShoulderLeft') {
      return 'left shoulder'
    }
    return 'right shoulder'
  } // end function getWeaponSlotSpeechLabel

  const equipWeaponSlot = (requestedSlot: WeaponMountSlot): void => {
    const slotLabel = getWeaponSlotSpeechLabel(requestedSlot)
    const requestedInstance = garageStore.getEquippedInWeaponSlot(requestedSlot)
    const requestedDefinition = requestedInstance ? garageStore.getDefinition(requestedInstance.definitionId) : null
    if (!requestedInstance || !requestedDefinition) {
      announceBlockedAction(`switch-${requestedSlot}-empty`, `Cannot switch. ${slotLabel} slot is unoccupied.`)
      return
    }

    const requestedSlotState = devParts.get(requestedSlot)
    if (!requestedSlotState || requestedSlotState.integrity <= 0) {
      announceBlockedAction(`switch-${requestedSlot}-destroyed`, `Cannot switch. ${slotLabel} is destroyed.`)
      return
    }
    if (!requestedSlotState.online) {
      announceBlockedAction(`switch-${requestedSlot}-offline`, `Cannot switch. ${slotLabel} is offline.`)
      return
    }

    if (requestedDefinition.isPassive) {
      announceBlockedAction(`switch-${requestedSlot}-passive`, `Cannot switch. ${slotLabel} has passive equipment.`)
      return
    }

    if (requestedSlot === 'LeftHand' && requestedDefinition.isMelee) {
      announceBlockedAction('switch-left-hand-melee', 'Cannot switch. Left hand has a melee weapon.')
      return
    }

    const nextWeapon = resolveWeaponFromSlot(requestedSlot)
    if (!nextWeapon) {
      announceBlockedAction(`switch-${requestedSlot}-unavailable`, `Cannot switch. ${slotLabel} weapon is unavailable.`)
      return
    }

    cancelWeaponReload()
    activeRangedSlot = requestedSlot
    playerWeapon = nextWeapon
    playerFireCooldownSeconds = 0
    resetTargetLockState()
    missileLockProgressMs = 0
    missileLockTargetId = null
    missileLockConfirmed = false
    missileLockToneTimerSeconds = 0
    audio.playLockLostChirp()
    if ('speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(playerWeapon.name)
      utterance.rate = 1
      utterance.pitch = 1
      window.speechSynthesis.cancel()
      window.speechSynthesis.speak(utterance)
    } // end if speech synthesis available
  } // end function equipWeaponSlot

  const getActiveContainerTransferName = (): string => {
    if (!activeContainerTransferId) {
      return 'Container'
    } // end if no container transfer selection
    const container = pickupSystem.getContainer(activeContainerTransferId)
    return container?.name ?? 'Container'
  } // end function getActiveContainerTransferName

  // IDs of pause panel elements that should be hidden (visually + AT) in container-transfer mode
  const PAUSE_NON_CONTAINER_IDS = [
    'pauseMenuTitle',
    'pauseDebugTabRuntimeButton',
    'pauseDebugTabEventsButton',
    'pauseDebugTabTuningButton',
    'pauseDebugTabInventoryButton',
    'pauseDebugTabLoadoutButton',
    'pauseDebugTabControlsButton',
    'pauseDebugRuntimePanel',
    'pauseDebugEventsPanel',
    'pauseDebugTuningPanel',
    'pauseDebugLoadoutPanel',
    'pauseDebugControlsPanel',
    'pauseResumeButton',
    'pauseExitButton'
  ] as const

  const updatePauseOverlayContextUi = (): void => {
    const containerMode = pauseOverlayMode === 'container-transfer'
    const containerName = getActiveContainerTransferName()

    // Hide the entire toolbar wrapper (and all its children) in pause mode so
    // screen readers never perceive the container UI while the pause menu is active.
    const pauseInventoryToolbarElement = pauseContainerContextLabelElement instanceof HTMLElement
      ? pauseContainerContextLabelElement.closest<HTMLElement>('.pause-inventory-toolbar')
      : null
    if (pauseInventoryToolbarElement instanceof HTMLElement) {
      pauseInventoryToolbarElement.hidden = !containerMode
      pauseInventoryToolbarElement.setAttribute('aria-hidden', containerMode ? 'false' : 'true')
    } // end if toolbar wrapper exists

    if (pauseContainerContextLabelElement instanceof HTMLElement) {
      pauseContainerContextLabelElement.hidden = !containerMode
      pauseContainerContextLabelElement.textContent = containerMode
        ? `${containerName} Transfer`
        : ''
    }

    if (pauseContainerActionsElement instanceof HTMLElement) {
      pauseContainerActionsElement.hidden = !containerMode
    }

    if (pauseContainerCloseButtonElement instanceof HTMLButtonElement) {
      pauseContainerCloseButtonElement.textContent = `Close ${containerName}`
    }

    // Hide / show all non-container pause elements both visually and from the AT
    for (const id of PAUSE_NON_CONTAINER_IDS) {
      const el = document.getElementById(id)
      if (!(el instanceof HTMLElement)) {
        continue
      } // end if element not found
      if (containerMode) {
        el.setAttribute('data-container-hidden', 'true')
        el.setAttribute('aria-hidden', 'true')
        el.style.display = 'none'
      } else {
        if (el.getAttribute('data-container-hidden') === 'true') {
          el.removeAttribute('data-container-hidden')
          el.removeAttribute('aria-hidden')
          el.style.display = ''
        }
      } // end if container mode toggling visibility
    } // end for each non-container pause element

    // Also hide the tab-button row wrapper so the whole tablist disappears
    const tabButtonsWrapper = document.querySelector<HTMLElement>('.pause-debug-tab-buttons')
    if (tabButtonsWrapper instanceof HTMLElement) {
      if (containerMode) {
        tabButtonsWrapper.setAttribute('data-container-hidden', 'true')
        tabButtonsWrapper.setAttribute('aria-hidden', 'true')
        tabButtonsWrapper.style.display = 'none'
      } else {
        if (tabButtonsWrapper.getAttribute('data-container-hidden') === 'true') {
          tabButtonsWrapper.removeAttribute('data-container-hidden')
          tabButtonsWrapper.removeAttribute('aria-hidden')
          tabButtonsWrapper.style.display = ''
        }
      } // end if container mode toggling tab buttons wrapper
    } // end if tab buttons wrapper exists

    // Make sure the inventory panel itself is always visible in container mode
    if (pauseDebugInventoryPanelElement instanceof HTMLElement) {
      if (containerMode) {
        pauseDebugInventoryPanelElement.classList.add('active')
        pauseDebugInventoryPanelElement.style.display = ''
        pauseDebugInventoryPanelElement.removeAttribute('aria-hidden')
      }
    } // end if inventory panel exists

    // Update the pause panel aria-label so screen readers announce the right context
    const pausePanelDialog = document.getElementById('pausePanelDialog')
    if (pausePanelDialog instanceof HTMLElement) {
      pausePanelDialog.setAttribute('aria-label', containerMode
        ? `${containerName} Transfer`
        : 'Pause menu overlay'
      )
    } // end if pause panel dialog exists
  } // end function updatePauseOverlayContextUi

  const setPauseOverlayVisible = (visible: boolean): void => {
    if (!(pauseOverlayElement instanceof HTMLDivElement)) {
      return
    } // end if pause overlay element missing

    if (hudElement instanceof HTMLElement) {
      hudElement.hidden = visible
      hudElement.setAttribute('aria-hidden', visible ? 'true' : 'false')
    } // end if HUD container exists

    pauseOverlayElement.style.display = visible ? 'flex' : 'none'
    pauseOverlayElement.setAttribute('aria-hidden', visible ? 'false' : 'true')
    if (!visible) {
      closeGarageModals()
    }
    if (visible) {
      accessibilityModeManager.openMenu('pauseOverlay')
    } else {
      accessibilityModeManager.closeMenu('pauseOverlay')
    }

    if (visible) {
      updatePauseOverlayContextUi()
      updatePauseDebugTabs()
      if (pauseDebugActiveTab === 'inventory') {
        renderPauseInventoryTab()
      }
      if (pauseDebugActiveTab === 'loadout') {
        renderPauseLoadoutTab()
      }
      if (pauseDebugActiveTab === 'controls') {
        renderPauseControlsTab()
      }
    } // end if pause overlay became visible
  } // end function setPauseOverlayVisible

  const formatLoadoutNumber = (value: number, fractionDigits = 1): string => {
    if (!Number.isFinite(value)) {
      return 'N/A'
    }
    return value.toFixed(fractionDigits)
  } // end function formatLoadoutNumber

  const calculateWeightFactor = (
  totalWeight: number,
  groundRatedLoad: number
): {
  ratedLoad: number
  loadRatio: number
  weightFactor: number
} => {
  const safeRatedLoad = Math.max(1, groundRatedLoad)
  const loadRatio = totalWeight / safeRatedLoad

  return {
    ratedLoad: safeRatedLoad,
    loadRatio,
    weightFactor: 1 / (1 + loadRatio)
  }
}
  const calculateWeightResistance = (totalWeight: number): number => {
    return totalWeight / (totalWeight + 1000)
  } // end function calculateWeightResistance

  const getOverencumbranceTelemetry = (totalWeight: number, ratedLoad: number): {
    loadRatio: number
    state: string
  } => {
    const result = getOverencumbranceState(totalWeight, ratedLoad, devOverencumbranceThresholds)
    return {
      loadRatio: result.loadRatio,
      state: result.state.toUpperCase()
    }
  } // end function getOverencumbranceTelemetry

  const getLoadoutPartByView = (viewId: LoadoutViewId): DevPartState | null => {
    const view = LOADOUT_SLOT_VIEWS.find((entry) => entry.id === viewId)
    if (!view?.slot) {
      return null
    }
    return getDevPartState(view.slot)
  } // end function getLoadoutPartByView

  const getLoadoutAggregateLines = (): string[] => {
    const stats = syncAuthoritativeMechStats()
    const groundRatedLoad = getDevPartState('Movement')?.ratedLoad ?? 0
    const movementPart = getDevPartState('Movement')
    const utility2Part = getDevPartState('Utility2')
    const movementProfile = getCurrentMovementArchetypeProfile()
    const {
      ratedLoad,
      loadRatio,
      weightFactor
    } = calculateWeightFactor(stats.totalWeight, groundRatedLoad)

    const overencumbrance = getOverencumbranceTelemetry(
  stats.totalWeight,
  groundRatedLoad
)
    const forwardSpeed = movementProfile.maxForwardSpeed
    const reverseSpeed = movementProfile.maxReverseSpeed
    const strafeSpeed = movementProfile.maxStrafeSpeed
    const turnSpeed = (movementProfile.turnRate * 180) / Math.PI
    const liftCapacity = utility2Part?.liftCapacity ?? getDevPartState('FlightSystem').liftCapacity ?? 0
    const rotorCount = Math.max(1, Math.round(utility2Part?.rotorCount ?? 1))
    const verticalTakeoffTime = Math.max(0.8, utility2Part?.verticalTakeoffTime ?? 3.4)
    const weightedTakeoffTime = clampNumber(
      verticalTakeoffTime * clampNumber(0.75 + ((stats.totalWeight / Math.max(1, liftCapacity || 1)) * 0.7), 0.6, 1.9),
      2.4,
      9.5
    )
    const flightEnabled = canEngageFlightSubsystem()
    const staggerResistance = calculateWeightResistance(stats.totalWeight)
    const generatorRegenProfile = getGeneratorEnergyRegenProfile()

    let totalPassiveBonuses = 0
    let totalActiveSystems = 0
    for (const { slot, part } of getAllDevParts()) {
      if (!part.online || !AGGREGATE_PART_SLOTS.has(slot)) {
        continue
      }
      totalPassiveBonuses += part.passiveBonuses.length
      totalActiveSystems += part.activeAbilities.length
    } // end for each active aggregate part

    return [
      'Aggregate Stats',
      `Total Weight: ${formatLoadoutNumber(stats.totalWeight)} kg`,
      `Installed Weight: ${formatLoadoutNumber(stats.installedPartWeight)} kg`,
      `Cargo Weight: ${formatLoadoutNumber(stats.cargoWeight)} kg`,
      `Rated Load: ${formatLoadoutNumber(ratedLoad)} kg`,
      `Load Ratio: ${formatLoadoutNumber(loadRatio, 3)}`,
      `Load State: ${overencumbrance.state}`,
      `Weight Factor: ${formatLoadoutNumber(weightFactor, 3)}`,
      '',
      `Total PDEF: ${formatLoadoutNumber(stats.totalPDEF)}`,
      `Total EDEF: ${formatLoadoutNumber(stats.totalEDEF)}`,
      '',
      `Max Energy: ${formatLoadoutNumber(stats.maxEP)}`,
      `Generator Regen: idle ${formatLoadoutNumber(generatorRegenProfile.idle, 2)} move ${formatLoadoutNumber(generatorRegenProfile.moving, 2)} fly ${formatLoadoutNumber(generatorRegenProfile.flying, 2)}`,
      `Energy Regen Multiplier: ${formatLoadoutNumber(devEnergyRegenRate, 2)}`,
      '',
      `Max Heat: ${formatLoadoutNumber(stats.maxHeat)}`,
      `Cooling Rate: ${formatLoadoutNumber(getPassiveCoolingRatePerSecond(), 2)}`,
      `Emergency Cooling: ${devEmergencyCoolingActive ? 'ENGAGED' : 'STANDBY'}`,
      '',
      `Mobility Type: ${movementProfile.mobilityType}`,
      '',
      `Top Speed: ${formatLoadoutNumber(forwardSpeed, 2)} m/s`,
      `Reverse Speed: ${formatLoadoutNumber(reverseSpeed, 2)} m/s`,
      `Strafe Speed: ${formatLoadoutNumber(strafeSpeed, 2)} m/s`,
      `Turn Speed: ${formatLoadoutNumber(turnSpeed, 2)} deg/s`,
      '',
      `Flight Enabled: ${flightEnabled ? 'Yes' : 'No'}`,
      `Lift Capacity: ${formatLoadoutNumber(liftCapacity)} kg`,
      `Rotor Count: ${rotorCount}`,
      `Takeoff Time (Weighted): ${formatLoadoutNumber(weightedTakeoffTime, 2)} s`,
      '',
      `Stagger Resistance: ${formatLoadoutNumber(staggerResistance, 3)}`,
      '',
      `Total Passive Bonuses: ${totalPassiveBonuses}`,
      `Total Active Systems: ${totalActiveSystems}`
    ]
  } // end function getLoadoutAggregateLines

  const getLoadoutPartDetailLines = (viewId: LoadoutViewId): string[] => {
    if (viewId === 'Aggregate Stats') {
      return getLoadoutAggregateLines()
    }

    const part = getLoadoutPartByView(viewId)
    if (!part) {
      return [viewId, 'No slot data found.']
    }

    const lines: string[] = [
      part.name,
      `Part Type: ${part.partType}`,
      `Weight: ${formatLoadoutNumber(part.weight)} kg`,
      `Integrity: ${formatLoadoutNumber(part.integrity)} / ${formatLoadoutNumber(part.maxIntegrity)}`,
      `${part.online ? 'ONLINE' : 'OFFLINE'}`,
      '',
      `PDEF: ${formatLoadoutNumber(part.PDEF)}`,
      `EDEF: ${formatLoadoutNumber(part.EDEF)}`,
      `Energy Drain: ${formatLoadoutNumber(part.energyDrain, 2)}`
    ]

    if (part.mobilityType) {
      lines.push(`Mobility Type: ${part.mobilityType}`)
    }
    if (part.heatGeneration !== undefined) {
      lines.push(`Heat Generation: ${formatLoadoutNumber(part.heatGeneration, 2)}`)
    }
    if (part.heatDissipation !== undefined) {
      lines.push(`Heat Dissipation: ${formatLoadoutNumber(part.heatDissipation, 2)}`)
    }
    if (part.heatCapacity !== undefined) {
      lines.push(`Max Heat: ${formatLoadoutNumber(part.heatCapacity, 1)}`)
    }
    if (part.emergencyCooling !== undefined) {
      lines.push(`Emergency Cooling: ${formatLoadoutNumber(part.emergencyCooling, 2)}`)
    }
    if (part.powerOutput !== undefined) {
      lines.push(`Power Output: ${formatLoadoutNumber(part.powerOutput, 1)}`)
    }
    if (part.ratedLoad !== undefined) {
      lines.push(`Rated Load: ${formatLoadoutNumber(part.ratedLoad, 1)} kg`)
    }
    if (part.liftCapacity !== undefined) {
      lines.push(`Lift Capacity: ${formatLoadoutNumber(part.liftCapacity, 1)} kg`)
    }
    if (part.flightType) {
      lines.push(`Flight Type: ${part.flightType}`)
    }
    if (part.rotorCount !== undefined) {
      lines.push(`Rotor Count: ${Math.max(1, Math.round(part.rotorCount))}`)
    }
    if (part.verticalTakeoffTime !== undefined) {
      lines.push(`Vertical Takeoff Time: ${formatLoadoutNumber(part.verticalTakeoffTime, 2)} s`)
    }
    if (part.flightStability !== undefined) {
      lines.push(`Flight Stability: ${formatLoadoutNumber(part.flightStability, 2)}`)
    }
    if (part.speedModifier !== undefined) {
      lines.push(`Speed Modifier: ${formatLoadoutNumber(part.speedModifier, 2)}`)
    }
    if (part.terrainMultiplier !== undefined) {
      lines.push(`Terrain Multiplier: ${formatLoadoutNumber(part.terrainMultiplier, 2)}`)
    }
    if (part.groundAcceleration !== undefined) {
      lines.push(`Ground Acceleration: ${formatLoadoutNumber(part.groundAcceleration, 2)} m/s^2`)
    }
    if (part.groundDeceleration !== undefined) {
      lines.push(`Ground Deceleration: ${formatLoadoutNumber(part.groundDeceleration, 2)} m/s^2`)
    }
    if (part.maxForwardSpeed !== undefined) {
      lines.push(`Max Forward Speed: ${formatLoadoutNumber(part.maxForwardSpeed, 2)} m/s`)
    }
    if (part.maxReverseSpeed !== undefined) {
      lines.push(`Max Reverse Speed: ${formatLoadoutNumber(part.maxReverseSpeed, 2)} m/s`)
    }
    if (part.maxStrafeSpeed !== undefined) {
      lines.push(`Max Strafe Speed: ${formatLoadoutNumber(part.maxStrafeSpeed, 2)} m/s`)
    }
    if (part.turnRate !== undefined) {
      lines.push(`Turn Rate: ${formatLoadoutNumber(part.turnRate, 2)} rad/s`)
    }
    if (part.terrainPenaltyMultiplier !== undefined) {
      lines.push(`Terrain Penalty Multiplier: ${formatLoadoutNumber(part.terrainPenaltyMultiplier, 2)}`)
    }
    if (part.energyUse !== undefined) {
      lines.push(`Energy Use: ${formatLoadoutNumber(part.energyUse, 2)} EP/s`)
    }

    if (part.specialEffects.length > 0) {
      lines.push('', `Special Effects: ${part.specialEffects.join('; ')}`)
    }
    if (part.passiveBonuses.length > 0) {
      lines.push('', `Passive Bonuses: ${part.passiveBonuses.join('; ')}`)
    }
    if (part.activeAbilities.length > 0) {
      lines.push('', `Active Abilities: ${part.activeAbilities.join('; ')}`)
    }

    return lines
  } // end function getLoadoutPartDetailLines

  const renderPauseLoadoutTab = (): void => {
    if (!garageView) {
      return
    }
    garageView.render()
  } // end function renderPauseLoadoutTab

  const getInventoryCardActionLabels = (category: ItemCategory): string[] => {
    if (category === 'supplies') {
      return ['Use', 'Drop']
    }
    if (category === 'resources') {
      return ['Drop']
    }
    return ['Equip', 'Drop']
  } // end function getInventoryCardActionLabels

  let pauseInventoryFocusHint: { itemId: string; actionLabel: string } | null = null

  const useInventoryItem = (itemId: string): void => {
    const definition = defaultItemDatabase.getById(itemId)
    if (!definition) {
      pauseInventoryActionStatus = 'Selected item is unavailable.'
      announceInventoryInteraction(pauseInventoryActionStatus, { speak: true })
      return
    }
    if (cargoInventory.getQuantity(itemId) <= 0) {
      pauseInventoryActionStatus = `${definition.name} is out of stock.`
      announceInventoryInteraction(pauseInventoryActionStatus, { speak: true })
      return
    }

    // Centralized useActionId routing avoids executable item functions in item data.
    if (definition.useActionId === 'restore_ep') {
      const beforeEp = player.ep
      player.ep = Math.min(player.maxEp, player.ep + 30)
      if (player.ep > beforeEp) {
        cargoInventory.removeItem(itemId, 1)
        pauseInventoryActionStatus = `Used ${definition.name}.`
        nextEventTag(`Used ${definition.name}`)
        announceInventoryInteraction(pauseInventoryActionStatus, { cuePath: resolveInventoryItemCuePath(itemId), speak: true })
        return
      }
      pauseInventoryActionStatus = `${definition.name} had no effect.`
      nextEventTag(`${definition.name} had no effect`)
      announceInventoryInteraction(pauseInventoryActionStatus, { speak: true })
      return
    }

    pauseInventoryActionStatus = `${definition.name} cannot be used right now.`
    nextEventTag(`Use action unavailable: ${definition.useActionId ?? 'none'}`)
    audio.playNegativeActionTone()
    announceInventoryInteraction(pauseInventoryActionStatus, { speak: true })
  } // end function useInventoryItem

  const dropInventoryItem = (itemId: string): void => {
    const dropped = cargoInventory.dropItem(itemId, 1)
    if (!dropped) {
      return
    }
    const definition = defaultItemDatabase.getById(itemId)
    pauseInventoryActionStatus = `Dropped ${definition?.name ?? itemId}.`
    nextEventTag(`Dropped ${definition?.name ?? itemId} x${dropped.quantity}`)
    announceInventoryInteraction(pauseInventoryActionStatus, { cuePath: resolveInventoryItemCuePath(itemId), speak: true })
  } // end function dropInventoryItem

  type InventoryPartEquipTarget =
    | {
        kind: 'category'
        category: PartCategory
        preferredDefinitionIds: string[]
      }
    | {
        kind: 'weapon'
        category: 'HandWeapon' | 'ShoulderWeapon'
        slotPreferences: WeaponMountSlot[]
        preferredDefinitionIds: string[]
      }

  const INVENTORY_PART_EQUIP_TARGETS: Record<string, InventoryPartEquipTarget> = {
    spare_head_mk1: {
      kind: 'category',
      category: 'Head',
      preferredDefinitionIds: ['basic.head']
    },
    spare_computer_mk1: {
      kind: 'category',
      category: 'Computer',
      preferredDefinitionIds: ['basic.computer']
    },
    spare_core_mk1: {
      kind: 'category',
      category: 'Core',
      preferredDefinitionIds: ['basic.exoshell']
    },
    spare_generator_mk1: {
      kind: 'category',
      category: 'Generator',
      preferredDefinitionIds: ['basic.generator']
    },
    spare_thermal_regulator_mk1: {
      kind: 'category',
      category: 'ThermalRegulator',
      preferredDefinitionIds: ['basic.thermal']
    },
    spare_left_arm_mk1: {
      kind: 'category',
      category: 'LeftArm',
      preferredDefinitionIds: ['basic.left-arm']
    },
    spare_right_arm_mk1: {
      kind: 'category',
      category: 'RightArm',
      preferredDefinitionIds: ['basic.right-arm']
    },
    spare_utility1_mk1: {
      kind: 'category',
      category: 'Utility1',
      preferredDefinitionIds: ['basic.utility1']
    },
    spare_utility2_mk1: {
      kind: 'category',
      category: 'Utility2',
      preferredDefinitionIds: ['basic.jetpack']
    },
    spare_hand_weapon_pistol_mk1: {
      kind: 'weapon',
      category: 'HandWeapon',
      slotPreferences: ['RightHand', 'LeftHand'],
      preferredDefinitionIds: ['basic.pistol']
    },
    spare_shoulder_weapon_minigun_mk1: {
      kind: 'weapon',
      category: 'ShoulderWeapon',
      slotPreferences: ['ShoulderLeft', 'ShoulderRight'],
      preferredDefinitionIds: ['basic.minigun']
    }
  }

  const resolveInventoryPartEquipTarget = (itemId: string): InventoryPartEquipTarget | null => {
    return INVENTORY_PART_EQUIP_TARGETS[itemId] ?? null
  } // end function resolveInventoryPartEquipTarget

  const resolveGarageDefinitionForCategory = (category: PartCategory, preferredDefinitionIds: string[]): PartDefinition | null => {
    for (const definitionId of preferredDefinitionIds) {
      const preferredDefinition = garageStore.getDefinition(definitionId)
      if (preferredDefinition && preferredDefinition.category === category && !preferredDefinition.deprecated) {
        return preferredDefinition
      }
    } // end for each preferred definition id
    return garageStore.getDefinitionsByCategory(category).find((definition) => !definition.deprecated) ?? null
  } // end function resolveGarageDefinitionForCategory

  const equipInventoryPart = (itemId: string): void => {
    if (cargoInventory.getQuantity(itemId) <= 0) {
      pauseInventoryActionStatus = 'No item available to equip.'
      announceInventoryInteraction(pauseInventoryActionStatus, { speak: true })
      return
    }

    const target = resolveInventoryPartEquipTarget(itemId)
    if (!target) {
      pauseInventoryActionStatus = 'No equip mapping is configured for this inventory part yet.'
      nextEventTag(`Equip mapping missing for ${itemId}`)
      announceInventoryInteraction(pauseInventoryActionStatus, { speak: true })
      return
    }

    const selectedDefinition = resolveGarageDefinitionForCategory(target.category, target.preferredDefinitionIds)
    if (!selectedDefinition) {
      pauseInventoryActionStatus = `No ${target.category} definitions are available in garage catalog.`
      nextEventTag(`Equip failed for ${itemId}: missing catalog definition`)
      announceInventoryInteraction(pauseInventoryActionStatus, { speak: true })
      return
    }

    if (target.kind === 'category') {
      const equippedInstance = garageStore.getEquippedInstance(target.category)
      const equippedDefinition = equippedInstance ? garageStore.getDefinition(equippedInstance.definitionId) : null
      if (equippedDefinition?.id === selectedDefinition.id) {
        pauseInventoryActionStatus = `${selectedDefinition.name} is already equipped.`
        announceInventoryInteraction(pauseInventoryActionStatus, { speak: true })
        return
      }

      const instance = garageStore.createInstanceFromDefinition(selectedDefinition.id)
      garageStore.equipInstance(target.category, instance.instanceId)
    } else {
      const matchingSlot = target.slotPreferences.find((slot) => {
        const equippedInstance = garageStore.getEquippedInWeaponSlot(slot)
        const equippedDefinition = equippedInstance ? garageStore.getDefinition(equippedInstance.definitionId) : null
        return equippedDefinition?.id === selectedDefinition.id
      })
      if (matchingSlot) {
        pauseInventoryActionStatus = `${selectedDefinition.name} is already equipped in ${matchingSlot}.`
        announceInventoryInteraction(pauseInventoryActionStatus, { speak: true })
        return
      }

      const targetSlot = target.slotPreferences[0] ?? null
      if (!targetSlot) {
        pauseInventoryActionStatus = 'No compatible weapon slot is available for this item.'
        announceInventoryInteraction(pauseInventoryActionStatus, { speak: true })
        return
      }

      const instance = garageStore.createInstanceFromDefinition(selectedDefinition.id)
      garageStore.equipToWeaponSlot(targetSlot, instance.instanceId)
    }

    cargoInventory.removeItem(itemId, 1)
    pauseInventoryActionStatus = `Equipped ${selectedDefinition.name}.`
    nextEventTag(`Equipped ${selectedDefinition.name} from inventory part ${itemId}`)
    announceInventoryInteraction(pauseInventoryActionStatus, { cuePath: INVENTORY_AUDIO_CUE_PATHS.equip, speak: true })
  } // end function equipInventoryPart

  const renderPauseInventoryTab = (): void => {
    if (!(pauseInventoryCategoryTabsElement instanceof HTMLElement) || !(pauseInventoryCardListElement instanceof HTMLElement)) {
      return
    }

    const containerTransferMode = pauseOverlayMode === 'container-transfer'
    const categories: ItemCategory[] = ['supplies', 'resources', 'parts']
    const categoryLabels: Record<ItemCategory, string> = {
      supplies: 'Supplies',
      resources: 'Resources',
      parts: 'Parts'
    }

    const activeCategory = containerTransferMode
      ? pauseContainerInventoryActiveCategory
      : pauseInventoryActiveCategory

    pauseInventoryCategoryTabsElement.replaceChildren()
    for (const category of categories) {
      const categoryButton = document.createElement('button')
      categoryButton.type = 'button'
      categoryButton.className = 'pause-inventory-category-button'
      categoryButton.role = 'tab'
      categoryButton.setAttribute('aria-selected', activeCategory === category ? 'true' : 'false')
      categoryButton.textContent = categoryLabels[category]
      categoryButton.addEventListener('click', () => {
        if (containerTransferMode) {
          pauseContainerInventoryActiveCategory = category
        } else {
          pauseInventoryActiveCategory = category
        }
        renderPauseInventoryTab()
      })
      pauseInventoryCategoryTabsElement.append(categoryButton)
    } // end for each inventory category

    if (containerTransferMode && pauseContainerTakeAllButtonElement instanceof HTMLButtonElement) {
      pauseContainerTakeAllButtonElement.onclick = () => {
        if (!activeContainerTransferId) {
          return
        }
        const result = pickupSystem.lootContainerAll(activeContainerTransferId)
        if (!result) {
          pauseContainerTransferStatus = 'Container is no longer available.'
          activeContainerTransferId = null
          void resumeGame()
          return
        }
        const totalTaken = result.collected.reduce((total, stack) => total + stack.quantity, 0)
        if (totalTaken <= 0) {
          pauseContainerTransferStatus = 'Container is already empty.'
          renderPauseInventoryTab()
          updatePauseDebugTabs()
          return
        }

        pauseContainerTransferStatus = `Took all: ${totalTaken} item${totalTaken === 1 ? '' : 's'}.`
        nextEventTag(`Container transfer take-all ${result.containerId}: ${totalTaken} item(s)`)
        announceInventoryInteraction(pauseContainerTransferStatus, {
          cuePath: result.collected.map((stack) => resolveInventoryItemCuePath(stack.itemId)),
          speak: true
        })

        if (result.removed) {
          activeContainerTransferId = null
          void resumeGame()
          return
        }

        renderPauseInventoryTab()
        updatePauseDebugTabs()
      }
    }

    const stacks = containerTransferMode
      ? (() => {
          const container = activeContainerTransferId ? pickupSystem.getContainer(activeContainerTransferId) : null
          if (!container) {
            return [] as Array<{ stack: { itemId: string; quantity: number }; definition: NonNullable<ReturnType<typeof defaultItemDatabase.getById>> }>
          }
          return container.items
            .filter((stack) => stack.quantity > 0)
            .map((stack) => ({ stack, definition: defaultItemDatabase.getById(stack.itemId) }))
            .filter((entry): entry is { stack: { itemId: string; quantity: number }; definition: NonNullable<ReturnType<typeof defaultItemDatabase.getById>> } => {
              return entry.definition !== null && entry.definition.category === activeCategory
            })
            .sort((left, right) => left.definition.name.localeCompare(right.definition.name))
        })()
      : cargoInventory.getItemsByCategory(activeCategory)
          .map((stack) => ({ stack, definition: defaultItemDatabase.getById(stack.itemId) }))
          .filter((entry): entry is { stack: { itemId: string; quantity: number }; definition: NonNullable<ReturnType<typeof defaultItemDatabase.getById>> } => entry.definition !== null)
          .sort((left, right) => left.definition.name.localeCompare(right.definition.name))

    pauseInventoryCardListElement.replaceChildren()
    if (stacks.length <= 0) {
      const emptyRow = document.createElement('div')
      emptyRow.className = 'pause-inventory-card'
      emptyRow.textContent = containerTransferMode
        ? 'No container items in this category.'
        : 'No items in this category.'
      pauseInventoryCardListElement.append(emptyRow)
    } else {
      for (const entry of stacks) {
        const totalStackWeight = entry.definition.weightPerUnit * entry.stack.quantity

        const card = document.createElement('article')
        card.className = 'pause-inventory-card'

        const title = document.createElement('h3')
        title.className = 'pause-inventory-card-title'
        title.textContent = entry.definition.name

        const meta = document.createElement('div')
        meta.className = 'pause-inventory-card-meta'
        meta.textContent = `Qty ${entry.stack.quantity} | Weight ${totalStackWeight.toFixed(2)} kg`

        const description = document.createElement('p')
        description.className = 'pause-inventory-card-description'
        description.textContent = entry.definition.description

        const actions = document.createElement('div')
        actions.className = 'pause-inventory-card-actions'

        const actionLabels = containerTransferMode
          ? ['Take']
          : getInventoryCardActionLabels(activeCategory)

        for (const actionLabel of actionLabels) {
          const actionButton = document.createElement('button')
          actionButton.type = 'button'
          actionButton.className = 'pause-inventory-action-button'
          actionButton.textContent = actionLabel
          actionButton.dataset.itemId = entry.stack.itemId
          actionButton.dataset.actionLabel = actionLabel
          actionButton.setAttribute('aria-label', `${actionLabel} ${entry.definition.name}`)
          actionButton.addEventListener('click', () => {
            pauseInventoryFocusHint = {
              itemId: entry.stack.itemId,
              actionLabel
            }

            if (containerTransferMode) {
              if (!activeContainerTransferId) {
                pauseContainerTransferStatus = 'Container is no longer available.'
                void resumeGame()
                return
              }
              const result = pickupSystem.lootContainerItem(activeContainerTransferId, entry.stack.itemId, 1)
              if (!result || result.collected.length <= 0) {
                pauseContainerTransferStatus = `${entry.definition.name} is no longer in the container.`
                renderPauseInventoryTab()
                updatePauseDebugTabs()
                return
              }

              const movedQuantity = result.collected.reduce((total, stack) => total + stack.quantity, 0)
              pauseContainerTransferStatus = `Took ${entry.definition.name} x${movedQuantity}.`
              nextEventTag(`Container transfer take ${entry.definition.name} x${movedQuantity}`)
              announceInventoryInteraction(pauseContainerTransferStatus, {
                cuePath: resolveInventoryItemCuePath(entry.stack.itemId),
                speak: true
              })

              if (result.removed) {
                activeContainerTransferId = null
                void resumeGame()
                return
              }
            } else if (actionLabel === 'Use') {
              useInventoryItem(entry.stack.itemId)
            } else if (actionLabel === 'Drop') {
              dropInventoryItem(entry.stack.itemId)
            } else if (actionLabel === 'Equip') {
              equipInventoryPart(entry.stack.itemId)
            }

            renderPauseInventoryTab()
            updatePauseDebugTabs()
          })
          actions.append(actionButton)
        } // end for each inventory action

        card.append(title, meta, description, actions)
        pauseInventoryCardListElement.append(card)
      } // end for each inventory stack card

      if (pauseInventoryFocusHint) {
        const selector = `.pause-inventory-action-button[data-item-id="${pauseInventoryFocusHint.itemId}"][data-action-label="${pauseInventoryFocusHint.actionLabel}"]`
        const matchingButton = pauseInventoryCardListElement.querySelector<HTMLButtonElement>(selector)
        if (matchingButton) {
          matchingButton.focus()
        } else {
          const firstActionButton = pauseInventoryCardListElement.querySelector<HTMLButtonElement>('.pause-inventory-action-button')
          firstActionButton?.focus()
        } // end if matching action button remains available
        pauseInventoryFocusHint = null
      } // end if focus hint exists
    }

    if (pauseInventorySummaryElement instanceof HTMLElement) {
      if (containerTransferMode) {
        const container = activeContainerTransferId ? pickupSystem.getContainer(activeContainerTransferId) : null
        const totalStacks = container?.items.length ?? 0
        pauseInventorySummaryElement.textContent = container
          ? `${container.name}: ${totalStacks} stacks remaining. Category ${activeCategory}.`
          : 'Container no longer exists.'
      } else {
        pauseInventorySummaryElement.textContent = `Category ${activeCategory}. ${stacks.length} stacks. Cargo weight ${cargoInventory.getCargoWeight().toFixed(2)} kg.`
      }
    }

    if (pauseInventoryActionStatusElement instanceof HTMLElement) {
      pauseInventoryActionStatusElement.textContent = containerTransferMode
        ? pauseContainerTransferStatus
        : pauseInventoryActionStatus
    }

    updatePauseOverlayContextUi()
  } // end function renderPauseInventoryTab

  const updatePauseControlsStatus = (): void => {
    if (!(pauseControlsStatusElement instanceof HTMLElement)) {
      return
    }

    if (pauseControlsCaptureActionId) {
      const activeDefinition = getControlBindingDefinitions().find((definition) => definition.id === pauseControlsCaptureActionId)
      pauseControlsStatusElement.textContent = activeDefinition
        ? `Press the desired key for ${activeDefinition.label}.`
        : 'Press the desired key for this control.'
      return
    }

    pauseControlsStatusElement.textContent = 'Select a control binding button, then press Enter, Space, or click to capture.'
  } // end function updatePauseControlsStatus

  const announceControlBindingAssigned = (actionId: ControlActionId, keyCode: string): void => {
    if (!(pauseControlsStatusElement instanceof HTMLElement)) {
      return
    }

    const controlDefinition = getControlBindingDefinitions().find((definition) => definition.id === actionId)
    const controlName = controlDefinition?.label ?? 'Control'
    pauseControlsStatusElement.textContent = `${controlName} now assigned to ${formatControlCode(keyCode)}.`
  } // end function announceControlBindingAssigned

  const startPauseControlsCapture = (actionId: ControlActionId, buttonElement: HTMLButtonElement): void => {
    pauseControlsCaptureActionId = actionId
    buttonElement.textContent = 'Press any key...'
    buttonElement.dataset.captureState = 'active'
    buttonElement.setAttribute('aria-pressed', 'true')
    updatePauseControlsStatus()
  } // end function startPauseControlsCapture

  const renderPauseControlsTab = (): void => {
    if (!(pauseControlsListElement instanceof HTMLElement)) {
      return
    }

    const groupedDefinitions = new Map<string, Array<(typeof getControlBindingDefinitions extends () => readonly (infer T)[] ? T : never)>>()
    for (const definition of getControlBindingDefinitions()) {
      const existingDefinitions = groupedDefinitions.get(definition.section) ?? []
      existingDefinitions.push(definition)
      groupedDefinitions.set(definition.section, existingDefinitions)
    }

    const currentBindings = getControlBindings()
    pauseControlsListElement.replaceChildren()

    for (const [sectionName, definitions] of groupedDefinitions.entries()) {
      const sectionElement = document.createElement('section')
      sectionElement.className = 'pause-controls-section'

      const sectionTitleElement = document.createElement('h3')
      sectionTitleElement.className = 'pause-controls-section-title'
      sectionTitleElement.textContent = sectionName
      sectionElement.append(sectionTitleElement)

      for (const definition of definitions) {
        const rowElement = document.createElement('div')
        rowElement.className = 'pause-controls-row'

        const textElement = document.createElement('div')
        textElement.className = 'pause-controls-copy'

        const labelElement = document.createElement('div')
        labelElement.className = 'pause-controls-label'
        labelElement.id = `pauseControlLabel-${definition.id}`
        labelElement.textContent = definition.label

        const descriptionElement = document.createElement('div')
        descriptionElement.className = 'pause-controls-description'
        descriptionElement.id = `pauseControlDescription-${definition.id}`
        descriptionElement.textContent = definition.description

        textElement.append(labelElement, descriptionElement)

        const bindingButtonElement = document.createElement('button')
        bindingButtonElement.id = `pauseControlBinding-${definition.id}`
        bindingButtonElement.className = 'pause-controls-binding'
        bindingButtonElement.type = 'button'
        bindingButtonElement.textContent = pauseControlsCaptureActionId === definition.id
          ? 'Press any key...'
          : formatControlCode(currentBindings[definition.id])
        bindingButtonElement.dataset.actionId = definition.id
        bindingButtonElement.dataset.captureState = pauseControlsCaptureActionId === definition.id ? 'active' : 'idle'
        bindingButtonElement.setAttribute('aria-pressed', pauseControlsCaptureActionId === definition.id ? 'true' : 'false')
        bindingButtonElement.setAttribute('aria-labelledby', `${labelElement.id} ${descriptionElement.id}`)
        bindingButtonElement.setAttribute('aria-describedby', descriptionElement.id)

        bindingButtonElement.addEventListener('click', () => {
          bindingButtonElement.focus({ preventScroll: true })
          startPauseControlsCapture(definition.id, bindingButtonElement)
        })

        rowElement.append(textElement, bindingButtonElement)
        sectionElement.append(rowElement)
      }

      pauseControlsListElement.append(sectionElement)
    }

    updatePauseControlsStatus()
  } // end function renderPauseControlsTab

  const setPauseDebugActiveTab = (nextTab: PauseDebugTabId, forceLoadoutRender = false): void => {
    const tabChanged = pauseDebugActiveTab !== nextTab
    pauseDebugActiveTab = nextTab
    if (tabChanged) {
      const buttonState = [
        { button: pauseDebugTabRuntimeButtonElement, selected: nextTab === 'runtime' },
        { button: pauseDebugTabEventsButtonElement, selected: nextTab === 'events' },
        { button: pauseDebugTabDiagnosticsButtonElement, selected: nextTab === 'diagnostics' },
        { button: pauseDebugTabTuningButtonElement, selected: nextTab === 'tuning' },
        { button: pauseDebugTabInventoryButtonElement, selected: nextTab === 'inventory' },
        { button: pauseDebugTabLoadoutButtonElement, selected: nextTab === 'loadout' },
        { button: pauseDebugTabControlsButtonElement, selected: nextTab === 'controls' }
      ]
      for (const entry of buttonState) {
        if (!(entry.button instanceof HTMLButtonElement)) {
          continue
        } // end if tab button is unavailable
        entry.button.setAttribute('aria-selected', entry.selected ? 'true' : 'false')
      } // end for each tab button

      const panelState = [
        { panel: pauseDebugRuntimePanelElement, active: nextTab === 'runtime' },
        { panel: pauseDebugEventsPanelElement, active: nextTab === 'events' },
        { panel: pauseDebugDiagnosticsPanelElement, active: nextTab === 'diagnostics' },
        { panel: pauseDebugTuningPanelElement, active: nextTab === 'tuning' },
        { panel: pauseDebugInventoryPanelElement, active: nextTab === 'inventory' },
        { panel: pauseDebugLoadoutPanelElement, active: nextTab === 'loadout' },
        { panel: pauseDebugControlsPanelElement, active: nextTab === 'controls' }
      ]
      for (const entry of panelState) {
        if (!(entry.panel instanceof HTMLElement)) {
          continue
        } // end if tab panel is unavailable
        entry.panel.classList.toggle('active', entry.active)
      } // end for each tab panel
    } // end if tab changed

    if (nextTab === 'loadout' && (tabChanged || forceLoadoutRender)) {
      renderPauseLoadoutTab()
    }

    if (nextTab === 'inventory' && tabChanged) {
      renderPauseInventoryTab()
    }

    if (nextTab === 'controls' && tabChanged) {
      renderPauseControlsTab()
    }

    if (isPaused && !isConsoleOpen && !isNavigationMenuOpen && !isGarageModalOpen()) {
      const focusTarget = nextTab === 'inventory'
        ? (pauseOverlayMode === 'container-transfer' ? pauseCargoAnchorElement : pauseInventoryAnchorElement)
        : (nextTab === 'loadout'
            ? pauseLoadoutTitleElement
            : (nextTab === 'diagnostics' ? pauseDebugDiagnosticsContentElement : pauseMenuAnchorElement))
      if (focusTarget instanceof HTMLElement) {
        accessibilityModeManager.enterUiMode(focusTarget)
      }
    }
  } // end function setPauseDebugActiveTab

  const applyDebugAudioVolumeScale = (): void => {
    const scaledMaster = Math.max(0, Math.min(2, devAudioVolumeScale))
    audio.setVolumeChannel('master', scaledMaster)
  } // end function applyDebugAudioVolumeScale

  const readTuningInput = (input: HTMLInputElement | null, fallback: number): number => {
    if (!input) {
      return fallback
    } // end if input is missing
    const parsed = Number(input.value)
    return Number.isFinite(parsed) ? parsed : fallback
  } // end function readTuningInput

  const applyPauseDebugTuningValues = (): void => {
    devHeatMultiplier = Math.max(0, readTuningInput(pauseTuneHeatMultiplierInput, devHeatMultiplier))
    devEnergyRegenRate = Math.max(0, readTuningInput(pauseTuneEnergyRegenInput, devEnergyRegenRate))
    devCoolingRate = Math.max(0, readTuningInput(pauseTuneCoolingRateInput, devCoolingRate))
    devMovementScale = Math.max(0, readTuningInput(pauseTuneMovementScalingInput, devMovementScale))
    devStaggerScale = Math.max(0, readTuningInput(pauseTuneStaggerScalingInput, devStaggerScale))
    devTractionMultiplier = Math.max(0.1, readTuningInput(pauseTuneTractionMultiplierInput, devTractionMultiplier))
    devDriftMultiplier = Math.max(0.1, readTuningInput(pauseTuneDriftMultiplierInput, devDriftMultiplier))
    devMeleeDashSpeedMultiplier = Math.max(0.5, Math.min(8, readTuningInput(pauseTuneMeleeDashSpeedInput, devMeleeDashSpeedMultiplier)))
    devAudioPitchScale = Math.max(0.5, Math.min(2, readTuningInput(pauseTuneAudioPitchScalingInput, devAudioPitchScale)))
    devAudioVolumeScale = Math.max(0, Math.min(2, readTuningInput(pauseTuneAudioVolumeScalingInput, devAudioVolumeScale)))
    devPickupBeaconMaxDistance = Math.max(5, Math.min(500, readTuningInput(pauseTunePickupBeaconRangeInput, devPickupBeaconMaxDistance)))
    devPickupBeaconIntervalSeconds = Math.max(0.25, Math.min(30, readTuningInput(pauseTunePickupBeaconIntervalInput, devPickupBeaconIntervalSeconds)))

    audio.setDebugPitchScale(devAudioPitchScale)
    applyDebugAudioVolumeScale()
  } // end function applyPauseDebugTuningValues

  const updatePauseDebugTabs = (): void => {
    if (!(pauseOverlayElement instanceof HTMLDivElement) || pauseOverlayElement.style.display === 'none') {
      return
    } // end if pause overlay is hidden

    if (pauseDebugRuntimeContentElement instanceof HTMLElement) {
      pauseDebugRuntimeContentElement.textContent = getRuntimeDebugOverlayLines().join('\n')
    } // end if runtime tab content exists

    if (pauseDebugEventsContentElement instanceof HTMLElement) {
      pauseDebugEventsContentElement.textContent = devEventLog.length > 0
        ? devEventLog.join('\n')
        : 'No events yet.'
    } // end if event tab content exists

    if (pauseDebugDiagnosticsContentElement instanceof HTMLElement) {
      pauseDebugDiagnosticsContentElement.textContent = devDiagnosticsLog.length > 0
        ? devDiagnosticsLog.join('\n')
        : `${getDiagnosticsStatusLines().join('\n')}\n\nNo diagnostics recorded yet.`
    } // end if diagnostics tab content exists

    setPauseDebugActiveTab(pauseDebugActiveTab)
  } // end function updatePauseDebugTabs

  const getDestinationPoi = (): KnownPoi | null => {
    if (!destinationPoiId) {
      return null
    } // end if no destination selected
    return knownPois.find((poi) => poi.id === destinationPoiId) ?? null
  } // end function getDestinationPoi

  const updatePoiSelectionVisuals = (): void => {
    for (const [poiId, button] of navigationPoiButtons.entries()) {
      const selected = destinationPoiId === poiId
      button.setAttribute('aria-pressed', selected ? 'true' : 'false')
    } // end for each POI button
  } // end function updatePoiSelectionVisuals

  const updateNavigationOverlayVisibility = (visible: boolean): void => {
    if (!(navigationOverlayElement instanceof HTMLDivElement)) {
      return
    } // end if navigation overlay missing
    navigationOverlayElement.style.display = visible ? 'flex' : 'none'
    navigationOverlayElement.setAttribute('aria-hidden', visible ? 'false' : 'true')
    if (visible) {
      accessibilityModeManager.openMenu('navigationOverlay')
    } else {
      accessibilityModeManager.closeMenu('navigationOverlay')
    }
  } // end function updateNavigationOverlayVisibility

  const setDestinationPoi = (poiId: string): void => {
    if (!discoveredPoiIds.has(poiId)) {
      return
    } // end if POI not yet discovered

    const poi = knownPois.find((candidate) => candidate.id === poiId)
    if (!poi) {
      return
    } // end if POI id not known

    destinationPoiId = poiId
    updatePoiSelectionVisuals()
  } // end function setDestinationPoi

  const clearDestinationPoi = (): void => {
    destinationPoiId = null
    updatePoiSelectionVisuals()
  } // end function clearDestinationPoi

  const speakCurrentDestinationStatus = (): void => {
    const destination = getDestinationPoi()
    if (!('speechSynthesis' in window)) {
      return
    } // end if speech synthesis unavailable

    let message = 'No destination selected'
    if (destination) {
      const distance = Math.hypot(destination.position.x - player.x, destination.position.y - player.y)
      message = `${destination.name}. ${Math.round(distance)} world units`
    } // end if destination exists

    const utterance = new SpeechSynthesisUtterance(message)
    utterance.rate = 1
    utterance.pitch = 1
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
  } // end function speakCurrentDestinationStatus

  const setCategoryExpanded = (category: NavigationCategoryId, expanded: boolean): void => {
    if (expanded) {
      expandedNavigationCategories.add(category)
    } else {
      expandedNavigationCategories.delete(category)
    } // end if updating category expansion state

    const controls = {
      cities: {
        button: navCategoryCitiesButtonElement,
        list: navCategoryCitiesListElement
      },
      towns: {
        button: navCategoryTownsButtonElement,
        list: navCategoryTownsListElement
      },
      outposts: {
        button: navCategoryOutpostsButtonElement,
        list: navCategoryOutpostsListElement
      },
      other: {
        button: navCategoryOtherButtonElement,
        list: navCategoryOtherListElement
      }
    }

    const control = controls[category]
    if (control?.button instanceof HTMLButtonElement) {
      control.button.setAttribute('aria-expanded', expanded ? 'true' : 'false')
    } // end if category toggle button exists
    if (control?.list instanceof HTMLUListElement) {
      control.list.hidden = !expanded
      control.list.setAttribute('aria-hidden', expanded ? 'false' : 'true')

      const childButtons = control.list.querySelectorAll('button')
      childButtons.forEach((button) => {
        if (!(button instanceof HTMLButtonElement)) {
          return
        } // end if non-button node
        button.tabIndex = expanded ? 0 : -1
      })
    } // end if category list exists
  } // end function setCategoryExpanded

  const buildCategoryList = (category: NavigationCategoryId, listElement: HTMLElement | null): void => {
    if (!(listElement instanceof HTMLUListElement)) {
      return
    } // end if category list element missing

    listElement.innerHTML = ''
    const pois = knownPois.filter((poi) => poi.category === category && discoveredPoiIds.has(poi.id))

    if (pois.length === 0) {
      const item = document.createElement('li')
      item.className = 'navigation-empty'
      item.textContent = 'No known locations'
      listElement.appendChild(item)
      return
    } // end if no discovered POIs in category

    for (const poi of pois) {
      const listItem = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'navigation-poi'
      button.textContent = poi.name
      button.setAttribute('data-poi-id', poi.id)
      button.setAttribute('aria-pressed', destinationPoiId === poi.id ? 'true' : 'false')
      button.addEventListener('click', () => {
        setDestinationPoi(poi.id)
      })
      listItem.appendChild(button)
      listElement.appendChild(listItem)
      navigationPoiButtons.set(poi.id, button)
    } // end for each POI in category
  } // end function buildCategoryList

  const renderNavigationPoiMenu = (): void => {
    navigationPoiButtons.clear()
    buildCategoryList('cities', navCategoryCitiesListElement)
    buildCategoryList('towns', navCategoryTownsListElement)
    buildCategoryList('outposts', navCategoryOutpostsListElement)
    buildCategoryList('other', navCategoryOtherListElement)
    updatePoiSelectionVisuals()
  } // end function renderNavigationPoiMenu

  const closeNavigationMenu = (): void => {
    isNavigationMenuOpen = false
    updateNavigationOverlayVisibility(false)
    clearGameplayInputs()
    uiAudio.play(UiSound.PopupClose)
  } // end function closeNavigationMenu

  const openNavigationMenu = (): void => {
    if (isConsoleOpen || isEditorModalOpen || isWeaponEditorOpen || isPaused) {
      return
    } // end if another modal interface is open

    isNavigationMenuOpen = true
    renderNavigationPoiMenu()
    updateNavigationOverlayVisibility(true)
    clearGameplayInputs()
    uiAudio.play(UiSound.PopupOpen)
    if (navCategoryCitiesButtonElement instanceof HTMLButtonElement) {
      navCategoryCitiesButtonElement.focus()
    } // end if first category button exists
  } // end function openNavigationMenu

  const toggleNavigationMenu = (): void => {
    if (isNavigationMenuOpen) {
      closeNavigationMenu()
      return
    } // end if menu should close
    openNavigationMenu()
  } // end function toggleNavigationMenu

  const getModalFocusableElements = (container: HTMLElement): HTMLElement[] => {
    const selector = [
      'button:not([disabled])',
      '[href]',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])'
    ].join(',')

    return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter((element) => {
      if (element.hasAttribute('disabled') || element.getAttribute('aria-hidden') === 'true') {
        return false
      }
      if (element.closest('[hidden], [aria-hidden="true"]')) {
        return false
      }
      const style = window.getComputedStyle(element)
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false
      }
      const tabIndex = element.getAttribute('tabindex')
      if (tabIndex !== null && Number(tabIndex) < 0) {
        return false
      }
      return true
    })
  } // end function getModalFocusableElements

  const setEditorModalBackgroundAriaHidden = (modalElement: HTMLElement): (() => void) => {
    const bodyChildren = Array.from(document.body.children)
    const previousStates: Array<{ element: Element; hadAttribute: boolean; previousValue: string | null }> = []

    bodyChildren.forEach((element) => {
      if (element === modalElement || element.contains(modalElement)) {
        return
      }
      const hadAttribute = element.hasAttribute('aria-hidden')
      const previousValue = element.getAttribute('aria-hidden')
      element.setAttribute('aria-hidden', 'true')
      previousStates.push({ element, hadAttribute, previousValue })
    })

    return () => {
      previousStates.forEach(({ element, hadAttribute, previousValue }) => {
        if (!hadAttribute) {
          element.removeAttribute('aria-hidden')
          return
        }
        if (previousValue === null) {
          element.removeAttribute('aria-hidden')
          return
        }
        element.setAttribute('aria-hidden', previousValue)
      })
    }
  } // end function setEditorModalBackgroundAriaHidden

  const deactivateEditorModalAccessibility = (modalElement?: HTMLDivElement): void => {
    const state = activeEditorModalState
    if (!state) {
      return
    }
    if (modalElement && state.modal !== modalElement) {
      return
    }

    document.removeEventListener('keydown', state.keydownHandler, true)
    document.removeEventListener('focusin', state.focusInHandler, true)
    state.restoreBackgroundAriaHidden()
    const returnFocusTo = state.returnFocusTo
    activeEditorModalState = null

    if (returnFocusTo instanceof HTMLElement && returnFocusTo.isConnected) {
      window.requestAnimationFrame(() => {
        returnFocusTo.focus({ preventScroll: true })
      })
    }
  } // end function deactivateEditorModalAccessibility

  const activateEditorModalAccessibility = (modalElement: HTMLDivElement, initialFocusTarget?: HTMLElement | null): void => {
    deactivateEditorModalAccessibility()

    const returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const restoreBackgroundAriaHidden = setEditorModalBackgroundAriaHidden(modalElement)
    modalElement.tabIndex = -1

    const resolveInitialFocus = (): HTMLElement => {
      if (initialFocusTarget instanceof HTMLElement) {
        return initialFocusTarget
      }
      return getModalFocusableElements(modalElement)[0] ?? modalElement
    }

    const keydownHandler = (event: KeyboardEvent): void => {
      if (event.code !== 'Tab') {
        return
      }

      const focusable = getModalFocusableElements(modalElement)
      if (focusable.length <= 0) {
        event.preventDefault()
        modalElement.focus({ preventScroll: true })
        return
      }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const activeInsideModal = !!activeElement && modalElement.contains(activeElement)

      if (event.shiftKey) {
        if (!activeInsideModal || activeElement === first) {
          event.preventDefault()
          last?.focus({ preventScroll: true })
        }
        return
      }

      if (!activeInsideModal || activeElement === last) {
        event.preventDefault()
        first?.focus({ preventScroll: true })
      }
    }

    const focusInHandler = (event: FocusEvent): void => {
      const target = event.target
      if (!(target instanceof HTMLElement)) {
        return
      }
      if (modalElement.contains(target)) {
        return
      }
      resolveInitialFocus().focus({ preventScroll: true })
    }

    document.addEventListener('keydown', keydownHandler, true)
    document.addEventListener('focusin', focusInHandler, true)

    activeEditorModalState = {
      modal: modalElement,
      returnFocusTo,
      restoreBackgroundAriaHidden,
      keydownHandler,
      focusInHandler
    }

    window.requestAnimationFrame(() => {
      resolveInitialFocus().focus({ preventScroll: true })
    })
  } // end function activateEditorModalAccessibility

  const setEditorModalVisible = (visible: boolean): void => {
    if (!(enemyEditorModalElement instanceof HTMLDivElement)) {
      return
    } // end if editor modal element missing
    enemyEditorModalElement.style.display = visible ? 'flex' : 'none'
    enemyEditorModalElement.setAttribute('aria-hidden', visible ? 'false' : 'true')
  } // end function setEditorModalVisible

  const setWeaponEditorModalVisible = (visible: boolean): void => {
    if (!(weaponEditorModalElement instanceof HTMLDivElement)) {
      return
    } // end if weapon editor modal element missing
    weaponEditorModalElement.style.display = visible ? 'flex' : 'none'
    weaponEditorModalElement.setAttribute('aria-hidden', visible ? 'false' : 'true')
  } // end function setWeaponEditorModalVisible

  const populateWeaponEditorForm = (stats: WeaponStats): void => {
    if (weaponTypeSelect) weaponTypeSelect.value = playerWeapon.weaponType
    if (weaponDamageTypeInput) weaponDamageTypeInput.value = playerWeapon.damageType
    if (weaponProjectileTypeSelect) weaponProjectileTypeSelect.value = playerWeapon.projectileType
    if (weaponFireSoundPathInput) weaponFireSoundPathInput.value = playerWeapon.fireSoundPath
    if (weaponAccuracyInput) weaponAccuracyInput.value = String(stats.accuracy)
    if (weaponStabilityInput) weaponStabilityInput.value = String(stats.stability)
    if (weaponDamageInput) weaponDamageInput.value = String(stats.damagePerShot)
    if (weaponProjectileCountInput) weaponProjectileCountInput.value = String(stats.projectileCount)
    if (weaponSpreadInput) weaponSpreadInput.value = String(stats.spreadDegrees)
    if (weaponBulletSpeedInput) weaponBulletSpeedInput.value = String(stats.bulletSpeed)
    if (weaponMaxRangeInput) weaponMaxRangeInput.value = String(stats.maxRange)
    if (weaponProjectileSizeInput) weaponProjectileSizeInput.value = String(stats.projectileSize)
    if (weaponFireRateInput) weaponFireRateInput.value = String(Math.round(stats.fireRateCooldownSeconds * 1000))
    if (weaponFullAutoInput) weaponFullAutoInput.checked = stats.isFullAuto
    if (weaponClipSizeInput) weaponClipSizeInput.value = String(stats.clipSize)
    if (weaponAmmoResourcePerRoundInput) weaponAmmoResourcePerRoundInput.value = String(stats.ammoResourcePerRound)
    if (weaponHeatPerShotInput) weaponHeatPerShotInput.value = stats.heatPerShot === undefined ? '' : String(stats.heatPerShot)
    if (weaponEnergyCostPerShotInput) weaponEnergyCostPerShotInput.value = stats.energyCostPerShot === undefined ? '' : String(stats.energyCostPerShot)
    if (weaponLockOnRangeInput) weaponLockOnRangeInput.value = String(stats.lockOnRange)
    if (weaponHorizontalLockAngleInput) weaponHorizontalLockAngleInput.value = String(stats.horizontalLockAngle)
    if (weaponVerticalLockAngleInput) weaponVerticalLockAngleInput.value = String(stats.verticalLockAngle)
    if (weaponLockOnTimeMsInput) weaponLockOnTimeMsInput.value = String(stats.lockOnTimeMs)
    if (weaponTrackingRatingInput) weaponTrackingRatingInput.value = String(stats.trackingRating)
    if (weaponExplosionRadiusInput) weaponExplosionRadiusInput.value = String(stats.explosionRadius)
    if (weaponExplosionDamageInput) weaponExplosionDamageInput.value = String(stats.explosionDamage)
  } // end function populateWeaponEditorForm

  const readWeaponEditorForm = (): PlayerWeaponDefinition => {
    const parseNum = (input: HTMLInputElement | null, fallback: number): number => {
      if (!input) return fallback
      const val = parseFloat(input.value)
      return isFinite(val) ? val : fallback
    } // end function parseNum
    const parseOptionalNum = (input: HTMLInputElement | null): number | undefined => {
      if (!input) return undefined
      const trimmedValue = input.value.trim()
      if (trimmedValue.length === 0) {
        return undefined
      }
      const parsedValue = parseFloat(trimmedValue)
      return isFinite(parsedValue) ? parsedValue : undefined
    } // end function parseOptionalNum
    return {
      id: playerWeapon.id,
      name: playerWeapon.name,
      selectionKey: playerWeapon.selectionKey,
      fireSoundPath: weaponFireSoundPathInput?.value.trim() || playerWeapon.fireSoundPath,
      weaponType: (weaponTypeSelect?.value as PlayerWeaponDefinition['weaponType']) ?? playerWeapon.weaponType,
      damageType: weaponDamageTypeInput?.value.trim() || playerWeapon.damageType,
      projectileType: (weaponProjectileTypeSelect?.value as PlayerWeaponDefinition['projectileType']) ?? playerWeapon.projectileType,
      accuracy: Math.max(0.01, Math.min(1, parseNum(weaponAccuracyInput, playerWeapon.accuracy))),
      stability: Math.max(0.1, parseNum(weaponStabilityInput, playerWeapon.stability)),
      damagePerShot: Math.max(1, Math.round(parseNum(weaponDamageInput, playerWeapon.damagePerShot))),
      projectileCount: Math.max(1, Math.round(parseNum(weaponProjectileCountInput, playerWeapon.projectileCount))),
      spreadDegrees: Math.max(0, parseNum(weaponSpreadInput, playerWeapon.spreadDegrees)),
      bulletSpeed: Math.max(1, parseNum(weaponBulletSpeedInput, playerWeapon.bulletSpeed)),
      maxRange: Math.max(1, parseNum(weaponMaxRangeInput, playerWeapon.maxRange)),
      isFullAuto: weaponFullAutoInput?.checked ?? playerWeapon.isFullAuto,
      fireRateCooldownSeconds: Math.max(0, parseNum(weaponFireRateInput, playerWeapon.fireRateCooldownSeconds * 1000) / 1000),
      projectileSize: Math.max(0.03, parseNum(weaponProjectileSizeInput, playerWeapon.projectileSize)),
      lockOnRange: Math.max(1, parseNum(weaponLockOnRangeInput, playerWeapon.lockOnRange)),
      horizontalLockAngle: Math.max(0, Math.min(89, parseNum(weaponHorizontalLockAngleInput, playerWeapon.horizontalLockAngle))),
      verticalLockAngle: Math.max(0, Math.min(89, parseNum(weaponVerticalLockAngleInput, playerWeapon.verticalLockAngle))),
      lockOnTimeMs: Math.max(0, Math.round(parseNum(weaponLockOnTimeMsInput, playerWeapon.lockOnTimeMs))),
      trackingRating: Math.max(0, Math.min(1, parseNum(weaponTrackingRatingInput, playerWeapon.trackingRating))),
      explosionRadius: Math.max(0, parseNum(weaponExplosionRadiusInput, playerWeapon.explosionRadius)),
      explosionDamage: Math.max(0, Math.round(parseNum(weaponExplosionDamageInput, playerWeapon.explosionDamage))),
      explosionSounds: [...playerWeapon.explosionSounds],
      clipSize: Math.max(0, Math.round(parseNum(weaponClipSizeInput, playerWeapon.clipSize))),
      ammoInClip: playerWeapon.ammoInClip,
      ammoResourcePerRound: Math.max(0, Math.round(parseNum(weaponAmmoResourcePerRoundInput, playerWeapon.ammoResourcePerRound))),
      heatPerShot: parseOptionalNum(weaponHeatPerShotInput),
      energyCostPerShot: parseOptionalNum(weaponEnergyCostPerShotInput),
      reloadDefinition: {
        timeline: playerWeapon.reloadDefinition.timeline.map((segment) => ({ ...segment })),
        servoLoopSoundPath: playerWeapon.reloadDefinition.servoLoopSoundPath,
        servoEffects: playerWeapon.reloadDefinition.servoEffects.map((effect) => ({ ...effect }))
      }
    } // end object weapon stats
  } // end function readWeaponEditorForm

  const openWeaponEditor = (): void => {
    populateWeaponEditorForm(playerWeapon)
    if (weaponEditorModalElement instanceof HTMLDivElement) {
      setWeaponEditorModalVisible(true)
      activateEditorModalAccessibility(weaponEditorModalElement, weaponTypeSelect)
    }
    isWeaponEditorOpen = true
    accessibilityModeManager.openMenu('weaponEditorModal')
  } // end function openWeaponEditor

  const closeWeaponEditor = (): void => {
    setWeaponEditorModalVisible(false)
    if (weaponEditorModalElement instanceof HTMLDivElement) {
      deactivateEditorModalAccessibility(weaponEditorModalElement)
    }
    isWeaponEditorOpen = false
    accessibilityModeManager.closeMenu('weaponEditorModal')
  } // end function closeWeaponEditor

  const populateEditorForm = (config: EnemyDefinitionConfig): void => {
    if (editorNameInput) editorNameInput.value = config.name
    if (editorMaxHpInput) editorMaxHpInput.value = String(config.maxHp)
    if (editorCollisionRadiusInput) editorCollisionRadiusInput.value = String(config.collisionRadius)
    if (editorAirborneInput) editorAirborneInput.checked = config.airborne
    if (editorStationaryInput) editorStationaryInput.checked = config.behavior.stationary
    if (editorFlightHeightInput) editorFlightHeightInput.value = String(config.flightHeight)
    if (editorMovementSpeedInput) editorMovementSpeedInput.value = String(config.movementSpeed)
    if (editorProjectileSpeedInput) editorProjectileSpeedInput.value = String(config.projectileSpeed)
    if (editorShotDamageInput) editorShotDamageInput.value = String(config.shotDamage)
    if (editorFireRateInput) editorFireRateInput.value = String(config.fireRateSeconds)
    if (editorThreatDelayInput) editorThreatDelayInput.value = String(config.threatDelaySeconds)
    if (editorProjectileMaxDistInput) editorProjectileMaxDistInput.value = String(config.projectileMaxDistance)
    if (editorMovementPatternSelect) editorMovementPatternSelect.value = config.behavior.movementPattern
    if (editorRetargetIntervalInput) editorRetargetIntervalInput.value = String(config.behavior.retargetIntervalSeconds)
    if (editorEngageRangeInput) editorEngageRangeInput.value = String(config.behavior.preferredEngageRange)
    if (editorLineOfSightInput) editorLineOfSightInput.checked = config.behavior.lineOfSightRequiredToShoot
    if (editorAttackSoundInput) editorAttackSoundInput.value = config.sounds.attackSound
    if (editorHurtSoundInput) editorHurtSoundInput.value = config.sounds.hurtSound
    if (editorDeathSoundInput) editorDeathSoundInput.value = config.sounds.deathSound
    if (editorLoopSoundInput) editorLoopSoundInput.value = config.sounds.positionalLoopSound
    if (editorLoopSoundPauseIntervalInput) editorLoopSoundPauseIntervalInput.value = String(config.sounds.loopSoundPauseIntervalMs ?? 0)
    if (editorLoopSoundMaxDistanceInput) editorLoopSoundMaxDistanceInput.value = String(config.sounds.loopSoundMaxDistance ?? AUDIO_NAVIGATION_CONFIG.enemyAudioMaxDistance)
  } // end function populateEditorForm

  const readEditorForm = (baseId: EnemyId): EnemyDefinitionConfig => {
    const def = getEnemyDefinition(baseId)
    const parseNum = (input: HTMLInputElement | null, fallback: number): number => {
      if (!input) return fallback
      const val = parseFloat(input.value)
      return isFinite(val) ? val : fallback
    } // end function parseNum
    return {
      id: baseId,
      name: editorNameInput?.value.trim() || def.name,
      maxHp: Math.max(1, Math.round(parseNum(editorMaxHpInput, def.maxHp))),
      collisionRadius: Math.max(0.05, parseNum(editorCollisionRadiusInput, def.collisionRadius)),
      airborne: editorAirborneInput?.checked ?? def.airborne,
      flightHeight: Math.max(0, parseNum(editorFlightHeightInput, def.flightHeight)),
      movementSpeed: Math.max(0, parseNum(editorMovementSpeedInput, def.movementSpeed)),
      projectileSpeed: Math.max(1, parseNum(editorProjectileSpeedInput, def.projectileSpeed)),
      shotDamage: Math.max(1, Math.round(parseNum(editorShotDamageInput, def.shotDamage))),
      fireRateSeconds: Math.max(0.1, parseNum(editorFireRateInput, def.fireRateSeconds)),
      threatDelaySeconds: Math.max(0, parseNum(editorThreatDelayInput, def.threatDelaySeconds)),
      projectileMaxDistance: Math.max(1, parseNum(editorProjectileMaxDistInput, def.projectileMaxDistance)),
      behavior: {
        movementPattern: (editorMovementPatternSelect?.value as EnemyMovementPattern) || def.behavior.movementPattern,
        retargetIntervalSeconds: Math.max(0.5, parseNum(editorRetargetIntervalInput, def.behavior.retargetIntervalSeconds)),
        preferredEngageRange: Math.max(1, parseNum(editorEngageRangeInput, def.behavior.preferredEngageRange)),
        lineOfSightRequiredToShoot: editorLineOfSightInput?.checked ?? def.behavior.lineOfSightRequiredToShoot,
        stationary: editorStationaryInput?.checked ?? def.behavior.stationary
      },
      sounds: {
        attackSound: editorAttackSoundInput?.value.trim() || def.sounds.attackSound,
        hurtSound: editorHurtSoundInput?.value.trim() || def.sounds.hurtSound,
        deathSound: editorDeathSoundInput?.value.trim() || def.sounds.deathSound,
        positionalLoopSound: editorLoopSoundInput?.value.trim() || def.sounds.positionalLoopSound,
        loopSoundMaxDistance: Math.max(1, parseNum(editorLoopSoundMaxDistanceInput, def.sounds.loopSoundMaxDistance ?? AUDIO_NAVIGATION_CONFIG.enemyAudioMaxDistance)),
        loopSoundPauseIntervalMs: Math.max(0, Math.round(parseNum(editorLoopSoundPauseIntervalInput, def.sounds.loopSoundPauseIntervalMs ?? 0)))
      }
    } // end object enemy config
  } // end function readEditorForm

  const openEnemyEditorModal = (enemyId: EnemyId): void => {
    editorCurrentEnemyId = enemyId
    const def = getEnemyDefinition(enemyId)
    if (enemyEditorTitleElement) {
      enemyEditorTitleElement.textContent = `Edit Enemy: ${def.name}`
    } // end if title element exists
    populateEditorForm(def)
    if (enemyEditorModalElement instanceof HTMLDivElement) {
      setEditorModalVisible(true)
      activateEditorModalAccessibility(enemyEditorModalElement, editorNameInput)
    }
    isEditorModalOpen = true
    accessibilityModeManager.openMenu('enemyEditorModal')
  } // end function openEnemyEditorModal

  const closeEnemyEditorModal = (): void => {
    setEditorModalVisible(false)
    if (enemyEditorModalElement instanceof HTMLDivElement) {
      deactivateEditorModalAccessibility(enemyEditorModalElement)
    }
    isEditorModalOpen = false
    accessibilityModeManager.closeMenu('enemyEditorModal')
  } // end function closeEnemyEditorModal

  const getNearestEnterInteractContainer = (): ReturnType<typeof pickupSystem.listContainers>[number] | null => {
    const containers = pickupSystem.listContainers()
    const facingX = Math.cos(player.angle)
    const facingY = Math.sin(player.angle)
    let nearest: ReturnType<typeof pickupSystem.listContainers>[number] | null = null
    let nearestDistSq = Number.POSITIVE_INFINITY

    for (const container of containers) {
      if (container.items.length <= 0) {
        continue
      } // end if container has no loot

      const dx = container.position.x - player.x
      const dy = container.position.y - player.y
      const dz = (container.position.z ?? 0) - (player.z ?? 0)
      const distSq = (dx * dx) + (dy * dy) + (dz * dz)
      if (distSq > (CONTAINER_INTERACT_MAX_DISTANCE_METERS * CONTAINER_INTERACT_MAX_DISTANCE_METERS)) {
        continue
      } // end if outside interact range

      const dotForward = (dx * facingX) + (dy * facingY)
      if (dotForward < 0) {
        continue
      } // end if outside player's front 180 degrees

      if (distSq < nearestDistSq) {
        nearest = container
        nearestDistSq = distSq
      }
    } // end for each container in world

    return nearest
  } // end function getNearestEnterInteractContainer

  const openContainerTransferOverlay = async (containerId: string): Promise<void> => {
    const container = pickupSystem.getContainer(containerId)
    if (!container || container.items.length <= 0) {
      return
    }

    await audio.ensureAudio()
    audio.fireGunshot(CONTAINER_OPEN_SOUND_PATH)

    pauseOverlayMode = 'container-transfer'
    activeContainerTransferId = container.id
    pauseContainerInventoryActiveCategory = 'supplies'
    pauseContainerTransferStatus = `${container.name} opened.`

    accessibilityModeManager.pushFocus()

    await enterPausedState(true)
    setPauseDebugActiveTab('inventory')
    updatePauseOverlayContextUi()
    renderPauseInventoryTab()
    updatePauseDebugTabs()
    if (pauseCargoAnchorElement instanceof HTMLElement) {
      accessibilityModeManager.enterUiMode(pauseCargoAnchorElement)
    }
  } // end function openContainerTransferOverlay

  const closeContainerTransferOverlay = async (): Promise<void> => {
    if (pauseOverlayMode !== 'container-transfer') {
      return
    }
    pauseOverlayMode = 'pause'
    activeContainerTransferId = null
    accessibilityModeManager.popFocus()
    await resumeGame()
  } // end function closeContainerTransferOverlay

  const enterPausedState = async (showPauseOverlay: boolean): Promise<void> => {
    if (isNavigationMenuOpen) {
      closeNavigationMenu()
    } // end if navigation menu open while pausing

    clearGameplayInputs()

    if (!isPaused) {
      isPaused = true
      if (isReloading) audio.cancelReload()
      await audio.ensureAudio()
      uiAudio.play(UiSound.PopupOpen)
      await new Promise<void>((resolve) => {
        window.setTimeout(() => resolve(), 90)
      })
      await audio.pauseAllAudio()
    } // end if game was not already paused

    setPauseOverlayVisible(showPauseOverlay)
  } // end function enterPausedState

  const pauseGame = async (): Promise<void> => {
    pauseOverlayMode = 'pause'
    activeContainerTransferId = null
    await enterPausedState(true)
  } // end function pauseGame

  const resumeGame = async (): Promise<void> => {
    if (!isPaused) {
      return
    } // end if not paused

    if (isConsoleOpen) {
      isConsoleOpen = false
      devConsole?.close()
    } // end if console is still open while resuming

    const pendingSpawnConfig = queuedEnemySpawn
    queuedEnemySpawn = null

    pauseOverlayMode = 'pause'
    activeContainerTransferId = null
    setPauseOverlayVisible(false)
    await audio.resumeAllAudio()
    uiAudio.play(UiSound.PopupClose)
    isPaused = false
    simulation.reset()
    lastTimeMs = performance.now()

    if (pendingSpawnConfig !== null) {
      if (pendingSpawnConfig.id === 'test-dummy') {
        spawnEnemyConfigCloseInFront(combatWorld, collisionWorld, player, pendingSpawnConfig)
      } else {
        spawnRandomTankFromConfig(combatWorld, collisionWorld, player, pendingSpawnConfig)
      } // end if queued spawn should use close or random placement
    } // end if pending custom enemy spawn
  } // end function resumeGame

  const togglePause = async (): Promise<void> => {
    if (isPaused) {
      await resumeGame()
      return
    } // end if resuming

    await pauseGame()
  } // end function togglePause

  const isGameplayInputBlocked = (): boolean => {
    return !gameplayKeyboardInputEnabled
      || isGarageModalOpen()
      || isPaused
      || isWeaponEditorOpen
      || isConsoleOpen
      || isNavigationMenuOpen
      || isWorldMapVisible
  }

  bindInput(input, audio, isGameplayInputBlocked, () => isDebugFpsModeEnabled)

  document.addEventListener('mousemove', (event) => {
    if (!isDebugFpsModeEnabled || isGameplayInputBlocked()) {
      return
    } // end if debug flycam look should be ignored

    applyDebugFlycamLook(event.movementX, event.movementY)
  })

  document.addEventListener('wheel', (event) => {
    if (!isDebugFpsModeEnabled || isGameplayInputBlocked()) {
      return
    } // end if debug flycam wheel should be ignored

    event.preventDefault()
    applyDebugFlycamAltitudeStep(event.deltaY < 0 ? debugFlycamAltitudeStep : -debugFlycamAltitudeStep)
  }, { passive: false })

  document.addEventListener('mousedown', () => {
    if (isDebugFpsModeEnabled && document.pointerLockElement === null && !isConsoleOpen) {
      void document.body.requestPointerLock()
    }
  }) // end mousedown pointer lock reacquire listener

  document.addEventListener('pointerlockchange', () => {
    if (isDebugFpsModeEnabled && document.pointerLockElement === null && !isGameplayInputBlocked()) {
      void document.body.requestPointerLock()
    }
  }) // end pointerlockchange reacquire listener

  const primeAudioFromUserGesture = (): void => {
    const removeUnlockListeners = (): void => {
      document.removeEventListener('pointerdown', unlock)
      document.removeEventListener('keydown', unlock)
      document.removeEventListener('touchstart', unlock)
      document.removeEventListener('mousedown', unlock)
      document.removeEventListener('wheel', unlock)
      window.removeEventListener('focus', attemptAutostart)
      window.removeEventListener('pageshow', attemptAutostart)
      document.removeEventListener('visibilitychange', attemptVisibilityAutostart)
    } // end function removeUnlockListeners

    const attemptAutostart = (): void => {
      void audio.ensureAudio().then(() => {
        if (audio.isAudioStarted()) {
          removeUnlockListeners()
        }
      }).catch(() => undefined)
    } // end function attemptAutostart

    const attemptVisibilityAutostart = (): void => {
      if (document.visibilityState === 'visible') {
        attemptAutostart()
      }
    } // end function attemptVisibilityAutostart

    const unlock = (): void => {
      attemptAutostart()
    }

    // Best-effort startup on refresh/tab focus. Some browsers will still require a user gesture.
    attemptAutostart()
    window.addEventListener('focus', attemptAutostart)
    window.addEventListener('pageshow', attemptAutostart)
    document.addEventListener('visibilitychange', attemptVisibilityAutostart)

    document.addEventListener('pointerdown', unlock, { passive: true })
    document.addEventListener('keydown', unlock)
    document.addEventListener('touchstart', unlock, { passive: true })
    document.addEventListener('mousedown', unlock, { passive: true })
    document.addEventListener('wheel', unlock, { passive: true })
  } // end function primeAudioFromUserGesture

  primeAudioFromUserGesture()

  const categoryToggleBindings: Array<[NavigationCategoryId, HTMLElement | null]> = [
    ['cities', navCategoryCitiesButtonElement],
    ['towns', navCategoryTownsButtonElement],
    ['outposts', navCategoryOutpostsButtonElement],
    ['other', navCategoryOtherButtonElement]
  ]
  for (const [category, toggleElement] of categoryToggleBindings) {
    if (!(toggleElement instanceof HTMLButtonElement)) {
      continue
    } // end if category toggle element missing

    setCategoryExpanded(category, expandedNavigationCategories.has(category))
    toggleElement.addEventListener('click', () => {
      const nextExpanded = !expandedNavigationCategories.has(category)
      setCategoryExpanded(category, nextExpanded)
    })
  } // end for each category toggle

  if (navClearButtonElement instanceof HTMLButtonElement) {
    navClearButtonElement.addEventListener('click', () => {
      clearDestinationPoi()
    })
  } // end if clear-destination button exists

  if (navCloseButtonElement instanceof HTMLButtonElement) {
    navCloseButtonElement.addEventListener('click', () => {
      closeNavigationMenu()
    })
  } // end if close button exists

  const pauseDebugTabButtons: Array<[HTMLButtonElement | null, PauseDebugTabId]> = [
    [pauseDebugTabRuntimeButtonElement instanceof HTMLButtonElement ? pauseDebugTabRuntimeButtonElement : null, 'runtime'],
    [pauseDebugTabEventsButtonElement instanceof HTMLButtonElement ? pauseDebugTabEventsButtonElement : null, 'events'],
    [pauseDebugTabDiagnosticsButtonElement instanceof HTMLButtonElement ? pauseDebugTabDiagnosticsButtonElement : null, 'diagnostics'],
    [pauseDebugTabTuningButtonElement instanceof HTMLButtonElement ? pauseDebugTabTuningButtonElement : null, 'tuning'],
    [pauseDebugTabInventoryButtonElement instanceof HTMLButtonElement ? pauseDebugTabInventoryButtonElement : null, 'inventory'],
    [pauseDebugTabLoadoutButtonElement instanceof HTMLButtonElement ? pauseDebugTabLoadoutButtonElement : null, 'loadout'],
    [pauseDebugTabControlsButtonElement instanceof HTMLButtonElement ? pauseDebugTabControlsButtonElement : null, 'controls']
  ]
  for (const [button, tabId] of pauseDebugTabButtons) {
    if (!button) {
      continue
    } // end if tab button missing
    button.addEventListener('click', () => {
      setPauseDebugActiveTab(tabId)
      updatePauseDebugTabs()
    })
  } // end for each pause debug tab button

  const syncPauseTuningInputs = (): void => {
    if (pauseTuneHeatMultiplierInput) pauseTuneHeatMultiplierInput.value = devHeatMultiplier.toFixed(2)
    if (pauseTuneEnergyRegenInput) pauseTuneEnergyRegenInput.value = devEnergyRegenRate.toFixed(2)
    if (pauseTuneCoolingRateInput) pauseTuneCoolingRateInput.value = devCoolingRate.toFixed(2)
    if (pauseTuneMovementScalingInput) pauseTuneMovementScalingInput.value = devMovementScale.toFixed(2)
    if (pauseTuneStaggerScalingInput) pauseTuneStaggerScalingInput.value = devStaggerScale.toFixed(2)
    if (pauseTuneTractionMultiplierInput) pauseTuneTractionMultiplierInput.value = devTractionMultiplier.toFixed(2)
    if (pauseTuneDriftMultiplierInput) pauseTuneDriftMultiplierInput.value = devDriftMultiplier.toFixed(2)
    if (pauseTuneMeleeDashSpeedInput) pauseTuneMeleeDashSpeedInput.value = devMeleeDashSpeedMultiplier.toFixed(2)
    if (pauseTuneAudioPitchScalingInput) pauseTuneAudioPitchScalingInput.value = devAudioPitchScale.toFixed(2)
    if (pauseTuneAudioVolumeScalingInput) pauseTuneAudioVolumeScalingInput.value = devAudioVolumeScale.toFixed(2)
    if (pauseTunePickupBeaconRangeInput) pauseTunePickupBeaconRangeInput.value = devPickupBeaconMaxDistance.toFixed(0)
    if (pauseTunePickupBeaconIntervalInput) pauseTunePickupBeaconIntervalInput.value = devPickupBeaconIntervalSeconds.toFixed(2)
  } // end function syncPauseTuningInputs

  const tuningInputs: Array<HTMLInputElement | null> = [
    pauseTuneHeatMultiplierInput,
    pauseTuneEnergyRegenInput,
    pauseTuneCoolingRateInput,
    pauseTuneMovementScalingInput,
    pauseTuneStaggerScalingInput,
    pauseTuneTractionMultiplierInput,
    pauseTuneDriftMultiplierInput,
    pauseTuneMeleeDashSpeedInput,
    pauseTuneAudioPitchScalingInput,
    pauseTuneAudioVolumeScalingInput,
    pauseTunePickupBeaconRangeInput,
    pauseTunePickupBeaconIntervalInput
  ]
  for (const inputElement of tuningInputs) {
    if (!(inputElement instanceof HTMLInputElement)) {
      continue
    } // end if tuning input missing
    inputElement.addEventListener('input', () => {
      applyPauseDebugTuningValues()
      updatePauseDebugTabs()
    })
  } // end for each tuning input

  syncPauseTuningInputs()
  applyPauseDebugTuningValues()
  setPauseDebugActiveTab('runtime')

  document.addEventListener('keydown', (event) => {
    if (!pauseControlsCaptureActionId) {
      return
    }

    if (isGarageModalOpen()) {
      return
    }

    if (!isPaused || isConsoleOpen || isEditorModalOpen || isWeaponEditorOpen || isNavigationMenuOpen || isWorldMapVisible) {
      pauseControlsCaptureActionId = null
      updatePauseControlsStatus()
      return
    }

    event.preventDefault()
    event.stopPropagation()
    if (typeof event.stopImmediatePropagation === 'function') {
      event.stopImmediatePropagation()
    }

    setControlBinding(pauseControlsCaptureActionId, event.code)
    announceControlBindingAssigned(pauseControlsCaptureActionId, event.code)
    pauseControlsCaptureActionId = null
    renderPauseControlsTab()
  }, true)

  renderNavigationPoiMenu()
  updateNavigationOverlayVisibility(false)

  document.addEventListener('keydown', (event) => {
    if (isTypingContextActive(event)) {
      return
    } // end if typing in editable field

    if (event.code !== 'KeyM' || event.repeat || isGarageModalOpen() || isConsoleOpen || isEditorModalOpen || isWeaponEditorOpen || isWorldMapVisible) {
      return
    } // end if not menu toggle key or conflicting modal state

    event.preventDefault()
    toggleNavigationMenu()
  })

  document.addEventListener('keydown', (event) => {
    if (isTypingContextActive(event)) {
      return
    } // end if typing in editable field

    if (event.repeat || isGarageModalOpen() || isConsoleOpen || isEditorModalOpen || isWeaponEditorOpen || isNavigationMenuOpen || isWorldMapVisible) {
      return
    } // end if another overlay owns Enter input

    if (event.code !== 'Enter' && event.code !== 'NumpadEnter') {
      return
    } // end if not container interaction key

    if (isPaused) {
      return
    } // end if pause overlay already owns keyboard focus

    const interactableContainer = getNearestEnterInteractContainer()
    if (!interactableContainer) {
      return
    } // end if no container can be opened

    event.preventDefault()
    void openContainerTransferOverlay(interactableContainer.id)
  })

  document.addEventListener('keydown', (event) => {
    if (isTypingContextActive(event)) {
      return
    } // end if typing in editable field

    if (event.code !== 'Escape' || event.repeat || isWorldMapVisible) {
      return
    } // end if not pause toggle key

    event.preventDefault()

    if (isGarageModalOpen()) {
      closeGarageModals()
      return
    }

    if (isConsoleOpen) {
      void closeDeveloperConsole()
      return
    } // end if closing developer console first

    if (isEditorModalOpen) {
      closeEnemyEditorModal()
      return
    } // end if closing editor modal

    if (isWeaponEditorOpen) {
      closeWeaponEditor()
      return
    } // end if closing weapon editor

    if (isNavigationMenuOpen) {
      closeNavigationMenu()
      return
    } // end if closing navigation menu

    void togglePause()
  })

  document.addEventListener('keydown', (event) => {
    if (isTypingContextActive(event)) {
      return
    } // end if typing in editable field

    if (event.code !== 'Backquote' || event.repeat || isGarageModalOpen() || isEditorModalOpen || isWeaponEditorOpen || isNavigationMenuOpen || isWorldMapVisible) {
      return
    } // end if not developer console key or another editor is open

    event.preventDefault()
    if (isConsoleOpen) {
      void closeDeveloperConsole()
      return
    } // end if toggling console closed

    void openDeveloperConsole()
  })

  document.addEventListener('keydown', (event) => {
    if (isTypingContextActive(event)) {
      return
    } // end if typing in editable field

    if (event.code === 'F5' && !event.repeat) {
      event.preventDefault()
      const saved = savePlayerRuntimeSnapshot()
      speakSystemAnnouncement(saved ? 'Data saved.' : 'Data save failed.')
      return
    } // end if saving runtime player snapshot

    if (event.repeat || isGarageModalOpen() || isEditorModalOpen || isWeaponEditorOpen || isWorldMapVisible) {
      return
    } // end if editor modal blocks debug overlay shortcuts

    if (event.code === 'F3') {
      event.preventDefault()
      setRuntimeDebugOverlayVisible(!isRuntimeDebugOverlayVisible)
      updateRuntimeDebugOverlay()
      return
    } // end if toggling runtime debug overlay

    if (!isRuntimeDebugOverlayVisible) {
      return
    } // end if overlay-only shortcuts require overlay visibility

    if (event.code === 'F4') {
      event.preventDefault()
      dumpRuntimeDebugOverlay()
      return
    } // end if runtime debug dump requested

    if (event.code === 'F6') {
      event.preventDefault()
      speakRuntimeDebugSummary()
    } // end if runtime debug speech requested
  })

  if (resumeButtonElement instanceof HTMLButtonElement) {
    resumeButtonElement.addEventListener('click', () => {
      void resumeGame()
    })
  } // end if resume button exists

  if (pauseContainerCloseButtonElement instanceof HTMLButtonElement) {
    pauseContainerCloseButtonElement.addEventListener('click', () => {
      void closeContainerTransferOverlay()
    })
  }

  if (exitButtonElement instanceof HTMLButtonElement) {
    exitButtonElement.addEventListener('click', () => {
      window.location.href = './index.html'
    })
  } // end if exit button exists

  if (editorSpawnButtonElement instanceof HTMLButtonElement) {
    editorSpawnButtonElement.addEventListener('click', () => {
      queuedEnemySpawn = readEditorForm(editorCurrentEnemyId)
      closeEnemyEditorModal()
    })
  } // end if editor spawn button exists

  if (editorCancelButtonElement instanceof HTMLButtonElement) {
    editorCancelButtonElement.addEventListener('click', () => {
      closeEnemyEditorModal()
    })
  } // end if editor cancel button exists

  if (weaponEditorApplyButtonElement instanceof HTMLButtonElement) {
    weaponEditorApplyButtonElement.addEventListener('click', () => {
      Object.assign(playerWeapon, readWeaponEditorForm())
      closeWeaponEditor()
    })
  } // end if weapon apply button exists

  if (weaponEditorCancelButtonElement instanceof HTMLButtonElement) {
    weaponEditorCancelButtonElement.addEventListener('click', () => {
      closeWeaponEditor()
    })
  } // end if weapon cancel button exists

  const combatWorld = createCombatEcsWorld()
  const population = createPopulation()
  const tryEncounter = (entry: import('./population.js').Encounter): boolean =>
    worldStreaming.getChunkStateAt(entry.x, entry.y) !== 'unloaded' &&
    spawnEncounter(combatWorld, collisionWorld, player, entry)

  // Radar test cluster: 2 tanks + 1 striker placed ~70 units east of player spawn (200, 500),
  // outside engage range but already inside mid-range radar detection range at spawn.
  spawnEnemyAtPosition(combatWorld, 270, 500, 'tank')
  spawnEnemyAtPosition(combatWorld, 274, 504, 'tank')
  spawnEnemyAtPosition(combatWorld, 268, 496, 'striker')

  const targetLockState = createTargetLockState()
  let latestLockUpdate: TargetLockUpdate = {
    justLocked: false,
    justLost: false,
    switchedTarget: false,
    lockedTarget: null,
    currentTargetId: null,
    lockProgress: 0,
    targetScore: 0,
    isTargetInLockBox: false,
    centerError: 1,
    horizontalOffset: 0,
    lockRateMultiplier: 0
  }
  let latestCombatRender = getCombatRenderState(combatWorld)

  const getDashTargetById = (targetId: number | null): TargetableEnemyRender | null => {
    if (targetId === null) {
      return null
    } // end if dash has no current target id

    const enemy = latestCombatRender.enemies.find((candidate) => candidate.id === targetId && candidate.alive)
    if (enemy) {
      return enemy
    } // end if regular enemy target remains alive

    const tank = latestCombatRender.tanks.find((candidate) => candidate.id === targetId && candidate.alive)
    if (tank) {
      return tank
    } // end if tank target remains alive

    return null
  } // end function getDashTargetById

  const findMeleeDashTarget = (): TargetableEnemyRender | null => {
    if (!equippedMeleeWeapon) {
      return null
    } // end if melee weapon is unavailable

    const dashAcquisitionRange = Math.max(
      equippedMeleeWeapon.reach * 1.5,
      MELEE_DASH_MIN_SPEED * MELEE_DASH_DURATION_SECONDS * MELEE_DASH_DISTANCE_MULTIPLIER * Math.max(0.5, devMeleeDashSpeedMultiplier)
    )
    const dashFrontHalfAngleRadians = Math.PI * 0.5

    let selectedTarget: TargetableEnemyRender | null = null
    let selectedDistance = Number.POSITIVE_INFINITY

    const candidates: TargetableEnemyRender[] = [
      ...latestCombatRender.enemies,
      ...latestCombatRender.tanks
    ]

    for (const candidate of candidates) {
      if (!candidate.alive) {
        continue
      } // end if target is not alive

      const deltaX = candidate.x - player.x
      const deltaY = candidate.y - player.y
      const centerDistance = Math.hypot(deltaX, deltaY)
      const edgeDistance = Math.max(0, centerDistance - Math.max(0, candidate.radius))

      if (edgeDistance > dashAcquisitionRange) {
        continue
      } // end if candidate exceeds dash acquisition range

      const candidateBearing = Math.atan2(deltaY, deltaX)
      const candidateAngleDelta = normalizeAngleDelta(candidateBearing - player.angle)
      if (Math.abs(candidateAngleDelta) > dashFrontHalfAngleRadians) {
        continue
      } // end if candidate is outside front 180-degree dash hemisphere

      if (edgeDistance < selectedDistance) {
        selectedDistance = edgeDistance
        selectedTarget = candidate
      } // end if this candidate is the closest valid dash target
    } // end for each candidate

    return selectedTarget
  } // end function findMeleeDashTarget

  const resetTargetLockState = (): void => {
    targetLockState.currentTargetId = null
    targetLockState.lockProgress = 0
    targetLockState.targetScore = 0
    targetLockState.isTargetInLockBox = false
    targetLockState.centerError = 1
    targetLockState.horizontalOffset = 0
    targetLockState.lockRateMultiplier = 0
    targetLockState.retainedTargetId = null
    targetLockState.retentionActive = false
    targetLockState.selectedSubsystem = null
    previousSubsystemTargetId = null
    previousSubsystemNavLeft = false
    previousSubsystemNavRight = false
    previousSubsystemNavUp = false
    previousSubsystemNavDown = false
    wasSubsystemSelectionUnlocked = false
    lastAnnouncedSubsystemTargetId = null
    lastAnnouncedSubsystemNodeId = null
    devTargetLockedId = null
    devTargetLockedName = 'None'
    devLastKnownLockTargetName = 'None'
    devTargetLockMaxProgress = 100
    latestLockUpdate = {
      justLocked: false,
      justLost: false,
      switchedTarget: false,
      lockedTarget: null,
      currentTargetId: null,
      lockProgress: 0,
      targetScore: 0,
      isTargetInLockBox: false,
      centerError: 1,
      horizontalOffset: 0,
      lockRateMultiplier: 0
    }
    pitchAssistHasTargetLock = false
    pitchAssistLockRefiningActive = false
    pitchAssistTargetElevationOffset = 0
    previousPitchAssistLockProgress = 0
    currentTargetId = null
    lastAnnouncedTargetId = null
    pendingTargetId = null
    pendingTargetStartTime = 0
    targetAnnouncementCooldowns.clear()
    activeTargetTypeCounts.clear()
    activeAnnouncementTargets.clear()
    audio.resetTargetLockProgressAudio()
  } // end function resetTargetLockState

  let lastTimeMs = 0
  let previousPlayerX = player.x
  let previousPlayerY = player.y
  let previousPlayerZ = player.z ?? 0
  // Centered coordinates use the initial player spawn as origin: (0, 0, 0).
  const worldOriginX = player.x
  const worldOriginY = player.y

  const mapToCenteredCoordinates = (mapX: number, mapY: number): { x: number; y: number } => {
    return {
      x: mapX - worldOriginX,
      y: worldOriginY - mapY
    } // end object centered coordinates
  } // end function mapToCenteredCoordinates

  const centeredToMapCoordinates = (centeredX: number, centeredY: number): { x: number; y: number } => {
    return {
      x: centeredX + worldOriginX,
      y: worldOriginY - centeredY
    } // end object map coordinates
  } // end function centeredToMapCoordinates

  const sliceWrapped = <T,>(items: T[], cursor: number, maxItems: number): { slice: T[]; nextCursor: number } => {
    if (items.length <= 0 || maxItems <= 0) {
      return { slice: [], nextCursor: 0 }
    }

    const clampedStart = ((Math.floor(cursor) % items.length) + items.length) % items.length
    if (clampedStart === 0 && maxItems >= items.length) {
      return { slice: items, nextCursor: 0 } // end full slice
    } // end no wrapping needed
    const count = Math.max(1, Math.min(items.length, Math.floor(maxItems)))
    const next: T[] = []
    for (let i = 0; i < count; i += 1) {
      next.push(items[(clampedStart + i) % items.length]!)
    }

    return {
      slice: next,
      nextCursor: (clampedStart + count) % items.length
    }
  } // end function sliceWrapped

  const wrapAngle = (angle: number): number => {
    let value = angle
    while (value > Math.PI) {
      value -= Math.PI * 2
    }
    while (value < -Math.PI) {
      value += Math.PI * 2
    }
    return value
  } // end function wrapAngle

  const findNearestHitscanTargetAlongRay = (
    originX: number,
    originY: number,
    originZ: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    maxDistance: number,
    targets: readonly TargetableEnemyRender[]
  ): {
    targetId: number
    enemyType: string
    hitDistance: number
    hitX: number
    hitY: number
    hitZ: number
  } | null => {
    let nearestHitDistance = Number.POSITIVE_INFINITY
    let nearestTargetId = -1
    let nearestEnemyType = ''
    let nearestX = 0
    let nearestY = 0
    let nearestZ = 0

    for (const target of targets) {
      if (!target.alive) {
        continue
      }

      const centerX = target.x
      const centerY = target.y
      const centerZ = target.height + PLAYER_HEIGHT
      const effectiveRadius = Math.max(0.2, Math.hypot(target.radius, 0.45))

      const relX = centerX - originX
      const relY = centerY - originY
      const relZ = centerZ - originZ
      const projection = (relX * dirX) + (relY * dirY) + (relZ * dirZ)
      if (projection < 0 || projection > maxDistance) {
        continue
      }

      const closestX = originX + (dirX * projection)
      const closestY = originY + (dirY * projection)
      const closestZ = originZ + (dirZ * projection)
      const dX = centerX - closestX
      const dY = centerY - closestY
      const dZ = centerZ - closestZ
      const distSq = (dX * dX) + (dY * dY) + (dZ * dZ)
      const radiusSq = effectiveRadius * effectiveRadius
      if (distSq > radiusSq) {
        continue
      }

      const entryDistance = Math.max(0, projection - Math.sqrt(Math.max(0, radiusSq - distSq)))
      if (entryDistance >= nearestHitDistance) {
        continue
      }

      nearestHitDistance = entryDistance
      nearestTargetId = target.id
      nearestEnemyType = target.enemyType
      nearestX = originX + (dirX * entryDistance)
      nearestY = originY + (dirY * entryDistance)
      nearestZ = originZ + (dirZ * entryDistance)
    }

    if (nearestTargetId < 0 || !Number.isFinite(nearestHitDistance)) {
      return null
    }

    return {
      targetId: nearestTargetId,
      enemyType: nearestEnemyType,
      hitDistance: nearestHitDistance,
      hitX: nearestX,
      hitY: nearestY,
      hitZ: nearestZ
    }
  } // end function findNearestHitscanTargetAlongRay

  const applySharedFlightHeight = (value: number): number => {
    const nextHeight = setSharedFlightHeight(value)
    syncDynamicFlightHeights(combatWorld)

    if (player.flightState === 'airborne') {
      player.z = nextHeight
      player.isFlying = nextHeight > 0
    } // end if player already airborne

    return nextHeight
  } // end function applySharedFlightHeight

  const setPlayerAltitude = (value: number): number => {
    const nextAltitude = Math.max(0, value)
    player.z = nextAltitude

    if (nextAltitude <= 0.0001) {
      player.z = 0
      player.flightState = 'grounded'
      player.isFlying = false
      if (player.isBoosting) {
        player.isBoosting = false
        if (audio.isAudioStarted()) {
          audio.stopBoostAudio()
        }
      }
    } else {
      if (player.flightState === 'grounded') {
        player.flightState = 'airborne'
      }
      player.isFlying = true
    }

    syncTrackedPlayerPosition()
    return player.z ?? 0
  } // end function setPlayerAltitude

  const setPlayerFlightState = (rawValue: string): string => {
    const normalized = rawValue.trim().toLowerCase()
    if (normalized === 'grounded') {
      setPlayerAltitude(0)
      player.flightState = 'grounded'
      player.isFlying = false
      player.isBoosting = false
      if (audio.isAudioStarted()) {
        audio.stopBoostAudio()
        audio.stopFlightLoop({ quickSpinDown: true })
      }
      return player.flightState
    }

    if (normalized === 'ascending' || normalized === 'airborne' || normalized === 'descending') {
      player.flightState = normalized
      player.isFlying = true
      if ((player.z ?? 0) <= 0) {
        player.z = Math.max(0.1, getSharedFlightHeight())
      }
      syncTrackedPlayerPosition()
      return player.flightState
    }

    throw new Error('player.flightState must be grounded, ascending, airborne, or descending.')
  } // end function setPlayerFlightState

  const syncTrackedPlayerPosition = (): void => {
    previousPlayerX = player.x
    previousPlayerY = player.y
    previousPlayerZ = player.z ?? 0
  } // end function syncTrackedPlayerPosition

  const debugFlycamLookSensitivity = 0.0025
  const debugFlycamAltitudeStep = 0.1

  const clearDebugFlycamBlockedInputs = (): void => {
    input.turnLeft = false
    input.turnRight = false
    input.lookUp = false
    input.lookDown = false
    input.subsystemSelectModifier = false
    input.pitchResetPending = false
    input.toggleWorldMapPending = false
    input.reloadPending = false
    input.flightTogglePending = false
    input.boostTogglePending = false
    input.sonarPingPending = false
    input.snapNorthPending = false
    input.snapEastPending = false
    input.snapSouthPending = false
    input.snapWestPending = false
    input.snapLeftPending = false
    input.snapRightPending = false
    input.selectedWeaponSlot = null
    input.spawnTankPending = false
    input.spawnStrikerPending = false
    input.spawnBrutePending = false
    input.spawnHelicopterPending = false
    input.spawnBruiserPending = false
    input.spawnTestDummyPending = false
    input.refillEpPending = false
    input.refillHpPending = false
  } // end function clearDebugFlycamBlockedInputs

  const enforceDebugFlycamGroundedState = (): void => {
    const wasFlying = player.isFlying || player.isBoosting || player.flightState !== 'grounded'
    player.isBoosting = false
    player.isFlying = false
    player.flightState = 'grounded'
    if (wasFlying) {
      audio.stopBoostAudio()
      audio.stopFlightLoop({ quickSpinDown: true })
    } // end if flight audio should be stopped
  } // end function enforceDebugFlycamGroundedState

  const applyDebugFlycamLook = (deltaX: number, deltaY: number): void => {
    player.angle = wrapAngle(player.angle + (deltaX * debugFlycamLookSensitivity))
    player.pitch = Math.max(-MAX_LOOK_PITCH, Math.min(MAX_LOOK_PITCH, player.pitch + (deltaY * debugFlycamLookSensitivity)))
    updateState.currentPitch = player.pitch
    updateState.pitchVelocity = 0
    updateState.targetPitchVelocity = 0
    updateState.pitchHardRecenterTimeRemainingSeconds = 0
    updateState.pitchSpringStrength = 0
    updateState.pitchSpringSuppressed = true
    updateState.targetElevationOffset = 0
  } // end function applyDebugFlycamLook

  const applyDebugFlycamAltitudeStep = (deltaMeters: number): void => {
    player.z = Math.max(0, (player.z ?? 0) + deltaMeters)
    syncTrackedPlayerPosition()
  } // end function applyDebugFlycamAltitudeStep

  const setDebugFpsModeEnabled = (enabled: boolean): boolean => {
    if (isDebugFpsModeEnabled === enabled) {
      return isDebugFpsModeEnabled
    } // end if mode already matches

    isDebugFpsModeEnabled = enabled
    clearDebugFlycamBlockedInputs()
    updateState.currentPitch = player.pitch
    updateState.pitchVelocity = 0
    updateState.targetPitchVelocity = 0
    updateState.pitchHardRecenterTimeRemainingSeconds = 0
    updateState.pitchSpringStrength = 0
    updateState.pitchSpringSuppressed = enabled
    updateState.targetElevationOffset = 0

    if (enabled) {
      enforceDebugFlycamGroundedState()
      if (document.body instanceof HTMLElement && typeof document.body.requestPointerLock === 'function') {
        void document.body.requestPointerLock()
      }
    } else if (document.pointerLockElement !== null) {
      document.exitPointerLock()
    }

    return isDebugFpsModeEnabled
  } // end function setDebugFpsModeEnabled

  const parseFiniteNumber = (rawValue: string, label: string): number => {
    const parsed = Number(rawValue)
    if (!Number.isFinite(parsed)) {
      throw new Error(`${label} must be a finite number.`)
    } // end if parsed value is invalid
    return parsed
  } // end function parseFiniteNumber

  const parseBooleanValue = (rawValue: string): boolean => {
    const normalized = rawValue.trim().toLowerCase()
    if (['true', '1', 'on', 'yes'].includes(normalized)) {
      return true
    } // end if truthy token
    if (['false', '0', 'off', 'no'].includes(normalized)) {
      return false
    } // end if falsy token
    throw new Error(`Expected boolean value, received "${rawValue}".`)
  } // end function parseBooleanValue

  const blockedActionSpeechTimestamps = new Map<string, number>()

  const announceBlockedAction = (id: string, message: string, minIntervalMs = 900): void => {
    if (!('speechSynthesis' in window)) {
      return
    } // end if speech synthesis unavailable

    const now = performance.now()
    const lastSpokenAt = blockedActionSpeechTimestamps.get(id) ?? Number.NEGATIVE_INFINITY
    if ((now - lastSpokenAt) < minIntervalMs) {
      return
    } // end if announcement is still cooling down

    blockedActionSpeechTimestamps.set(id, now)
    if (runtimeDebugSpeechStatusElement instanceof HTMLElement) {
      setHudText(runtimeDebugSpeechStatusElement, `Action blocked: ${message}`)
    } // end if screen-reader status element exists
    const utterance = new SpeechSynthesisUtterance(message)
    utterance.rate = 1
    utterance.pitch = 1
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
  } // end function announceBlockedAction

  const formatSubsystemSpeechLabel = (nodeId: string): string => {
    return nodeId
      .replace(/_/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .trim()
  } // end function formatSubsystemSpeechLabel

  const announceSelectedSubsystem = (nodeId: string): void => {
    if (!('speechSynthesis' in window)) {
      return
    } // end if speech synthesis unavailable

    const label = formatSubsystemSpeechLabel(nodeId)
    if (runtimeDebugSpeechStatusElement instanceof HTMLElement) {
      setHudText(runtimeDebugSpeechStatusElement, `Target subsystem: ${label}`)
    } // end if screen-reader status element exists
    const utterance = new SpeechSynthesisUtterance(label)
    utterance.rate = 1
    utterance.pitch = 1
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
  } // end function announceSelectedSubsystem

  const speakPercent = (label: string, value: number, maxValue: number): void => {
    if (!('speechSynthesis' in window)) {
      return
    } // end if speech synthesis unavailable

    const safeMax = Math.max(1, maxValue)
    const percent = Math.max(0, Math.min(100, Math.round((value / safeMax) * 100)))
    const utterance = new SpeechSynthesisUtterance(`${label} ${percent} percent`)
    utterance.rate = 1
    utterance.pitch = 1
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
  } // end function speakPercent

  const speakCoordinates = (mapX: number, mapY: number): void => {
    if (!('speechSynthesis' in window)) {
      return
    } // end if speech synthesis unavailable

    const centered = mapToCenteredCoordinates(mapX, mapY)
    const xRounded = Math.round(centered.x * 10) / 10
    const yRounded = Math.round(centered.y * 10) / 10
    const utterance = new SpeechSynthesisUtterance(`Coordinates X ${xRounded}, Y ${yRounded}`)
    utterance.rate = 1
    utterance.pitch = 1
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
  } // end function speakCoordinates

  const normalizeDegrees = (value: number): number => {
    let normalized = value % 360
    if (normalized < 0) {
      normalized += 360
    } // end if negative wrapped angle
    return normalized
  } // end function normalizeDegrees

  const tokenizeCommandLine = (commandLine: string): string[] => {
    const tokens: string[] = []
    let current = ''
    let quote: '"' | '\'' | null = null

    for (let index = 0; index < commandLine.length; index += 1) {
      const char = commandLine[index]
      if (!char) {
        continue
      } // end if char missing

      if (quote !== null) {
        if (char === quote) {
          quote = null
        } else {
          current += char
        } // end if quote closes or content continues
        continue
      } // end if inside quotes

      if (char === '"' || char === '\'') {
        quote = char
        continue
      } // end if quote begins

      if (/\s/.test(char)) {
        if (current.length > 0) {
          tokens.push(current)
          current = ''
        } // end if token completed by whitespace
        continue
      } // end if whitespace found

      current += char
    } // end for each command character

    if (current.length > 0) {
      tokens.push(current)
    } // end if final token remains

    return tokens
  } // end function tokenizeCommandLine

  const formatConsoleValue = (value: unknown): string => {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value.toString() : 'NaN'
    }
    if (typeof value === 'boolean') {
      return value ? 'true' : 'false'
    }
    if (typeof value === 'string') {
      return value
    }
    if (value === null || value === undefined) {
      return String(value)
    }
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  } // end function formatConsoleValue

  const placePlayer = (nextX: number, nextY: number, nextZ: number = player.z ?? 0): string => {
    const clampedX = Math.max(PLAYER_RADIUS + 0.01, Math.min(MAP_WIDTH - PLAYER_RADIUS - 0.01, nextX))
    const clampedY = Math.max(PLAYER_RADIUS + 0.01, Math.min(MAP_HEIGHT - PLAYER_RADIUS - 0.01, nextY))
    const clampedZ = Math.max(0, nextZ)
    if (!devGhostMode && isPlayerBlocked(collisionWorld, clampedX, clampedY, clampedZ, PLAYER_RADIUS, PLAYER_COLLISION_HEIGHT)) {
      throw new Error('Requested player position intersects world geometry.')
    } // end if requested position is blocked

    player.x = clampedX
    player.y = clampedY
    setPlayerAltitude(clampedZ)
    syncTrackedPlayerPosition()
    return `Player moved to (${player.x.toFixed(2)}, ${player.y.toFixed(2)}, ${(player.z ?? 0).toFixed(2)})`
  } // end function placePlayer

  const setPlayerAngleDegrees = (value: number): number => {
    const nextAngle = normalizeDegrees(value)
    player.angle = (nextAngle * Math.PI) / 180
    return nextAngle
  } // end function setPlayerAngleDegrees

  const setPlayerPitchDegrees = (value: number): number => {
    const maxPitchDegrees = (MAX_LOOK_PITCH * 180) / Math.PI
    const nextPitchDegrees = Math.max(-maxPitchDegrees, Math.min(maxPitchDegrees, value))
    player.pitch = (nextPitchDegrees * Math.PI) / 180
    updateState.currentPitch = player.pitch
    updateState.pitchVelocity = 0
    updateState.targetPitchVelocity = 0
    updateState.pitchHardRecenterTimeRemainingSeconds = 0
    return nextPitchDegrees
  } // end function setPlayerPitchDegrees

  const parseTeleportArguments = (rawCommandLine: string, args: string[]): { x: number; y: number; z: number } => {
    const callMatch = rawCommandLine.match(/^(tp|teleport)\s*\((.*)\)\s*$/i)
    if (callMatch) {
      const argumentSource = callMatch[2] ?? ''
      const values = argumentSource
        .split(',')
        .map((value) => value.trim())
        .filter((value) => value.length > 0)

      if (values.length < 2 || values.length > 3) {
        throw new Error('Usage: tp(x, y, z) or tp <x> <y> [z]')
      } // end if function-style teleport argument count is invalid

      const x = parseFiniteNumber(values[0] ?? '', 'tp x')
      const y = parseFiniteNumber(values[1] ?? '', 'tp y')
      const z = values[2] !== undefined ? parseFiniteNumber(values[2], 'tp z') : (player.z ?? 0)
      return { x, y, z }
    } // end if function-style teleport syntax matched

    if (args.length < 2) {
      throw new Error('Usage: tp(x, y, z) or tp <x> <y> [z]')
    } // end if positional teleport arguments are incomplete

    const x = parseFiniteNumber(args[0] ?? '', 'tp x')
    const y = parseFiniteNumber(args[1] ?? '', 'tp y')
    const z = args[2] !== undefined ? parseFiniteNumber(args[2], 'tp z') : (player.z ?? 0)
    return { x, y, z }
  } // end function parseTeleportArguments

  const toDevPartSlot = (rawSlot: string): DevPartSlot => {
    const normalized = rawSlot.trim().toLowerCase().replace(/[_\-\s]+/g, '')
    const aliasMap: Record<string, DevPartSlot> = {
      core: 'ExoShell',
      exoshell: 'ExoShell',
      thermal: 'ThermalRegulator',
      thermalregulator: 'ThermalRegulator',
      leftarm: 'LeftArm',
      rightarm: 'RightArm',
      leftshoulder: 'ShoulderLeft',
      rightshoulder: 'ShoulderRight',
      shoulderleft: 'ShoulderLeft',
      shoulderright: 'ShoulderRight',
      utility1: 'Utility1',
      utility2: 'Utility2'
    }
    const aliased = aliasMap[normalized]
    if (aliased) {
      return aliased
    } // end if slot alias matched

    const matched = DEV_PART_SLOTS.find((slot) => slot.toLowerCase() === rawSlot.trim().toLowerCase())
    if (!matched) {
      throw new Error(`Unknown slot: ${rawSlot}.`) 
    } // end if unknown slot requested
    return matched
  } // end function toDevPartSlot

  const normalizeDevPartState = (slot: DevPartSlot, source?: Partial<DevPartState> | null): DevPartState => {
    const fallback = createPlaceholderPart(slot)
    const safeSource = source ?? {}
    const readNumber = (value: unknown, fallbackValue: number): number => {
      return Number.isFinite(value) ? Number(value) : fallbackValue
    } // end function readNumber

    return {
      ...fallback,
      ...safeSource,
      partId: typeof safeSource.partId === 'string' && safeSource.partId.length > 0 ? safeSource.partId : fallback.partId,
      partType: typeof safeSource.partType === 'string' && safeSource.partType.length > 0 ? safeSource.partType : fallback.partType,
      name: typeof safeSource.name === 'string' && safeSource.name.length > 0 ? safeSource.name : fallback.name,
      integrity: readNumber(safeSource.integrity, fallback.integrity),
      maxIntegrity: Math.max(1, readNumber(safeSource.maxIntegrity, fallback.maxIntegrity)),
      armorValue: Math.max(
        0,
        safeSource.armorValue === undefined
          ? readNumber(safeSource.integrity, fallback.armorValue)
          : readNumber(safeSource.armorValue, fallback.armorValue)
      ),
      online: typeof safeSource.online === 'boolean' ? safeSource.online : fallback.online,
      weight: readNumber(safeSource.weight, fallback.weight),
      PDEF: readNumber(safeSource.PDEF, fallback.PDEF),
      EDEF: readNumber(safeSource.EDEF, fallback.EDEF),
      energyDrain: readNumber(safeSource.energyDrain, fallback.energyDrain),
      energyCapacity: safeSource.energyCapacity === undefined ? undefined : readNumber(safeSource.energyCapacity, 0),
      idleEnergyRegen: safeSource.idleEnergyRegen === undefined ? undefined : readNumber(safeSource.idleEnergyRegen, 0),
      movingEnergyRegen: safeSource.movingEnergyRegen === undefined ? undefined : readNumber(safeSource.movingEnergyRegen, 0),
      flyingEnergyRegen: safeSource.flyingEnergyRegen === undefined ? undefined : readNumber(safeSource.flyingEnergyRegen, 0),
      regenDelay: safeSource.regenDelay === undefined ? undefined : readNumber(safeSource.regenDelay, 0),
      heatCapacity: safeSource.heatCapacity === undefined ? undefined : readNumber(safeSource.heatCapacity, 0),
      mobilityType: typeof safeSource.mobilityType === 'string' ? safeSource.mobilityType : undefined,
      heatGeneration: safeSource.heatGeneration === undefined ? undefined : readNumber(safeSource.heatGeneration, 0),
      heatDissipation: safeSource.heatDissipation === undefined ? undefined : readNumber(safeSource.heatDissipation, 0),
      emergencyCooling: safeSource.emergencyCooling === undefined ? undefined : readNumber(safeSource.emergencyCooling, 0),
      powerOutput: safeSource.powerOutput === undefined ? undefined : readNumber(safeSource.powerOutput, 0),
      ratedLoad: safeSource.ratedLoad === undefined ? undefined : readNumber(safeSource.ratedLoad, 0),
      liftCapacity: safeSource.liftCapacity === undefined ? undefined : readNumber(safeSource.liftCapacity, 0),
      flightType: typeof safeSource.flightType === 'string' ? safeSource.flightType : undefined,
      rotorCount: safeSource.rotorCount === undefined ? undefined : readNumber(safeSource.rotorCount, 1),
      verticalTakeoffTime: safeSource.verticalTakeoffTime === undefined ? undefined : readNumber(safeSource.verticalTakeoffTime, 0),
      flightStability: safeSource.flightStability === undefined ? undefined : readNumber(safeSource.flightStability, 1),
      speedModifier: safeSource.speedModifier === undefined ? undefined : readNumber(safeSource.speedModifier, 1),
      terrainMultiplier: safeSource.terrainMultiplier === undefined ? undefined : readNumber(safeSource.terrainMultiplier, 1),
      groundAcceleration: safeSource.groundAcceleration === undefined ? undefined : readNumber(safeSource.groundAcceleration, 0),
      groundDeceleration: safeSource.groundDeceleration === undefined ? undefined : readNumber(safeSource.groundDeceleration, 0),
      maxForwardSpeed: safeSource.maxForwardSpeed === undefined ? undefined : readNumber(safeSource.maxForwardSpeed, 0),
      maxReverseSpeed: safeSource.maxReverseSpeed === undefined ? undefined : readNumber(safeSource.maxReverseSpeed, 0),
      maxStrafeSpeed: safeSource.maxStrafeSpeed === undefined ? undefined : readNumber(safeSource.maxStrafeSpeed, 0),
      turnRate: safeSource.turnRate === undefined ? undefined : readNumber(safeSource.turnRate, 0),
      terrainPenaltyMultiplier: safeSource.terrainPenaltyMultiplier === undefined ? undefined : readNumber(safeSource.terrainPenaltyMultiplier, 1),
      energyUse: safeSource.energyUse === undefined ? undefined : readNumber(safeSource.energyUse, 0),
        range: safeSource.range === undefined ? undefined : readNumber(safeSource.range, 0),
        lockOn: safeSource.lockOn === undefined ? undefined : readNumber(safeSource.lockOn, 0),
        accuracy: safeSource.accuracy === undefined ? undefined : readNumber(safeSource.accuracy, 1),
        sensorStrength: safeSource.sensorStrength === undefined ? undefined : readNumber(safeSource.sensorStrength, 1),
      specialEffects: Array.isArray(safeSource.specialEffects) ? [...safeSource.specialEffects] : [],
      passiveBonuses: Array.isArray(safeSource.passiveBonuses) ? [...safeSource.passiveBonuses] : [],
      activeAbilities: Array.isArray(safeSource.activeAbilities) ? [...safeSource.activeAbilities] : []
    }
  } // end function normalizeDevPartState

  // Normalize at load and replacement boundaries. Reads must preserve live part identity.
  for (const slot of DEV_PART_SLOTS) {
    devParts.set(slot, normalizeDevPartState(slot, devParts.get(slot)))
  } // end initial normalization
  const getDevPartState = (slot: DevPartSlot): DevPartState => {
    return devParts.get(slot)!
  } // end function getDevPartState

  const getAllDevParts = (): Array<{ slot: DevPartSlot; part: DevPartState }> => {
    return DEV_PART_SLOTS.map((slot) => ({ slot, part: getDevPartState(slot) }))
  } // end function getAllDevParts

  let cachedStats: DevMechStatsSnapshot | undefined
  let cachedDrain = 0
  const getDevMechStatsSnapshot = (): DevMechStatsSnapshot => {
  const cargoWeight = cargoInventory.getCargoWeight()
  if (cachedStats && cachedStats.cargoWeight === cargoWeight) return cachedStats
  cachedDrain = 0
  const snapshot: DevMechStatsSnapshot = {
    installedPartWeight: 0,
    cargoWeight,
    totalWeight: 0,
    ratedLoad: 0,
    totalPDEF: 0,
    totalEDEF: 0,
    maxHP: 0,
    maxEP: 0,
    maxHeat: 0
  }

  const movementPart = getDevPartState('Movement')
  snapshot.ratedLoad = Math.max(0, movementPart.ratedLoad ?? 0)

  for (const { slot, part } of getAllDevParts()) {
    if (!part.online || !AGGREGATE_PART_SLOTS.has(slot)) {
      continue
    }

    cachedDrain += Math.max(0, part.energyDrain)
    snapshot.installedPartWeight += part.weight
    snapshot.totalPDEF += part.PDEF
    snapshot.totalEDEF += part.EDEF

    if (part.integrity > 0) {
      snapshot.maxHP += Math.max(0, part.armorValue)
    }

    snapshot.maxEP += Math.max(0, part.energyCapacity ?? 0)
    snapshot.maxHeat += Math.max(0, part.heatCapacity ?? 0)
  }

  snapshot.totalWeight = getTotalMechWeight(snapshot.installedPartWeight, snapshot.cargoWeight)
  snapshot.maxEP = Math.max(0, snapshot.maxEP)
  snapshot.maxHeat = Math.max(1, snapshot.maxHeat)

  cachedStats = snapshot
  return snapshot
} // end function getDevMechStatsSnapshot

  const syncAuthoritativeMechStats = (): DevMechStatsSnapshot => {
    const snapshot = getDevMechStatsSnapshot()

    const previousMaxHp = Math.max(0, player.maxHp)
    const previousHp = Math.max(0, player.hp)
    const hpRatio = previousMaxHp > 0 ? (previousHp / previousMaxHp) : 1
    player.maxHp = Math.max(0, snapshot.maxHP)
    player.hp = player.maxHp * hpRatio
    player.hp = Math.max(0, Math.min(player.maxHp, player.hp))
    player.maxEp = snapshot.maxEP
    player.ep = Math.max(0, Math.min(player.maxEp, player.ep))
    devMaxHeat = snapshot.maxHeat
    devCurrentHeat = Math.max(0, Math.min(devMaxHeat, devCurrentHeat))
    return snapshot
  } // end function syncAuthoritativeMechStats

  const restoreEquipment = (saved: EquipmentSave): void => {
    if (!saved.loadout) return
    if (saved.activeRangedSlot && ['RightHand', 'LeftHand', 'ShoulderLeft', 'ShoulderRight'].includes(saved.activeRangedSlot)) {
      activeRangedSlot = saved.activeRangedSlot
    } // end selected mount
    garageStore.restoreLoadout(saved.loadout)
  } // end restoreEquipment

  const savePlayerRuntimeSnapshot = (): boolean => {
    const stats = syncAuthoritativeMechStats()
    const snapshot: PlayerRuntimeSnapshot = {
      encounters: captureEncounters(combatWorld, population),
      loadout: garageStore.getSnapshot().loadout, activeRangedSlot,
      x: player.x,
      y: player.y,
      z: player.z ?? 0,
      hp: Math.max(0, Math.min(player.maxHp, player.hp)),
      ep: Math.max(0, Math.min(player.maxEp, player.ep)),
      heat: Math.max(0, Math.min(stats.maxHeat, devCurrentHeat)),
      savedAtMs: Date.now()
    }

    try {
      window.localStorage.setItem(PLAYER_RUNTIME_SAVE_KEY, JSON.stringify(snapshot))
      nextEventTag('Player runtime state saved')
      return true
    } catch {
      return false
    }
  } // end function savePlayerRuntimeSnapshot

  const loadPlayerRuntimeSnapshot = (): boolean => {
    let rawSnapshot = ''
    try {
      rawSnapshot = window.localStorage.getItem(PLAYER_RUNTIME_SAVE_KEY) ?? ''
    } catch {
      return false
    }

    if (!rawSnapshot) {
      return false
    }

    let snapshot: Partial<PlayerRuntimeSnapshot> | null = null
    try {
      snapshot = JSON.parse(rawSnapshot) as Partial<PlayerRuntimeSnapshot>
    } catch {
      return false
    }

    if (!snapshot || typeof snapshot !== 'object') {
      return false
    }

    restoreEquipment(snapshot)
    syncAuthoritativeMechStats()

    const x = Number(snapshot.x)
    const y = Number(snapshot.y)
    const z = Number(snapshot.z)
    if (Number.isFinite(x) && Number.isFinite(y)) {
      try {
        placePlayer(x, y, Number.isFinite(z) ? z : (player.z ?? 0))
      } catch {
        nextEventTag('Saved location blocked. Using starting position.')
      } // end safe placement
    } // end position

    if (snapshot.encounters) {
      if (restoreEncounters(combatWorld, population, snapshot.encounters)) {
        streamEnemies(combatWorld, player, TERRAIN_SIZE, entityRadius)
        latestCombatRender = getCombatRenderState(combatWorld, true)
      } else {
        nextEventTag('Invalid encounter save. Using initial encounters.')
      } // end restore
    }

    const hp = Number(snapshot.hp)
    if (Number.isFinite(hp)) {
      player.hp = Math.max(0, Math.min(player.maxHp, hp))
    }

    const ep = Number(snapshot.ep)
    if (Number.isFinite(ep)) {
      player.ep = Math.max(0, Math.min(player.maxEp, ep))
    }

    const heat = Number(snapshot.heat)
    if (Number.isFinite(heat)) {
      devCurrentHeat = Math.max(0, Math.min(devMaxHeat, heat))
      updateHeatState()
    }

    nextEventTag('Player runtime state loaded')
    return true
  } // end function loadPlayerRuntimeSnapshot

  const isDevPartOperational = (slot: DevPartSlot): boolean => {
    const part = getDevPartState(slot)
    return part.online && part.integrity > 0
  } // end function isDevPartOperational

  const areDevPartsOperational = (...slots: DevPartSlot[]): boolean => {
    return slots.every((slot) => isDevPartOperational(slot))
  } // end function areDevPartsOperational

  const canUseMovementSubsystem = (): boolean => areDevPartsOperational('Movement')

  const canUseFlightSubsystem = (): boolean => areDevPartsOperational('Utility2', 'FlightSystem')

  const getEffectiveTotalWeight = (): number => {
    return devWeightlessMode ? 0 : getDevTotalWeight()
  } // end function getEffectiveTotalWeight

  const canEngageFlightSubsystem = (): boolean => {
    if (!canUseFlightSubsystem()) {
      return false
    }
    const flightRuntimeProfile = getFlightRuntimeProfile()
    return flightRuntimeProfile.liftCapacity >= getEffectiveTotalWeight()
  } // end function canEngageFlightSubsystem

  interface FlightRuntimeProfile {
    mode: 'jet' | 'rotor'
    rotorCount: number
    speedMultiplier: number
    takeoffDurationSeconds: number
    energyUsePerSecond: number
    heatGenerationPerSecond: number
    stability: number
    liftCapacity: number
  } // end interface FlightRuntimeProfile

  const clampNumber = (value: number, min: number, max: number): number => {
    return Math.max(min, Math.min(max, value))
  } // end function clampNumber

  const getFlightRuntimeProfile = (): FlightRuntimeProfile => {
    const utilityPart = getDevPartState('Utility2')
    const linkedFlightPart = getDevPartState('FlightSystem')
    const totalWeight = getEffectiveTotalWeight()
    const liftCapacity = Math.max(0, utilityPart.liftCapacity ?? linkedFlightPart.liftCapacity ?? 0)
    const flightTypeNormalized = (utilityPart.flightType ?? '').trim().toLowerCase()
    const mode: 'jet' | 'rotor' = flightTypeNormalized === 'rotor' || flightTypeNormalized === 'helicopter' ? 'rotor' : 'jet'
    const rotorCount = mode === 'rotor'
      ? Math.max(1, Math.round(utilityPart.rotorCount ?? 1))
      : 1

    const baseTakeoffSeconds = Math.max(0.8, utilityPart.verticalTakeoffTime ?? 3.4)
    const loadRatio = liftCapacity > 0 ? totalWeight / liftCapacity : 2
    const weightPenalty = clampNumber(0.75 + (loadRatio * 0.7), 0.6, 1.9)
    const takeoffDurationSeconds = clampNumber(baseTakeoffSeconds * weightPenalty, 2.4, 9.5)
    const speedMultiplier = clampNumber(utilityPart.speedModifier ?? 1, 0.7, 1.8)
    const baseEnergyUse = Math.max(0.2, utilityPart.energyUse ?? (mode === 'rotor' ? 1.4 : 2.2))
    const energyUsePerSecond = baseEnergyUse * (mode === 'rotor' ? (1 + ((rotorCount - 1) * 0.35)) : 1)
    const baseHeat = Math.max(0, utilityPart.heatGeneration ?? (mode === 'rotor' ? 2.1 : 4.6))
    const heatGenerationPerSecond = baseHeat * (mode === 'rotor' ? (1 + ((rotorCount - 1) * 0.28)) : 1)
    const baseStability = Math.max(0.6, utilityPart.flightStability ?? 1)
    const rotorStabilityBonus = mode === 'rotor' ? ((rotorCount - 1) * 0.22) : 0

    return {
      mode,
      rotorCount,
      speedMultiplier,
      takeoffDurationSeconds,
      energyUsePerSecond,
      heatGenerationPerSecond,
      stability: baseStability + rotorStabilityBonus,
      liftCapacity
    }
  } // end function getFlightRuntimeProfile

  const canUseRangedSubsystem = (): boolean => {
    if (!hasEquippedActiveRangedWeapon()) {
      return false
    }

    if (activeRangedSlot === 'RightHand') {
      return areDevPartsOperational('RightArm', 'RightHand')
    }
    if (activeRangedSlot === 'LeftHand') {
      return areDevPartsOperational('LeftArm', 'LeftHand')
    }
    if (activeRangedSlot === 'ShoulderLeft') {
      return isDevPartOperational('ShoulderLeft')
    }
    return isDevPartOperational('ShoulderRight')
  }

  const canUseMeleeSubsystem = (): boolean => areDevPartsOperational('LeftArm', 'LeftHand')

  const applySubsystemIntegrityState = (): void => {
    cachedStats = undefined
    for (const { slot, part } of getAllDevParts()) {
      if (part.integrity <= 0) {
        part.online = false
      }
      if (slot === 'Legs') {
        const movementPart = getDevPartState('Movement')
        part.online = movementPart.online && movementPart.integrity > 0
        part.integrity = part.online ? movementPart.integrity : 0
        part.maxIntegrity = movementPart.maxIntegrity
      }
    } // end for each part
    enforceSubsystemControls()
  } // end applySubsystemIntegrityState

  const enforceSubsystemControls = (): void => {
    if (!canUseMovementSubsystem()) {
      input.moveForward = false
      input.moveBack = false
      input.strafeLeft = false
      input.strafeRight = false
      input.turnLeft = false
      input.turnRight = false
      input.boostTogglePending = false
      if (player.isBoosting) {
        player.isBoosting = false
        if (audio.isAudioStarted()) {
          audio.stopBoostAudio()
        }
      }
      if (input.boostTogglePending) {
        announceBlockedAction('boost-movement-offline', 'Cannot boost. Movement subsystem offline.')
      }
    }

    if (!canEngageFlightSubsystem()) {
      const attemptedFlightToggle = input.flightTogglePending
      input.flightTogglePending = false
      if (player.isBoosting) {
        player.isBoosting = false
        if (audio.isAudioStarted()) {
          audio.stopBoostAudio()
        }
      }
      if (attemptedFlightToggle && canUseFlightSubsystem()) {
        announceBlockedAction('flight-overweight', 'Cannot fly. Mech weight exceeds lift capacity.')
      } else if (attemptedFlightToggle) {
        announceBlockedAction('flight-offline', 'Cannot fly. Flight subsystem offline.')
      }
      if (!isDebugFpsModeEnabled && applyFlightEligibilityLoss(player, updateState)) {
        announceBlockedAction('flight-grounded', 'Flight disabled. Returning to ground.')
        if (audio.isAudioStarted()) {
          audio.stopFlightLoop({ quickSpinDown: true })
        }
      }
    }
  } // end enforceSubsystemControls

  const getDevTotalWeight = (): number => {
    return getDevMechStatsSnapshot().totalWeight
  } // end function getDevTotalWeight

  const getDevTotalPdef = (): number => {
    return getDevMechStatsSnapshot().totalPDEF
  } // end function getDevTotalPdef

  const getDevTotalEdef = (): number => {
    return getDevMechStatsSnapshot().totalEDEF
  } // end function getDevTotalEdef

  const nextEventTag = (label: string): string => {
    devEventCounter += 1
    const timestampSeconds = (performance.now() / 1000).toFixed(1)
    devLastEvent = `${timestampSeconds} ${label}`
    devEventLog.unshift(devLastEvent)
    while (devEventLog.length > 120) {
      devEventLog.pop()
    } // end while trimming event history
    return devLastEvent
  } // end function nextEventTag

  const clearDiagnosticsLog = (): void => {
    devDiagnosticsLog.length = 0
    devDiagnosticsLastEntryMs.clear()
  } // end function clearDiagnosticsLog

  const getDiagnosticsStatusLines = (): string[] => {
    return [
      `diagnostics.mode = ${devDiagnosticsEnabled ? 'on' : 'off'}`,
      `diagnostics.effects = ${devDiagnosticsPartEffectsEnabled ? 'on' : 'off'}`,
      `diagnostics.lines = ${devDiagnosticsLog.length}`
    ]
  } // end function getDiagnosticsStatusLines

  const formatDevPart = (slot: DevPartSlot): string => {
    const part = getDevPartState(slot)

    return `${slot}: ${part.name} (${part.partId}) integrity:${part.integrity.toFixed(1)}/${part.maxIntegrity.toFixed(1)} ${part.online ? 'ONLINE' : 'OFFLINE'}`
  } // end function formatDevPart

  const getPlayerMovementStateLabel = (): string => {
    if (player.isBoosting) {
      return 'boosting'
    } // end if player is boosting
    if (player.isFlying) {
      return player.flightState ?? 'airborne'
    } // end if player is flying
    return 'grounded'
  } // end function getPlayerMovementStateLabel

  const setRuntimeDebugOverlayVisible = (visible: boolean): void => {
    if (!(runtimeDebugOverlayElement instanceof HTMLElement)) {
      return
    } // end if runtime debug overlay is unavailable

    runtimeDebugOverlayElement.style.display = visible ? 'block' : 'none'
    runtimeDebugOverlayElement.setAttribute('aria-hidden', visible ? 'false' : 'true')
    isRuntimeDebugOverlayVisible = visible
    nextDebugRefresh = 0
  } // end function setRuntimeDebugOverlayVisible

  const updateHeatState = (): HeatState => {
    const nextState = resolveHeatState(devCurrentHeat, devMaxHeat, devHeatState)
    if (nextState !== devHeatState) {
      devHeatState = nextState
      nextEventTag(`Heat state changed: ${nextState}`)
    }
    return devHeatState
  } // end function updateHeatState

  const isOverheatShutdownActive = (): boolean => {
    return resolveHeatState(devCurrentHeat, devMaxHeat, devHeatState) === 'OVERHEAT'
  } // end function isOverheatShutdownActive

  const applyOverheatShutdown = (): void => {
    if (!isOverheatShutdownActive()) {
      return
    }

    input.flightTogglePending = false
    input.boostTogglePending = false

    if (player.isBoosting) {
      player.isBoosting = false
      if (audio.isAudioStarted()) {
        audio.stopBoostAudio()
      }
    }

    if (player.isFlying && player.flightState !== 'descending' && player.flightState !== 'grounded') {
      player.flightState = 'descending'
      announceBlockedAction('flight-overheat', 'Overheat. Flight disabled until heat recovers.')
      if (audio.isAudioStarted()) {
        audio.stopFlightLoop({ quickSpinDown: true })
      }
    }
  } // end function applyOverheatShutdown

  const getHeatStateLabel = (): string => {
    return updateHeatState()
  } // end function getHeatStateLabel

  const getEnergyStateLabel = (): string => {
    const ratio = player.ep / Math.max(1, player.maxEp)
    if (ratio <= 0) {
      return 'starved'
    }
    if (ratio <= 0.2) {
      return 'critical'
    }
    if (ratio <= 0.5) {
      return 'low'
    }
    return 'stable'
  } // end function getEnergyStateLabel

  const isEnergyStarved = (): boolean => {
    return player.ep <= 0
  } // end function isEnergyStarved

  const isEnergyWeapon = (weapon: PlayerWeaponDefinition): boolean => {
    return Math.max(0, weapon.energyCostPerShot ?? 0) > 0
  } // end function isEnergyWeapon

  const updateEnergyStarvationState = (): boolean => {
    const starved = isEnergyStarved()
    if (starved !== devEnergyStarved) {
      devEnergyStarved = starved
      nextEventTag(starved ? 'energy_starved' : 'energy_restored')
    }
    return starved
  } // end function updateEnergyStarvationState

  const applyEnergyStarvationShutdown = (): void => {
    if (!updateEnergyStarvationState()) {
      return
    }

    input.flightTogglePending = false
    input.boostTogglePending = false

    if (player.isBoosting) {
      player.isBoosting = false
      if (audio.isAudioStarted()) {
        audio.stopBoostAudio()
      }
    }

    if (player.isFlying && player.flightState !== 'descending' && player.flightState !== 'grounded') {
      player.flightState = 'descending'
      announceBlockedAction('flight-energy-starved', 'Energy starved. Flight disabled.')
      if (audio.isAudioStarted()) {
        audio.stopFlightLoop({ quickSpinDown: true })
      }
    }
  } // end function applyEnergyStarvationShutdown

  const inferMobilityTypeFromSource = (sourceRaw: string): MobilityType => {
    const source = sourceRaw.toLowerCase()
    if (source.includes('wheel')) {
      return 'Wheels'
    }
    if (source.includes('tread')) {
      return 'Treads'
    }
    if (source.includes('hover')) {
      return 'Hover'
    }
    if (source.includes('walker') || source.includes('leg')) {
      return 'Walker'
    }
    if (source.includes('flight')) {
      return 'Flight'
    }
    return 'Placeholder'
  } // end function inferMobilityTypeFromSource

  const inferMobilityType = (): string => {
    const movementPart = getDevPartState('Movement')
    if (movementPart?.mobilityType) {
      return movementPart.mobilityType
    }
    const source = `${movementPart?.partId ?? ''} ${movementPart?.name ?? ''}`
    return inferMobilityTypeFromSource(source)
  } // end function inferMobilityType

  const toMobilityType = (rawMobilityType?: string): MobilityType => {
    const normalized = (rawMobilityType ?? '').trim().toLowerCase()
    if (normalized === 'wheels' || normalized === 'wheel') {
      return 'Wheels'
    }
    if (normalized === 'treads' || normalized === 'tread') {
      return 'Treads'
    }
    if (normalized === 'hover') {
      return 'Hover'
    }
    if (normalized === 'walker' || normalized === 'walkers') {
      return 'Walker'
    }
    if (normalized === 'flight' || normalized === 'flying') {
      return 'Flight'
    }
    return 'Placeholder'
  } // end function toMobilityType

const getCurrentMovementArchetypeProfile = (): MovementArchetypeProfile => {
  const movementPart = getDevPartState('Movement')

  const mobilityType = toMobilityType(
    movementPart?.mobilityType ?? inferMobilityType()
  )

  const defaults = MOVEMENT_ARCHETYPE_PROFILES[mobilityType]

  const baseTurnRate = Math.max(
    0.1,
    movementPart?.turnRate ?? defaults.turnRate
  )

  const effectiveTurnRate = Math.max(
    0.1,
    applyPartEffectsWithDiagnostics(
      baseTurnRate,
      'turnRate',
      getPartEffectRuntimeContext(),
      'movement.turnRate'
    )
  )

  return {
    mobilityType,

    // NOTE: ratedLoad intentionally NOT here anymore

    groundAcceleration: Math.max(
      0.1,
      movementPart?.groundAcceleration ?? defaults.groundAcceleration
    ),

    groundDeceleration: Math.max(
      0.1,
      movementPart?.groundDeceleration ?? defaults.groundDeceleration
    ),

    maxForwardSpeed: Math.max(
      0.1,
      movementPart?.maxForwardSpeed ?? defaults.maxForwardSpeed
    ),

    maxReverseSpeed: Math.max(
      0.1,
      movementPart?.maxReverseSpeed ?? defaults.maxReverseSpeed
    ),

    maxStrafeSpeed: Math.max(
      0,
      movementPart?.maxStrafeSpeed ?? defaults.maxStrafeSpeed
    ),

    turnRate: effectiveTurnRate,

    terrainPenaltyMultiplier: Math.max(
      0.1,
      movementPart?.terrainPenaltyMultiplier ?? defaults.terrainPenaltyMultiplier
    ),

    energyUse: Math.max(
      0,
      movementPart?.energyUse ?? defaults.energyUse
    )
  }
}  
const applyMovementArchetypeToPart = (
  part: DevPartState,
  mobilityTypeRaw: string
): void => {
  const explicitMobilityType = toMobilityType(mobilityTypeRaw)

  const mobilityType =
    explicitMobilityType === 'Placeholder'
      ? inferMobilityTypeFromSource(mobilityTypeRaw)
      : explicitMobilityType

  const profile = MOVEMENT_ARCHETYPE_PROFILES[mobilityType]

  part.mobilityType = mobilityType

  part.groundAcceleration = profile.groundAcceleration
  part.groundDeceleration = profile.groundDeceleration
  part.maxForwardSpeed = profile.maxForwardSpeed
  part.maxReverseSpeed = profile.maxReverseSpeed
  part.maxStrafeSpeed = profile.maxStrafeSpeed
  part.turnRate = profile.turnRate
  part.terrainPenaltyMultiplier = profile.terrainPenaltyMultiplier
  part.energyUse = profile.energyUse
} // end function applyMovementArchetypeToPart  
  const GARAGE_CATEGORY_TO_DEV_SLOT: Partial<Record<PartCategory, DevPartSlot>> = {
    Head: 'Head',
    Computer: 'Computer',
    Core: 'ExoShell',
    Generator: 'Generator',
    ThermalRegulator: 'ThermalRegulator',
    LeftArm: 'LeftArm',
    RightArm: 'RightArm',
    Utility1: 'Utility1',
    Utility2: 'Utility2',
    GroundMobility: 'Movement'
  }

  const getManagedGarageCategories = (): Array<keyof MechLoadout & PartCategory> => {
    return ['Head', 'Computer', 'Core', 'Generator', 'ThermalRegulator', 'LeftArm', 'RightArm', 'Utility1', 'Utility2', 'GroundMobility'] as (keyof MechLoadout & PartCategory)[]
  } // end function getManagedGarageCategories

  const getManagedGarageWeight = (snapshot: GarageSnapshot): number => {
    return getManagedGarageCategories().reduce((total, category) => {
      const instanceId = snapshot.loadout[category]
      if (!instanceId) {
        return total
      }
      try {
        return total + getFinalPartStats(instanceId).weight
      } catch {
        return total
      }
    }, 0) + (['LeftHand', 'RightHand', 'ShoulderLeft', 'ShoulderRight'] as const).reduce((total, slot) => {
      const instance = garageStore.getEquippedInWeaponSlot(slot)
      if (!instance) return total
      try {
        return total + getFinalPartStats(instance.instanceId).weight
      } catch {
        return total
      }
    }, 0)
  } // end function getManagedGarageWeight

  const syncGarageLoadoutToDevParts = (): void => {
    cachedStats = undefined
    const snapshot = garageStore.getSnapshot()
    const collectedEffectModifiers: PartEffectModifier[] = []
    const collectDefinitionEffects = (definition: PartDefinition | null): void => {
      if (!definition?.effectModifiers || definition.effectModifiers.length <= 0) {
        return
      }
      collectedEffectModifiers.push(...definition.effectModifiers.map((entry) => ({ ...entry })))
    }

    for (const category of getManagedGarageCategories()) {
      const slot = GARAGE_CATEGORY_TO_DEV_SLOT[category]
      if (!slot) continue
      const instanceId = snapshot.loadout[category]
      if (!instanceId) {
        devParts.set(slot, normalizeDevPartState(slot, {
          ...createPlaceholderPart(slot),
          partType: category === 'Core' ? 'Core/ExoShell' : category,
          name: `${category} Empty`,
          online: false,
          integrity: 0,
          maxIntegrity: 100
        }))
        continue
      }

      const instance = garageStore.getInstance(instanceId)
      const definition = instance ? garageStore.getDefinition(instance.definitionId) : null
      if (!instance || !definition) {
        continue
      }

      collectDefinitionEffects(definition)
      const resolved = getFinalPartStats(instanceId)
      
  
      
      
      resolved.installedChipStates.forEach((chipState) => {
        if (!chipState.active || !chipState.supportedByCompute) {
          return
        }
        collectDefinitionEffects(garageStore.getDefinition(chipState.chipDefinitionId))
      })
      const partType = category === 'Core'
        ? 'Core/ExoShell'
        : category
          .replace('LeftArm', 'Left Arm')
          .replace('RightArm', 'Right Arm')
          .replace('Utility1', 'Utility 1')
          .replace('Utility2', 'Utility 2')
          .replace('GroundMobility', 'Ground Mobility')

      const syncedPart = normalizeDevPartState(slot, {
        ...createPlaceholderPart(slot),
        partId: definition.id,
        partType,
        name: definition.name,
        integrity: resolved.currentIntegrity,
        maxIntegrity: definition.integrity,
          ratedLoad: resolved.ratedLoad ?? 0,   // ✅ ADD THIS,
        armorValue: resolved.armorValue,
        online: resolved.currentIntegrity > 0,
        weight: resolved.weight,
        PDEF: resolved.PDEF,
        EDEF: resolved.EDEF,
        energyDrain: resolved.energyDrain,
        energyCapacity: resolved.energyCapacity,
        heatGeneration: resolved.heatGeneration,
        heatDissipation: resolved.heatDissipation,
        heatCapacity: resolved.heatCapacity,
        emergencyCooling: resolved.emergencyCooling,
        powerOutput: resolved.powerOutput,
        liftCapacity: resolved.liftCapacity,
        flightType: resolved.flightType,
        rotorCount: resolved.rotorCount,
        verticalTakeoffTime: resolved.verticalTakeoffTime,
        flightStability: resolved.flightStability,
        speedModifier: resolved.speedModifier,
        energyUse: resolved.energyUse,
        range: resolved.range,
        lockOn: resolved.lockOn,
        accuracy: resolved.accuracy,
        sensorStrength: resolved.sensorStrength,
        passiveBonuses: [
          ...(definition.passiveBonuses ?? []),
          ...resolved.modifierSummary.map((entry) => `Modified: ${entry}`)
        ],
        activeAbilities: [...(definition.activeAbilities ?? [])],
        specialEffects: [...(definition.specialEffects ?? []), ...resolved.installedChips.map((chip) => `Chip: ${chip}`)]
      })

      if (slot === 'Movement') {
        applyMovementArchetypeToPart(syncedPart, `${definition.id} ${definition.name}`)
      }

      devParts.set(slot, syncedPart)
    }

    const utility2 = garageStore.getEquippedInstance('Utility2')
    const utility2Resolved = utility2 ? getFinalPartStats(utility2.instanceId) : null
    devParts.set('FlightSystem', normalizeDevPartState('FlightSystem', {
      ...getDevPartState('FlightSystem'),
      partId: utility2Resolved?.id ?? 'basic.flight',
      name: utility2Resolved ? `${utility2Resolved.name} Link` : 'Flight Link',
      online: !!utility2Resolved && utility2Resolved.currentIntegrity > 0,
      liftCapacity: utility2Resolved?.liftCapacity ?? 0

    }))

    // Sync weapon slots
    const weaponSyncSlots: Array<{ slot: WeaponMountSlot; devSlot: DevPartSlot }> = [
      { slot: 'LeftHand', devSlot: 'LeftHand' },
      { slot: 'RightHand', devSlot: 'RightHand' },
      { slot: 'ShoulderLeft', devSlot: 'ShoulderLeft' },
      { slot: 'ShoulderRight', devSlot: 'ShoulderRight' }
    ]
    for (const { slot, devSlot } of weaponSyncSlots) {
      const weaponInstance = garageStore.getEquippedInWeaponSlot(slot)
      const weaponDefinition = weaponInstance ? garageStore.getDefinition(weaponInstance.definitionId) : null
      if (!weaponInstance || !weaponDefinition) {
        devParts.set(devSlot, normalizeDevPartState(devSlot, {
          ...createPlaceholderPart(devSlot),
          name: `${slot} Empty`,
          online: false,
          integrity: 0,
          maxIntegrity: 100
        }))
        continue
      }
      collectDefinitionEffects(weaponDefinition)
      const resolvedWeapon = getFinalPartStats(weaponInstance.instanceId)
      resolvedWeapon.installedChipStates.forEach((chipState) => {
        if (!chipState.active || !chipState.supportedByCompute) {
          return
        }
        collectDefinitionEffects(garageStore.getDefinition(chipState.chipDefinitionId))
      })
      devParts.set(devSlot, normalizeDevPartState(devSlot, {
        ...createPlaceholderPart(devSlot),
        partId: weaponDefinition.id,
        partType: 'Hand Weapon',
        name: weaponDefinition.name,
        integrity: resolvedWeapon.currentIntegrity,
        maxIntegrity: weaponDefinition.integrity,
        armorValue: resolvedWeapon.armorValue,
        online: resolvedWeapon.currentIntegrity > 0,
        weight: resolvedWeapon.weight,
        PDEF: resolvedWeapon.PDEF,
        EDEF: resolvedWeapon.EDEF,
        energyDrain: resolvedWeapon.energyDrain,
        accuracy: resolvedWeapon.accuracy,
        passiveBonuses: [...(weaponDefinition.passiveBonuses ?? [])],
        activeAbilities: [...(weaponDefinition.activeAbilities ?? [])]
      }))
    }

    activeLoadoutEffectModifiers = collectedEffectModifiers

    syncActiveCombatLoadout()
  } // end function syncGarageLoadoutToDevParts

  const getGarageEquipValidation = (category: PartCategory, instanceId: string, preview: GarageSnapshot) => {
    const warnings: string[] = []
    const instance = garageStore.getInstance(instanceId)
    const definition = instance ? garageStore.getDefinition(instance.definitionId) : null
    if (!instance || !definition) {
      return { valid: false, warnings: ['Selected part no longer exists.'] }
    }
    if (definition.category !== category) {
      return { valid: false, warnings: [`${definition.name} is incompatible with ${category}.`] }
    }

    const currentManagedWeight = getManagedGarageWeight(garageStore.getSnapshot())
    const predictedManagedWeight = getManagedGarageWeight(preview)
    const unmanagedWeight = Math.max(0, getDevTotalWeight() - currentManagedWeight)
    const predictedWeight = unmanagedWeight + predictedManagedWeight
    const predictedMobilityType = (() => {
      const predictedGroundMobilityInstanceId = preview.loadout.GroundMobility
      if (!predictedGroundMobilityInstanceId) {
        return getCurrentMovementArchetypeProfile().mobilityType
      }

      const predictedGroundMobilityInstance = garageStore.getInstance(predictedGroundMobilityInstanceId)
      const predictedGroundMobilityDefinition = predictedGroundMobilityInstance
        ? garageStore.getDefinition(predictedGroundMobilityInstance.definitionId)
        : null

      const source = `${predictedGroundMobilityDefinition?.id ?? ''} ${predictedGroundMobilityDefinition?.name ?? ''}`
      const inferred = inferMobilityTypeFromSource(source)
      return inferred === 'Placeholder' ? getCurrentMovementArchetypeProfile().mobilityType : inferred
    })()

    const stats = syncAuthoritativeMechStats()
const groundRatedLoad = getDevPartState('Movement')?.ratedLoad ?? 0
if (predictedWeight > groundRatedLoad ) {
  warnings.push(
    `Ground carry limit exceeded: ${predictedWeight.toFixed(1)} / ${groundRatedLoad .toFixed(1)} kg.`
  )
}
    const predictedUtilityInstanceId = preview.loadout.Utility2
    let predictedFlightLiftCapacity = 0
    if (predictedUtilityInstanceId) {
      try {
        predictedFlightLiftCapacity = getFinalPartStats(predictedUtilityInstanceId).liftCapacity ?? 0
      } catch {
        predictedFlightLiftCapacity = 0
      }
    }
    if (predictedFlightLiftCapacity > 0 && predictedWeight > predictedFlightLiftCapacity) {
      warnings.push(`Flight carry limit exceeded: ${predictedWeight.toFixed(1)} / ${predictedFlightLiftCapacity.toFixed(1)} kg.`)
    }

    const missingCriticalSlots = getManagedGarageCategories().filter((slot) => !preview.loadout[slot])
    if (missingCriticalSlots.length > 0) {
      warnings.push(`Missing required slots: ${missingCriticalSlots.join(', ')}.`)
    }

    if (definition.deprecated) {
      warnings.push('This part definition is deprecated in the catalog.')
    }

    return { valid: true, warnings }
  } // end function getGarageEquipValidation

  if (
    pauseDebugLoadoutPanelElement instanceof HTMLElement
    && pauseLoadoutSlotListElement instanceof HTMLElement
    && pauseLoadoutTitleElement instanceof HTMLElement
    && pauseLoadoutContentElement instanceof HTMLElement
    && pauseLoadoutSummaryElement instanceof HTMLElement
  ) {
    garageView = createGarageView({
      store: garageStore,
      elements: {
        root: pauseDebugLoadoutPanelElement,
        slotList: pauseLoadoutSlotListElement,
        title: pauseLoadoutTitleElement,
        content: pauseLoadoutContentElement,
        summary: pauseLoadoutSummaryElement
      },
      getEquipValidation: getGarageEquipValidation,
      uiAudio,
      onLoadoutChanged: updatePauseDebugTabs
    }) // end garage view
  } // end optional garage controls

  // Listen even when the garage UI is absent. A single store notification covers
  // equipment, chip activation, inventory and catalog changes.
  garageStore.subscribe(() => {
    syncGarageLoadoutToDevParts()
    applySubsystemIntegrityState()
    syncAuthoritativeMechStats()
    garageView?.render()
  }) // end garage subscription
  syncGarageLoadoutToDevParts()
  applySubsystemIntegrityState()

  const countLockChips = (part: DevPartState): number => {
    let count = 0
    for (const effect of part.specialEffects) {
      if (effect.toLowerCase().startsWith('chip:')) count++
    } // end effect scan
    return count
  } // end countLockChips

  const getLockMaxProgressForLevel = (level: LockLevel): number => {
    if (level === 'Bronze') {
      return 24
    }
    if (level === 'Silver') {
      return 59
    }
    if (level === 'Gold') {
      return 84
    }
    return 100
  } // end function getLockMaxProgressForLevel

  const getLockLevelFromProgress = (lockProgress: number): LockLevel => {
    if (lockProgress >= 85) {
      return 'Platinum'
    }
    if (lockProgress >= 60) {
      return 'Gold'
    }
    if (lockProgress >= 25) {
      return 'Silver'
    }
    return 'Bronze'
  } // end function getLockLevelFromProgress

  const getInitialSelectedSubsystem = (entity: TargetLayoutEntity): string | null => {
    const layout = getTargetLayout(entity)
    if (layout === null) {
      return null
    } // end if layout is unavailable

    const exposedNodes = getExposedSubsystems(entity)
    if (exposedNodes.length <= 0) {
      return null
    } // end if no exposed subsystem node exists

    if (exposedNodes.some((node) => node.nodeId === layout.defaultNode)) {
      return layout.defaultNode
    } // end if default node is exposed

    const fallbackNode = getFallbackSubsystem(entity)
    if (fallbackNode !== null && exposedNodes.some((node) => node.nodeId === fallbackNode.nodeId)) {
      return fallbackNode.nodeId
    } // end if fallback node is exposed

    return exposedNodes[0]?.nodeId ?? null
  } // end function getInitialSelectedSubsystem

  const resolveValidSelectedSubsystem = (entity: TargetLayoutEntity, selectedSubsystem: string | null): string | null => {
    const exposedNodes = getExposedSubsystems(entity)
    if (exposedNodes.length <= 0) {
      return null
    } // end if no exposed subsystem node exists

    if (selectedSubsystem !== null && exposedNodes.some((node) => node.nodeId === selectedSubsystem)) {
      return selectedSubsystem
    } // end if selected subsystem remains exposed

    const fallbackNode = getFallbackSubsystem(entity)
    if (fallbackNode !== null && exposedNodes.some((node) => node.nodeId === fallbackNode.nodeId)) {
      return fallbackNode.nodeId
    } // end if fallback node is exposed

    return exposedNodes[0]?.nodeId ?? null
  } // end function resolveValidSelectedSubsystem

  const getBaseTargetName = (target: TargetableEnemyRender | null): string => {
    if (!target) {
      return 'None'
    }

    if (target.enemyType === 'enemy') {
      return 'Enemy'
    }

    try {
      return getEnemyDefinition(target.enemyType as EnemyId).name
    } catch {
      return target.enemyType
    }
  } // end function getBaseTargetName

  const getSpokenTargetName = (target: TargetableEnemyRender): string => {
    const baseName = getBaseTargetName(target)
    const activeCount = activeTargetTypeCounts.get(target.enemyType) ?? 0
    if (activeCount <= 1 || !target.callsign) {
      return baseName
    }
    return `${baseName} ${target.callsign}`
  } // end function getSpokenTargetName

  const speakTargetIdentity = (targetId: number): void => {
    if (!('speechSynthesis' in window)) {
      return
    } // end if speech synthesis is unavailable

    const target = activeAnnouncementTargets.get(targetId)
    if (!target || !target.alive) {
      return
    } // end if target disappeared before speech

    const utterance = new SpeechSynthesisUtterance(getSpokenTargetName(target))
    utterance.rate = 1.05
    utterance.pitch = 1
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
  } // end function speakTargetIdentity

  const evaluateTargetAnnouncement = (targetId: number): void => {
    const target = activeAnnouncementTargets.get(targetId)
    if (!target || !target.alive) {
      return
    } // end if target no longer exists

    if (targetId !== currentTargetId) {
      return
    } // end if target is no longer current

    const now = performance.now()
    const lastTime = targetAnnouncementCooldowns.get(targetId) ?? 0
    const cooldownExpired = (now - lastTime) >= TARGET_ANNOUNCEMENT_COOLDOWN_MS

    if (targetId === lastAnnouncedTargetId && !cooldownExpired) {
      return
    } // end if same target announcement is still cooling down

    speakTargetIdentity(targetId)
    lastAnnouncedTargetId = targetId
    targetAnnouncementCooldowns.set(targetId, now)
  } // end function evaluateTargetAnnouncement

  const getLockTargetDisplayName = (target: TargetableEnemyRender | null): string => {
    if (!target) {
      return 'None'
    }
    return getSpokenTargetName(target)
  } // end function getLockTargetDisplayName

  const getTargetElevationOffset = (target: TargetableEnemyRender | null): number => {
    if (target === null) {
      return 0
    }

    const dx = target.x - player.x
    const dy = target.y - player.y
    const horizontalDistance = Math.max(0.0001, Math.hypot(dx, dy))
    const playerEyeZ = (player.z ?? 0) + PLAYER_HEIGHT
    const targetCenterZ = target.height + PLAYER_HEIGHT
    return Math.atan2(playerEyeZ - targetCenterZ, horizontalDistance)
  } // end function getTargetElevationOffset

  const getMovementDebugSnapshot = (): MovementDebugSnapshot => {
    const stats = getDevMechStatsSnapshot()
    const movementProfile = getCurrentMovementArchetypeProfile()
      const groundRatedLoad = getDevPartState('Movement')?.ratedLoad ?? 0
    const ratedLoad = Math.max(1, groundRatedLoad )
    const overencumbrance = getOverencumbranceState(stats.totalWeight, ratedLoad, devOverencumbranceThresholds)
    const effectiveTotalWeight = devWeightlessMode ? 0 : stats.totalWeight
    const movementWeightFactor = calculateWeightFactor(effectiveTotalWeight, ratedLoad).weightFactor
    const flightRuntimeProfile = getFlightRuntimeProfile()
    const flightHorizontalLimit = PLAYER_FLIGHT_SPEED * flightRuntimeProfile.speedMultiplier
    const groundForwardLimit = movementProfile.maxForwardSpeed
    const groundReverseLimit = movementProfile.maxReverseSpeed * movementWeightFactor
    const groundStrafeLimit = movementProfile.maxStrafeSpeed * movementWeightFactor
    const activeHorizontalLimit = player.flightState === 'grounded'
      ? groundForwardLimit
      : ((player.isBoosting ?? false) ? PLAYER_BOOST_SPEED : flightHorizontalLimit)

    return {
      movementArchetype: movementProfile.mobilityType,
      totalWeight: stats.totalWeight,
      ratedLoad,
      loadRatio: overencumbrance.loadRatio,
      overencumbranceState: overencumbrance.state,
      flightSpeedMultiplier: flightRuntimeProfile.speedMultiplier,
      effectiveSpeedLimits: {
        activeHorizontal: activeHorizontalLimit,
        groundForward: groundForwardLimit,
        groundReverse: groundReverseLimit,
        groundStrafe: groundStrafeLimit,
        flightHorizontal: flightHorizontalLimit
      }
    }
  } // end function getMovementDebugSnapshot

  const getRuntimeDebugOverlayLines = (): string[] => {
    const headingDegrees = normalizeDegrees((player.angle * 180) / Math.PI)
    const stats = syncAuthoritativeMechStats()
const groundRatedLoad = getDevPartState('Movement')?.ratedLoad ?? 0
    const movementProfile = getCurrentMovementArchetypeProfile()
    const {
      ratedLoad,
      loadRatio,
      weightFactor
    } = calculateWeightFactor(stats.totalWeight, groundRatedLoad )
    const overencumbrance = getOverencumbranceTelemetry(stats.totalWeight, groundRatedLoad )
    const currentEnergyRegenPerSecond = getCurrentEnergyRegenPerSecond(stats.totalWeight, groundRatedLoad )
    const staggerResistance = calculateWeightResistance(stats.totalWeight)
    const flightRuntimeProfile = getFlightRuntimeProfile()
    const movementSpeedLimit = player.isFlying
      ? PLAYER_FLIGHT_SPEED * flightRuntimeProfile.speedMultiplier
      : movementProfile.maxForwardSpeed
    const turnSpeedDegrees = (movementProfile.turnRate * 180) / Math.PI
    const activeTimers = Array.from(devTimers.entries()).filter((entry) => Math.abs(entry[1]) > 0.0001).length
    const audioVoicesEstimate = Math.max(2, devEnemyCount + devProjectileCount + (player.isFlying ? 1 : 0) + (audio.isServoPlaying() ? 1 : 0))
    const loopState = player.isFlying
      ? (player.isBoosting ? 'flight+boost' : 'flight')
      : (audio.isServoPlaying() ? 'servo' : 'idle')
    const collisionDiagnostics = getWorldCollisionDiagnostics(collisionWorld)
    const streamingDiagnostics = worldStreaming.getDiagnostics()
    const schedulerDiagnostics = updateScheduler.getDiagnostics()
    const audioDiagnostics = audio.getAudioDiagnostics()
    const rendererDiagnostics = threeRenderer.getDiagnostics()
    const tracerPoolUsagePercent = rendererDiagnostics.tracerPoolCapacity > 0
      ? (rendererDiagnostics.activeTracers / rendererDiagnostics.tracerPoolCapacity) * 100
      : 0
    const impactPoolUsagePercent = rendererDiagnostics.impactPoolCapacity > 0
      ? (rendererDiagnostics.activeImpactEffects / rendererDiagnostics.impactPoolCapacity) * 100
      : 0

    // Compute distance to current target if available
    let targetDistance = null
    if (devTargetLockedId !== null && typeof devTargetLockedId === 'number') {
      const renderState = getCombatRenderState(combatWorld)
      const target = [...renderState.enemies, ...renderState.tanks].find((entry) => entry.id === devTargetLockedId)
      if (target) {
        const dx = (target.x - player.x)
        const dy = (target.y - player.y)
        const dz = (target.height - (player.z ?? 0))
        targetDistance = Math.sqrt(dx*dx + dy*dy + dz*dz)
      }
    }
    const centeredPlayerPosition = mapToCenteredCoordinates(player.x, player.y)

    const lines: string[] = [
      'PLAYER',
      `Position: (${centeredPlayerPosition.x.toFixed(2)}, ${centeredPlayerPosition.y.toFixed(2)}, ${(player.z ?? 0).toFixed(2)})`,
      `Map Position (internal): (${player.x.toFixed(2)}, ${player.y.toFixed(2)}, ${(player.z ?? 0).toFixed(2)})`,
      `Velocity: (${devVelocityX.toFixed(2)}, ${devVelocityY.toFixed(2)}, ${devVelocityZ.toFixed(2)})`,
      `Heading: ${headingDegrees.toFixed(1)} deg`,
      `Pitch: ${((updateState.currentPitch * 180) / Math.PI).toFixed(1)} deg`,
      `Pitch Velocity: ${((updateState.pitchVelocity * 180) / Math.PI).toFixed(1)} deg/s`,
      `Pitch Spring Strength: ${updateState.pitchSpringStrength.toFixed(3)}`,
      `Target Elevation Offset: ${((updateState.targetElevationOffset * 180) / Math.PI).toFixed(1)} deg`,
      `Pitch Spring Suppressed: ${updateState.pitchSpringSuppressed ? 'true' : 'false'}`,
      `Grounded: ${player.flightState === 'grounded' ? 'true' : 'false'}`,
      `Flying: ${player.isFlying ? 'true' : 'false'}`,
      `Boosting: ${player.isBoosting ? 'true' : 'false'}`,
      `Target Locked: ${devTargetLockedId === null ? 'false' : `true (id ${devTargetLockedId})`}`,
      `Target Name: ${devTargetLockedName}`,
      `Target Progress: ${targetLockState.lockProgress.toFixed(1)}%`,
      `Target Progress Value: ${targetLockState.lockProgress.toFixed(2)} / ${devTargetLockMaxProgress.toFixed(2)}`,
      `Target Score: ${targetLockState.targetScore.toFixed(3)}`,
      targetDistance !== null ? `Target Distance: ${targetDistance.toFixed(2)} m` : 'Target Distance: N/A',
      '',
      'CORE STATS',
      `Current Heat / Max Heat: ${devCurrentHeat.toFixed(1)} / ${stats.maxHeat.toFixed(1)}`,
      `Current Energy / Max Energy: ${player.ep.toFixed(1)} / ${stats.maxEP.toFixed(1)}`,
      `Energy Regen: ${currentEnergyRegenPerSecond.toFixed(2)} /s`,
      `Total Weight: ${stats.totalWeight.toFixed(1)}`,
      `Rated Load: ${ratedLoad.toFixed(1)}`,
      `Load Ratio: ${loadRatio.toFixed(3)}`,
      `Load State: ${overencumbrance.state}`,
      `Weight Factor: ${weightFactor.toFixed(3)}`,
      `Heat State: ${getHeatStateLabel()}`,
      `Energy State: ${getEnergyStateLabel()}`,
      `Movement State: ${getPlayerMovementStateLabel()}`,
      '',
      'MOVEMENT',
      `Mobility Type: ${movementProfile.mobilityType}`,
      `Forward Speed: ${movementSpeedLimit.toFixed(2)}`,
      `Reverse Speed: ${movementProfile.maxReverseSpeed.toFixed(2)}`,
      `Strafe Speed: ${movementProfile.maxStrafeSpeed.toFixed(2)}`,
      `Turn Speed: ${turnSpeedDegrees.toFixed(2)} deg/s`,
      `Acceleration: ${devApproxAcceleration.toFixed(2)} m/s^2 (sampled)`,
      `Flight Thrust: ${(PLAYER_FLIGHT_SPEED * flightRuntimeProfile.speedMultiplier).toFixed(2)} (dynamic)`,
      `Lift Capacity: ${getSharedFlightHeight().toFixed(2)} (placeholder)`,
      `Terrain Multiplier: ${movementProfile.terrainPenaltyMultiplier.toFixed(3)}`,
      '',
      'DEFENSE',
      `Total PDEF: ${stats.totalPDEF.toFixed(1)}`,
      `Total EDEF: ${stats.totalEDEF.toFixed(1)}`,
      `Stagger Resistance: ${staggerResistance.toFixed(3)}`,
      '',
      'PERFORMANCE',
      `FPS: ${devFps.toFixed(1)}`,
      `Entity Count: ${1 + devEnemyCount + devProjectileCount}`,
      `Projectile Count: ${devProjectileCount}`,
      `BVH Raycasts (frame): ${collisionDiagnostics.frame.raycastCount}`,
      `BVH Raycast Time (frame): ${collisionDiagnostics.frame.raycastTotalMs.toFixed(3)} ms avg ${collisionDiagnostics.frame.raycastAverageMs.toFixed(3)} ms max ${collisionDiagnostics.frame.raycastMaxMs.toFixed(3)} ms`,
      `BVH Active Chunks: ${collisionDiagnostics.frame.activeChunkCount} | observer ${collisionDiagnostics.observerChunk.chunkX},${collisionDiagnostics.observerChunk.chunkY}`,
      `BVH Build: ${collisionDiagnostics.totalChunks} chunks, ${collisionDiagnostics.totalTriangles} tris, ${collisionDiagnostics.bvhBuildMs.toFixed(2)} ms`,
      `Streaming Chunks: active ${streamingDiagnostics.activeChunkCount}, dormant ${streamingDiagnostics.dormantChunkCount}, unloaded ${streamingDiagnostics.unloadedChunkCount}`,
      `Chunk Transitions: ${streamingDiagnostics.frameTransitions} (${streamingDiagnostics.frameActivationMs.toFixed(3)} ms)`,
      `Entity Updates: AI ${streamingDiagnostics.frameCounters.simulatedAiCount}, render ${streamingDiagnostics.frameCounters.renderedEntityCount}, projectiles ${streamingDiagnostics.frameCounters.projectileUpdateCount}`,
      `Audio/Lock Updates: emitters ${streamingDiagnostics.frameCounters.audioEmitterCount}, target refine ${streamingDiagnostics.frameCounters.targetRefinementCount}, audio nodes ${streamingDiagnostics.pipeline.audioNodeCount}`,
      `Renderer: draw calls ${streamingDiagnostics.pipeline.drawCalls}`,
      `Scheduler Budget: ${schedulerDiagnostics.frame.spentMs.toFixed(3)} / ${schedulerDiagnostics.frame.budgetMs.toFixed(3)} ms (${(schedulerDiagnostics.frame.usageRatio * 100).toFixed(1)}%)`,
      `Scheduler Ops: ran ${schedulerDiagnostics.frame.executedCount}, deferred ${schedulerDiagnostics.frame.deferredCount}, skipped ${schedulerDiagnostics.frame.skippedCount}, queue ${schedulerDiagnostics.frame.queueSizeTotal}`,
      `Scheduler Worst: ${schedulerDiagnostics.frame.worstFrameMs.toFixed(3)} ms | over-budget frames ${schedulerDiagnostics.frame.overBudgetFrames}`,
      `Minigun: sustain ${minigunSustainSeconds.toFixed(2)} s, pending ${minigunPendingShots}, raycasts/s ${minigunRaycastsPerSecond}, frame ${minigunFrameRaycasts}`,
      `Minigun FX: tracers ${rendererDiagnostics.activeTracers}/${rendererDiagnostics.tracerPoolCapacity} (${tracerPoolUsagePercent.toFixed(1)}%), impacts ${rendererDiagnostics.activeImpactEffects}/${rendererDiagnostics.impactPoolCapacity} (${impactPoolUsagePercent.toFixed(1)}%), task ${minigunFrameProcessingMs.toFixed(3)} ms`,
      `Audio Voices: ~${audioVoicesEstimate} (estimated)`,
      `Active Timers: ${activeTimers}`,
      '',
      'COMBAT',
      `Last Damage Taken: ${devLastDamageAmount.toFixed(1)}`,
      `Last Damage Type: ${devLastDamageType}`,
      `Last Hit Location: ${devLastHitLocation}`,
      `Last Heat Gain: ${devLastHeatGain.toFixed(2)}`,
      `Last Energy Drain: ${devLastEnergyDrain.toFixed(2)} /s`,
      '',
      'AUDIO',
      `Current Audio Event: ${devLastEvent}`,
      'Playback Rate: 1.00 (TODO expose audio playback-rate metrics)',
      `Volume: master=${audio.getVolumeChannel('master').toFixed(2)} music=${audio.getVolumeChannel('music').toFixed(2)} ambience=${audio.getVolumeChannel('ambience').toFixed(2)}`,
      `Audio Nodes: enemy runtimes ${audioDiagnostics.activeEnemyRuntimes}, occlusion emitters ${audioDiagnostics.occlusionEmitters}, minigun loop ${audioDiagnostics.minigunLoopNodes}`,
      `Loop State: ${loopState}`,
      '',
      'PART STATUS'
    ]

    for (const { slot, part } of getAllDevParts()) {
      lines.push(`${slot}: ${part.name} | integrity ${part.integrity.toFixed(1)}/${part.maxIntegrity.toFixed(1)} | ${part.online ? 'ONLINE' : 'OFFLINE'}`)
    } // end for each slot

    return lines
  } // end function getRuntimeDebugOverlayLines

  const setHudText = (element: Element, text: string): void => {
    if (element.textContent !== text) element.textContent = text
  } // end setHudText
  let nextDebugRefresh = 0
  const updateRuntimeDebugOverlay = (): void => {
    if (!(runtimeDebugContentElement instanceof HTMLElement) || !isRuntimeDebugOverlayVisible) {
      return
    } // end if overlay content cannot be updated

    const now = performance.now()
    if (now < nextDebugRefresh) return
    nextDebugRefresh = now + 200
    const lines = getRuntimeDebugOverlayLines()
    setHudText(runtimeDebugContentElement, lines.join('\n'))

    if (runtimeDebugSpeechStatusElement instanceof HTMLElement) {
      setHudText(runtimeDebugSpeechStatusElement, `Debug overlay updated. Heat ${Math.round(devCurrentHeat)} of ${Math.round(devMaxHeat)}. Energy ${Math.round(player.ep)} of ${Math.round(player.maxEp)}. Enemies ${devEnemyCount}.`)
    } // end if screen-reader status element exists
  } // end function updateRuntimeDebugOverlay

  const dumpRuntimeDebugOverlay = (): void => {
    const lines = getRuntimeDebugOverlayLines()

    devConsole?.print(['[runtime debug dump]', ...lines])
  } // end function dumpRuntimeDebugOverlay

  const speakRuntimeDebugSummary = (): void => {
    if (!('speechSynthesis' in window)) {
      return
    } // end if speech synthesis is unavailable

    const summary = `Debug summary. Heat ${Math.round(devCurrentHeat)} of ${Math.round(devMaxHeat)}. Energy ${Math.round(player.ep)} of ${Math.round(player.maxEp)}. Enemies ${devEnemyCount}. Projectiles ${devProjectileCount}. Movement ${getPlayerMovementStateLabel()}.`
    const utterance = new SpeechSynthesisUtterance(summary)
    utterance.rate = 1
    utterance.pitch = 1
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
  } // end function speakRuntimeDebugSummary

  const audioCategories: AudioCategory[] = ['proximity', 'objects', 'enemies', 'navigation']
  const enemyIds: EnemyId[] = ['tank', 'striker', 'brute', 'helicopter', 'bruiser', 'test-dummy']

  const getStateLines = (): string[] => {
    const centered = mapToCenteredCoordinates(player.x, player.y)
    const frontBackSettings = audio.getFrontBackSettings()
    const movementProfile = getCurrentMovementArchetypeProfile()
const stats = syncAuthoritativeMechStats()

const groundRatedLoad = getDevPartState('Movement')?.ratedLoad ?? 0
const overencumbrance = getOverencumbranceTelemetry(
  stats.totalWeight,
  groundRatedLoad 
)
    
return [
      `paused = ${isPaused}`,
      `console.open = ${isConsoleOpen}`,
      `player = mapX:${player.x.toFixed(2)} mapY:${player.y.toFixed(2)} centeredX:${centered.x.toFixed(2)} centeredY:${centered.y.toFixed(2)} z:${(player.z ?? 0).toFixed(2)} angle:${((player.angle * 180) / Math.PI).toFixed(1)} pitch:${((player.pitch * 180) / Math.PI).toFixed(1)}`,
      `player vitals = hp:${player.hp.toFixed(1)}/${player.maxHp.toFixed(1)} ep:${player.ep.toFixed(1)}/${player.maxEp.toFixed(1)}`,
      `player.flight = state:${player.flightState ?? 'grounded'} flying:${player.isFlying ? 'true' : 'false'} sharedHeight:${getSharedFlightHeight().toFixed(2)}`,
      `weight = total:${stats.totalWeight.toFixed(1)} rated:${groundRatedLoad .toFixed(1)} loadRatio:${overencumbrance.loadRatio.toFixed(3)} state:${overencumbrance.state}`,
      `music.track = ${audio.getMusicTrack()}`,
      `weapon = type:${playerWeapon.weaponType} accuracy:${playerWeapon.accuracy.toFixed(2)} pellets:${playerWeapon.projectileCount} spread:${playerWeapon.spreadDegrees.toFixed(1)} damage:${playerWeapon.damagePerShot} speed:${playerWeapon.bulletSpeed.toFixed(2)} range:${playerWeapon.maxRange.toFixed(2)} fullAuto:${playerWeapon.isFullAuto} fireRate:${playerWeapon.fireRateCooldownSeconds.toFixed(2)} clip:${playerWeapon.ammoInClip}/${playerWeapon.clipSize} reloadCost:${getWeaponReloadCost(playerWeapon)}`,
      `ammo.universal = ${Math.round(getUniversalAmmoResource())} reloading:${isReloading}`,
      `audio frontBack = enabled:${frontBackSettings.enabled} rearCue:${frontBackSettings.rearCueLayerEnabled} intensity:${frontBackSettings.intensity.toFixed(2)} debug:${frontBackSettings.debugLogging}`,
      `audio volumes = master:${audio.getVolumeChannel('master').toFixed(2)} ambience:${audio.getVolumeChannel('ambience').toFixed(2)} music:${audio.getVolumeChannel('music').toFixed(2)} footsteps:${audio.getVolumeChannel('footsteps').toFixed(2)} servo:${audio.getVolumeChannel('servo').toFixed(2)} ui:${audio.getVolumeChannel('ui').toFixed(2)} energy:${audio.getVolumeChannel('energyStatus').toFixed(2)}`,
      `audio categories = proximity:${audio.getCategoryEnabled('proximity')}@${audio.getVolumeChannel('proximity').toFixed(2)} objects:${audio.getCategoryEnabled('objects')}@${audio.getVolumeChannel('objects').toFixed(2)} enemies:${audio.getCategoryEnabled('enemies')}@${audio.getVolumeChannel('enemies').toFixed(2)} navigation:${audio.getCategoryEnabled('navigation')}@${audio.getVolumeChannel('navigation').toFixed(2)}`
    ]
  } // end function getStateLines

  const getConsoleBindings = (): Record<string, DeveloperConsoleBinding> => ({
    'player.x': {
      description: 'Player world X position.',
      helpPath: ['Player', 'Position'],
      get: () => player.x,
      set: (rawValue) => {
        placePlayer(parseFiniteNumber(rawValue, 'player.x'), player.y, player.z ?? 0)
        return player.x
      }
    },
    'player.y': {
      description: 'Player world Y position.',
      helpPath: ['Player', 'Position'],
      get: () => player.y,
      set: (rawValue) => {
        placePlayer(player.x, parseFiniteNumber(rawValue, 'player.y'), player.z ?? 0)
        return player.y
      }
    },
    'player.z': {
      description: 'Player altitude above ground.',
      helpPath: ['Player', 'Position'],
      get: () => player.z ?? 0,
      set: (rawValue) => {
        placePlayer(player.x, player.y, parseFiniteNumber(rawValue, 'player.z'))
        return player.z ?? 0
      }
    },
    'player.hp': {
      description: 'Player health points from 0 to player.maxHp.',
      helpPath: ['Player', 'Vitals'],
      get: () => player.hp,
      set: (rawValue) => {
        player.hp = Math.max(0, Math.min(player.maxHp, parseFiniteNumber(rawValue, 'player.hp')))
        return player.hp
      }
    },
    'player.ep': {
      description: 'Player energy points from 0 to player.maxEp.',
      helpPath: ['Player', 'Vitals'],
      get: () => player.ep,
      set: (rawValue) => {
        player.ep = Math.max(0, Math.min(player.maxEp, parseFiniteNumber(rawValue, 'player.ep')))
        return player.ep
      }
    },
    'player.weight.state': {
      description: 'Current overencumbrance state derived from total weight and movement rated load.',
      helpPath: ['Player', 'Vitals'],
      get: () => {
        const stats = syncAuthoritativeMechStats()
          const groundRatedLoad = getDevPartState('Movement')?.ratedLoad ?? 0
        const movementProfile = getCurrentMovementArchetypeProfile()
        return getOverencumbranceTelemetry(stats.totalWeight, groundRatedLoad ).state
      }
    },
    'player.weight.threshold.heavy': {
      description: 'Load ratio threshold where overencumbrance transitions from NORMAL to HEAVY.',
      helpPath: ['Gameplay', 'Session'],
      get: () => devOverencumbranceThresholds.heavyMinRatio,
      set: (rawValue) => {
        const nextValue = Math.max(0, parseFiniteNumber(rawValue, 'player.weight.threshold.heavy'))
        devOverencumbranceThresholds.heavyMinRatio = nextValue
        return devOverencumbranceThresholds.heavyMinRatio
      }
    },
    'player.weight.threshold.severe': {
      description: 'Load ratio threshold where overencumbrance transitions from HEAVY to SEVERE.',
      helpPath: ['Gameplay', 'Session'],
      get: () => devOverencumbranceThresholds.severeMinRatio,
      set: (rawValue) => {
        const nextValue = Math.max(0, parseFiniteNumber(rawValue, 'player.weight.threshold.severe'))
        devOverencumbranceThresholds.severeMinRatio = nextValue
        return devOverencumbranceThresholds.severeMinRatio
      }
    },
    'player.weight.threshold.extreme': {
      description: 'Load ratio threshold where overencumbrance transitions from SEVERE to EXTREME.',
      helpPath: ['Gameplay', 'Session'],
      get: () => devOverencumbranceThresholds.extremeMinRatio,
      set: (rawValue) => {
        const nextValue = Math.max(0, parseFiniteNumber(rawValue, 'player.weight.threshold.extreme'))
        devOverencumbranceThresholds.extremeMinRatio = nextValue
        return devOverencumbranceThresholds.extremeMinRatio
      }
    },
    'player.angle': {
      description: 'Player facing angle in degrees.',
      helpPath: ['Player', 'View'],
      get: () => (player.angle * 180) / Math.PI,
      set: (rawValue) => setPlayerAngleDegrees(parseFiniteNumber(rawValue, 'player.angle'))
    },
    'player.pitch': {
      description: 'Player look pitch in degrees.',
      helpPath: ['Player', 'View'],
      get: () => (player.pitch * 180) / Math.PI,
      set: (rawValue) => setPlayerPitchDegrees(parseFiniteNumber(rawValue, 'player.pitch'))
    },
    'player.isFlying': {
      description: 'Whether the player is airborne.',
      helpPath: ['Player', 'Flight'],
      get: () => !!player.isFlying,
      set: (rawValue) => {
        const enabled = parseBooleanValue(rawValue)
        if (!enabled) {
          return setPlayerAltitude(0) > 0
        } // end if disabling flight
        if ((player.z ?? 0) <= 0) {
          setPlayerAltitude(getSharedFlightHeight())
        } // end if player needs lift to fly
        player.isFlying = true
        player.flightState = 'airborne'
        return !!player.isFlying
      }
    },
    'player.flightState': {
      description: 'Player flight state: grounded, ascending, airborne, or descending.',
      helpPath: ['Player', 'Flight'],
      get: () => player.flightState ?? 'grounded',
      set: (rawValue) => setPlayerFlightState(rawValue)
    },
    'flight.sharedHeight': {
      description: 'Shared airborne hover height used by the player and dynamic flight sync.',
      helpPath: ['Environment', 'Flight'],
      get: () => getSharedFlightHeight(),
      set: (rawValue) => applySharedFlightHeight(parseFiniteNumber(rawValue, 'flight.sharedHeight'))
    },
    'weapon.accuracy': {
      description: 'Player weapon accuracy from 0 to 1.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.accuracy,
      set: (rawValue) => {
        playerWeapon.accuracy = Math.max(0.01, Math.min(1, parseFiniteNumber(rawValue, 'weapon.accuracy')))
        return playerWeapon.accuracy
      }
    },
    'weapon.damagePerShot': {
      description: 'Player weapon damage per shot.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.damagePerShot,
      set: (rawValue) => {
        playerWeapon.damagePerShot = Math.max(1, Math.round(parseFiniteNumber(rawValue, 'weapon.damagePerShot')))
        return playerWeapon.damagePerShot
      }
    },
    'weapon.projectileCount': {
      description: 'Number of projectiles fired simultaneously each time the weapon shoots.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.projectileCount,
      set: (rawValue) => {
        playerWeapon.projectileCount = Math.max(1, Math.round(parseFiniteNumber(rawValue, 'weapon.projectileCount')))
        return playerWeapon.projectileCount
      }
    },
    'weapon.projectilesPerShot': {
      description: 'Alias for weapon.projectileCount.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.projectileCount,
      set: (rawValue) => {
        playerWeapon.projectileCount = Math.max(1, Math.round(parseFiniteNumber(rawValue, 'weapon.projectilesPerShot')))
        return playerWeapon.projectileCount
      }
    },
    'weapon.spread': {
      description: 'Per-projectile spread cone half-angle in degrees.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.spreadDegrees,
      set: (rawValue) => {
        playerWeapon.spreadDegrees = Math.max(0, parseFiniteNumber(rawValue, 'weapon.spread'))
        return playerWeapon.spreadDegrees
      }
    },
    'weapon.spreadDegrees': {
      description: 'Alias for weapon.spread in degrees.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.spreadDegrees,
      set: (rawValue) => {
        playerWeapon.spreadDegrees = Math.max(0, parseFiniteNumber(rawValue, 'weapon.spreadDegrees'))
        return playerWeapon.spreadDegrees
      }
    },
    'weapon.bulletSpeed': {
      description: 'Player weapon projectile speed.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.bulletSpeed,
      set: (rawValue) => {
        playerWeapon.bulletSpeed = Math.max(1, parseFiniteNumber(rawValue, 'weapon.bulletSpeed'))
        return playerWeapon.bulletSpeed
      }
    },
    'weapon.maxRange': {
      description: 'Player weapon maximum range.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.maxRange,
      set: (rawValue) => {
        playerWeapon.maxRange = Math.max(1, parseFiniteNumber(rawValue, 'weapon.maxRange'))
        return playerWeapon.maxRange
      }
    },
    'weapon.projectileSize': {
      description: 'Projectile collision radius in world units.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.projectileSize,
      set: (rawValue) => {
        playerWeapon.projectileSize = Math.max(0.03, parseFiniteNumber(rawValue, 'weapon.projectileSize'))
        return playerWeapon.projectileSize
      }
    },
    'weapon.isFullAuto': {
      description: 'Whether holding fire continuously shoots while cooldown allows.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.isFullAuto,
      set: (rawValue) => {
        playerWeapon.isFullAuto = parseBooleanValue(rawValue)
        return playerWeapon.isFullAuto
      }
    },
    'weapon.fullAuto': {
      description: 'Alias for weapon.isFullAuto.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.isFullAuto,
      set: (rawValue) => {
        playerWeapon.isFullAuto = parseBooleanValue(rawValue)
        return playerWeapon.isFullAuto
      }
    },
    'weapon.fireRateCooldownSeconds': {
      description: 'Seconds between player shots.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.fireRateCooldownSeconds,
      set: (rawValue) => {
        playerWeapon.fireRateCooldownSeconds = Math.max(0, parseFiniteNumber(rawValue, 'weapon.fireRateCooldownSeconds'))
        return playerWeapon.fireRateCooldownSeconds
      }
    },
    'weapon.fireRate': {
      description: 'Alias for weapon.fireRateCooldownSeconds.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.fireRateCooldownSeconds,
      set: (rawValue) => {
        playerWeapon.fireRateCooldownSeconds = Math.max(0, parseFiniteNumber(rawValue, 'weapon.fireRate'))
        return playerWeapon.fireRateCooldownSeconds
      }
    },
    'weapon.lockOnRange': {
      description: 'Target-lock acquisition range.',
      helpPath: ['Weapon', 'Lock-On'],
      get: () => playerWeapon.lockOnRange,
      set: (rawValue) => {
        playerWeapon.lockOnRange = Math.max(1, parseFiniteNumber(rawValue, 'weapon.lockOnRange'))
        return playerWeapon.lockOnRange
      }
    },
    'weapon.horizontalLockAngle': {
      description: 'Horizontal lock half-angle in degrees.',
      helpPath: ['Weapon', 'Lock-On'],
      get: () => playerWeapon.horizontalLockAngle,
      set: (rawValue) => {
        playerWeapon.horizontalLockAngle = Math.max(0, Math.min(89, parseFiniteNumber(rawValue, 'weapon.horizontalLockAngle')))
        return playerWeapon.horizontalLockAngle
      }
    },
    'weapon.verticalLockAngle': {
      description: 'Vertical lock half-angle in degrees.',
      helpPath: ['Weapon', 'Lock-On'],
      get: () => playerWeapon.verticalLockAngle,
      set: (rawValue) => {
        playerWeapon.verticalLockAngle = Math.max(0, Math.min(89, parseFiniteNumber(rawValue, 'weapon.verticalLockAngle')))
        return playerWeapon.verticalLockAngle
      }
    },
    'weapon.lockOnWindowWidthPercent': {
      description: 'Deprecated alias for weapon.horizontalLockAngle.',
      helpPath: ['Weapon', 'Lock-On'],
      get: () => playerWeapon.horizontalLockAngle,
      set: (rawValue) => {
        console.warn('weapon.lockOnWindowWidthPercent is deprecated. Use weapon.horizontalLockAngle instead.')
        playerWeapon.horizontalLockAngle = Math.max(0, Math.min(89, parseFiniteNumber(rawValue, 'weapon.horizontalLockAngle')))
        return playerWeapon.horizontalLockAngle
      }
    },
    'weapon.lockOnWindowHeightPercent': {
      description: 'Deprecated alias for weapon.verticalLockAngle.',
      helpPath: ['Weapon', 'Lock-On'],
      get: () => playerWeapon.verticalLockAngle,
      set: (rawValue) => {
        console.warn('weapon.lockOnWindowHeightPercent is deprecated. Use weapon.verticalLockAngle instead.')
        playerWeapon.verticalLockAngle = Math.max(0, Math.min(89, parseFiniteNumber(rawValue, 'weapon.verticalLockAngle')))
        return playerWeapon.verticalLockAngle
      }
    },
    'weapon.lockOnTimeMs': {
      description: 'Missile lock confirmation time in milliseconds.',
      helpPath: ['Weapon', 'Lock-On'],
      get: () => playerWeapon.lockOnTimeMs,
      set: (rawValue) => {
        playerWeapon.lockOnTimeMs = Math.max(0, Math.round(parseFiniteNumber(rawValue, 'weapon.lockOnTimeMs')))
        return playerWeapon.lockOnTimeMs
      }
    },
    'weapon.trackingRating': {
      description: 'Missile tracking strength from 0 to 1.',
      helpPath: ['Weapon', 'Lock-On'],
      get: () => playerWeapon.trackingRating,
      set: (rawValue) => {
        playerWeapon.trackingRating = Math.max(0, Math.min(1, parseFiniteNumber(rawValue, 'weapon.trackingRating')))
        return playerWeapon.trackingRating
      }
    },
    'weapon.explosionRadius': {
      description: 'Missile explosion radius in world units.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.explosionRadius,
      set: (rawValue) => {
        playerWeapon.explosionRadius = Math.max(0.2, parseFiniteNumber(rawValue, 'weapon.explosionRadius'))
        return playerWeapon.explosionRadius
      }
    },
    'weapon.explosionDamage': {
      description: 'Missile explosion base damage before falloff.',
      helpPath: ['Weapon', 'Combat'],
      get: () => playerWeapon.explosionDamage,
      set: (rawValue) => {
        playerWeapon.explosionDamage = Math.max(1, parseFiniteNumber(rawValue, 'weapon.explosionDamage'))
        return playerWeapon.explosionDamage
      }
    },
    'aimAssist.enabled': {
      description: 'Aim assist enabled flag.',
      helpPath: ['Gameplay', 'Aim Assist'],
      get: () => audio.isAimAssistEnabled(),
      set: (rawValue) => {
        const enabled = parseBooleanValue(rawValue)
        audio.setAimAssistEnabled(enabled)
        return audio.isAimAssistEnabled()
      }
    },
    'audio.master.volume': {
      description: 'Master volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Mix'],
      get: () => audio.getVolumeChannel('master'),
      set: (rawValue) => audio.setVolumeChannel('master', parseFiniteNumber(rawValue, 'audio.master.volume'))
    },
    'audio.ambience.volume': {
      description: 'Ambience volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Mix'],
      get: () => audio.getVolumeChannel('ambience'),
      set: (rawValue) => audio.setVolumeChannel('ambience', parseFiniteNumber(rawValue, 'audio.ambience.volume'))
    },
    'audio.music.volume': {
      description: 'Background music volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Mix'],
      get: () => audio.getVolumeChannel('music'),
      set: (rawValue) => audio.setVolumeChannel('music', parseFiniteNumber(rawValue, 'audio.music.volume'))
    },
    'audio.music.track': {
      description: 'Currently playing background music track by name.',
      helpPath: ['Audio', 'Mix'],
      get: () => audio.getMusicTrack(),
      set: (rawValue) => audio.setMusicTrack(rawValue)
    },
    'audio.footsteps.volume': {
      description: 'Footstep volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Mix'],
      get: () => audio.getVolumeChannel('footsteps'),
      set: (rawValue) => audio.setVolumeChannel('footsteps', parseFiniteNumber(rawValue, 'audio.footsteps.volume'))
    },
    'audio.servo.volume': {
      description: 'Servo motor volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Mix'],
      get: () => audio.getVolumeChannel('servo'),
      set: (rawValue) => audio.setVolumeChannel('servo', parseFiniteNumber(rawValue, 'audio.servo.volume'))
    },
    'audio.flightLoop.volume': {
      description: 'Player flight loop volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Mix'],
      get: () => audio.getVolumeChannel('flightLoop'),
      set: (rawValue) => audio.setVolumeChannel('flightLoop', parseFiniteNumber(rawValue, 'audio.flightLoop.volume'))
    },
    'audio.energy.volume': {
      description: 'Player energy status loop volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Mix'],
      get: () => audio.getVolumeChannel('energyStatus'),
      set: (rawValue) => audio.setVolumeChannel('energyStatus', parseFiniteNumber(rawValue, 'audio.energy.volume'))
    },
    'audio.ui.volume': {
      description: 'UI sound volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Mix'],
      get: () => audio.getVolumeChannel('ui'),
      set: (rawValue) => audio.setVolumeChannel('ui', parseFiniteNumber(rawValue, 'audio.ui.volume'))
    },
    'audio.proximity.enabled': {
      description: 'Enable or disable the proximity audio category.',
      helpPath: ['Audio', 'Categories'],
      get: () => audio.getCategoryEnabled('proximity'),
      set: (rawValue) => audio.setCategoryEnabled('proximity', parseBooleanValue(rawValue))
    },
    'audio.objects.enabled': {
      description: 'Enable or disable the objects audio category.',
      helpPath: ['Audio', 'Categories'],
      get: () => audio.getCategoryEnabled('objects'),
      set: (rawValue) => audio.setCategoryEnabled('objects', parseBooleanValue(rawValue))
    },
    'audio.enemies.enabled': {
      description: 'Enable or disable the enemies audio category.',
      helpPath: ['Audio', 'Categories'],
      get: () => audio.getCategoryEnabled('enemies'),
      set: (rawValue) => audio.setCategoryEnabled('enemies', parseBooleanValue(rawValue))
    },
    'audio.navigation.enabled': {
      description: 'Enable or disable the navigation audio category.',
      helpPath: ['Audio', 'Categories'],
      get: () => audio.getCategoryEnabled('navigation'),
      set: (rawValue) => audio.setCategoryEnabled('navigation', parseBooleanValue(rawValue))
    },
    'audio.proximity.volume': {
      description: 'Proximity audio volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Categories'],
      get: () => audio.getVolumeChannel('proximity'),
      set: (rawValue) => audio.setVolumeChannel('proximity', parseFiniteNumber(rawValue, 'audio.proximity.volume'))
    },
    'audio.objects.volume': {
      description: 'Objects audio volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Categories'],
      get: () => audio.getVolumeChannel('objects'),
      set: (rawValue) => audio.setVolumeChannel('objects', parseFiniteNumber(rawValue, 'audio.objects.volume'))
    },
    'audio.enemies.volume': {
      description: 'Enemies audio volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Categories'],
      get: () => audio.getVolumeChannel('enemies'),
      set: (rawValue) => audio.setVolumeChannel('enemies', parseFiniteNumber(rawValue, 'audio.enemies.volume'))
    },
    'audio.navigation.volume': {
      description: 'Navigation audio volume scalar from 0 to 2.',
      helpPath: ['Audio', 'Categories'],
      get: () => audio.getVolumeChannel('navigation'),
      set: (rawValue) => audio.setVolumeChannel('navigation', parseFiniteNumber(rawValue, 'audio.navigation.volume'))
    },
    'audio.frontBack.enabled': {
      description: 'Enable or disable front/back perceptual enhancement for spatial emitters.',
      helpPath: ['Audio', 'Spatial'],
      get: () => audio.isFrontBackEnhancementEnabled(),
      set: (rawValue) => {
        const enabled = parseBooleanValue(rawValue)
        audio.setFrontBackEnhancementEnabled(enabled)
        return audio.isFrontBackEnhancementEnabled()
      }
    },
    'audio.frontBack.rearCueLayer': {
      description: 'Enable or disable subtle rear diffusion/reflection cue layer.',
      helpPath: ['Audio', 'Spatial'],
      get: () => audio.isFrontBackRearCueLayerEnabled(),
      set: (rawValue) => {
        const enabled = parseBooleanValue(rawValue)
        audio.setFrontBackRearCueLayerEnabled(enabled)
        return audio.isFrontBackRearCueLayerEnabled()
      }
    },
    'audio.frontBack.intensity': {
      description: 'Front/back enhancement intensity scalar from 0.0 to 1.8.',
      helpPath: ['Audio', 'Spatial'],
      get: () => audio.getFrontBackEnhancementIntensity(),
      set: (rawValue) => audio.setFrontBackEnhancementIntensity(parseFiniteNumber(rawValue, 'audio.frontBack.intensity'))
    }
  })

  const commandHelp: DeveloperConsoleCommandHelp[] = [
    {
      syntax: 'help [topic]',
      description: 'Open categorized help, or jump directly to a command, binding, or category.',
      helpPath: ['Console', 'Reference'],
      examples: ['help', 'help weapon.fireRate', 'help audio']
    },
    {
      syntax: 'state',
      description: 'Print a high-level snapshot of gameplay, weapon, and audio state.',
      helpPath: ['Gameplay', 'Session'],
      aliases: ['status']
    },
    {
      syntax: 'list [prefix]',
      description: 'List every editable path, optionally filtered by prefix.',
      helpPath: ['Console', 'Reference'],
      aliases: ['paths'],
      examples: ['list', 'list weapon.', 'paths audio.']
    },
    {
      syntax: 'list systems',
      description: 'Show high-level runtime toggles and simulation flags.',
      helpPath: ['Console', 'Reference']
    },
    {
      syntax: 'list parts|slots|weapons|enemies|projectiles|audio|timers|events|inventory',
      description: 'List runtime entities and diagnostics grouped by topic.',
      helpPath: ['Console', 'Reference'],
      examples: ['list parts', 'list slots', 'list audio', 'list events', 'list inventory']
    },
    {
      syntax: 'target.layout <layoutId>',
      description: 'Inspect a targeting layout definition and exposed nodes (Ticket 23A).',
      helpPath: ['Enemies', 'Spawning'],
      examples: ['target.layout HumanoidMech', 'target.layout Tank', 'target.layout Helicopter']
    },
    {
      syntax: 'get <path>',
      description: 'Read the current value of a bound property.',
      helpPath: ['Console', 'Reference'],
      examples: ['get player.x', 'get weapon.fireRate']
    },
    {
      syntax: 'set <path> <value>',
      description: 'Set a bound property to a numeric, boolean, or string value.',
      helpPath: ['Console', 'Editing'],
      examples: ['set weapon.fireRate 0.5', 'set player.angle 270', 'set audio.enemies.enabled false']
    },
    {
      syntax: 'toggle <path>',
      description: 'Invert a boolean path such as audio.enemies.enabled.',
      helpPath: ['Console', 'Editing'],
      examples: ['toggle audio.navigation.enabled', 'toggle weapon.fullAuto']
    },
    {
      syntax: 'music [trackName]',
      description: 'Show or set the current background music track by name.',
      helpPath: ['Audio', 'Mix'],
      aliases: ['track'],
      examples: ['music', 'music slowDrone', 'music scary', 'set audio.music.track suspense']
    },
    {
      syntax: 'spawn <enemyId>',
      description: 'Spawn an enemy by id. Use "spawn dummy" to open the test-dummy spawn modal.',
      helpPath: ['Enemies', 'Spawning'],
      examples: ['spawn tank', 'spawn helicopter', 'spawn dummy']
    },
    {
      syntax: 'spawn enemy <enemyId>',
      description: 'Alias for spawn commands. Use "spawn enemy dummy" to open the test-dummy spawn modal.',
      helpPath: ['Enemies', 'Spawning'],
      examples: ['spawn enemy tank', 'spawn enemy dummy']
    },
    {
      syntax: 'weapon edit on',
      description: 'Open the weapon edit modal.',
      helpPath: ['Weapon', 'Combat'],
      examples: ['weapon edit on']
    },
    {
      syntax: 'player.get <view>',
      description: 'Inspect player values using Ticket views such as all, stats, heat, and target.',
      helpPath: ['Player', 'Vitals'],
      examples: ['player.get all', 'player.get movement', 'player.get heat', 'player.get target']
    },
    {
      syntax: 'inventory.get <view>',
      description: 'Inspect cargo inventory summary, weight, category slices, or a specific itemId.',
      helpPath: ['Inventory', 'Cargo'],
      examples: ['inventory.get all', 'inventory.get weight', 'inventory.get supplies', 'inventory.get ammo_resource']
    },
    {
      syntax: 'inventory.add <itemId> <quantity>',
      description: 'Add stack quantity to cargo inventory for testing.',
      helpPath: ['Inventory', 'Cargo'],
      examples: ['inventory.add ammo_resource 300', 'inventory.add energy_cell 2']
    },
    {
      syntax: 'garage.add <partDefinitionId> [quantity]',
      description: 'Create one or more part instances in garage inventory from catalog definition id.',
      helpPath: ['Inventory', 'Garage'],
      examples: ['garage.add advanced.defense.head', 'garage.add advanced.defense.head 5']
    },
    {
      syntax: 'inventory.remove <itemId> <quantity>',
      description: 'Remove stack quantity from cargo inventory for testing.',
      helpPath: ['Inventory', 'Cargo'],
      examples: ['inventory.remove ammo_resource 120', 'inventory.remove energy_cell 1']
    },
    {
      syntax: 'inventory.drop <itemId> <quantity>',
      description: 'Drop stack quantity from cargo inventory (currently removes from inventory only).',
      helpPath: ['Inventory', 'Cargo'],
      examples: ['inventory.drop ammo_resource 40']
    },
    {
      syntax: 'generateforentity <tableId>',
      description: 'Roll loot for an entity loot table and print the generated stacks.',
      helpPath: ['Inventory', 'Loot'],
      examples: ['generateforentity raider_basic']
    },
    {
      syntax: 'generateforcontainer <tableId>',
      description: 'Roll loot for a container loot table and print the generated stacks.',
      helpPath: ['Inventory', 'Loot'],
      examples: ['generateforcontainer supply_crate_common']
    },
    {
      syntax: 'pickup.spawn loose <itemId> <quantity> [auto|manual]',
      description: 'Spawn a loose pickup near the player for contact or interaction testing.',
      helpPath: ['Inventory', 'Pickup'],
      examples: ['pickup.spawn loose ammo_resource 40 auto', 'pickup.spawn loose spare_core_mk1 1 manual']
    },
    {
      syntax: 'pickup.spawn container <tableId>',
      description: 'Spawn a container pickup using a container loot table.',
      helpPath: ['Inventory', 'Pickup'],
      examples: ['pickup.spawn container supply_crate_common']
    },
    {
      syntax: 'pickup.spawn static <tableId>',
      description: 'Spawn a static world container with persistent metadata and positional audio cue id.',
      helpPath: ['Inventory', 'Containers'],
      examples: ['pickup.spawn static stash_rare_parts']
    },
    {
      syntax: 'pickup.spawn runtime <tableId>',
      description: 'Spawn a runtime-generated container with auto-remove when emptied.',
      helpPath: ['Inventory', 'Containers'],
      examples: ['pickup.spawn runtime supply_crate_common']
    },
    {
      syntax: 'pickup.spawn wreck <tableId>',
      description: 'Spawn a wreck/corpse-style loot source using an entity loot table.',
      helpPath: ['Inventory', 'Pickup'],
      examples: ['pickup.spawn wreck raider_basic']
    },
    {
      syntax: 'pickup.scan',
      description: 'Run pickup contact scan and report prompt text and any auto-collected items.',
      helpPath: ['Inventory', 'Pickup'],
      examples: ['pickup.scan']
    },
    {
      syntax: 'grid on|off [coverageMeters]',
      description: 'Toggle a static world-space 1m debug grid overlay centered at the player when enabled.',
      helpPath: ['Debug', 'Rendering'],
      examples: ['grid on', 'grid on 53', 'grid off']
    },
    {
      syntax: 'center grid',
      description: 'Re-center and rebuild the debug grid at the player using current coverage.',
      helpPath: ['Debug', 'Rendering'],
      examples: ['center grid']
    },
    {
      syntax: 'pickup.interact',
      description: 'Interact with the nearest manual pickup or container in range.',
      helpPath: ['Inventory', 'Pickup'],
      examples: ['pickup.interact']
    },
    {
      syntax: 'pickup.container.list',
      description: 'List active containers including static/runtime and persistence metadata.',
      helpPath: ['Inventory', 'Containers'],
      examples: ['pickup.container.list']
    },
    {
      syntax: 'pickup.container.take <containerId> <itemId> <quantity>',
      description: 'Partially loot one item stack from a container.',
      helpPath: ['Inventory', 'Containers'],
      examples: ['pickup.container.take pickup-container-1 ammo_resource 20']
    },
    {
      syntax: 'pickup.container.takeall <containerId>',
      description: 'Loot all remaining stacks from a specific container.',
      helpPath: ['Inventory', 'Containers'],
      examples: ['pickup.container.takeall pickup-container-1']
    },
    {
      syntax: 'persistence.chunks',
      description: 'Show loose/container counts grouped by chunk for world item persistence.',
      helpPath: ['Inventory', 'Persistence'],
      examples: ['persistence.chunks']
    },
    {
      syntax: 'persistence.cleanup',
      description: 'Run priority cleanup with current persistence limits.',
      helpPath: ['Inventory', 'Persistence'],
      examples: ['persistence.cleanup']
    },
    {
      syntax: 'persistence.limits',
      description: 'Print active world item persistence limits.',
      helpPath: ['Inventory', 'Persistence'],
      examples: ['persistence.limits']
    },
    {
      syntax: 'persistence.set <field> <value>',
      description: 'Set one world item persistence limit field for playtesting.',
      helpPath: ['Inventory', 'Persistence'],
      examples: ['persistence.set maxLoosePerChunk 12', 'persistence.set looseMaxAgeMs 60000']
    },
    {
      syntax: 'persistence.save <name>',
      description: 'Save persistent containers snapshot to localStorage (loose drops are excluded).',
      helpPath: ['Inventory', 'Persistence'],
      examples: ['persistence.save phase8test']
    },
    {
      syntax: 'persistence.load <name>',
      description: 'Load persistent containers snapshot from localStorage.',
      helpPath: ['Inventory', 'Persistence'],
      examples: ['persistence.load phase8test']
    },
    {
      syntax: 'part.get <slot>',
      description: 'Inspect placeholder part state by slot, integrity, stats, or state.',
      helpPath: ['Gameplay', 'Session'],
      examples: ['part.get all', 'part.get Movement stats', 'part.get LeftHand integrity']
    },
    {
      syntax: 'player.set <field> <value>',
      description: 'Set ticket-focused player values: heat, energy, aggregate placeholder weight, and debug toggles.',
      helpPath: ['Player', 'Vitals'],
      examples: ['player.set heat 85', 'player.set energy 600', 'player.set infiniteHp on', 'player.set infiniteEp off', 'player.set infiniteCooling on', 'player.set weightless on']
    },
    {
      syntax: 'ghost mode on|off',
      description: 'Toggle collision bypass for player movement and dashes.',
      helpPath: ['Player', 'Cheats'],
      examples: ['ghost mode on', 'ghost mode off']
    },
    {
      syntax: 'god mode on|off',
      description: 'Toggle all infinite player states (HP, EP, and cooling) together.',
      helpPath: ['Player', 'Cheats'],
      examples: ['god mode on', 'god mode off']
    },
    {
      syntax: 'part.set <slot> <action>',
      description: 'Set part integrity or force slot state online/offline.',
      helpPath: ['Gameplay', 'Session'],
      examples: ['part.set LeftHand integrity 0', 'part.set Movement online', 'part.set Generator offline']
    },
    {
      syntax: 'part.attach <partId> <slot>',
      description: 'Attach a placeholder part identifier to the specified slot (Movement infers mobility by partId text).',
      helpPath: ['Gameplay', 'Session'],
      examples: [
        'part.attach Wheels Movement',
        'part.attach basic.jetpack Utility2',
        'part.attach basic.rotor.basic Utility2',
        'part.attach basic.rotor.dual Utility2',
        'part.attach basic.rotor.tri Utility2'
      ]
    },
    {
      syntax: 'part.detach <slot>',
      description: 'Detach the slot and revert it to a placeholder part entry.',
      helpPath: ['Gameplay', 'Session']
    },
    {
      syntax: 'player.damage <amount> <type>',
      description: 'Apply direct player damage for combat testing.',
      helpPath: ['Gameplay', 'Session'],
      examples: ['player.damage 25 physical', 'player.damage 40 energy']
    },
    {
      syntax: 'player.stagger',
      description: 'Trigger the stagger test hook (placeholder until stagger pipeline is integrated).',
      helpPath: ['Gameplay', 'Session']
    },
    {
      syntax: 'player.overheat',
      description: 'Set the player heat value to max.',
      helpPath: ['Gameplay', 'Session']
    },
    {
      syntax: 'player.shutdown',
      description: 'Force player shutdown behavior for testing.',
      helpPath: ['Gameplay', 'Session']
    },
    {
      syntax: 'kill all',
      description: 'Remove all hostile entities and active projectiles.',
      helpPath: ['Enemies', 'Spawning']
    },
    {
      syntax: 'time.scale <value>',
      description: 'Scale simulation time from 0.00 to 4.00.',
      helpPath: ['Gameplay', 'Session']
    },
    {
      syntax: 'ai.enable',
      description: 'Enable AI simulation steps.',
      helpPath: ['Gameplay', 'Session']
    },
    {
      syntax: 'ai.disable',
      description: 'Disable AI simulation steps.',
      helpPath: ['Gameplay', 'Session']
    },
    {
      syntax: 'physics.debug on|off',
      description: 'Toggle placeholder physics debug flag.',
      helpPath: ['Gameplay', 'Session']
    },
    {
      syntax: 'audio.debug on|off',
      description: 'Toggle placeholder audio debug flag.',
      helpPath: ['Audio', 'Mix']
    },
    {
      syntax: 'events.debug on|off',
      description: 'Toggle placeholder event debug flag.',
      helpPath: ['Console', 'Utility']
    },
    {
      syntax: 'stream',
      description: 'Report terrain generation, loaded collision data, queued work and evictions.',
      helpPath: ['Console', 'Utility']
    }, // end streaming help
    {
      syntax: 'graphics [audio|minimal|low|standard|enhanced]',
      description: 'Show or save graphics quality. Audio skips WebGL. Minimal and low reduce resolution and tree detail. Standard caps at 1080p. Enhanced supports high DPI.',
      helpPath: ['Console', 'Utility']
    }, // end graphics help
    {
      syntax: 'diagnostics.mode on|off',
      description: 'Enable or disable diagnostics logging and pause-tab output.',
      helpPath: ['Console', 'Utility']
    },
    {
      syntax: 'diagnostics.effects on|off',
      description: 'Control logging for part effect modifier diagnostics.',
      helpPath: ['Console', 'Utility']
    },
    {
      syntax: 'diagnostics.status',
      description: 'Show diagnostics mode state and current log size.',
      helpPath: ['Console', 'Utility']
    },
    {
      syntax: 'diagnostics.clear',
      description: 'Clear diagnostics history in the pause Diagnostics tab.',
      helpPath: ['Console', 'Utility']
    },
    {
      syntax: 'save.build <name>',
      description: 'Save a local build snapshot in browser storage.',
      helpPath: ['Console', 'Utility']
    },
    {
      syntax: 'load.build <name>',
      description: 'Load a previously saved local build snapshot.',
      helpPath: ['Console', 'Utility']
    },
    {
      syntax: 'reset.build',
      description: 'Reset build snapshot values to placeholder defaults.',
      helpPath: ['Console', 'Utility']
    },
    {
      syntax: 'tp(x, y, z)',
      description: 'Teleport to centered coordinates where +X is east and +Y is north.',
      helpPath: ['Player', 'Position'],
      aliases: ['teleport'],
      examples: ['tp(100, 220, 0)', 'tp -40 15', 'teleport(0, 0, 0)']
    },
    {
      syntax: 'pause',
      description: 'Pause the game and keep the console open.',
      helpPath: ['Gameplay', 'Session']
    },
    {
      syntax: 'resume',
      description: 'Resume gameplay and close the console.',
      helpPath: ['Gameplay', 'Session']
    },
    {
      syntax: 'close',
      description: 'Close the console and return to the previous pause state.',
      helpPath: ['Gameplay', 'Session']
    },
    {
      syntax: 'clear',
      description: 'Clear the console output buffer.',
      helpPath: ['Console', 'Utility']
    }
  ]

  const getSortedBindingPaths = (prefix = ''): string[] => Object.keys(getConsoleBindings())
    .filter((path) => path.startsWith(prefix))
    .sort((left, right) => left.localeCompare(right))

  const topLevelHelpCategories: Array<{ title: string; description: string }> = [
    { title: 'Audio', description: 'Audio mix, categories, and assist settings.' },
    { title: 'Gameplay', description: 'Session control and gameplay-wide settings.' },
    { title: 'Inventory', description: 'Cargo and item stack inspection/editing commands.' },
    { title: 'Player', description: 'Player position, view, and flight controls.' },
    { title: 'Weapon', description: 'Weapon combat and lock-on tuning.' },
    { title: 'Enemies', description: 'Enemy-related commands.' },
    { title: 'Environment', description: 'Shared world and environment settings.' },
    { title: 'Console', description: 'Developer console reference and editing commands.' }
  ]

  let helpMenuSelectionPath: number[] | null = null

  const createHelpLeafForBinding = (path: string, binding: DeveloperConsoleBinding): DeveloperConsoleHelpNode => {
    const currentValue = binding.get()
    const lines = [
      `Binding: ${path}`,
      `Description: ${binding.description}`,
      'Syntax:',
      `  get ${path}`
    ]

    if (binding.set) {
      lines.push(`  set ${path} <value>`)
    } // end if binding is writable

    if (binding.set && typeof currentValue === 'boolean') {
      lines.push(`  toggle ${path}`)
    } // end if binding can be toggled

    lines.push(`Current value: ${formatConsoleValue(currentValue)}`)
    lines.push(`Writable: ${binding.set ? 'true' : 'false'}`)

    return {
      title: path,
      lines
    }
  } // end function createHelpLeafForBinding

  const createHelpLeafForCommand = (entry: DeveloperConsoleCommandHelp): DeveloperConsoleHelpNode => {
    const lines = [
      `Syntax: ${entry.syntax}`,
      `Description: ${entry.description}`
    ]

    if (entry.aliases && entry.aliases.length > 0) {
      lines.push(`Aliases: ${entry.aliases.join(', ')}`)
    } // end if command has aliases

    if (entry.examples && entry.examples.length > 0) {
      lines.push('Examples:')
      for (const example of entry.examples) {
        lines.push(`  ${example}`)
      } // end for each example
    } // end if command has examples

    return {
      title: entry.syntax,
      lines
    }
  } // end function createHelpLeafForCommand

  const sortHelpNode = (node: DeveloperConsoleHelpNode): void => {
    if (!node.children || node.children.length === 0) {
      return
    } // end if node has no children to sort

    node.children.sort((left, right) => left.title.localeCompare(right.title))
    for (const child of node.children) {
      sortHelpNode(child)
    } // end for each child node
  } // end function sortHelpNode

  const getOrCreateHelpCategoryNode = (
    node: DeveloperConsoleHelpNode,
    title: string,
    description?: string
  ): DeveloperConsoleHelpNode => {
    if (!node.children) {
      node.children = []
    } // end if node needs child list

    let child = node.children.find((entry) => entry.title === title && entry.lines === undefined)
    if (!child) {
      child = { title, description, children: [] }
      node.children.push(child)
    } else if (description && !child.description) {
      child.description = description
    } // end if child existed without description

    return child
  } // end function getOrCreateHelpCategoryNode

  const buildHelpTree = (): DeveloperConsoleHelpNode => {
    const root: DeveloperConsoleHelpNode = {
      title: 'Help',
      children: topLevelHelpCategories.map((category) => ({
        title: category.title,
        description: category.description,
        children: []
      }))
    }

    const bindings = getConsoleBindings()
    for (const [path, binding] of Object.entries(bindings)) {
      let currentNode = getOrCreateHelpCategoryNode(root, binding.helpPath[0] ?? 'Console')
      for (let index = 1; index < binding.helpPath.length; index += 1) {
        currentNode = getOrCreateHelpCategoryNode(currentNode, binding.helpPath[index] ?? 'General')
      } // end for each binding help segment
      currentNode.children ??= []
      currentNode.children.push(createHelpLeafForBinding(path, binding))
    } // end for each binding

    for (const entry of commandHelp) {
      let currentNode = getOrCreateHelpCategoryNode(root, entry.helpPath[0] ?? 'Console')
      for (let index = 1; index < entry.helpPath.length; index += 1) {
        currentNode = getOrCreateHelpCategoryNode(currentNode, entry.helpPath[index] ?? 'General')
      } // end for each command help segment
      currentNode.children ??= []
      currentNode.children.push(createHelpLeafForCommand(entry))
    } // end for each command help entry

    for (const child of root.children ?? []) {
      sortHelpNode(child)
    } // end for each top-level category

    return root
  } // end function buildHelpTree

  const getHelpNodeBySelectionPath = (selectionPath: number[]): DeveloperConsoleHelpNode | null => {
    let currentNode: DeveloperConsoleHelpNode | null = buildHelpTree()
    for (const selectionIndex of selectionPath) {
      const children: DeveloperConsoleHelpNode[] = currentNode?.children ?? []
      const nextNode: DeveloperConsoleHelpNode | undefined = children[selectionIndex]
      if (!nextNode) {
        return null
      } // end if invalid selection index
      currentNode = nextNode
    } // end for each selection path index
    return currentNode
  } // end function getHelpNodeBySelectionPath

  const formatHelpMenuLines = (selectionPath: number[] = []): string[] => {
    const node = getHelpNodeBySelectionPath(selectionPath)
    if (!node) {
      helpMenuSelectionPath = []
      return ['Help navigation reset.', 'Select one of these help categories:', ...((buildHelpTree().children ?? []).map((child, index) => `${index + 1}. ${child.title}`))]
    } // end if current help node could not be resolved

    const children = node.children ?? []
    const isRoot = selectionPath.length === 0
    const lines: string[] = []

    if (isRoot) {
      lines.push('Select one of these help categories:')
      lines.push(...children.map((child, index) => `${index + 1}. ${child.title}`))
      lines.push('Enter a number to open that help category.')
      return lines
    } // end if root menu requested

    lines.push(`Showing help for ${node.title}.`)
    if (node.description) {
      lines.push(node.description)
    } // end if node has description

    if (children.length > 0) {
      lines.push(`Select a subcategory for ${node.title}:`)
      lines.push(...children.map((child, index) => `${index + 1}. ${child.title}`))
    } else if (node.lines && node.lines.length > 0) {
      lines.push(...node.lines)
    } else {
      lines.push('No detailed help is available for this item yet.')
    } // end if node is a category or leaf

    lines.push('0. Back')
    lines.push('Type help to return to the top help categories.')
    return lines
  } // end function formatHelpMenuLines

  const findCommandHelpEntry = (topic: string): DeveloperConsoleCommandHelp | undefined => {
    const normalizedTopic = topic.trim().toLowerCase()
    return commandHelp.find((entry) => {
      const commandName = (entry.syntax.split(' ')[0] ?? '').toLowerCase()
      if (commandName === normalizedTopic) {
        return true
      } // end if topic matches primary command name
      return (entry.aliases ?? []).some((alias) => alias.toLowerCase() === normalizedTopic)
    })
  } // end function findCommandHelpEntry

  const findHelpNodeByTitle = (
    node: DeveloperConsoleHelpNode,
    query: string,
    path: number[] = []
  ): { path: number[]; node: DeveloperConsoleHelpNode } | null => {
    if (node.title.toLowerCase() === query.toLowerCase()) {
      return { path, node }
    } // end if node title matches query

    for (let index = 0; index < (node.children ?? []).length; index += 1) {
      const child = node.children?.[index]
      if (!child) {
        continue
      } // end if child missing
      const match = findHelpNodeByTitle(child, query, [...path, index])
      if (match) {
        return match
      } // end if child subtree matched
    } // end for each child

    return null
  } // end function findHelpNodeByTitle

  const getDirectHelpLines = (topic: string): string[] => {
    const normalizedTopic = topic.trim()
    const bindings = getConsoleBindings()
    const binding = bindings[normalizedTopic]
    if (binding) {
      return createHelpLeafForBinding(normalizedTopic, binding).lines ?? [`No help found for "${normalizedTopic}".`]
    } // end if topic matched binding path

    const command = findCommandHelpEntry(normalizedTopic)
    if (command) {
      return createHelpLeafForCommand(command).lines ?? [`No help found for "${normalizedTopic}".`]
    } // end if topic matched command

    const tree = buildHelpTree()
    const categoryMatch = findHelpNodeByTitle(tree, normalizedTopic)
    if (categoryMatch) {
      helpMenuSelectionPath = categoryMatch.path
      return formatHelpMenuLines(categoryMatch.path)
    } // end if topic matched help category or leaf title

    return [`No help found for "${normalizedTopic}".`]
  } // end function getDirectHelpLines

  const navigateHelpMenuSelection = (rawSelection: string): string[] | null => {
    if (helpMenuSelectionPath === null) {
      return null
    } // end if help menu is not active

    if (!/^\d+$/.test(rawSelection.trim())) {
      return null
    } // end if input is not a numeric selection

    const selection = Number(rawSelection.trim())
    if (!Number.isInteger(selection)) {
      return null
    } // end if selection is not an integer

    if (selection === 0) {
      helpMenuSelectionPath = helpMenuSelectionPath.length > 0 ? helpMenuSelectionPath.slice(0, -1) : []
      return formatHelpMenuLines(helpMenuSelectionPath)
    } // end if navigating back

    const currentNode = getHelpNodeBySelectionPath(helpMenuSelectionPath)
    const children = currentNode?.children ?? []
    const nextNode = children[selection - 1]
    if (!nextNode) {
      return [`Invalid help selection: ${selection}.`, ...formatHelpMenuLines(helpMenuSelectionPath)]
    } // end if user selected out-of-range option

    helpMenuSelectionPath = [...helpMenuSelectionPath, selection - 1]
    return formatHelpMenuLines(helpMenuSelectionPath)
  } // end function navigateHelpMenuSelection

  let devConsole: ReturnType<typeof createDeveloperConsole> | null = null

  const closeDeveloperConsole = async (
    resumeGameplay: boolean = consoleResumeOnClose,
    options?: { showPauseOverlayOnClose?: boolean }
  ): Promise<void> => {
    if (!isConsoleOpen) {
      return
    } // end if console already closed

    isConsoleOpen = false
    devConsole?.close()
    accessibilityModeManager.closeMenu('devConsoleOverlay')
    const shouldResume = resumeGameplay
    const showPauseOverlayOnClose = options?.showPauseOverlayOnClose !== false
    consoleResumeOnClose = false
    if (shouldResume) {
      await resumeGame()
      return
    } // end if gameplay should resume after closing console

    if (showPauseOverlayOnClose) {
      setPauseOverlayVisible(true)
      if (resumeButtonElement instanceof HTMLButtonElement) {
        resumeButtonElement.focus()
      } // end if pause menu should regain focus
    }
  } // end function closeDeveloperConsole

  const openDeveloperConsole = async (): Promise<void> => {
    if (isConsoleOpen || isEditorModalOpen || isWeaponEditorOpen) {
      return
    } // end if another modal already owns input focus

    closeGarageModals()

    await audio.ensureAudio()

    if (!isPaused) {
      consoleResumeOnClose = true
      await enterPausedState(false)
    } else {
      consoleResumeOnClose = false
      setPauseOverlayVisible(false)
    } // end if console opened from active gameplay or pause menu

    isConsoleOpen = true
    helpMenuSelectionPath = null
    devConsole?.open()
    accessibilityModeManager.openMenu('devConsoleOverlay')
    devConsole?.setStatus(consoleResumeOnClose
      ? 'PAUSED FOR CONSOLE | ENTER: RUN | TAB: COMPLETE | ESC OR `: RESUME'
      : 'PAUSE MENU HELD | ENTER: RUN | TAB: COMPLETE | ESC OR `: RETURN')
  } // end function openDeveloperConsole

  const centerDebugGridAtPlayer = (requestedCoverageMeters?: number): { coverage: number; centerX: number; centerY: number } => {
    const coverage = Math.max(1, Math.round(requestedCoverageMeters ?? devGridCoverageMeters ?? DEBUG_GRID_DEFAULT_COVERAGE_METERS))
    devGridCoverageMeters = coverage
    devGridCenterX = player.x
    devGridCenterY = player.y
    threeRenderer.setDebugGrid(devGridCenterX, devGridCenterY, devGridCoverageMeters)
    devGridEnabled = true
    return {
      coverage: devGridCoverageMeters,
      centerX: devGridCenterX,
      centerY: devGridCenterY
    }
  } // end function centerDebugGridAtPlayer

  const executeDeveloperCommand = async (commandLine: string): Promise<string[]> => {
    const helpSelectionLines = navigateHelpMenuSelection(commandLine)
    if (helpSelectionLines !== null) {
      return helpSelectionLines
    } // end if command line selected an active help menu item

    const tokens = tokenizeCommandLine(commandLine)
    if (tokens.length === 0) {
      return []
    } // end if no tokens produced

    const commandToken = (tokens[0] ?? '').toLowerCase()
    const command = commandToken.startsWith('tp(')
      ? 'tp'
      : commandToken.startsWith('teleport(')
        ? 'teleport'
        : commandToken
    const args = tokens.slice(1)
    const bindings = getConsoleBindings()
    const deprecatedBindingWarnings: Record<string, string> = {
      'weapon.lockOnWindowWidthPercent': 'weapon.lockOnWindowWidthPercent is deprecated. Use weapon.horizontalLockAngle instead.',
      'weapon.lockOnWindowHeightPercent': 'weapon.lockOnWindowHeightPercent is deprecated. Use weapon.verticalLockAngle instead.'
    }
    const normalizedCommand = commandLine.trim().replace(/\s+/g, ' ').toLowerCase()

    const getTargetLayoutExpressionMatch = commandLine.trim().match(/^getTargetLayout\s*\(\s*\{\s*layoutId\s*:\s*['\"]([A-Za-z-]+)['\"]\s*}\s*\)\s*$/)
    if (getTargetLayoutExpressionMatch) {
      const requestedLayoutId = getTargetLayoutExpressionMatch[1] as TargetLayoutId
      const entity: TargetLayoutEntity = { layoutId: requestedLayoutId }
      const layout = getTargetLayout(entity)
      if (layout === null) {
        throw new Error(`Unknown layoutId: ${requestedLayoutId}`)
      } // end if layout id invalid

      const exposedNodes = getExposedSubsystems(entity)
      const fallbackNode = getFallbackSubsystem(entity)
      const defaultNode = layout.nodes.find((node) => node.nodeId === layout.defaultNode) ?? null
      const rightNeighbor = defaultNode ? getAdjacentSubsystem(entity, defaultNode.nodeId, 'right') : null
      const leftNeighbor = defaultNode ? getAdjacentSubsystem(entity, defaultNode.nodeId, 'left') : null
      const upNeighbor = defaultNode ? getAdjacentSubsystem(entity, defaultNode.nodeId, 'up') : null
      const downNeighbor = defaultNode ? getAdjacentSubsystem(entity, defaultNode.nodeId, 'down') : null

      return [
        `layoutId = ${layout.layoutId}`,
        `nodes = ${layout.nodes.length}`,
        `edges = ${layout.edges.length}`,
        `defaultNode = ${layout.defaultNode}`,
        `fallbackNode = ${fallbackNode?.nodeId ?? 'none'}`,
        `exposed = ${exposedNodes.map((node) => node.nodeId).join(', ')}`,
        `adjacent(default): left=${leftNeighbor?.nodeId ?? 'none'} right=${rightNeighbor?.nodeId ?? 'none'} up=${upNeighbor?.nodeId ?? 'none'} down=${downNeighbor?.nodeId ?? 'none'}`
      ]
    } // end if getTargetLayout expression alias

    if (normalizedCommand === 'list systems') {
      return [
        'systems:',
        `  ai: ${devAiEnabled ? 'enabled' : 'disabled'}`,
        `  physicsDebug: ${devPhysicsDebugEnabled ? 'on' : 'off'}`,
        `  audioDebug: ${devAudioDebugEnabled ? 'on' : 'off'}`,
        `  eventsDebug: ${devEventsDebugEnabled ? 'on' : 'off'}`,
        `  debugGrid: ${devGridEnabled ? `on (${devGridCoverageMeters}m at ${devGridCenterX.toFixed(2)}, ${devGridCenterY.toFixed(2)})` : 'off'}`,
        `  infiniteHp: ${devInfiniteHp ? 'on' : 'off'}`,
        `  infiniteEp: ${devInfiniteEp ? 'on' : 'off'}`,
        `  infiniteCooling: ${devInfiniteCooling ? 'on' : 'off'}`,
        `  ghostMode: ${devGhostMode ? 'on' : 'off'}`,
        `  fpsFlycam: ${isDebugFpsModeEnabled ? 'on' : 'off'}`,
        `  godMode: ${(devInfiniteHp && devInfiniteEp && devInfiniteCooling) ? 'on' : 'off'}`,
        `  timeScale: ${devTimeScale.toFixed(2)}`
      ]
    } // end if list systems command

    if (normalizedCommand === 'list parts') {
      return ['parts:', ...DEV_PART_SLOTS.map((slot) => `  ${formatDevPart(slot)}`)]
    } // end if list parts command

    if (normalizedCommand === 'list slots') {
      return ['slots:', ...DEV_PART_SLOTS.map((slot) => `  ${slot}`)]
    } // end if list slots command

    if (normalizedCommand === 'list weapons') {
      return [
        'weapons:',
        ...weaponLoadout.map((weapon) => `  ${weapon.id} (${weapon.weaponType})${playerWeapon === weapon ? ' [equipped]' : ''}`)
      ]
    } // end if list weapons command

    if (normalizedCommand === 'list enemies') {
      const combatState = getCombatRenderState(combatWorld)
      const counts = getCombatEntityCounts(combatWorld)
      return [
        `enemy count: ${counts.enemies}`,
        ...combatState.tanks.slice(0, 20).map((tank) => `  id:${tank.id} type:${tank.enemyType} hp:${Math.round(tank.health)}/${Math.round(tank.maxHealth)} alive:${tank.alive}`)
      ]
    } // end if list enemies command

    if (normalizedCommand === 'list projectiles') {
      const counts = getCombatEntityCounts(combatWorld)
      return [`projectile count: ${counts.projectiles}`]
    } // end if list projectiles command

    if (normalizedCommand === 'list audio') {
      return [
        `audio.debug = ${devAudioDebugEnabled ? 'on' : 'off'}`,
        `track = ${audio.getMusicTrack()}`,
        `master = ${audio.getVolumeChannel('master').toFixed(2)}`,
        ...audioCategories.map((category) => `  ${category}: enabled=${audio.getCategoryEnabled(category)} volume=${audio.getVolumeChannel(category).toFixed(2)}`)
      ]
    } // end if list audio command

    if (normalizedCommand === 'list timers') {
      if (devTimers.size === 0) {
        return ['timers: none']
      } // end if no tracked timers
      return ['timers:', ...Array.from(devTimers.entries()).map(([name, value]) => `  ${name}=${value.toFixed(3)}`)]
    } // end if list timers command

    if (normalizedCommand === 'list events') {
      return ['events:', `  ${devLastEvent}`]
    } // end if list events command

    if (normalizedCommand === 'list inventory') {
      return ['inventory:', ...getInventorySummaryLines().map((line) => `  ${line}`)]
    } // end if list inventory command

    if (normalizedCommand === 'center grid') {
      const centered = centerDebugGridAtPlayer(devGridCoverageMeters)
      nextEventTag(`Debug grid centered (${centered.coverage}m)`)
      return [
        'grid centered.',
        `coverage = ${centered.coverage}m`,
        `center = (${centered.centerX.toFixed(2)}, ${centered.centerY.toFixed(2)})`
      ]
    } // end if center grid command

    if (normalizedCommand === 'grid off') {
      threeRenderer.clearDebugGrid()
      devGridEnabled = false
      nextEventTag('Debug grid disabled')
      return ['grid off.']
    } // end if grid off command

    if (normalizedCommand === 'grid on' || normalizedCommand.startsWith('grid on ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      let requestedCoverage = devGridCoverageMeters
      if (rawArgs.length >= 3) {
        requestedCoverage = parseFiniteNumber(rawArgs[2] ?? '', 'grid coverage')
      }
      const centered = centerDebugGridAtPlayer(requestedCoverage)
      nextEventTag(`Debug grid enabled (${centered.coverage}m)`)
      return [
        'grid on.',
        `coverage = ${centered.coverage}m`,
        `center = (${centered.centerX.toFixed(2)}, ${centered.centerY.toFixed(2)})`
      ]
    } // end if grid on command

    if (normalizedCommand.startsWith('target.layout ')) {
      const requestedLayoutId = commandLine.trim().split(/\s+/)[1] as TargetLayoutId | undefined
      if (!requestedLayoutId) {
        throw new Error('Usage: target.layout <HumanoidMech|Tank|Helicopter|APC|Drone>')
      } // end if missing layout id

      const entity: TargetLayoutEntity = { layoutId: requestedLayoutId }
      const layout = getTargetLayout(entity)
      if (layout === null) {
        throw new Error(`Unknown layoutId: ${requestedLayoutId}`)
      } // end if layout id invalid

      const exposedNodes = getExposedSubsystems(entity)
      const fallbackNode = getFallbackSubsystem(entity)
      const defaultNode = layout.nodes.find((node) => node.nodeId === layout.defaultNode) ?? null
      const rightNeighbor = defaultNode ? getAdjacentSubsystem(entity, defaultNode.nodeId, 'right') : null
      const leftNeighbor = defaultNode ? getAdjacentSubsystem(entity, defaultNode.nodeId, 'left') : null
      const upNeighbor = defaultNode ? getAdjacentSubsystem(entity, defaultNode.nodeId, 'up') : null
      const downNeighbor = defaultNode ? getAdjacentSubsystem(entity, defaultNode.nodeId, 'down') : null

      return [
        `layoutId = ${layout.layoutId}`,
        `nodes = ${layout.nodes.length}`,
        `edges = ${layout.edges.length}`,
        `defaultNode = ${layout.defaultNode}`,
        `fallbackNode = ${fallbackNode?.nodeId ?? 'none'}`,
        `exposed = ${exposedNodes.map((node) => node.nodeId).join(', ')}`,
        `adjacent(default): left=${leftNeighbor?.nodeId ?? 'none'} right=${rightNeighbor?.nodeId ?? 'none'} up=${upNeighbor?.nodeId ?? 'none'} down=${downNeighbor?.nodeId ?? 'none'}`
      ]
    } // end if target.layout command

    if (normalizedCommand.startsWith('player.get ')) {
      const mode = normalizedCommand.slice('player.get '.length)
      const targetId = targetLockState.currentTargetId
      const stats = syncAuthoritativeMechStats()
      const weight = stats.totalWeight
      const commandGroundRatedLoad = getDevPartState('Movement')?.ratedLoad ?? 0
      const movementProfile = getCurrentMovementArchetypeProfile()
      const weightTelemetry = getOverencumbranceTelemetry(weight, commandGroundRatedLoad )
      if (mode === 'all') {
        return [
          `position = (${player.x.toFixed(2)}, ${player.y.toFixed(2)}, ${(player.z ?? 0).toFixed(2)})`,
          `velocity = (${devVelocityX.toFixed(2)}, ${devVelocityY.toFixed(2)}, ${devVelocityZ.toFixed(2)})`,
          `stats = hp:${player.hp.toFixed(1)}/${player.maxHp.toFixed(1)} ep:${player.ep.toFixed(1)}/${stats.maxEP.toFixed(1)} heat:${devCurrentHeat.toFixed(1)}/${stats.maxHeat.toFixed(1)} weight:${weight.toFixed(1)} load:${weightTelemetry.state}`,
          `movement = ${getPlayerMovementStateLabel()}`,
          `target = ${targetId === null ? 'none' : String(targetId)}`
        ]
      } // end if player.get all
      if (mode === 'stats') {
        return [
          `hp = ${player.hp.toFixed(1)}/${player.maxHp.toFixed(1)}`,
          `ep = ${player.ep.toFixed(1)}/${stats.maxEP.toFixed(1)}`,
          `heat = ${devCurrentHeat.toFixed(1)}/${stats.maxHeat.toFixed(1)}`,
          `weight = ${weight.toFixed(1)}`,
          `loadRatio = ${weightTelemetry.loadRatio.toFixed(3)}`,
          `loadState = ${weightTelemetry.state}`,
          `PDEF = ${stats.totalPDEF.toFixed(1)}`,
          `EDEF = ${stats.totalEDEF.toFixed(1)}`
        ]
      } // end if player.get stats
      if (mode === 'heat') {
        return [`heat = ${devCurrentHeat.toFixed(1)}/${stats.maxHeat.toFixed(1)}`]
      } // end if player.get heat
      if (mode === 'energy') {
        return [`energy = ${player.ep.toFixed(1)}/${stats.maxEP.toFixed(1)}`]
      } // end if player.get energy
        const groundRatedLoad = getDevPartState('Movement')?.ratedLoad ?? 0
      if (mode === 'weight') {
        return [
          `weight = ${weight.toFixed(1)}`,
          `ratedLoad = ${groundRatedLoad .toFixed(1)}`,
          `loadRatio = ${weightTelemetry.loadRatio.toFixed(3)}`,
          `loadState = ${weightTelemetry.state}`
        ]
      } // end if player.get weight
      if (mode === 'movement') {
        return [`movement = ${getPlayerMovementStateLabel()} flightState:${player.flightState ?? 'grounded'} flying:${!!player.isFlying}`]
      } // end if player.get movement
      if (mode === 'position') {
        return [`position = (${player.x.toFixed(2)}, ${player.y.toFixed(2)}, ${(player.z ?? 0).toFixed(2)})`]
      } // end if player.get position
      if (mode === 'velocity') {
        return [`velocity = (${devVelocityX.toFixed(2)}, ${devVelocityY.toFixed(2)}, ${devVelocityZ.toFixed(2)})`]
      } // end if player.get velocity
      if (mode === 'target') {
        return [`target = ${targetId === null ? 'none' : String(targetId)} subsystem:${targetLockState.selectedSubsystem ?? 'none'}`]
      } // end if player.get target
      throw new Error('Usage: player.get <all|stats|heat|energy|weight|movement|position|velocity|target>')
    } // end if player.get command

    if (normalizedCommand === 'inventory.get' || normalizedCommand.startsWith('inventory.get ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const mode = (rawArgs[1] ?? 'all').toLowerCase()
      if (mode === 'all') {
        return getInventorySummaryLines()
      } // end if inventory.get all
      if (mode === 'weight') {
        return [`inventory.cargoWeight = ${cargoInventory.getCargoWeight().toFixed(2)}kg`]
      } // end if inventory.get weight
      if (mode === 'supplies' || mode === 'resources' || mode === 'parts') {
        const stacks = cargoInventory.getItemsByCategory(mode)
        return [
          `inventory.${mode} = ${stacks.length}`,
          ...formatInventoryStacks(stacks)
        ]
      } // end if inventory.get by category

      const itemId = rawArgs[1] ?? ''
      if (itemId.length <= 0) {
        throw new Error('Usage: inventory.get <all|weight|supplies|resources|parts|itemId>')
      } // end if inventory.get item id missing
      const definition = defaultItemDatabase.getById(itemId)
      if (!definition) {
        throw new Error(`Unknown itemId: ${itemId}`)
      } // end if unknown item id
      const quantity = cargoInventory.getQuantity(itemId)
      const stackWeight = quantity * definition.weightPerUnit
      return [
        `inventory.item = ${itemId}`,
        `name = ${definition.name}`,
        `quantity = ${quantity}`,
        `stackWeight = ${stackWeight.toFixed(2)}kg`
      ]
    } // end if inventory.get command

    if (normalizedCommand.startsWith('inventory.add ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const itemId = rawArgs[1] ?? ''
      const quantity = Math.max(0, Math.floor(parseFiniteNumber(rawArgs[2] ?? '', 'inventory.add quantity')))
      if (itemId.length <= 0 || quantity <= 0) {
        throw new Error('Usage: inventory.add <itemId> <quantity>')
      } // end if inventory.add args invalid
      const definition = defaultItemDatabase.getById(itemId)
      if (!definition) {
        throw new Error(`Unknown itemId: ${itemId}`)
      } // end if inventory.add item unknown

      const nextQuantity = cargoInventory.addItem(itemId, quantity)
      nextEventTag(`Inventory add: ${itemId} +${quantity}`)
      announceInventoryInteraction(`Inventory add ${itemId} plus ${quantity}.`, {
        cuePath: resolveInventoryItemCuePath(itemId),
        speak: true
      })
      return [
        `inventory.add ok: ${itemId} +${quantity}`,
        `quantity = ${nextQuantity}`,
        `cargoWeight = ${cargoInventory.getCargoWeight().toFixed(2)}kg`,
        `ammo.universal = ${getUniversalAmmoResource()}`
      ]
    } // end if inventory.add command

    if (normalizedCommand === 'garage.add' || normalizedCommand.startsWith('garage.add ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const definitionId = rawArgs[1] ?? ''
      const quantityRaw = rawArgs[2]
      const quantity = quantityRaw === undefined
        ? 1
        : Math.max(0, Math.floor(parseFiniteNumber(quantityRaw, 'garage.add quantity')))

      if (definitionId.length <= 0 || quantity <= 0) {
        throw new Error('Usage: garage.add <partDefinitionId> [quantity]')
      }

      const definition = garageStore.getDefinition(definitionId)
      if (!definition) {
        throw new Error(`Unknown partDefinitionId: ${definitionId}`)
      }

      for (let index = 0; index < quantity; index += 1) {
        garageStore.createInstanceFromDefinition(definitionId)
      }

      nextEventTag(`Garage add: ${definitionId} +${quantity}`)
      return [
        `garage.add ok: ${definitionId} +${quantity}`,
        `name = ${definition.name}`,
        `category = ${definition.category}`
      ]
    } // end if garage.add command

    if (normalizedCommand.startsWith('inventory.remove ') || normalizedCommand.startsWith('inventory.drop ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const commandVerb = rawArgs[0]?.toLowerCase() === 'inventory.drop' ? 'drop' : 'remove'
      const itemId = rawArgs[1] ?? ''
      const quantity = Math.max(0, Math.floor(parseFiniteNumber(rawArgs[2] ?? '', `inventory.${commandVerb} quantity`)))
      if (itemId.length <= 0 || quantity <= 0) {
        throw new Error(`Usage: inventory.${commandVerb} <itemId> <quantity>`)
      } // end if inventory.remove/drop args invalid
      if (!defaultItemDatabase.has(itemId)) {
        throw new Error(`Unknown itemId: ${itemId}`)
      } // end if inventory.remove/drop item unknown

      const beforeQuantity = cargoInventory.getQuantity(itemId)
      const dropped = commandVerb === 'drop'
        ? (cargoInventory.dropItem(itemId, quantity)?.quantity ?? 0)
        : Math.max(0, beforeQuantity - cargoInventory.removeItem(itemId, quantity))
      nextEventTag(`Inventory ${commandVerb}: ${itemId} -${dropped}`)
      announceInventoryInteraction(`Inventory ${commandVerb} ${itemId} minus ${dropped}.`, {
        cuePath: resolveInventoryItemCuePath(itemId),
        speak: true
      })
      return [
        `inventory.${commandVerb} ok: ${itemId} -${dropped}`,
        `quantity = ${cargoInventory.getQuantity(itemId)}`,
        `cargoWeight = ${cargoInventory.getCargoWeight().toFixed(2)}kg`,
        `ammo.universal = ${getUniversalAmmoResource()}`
      ]
    } // end if inventory.remove/drop command

    if (normalizedCommand.startsWith('generateforentity ') || normalizedCommand.startsWith('generateforcontainer ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const commandName = (rawArgs[0] ?? '').toLowerCase()
      const tableId = rawArgs[1] ?? ''
      if (tableId.length <= 0) {
        throw new Error(`Usage: ${commandName} <tableId>`)
      } // end if table id missing

      const result = commandName === 'generateforcontainer'
        ? lootGenerator.generateForContainer(tableId)
        : lootGenerator.generateForEntity(tableId)
      nextEventTag(`${commandName}: ${tableId} -> ${result.stacks.length} stacks`)
      return [
        `${commandName} ${tableId}:`,
        `  tableId = ${result.tableId}`,
        `  stacks = ${result.stacks.length}`,
        ...formatInventoryStacks(result.stacks)
      ]
    } // end if loot generation command

    if (normalizedCommand.startsWith('pickup.spawn loose ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const itemId = rawArgs[2] ?? ''
      const quantity = Math.max(0, Math.floor(parseFiniteNumber(rawArgs[3] ?? '', 'pickup.spawn loose quantity')))
      const mode = (rawArgs[4] ?? 'auto').toLowerCase()
      if (!itemId || quantity <= 0) {
        throw new Error('Usage: pickup.spawn loose <itemId> <quantity> [auto|manual] [x, y, z]')
      } // end if pickup.spawn loose args invalid
      if (!defaultItemDatabase.has(itemId)) {
        throw new Error(`Unknown itemId: ${itemId}`)
      } // end if pickup.spawn loose item unknown

      const autoPickup = mode !== 'manual'
      // Coords start at index 5 (after: command itemId quantity mode)
      const coords = parseSpawnCoords(rawArgs, 5) ?? { x: player.x, y: player.y, z: player.z ?? 0 }
      const pickup = pickupSystem.spawnLoosePickup({
        position: coords,
        itemId,
        quantity,
        autoPickup,
        label: autoPickup ? 'Auto Pickup' : 'Manual Pickup'
      })
      nextEventTag(`Spawned loose pickup ${pickup.id} (${itemId} x${quantity}, ${autoPickup ? 'auto' : 'manual'})`)
      announceInventoryInteraction(
        autoPickup
          ? `Spawned auto pickup ${itemId} quantity ${quantity}.`
          : `Spawned manual pickup ${itemId} quantity ${quantity}.`,
        { cuePath: resolveInventoryItemCuePath(itemId), speak: true }
      )
      return [
        `pickup.spawn loose ok: ${pickup.id}`,
        `item = ${itemId} qty = ${quantity}`,
        `mode = ${autoPickup ? 'auto' : 'manual'}`
      ]
    } // end if pickup.spawn loose command

    if (normalizedCommand.startsWith('pickup.spawn container ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const tableId = rawArgs[2] ?? ''
      if (!tableId) {
        throw new Error('Usage: pickup.spawn container <tableId> [x, y, z]')
      } // end if pickup.spawn container table missing

      const coords = parseSpawnCoords(rawArgs, 3) ?? { x: player.x, y: player.y, z: player.z ?? 0 }
      const container = pickupSystem.spawnContainerFromLootTable({
        position: coords,
        tableId,
        type: 'container',
        origin: 'runtime',
        name: `Container ${tableId}`
      })
      nextEventTag(`Spawned loot container ${container.id} (${tableId})`)
      announceInventoryInteraction(`Spawned container ${tableId}.`, {
        cuePath: INVENTORY_AUDIO_CUE_PATHS.industrial,
        speak: true
      })
      return [
        `pickup.spawn container ok: ${container.id}`,
        `table = ${tableId}`,
        `stacks = ${container.items.length}`,
        ...formatInventoryStacks(container.items)
      ]
    } // end if pickup.spawn container command

    if (normalizedCommand.startsWith('pickup.spawn static ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const tableId = rawArgs[2] ?? ''
      if (!tableId) {
        throw new Error('Usage: pickup.spawn static <tableId> [x, y, z]')
      } // end if pickup.spawn static table missing

      const coords = parseSpawnCoords(rawArgs, 3) ?? { x: player.x, y: player.y, z: player.z ?? 0 }
      const container = pickupSystem.spawnContainerFromLootTable({
        position: coords,
        tableId,
        type: 'container',
        origin: 'static',
        name: `Static ${tableId}`,
        rarityPriority: 3,
        isPersistent: true,
        autoRemoveWhenEmpty: false,
        audioCueId: 'container.static'
      })
      nextEventTag(`Spawned static container ${container.id} (${tableId})`)
      announceInventoryInteraction(`Spawned static container ${tableId}.`, {
        cuePath: INVENTORY_AUDIO_CUE_PATHS.industrial,
        speak: true
      })
      return [
        `pickup.spawn static ok: ${container.id}`,
        `origin = ${container.origin} persistent = ${container.isPersistent}`,
        `rarityPriority = ${container.rarityPriority} autoRemoveWhenEmpty = ${container.autoRemoveWhenEmpty}`,
        `audioCueId = ${container.audioCueId ?? 'none'}`,
        ...formatInventoryStacks(container.items)
      ]
    } // end if pickup.spawn static command

    if (normalizedCommand.startsWith('pickup.spawn runtime ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const tableId = rawArgs[2] ?? ''
      if (!tableId) {
        throw new Error('Usage: pickup.spawn runtime <tableId> [x, y, z]')
      } // end if pickup.spawn runtime table missing

      const coords = parseSpawnCoords(rawArgs, 3) ?? { x: player.x, y: player.y, z: player.z ?? 0 }
      const container = pickupSystem.spawnContainerFromLootTable({
        position: coords,
        tableId,
        type: 'container',
        origin: 'runtime',
        name: `Runtime ${tableId}`,
        rarityPriority: 1,
        isPersistent: false,
        autoRemoveWhenEmpty: true,
        audioCueId: 'container.runtime'
      })
      nextEventTag(`Spawned runtime container ${container.id} (${tableId})`)
      announceInventoryInteraction(`Spawned runtime container ${tableId}.`, {
        cuePath: INVENTORY_AUDIO_CUE_PATHS.industrial,
        speak: true
      })
      return [
        `pickup.spawn runtime ok: ${container.id}`,
        `origin = ${container.origin} persistent = ${container.isPersistent}`,
        `rarityPriority = ${container.rarityPriority} autoRemoveWhenEmpty = ${container.autoRemoveWhenEmpty}`,
        `audioCueId = ${container.audioCueId ?? 'none'}`,
        ...formatInventoryStacks(container.items)
      ]
    } // end if pickup.spawn runtime command

    if (normalizedCommand.startsWith('pickup.spawn wreck ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const tableId = rawArgs[2] ?? ''
      if (!tableId) {
        throw new Error('Usage: pickup.spawn wreck <tableId> [x, y, z]')
      } // end if pickup.spawn wreck table missing

      const coords = parseSpawnCoords(rawArgs, 3) ?? { x: player.x, y: player.y, z: player.z ?? 0 }
      const wreck = pickupSystem.spawnWreckFromEntityLoot({
        position: coords,
        tableId,
        type: 'wreck',
        origin: 'runtime',
        name: `Wreck ${tableId}`,
        rarityPriority: 2,
        isPersistent: false,
        autoRemoveWhenEmpty: true,
        audioCueId: 'container.wreck'
      })
      nextEventTag(`Spawned wreck container ${wreck.id} (${tableId})`)
      announceInventoryInteraction(`Spawned wreck container ${tableId}.`, {
        cuePath: INVENTORY_AUDIO_CUE_PATHS.industrial,
        speak: true
      })
      return [
        `pickup.spawn wreck ok: ${wreck.id}`,
        `table = ${tableId}`,
        `stacks = ${wreck.items.length}`,
        ...formatInventoryStacks(wreck.items)
      ]
    } // end if pickup.spawn wreck command

    if (normalizedCommand === 'pickup.scan') {
      const update = pickupSystem.updatePlayerPresence({
        x: player.x,
        y: player.y,
        z: player.z ?? 0
      })
      return [
        'pickup.scan:',
        `  autoCollected = ${update.autoCollected.length}`,
        ...formatInventoryStacks(update.autoCollected),
        `  prompt = ${update.prompt?.text ?? 'none'}`,
        `  accessiblePrompt = ${update.prompt?.accessibilityText ?? 'none'}`
      ]
    } // end if pickup.scan command

    if (normalizedCommand === 'pickup.interact') {
      const result = pickupSystem.interactNearest({
        x: player.x,
        y: player.y,
        z: player.z ?? 0
      })
      if (!result) {
        return ['pickup.interact: no interactable pickup in range.']
      } // end if no interaction target
      nextEventTag(`Pickup interaction ${result.sourceType}:${result.sourceId}`)
      if (result.sourceType === 'loose' && result.collected.length > 0) {
        const pickupSpeech = formatStacksForPickupSpeech(result.collected)
        announceInventoryInteraction(pickupSpeech || 'Pickup complete.', {
          cuePath: result.collected.map((stack) => resolveInventoryItemCuePath(stack.itemId)),
          forceCue: true,
          speak: true
        })
      } else {
        announceInventoryInteraction(`Pickup interaction complete for ${result.sourceType}.`, {
          cuePath: INVENTORY_AUDIO_CUE_PATHS.industrial,
          speak: true
        })
      }
      return [
        `pickup.interact ok: ${result.sourceType}:${result.sourceId}`,
        `collected = ${result.collected.length}`,
        ...formatInventoryStacks(result.collected),
        ...getInventorySummaryLines()
      ]
    } // end if pickup.interact command

    if (normalizedCommand === 'pickup.container.list') {
      const containers = pickupSystem.listContainers()
      if (containers.length <= 0) {
        return ['pickup.container.list: no active containers.']
      } // end if no containers exist
      return [
        `pickup.container.list: ${containers.length} container(s)`,
        ...containers.flatMap((container) => {
          return [
            `  ${container.id} name:${container.name} type:${container.type} origin:${container.origin}`,
            `    persistent:${container.isPersistent} rarityPriority:${container.rarityPriority} autoRemove:${container.autoRemoveWhenEmpty} audioCueId:${container.audioCueId ?? 'none'}`,
            ...formatInventoryStacks(container.items).map((line) => `    ${line.trimStart()}`)
          ]
        })
      ]
    } // end if pickup.container.list command

    if (normalizedCommand.startsWith('pickup.container.take ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const containerId = rawArgs[1] ?? ''
      const itemId = rawArgs[2] ?? ''
      const quantity = Math.max(0, Math.floor(parseFiniteNumber(rawArgs[3] ?? '', 'pickup.container.take quantity')))
      if (!containerId || !itemId || quantity <= 0) {
        throw new Error('Usage: pickup.container.take <containerId> <itemId> <quantity>')
      } // end if pickup.container.take args invalid

      const result = pickupSystem.lootContainerItem(containerId, itemId, quantity)
      if (!result) {
        return [`pickup.container.take: container ${containerId} was not found or item is invalid.`]
      } // end if container/item target invalid
      nextEventTag(`Container partial loot ${containerId} ${itemId} x${quantity}`)
      announceInventoryInteraction(`Container loot ${itemId} quantity ${quantity}.`, {
        cuePath: resolveInventoryItemCuePath(itemId),
        speak: true
      })
      return [
        `pickup.container.take ok: ${containerId}`,
        `removed = ${result.removed ? 'yes' : 'no'}`,
        `collected = ${result.collected.length}`,
        ...formatInventoryStacks(result.collected),
        `remainingStacks = ${result.remainingStacks.length}`,
        ...formatInventoryStacks(result.remainingStacks),
        ...getInventorySummaryLines()
      ]
    } // end if pickup.container.take command

    if (normalizedCommand.startsWith('pickup.container.takeall ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const containerId = rawArgs[1] ?? ''
      if (!containerId) {
        throw new Error('Usage: pickup.container.takeall <containerId>')
      } // end if pickup.container.takeall args invalid

      const result = pickupSystem.lootContainerAll(containerId)
      if (!result) {
        return [`pickup.container.takeall: container ${containerId} was not found.`]
      } // end if container target invalid
      nextEventTag(`Container take all ${containerId}`)
      announceInventoryInteraction('Container looted completely.', {
        cuePath: INVENTORY_AUDIO_CUE_PATHS.industrial,
        speak: true
      })
      return [
        `pickup.container.takeall ok: ${containerId}`,
        `removed = ${result.removed ? 'yes' : 'no'}`,
        `collected = ${result.collected.length}`,
        ...formatInventoryStacks(result.collected),
        ...getInventorySummaryLines()
      ]
    } // end if pickup.container.takeall command

    if (normalizedCommand === 'persistence.chunks') {
      const chunkSummaries = worldItemPersistence.getChunkSummaries()
      if (chunkSummaries.length <= 0) {
        return ['persistence.chunks: no tracked world items.']
      } // end if no chunk summaries exist
      return [
        `persistence.chunks: ${chunkSummaries.length} chunk(s)`,
        ...chunkSummaries.map((entry) => `  chunk ${entry.chunkKey} loose=${entry.looseCount} containers=${entry.containerCount}`)
      ]
    } // end if persistence.chunks command

    if (normalizedCommand === 'persistence.cleanup') {
      const result = worldItemPersistence.cleanup()
      nextEventTag(`Persistence cleanup removed loose:${result.removedLooseIds.length} containers:${result.removedContainerIds.length}`)
      return [
        'persistence.cleanup:',
        `  loose ${result.looseBefore} -> ${result.looseAfter} removed=${result.removedLooseIds.length}`,
        `  containers ${result.containersBefore} -> ${result.containersAfter} removed=${result.removedContainerIds.length}`
      ]
    } // end if persistence.cleanup command

    if (normalizedCommand === 'persistence.limits') {
      const limits = worldItemPersistence.getLimits()
      return [
        'persistence.limits:',
        ...Object.entries(limits).map(([key, value]) => `  ${key} = ${String(value)}`)
      ]
    } // end if persistence.limits command

    if (normalizedCommand.startsWith('persistence.set ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const key = rawArgs[1] ?? ''
      const rawValue = rawArgs[2] ?? ''
      if (!key || !rawValue) {
        throw new Error('Usage: persistence.set <field> <value>')
      } // end if persistence.set args invalid

      const value = parseFiniteNumber(rawValue, `persistence.set ${key}`)
      const nextLimits = worldItemPersistence.setLimits({ [key]: value } as {
        chunkSizeMeters?: number
        maxLoosePerChunk?: number
        maxContainersPerChunk?: number
        maxLooseGlobal?: number
        maxContainersGlobal?: number
        looseMaxAgeMs?: number
        containerMaxAgeMs?: number
        rareItemMinRarity?: number
      })
      return [
        `persistence.set ok: ${key} = ${value}`,
        ...Object.entries(nextLimits).map(([entryKey, entryValue]) => `  ${entryKey} = ${String(entryValue)}`)
      ]
    } // end if persistence.set command

    if (normalizedCommand.startsWith('persistence.save ')) {
      const name = commandLine.trim().slice('persistence.save '.length).trim()
      if (!name) {
        throw new Error('Usage: persistence.save <name>')
      } // end if persistence save name missing

      const snapshot = worldItemPersistence.createSnapshot(Date.now())
      localStorage.setItem(`mech.world.persistence.${name}`, JSON.stringify(snapshot))
      return [
        `persistence.save ok: ${name}`,
        `  version = ${snapshot.version}`,
        `  persistentContainers = ${snapshot.containers.length}`,
        '  looseRuntimeDropsPersisted = 0'
      ]
    } // end if persistence.save command

    if (normalizedCommand.startsWith('persistence.load ')) {
      const name = commandLine.trim().slice('persistence.load '.length).trim()
      if (!name) {
        throw new Error('Usage: persistence.load <name>')
      } // end if persistence load name missing

      const rawSnapshot = localStorage.getItem(`mech.world.persistence.${name}`)
      if (!rawSnapshot) {
        throw new Error(`No persistence snapshot saved with name "${name}".`)
      } // end if persistence snapshot missing

      const snapshot = JSON.parse(rawSnapshot) as {
        version?: number
        savedAtMs?: number
        containers?: Array<{
          id: string
          name: string
          type: 'container' | 'wreck' | 'corpse'
          origin: 'static' | 'runtime'
          position: { x: number; y: number; z: number }
          interactionRadius: number
          items: Array<{ itemId: string; quantity: number }>
          rarityPriority: number
          isPersistent: boolean
          autoRemoveWhenEmpty: boolean
          audioCueId?: string
        }>
      }

      const loaded = worldItemPersistence.loadSnapshot({
        version: snapshot.version === 1 ? 1 : 1,
        savedAtMs: Number(snapshot.savedAtMs ?? Date.now()),
        containers: Array.isArray(snapshot.containers) ? snapshot.containers : []
      })
      return [
        `persistence.load ok: ${name}`,
        `  loadedContainers = ${loaded}`
      ]
    } // end if persistence.load command

    if (normalizedCommand === 'pickup.clear') {
      pickupSystem.clearAll()
      return ['pickup.clear: removed all loose pickups and containers.']
    } // end if pickup.clear command

    if (normalizedCommand.startsWith('part.get ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const requestedSlot = rawArgs[1]
      if (!requestedSlot) {
        throw new Error('Usage: part.get <all|slot> [integrity|stats|state]')
      } // end if part slot missing
      if (requestedSlot.toLowerCase() === 'all') {
        return ['part.get all:', ...getAllDevParts().map(({ slot }) => `  ${formatDevPart(slot)}`)]
      } // end if listing all parts
      const slot = toDevPartSlot(requestedSlot)
      const part = getDevPartState(slot)
      const field = (rawArgs[2] ?? '').toLowerCase()
      if (field === '' || field === 'state') {
        return [`${slot} state = ${part.online ? 'ONLINE' : 'OFFLINE'}`]
      } // end if state requested
      if (field === 'integrity') {
        return [`${slot} integrity = ${part.integrity.toFixed(1)}/${part.maxIntegrity.toFixed(1)}`]
      } // end if integrity requested
      if (field === 'stats') {
        return [
          `${slot} stats:`,
          `  weight=${part.weight.toFixed(1)}`,
          `  PDEF=${part.PDEF.toFixed(1)}`,
          `  EDEF=${part.EDEF.toFixed(1)}`,
          `  energyDrain=${part.energyDrain.toFixed(1)}`
        ]
      } // end if part stats requested
      throw new Error('Usage: part.get <all|slot> [integrity|stats|state]')
    } // end if part.get command

    if (normalizedCommand.startsWith('player.set ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const field = (rawArgs[1] ?? '').toLowerCase()
      const value = rawArgs.slice(2).join(' ')
      if (value.length <= 0) {
        throw new Error('Usage: player.set <heat|energy|weight|infiniteHp|infiniteEp|infiniteCooling|weightless> <value>')
      } // end if value missing
      if (field === 'heat') {
        if (devInfiniteCooling) {
          devCurrentHeat = 0
          updateHeatState()
          return ['player.heat locked at 0 while infiniteCooling is on.']
        }
        devCurrentHeat = Math.max(0, Math.min(devMaxHeat, parseFiniteNumber(value, 'player.set heat')))
        updateHeatState()
        nextEventTag(`Heat set to ${devCurrentHeat.toFixed(1)}`)
        return [`player.heat = ${devCurrentHeat.toFixed(1)}/${devMaxHeat.toFixed(1)}`]
      } // end if setting heat
      if (field === 'energy') {
        if (devInfiniteEp) {
          player.ep = player.maxEp
          return ['player.ep locked at max while infiniteEp is on.']
        }
        player.ep = Math.max(0, Math.min(player.maxEp, parseFiniteNumber(value, 'player.set energy')))
        nextEventTag(`Energy set to ${player.ep.toFixed(1)}`)
        return [`player.ep = ${player.ep.toFixed(1)}/${player.maxEp.toFixed(1)}`]
      } // end if setting energy
      if (field === 'weight') {
        const requestedWeight = Math.max(0, parseFiniteNumber(value, 'player.set weight'))
        const exoShell = getDevPartState('ExoShell')
        exoShell.weight = requestedWeight
        cachedStats = undefined
        nextEventTag(`Weight set to ${requestedWeight.toFixed(1)}`)
        return [`player.weight = ${getDevTotalWeight().toFixed(1)}`]
      } // end if setting weight
      if (field === 'infinitehp') {
        devInfiniteHp = parseBooleanValue(value)
        if (devInfiniteHp) {
          player.hp = player.maxHp
        }
        return [`player.infiniteHp = ${devInfiniteHp ? 'on' : 'off'}`]
      } // end if setting infinite HP
      if (field === 'infiniteep') {
        devInfiniteEp = parseBooleanValue(value)
        if (devInfiniteEp) {
          player.ep = player.maxEp
        }
        return [`player.infiniteEp = ${devInfiniteEp ? 'on' : 'off'}`]
      } // end if setting infinite EP
      if (field === 'infinitecooling') {
        devInfiniteCooling = parseBooleanValue(value)
        if (devInfiniteCooling) {
          devCurrentHeat = 0
          updateHeatState()
        }
        return [`player.infiniteCooling = ${devInfiniteCooling ? 'on' : 'off'}`]
      } // end if setting infinite cooling
      if (field === 'weightless') {
        devWeightlessMode = parseBooleanValue(value)
        return [`player.weightless = ${devWeightlessMode ? 'on' : 'off'}`]
      } // end if setting weightless mode
      throw new Error('Usage: player.set <heat|energy|weight|infiniteHp|infiniteEp|infiniteCooling|weightless> <value>')
    } // end if player.set command

    if (normalizedCommand === 'ghost mode on') {
      devGhostMode = true
      return ['ghost mode = on']
    } // end if enabling ghost mode

    if (normalizedCommand === 'ghost mode off') {
      devGhostMode = false
      return ['ghost mode = off']
    } // end if disabling ghost mode

    if (normalizedCommand === 'god mode on') {
      devInfiniteHp = true
      devInfiniteEp = true
      devInfiniteCooling = true
      player.hp = player.maxHp
      player.ep = player.maxEp
      devCurrentHeat = 0
      updateHeatState()
      return ['god mode = on (infiniteHp, infiniteEp, infiniteCooling enabled)']
    } // end if enabling god mode

    if (normalizedCommand === 'god mode off') {
      devInfiniteHp = false
      devInfiniteEp = false
      devInfiniteCooling = false
      return ['god mode = off (infiniteHp, infiniteEp, infiniteCooling disabled)']
    } // end if disabling god mode

    if (normalizedCommand.startsWith('part.set ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const slotRaw = rawArgs[1]
      if (!slotRaw) {
        throw new Error('Usage: part.set <slot> integrity <value> | offline | online')
      } // end if slot missing
      const slot = toDevPartSlot(slotRaw)
      const part = getDevPartState(slot)
      const action = (rawArgs[2] ?? '').toLowerCase()
      if (action === 'integrity') {
        const value = parseFiniteNumber(rawArgs[3] ?? '', `${slot} integrity`)
        part.integrity = Math.max(0, Math.min(part.maxIntegrity, value))
        part.online = part.integrity > 0
        applySubsystemIntegrityState()
        nextEventTag(`${slot} integrity set to ${part.integrity.toFixed(1)}`)
        return [`${slot} integrity = ${part.integrity.toFixed(1)}/${part.maxIntegrity.toFixed(1)} (${part.online ? 'ONLINE' : 'OFFLINE'})`]
      } // end if setting integrity
      if (action === 'offline') {
        part.online = false
        applySubsystemIntegrityState()
        nextEventTag(`${slot} forced OFFLINE`)
        return [`${slot} is OFFLINE`]
      } // end if forcing offline
      if (action === 'online') {
        part.online = true
        if (part.integrity <= 0) {
          part.integrity = 1
        }
        applySubsystemIntegrityState()
        nextEventTag(`${slot} forced ONLINE`)
        return [`${slot} is ONLINE`]
      } // end if forcing online
      throw new Error('Usage: part.set <slot> integrity <value> | offline | online')
    } // end if part.set command

    if (normalizedCommand.startsWith('part.attach ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const partId = rawArgs[1]
      const slotRaw = rawArgs[2]
      if (!partId || !slotRaw) {
        throw new Error('Usage: part.attach <partId> <slot>')
      } // end if part attach args missing
      const slot = toDevPartSlot(slotRaw)
      const part = getDevPartState(slot)
      part.partId = partId
      part.partType = 'Attached'
      part.name = partId
      part.online = true
      if (part.integrity <= 0) {
        part.integrity = part.maxIntegrity
      }
      part.specialEffects = []
      part.passiveBonuses = []
      part.activeAbilities = []
      if (slot === 'Movement') {
        applyMovementArchetypeToPart(part, partId)
      }
      if (slot === 'Utility2') {
        const preset = UTILITY2_FLIGHT_PART_PRESETS[partId.toLowerCase()]
        if (preset) {
          const updatedPart = normalizeDevPartState(slot, { ...part, ...preset, online: true })
          devParts.set(slot, normalizeDevPartState(slot, updatedPart))
        }
      }
      applySubsystemIntegrityState()
      nextEventTag(`Attached ${partId} to ${slot}`)
      return [`attached ${partId} to ${slot}`]
    } // end if part.attach command

    if (normalizedCommand.startsWith('part.detach ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const slotRaw = rawArgs[1]
      if (!slotRaw) {
        throw new Error('Usage: part.detach <slot>')
      } // end if slot missing
      const slot = toDevPartSlot(slotRaw)
      const part = getDevPartState(slot)
      part.partId = `placeholder.${slot}`
      part.partType = 'Placeholder'
      part.name = `${slot} Placeholder`
      part.integrity = part.maxIntegrity
      part.online = false
      part.weight = 0
      part.PDEF = 0
      part.EDEF = 0
      part.energyDrain = 0
      part.mobilityType = undefined
      part.heatGeneration = undefined
      part.heatDissipation = undefined
      part.heatCapacity = undefined
      part.emergencyCooling = undefined
      part.powerOutput = undefined
      part.ratedLoad = undefined
      part.liftCapacity = undefined
      part.flightType = undefined
      part.rotorCount = undefined
      part.verticalTakeoffTime = undefined
      part.flightStability = undefined
      part.speedModifier = undefined
      part.terrainMultiplier = undefined
      part.groundAcceleration = undefined
      part.groundDeceleration = undefined
      part.maxForwardSpeed = undefined
      part.maxReverseSpeed = undefined
      part.maxStrafeSpeed = undefined
      part.turnRate = undefined
      part.terrainPenaltyMultiplier = undefined
      part.energyUse = undefined
      part.specialEffects = []
      part.passiveBonuses = []
      part.activeAbilities = []
      applySubsystemIntegrityState()
      nextEventTag(`Detached part from ${slot}`)
      return [`detached part from ${slot}`]
    } // end if part.detach command

    if (normalizedCommand.startsWith('player.damage ')) {
      const rawArgs = commandLine.trim().split(/\s+/)
      const amount = Math.max(0, parseFiniteNumber(rawArgs[1] ?? '', 'player.damage amount'))
      const damageType = normalizeIncomingDamageType(rawArgs[2] ?? 'physical')
      if (!devInfiniteHp) {
        player.hp = Math.max(0, player.hp - amount)
      }
      devLastDamageAmount = amount
      devLastDamageType = damageType
      devLastHitLocation = 'center mass'
      devLastHeatGain = applyIncomingDamageHeatGain(amount, damageType)
      nextEventTag(`Player damaged: ${amount.toFixed(1)} ${damageType}`)
      return [`player.hp = ${player.hp.toFixed(1)}/${player.maxHp.toFixed(1)}`]
    } // end if player.damage command

    if (normalizedCommand === 'player.stagger') {
      const staggerResistance = calculateWeightResistance(getDevTotalWeight())
      nextEventTag('Player stagger triggered (placeholder)')
      return [`player.stagger: triggered with scale ${devStaggerScale.toFixed(2)}, resistance ${staggerResistance.toFixed(3)} (TODO hook for stagger system).`]
    } // end if player.stagger command

    if (normalizedCommand === 'player.overheat') {
      devLastHeatGain = devInfiniteCooling ? 0 : Math.max(0, devMaxHeat - devCurrentHeat)
      devCurrentHeat = devInfiniteCooling ? 0 : devMaxHeat
      updateHeatState()
      nextEventTag('Player overheat triggered')
      return [`player.heat = ${devCurrentHeat.toFixed(1)}/${devMaxHeat.toFixed(1)}`]
    } // end if player.overheat command

    if (normalizedCommand === 'player.shutdown') {
      player.ep = 0
      player.isBoosting = false
      player.isFlying = false
      player.flightState = 'grounded'
      if (audio.isAudioStarted()) {
        audio.stopBoostAudio()
        audio.stopFlightLoop({ quickSpinDown: true })
      }
      nextEventTag('Player shutdown triggered')
      return ['player shutdown applied: ep=0, flight disabled, boost disabled.']
    } // end if player.shutdown command

    if (normalizedCommand.startsWith('spawn enemy ')) {
      const rawEnemyArg = (commandLine.trim().split(/\s+/)[2] ?? '').toLowerCase()
      if (rawEnemyArg === 'dummy' || rawEnemyArg === 'test-dummy' || rawEnemyArg === 'testdummy') {
        await closeDeveloperConsole(false, { showPauseOverlayOnClose: false })
        openEnemyEditorModal('test-dummy')
        return ['Opened spawn modal for test-dummy.']
      } // end if spawn enemy dummy should open modal

      const enemyId = rawEnemyArg as EnemyId
      if (!enemyIds.includes(enemyId)) {
        throw new Error(`Usage: spawn enemy <${enemyIds.join('|')}|dummy>`)
      } // end if enemy id invalid
      const spawned = spawnRandomEnemy(combatWorld, collisionWorld, player, enemyId)
      nextEventTag(`Spawn enemy: ${enemyId} (${spawned ? 'ok' : 'failed'})`)
      return [spawned ? `${enemyId} spawned.` : `No valid spawn location for ${enemyId}.`]
    } // end if spawn enemy command

    if (normalizedCommand === 'weapon edit on') {
      await closeDeveloperConsole(false, { showPauseOverlayOnClose: false })
      openWeaponEditor()
      return ['Opened weapon edit modal.']
    } // end if weapon edit on command

    if (normalizedCommand === 'kill all') {
      const removed = clearCombatEntities(combatWorld)
      nextEventTag(`Kill all removed ${removed} entities`)
      return [`Removed ${removed} hostile/projectile entities.`]
    } // end if kill all command

    if (normalizedCommand.startsWith('time.scale ')) {
      const rawValue = commandLine.trim().split(/\s+/)[1] ?? ''
      devTimeScale = Math.max(0, Math.min(4, parseFiniteNumber(rawValue, 'time.scale')))
      nextEventTag(`Time scale set to ${devTimeScale.toFixed(2)}`)
      return [`time.scale = ${devTimeScale.toFixed(2)}`]
    } // end if time.scale command

    if (normalizedCommand === 'ai.enable') {
      devAiEnabled = true
      nextEventTag('AI enabled')
      return ['ai = enabled']
    } // end if ai.enable command

    if (normalizedCommand === 'ai.disable') {
      devAiEnabled = false
      nextEventTag('AI disabled')
      return ['ai = disabled']
    } // end if ai.disable command

    if (normalizedCommand === 'physics.debug on') {
      devPhysicsDebugEnabled = true
      nextEventTag('Physics debug enabled')
      return ['physics.debug = on']
    } // end if physics.debug on command

    if (normalizedCommand === 'physics.debug off') {
      devPhysicsDebugEnabled = false
      nextEventTag('Physics debug disabled')
      return ['physics.debug = off']
    } // end if physics.debug off command

    if (normalizedCommand === 'audio.debug on') {
      devAudioDebugEnabled = true
      audio.setFrontBackDebugLogging(true)
      audio.setOcclusionDebugLogging(true)
      nextEventTag('Audio debug enabled')
      return ['audio.debug = on']
    } // end if audio.debug on command

    if (normalizedCommand === 'audio.debug off') {
      devAudioDebugEnabled = false
      audio.setFrontBackDebugLogging(false)
      audio.setOcclusionDebugLogging(false)
      nextEventTag('Audio debug disabled')
      return ['audio.debug = off']
    } // end if audio.debug off command

    if (normalizedCommand === 'events.debug on') {
      devEventsDebugEnabled = true
      nextEventTag('Events debug enabled')
      return ['events.debug = on']
    } // end if events.debug on command

    if (normalizedCommand === 'events.debug off') {
      devEventsDebugEnabled = false
      nextEventTag('Events debug disabled')
      return ['events.debug = off']
    } // end if events.debug off command

    if (normalizedCommand === 'diagnostics.mode on') {
      devDiagnosticsEnabled = true
      nextEventTag('Diagnostics mode enabled')
      updatePauseDebugTabs()
      return getDiagnosticsStatusLines()
    } // end if diagnostics.mode on command

    if (normalizedCommand === 'diagnostics.mode off') {
      devDiagnosticsEnabled = false
      nextEventTag('Diagnostics mode disabled')
      updatePauseDebugTabs()
      return getDiagnosticsStatusLines()
    } // end if diagnostics.mode off command

    if (normalizedCommand === 'diagnostics.effects on') {
      devDiagnosticsPartEffectsEnabled = true
      nextEventTag('Diagnostics part-effects channel enabled')
      updatePauseDebugTabs()
      return getDiagnosticsStatusLines()
    } // end if diagnostics.effects on command

    if (normalizedCommand === 'diagnostics.effects off') {
      devDiagnosticsPartEffectsEnabled = false
      nextEventTag('Diagnostics part-effects channel disabled')
      updatePauseDebugTabs()
      return getDiagnosticsStatusLines()
    } // end if diagnostics.effects off command

    if (normalizedCommand === 'diagnostics.status') {
      return getDiagnosticsStatusLines()
    } // end if diagnostics.status command

    if (normalizedCommand === 'diagnostics.clear') {
      clearDiagnosticsLog()
      nextEventTag('Diagnostics log cleared')
      updatePauseDebugTabs()
      return ['Diagnostics log cleared.', ...getDiagnosticsStatusLines()]
    } // end if diagnostics.clear command

    if (normalizedCommand.startsWith('save.build ')) {
      const name = commandLine.trim().slice('save.build '.length).trim()
      if (name.length <= 0) {
        throw new Error('Usage: save.build <name>')
      } // end if build name missing
      const stats = syncAuthoritativeMechStats()
      const snapshot = {
        player: {
          hp: player.hp,
          ep: player.ep,
          heat: devCurrentHeat,
          maxHeat: stats.maxHeat,
          x: player.x,
          y: player.y,
          z: player.z ?? 0
        },
        loadout: garageStore.getSnapshot().loadout, activeRangedSlot,
        parts: getAllDevParts().map(({ slot, part }) => ({ slot, part })),
        cargoStacks: cargoInventory.getStacks(),
        overencumbranceThresholds: { ...devOverencumbranceThresholds },
        timeScale: devTimeScale,
        aiEnabled: devAiEnabled
      }
      localStorage.setItem(`mech.dev.build.${name}`, JSON.stringify(snapshot))
      nextEventTag(`Build saved: ${name}`)
      return [`Saved build "${name}".`]
    } // end if save.build command

    if (normalizedCommand.startsWith('load.build ')) {
      const name = commandLine.trim().slice('load.build '.length).trim()
      if (name.length <= 0) {
        throw new Error('Usage: load.build <name>')
      } // end if build name missing
      const rawSnapshot = localStorage.getItem(`mech.dev.build.${name}`)
      if (!rawSnapshot) {
        throw new Error(`No build saved with name "${name}".`)
      } // end if snapshot missing
      const snapshot = JSON.parse(rawSnapshot) as EquipmentSave & {
        player?: { hp?: number; ep?: number; heat?: number; maxHeat?: number; x?: number; y?: number; z?: number }
        parts?: Array<{ slot: DevPartSlot; part: DevPartState | undefined }>
        cargoStacks?: Array<{ itemId?: string; quantity?: number }>
        overencumbranceThresholds?: { heavyMinRatio?: number; severeMinRatio?: number; extremeMinRatio?: number }
        timeScale?: number
        aiEnabled?: boolean
      }
      restoreEquipment(snapshot)
      if (snapshot.player) {
        if (Number.isFinite(snapshot.player.hp)) {
          player.hp = Math.max(0, Math.min(player.maxHp, snapshot.player.hp ?? player.hp))
        }
        if (Number.isFinite(snapshot.player.ep)) {
          player.ep = Math.max(0, Math.min(player.maxEp, snapshot.player.ep ?? player.ep))
        }
        if (Number.isFinite(snapshot.player.heat)) {
          devCurrentHeat = Math.max(0, snapshot.player.heat ?? devCurrentHeat)
        }
        if (Number.isFinite(snapshot.player.maxHeat)) {
          devMaxHeat = Math.max(1, snapshot.player.maxHeat ?? devMaxHeat)
        }
        if (Number.isFinite(snapshot.player.x) && Number.isFinite(snapshot.player.y)) {
          placePlayer(snapshot.player.x ?? player.x, snapshot.player.y ?? player.y, snapshot.player.z ?? (player.z ?? 0))
        }
      }
      if (Array.isArray(snapshot.parts)) {
        for (const entry of snapshot.parts) {
          if (!entry || !DEV_PART_SLOTS.includes(entry.slot) || !entry.part) {
            continue
          }
          const normalizedPart = {
            ...createPlaceholderPart(entry.slot),
            ...entry.part,
            specialEffects: Array.isArray(entry.part.specialEffects) ? [...entry.part.specialEffects] : [],
            passiveBonuses: Array.isArray(entry.part.passiveBonuses) ? [...entry.part.passiveBonuses] : [],
            activeAbilities: Array.isArray(entry.part.activeAbilities) ? [...entry.part.activeAbilities] : []
          }
          devParts.set(entry.slot, normalizeDevPartState(entry.slot, normalizedPart))
        }
      }
      if (Array.isArray(snapshot.cargoStacks)) {
        resetCargoInventoryToDefaults()
        for (const stack of snapshot.cargoStacks) {
          const itemId = typeof stack?.itemId === 'string' ? stack.itemId : ''
          const quantity = Math.max(0, Math.floor(Number(stack?.quantity ?? 0)))
          if (!itemId || quantity <= 0 || itemId === UNIVERSAL_AMMO_ITEM_ID) {
            continue
          } // end if saved cargo stack entry is invalid or ammo
          if (!defaultItemDatabase.has(itemId)) {
            continue
          } // end if saved cargo stack item id is unknown
          cargoInventory.addItem(itemId, quantity)
        } // end for each saved non-ammo cargo stack
        const savedAmmoStack = snapshot.cargoStacks.find((stack) => stack?.itemId === UNIVERSAL_AMMO_ITEM_ID)
        setUniversalAmmoResource(Number(savedAmmoStack?.quantity ?? STARTING_UNIVERSAL_AMMO_QUANTITY))
      }
      if (snapshot.overencumbranceThresholds) {
        const heavyMinRatio = Number(snapshot.overencumbranceThresholds.heavyMinRatio)
        const severeMinRatio = Number(snapshot.overencumbranceThresholds.severeMinRatio)
        const extremeMinRatio = Number(snapshot.overencumbranceThresholds.extremeMinRatio)
        if (Number.isFinite(heavyMinRatio)) {
          devOverencumbranceThresholds.heavyMinRatio = Math.max(0, heavyMinRatio)
        }
        if (Number.isFinite(severeMinRatio)) {
          devOverencumbranceThresholds.severeMinRatio = Math.max(0, severeMinRatio)
        }
        if (Number.isFinite(extremeMinRatio)) {
          devOverencumbranceThresholds.extremeMinRatio = Math.max(0, extremeMinRatio)
        }
      }
      syncGarageLoadoutToDevParts()
      applySubsystemIntegrityState()
      syncAuthoritativeMechStats()
      if (Number.isFinite(snapshot.timeScale)) {
        devTimeScale = Math.max(0, Math.min(4, snapshot.timeScale ?? devTimeScale))
      }
      if (typeof snapshot.aiEnabled === 'boolean') {
        devAiEnabled = snapshot.aiEnabled
      }
      nextEventTag(`Build loaded: ${name}`)
      return [`Loaded build "${name}".`]
    } // end if load.build command

    if (normalizedCommand === 'reset.build') {
      player.hp = player.maxHp
      player.ep = player.maxEp
      devCurrentHeat = 0
      devMaxHeat = 100
      devTimeScale = 1
      devAiEnabled = true
      devPhysicsDebugEnabled = false
      devAudioDebugEnabled = false
      devEventsDebugEnabled = false
      devOverencumbranceThresholds = {
        ...DEFAULT_OVERENCUMBRANCE_THRESHOLDS
      }
      audio.setFrontBackDebugLogging(false)
      audio.setOcclusionDebugLogging(false)
      for (const slot of DEV_PART_SLOTS) {
        devParts.set(slot, createPlaceholderPart(slot))
      }
      resetCargoInventoryToDefaults()
      syncGarageLoadoutToDevParts()
      applySubsystemIntegrityState()
      syncAuthoritativeMechStats()
      nextEventTag('Build reset to placeholder defaults')
      return ['Build reset to defaults.']
    } // end if reset.build command

    if (normalizedCommand === 'dev mode on') {
      garageStore.setDevMode(true)
      nextEventTag('Garage developer mode enabled')
      return ['dev mode = on']
    } // end if dev mode enabled

    if (normalizedCommand === 'dev mode off') {
      garageStore.setDevMode(false)
      nextEventTag('Garage developer mode disabled')
      return ['dev mode = off']
    } // end if dev mode disabled

    if (command === 'graphics') {
      if (!args.length) return [threeRenderer.status, 'Modes: ' + graphicsModes.join(', ')]
      const mode = args[0]?.toLowerCase()
      if (args.length !== 1 || !isGraphicsMode(mode)) return ['Choose graphics ' + graphicsModes.join(' | ')]
      threeRenderer.changeMode(mode)
      profiler.reset()
      devFps = 0
      threeRenderer.resetGpuTiming()
      if (threeRenderer.mode !== mode) return [threeRenderer.status]
      return [threeRenderer.status, saveGraphicsMode(mode) ? 'Saved for next launch.' : 'Session only. Storage unavailable.']
    } // end graphics
    if (normalizedCommand === 'perf reset' || normalizedCommand === 'perf graphics off' || normalizedCommand === 'perf graphics on') {
      if (normalizedCommand !== 'perf reset') threeRenderer.toggle(normalizedCommand.endsWith(' on'))
      profiler.reset()
      devFps = 0
      threeRenderer.resetGpuTiming()
      return ['Performance samples cleared. ' + threeRenderer.status]
    } // end diagnostics control
    if (normalizedCommand === 'stream') return terrainReport()
    if (normalizedCommand === 'perf') {
      const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory
      const stats = threeRenderer.performanceReport()
      const sound = audio.getAudioDiagnostics()
      return [
        ...profiler.report(), ...terrainReport(), ...stats,
        '3D graphics ' + (threeRenderer.enabled ? 'on' : 'off') + ', enemies ' + devEnemyCount + ', projectiles ' + devProjectileCount,
        'Enemy audio runtimes ' + sound.activeEnemyRuntimes + ', occlusion emitters ' + sound.occlusionEmitters,
        'JS heap MiB ' + (memory ? (memory.usedJSHeapSize / 1048576).toFixed(1) : 'unavailable')
      ]
    } // end performance report

    if (normalizedCommand === 'fpsmode on') {
      setDebugFpsModeEnabled(true)
      nextEventTag('Debug FPS flycam enabled')
      return ['FPSmode = on']
    } // end if debug FPS flycam enabled

    if (normalizedCommand === 'fpsmode off') {
      setDebugFpsModeEnabled(false)
      nextEventTag('Debug FPS flycam disabled')
      return ['FPSmode = off']
    } // end if debug FPS flycam disabled

    if (command === 'help') {
      if (args.length === 0) {
        helpMenuSelectionPath = []
        return formatHelpMenuLines([])
      } // end if opening top-level help menu

      const directTopic = args.join(' ')
      return getDirectHelpLines(directTopic)
    } // end if help command

    helpMenuSelectionPath = null

    if (command === 'state' || command === 'status') {
      return getStateLines()
    } // end if status command

    if (command === 'list' || command === 'paths') {
      const prefix = args[0] ?? ''
      const paths = getSortedBindingPaths(prefix)
      if (paths.length === 0) {
        return [`No editable paths match "${prefix}".`]
      } // end if no paths match prefix
      return ['Editable paths:', ...paths.map((path) => `  ${path}`)]
    } // end if list command

    if (command === 'get') {
      const path = args[0]
      if (!path) {
        throw new Error('Usage: get <path>')
      } // end if missing path
      const binding = bindings[path]
      if (!binding) {
        throw new Error(`Unknown path: ${path}`)
      } // end if binding missing
      const lines = [`${path} = ${formatConsoleValue(binding.get())}`]
      const warning = deprecatedBindingWarnings[path]
      if (warning) {
        lines.push(`Warning: ${warning}`)
      }
      return lines
    } // end if get command

    if (command === 'set') {
      const path = args[0]
      const rawValue = args.slice(1).join(' ')
      if (!path || rawValue.length === 0) {
        throw new Error('Usage: set <path> <value>')
      } // end if command is missing path or value
      const binding = bindings[path]
      if (!binding || !binding.set) {
        throw new Error(`Path is not writable: ${path}`)
      } // end if binding is not writable
      const nextValue = await binding.set(rawValue)
      const lines = [`${path} = ${formatConsoleValue(nextValue)}`]
      const warning = deprecatedBindingWarnings[path]
      if (warning) {
        lines.push(`Warning: ${warning}`)
      }
      return lines
    } // end if set command

    if (command === 'toggle') {
      const path = args[0]
      if (!path) {
        throw new Error('Usage: toggle <path>')
      } // end if toggle path missing
      const binding = bindings[path]
      if (!binding || !binding.set) {
        throw new Error(`Path is not writable: ${path}`)
      } // end if binding is not toggleable
      const currentValue = binding.get()
      if (typeof currentValue !== 'boolean') {
        throw new Error(`Path is not boolean: ${path}`)
      } // end if binding value is not boolean
      const nextValue = await binding.set(currentValue ? 'false' : 'true')
      const lines = [`${path} = ${formatConsoleValue(nextValue)}`]
      const warning = deprecatedBindingWarnings[path]
      if (warning) {
        lines.push(`Warning: ${warning}`)
      }
      return lines
    } // end if toggle command

    if (command === 'spawn') {
      const rawEnemyArg = (args[0] ?? '').toLowerCase()
      if (rawEnemyArg === 'dummy' || rawEnemyArg === 'test-dummy' || rawEnemyArg === 'testdummy') {
        await closeDeveloperConsole(false, { showPauseOverlayOnClose: false })
        openEnemyEditorModal('test-dummy')
        return ['Opened spawn modal for test-dummy.']
      } // end if spawn dummy should open modal

      const enemyId = rawEnemyArg as EnemyId
      if (!enemyId || !enemyIds.includes(enemyId)) {
        throw new Error(`Usage: spawn <${enemyIds.join('|')}|dummy>`)
      } // end if enemy id missing or invalid
      const spawned = spawnRandomEnemy(combatWorld, collisionWorld, player, enemyId)
      return [spawned ? `${enemyId} spawned.` : `No valid spawn location for ${enemyId}.`]
    } // end if spawn command

    if (command === 'music' || command === 'track') {
      if (args.length === 0) {
        return [
          `music = ${audio.getMusicTrack()}`,
          `available = ${audio.getMusicTracks().join(', ')}`
        ]
      } // end if reporting current music track

      const requestedTrack = args.join(' ')
      const track = audio.setMusicTrack(requestedTrack)
      return [`music = ${track}`]
    } // end if music command

    if (command === 'tp' || command === 'teleport') {
      const destination = parseTeleportArguments(commandLine, args)
      const mapDestination = centeredToMapCoordinates(destination.x, destination.y)
      placePlayer(mapDestination.x, mapDestination.y, destination.z)
      const centeredPosition = mapToCenteredCoordinates(player.x, player.y)
      return [
        `Teleported to centered (${centeredPosition.x.toFixed(2)}, ${centeredPosition.y.toFixed(2)}, ${(player.z ?? 0).toFixed(2)})`,
        `Map position (${player.x.toFixed(2)}, ${player.y.toFixed(2)}, ${(player.z ?? 0).toFixed(2)})`
      ]
    } // end if teleport command

    if (command === 'pause') {
      await enterPausedState(false)
      return ['Game paused.']
    } // end if pause command

    if (command === 'resume') {
      consoleResumeOnClose = true
      await closeDeveloperConsole(true)
      return []
    } // end if resume command

    if (command === 'close') {
      await closeDeveloperConsole(false)
      return []
    } // end if close command

    throw new Error(`Unknown command: ${command}`)
  } // end function executeDeveloperCommand

  const getDeveloperConsoleSuggestions = (commandLine: string): string[] => {
    const trimmedLine = commandLine.trimStart()
    const tokens = tokenizeCommandLine(trimmedLine)
    const hasTrailingWhitespace = /\s$/.test(commandLine)
    const commandNames = commandHelp.map((entry) => entry.syntax.split(' ')[0] ?? '').filter((name) => name.length > 0)

    if (helpMenuSelectionPath !== null && /^\d*$/.test(trimmedLine)) {
      const currentNode = getHelpNodeBySelectionPath(helpMenuSelectionPath)
      const children = currentNode?.children ?? []
      const suggestions = children.map((_, index) => String(index + 1))
      if (helpMenuSelectionPath.length > 0) {
        suggestions.unshift('0')
      } // end if back navigation is available
      return suggestions
    } // end if completing an active help-menu selection

    if (tokens.length === 0) {
      return commandNames
    } // end if no tokens entered yet

    const currentCommand = (tokens[0] ?? '').toLowerCase()
    if (tokens.length === 1 && !hasTrailingWhitespace) {
      return commandNames
        .filter((name) => name.startsWith(currentCommand))
        .map((name) => `${name} `)
    } // end if completing command name

    if (['get', 'set', 'toggle', 'help', 'list', 'paths'].includes(currentCommand)) {
      const currentPath = hasTrailingWhitespace ? '' : (tokens[tokens.length - 1] ?? '')
      const prefix = currentPath.toLowerCase()
      return getSortedBindingPaths()
        .filter((path) => path.toLowerCase().startsWith(prefix))
        .map((path) => `${currentCommand} ${path}${currentCommand === 'set' ? ' ' : ''}`)
    } // end if completing a bound path

    if (currentCommand === 'spawn') {
      const currentEnemy = hasTrailingWhitespace ? '' : ((tokens[1] ?? '').toLowerCase())
      return [...enemyIds, 'dummy']
        .filter((enemyId, index, source) => source.indexOf(enemyId) === index)
        .filter((enemyId) => enemyId.startsWith(currentEnemy))
        .map((enemyId) => `spawn ${enemyId}`)
    } // end if completing spawn target

    if (currentCommand === 'weapon') {
      const suffix = tokens.slice(1).join(' ').toLowerCase()
      return ['weapon edit on']
        .filter((entry) => entry.startsWith(`weapon ${suffix}`.trim()))
    } // end if completing weapon command

    if (currentCommand === 'player.set') {
      const field = hasTrailingWhitespace ? '' : ((tokens[1] ?? '').toLowerCase())
      return ['heat', 'energy', 'weight', 'infiniteHp', 'infiniteEp', 'infiniteCooling', 'weightless']
        .filter((entry) => entry.toLowerCase().startsWith(field))
        .map((entry) => `player.set ${entry} `)
    } // end if completing player.set command

    if (currentCommand === 'ghost') {
      return ['ghost mode on', 'ghost mode off']
    } // end if completing ghost mode command

    if (currentCommand === 'god') {
      return ['god mode on', 'god mode off']
    } // end if completing god mode command

    if (currentCommand === 'inventory.get') {
      const views = [
        'all',
        'weight',
        'supplies',
        'resources',
        'parts',
        ...defaultItemDatabase.list().map((item) => item.id)
      ]
      const currentView = hasTrailingWhitespace ? '' : ((tokens[1] ?? '').toLowerCase())
      return views
        .filter((view, index, source) => source.indexOf(view) === index)
        .filter((view) => view.toLowerCase().startsWith(currentView))
        .map((view) => `inventory.get ${view}`)
    } // end if completing inventory.get command

    if (currentCommand === 'inventory.add' || currentCommand === 'inventory.remove' || currentCommand === 'inventory.drop') {
      const currentItemId = hasTrailingWhitespace ? '' : ((tokens[1] ?? '').toLowerCase())
      return defaultItemDatabase.list()
        .map((item) => item.id)
        .filter((itemId) => itemId.toLowerCase().startsWith(currentItemId))
        .map((itemId) => `${currentCommand} ${itemId} `)
    } // end if completing inventory mutation commands

    if (currentCommand === 'garage') {
      const suffix = tokens.slice(1).join(' ').toLowerCase()
      return ['garage.add ']
        .filter((entry) => entry.startsWith(`garage ${suffix}`.trim()))
    } // end if completing garage commands

    if (currentCommand === 'garage.add') {
      const currentDefinitionId = hasTrailingWhitespace ? '' : ((tokens[1] ?? '').toLowerCase())
      return garageStore.getSnapshot().catalog
        .map((definition) => definition.id)
        .filter((id, index, source) => source.indexOf(id) === index)
        .filter((id) => id.toLowerCase().startsWith(currentDefinitionId))
        .map((id) => `garage.add ${id} `)
    } // end if completing garage.add command

    if (currentCommand === 'generateforentity' || currentCommand === 'generateforcontainer') {
      const currentTableId = hasTrailingWhitespace ? '' : ((tokens[1] ?? '').toLowerCase())
      const tables = currentCommand === 'generateforcontainer'
        ? Object.keys(DEFAULT_LOOT_TABLES.container)
        : Object.keys(DEFAULT_LOOT_TABLES.entity)
      return tables
        .filter((tableId) => tableId.toLowerCase().startsWith(currentTableId))
        .map((tableId) => `${currentCommand} ${tableId}`)
    } // end if completing loot generation commands

    if (currentCommand === 'pickup.spawn') {
      const currentType = hasTrailingWhitespace ? '' : ((tokens[1] ?? '').toLowerCase())
      return ['loose', 'container', 'static', 'runtime', 'wreck']
        .filter((type) => type.startsWith(currentType))
        .map((type) => `pickup.spawn ${type} `)
    } // end if completing pickup.spawn command type

    if (
      currentCommand === 'pickup.container.list'
      || currentCommand === 'pickup.scan'
      || currentCommand === 'pickup.interact'
      || currentCommand === 'pickup.clear'
      || currentCommand === 'persistence.chunks'
      || currentCommand === 'persistence.cleanup'
      || currentCommand === 'persistence.limits'
    ) {
      return [`${currentCommand}`]
    } // end if completing pickup utility commands

    if (currentCommand === 'pickup.container.takeall') {
      const containerId = hasTrailingWhitespace ? '' : ((tokens[1] ?? '').toLowerCase())
      return pickupSystem.listContainers()
        .map((container) => container.id)
        .filter((id) => id.toLowerCase().startsWith(containerId))
        .map((id) => `pickup.container.takeall ${id}`)
    } // end if completing pickup.container.takeall command

    if (currentCommand === 'pickup.container.take') {
      const containerId = hasTrailingWhitespace ? '' : ((tokens[1] ?? '').toLowerCase())
      return pickupSystem.listContainers()
        .map((container) => container.id)
        .filter((id) => id.toLowerCase().startsWith(containerId))
        .map((id) => `pickup.container.take ${id} `)
    } // end if completing pickup.container.take command

    if (currentCommand === 'persistence.set') {
      const fieldPrefix = hasTrailingWhitespace ? '' : ((tokens[1] ?? '').toLowerCase())
      const fields = [
        'chunkSizeMeters',
        'maxLoosePerChunk',
        'maxContainersPerChunk',
        'maxLooseGlobal',
        'maxContainersGlobal',
        'looseMaxAgeMs',
        'containerMaxAgeMs',
        'rareItemMinRarity'
      ]
      return fields
        .filter((field) => field.toLowerCase().startsWith(fieldPrefix))
        .map((field) => `persistence.set ${field} `)
    } // end if completing persistence.set command

    if (currentCommand === 'persistence.save') {
      return ['persistence.save phase8test']
    } // end if completing persistence.save command

    if (currentCommand === 'persistence.load') {
      return ['persistence.load phase8test']
    } // end if completing persistence.load command

    if (currentCommand === 'target.layout' || (currentCommand === 'target' && (tokens[1] ?? '').toLowerCase() === 'layout')) {
      const layoutIds = ['HumanoidMech', 'Tank', 'Helicopter', 'APC', 'Drone']
      const currentLayout = hasTrailingWhitespace
        ? ''
        : (tokens[currentCommand === 'target.layout' ? 1 : 2] ?? '')
      return layoutIds
        .filter((layoutId) => layoutId.toLowerCase().startsWith(currentLayout.toLowerCase()))
        .map((layoutId) => `target.layout ${layoutId}`)
    } // end if completing target.layout command

    if (currentCommand === 'music' || currentCommand === 'track') {
      const currentTrack = hasTrailingWhitespace ? '' : ((tokens[1] ?? '').toLowerCase())
      return audio.getMusicTracks()
        .filter((trackName) => trackName.toLowerCase().startsWith(currentTrack))
        .map((trackName) => `music ${trackName}`)
    } // end if completing music track

    if (currentCommand === 'dev') {
      const suffix = tokens.slice(1).join(' ').toLowerCase()
      return ['dev mode on', 'dev mode off']
        .filter((entry) => entry.startsWith(`dev ${suffix}`.trim()))
    } // end if completing dev commands

    if (currentCommand === 'graphics') {
      return graphicsModes.map(mode => 'graphics ' + mode).filter(entry => entry.startsWith(tokens.join(' ').toLowerCase()))
    } // end graphics suggestions
    if (currentCommand === 'perf') {
      return ['perf', 'perf reset', 'perf graphics on', 'perf graphics off']
        .filter(entry => entry.startsWith(tokens.join(' ').toLowerCase()))
    } // end performance completion

    if (currentCommand === 'fpsmode') {
      const suffix = tokens.slice(1).join(' ').toLowerCase()
      return ['fpsmode on', 'fpsmode off']
        .filter((entry) => entry.startsWith(`fpsmode ${suffix}`.trim()))
    } // end if completing FPS flycam commands

    return []
  } // end function  getDeveloperConsoleSuggestions

  if (
    devConsoleOverlayElement instanceof HTMLDivElement &&
    devConsoleOutputElement instanceof HTMLDivElement &&
    devConsoleInputElement instanceof HTMLInputElement &&
    devConsoleStatusElement instanceof HTMLDivElement
  ) {
    devConsole = createDeveloperConsole({
      elements: {
        overlay: devConsoleOverlayElement,
        output: devConsoleOutputElement,
        input: devConsoleInputElement,
        status: devConsoleStatusElement
      },
      executeCommand: executeDeveloperCommand,
      closeConsole: () => closeDeveloperConsole(),
      getSuggestions: getDeveloperConsoleSuggestions
    })
    devConsole.print([
      'MECH AUDIO DEV CONSOLE READY',
      'Type help for categorized command menus. Type list to browse editable paths.'
    ])
  } // end if developer console DOM is available

  window.mechDev = {
    help: () => [
      'window.mechDev.getState()',
      'window.mechDev.dumpMovement()',
      'graphics audio | minimal | low | standard | enhanced',
      'stream',
      'perf | perf reset | perf graphics off | perf graphics on',
      'window.mechDev.execute("FPSmode on")',
      'window.mechDev.execute("set audio.enemies.volume 0.4")',
      'window.mechDev.execute("set audio.energy.volume 1.6")',
      'window.mechDev.execute("set audio.music.volume 0.2")',
      'window.mechDev.execute("part.attach basic.rotor.basic Utility2")',
      'window.mechDev.execute("part.attach basic.rotor.dual Utility2")',
      'window.mechDev.execute("part.attach basic.rotor.tri Utility2")',
      'window.mechDev.execute("set player.hp 150")',
      'window.mechDev.execute("set player.ep 75")',
      'window.mechDev.execute("music suspense")',
      'window.mechDev.setSharedFlightHeight(4)',
      'window.mechDev.setPlayerAltitude(1.5)',
      "window.mechDev.spawnEnemy('helicopter')",
      'window.mechDev.pause()',
      'window.mechDev.resume()'
    ],
    getState: () => ({
      centeredPlayer: {
        x: mapToCenteredCoordinates(player.x, player.y).x,
        y: mapToCenteredCoordinates(player.x, player.y).y,
        z: player.z ?? 0
      },
      sharedFlightHeight: getSharedFlightHeight(),
      player: {
        x: player.x,
        y: player.y,
        z: player.z ?? 0,
        flightState: player.flightState ?? 'grounded',
        isFlying: !!player.isFlying,
        fpsMode: isDebugFpsModeEnabled
      },
      weapon: { ...playerWeapon },
      paused: isPaused
    }),
    dumpMovement: () => getMovementDebugSnapshot(),
    execute: async (commandLine: string) => executeDeveloperCommand(commandLine),
    setSharedFlightHeight: (value: number) => applySharedFlightHeight(value),
    setPlayerAltitude: (value: number) => setPlayerAltitude(value),
    spawnEnemy: (enemyId: EnemyId) => spawnRandomEnemy(combatWorld, collisionWorld, player, enemyId),
    pause: async () => {
      await pauseGame()
    },
    resume: async () => {
      await resumeGame()
    }
  }

  let pendingAudioSeconds = 0
  const simulate = (timestampMs: number, present: boolean, frameSeconds: number): void => {
    const deltaSeconds = tickMs / 1000
    const frameBudgetMs = tickMs * 0.4
    updateScheduler.beginFrame({
      deltaSeconds,
      nowMs: timestampMs,
      frameBudgetMs
    })

    resetWorldCollisionFrameMetrics(collisionWorld)
    setWorldCollisionObserverPosition(collisionWorld, player.x, player.y)
    profiler.mark('Streaming')
    enforceSubsystemControls()
    syncAuthoritativeMechStats()
    profiler.mark('Equipment')
    advanceReload(tickMs)

    if (isDebugFpsModeEnabled) {
      // Ghost FPS movement — direct position update bypassing mech physics and footstep sounds
      const fpsFwdAxis = (input.moveForward ? 1 : 0) - (input.moveBack ? 1 : 0)
      const fpsStrAxis = (input.strafeRight ? 1 : 0) - (input.strafeLeft ? 1 : 0)
      if (fpsFwdAxis !== 0 || fpsStrAxis !== 0) {
        const axisLen = Math.hypot(fpsFwdAxis, fpsStrAxis)
        const normFwd = fpsFwdAxis / axisLen
        const normStr = fpsStrAxis / axisLen
        const fpsGhostSpeed = 10 // m/s
        player.x += (Math.cos(player.angle) * normFwd + Math.cos(player.angle + Math.PI / 2) * normStr) * fpsGhostSpeed * deltaSeconds
        player.y += (Math.sin(player.angle) * normFwd + Math.sin(player.angle + Math.PI / 2) * normStr) * fpsGhostSpeed * deltaSeconds
        syncTrackedPlayerPosition()
      } // end if FPS movement input is active
      enforceDebugFlycamGroundedState()
      clearDebugFlycamBlockedInputs()
    } // end if debug FPS flycam should suppress mech control state

    playerFireCooldownSeconds = playerFireCooldownSeconds <= deltaSeconds + 1e-9 ? 0 : playerFireCooldownSeconds - deltaSeconds
    playerMeleeCooldownSeconds = Math.max(0, playerMeleeCooldownSeconds - deltaSeconds)

    if (activeMeleeDash !== null) {
      input.firePending = false
      input.meleePending = false
      input.reloadPending = false
      input.selectedWeaponSlot = null
      input.flightTogglePending = false
      input.boostTogglePending = false
      input.sonarPingPending = false
      input.snapNorthPending = false
      input.snapEastPending = false
      input.snapSouthPending = false
      input.snapWestPending = false
      input.snapLeftPending = false
      input.snapRightPending = false
      input.spawnTankPending = false
      input.spawnStrikerPending = false
      input.spawnBrutePending = false
      input.spawnHelicopterPending = false
      input.spawnBruiserPending = false
      input.spawnTestDummyPending = false
      input.refillEpPending = false
      input.refillHpPending = false
      input.speakHpPending = false
      input.speakEpPending = false
      input.speakCoordsPending = false
      input.speakDestinationPending = false
    } // end if melee dash should lock out all non-trajectory controls

    if (input.selectedWeaponSlot !== null) {
      const requestedSlot = input.selectedWeaponSlot
      input.selectedWeaponSlot = null
      if (!isReloading) {
        equipWeaponSlot(requestedSlot)
      } // end if not reloading
    } // end if selected weapon slot pending

    if (input.reloadPending) {
      input.reloadPending = false
      tryStartWeaponReload()
    } // end if manual reload requested

    const snapWasRequested = input.snapNorthPending
      || input.snapEastPending
      || input.snapSouthPending
      || input.snapWestPending
      || input.snapLeftPending
      || input.snapRightPending
    if (snapWasRequested) {
      resetTargetLockState()
      missileLockProgressMs = 0
      missileLockTargetId = null
      missileLockConfirmed = false
      missileLockToneTimerSeconds = 0
      audio.playLockLostChirp()
    } // end if directional snap requested

    const movementDeltaSeconds = deltaSeconds
      * Math.max(0, devMovementScale)
      * Math.max(0.1, devTractionMultiplier)
      / Math.max(0.1, devDriftMultiplier)
    const movementProfile = getCurrentMovementArchetypeProfile()
    const currentTotalWeight = getDevMechStatsSnapshot().totalWeight
    const effectiveTotalWeight = devWeightlessMode ? 0 : currentTotalWeight
    if (devInfiniteHp) {
      player.hp = player.maxHp
    }
    if (devInfiniteEp) {
      player.ep = player.maxEp
    }
    if (devInfiniteCooling) {
      devCurrentHeat = 0
    }
    const movementGroundPart = getDevPartState('Movement')
const movementWeightFactor = calculateWeightFactor(effectiveTotalWeight, movementGroundPart .ratedLoad ?? 0).weightFactor
    const flightRuntimeProfile = getFlightRuntimeProfile()
    const overheatShutdownActive = isOverheatShutdownActive()
    const canEngageFlight = !overheatShutdownActive && canUseFlightSubsystem() && flightRuntimeProfile.liftCapacity >= effectiveTotalWeight
    const minFlightEngageEnergy = Math.max(1, flightRuntimeProfile.energyUsePerSecond * 0.5)
    const minBoostEnergy = Math.max(1, (flightRuntimeProfile.energyUsePerSecond + BOOST_EP_DRAIN_PER_SECOND) * 0.25)

    applyOverheatShutdown()
    applyEnergyStarvationShutdown()
    const energyStarved = isEnergyStarved()

    if (input.flightTogglePending && player.flightState === 'grounded') {
      if (energyStarved) {
        input.flightTogglePending = false
        audio.playNegativeActionTone()
        announceBlockedAction('flight-energy-starved', 'Cannot fly. Energy starved.')
      } else if (overheatShutdownActive) {
        input.flightTogglePending = false
        audio.playNegativeActionTone()
        announceBlockedAction('flight-overheat', 'Cannot fly. Overheated.')
      } else if (!canUseFlightSubsystem()) {
        input.flightTogglePending = false
        audio.playNegativeActionTone()
        announceBlockedAction('flight-offline', 'Cannot fly. Flight subsystem offline.')
      } else if (flightRuntimeProfile.liftCapacity < effectiveTotalWeight) {
        input.flightTogglePending = false
        audio.playNegativeActionTone()
        announceBlockedAction('flight-overweight', 'Cannot fly. Mech weight exceeds lift capacity.')
      } else if (player.ep < minFlightEngageEnergy) {
        input.flightTogglePending = false
        audio.playNegativeActionTone()
        announceBlockedAction('flight-energy-low', 'Cannot fly. Not enough energy.')
      }
    } // end if takeoff was requested while grounded

    if (input.boostTogglePending && !player.isBoosting) {
      const canToggleBoost = !overheatShutdownActive
        && player.isFlying
        && (player.flightState === 'ascending' || player.flightState === 'airborne')
      if (energyStarved) {
        input.boostTogglePending = false
        audio.playNegativeActionTone()
        announceBlockedAction('boost-energy-starved', 'Cannot boost. Energy starved.')
      } else if (overheatShutdownActive) {
        input.boostTogglePending = false
        audio.playNegativeActionTone()
        announceBlockedAction('boost-overheat', 'Cannot boost. Overheated.')
      } else if (!canToggleBoost) {
        input.boostTogglePending = false
        audio.playNegativeActionTone()
        announceBlockedAction('boost-unavailable', 'Cannot boost while grounded.')
      } else if (player.ep < minBoostEnergy) {
        input.boostTogglePending = false
        audio.playNegativeActionTone()
        announceBlockedAction('boost-energy-low', 'Cannot boost. Not enough energy.')
      }
    } // end if boost toggle-on was requested

    const flightSpeedLimit = PLAYER_FLIGHT_SPEED * flightRuntimeProfile.speedMultiplier
    const dashActive = activeMeleeDash !== null
    const cachedTurnLeft = input.turnLeft
    const cachedTurnRight = input.turnRight
    const cachedLookUp = input.lookUp
    const cachedLookDown = input.lookDown
    const subsystemModifierHeld = !dashActive && input.subsystemSelectModifier

    if (dashActive) {
      input.firePending = false
      input.reloadPending = false
      input.meleePending = false
      input.selectedWeaponSlot = null
      input.flightTogglePending = false
      input.boostTogglePending = false
      input.sonarPingPending = false
      input.snapNorthPending = false
      input.snapEastPending = false
      input.snapSouthPending = false
      input.snapWestPending = false
      input.snapLeftPending = false
      input.snapRightPending = false
      input.turnLeft = false
      input.turnRight = false
      input.spawnTankPending = false
      input.spawnStrikerPending = false
      input.spawnBrutePending = false
      input.spawnHelicopterPending = false
      input.spawnBruiserPending = false
      input.spawnTestDummyPending = false
      input.refillEpPending = false
      input.refillHpPending = false
      input.speakHpPending = false
      input.speakEpPending = false
      input.speakCoordsPending = false
      input.speakDestinationPending = false
    } // end if dash should lock out non-trajectory controls

    const frameInput = consumeUpdateFrameInput(input)
    if (isDebugFpsModeEnabled) {
      frameInput.moveForward = false
      frameInput.moveBack = false
      frameInput.strafeLeft = false
      frameInput.strafeRight = false
      frameInput.turnLeft = false
      frameInput.turnRight = false
      frameInput.lookUp = false
      frameInput.lookDown = false
      frameInput.subsystemSelectModifier = false
      frameInput.pitchResetPending = false
      frameInput.toggleWorldMapPending = false
      frameInput.reloadPending = false
      frameInput.flightTogglePending = false
      frameInput.boostTogglePending = false
      frameInput.sonarPingPending = false
      frameInput.snapNorthPending = false
      frameInput.snapEastPending = false
      frameInput.snapSouthPending = false
      frameInput.snapWestPending = false
      frameInput.snapLeftPending = false
      frameInput.snapRightPending = false
      frameInput.selectedWeaponSlot = null
      frameInput.spawnTankPending = false
      frameInput.spawnStrikerPending = false
      frameInput.spawnBrutePending = false
      frameInput.spawnHelicopterPending = false
      frameInput.spawnBruiserPending = false
      frameInput.spawnTestDummyPending = false
      frameInput.refillEpPending = false
      frameInput.refillHpPending = false
    } // end if debug FPS flycam should lock out mech controls
    if (subsystemModifierHeld) {
      frameInput.turnLeft = false
      frameInput.turnRight = false
      frameInput.lookUp = false
      frameInput.lookDown = false
    } // end if subsystem-selection modifier remaps directional inputs
    if (dashActive) {
      frameInput.moveForward = false
      frameInput.moveBack = false
      frameInput.strafeLeft = false
      frameInput.strafeRight = false
      frameInput.turnLeft = false
      frameInput.turnRight = false
      frameInput.lookUp = false
      frameInput.lookDown = false
      frameInput.subsystemSelectModifier = false
      frameInput.pitchResetPending = false
      frameInput.toggleWorldMapPending = false
    } // end if dash should disable movement controls handled by default update

    trace.emit({
      domain: 'movement',
      event: 'enter',
      payload: {
        frame: updateScheduler.getFrameIndex(),
        deltaSeconds: movementDeltaSeconds,
        isFlying: !!player.isFlying
      }
    })
    updateFrame(
      {
        player,
        input: frameInput,
        audio,
        state: updateState,
        weightFactor: movementWeightFactor,
        canEngageFlight,
        flightAltitude: getSharedFlightHeight(),
        flightConfig: {
          mode: flightRuntimeProfile.mode,
          rotorCount: flightRuntimeProfile.rotorCount,
          spinUpSeconds: flightRuntimeProfile.takeoffDurationSeconds,
          maxHorizontalSpeed: flightSpeedLimit,
          stability: flightRuntimeProfile.stability
        },
        pitchAssistContext: {
          hasTargetLock: pitchAssistHasTargetLock,
          lockRefiningActive: pitchAssistLockRefiningActive,
          targetElevationOffset: pitchAssistTargetElevationOffset
        },
        collisionWorld,
        ignorePlayerCollision: devGhostMode,
        movementProfile,
        fpsModeEnabled: isDebugFpsModeEnabled
      },
      movementDeltaSeconds
    )
    trace.emit({
      domain: 'movement',
      event: 'exit',
      payload: {
        frame: updateScheduler.getFrameIndex(),
        playerX: player.x,
        playerY: player.y,
        playerZ: player.z ?? 0
      }
    })

    if (activeMeleeDash !== null) {
      const dashHeatRatio = Math.max(0, Math.min(1, devCurrentHeat / Math.max(1, devMaxHeat)))
      const heatMobilityScale = Math.max(0.55, 1 - (dashHeatRatio * 0.35))
      const effectiveTopSpeed = Math.max(
        MELEE_DASH_MIN_SPEED,
        movementProfile.maxForwardSpeed
        * Math.max(0.15, movementWeightFactor)
        * Math.max(0, devMovementScale)
        * Math.max(0.1, devTractionMultiplier)
        / Math.max(0.1, devDriftMultiplier)
        * heatMobilityScale
      )
      const dashSpeed = Math.max(MELEE_DASH_MIN_SPEED, effectiveTopSpeed * Math.max(0.5, devMeleeDashSpeedMultiplier))
      const dashTarget = findMeleeDashTarget()
      if (dashTarget) {
        activeMeleeDash.targetEnemyId = dashTarget.id
      } else {
        activeMeleeDash.targetEnemyId = null
      } // end if tracked dash target is no longer valid

      const dashDistance = dashSpeed * movementDeltaSeconds * MELEE_DASH_DISTANCE_MULTIPLIER
      let dashDirectionX = Math.cos(player.angle)
      let dashDirectionY = Math.sin(player.angle)
      if (dashTarget) {
        const targetDeltaX = dashTarget.x - player.x
        const targetDeltaY = dashTarget.y - player.y
        const targetDistance = Math.hypot(targetDeltaX, targetDeltaY)
        if (targetDistance > 0.0001) {
          dashDirectionX = targetDeltaX / targetDistance
          dashDirectionY = targetDeltaY / targetDistance
        }
      } // end if dash has an eligible homing target

      const nextX = player.x + dashDirectionX * dashDistance
      const nextY = player.y + dashDirectionY * dashDistance
      const dashFeet = player.z ?? 0
      const xWithinMap = Math.max(0.06, Math.min(MAP_WIDTH - 0.06, nextX))
      const yWithinMap = Math.max(0.06, Math.min(MAP_HEIGHT - 0.06, nextY))

      const canMoveX = devGhostMode || !isPlayerBlocked(collisionWorld, xWithinMap, player.y, dashFeet, PLAYER_RADIUS, PLAYER_COLLISION_HEIGHT)
      if (canMoveX) {
        player.x = xWithinMap
      }
      const canMoveY = devGhostMode || !isPlayerBlocked(collisionWorld, player.x, yWithinMap, dashFeet, PLAYER_RADIUS, PLAYER_COLLISION_HEIGHT)
      if (canMoveY) {
        player.y = yWithinMap
      }

      let reachedDashStrikeRange = false
      if (equippedMeleeWeapon && activeMeleeDash.targetEnemyId !== null) {
        const trackedTarget = getDashTargetById(activeMeleeDash.targetEnemyId)
        if (trackedTarget) {
          const distanceToTargetCenter = Math.hypot(trackedTarget.x - player.x, trackedTarget.y - player.y)
          const distanceToTargetEdge = Math.max(0, distanceToTargetCenter - Math.max(0, trackedTarget.radius))
          reachedDashStrikeRange = distanceToTargetEdge <= equippedMeleeWeapon.reach
        }
      }

      activeMeleeDash.remainingSeconds = Math.max(0, activeMeleeDash.remainingSeconds - deltaSeconds)
      if (reachedDashStrikeRange || activeMeleeDash.remainingSeconds <= 0) {
        const finishedDashHeatRatio = Math.max(0, Math.min(1, devCurrentHeat / Math.max(1, devMaxHeat)))
        const speedRatio = Math.max(0, Math.min(1.5, effectiveTopSpeed / Math.max(0.1, movementProfile.maxForwardSpeed)))
        const recoverySeconds = Math.max(
          0.55,
          Math.min(
            2.4,
            1
            * (1 + ((1 - movementWeightFactor) * 0.7) + (finishedDashHeatRatio * 0.6) + ((1 - Math.min(1, speedRatio)) * 0.35))
          )
        )

        const dashTargetEnemyType = activeMeleeDash.targetEnemyId !== null
          ? (getDashTargetById(activeMeleeDash.targetEnemyId)?.enemyType)
          : undefined
        activeMeleeDash = null
        if (equippedMeleeWeapon) {
          const swingSoundPath = equippedMeleeWeapon.swingSoundPaths[Math.floor(Math.random() * equippedMeleeWeapon.swingSoundPaths.length)]
            ?? equippedMeleeWeapon.swingSoundPaths[0]
          if (swingSoundPath) {
            audio.fireGunshot(swingSoundPath)
          } // end if melee swing sound available

          const dashStrikeRange = equippedMeleeWeapon.reach
          const dashStrikeConeAngle = 180
          const meleeHitCount = performPlayerMeleeAttack(
            combatWorld,
            audio,
            player,
            getEffectiveMeleeDamagePerSwing(dashTargetEnemyType),
            dashStrikeRange,
            dashStrikeConeAngle
          )
          if (meleeHitCount > 0) {
            audio.playMeleeHitSoundAfterSwing(
              equippedMeleeWeapon.meleeHitSoundPath,
              equippedMeleeWeapon.meleeContactTimeMs
            )
          } // end if melee strike connected and can queue follow-up hit sound
          playerMeleeCooldownSeconds = Math.max(playerMeleeCooldownSeconds, equippedMeleeWeapon.meleeCooldownSeconds, recoverySeconds)
        } // end if melee weapon exists to resolve end-of-dash strike
      } // end if dash finished this frame
    } // end if melee dash is active

    if (deltaSeconds > 0) {
      const currentZ = player.z ?? 0
      devVelocityX = (player.x - devPrevX) / deltaSeconds
      devVelocityY = (player.y - devPrevY) / deltaSeconds
      devVelocityZ = (currentZ - devPrevZ) / deltaSeconds
      const currentSpeed = Math.hypot(devVelocityX, devVelocityY, devVelocityZ)
      devApproxAcceleration = (currentSpeed - devPreviousSpeed) / deltaSeconds
      devPreviousSpeed = currentSpeed
      devPrevX = player.x
      devPrevY = player.y
      devPrevZ = currentZ
    } // end if velocity sample is valid

    trace.emit({
      domain: 'inventory',
      event: 'enter',
      payload: {
        frame: updateScheduler.getFrameIndex(),
        playerX: player.x,
        playerY: player.y
      }
    })
    const pickupUpdate = pickupSystem.updatePlayerPresence({
      x: player.x,
      y: player.y,
      z: player.z ?? 0
    })
    if (pickupUpdate.autoCollected.length > 0) {
      const totalCollected = pickupUpdate.autoCollected.reduce((sum, stack) => sum + stack.quantity, 0)
      nextEventTag(`Auto pickup collected ${totalCollected} item(s)`)
      const pickupSpeech = formatStacksForPickupSpeech(pickupUpdate.autoCollected)
      announceInventoryInteraction(pickupSpeech || `Auto pickup collected ${totalCollected} item${totalCollected === 1 ? '' : 's'}.`, {
        cuePath: pickupUpdate.autoCollected.map((stack) => resolveInventoryItemCuePath(stack.itemId)),
        forceCue: true,
        speak: true
      })
    } // end if any auto pickup stacks were collected this frame

    worldItemCleanupCooldownSeconds -= deltaSeconds
    if (worldItemCleanupCooldownSeconds <= 0) {
      worldItemCleanupCooldownSeconds = 2
      const cleanupResult = worldItemPersistence.cleanup(Date.now())
      const totalRemoved = cleanupResult.removedLooseIds.length + cleanupResult.removedContainerIds.length
      if (totalRemoved > 0) {
        nextEventTag(`World item cleanup removed ${totalRemoved} item source(s)`)
      } // end if periodic cleanup removed any items
    } // end if periodic world item cleanup trigger elapsed

    // Update 3D pickup world objects (meshes + audio beacons)
    pickupWorldSystem.update(
      pickupSystem.listLoosePickups().filter(item => worldStreaming.getChunkStateAt(item.position.x, item.position.y) !== 'unloaded'),
      pickupSystem.listContainers().filter(item => worldStreaming.getChunkStateAt(item.position.x, item.position.y) !== 'unloaded'),
      deltaSeconds,
      devPickupBeaconMaxDistance,
      devPickupBeaconIntervalSeconds
    )
    trace.emit({
      domain: 'inventory',
      event: 'exit',
      payload: {
        frame: updateScheduler.getFrameIndex(),
        autoCollectedStacks: pickupUpdate.autoCollected.length,
        hasPrompt: pickupUpdate.prompt !== null
      }
    })

    const hpBeforeCombat = Math.max(0, player.hp)

const groundMobilityPart = getDevPartState('Movement')
const ratedLoad = groundMobilityPart?.ratedLoad ?? 0

const baseEnergyRegenPerSecond = getCurrentEnergyRegenPerSecond(
  effectiveTotalWeight,
  ratedLoad
)
    const passiveEnergyDrainPerSecond = getPassiveEnergyDrainPerSecond()
    const flightEnergyDrainPerSecond = player.isFlying ? flightRuntimeProfile.energyUsePerSecond : 0
    const baseActiveEnergyDrainPerSecond = devInfiniteEp
      ? 0
      : flightEnergyDrainPerSecond + ((player.isBoosting ?? false) ? BOOST_EP_DRAIN_PER_SECOND : 0)
    const activeEnergyDrainPerSecond = Math.max(
      0,
      applyPartEffectsWithDiagnostics(
        baseActiveEnergyDrainPerSecond,
        'activeEnergyDrainPerSecond',
        getPartEffectRuntimeContext(),
        'energy.activeDrain'
      )
    )
    if (activeEnergyDrainPerSecond > 0) {
      devLastActiveEnergyUseTimeMs = timestampMs
    }
    const energyRegenDelayMs = getEnergyRegenDelayMs()
    const energyRegenPerSecond = (timestampMs - devLastActiveEnergyUseTimeMs) >= energyRegenDelayMs
      ? baseEnergyRegenPerSecond
      : 0
    const trackedEnergyDrainPerSecond = passiveEnergyDrainPerSecond + activeEnergyDrainPerSecond
    const energyDrainPerSecond = activeEnergyDrainPerSecond
    devLastEnergyDrain = Math.max(0, trackedEnergyDrainPerSecond)
    const epDelta = (energyRegenPerSecond - energyDrainPerSecond) * deltaSeconds
    if (devInfiniteEp) {
      player.ep = player.maxEp
    } else {
      player.ep = Math.max(0, Math.min(player.maxEp, player.ep + epDelta))
    }
    const flightHeatGain = (player.isFlying && !devInfiniteCooling) ? (flightRuntimeProfile.heatGenerationPerSecond * deltaSeconds) : 0
    devCurrentHeat = devInfiniteCooling ? 0 : Math.min(devMaxHeat, devCurrentHeat + flightHeatGain)
    updateEmergencyCoolingState()
    const passiveCoolingPerSecond = applyPartEffectsWithDiagnostics(
      getPassiveCoolingRatePerSecond(),
      'coolingPerSecond',
      getPartEffectRuntimeContext(),
      'heat.cooling'
    )
    devCurrentHeat = devInfiniteCooling ? 0 : Math.max(0, devCurrentHeat - (passiveCoolingPerSecond * deltaSeconds))
    updateHeatState()
    applyOverheatShutdown()
    applyEnergyStarvationShutdown()

    if (input.speakHpPending) {
      input.speakHpPending = false
      speakPercent('Health', player.hp, player.maxHp)
    } // end if HP speech requested

    if (input.speakEpPending) {
      input.speakEpPending = false
      speakPercent('Energy', player.ep, player.maxEp)
    } // end if EP speech requested

    if (input.speakCoordsPending) {
      input.speakCoordsPending = false
      speakCoordinates(player.x, player.y)
    } // end if coordinate speech requested

    if (input.speakDestinationPending) {
      input.speakDestinationPending = false
      speakCurrentDestinationStatus()
    } // end if destination speech requested

    if (input.refillEpPending) {
      input.refillEpPending = false
      player.ep = player.maxEp
    } // end if EP refill requested

    if (input.refillHpPending) {
      input.refillHpPending = false
      player.hp = player.maxHp
    } // end if HP refill requested

    const pendingManualPing = input.sonarPingPending
    input.sonarPingPending = false
    const shouldTriggerManualPing = pendingManualPing && !player.isFlying

    if (input.spawnTankPending) {
      input.spawnTankPending = false
      spawnRandomEnemy(combatWorld, collisionWorld, player, 'tank')
    } // end if spawn tank pending

    if (input.spawnStrikerPending) {
      input.spawnStrikerPending = false
      spawnRandomEnemy(combatWorld, collisionWorld, player, 'striker')
    } // end if spawn striker pending

    if (input.spawnBrutePending) {
      input.spawnBrutePending = false
      spawnRandomEnemy(combatWorld, collisionWorld, player, 'brute')
    } // end if spawn brute pending

    if (input.spawnHelicopterPending) {
      input.spawnHelicopterPending = false
      spawnRandomEnemy(combatWorld, collisionWorld, player, 'helicopter')
    } // end if spawn helicopter pending

    if (input.spawnBruiserPending) {
      input.spawnBruiserPending = false
      spawnRandomEnemy(combatWorld, collisionWorld, player, 'bruiser')
    } // end if spawn bruiser pending

    if (input.spawnTestDummyPending) {
      input.spawnTestDummyPending = false
      spawnEnemyCloseInFront(combatWorld, collisionWorld, player, 'test-dummy')
    } // end if spawn test dummy pending

    let frameIncomingDamage = 0
    let frameIncomingHeatGain = 0
    let frameIncomingDamageTypes = new Set<IncomingDamageType>()

    streamEnemies(combatWorld, player, TERRAIN_SIZE, entityRadius)
    if (devAiEnabled) population.update(deltaSeconds, player.x, player.y, tryEncounter)
    let combatCounts: ReturnType<typeof getCombatEntityCounts> | undefined
    profiler.mark('Movement and player state')
    if (devAiEnabled) {
      updateScheduler.runTask({
        id: 'ai.combat-ecs',
        priority: 'critical',
        intervalFrames: 1,
        maxDeferralFrames: 3,
        run: () => {
          trace.emit({
            domain: 'ai-decision-loops',
            event: 'enter',
            payload: {
              frame: updateScheduler.getFrameIndex(),
              cadenceFrames: 1
            }
          })
          trace.emit({
            domain: 'combat',
            event: 'enter',
            payload: {
              frame: updateScheduler.getFrameIndex(),
              deltaSeconds
            }
          })
          stepCombatEcsWorld(combatWorld, collisionWorld, audio, player, deltaSeconds, (event) => {
            const appliedAmount = Math.max(0, event.amount)
            if (appliedAmount <= 0) {
              return
            }
            const normalizedType = normalizeIncomingDamageType(event.damageType)
            frameIncomingDamage += appliedAmount
            frameIncomingHeatGain += applyIncomingDamageHeatGain(appliedAmount, normalizedType)
            frameIncomingDamageTypes.add(normalizedType)
          }, {
            shouldSimulateTank: (x, y) => worldStreaming.isPositionActive(x, y),
            shouldSimulateProjectile: (x, y) => worldStreaming.isInSimulationRange(x, y)
          })
          combatCounts = getCombatEntityCounts(combatWorld)
          trace.emit({
            domain: 'combat',
            event: 'exit',
            payload: {
              frame: updateScheduler.getFrameIndex(),
              enemies: combatCounts.enemies,
              projectiles: combatCounts.projectiles
            }
          })
          trace.emit({
            domain: 'ai-decision-loops',
            event: 'exit',
            payload: {
              frame: updateScheduler.getFrameIndex(),
              cadenceFrames: 1
            }
          })
        }
      })
    }
    if (devInfiniteHp && player.hp < hpBeforeCombat) {
      player.hp = hpBeforeCombat
    } // end if restoring HP while infinite HP is active

    if (player.hp < hpBeforeCombat) {
      const rawIncomingDamage = hpBeforeCombat - player.hp
      if (
        player.isFlying
        && flightRuntimeProfile.mode === 'rotor'
        && flightRuntimeProfile.rotorCount >= 2
        && rawIncomingDamage >= 20
      ) {
        const mitigationRatio = clampNumber((flightRuntimeProfile.rotorCount - 1) * 0.11 + ((flightRuntimeProfile.stability - 1) * 0.18), 0, 0.45)
        const recoveredHp = rawIncomingDamage * mitigationRatio
        player.hp = Math.min(player.maxHp, player.hp + recoveredHp)
      } // end if airborne multi-rotor stability mitigation applies

      audio.playPlayerHealthStatusTone(player.hp / Math.max(1, player.maxHp))
      devLastDamageAmount = frameIncomingDamage > 0 ? frameIncomingDamage : rawIncomingDamage
      devLastDamageType = frameIncomingDamageTypes.size === 1
        ? [...frameIncomingDamageTypes][0]!
        : frameIncomingDamageTypes.size > 1
          ? 'incoming(mixed)'
          : 'incoming'
      devLastHitLocation = 'front armor'
      devLastHeatGain = frameIncomingHeatGain > 0
        ? frameIncomingHeatGain
        : applyIncomingDamageHeatGain(rawIncomingDamage, 'incoming')
      nextEventTag(`Player took ${devLastDamageAmount.toFixed(1)} incoming damage (+${devLastHeatGain.toFixed(1)} heat)`)
    } // end if player took damage this frame

    combatCounts ??= getCombatEntityCounts(combatWorld)
    devEnemyCount = combatCounts.enemies
    devProjectileCount = combatCounts.projectiles

    devTimers.set('player.fireCooldown', playerFireCooldownSeconds)
    devTimers.set('player.meleeCooldown', playerMeleeCooldownSeconds)
    devTimers.set('player.meleeDash', activeMeleeDash?.remainingSeconds ?? 0)
    devTimers.set('weapon.reload', isReloading ? (reloadDuration - reloadElapsed) / 1000 : 0)
    devTimers.set('missile.lockProgressMs', missileLockProgressMs)

    audio.updatePlayerHealthStatusAudio(deltaSeconds, player.hp / Math.max(1, player.maxHp))

    audio.updatePlayerEnergyStatusAudio(deltaSeconds, player.ep / Math.max(1, player.maxEp))

    audio.updatePlayerHeatStatusAudio(deltaSeconds, devCurrentHeat / Math.max(1, devMaxHeat))

    updateScheduler.runTask({
      id: 'environment.combat-render-state',
      priority: 'critical',
      intervalFrames: 1,
      maxDeferralFrames: 2,
      run: () => {
        latestCombatRender = getCombatRenderState(combatWorld, true)
      }
    })
    const combatRender = latestCombatRender
    const combatRenderForDisplay = {
      enemies: combatRender.enemies.filter((enemy) => worldStreaming.getChunkStateAt(enemy.x, enemy.y) !== 'unloaded'),
      tanks: combatRender.tanks.filter((tank) => worldStreaming.getChunkStateAt(tank.x, tank.y) !== 'unloaded'),
      bullets: combatRender.bullets.filter((bullet) => worldStreaming.getChunkStateAt(bullet.x, bullet.y) !== 'unloaded'),
      missileExplosions: combatRender.missileExplosions.filter((explosion) => worldStreaming.getChunkStateAt(explosion.x, explosion.y) !== 'unloaded')
    }
    worldStreaming.recordRenderedEntities(combatRenderForDisplay.enemies.length + combatRenderForDisplay.tanks.length)
    worldStreaming.recordProjectileUpdates(combatRenderForDisplay.bullets.length)
    const lockTargets: TargetableEnemyRender[] = []
    for (const enemy of combatRenderForDisplay.enemies) {
      if (worldStreaming.isPositionActive(enemy.x, enemy.y)) lockTargets.push(enemy)
    } // end active enemies
    let activeTanks = 0
    for (const tank of combatRenderForDisplay.tanks) {
      if (!combatWorld.pursuit.has(tank.id) && !worldStreaming.isPositionActive(tank.x, tank.y)) continue
      lockTargets.push(tank)
      if (tank.alive) activeTanks++
    } // end active tanks
    worldStreaming.recordSimulatedAi(activeTanks)
    activeTargetTypeCounts.clear()
    activeAnnouncementTargets.clear()
    for (const target of lockTargets) {
      if (!target.alive) {
        continue
      } // end if target is dead

      activeAnnouncementTargets.set(target.id, target)
      activeTargetTypeCounts.set(target.enemyType, (activeTargetTypeCounts.get(target.enemyType) ?? 0) + 1)
    } // end for each active lock target
    worldStreaming.recordTargetRefinements(lockTargets.length)

    const targetingHotState = input.fireHeld || input.firePending || subsystemModifierHeld || lockTargets.length > 0
    if (targetingHotState !== previousTargetingHotState || lockTargets.length !== previousTargetCount) {
      targetingScheduleEventToken += 1
      previousTargetingHotState = targetingHotState
      previousTargetCount = lockTargets.length
    }

    const headPart = getDevPartState('Head')
    const computerPart = getDevPartState('Computer')
    const utilityPart = getDevPartState('Utility1')
    const isMinigunEquipped = playerWeapon.id === 'basic.minigun'
    const minigunStabilityPenalty = isMinigunEquipped
      ? clampNumber(minigunSustainSeconds / 2.8, 0, 0.55)
      : 0
    const normalizedHeadRange = Math.max(0.4, (headPart.range ?? 100) / 100)
    const headTrackingStabilityBase = Math.max(0.4, normalizedHeadRange * 0.95)
    const computerLockMultiplier = Math.max(0.4, computerPart.lockOn ?? 1)
    const utilitySensorStrength = Math.max(0.5, utilityPart.sensorStrength ?? 1)
    const lockChipCount = countLockChips(computerPart) + countLockChips(utilityPart)
    const chipLockMultiplier = 1 + (Math.min(4, lockChipCount) * 0.06)
    const isHeadOperational = isDevPartOperational('Head')
    const maxLockLevel: LockLevel = isHeadOperational ? 'Platinum' : 'Silver'
    const maxLockProgress = getLockMaxProgressForLevel(maxLockLevel)
    const lockGainMultiplier = (isHeadOperational ? 1 : 0.4) * (1 - (minigunStabilityPenalty * 0.55))

    const lockModifiers = {
      deltaSeconds,
      headLockAcquisition: normalizedHeadRange,
      headTrackingStability: isHeadOperational ? headTrackingStabilityBase : (headTrackingStabilityBase * 0.55),
      computerProcessorSpeed: computerLockMultiplier,
      computerLockRetention: computerLockMultiplier,
      chipLockMultiplier,
      ecmResistance: utilitySensorStrength,
      maxLockLevel,
      lockGainMultiplier
    }

    const lockCandidatesPerSlice = lockTargets.length > 24 ? 10 : lockTargets.length > 12 ? 8 : lockTargets.length
    const lockCandidateSlice = sliceWrapped(lockTargets, targetRefinementSliceCursor, lockCandidatesPerSlice)
    targetRefinementSliceCursor = lockCandidateSlice.nextCursor

    updateScheduler.runTask({
      id: 'targeting.refinement',
      priority: 'critical',
      intervalFrames: targetingHotState ? 1 : 2,
      maxDeferralFrames: 3,
      eventToken: targetingScheduleEventToken,
      queueSize: lockTargets.length,
      run: () => {
        latestLockUpdate = updateTargetLock(
          targetLockState,
          player,
          lockCandidateSlice.slice,
          collisionWorld,
          playerWeapon.lockOnRange,
          playerWeapon.horizontalLockAngle,
          playerWeapon.verticalLockAngle,
          lockModifiers
        )
      }
    })
    const lockUpdate = latestLockUpdate

    if (lockUpdate.switchedTarget) {
      audio.resetTargetLockProgressAudio()
    } // end if switched targets so milestone tracking starts fresh

    if (lockUpdate.currentTargetId !== currentTargetId) {
      currentTargetId = lockUpdate.currentTargetId
      pendingTargetId = lockUpdate.currentTargetId
      pendingTargetStartTime = timestampMs
    } // end if selected target changed

    if (pendingTargetId !== null) {
      const elapsed = timestampMs - pendingTargetStartTime
      if (elapsed >= TARGET_ANNOUNCEMENT_STABILITY_MS) {
        evaluateTargetAnnouncement(pendingTargetId)
        pendingTargetId = null
      }
    } // end if pending target is stabilizing

    devTargetLockedId = lockUpdate.currentTargetId
    if (lockUpdate.lockedTarget !== null) {
      devLastKnownLockTargetName = getLockTargetDisplayName(lockUpdate.lockedTarget)
      devTargetLockedName = devLastKnownLockTargetName
    } else if (targetLockState.retentionActive && targetLockState.retainedTargetId !== null) {
      devTargetLockedName = `${devLastKnownLockTargetName} (retained)`
    } else {
      devTargetLockedName = 'None'
    }
    devTargetLockMaxProgress = maxLockProgress
    const lockProgressDelta = targetLockState.lockProgress - previousPitchAssistLockProgress
    previousPitchAssistLockProgress = targetLockState.lockProgress
    pitchAssistHasTargetLock = lockUpdate.currentTargetId !== null
    pitchAssistLockRefiningActive = lockUpdate.currentTargetId !== null && lockProgressDelta > 0.01
    pitchAssistTargetElevationOffset = getTargetElevationOffset(lockUpdate.lockedTarget)

    // Find current target's position for 3D panning
    let targetPos = undefined
    if (lockUpdate.currentTargetId !== null) {
      const target = combatRender.enemies.find(e => e.id === lockUpdate.currentTargetId)
      if (target) {
        targetPos = { x: target.x, y: target.y, z: 0 }
      }
    }
    audio.updateTargetLockProgressAudio(
      deltaSeconds,
      lockUpdate.isTargetInLockBox,
      targetLockState.lockProgress,
      maxLockProgress,
      lockUpdate.centerError,
      lockUpdate.horizontalOffset,
      lockUpdate.lockRateMultiplier,
      targetPos
    )

    const currentLockLevel = getLockLevelFromProgress(targetLockState.lockProgress)
    const isBronzeLock = lockUpdate.lockedTarget !== null && currentLockLevel === 'Bronze'

    if (lockUpdate.lockedTarget === null) {
      previousSubsystemTargetId = null
      targetLockState.selectedSubsystem = null
      wasSubsystemSelectionUnlocked = false
      lastAnnouncedSubsystemTargetId = null
      lastAnnouncedSubsystemNodeId = null
    } else {
      const targetEntity: TargetLayoutEntity = { layoutId: lockUpdate.lockedTarget.layoutId }
      const targetChanged = previousSubsystemTargetId !== lockUpdate.lockedTarget.id
      const subsystemUnlocked = currentLockLevel !== 'Bronze'
      const subsystemJustUnlocked = subsystemUnlocked && !wasSubsystemSelectionUnlocked

      if (targetChanged) {
        previousSubsystemTargetId = lockUpdate.lockedTarget.id
        targetLockState.selectedSubsystem = getInitialSelectedSubsystem(targetEntity)
      } // end if lock target changed

      if (subsystemUnlocked) {
        const previousSubsystem = targetLockState.selectedSubsystem
        const validSubsystem = resolveValidSelectedSubsystem(targetEntity, previousSubsystem)
        if (previousSubsystem !== null && validSubsystem !== previousSubsystem) {
          announceBlockedAction('subsystem-unavailable', 'Subsystem unavailable')
        } // end if subsystem fell out of exposed/valid state
        targetLockState.selectedSubsystem = validSubsystem
      }

      const navLeftActive = subsystemModifierHeld && cachedTurnLeft
      const navRightActive = subsystemModifierHeld && cachedTurnRight
      const navUpActive = subsystemModifierHeld && cachedLookUp
      const navDownActive = subsystemModifierHeld && cachedLookDown

      const navLeftPressed = navLeftActive && !previousSubsystemNavLeft
      const navRightPressed = navRightActive && !previousSubsystemNavRight
      const navUpPressed = navUpActive && !previousSubsystemNavUp
      const navDownPressed = navDownActive && !previousSubsystemNavDown
      const navDirection: TargetLayoutDirection | null = navLeftPressed
        ? 'left'
        : navRightPressed
          ? 'right'
          : navUpPressed
            ? 'up'
            : navDownPressed
              ? 'down'
              : null

      if (navDirection !== null) {
        if (!subsystemUnlocked) {
          announceBlockedAction('subsystem-lock-bronze', 'Subsystem controls disabled at Bronze lock')
        } else {
          const currentSubsystem = targetLockState.selectedSubsystem
          if (currentSubsystem === null) {
            targetLockState.selectedSubsystem = getInitialSelectedSubsystem(targetEntity)
          } else {
            const adjacentSubsystem = getAdjacentSubsystem(targetEntity, currentSubsystem, navDirection)
            if (adjacentSubsystem !== null) {
              targetLockState.selectedSubsystem = adjacentSubsystem.nodeId
            }
          }
          const postNavigationSubsystem = resolveValidSelectedSubsystem(targetEntity, targetLockState.selectedSubsystem)
          if (targetLockState.selectedSubsystem !== null && postNavigationSubsystem !== targetLockState.selectedSubsystem) {
            announceBlockedAction('subsystem-unavailable', 'Subsystem unavailable')
          } // end if post-navigation subsystem became invalid
          targetLockState.selectedSubsystem = postNavigationSubsystem
        } // end if subsystem controls are unlocked
      } // end if navigation direction was pressed

      if (subsystemUnlocked && targetLockState.selectedSubsystem !== null) {
        const shouldAnnounceSubsystem = subsystemJustUnlocked
          || targetChanged
          || lastAnnouncedSubsystemTargetId !== lockUpdate.lockedTarget.id
          || lastAnnouncedSubsystemNodeId !== targetLockState.selectedSubsystem
        if (shouldAnnounceSubsystem) {
          announceSelectedSubsystem(targetLockState.selectedSubsystem)
          lastAnnouncedSubsystemTargetId = lockUpdate.lockedTarget.id
          lastAnnouncedSubsystemNodeId = targetLockState.selectedSubsystem
        } // end if subsystem selection should be announced
      }

      if (!subsystemUnlocked) {
        lastAnnouncedSubsystemTargetId = null
        lastAnnouncedSubsystemNodeId = null
      }

      wasSubsystemSelectionUnlocked = subsystemUnlocked

      previousSubsystemNavLeft = navLeftActive
      previousSubsystemNavRight = navRightActive
      previousSubsystemNavUp = navUpActive
      previousSubsystemNavDown = navDownActive
    }

    if (!subsystemModifierHeld) {
      previousSubsystemNavLeft = false
      previousSubsystemNavRight = false
      previousSubsystemNavUp = false
      previousSubsystemNavDown = false
    } // end if subsystem modifier released

    const missileRequiresLock = playerWeapon.weaponType === 'missile'
      && (playerWeapon.lockOnTimeMs > 0 || playerWeapon.trackingRating > 0)

    if (playerWeapon.weaponType === 'missile') {
      if (!missileRequiresLock) {
        missileLockProgressMs = 0
        missileLockTargetId = null
        missileLockConfirmed = false
        missileLockToneTimerSeconds = 0
      } else {
      const currentLockId = lockUpdate.lockedTarget?.id ?? null
      if (currentLockId === null) {
        if (missileLockProgressMs > 0 || missileLockConfirmed) {
          audio.playLockLostChirp()
        } // end if missile lock progress existed before loss
        missileLockProgressMs = 0
        missileLockTargetId = null
        missileLockConfirmed = false
        missileLockToneTimerSeconds = 0
      } else {
        if (missileLockTargetId !== currentLockId) {
          missileLockProgressMs = 0
          missileLockConfirmed = false
          missileLockToneTimerSeconds = 0
          missileLockTargetId = currentLockId
        } // end if lock target changed

        if (!missileLockConfirmed) {
          missileLockProgressMs += deltaSeconds * 1000
          missileLockToneTimerSeconds += deltaSeconds
          if (missileLockToneTimerSeconds >= 1) {
            audio.playMissileLockTone()
            missileLockToneTimerSeconds = 0
          } // end if another lock-acquiring tone is due

          if (missileLockProgressMs >= Math.max(0, playerWeapon.lockOnTimeMs)) {
            missileLockConfirmed = true
            audio.playMissileLockConfirmTone()
          } // end if lock-on timer completed
        } // end if missile lock not yet confirmed
      } // end if missile lock candidate exists
      } // end if this missile weapon requires lock behavior
    } else {
      missileLockProgressMs = 0
      missileLockTargetId = null
      missileLockConfirmed = false
      missileLockToneTimerSeconds = 0
    } // end if missile-weapon lock processing

    const canUseCombatInputs = activeMeleeDash === null
    const shouldAttemptShot = canUseCombatInputs && (playerWeapon.isFullAuto ? input.fireHeld : input.firePending)
    if (input.firePending) {
      input.firePending = false
    } // end if consume edge-trigger press

    const minigunEquippedNow = playerWeapon.id === 'basic.minigun'
    minigunFrameRaycasts = 0
    minigunFrameImpactEffects = 0
    minigunFrameTracerCount = 0
    minigunFrameProcessingMs = 0

    if (!minigunEquippedNow) {
      minigunShotAccumulator = 0
      minigunPendingShots = 0
      minigunSustainSeconds = 0
      minigunRecoveryDelaySeconds = 0
      audio.stopMinigunFiringLoop()
    } else if (!shouldAttemptShot) {
      if (input.fireHeld === false) {
        minigunLastTriggerReleaseMs = timestampMs
        minigunRecoveryDelaySeconds = Math.max(minigunRecoveryDelaySeconds, 0.22)
      }
      audio.stopMinigunFiringLoop()
    }

    if (minigunRecoveryDelaySeconds > 0) {
      minigunRecoveryDelaySeconds = Math.max(0, minigunRecoveryDelaySeconds - deltaSeconds)
    } else if (!shouldAttemptShot || !minigunEquippedNow) {
      const recoveryRate = timestampMs - minigunLastTriggerReleaseMs > 650 ? 1.4 : 0.9
      minigunSustainSeconds = Math.max(0, minigunSustainSeconds - (deltaSeconds * recoveryRate))
    }

    minigunRaycastWindowSeconds += deltaSeconds
    if (minigunRaycastWindowSeconds >= 1) {
      minigunRaycastsPerSecond = minigunRaycastsThisSecond
      minigunRaycastsThisSecond = 0
      minigunRaycastWindowSeconds = 0
    }

    if (!input.fireHeld) {
      hasPlayedEmptyClipForCurrentTriggerPull = false
    } // end if trigger is released

    if (shouldAttemptShot && isReloading) {
      if (minigunEquippedNow) {
        audio.stopMinigunFiringLoop()
      }
    }

    if (shouldAttemptShot && !isReloading && (playerFireCooldownSeconds <= 0 || minigunEquippedNow)) {
      const ammoPerShot = Math.max(0, playerWeapon.ammoResourcePerRound)
      const weaponUsesAmmo = ammoPerShot > 0
      const shotEnergyCost = Math.max(0, playerWeapon.energyCostPerShot ?? 0)
      const weaponUsesEnergy = shotEnergyCost > 0
      if (isOverheatShutdownActive()) {
        audio.playNegativeActionTone()
        announceBlockedAction('fire-overheat', 'Cannot fire. Overheated.')
        if (minigunEquippedNow) {
          audio.stopMinigunFiringLoop()
        }
      } else if (isEnergyStarved() && weaponUsesEnergy) {
        audio.playNegativeActionTone()
        announceBlockedAction('fire-energy-starved', 'Cannot fire. Energy starved.')
        if (minigunEquippedNow) {
          audio.stopMinigunFiringLoop()
        }
      } else if (!canUseRangedSubsystem()) {
        audio.playNegativeActionTone()
        announceBlockedAction('fire-ranged-offline', 'Cannot fire. Right arm or right hand is offline.')
        if (minigunEquippedNow) {
          audio.stopMinigunFiringLoop()
        }
      } else if (weaponUsesAmmo && playerWeapon.ammoInClip <= 0) {
        if (!hasPlayedEmptyClipForCurrentTriggerPull) {
          audio.fireGunshot(EMPTY_CLIP_SOUND_PATH)
          announceBlockedAction('fire-empty-clip', 'Cannot fire. Clip is empty.')
          hasPlayedEmptyClipForCurrentTriggerPull = true
        } // end if empty clip sound has not played for this trigger pull
        if (minigunEquippedNow) {
          audio.stopMinigunFiringLoop()
        }
      } else if (weaponUsesEnergy && player.ep < shotEnergyCost) {
        audio.playNegativeActionTone()
        announceBlockedAction('fire-energy-cost', 'Cannot fire. Not enough energy.')
        if (minigunEquippedNow) {
          audio.stopMinigunFiringLoop()
        }
      } else {
        const playerSpeed = Math.hypot(player.x - previousPlayerX, player.y - previousPlayerY) / Math.max(deltaSeconds, 0.0001)
        const maxMoveSpeed = player.isFlying ? flightSpeedLimit : PLAYER_SPEED
        const speedFraction = Math.min(1, playerSpeed / maxMoveSpeed)
        const defaultTargetEnemyType = lockUpdate.lockedTarget?.enemyType
        const effectiveWeaponDamagePerShot = getEffectiveWeaponDamagePerShot(playerWeapon, defaultTargetEnemyType)
        const effectiveWeaponSpreadDegrees = Math.max(
          0,
          applyPartEffectsWithDiagnostics(
            playerWeapon.spreadDegrees,
            'projectileSpreadDegrees',
            getPartEffectRuntimeContext({ currentWeaponType: playerWeapon.weaponType, targetEnemyType: defaultTargetEnemyType }),
            `weapon.spread.${playerWeapon.id}`
          )
        )

        if (minigunEquippedNow) {
          audio.startMinigunFiringLoop()
          minigunRecoveryDelaySeconds = 0.24

          if (!audio.isMinigunLoopActive()) {
            minigunShotAccumulator = 0
            minigunPendingShots = 0
          } else {
            minigunSustainSeconds = Math.min(4, minigunSustainSeconds + deltaSeconds)

            const shotsPerSecond = Math.max(8, 1 / Math.max(0.01, playerWeapon.fireRateCooldownSeconds))
            minigunShotAccumulator += deltaSeconds * shotsPerSecond
            const newlyDueShots = Math.floor(minigunShotAccumulator)
            if (newlyDueShots > 0) {
              minigunPendingShots += newlyDueShots
              minigunShotAccumulator -= newlyDueShots
            }

            const minigunTargets = lockTargets
            updateScheduler.runTask({
              id: 'combat.minigun-hitscan',
              priority: 'critical',
              intervalFrames: 1,
              maxDeferralFrames: 1,
              queueSize: minigunPendingShots,
              run: () => {
                const startMs = performance.now()
                const maxRaycastsPerFrame = 14
                const processCount = Math.max(0, Math.min(maxRaycastsPerFrame, minigunPendingShots))
                if (processCount <= 0) {
                  return
                }

              const minigunPenalty = clampNumber(minigunSustainSeconds / 2.6, 0, 0.6)
              const effectiveStability = Math.max(0.15, (playerWeapon.stability ?? 1) * (1 - (minigunPenalty * 0.65)))
              const baseAccuracy = Math.max(0.05, playerWeapon.accuracy - (minigunPenalty * 0.32))
              const baseHalfAngle = WEAPON_MAX_CONE_RADIANS * Math.max(0, 1 - baseAccuracy)
              const movementPenaltyFactor = speedFraction <= 0
                ? 0
                : speedFraction * (0.9 / effectiveStability)
              const accuracyHalfAngle = baseHalfAngle * (1 + movementPenaltyFactor)

              const playerEyeZ = (player.z ?? 0) + PLAYER_HEIGHT
              const baseYaw = player.angle
              const basePitch = player.pitch
              let processedShots = 0

              for (let shotIndex = 0; shotIndex < processCount; shotIndex += 1) {
                if (weaponUsesAmmo && playerWeapon.ammoInClip < ammoPerShot) {
                  break
                }
                if (weaponUsesEnergy && player.ep < shotEnergyCost) {
                  break
                }

                minigunShotSequence += 1
                const randomYaw = (Math.random() - 0.5) * accuracyHalfAngle * 2
                const randomPitch = (Math.random() - 0.5) * accuracyHalfAngle * 0.65
                const shotYaw = wrapAngle(baseYaw + randomYaw)
                const shotPitch = clampNumber(basePitch + randomPitch, -MAX_LOOK_PITCH, MAX_LOOK_PITCH)

                const dirX = Math.cos(shotYaw) * Math.cos(shotPitch)
                const dirY = Math.sin(shotYaw) * Math.cos(shotPitch)
                const dirZ = -Math.sin(shotPitch)
                const maxRange = Math.max(1, playerWeapon.maxRange)
                const shotEnd = {
                  x: player.x + (dirX * maxRange),
                  y: player.y + (dirY * maxRange),
                  z: playerEyeZ + (dirZ * maxRange)
                }

                const worldHit = traceWorldHit3D(
                  collisionWorld,
                  { x: player.x, y: player.y, z: playerEyeZ },
                  shotEnd,
                  0.02
                )
                const terrainGroundHit = (() => {
                  if (dirZ >= -0.0001) {
                    return null
                  }
                  const distanceToGround = playerEyeZ / -dirZ
                  if (!Number.isFinite(distanceToGround) || distanceToGround <= 0 || distanceToGround > maxRange) {
                    return null
                  }
                  return {
                    distance: distanceToGround,
                    x: player.x + (dirX * distanceToGround),
                    y: player.y + (dirY * distanceToGround),
                    z: 0
                  }
                })()
                minigunFrameRaycasts += 1
                minigunRaycastsThisSecond += 1

                const worldHitDistance = Math.min(
                  worldHit?.distance ?? Number.POSITIVE_INFINITY,
                  terrainGroundHit?.distance ?? Number.POSITIVE_INFINITY,
                  maxRange
                )
                const targetHit = findNearestHitscanTargetAlongRay(
                  player.x,
                  player.y,
                  playerEyeZ,
                  dirX,
                  dirY,
                  dirZ,
                  worldHitDistance,
                  minigunTargets
                )

                const tracerDistance = targetHit?.hitDistance ?? worldHitDistance
                const tracerEndX = player.x + (dirX * tracerDistance)
                const tracerEndY = player.y + (dirY * tracerDistance)
                const tracerEndZ = playerEyeZ + (dirZ * tracerDistance)
                const tracerModulo = minigunSustainSeconds > 1.4 ? 2 : 1
                if (minigunShotSequence % tracerModulo === 0) {
                  threeRenderer.submitMinigunTracer(
                    player.x,
                    playerEyeZ,
                    player.y,
                    tracerEndX,
                    tracerEndZ,
                    tracerEndY,
                    0.08
                  )
                  minigunFrameTracerCount += 1
                }

                if (targetHit && targetHit.hitDistance <= worldHitDistance) {
                  const effectiveMinigunDamage = getEffectiveWeaponDamagePerShot(playerWeapon, targetHit.enemyType)
                  const hitResult = applyDirectHitscanDamage(
                    combatWorld,
                    targetHit.targetId,
                    effectiveMinigunDamage,
                    audio,
                    player,
                    true
                  )
                  if (hitResult) {
                    audio.reportMinigunSuppressionImpact({
                      worldX: targetHit.hitX,
                      worldY: targetHit.hitY,
                      worldZ: targetHit.hitZ,
                      listenerX: player.x,
                      listenerY: player.y,
                      listenerAngle: player.angle,
                      surfaceMaterial: SURFACE_MATERIAL.metal,
                      isEnemyImpact: true,
                      isPlayerEngagedTarget: true
                    })
                    const shouldSpawnImpact = minigunFrameImpactEffects < 6
                      && (minigunShotSequence % (minigunSustainSeconds > 1.2 ? 5 : 3) === 0)
                    if (shouldSpawnImpact) {
                      const impactDist = Math.hypot(
                        targetHit.hitX - minigunLastImpactX,
                        targetHit.hitY - minigunLastImpactY,
                        targetHit.hitZ - minigunLastImpactZ
                      )
                      if (!Number.isFinite(impactDist) || impactDist > 0.55 || (timestampMs - minigunLastImpactTimeMs) > 45) {
                        threeRenderer.submitMinigunImpact(targetHit.hitX, targetHit.hitZ, targetHit.hitY, 0.08, 0.11)
                        minigunFrameImpactEffects += 1
                        minigunLastImpactX = targetHit.hitX
                        minigunLastImpactY = targetHit.hitY
                        minigunLastImpactZ = targetHit.hitZ
                        minigunLastImpactTimeMs = timestampMs
                      }
                    }
                    if (minigunShotSequence % 10 === 0) {
                      audio.playTankHitConfirm(hitResult.position.x, hitResult.position.y, player.x, player.y, player.angle)
                    }
                  }
                } else if (worldHit) {
                  audio.reportMinigunSuppressionImpact({
                    worldX: worldHit.x,
                    worldY: worldHit.y,
                    worldZ: worldHit.z,
                    listenerX: player.x,
                    listenerY: player.y,
                    listenerAngle: player.angle,
                    surfaceMaterial: resolveWorldSurfaceMaterial(worldHit.x, worldHit.y, worldHit.obstacleType),
                    isEnemyImpact: false,
                    isPlayerEngagedTarget: false
                  })
                  const shouldSpawnImpact = minigunFrameImpactEffects < 5
                    && (minigunShotSequence % (minigunSustainSeconds > 1.2 ? 6 : 4) === 0)
                  if (shouldSpawnImpact) {
                    threeRenderer.submitMinigunImpact(worldHit.x, worldHit.z, worldHit.y, 0.065, 0.1)
                    minigunFrameImpactEffects += 1
                  }
                } else if (terrainGroundHit) {
                  audio.reportMinigunSuppressionImpact({
                    worldX: terrainGroundHit.x,
                    worldY: terrainGroundHit.y,
                    worldZ: terrainGroundHit.z,
                    listenerX: player.x,
                    listenerY: player.y,
                    listenerAngle: player.angle,
                    surfaceMaterial: resolveWorldSurfaceMaterial(terrainGroundHit.x, terrainGroundHit.y),
                    isEnemyImpact: false,
                    isPlayerEngagedTarget: false
                  })
                  const shouldSpawnImpact = minigunFrameImpactEffects < 5
                    && (minigunShotSequence % (minigunSustainSeconds > 1.2 ? 6 : 4) === 0)
                  if (shouldSpawnImpact) {
                    threeRenderer.submitMinigunImpact(terrainGroundHit.x, terrainGroundHit.z, terrainGroundHit.y, 0.065, 0.1)
                    minigunFrameImpactEffects += 1
                  }
                }

                if (weaponUsesAmmo) {
                  playerWeapon.ammoInClip = Math.max(0, playerWeapon.ammoInClip - ammoPerShot)
                }
                if (weaponUsesEnergy) {
                  consumePlayerEnergy(shotEnergyCost)
                }
                processedShots += 1
              }

              minigunPendingShots = Math.max(0, minigunPendingShots - processedShots)
              if (processedShots > 0) {
                const totalHeatGain = getWeaponHeatPerShot(playerWeapon)
                  * processedShots
                  * Math.max(0, devHeatMultiplier)
                devLastHeatGain = totalHeatGain
                devCurrentHeat = Math.min(devMaxHeat, devCurrentHeat + totalHeatGain)
                updateState.muzzleFlashTimer = MUZZLE_FLASH_DURATION
                if (weaponUsesAmmo && playerWeapon.ammoInClip <= 0) {
                  hasPlayedEmptyClipForCurrentTriggerPull = true
                }
              }

                minigunFrameProcessingMs += (performance.now() - startMs)
              }
            })
          }
        } else if (playerWeapon.weaponType === 'missile') {
          audio.stopMinigunFiringLoop()
          const lockedTargetId = lockUpdate.lockedTarget?.id ?? null
          if (missileRequiresLock && (!missileLockConfirmed || lockedTargetId === null)) {
            audio.playNegativeActionTone()
            announceBlockedAction('fire-missile-lock', 'Cannot fire missile. Lock is not confirmed.')
          } else {
            audio.fireGunshot(playerWeapon.fireSoundPath)
            updateState.muzzleFlashTimer = MUZZLE_FLASH_DURATION
            if (playerWeapon.fireRateCooldownSeconds > 0) {
              playerFireCooldownSeconds = playerWeapon.fireRateCooldownSeconds
            } // end if fire rate applies

            const missilesPerShot = Math.max(1, Math.round(playerWeapon.projectileCount))
            const effectiveMissileAccuracy = isBronzeLock ? 0 : playerWeapon.accuracy
            for (let missileIndex = 0; missileIndex < missilesPerShot; missileIndex += 1) {
              // Ticket 23: missile routing is always center-mass blast; subsystem routing is intentionally ignored.
              spawnPlayerMissile(
                combatWorld,
                player,
                lockedTargetId,
                effectiveWeaponDamagePerShot,
                playerWeapon.bulletSpeed,
                playerWeapon.maxRange,
                playerWeapon.projectileSize,
                playerWeapon.trackingRating,
                playerWeapon.explosionRadius,
                playerWeapon.explosionDamage,
                playerWeapon.explosionSounds,
                playerWeapon.projectileType === 'rocket' ? 'rocket' : 'missile',
                effectiveMissileAccuracy,
                speedFraction,
                playerWeapon.stability ?? 1
              )
            } // end for each missile in shot
            if (shotEnergyCost > 0) {
              consumePlayerEnergy(shotEnergyCost)
            }
            if (weaponUsesAmmo) {
              playerWeapon.ammoInClip = Math.max(0, playerWeapon.ammoInClip - 1)
            }
            applyWeaponHeatGain(playerWeapon)
          } // end if missile shot blocked or fired
        } else {
          audio.stopMinigunFiringLoop()
          const effectiveDirectFireAccuracy = isBronzeLock ? 0 : playerWeapon.accuracy
          audio.fireGunshot(playerWeapon.fireSoundPath)
          updateState.muzzleFlashTimer = MUZZLE_FLASH_DURATION
          if (playerWeapon.fireRateCooldownSeconds > 0) {
            playerFireCooldownSeconds = playerWeapon.fireRateCooldownSeconds
          } // end if fire rate applies
          if (lockUpdate.lockedTarget !== null) {
            spawnPlayerBulletToward(
              combatWorld,
              player,
              lockUpdate.lockedTarget.x,
              lockUpdate.lockedTarget.y,
              lockUpdate.lockedTarget.height + PLAYER_HEIGHT,
              effectiveDirectFireAccuracy,
              speedFraction,
              playerWeapon.stability ?? 1,
              effectiveWeaponDamagePerShot,
              playerWeapon.bulletSpeed,
              playerWeapon.maxRange,
              playerWeapon.projectileSize,
              playerWeapon.projectileType,
              playerWeapon.projectileCount,
              effectiveWeaponSpreadDegrees
            )
          } else {
            spawnPlayerBullet(
              combatWorld,
              player,
              effectiveWeaponDamagePerShot,
              playerWeapon.bulletSpeed,
              playerWeapon.maxRange,
              playerWeapon.projectileSize,
              playerWeapon.projectileType,
              effectiveDirectFireAccuracy,
              speedFraction,
              playerWeapon.stability ?? 1,
              playerWeapon.projectileCount,
              effectiveWeaponSpreadDegrees
            )
          } // end if locked target for accuracy cone
          if (shotEnergyCost > 0) {
            consumePlayerEnergy(shotEnergyCost)
          }
          if (weaponUsesAmmo) {
            playerWeapon.ammoInClip = Math.max(0, playerWeapon.ammoInClip - 1)
          }
          applyWeaponHeatGain(playerWeapon)
        } // end if weapon firing mode
      } // end if weapon has ammo in clip and subsystem is online
    } // end if fire input and cooldown allow

    if (input.meleePending) {
      input.meleePending = false
      if (isOverheatShutdownActive()) {
        audio.playNegativeActionTone()
      } else if (!canUseMeleeSubsystem()) {
        audio.playNegativeActionTone()
      } else if (!equippedMeleeWeapon) {
      } else if (playerMeleeCooldownSeconds > 0) {
      } else if (activeMeleeDash === null && equippedMeleeWeapon && playerMeleeCooldownSeconds <= 0) {
        const dashTarget = findMeleeDashTarget()
        activeMeleeDash = {
          remainingSeconds: MELEE_DASH_DURATION_SECONDS,
          targetEnemyId: dashTarget?.id ?? null
        }
        audio.fireGunshot(MELEE_DASH_SOUND_PATH)
      } // end if melee weapon is equipped and ready
    } // end if melee input was pressed

    profiler.mark('Combat and targeting')
    const playerAudioState = {
      position: { x: player.x, y: player.y, z: player.z ?? 0 },
      angle: player.angle,
      velocity: {
        x: (player.x - previousPlayerX) / Math.max(deltaSeconds, 0.0001),
        y: (player.y - previousPlayerY) / Math.max(deltaSeconds, 0.0001),
        z: ((player.z ?? 0) - previousPlayerZ) / Math.max(deltaSeconds, 0.0001)
      },
      isFlying: !!player.isFlying
    }
    const enemyAudioStates = combatRenderForDisplay.tanks.map((tank) => ({
      id: `tank-${tank.id}`,
      type: tank.enemyType,
      category: tank.airborne ? 'air' : 'ground',
      position: { x: tank.x, y: tank.y, z: tank.height },
      radius: tank.radius,
      velocity: { x: tank.velocityX, y: tank.velocityY, z: 0 },
      facingAngle: tank.angle,
      isMoving: Math.hypot(tank.velocityX, tank.velocityY) > 0.05,
      isAlive: tank.alive,
      height: tank.height,
      positionalLoopSound: tank.positionalLoopSound,
      loopSoundMaxDistance: tank.loopSoundMaxDistance,
      loopSoundPauseIntervalMs: tank.loopSoundPauseIntervalMs,
      stopLoopSoundWhileStationary: tank.stopLoopSoundWhileStationary
    }))
    const prioritizedEnemyAudioStates = enemyAudioStates.filter((enemy, index) => {
      const isActiveChunk = worldStreaming.isPositionActive(enemy.position.x, enemy.position.y)
      if (isActiveChunk || combatWorld.pursuit.has(combatRenderForDisplay.tanks[index]!.id)) {
        return true
      }
      const distanceToPlayer = Math.hypot(enemy.position.x - player.x, enemy.position.y - player.y, enemy.position.z - (player.z ?? 0))
      return distanceToPlayer <= 42
    })
    trace.emit({
      domain: 'audio-system',
      event: 'enter',
      payload: {
        frame: updateScheduler.getFrameIndex(),
        deltaSeconds,
        emitters: prioritizedEnemyAudioStates.length
      }
    })
    worldStreaming.recordAudioEmitters(prioritizedEnemyAudioStates.length)

    const destinationPoi = getDestinationPoi()
    const destinationHasChanged = destinationPoi?.id !== destinationPoiId
    if (destinationHasChanged || shouldTriggerManualPing || prioritizedEnemyAudioStates.length > 0) {
      audioScheduleEventToken += 1
    }

    updateScheduler.runTask({
      id: 'audio.navigation-cue',
      priority: destinationPoi ? 'medium' : 'dormant',
      intervalFrames: destinationPoi ? 1 : 8,
      maxDeferralFrames: 6,
      eventToken: audioScheduleEventToken,
      run: () => {
        audio.updateNavigationDestinationCue(playerAudioState, destinationPoi?.position ?? null)
      }
    })

    if (shouldTriggerManualPing) {
      audio.triggerActiveSonar(playerAudioState, prioritizedEnemyAudioStates, collisionWorld, sprites)
    } // end if manual sonar ping was requested

    const emittersPerAudioSlice = prioritizedEnemyAudioStates.length > 20
      ? 8
      : prioritizedEnemyAudioStates.length > 8
        ? 6
        : Math.max(1, prioritizedEnemyAudioStates.length)
    const audioEmitterSlice = sliceWrapped(prioritizedEnemyAudioStates, ambienceSliceCursor, emittersPerAudioSlice)
    ambienceSliceCursor = audioEmitterSlice.nextCursor

    pendingAudioSeconds += deltaSeconds
    updateScheduler.runTask({
      id: 'audio.occlusion-and-runtime',
      priority: prioritizedEnemyAudioStates.length > 0 ? 'high' : 'low',
      intervalFrames: prioritizedEnemyAudioStates.length > 0 ? 1 : 3,
      maxDeferralFrames: 4,
      eventToken: audioScheduleEventToken,
      queueSize: prioritizedEnemyAudioStates.length,
      run: () => {
        audio.updateFrameAudio(
          pendingAudioSeconds,
          playerAudioState,
          audioEmitterSlice.slice,
          collisionWorld,
          sprites,
          prioritizedEnemyAudioStates
        )
        pendingAudioSeconds = 0
      } // end audio update
    })

    const audioDiagnostics = audio.getAudioDiagnostics()
    worldStreaming.recordAudioNodes(audioDiagnostics.activeEnemyRuntimes + audioDiagnostics.occlusionEmitters)
    worldStreaming.recordEffectUpdates(
      combatRenderForDisplay.bullets.reduce((count, bullet) => count + Number(bullet.kind === 'rocket' || bullet.kind === 'missile'), 0)
      + combatRenderForDisplay.missileExplosions.length
    )
    trace.emit({
      domain: 'audio-system',
      event: 'exit',
      payload: {
        frame: updateScheduler.getFrameIndex(),
        activeEnemyRuntimes: audioDiagnostics.activeEnemyRuntimes,
        occlusionEmitters: audioDiagnostics.occlusionEmitters
      }
    })

    profiler.mark('Spatial audio')
    previousPlayerX = player.x
    previousPlayerY = player.y
    previousPlayerZ = player.z ?? 0
    profiler.add('Collision rays (included above)', collisionWorld.frameMetric.raycastTotalMs)
    if (!present) return
    if (awarenessStatusElement) {
      const rateOfFireLabel = playerWeapon.fireRateCooldownSeconds > 0
        ? `${(1 / playerWeapon.fireRateCooldownSeconds).toFixed(2)}/s`
        : 'Unlimited'
      const meleeName = equippedMeleeWeapon?.name ?? 'None'
      const rangedDamage = getEffectiveWeaponDamagePerShot(playerWeapon)
      const meleeDamage = equippedMeleeWeapon ? getEffectiveMeleeDamagePerSwing() : 0
      const meleeRate = equippedMeleeWeapon?.meleeCooldownSeconds
      const meleeRange = equippedMeleeWeapon?.reach ?? 0
      if (awarenessWeaponNameElement) setHudText(awarenessWeaponNameElement, `${playerWeapon.name} | R: ${meleeName}`)
      if (awarenessWeaponTypeElement) setHudText(awarenessWeaponTypeElement, `${playerWeapon.weaponType} | clip ${playerWeapon.ammoInClip}/${playerWeapon.clipSize}`)
      if (awarenessWeaponDamageElement) setHudText(awarenessWeaponDamageElement, `${rangedDamage} | ${meleeDamage}`)
      if (awarenessWeaponRateElement) setHudText(awarenessWeaponRateElement, `${rateOfFireLabel} | ${isReloading ? 'Reloading...' : `${meleeRate?.toFixed(2) ?? '0.00'}s`}`)
      if (awarenessWeaponRangeElement) setHudText(awarenessWeaponRangeElement, `${playerWeapon.maxRange.toFixed(1)} | ${meleeRange.toFixed(1)}`)
      if (awarenessWeaponProjectilesElement) setHudText(awarenessWeaponProjectilesElement, `${playerWeapon.projectileCount} | reload ${getWeaponReloadCost(playerWeapon)}`)
      if (awarenessWeaponSpreadElement) setHudText(awarenessWeaponSpreadElement, `${playerWeapon.spreadDegrees.toFixed(1)}°`)
      if (awarenessWeaponAccuracyElement) setHudText(awarenessWeaponAccuracyElement, `${(playerWeapon.accuracy * 100).toFixed(1)}%`)
    } // end if weapon info element exists

    if (sonarStatusElement) {
      const centered = mapToCenteredCoordinates(player.x, player.y)
      const destinationLabel = destinationPoi
        ? `${destinationPoi.name}, ${Math.hypot(destinationPoi.position.x - player.x, destinationPoi.position.y - player.y).toFixed(1)}`
        : 'None'
      if (sonarCoordinatesElement) setHudText(sonarCoordinatesElement, `X ${centered.x.toFixed(1)}, Y ${centered.y.toFixed(1)}`)
      if (sonarRadarRangeElement) setHudText(sonarRadarRangeElement, AUDIO_NAVIGATION_CONFIG.radarDetectionRange.toFixed(0))
      if (sonarDestinationElement) setHudText(sonarDestinationElement, destinationLabel)
    } // end if coordinate/radar/destination element exists

    const hpPercent = Math.max(0, Math.min(100, Math.round((player.hp / Math.max(1, player.maxHp)) * 100)))
    const epPercent = Math.max(0, Math.min(100, Math.round((player.ep / Math.max(1, player.maxEp)) * 100)))
    const heatPercent = Math.max(0, Math.min(100, Math.round((devCurrentHeat / Math.max(1, devMaxHeat)) * 100)))
    if (playerNameElement) {
      setHudText(playerNameElement, player.name)
    } // end if player name element exists
    if (hpBarLabelElement) {
      setHudText(hpBarLabelElement, `${Math.round(player.hp)} / ${Math.round(player.maxHp)}`)
    } // end if HP label element exists
    if (epBarLabelElement) {
      setHudText(epBarLabelElement, `${Math.round(player.ep)} / ${Math.round(player.maxEp)}`)
    } // end if EP label element exists
    if (heatBarLabelElement) {
      setHudText(heatBarLabelElement, `${Math.round(devCurrentHeat)} / ${Math.round(devMaxHeat)}`)
    } // end if heat label element exists
    if (ammoResourceLabelElement) {
      setHudText(ammoResourceLabelElement, `${Math.round(getUniversalAmmoResource())} | clip ${playerWeapon.ammoInClip}/${playerWeapon.clipSize}${isReloading ? ' | RELOADING' : ''}`)
    } // end if universal ammo label exists
    if (hpBarFillElement instanceof HTMLElement) {
      if (hpBarFillElement.style.width !== `${hpPercent}%`) hpBarFillElement.style.width = `${hpPercent}%`
    } // end if HP fill element exists
    if (epBarFillElement instanceof HTMLElement) {
      if (epBarFillElement.style.width !== `${epPercent}%`) epBarFillElement.style.width = `${epPercent}%`
    } // end if EP fill element exists
    if (heatBarFillElement instanceof HTMLElement) {
      if (heatBarFillElement.style.width !== `${heatPercent}%`) heatBarFillElement.style.width = `${heatPercent}%`
    } // end if heat fill element exists

    updateRuntimeDebugOverlay()

    profiler.mark('Interface')
    const muzzleFlashAlpha = updateState.muzzleFlashTimer / MUZZLE_FLASH_DURATION

    if (threeRenderer.enabled && !isWorldMapVisible) {
      profiler.draw()
      threeRenderer.renderFrame({
        enemies: combatRenderForDisplay.enemies,
        tanks: combatRenderForDisplay.tanks,
        bullets: combatRenderForDisplay.bullets,
        missileExplosions: combatRenderForDisplay.missileExplosions,
        deltaSeconds: frameSeconds,
        player,
        muzzleFlashAlpha,
        lockedTankId: targetLockState.currentTargetId,
        horizontalLockAngle: playerWeapon.horizontalLockAngle,
        verticalLockAngle: playerWeapon.verticalLockAngle
      })
      const rendererDiagnostics = threeRenderer.getDiagnostics()
      worldStreaming.recordDrawCalls(rendererDiagnostics.drawCalls)
    } // end if map overlay is hidden

    worldStreaming.recordRaycasts(collisionWorld.frameMetric.raycastCount)

    if (isWorldMapVisible) {
      const overview = combatWorld.sleepingCount ? getCombatRenderState(combatWorld) : combatRender
      worldMapOverlay.renderFrame({ player, enemies: overview.enemies, tanks: overview.tanks })
    } // end visible overview

    profiler.mark('Render CPU including submission')
  } // end simulate

  document.addEventListener('visibilitychange', () => {
    simulation.reset()
    if (isReloading) audio.cancelReload()
    lastTimeMs = performance.now()
  }) // end visibility reset

  const gameLoop = (timestampMs: number): void => {
    const elapsedMs = Math.max(0, timestampMs - lastTimeMs)
    lastTimeMs = timestampMs
    if (input.toggleWorldMapPending) {
      input.toggleWorldMapPending = false
      if (activeMeleeDash === null) {
        isWorldMapVisible = !isWorldMapVisible
        worldMapOverlay.setVisible(isWorldMapVisible)
      } // end map change
    } // end toggle
    if (isPaused || document.hidden || devTimeScale === 0) {
      simulation.reset()
      if (devTimeScale === 0 && isReloading) audio.cancelReload()
      if (!document.hidden) {
        updateRuntimeDebugOverlay()
        // Pause panels refresh on open, tab changes and commands.
        if (isWorldMapVisible) {
          const state = getCombatRenderState(combatWorld)
          worldMapOverlay.renderFrame({ player, enemies: state.enemies, tanks: state.tanks })
        } // end paused map
      } // end visible
    } else if (elapsedMs > 0) { // active gameplay
      profiler.begin(elapsedMs)
      // A single streaming budget per animation callback, even during catch-up ticks.
      worldStreaming.beginFrame()
      worldStreaming.update(player.x, player.y)
      const result = simulation.advance(elapsedMs, devTimeScale, simulate)
      profiler.finish(result.count, result.dropped)
      devFps = profiler.fps
    } // end gameplay
    requestAnimationFrame(gameLoop)
  } // end function gameLoop

  // Restore the player and encounters before the first simulation tick.
  loadPlayerRuntimeSnapshot()

  requestAnimationFrame((timestampMs) => {
    lastTimeMs = timestampMs
    requestAnimationFrame(gameLoop)
  }) // end initial animation frame
} // end function startTestMap

startTestMap()
