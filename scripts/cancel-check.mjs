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
 *   ended booking can't be cancelled again;
 * - a refund under GH₵1, which Paystack refuses (#981, D390): rounded up and
 *   sent, left for a person when the rule says so or the payment hasn't GH₵1
 *   left, and refused when staff type one;
 * - money owed back before the cancellation goes whole, whatever the terms
 *   keep (#924, D392): a refused in-stay order's, a cheaper weather change's.
 *
 * Usage: node scripts/cancel-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, paidOrder, person, refundNotice } from './lib/money-test.mjs'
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
  const rows = (await db.query(`SELECT r.paystack_refund_id, r.amount_pesewas + r.rounded_up_pesewas AS amount_pesewas, p.reference FROM payment_refund r JOIN payment p ON p.id = r.payment_id JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.status = 'pending'`, [code])).rows
  for (const x of rows) {
    eventKeys.push((await refundNotice(H, sk, db, 'refund.processed', { reference: x.reference, amount: x.amount_pesewas })).key)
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
  check(!JSON.stringify(r.json).includes('024 000 0003') && !JSON.stringify(r.json).includes('240000003') && !JSON.stringify(r.json).includes('Cancel check guest'), 'the preview carries no contact details')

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

  console.log('== a refund under GH₵1: Paystack sends nothing smaller (#981, D390)')
  const byHand = (reference, amountPesewas) => admin('POST', '/api/payments/refunds', { reference, ...(amountPesewas ? { amountPesewas } : {}) })
  const refundsOf = async b => (await db.query(`SELECT r.amount_pesewas AS owed, r.rounded_up_pesewas AS added, r.status, r.paystack_refund_id AS paystack FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.reason = 'cancelled'`, [b.code])).rows
  const refundedThisMonth = async () => (await admin('GET', `/api/host/senchi/reports/monthly?from=${inDays(0).slice(0, 7)}&to=${inDays(0).slice(0, 7)}`)).json.rows.find(x => x.theme === 'all').refundsPesewas
  /** Paid in full, GH₵500.00, with all but 30 pesewas above what its terms keep given back already */
  const nearly = async () => {
    const b = await book([PLAIN], { date: inDays(10) })
    await payNow(b)
    const balance = await payNow(b)
    r = await byHand(balance.reference, 24_970)
    if (r.status !== 200) throw new Error(`the goodwill refund returned ${r.status}: ${r.text.slice(0, 200)}`)
    await processRefunds(b.code)
    return { ...b, reference: balance.reference }
  }
  const small = await nearly()
  r = await byHand(small.reference, 50)
  check(r.status === 400 && /nothing under 1\.00/.test(r.text), `staff type 0.50: refused, with why (got ${r.status} ${r.json?.message})`)
  r = await preview(small)
  check(r.json?.refundPesewas === 30 && r.json?.sendsPesewas === 100 && r.json?.perPayment?.[0]?.roundedUpPesewas === 70, `the window: 0.30 is owed and 1.00 goes (${JSON.stringify(r.json?.perPayment)})`)
  const month0 = await refundedThisMonth()
  const sent0 = paystack.state.refunds.length
  r = await cancel(small, 'guest', 30)
  let rows = await refundsOf(small)
  check(r.status === 200 && r.json?.refundsStarted?.length === 1 && paystack.state.refunds.length === sent0 + 1 && paystack.state.refunds.at(-1).amount === 100, `Paystack is asked for 1.00 (${r.status}, ${paystack.state.refunds.at(-1)?.amount})`)
  check(rows.length === 1 && rows[0].owed === 30 && rows[0].added === 70 && rows[0].status === 'pending', `what was owed and what was added are kept apart (${JSON.stringify(rows)})`)
  await processRefunds(small.code)
  rows = await refundsOf(small)
  v = await view(small)
  check(rows[0]?.status === 'processed' && v.status === 'cancelled' && v.netPesewas === 25_000 && v.refundedPesewas === 25_070, `Paystack's news of 1.00 settles it: 250.00 kept by the terms, 250.70 went back (${rows[0]?.status}, ${v.netPesewas}, ${v.refundedPesewas})`)
  const paidOut = (await db.query(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'payment.refund_processed' ORDER BY created_at DESC LIMIT 1`, [small.code])).rows[0]
  check(JSON.parse(paidOut?.details ?? '{}').amountPesewas === 100, `the booking's history says 1.00 was paid out (${paidOut?.details})`)
  check(await refundedThisMonth() - month0 === 100, `the month's refunds count what went (${await refundedThisMonth() - month0})`)

  // Paystack refuses it after it was rounded up (its balance is low): sent again from card 3, typed as it was owed
  const again = await nearly()
  paystack.state.refundRefused = true
  try { await cancel(again, 'guest', 30) }
  finally { paystack.state.refundRefused = false }
  const typed = await byHand(again.reference, 30)
  const both = (await db.query(`SELECT r.amount_pesewas AS owed, r.rounded_up_pesewas AS added, r.status FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.rounded_up_pesewas > 0 ORDER BY r.created_at`, [again.code])).rows
  check(typed.status === 200 && typed.json?.amount === 100 && both.length === 2 && both[0].status === 'failed' && both[1].status === 'pending' && both[1].owed === 30 && both[1].added === 70 && paystack.state.refunds.at(-1).amount === 100, `refused, then sent again by typing 0.30: 1.00 goes, still 0.30 owed (${typed.status} ${typed.json?.message ?? typed.json?.amount}, ${JSON.stringify(both)})`)

  const last = await book([PLAIN], { date: inDays(30), guests: 1 })
  const deposit = await payNow(last)
  await byHand(deposit.reference, deposit.amountPesewas - 30)
  await processRefunds(last.code)
  r = await byHand(deposit.reference)
  check(r.status === 400 && /Only 0\.30 cedis is left/.test(r.text), `the last 0.30 of a payment, by hand: refused, with why (got ${r.status} ${r.json?.message})`)
  r = await preview(last, 'full_refund')
  check(r.json?.sendsPesewas === 0 && r.json?.perPayment?.[0]?.tooSmall === true, `the window says it can't go (${JSON.stringify(r.json?.perPayment)})`)
  const sent1 = paystack.state.refunds.length
  r = await cancel(last, 'full_refund', 30)
  const toPay = async b => (await db.query(`SELECT detail FROM money_attention WHERE booking_code = $1 AND status = 'open' AND kind = 'refund_not_started'`, [b.code])).rows.map(x => x.detail)
  rows = await refundsOf(last)
  let told = await toPay(last)
  check(r.status === 200 && rows[0]?.status === 'failed' && paystack.state.refunds.length === sent1 && told.length === 1 && /by mobile money, then mark this resolved\.$/.test(told[0]), `less than 1.00 is left: Paystack isn't asked, and card 8 says to pay it by mobile money (${rows[0]?.status}; ${told[0]})`)

  const setting = await admin('GET', '/api/admin/rules/refunds')
  const save = (small, basedOn) => admin('PUT', '/api/admin/rules/refunds', { settings: { ...setting.json.settings, small }, reason: 'Cancel check', basedOn })
  const person1 = await nearly()
  r = await save('by_hand', setting.json.updatedAt)
  check(setting.json.settings.small === 'round_up' && r.status === 200, `rounding up is the default, and a sys-admin can leave it for a person (${setting.json.settings.small}, ${r.status})`)
  const sent2 = paystack.state.refunds.length
  try {
    r = await cancel(person1, 'guest', 30)
    rows = await refundsOf(person1)
    told = await toPay(person1)
    check(r.status === 200 && rows[0]?.status === 'failed' && rows[0].added === 0 && paystack.state.refunds.length === sent2 && told.length === 1, `then nothing is added or sent, and it is listed (${JSON.stringify(rows)}, ${told.length})`)
  }
  finally { await save('round_up', (await admin('GET', '/api/admin/rules/refunds')).json.updatedAt) }

  console.log('== what is owed back already goes back whatever the terms keep (#924, D392)')
  /** Paid in full, GH₵500.00, whose terms keep all of it, and GH₵50.00 given back as a goodwill */
  const keepsAll = async (before = async () => {}) => {
    const b = await book([PLAIN], { date: inDays(12) })
    await payNow(b)
    const balance = await payNow(b)
    await db.query(`UPDATE booking_line SET refund_tiers = '[{"minDaysBefore": 0, "refundPercent": 0}]' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])
    await before(b)
    r = await byHand(balance.reference, 5_000)
    if (r.status !== 200) throw new Error(`the goodwill refund returned ${r.status}: ${r.text.slice(0, 200)}`)
    await processRefunds(b.code)
    return { ...b, reference: balance.reference }
  }
  const sentFor = async reference => (await db.query(`SELECT coalesce(sum(r.amount_pesewas), 0)::int AS n FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1 AND r.reason = 'cancelled'`, [reference])).rows[0].n
  const refused = await keepsAll()
  // Ordered in the flat and paid, GH₵200.00, then refused by someone who can't send refunds: the rows as takeOff() leaves them, and its alert
  const orderPay = await paidOrder(db, refused.code, 20_000, paystack.state.nextId++)
  const item = (await db.query(`INSERT INTO stay_order_item (id, organization_id, order_id, booking_id, product_id, supplier_organization_id, product_slug, label, price_basis, on_date, people, units, unit_label, unit_price_pesewas, amount_pesewas, status, status_at, cant_reason)
    SELECT gen_random_uuid(), o.organization_id, o.id, o.booking_id, p.id, p.supplier_organization_id, p.slug, 'Cancel check cake', 'per_group', current_date, 2, 1, '1 cake', 20000, 20000, 'cant', now(), 'stock' FROM stay_order o JOIN booking b ON b.id = o.booking_id JOIN product p ON p.id = $2 WHERE b.code = $1 RETURNING id`, [refused.code, productIds[1]])).rows[0].id
  await db.query('UPDATE booking SET total_pesewas = total_pesewas - 20000, in_stay_pesewas = in_stay_pesewas - 20000 WHERE code = $1', [refused.code])
  await db.query(`INSERT INTO money_attention (id, kind, dedupe_key, booking_code, amount_pesewas, detail) VALUES (gen_random_uuid(), 'refund_not_started', $1, $2, 20000, 'Cancel check')`, [`in_stay_cant:${item}`, refused.code])
  r = await preview(refused)
  check(r.json?.keptPesewas === 45_000 && r.json?.refundPesewas === 20_000 && r.json?.owedAlreadyPesewas === 20_000 && r.json?.perPayment?.length === 1 && r.json.perPayment[0].reference === orderPay, `the terms keep the trip's 450.00 that is in; the order's 200.00 goes back, from its own payment (kept ${r.json?.keptPesewas}, ${JSON.stringify(r.json?.perPayment)})`)
  r = await cancel(refused, 'guest', 20_000)
  const stillAsked = (await db.query(`SELECT count(*)::int AS n FROM money_attention WHERE booking_code = $1 AND status = 'open'`, [refused.code])).rows[0].n
  check(r.status === 200 && await sentFor(orderPay) === 20_000 && await sentFor(refused.reference) === 0 && stillAsked === 0, `cancelled: all of it is sent, and nobody is asked for it again (${r.status}, ${await sentFor(orderPay)}, ${stillAsked} open)`)

  // Two things on one order, GH₵200.00 refused and GH₵300.00 to come; Paystack refused the first refund, so staff sent it again by hand: it never goes a second time
  const itemOn = (code, pesewas, status) => db.query(`INSERT INTO stay_order_item (id, organization_id, order_id, booking_id, product_id, supplier_organization_id, product_slug, label, price_basis, on_date, people, units, unit_label, unit_price_pesewas, amount_pesewas, status, status_at, cant_reason)
    SELECT gen_random_uuid(), o.organization_id, o.id, o.booking_id, p.id, p.supplier_organization_id, p.slug, 'Cancel check item', 'per_group', current_date, 2, 1, '1', $3, $3, $4::text, now(), CASE WHEN $4::text = 'cant' THEN 'stock' END FROM stay_order o JOIN booking b ON b.id = o.booking_id JOIN product p ON p.id = $2 WHERE b.code = $1`, [code, productIds[1], pesewas, status])
  const two = await keepsAll()
  const twoPay = await paidOrder(db, two.code, 50_000, paystack.state.nextId++)
  await itemOn(two.code, 20_000, 'cant')
  await itemOn(two.code, 30_000, 'new')
  await db.query('UPDATE booking SET total_pesewas = total_pesewas - 20000, in_stay_pesewas = in_stay_pesewas - 20000 WHERE code = $1', [two.code])
  await db.query(`INSERT INTO booking_line (id, organization_id, booking_id, product_id, supplier_organization_id, product_slug, label, price_basis, booking_mode, sort_order, day, on_date, start_time, units, amount_pesewas, status, stay_order_id, refund_tiers)
    SELECT gen_random_uuid(), l.organization_id, l.booking_id, l.product_id, l.supplier_organization_id, l.product_slug, 'Cancel check item', l.price_basis, l.booking_mode, 9, 0, l.on_date, '', 1, 30000, 'accepted', (SELECT o.id FROM stay_order o WHERE o.booking_id = l.booking_id), '[{"minDaysBefore": 0, "refundPercent": 0}]' FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 LIMIT 1`, [two.code])
  r = await preview(two)
  check(r.json?.refundPesewas === 20_000 && r.json?.owedAlreadyPesewas === 20_000, `one of two things refused: its 200.00 goes back (${r.json?.refundPesewas}, ${r.json?.owedAlreadyPesewas})`)
  r = await byHand(twoPay, 20_000)
  const afterHand = await preview(two)
  check(r.status === 200 && afterHand.json?.refundPesewas === 0 && afterHand.json?.owedAlreadyPesewas === 0, `sent by hand already: cancelling sends nothing more (${r.status}, ${afterHand.json?.refundPesewas})`)

  // A weather change made it GH₵40.00 cheaper and its refund waits for an owner: the row as applyChange() leaves it
  const cheaper = await keepsAll(b => db.query(`WITH c AS (UPDATE booking SET total_pesewas = total_pesewas - 4000 WHERE code = $1 RETURNING *)
    INSERT INTO weather_change (id, organization_id, booking_id, line_id, kind, status, from_date, from_time, to_date, to_time, to_day, quantity, added_pesewas, refund_pesewas, difference_pesewas, total_before_pesewas, total_after_pesewas, back_pesewas, priced, suppliers, applied_at)
    SELECT gen_random_uuid(), c.organization_id, c.id, l.id, 'next_day', 'applied', c.on_date, '10:00', c.on_date, '14:00', 0, 1, 0, 4000, -4000, c.total_pesewas + 4000, c.total_pesewas, 4000, '{}', '[]', now() FROM c JOIN booking_line l ON l.booking_id = c.id LIMIT 1`, [b.code]))
  r = await preview(cheaper)
  check(r.json?.refundPesewas === 4_000 && r.json?.keptPesewas === 41_000, `40.00 a weather change owes goes back too, from the trip's newest payment (kept ${r.json?.keptPesewas}, refund ${r.json?.refundPesewas})`)
  r = await cancel(cheaper, 'guest', 4_000)
  const marked = (await db.query(`SELECT refund_sent_at IS NOT NULL AS sent FROM weather_change WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [cheaper.code])).rows[0].sent
  check(r.status === 200 && await sentFor(cheaper.reference) === 4_000 && marked, `sent with the cancellation, and the change says so (${r.status}, ${await sentFor(cheaper.reference)}, ${marked})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM weather_change WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking_line WHERE stay_order_id IS NOT NULL AND booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM stay_order_item WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`UPDATE payment SET stay_order_id = NULL WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM stay_order WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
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
