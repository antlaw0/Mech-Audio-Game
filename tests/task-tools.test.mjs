import test from 'node:test'
import assert from 'node:assert/strict'
import { selectTests, changedSelectors, routes } /* tooling */ from '../scripts/task-tools.mjs'

test('groups resolve current sources and deduplicate explicit files', () => {
  for (const key of routes.keys()) assert.ok(selectTests([key]).length)
  assert.deepEqual(selectTests(['tests/weapon-timing.test.ts','weapon-timing']),['tests/weapon-timing.test.ts'])
  assert.ok(selectTests(['parts']).includes('tests/catalog-apply.test.mjs'))
  assert.throws(() => selectTests(['missing']), /Unknown/)
  assert.throws(() => selectTests(['deleted'], ['tests/current.test.ts']), /Unknown/)
  assert.throws(() => selectTests([], []), /No current/)
} // source selection
)

test('uncertain changes broaden verification', () => {
  const file = ' M packages/client/src/test-map/weapon-timing.ts'
  assert.deepEqual(changedSelectors([file]),['weapons'])
  assert.deepEqual(changedSelectors(['?? tests/new.test.mjs']),['tests/new.test.mjs'])
  for (const extra of [' M packages/shared/src/trace.ts',' D tests/a.test.ts',' M package.json',' M packages/client/src/test-map/main.ts']) {
    assert.deepEqual(changedSelectors([file,extra]),[])
  } // broad cases
} // changed selection
)
