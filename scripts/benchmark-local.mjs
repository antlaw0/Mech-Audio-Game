// Standalone, synthetic benchmark. Never load project content or execute generated text.
import { spawn } /* one owned local process */ from 'node:child_process'
import { once } /* listen */ from 'node:events'
import { existsSync } /* installed files */ from 'node:fs'
import { randomUUID } /* temporary loopback authorization */ from 'node:crypto'
import { createServer } /* choose available port */ from 'node:net'
import { basename,resolve } /* filenames */ from 'node:path'
import { isDeepStrictEqual } /* exact rubric */ from 'node:util'
import { setTimeout as delay } /* model loading */ from 'node:timers/promises'

function unwrap(raw) {
  const text = raw.trim()
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(text)
  return fenced ? fenced[1] : text
} // accept one JSON fence, never extract prose or execute output

const cases = [
  ['documentation','Convert these bindings to Markdown bullets in order. One string per bullet, exact format "- Key: action". F2 opens inventory. F4 closes inventory. Use actions "open inventory" and "close inventory".',
    ['- F2: open inventory','- F4: close inventory']],
  ['boundary tests','A timer starts at 100 ms and becomes ready after at least 475 ms. Give three [absoluteTimeMs,boolean] test vectors for one millisecond before, at, and one millisecond after readiness, in order.',
    [[574,false],[575,true],[576,true]]],
  ['typed edit','Add explicit TypeScript parameter and return types to this function. Both inputs and result are numbers. Keep spacing and body unchanged. Return one array element per line.\nfunction add(a, b) {\n  return a + b\n} // add',
    ['function add(a: number, b: number): number {','  return a + b','} // add']]
]

async function benchmark(exe,model,template) {
  if (!exe || !model || !existsSync(exe) || !existsSync(model) || !model.toLowerCase().endsWith('.gguf')) {
    throw Error('Usage: npm run bench:local -- <installed llama-server executable> <local .gguf model>')
  } // explicit files only
  const listener = createServer()
  listener.listen(0,'127.0.0.1')
  await once(listener,'listening')
  const port = listener.address().port
  await new Promise(done => listener.close(done))
  const key = randomUUID()
  const url = 'http://127.0.0.1:' + port
  const started = performance.now()
  const child = spawn(resolve(exe),['--offline','--no-ui','--host','127.0.0.1','--port',String(port),
    ...(template ? ['--chat-template',template] : []),'--api-key',key,'-m',resolve(model),'-c','2048','-t','4','-ngl','0','-np','1','--no-warmup'],
    { windowsHide:true,stdio:['ignore','ignore','pipe'] } /* no shell */)
  let failure = ''
  child.on('error',error => { failure = error.message } /* startup */)
  child.stderr.on('data',data => { failure = (failure + data.toString()).slice(-300) } /* tail */)
  const stop = () => { if (child.exitCode === null) child.kill() } // owned process only
  process.once('exit',stop)
  const headers = { Authorization:'Bearer ' + key,'Content-Type':'application/json' } // loopback
  try {
    for (;;) {
      if (!child.pid || child.exitCode !== null || performance.now() - started > 120000) throw Error('Local model unavailable. ' + failure.replaceAll(key,'[redacted]'))
      const ready = await fetch(url + '/health',{ headers,redirect:'error',signal:AbortSignal.timeout(1500) } /* health */).catch(() => null)
      if (ready?.ok) break
      await delay(300)
    } // readiness
    console.log('Model ' + basename(model) + ' template ' + (template ?? 'auto') + '. CPU, four threads. Startup ms ' + Math.round(performance.now()-started))
    let passed = 0
    let total = 0
    for (const [name,task,expected] of cases) {
      const start = performance.now()
      let tokens = 0
      let attempts = 0
      let correct = false
      while (!correct && attempts < 2) {
        const messages = [
          { role:'system',content:'Output a single JSON array. No Markdown fences, commentary or code execution.' } /* output */,
          { role:'user',content:task + (attempts ? '\nPrevious response failed exact comparison. Check formatting, types and arithmetic.' : '') } /* synthetic */
        ]
        const body = JSON.stringify({ messages,temperature:0,seed:1,max_tokens:120,stream:false } /* deterministic settings */)
        const response = await fetch(url + '/v1/chat/completions',{ method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(90000) } /* local only */)
        if (!response.ok) throw Error('Inference failed with HTTP ' + response.status)
        const result = await response.json()
        if (!Number.isInteger(result.usage?.total_tokens)) throw Error('Missing usage counters')
        tokens += result.usage.total_tokens
        if (process.env.BENCH_DETAIL) console.log(JSON.stringify(result.choices[0].message.content))
        attempts++
        try {
          correct = isDeepStrictEqual(JSON.parse(unwrap(result.choices[0].message.content)),expected)
        } catch { // malformed output is a failed attempt
          correct = false
        } // scoring
      } // single corrective retry
      if (correct) passed++
      total += tokens
      console.log([name,correct ? 'pass' : 'fail','retries ' + (attempts-1),'tokens ' + tokens,'ms ' + Math.round(performance.now()-start)].join(' | '))
    } // benchmark cases
    console.log('Passed ' + passed + '/' + cases.length + '. Total tokens ' + total + '. Wall ms ' + Math.round(performance.now()-started))
    if (passed !== cases.length) process.exitCode = 1
  } finally { // stop on failures too
    stop()
  } // clean up
} // benchmark
benchmark(...process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
} /* benchmark failure */)
