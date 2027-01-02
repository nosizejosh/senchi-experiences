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
 * only by the token tests (tests/unit/themes/design-system.test.ts). Then partner
 * mode (#592): a partner-only organisation's pages (PARTNER_PAGES) as its owner,
 * a user the gate makes with the sys-admin and NUXT_DATABASE_URL and removes after.
 *
 * The back office is checked light at both widths, then once more dark at
 * laptop width (#143, D303): contrast is what differs, and it doesn't change
 * with the width.
 *
 * At laptop width, light and dark, the pointer is also put on the first solid
 * button of each colour on every back-office page and its contrast measured
 * again (#1059, D422): Nuxt UI's own hover colour took a white label to
 * 3.7:1, and axe never saw it, because nothing had the pointer on a button.
 *
 * Uses the system Chrome (GitHub's runners have it; set CHROME_PATH
 * elsewhere), so no browser download. Photos from Unsplash are blocked so
 * the result doesn't depend on the network.
 */
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { AxeBuilder } from '@axe-core/playwright'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { BACKOFFICE_PAGES, PARTNER_ORG, PARTNER_PAGES } from './lib/backoffice-pages.mjs'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(base)
const occasions = JSON.parse(readFileSync(new URL('../seeds/themes.json', import.meta.url), 'utf8')).themes.map(t => t.slug)
// Every occasion's page and its planner (#1302): the pass is drawn in the occasion's own colours, so one passing says nothing of the next
const themes = occasions.map(slug => `/${slug}`)
const planners = occasions.map(slug => `/plan/${slug}`)
export const GUEST_PAGES = ['/', '/stays', '/stays/near/akosombo', ...planners, '/plan/lake-day-out/ideas', '/plan/anniversary-or-birthday?own=celebrating', '/plan/lake-day-out?chat=1', '/saved', '/privacy', '/terms', '/gift', '/near/accra', '/near/accra?within=2', '/help', '/help?q=refund', '/help/can-i-get-my-money-back-if-i-cancel', `/c/${'x'.repeat(32)}`, ...themes]
/** Addresses that aren't found: an unknown one, and a booking link that no longer works. The error page is drawn without app.vue, so what app.vue says (the language) it must say itself (#937) */
export const NOT_FOUND = ['/nope-nope', '/booking/SNCH-NOSUCH?token=old']
/** More pages for one run, space separated, like LHCI_EXTRA (a booking page needs its signed link, #246) */
const extra = (process.env.AXE_EXTRA || '').split(' ').filter(Boolean)
/**
 * An album's key (#133, D241): its page shows photos only to a phone with the
 * album's cookie, so the album the memories check kept is checked as a member
 * sees it. ALBUM_KEY is that key; the cookie goes only on the album's own path.
 */
const albumKey = (process.env.ALBUM_KEY || '').trim()

/** `1`: the whole back office. `light` or `dark`: one half, as the smoke test's two groups run it side by side (#1446); partner mode goes with dark */
const which = process.env.AXE_BACKOFFICE || ''
if (which && !['1', 'light', 'dark'].includes(which)) {
  console.error(`FAIL AXE_BACKOFFICE is "${which}": 1, light or dark`)
  process.exit(1)
}
const backoffice = Boolean(which)
const light = which !== 'dark'
const dark = which !== 'light'
/** One booking, product (one from a partner, so its partner checks show) and partner page; all three or the gate fails */
async function backofficeRecords(request) {
  const json = async path => (await request.get(base + path)).json().catch(() => null)
  const code = (await json('/api/host/senchi/bookings'))?.bookings?.[0]?.code
  const products = (await json('/api/host/senchi/products'))?.products ?? []
  const product = (products.find(p => p.partnershipId) ?? products[0])?.id
  // The seeded test walk's trail (#128), so the editor is checked with treasures in it, not empty
  const trail = products.find(p => p.slug === 'test-gorge-walk')?.id ?? product
  const partner = (await json('/api/host/senchi/partners'))?.partners?.[0]?.partnershipId
  // A company (#63): the corporate check runs in another smoke group, so make one here when none exists
  let company = (await json('/api/host/senchi/companies'))?.companies?.[0]?.id
  if (!company) company = (await (await request.post(`${base}/api/host/senchi/companies`, { data: { name: 'Axe gate company' }, headers: { origin: base } })).json().catch(() => null))?.id
  const pages = { company: company && `/admin/senchi/companies/${company}`, booking: code && `/admin/senchi/bookings/${code}`, product: product && `/admin/senchi/catalogue/products/${product}`, trail: trail && `/admin/senchi/catalogue/trails/${trail}`, partner: partner && `/admin/senchi/catalogue/partners/${partner}` }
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
    // The seeded walk has Look around and a treasure trail (#128, #137); while it's there, both of its pages are checked
    const walk = list.find(p => p.trail)
    return [...new Set([stay && `/stays/${stay.slug}`, thing && `/experiences/${thing.slug}`, walk && `/experiences/${walk.slug}`, walk && `/trail/${walk.slug}`])].filter(Boolean)
  }
  catch {
    return []
  }
}

/**
 * What a guest landing at Kotoka sees (#540, D262): the planner opening with
 * the seeded airport pick-up's arrival card, a flight number that isn't one,
 * and a second arrival. It renders only after the phone's own storage is
 * read, so the page list above never shows it. (The starting-place sheet is
 * checked where it's walked, in scripts/flow-check.mjs, #889.)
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
  // Flights landing close together (#737): the offer to share cars, then sharing
  for (const [i, at] of ['16:20', '16:45'].entries()) await page.locator('.pk').nth(i).locator('input[type=time]').fill(at)
  const share = page.getByRole('button', { name: 'Share the cars' })
  if (!(await share.waitFor({ timeout: 5_000 }).then(() => true, () => false))) {
    failures.push(`${width}px /plan/lake-day-out from Kotoka: two flights 25 minutes apart, and no offer to share cars (#737)`)
    await ctx.close()
    return
  }
  await run('/plan/lake-day-out from Kotoka, sharing cars offered')
  await share.click()
  await page.getByRole('button', { name: 'Give each flight its own car' }).waitFor()
  await run('/plan/lake-day-out from Kotoka, sharing cars')
  await ctx.close()
}

/** Nuxt UI's solid buttons, by the colour they are filled with (#1059) */
const SOLID = ['primary', 'error', 'success', 'warning']
const hovered = Object.fromEntries(SOLID.map(c => [c, 0]))

/**
 * Puts the pointer on the first solid button of each colour that can be seen
 * and pressed, waits for its colour to stop changing, and measures its label
 * against it. Returns what failed, as the page's own violations are told.
 */
async function hoverSolidButtons(page, label, path) {
  const out = []
  for (const colour of SOLID) {
    const button = page.locator(`:is(button, a).bg-${colour}.text-inverted:not([disabled]):not([aria-disabled=true]):visible`).first()
    if (!(await button.count())) continue
    await button.scrollIntoViewIfNeeded()
    await button.hover()
    // The colour fades in: measured only once nothing on the button is still moving
    await button.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished.catch(() => {}))))
    await button.evaluate(el => el.setAttribute('data-axe-pointer', ''))
    const { violations } = await new AxeBuilder({ page }).include('[data-axe-pointer]').withRules(['color-contrast']).analyze()
    await button.evaluate(el => el.removeAttribute('data-axe-pointer'))
    hovered[colour]++
    for (const v of violations) out.push(`${label} ${path}: with the pointer on a ${colour} button, ${v.id} (${v.impact}) ${v.help}\n    ${v.nodes.slice(0, 1).map(n => `${n.target.join(' ')}\n      ${n.failureSummary?.split('\n').slice(1, 3).join(' ')}`).join('')}`)
  }
  await page.mouse.move(0, 0)
  return out
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome' })
const failures = []

/** Opens one page at `width` and runs axe; a back-office page must render in `mode` (backoffice or partner), not an error or a redirect */
async function checkPage(ctx, path, width, mode, dark = false) {
  const label = dark ? `${width}px dark` : `${width}px`
  const page = await ctx.newPage()
  await page.setViewportSize({ width, height: 900 })
  const res = await page.goto(base + path, { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  // A back-office page that didn't render (refused, moved, an error) would pass axe with nothing on it
  // A redirect to another page in the back office (not a member, a System page under a host) answers 200 too
  const landed = new URL(page.url()).pathname
  // A dark pass that didn't turn dark would only repeat the light one
  if (mode && dark && !(await page.locator('html.dark').count())) failures.push(`${label} ${path}: didn't render dark`)
  if (mode && (res?.status() !== 200 || landed !== path.split('?')[0] || /went wrong/i.test(await page.title()) || !(await page.locator(`html[data-mode=${mode}]`).count()))) {
    failures.push(`${width}px ${path}: didn't render as a ${mode} page (${res?.status()}, landed on ${landed}, ${await page.title()}, mode ${await page.locator('html').getAttribute('data-mode')})`)
    console.log(`FAIL ${width}px ${path} (didn't render in ${mode} mode: ${res?.status()})`)
    await page.close()
    return
  }
  // One that answers something else isn't the page it is here for
  if (NOT_FOUND.includes(path) && res?.status() !== 404) failures.push(`${label} ${path}: answered ${res?.status()}, not 404, so the page-not-found page wasn't checked`)
  // An album must be measured as a member sees it: the wall with its photos, never the one-line page a stranger gets (#133)
  if (albumKey && /^\/g\/[a-z0-9]{12}\/memories$/.test(path) && !(await page.locator('ul.grid4 img').count())) failures.push(`${width}px ${path}: the album's wall didn't render with ALBUM_KEY (no photos to check)`)
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  for (const v of violations) {
    // The target and axe's own summary (it names the colours and the ratio), so a CI failure can be fixed from the log
    failures.push(`${label} ${path}: ${v.id} (${v.impact}) ${v.help}\n    ${v.nodes.slice(0, 3).map(n => `${n.target.join(' ')}\n      ${n.failureSummary?.split('\n').slice(1, 3).join(' ')}`).join('\n    ')}`)
  }
  console.log(`${violations.length ? 'FAIL' : 'ok  '} ${label} ${path}${violations.length ? ` (${violations.map(v => v.id).join(', ')})` : ''}`)
  // A pointer is a laptop's: the phone width has none to leave on a button
  if (mode && width === 1280) {
    const pale = await hoverSolidButtons(page, label, path)
    failures.push(...pale)
    if (pale.length) console.log(`FAIL ${label} ${path} (a solid button too pale with the pointer on it)`)
  }
  await page.close()
}

// Dark is looked at only at laptop width
for (const width of light ? [390, 1280] : [1280]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' })
  await ctx.route(/images\.unsplash\.com/, r => r.abort())
  if (albumKey) {
    const albums = extra.map(p => /^\/g\/([a-z0-9]{12})\/memories$/.exec(p)?.[1]).filter(Boolean)
    await ctx.addCookies(albums.flatMap(code => [`/g/${code}/memories`, `/api/memories/${code}`].map(path => ({ name: 'senchi_album', value: albumKey, domain: new URL(base).hostname, path, httpOnly: true, sameSite: 'Strict' }))))
  }
  let pages
  if (!backoffice) pages = [...GUEST_PAGES, ...NOT_FOUND, ...extra, ...await catalogPages()]
  else {
    const email = (process.env.NUXT_SUPER_ADMIN_EMAILS ?? '').split(',')[0]?.trim()
    const signIn = await ctx.request.post(`${base}/api/auth/sign-in/email`, { data: { email, password: process.env.NUXT_SUPER_ADMIN_INITIAL_PASSWORD }, headers: { origin: base } })
    if (!signIn.ok()) {
      console.error(`FAIL signing in as the sys-admin: ${signIn.status()}`)
      process.exit(1)
    }
    pages = [...BACKOFFICE_PAGES, ...extra, ...await backofficeRecords(ctx.request)]
  }
  if (light) for (const path of pages) await checkPage(ctx, path, width, backoffice ? 'backoffice' : null)
  if (backoffice && dark && width === 1280) {
    await ctx.addCookies([{ name: 'bo-appearance', value: 'dark', url: base }])
    for (const path of pages) await checkPage(ctx, path, width, 'backoffice', true)
    await ctx.addCookies([{ name: 'bo-appearance', value: 'light', url: base }])
  }
  // Partner mode (#592), once, with the sys-admin's session to make its owner
  if (backoffice && dark && width === 1280) await partnerPass(ctx.request)
  await ctx.close()
  if (!backoffice) await landingAtKotoka(width)
}
if (backoffice) {
  // With no button found the pass above proved nothing (a class Nuxt UI renamed, a page list with no forms)
  const seen = SOLID.map(c => `${hovered[c]} ${c}`).join(', ')
  if (!hovered.primary || !hovered.error) failures.push(`the pointer was put on no solid ${!hovered.primary ? 'primary' : 'error'} button on any page (${seen}): the check for #1059 found nothing to measure`)
  console.log(`${hovered.primary && hovered.error ? 'ok  ' : 'FAIL'} solid buttons measured with the pointer on them: ${seen}`)
}

/**
 * Partner mode as a partner-only organisation's owner sees it (#592): a new user,
 * made by the sys-admin and verified and made an owner in the database (as
 * scripts/partner-portal-check.mjs does), signed in once and checked at both
 * widths. Removed after, whatever happens.
 */
async function partnerPass(admin) {
  const url = process.env.NUXT_DATABASE_URL
  if (!url) {
    failures.push('partner mode: NUXT_DATABASE_URL is needed to make the partner\'s owner')
    return
  }
  const db = new pg.Client({ connectionString: url })
  await db.connect()
  const email = `axe-partner-${randomBytes(4).toString('hex')}@example.com`
  const password = `Axe-${randomBytes(12).toString('hex')}!`
  let userId = null
  const ctx = await browser.newContext({ serviceWorkers: 'block' })
  try {
    // A partner-only organisation with trips, so the pages show rows (the trip-companion check keeps one in the smoke test's two gate groups), else the seeded one
    const org = (await db.query(`SELECT o.id, o.slug FROM organization o WHERE o.is_partner AND NOT o.is_host AND NOT o.is_platform
      AND (EXISTS (SELECT 1 FROM booking_line bl WHERE bl.supplier_organization_id = o.id) OR o.slug = $1)
      ORDER BY (o.slug = $1), o.created_at DESC LIMIT 1`, [PARTNER_ORG])).rows[0]
    if (!org) throw new Error(`no partner-only organisation to check (${PARTNER_ORG} isn't one: seed the catalogue)`)
    const pages = PARTNER_PAGES.map(p => p.replace(`/admin/${PARTNER_ORG}`, `/admin/${org.slug}`))
    console.log(`partner mode as the owner of ${org.slug}`)
    const made = await admin.post(`${base}/api/auth/admin/create-user`, { data: { email, password, name: 'Axe partner owner', role: 'user' }, headers: { origin: base } })
    if (!made.ok()) throw new Error(`making the partner's owner returned ${made.status()}`)
    userId = (await db.query('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [email])).rows[0]?.id
    await db.query("INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'owner', now())", [org.id, userId])
    await ctx.route(/images\.unsplash\.com/, r => r.abort())
    const signIn = await ctx.request.post(`${base}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin: base } })
    if (!signIn.ok()) throw new Error(`signing in as the partner's owner returned ${signIn.status()}`)
    for (const width of [390, 1280]) {
      for (const path of pages) await checkPage(ctx, path, width, 'partner')
    }
    await ctx.addCookies([{ name: 'bo-appearance', value: 'dark', url: base }])
    for (const path of pages) await checkPage(ctx, path, 1280, 'partner', true)
  }
  catch (e) {
    failures.push(`partner mode: ${e.message}`)
    console.log(`FAIL partner mode: ${e.message}`)
  }
  finally {
    await ctx.close()
    if (userId) {
      for (const t of ['member', 'session', 'account']) await db.query(`DELETE FROM "${t}" WHERE user_id = $1`, [userId]).catch(() => {})
      await db.query('DELETE FROM "user" WHERE id = $1', [userId]).catch(e => console.log(`note: the partner's owner ${email} was left behind (${e.message})`))
    }
    await db.end()
  }
}
await browser.close()
if (failures.length) {
  console.error(`\n${failures.length} accessibility problems:\n${failures.join('\n')}`)
  process.exit(1)
}
console.log('\nNo WCAG 2.1 A or AA problems found by axe.')
