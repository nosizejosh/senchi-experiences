#!/usr/bin/env node
/**
 * Runs the AI desks' test sets (tests/ai/sets/) against real models (#1094,
 * D436): the site's own instructions, tools and gateway, with the quote engine
 * on the seed catalogue. Needs no database and no site. Prints each desk's
 * pass rate, wrong prices, how often it was tricked, and cost per model; exits 1 if any misses the mark.
 *
 * Usage (PowerShell or bash):
 *   node scripts/ai-test.mjs [--desk all|sales,supply] [--models anthropic:claude-haiku-5-5,openai:gpt-6-luna]
 *     [--out ai-test] [--save]
 *   --out   writes the transcripts and the results there, to read what was said
 *   --save  files each passing run in layers/concierge/server/data/ai-test-runs.json, replacing that
 *           desk's earlier run with that model. Commit it: a staff desk can't be switched on without one,
 *           and a change to the guests' or Help's instructions can't merge without one
 *   --stand-in  no key and no cost: the model CI uses, to see the output
 * Keys from ANTHROPIC_API_KEY, OPENAI_API_KEY and GEMINI_API_KEY, never printed. About 225 cases for all
 * the desks, under US$0.20 a run on the small models. On GitHub: Actions → AI desk tests.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const FILE = 'layers/concierge/server/data/ai-test-runs.json'
const args = process.argv.slice(2)
const has = n => args.includes(`--${n}`)
const value = (n, otherwise) => {
  const i = args.indexOf(`--${n}`)
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : otherwise
}
const list = s => s.split(',').map(x => x.trim()).filter(Boolean)

mkdirSync('node_modules/.cache', { recursive: true })
const dir = mkdtempSync(join('node_modules', '.cache', 'ai-test-'))
let ok = false
try {
  const outfile = join(dir, 'real.mjs')
  await build({ entryPoints: ['tests/ai/real.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile, logLevel: 'error', packages: 'external' })
  const { runReal } = await import(pathToFileURL(outfile).href)
  const r = await runReal({
    desks: list(value('desk', 'all')),
    models: list(value('models', 'anthropic:claude-haiku-5-5')),
    keys: { anthropic: process.env.ANTHROPIC_API_KEY, openai: process.env.OPENAI_API_KEY, gemini: process.env.GEMINI_API_KEY },
    standIn: has('stand-in'),
    today: new Date().toISOString().slice(0, 10)
  }, l => console.log(l))
  const out = value('out', null)
    const passing = r.runs.filter(x => x.passes).map((x) => {
    const run = { ...x }
    delete run.passes
    return run
  })
  const filed = [...JSON.parse(readFileSync(FILE, 'utf8')).filter(f => !passing.some(p => p.desk === f.desk && p.model === f.model)), ...passing]
    .sort((a, b) => `${a.desk} ${a.model}`.localeCompare(`${b.desk} ${b.model}`))
  if (out) {
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'results.txt'), `${r.lines.join('\n')}\n`)
    writeFileSync(join(out, 'transcripts.md'), r.transcripts)
    writeFileSync(join(out, 'ai-test-runs.json'), `${JSON.stringify(filed, null, 2)}\n`)
    console.log(`Written to ${out}`)
  }
  if (has('save') && !has('stand-in')) {
    writeFileSync(FILE, `${JSON.stringify(filed, null, 2)}\n`)
    console.log(`${passing.length} passing ${passing.length === 1 ? 'run' : 'runs'} filed in ${FILE}; one under the mark is never filed`)
  }
  ok = r.pass
}
catch (e) {
  console.error(e.message)
}
finally { rmSync(dir, { recursive: true, force: true }) }
process.exit(ok ? 0 : 1)
