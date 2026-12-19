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
 * Senchi's pages as a host, 82Brands' System pages, and one booking, product,
 * partner and theme of each kind. Until then back-office contrast was held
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

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(base)
const themes = JSON.parse(readFileSync(new URL('../seeds/themes.json', import.meta.url), 'utf8')).themes.map(t => `/${t.slug}`)
export const GUEST_PAGES = ['/', '/?start=stays', '/plan/lake-day-out', '/plan/lake-day-out/ideas', '/plan/anniversary-or-birthday?own=celebrating', '/plan/lake-day-out?chat=1', '/saved', '/privacy', '/terms', '/gift', '/near/accra', '/near/accra?within=2', '/help', '/help?q=refund', '/help/can-i-get-my-money-back-if-i-cancel', ...themes]
/** More pages for one run, space separated, like LHCI_EXTRA (a booking page needs its signed link, #246) */
const extra = (process.env.AXE_EXTRA || '').split(' ').filter(Boolean)

const backoffice = process.env.AXE_BACKOFFICE === '1'
/** The back office (#471): every page a host or sys-admin uses, from docs/feature-map.md. Partner mode needs a partner's login: later */
export const BACKOFFICE_PAGES = [
  '/admin/senchi', '/admin/senchi/bookings', '/admin/senchi/catalogue', '/admin/senchi/guests', '/admin/senchi/inbox', '/admin/senchi/files',
  '/admin/senchi/payouts', '/admin/senchi/reports', '/admin/senchi/help', '/admin/senchi/whats-new', '/admin/senchi/profile',
  '/admin/senchi/settings', '/admin/senchi/settings/organization', '/admin/senchi/settings/members', '/admin/senchi/settings/security',
  '/admin/82brands/settings/roles', '/admin/82brands/settings/audit-log', '/admin/82brands/settings/organizations',
  '/admin/82brands/system', '/admin/82brands/system/payments', '/admin/82brands/system/organizations', '/admin/82brands/system/users',
  '/admin/82brands/system/access-control', '/admin/82brands/system/db-stats', '/admin/82brands/system/ai-traffic', '/admin/82brands/system/suggestions',
  '/admin/82brands/system/themes', '/admin/82brands/system/themes/lake-day-out', '/admin/82brands/system/taxes', '/admin/82brands/system/gift-cards',
  '/admin/82brands/system/split-payment', '/admin/82brands/system/guests', '/admin/82brands/system/test-lab'
]

/** One booking, product and partner page, from what the database has */
async function backofficeRecords(request) {
  const json = async path => (await request.get(base + path)).json().catch(() => null)
  const bookings = await json('/api/host/senchi/bookings')
  const products = await json('/api/host/senchi/products')
  const partners = await json('/api/host/senchi/partners')
  const code = (bookings?.bookings ?? bookings?.rows ?? bookings ?? [])[0]?.code
  const product = (products?.products ?? products ?? [])[0]?.id
  const partner = partners?.partners?.[0]?.partnershipId
  return [code && `/admin/senchi/bookings/${code}`, product && `/admin/senchi/catalogue/products/${product}`, partner && `/admin/senchi/catalogue/partners/${partner}`].filter(Boolean)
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

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome' })
const failures = []
for (const width of [390, 1280]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' })
  await ctx.route(/images\.unsplash\.com/, r => r.abort())
  let pages = [...GUEST_PAGES, ...extra, ...await catalogPages()]
  if (backoffice) {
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
    if (backoffice && (res?.status() !== 200 || /went wrong/i.test(await page.title()) || !(await page.locator('html[data-mode=backoffice]').count()))) {
      failures.push(`${width}px ${path}: didn't render as a back-office page (${res?.status()}, ${await page.title()})`)
      console.log(`FAIL ${width}px ${path} (didn't render: ${res?.status()})`)
      await page.close()
      continue
    }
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
