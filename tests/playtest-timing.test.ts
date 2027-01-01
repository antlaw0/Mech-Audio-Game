import test from 'node:test'
import assert from 'node:assert/strict'
import { createFrameProbe, describeBrowserFrame } /* diagnostic helper */ from '../packages/client/src/test-map/playtest-timing.js'

test('stall timing reports previous callback cost separately from time between callbacks', () => {
  const samples: string[] = []
  const probe = createFrameProbe(sample => samples.push(sample))
  probe.begin(0, true)
  probe.mark('combat', 60)
  probe.finish(65)
  probe.begin(80, true)
  probe.mark('combat', 81)
  probe.finish(84)
  probe.begin(200, true)
  assert.deepEqual(samples, [
    'stallMs=80 workMs=65 betweenMs=15 combat=60.0 render=5.0',
    'stallMs=120 workMs=4 betweenMs=116 combat=1.0 render=3.0'
  ])
  probe.finish(205)
  probe.begin(216, true)
  probe.finish(220)
  probe.begin(300, false)
  probe.begin(900, true)
  assert.equal(samples.length, 2)
} // end probe regression
)

test('browser frame attribution retains timings without exposing URLs or callbacks', () => {
  const frame = {
    duration: 135, blockingDuration: 85, scripts: [
      { duration: 6, sourceURL: 'main.js', sourceFunctionName: 'gameLoop', invoker: 'requestAnimationFrame' }, // frame work
      { duration: 120, sourceURL: 'https://example.invalid/tone.mjs', sourceFunctionName: 'private', invoker: 'message' } // delayed audio
    ]
  } // end long frame
  assert.equal(describeBrowserFrame(frame), 'browserMs=135 blockingMs=85 longestScriptMs=120 source=audio')
} // end browser attribution test
)
