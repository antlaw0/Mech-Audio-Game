import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } /* local CLI */ from 'node:child_process'

function brief(...args) {
  return spawnSync(process.execPath,['scripts/task-brief.mjs',...args],{ encoding:'utf8' } /* text only */)
} // brief

test('workflow briefs require a known group, task and concrete acceptance input',() => {
  for (const args of [['verify','weapons'],['run','weapons','go'],['test','unknown','go'],['format','input','x'.repeat(401)]]) {
    assert.equal(brief(...args).status,1)
  } // invalid briefs
  for (const mode of ['inspect','implement','test','diagnose','verify','handoff','format']) {
    const result = brief(mode,'weapons','Preserve the existing duration')
    assert.equal(result.status,0,result.stderr)
    assert.match(result.stdout,/No file writes/)
    assert.match(result.stdout,/Preserve the existing duration/)
    if (mode === 'format') assert.doesNotMatch(result.stdout,/packages\/|tests\//)
    else assert.match(result.stdout,/npm run verify/)
    if (mode === 'test') {
      const scope = result.stdout.split('\n').find(line => line.startsWith('Permitted proposed changes'))
      assert.match(scope,/tests\/reload-profiles.test.ts/)
      assert.doesNotMatch(scope,/packages\//)
    } // test-only scope
  } // workflows
} /* workflow contracts */)
