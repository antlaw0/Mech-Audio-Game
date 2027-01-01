import { scenarioIds, runScenario } /* isolated scenarios */ from '../packages/client/src/test-map/debug-scenarios.js'

const id = process.argv[2] ?? 'all'
try {
  if (id === 'list') console.log(scenarioIds.join('\n'))
  else for (const name of id === 'all' ? scenarioIds : [id]) console.log(runScenario(name).join('\n'))
} catch (error) { // precise failing action
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
} // CLI
