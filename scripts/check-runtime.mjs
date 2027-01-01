import { existsSync, readdirSync } /* output checks */ from 'node:fs'
import { fileURLToPath } /* root */ from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../packages/',import.meta.url))
const missing = []
let checked = 0
for (const workspace of ['shared','client','server']) {
  const sources = path.join(root,workspace,'src')
  for (const source of readdirSync(sources,{ recursive:true } /* all modules */)) {
    if (!source.endsWith('.ts') || source.endsWith('.d.ts')) continue
    const file = path.join(workspace,'dist',source.slice(0,-3) + '.js')
    checked++
    if (!existsSync(path.join(root,file))) missing.push(file)
  } // modules
} // workspaces
if (missing.length) throw Error('Missing compiled modules: ' + missing.join(', '))
console.log('Verified ' + checked + ' compiled modules across all workspaces.')
