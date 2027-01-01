import assert from 'node:assert/strict'
import test from 'node:test'
import { createLoopSchedule, scheduleReloadClips } /* audio clock */ from '../packages/client/src/test-map/weapon-playback.js'

test('an interruption restarts only sustain, never spin-up, with bounded retries', () => {
  const loop = createLoopSchedule()
  assert.equal(loop.recover(5,false),false)
  assert.equal(loop.arm(5,1.779),6.779)
  assert.equal(loop.recover(6.7,false),false)
  assert.equal(loop.recover(6.9,true),false)
  assert.equal(loop.recover(7,false),true)
  assert.equal(loop.recover(7.01,false),false)
  assert.equal(loop.recover(7.6,false),true)
  assert.equal(loop.cancel(),true)
  assert.equal(loop.cancel(),false)
  assert.equal(loop.recover(8,false),false)
} /* lost voice */)

test('releasing before spin-up cancels the old schedule and a new trigger starts fresh', () => {
  const loop = createLoopSchedule()
  loop.arm(1,1.779)
  assert.equal(loop.cancel(),true)
  assert.equal(loop.recover(3,false),false)
  loop.arm(3,1.779)
  assert.equal(loop.recover(4,false),false)
  assert.equal(loop.recover(5,false),true)
} /* early release */)

test('all reload starts are queued immediately on one audio clock, including fractional clip lengths', () => {
  const starts:number[] = []
  const player = { start:(time:number) => starts.push(time) } // audio sink
  scheduleReloadClips(9,[60,746.463,2055.08].map(startMs => ({ player,startMs } /* clip */)))
  assert.deepEqual(starts.map(t => Math.round(t * 1000000)),[9060000,9746463,11055080])
} /* precise timeline */)
