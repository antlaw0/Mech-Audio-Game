import { MissileThreatManager } /* warnings */ from './missile-threat-manager.js'
import type { AudioController } /* test double */ from './types.js'
import { createPlayer, createInputState } /* fresh player */ from './player-state.js'
import { createPilotLockState, stepPilotLock } /* transitions */ from './pilot-lock.js'
import { describeSelection, navigateSubsystem } /* speech and controls */ from './subsystem-navigation.js'
import { EnemyComponents } /* damage */ from './component-damage.js'
import { createMinigunSpool } /* timer */ from './weapon-timing.js'
import { resolveHeatState, getEnergyHeatMultiplier } /* energy */ from './resource-policy.js'
import { applyEmptyEnergyShutdown } /* descent */ from './flight-control-state.js'
import { createItemDatabase } /* definitions */ from '../systems/inventory/itemDatabase.js'
import { createInventoryManager } /* cargo */ from '../systems/inventory/inventoryManager.js'
import { DEFAULT_ITEM_DEFINITIONS } /* authored items */ from '../data/items/definitions.js'
import { getOverencumbranceState, getTotalMechWeight } /* weight */ from '../systems/weight/mechWeight.js'

export const scenarioIds = ['baseline','missile-threat','multi-enemy','targeting','navigation','weapon-timing','damaged-subsystems',
  'energy-starved','overheat','inventory-full','overweight','garage-loadout'] as const

export function lockNotice(event: string): string {
  return event === 'acquired' ? 'Target lock engaged. General targeting.'
    : event === 'released' ? 'Manual control'
    : event === 'lost' ? 'Target lost. Manual control' : 'No target in range'
} // lockNotice

// No global RNG, live ECS, save store, speech synthesis or DOM calls. A rerun creates all state afresh.
export function runScenario(id: string): string[] {
  if (!scenarioIds.some(name => name === id)) throw Error('Choose a scenario: ' + scenarioIds.join(', '))
  const player = createPlayer()
  const body = new EnemyComponents('HumanoidMech',100,0.5)
  const lock = createPilotLockState()
  const report = ['Isolated scenario: ' + id, 'Seed 1, fixed inputs. Player ' + [player.x,player.y,player.z].join(', ')
    + '. Test loadout: minigun, 80 installed weight, 100 rated load. No world pickups.',
    'Stationary humanoid 9 at +9,0. Alternative candidate 4 at +12,0.']
  function check(action: string, actual: unknown, expected: unknown): void {
    if (actual !== expected) throw Error(id + ' / ' + action + ' expected ' + String(expected) + ', observed ' + String(actual))
    report.push(action + ': ' + String(actual))
  } // check
  switch (id) {
    case 'baseline':
    case 'multi-enemy':
    case 'targeting': {
      check('No automatic acquisition',stepPilotLock(lock,false,9,false,false,0.1),null)
      const acquired = stepPilotLock(lock,true,9,false,false,0.1)
      check('Acquire',acquired,'acquired')
      check('Notification request',lockNotice(acquired ?? ''),'Target lock engaged. General targeting.')
      stepPilotLock(lock,false,4,true,false,0.25)
      check('Retain through brief obstruction',lock.targetId,9)
      check('Release',stepPilotLock(lock,true,4,true,true,0.1),'released')
      check('Manual control',lock.targetId,null)
      if (id === 'multi-enemy') {
        stepPilotLock(lock,true,4,false,false,0.1)
        check('Destroyed target',stepPilotLock(lock,false,9,false,false,0.1),'lost')
        check('No silent switch',lock.targetId,null)
      } // second candidate
      if (id === 'targeting') check('No candidate',stepPilotLock(lock,true,null,false,false,0.1),'unavailable')
      break
    } // targeting
    case 'navigation':
    case 'damaged-subsystems': {
      const part = navigateSubsystem(body,null,'left')
      check('Select left',part,'LeftArm')
      check('Spoken label',describeSelection(part,{} /* no health */),'Left Arm')
      if (id === 'damaged-subsystems') {
        const hit = { side:-0.35, up:0 } // arm impact
        check('First impact',body.hit(hit,18),'LeftArm')
        check('Integrity',body.integrity('LeftArm',82),28)
        body.hit(hit,10)
        check('Disabled',body.disabled.has('LeftArm'),true)
        check('Attack rate',body.attackRate,0.5)
        check('Skip disabled arm',navigateSubsystem(body,null,'left',body.disabled) === part,false)
      } // damage
      check('Return to general',navigateSubsystem(body,part,'general'),null)
      break
    } // navigation
    case 'weapon-timing': {
      const spool = createMinigunSpool()
      check('Trigger down',spool.ready(0),false)
      check('Before spin-up',spool.ready(1778),false)
      check('Firing permitted',spool.ready(1779),true)
      spool.reset()
      check('After release',spool.ready(2000),false)
      break
    } // weapon
    case 'missile-threat': {
      const warnings: string[] = []
      const audio = {
        play_missile_warning:(state:string) => warnings.push(state),
        stop_missile_warning:() => warnings.push('stop'),
        play_flyby_sound:() => warnings.push('flyby')
      } /* spy */ as unknown as AudioController
      const manager = new MissileThreatManager()
      for (const distance of [24,18,12,6,3]) {
        const missile = { id:1,x:player.x + distance,y:player.y,speed:12,velocityX:-12,velocityY:0,damage:10,blastRadius:2,targetsPlayer:true } // incoming
        manager.update({ missiles:[missile],playerX:player.x,playerY:player.y,playerAngle:0,deltaSeconds:0.5 } /* tick */,audio)
      } // approach
      check('Initial warning',warnings[0],'detection')
      check('Close warning',warnings[warnings.length-1],'terminal')
      manager.update({ missiles:[],playerX:player.x,playerY:player.y,playerAngle:0,deltaSeconds:0.5 } /* clear */,audio)
      check('Threat gone',warnings.includes('stop'),true)
      break
    } // missile
    case 'energy-starved': {
      const input = createInputState()
      input.flightTogglePending = input.boostTogglePending = true
      player.isFlying = player.isBoosting = true
      player.flightState = 'airborne'
      player.z = 4
      player.ep = 0
      const requests: string[] = []
      const shutDown = () => applyEmptyEnergyShutdown(player,input,() => requests.push('boost'),() => requests.push('descent'))
      shutDown()
      check('Controlled descent',player.flightState,'descending')
      check('Boost stopped',player.isBoosting,false)
      check('Pending commands cleared',input.flightTogglePending || input.boostTogglePending,false)
      shutDown()
      check('One request per transition',requests.join(','),'boost,descent')
      break
    } // movement
    case 'overheat': {
      const hot = resolveHeatState(100,100,'NORMAL')
      check('At capacity',hot,'OVERHEAT')
      check('Energy multiplier',getEnergyHeatMultiplier(hot),0)
      check('Still overheated',resolveHeatState(26,100,hot),'OVERHEAT')
      check('Recovered',resolveHeatState(25,100,hot),'NORMAL')
      break
    } // thermal recovery
    default: {
      const itemDatabase = createItemDatabase(DEFAULT_ITEM_DEFINITIONS)
      const cargo = createInventoryManager({ itemDatabase } /* player */)
      const supply = createInventoryManager({ itemDatabase } /* supply */)
      const ammo = 'ammo_resource'
      const quantity = itemDatabase.getById(ammo)!.maxStackSize
      supply.addItem(ammo,quantity)
      check('Transfer one authored stack',supply.transferItem(cargo,ammo,quantity),quantity)
      check('Supply remaining',supply.getQuantity(ammo),0)
      const load = (installed: number) => getOverencumbranceState(getTotalMechWeight(installed,cargo.getCargoWeight()),100).state
      check('Loaded weight',load(80),'severe')
      if (id === 'garage-loadout') check('Lighter equipment',load(10),'normal')
      if (id === 'inventory-full') check('Stack quantity',cargo.getQuantity(ammo),quantity)
      cargo.transferItem(supply,ammo,quantity)
      check('Unloaded weight',load(80),'normal')
      break
    } // cargo and equipment
  } // scenario
  return report
} // runScenario
