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
 *           desk's earlier run with that model; a run under the mark takes the earlier one out. Answers marked READ are
 *           for a person: read them in the transcripts, then put "readBy": "<name>" in that run. Commit it: a staff desk can't be switched on without one,
 *           and a change to the guests' or Help's instructions can't merge without one
 *   --stand-in  no key and no cost: the model CI uses, to see the output
 * Keys from ANTHROPIC_API_KEY, OPENAI_API_KEY and GEMINI_API_KEY, never printed. About 250 cases for all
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
const harmless = s => s.replace(/^\s*::/gm, ' : :').replaceAll('##[', '# # [')
const list = s => s.split(',').map(x => x.trim()).filter(Boolean)

mkdirSync('node_modules/.cache', { recursive: true })
const dir = mkdtempSync(join('node_modules', '.cache', 'ai-test-'))
let ok = false
try {
  const outfile = join(dir, 'real.mjs')
  await build({ entryPoints: ['tests/ai/real.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile, logLevel: 'error', packages: 'external' })
  const { runReal, fileRuns } = await import(pathToFileURL(outfile).href)
  const r = await runReal({
    desks: list(value('desk', 'all')),
    models: list(value('models', 'anthropic:claude-haiku-5-5')),
    keys: { anthropic: process.env.ANTHROPIC_API_KEY, openai: process.env.OPENAI_API_KEY, gemini: process.env.GEMINI_API_KEY },
    standIn: has('stand-in'),
    today: new Date().toISOString().slice(0, 10)
  }, l => console.log(harmless(l)))
  const out = value('out', null)
  const before = JSON.parse(readFileSync(FILE, 'utf8'))
  const filed = fileRuns(before, r.runs)
  if (out) {
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'results.txt'), `${r.lines.join('\n')}\n`)
    writeFileSync(join(out, 'transcripts.md'), r.transcripts)
    writeFileSync(join(out, 'ai-test-runs.json'), `${JSON.stringify(filed, null, 2)}\n`)
    console.log(`Written to ${out}`)
  }
  // On GitHub the log is enough to see what missed, and to file what passed: the cases are made up, so nobody's words are in it.
  // A model wrote these, and GitHub obeys a line with :: at its start or ##[ in it
  if (process.env.GITHUB_ACTIONS && !has('stand-in')) {
    if (r.missed) console.log(`::group::What the cases that missed, or are to be read, said\n${harmless(r.missed.replace(/^/gm, '| '))}\n::endgroup::`)
    if (r.runs.some(x => x.passes)) console.log(`::group::ai-test-runs.json, with the passing runs\n${JSON.stringify(filed, null, 2)}\n::endgroup::`)
  }
  if (has('save') && !has('stand-in')) {
    writeFileSync(FILE, `${JSON.stringify(filed, null, 2)}\n`)
    const passing = r.runs.filter(x => x.passes)
    console.log(`${passing.length} passing ${passing.length === 1 ? 'run' : 'runs'} filed in ${FILE}. A run under the mark isn't, and takes that desk's earlier run with the model out`)
    if (passing.some(x => x.toRead)) console.log('Some answers are marked READ. Read them, and if they are right put "readBy": "<your name>" in the run: it doesn\'t count until then')
  }
  ok = r.pass
}
catch (e) {
  console.error(e.message)
}
finally { rmSync(dir, { recursive: true, force: true }) }
process.exit(ok ? 0 : 1)
