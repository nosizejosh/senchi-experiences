#!/usr/bin/env node
/**
 * A product's own cancellation terms on the booking, and cancelling at the
 * guest's request (#323, D75, D84), against a running server, its database
 * and a stand-in Paystack (scripts/lib).
 *
 * - a stop with its own terms has them copied onto its line at submit; the
 *   booking view shows them; editing the product later changes nothing;
 * - signed out, a member, and anyone without two-step sign-in are refused;
 * - the preview says what cancelling keeps and refunds, line by line by
 *   each line's terms, newest payment first; a cancel that names another
 *   refund changes nothing (409); a sys-admin needs two-step sign-in;
 * - cancelling gives the places back and refunds each payment's share; a
 *   booking that keeps something stays cancelled after refund.processed;
 * - a full refund (a partner or the weather) returns everything and ends
 *   refunded; an unpaid booking is cancelled with nothing to refund; an
 *   ended booking can't be cancelled again.
 *
 * Usage: node scripts/cancel-check.mjs http://localhost:3000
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
const OWN = `test-cancel-own-${suffix}`
const PLAIN = `test-cancel-plain-${suffix}`
const ASK = `test-cancel-ask-${suffix}`
const codes = new Set()
const eventKeys = []
const productIds = []
let twoFactorUser = null
const userIds = []
let ip = 0
// The partner keeps half from 3 days before and everything after: guests get half back, then nothing
const PARTNER_TERMS = [{ minDaysBefore: 3, partnerKeepsPercent: 50 }, { minDaysBefore: 0, partnerKeepsPercent: 100 }]
const OWN_TIERS = [{ minDaysBefore: 3, refundPercent: 50 }, { minDaysBefore: 0, refundPercent: 0 }]

async function book(stops, { guests = 2, date = inDays(30), theme = 'anniversary-or-birthday' } = {}) {
  const r = await admin('POST', '/api/bookings', { theme, date, guests, stops, idempotencyKey: randomUUID(), contact: { name: 'Cancel check guest', phone: '024 000 0003' }, acceptTerms: true }, `10.60.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  return r.json
}

/** Checkout through the guest route (deposit, then balance), then Paystack says it's paid */
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.61.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  return c.json
}
const view = async b => (await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)).json
const preview = (b, why = 'guest') => admin('GET', `/api/host/senchi/bookings/${b.code}/cancel?why=${why}`)
const cancel = (b, why, expectRefundPesewas, reason = why === 'full_refund' ? 'The boat operator stopped the day' : undefined) => admin('POST', `/api/host/senchi/bookings/${b.code}/cancel`, { why, expectRefundPesewas, reason })
const slotUse = async (productId, date) => (await db.query(`SELECT booked, held FROM slot WHERE product_id = $1 AND on_date = $2`, [productId, date])).rows[0]
async function processRefunds(code) {
  const rows = (await db.query(`SELECT r.paystack_refund_id, r.amount_pesewas, p.reference FROM payment_refund r JOIN payment p ON p.id = r.payment_id JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.status = 'pending'`, [code])).rows
  for (const x of rows) {
    await notify(H, sk, 'refund.processed', { id: Number(x.paystack_refund_id), transaction_reference: x.reference, amount: x.amount_pesewas, currency: 'GHS', status: 'processed' })
    eventKeys.push(`refund.processed:${x.paystack_refund_id}`)
    await handled(db, `refund.processed:${x.paystack_refund_id}`, 80)
  }
}

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  for (const [slug, terms, mode] of [[OWN, PARTNER_TERMS, 'instant'], [PLAIN, null, 'instant'], [ASK, null, 'on_request']]) {
    const id = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, partner_cancellation, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $1, $2, 'experience', $3, 'per_person', 25000, $5, $4, 'published', true, true, current_date) RETURNING id`,
    [host, slug, `Cancel check ${slug.split('-')[2]}`, terms ? JSON.stringify(terms) : null, mode])).rows[0].id
    productIds.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
      VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 20, current_date)`, [host, id])
  }
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const adminId = (await db.query(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).rows[0].id

  console.log('== a stop\'s own terms are copied onto its line')
  const date = inDays(10)
  const b1 = await book([OWN, PLAIN], { date })
  let v = await view(b1)
  const own = v.lines.find(l => l.product === OWN)
  const plain = v.lines.find(l => l.product === PLAIN)
  check(JSON.stringify(own?.refundTiers) === JSON.stringify(OWN_TIERS), `the own-terms stop carries them (${JSON.stringify(own?.refundTiers)})`)
  check(plain && plain.refundTiers === null, 'a stop without its own terms follows the booking\'s policy (null)')
  await db.query(`UPDATE product SET partner_cancellation = $2 WHERE id = $1`, [productIds[0], JSON.stringify([{ minDaysBefore: 0, partnerKeepsPercent: 0 }])])
  v = await view(b1)
  check(JSON.stringify(v.lines.find(l => l.product === OWN)?.refundTiers) === JSON.stringify(OWN_TIERS), 'editing the product later doesn\'t change the booking')

  console.log('== the preview keeps each line\'s share by its own terms, newest payment first')
  await payNow(b1)
  await payNow(b1)
  v = await view(b1)
  check(v.status === 'paid' && v.payments.filter(p => p.status === 'success').length === 2, `deposit and balance paid: paid (${v.status}, ${v.payments.length} payments)`)
  // Each stop is 2 × 250.00 = 500.00. At 10 days the studio-like stop keeps half by its own terms (3+ days: half back),
  // and the plain one half by the occasion's (7 to 13 days: half back): 250.00 + 250.00 kept, 500.00 back
  const keptOwn = 25_000
  const keptPlain = 25_000
  const expectRefund = 50_000
  check(own.amountPesewas === 50_000 && plain.amountPesewas === 50_000 && v.paidPesewas === 100_000, `two stops of 500.00, 1000.00 paid (${own.amountPesewas}, ${plain.amountPesewas}, ${v.paidPesewas})`)
  r = await preview(b1)
  check(r.status === 200 && r.json.daysBefore === 10 && r.json.termsApply === true, `10 days before, terms apply (got ${r.status} ${r.json?.daysBefore})`)
  check(r.json?.keptPesewas === keptOwn + keptPlain && r.json?.refundPesewas === expectRefund, `kept ${r.json?.keptPesewas} = ${keptOwn} (own terms) + ${keptPlain} (policy); refund ${r.json?.refundPesewas} = ${expectRefund}`)
  const balanceRef = v.payments.findLast(p => p.status === 'success').reference
  check(r.json?.perPayment?.[0]?.reference === balanceRef && r.json.perPayment.reduce((n, p) => n + p.amountPesewas, 0) === expectRefund, `taken from the balance first (${JSON.stringify(r.json?.perPayment)})`)
  check(!JSON.stringify(r.json).includes('024') && !JSON.stringify(r.json).includes('Cancel check guest'), 'the preview carries no contact details')

  console.log('== who may cancel: signed out 401, a member 403, an owner without two-step sign-in 403')
  const anon = person(H)
  r = await anon('GET', `/api/host/senchi/bookings/${b1.code}/cancel`)
  check(r.status === 401, `preview signed out → 401 (got ${r.status})`)
  r = await anon('POST', `/api/host/senchi/bookings/${b1.code}/cancel`, { why: 'guest', expectRefundPesewas: expectRefund })
  check(r.status === 401, `cancel signed out → 401 (got ${r.status})`)
  const staff = {}
  for (const role of ['member', 'owner']) {
    const email = `cancel-${role}-${suffix}@example.com`
    const password = `Cc-${suffix}-Passw0rd!`
    r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Cancel check ${role}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const id = (await db.query(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).rows[0].id
    userIds.push(id)
    await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), host, id, role])
    staff[role] = { id, call: person(H) }
    r = await staff[role].call('POST', '/api/auth/sign-in/email', { email, password }, `10.62.0.${role === 'member' ? 1 : 2}`)
    if (r.status !== 200) throw new Error(`sign-in as ${role} returned ${r.status}`)
  }
  r = await staff.member.call('GET', `/api/host/senchi/bookings/${b1.code}/cancel`)
  check(r.status === 200 && r.json?.refundPesewas === expectRefund, `a member may preview (got ${r.status})`)
  r = await staff.member.call('POST', `/api/host/senchi/bookings/${b1.code}/cancel`, { why: 'guest', expectRefundPesewas: expectRefund })
  check(r.status === 403, `a member can't cancel → 403 (got ${r.status})`)
  r = await staff.owner.call('POST', `/api/host/senchi/bookings/${b1.code}/cancel`, { why: 'guest', expectRefundPesewas: expectRefund })
  check(r.status === 403 && /Two-step/.test(r.text), `a host owner without two-step sign-in can't cancel: it refunds (got ${r.status})`)

  console.log('== cancelling: checks first, then places back and each share refunded')
  r = await cancel(b1, 'guest', expectRefund)
  check(r.status === 403 && /Two-step/.test(r.text), `a sys-admin without two-step sign-in can't cancel: it refunds (got ${r.status})`)
  twoFactorUser = adminId
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  r = await cancel(b1, 'guest', expectRefund + 100)
  check(r.status === 409 && /refund is now/.test(r.text) && (await view(b1)).status === 'paid', `naming another refund changes nothing (got ${r.status})`)
  const usedBefore = await slotUse(productIds[0], date)
  const refundsBefore = paystack.state.refunds.length
  r = await cancel(b1, 'guest', expectRefund)
  v = await view(b1)
  check(r.status === 200 && v.status === 'cancelled' && v.cancelReason === 'guest' && v.lines.every(l => l.status === 'cancelled'), `cancelled at the guest's request (${r.status} ${v.status} ${v.cancelReason})`)
  const usedAfter = await slotUse(productIds[0], date)
  check(usedAfter.booked === usedBefore.booked - 2, `its 2 places went back (${usedBefore.booked} → ${usedAfter.booked})`)
  const rf = (await db.query(`SELECT r.reason, r.amount_pesewas FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1`, [b1.code])).rows
  check(rf.every(x => x.reason === 'cancelled') && rf.reduce((n, x) => n + x.amount_pesewas, 0) === expectRefund && paystack.state.refunds.length === refundsBefore + rf.length, `refunds started: ${rf.map(x => x.amount_pesewas).join(' + ')} = ${expectRefund}`)
  await processRefunds(b1.code)
  v = await view(b1)
  check(v.status === 'cancelled' && v.netPesewas === keptOwn + keptPlain, `after refund.processed it stays cancelled, keeping ${v.netPesewas}`)
  r = await cancel(b1, 'guest', 0)
  check(r.status === 409, `an ended booking can't be cancelled again (got ${r.status})`)

  console.log('== a full refund returns everything and ends refunded')
  const b2 = await book([OWN], { date: inDays(5) })
  await payNow(b2)
  r = await preview(b2, 'full_refund')
  const paid2 = (await view(b2)).paidPesewas
  check(r.json?.termsApply === false && r.json?.refundPesewas === paid2, `everything paid goes back (${r.json?.refundPesewas} of ${paid2})`)
  r = await cancel(b2, 'full_refund', paid2, '')
  check(r.status === 400 && /Say why everything goes back/.test(r.text) && (await view(b2)).status !== 'cancelled', `a full refund without a reason is refused: it sets the terms aside (got ${r.status})`)
  r = await cancel(b2, 'full_refund', paid2)
  await processRefunds(b2.code)
  const override = (await db.query(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'booking.refund_override'`, [b2.code])).rows.map(x => JSON.parse(x.details))
  check(override.length === 1 && override[0].reason === 'The boat operator stopped the day' && override[0].refundPesewas === paid2, `the reason is audited (${JSON.stringify(override)})`)
  v = await view(b2)
  check(r.status === 200 && v.status === 'refunded' && v.cancelReason === 'full_refund', `refunded (${v.status} ${v.cancelReason})`)

  console.log('== paid and waiting for a partner: the confirmed stop keeps its share, the asked one keeps nothing')
  const b4 = await book([PLAIN, ASK], { date: inDays(10), guests: 1 })
  await payNow(b4)
  v = await view(b4)
  r = await preview(b4)
  // Deposit 30% of 500.00 = 150.00 paid. The plain stop (250.00) keeps half at 10 days = 125.00; the asked one (250.00) keeps nothing
  check(v.status === 'awaiting_partner' && v.paidPesewas === 15_000 && r.json?.termsApply === true && r.json?.keptPesewas === 12_500 && r.json?.refundPesewas === 2_500, `awaiting_partner: keeps 125.00, refunds 25.00 (${v.status}, paid ${v.paidPesewas}, kept ${r.json?.keptPesewas}, refund ${r.json?.refundPesewas})`)

  console.log('== an unpaid booking is cancelled with nothing to refund')
  const b3 = await book([PLAIN], { date: inDays(12) })
  const heldBefore = await slotUse(productIds[1], inDays(12))
  r = await preview(b3)
  check(r.json?.status === 'awaiting_payment' && r.json?.refundPesewas === 0 && r.json?.perPayment?.length === 0, 'nothing paid, nothing to refund')
  r = await cancel(b3, 'guest', 0)
  const heldAfter = await slotUse(productIds[1], inDays(12))
  check(r.status === 200 && (await view(b3)).status === 'cancelled' && heldAfter.held === heldBefore.held - 2, `cancelled and its hold let go (held ${heldBefore.held} → ${heldAfter.held})`)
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
  for (const id of userIds) {
    await db.query(`DELETE FROM member WHERE user_id = $1`, [id])
    await db.query(`DELETE FROM session WHERE user_id = $1`, [id]).catch(() => {})
    await db.query(`DELETE FROM "user" WHERE id = $1`, [id]).catch(() => {}) // audit rows may keep a reference
  }
  for (const id of productIds) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [id])
    await db.query(`DELETE FROM product WHERE id = $1`, [id])
  }
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} cancel check(s) failed`)
  process.exit(1)
}
console.log('\nAll cancel checks passed')
