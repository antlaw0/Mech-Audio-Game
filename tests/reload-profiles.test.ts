import assert from 'node:assert/strict'
import { existsSync,readFileSync } /* read only */ from 'node:fs'
import test from 'node:test'
import { defaultReload,minigunSpinUpMs,reloadDirectory,reloadProfiles,servoLoop } /* pilot content */ from '../packages/client/src/data/weapons/timing.js'
import { resolveReloadDefinition,validateProfile } /* resolver */ from '../packages/client/src/systems/weapons/reload.js'

test('timing profiles reference authored weapons and available audio', () => {
  const parts: Array<{ id:string;category:string } /* catalog fields */> = JSON.parse(readFileSync('packages/client/src/data/parts/parts.json','utf8').replace(/^\uFEFF/,''))
  assert.ok(Number.isSafeInteger(minigunSpinUpMs) && minigunSpinUpMs > 0)
  for (const path of [servoLoop,reloadDirectory + defaultReload]) assert.ok(existsSync(path),path)
  for (const [id,steps] of Object.entries(reloadProfiles)) {
    assert.ok(parts.some(part => part.id === id && ['HandWeapon','ShoulderWeapon'].includes(part.category)),id + ': unknown weapon')
    validateProfile(id,steps)
    for (const step of steps) {
      if ('clip' in step) assert.ok(existsSync(reloadDirectory + step.clip),id + ': missing ' + step.clip)
    } // clips
  } // profiles
} /* data references */)

test('preserve servo alignment, including different rounding for laser and pistol', () => {
  const cases: Array<[string,number[][]]> = [
    ['basic.pistol',[[0,30,0.5],[339,419,0.5],[833,853,0.5]]],
    ['basic.laser-pistol',[[0,100,0.5],[408,668,0.5],[1082,1122,0.5]]],
    ['basic.shotgun',[[0,80,0.5],[80,606,-0.25],[606,886,0.5],[886,1410,-0.25],[1410,1490,0.5]]],
    ['basic.assault-rifle',[[0,60,0.65],[586,746,0.65],[1834,2054,0.5],[2785,2865,0.5]]]
  ]
  for (const [id,expected] of cases) {
    const profile = resolveReloadDefinition({ id } /* weapon */)
    assert.deepEqual(profile.servoEffects.map(effect => [effect.startMs,effect.endMs,effect.magnitude]),expected,id)
    assert.ok(profile.servoEffects.every(effect => effect.type === 'pitch'))
  } // windows
} /* alignment */)

test('authored override wins, blank uses profile, unknown uses fallback and arrays stay independent', () => {
  function resolve(id:string,reloadSound = '') {
    return resolveReloadDefinition({ id,reloadSound } /* catalog */)
  } // resolve
  for (const [id,override,file] of [['basic.shotgun',' rocket_reload.ogg ','rocket_reload.ogg'],['basic.sniper-rifle',' ','sniper_reload.ogg'],['unknown','','reload.ogg'],['constructor','','reload.ogg']] as const) {
    assert.deepEqual(resolve(id,override),{
      timeline:[{ type:'audio',soundPath:reloadDirectory + file } /* clip */],
      servoLoopSoundPath:servoLoop,servoEffects:[]
    } /* expected */)
  } // defaults
  const first = resolve('basic.shotgun')
  first.timeline.length = 0
  first.servoEffects[0]!.endMs = 0
  assert.equal(resolve('basic.shotgun').timeline.length,5)
  assert.equal(resolve('basic.shotgun').servoEffects[0]!.endMs,80)
} /* precedence */)

test('reject malformed data with an actionable weapon and step', () => {
  const clip = { clip:'a.ogg', spanMs:10 } // valid clip
  assert.throws(() => validateProfile('pilot',[]),/pilot: missing/)
  assert.throws(() => validateProfile('pilot',[{ ...clip,clip:'../a.ogg' } /* escape */]),/pilot step 1: invalid reload/)
  for (const pauseMs of [-1,0,0.5,NaN,Infinity]) {
    assert.throws(() => validateProfile('pilot',[clip,{ pauseMs,pitch:0 } /* invalid timing */]),/pilot step 2: invalid duration/)
  } // bad durations
  assert.throws(() => validateProfile('pilot',[{ ...clip,pitch:NaN } /* invalid pitch */]),/pilot step 1: invalid pitch/)
} /* validation */)
