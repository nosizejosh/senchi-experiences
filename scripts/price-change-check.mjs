#!/usr/bin/env node
/**
 * Changing a product's price (#710, D326), against a running server:
 *
 * - a new rate, markup or unit needs two-step sign-in, the version read and a
 *   reason, and changes nothing without; a member can't at all;
 * - words, photos and the rest save as before, asking for none of them, and
 *   never move what guests pay, even after Paystack's fee changed;
 * - a draft's first price asks for nothing;
 * - two people saving at once: one wins, the other is told;
 * - the price history and the audit log say what it was, what it is, who and why;
 * - guests are quoted the new price; a booking already made keeps its own;
 * - the page asks for the reason only when the price changes.
 *
 * Usage: node scripts/price-change-check.mjs http://localhost:3000
 * Needs the smoke test's environment, the catalogue seeds and Chrome
 * (CHROME_PATH). Removes what it made. Refuses NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, inDays, person, savePrice } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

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
await readTheLog(db)
const q = (text, values) => db.query(text, values).then(r => r.rows)
const one = (text, values) => q(text, values).then(r => r[0])
const adminEmail = adminEmails.split(',')[0].trim()
const RUN = randomUUID().slice(0, 6)
const PASSWORD = `Pr-${RUN}-Passw0rd!`
const memberEmail = `price-member-${RUN}@example.com`
const THEME = 'lake-day-out'
const admin = person(H)
const member = person(H)
const guest = person(H)
const products = []
const codes = []
let was = null
let browser = null
let ip = 0
const from = () => `10.97.0.${++ip}`

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword }, from())
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const me = await one(`SELECT id, two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])
  was = me.two_factor_enabled
  const twoStep = on => q(`UPDATE "user" SET two_factor_enabled = $2 WHERE id = $1`, [me.id, on])
  const host = await one(`SELECT id FROM organization WHERE slug = 'senchi'`)
  await admin('POST', '/api/auth/admin/create-user', { email: memberEmail, password: PASSWORD, name: 'Price member', role: 'user' }, from())
  await q(`UPDATE "user" SET email_verified = true WHERE email = $1`, [memberEmail])
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), $1, id, 'member', now() FROM "user" WHERE email = $2`, [host.id, memberEmail])
  await member('POST', '/api/auth/sign-in/email', { email: memberEmail, password: PASSWORD }, from())
  // Turned on once signed in: there is no app behind it to answer with
  await q(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [memberEmail])

  console.log('== a draft\'s first price asks for nothing')
  await twoStep(false)
  const slug = `test-price-${RUN}`
  r = await admin('POST', '/api/host/senchi/products', { partnershipId: null, name: `Price check walk ${RUN}`, slug, kind: 'experience', priceBasis: 'per_person', bookingMode: 'instant' })
  const id = r.json?.id
  products.push(id)
  const at = `/api/host/senchi/products/${id}`
  const now = () => one(`SELECT net_rate_pesewas AS net, markup_percent AS markup, guest_price_pesewas AS guest, price_basis AS basis, description, status, updated_at FROM product WHERE id = $1`, [id])
  await admin('POST', `${at}/rules`, { daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: ['10:00'], capacityPerSlot: 20, validFrom: inDays(0), validTo: null })
  r = await admin('PATCH', at, { netRatePesewas: 10_000, markupPercent: 15, rateIsEstimate: false, rateInWriting: true, termsOnFile: true, tested: true, maxGuests: 20, status: 'published' })
  let p = await now()
  check(r.status === 200 && p.guest === 11_800 && p.status === 'published', `priced at GH₵118 and published, with no reason asked (${r.status} ${p.guest})`)
  check((await admin('GET', at)).json.priceHistory.length === 0, 'and nothing in its price history yet')

  console.log('== a new price: two-step sign-in, the version read, a reason')
  const seen = async () => (await admin('GET', at)).json.product.updatedAt
  const tries = [
    [{ netRatePesewas: 12_000, seenAt: await seen(), reason: 'Their rate went up' }, 403, 'without two-step sign-in'],
    [{ netRatePesewas: 12_000, reason: 'Their rate went up' }, 400, 'without the version read'],
    [{ netRatePesewas: 12_000, seenAt: await seen() }, 400, 'without a reason'],
    [{ markupPercent: 20, seenAt: await seen(), reason: 'ab' }, 400, 'with a reason too short to say anything'],
    [{ priceBasis: 'group', seenAt: await seen() }, 400, 'charging for something else, without a reason'],
    [{ netRatePesewas: 12_000, seenAt: '2026-01-01T00:00:00.000Z', reason: 'Their rate went up' }, 409, 'from an old page']
  ]
  for (const [i, [body, want, label]] of tries.entries()) {
    if (i === 1) await twoStep(true)
    r = await admin('PATCH', at, body)
    p = await now()
    check(r.status === want && p.net === 10_000 && p.markup === 15 && p.basis === 'per_person' && p.guest === 11_800, `${label} → ${want}, and nothing changes (${r.status} ${r.json?.statusMessage})`)
  }
  r = await member('PATCH', at, { netRatePesewas: 12_000, seenAt: await seen(), reason: 'Their rate went up' })
  check(r.status === 403, `a member can't, with all three (${r.status})`)

  console.log('== everything else saves as before')
  await twoStep(false)
  r = await admin('PATCH', at, { description: 'Along the ridge at dawn.', netRatePesewas: 10_000, markupPercent: 15, weekendNights: [5, 6], peakDates: [] })
  check(r.status === 200 && (await now()).description === 'Along the ridge at dawn.', `words save with no two-step sign-in or reason (${r.status})`)
  await q(`UPDATE product SET guest_price_pesewas = 11700 WHERE id = $1`, [id])
  r = await admin('PATCH', at, { description: 'Along the ridge at sunrise.' })
  check(r.status === 200 && (await now()).guest === 11_700, `and never move what guests pay, though it would now work out differently (${(await now()).guest})`)
  r = await admin('PATCH', at, { status: 'unpublished' })
  check(r.status === 200, `taking it off sale asks for nothing (${r.status})`)
  r = await admin('PATCH', at, { status: 'published' })
  check(r.status === 403 && (await now()).status === 'unpublished', `going back on sale at another price is a price change (${r.status})`)
  await twoStep(true)
  r = await savePrice(admin, at, { status: 'published' }, 'Back at today\'s price')
  check(r.status === 200 && (await now()).guest === 11_800, `with a reason it goes on sale at GH₵118 (${r.status} ${(await now()).guest})`)

  console.log('== applied forward: a booking keeps its price')
  for (let i = 0; i < 90 && !(await one(`SELECT 1 FROM slot WHERE product_id = $1 LIMIT 1`, [id])); i++) await new Promise(done => setTimeout(done, 1000))
  const date = inDays(30)
  const plan = { theme: THEME, date, guests: 2, stops: [slug] }
  r = await admin('POST', '/api/bookings', { ...plan, idempotencyKey: randomUUID(), contact: { name: 'Price check guest', email: `price-guest-${RUN}@example.com` }, acceptTerms: true }, from())
  const code = r.json?.code
  if (code) codes.push(code)
  const line = () => one(`SELECT l.unit_price_pesewas AS price, l.unit_net_pesewas AS net, b.total_pesewas AS total FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [code])
  const booked = await line()
  check(r.status === 201 && booked?.price === 11_800, `booked at GH₵118 (${r.status} ${booked?.price} ${r.json?.statusMessage ?? ''})`)
  const both = await seen()
  const race = await Promise.all([13_000, 14_000].map(n => admin('PATCH', at, { netRatePesewas: n, seenAt: both, reason: `To ${n / 100}` })))
  check(race.map(x => x.status).sort().join() === '200,409', `two people at once: one saved, one told (${race.map(x => x.status).join(' ')})`)
  r = await savePrice(admin, at, { netRatePesewas: 12_000 }, 'Their rate went up')
  p = await now()
  check(r.status === 200 && p.net === 12_000 && p.guest === 14_100, `GH₵120 net is GH₵141 (${r.status} ${p.guest})`)
  const quoted = await guest('POST', '/api/plan/quote', plan, from())
  check(quoted.json?.lines?.[0]?.unitPricePesewas === 14_100, `guests are quoted it at once (${quoted.json?.lines?.[0]?.unitPricePesewas})`)
  check(JSON.stringify(await line()) === JSON.stringify(booked), 'the booking already made keeps its price, its total and what is owed')

  console.log('== kept: what it was, who and why')
  const history = (await admin('GET', at)).json.priceHistory
  check(history.length === 3 && history[0].reason === 'Their rate went up' && history[0].by && history[0].changes.some(c => c.field === 'netRatePesewas' && c.after === 'GH₵120') && history[0].changes.some(c => c.field === 'guestPricePesewas' && c.after === 'GH₵141'), `three changes, the newest first (${history.length}, ${JSON.stringify(history[0]?.changes)})`)
  const audit = JSON.parse((await one(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'product.update' ORDER BY created_at DESC LIMIT 1`, [id])).details)
  check(audit.reason === 'Their rate went up' && audit.change.some(c => c.field === 'netRatePesewas' && c.after === 12000), `the event log too (${JSON.stringify(audit.change)})`)

  console.log('== the page')
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), $1, $2, 'owner', now() WHERE NOT EXISTS (SELECT 1 FROM member WHERE organization_id = $1 AND user_id = $2)`, [host.id, me.id])
  r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), theme: 'team-day-out', date: inDays(45), guests: 20, contact: { name: 'Quote box guest', email: `quote-box-${RUN}@example.com` }, acceptTerms: true }, from())
  const toQuote = r.json?.code
  if (toQuote) codes.push(toQuote)
  check(r.status === 201, `a team day-out to quote (${r.status} ${r.json?.statusMessage ?? ''})`)
  const typeInto = async (page, box, text) => {
    await box.click()
    await page.keyboard.press('Control+A')
    await page.keyboard.type(text)
    await box.blur()
    // What the box does as it is left is drawn by the next frame
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  for (const [size, viewport] of [['laptop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    // Signed in by a new session: the admin's own two-step sign-in is only marked on, with no app behind it
    await twoStep(false)
    const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' })
    const page = await ctx.newPage()
    await page.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { 'origin': H, 'x-forwarded-for': from() } })
    await twoStep(true)
    await page.goto(`${H}/admin/senchi/catalogue/products/${id}`, { waitUntil: 'networkidle' })
    const why = page.locator('#price-reason')
    check(await why.count() === 0, `${size}: no reason is asked until the price changes`)
    const before = (await now()).net
    const rate = page.getByLabel('Partner\'s net rate')
    // Typed as a person does: the box rounded what was typed to its step, a whole cedi here (#1069)
    await typeInto(page, rate, String(before / 100 + 10.25))
    check(Number((await rate.inputValue()).replace(/,/g, '')) === before / 100 + 10.25, `${size}: the rate stays as typed (${await rate.inputValue()})`)
    await why.waitFor({ timeout: 5000 })
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByText('Say why the price changes').first().waitFor({ timeout: 5000 })
    check((await now()).net === before, `${size}: Save without a reason says so and saves nothing`)
    await why.fill('Asked for on the page')
    if (process.env.SHOTS) {
      await why.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${process.env.SHOTS}/price-reason-${size}.png` })
    }
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByText(/Price history \(/).waitFor({ timeout: 10_000 })
    await why.waitFor({ state: 'detached', timeout: 10_000 })
    check((await now()).net === before + 1025, `${size}: with one it saves (${(await now()).net})`)
    await page.getByText(/Price history \(/).click()
    check(await page.getByText('“Asked for on the page”').count() > 0, `${size}: and its price history shows it`)
    await page.goto(`${H}/admin/senchi/bookings/${toQuote}`, { waitUntil: 'networkidle' })
    const box = page.locator('input[id^="price-"]').first()
    await typeInto(page, box, '1235.5')
    check(await box.inputValue() === '1,235.5', `${size}: a quote's price stays as typed, not the nearest 10 (${await box.inputValue()})`)
    for (const i of [1, 2]) await typeInto(page, page.locator('input[id^="price-"]').nth(i), '100')
    check(await page.getByText('GH₵1,435.50').count() > 0, `${size}: and the quote's total counts it to the pesewa`)
    if (process.env.SHOTS) {
      await box.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${process.env.SHOTS}/quote-as-typed-${size}.png` })
    }
    await ctx.close()
  }
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await browser?.close()
  const clean = (sql, v) => q(sql, v).catch(e => console.error(`clean-up: ${e.message}`))
  if (was !== null) await clean(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmail, was])
  await clean(`DELETE FROM booking WHERE code = ANY($1)`, [codes])
  for (const id of products.filter(Boolean)) {
    await clean(`DELETE FROM slot WHERE product_id = $1`, [id])
    await clean(`DELETE FROM setting_change WHERE key = $1`, [`product.price@${id}`])
    await clean(`DELETE FROM product WHERE id = $1`, [id])
  }
  for (const table of ['member', 'session', 'account']) await clean(`DELETE FROM ${table} WHERE user_id IN (SELECT id FROM "user" WHERE email = $1)`, [memberEmail])
  await clean(`DELETE FROM "user" WHERE email = $1`, [memberEmail])
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} price change checks failed`)
  process.exit(1)
}
console.log('\nAll price change checks passed')
