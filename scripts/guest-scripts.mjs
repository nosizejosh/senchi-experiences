#!/usr/bin/env node
/**
 * What guest pages download (#1166). Opens each page as a phone, lists the
 * JavaScript the browser fetched and its compressed size, and fails when any
 * of it holds back-office text: a settings group's words (`intro` in a
 * RuleGroup, System pages only), the tax settings' names (`tax.ts`) or
 * a check's (`shared/utils/*Check.ts`, the forms and the server only); and
 * when it holds the icon library, which guest pages draw nothing with (#1175). One shared file that a page uses for one
 * line comes whole, so such text is how a page quietly nears its limit. The
 * limit is Lighthouse's (`lighthouserc.cjs`), read from there: a page over it
 * fails here too, in seconds, and one with under 10 KB left says so, since two
 * changes that each fit can then be over it together (#1081). Used by the
 * smoke test; runs locally against any base URL.
 *
 *   node scripts/guest-scripts.mjs [base-url] [path …]   (default http://localhost:3000 and the pages below)
 *   V=1 node scripts/guest-scripts.mjs                   (every file of each page, largest first)
 *
 * Uses the system Chrome, like scripts/axe-check.mjs (CHROME_PATH elsewhere).
 */
import { globSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { waitFor } from './lib/money-test.mjs'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(base)
const PAGES = ['/', '/stays', '/stays/near/akosombo', '/lake-day-out', '/plan/lake-day-out', '/plan/lake-day-out?with=test-kotoka-pickup', '/stays/senchi-f2', '/partners/test-gorge-guides', '/saved']
const pages = process.argv.length > 3 ? process.argv.slice(3) : PAGES

/** A staff page, which does load the icon library: it proves the words looked for are still the library's */
const STAFF = '/signin'
if (!pages.includes(STAFF)) pages.push(STAFF)
/** The bar itself (D53), in bytes; and how little room is worth a word */
const LIMIT = createRequire(import.meta.url)('../lighthouserc.cjs').ci.assert.assertMatrix.map(a => a.assertions['resource-summary:script:size']?.[1].maxNumericValue).find(Boolean)
if (!(LIMIT > 0)) throw new Error('no limit on scripts in lighthouserc.cjs')
const TIGHT = 10_000
const num = n => n.toLocaleString('en-GB')

/** From the list of icons @nuxt/icon bundles with the library */
const ICON_LIBRARY = '"prefix":"lucide"'

/**
 * Back-office sentences by the file that holds them. A group whose intro has a value in it goes by its labels.
 * A file that should hold some and gives none fails the run, so the search can't go blind.
 */
const plain = src => src.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
const words = (src, re) => [...plain(src).matchAll(re)].map(m => m[1].replace(/\\'/g, '\'')).filter(t => t.length >= 12 && t.includes(' '))
const sentences = []
const silent = []
for (const file of globSync('layers/*/shared/utils/*.ts')) {
  const src = readFileSync(file, 'utf8')
  const found = file.endsWith('Check.ts')
    ? words(src, /(?:\berror: |\breturn )'((?:[^'\\\n]|\\.)*)'/g)
    : /export const \w+: RuleGroup<|: RuleGroup</.test(src) && /\bfields: \[/.test(src)
      ? [words(src, /\bintro: '((?:[^'\\\n]|\\.)*)'/g), words(src, /\blabel: '((?:[^'\\\n]|\\.)*)'/g)].find(w => w.length) ?? []
      : file.endsWith('/catalogue/shared/utils/tax.ts') ? words(src, /\blabel: '((?:[^'\\\n]|\\.)* levy)'/g) : null
  if (!found) continue
  if (!found.length) silent.push(file)
  for (const text of found) sentences.push({ file, text })
}
console.log(`${sentences.length} back-office sentences to look for, from ${new Set(sentences.map(s => s.file)).size} files`)
const fails = silent.map(f => `${f} (no sentence found in it)`)
if (sentences.length < 40) fails.push(`only ${sentences.length} sentences to look for`)

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
for (const path of pages) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 823 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' })
  await ctx.route(/images\.unsplash\.com/, r => r.abort())
  const page = await ctx.newPage()
  const bodies = []
  const pending = new Set()
  let last = Date.now()
  const name = r => r.url().split('/').pop()
  const settled = (r) => { if (pending.delete(r)) last = Date.now() }
  page.on('request', (r) => { if (r.resourceType() === 'script') { pending.add(r); last = Date.now() } })
  page.on('requestfailed', settled)
  page.on('requestfinished', (r) => {
    if (!pending.has(r)) return
    bodies.push(r.response().then(res => res.text()).then(text => ({ name: name(r), text }), e => ({ name: name(r), unread: e.message.split('\n')[0] })).finally(() => settled(r)))
  })
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Network.enable')
  const files = {}
  cdp.on('Network.responseReceived', (e) => { if (e.type === 'Script') files[e.requestId] = { name: e.response.url.split('/').pop(), bytes: 0 } })
  cdp.on('Network.loadingFinished', (e) => { if (files[e.requestId]) files[e.requestId].bytes = e.encodedDataLength })
  const res = await page.goto(base + path, { waitUntil: 'networkidle' })
  // The app fetches a few pieces once the browser is idle (LazyAppUpdate, the toaster): until no script has moved for a second
  await page.evaluate(() => new Promise(done => requestIdleCallback(() => done(), { timeout: 3000 })))
  await waitFor(() => !pending.size && Date.now() - last > 1000, done => done, { ceilingMs: 20_000 })
  const got = Object.values(files).sort((a, b) => b.bytes - a.bytes)
  const total = got.reduce((n, f) => n + f.bytes, 0)
  const held = []
  let library = false
  for (const { name, text, unread } of await Promise.all(bodies)) {
    library ||= !!text?.includes(ICON_LIBRARY)
    if (unread) held.push(`${name} could not be read: ${unread}`)
    else if (path !== STAFF) for (const s of sentences) if (text.includes(s.text)) held.push(`${s.file} in ${name}: "${s.text.slice(0, 60)}"`)
  }
  if (library && path !== STAFF) held.push('the icon library: draw the icon as an <svg> (app/plugins/guest-icons.client.ts)')
  if (!library && path === STAFF) held.push('no icon library on a staff page: ICON_LIBRARY no longer finds it, so the guest pages above prove nothing')
  if (pending.size) held.push(`${pending.size} scripts still loading after 20 seconds`)
  // A stop that isn't in the seeds would leave the planner's page as it is without one, and pass: the guest must see it
  if (path.includes('with=test-kotoka-pickup') && !/kotoka/i.test(await page.locator('body').innerText())) held.push('the pick-up from Kotoka isn\'t on the page: is it in the seeds?')
  if (path !== STAFF && total > LIMIT) held.push(`${num(total - LIMIT)} bytes over the ${num(LIMIT)} a guest page may download`)
  const bad = res?.status() !== 200 ? [`answered ${res?.status()}`] : got.length < 5 ? [`only ${got.length} scripts seen`] : held
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${path}: ${got.length} files, ${num(total)} bytes${path === STAFF ? '' : `, ${num(Math.max(0, LIMIT - total))} left${total <= LIMIT && LIMIT - total < TIGHT ? ': TIGHT, two changes that each fit can be over it together' : ''}`}`)
  for (const b of bad) console.log(`       ${b}`)
  if (process.env.V) for (const f of got) console.log(`       ${String(f.bytes).padStart(7)} ${f.name}`)
  if (bad.length) fails.push(path)
  await ctx.close()
}
await browser.close()
if (fails.length) {
  console.error(`\n${fails.length} failed: ${fails.join(', ')}. Put what guests use in a file without the settings or checks, and what they share in guest-chunk.ts (docs/code/30-quality-gates.md)`)
  process.exit(1)
}
