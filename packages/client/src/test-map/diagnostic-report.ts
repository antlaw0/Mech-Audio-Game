import { toChunkCoordinate } /* grid */ from './chunk-coordinates.js'

interface ReportEvent {
  timestamp: string
  domain: string
  event: string
  payload: Record<string,unknown>
  level?: 'decision' | 'critical' | 'info' | 'debug'
} // ReportEvent

export interface DiagnosticSnapshot {
  build: string
  lastScenario: readonly string[]
  player: { x:number; y:number; z?:number; angle:number; hp:number; maxHp:number; ep:number; maxEp:number } // pose
  chunkSize: number
  heat: string
  weapon: string
  parts: string[]
  target: string
  enemies: string[]
  cargo: string
  events: ReportEvent[]
  errors: string[]
} // DiagnosticSnapshot

const clean = (value: unknown, limit = 80): string => String(value).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,limit)

export function formatReport(data: DiagnosticSnapshot, filter = 'all'): string {
  const p = data.player
  const chunk = [p.x,p.y].map(value => toChunkCoordinate(value,data.chunkSize))
  const lines = [
    'Mech Audio Game. Live diagnostic report. Build ' + clean(data.build),
    'Scenario: live game. Mission state: no mission provider connected.',
    'Position x,y,z: ' + [p.x,p.y,p.z ?? 0].map(n => n.toFixed(2)).join(', ') + '. Heading degrees: ' + (p.angle * 180 / Math.PI).toFixed(1),
    'Chunk: ' + chunk.join(', '),
    'HP ' + p.hp + '/' + p.maxHp + '. EP ' + p.ep + '/' + p.maxEp + '. Heat ' + clean(data.heat),
    'Weapon: ' + clean(data.weapon),
    'Lock: ' + clean(data.target,140),
    'Inventory: ' + clean(data.cargo),
    'Active enemies: ' + data.enemies.length + '. First ten: ' + data.enemies.slice(0,10).map(item => clean(item,48)).join(', '),
    'Equipped slots and integrity:', ...data.parts.slice(0,24).map(item => clean(item)),
    'Recent errors (categories only):', ...data.errors.slice(-5).map(item => clean(item)),
    'Recent trace: ' + clean(filter)
  ]
  const boundaries = data.events.filter(entry => (filter === 'all' || filter === entry.domain) && (entry.event === 'enter' || entry.event === 'exit'))
  const latest = new Map<string,ReportEvent>()
  for (const item of boundaries) latest.set(item.domain,item)
  for (const item of [...latest.values()].slice(-6)) {
    lines.push(clean(item.domain,28) + ' last ' + clean(item.event,12) + ' frame ' + clean(item.payload.frame ?? 'unknown',12))
  } // one summary per domain
  const events = data.events.filter(entry => (filter === 'all' || entry.domain === filter)
    && (entry.level === 'critical' || entry.level === 'decision' || !['enter','exit'].includes(entry.event)))
  if (!events.length) lines.push('No matching decision or detail retained.')
  for (const event of events.slice(-14)) {
    const details = ['reason','target','selection','state','weapon','frame'].flatMap(key => {
      const value = event.payload[key]
      return typeof value === 'string' || typeof value === 'number' ? [key + '=' + clean(value,48)] : []
    } /* allowlisted fields */)
    lines.push(clean(event.timestamp,24) + ' ' + clean(event.domain,24) + ' ' + clean(event.event,36) + ' ' + details.join(' ').slice(0,120))
  } // event summary
  if (data.lastScenario.length) lines.push('Separate isolated run, unrelated to live state:',...data.lastScenario.map(line => clean(line,160)))
  const encoder = new TextEncoder()
  let bytes = 0
  let result = ''
  for (const line of lines) {
    bytes += encoder.encode(line).length + 1
    if (bytes > 11950) return result + 'Report truncated.\n'
    result += line + '\n'
  } // bound UTF-8 size
  return result
} // formatReport

export function downloadReport(text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type:'text/plain;charset=utf-8' } /* file */))
  const link = document.createElement('a')
  link.href = url
  link.download = 'mech-diagnostics.txt'
  try {
    link.click()
  } finally { // allow the browser to start the download
    setTimeout(() => URL.revokeObjectURL(url),30000)
  } // cleanup
} // downloadReport

export function createDiagnosticHistory(emit: (event: ReportEvent) => void) {
  const errors: string[] = []
  let prior: ReportEvent | undefined
  function recordError(category: string): void {
    errors.push(new Date().toISOString() + ' ' + category)
    if (errors.length > 5) errors.shift()
  } // recordError
  function decision(domain: string,event: string,reason: string,target?: number | null,selection?: string | null): void {
    if (prior && prior.domain === domain && prior.event === event && prior.payload.reason === reason
      && prior.payload.target === target && prior.payload.selection === selection && Date.now() - Date.parse(prior.timestamp) < 1000) return
    prior = { timestamp:new Date().toISOString(),domain,event,level:'decision',
      payload:{ reason,target,selection } // primitives only
    } // decision
    emit(prior)
  } // decision
  return { errors,recordError,decision } // history
} // createDiagnosticHistory
