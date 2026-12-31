#!/usr/bin/env node
/**
 * The payout list, paying partners and their statements (#46, D124), against
 * a running server, its database and a stand-in Paystack (scripts/lib).
 *
 * - a partner's stop copies its net rate and the partner's cancellation terms
 *   at submit; the host's own stops copy nothing;
 * - the list (the Monday job's build) takes delivered stops up to yesterday
 *   and what a partner keeps of a late guest cancellation (D9: half at 7 to
 *   13 days), not a cancellation with 14 days' notice nor the host's own
 *   stops; a stop with no rate is listed apart; a second build adds nothing;
 * - signed out 401; a member reads but can't build or mark paid; marking paid
 *   needs two-step sign-in and the amount shown (409 otherwise), once;
 * - the statement, CSV and PDF, adds up and names no guest;
 * - pay now (NUXT_PAYOUTS_ENABLED=true here, stand-in Paystack only): a
 *   sys-admin with two-step sign-in registers the partner's mobile money
 *   (the number goes to Paystack only), sends, approves with Paystack's code
 *   (a wrong code changes nothing, a new code can be asked for) and the
 *   payout is paid; the owner can't send; a refusal leaves it owed; no answer
 *   leaves it sending, never sent again blind, until a check finds it paid;
 *   a reversal makes a paid payout owed again; with payouts off, pay now is 409;
 * - affiliates (#533, D228): last month's earnings join the list once they
 *   reach the smallest monthly payout (less carries), this month's wait; the
 *   statement names no guest; paid by hand or by pay now, the earnings follow
 *   their payout, and a reversal makes them owed again.
 *
 * Usage: node scripts/payout-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { brandLead, siteBrand } from '../layers/themes/shared/utils/siteBrand.ts'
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
const transfersOn = process.env.NUXT_PAYOUTS_ENABLED === 'true'

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const admin = person(H)
const suffix = randomUUID().slice(0, 6)
const PARTNER_SLUG = `test-payout-partner-${suffix}`
const STOP = `test-payout-stop-${suffix}`
const NORATE = `test-payout-norate-${suffix}`
const OWN = `test-payout-own-${suffix}`
const GUEST = 'Payout check guest'
const PHONE = '024 000 0007'
const MOMO = '0240000005'
const codes = new Set()
const eventKeys = []
const productIds = []
const userIds = []
let partnerId = null
let affiliateId = null
let partnershipId = null
let twoFactorUser = null
let ip = 0

const day = d => new Date(d).toISOString().slice(0, 10)
const plus = (date, n) => day(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000)
// A build takes stops delivered up to yesterday (on Monday, last Sunday), on this week's Monday's list
const today = day(Date.now())
const monday = plus(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
const yesterday = plus(today, -1)
const lastSunday = plus(monday, -1)
const delivered = plus(lastSunday, -2)

async function book(stops, { guests = 2, date = inDays(30) } = {}) {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date, guests, stops, idempotencyKey: randomUUID(), contact: { name: GUEST, phone: PHONE }, acceptTerms: true }, `10.70.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  return r.json
}
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.71.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
}
/** The trip happened: its day moves to before last Sunday */
async function happened(b, on = delivered) {
  await db.query(`UPDATE booking SET on_date = $2 WHERE code = $1`, [b.code, on])
  await db.query(`UPDATE booking_line SET on_date = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code, on])
}
const linesOf = async b => (await db.query(`SELECT product_slug, unit_net_pesewas, partner_terms, units FROM booking_line WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])).rows
const list = (who = admin) => who('GET', '/api/host/senchi/payouts')
const ours = r => (r.json?.payouts ?? []).filter(p => p.partnerId === partnerId)
const build = (who = admin) => who('POST', '/api/host/senchi/payouts/build')
const itemsOf = id => db.query(`SELECT kind, booking_code, units, unit_net_pesewas, keeps_percent, amount_pesewas FROM payout_item WHERE payout_id = $1 ORDER BY booking_code`, [id]).then(r => r.rows)
const openPayout = async () => (await db.query(`SELECT * FROM payout WHERE partner_organization_id = $1 AND status = 'owed'`, [partnerId])).rows[0]

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  partnerId = randomUUID()
  partnershipId = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_partner) VALUES ($1, $2, $3, true)`, [partnerId, `Payout check partner ${suffix}`, PARTNER_SLUG])
  await db.query(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES ($1, $2, $3, 'net_rate')`, [partnershipId, host, partnerId])
  await db.query(`INSERT INTO partner_profile (id, organization_id, partner_type) VALUES (gen_random_uuid(), $1, 'cruise')`, [partnerId])
  // A partner's stop at 200.00 net (sold at 250.00), one with no rate yet, and one of the host's own
  for (const [slug, supplier, net, pship] of [[STOP, partnerId, 20000, partnershipId], [NORATE, partnerId, null, partnershipId], [OWN, host, null, null]]) {
    const id = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', $6, 25000, 'instant', 'published', true, true, current_date) RETURNING id`,
    [host, supplier, pship, slug, `Payout check ${slug.split('-')[2]}`, net])).rows[0].id
    productIds.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
      VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 40, current_date)`, [host, id])
  }
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const adminId = (await db.query(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).rows[0].id

  console.log('== a partner\'s stop copies its rate and terms at submit; the host\'s own copies nothing')
  const b1 = await book([STOP, OWN, NORATE])
  const l1 = await linesOf(b1)
  const stop1 = l1.find(l => l.product_slug === STOP)
  check(stop1?.unit_net_pesewas === 20000 && JSON.stringify(stop1.partner_terms) === JSON.stringify([{ minDaysBefore: 14, partnerKeepsPercent: 0 }, { minDaysBefore: 7, partnerKeepsPercent: 50 }, { minDaysBefore: 0, partnerKeepsPercent: 100 }]), `the partner's stop: 200.00 a unit and the agreement's scale (${stop1?.unit_net_pesewas}, ${JSON.stringify(stop1?.partner_terms)})`)
  const own1 = l1.find(l => l.product_slug === OWN)
  check(own1?.unit_net_pesewas === null && own1.partner_terms === null, 'the host\'s own stop copies nothing')
  check((await admin('GET', `/api/bookings/${b1.code}?token=${encodeURIComponent(b1.token)}`)).text.includes('unitNet') === false, 'the guest\'s view never shows the partner\'s rate')

  console.log('== the list: delivered stops up to yesterday and late cancellations; nothing else')
  await payNow(b1)
  await happened(b1)
  // A late cancellation: cancelled 10 days before the trip (D9: the partner keeps half)
  const b2 = await book([STOP], { date: inDays(10) })
  await payNow(b2)
  // An early one: 20 days' notice, the partner keeps nothing
  const b3 = await book([STOP], { date: inDays(20) })
  await payNow(b3)
  // A trip today: not owed until tomorrow
  const b4 = await book([STOP], { date: inDays(40) })
  await payNow(b4)
  await happened(b4, today)
  twoFactorUser = adminId
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  for (const b of [b2, b3]) {
    const p = await admin('GET', `/api/host/senchi/bookings/${b.code}/cancel?why=guest`)
    r = await admin('POST', `/api/host/senchi/bookings/${b.code}/cancel`, { why: 'guest', expectRefundPesewas: p.json.refundPesewas })
    if (r.status !== 200) throw new Error(`cancel returned ${r.status}: ${r.text.slice(0, 200)}`)
  }
  await db.query(`UPDATE booking SET cancelled_at = $2::date + time '15:00', on_date = $3 WHERE code = $1`, [b2.code, lastSunday, plus(lastSunday, 10)])
  await db.query(`UPDATE booking_line SET on_date = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b2.code, plus(lastSunday, 10)])
  await db.query(`UPDATE booking SET cancelled_at = $2::date + time '15:00', on_date = $3 WHERE code = $1`, [b3.code, lastSunday, plus(lastSunday, 20)])
  await db.query(`UPDATE booking_line SET on_date = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b3.code, plus(lastSunday, 20)])

  const anon = person(H)
  check((await list(anon)).status === 401 && (await build(anon)).status === 401, 'signed out: the list and the build are 401')
  const staff = {}
  for (const role of ['member', 'owner']) {
    const email = `payout-${role}-${suffix}@example.com`
    const password = `Po-${suffix}-Passw0rd!`
    r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Payout check ${role}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const id = (await db.query(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).rows[0].id
    userIds.push(id)
    await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), host, id, role])
    staff[role] = { id, call: person(H) }
    r = await staff[role].call('POST', '/api/auth/sign-in/email', { email, password }, `10.72.0.${role === 'member' ? 1 : 2}`)
    if (r.status !== 200) throw new Error(`sign-in as ${role} returned ${r.status}`)
  }
  check((await build(staff.member.call)).status === 403, 'a member can\'t build the list (403)')
  r = await build(staff.owner.call)
  check(r.status === 200 && r.json.upTo === yesterday && r.json.weekOf === monday, `the owner builds this week's list, stops up to ${yesterday} (${r.status} ${r.json?.weekOf} ${r.json?.upTo})`)
  let po = await openPayout()
  let items = po ? await itemsOf(po.id) : []
  check(items.length === 2 && items.find(i => i.booking_code === b1.code)?.amount_pesewas === 40000 && items.find(i => i.booking_code === b1.code)?.kind === 'delivered', `delivered: 2 × 200.00 = 400.00 (${JSON.stringify(items.find(i => i.booking_code === b1.code))})`)
  const late = items.find(i => i.booking_code === b2.code)
  check(late?.kind === 'late_cancel' && late.keeps_percent === 50 && late.amount_pesewas === 20000, `cancelled 10 days before: the partner keeps half, 200.00 (${JSON.stringify(late)})`)
  check(!items.some(i => [b3.code, b4.code].includes(i.booking_code)), '14+ days\' notice keeps nothing; a trip today isn\'t owed until tomorrow')
  check(po?.amount_pesewas === 60000 && /^PO-\d{8}-\d{2}$/.test(po.code), `one payout of 600.00 (${po?.code} ${po?.amount_pesewas})`)
  r = await list(staff.member.call)
  check(r.status === 200 && ours(r).length === 1 && ours(r)[0].stops === 2 && r.json.noRate.some(n => n.bookingCode === b1.code), `a member reads the list; the stop with no rate is listed apart (${JSON.stringify(r.json?.noRate?.filter(n => n.bookingCode === b1.code))})`)
  check(r.json.canMarkPaid === false && r.json.canTransfer === false, 'a member sees no buttons to pay')
  r = await build(staff.owner.call)
  check(r.status === 200 && (await openPayout()).amount_pesewas === 60000 && (await itemsOf(po.id)).length === 2, `building again adds nothing (${r.json?.stops} new)`)

  console.log('== the statement adds up and names no guest')
  const month = delivered.slice(0, 7)
  r = await staff.member.call('GET', `/api/host/senchi/payouts/statement?partner=${partnerId}&month=${month}&format=csv`)
  const csv = r.text.split('\r\n')
  const csvRow = csv.find(l => l.includes(b1.code))
  check(r.status === 200 && csvRow === `${delivered},${b1.code},Payout check stop,Delivered,2,200.00,100,400.00,${po.code},owed,,,`, `CSV row for the delivered stop (${csvRow})`)
  check(!r.text.includes(GUEST) && !r.text.includes('0000007'), 'no guest name or phone in the CSV')
  const pdf = await fetch(`${H}/api/host/senchi/payouts/statement?partner=${partnerId}&month=${month}&format=pdf`, { headers: { cookie: '' } })
  check(pdf.status === 401, `signed out: the statement is 401 (got ${pdf.status})`)
  r = await admin('GET', `/api/host/senchi/payouts/statement?partner=${partnerId}&month=${month}&format=pdf`)
  check(r.status === 200 && r.text.startsWith('%PDF-1.4') && r.text.includes(b1.code) && !r.text.includes(GUEST), `a PDF with the booking code and no guest (${r.status})`)
  r = await admin('GET', `/api/host/senchi/payouts/statement?partner=${partnerId}&month=2027-13&format=csv`)
  check(r.status === 400, `a month that doesn't exist is 400 (got ${r.status})`)

  console.log('== marking paid by hand: two-step sign-in, the amount shown, once')
  r = await staff.member.call('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'MM58233671', expectPesewas: 60000 })
  check(r.status === 403, `a member can't (403, got ${r.status})`)
  r = await staff.owner.call('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'MM58233671', expectPesewas: 60000 })
  check(r.status === 403 && /Two-step/.test(r.text), `an owner without two-step sign-in can't (got ${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [staff.owner.id])
  r = await staff.owner.call('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'MM58233671', expectPesewas: 50000 })
  check(r.status === 409 && (await openPayout())?.id === po.id, `another amount changes nothing (409, got ${r.status})`)
  r = await staff.owner.call('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'MM58233671', expectPesewas: 60000 })
  let row = (await db.query(`SELECT status, method, reference, paid_by FROM payout WHERE id = $1`, [po.id])).rows[0]
  check(r.status === 200 && row.status === 'paid' && row.method === 'manual' && row.reference === 'MM58233671' && row.paid_by === staff.owner.id, `paid by hand with its reference (${JSON.stringify(row)})`)
  r = await staff.owner.call('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'MM58233671', expectPesewas: 60000 })
  check(r.status === 409, `marking it paid again is 409 (got ${r.status})`)
  const audit = (await db.query(`SELECT action FROM audit_log WHERE target_id = $1`, [po.code])).rows.map(x => x.action)
  check(audit.includes('payout.marked_paid'), `audited (${audit.join(', ')})`)
  r = await admin('GET', `/api/host/senchi/payouts/statement?partner=${partnerId}&month=${month}&format=csv`)
  check(r.text.split('\r\n').find(l => l.includes(b1.code))?.endsWith(`,paid,${today},mobile money,MM58233671`), 'the statement shows it paid by mobile money, with the reference')

  /** A new delivered stop, built onto a new open payout */
  async function owedAgain(guests = 1) {
    const b = await book([STOP], { guests })
    await payNow(b)
    await happened(b)
    await build(staff.owner.call)
    return await openPayout()
  }

  if (!transfersOn) {
    console.log('== payouts off: pay now is refused')
    const p2 = await owedAgain()
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/send`, { expectPesewas: p2.amount_pesewas })
    check(r.status === 409 && /switched off/.test(r.text), `pay now with payouts off is 409 (got ${r.status})`)
  }
  else {
    console.log('== pay now: register the partner\'s mobile money, send, approve with the code')
    const p2 = await owedAgain()
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/send`, { expectPesewas: p2.amount_pesewas })
    check(r.status === 409 && /no mobile-money account/.test(r.text), `nothing to send to yet (409, got ${r.status})`)
    r = await staff.owner.call('POST', '/api/host/senchi/payouts/recipients', { partnerId, name: 'Payout Check Partner', phone: MOMO, network: 'MTN' })
    check(r.status === 403, `a host owner can't register it: sys-admins only (got ${r.status})`)
    r = await admin('POST', '/api/host/senchi/payouts/recipients', { partnerId, name: 'Payout Check Partner', phone: MOMO, network: 'MTN' })
    const ref = (await db.query(`SELECT payout_recipient_ref, payout_method FROM partner_profile WHERE organization_id = $1`, [partnerId])).rows[0]
    check(r.status === 200 && /^RCP_/.test(ref.payout_recipient_ref) && paystack.state.recipients.at(-1)?.account_number === MOMO && paystack.state.recipients.at(-1).bank_code === 'MTN', `registered with Paystack; we keep its code only (${ref.payout_recipient_ref})`)
    const stored = JSON.stringify((await db.query(`SELECT * FROM partner_profile WHERE organization_id = $1`, [partnerId])).rows) + JSON.stringify((await db.query(`SELECT details FROM audit_log WHERE target_id = $1`, [partnerId])).rows)
    check(!stored.includes('240000005'), 'the number is in no row and no audit entry')
    r = await staff.owner.call('POST', `/api/host/senchi/payouts/${p2.id}/send`, { expectPesewas: p2.amount_pesewas })
    check(r.status === 403, `a host owner can't send money from Paystack (403, got ${r.status})`)
    await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
    for (const [path, body] of [[`/send`, { expectPesewas: p2.amount_pesewas }], [`/otp`, { otp: '123456' }]]) {
      r = await admin('POST', `/api/host/senchi/payouts/${p2.id}${path}`, body)
      check(r.status === 403 && /Two-step/.test(r.text), `a sys-admin without two-step sign-in can't ${path.slice(1)} (got ${r.status})`)
    }
    r = await admin('POST', '/api/host/senchi/payouts/recipients', { partnerId, name: 'Payout Check Partner', phone: MOMO, network: 'MTN' })
    check(r.status === 403 && /Two-step/.test(r.text), `nor register mobile money (got ${r.status})`)
    await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
    // D12's cap: above GH₵20,000 pay now refuses and says pay by hand
    await db.query(`UPDATE payout SET amount_pesewas = 2000100 WHERE id = $1`, [p2.id])
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/send`, { expectPesewas: 2000100 })
    check(r.status === 409 && /GH₵20,000/.test(r.text) && paystack.state.transfers.size === 0, `above GH₵20,000 pay now refuses and nothing goes to Paystack (got ${r.status})`)
    await db.query(`UPDATE payout SET amount_pesewas = $2 WHERE id = $1`, [p2.id, p2.amount_pesewas])
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/send`, { expectPesewas: p2.amount_pesewas + 1 })
    check(r.status === 409 && (await db.query(`SELECT status FROM payout WHERE id = $1`, [p2.id])).rows[0].status === 'owed', `another amount sends nothing (409, got ${r.status})`)
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/send`, { expectPesewas: p2.amount_pesewas })
    row = (await db.query(`SELECT status, reference, transfer_code FROM payout WHERE id = $1`, [p2.id])).rows[0]
    const sent = paystack.state.transfers.get(row.reference)
    check(r.status === 200 && row.status === 'awaiting_otp' && sent?.amount === p2.amount_pesewas && sent.recipient === ref.payout_recipient_ref, `Paystack holds it for the code: ${p2.amount_pesewas} to ${sent?.recipient} (${r.status} ${row.status})`)
    check(sent?.reason === `${brandLead(siteBrand())} payout ${(await db.query(`SELECT code FROM payout WHERE id = $1`, [p2.id])).rows[0].code}`, `the partner's bank reads the platform's name and the payout's code (${sent?.reason})`)
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/send`, { expectPesewas: p2.amount_pesewas })
    check(r.status === 409 && paystack.state.transfers.size === 1, `a second click sends nothing (409, got ${r.status})`)
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/otp`, { otp: '000000' })
    check(r.status === 400 && (await db.query(`SELECT status FROM payout WHERE id = $1`, [p2.id])).rows[0].status === 'awaiting_otp', `a wrong code changes nothing (400, got ${r.status})`)
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/otp`, { resend: true })
    check(r.status === 200 && paystack.state.otpResends === 1, `a new code can be asked for (got ${r.status})`)
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/otp`, { otp: '123456' })
    row = (await db.query(`SELECT status, method, paid_at FROM payout WHERE id = $1`, [p2.id])).rows[0]
    check(r.status === 200 && row.status === 'paid' && row.method === 'paystack' && row.paid_at, `approved and paid (${r.status} ${row.status})`)
    const logged = JSON.stringify((await db.query(`SELECT details FROM audit_log WHERE target_id = (SELECT code FROM payout WHERE id = $1)`, [p2.id])).rows)
    check(!logged.includes('123456') && !logged.includes('000000'), 'the code is in no audit entry')
    let n = await notify(H, sk, 'transfer.success', { id: paystack.state.nextId, reference: (await db.query(`SELECT reference FROM payout WHERE id = $1`, [p2.id])).rows[0].reference, transfer_code: row.transfer_code, amount: p2.amount_pesewas, currency: 'GHS', status: 'success' })
    eventKeys.push(`transfer.success:${paystack.state.nextId}`)
    let ev = await handled(db, `transfer.success:${paystack.state.nextId++}`, 80)
    check(n.status === 200 && /payout PO-.* paid/.test(ev?.note ?? ''), `Paystack's notice agrees: still paid (${ev?.note})`)

    console.log('== a reversal makes it owed again')
    const pay2ref = (await db.query(`SELECT reference FROM payout WHERE id = $1`, [p2.id])).rows[0].reference
    paystack.state.transfers.get(pay2ref).status = 'reversed'
    const rid = paystack.state.nextId++
    await notify(H, sk, 'transfer.reversed', { id: rid, reference: pay2ref, amount: p2.amount_pesewas, currency: 'GHS', status: 'reversed' })
    eventKeys.push(`transfer.reversed:${rid}`)
    ev = await handled(db, `transfer.reversed:${rid}`, 80)
    row = (await db.query(`SELECT status, failure FROM payout WHERE id = $1`, [p2.id])).rows[0]
    check(row.status === 'failed' && /reversed/.test(row.failure ?? ''), `failed: owed again (${row.status}: ${row.failure})`)
    const raised = (await db.query(`SELECT kind FROM money_attention WHERE reference = (SELECT code FROM payout WHERE id = $1)`, [p2.id])).rows.map(x => x.kind)
    check(raised.includes('payout_problem'), `Josh is told (${raised.join(', ')})`)
    const forged = paystack.state.nextId++
    await notify(H, sk, 'transfer.success', { id: forged, reference: pay2ref, amount: p2.amount_pesewas, currency: 'GHS', status: 'success' })
    eventKeys.push(`transfer.success:${forged}`)
    await handled(db, `transfer.success:${forged}`, 80)
    check((await db.query(`SELECT status FROM payout WHERE id = $1`, [p2.id])).rows[0].status === 'failed', 'a notice Paystack\'s record disagrees with changes nothing')

    console.log('== Paystack refuses: nothing went out, still owed')
    paystack.state.transferMode = 'refuse'
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/send`, { expectPesewas: p2.amount_pesewas })
    row = (await db.query(`SELECT status, failure FROM payout WHERE id = $1`, [p2.id])).rows[0]
    check(r.status === 200 && row.status === 'failed' && /Paystack said no/.test(row.failure ?? ''), `failed with Paystack's reason (${row.status}: ${row.failure})`)
    // The first attempt's transfer turns up after a new attempt was made: Josh is told, nothing changes
    const oldRef = pay2ref
    const late = paystack.state.nextId++
    await notify(H, sk, 'transfer.success', { id: late, reference: oldRef, amount: p2.amount_pesewas, currency: 'GHS', status: 'success' })
    eventKeys.push(`transfer.success:${late}`)
    ev = await handled(db, `transfer.success:${late}`, 80)
    check(/earlier transfer; raised|matches no payout; raised/.test(ev?.note ?? '') && (await db.query(`SELECT status FROM payout WHERE id = $1`, [p2.id])).rows[0].status === 'failed', `a notice for the earlier attempt is raised for Josh, not applied (${ev?.note})`)


    console.log('== no answer from Paystack: it stays sending, never sent again blind, until a check finds it')
    paystack.state.transferMode = 'silent'
    const before = paystack.state.transfers.size
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/send`, { expectPesewas: p2.amount_pesewas })
    row = (await db.query(`SELECT status, failure FROM payout WHERE id = $1`, [p2.id])).rows[0]
    check(row.status === 'sending' && /No clear answer/.test(row.failure ?? ''), `sending, to be checked (${row.status}: ${row.failure})`)
    r = await admin('POST', `/api/host/senchi/payouts/${p2.id}/send`, { expectPesewas: p2.amount_pesewas })
    check(r.status === 409 && paystack.state.transfers.size === before + 1, `pay now again is refused: nothing more went to Paystack (${r.status})`)
    r = await staff.owner.call('POST', `/api/host/senchi/payouts/${p2.id}/check`)
    row = (await db.query(`SELECT status FROM payout WHERE id = $1`, [p2.id])).rows[0]
    check(r.status === 200 && row.status === 'paid', `the check finds it went out: paid (${r.status} ${row.status})`)
    paystack.state.transferMode = 'otp'

    console.log('== a send that never reached Paystack (the server stopped): owed again only after 10 minutes')
    const p3 = await owedAgain()
    const ghost = `snch_po_ghost_${suffix}`
    await db.query(`UPDATE payout SET status = 'sending', method = 'paystack', reference = $2, sent_at = now() WHERE id = $1`, [p3.id, ghost])
    r = await staff.owner.call('POST', `/api/host/senchi/payouts/${p3.id}/check`)
    check(r.status === 200 && (await db.query(`SELECT status FROM payout WHERE id = $1`, [p3.id])).rows[0].status === 'sending', `just sent and unknown to Paystack: still sending, it may be on its way (${r.json?.status})`)
    await db.query(`UPDATE payout SET sent_at = now() - interval '11 minutes' WHERE id = $1`, [p3.id])
    r = await staff.owner.call('POST', `/api/host/senchi/payouts/${p3.id}/check`)
    row = (await db.query(`SELECT status, failure FROM payout WHERE id = $1`, [p3.id])).rows[0]
    check(row.status === 'failed' && /nothing went out/.test(row.failure ?? ''), `after 10 minutes Paystack still has none: owed again (${row.status}: ${row.failure})`)
  }

  console.log('== affiliates on the list: last month\'s earnings, once they reach the smallest payout (#533, D228)')
  const prevEnd = day(Date.parse(`${today.slice(0, 7)}-01T00:00:00Z`) - 86_400_000)
  const prevMonth = prevEnd.slice(0, 7)
  const AFF = `Payout check affiliate ${suffix}`
  affiliateId = (await db.query(`INSERT INTO affiliate (id, slug, name) VALUES (gen_random_uuid(), $1, $2) RETURNING id`, [`payout-aff-${suffix}`, AFF])).rows[0].id
  const earn = async (amount, on) => {
    const b = await book([STOP])
    await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, status) VALUES (gen_random_uuid(), $1, (SELECT id FROM booking WHERE code = $2), $2, $3, $4, $4, 'owed')`, [affiliateId, b.code, on, amount])
    return b
  }
  const affPayouts = async () => (await db.query(`SELECT * FROM payout WHERE affiliate_id = $1 ORDER BY created_at`, [affiliateId])).rows
  const earningsOf = async () => (await db.query(`SELECT booking_code, status, payout_id, reference, paid_at, withheld_pesewas FROM affiliate_earning WHERE affiliate_id = $1 ORDER BY on_date`, [affiliateId])).rows
  const ea = await earn(3000, `${prevMonth}-10`)
  r = await build(staff.owner.call)
  check(r.status === 200 && (await affPayouts()).length === 0 && r.json.affiliatesCarried >= 1, `30.00 from last month is under the smallest payout (50.00): nothing on the list, it carries (${r.json?.affiliatesCarried} carried)`)
  const eb = await earn(4000, prevEnd)
  const ec = await earn(2500, today)
  r = await build(staff.owner.call)
  let [ap] = await affPayouts()
  let earned = await earningsOf()
  check(ap?.amount_pesewas === 7000 && ap.partner_organization_id === null && ap.organization_id === host && earned.filter(e => e.payout_id === ap.id).map(e => e.booking_code).sort().join() === [ea.code, eb.code].sort().join(), `with 40.00 more (the month's last day) last month's 70.00 joins one payout, the 30.00 carried included (${ap?.amount_pesewas})`)
  check(earned.find(e => e.booking_code === ec.code)?.payout_id === null, 'this month\'s 25.00 waits for the month to end')
  r = await list()
  const al = (r.json?.payouts ?? []).find(p => p.affiliateId === affiliateId)
  check(al?.payeeKind === 'affiliate' && al.partner === AFF && al.partnerId === null && al.stops === 2 && al.canTransfer === false && al.oldestOn === `${prevMonth}-10`, `on the list as the affiliate: 2 bookings, oldest ${al?.oldestOn}, no recipient yet (${JSON.stringify(al)})`)
  r = await staff.member.call('GET', `/api/host/senchi/payouts/${ap.id}`)
  check(r.status === 200 && r.json.items.length === 2 && r.json.items.every(i => i.kind === 'affiliate' && i.units === 1) && r.json.items.map(i => i.amountPesewas).join() === '3000,4000', `its bookings: one share each (${JSON.stringify(r.json?.items?.map(i => [i.bookingCode, i.amountPesewas]))})`)
  r = await build(staff.owner.call)
  check((await affPayouts()).length === 1 && (await affPayouts())[0].amount_pesewas === 7000, 'building again adds nothing')
  r = await admin('GET', '/api/admin/affiliates')
  let afr = (r.json?.affiliates ?? r.json)?.find?.(a => a.id === affiliateId)
  check(afr?.owedPesewas === 2500 && afr.onPayoutPesewas === 7000 && afr.paidPesewas === 0, `System → Affiliates: 25.00 not on a payout, 70.00 on the list (${afr?.owedPesewas}, ${afr?.onPayoutPesewas})`)
  r = await admin('POST', `/api/admin/affiliates/${affiliateId}/paid`, { reference: 'momo-aff-hand', confirm: true, expectPesewas: 2500 })
  check(r.status === 409 && /smallest payout/.test(r.text) && (await earningsOf()).every(e => e.status === 'owed'), `Mark paid by hand takes only this month's, off the list: 25.00 is under the smallest payout (409, got ${r.status})`)

  console.log('== an affiliate\'s statement names no guest')
  r = await staff.member.call('GET', `/api/host/senchi/payouts/statement?affiliate=${affiliateId}&month=${prevMonth}&format=csv`)
  const aRows = r.text.split('\r\n')
  check(r.status === 200 && aRows.find(l => l.includes(eb.code)) === `${prevEnd},${eb.code},Booking by their link,Affiliate share,1,40.00,100,40.00,${ap.code},owed,,,` && !aRows.some(l => l.includes(ec.code)), `CSV: last month's bookings, each a share, on its payout (${aRows.find(l => l.includes(eb.code))})`)
  check(!r.text.includes(GUEST) && !r.text.includes('0000007'), 'no guest name or phone')
  r = await admin('GET', `/api/host/senchi/payouts/statement?affiliate=${affiliateId}&month=${prevMonth}&format=pdf`)
  check(r.status === 200 && r.text.startsWith('%PDF-1.4') && r.text.includes(`Affiliate: ${AFF}`) && !r.text.includes(GUEST), `a PDF for the affiliate (${r.status})`)
  r = await admin('GET', `/api/host/senchi/payouts/statement?affiliate=${affiliateId}&partner=${partnerId}&month=${prevMonth}&format=csv`)
  const r2 = await admin('GET', `/api/host/senchi/payouts/statement?affiliate=${randomUUID()}&month=${prevMonth}&format=csv`)
  check(r.status === 400 && r2.status === 404, `a partner and an affiliate at once is 400; an affiliate with nothing here 404 (got ${r.status}, ${r2.status})`)

  console.log('== paid by hand: its earnings follow')
  r = await staff.owner.call('POST', `/api/host/senchi/payouts/${ap.id}/paid`, { reference: 'MM-AFF-0001', expectPesewas: 7000 })
  check(r.status === 403 && /82Brands/.test(r.text) && (await affPayouts())[0].status === 'owed', `a host owner can't mark an affiliate paid: 82Brands pays affiliates (403, got ${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  r = await admin('POST', `/api/host/senchi/payouts/${ap.id}/paid`, { reference: 'MM-AFF-0001', expectPesewas: 7000 })
  earned = await earningsOf()
  const onIt = earned.filter(e => e.payout_id === ap.id)
  check(r.status === 200 && onIt.length === 2 && onIt.every(e => e.status === 'paid' && e.reference === 'MM-AFF-0001' && e.paid_at && e.withheld_pesewas === 0), `paid: both earnings paid with its reference, the withholding on the payout (${JSON.stringify(onIt.map(e => e.status))})`)
  r = await admin('GET', '/api/admin/affiliates')
  afr = (r.json?.affiliates ?? r.json)?.find?.(a => a.id === affiliateId)
  check(afr?.paidPesewas === 7000 && afr.onPayoutPesewas === 0 && afr.owedPesewas === 2500, `System → Affiliates: 70.00 paid, 25.00 still to come (${afr?.paidPesewas})`)
  r = await admin('GET', `/api/host/senchi/payouts/statement?affiliate=${affiliateId}&month=${prevMonth}&format=csv`)
  check(r.text.split('\r\n').find(l => l.includes(eb.code))?.endsWith(`,paid,${today},mobile money,MM-AFF-0001`), 'the statement shows it paid, with the reference')

  if (transfersOn) {
    console.log('== an affiliate paid now by Paystack; a reversal makes its earnings owed again')
    await earn(6000, `${prevMonth}-20`)
    await build(staff.owner.call)
    ap = (await affPayouts()).find(p => p.status === 'owed')
    r = await admin('POST', `/api/host/senchi/payouts/${ap.id}/send`, { expectPesewas: 6000 })
    check(r.status === 409 && /Paystack recipient/.test(r.text), `no recipient yet: nothing sent (409, got ${r.status})`)
    await db.query(`UPDATE affiliate SET payout_recipient_ref = 'RCP_payoutcheckaff' WHERE id = $1`, [affiliateId])
    paystack.state.transferMode = 'otp'
    r = await admin('POST', `/api/host/senchi/payouts/${ap.id}/send`, { expectPesewas: 6000 })
    let arow = (await db.query(`SELECT status, reference FROM payout WHERE id = $1`, [ap.id])).rows[0]
    check(r.status === 200 && arow.status === 'awaiting_otp' && paystack.state.transfers.get(arow.reference)?.recipient === 'RCP_payoutcheckaff' && paystack.state.transfers.get(arow.reference).amount === 6000, `sent to the affiliate's recipient, held for the code (${arow.status})`)
    r = await admin('POST', `/api/host/senchi/payouts/${ap.id}/otp`, { otp: '123456' })
    let mine = (await earningsOf()).filter(e => e.payout_id === ap.id)
    check(r.status === 200 && mine.length === 1 && mine[0].status === 'paid' && mine[0].reference === arow.reference, `approved: the payout and its earning paid (${mine[0]?.status})`)
    paystack.state.transfers.get(arow.reference).status = 'reversed'
    const rv = paystack.state.nextId++
    await notify(H, sk, 'transfer.reversed', { id: rv, reference: arow.reference, amount: 6000, currency: 'GHS', status: 'reversed' })
    eventKeys.push(`transfer.reversed:${rv}`)
    await handled(db, `transfer.reversed:${rv}`, 80)
    arow = (await db.query(`SELECT status FROM payout WHERE id = $1`, [ap.id])).rows[0]
    mine = (await earningsOf()).filter(e => e.payout_id === ap.id)
    check(arow.status === 'failed' && mine[0]?.status === 'owed' && mine[0].paid_at === null && mine[0].reference === null, `reversed: the payout owed again, its earning too (${arow.status}, ${mine[0]?.status})`)
  }

  console.log('== System\'s Mark paid by hand: only this month\'s earnings, never one on the list')
  const onListBefore = (await earningsOf()).filter(e => e.payout_id).map(e => `${e.booking_code}:${e.status}`).join()
  const ed = await earn(6000, today)
  // This month off the list: 25.00 + 60.00 = 85.00; with what's on the list it would be more, and refused
  r = await admin('POST', `/api/admin/affiliates/${affiliateId}/paid`, { reference: 'momo-aff-hand', confirm: true, expectPesewas: 8500 })
  earned = await earningsOf()
  check(r.status === 200 && earned.filter(e => [ec.code, ed.code].includes(e.booking_code)).every(e => e.status === 'paid' && e.reference === 'momo-aff-hand' && !e.payout_id), `85.00 of this month paid by hand (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  check(earned.filter(e => e.payout_id).map(e => `${e.booking_code}:${e.status}`).join() === onListBefore, 'nothing on a payout was touched')
  await earn(7000, `${prevMonth}-25`)
  r = await admin('POST', `/api/admin/affiliates/${affiliateId}/paid`, { reference: 'momo-aff-hand-2', confirm: true, expectPesewas: 7000 })
  check(r.status === 409 && /payout list/.test(r.text) && (await earningsOf()).filter(e => e.reference === 'momo-aff-hand-2').length === 0, `last month's 70.00 off the list is the payout list's: refused by hand (409, got ${r.status})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err))
}
finally {
  const ids = [...codes]
  if (affiliateId) {
    await db.query(`DELETE FROM money_attention WHERE kind = 'payout_problem' AND reference IN (SELECT code FROM payout WHERE affiliate_id = $1)`, [affiliateId])
    await db.query(`DELETE FROM affiliate_earning WHERE affiliate_id = $1`, [affiliateId])
    await db.query(`DELETE FROM payout WHERE affiliate_id = $1`, [affiliateId])
    await db.query(`DELETE FROM affiliate WHERE id = $1`, [affiliateId])
  }
  if (partnerId) {
    await db.query(`DELETE FROM money_attention WHERE kind = 'payout_problem' AND (reference IN (SELECT code FROM payout WHERE partner_organization_id = $1) OR reference LIKE 'snch_po_%')`, [partnerId])
    await db.query(`DELETE FROM payout_item WHERE payout_id IN (SELECT id FROM payout WHERE partner_organization_id = $1)`, [partnerId])
    await db.query(`DELETE FROM payout WHERE partner_organization_id = $1`, [partnerId])
  }
  if (ids.length) {
    await db.query(`DELETE FROM payout_item WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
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
    await db.query(`DELETE FROM "user" WHERE id = $1`, [id]).catch(() => {})
  }
  for (const id of productIds) {
    await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [id])
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [id])
    await db.query(`DELETE FROM product WHERE id = $1`, [id])
  }
  if (partnerId) {
    await db.query(`DELETE FROM partner_profile WHERE organization_id = $1`, [partnerId])
    await db.query(`DELETE FROM partnership WHERE id = $1`, [partnershipId])
    await db.query(`DELETE FROM organization WHERE id = $1`, [partnerId]).catch(() => {})
  }
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} payout check(s) failed`)
  process.exit(1)
}
console.log('\nAll payout checks passed')
