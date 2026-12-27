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
 * This runs `vue-tsc` and fails on those four only, in the code that ships.
 * KNOWN names what was there before, each with why; it only gets shorter.
 *
 * Usage, after `npm run build` or `npx nuxt prepare`: node scripts/type-slips.mjs
 */
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const CODES = ['TS2304', 'TS2362', 'TS2363', 'TS2554']
const KNOWN = [
  { file: 'server/utils/drivers.ts', says: 'Cannot find name \'hubKV\'', why: 'NuxtHub\'s global, only there on that host' },
  { file: 'layers/booking/server/utils/weatherChanges.ts', says: 'left-hand side of an arithmetic operation', why: '#772, fixed with #723: take this line out then' }
]

/** The slips in `vue-tsc`'s output, as { file, line, code, says }, known ones left out */
export function slips(output) {
  return String(output).split(/\r?\n/).map(l => l.match(/^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/)).filter(Boolean)
    .map(([, file, line, code, says]) => ({ file: file.replace(/\\/g, '/'), line: Number(line), code, says }))
    .filter(e => CODES.includes(e.code) && !/^(\.\.|\.nuxt|node_modules|tests)\//.test(e.file))
    .filter(e => !KNOWN.some(k => k.file === e.file && e.says.includes(k.says)))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // Node's own limit is about 2 GB on a small machine, where vue-tsc ran out of memory and reported nothing (retro on #826)
  const r = spawnSync('npx', ['--no-install', 'vue-tsc', '--noEmit', '-p', '.nuxt/tsconfig.json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32', env: { ...process.env, NODE_OPTIONS: `--max-old-space-size=4096 ${process.env.NODE_OPTIONS ?? ''}`.trim() } })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  // Nothing at all means it didn't run: with the long-standing complaints there is always output
  if (r.error || !/error TS\d+/.test(out)) {
    console.error(`vue-tsc didn't run as expected: ${r.error?.message ?? out.slice(0, 500)}`)
    process.exit(2)
  }
  const found = slips(out)
  for (const e of found) console.error(`FAIL ${e.file}:${e.line} ${e.code} ${e.says}`)
  if (found.length) process.exit(1)
  console.log('No names that don\'t exist, sums on what isn\'t a number, or calls with the wrong arguments')
}
