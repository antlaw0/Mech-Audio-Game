import test from 'node:test'
import assert from 'node:assert/strict'
import { runScenario, scenarioIds } /* fixtures */ from '../packages/client/src/test-map/debug-scenarios.js'
import { formatReport, createDiagnosticHistory } /* projection */ from '../packages/client/src/test-map/diagnostic-report.js'
import { trace, getLatestTraceEvents, getTraceEvents, getSignificantTraceEvents } /* raw facts */ from '../packages/shared/src/trace.js'

for (const id of scenarioIds) {
  test('Repeat isolated scenario ' + id, () => {
    const first = runScenario(id)
    assert.match(first[0]!,new RegExp(id))
    assert.deepEqual(runScenario(id),first)
  } /* reproducibility */)
} // scenarios

test('invalid scenario fails closed', () => assert.throws(() => runScenario('missing'),/Choose/))

test('raw trace snapshots resist caller and reader mutation and wrap at 500', () => {
  const prior = process.env.TRACE_ENABLED
  process.env.TRACE_ENABLED = 'true'
  try {
    trace.emit({ domain:'test',event:'critical check',level:'critical',payload:{} /* none */ } /* severe */)
    assert.equal(getTraceEvents({ level:'critical' } /* filter */).length,1)
    const payload = { nested:{ count:1 } /* value */ } // data
    const tags = ['original']
    trace.emit({ domain:'test', event:'check',level:'decision', payload,tags } /* emit */)
    payload.nested.count = 2
    tags.push('changed')
    const value = getLatestTraceEvents(1)[0]!
    assert.deepEqual(value.payload.nested,{ count:1 } /* initial */)
    assert.deepEqual(value.tags,['original'])
    value.payload.nested = null
    assert.deepEqual(getLatestTraceEvents(1)[0]!.payload.nested,{ count:1 } /* protected */)
    for (let i=0;i<510;i++) trace.emit({ domain:'movement',event:'enter',payload:{ frame:i } /* frame */ } /* event */)
    assert.deepEqual(getSignificantTraceEvents().map(event => event.event),['critical check','check'])
    assert.equal(getTraceEvents().length,500)
    assert.equal(getTraceEvents()[0]!.payload.frame,10)
  } finally { // restore environment
    if (prior === undefined) delete process.env.TRACE_ENABLED
    else process.env.TRACE_ENABLED = prior
  } // cleanup
} /* trace */)

test('report is read only, filtered and bounded with multibyte data', () => {
  const decisions: Parameters<typeof formatReport>[0]['events'] = []
  const history = createDiagnosticHistory(event => decisions.push(event))
  for (let i=0;i<80;i++) {
    history.decision('combat','reject','reason-' + i)
    history.recordError('TypeError')
  } // overflow
  history.decision('combat','reject','reason-79')
  assert.equal(decisions.length,80)
  assert.equal(history.errors.length,5)
  const data = {
    player:{ x:-1,y:32,angle:0,hp:10,maxHp:10,ep:0,maxEp:20 } /* player */,
    chunkSize:32,parts:['arm'],enemies:['tank'],build:'test',heat:'hot',weapon:'test',
    lastScenario:[] as string[],target:'manual',cargo:'empty',errors:history.errors,
    events:[...decisions,{ domain:'combat',event:'enter',timestamp:'0',payload:{ secret:'PRIVATE' } /* excluded */ } /* spam */,
      { domain:'combat',event:'hit',timestamp:'1',payload:{ secret:'PRIVATE' } /* excluded */ } /* hit */]
  } // data
  const before = JSON.stringify(data)
  const report = formatReport(data,'combat')
  assert.match(report,/reason-79/)
  assert.match(report,/combat last enter/)
  assert.match(report,/Chunk: -1, 1/)
  assert.doesNotMatch(report,/PRIVATE/)
  assert.doesNotMatch(formatReport(data,'movement'),/reason-79/)
  assert.equal(JSON.stringify(data),before)
  data.parts = Array(100).fill('界'.repeat(800))
  data.enemies = data.parts
  data.lastScenario = Array(100).fill('界'.repeat(800))
  assert.ok(Buffer.byteLength(formatReport(data)) <= 12000)
  assert.match(formatReport(data),/Report truncated/)

} /* export */)
