#!/usr/bin/env node
/**
 * Credit terms end to end (#583, D254), against a running server, its
 * database and the stand-in Paystack on port 4010 (scripts/lib/money-test.mjs):
 *
 * - granting credit: a sys-admin with two-step sign-in only; a host's owner
 *   can't (403); without two-step, 403; bounds refused (422); audited;
 * - confirming on credit: owners and admins with two-step sign-in, only a
 *   quote with an invoice in force, at the total they saw, within the credit
 *   left; the booking is confirmed with its due day (the trip's day plus the
 *   net days) as its balance day; a second booking over the credit left, and
 *   any booking while one is overdue, is refused;
 * - paying: the pay link asks for everything left; a bank transfer is
 *   recorded only by a sys-admin with two-step sign-in, never over what is
 *   left; transfers and Paystack together make it paid; a transfer reversed
 *   with a reason stops counting and the booking goes back to confirmed;
 *   the invoice says "On credit: due in full by", and its paid state counts
 *   transfers; money on its way back counts as gone on the pay link, the
 *   booking page, the invoice and the company's Trips (#844); a refund of a
 *   Paid one makes it owed again: confirmed until the company pays it, Paid
 *   again if Paystack refuses or fails it (#899);
 * - a cheaper weather change's refund nobody has sent yet has left the booking
 *   already (#925): the pay link, the card, the invoice and the credit left
 *   count it out, an order on credit can't use it, and paying the rest isn't
 *   sent back as a second payment;
 * - overdue: the company's page says so, and Today lists the booking late;
 * - reminders (#633, D286): once before the due day and once after, through
 *   the outbox, to the billing email; none on the day it went on credit, none
 *   when paid; without a billing email it says so and goes once there is one;
 *   audited without the address.
 *
 * Usage: node scripts/credit-check.mjs http://localhost:3000. Removes what it
 * made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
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
const TOTAL = PRICES.reduce((n, p) => n + p, 0)

async function book(days = 40) {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), theme: 'team-day-out', date: inDays(days), guests: 20, contact: { name: 'Credit check guest', email: 'credit-check@example.com' }, acceptTerms: true }, `10.94.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r.json
}
/** A team day-out named for the company, quoted at PRICES, with its invoice in force */
async function quoted(days = 40) {
  const b = await book(days)
  await admin('POST', `${B}/bookings/${b.code}/company`, { accountId })
  await admin('POST', `${B}/bookings/${b.code}/quote`, { lines: STOPS.map((p, i) => ({ product: p, amountPesewas: PRICES[i] })), validUntil: inDays(7) })
  return b
}
const row = code => db.query('SELECT status, on_credit_at, credit_due_on::text AS due, balance_due_date::text AS balance_due FROM booking WHERE code = $1', [code]).then(r => r.rows[0])
const twoStep = on => db.query('UPDATE "user" SET two_factor_enabled = $1 WHERE email = $2', [on, adminEmails.split(',')[0].trim()])
const pdfText = r => (r.text ?? '').replace(/\\\(/g, '(').replace(/\\\)/g, ')')

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  // A host's owner who isn't a sys-admin, with two-step sign-in on
  const email = `credit-owner-${suffix}@example.com`
  const password = `Cr-${suffix}-Passw0rd!`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: 'Credit check owner', role: 'user' })
  const ownerId = (await db.query('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [email])).rows[0].id
  userIds.push(ownerId)
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'owner', now())`, [randomUUID(), host, ownerId])
  r = await owner('POST', '/api/auth/sign-in/email', { email, password }, '10.94.1.1')
  if (r.status !== 200) throw new Error(`owner sign-in returned ${r.status}`)
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE id = $1', [ownerId])
  r = await admin('POST', `${B}/companies`, { name: `Credit Check ${suffix} Ltd`, tin: 'C0012345678' })
  accountId = r.json?.id

  console.log('== granting credit (82Brands only)')
  await twoStep(false)
  r = await admin('PUT', `${B}/companies/${accountId}/credit`, { credit: { days: 30, limitPesewas: 2_000_000 } })
  check(r.status === 403 && /two-step/i.test(r.text), `a sys-admin without two-step sign-in can't grant credit (${r.status})`)
  await twoStep(true)
  r = await owner('PUT', `${B}/companies/${accountId}/credit`, { credit: { days: 30, limitPesewas: 2_000_000 } })
  check(r.status === 403 && /Only 82Brands/.test(r.text), `a host's owner can't grant credit (${r.status})`)
  r = await admin('PUT', `${B}/companies/${accountId}/credit`, { credit: { days: 61, limitPesewas: 2_000_000 } })
  check(r.status === 422, `61 days is refused (${r.status})`)
  r = await admin('PUT', `${B}/companies/${accountId}/credit`, { credit: { days: 30, limitPesewas: 2_000_000 } })
  let co = await admin('GET', `${B}/companies/${accountId}`)
  check(r.status === 200 && co.json?.credit?.days === 30 && co.json.credit.limitPesewas === 2_000_000 && co.json.credit.leftPesewas === 2_000_000, `30 days, up to GH₵20,000 (${JSON.stringify(co.json?.credit)})`)
  const audit = (await db.query(`SELECT details FROM audit_log WHERE action = 'company.credit_set' AND target_id = $1`, [accountId])).rows[0]
  check(!!audit && /"days":30/.test(audit.details) && /"limitPesewas":2000000/.test(audit.details), 'audited with the days and the limit')

  console.log('== confirming on credit')
  const a = await book()
  await admin('POST', `${B}/bookings/${a.code}/company`, { accountId })
  r = await admin('POST', `${B}/bookings/${a.code}/credit`, { confirm: true, expectPesewas: TOTAL })
  check(r.status === 409 && /Quote it first/.test(r.text), `a request can't go on credit (${r.status})`)
  await admin('POST', `${B}/bookings/${a.code}/quote`, { lines: STOPS.map((p, i) => ({ product: p, amountPesewas: PRICES[i] })), validUntil: inDays(7) })
  let s = await admin('GET', `${B}/bookings/${a.code}`)
  check(s.json?.totalPesewas === TOTAL && s.json?.creditOffer?.refusal?.startsWith('Issue the invoice first'), `quoted at GH₵${TOTAL / 100}; the card says to issue the invoice first (${s.json?.totalPesewas}, ${s.json?.creditOffer?.refusal})`)
  r = await admin('POST', `${B}/bookings/${a.code}/invoices`, {})
  const inv = r.json?.number
  r = await admin('POST', `${B}/bookings/${a.code}/credit`, { confirm: true, expectPesewas: TOTAL - 1 })
  check(r.status === 409 && /total has changed/.test(r.text), `the total staff saw must be the total (${r.status})`)
  await db.query('UPDATE "user" SET two_factor_enabled = false WHERE id = $1', [ownerId])
  r = await owner('POST', `${B}/bookings/${a.code}/credit`, { confirm: true, expectPesewas: TOTAL })
  check(r.status === 403 && /two-step/i.test(r.text), `an owner without two-step sign-in can't (${r.status})`)
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE id = $1', [ownerId])
  r = await owner('POST', `${B}/bookings/${a.code}/credit`, { confirm: true, expectPesewas: TOTAL })
  let bk = await row(a.code)
  const dueA = inDays(40 + 30)
  check(r.status === 200 && bk.status === 'confirmed' && !!bk.on_credit_at && bk.due === dueA && bk.balance_due === dueA && r.json.creditDueOn === dueA, `the owner confirms it on credit: confirmed, due ${dueA}, the balance's day too (${r.status} ${bk.status} ${bk.due})`)
  r = await owner('POST', `${B}/bookings/${a.code}/credit`, { confirm: true, expectPesewas: TOTAL })
  check(r.status === 409 && /on credit already/.test(r.text), `not twice (${r.status})`)
  const onCredit = (await db.query(`SELECT details FROM audit_log WHERE action = 'booking.on_credit' AND target_id = $1`, [a.code])).rows[0]
  check(!!onCredit && onCredit.details.includes(`"amountPesewas":${TOTAL}`) && onCredit.details.includes(inv), 'audited with the amount and the invoice')
  r = await admin('GET', `${B}/invoices/${inv}`)
  check(pdfText(r).includes(`On credit: due in full by ${dueA}.`) && !pdfText(r).includes('The deposit secures'), 'the invoice says the whole amount is due by its day')
  // The link that pays outlasts the due day by the setting's days (60), not the trip's day (#687)
  const lasts = text => { const exp = decodeURIComponent(text.match(/token=([^&\s)>"]+)/)?.[1] ?? '').split('.')[0]; return exp ? new Date(parseInt(exp, 36) * 1000).toISOString().slice(0, 10) : null }
  check(lasts(pdfText(r)) === inDays(40 + 30 + 60), `its pay link works 60 days past the due day (${lasts(pdfText(r))}, due ${dueA})`)
  r = await admin('GET', `${B}/bookings/${a.code}`)
  check(lasts(r.json?.guestLink ?? '') === inDays(40 + 30 + 60), `so does the link staff copy (${lasts(r.json?.guestLink ?? '')})`)

  console.log('== the credit left')
  const b2 = await quoted(45)
  await admin('POST', `${B}/bookings/${b2.code}/invoices`, {})
  r = await admin('POST', `${B}/bookings/${b2.code}/credit`, { confirm: true, expectPesewas: TOTAL })
  check(r.status === 409 && /more than the company's credit left \(GH₵4,160\.00 of GH₵20,000\.00\)/.test(r.text), `a second booking over the credit left is refused (${r.json?.statusMessage})`)
  // A new quote after the invoice: the invoice no longer says the booking's total
  await admin('POST', `${B}/bookings/${b2.code}/quote`, { lines: STOPS.map((p, i) => ({ product: p, amountPesewas: PRICES[i] + (i === 0 ? 10_000 : 0), ...(i === 0 ? { reason: 'Bigger coach' } : {}) })), validUntil: inDays(7) })
  r = await admin('POST', `${B}/bookings/${b2.code}/credit`, { confirm: true, expectPesewas: TOTAL + 10_000 })
  check(r.status === 409 && /The invoice in force says GH₵15,840\.00, not the booking's GH₵15,940\.00/.test(r.text), `an invoice that no longer says the total stops it (${r.json?.statusMessage})`)
  co = await admin('GET', `${B}/companies/${accountId}`)
  check(co.json?.credit?.owedPesewas === TOTAL && co.json.credit.leftPesewas === 2_000_000 - TOTAL && co.json.trips.find(t => t.code === a.code)?.creditDueOn === dueA, `the company owes GH₵${TOTAL / 100}, GH₵${(2_000_000 - TOTAL) / 100} left; its trips say on credit (${JSON.stringify(co.json?.credit)})`)

  console.log('== paying: bank transfers and the pay link')
  r = await owner('POST', `${B}/bookings/${a.code}/transfers`, { amountPesewas: 500_000, receivedOn: inDays(0), reference: 'GCB FT1', seen: true })
  check(r.status === 403 && /Only 82Brands/.test(r.text), `a host's owner can't record a transfer (${r.status})`)
  await twoStep(false)
  r = await admin('POST', `${B}/bookings/${a.code}/transfers`, { amountPesewas: 500_000, receivedOn: inDays(0), reference: 'GCB FT1', seen: true })
  check(r.status === 403 && /two-step/i.test(r.text), `nor a sys-admin without two-step sign-in (${r.status})`)
  await twoStep(true)
  // What a booking on credit can't do: change its company or its day
  r = await admin('POST', `${B}/bookings/${a.code}/company`, { accountId: null })
  check(r.status === 409 && /on credit/.test(r.text), `its company can't change (${r.status})`)
  r = await admin('POST', `${B}/bookings/${a.code}/move`, { date: inDays(41), reason: 'The company asked' })
  check(r.status === 409 && /on credit/.test(r.text), `nor its day (${r.status} ${r.json?.statusMessage})`)
  r = await admin('POST', `${B}/bookings/${a.code}/transfers`, { amountPesewas: TOTAL + 1, receivedOn: inDays(0), reference: 'GCB FT1', seen: true })
  check(r.status === 409 && /more than is left to pay \(GH₵15,840\.00\)/.test(r.text), `never more than is left (${r.status})`)
  r = await admin('POST', `${B}/bookings/${a.code}/transfers`, { amountPesewas: 500_000, receivedOn: inDays(1), reference: 'GCB FT1', seen: true })
  check(r.status === 409 && /future/.test(r.text), `not a day to come (${r.status})`)
  r = await admin('POST', `${B}/bookings/${a.code}/transfers`, { amountPesewas: 500_000, receivedOn: inDays(0), reference: 'GCB FT1' })
  check(r.status === 400, `only with the tick that it was seen in the account (${r.status})`)
  r = await admin('POST', `${B}/bookings/${a.code}/transfers`, { amountPesewas: 500_000, receivedOn: inDays(0), reference: 'GCB FT1', seen: true })
  const firstTransfer = r.json?.id
  check(r.status === 200 && r.json.leftPesewas === TOTAL - 500_000 && !r.json.paid, `GH₵5,000 recorded; GH₵${(TOTAL - 500_000) / 100} left (${r.status} ${r.json?.leftPesewas})`)
  const pay = await admin('POST', `/api/bookings/${a.code}/pay`, { token: a.token }, `10.94.2.${++ip}`)
  check(pay.status === 200 && pay.json.amountPesewas === TOTAL - 500_000, `the pay link asks for everything left (${pay.json?.amountPesewas})`)
  s = await admin('GET', `${B}/bookings/${a.code}`)
  check(s.json?.invoices?.find(i => i.number === inv)?.paid?.state === 'part' && s.json.credit?.leftPesewas === TOTAL - 500_000 && s.json.credit.transfers.length === 1, `the invoice is part paid and the card lists the transfer (${s.json?.invoices?.find(i => i.number === inv)?.paid?.state})`)
  r = await admin('POST', `${B}/bookings/${a.code}/transfers`, { amountPesewas: TOTAL - 500_000, receivedOn: inDays(0), reference: 'GCB FT2', seen: true })
  bk = await row(a.code)
  check(r.status === 200 && r.json.paid && bk.status === 'paid', `the rest by transfer: paid (${bk.status})`)
  r = await owner('POST', `${B}/transfers/${firstTransfer}/reverse`, { reason: 'Recorded on the wrong booking' })
  check(r.status === 403, `a host's owner can't reverse one (${r.status})`)
  await twoStep(false)
  r = await admin('POST', `${B}/transfers/${firstTransfer}/reverse`, { reason: 'Recorded on the wrong booking' })
  check(r.status === 403 && /two-step/i.test(r.text), `nor a sys-admin without two-step sign-in (${r.status})`)
  await twoStep(true)
  r = await admin('POST', `${B}/transfers/${firstTransfer}/reverse`, { reason: 'x' })
  check(r.status === 400, `a reason of at least 3 characters (${r.status})`)
  r = await admin('POST', `${B}/transfers/${firstTransfer}/reverse`, { reason: 'Recorded on the wrong booking' })
  bk = await row(a.code)
  s = await admin('GET', `${B}/bookings/${a.code}`)
  check(r.status === 200 && bk.status === 'confirmed' && s.json.credit.leftPesewas === 500_000 && s.json.credit.transfers.find(t => t.id === firstTransfer)?.status === 'reversed', `reversed: kept, no longer counted, the booking back to confirmed with GH₵5,000 left (${bk.status} ${s.json?.credit?.leftPesewas})`)
  r = await admin('POST', `${B}/transfers/${firstTransfer}/reverse`, { reason: 'Recorded on the wrong booking' })
  check(r.status === 409, `not reversed twice (${r.status})`)
  // The rest by card on the pay link: the stand-in Paystack takes it and the booking is paid
  const left = await admin('POST', `/api/bookings/${a.code}/pay`, { token: a.token }, `10.94.2.${++ip}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(left.json.reference, { amount: left.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: left.json.reference, amount: left.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  bk = await row(a.code)
  s = await admin('GET', `${B}/bookings/${a.code}`)
  check(left.json.amountPesewas === 500_000 && bk.status === 'paid' && s.json.invoices.find(i => i.number === inv)?.paid?.state === 'paid', `GH₵5,000 by card makes it paid: transfers and Paystack together (${left.json?.amountPesewas}, ${bk.status})`)
  // Money going back isn't kept, so the company owes it again at once (#791, D342)
  const credit = async () => (await admin('GET', `${B}/companies/${accountId}`)).json.credit
  const card = (await db.query('SELECT id, organization_id, booking_id FROM payment WHERE reference = $1', [left.json.reference])).rows[0]
  await db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status) VALUES ($1, $2, $3, $4, 100000, 'admin', 'pending')`, [randomUUID(), card.organization_id, card.booking_id, card.id])
  let now = await credit()
  check(now.owedPesewas === 100_000 && now.leftPesewas === 1_900_000, `GH₵1,000 of it on its way back: the company owes that, and has GH₵19,000 of credit left (${now.owedPesewas}, ${now.leftPesewas})`)
  await db.query(`UPDATE payment_refund SET status = 'failed' WHERE payment_id = $1`, [card.id])
  now = await credit()
  check(now.owedPesewas === 0 && now.leftPesewas === 2_000_000, `Paystack couldn't send it: kept after all, and nothing owed (${now.owedPesewas})`)
  await db.query('UPDATE payment SET refund_held_at = now() WHERE id = $1', [card.id])
  now = await credit()
  check(now.owedPesewas === 500_000, `a payment held to be sent back counts as nothing: GH₵5,000 owed (${now.owedPesewas})`)
  await db.query('UPDATE payment SET refund_held_at = NULL WHERE id = $1', [card.id])
  // The same everywhere a company reads what it owes, not only its credit left (#844): the big transfer off again, so money is left, and GH₵1,000 of the card payment on its way back
  const second = s.json.credit.transfers.find(t => t.reference === 'GCB FT2').id
  await admin('POST', `${B}/transfers/${second}/reverse`, { reason: 'Recorded on the wrong booking' })
  await db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status) VALUES ($1, $2, $3, $4, 100000, 'admin', 'pending')`, [randomUUID(), card.organization_id, card.booking_id, card.id])
  const owes = TOTAL - 400_000
  s = await admin('GET', `${B}/bookings/${a.code}`)
  const pays = await admin('POST', `/api/bookings/${a.code}/pay`, { token: a.token }, `10.94.2.${++ip}`)
  check(s.json?.credit?.leftPesewas === owes && pays.json?.amountPesewas === owes, `GH₵1,000 of GH₵5,000 on its way back: the card says GH₵${owes / 100} is left, and the pay link asks for it (${s.json?.credit?.leftPesewas}, ${pays.json?.amountPesewas})`)
  const page = await admin('GET', `/api/bookings/${a.code}?token=${encodeURIComponent(a.token)}`)
  check(page.json?.totalPesewas - page.json?.netPesewas === owes, `the booking page shows what the pay link charges (${page.json?.totalPesewas - page.json?.netPesewas})`)
  check(s.json?.invoices?.find(i => i.number === inv)?.paid?.leftPesewas === owes, `the invoice counts it as not received (${s.json?.invoices?.find(i => i.number === inv)?.paid?.leftPesewas})`)
  // The reminders email this same document
  check(pdfText(await admin('GET', `${B}/invoices/${inv}`)).includes('Received so far: GHS 4,000.00.'), 'so does its PDF, which the reminders send')
  const trip = (await admin('GET', `${B}/companies/${accountId}`)).json.trips.find(t => t.code === a.code)
  check(trip?.paidPesewas === 400_000, `the company's Trips says GH₵4,000 paid (${trip?.paidPesewas})`)
  const listed = (await admin('GET', `${B}/bookings?q=${a.code}`)).json
  check(JSON.stringify(listed).includes('"netPesewas":400000'), 'so does the bookings list')
  await db.query(`UPDATE payment_refund SET status = 'failed' WHERE payment_id = $1`, [card.id])
  await admin('POST', `${B}/bookings/${a.code}/transfers`, { amountPesewas: TOTAL - 500_000, receivedOn: inDays(0), reference: 'GCB FT3', seen: true })
  check((await row(a.code)).status === 'paid', 'the refund failed and the transfer is in again: paid')
  // Part of a Paid one refunded: always owed again (#899), so it isn't Paid, and the pay link asks for it
  const from = (await db.query('SELECT clock_timestamp() AS at')).rows[0].at
  const giveBack = () => admin('POST', '/api/payments/refunds', { reference: left.json.reference, amountPesewas: 100_000 })
  const asks = async () => (await admin('POST', `/api/bookings/${a.code}/pay`, { token: a.token }, `10.94.2.${++ip}`))
  const status = async () => (await row(a.code)).status
  paystack.state.refundRefused = true
  const no = await giveBack()
  paystack.state.refundRefused = false
  check(no.status >= 400 && await status() === 'paid' && (await asks()).status === 409, `Paystack refuses the refund: nothing went, so it is still Paid (${no.status}, ${await status()})`)
  const back = await giveBack()
  let ask = await asks()
  check(back.status === 200 && await status() === 'confirmed' && ask.status === 200 && ask.json.amountPesewas === 100_000, `GH₵1,000 of a Paid one refunded: confirmed, and the pay link asks for it (${back.status}, ${await status()}, ${ask.json?.amountPesewas})`)
  await refundNotice(H, sk, db, 'refund.failed', { reference: left.json.reference, amount: 100_000 })
  check(await status() === 'paid', `Paystack couldn't send it after all: Paid again (${await status()})`)
  await giveBack()
  await refundNotice(H, sk, db, 'refund.processed', { reference: left.json.reference, amount: 100_000 })
  check(await status() === 'confirmed', `paid back: still owed (${await status()})`)
  const payIt = async (x) => {
    const id = paystack.state.nextId++
    paystack.state.charges.set(x.json.reference, { amount: x.json.amountPesewas, status: 'success', id })
    await notify(H, sk, 'charge.success', { id, reference: x.json.reference, amount: x.json.amountPesewas, currency: 'GHS', status: 'success' })
    eventKeys.push(`charge.success:${id}`)
    await handled(db, `charge.success:${id}`, 80)
  }
  // Its checkout is open when more goes back: paying it doesn't cover that, though all the payments together come to more than the total
  ask = await asks()
  await admin('POST', '/api/payments/refunds', { reference: left.json.reference, amountPesewas: 50_000 })
  await payIt(ask)
  const rest = await asks()
  check(ask.json.amountPesewas === 100_000 && await status() === 'confirmed' && rest.json?.amountPesewas === 50_000, `a payment opened before another refund: GH₵500 still owed, so not Paid (${await status()}, ${rest.json?.amountPesewas})`)
  // A partner's yes counts the same way
  await db.query(`UPDATE booking SET status = 'awaiting_partner' WHERE code = $1`, [a.code])
  await db.query(`UPDATE booking_line SET status = 'requested', partner_due_at = now() + interval '1 day' WHERE product_slug = 'dodi-island-cruise' AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [a.code])
  const yes = await admin('POST', `${B}/bookings/${a.code}/lines/dodi-island-cruise/answer`, { answer: 'accept' })
  check(yes.status === 200 && await status() === 'confirmed', `a partner says yes while GH₵500 is owed: confirmed, not Paid (${yes.status}, ${await status()})`)
  await payIt(await asks())
  const sentBack = (await db.query(`SELECT count(*)::int AS n FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.booking_id = $1 AND p.id <> $2`, [card.booking_id, card.id])).rows[0].n
  check(await status() === 'paid' && sentBack === 0, `the company pays the rest: Paid, and nothing is sent back as a second payment (${await status()}, ${sentBack})`)
  // A late payment whose refund Paystack refuses is still to go back: it never makes the booking Paid
  await giveBack()
  const late = randomUUID()
  await db.query(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paid_at, paystack_transaction_id) SELECT $1, organization_id, booking_id, payer_id, purpose, 90, $2, 300000, 'success', now(), $3 FROM payment WHERE id = $4`, [late, `${a.code}-1-90`, paystack.state.nextId++, card.id])
  const lateRefund = randomUUID()
  await db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, paystack_refund_id) VALUES ($1, $2, $3, $4, 300000, 'late_payment', 'pending', $5)`, [lateRefund, card.organization_id, card.booking_id, late, paystack.state.nextId++])
  await refundNotice(H, sk, db, 'refund.failed', { reference: `${a.code}-1-90`, amount: 300_000 })
  const failedLate = (await db.query('SELECT status FROM payment_refund WHERE id = $1', [lateRefund])).rows[0].status
  check(failedLate === 'failed' && await status() === 'confirmed', `a late payment's refund fails: the booking still owes GH₵1,000, not Paid (${failedLate}, ${await status()})`)
  await db.query('DELETE FROM payment_refund WHERE id = $1', [lateRefund])
  await db.query('DELETE FROM payment WHERE id = $1', [late])
  await payIt(await asks())
  const moves = (await db.query(`SELECT action FROM audit_log WHERE target_id = $1 AND action IN ('booking.confirmed', 'booking.paid') AND created_at >= $2 ORDER BY created_at`, [a.code, from])).rows.map(x => x.action.split('.')[1])
  check(moves.slice(0, 5).join() === 'confirmed,paid,confirmed,paid,confirmed' && moves.at(-1) === 'paid' && await status() === 'paid', `each change is audited (${moves})`)
  // A weather change made it GH₵1,000 cheaper and its refund waits for an owner (#925); then something for GH₵1,000 is added on credit. The rows as applyChange() and placeOrder() leave them
  await db.query(`UPDATE booking SET total_pesewas = total_pesewas - 100000 WHERE code = $1`, [a.code])
  const change = randomUUID()
  await db.query(`INSERT INTO weather_change (id, organization_id, booking_id, line_id, kind, status, from_date, from_time, to_date, to_time, to_day, quantity, added_pesewas, refund_pesewas, difference_pesewas, total_before_pesewas, total_after_pesewas, back_pesewas, priced, suppliers, applied_at)
    SELECT $2, b.organization_id, b.id, l.id, 'next_day', 'applied', b.on_date, '10:00', b.on_date, '14:00', 0, 1, 0, 100000, -100000, b.total_pesewas + 100000, b.total_pesewas, 100000, '{}', '[]', now()
    FROM booking b JOIN booking_line l ON l.booking_id = b.id WHERE b.code = $1 LIMIT 1`, [a.code, change])
  now = await credit()
  check(now.owedPesewas === 0 && (await asks()).status === 409, `GH₵1,000 cheaper, its refund not sent yet: nothing owed (${now.owedPesewas})`)
  await db.query(`UPDATE booking SET total_pesewas = total_pesewas + 100000, status = 'confirmed' WHERE code = $1`, [a.code])
  now = await credit()
  s = await admin('GET', `${B}/bookings/${a.code}`)
  ask = await asks()
  check(now.owedPesewas === 100_000 && s.json?.credit?.leftPesewas === 100_000 && s.json?.credit?.backPesewas === 0 && ask.json?.amountPesewas === 100_000, `then GH₵1,000 dearer: owed on the company's page, the card and the pay link, not covered by what is going back (${now.owedPesewas}, ${s.json?.credit?.leftPesewas}, ${s.json?.credit?.backPesewas}, ${ask.json?.amountPesewas ?? ask.status})`)
  await payIt(ask)
  const kept = (await db.query(`SELECT count(*)::int AS n FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1`, [ask.json?.reference])).rows[0].n
  check(await status() === 'paid' && kept === 0, `the company pays it: Paid, and that payment is kept (${await status()}, ${kept} sent back)`)
  const sendIt = await admin('POST', `${B}/bookings/${a.code}/weather-changes/${change}/refund`, { confirm: true })
  check(sendIt.status === 200 && await status() === 'paid' && (await asks()).status === 409, `the change's refund is sent: still Paid, nothing more to pay (${sendIt.status}, ${await status()})`)
  // Paystack couldn't send it after all: it is still owed back, so it covers nothing
  const failedBack = (await db.query(`UPDATE payment_refund SET status = 'failed' WHERE weather_change_id = $1 RETURNING amount_pesewas`, [change])).rows
  await db.query(`UPDATE booking SET total_pesewas = total_pesewas + 50000, status = 'confirmed' WHERE code = $1`, [a.code])
  ask = await asks()
  check(failedBack.length > 0 && ask.json?.amountPesewas === 50_000 && (await credit()).owedPesewas === 50_000, `its refund fails at Paystack, then GH₵500 more: owed, not covered by it (${failedBack.length}, ${ask.json?.amountPesewas ?? ask.status})`)
  await db.query(`UPDATE payment_refund SET status = 'processed' WHERE weather_change_id = $1`, [change])
  await db.query(`UPDATE booking SET total_pesewas = total_pesewas - 50000, status = 'paid' WHERE code = $1`, [a.code])
  const audits = (await db.query(`SELECT action FROM audit_log WHERE target_id = $1 AND action LIKE 'booking.transfer%'`, [a.code])).rows.map(x => x.action)
  check(audits.filter(x => x === 'booking.transfer_recorded').length === 3 && audits.includes('booking.transfer_reversed'), `each transfer and the reversal are audited (${audits.join(', ')})`)

  console.log('== overdue')
  const c = await quoted(50)
  await admin('POST', `${B}/bookings/${c.code}/invoices`, {})
  r = await admin('POST', `${B}/bookings/${c.code}/credit`, { confirm: true, expectPesewas: TOTAL })
  check(r.status === 200, `with the first paid, a second goes on credit (${r.status})`)
  await db.query(`UPDATE booking SET on_date = current_date - 2, credit_due_on = current_date - 1, balance_due_date = current_date - 1 WHERE code = $1`, [c.code])
  co = await admin('GET', `${B}/companies/${accountId}`)
  check(co.json?.credit?.overdue === true, 'the company\'s page says Overdue')
  s = await admin('GET', `${B}/bookings/${c.code}`)
  check(s.json?.credit?.overdue === true, 'so does the booking\'s Company card')
  // The trip was two days ago and the due day yesterday, as it really happens: Today still lists it
  r = await admin('GET', `${B}/today`)
  check(r.json?.balances?.some(x => x.code === c.code && x.late), 'Today lists it as a balance overdue after the trip (the late alert tells the host)')
  r = await admin('POST', `${B}/bookings/${b2.code}/credit`, { confirm: true, expectPesewas: TOTAL })
  check(r.status === 409 && /overdue/.test(r.text), `no more credit while one is overdue (${r.status})`)

  console.log('== reminders to the company (#633)')
  rulesWas = (await db.query(`SELECT value FROM platform_setting WHERE key = 'rules.reminders'`)).rows[0]?.value ?? null
  // From midnight, so the check runs at any hour; the rest as the defaults
  await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('rules.reminders', '{"companyFrom": 0}', now()) ON CONFLICT (key) DO UPDATE SET value = platform_setting.value || '{"companyFrom": 0}'`)
  await sleep(16_000) // the server keeps its rules 15 s: without this the check below could pass because it is still before 08:00
  const reminders = async code => (await db.query('SELECT credit_reminders AS r FROM booking WHERE code = $1', [code])).rows[0].r
  /** Waits for `ok`, at most 150 s (the job runs each minute, and a process keeps its rules 15 s) */
  const until = async (code, ok) => {
    let x = null
    for (let i = 0; i < 50 && !ok(x = await reminders(code)); i++) await sleep(3000)
    return x
  }
  const runs = async () => {
    const at = new Date()
    for (let i = 0; i < 50; i++) {
      await sleep(3000)
      if (Number((await db.query(`SELECT count(*) FROM pgboss.job WHERE name = 'companies.remind' AND state = 'completed' AND started_on > $1`, [at])).rows[0].count)) return true
    }
    return false
  }
  const due = (code, days, since = 1) => db.query(`UPDATE booking SET credit_due_on = current_date + $2::int, balance_due_date = current_date + $2::int, on_credit_at = now() - make_interval(days => $3::int), credit_reminders = NULL WHERE code = $1`, [code, days, since])
  // The paid booking falls due in 7 days too: nothing is asked of it; and the unpaid one went on credit only today
  await due(a.code, 7)
  await due(c.code, 7, 0)
  check(await runs() && await reminders(c.code) === null, 'none on the day it went on credit')
  // Two days before, not seven: a booking put on credit late still gets its first (short terms, or a setting raised meanwhile)
  const since = new Date() // the overdue step above may have been reminded already, by a run in between
  await due(c.code, 2)
  let rem = await until(c.code, x => x?.before)
  s = await owner('GET', `${B}/bookings/${c.code}`)
  check(rem?.before?.status === 'not_sent' && rem.before.why === 'no_billing_email' && s.json?.credit?.reminders?.[0] === 'Reminder before the due day not sent: the company has no billing email.', `before the due day, with no billing email: not sent, and the card says why (${JSON.stringify(s.json?.credit?.reminders)})`)
  await db.query('UPDATE corporate_account SET billing_email = $1 WHERE id = $2', [`credit-hr-${suffix}@acme.example`, accountId])
  await db.query(`UPDATE booking SET credit_reminders = jsonb_set(credit_reminders, '{before,at}', to_jsonb((now() - interval '61 minutes')::text)) WHERE code = $1`, [c.code])
  rem = await until(c.code, x => x?.before?.status === 'held')
  check(rem?.before?.status === 'held' && !rem.after, `with one added, it goes within the hour, held in the outbox here (${JSON.stringify(rem)})`)
  check(await runs() && (await reminders(c.code))?.before?.at === rem?.before?.at, 'a later run sends no second one')
  await db.query('UPDATE booking SET credit_due_on = current_date - 1, balance_due_date = current_date - 1 WHERE code = $1', [c.code])
  rem = await until(c.code, x => x?.after && x.after.status !== 'sending')
  check(rem?.after?.status === 'held' && !!rem.before, `the day after the due day: the second one (${JSON.stringify(rem?.after)})`)
  check(await reminders(a.code) === null, 'a paid booking gets none')
  // The job writes the audit row after the reminder's status, so the status leaving `sending` doesn't mean the third row is there yet (#797): wait for it, at most 30 s
  const told = await waitFor(async () => (await db.query(`SELECT status, details FROM audit_log WHERE action = 'invoice.reminded' AND target_id = $1 AND created_at > $2 ORDER BY created_at`, [c.code, since])).rows, rows => rows.length >= 3)
  check(told.map(x => x.status).join() === 'failure,held,held' && told.every(x => !x.details.includes('@')) && told[2]?.details.includes('"when":"after"'), `audited: not sent, then each one held, never the address (${told.map(x => x.status)})`)
  if (process.env.SERVER_LOG) check(!(await import('node:fs')).readFileSync(process.env.SERVER_LOG, 'utf8').includes(`credit-hr-${suffix}`), 'nor is it in the server log')

  r = await admin('PUT', `${B}/companies/${accountId}/credit`, { credit: null })
  bk = await row(c.code)
  check(r.status === 200 && !!bk.on_credit_at, 'taking the terms off leaves the bookings on credit as they are')
}
catch (err) {
  check(false, `crashed: ${err.stack ?? err}`)
}
finally {
  await twoStep(false).catch(() => {})
  if (rulesWas === null) await db.query(`DELETE FROM platform_setting WHERE key = 'rules.reminders'`)
  else if (rulesWas) await db.query(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.reminders'`, [rulesWas])
  const ids = [...codes]
  if (ids.length) {
    for (const t of ['invoice', 'weather_change', 'bank_transfer', 'receipt', 'payment_refund', 'hold', 'payment', 'booking_line', 'booking_payer']) {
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
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} credit check(s) failed`)
  process.exit(1)
}
console.log('\nAll credit checks passed')
