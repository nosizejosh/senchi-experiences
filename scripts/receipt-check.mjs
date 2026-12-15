#!/usr/bin/env node
/**
 * Receipts after each payment and refund (#41, D101), against a running
 * server, its database and a stand-in Paystack (scripts/lib).
 *
 * - a verified payment sends one receipt to its payer, through the outbox
 *   (D88): a guest's address is held while sending isn't live, an allowlisted
 *   one isn't; a phone-only payer has no email to send to;
 * - Paystack's notice twice still means one receipt;
 * - a processed refund sends its own receipt;
 * - the guest's address is never stored with the receipt.
 *
 * Usage: node scripts/receipt-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds; the server needs NUXT_PUBLIC_SELLER_NAME, NUXT_APP_NAME,
 * NUXT_APP_NOTIFY_EMAIL and NUXT_APP_URL. Removes what it made. Refuses to
 * run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person, sleep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_MESSAGES_LIVE: live } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
if (live === 'true') {
  console.error('Refusing to run with NUXT_MESSAGES_LIVE=true: it would email the test guests')
  process.exit(2)
}

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
const admin = person(H)
const suffix = randomUUID().slice(0, 6)
const STOP = `test-receipt-boat-${suffix}`
const GUEST = 'receipt-check@example.test'
const ADMIN = adminEmails.split(',')[0].trim()
const codes = new Set()
const eventKeys = []
let productId = null
let twoFactorUser = null
let ip = 0

async function book(contact) {
  const r = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: inDays(30), guests: 2, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Receipt check guest', ...contact }, acceptTerms: true }, `10.71.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  return r.json
}
/** Opens the checkout, then Paystack says it's paid; returns the payment's id */
async function pay(b, again = false) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.71.1.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  for (let i = 0; i < (again ? 2 : 1); i++) {
    // The second notice is a new event for the same charge, as Paystack's retries are
    await notify(H, sk, 'charge.success', { id: i ? id + 100000 : id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
    eventKeys.push(`charge.success:${i ? id + 100000 : id}`)
    await handled(db, `charge.success:${i ? id + 100000 : id}`, 80)
  }
  return (await db.query(`SELECT id FROM payment WHERE reference = $1`, [c.json.reference])).rows[0].id
}
/** Waits for the receipt job */
async function receiptFor(kind, subjectId) {
  for (let i = 0; i < 60; i++) {
    const rows = (await db.query(`SELECT status, error, provider_id FROM receipt WHERE kind = $1 AND subject_id = $2`, [kind, subjectId])).rows
    if (rows.length && rows[0].status !== 'sending') return rows
    await sleep(500)
  }
  return (await db.query(`SELECT status, error, provider_id FROM receipt WHERE kind = $1 AND subject_id = $2`, [kind, subjectId])).rows
}

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Receipt check boat', 'per_person', 20000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, STOP])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 30, current_date)`, [host, productId])
  const r0 = await admin('POST', '/api/auth/sign-in/email', { email: ADMIN, password: adminPassword })
  if (r0.status !== 200) throw new Error(`admin sign-in returned ${r0.status}`)

  console.log('== a guest\'s receipt is held by the outbox while sending isn\'t live, once however often Paystack tells us')
  const b1 = await book({ email: GUEST })
  const p1 = await pay(b1, true)
  let rows = await receiptFor('payment', p1)
  check(rows.length === 1 && rows[0].status === 'held', `one receipt, held (${rows.map(x => x.status).join(', ')}: ${rows[0]?.error})`)
  const stored = JSON.stringify((await db.query(`SELECT * FROM receipt WHERE subject_id = $1`, [p1])).rows)
  check(!stored.includes(GUEST) && !stored.includes('Receipt check guest'), 'the address and name are not stored with it')

  console.log('== an allowlisted address isn\'t held')
  const b2 = await book({ email: ADMIN })
  const p2 = await pay(b2)
  rows = await receiptFor('payment', p2)
  check(rows.length === 1 && ['sent', 'not_configured'].includes(rows[0].status), `sent, or not configured where email has no key (${rows[0]?.status}: ${rows[0]?.error ?? 'ok'})`)

  console.log('== a phone-only payer has no email to send to')
  const b3 = await book({ phone: '024 000 0009' })
  const p3 = await pay(b3)
  rows = await receiptFor('payment', p3)
  check(rows.length === 1 && rows[0].status === 'no_address', `no_address (${rows[0]?.status})`)

  console.log('== a processed refund sends its own receipt')
  twoFactorUser = (await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1 RETURNING id`, [ADMIN])).rows[0]?.id
  const ref = (await db.query(`SELECT reference FROM payment WHERE id = $1`, [p1])).rows[0].reference
  const rf = await admin('POST', '/api/payments/refunds', { reference: ref, amountPesewas: 5000 })
  check(rf.status === 200, `a partial refund of 50.00 started (got ${rf.status})`)
  const pending = (await db.query(`SELECT id, paystack_refund_id FROM payment_refund WHERE payment_id = $1`, [p1])).rows[0]
  rows = await receiptFor('refund', pending.id)
  check(rows.length === 0, 'nothing before Paystack processes it')
  await notify(H, sk, 'refund.processed', { id: Number(pending.paystack_refund_id), transaction_reference: ref, amount: 5000, currency: 'GHS', status: 'processed' })
  eventKeys.push(`refund.processed:${pending.paystack_refund_id}`)
  await handled(db, `refund.processed:${pending.paystack_refund_id}`, 80)
  rows = await receiptFor('refund', pending.id)
  check(rows.length === 1 && rows[0].status === 'held', `the refund's receipt, held for the guest (${rows[0]?.status})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (twoFactorUser) await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [twoFactorUser])
  if (productId) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} receipt check(s) failed`)
  process.exit(1)
}
console.log('\nAll receipt checks passed')
