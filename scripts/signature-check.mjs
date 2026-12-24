#!/usr/bin/env node
/**
 * Each occasion's signature moment in a real browser (#360, D299):
 *
 * - on the lake day-out's page a tap on the hero opens a ring where the
 *   finger was, which goes by itself; a tap on See it move or on another
 *   occasion's hero opens none; none with less motion;
 * - the trip hub plays each occasion's own shapes over the pass the first
 *   time it's seen confirmed, on top of the mood's, and never again; the
 *   lake and the funeral weekend have none; none with less motion, the
 *   phone's or the guest's;
 * - every piece moves, is seen, and ends unseen (the build once dropped a
 *   nameless `animation` shorthand, and the pieces sat still);
 * - it is decoration: hidden from screen readers, no taps taken, gone in
 *   under 3 seconds, and nothing downloaded for it but its own small file.
 *
 *   NODE_ENV=test node scripts/signature-check.mjs [base-url]
 *
 * Needs the smoke test's environment, the catalogue seeds and Chrome
 * (CHROME_PATH elsewhere). Uses one booking of its own, moved from occasion
 * to occasion, and removes it.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, inDays, person } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const STOP = `test-signature-${randomUUID().slice(0, 6)}`
let productId = null
let code = null
let browser = null
/** Pieces drawn for each occasion; 0: none */
const PIECES = { 'graduation': 3, 'anniversary-or-birthday': 3, 'diaspora-homecoming': 1, 'romantic-weekend': 2, 'honeymoon': 2, 'stay-by-the-volta': 4, 'wellness-reset': 1, 'team-day-out': 2, 'business-trip': 1, 'lake-day-out': 0, 'funeral-weekend': 0 }

try {
  const seeded = (await db.query('SELECT slug FROM theme')).rows.map(r => r.slug)
  check(seeded.every(s => s in PIECES), `every occasion is in this check (${seeded.filter(s => !(s in PIECES))})`)
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
  const context = async (o = {}) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, ...o })
    await c.route(/images\.unsplash\.com/, r => r.abort())
    return c
  }

  console.log('== the lake answers a tap')
  let c = await context()
  let p = await c.newPage()
  await p.goto(`${H}/lake-day-out`, { waitUntil: 'networkidle' })
  const box = await p.locator('header .postcard').boundingBox()
  const at = { x: Math.round(box.width * 0.6), y: 60 }
  await p.locator('header .postcard').click({ position: at })
  const ring = p.locator('header .water')
  const placed = await ring.evaluate(el => ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top), hidden: el.getAttribute('aria-hidden'), pointer: getComputedStyle(el).pointerEvents, name: getComputedStyle(el).animationName })).catch(() => null)
  if (process.env.SHOTS) { await p.waitForTimeout(250); await p.screenshot({ path: `${process.env.SHOTS}/lake-tap.png` }) }
  check(placed && Math.abs(placed.left - at.x) < 6 && Math.abs(placed.top - at.y) < 6 && placed.hidden === 'true' && placed.pointer === 'none' && /water/.test(placed.name), `a ring opens where the finger was, for the eye only (${JSON.stringify(placed)} for ${JSON.stringify(at)})`)
  await ring.waitFor({ state: 'detached', timeout: 4000 }).catch(() => {})
  check(await ring.count() === 0, 'and goes by itself')
  await p.goto(`${H}/graduation`, { waitUntil: 'networkidle' })
  await p.locator('header .postcard').click({ position: { x: 40, y: 60 } })
  check(await p.locator('header .water').count() === 0, 'another occasion\'s hero has none')
  await c.close()
  c = await context({ reducedMotion: 'reduce' })
  p = await c.newPage()
  await p.goto(`${H}/lake-day-out`, { waitUntil: 'networkidle' })
  await p.locator('header .postcard').click({ position: at })
  check(!await p.locator('header .water').isVisible().catch(() => false), 'none with less motion')
  await c.close()

  console.log('== booked: each occasion\'s own, once')
  const org = (await db.query('SELECT id FROM organization WHERE slug = \'senchi\'')).rows[0]?.id
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Signature check boat', 'per_person', 30000, 'instant', 'published', true, true, current_date) RETURNING id`, [org, STOP])).rows[0].id
  await db.query('INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, \'{0,1,2,3,4,5,6}\', \'{10:00}\', 20, current_date)', [org, productId])
  const admin = person(H)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  r = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: inDays(40), guests: 2, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Signature check', phone: '024 000 0076' }, acceptTerms: true }, '10.95.0.1')
  if (!r.json?.code) throw new Error(`booking returned ${r.status} ${r.text.slice(0, 160)}`)
  code = r.json.code
  await db.query('UPDATE booking SET status = \'confirmed\', hold_expires_at = NULL WHERE code = $1', [code])
  const hub = `${H}/booking/${code}?token=${encodeURIComponent(r.json.token)}`
  const drawn = page => page.locator('.booked-moment .sig').count()
  const open = async (ctx, still = false) => {
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(hub, { waitUntil: 'domcontentloaded' })
    await page.locator('.booked-moment').waitFor({ state: 'attached', timeout: still ? 2500 : 8000 }).catch(() => {})
    return { page, errors }
  }
  for (const [slug, pieces] of Object.entries(PIECES)) {
    await db.query('UPDATE booking SET theme_slug = $2, theme_id = (SELECT id FROM theme WHERE slug = $2) WHERE code = $1', [code, slug])
    const ctx = await context()
    const { page, errors } = await open(ctx, slug === 'funeral-weekend')
    if (slug === 'funeral-weekend') {
      check(await page.locator('.booked-moment').count() === 0 && await page.locator('.pass h1').isVisible(), 'funeral-weekend: nothing plays at all, and the pass is there')
      await ctx.close()
      continue
    }
    const n = await drawn(page)
    const decor = await page.locator('.booked-moment').evaluate(el => el.getAttribute('aria-hidden') === 'true' && getComputedStyle(el).pointerEvents === 'none').catch(() => false)
    // Held at a tenth, the middle and the end: every piece moves, is seen half-way, and ends unseen
    const at = async ms => page.locator('.booked-moment').evaluate((el, t) => {
      for (const a of el.getAnimations({ subtree: true })) { a.pause(); a.currentTime = t }
      return [...el.querySelectorAll('.sig')].map(x => ({ moved: getComputedStyle(x).transform, seen: Number(getComputedStyle(x).opacity) }))
    }, ms).catch(() => [])
    const [start, mid] = [await at(150), await at(1100)]
    if (process.env.SHOTS && pieces) await page.locator('.pass').screenshot({ path: `${process.env.SHOTS}/booked-${slug}.png` })
    const end = await at(5000)
    const plays = mid.length === pieces && mid.every((m, i) => m.moved !== 'none' && m.moved !== start[i].moved && m.seen > 0.5 && end[i].seen === 0)
    await page.waitForTimeout(3000)
    const left = await page.locator('.booked-moment').count()
    await page.reload({ waitUntil: 'networkidle' })
    const again = await page.locator('.booked-moment').count()
    check(n === pieces && plays && decor && left === 0 && again === 0 && !errors.length, `${slug}: ${n} of ${pieces} pieces, each moving, for the eye only, gone in 3 seconds, not again on a reload${errors.length ? ` (${errors[0]})` : ''}`)
    await ctx.close()
  }
  await db.query('UPDATE booking SET theme_slug = \'graduation\', theme_id = (SELECT id FROM theme WHERE slug = \'graduation\') WHERE code = $1', [code])
  for (const [who, o, cookie] of [['the phone\'s', { reducedMotion: 'reduce' }, null], ['the guest\'s own', {}, JSON.stringify({ less: true })]]) {
    const ctx = await context(o)
    if (cookie) {
      // Flipped in Data and motion, as a guest does it
      const page = await ctx.newPage()
      await page.goto(`${H}/`, { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: 'Data and motion' }).click()
      await page.getByRole('switch', { name: /Less motion/ }).click()
      await page.close()
    }
    const { page } = await open(ctx, true)
    const seen = await page.locator('.booked-moment .sig').first().isVisible().catch(() => false)
    const shown = await page.locator('.pass h1').isVisible().catch(() => false)
    check(!seen && shown, `${who} less motion: nothing plays, and the pass is there`)
    await page.goto(`${H}/lake-day-out`, { waitUntil: 'networkidle' })
    const hero = page.locator('header .postcard')
    const tapped = await hero.click({ position: at, timeout: 5000 }).then(() => true, () => false)
    check(tapped && !await page.locator('header .water').isVisible().catch(() => false), `${who} less motion: the lake's page is there, and a tap opens no ring`)
    await ctx.close()
  }
}
catch (e) {
  console.error(e)
  failures.push(String(e?.message ?? e))
}
finally {
  await browser?.close()
  if (code) await db.query('DELETE FROM booking WHERE code = $1', [code])
  if (productId) {
    await db.query('DELETE FROM hold WHERE slot_id IN (SELECT id FROM slot WHERE product_id = $1)', [productId])
    for (const table of ['slot', 'schedule_rule']) await db.query(`DELETE FROM ${table} WHERE product_id = $1`, [productId])
    await db.query('DELETE FROM product WHERE id = $1', [productId])
  }
  await db.end()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll signature checks passed')
process.exit(failures.length ? 1 : 0)
