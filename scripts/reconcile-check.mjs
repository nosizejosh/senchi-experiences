#!/usr/bin/env node
/**
 * The daily check with Paystack end to end (#312, D82), against a running
 * server, its database and a stand-in Paystack (scripts/lib).
 *
 * One day's transactions: one that matches, one whose notice never came
 * (applied by the check: the booking is confirmed), one paid here but
 * reversed at Paystack, one Paystack has with a booking reference we don't,
 * one paid here that Paystack doesn't list, one with a different amount,
 * and a console test. Then: the result is kept, a re-run replaces it, a
 * Paystack outage is kept as failed, and only a sys-admin can see or run it.
 *
 * Usage: node scripts/reconcile-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, inDays, person } from './lib/money-test.mjs'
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
const SLUG = `test-reconcile-check-${randomUUID().slice(0, 6)}`
// Days far back, so no real run or other check shares them
const DAY = inDays(-400)
const DOWN_DAY = inDays(-401)
const at = `${DAY}T10:00:00.000Z`
const codes = new Set()
const eventKeys = []
let productId = null
let ip = 0
let paystackClosed = false

async function bookAndCheckout() {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 1, stops: [SLUG], idempotencyKey: randomUUID(), contact: { name: 'Reconcile check guest', phone: '024 000 0003' }, acceptTerms: true }, `10.90.0.${++ip}`)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  codes.add(r.json.code)
  const c = await admin('POST', `/api/bookings/${r.json.code}/pay`, { token: r.json.token }, `10.91.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}`)
  return { ...r.json, reference: c.json.reference, amount: c.json.amountPesewas }
}
const markPaidHere = (reference, txId) => db.query(`UPDATE payment SET status = 'success', paid_at = $2, paystack_transaction_id = $3 WHERE reference = $1`, [reference, at, txId])

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Reconcile check outing', 'per_person', 10000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, SLUG])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{09:00}', 40, current_date)`, [host, productId])

  console.log('== only a sys-admin can see or run it')
  const guest = person(H)
  r = await guest('GET', '/api/payments/reconciliations')
  check(r.status === 401 || r.status === 403, `signed out, the list is refused (got ${r.status})`)
  r = await guest('POST', '/api/payments/reconciliations', { day: DAY })
  check(r.status === 401 || r.status === 403, `signed out, a run is refused (got ${r.status})`)

  console.log(`== one day's transactions (${DAY})`)
  const ok = await bookAndCheckout()
  const okId = paystack.state.nextId++
  paystack.state.charges.set(ok.reference, { amount: ok.amount, status: 'success', id: okId, createdAt: at })
  await markPaidHere(ok.reference, okId)

  const missed = await bookAndCheckout()
  paystack.state.charges.set(missed.reference, { amount: missed.amount, status: 'success', id: paystack.state.nextId++, createdAt: at })

  const reversed = await bookAndCheckout()
  paystack.state.charges.set(reversed.reference, { amount: reversed.amount, status: 'reversed', id: paystack.state.nextId++, createdAt: at })
  await markPaidHere(reversed.reference, 1)

  const unknown = 'SNCH-ZZZZZZ-1'
  paystack.state.charges.set(unknown, { amount: 5000, status: 'success', id: paystack.state.nextId++, createdAt: at })

  const notListed = await bookAndCheckout()
  await markPaidHere(notListed.reference, 2)

  const different = await bookAndCheckout()
  paystack.state.charges.set(different.reference, { amount: different.amount + 100, status: 'success', id: paystack.state.nextId++, createdAt: at })
  await markPaidHere(different.reference, 3)

  paystack.state.charges.set('TEST-RECONCILE1-1', { amount: 100, status: 'success', id: paystack.state.nextId++, createdAt: at })
  // Another day's transaction stays out of this day's check
  paystack.state.charges.set('TEST-OTHERDAY-1', { amount: 100, status: 'success', id: paystack.state.nextId++, createdAt: `${inDays(-399)}T10:00:00.000Z` })

  r = await admin('POST', '/api/payments/reconciliations', { day: DAY })
  const run = r.json
  check(r.status === 200 && run.status === 'problems', `the check finds problems (got ${r.status} ${run?.status})`)
  check(run.transactions === 6 && run.matched === 1 && run.settled === 1 && run.other === 1, `6 at Paystack that day, 1 matched, 1 applied, 1 console test (got ${run.transactions}, ${run.matched}, ${run.settled}, ${run.other})`)
  const kinds = Object.fromEntries((run.problems ?? []).map(p => [p.reference, p.kind]))
  check(kinds[missed.reference] === 'missed_notice', `${missed.reference}: missed_notice`)
  check(kinds[reversed.reference] === 'paid_here_not_there', `${reversed.reference}: paid_here_not_there`)
  check(kinds[unknown] === 'unknown_reference', `${unknown}: unknown_reference`)
  check(kinds[notListed.reference] === 'missing_at_paystack', `${notListed.reference}: missing_at_paystack`)
  check(kinds[different.reference] === 'amount_mismatch', `${different.reference}: amount_mismatch`)
  check(!kinds[ok.reference] && Object.keys(kinds).length === 5, `nothing else (${Object.keys(kinds).length} problems)`)
  const missedNow = (await db.query(`SELECT p.status AS pay, b.status AS booking FROM payment p JOIN booking b ON b.id = p.booking_id WHERE p.reference = $1`, [missed.reference])).rows[0]
  check(missedNow.pay === 'success' && missedNow.booking === 'confirmed', `the missed notice was applied: payment ${missedNow.pay}, booking ${missedNow.booking}`)
  check(paystack.state.listCalls.some(c => c.from === `${DAY}T00:00:00.000Z` && c.to === `${DAY}T23:59:59.999Z`), 'Paystack was asked for exactly that day')
  check(!JSON.stringify(run).includes('240000003') && !JSON.stringify(run).includes('Reconcile check guest'), 'no guest details in the result')

  console.log('== kept, re-run replaces it, listed for System → Payments')
  r = await admin('POST', '/api/payments/reconciliations', { day: DAY })
  const rows = (await db.query(`SELECT count(*)::int AS n, max(settled) AS settled FROM payment_reconciliation WHERE day = $1`, [DAY])).rows[0]
  check(r.json?.settled === 0 && rows.n === 1, `a second run keeps one row and applies nothing twice (rows ${rows.n}, settled ${r.json?.settled})`)
  r = await admin('GET', '/api/payments/reconciliations')
  check(r.status === 200 && Array.isArray(r.json), `GET lists the runs (got ${r.status})`)
  r = await admin('POST', '/api/payments/reconciliations', { day: inDays(2) })
  check(r.status === 400, `a day in the future is refused (got ${r.status})`)

  console.log('== Paystack unreachable: kept as failed')
  paystack.close()
  paystackClosed = true
  r = await admin('POST', '/api/payments/reconciliations', { day: DOWN_DAY })
  check(r.status === 200 && r.json?.status === 'failed' && r.json?.error === 'Paystack couldn\'t be reached', `failed, with the reason (${r.json?.error})`)
  const down = (await db.query(`SELECT status FROM payment_reconciliation WHERE day = $1`, [DOWN_DAY])).rows[0]
  check(down?.status === 'failed', 'the failed run is kept')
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
  await db.query(`DELETE FROM money_attention WHERE dedupe_key LIKE ANY($1)`, [[`reconcile:${DAY}:%`, `reconcile_failed:${DOWN_DAY}`]])
  await db.query(`DELETE FROM payment_reconciliation WHERE day = ANY($1)`, [[DAY, DOWN_DAY]])
  if (productId) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.end()
  if (!paystackClosed) paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} reconciliation check(s) failed`)
  process.exit(1)
}
console.log('\nAll reconciliation checks passed')
