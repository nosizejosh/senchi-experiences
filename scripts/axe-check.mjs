#!/usr/bin/env node
/**
 * Accessibility gate (#115): runs axe-core on every guest page in a real
 * browser and fails on any WCAG 2.1 A or AA violation. Used by the smoke
 * test after the server starts; runs locally against any base URL.
 *
 *   node scripts/axe-check.mjs [base-url]      (default http://localhost:3000)
 *
 * With AXE_BACKOFFICE=1 it checks the back office instead (#471), signed in
 * as the sys-admin (NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD):
 * Senchi's pages as a host, 82Brands' Settings and System pages, a theme and a
 * help article (scripts/lib/backoffice-pages.mjs), and one booking, product
 * (one with a partner) and partner page from the database. Until then back-office contrast was held
 * only by the token tests (tests/unit/themes/design-system.test.ts).
 *
 * Uses the system Chrome (GitHub's runners have it; set CHROME_PATH
 * elsewhere), so no browser download. Photos from Unsplash are blocked so
 * the result doesn't depend on the network.
 */
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { AxeBuilder } from '@axe-core/playwright'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { BACKOFFICE_PAGES } from './lib/backoffice-pages.mjs'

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

const backoffice = process.env.AXE_BACKOFFICE === '1'
/** One booking, product (one from a partner, so its partner checks show) and partner page; all three or the gate fails */
async function backofficeRecords(request) {
  const json = async path => (await request.get(base + path)).json().catch(() => null)
  const code = (await json('/api/host/senchi/bookings'))?.bookings?.[0]?.code
  const products = (await json('/api/host/senchi/products'))?.products ?? []
  const product = (products.find(p => p.partnershipId) ?? products[0])?.id
  const partner = (await json('/api/host/senchi/partners'))?.partners?.[0]?.partnershipId
  // A company (#63): the corporate check runs in another smoke group, so make one here when none exists
  let company = (await json('/api/host/senchi/companies'))?.companies?.[0]?.id
  if (!company) company = (await (await request.post(`${base}/api/host/senchi/companies`, { data: { name: 'Axe gate company' }, headers: { origin: base } })).json().catch(() => null))?.id
  const pages = { company: company && `/admin/senchi/companies/${company}`, booking: code && `/admin/senchi/bookings/${code}`, product: product && `/admin/senchi/catalogue/products/${product}`, partner: partner && `/admin/senchi/catalogue/partners/${partner}` }
  const missing = Object.keys(pages).filter(k => !pages[k])
  if (missing.length) {
    console.error(`FAIL no ${missing.join(', ')} to open: those pages would drop out unseen`)
    process.exit(1)
  }
  return Object.values(pages)
}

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

/**
 * What a guest landing at Kotoka sees (#540, D262): the planner opening with
 * the seeded airport pick-up's arrival card, a flight number that isn't one,
 * and a second arrival. It renders only after the phone's own storage is
 * read, so the page list above never shows it. (The starting-place sheet
 * opens from Home's Near you, which CI's catalogue leaves empty.)
 */
async function landingAtKotoka(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' })
  await ctx.route(/images\.unsplash\.com/, r => r.abort())
  await ctx.addInitScript(() => localStorage.setItem('senchi:near-from', JSON.stringify({ slug: 'kotoka-airport', name: 'Kotoka airport', lat: 5.61, lng: -0.17 })))
  const page = await ctx.newPage()
  const run = async (label) => {
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    for (const v of violations) failures.push(`${width}px ${label}: ${v.id} (${v.impact}) ${v.help}\n    ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join('\n    ')}`)
    console.log(`${violations.length ? 'FAIL' : 'ok  '} ${width}px ${label}${violations.length ? ` (${violations.map(v => v.id).join(', ')})` : ''}`)
  }
  await page.goto(`${base}/plan/lake-day-out`, { waitUntil: 'networkidle' })
  if (!(await page.locator('.pk').first().waitFor({ timeout: 10_000 }).then(() => true, () => false))) {
    failures.push(`${width}px /plan/lake-day-out from Kotoka: no airport pick-up card (is the seeded test-kotoka-pickup published?)`)
    await ctx.close()
    return
  }
  await page.getByPlaceholder('KL 589').first().fill('123')
  await page.getByPlaceholder('KL 589').first().press('Tab')
  await page.getByRole('button', { name: /Someone else lands/ }).click()
  await page.locator('.pk').nth(1).waitFor()
  await run('/plan/lake-day-out from Kotoka, two arrivals, a flight number that isn\'t')
  await ctx.close()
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
  let pages
  if (!backoffice) pages = [...GUEST_PAGES, ...extra, ...await catalogPages()]
  else {
    const email = (process.env.NUXT_SUPER_ADMIN_EMAILS ?? '').split(',')[0]?.trim()
    const signIn = await ctx.request.post(`${base}/api/auth/sign-in/email`, { data: { email, password: process.env.NUXT_SUPER_ADMIN_INITIAL_PASSWORD }, headers: { origin: base } })
    if (!signIn.ok()) {
      console.error(`FAIL signing in as the sys-admin: ${signIn.status()}`)
      process.exit(1)
    }
    pages = [...BACKOFFICE_PAGES, ...extra, ...await backofficeRecords(ctx.request)]
  }
  for (const path of pages) {
    const page = await ctx.newPage()
    const res = await page.goto(base + path, { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    // A back-office page that didn't render (refused, moved, an error) would pass axe with nothing on it
    // A redirect to another page in the back office (not a member, a System page under a host) answers 200 too
    const landed = new URL(page.url()).pathname
    if (backoffice && (res?.status() !== 200 || landed !== path.split('?')[0] || /went wrong/i.test(await page.title()) || !(await page.locator('html[data-mode=backoffice]').count()))) {
      failures.push(`${width}px ${path}: didn't render as a back-office page (${res?.status()}, landed on ${landed}, ${await page.title()})`)
      console.log(`FAIL ${width}px ${path} (didn't render: ${res?.status()})`)
      await page.close()
      continue
    }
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
  if (!backoffice) await landingAtKotoka(width)
}
await browser.close()
if (failures.length) {
  console.error(`\n${failures.length} accessibility problems:\n${failures.join('\n')}`)
  process.exit(1)
}
console.log('\nNo WCAG 2.1 A or AA problems found by axe.')
