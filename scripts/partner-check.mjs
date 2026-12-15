#!/usr/bin/env node
/**
 * On-request stops and partner answers end to end (#38, D80), against a
 * running server, its database and a stand-in Paystack (scripts/lib).
 *
 * - an on-request stop is asked and still held; paying moves the booking to
 *   awaiting_partner with the partner's deadline from D8; a yes confirms it;
 * - a no cancels the booking, gives its places back and refunds every
 *   payment in full; refund.processed makes it refunded;
 * - no answer by the deadline does the same on its own (the minute job);
 * - a yes before payment confirms the booking as soon as it's paid; a day
 *   paid in full with a yes goes on to paid;
 * - past the partner's daily instant allotment an instant stop is asked;
 * - a stop can be answered once; a sys-admin without two-step sign-in
 *   can't decline (it refunds) until two-step sign-in is on.
 *
 * Usage: node scripts/partner-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person, sleep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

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
const admin = person(H)
const suffix = randomUUID().slice(0, 6)
const ASK = `test-partner-ask-${suffix}`
const QUOTA = `test-partner-quota-${suffix}`
const codes = new Set()
const eventKeys = []
const productIds = []
let twoFactorUser = null
let ip = 0

async function book(stops, { guests = 2, date = inDays(30), theme = 'anniversary-or-birthday' } = {}) {
  const r = await admin('POST', '/api/bookings', { theme, date, guests, stops, idempotencyKey: randomUUID(), contact: { name: 'Partner check guest', phone: '024 000 0002' }, acceptTerms: true }, `10.50.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r
}

/** Checkout through the guest route, then Paystack says it's paid and sends the notice */
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.51.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  return handled(db, `charge.success:${id}`)
}
const view = async b => (await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)).json
const answer = (b, product, verdict) => admin('POST', `/api/host/senchi/bookings/${b.code}/lines/${product}/answer`, { answer: verdict })

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  for (const [slug, mode, allotment, capacity] of [[ASK, 'on_request', 0, 8], [QUOTA, 'instant', 3, 10]]) {
    const id = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, daily_instant_allotment, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $1, $2, 'experience', $3, 'per_person', 20000, $4, $5, 'published', true, true, current_date) RETURNING id`,
    [host, slug, `Partner check ${mode}`, mode, allotment])).rows[0].id
    productIds.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
      VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', $3, current_date)`, [host, id, capacity])
  }
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const adminId = (await db.query(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).rows[0].id

  console.log('== an on-request stop is asked, held, and confirmed by a yes')
  r = await book([ASK])
  const b1 = r.json
  check(r.status === 201 && b1.status === 'awaiting_payment' && b1.lines[0].status === 'requested' && b1.lines[0].asked === true && b1.lines[0].partnerDueAt === null, `asked, no deadline before payment (got ${r.status} ${b1?.lines?.[0]?.status})`)
  check(b1.hostSlug === 'senchi', `the view names the host's address for staff tools (${b1.hostSlug})`)
  const held = (await db.query(`SELECT count(*)::int AS n FROM hold h JOIN booking b ON b.id = h.booking_id WHERE b.code = $1 AND h.status = 'active'`, [b1.code])).rows[0].n
  check(held === 1, `its place is held while the partner is asked (${held} hold)`)
  const before = Date.now()
  let ev = await payNow(b1)
  let v = await view(b1)
  const due = Date.parse(v.lines[0].partnerDueAt)
  check(v.status === 'awaiting_partner' && /awaiting_partner/.test(ev?.note ?? ''), `paid: awaiting_partner (${ev?.note})`)
  // D8: 4 hours when they end by 20:00 Accra (UTC), else 10:00 the next morning; before the working day starts, 10:00 that morning (#364)
  const after = Date.now()
  const HOUR = 3_600_000
  const dayOf = t => Math.floor(t / (24 * HOUR)) * 24 * HOUR
  const window = (t) => {
    const hour = (t - dayOf(t)) / HOUR
    if (hour < 7) return [dayOf(t) + 10 * HOUR, dayOf(t) + 10 * HOUR]
    if (t + 4 * HOUR <= dayOf(t) + 20 * HOUR) return [t + 4 * HOUR, t + 4 * HOUR]
    return [dayOf(t) + 34 * HOUR, dayOf(t) + 34 * HOUR]
  }
  const ok = [before, after].some(t => { const [lo, hi] = window(t); return due >= lo - 1000 && due <= hi + (after - before) + 1000 })
  check(Number.isFinite(due) && ok, `the partner has until ${v.lines[0].partnerDueAt} (D8 window, paid between ${new Date(before).toISOString()} and ${new Date(after).toISOString()})`)
  r = await answer(b1, ASK, 'accept')
  v = await view(b1)
  check(r.status === 200 && /confirmed/.test(r.json?.result) && v.status === 'confirmed' && v.lines[0].status === 'accepted', `a yes confirms it (${r.status} ${r.json?.result})`)
  r = await answer(b1, ASK, 'accept')
  check(r.status === 409 && /already answered/.test(r.text), `a stop is answered once (got ${r.status})`)

  console.log('== a no cancels, frees the places and refunds in full')
  const b2 = (await book([ASK], { guests: 3 })).json
  await payNow(b2)
  const bookedBefore = (await db.query(`SELECT booked FROM slot WHERE product_id = $1 AND on_date = $2`, [productIds[0], inDays(30)])).rows[0].booked
  r = await answer(b2, ASK, 'decline')
  check(r.status === 403 && /Two-step/.test(r.text), `a sys-admin without two-step sign-in can't decline: it refunds (got ${r.status})`)
  // As if two-step sign-in were on (the check reads the flag; this session is already signed in)
  twoFactorUser = adminId
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  const refundsBefore = paystack.state.refunds.length
  r = await answer(b2, ASK, 'decline')
  v = await view(b2)
  check(r.status === 200 && v.status === 'cancelled' && v.cancelReason === 'partner_declined' && v.lines[0].status === 'declined' && v.lines[0].declineReason === 'partner', `with two-step sign-in: cancelled, partner_declined (${r.json?.result})`)
  const bookedAfter = (await db.query(`SELECT booked FROM slot WHERE product_id = $1 AND on_date = $2`, [productIds[0], inDays(30)])).rows[0].booked
  check(bookedAfter === bookedBefore - 3, `its 3 places went back (${bookedBefore} → ${bookedAfter})`)
  const rf = (await db.query(`SELECT r.reason, r.status, r.amount_pesewas, r.paystack_refund_id FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1`, [b2.code])).rows
  check(rf.length === 1 && rf[0].reason === 'partner_declined' && rf[0].amount_pesewas === b2.depositPesewas && paystack.state.refunds.length === refundsBefore + 1, `the deposit is refunded in full (${rf.map(x => `${x.reason} ${x.amount_pesewas}`).join(', ')})`)
  const rp = await notify(H, sk, 'refund.processed', { id: Number(rf[0]?.paystack_refund_id), transaction_reference: `${b2.code}-1`, amount: b2.depositPesewas, currency: 'GHS', status: 'processed' })
  eventKeys.push(`refund.processed:${rf[0]?.paystack_refund_id}`)
  ev = await handled(db, `refund.processed:${rf[0]?.paystack_refund_id}`)
  check(rp.status === 200 && (await view(b2)).status === 'refunded', `refund.processed: refunded (${ev?.note})`)

  console.log('== no answer in time does the same on its own (up to 75 s)')
  const b3 = (await book([ASK])).json
  await payNow(b3)
  await db.query(`UPDATE booking_line SET partner_due_at = now() - interval '1 minute' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b3.code])
  for (let i = 0; i < 25 && (await view(b3)).status !== 'cancelled'; i++) await sleep(3000)
  v = await view(b3)
  check(v.status === 'cancelled' && v.cancelReason === 'partner_timeout' && v.lines[0].declineReason === 'timeout', `cancelled, partner_timeout (got ${v.status} ${v.cancelReason})`)
  const rf3 = (await db.query(`SELECT r.reason FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1`, [b3.code])).rows
  check(rf3.length === 1 && rf3[0].reason === 'partner_declined', 'and refunded in full')

  console.log('== a yes before payment, and a day paid in full')
  const b4 = (await book([ASK])).json
  r = await answer(b4, ASK, 'accept')
  check(r.status === 200 && r.json?.result === 'line accepted' && (await view(b4)).status === 'awaiting_payment', `accepted early, still awaiting payment (${r.json?.result})`)
  ev = await payNow(b4)
  check((await view(b4)).status === 'confirmed', `confirmed as soon as it's paid (${ev?.note})`)
  const b5 = (await book([ASK], { theme: 'lake-day-out', guests: 1, date: inDays(31) })).json
  check(b5.depositPesewas === b5.totalPesewas, 'a day trip is paid in full')
  await payNow(b5)
  r = await answer(b5, ASK, 'accept')
  check((await view(b5)).status === 'paid' && /paid/.test(r.json?.result), `a yes on a day paid in full: paid (${r.json?.result})`)

  console.log('== past the daily instant allotment (3 a day), an instant stop is asked')
  const q1 = (await book([QUOTA], { guests: 2, date: inDays(35) })).json
  const q2 = (await book([QUOTA], { guests: 2, date: inDays(35) })).json
  const q3 = (await book([QUOTA], { guests: 1, date: inDays(35) })).json
  check(q1.lines[0].status === 'held' && !q1.lines[0].asked, `2 of 3: instant (${q1.lines[0].status})`)
  check(q2.lines[0].status === 'requested' && q2.lines[0].asked, `2 more would make 4: asked (${q2.lines[0].status})`)
  check(q3.lines[0].status === 'held' && !q3.lines[0].asked, `1 more makes 3: instant (${q3.lines[0].status})`)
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
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (twoFactorUser) await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [twoFactorUser])
  for (const id of productIds) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [id])
    await db.query(`DELETE FROM product WHERE id = $1`, [id])
  }
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} partner check(s) failed`)
  process.exit(1)
}
console.log('\nAll partner checks passed')
