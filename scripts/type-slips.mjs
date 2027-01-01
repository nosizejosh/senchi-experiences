#!/usr/bin/env node
/**
 * Type errors that mean the code can't work (retro on #752, D87). The build
 * doesn't typecheck, and `vue-tsc` has hundreds of long-standing complaints,
 * so nothing read it, and two merge slips got through to a release:
 *
 * - TS2304: a name that doesn't exist (#771: every split payment's job threw
 *   "p is not defined");
 * - TS2362, TS2363: a sum on something that isn't a number (#772);
 * - TS2554: a call with the wrong number of arguments (WhatsApp's notices, #718).
 *
 * - TS2339 on a table (#1052): `partnerListing.name` where the table has no `name`
 *   answered 500 on every Activity page with a partner's experience on it.
 *
 * This runs `vue-tsc` and fails on any of those in the code that ships.
 * KNOWN names what was there before, each with why; it only gets shorter.
 *
 * Every other type error counts against CEILING (#985): the total may not
 * rise, so a new one fails wherever it is (#978 was guests reading an empty
 * message). Fix some and lower it, as with lint's (#262).
 *
 * It runs `nuxt prepare` first: a build doesn't refresh `.nuxt/tsconfig.json`, so
 * the script named functions that exist (#1047), and once passed without reading a
 * new layer at all (#1052). It also fails when a layer still isn't in that file.
 *
 * Usage: node scripts/type-slips.mjs
 */
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const CODES = ['TS2304', 'TS2362', 'TS2363', 'TS2554']
/** A column that isn't there: the message names drizzle's table type. TS2339 on anything else only counts toward the ceiling */
const noColumn = e => e.code === 'TS2339' && e.says.includes('PgTableWithColumns')
export const CEILING = 286
const KNOWN = [
  { file: 'server/utils/drivers.ts', says: 'Cannot find name \'hubKV\'', why: 'NuxtHub\'s global, only there on that host' },
  { file: 'layers/booking/server/utils/weatherChanges.ts', says: 'left-hand side of an arithmetic operation', why: '#772, fixed with #723: take this line out then' }
]

/** Every type error in `vue-tsc`'s output in the code that ships, as { file, line, code, says } */
export function shipped(output) {
  return String(output).split(/\r?\n/).map(l => l.match(/^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/)).filter(Boolean)
    .map(([, file, line, code, says]) => ({ file: file.replace(/\\/g, '/'), line: Number(line), code, says }))
    .filter(e => !/^(\.\.|\.nuxt|node_modules|tests)\//.test(e.file))
}

/** The ones that fail at once: the kinds above, known ones left out */
export function slips(output) {
  return shipped(output).filter(e => CODES.includes(e.code) || noColumn(e))
    .filter(e => !KNOWN.some(k => k.file === e.file && e.says.includes(k.says)))
}

/** The layers `.nuxt/tsconfig.json` doesn't name: vue-tsc would pass them without reading a line */
export const unread = (layers, tsconfig) => layers.filter(l => !new RegExp(`layers/${l}(/|")`).test(tsconfig))

/** What to print when vue-tsc gives up: why, not the warnings it starts with (#1390) */
export function gaveUp({ error, signal, status, out }) {
  if (error) return `vue-tsc didn't run as expected: ${error.message}`
  const why = out.includes('heap out of memory') ? 'it ran out of memory. Raise --max-old-space-size in scripts/type-slips.mjs' : out.trim().slice(-2000) || 'it said nothing'
  return `vue-tsc didn't run as expected (${signal ?? `exit ${status}`}): ${why}`
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const npx = (...args) => spawnSync('npx', ['--no-install', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' })
  const prepared = npx('nuxt', 'prepare')
  if (prepared.status !== 0) {
    console.error(`nuxt prepare failed: ${(prepared.error?.message ?? `${prepared.stdout}${prepared.stderr}`).slice(-500)}`)
    process.exit(2)
  }
  const missing = unread(readdirSync('layers', { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name), readFileSync('.nuxt/tsconfig.json', 'utf8'))
  if (missing.length) {
    console.error(`FAIL layers/${missing.join(', layers/')}: not in .nuxt/tsconfig.json, so not checked. Is it in nuxt.config.ts's extends?`)
    process.exit(1)
  }
  // Node's own limit is about 2 GB on a small machine, where vue-tsc ran out of memory and reported nothing (retro on #826).
  // It passed 4 GB at release 0.9.0 (#1390): 6 GB, on a runner with 8
  const r = spawnSync('npx', ['--no-install', 'vue-tsc', '--noEmit', '-p', '.nuxt/tsconfig.json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32', env: { ...process.env, NODE_OPTIONS: `--max-old-space-size=6144 ${process.env.NODE_OPTIONS ?? ''}`.trim() } })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  // Nothing at all means it didn't run: with the long-standing complaints there is always output
  if (r.error || !/error TS\d+/.test(out)) {
    console.error(gaveUp({ error: r.error, signal: r.signal, status: r.status, out }))
    process.exit(2)
  }
  const found = slips(out)
  for (const e of found) console.error(`FAIL ${e.file}:${e.line} ${e.code} ${e.says}`)
  const all = shipped(out)
  if (all.length > CEILING) {
    for (const e of all) console.error(`     ${e.file}:${e.line} ${e.code} ${e.says}`)
    console.error(`FAIL ${all.length} type errors, over the ceiling of ${CEILING}: look above for the files you changed`)
  }
  if (found.length || all.length > CEILING) process.exit(1)
  console.log('No names or table columns that don\'t exist, sums on what isn\'t a number, or calls with the wrong arguments')
  console.log(`${all.length} type errors, ceiling ${CEILING}${all.length < CEILING ? `: lower CEILING in this script to ${all.length}` : ''}`)
}
