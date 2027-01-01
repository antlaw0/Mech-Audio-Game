import { spawnSync } /* test process */ from 'node:child_process'
import { root, selectTests } /* test discovery */ from './task-tools.mjs'

try {
  const args = process.argv.slice(2)
  const focused = args[0] === '--focus'
  if (focused && args.length === 1) throw Error('Provide a group or test file after --')
  const sources = selectTests(focused ? args.slice(1) : args)
  const files = sources.map(file => file.endsWith('.ts') ? '.test-dist/' + file.slice(0,-3) + '.js' : file)
  console.log('Running ' + files.length + ' test files' + (focused ? '\n' + sources.join('\n') : ''))
  const result = spawnSync(process.execPath, ['--test','--test-reporter=dot',...files], { cwd:root, stdio:'inherit' } /* test output */)
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
  if (process.exitCode === 0) console.log('Passed all selected tests in ' + files.length + ' files.')
} catch (error) { // selector or runner failure
  console.error('[run-tests] ' + error.message)
  process.exitCode = 1
} // report failure
