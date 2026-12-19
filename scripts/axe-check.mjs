#!/usr/bin/env node
/**
 * Accessibility gate (#115): runs axe-core on every guest page in a real
 * browser and fails on any WCAG 2.1 A or AA violation. Used by the smoke
 * test after the server starts; runs locally against any base URL.
 *
 *   node scripts/axe-check.mjs [base-url]      (default http://localhost:3000)
 *
 * Uses the system Chrome (GitHub's runners have it; set CHROME_PATH
 * elsewhere), so no browser download. Photos from Unsplash are blocked so
 * the result doesn't depend on the network.
 */
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { AxeBuilder } from '@axe-core/playwright'
import { requireFreshBuild } from './lib/fresh-build.mjs'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(base)
const themes = JSON.parse(readFileSync(new URL('../seeds/themes.json', import.meta.url), 'utf8')).themes.map(t => `/${t.slug}`)
export const GUEST_PAGES = ['/', '/?start=stays', '/plan/lake-day-out', '/plan/lake-day-out/ideas', '/plan/anniversary-or-birthday?own=celebrating', '/plan/lake-day-out?chat=1', '/saved', '/privacy', '/terms', '/gift', '/near/accra', '/near/accra?within=2', '/help', '/help?q=refund', '/help/can-i-get-my-money-back-if-i-cancel', ...themes]
/** More pages for one run, space separated, like LHCI_EXTRA (a booking page needs its signed link, #246) */
const extra = (process.env.AXE_EXTRA || '').split(' ').filter(Boolean)
/**
 * An album's key (#133, D241): its page shows photos only to a phone with the
 * album's cookie, so the album the memories check kept is checked as a member
 * sees it. ALBUM_KEY is that key; the cookie goes only on the album's own path.
 */
const albumKey = (process.env.ALBUM_KEY || '').trim()

/** Pages that need published products; checked when the catalogue has them */
async function catalogPages() {
  try {
    const list = await (await fetch(`${base}/api/experiences`)).json()
    const stay = list.find(p => p.kind === 'stay_night')
    const thing = list.find(p => p.kind !== 'stay_night')
    return [stay && `/stays/${stay.slug}`, thing && `/experiences/${thing.slug}`].filter(Boolean)
  }
  catch {
    return []
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome' })
const failures = []
for (const width of [390, 1280]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' })
  await ctx.route(/images\.unsplash\.com/, r => r.abort())
  if (albumKey) {
    const albums = extra.map(p => /^\/g\/([a-z0-9]{12})\/memories$/.exec(p)?.[1]).filter(Boolean)
    await ctx.addCookies(albums.flatMap(code => [`/g/${code}/memories`, `/api/memories/${code}`].map(path => ({ name: 'senchi_album', value: albumKey, domain: new URL(base).hostname, path, httpOnly: true, sameSite: 'Strict' }))))
  }
  for (const path of [...GUEST_PAGES, ...extra, ...await catalogPages()]) {
    const page = await ctx.newPage()
    await page.goto(base + path, { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    // An album must be measured as a member sees it: the wall with its photos, never the one-line page a stranger gets (#133)
    if (albumKey && /^\/g\/[a-z0-9]{12}\/memories$/.test(path) && !(await page.locator('ul.grid4 img').count())) failures.push(`${width}px ${path}: the album's wall didn't render with ALBUM_KEY (no photos to check)`)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    for (const v of violations) {
      // The target and axe's own summary (it names the colours and the ratio), so a CI failure can be fixed from the log
      failures.push(`${width}px ${path}: ${v.id} (${v.impact}) ${v.help}\n    ${v.nodes.slice(0, 3).map(n => `${n.target.join(' ')}\n      ${n.failureSummary?.split('\n').slice(1, 3).join(' ')}`).join('\n    ')}`)
    }
    console.log(`${violations.length ? 'FAIL' : 'ok  '} ${width}px ${path}${violations.length ? ` (${violations.map(v => v.id).join(', ')})` : ''}`)
    await page.close()
  }
  await ctx.close()
}
await browser.close()
if (failures.length) {
  console.error(`\n${failures.length} accessibility problems:\n${failures.join('\n')}`)
  process.exit(1)
}
console.log('\nNo WCAG 2.1 A or AA problems found by axe.')
