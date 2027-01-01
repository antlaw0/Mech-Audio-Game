import { routes,selectTests } /* existing project index */ from './task-tools.mjs'

const [mode,group,...words] = process.argv.slice(2)
const outcome = words.join(' ').trim()
const route = routes.get(group)
const actions = new Map([
  ['inspect','Identify the authoritative symbol, dependencies, existing tests and one evidence gap. Read only.'],
  ['implement','Propose the smallest approved change. Preserve authored overrides, keyboard access, speech and audio cues.'],
  ['test','Draft a failing regression using explicit expected values from the request. Cover a boundary and a normal case.'],
  ['diagnose','Use a redacted diagnostics.export excerpt. Separate observations from hypotheses. Name one discriminating test.'],
  ['verify','Review the relevant diff for scope, duplicate calculations and accessibility regressions. Report evidence and gaps.'],
  ['handoff','Use npm run task:handoff. Reconcile the draft with approvals, observed results and remaining work.'],
  ['format','Reformat supplied prose only. Preserve every command, binding, qualification and approval state verbatim.']
])

if (!actions.has(mode) || !route || !outcome || outcome.length > 400 || /[\u0000-\u001f]/.test(outcome)) {
  console.error('Usage: npm run task:brief -- <' + [...actions.keys()].join('|') + '> <group> "<observable acceptance criterion, up to 400 characters>"')
  process.exitCode = 1
} else { // constrained draft
  const tests = selectTests([group])
  const owners = route.owners.map(entry => entry.split('#')[0])
  const files = mode === 'test' ? tests : mode === 'implement' ? [...owners,...tests] : []
  console.log('Acceptance criterion: ' + outcome)
  console.log('Assignment: ' + actions.get(mode))
  console.log('Output: proposal only. No file writes, command execution, network, installs, commits or pushes.')
  console.log('Review route: ' + (mode === 'format' ? 'Optional local draft with human comparison.' : 'Primary agent and human review.'))
  console.log('Permitted proposed changes: ' + (files.join(', ') || 'none'))
  if (mode !== 'format') {
    console.log('Relevant owners: ' + route.owners.join(', ') + '. Integration reference: ' + route.integration)
    console.log('Regression checks: ' + tests.join(', '))
    console.log('Reviewer runs npm run test:focus -- ' + group + ' then npm run verify:quick and npm run verify before acceptance.')
    console.log('Manual evidence required where applicable: ' + route.checks)
  } else { // formatting requires no project contents
    console.log('Reviewer compares every source fact and checks the diff. Run npm run docs:check and the repository gates before acceptance.')
  } // checks
  console.log('Report proposed differences, unverified assumptions and blockers. Escalate missing acceptance details. Never infer a pass.')
} // valid brief
