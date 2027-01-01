import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } /* git */ from 'node:child_process'
import { createHash } /* local snapshot */ from 'node:crypto'
import { fileURLToPath } /* paths */ from 'node:url'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const read = file => fs.readFileSync(path.join(root, file), 'utf8')
export const indexText = read('docs/PROJECT_INDEX.md')
export const routes = new Map()
for (const line of indexText.split(/\r?\n/)) {
  if (!line.startsWith('| @')) continue
  const [key, owners, integration, tests, checks] = line.slice(3,-1).split('|').map(cell => cell.trim())
  if (!checks || routes.has(key)) throw Error('Invalid or duplicate route: ' + line)
  routes.set(key, { owners: owners.split(' '), integration, tests: tests.split(' '), checks } /* route */)
} // read behavior table
if (!routes.size) throw Error('No project routes found')

export function testSources() {
  return fs.readdirSync(path.join(root,'tests'), { recursive:true } /* include subdirectories */)
    .filter(name => /\.test\.(ts|mjs)$/.test(name))
    .map(name => 'tests/' + name.replaceAll('\\','/')).sort()
} // testSources

export function selectTests(selectors, files = testSources()) {
  if (!files.length) throw Error('No current test sources')
  if (!selectors.length) return files
  const selected = new Set()
  for (const selector of selectors) {
    const item = selector.replaceAll('\\','/').replace(/^\.\//,'')
    const names = routes.get(item)?.tests ?? [item]
    for (const name of names) {
      const matches = files.filter(file => file === name || file === 'tests/' + name || file.replace(/\.test\.(ts|mjs)$/,'').slice(6) === name)
      if (matches.length !== 1) throw Error('Unknown or ambiguous test: ' + name)
      selected.add(matches[0])
    } // match each named source
  } // expand selectors
  return [...selected].sort()
} // selectTests

const git = (...args) => execFileSync('git',['--no-optional-locks', ...args], { cwd:root, encoding:'utf8' } /* read only */)
export function snapshot() {
  const branch = git('branch','--show-current').trim() || '(detached)'
  const head = git('rev-parse','HEAD').trim()
  const records = git('status','--porcelain=v1','--no-renames','-z','-uall').split('\0').filter(Boolean).sort()
  const hash = createHash('sha256').update(branch + '\n' + head)
  for (const record of records) {
    const file = record.slice(3)
    if (file === 'SESSION_NOTES.md') continue
    hash.update(record)
    if (/^(packages\/|scripts\/|tests\/|docs\/|\.github\/|\.continue\/|[^/]+$)/.test(file) && /\.(ts|js|mjs|md|json|html|bat)$/.test(file)) {
      const target = path.join(root,file)
      if (fs.existsSync(target) && fs.lstatSync(target).isFile()) hash.update(fs.readFileSync(target))
    } // include changed text only
  } // fingerprint current work
  return { branch, head, records, stamp:hash.digest('hex').slice(0,16) } // snapshot fields
} // snapshot

export function changedSelectors(records) {
  const selected = new Set()
  for (const record of records) {
    const file = record.slice(3)
    if (![' M','M ','MM','??','A ','AM'].includes(record.slice(0,2))) return []
    if (/^tests\/.*\.test\.(ts|mjs)$/.test(file)) {
      selected.add(file)
      continue
    } // changed tests
    const keys = [...routes].filter(([,route]) => route.owners.some(owner => owner.split('#')[0] === file))
    if (keys.length !== 1 || !/^packages\/client\/src\/test-map\/(direct-aim|subsystem-navigation|weapon-timing)\.ts$/.test(file)) return []
    selected.add(keys[0][0])
  } // narrow only for explicitly isolated owners
  return [...selected]
} // changedSelectors
