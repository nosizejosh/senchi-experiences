#!/usr/bin/env node
/**
 * Offer codes and where guests came from (#275, D100), against a running
 * server, its database and a stand-in Paystack (scripts/lib).
 *
 * - the quote takes a code's amount off the total and the deposit follows;
 *   an occasion it doesn't list, an unknown code, a used-up code and a day
 *   below the code's minimum spend (#445) say why and price without it;
 * - booking with the code stores it and its discount, and the checkout asks
 *   for the discounted deposit; the code's last use goes to one booking only,
 *   even when two arrive at once; an expired hold gives its use back;
 * - the link tags the phone kept are stored cleaned, personal data dropped.
 *
 * Usage: node scripts/promo-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const admin = person(H)
const suffix = randomUUID().slice(0, 6)
const STOP = `test-promo-boat-${suffix}`
const CODE = `TEST${suffix.toUpperCase().replace(/[^A-Z0-9]/g, '')}`
const codes = new Set()
// The guest below, however the number is written: by its whole number, since a random offer code can hold "024" (#1054)
const GUEST_DETAILS = /24\s*000\s*0007|Promo check guest/
let productId = null
const eventKeys = []
let ip = 0
const date = inDays(30)

const quote = (body) => admin('POST', '/api/plan/quote', { theme: 'lake-day-out', date, guests: 2, stops: [STOP], ...body }, `10.70.1.${++ip}`)
async function book(extra = {}, key = randomUUID()) {
  const r = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date, guests: 2, stops: [STOP], idempotencyKey: key, contact: { name: 'Promo check guest', phone: '024 000 0007' }, acceptTerms: true, ...extra }, `10.70.2.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r
}

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Promo check boat', 'per_person', 40000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, STOP])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 30, current_date)`, [host, productId])
  // A code of our own with two uses, so the launch code's real count is never touched
  await db.query(`INSERT INTO promo_code (id, code, label, amounts, max_uses) VALUES (gen_random_uuid(), $1, 'Promo check', $2, 2)`, [CODE, JSON.stringify({ 'lake-day-out': 15000 })])
  const r0 = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r0.status !== 200) throw new Error(`admin sign-in returned ${r0.status}`)

  console.log('== the quote takes the code off the total, and the deposit follows')
  let r = await quote({})
  const full = r.json
  check(r.status === 200 && full.totalPesewas === 80000 && full.discountPesewas === 0 && full.promo === null, `without a code: 2 × 400.00 = 800.00 (got ${full?.totalPesewas})`)
  r = await quote({ code: ` ${CODE.toLowerCase()} ` })
  check(r.json?.totalPesewas === 65000 && r.json?.discountPesewas === 15000 && r.json?.pricedTotalPesewas === 80000, `with the code typed in lower case: 800.00 − 150.00 = 650.00 (got ${r.json?.totalPesewas})`)
  // A day trip is paid in full (Day trip policy), so the deposit is the whole discounted total
  check(full.depositPesewas === 80000 && r.json?.depositPesewas === 65000 && r.json?.balancePesewas === 0, `paid in full: 650.00 now, nothing later (${full.depositPesewas} → ${r.json?.depositPesewas})`)
  check(r.json?.promo?.applied === true && r.json?.promo?.left === 2 && r.json?.promo?.code === CODE, `promo says applied, 2 left (${JSON.stringify(r.json?.promo)})`)
  r = await admin('POST', '/api/plan/quote', { theme: 'team-day-out', date, guests: 12, code: CODE }, `10.70.1.${++ip}`)
  check(r.json?.discountPesewas === 0 && r.json?.promo?.reason === 'not_this_occasion' && /another kind of trip/.test(r.json?.promo?.message), `another occasion: not applied, says why (${r.json?.promo?.reason})`)
  r = await quote({ code: 'NOSUCHCODE' })
  check(r.json?.totalPesewas === 80000 && r.json?.promo?.reason === 'unknown', `an unknown code: priced without it (${r.json?.promo?.reason})`)
  // A minimum spend (#445, D126): compared with the day's total before the code, for its occasion only
  await db.query(`UPDATE promo_code SET min_spend = $2 WHERE code = $1`, [CODE, JSON.stringify({ 'lake-day-out': 90000 })])
  r = await quote({ code: CODE })
  check(r.json?.totalPesewas === 80000 && r.json?.discountPesewas === 0 && r.json?.promo?.applied === false && r.json?.promo?.reason === 'below_minimum' && /GH₵900 or more/.test(r.json?.promo?.message ?? ''), `below its minimum of 900.00: 800.00 with nothing off, says the minimum (got ${r.json?.totalPesewas}, ${JSON.stringify(r.json?.promo)})`)
  await db.query(`UPDATE promo_code SET min_spend = $2 WHERE code = $1`, [CODE, JSON.stringify({ 'lake-day-out': 80000 })])
  r = await quote({ code: CODE })
  check(r.json?.totalPesewas === 65000 && r.json?.promo?.applied === true, `at its minimum of 800.00 the code applies (got ${r.json?.totalPesewas})`)
  await db.query(`UPDATE promo_code SET min_spend = $2 WHERE code = $1`, [CODE, JSON.stringify({ 'romantic-weekend': 900000 })])
  r = await quote({ code: CODE })
  check(r.json?.totalPesewas === 65000 && r.json?.promo?.applied === true, `another occasion's minimum doesn't touch this one (got ${r.json?.totalPesewas})`)
  await db.query(`UPDATE promo_code SET min_spend = $2 WHERE code = $1`, [CODE, JSON.stringify({ 'lake-day-out': 90000 })])
  r = await book({ code: CODE })
  check(r.status === 201 && r.json?.discountPesewas === 0 && r.json?.promoCode === null && r.json?.promo?.applied === false && /GH₵900 or more/.test(r.json?.promo?.message ?? ''), `booking below the minimum goes ahead at full price and says why (${r.status} ${r.json?.totalPesewas})`)
  // That booking doesn't carry the code, so both uses are still free; it is cancelled with the rest at the end
  await db.query(`UPDATE booking SET status = 'expired' WHERE code = $1`, [r.json?.code])
  // A day the host prices keeps its own message, even above a minimum it doesn't reach: spending more wouldn't help (D126)
  await db.query(`UPDATE promo_code SET min_spend = $2 WHERE code = $1`, [CODE, JSON.stringify({ 'lake-day-out': 900000 })])
  r = await quote({ guests: 11, code: CODE })
  check(r.json?.discountPesewas === 0 && /host prices this day/.test(r.json?.promo?.message ?? ''), `a group of 11 below the minimum: the host-prices message, not the minimum (${JSON.stringify(r.json?.promo)})`)
  await db.query(`UPDATE promo_code SET min_spend = '{}' WHERE code = $1`, [CODE])
  // A group of 11 books as a request the host prices (QUOTE_ABOVE_GUESTS), so the quote takes nothing off either (#408)
  r = await quote({ guests: 11, code: CODE })
  check(r.json?.totalPesewas === 440000 && r.json?.discountPesewas === 0 && r.json?.promo?.applied === false && /host prices this day/.test(r.json?.promo?.message ?? ''), `a group of 11: 11 × 400.00 = 4,400.00 with nothing off, and says why (got ${r.json?.totalPesewas}, ${JSON.stringify(r.json?.promo)})`)

  console.log('== booking with the code stores it; the checkout asks for the discounted deposit; link tags are kept clean')
  r = await book({ code: CODE, expectedTotalPesewas: 65000, attribution: { source: 'Instagram', medium: 'paid social', campaign: 'launch-2026-12', extra: 'x' } })
  const b1 = r.json
  check(r.status === 201 && b1.totalPesewas === 65000 && b1.discountPesewas === 15000 && b1.promoCode === CODE && b1.priceChanged === false, `booked at 650.00 with ${b1?.promoCode} (got ${r.status} ${b1?.totalPesewas})`)
  check(b1?.promo?.applied === true && b1.source === 'instagram' && b1.medium === 'paid-social' && b1.campaign === 'launch-2026-12', `tags kept clean: ${b1?.source}/${b1?.medium}/${b1?.campaign}`)
  const c = await admin('POST', `/api/bookings/${b1.code}/pay`, { token: b1.token }, `10.70.3.${++ip}`)
  check(c.status === 200 && c.json?.amountPesewas === 65000 && b1.depositPesewas === 65000, `checkout for the discounted total, 650.00 (got ${c.json?.amountPesewas})`)
  const audit = (await db.query(`SELECT details FROM audit_log WHERE action = 'booking.submitted' AND target_id = $1`, [b1.code])).rows[0]?.details ?? ''
  check(audit.includes('"discountPesewas":15000') && (await db.query('SELECT 1 FROM booking WHERE code = $1 AND promo_code = $2', [b1.code, CODE])).rowCount === 1 && !GUEST_DETAILS.test(audit), `the log says the discount and the booking its code, no contact (${audit.slice(0, 160)})`)
  r = await book({ code: CODE, attribution: { source: 'ama@example.com', campaign: '024 000 0000' } })
  const b2 = r.json
  check(r.status === 201 && b2.discountPesewas === 15000 && b2.source === null && b2.campaign === null, `personal data in tags is dropped, the booking goes ahead (${b2?.source}, ${b2?.campaign})`)
  // Its checkout opens while it is held; it is paid only later, after its hold ran out (below)
  const pay2 = await admin('POST', `/api/bookings/${b2.code}/pay`, { token: b2.token }, `10.70.3.${++ip}`)
  const stored = (await db.query(`SELECT source, campaign FROM booking WHERE code = $1`, [b2.code])).rows[0]
  check(stored.source === null && stored.campaign === null, 'nothing personal stored')

  console.log('== used up: the quote says so, a booking goes ahead without it')
  r = await quote({ code: CODE })
  check(r.json?.promo?.reason === 'used_up' && r.json?.totalPesewas === 80000, `both uses taken: priced without it (${r.json?.promo?.reason})`)
  r = await book({ code: CODE })
  check(r.status === 201 && r.json?.discountPesewas === 0 && r.json?.promoCode === null && r.json?.promo?.applied === false && /used up/.test(r.json?.promo?.message), `booked at full price, told why (${r.json?.totalPesewas}, ${r.json?.promo?.message})`)

  console.log('== the last use goes to one booking, even when two arrive at once')
  await db.query(`UPDATE promo_code SET max_uses = 3 WHERE code = $1`, [CODE])
  const both = await Promise.all([book({ code: CODE }), book({ code: CODE })])
  const withCode = both.filter(x => x.json?.discountPesewas === 15000).length
  const others = both.filter(x => x.json?.discountPesewas !== 15000)
  check(withCode === 1 && others.every(x => x.status === 409 ? /just been used up/.test(x.text) : x.json?.promo?.applied === false), `one of two at once got the last use (${both.map(x => `${x.status}:${x.json?.discountPesewas ?? x.json?.data?.promo}`).join(', ')})`)
  const n = (await db.query(`SELECT count(*)::int AS n FROM booking WHERE promo_code = $1`, [CODE])).rows[0].n
  check(n === 3, `three bookings carry the code (${n})`)

  console.log('== a hold that ran out gives its use back, before the sweep reaches it; a retry is the same booking')
  await db.query(`UPDATE booking SET hold_expires_at = now() - interval '1 minute' WHERE code = $1`, [b2.code])
  r = await quote({ code: CODE })
  check(r.json?.promo?.applied === true && r.json?.promo?.left === 1, `one use back while it still reads awaiting_payment (${JSON.stringify(r.json?.promo)})`)
  await db.query(`UPDATE booking SET status = 'expired' WHERE code = $1`, [b2.code])
  const key = randomUUID()
  const first = await book({ code: CODE }, key)
  const again = await book({ code: CODE }, key)
  check(first.status === 201 && again.status === 200 && again.json?.code === first.json?.code && again.json?.discountPesewas === 15000, `the retry is the same booking with its discount (${first.status}, ${again.status})`)
  // `first` took the use b2 gave back: the code is full again (3 of 3)

  console.log('== a late payment on an expired booking whose use went to someone else is refunded, not revived')
  if (pay2.status === 200) {
    const id = paystack.state.nextId++
    paystack.state.charges.set(pay2.json.reference, { amount: pay2.json.amountPesewas, status: 'success', id })
    await notify(H, sk, 'charge.success', { id, reference: pay2.json.reference, amount: pay2.json.amountPesewas, currency: 'GHS', status: 'success' })
    eventKeys.push(`charge.success:${id}`)
    await handled(db, `charge.success:${id}`, 80)
  }
  const late = (await db.query(`SELECT b.status, (SELECT count(*)::int FROM payment_refund r WHERE r.booking_id = b.id) AS refunds FROM booking b WHERE code = $1`, [b2.code])).rows[0]
  const uses = (await db.query(`SELECT count(*)::int AS n FROM booking WHERE promo_code = $1 AND status NOT IN ('expired', 'cancelled', 'refunded')`, [CODE])).rows[0].n
  check(pay2.status === 200 && late.status === 'expired' && late.refunds === 1 && uses === 3, `stays expired and is refunded; still 3 live uses of 3 (${pay2.status}, ${late.status}, ${late.refunds} refund, ${uses} uses)`)

  console.log('== a code never takes the whole total: a guest always pays at least a cedi')
  await db.query(`UPDATE promo_code SET max_uses = 50, amounts = $2 WHERE code = $1`, [CODE, JSON.stringify({ 'lake-day-out': 500000 })])
  r = await quote({ code: CODE })
  check(r.json?.discountPesewas === 79900 && r.json?.totalPesewas === 100 && r.json?.depositPesewas === 100, `5000.00 off 800.00 leaves 1.00 to pay (${r.json?.discountPesewas}, ${r.json?.totalPesewas})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  await db.query(`DELETE FROM promo_code WHERE code = $1`, [CODE])
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (productId) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} promo check(s) failed`)
  process.exit(1)
}
console.log('\nAll promo checks passed')
