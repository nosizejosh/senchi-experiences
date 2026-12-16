#!/usr/bin/env node
/**
 * Money that needs Josh (#313, D83), end to end against a running server,
 * its database and a stand-in Paystack (scripts/lib). Raises each kind the
 * way it really happens, then checks the list in System → Payments:
 *
 * - a late payment whose places went (refunded automatically);
 * - a payment Paystack took for a different amount;
 * - a partner saying no (cancelled and refunded);
 * - a daily check that couldn't reach Paystack;
 * - each raised once even when the step runs again; the message is
 *   recorded as not sent when email isn't configured (as in CI);
 * - resolving; only a sys-admin sees or resolves; no guest details.
 *
 * Usage: node scripts/attention-check.mjs http://localhost:3000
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
const SLUG = `test-attention-${suffix}`
const ASK = `test-attention-ask-${suffix}`
const DOWN_DAY = inDays(-402)
const codes = new Set()
const eventKeys = []
const productIds = []
let twoFactorUser = null
let paystackClosed = false
let ip = 0

async function book(stops, guests = 2, date = inDays(30)) {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date, guests, stops, idempotencyKey: randomUUID(), contact: { name: 'Attention check guest', phone: '024 000 0004', email: 'attention-guest@example.com' }, acceptTerms: true }, `10.95.0.${++ip}`)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  codes.add(r.json.code)
  return r.json
}
async function checkout(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.96.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  return c.json
}
async function paystackSays(reference, amount, notified = amount) {
  const id = paystack.state.nextId++
  paystack.state.charges.set(reference, { amount, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference, amount: notified, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  return handled(db, `charge.success:${id}`)
}
const items = async () => (await db.query(`SELECT * FROM money_attention WHERE booking_code = ANY($1) OR dedupe_key = $2 ORDER BY created_at`, [[...codes], `reconcile_failed:${DOWN_DAY}`])).rows
async function waitSent(key) {
  for (let i = 0; i < 20; i++) {
    const row = (await db.query(`SELECT notified_via, notify_error FROM money_attention WHERE dedupe_key = $1`, [key])).rows[0]
    if (row?.notified_via) return row
    await sleep(500)
  }
  return null
}

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  for (const [slug, mode] of [[SLUG, 'instant'], [ASK, 'on_request']]) {
    const id = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Attention check outing', 'per_person', 10000, $3, 'published', true, true, current_date) RETURNING id`, [host, slug, mode])).rows[0].id
    productIds.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
      VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{09:00}', 2, current_date)`, [host, id])
  }

  console.log('== a late payment whose places went is refunded, and Josh is told')
  const late = await book([SLUG])
  const lateCo = await checkout(late)
  await db.query(`UPDATE hold SET expires_at = now() - interval '1 minute' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [late.code])
  await db.query(`UPDATE booking SET hold_expires_at = now() - interval '1 minute' WHERE code = $1`, [late.code])
  const taker = await book([SLUG]) // takes both places while the first hold has run out
  await paystackSays(lateCo.reference, lateCo.amountPesewas)
  let a = (await items()).filter(x => x.booking_code === late.code)
  check(a.length === 1 && a[0].kind === 'payment_refunded' && a[0].reference === lateCo.reference && a[0].amount_pesewas === lateCo.amountPesewas && /places had gone/.test(a[0].detail), `payment_refunded with its code, reference and amount (${a.map(x => x.kind).join(', ')})`)
  const sent = await waitSent(`refund:${(await db.query(`SELECT id FROM payment WHERE reference = $1`, [lateCo.reference])).rows[0].id}`)
  check(sent?.notified_via === 'none' && /not configured/i.test(sent.notify_error ?? ''), `the message is recorded as not sent while email isn't configured (${sent?.notified_via}: ${sent?.notify_error})`)

  console.log('== a payment Paystack took for a different amount')
  const odd = await book([SLUG], 1, inDays(31))
  const oddCo = await checkout(odd)
  await paystackSays(oddCo.reference, oddCo.amountPesewas + 500)
  a = (await items()).filter(x => x.booking_code === odd.code)
  check(a.length === 1 && a[0].kind === 'payment_mismatch' && a[0].amount_pesewas === oddCo.amountPesewas + 500, `payment_mismatch with Paystack's amount (${a.map(x => x.kind).join(', ')})`)

  console.log('== a partner says no')
  twoFactorUser = (await db.query(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).rows[0].id
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [twoFactorUser])
  const no = await book([ASK], 1, inDays(32))
  const noCo = await checkout(no)
  await paystackSays(noCo.reference, noCo.amountPesewas)
  r = await admin('POST', `/api/host/senchi/bookings/${no.code}/lines/${ASK}/answer`, { answer: 'decline' })
  a = (await items()).filter(x => x.booking_code === no.code)
  check(r.status === 200 && a.length === 1 && a[0].kind === 'partner_declined' && /Refund started for/.test(a[0].detail), `partner_declined, refund started (${a.map(x => x.kind).join(', ')})`)

  console.log('== the same notice twice raises nothing new')
  const before = (await items()).length
  const again = paystack.state.charges.get(oddCo.reference)
  await notify(H, sk, 'charge.success', { id: again.id + 1_000_000, reference: oddCo.reference, amount: again.amount, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${again.id + 1_000_000}`)
  await handled(db, `charge.success:${again.id + 1_000_000}`)
  check((await items()).length === before, `still ${before} items`)

  console.log('== a daily check that couldn\'t reach Paystack')
  paystack.close()
  paystackClosed = true
  r = await admin('POST', '/api/payments/reconciliations', { day: DOWN_DAY })
  r = await admin('POST', '/api/payments/reconciliations', { day: DOWN_DAY })
  a = (await items()).filter(x => x.dedupe_key === `reconcile_failed:${DOWN_DAY}`)
  check(a.length === 1 && a[0].kind === 'reconciliation_failed', `reconciliation_failed, once for two failed runs (${a.length})`)

  console.log('== the list, resolving, and who may see it')
  r = await admin('GET', '/api/payments/attention')
  const mine = (r.json ?? []).filter(x => codes.has(x.bookingCode) || x.detail?.startsWith(DOWN_DAY))
  check(r.status === 200 && mine.length === 4, `four open items listed (got ${r.status}, ${mine.length})`)
  check(!/Attention check guest|240000004|attention-guest@/.test(JSON.stringify(r.json)), 'no guest name, phone or email anywhere in the list')
  const guest = person(H)
  r = await guest('GET', '/api/payments/attention')
  check(r.status === 401 || r.status === 403, `signed out, the list is refused (got ${r.status})`)
  r = await guest('POST', `/api/payments/attention/${mine[0]?.id}/resolve`)
  check(r.status === 401 || r.status === 403, `signed out, resolving is refused (got ${r.status})`)
  r = await admin('POST', `/api/payments/attention/${mine[0]?.id}/resolve`)
  const openNow = (await admin('GET', '/api/payments/attention')).json.filter(x => x.id === mine[0]?.id)
  const allNow = (await admin('GET', '/api/payments/attention?status=all')).json.filter(x => x.id === mine[0]?.id)
  check(r.status === 200 && openNow.length === 0 && allNow[0]?.status === 'resolved', 'resolved: gone from the open list, kept in all')
  r = await admin('POST', `/api/payments/attention/${mine[0]?.id}/resolve`)
  check(r.status === 404, `resolving twice: 404 (got ${r.status})`)
  codes.add(taker.code)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1) OR dedupe_key = $2`, [ids, `reconcile_failed:${DOWN_DAY}`])
  if (ids.length) {
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  await db.query(`DELETE FROM payment_reconciliation WHERE day = $1`, [DOWN_DAY])
  if (twoFactorUser) await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [twoFactorUser])
  for (const id of productIds) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [id])
    await db.query(`DELETE FROM product WHERE id = $1`, [id])
  }
  await db.end()
  if (!paystackClosed) paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} attention check(s) failed`)
  process.exit(1)
}
console.log('\nAll attention checks passed')
