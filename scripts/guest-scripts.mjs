#!/usr/bin/env node
/**
 * What guest pages download (#1166). Opens each page as a phone, lists the
 * JavaScript the browser fetched and its compressed size, and fails when any
 * of it holds back-office text: a settings group's words (`intro` in a
 * RuleGroup, System pages only) or a check's refusals (`shared/utils/*Check.ts`,
 * the forms and the server only). One shared file that a page uses for one
 * line comes whole, so such text is how a page quietly nears its limit; the
 * limit itself is Lighthouse's (`lighthouserc.cjs`). Used by the smoke test;
 * runs locally against any base URL.
 *
 *   node scripts/guest-scripts.mjs [base-url] [path …]   (default http://localhost:3000 and the pages below)
 *   V=1 node scripts/guest-scripts.mjs                   (every file of each page, largest first)
 *
 * Uses the system Chrome, like scripts/axe-check.mjs (CHROME_PATH elsewhere).
 */
import { globSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(base)
// A stay's page (/stays/senchi-f2) joins once #1174 takes the company settings' words out of it
const PAGES = ['/', '/?start=stays', '/lake-day-out', '/plan/lake-day-out', '/plan/lake-day-out?with=test-kotoka-pickup', '/saved']
const pages = process.argv.length > 3 ? process.argv.slice(3) : PAGES

/** Back-office sentences by the file that holds them: plain strings only, long enough to be nobody else's */
const TEXT = /'((?:[^'\\\n]|\\.){20,})'/g
const sentences = []
for (const file of globSync('layers/*/shared/utils/*.ts')) {
  const src = readFileSync(file, 'utf8')
  const parts = file.endsWith('Check.ts') ? [...src.matchAll(TEXT)].filter(m => m[1].includes(' ')) : src.includes('RuleGroup<') ? [...src.matchAll(/\bintro: '((?:[^'\\\n]|\\.){20,})'/g)] : []
  for (const m of parts) sentences.push({ file, text: m[1].replace(/\\'/g, '\'') })
}
const kinds = [sentences.filter(s => s.file.endsWith('Check.ts')).length, sentences.filter(s => !s.file.endsWith('Check.ts')).length]
console.log(`${sentences.length} back-office sentences to look for (${kinds[0]} from checks, ${kinds[1]} from settings groups)`)
const fails = []
if (kinds.includes(0)) fails.push('no sentences to look for: the search above no longer matches the code')

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
for (const path of pages) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 823 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' })
  await ctx.route(/images\.unsplash\.com/, r => r.abort())
  const page = await ctx.newPage()
  const bodies = []
  page.on('response', (r) => { if (r.request().resourceType() === 'script') bodies.push(r.text().then(text => ({ name: r.url().split('/').pop(), text }))) })
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Network.enable')
  const files = {}
  cdp.on('Network.responseReceived', (e) => { if (e.type === 'Script') files[e.requestId] = { name: e.response.url.split('/').pop(), bytes: 0 } })
  cdp.on('Network.loadingFinished', (e) => { if (files[e.requestId]) files[e.requestId].bytes = e.encodedDataLength })
  const res = await page.goto(base + path, { waitUntil: 'networkidle' })
  // The app fetches a few pieces once the browser is idle (LazyAppUpdate, the toaster)
  await page.evaluate(() => new Promise(done => requestIdleCallback(() => done(), { timeout: 3000 })))
  await page.waitForLoadState('networkidle')
  const got = Object.values(files).sort((a, b) => b.bytes - a.bytes)
  const total = got.reduce((n, f) => n + f.bytes, 0)
  const held = []
  for (const { name, text } of await Promise.all(bodies)) for (const s of sentences) if (text.includes(s.text)) held.push(`${s.file} in ${name}: "${s.text.slice(0, 60)}"`)
  const bad = res?.status() !== 200 ? [`answered ${res?.status()}`] : got.length < 5 ? [`only ${got.length} scripts seen`] : held
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${path}: ${got.length} files, ${total.toLocaleString('en-GB')} bytes`)
  for (const b of bad) console.log(`       ${b}`)
  if (process.env.V) for (const f of got) console.log(`       ${String(f.bytes).padStart(7)} ${f.name}`)
  if (bad.length) fails.push(path)
  await ctx.close()
}
await browser.close()
if (fails.length) {
  console.error(`\n${fails.length} failed: ${fails.join(', ')}. Put what guests use in a file without the settings or checks (docs/code/30-quality-gates.md)`)
  process.exit(1)
}
