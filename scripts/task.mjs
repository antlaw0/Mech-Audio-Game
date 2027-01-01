import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } /* checks */ from 'node:child_process'
import { root, read, indexText, routes, selectTests, snapshot, changedSelectors } /* project helpers */ from './task-tools.mjs'

function checkIndex() {
  const issues = []
  for (const [,file] of indexText.matchAll(/\| `([^`]+)` \|/g)) {
    if (!fs.existsSync(path.join(root,file))) issues.push('Missing index path ' + file)
  } // check file table
  for (const [key,route] of routes) {
    for (const entry of [...route.owners, route.integration]) {
      const [file,symbol] = entry.split('#')
      if (!fs.existsSync(path.join(root,file))) issues.push('Missing ' + file)
      else if (symbol && !read(file).includes(symbol)) issues.push('Missing symbol ' + entry)
    } // indexed owners
    try {
      selectTests([key])
    } catch (error) { // invalid selection
      issues.push(error.message)
    } // route tests
  } // behavior entries
  for (const file of ['AGENTS.md','SESSION_NOTES.md','docs/PROJECT_INDEX.md','docs/D0_BASELINE.md']) {
    for (const [,link] of read(file).matchAll(/\]\(([^)#\s]+)/g)) {
      if (!link.includes('://') && !fs.existsSync(path.resolve(root,path.dirname(file),link))) issues.push('Broken link in ' + file + ' to ' + link)
    } // local links
  } // active documents
  if (issues.length) throw Error(issues.join('\n'))
  console.log('Checked project index, ' + routes.size + ' test groups and local startup links.')
} // checkIndex

function run() {
  const [mode,key] = process.argv.slice(2)
  if (mode === 'docs') return checkIndex()
  const state = snapshot()
  const notes = read('SESSION_NOTES.md')
  const stale = !notes.split(/\r?\n/).includes('Snapshot: ' + state.stamp)
  console.log('Branch: ' + state.branch + '\nHEAD: ' + state.head + '\nSnapshot: ' + state.stamp)
  if (stale) console.log('STALE or missing handoff snapshot. Recheck scope and evidence.')
  if (mode === 'changed') {
    const groups = changedSelectors(state.records)
    const command = groups.length ? ['test:focus','--',...groups] : ['verify:quick']
    console.log('Running npm run ' + command.join(' '))
    const result = spawnSync(process.execPath,[process.env.npm_execpath,'run',...command], { cwd:root, stdio:'inherit' } /* npm */)
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
    return
  } // changed verification
  if (mode === 'context') {
    const route = routes.get(key)
    if (!route) throw Error('Choose a group: ' + [...routes.keys()].join(', '))
    console.log('Owners: ' + route.owners.join('\n  ') + '\nIntegration: ' + route.integration)
    console.log('Tests: ' + selectTests([key]).join(', ') + '\nManual and diagnostics: ' + route.checks)
    console.log('Read relevant sections of docs/FILE_OWNERSHIP.md and docs/ARCHITECTURE.md.')
    if (['input','targeting','weapons'].includes(key)) console.log('Design: docs/TARGETING_SYSTEM.md')
    console.log('Run: npm run test:focus -- ' + key)
  } // focused context
  const visible = state.records.filter(record => mode !== 'context' || /^(packages\/.*\/src\/|tests\/|scripts\/).*\.(ts|js|mjs|json)$/.test(record.slice(3)) && !record.includes('/backups/'))
  console.log('Working tree changes: ' + state.records.length)
  let budget = mode === 'handoff' ? Infinity : 5000
  for (const record of visible) {
    budget -= Buffer.byteLength(record) + 2
    if (budget < 0) {
      console.log('More changes omitted. Run git status --short -uall.')
      break
    } // bound output
    console.log(record)
  } // include untracked files
  if (mode === 'handoff') {
    console.log('Draft only. Reconcile with SESSION_NOTES.md before saving.\nObjective and approved scope: [review]\nCompleted and remaining: [review]\nAutomated commands, results and revision: [unverified]\nManual checks: [unverified]\nDefects and decisions: [review]\nNext approved action: [confirm]')
  } // handoff draft
} // run
try {
  run()
} catch (error) { // command failure
  console.error(error.message)
  process.exitCode = 1
} // report failure
