#!/usr/bin/env node
/**
 * Cancelling a booking on credit end to end (#632, D287), against a running
 * server, its database and the stand-in Paystack on port 4010:
 *
 * - by hand (the default): what Finance did by bank can be recorded (#801);
 *   nothing is invoiced; the window says what the
 *   terms keep and that Finance settles it;
 * - with System → Bookings set to invoice it: the charge the terms keep is
 *   invoiced in the same step, replacing the trip's invoice, due by the
 *   booking's own net days from today; refused unless it is the charge staff
 *   saw; it counts against the company's credit, its partners are owed their
 *   part, and it is paid by the invoice's link or by transfer, the booking
 *   staying cancelled;
 * - money in already: Paystack's goes back above the charge, by itself;
 *   transfers above the charge wait for a sys-admin with two-step sign-in to
 *   pay back and record, never more than is owed, reversible;
 * - a checkout opened before the cancellation and paid after it keeps only
 *   the charge;
 * - a full refund charges nothing, voids the invoice and, once the transfer
 *   is paid back, the booking is refunded.
 *
 * Usage: node scripts/credit-cancel-check.mjs http://localhost:3000. Removes
 * what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, fakePaystack, handled, inDays, notify, person, refundNotice, sleep, waitFor } from './lib/money-test.mjs'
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
const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
boss.on('error', () => {})
await boss.start()
const admin = person(H)
const owner = person(H)
const suffix = randomUUID().slice(0, 6)
const codes = new Set()
const eventKeys = []
const userIds = []
let accountId = null
let rulesWas
let ip = 0
const B = '/api/host/senchi'
const STOPS = ['group-transfer-accra-return', 'resort-day-pass-lunch', 'dodi-island-cruise']
const PRICES = [250_000, 600_000, 734_000]
const TOTAL = 1_584_000
const HALF = 792_000

const one = (text, args) => db.query(text, args).then(r => r.rows[0])
const twoStep = on => db.query('UPDATE "user" SET two_factor_enabled = $1 WHERE email = $2', [on, adminEmails.split(',')[0].trim()])
const pdfText = r => (r.text ?? '').replace(/\\\(/g, '(').replace(/\\\)/g, ')')
const view = code => admin('GET', `${B}/bookings/${code}`).then(r => r.json)
const preview = (code, why = 'guest') => admin('GET', `${B}/bookings/${code}/cancel?why=${why}`).then(r => r.json)
const cancel = (code, body) => admin('POST', `${B}/bookings/${code}/cancel`, { why: 'guest', expectRefundPesewas: 0, ...body })
const transfer = (code, amountPesewas, reference) => admin('POST', `${B}/bookings/${code}/transfers`, { amountPesewas, receivedOn: inDays(0), reference, seen: true })
const payback = (code, body, who = admin) => who('POST', `${B}/bookings/${code}/paybacks`, { amountPesewas: 1, sentOn: inDays(0), reference: 'GCB OUT 1', sent: true, ...body })

/** Runs the five-minute payment sweep now and waits for it */
async function sweep() {
  const id = await boss.send('payments.event-sweep', {})
  await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [id]))?.state, s => s === 'completed' || s === 'failed')
}

/** The month's totals for this occasion, as Reports shows them and Finance copies them (#726) */
const totals = async (month = inDays(0).slice(0, 7)) => ((await admin('GET', `${B}/reports/monthly?from=${month}&to=${month}`)).json?.rows ?? []).find(x => x.theme === 'team-day-out') ?? { bookings: 0, guests: 0, takingsPesewas: 0, transfersPesewas: 0, refundsPesewas: 0, feesPesewas: 0, taxesPesewas: 0, keptPesewas: 0 }
const change = (now, was) => Object.fromEntries(['bookings', 'guests', 'takingsPesewas', 'transfersPesewas', 'refundsPesewas', 'feesPesewas', 'taxesPesewas', 'keptPesewas'].map(k => [k.replace('Pesewas', ''), now[k] - was[k]]))

/** A team day-out on credit, 10 days ahead on a half-back term (so its terms keep half), due 30 days after it; returns its code, link and invoice */
async function onCredit() {
  const b = (await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), theme: 'team-day-out', date: inDays(40), guests: 20, contact: { name: 'Credit cancel guest', email: 'credit-cancel@example.com' }, acceptTerms: true }, `10.95.0.${++ip}`)).json
  codes.add(b.code)
  await admin('POST', `${B}/bookings/${b.code}/company`, { accountId })
  await admin('POST', `${B}/bookings/${b.code}/quote`, { lines: STOPS.map((p, i) => ({ product: p, amountPesewas: PRICES[i] })), validUntil: inDays(7) })
  const inv = (await admin('POST', `${B}/bookings/${b.code}/invoices`, { po: 'PO 632' })).json?.number
  const r = await admin('POST', `${B}/bookings/${b.code}/credit`, { confirm: true, expectPesewas: TOTAL })
  if (r.status !== 200) throw new Error(`not on credit: ${r.status} ${r.json?.statusMessage}`)
  await db.query(`UPDATE booking SET on_date = $2, credit_due_on = $3, balance_due_date = $3, policy = jsonb_set(coalesce(policy, '{}'::jsonb), '{refundTiers}', '[{"minDaysBefore": 14, "refundPercent": 100}, {"minDaysBefore": 7, "refundPercent": 50}]') WHERE code = $1`, [b.code, inDays(10), inDays(40)])
  await db.query('UPDATE booking_line SET refund_tiers = NULL, on_date = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)', [b.code, inDays(10)])
  // The seeds' stops are drafts, so nobody supplies them yet: the cruise is given to its partner at GH₵350 a person, as a published one would be
  await db.query(`UPDATE booking_line SET product_id = p.id, supplier_organization_id = p.supplier_organization_id, unit_net_pesewas = 35000, units = 20 FROM product p WHERE p.slug = 'dodi-island-cruise' AND booking_line.product_slug = p.slug AND booking_line.booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])
  return { ...b, inv }
}
/** Paystack takes a charge and tells the server */
async function paid(reference, amount, paidAt) {
  const id = paystack.state.nextId++
  paystack.state.charges.set(reference, { amount, status: 'success', id, ...(paidAt ? { paidAt } : {}) })
  await notify(H, sk, 'charge.success', { id, reference, amount, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
}
/** The stand-in's refunds of this payment, told back to the server as processed */
async function refundsDone(code) {
  const rows = (await db.query(`SELECT r.paystack_refund_id AS id, r.amount_pesewas + r.rounded_up_pesewas AS amount, p.reference FROM payment_refund r JOIN payment p ON p.id = r.payment_id JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.status = 'pending' AND r.paystack_refund_id IS NOT NULL`, [code])).rows
  for (const r of rows) {
    eventKeys.push((await refundNotice(H, sk, db, 'refund.processed', { reference: r.reference, amount: r.amount })).key)
  }
  return rows.map(r => r.amount)
}

try {
  const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`))?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const email = `credit-cancel-${suffix}@example.com`
  const password = `Cc-${suffix}-Passw0rd!`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: 'Credit cancel owner', role: 'user' })
  const ownerId = (await one('UPDATE "user" SET email_verified = true, two_factor_enabled = false WHERE email = $1 RETURNING id', [email])).id
  userIds.push(ownerId)
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'owner', now())`, [randomUUID(), host, ownerId])
  r = await owner('POST', '/api/auth/sign-in/email', { email, password }, '10.95.1.1')
  if (r.status !== 200) throw new Error(`owner sign-in returned ${r.status}`)
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE id = $1', [ownerId])
  await twoStep(true)
  accountId = (await admin('POST', `${B}/companies`, { name: `Credit Cancel ${suffix} Ltd`, tin: 'C0012345678' })).json?.id
  await admin('PUT', `${B}/companies/${accountId}/credit`, { credit: { days: 30, limitPesewas: 10_000_000 } })
  rulesWas = (await one(`SELECT value FROM platform_setting WHERE key = 'rules.companies'`))?.value ?? null
  if (rulesWas?.cancelCharge) await db.query(`UPDATE platform_setting SET value = value - 'cancelCharge' WHERE key = 'rules.companies'`)
  await sleep(16_000) // a process keeps its rules 15 seconds

  console.log('== by hand, as built (the default)')
  const hand = await onCredit()
  let p = await preview(hand.code)
  check(p?.credit?.mode === 'by_hand' && p.credit.chargePesewas === HALF && p.refundPesewas === 0, `the window says the terms keep GH₵7,920 and Finance settles it (${JSON.stringify(p?.credit)})`)
  r = await cancel(hand.code)
  let s = await view(hand.code)
  check(r.status === 200 && s.status === 'cancelled' && s.credit?.chargePesewas == null && s.invoices.length === 1 && s.invoices[0].paid.state === 'ended', `cancelled; no charge is invoiced, and the trip's invoice says the booking ended (${r.status}, ${s.invoices?.[0]?.paid?.state})`)

  const hand2 = await onCredit()
  await transfer(hand2.code, 1_000_000, 'GCB IN 0')
  const handPay = await admin('POST', `/api/bookings/${hand2.code}/pay`, { token: hand2.token }, `10.95.2.${++ip}`)
  await paid(handPay.json.reference, 584_000)
  p = await preview(hand2.code)
  check(p?.refundPesewas === 0 && p.credit.backPesewas === TOTAL - HALF && p.credit.leftPesewas === 0, `by bank and by card: Finance is told all that is over, GH₵7,920, not only the transfers above the charge (${p?.credit?.backPesewas})`)
  r = await cancel(hand2.code, { why: 'full_refund', reason: 'The boat operator stopped the day', expectRefundPesewas: 584_000 })
  await refundsDone(hand2.code)
  s = await view(hand2.code)
  check(r.status === 200 && s.status === 'cancelled' && s.credit.backPesewas === 0, `and by hand, its card payment gone back and GH₵10,000 still in by bank: cancelled, not refunded (#801) (${s.status})`)
  // An open alert to pay the company back isn't lost when Finance settles the cancellation by hand (#926)
  const handOver = await onCredit()
  await transfer(handOver.code, TOTAL, 'GCB OVER 0')
  await db.query(`UPDATE booking SET total_pesewas = total_pesewas - 50000, updated_at = now() - interval '11 minutes' WHERE code = $1`, [handOver.code])
  await sweep()
  p = await preview(handOver.code)
  r = await cancel(handOver.code, { expectRefundPesewas: p.refundPesewas })
  const handAlerts = (await db.query(`SELECT split_part(dedupe_key, ':', 1) AS key, amount_pesewas AS n FROM money_attention WHERE booking_code = $1 AND status = 'open'`, [handOver.code])).rows
  check(r.status === 200 && p.credit.backPesewas > 50_000 && handAlerts.length === 1 && handAlerts[0].key === 'transfer_back_by_hand' && handAlerts[0].n === p.credit.backPesewas, `by hand, with an alert open to pay the company back: one alert, for all its terms send back (${r.status}, ${JSON.stringify(handAlerts)}, ${p?.credit?.backPesewas})`)
  // What Finance did by bank on those is recorded, so the month's totals are right (#801, D369); the app never says how much
  const hand0 = await totals()
  r = await transfer(hand.code, TOTAL + 1, 'GCB CHG 1')
  check(r.status === 409 && /more than the trip had left to pay \(GH₵15,840\.00\)/.test(r.text), `settled by hand, a charge paid by bank is never more than the trip cost (${r.status} ${r.json?.statusMessage})`)
  r = await payback(hand.code, { amountPesewas: 100 })
  check(r.status === 409 && /no bank transfer to pay back/.test(r.text), `nothing in by bank, so nothing to pay back (${r.status})`)
  r = await transfer(hand.code, HALF, 'GCB CHG 1')
  s = await view(hand.code)
  let byHand = change(await totals(), hand0)
  check(r.status === 200 && s.status === 'cancelled' && s.credit.byHand?.backPesewas === HALF && s.credit.leftPesewas === 0 && byHand.takings === HALF && byHand.transfers === HALF && byHand.fees === 0, `the charge the company paid by bank is recorded, and in Takings (${r.status}, ${s.status}, ${byHand.takings})`)
  check(!(await one('SELECT 1 FROM money_attention WHERE dedupe_key = $1', [`transfer_back:${hand.code}`])), 'and nobody is asked to pay it back')
  s = await view(hand2.code)
  check(s.credit.byHand?.backPesewas === 1_000_000 && s.credit.backPesewas === 0, `the card says what the company has in by bank, not what is owed (${JSON.stringify(s.credit.byHand)})`)
  await twoStep(false)
  r = await payback(hand2.code, { amountPesewas: 208_000, reference: 'GCB OUT 801' })
  await twoStep(true)
  check(r.status === 403 && /two-step/i.test(r.text) && (await payback(hand2.code, { amountPesewas: 208_000 }, owner)).status === 403, `a payback only by a sys-admin with two-step sign-in (${r.status})`)
  r = await payback(hand2.code, { amountPesewas: 1_000_001, reference: 'GCB OUT 801' })
  check(r.status === 409 && /more than the company has in by bank \(GH₵10,000\.00\)/.test(r.text), `never more than came by bank (${r.status} ${r.json?.statusMessage})`)
  r = await payback(hand2.code, { amountPesewas: 208_000, reference: 'GCB OUT 801' })
  byHand = change(await totals(), hand0)
  check(r.status === 200 && byHand.refunds === 208_000 && byHand.kept === HALF - 208_000, `what Finance paid back is recorded, and in Refunds (${r.status}, ${byHand.refunds}, kept ${byHand.kept})`)
  const again = await Promise.all([payback(hand2.code, { amountPesewas: 208_000, reference: 'gcb out 801' }), payback(hand2.code, { amountPesewas: 208_000, reference: 'GCB OUT 801' })])
  check(again.every(x => x.status === 409 && /recorded already/.test(x.text)) && change(await totals(), hand0).refunds === 208_000, `the same payback again, twice at once, is refused (${again.map(x => x.status)})`)
  r = await transfer(hand.code, HALF, 'GCB CHG 1')
  check(r.status === 409, `nor the same charge (${r.status})`)
  r = await payback(hand.code, { amountPesewas: HALF, reference: 'GCB OUT 802' })
  const allBack = (await view(hand.code)).status
  // A charge that arrives after all: cancelled again; reversed as a mistake: refunded again, as nothing is in
  const lateOne = await transfer(hand.code, 50_000, 'GCB CHG 2')
  const withCharge = (await view(hand.code)).status
  const undo = await admin('POST', `${B}/transfers/${(await view(hand.code)).credit.transfers.find(t => t.reference === 'GCB CHG 2').id}/reverse`, { reason: 'Recorded on the wrong booking' })
  check(lateOne.status === 200 && withCharge === 'cancelled' && undo.status === 200 && (await view(hand.code)).status === 'refunded', `a charge on a refunded one makes it cancelled, and reversing it refunded again (${withCharge}, ${(await view(hand.code)).status})`)
  const wrong = (await view(hand.code)).credit.transfers.find(t => t.direction === 'out')
  await admin('POST', `${B}/transfers/${wrong.id}/reverse`, { reason: 'Recorded on the wrong booking' })
  s = await view(hand.code)
  check(r.status === 200 && allBack === 'refunded' && s.status === 'cancelled' && s.credit.byHand.backPesewas === HALF, `all of it paid back: refunded; that entry reversed: cancelled again, with the money in (${allBack}, ${s.status})`)
  console.log('== the partners\' and host\'s shares of a charge paid by bank (#921)')
  const stopsOf = async code => (await db.query(`SELECT i.amount_pesewas AS n, p.code, p.status FROM payout_item i JOIN payout p ON p.id = i.payout_id JOIN booking_line l ON l.id = i.booking_line_id JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [code])).rows
  const build = () => admin('POST', '/api/host/senchi/payouts/build')
  const shares = (code, on, who = admin) => who('POST', `${B}/bookings/${code}/charge-shares`, { on })
  const withShares = (code, amountPesewas, reference, on) => admin('POST', `${B}/bookings/${code}/transfers`, { amountPesewas, receivedOn: inDays(0), reference, seen: true, shares: on })
  const sh = await onCredit()
  await cancel(sh.code)
  s = await view(sh.code)
  let sc = s.credit.byHand?.shares
  check(sc?.listed === false && sc.startsOn === true && sc.partners.length === 1 && sc.partners[0].amountPesewas === 350_000 && !sc.payouts.length, `the card shows the partner's GH₵3,500 beside a tick that starts on (${JSON.stringify(sc)})`)
  r = await shares(sh.code, true)
  check(r.status === 409 && /Record the charge first/.test(r.text), `nothing in by bank yet, so nothing to share (${r.status})`)
  await transfer(sh.code, HALF, 'GCB CHG 921')
  await build()
  check((await stopsOf(sh.code)).length === 0 && (await view(sh.code)).credit.byHand.shares.listed === false, 'recorded without the tick: no share joins the list, as for every charge recorded before')
  r = await shares(sh.code, true, owner)
  await twoStep(false)
  const noStep = await shares(sh.code, true)
  await twoStep(true)
  check(r.status === 403 && noStep.status === 403 && /two-step/i.test(noStep.text), `only a sys-admin with two-step sign-in puts them on (${r.status}, ${noStep.status})`)
  r = await shares(sh.code, true)
  const offAgain = await shares(sh.code, false)
  await build()
  check(r.status === 200 && offAgain.status === 200 && (await stopsOf(sh.code)).length === 0, `put on, and taken off before the list was built: nothing joins (${r.status}, ${offAgain.status})`)
  const owedWas = (await totals(inDays(10).slice(0, 7))).partnersOwedPesewas ?? 0
  await Promise.all([shares(sh.code, true), shares(sh.code, true)])
  await Promise.all([build(), build()])
  let on = await stopsOf(sh.code)
  const owedNow = (await totals(inDays(10).slice(0, 7))).partnersOwedPesewas ?? 0
  check(on.length === 1 && on[0].n === 350_000 && owedNow - owedWas === 350_000, `on the list once, GH₵3,500, and in the month's Partners owed (${JSON.stringify(on)}, ${owedNow - owedWas})`)
  sc = (await view(sh.code)).credit.byHand.shares
  check(sc.listed && sc.payouts[0]?.code === on[0]?.code && sc.payouts[0].open && sc.partners.length === 0, `the card names the payout (${JSON.stringify(sc)})`)
  const tick = await onCredit()
  await cancel(tick.code)
  r = await withShares(tick.code, HALF, 'GCB CHG 922', true)
  sc = (await view(tick.code)).credit.byHand.shares
  await payback(tick.code, { amountPesewas: HALF, reference: 'GCB OUT 922' })
  await build()
  check(r.status === 200 && sc.listed === true && (await stopsOf(tick.code)).length === 0 && (await view(tick.code)).credit.byHand?.shares?.listed === false, `with the tick it is on the list; all of it paid back, nothing joins and it is asked again (${r.status}, ${sc.listed})`)
  // The money was in before the cancellation, so there is no transfer left to tick
  const paidFirst = await onCredit()
  await transfer(paidFirst.code, HALF, 'GCB IN 923')
  r = await shares(paidFirst.code, true)
  await cancel(paidFirst.code)
  const put = await shares(paidFirst.code, true)
  await build()
  on = await stopsOf(paidFirst.code)
  check(r.status === 409 && put.status === 200 && on.length === 1 && on[0].n === 350_000, `in before the cancellation: refused while the trip stands, then put on by itself (${r.status}, ${put.status}, ${on.length})`)
  // Both are on the partner's one payout. A tick that was wrong comes off it, and the other booking's stop stays
  const poOf = async code => (await db.query('SELECT amount_pesewas AS n, status, (SELECT count(*)::int FROM payout_item i WHERE i.payout_id = p.id) AS items FROM payout p WHERE code = $1', [code])).rows[0]
  const poWas = await poOf(on[0].code)
  r = await shares(sh.code, false)
  let poNow = await poOf(on[0].code)
  check(r.status === 200 && (await stopsOf(sh.code)).length === 0 && poWas.n - poNow.n === 350_000 && poWas.items - poNow.items === 1 && (await stopsOf(paidFirst.code)).length === 1, `a wrong tick comes off the payout before it is paid, and nothing else does (${r.status}, ${poWas.n} → ${poNow.n})`)
  // The first part's shares were paid by hand, so the second part doesn't ask to list them again
  check((await view(sh.code)).credit.byHand.shares.startsOn === false, 'once some of the charge is in, the tick starts off: whoever recorded it has answered')
  // The money it was listed for never came: the transfer is reversed, by itself off the payout too
  const wasIn = (await view(paidFirst.code)).credit.transfers.find(t => t.reference === 'GCB IN 923')
  r = await admin('POST', `${B}/transfers/${wasIn.id}/reverse`, { reason: 'Recorded on the wrong booking' })
  poNow = await poOf(on[0].code)
  check(r.status === 200 && (await stopsOf(paidFirst.code)).length === 0 && poWas.n - poNow.n === 700_000, `its transfer reversed after the list was built: the share comes off too (${r.status}, ${poNow.n})`)
  // Everything had gone back, so it is refunded; a charge that comes after all still offers the tick
  await db.query(`UPDATE booking SET status = 'refunded' WHERE code = $1`, [paidFirst.code])
  sc = (await view(paidFirst.code)).credit.byHand.shares
  r = await withShares(paidFirst.code, 500_000, 'GCB CHG 924', true)
  await build()
  on = await stopsOf(paidFirst.code)
  check(sc.partners[0]?.amountPesewas === 350_000 && sc.startsOn && r.status === 200 && on.length === 1, `a refunded one offers it too when a charge comes (${JSON.stringify(sc.partners)}, ${on.length})`)
  // Paid: it can't come off, and the card says so
  await db.query(`UPDATE payout SET status = 'paid', method = 'manual', reference = 'MM 921', paid_at = now() WHERE code = $1`, [on[0].code])
  r = await shares(paidFirst.code, false)
  check(r.status === 409 && r.text.includes(on[0].code) && /sent or paid/.test(r.text) && (await view(paidFirst.code)).credit.byHand.shares.payouts[0].open === false && (await stopsOf(paidFirst.code)).length === 1, `once paid it can't (${r.status} ${r.json?.statusMessage})`)
  const audits = async code => (await db.query(`SELECT action FROM audit_log WHERE target_id = $1 AND action LIKE 'booking.charge_shares%' ORDER BY created_at`, [code])).rows.map(x => x.action.split('_').pop()).join()
  check(await audits(sh.code) === 'listed,off,listed,off' && await audits(tick.code) === 'listed,off' && await audits(paidFirst.code) === 'listed,off,listed', `each change once in the history, the ones nobody asked for too (${await audits(tick.code)})`)

  // A partner's no there: the notice names the transfer Finance has to pay back, never "Nothing had been paid" (#847)
  const q = await onCredit()
  await transfer(q.code, 300_000, 'GCB IN 847')
  await db.query(`UPDATE booking SET status = 'awaiting_partner' WHERE code = $1`, [q.code])
  await db.query(`UPDATE booking_line SET status = 'requested', partner_due_at = now() + interval '1 day' WHERE product_slug = 'dodi-island-cruise' AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [q.code])
  r = await admin('POST', `${B}/bookings/${q.code}/lines/dodi-island-cruise/answer`, { answer: 'decline' })
  const said = (await one('SELECT detail FROM money_attention WHERE dedupe_key = $1', [`partner_declined:${q.code}`]))?.detail ?? ''
  check(r.status === 200 && /GH₵3000\.00 had come by bank transfer/.test(said) && !/Nothing had been paid/.test(said), `a partner's no on one settled by hand says what came by bank (${r.status}: ${said.slice(-110)})`)
  // The server stopped before saying so: the sweep says it, once, with that money
  await db.query(`UPDATE booking SET cancelled_at = now() - interval '11 minutes' WHERE code = $1`, [q.code])
  await db.query('DELETE FROM money_attention WHERE dedupe_key = $1', [`partner_declined:${q.code}`])
  await sweep()
  const later = (await db.query('SELECT kind, detail FROM money_attention WHERE booking_code = $1 AND status = $2', [q.code, 'open'])).rows
  check(later.length === 1 && later[0].kind === 'partner_declined' && /GH₵3000\.00 had come by bank transfer/.test(later[0].detail), `and when a stop kept it from Josh, the sweep says it (${later.map(x => x.kind)})`)

  await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('rules.companies', '{"cancelCharge": "invoice", "bankShares": "off"}', now()) ON CONFLICT (key) DO UPDATE SET value = platform_setting.value || '{"cancelCharge": "invoice", "bankShares": "off"}'`)
  await sleep(16_000)
  check((await view(hand.code)).credit.byHand?.shares?.startsOn === false, 'System → Bookings can have the tick start off (#921)')

  console.log('== nothing paid: the charge is invoiced')
  const a = await onCredit()
  p = await preview(a.code)
  check(p?.credit?.mode === 'invoice' && p.credit.chargePesewas === HALF && p.credit.leftPesewas === HALF && p.credit.backPesewas === 0 && p.credit.dueOn === inDays(30), `the window: GH₵7,920, all of it left, by 30 days from today (${JSON.stringify(p?.credit)})`)
  r = await cancel(a.code)
  check(r.status === 409 && (await view(a.code)).status === 'confirmed', `without the charge staff saw, nothing is cancelled (${r.status} ${r.json?.statusMessage})`)
  r = await cancel(a.code, { expectChargePesewas: HALF - 1 })
  check(r.status === 409, `nor with another one (${r.status})`)
  r = await cancel(a.code, { expectChargePesewas: HALF })
  s = await view(a.code)
  const inv = s.invoices?.find(i => i.status === 'issued')
  const was = s.invoices?.find(i => i.number === a.inv)
  check(r.status === 200 && s.status === 'cancelled' && inv?.totalPesewas === HALF && inv.po === 'PO 632' && inv.paid.state === 'unpaid' && inv.paid.leftPesewas === HALF && r.json.invoice === inv.number, `cancelled; ${inv?.number} is for GH₵7,920, unpaid, with their PO number (${r.status} ${inv?.totalPesewas})`)
  check(was?.status === 'void' && was.replacedBy === inv?.number && was.voidReason === 'Replaced: the booking was cancelled.', `it replaces ${a.inv}, now void (${was?.status}, ${was?.voidReason})`)
  check(s.credit?.chargePesewas === HALF && s.credit.leftPesewas === HALF && s.credit.dueOn === inDays(30) && !s.credit.overdue, `the Company card: the charge, what is left and its day (${JSON.stringify({ ...s.credit, transfers: undefined })})`)
  let pdf = pdfText(await admin('GET', `${B}/invoices/${inv.number}`))
  check(pdf.includes('Cancellation charge') && pdf.includes('7,920.00') && pdf.includes(`due in full by ${inDays(30)}`) && pdf.includes('Left to pay: GHS 7,920.00') && pdf.includes('Pay by mobile money or card at:') && !pdf.includes('Resort day pass'), 'the PDF bills the charge, not the trip, with the pay link')
  let co = (await admin('GET', `${B}/companies/${accountId}`)).json
  check(co.credit?.owedPesewas === HALF, `it counts against the company's credit (${co.credit?.owedPesewas})`)
  r = await admin('POST', `${B}/bookings/${a.code}/credit`, { confirm: true, expectPesewas: TOTAL })
  check(r.status === 409, `and can't go on credit again (${r.status})`)
  await admin('POST', '/api/host/senchi/payouts/build')
  const owed = await one(`SELECT count(*)::int AS n, coalesce(sum(i.amount_pesewas), 0)::int AS pesewas FROM payout_item i JOIN booking_line l ON l.id = i.booking_line_id JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND i.kind = 'late_cancel'`, [a.code])
  const handOwed = await one(`SELECT count(*)::int AS n FROM payout_item i JOIN booking_line l ON l.id = i.booking_line_id JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [hand.code])
  check(owed.n === 1 && owed.pesewas === 350_000 && handOwed.n === 0, `its partner is owed what its terms keep, half of GH₵7,000 (${owed.pesewas}; ${handOwed.n} stops on the one settled by hand)`)

  console.log('== paying the charge')
  r = await transfer(a.code, TOTAL + 1, 'GCB IN 1')
  check(r.status === 409 && /more than the trip had left to pay \(GH₵15,840\.00\)/.test(r.text), `never more than the trip had left (${r.status})`)
  r = await transfer(a.code, 200_000, 'GCB IN 1')
  check(r.status === 200 && r.json.leftPesewas === HALF - 200_000 && !r.json.paid, `GH₵2,000 by transfer: GH₵5,920 left (${r.json?.leftPesewas})`)
  const pay = await admin('POST', `/api/bookings/${a.code}/pay`, { token: a.token }, `10.95.2.${++ip}`)
  check(pay.status === 200 && pay.json.amountPesewas === HALF - 200_000, `the invoice's link asks for the rest (${pay.json?.amountPesewas})`)
  await paid(pay.json.reference, pay.json.amountPesewas)
  s = await view(a.code)
  check(s.status === 'cancelled' && s.invoices.find(i => i.number === inv.number).paid.state === 'paid' && s.credit.leftPesewas === 0 && s.refundedPesewas === 0 && s.refundPendingPesewas === 0, `paid: the invoice says so, nothing is refunded, and the booking stays cancelled (${s.status}, ${s.invoices.find(i => i.number === inv.number)?.paid?.state})`)
  r = await admin('POST', `/api/bookings/${a.code}/pay`, { token: a.token }, `10.95.2.${++ip}`)
  check(r.status === 409, `nothing more to pay (${r.status})`)
  co = (await admin('GET', `${B}/companies/${accountId}`)).json
  check(co.credit?.owedPesewas === 0, `the company owes nothing now (${co.credit?.owedPesewas})`)

  console.log('== a checkout opened before the cancellation, paid after it')
  const b = await onCredit()
  const early = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.95.2.${++ip}`)
  await cancel(b.code, { expectChargePesewas: HALF })
  // The payer comes back to the page as Paystack's notice lands: both settle the same payment, and its part goes back once
  await Promise.all([paid(early.json.reference, TOTAL), ...[1, 2, 3].map(() => admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}&check=1`, undefined, `10.95.3.${++ip}`))])
  await sleep(4000)
  let backs = await refundsDone(b.code)
  const receipt = await one(`SELECT count(*)::int AS n FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1`, [b.code])
  check(receipt.n === 1, `one refund for it, however many times it is settled (${receipt.n})`)
  s = await view(b.code)
  check(early.json.amountPesewas === TOTAL && backs.join() === String(TOTAL - HALF) && s.status === 'cancelled' && s.credit.leftPesewas === 0, `GH₵15,840 came in for a charge of GH₵7,920: the other GH₵7,920 went back (${backs}, ${s.status})`)

  // The same, when only 30 pesewas of it are over and small ones are left for a person (#981, D390): raised once, and the notice isn't tried again
  const t = await onCredit()
  const tIn = await transfer(t.code, HALF - 30, 'GCB IN 982')
  const tPay = await admin('POST', `/api/bookings/${t.code}/pay`, { token: t.token }, `10.95.2.${++ip}`)
  await admin('POST', `${B}/transfers/${(await view(t.code)).credit.transfers[0].id}/reverse`, { reason: 'Recorded on the wrong booking' })
  await cancel(t.code, { expectChargePesewas: HALF })
  await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('rules.refunds', '{"small": "by_hand"}', now()) ON CONFLICT (key) DO UPDATE SET value = excluded.value`)
  try { await paid(tPay.json.reference, HALF + 30) }
  finally { await db.query(`DELETE FROM platform_setting WHERE key = 'rules.refunds'`) }
  // Read again as a person opening the page would: nothing starts another
  await admin('GET', `/api/bookings/${t.code}?token=${encodeURIComponent(t.token)}&check=1`, undefined, `10.95.3.${++ip}`)
  const tRows = (await db.query(`SELECT r.amount_pesewas AS owed, r.status FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1`, [t.code])).rows
  const tItems = (await db.query(`SELECT kind, detail FROM money_attention WHERE booking_code = $1 AND status = 'open'`, [t.code])).rows
  const tNote = await one(`SELECT state, note FROM payment_event WHERE event_key = $1`, [eventKeys.at(-1)])
  check(tIn.status === 200 && tPay.json?.amountPesewas === HALF + 30 && tRows.length === 1 && tRows[0].owed === 30 && tRows[0].status === 'failed' && tNote.state === 'processed' && /see card 8/.test(tNote.note) && tItems.length === 1 && /by mobile money/.test(tItems[0].detail), `0.30 over: one failed refund, one item, and the notice is done (${JSON.stringify(tRows)}, ${tNote.state} "${tNote.note}", ${tItems.map(x => x.kind)})`)

  console.log('== money in already: Paystack goes back first, then transfers')
  const c = await onCredit()
  const month0 = await totals()
  await transfer(c.code, 1_000_000, 'GCB IN 1')
  await admin('POST', `${B}/transfers/${(await view(c.code)).credit.transfers[0].id}/reverse`, { reason: 'Recorded on the wrong booking' })
  let moved = change(await totals(), month0)
  check(Object.values(moved).every(n => n === 0), `a transfer in, reversed: the month's totals are as they were, its booking not counted (#726: ${JSON.stringify(moved)})`)
  await transfer(c.code, 1_000_000, 'GCB IN 2')
  // Home has the same money as Reports (#802, D370)
  const monthStart = `${inDays(0).slice(0, 7)}-01`
  const takings = (await admin('GET', `${B}/reports/monthly?from=${inDays(0).slice(0, 7)}&to=${inDays(0).slice(0, 7)}`)).json.rows.find(x => x.theme === 'all').takingsPesewas
  const home = (await admin('GET', `${B}/home?from=${monthStart}&to=${inDays(0)}&period=daily`)).json
  check(home.collected.pesewas === takings && takings >= 1_000_000 && home.series.reduce((n, x) => n + x.pesewas, 0) === takings, `Home's Money collected this month is Reports' Takings, the transfer included, and the chart adds up to it (${home.collected.pesewas}, ${takings})`)
  const platform = async () => (await admin('GET', `/api/admin/platform/home?from=${monthStart}&to=${inDays(0)}&period=daily`)).json
  const ours = await platform()
  const banked = (await one(`SELECT coalesce(sum(amount_pesewas), 0)::int AS n FROM bank_transfer WHERE status = 'received' AND direction = 'in' AND received_on >= $1::date`, [monthStart])).n
  const card = (await one(`SELECT coalesce(sum(amount_pesewas), 0)::int AS n FROM payment WHERE status = 'success' AND paid_at >= $1::date`, [monthStart])).n
  check(ours.collected.pesewas === banked + card && banked >= 1_000_000, `82Brands' Home counts it too, across hosts (${ours.collected.pesewas})`)
  // The trip has only the transfer so far, and its partner stop sold for GH₵7,340 costs GH₵7,000: its margin is dated by the transfer
  await db.query(`UPDATE bank_transfer SET received_on = received_on - 400 WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'received'`, [c.code])
  const without = await platform()
  await db.query(`UPDATE bank_transfer SET received_on = received_on + 400 WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'received'`, [c.code])
  check(ours.margin.pesewas - without.margin.pesewas === 34_000, `a trip paid only by bank has its margin, on the day the transfer came (${ours.margin.pesewas - without.margin.pesewas})`)
  moved = change(await totals(), month0)
  check(moved.bookings === 1 && moved.guests === 20 && moved.takings === 1_000_000 && moved.transfers === 1_000_000 && moved.fees === 0 && moved.kept === 1_000_000, `the month's totals count the transfer, with no Paystack fee on it (#726: ${JSON.stringify(moved)})`)
  const rest = await admin('POST', `/api/bookings/${c.code}/pay`, { token: c.token }, `10.95.2.${++ip}`)
  await paid(rest.json.reference, 584_000)
  p = await preview(c.code)
  check(p?.status === 'paid' && p.refundPesewas === 584_000 && p.credit.backPesewas === 1_000_000 - HALF && p.credit.leftPesewas === 0, `GH₵10,000 by bank and GH₵5,840 by card: the card's goes back, and GH₵2,080 by bank (${p?.refundPesewas}, ${p?.credit?.backPesewas})`)
  r = await cancel(c.code, { expectRefundPesewas: 584_000, expectChargePesewas: HALF })
  backs = await refundsDone(c.code)
  s = await view(c.code)
  check(r.status === 200 && backs.join() === '584000' && s.status === 'cancelled' && s.credit.backPesewas === 208_000 && s.invoices.find(i => i.status === 'issued')?.paid.state === 'paid', `refunded by Paystack; still cancelled, not refunded, with GH₵2,080 to pay back; the charge is paid (${backs}, ${s.status}, ${s.credit?.backPesewas})`)
  const raised = () => one(`SELECT status, amount_pesewas AS n FROM money_attention WHERE dedupe_key = $1`, [`transfer_back:${c.code}`])
  let note = await raised()
  check(note?.status === 'open' && note.n === 208_000, `what needs Josh lists it (${JSON.stringify(note)})`)
  // The server stopped after the cancellation and before telling Josh (#847): the five-minute sweep does, once, and leaves one a person has closed
  const age = () => db.query(`UPDATE booking SET updated_at = now() - interval '11 minutes', cancelled_at = now() - interval '11 minutes' WHERE code = $1`, [c.code]).then(() => db.query(`UPDATE bank_transfer SET recorded_at = now() - interval '12 minutes' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [c.code]))
  await age()
  await db.query('DELETE FROM money_attention WHERE dedupe_key = $1', [`transfer_back:${c.code}`])
  await sweep()
  note = await raised()
  check(note?.status === 'open' && note.n === 208_000, `a stop kept that from Josh: the sweep raises it (${JSON.stringify(note)})`)
  await db.query(`UPDATE money_attention SET status = 'resolved', resolved_at = now() WHERE dedupe_key = $1`, [`transfer_back:${c.code}`])
  await sweep()
  check((await raised())?.status === 'resolved', 'one a person marked resolved isn\'t raised again and again')
  await db.query(`UPDATE money_attention SET status = 'open', resolved_at = NULL WHERE dedupe_key = $1`, [`transfer_back:${c.code}`])
  r = await payback(c.code, { amountPesewas: 208_000 }, owner)
  check(r.status === 403 && /Only 82Brands/.test(r.text), `a host's owner can't record a payback (${r.status})`)
  await twoStep(false)
  r = await payback(c.code, { amountPesewas: 208_000 })
  check(r.status === 403 && /two-step/i.test(r.text), `nor a sys-admin without two-step sign-in (${r.status})`)
  await twoStep(true)
  r = await payback(c.code, { amountPesewas: 208_001 })
  check(r.status === 409 && /more than is to be paid back \(GH₵2,080\.00\)/.test(r.text), `never more than is owed back (${r.status})`)
  r = await payback(c.code, { amountPesewas: 208_000, sent: undefined })
  check(r.status === 400, `only with the tick that it was sent (${r.status})`)
  const both = await Promise.all([payback(c.code, { amountPesewas: 208_000 }), payback(c.code, { amountPesewas: 208_000 })])
  s = await view(c.code)
  check(both.map(x => x.status).sort().join() === '200,409' && s.credit.backPesewas === 0 && s.credit.leftPesewas === 0, `two at once record one; nothing left to pay back, and the charge is still paid (${both.map(x => x.status)}, ${s.credit?.backPesewas})`)
  note = await raised()
  check(note?.status === 'resolved', `and it leaves the list (${note?.status})`)
  const into = s.credit.transfers.find(t => t.direction === 'in' && t.status === 'received')
  const out = s.credit.transfers.find(t => t.direction === 'out')
  r = await admin('POST', `${B}/transfers/${out.id}/reverse`, { reason: 'The bank sent it back' })
  s = await view(c.code)
  check(r.status === 200 && s.credit.backPesewas === 208_000 && s.status === 'cancelled', `a payback reversed is owed again (${s.credit?.backPesewas})`)
  await payback(c.code, { amountPesewas: 208_000 })
  const all = await one(`SELECT string_agg(action, ',' ORDER BY created_at) AS a FROM audit_log WHERE target_id = $1 AND action IN ('booking.transfer_paid_back', 'booking.transfer_reversed')`, [c.code])
  check(all.a === 'booking.transfer_reversed,booking.transfer_paid_back,booking.transfer_reversed,booking.transfer_paid_back', `each step is in the history (${all.a})`)

  // In by bank GH₵10,000 and by card GH₵5,840; back by card GH₵5,840 and by bank GH₵2,080, the payback the bank returned counted nowhere (#726)
  await db.query(`UPDATE booking SET tax_breakdown = '{"taxes":[{"amountPesewas":158400}]}' WHERE code = $1`, [c.code])
  moved = change(await totals(), month0)
  check(moved.takings === 1_584_000 && moved.transfers === 1_000_000 && moved.refunds === 792_000, `the month: GH₵15,840 in, GH₵10,000 of it by bank, GH₵7,920 back (${JSON.stringify(moved)})`)
  check(Math.abs(moved.fees - 11_388) <= 1, `Paystack's fee on the card's GH₵5,840 only: GH₵113.88 (${moved.fees})`)
  check(moved.taxes === 79_200, `the taxes are those in the GH₵7,920 kept: a tenth of it (${moved.taxes})`)
  // The bank's day decides the month, not the day it was recorded
  const lastMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 0)).toISOString().slice(0, 10)
  const last0 = await totals(lastMonth.slice(0, 7))
  await db.query(`UPDATE bank_transfer SET received_on = $2 WHERE id = $1`, [into.id, lastMonth])
  const lastNow = change(await totals(lastMonth.slice(0, 7)), last0)
  moved = change(await totals(), month0)
  check(lastNow.takings === 1_000_000 && lastNow.taxes === 100_000 && moved.takings === 584_000 && moved.transfers === 0 && moved.refunds === 792_000 && lastNow.refunds === 0, `a transfer counts in the month it reached the account, its payback in the month it left (${lastNow.takings} in last month; ${moved.takings} in and ${moved.refunds} back in this one)`)
  r = await admin('GET', `${B}/reports/monthly?from=${lastMonth.slice(0, 7)}&to=${lastMonth.slice(0, 7)}&format=csv`)
  const header = r.text.split('\r\n')[0].split(','), bankCol = header.indexOf('by_bank_transfer_ghs')
  const teamRow = r.text.split('\r\n').find(l => l.includes(',team-day-out,'))?.split(',') ?? []
  check(bankCol > header.indexOf('affiliates_paid_ghs') && teamRow[bankCol] === '10000.00', 'the CSV has it in its by_bank_transfer_ghs column, after the affiliates\' two')

  // 30 pesewas above the charge came by card: GH₵1 goes back, as Paystack sends nothing smaller, and the company is never asked for the other 70 (#981, D390)
  const over = await onCredit()
  const overPay = await admin('POST', `/api/bookings/${over.code}/pay`, { token: over.token }, `10.95.2.${++ip}`)
  await paid(overPay.json.reference, TOTAL)
  await admin('POST', '/api/payments/refunds', { reference: overPay.json.reference, amountPesewas: TOTAL - HALF - 30 })
  await refundsDone(over.code)
  p = await preview(over.code)
  r = await cancel(over.code, { expectRefundPesewas: p.refundPesewas, expectChargePesewas: HALF })
  const went = await refundsDone(over.code)
  s = await view(over.code)
  const overPage = (await admin('GET', `/api/bookings/${over.code}?token=${encodeURIComponent(over.token)}`)).json
  check(p.refundPesewas === 30 && p.sendsPesewas === 100 && r.status === 200 && went.join() === '100', `30 pesewas above the charge by card: GH₵1 goes back (${p.refundPesewas}, ${p.sendsPesewas}, ${r.status}, ${went})`)
  check(s.status === 'cancelled' && s.credit.leftPesewas === 0 && overPage.cancelCharge?.leftPesewas === 0, `and the company has nothing left to pay (${s.credit?.leftPesewas}, ${overPage.cancelCharge?.leftPesewas})`)

  console.log('== an alert to pay the company back is settled by the cancellation (#926)')
  const aboveIt = await onCredit()
  await transfer(aboveIt.code, TOTAL, 'GCB OVER 1')
  // Something came off it GH₵500 cheaper eleven minutes ago, and a stop lost the alert: the sweep raises it
  await db.query(`UPDATE booking SET total_pesewas = total_pesewas - 50000, updated_at = now() - interval '11 minutes' WHERE code = $1`, [aboveIt.code])
  await sweep()
  const openAlerts = async () => (await db.query(`SELECT split_part(dedupe_key, ':', 1) AS key, amount_pesewas AS n FROM money_attention WHERE booking_code = $1 AND status = 'open' ORDER BY 1`, [aboveIt.code])).rows.map(x => `${x.key} ${x.n}`).join()
  check(await openAlerts() === 'in_stay_credit_over 50000', `the alert says GH₵500 is to be paid back (${await openAlerts()})`)
  r = await admin('GET', `${B}/bookings/${aboveIt.code}/move?date=${inDays(20)}`)
  check(r.status === 409 && /on credit with its company/.test(r.text), `its day can't change on credit, so a dearer one can't use it up (${r.status})`)
  p = await preview(aboveIt.code)
  r = await cancel(aboveIt.code, { expectRefundPesewas: p.refundPesewas, expectChargePesewas: p.credit.chargePesewas })
  check(r.status === 200 && await openAlerts() === `transfer_back ${p.credit.backPesewas}`, `cancelled: one alert, for all that is to go back (${r.status}, ${await openAlerts()})`)

  console.log('== a full refund')
  const d = await onCredit()
  await transfer(d.code, 500_000, 'GCB IN 3')
  r = await cancel(d.code, { why: 'full_refund', reason: 'The boat operator stopped the day', expectChargePesewas: 0 })
  s = await view(d.code)
  check(r.status === 200 && s.credit.chargePesewas === 0 && s.credit.backPesewas === 500_000 && s.credit.leftPesewas === 0 && s.invoices.length === 1 && s.invoices[0].status === 'void', `nothing is charged, the invoice is void, and the GH₵5,000 is to be paid back (${r.status}, ${s.credit?.backPesewas}, ${s.invoices?.[0]?.status})`)
  r = await payback(d.code, { amountPesewas: 500_000, reference: 'GCB OUT 2' })
  s = await view(d.code)
  check(r.status === 200 && s.status === 'refunded', `paid back: refunded (${s.status})`)
  r = await admin('POST', `${B}/transfers/${s.credit.transfers.find(t => t.direction === 'in').id}/reverse`, { reason: 'Wrong booking' })
  check(r.status === 409 && /Reverse the payback first/.test(r.text), `the transfer in can't be reversed while its payback stands (${r.status})`)
  check(!!into, 'a transfer in keeps its direction')

  console.log('== money that was on its way when it was cancelled')
  const e = await onCredit()
  await cancel(e.code, { expectChargePesewas: HALF })
  r = await transfer(e.code, TOTAL, 'GCB IN 4')
  s = await view(e.code)
  check(r.status === 200 && s.credit.leftPesewas === 0 && s.credit.backPesewas === TOTAL - HALF && s.invoices.find(i => i.status === 'issued')?.paid.state === 'paid', `the whole trip's transfer, seen after: the charge is paid and GH₵7,920 is to be paid back (${r.status} ${s.credit?.backPesewas})`)
  const f = await onCredit()
  const opened = await admin('POST', `/api/bookings/${f.code}/pay`, { token: f.token }, `10.95.2.${++ip}`)
  const justBefore = new Date().toISOString()
  await cancel(f.code, { why: 'full_refund', reason: 'The boat operator stopped the day', expectChargePesewas: 0 })
  await paid(opened.json.reference, TOTAL, justBefore)
  backs = await refundsDone(f.code)
  s = await view(f.code)
  check(backs.join() === String(TOTAL) && s.status === 'refunded', `a checkout paid as it was cancelled in full: all of it goes back (${backs}, ${s.status})`)
  check((await one(`SELECT count(*)::int AS n FROM audit_log WHERE target_id = ANY($1) AND details LIKE '%credit-cancel@%'`, [[...codes]])).n === 0, 'no contact in the history')
}
catch (err) {
  check(false, `crashed: ${err.stack ?? err}`)
}
finally {
  await twoStep(false).catch(() => {})
  if (rulesWas === null) await db.query(`DELETE FROM platform_setting WHERE key = 'rules.companies'`)
  else if (rulesWas) await db.query(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.companies'`, [rulesWas])
  const ids = [...codes]
  if (ids.length) {
    const payouts = (await db.query(`SELECT DISTINCT i.payout_id AS id FROM payout_item i JOIN booking_line l ON l.id = i.booking_line_id JOIN booking b ON b.id = l.booking_id WHERE b.code = ANY($1)`, [ids])).rows.map(x => x.id)
    await db.query(`DELETE FROM payout_item WHERE booking_line_id IN (SELECT l.id FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = ANY($1))`, [ids])
    if (payouts.length) await db.query(`DELETE FROM payout p WHERE p.id = ANY($1::uuid[]) AND NOT EXISTS (SELECT 1 FROM payout_item i WHERE i.payout_id = p.id)`, [payouts]).catch(() => {})
    for (const t of ['invoice', 'bank_transfer', 'receipt', 'payment_refund', 'hold', 'payment', 'booking_line', 'booking_payer']) {
      await db.query(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids]).catch(() => {})
    }
    await db.query('DELETE FROM money_attention WHERE booking_code = ANY($1)', [ids])
    await db.query('DELETE FROM late_alert WHERE booking_code = ANY($1)', [ids]).catch(() => {})
    await db.query('DELETE FROM booking WHERE code = ANY($1)', [ids])
  }
  if (accountId) await db.query('DELETE FROM corporate_account WHERE id = $1', [accountId])
  if (eventKeys.length) await db.query('DELETE FROM payment_event WHERE event_key = ANY($1)', [eventKeys])
  for (const id of userIds) {
    await db.query('DELETE FROM member WHERE user_id = $1', [id])
    await db.query('DELETE FROM session WHERE user_id = $1', [id]).catch(() => {})
    await db.query('DELETE FROM "user" WHERE id = $1', [id]).catch(() => {})
  }
  await boss.stop({ graceful: false }).catch(() => {})
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} credit cancellation check(s) failed`)
  process.exit(1)
}
console.log('\nAll credit cancellation checks passed')
