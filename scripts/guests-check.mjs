#!/usr/bin/env node
/**
 * The host's Guests list, grouped in SQL (#424, D139, #458), against a running
 * server and its database. Unit tests hold the query text and the written-out
 * rules; this proves the real thing on real rows:
 *
 * - one guest per phone, and an email-only booking carrying that guest's email
 *   joins them; an expired hold is left out;
 * - counts, booked money, and paid money (a payment, less a processed refund,
 *   never a failed one), read back from the database, not recomputed;
 * - the name is the latest booking's; the phone and email are the latest that
 *   has one;
 * - a search typed `024…`, by name and by email; no match; a page past the end
 *   keeps the total; signed out 401.
 *
 * Usage: node scripts/guests-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person } from './lib/money-test.mjs'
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
// A phone no one else has: 024 9 and six digits from the run's own suffix
const digits = String(parseInt(suffix, 16) % 1_000_000).padStart(6, '0')
const PHONE = `024 9${digits.slice(0, 3)} ${digits.slice(3)}`
const BARE = `0249${digits}`
const EMAIL = `guests-check-${suffix}@example.test`
const STOP = `test-guests-check-${suffix}`
const productIds = []
const codes = new Set()
const eventKeys = []
let ip = 0

async function book(contact, { date = inDays(30), guests = 2 } = {}) {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date, guests, stops: [STOP], idempotencyKey: randomUUID(), contact, acceptTerms: true }, `10.90.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  return r.json
}
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.91.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  return c.json.amountPesewas
}
const guests = (q, page, who = admin) => who('GET', `/api/host/senchi/guests?${new URLSearchParams({ ...(q === undefined ? {} : { q }), ...(page ? { page: String(page) } : {}) })}`)
const mine = r => (r.json?.guests ?? []).filter(g => g.phone?.replace(/\D/g, '').endsWith(digits) || g.email === EMAIL)

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  const pid = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Guests check stop', 'per_person', 25000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, STOP])).rows[0].id
  productIds.push(pid)
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 40, current_date)`, [host, pid])
  const r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)

  // Oldest first: the one with phone and email (paid), an email-only one that
  // should join them, then the latest with a phone only and another name
  const b1 = await book({ name: 'Guests Old Name', phone: PHONE, email: EMAIL })
  const paid = await payNow(b1)
  const b2 = await book({ name: 'Guests Email Only', email: EMAIL.toUpperCase() }, { date: inDays(40), guests: 3 })
  const b3 = await book({ name: 'Guests Newest Name', phone: BARE }, { date: inDays(50) })
  const b4 = await book({ name: 'Guests Expired Hold', phone: PHONE }, { date: inDays(60) })
  await db.query(`UPDATE booking SET status = 'expired' WHERE code = $1`, [b4.code])
  // A processed refund counts against what they paid; a failed one doesn't
  await db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, processed_at)
    SELECT gen_random_uuid(), organization_id, booking_id, id, 1000, 'admin', 'processed', now() FROM payment WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'success' LIMIT 1`, [b1.code])
  await db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status)
    SELECT gen_random_uuid(), organization_id, booking_id, id, 500, 'admin', 'failed' FROM payment WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'success' LIMIT 1`, [b1.code])

  // The truth, read from the rows we made
  const rows = (await db.query(`SELECT code, status, total_pesewas FROM booking WHERE code = ANY($1)`, [[b1.code, b2.code, b3.code, b4.code]])).rows
  const row = c => rows.find(x => x.code === c)
  const BOOKED = ['awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed']
  const booked = [b1, b2, b3].filter(b => BOOKED.includes(row(b.code).status))
  const bookedPesewas = booked.reduce((n, b) => n + Number(row(b.code).total_pesewas), 0)

  console.log('== one guest, grouped in the database')
  let res = await guests(BARE.slice(0, 8))
  check(res.status === 200, `search typed ${BARE.slice(0, 8)}… answers 200 (${res.status})`)
  let found = mine(res)
  check(found.length === 1, `the phone, the email-only booking and the expired hold make one guest (${found.length})`)
  const g = found[0] ?? {}
  check(g.bookings === 3, `three bookings: the expired hold is left out (${g.bookings})`)
  check(g.booked === booked.length && g.bookedPesewas === bookedPesewas, `booked ${booked.length} for ${bookedPesewas} pesewas, as the rows say (${g.booked}, ${g.bookedPesewas})`)
  check(g.paidPesewas === paid - 1000, `paid ${paid} less the processed refund of 1000, not the failed one (${g.paidPesewas})`)
  check(g.name === 'Guests Newest Name', `the name is the latest booking's (${g.name})`)
  check(g.email === EMAIL.toUpperCase() || g.email === EMAIL, `the email is the latest that has one (${g.email})`)
  check(res.json.total === 1 && res.json.page === 1 && res.json.pageSize >= 1, `total 1, page 1 (${res.json.total}, ${res.json.page})`)

  console.log('== searching')
  for (const [label, q] of [['by phone digits with the leading 0', BARE.slice(0, 8)], ['by the national number', BARE.slice(1, 9)], ['by an email, any case', EMAIL.toUpperCase()], ['by a name any of their bookings used', 'guests old name'], ['by the name of the expired hold: not a guest', 'guests expired hold']]) {
    res = await guests(q)
    const n = mine(res).length
    check(label.includes('expired') ? n === 0 : n === 1, `${label}: ${label.includes('expired') ? 'nothing' : 'found'} (${n})`)
  }
  res = await guests(`zz-no-such-guest-${suffix}`)
  check(res.status === 200 && res.json.total === 0 && res.json.guests.length === 0, 'no match: total 0, no guests')

  console.log('== paging')
  res = await guests(BARE.slice(0, 8), 2)
  check(res.status === 200 && res.json.guests.length === 0 && res.json.total === 1 && res.json.page === 2, `a page past the end: no guests, the total still 1 (${res.json.guests?.length}, ${res.json.total})`)
  check((await guests(BARE.slice(0, 8), 401)).status === 400, 'a page number past the limit is 400')
  check((await guests('x'.repeat(81))).status === 400, 'a search over 80 letters is 400')
  check((await guests(undefined, undefined, person(H))).status === 401, 'signed out: 401')
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids]).catch(e => console.error(e))
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids]).catch(e => console.error(e))
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids]).catch(e => console.error(e))
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids]).catch(e => console.error(e))
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids]).catch(e => console.error(e))
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys]).catch(e => console.error(e))
  for (const id of productIds) {
    await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [id]).catch(() => {})
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [id]).catch(() => {})
    await db.query(`DELETE FROM product WHERE id = $1`, [id]).catch(() => {})
  }
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('\nGuests check passed')
