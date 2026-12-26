#!/usr/bin/env node
/**
 * Partner logins end to end (#64, D168, D169), against a running server, its
 * database and a stand-in Paystack (scripts/lib).
 *
 * - signed out, the partner routes are 401; a partner's member reads but
 *   can't answer (403);
 * - once the guest has paid, the ask is on the partner's Home with what
 *   they're paid, and no guest name, phone or guest price anywhere;
 * - the minute job tells the partner once: `partner_notified_at` is set and
 *   one `partner.ask_told` audit row names no address;
 * - a yes confirms the booking; a stop is answered once (409);
 * - a no needs a reason and the confirm (400 without), then cancels and
 *   refunds in full, with the reason kept; no two-step sign-in is asked of
 *   the partner (D168);
 * - a booking not paid yet is not shown and can't be answered (409);
 * - Trips and Your money show their own stops and payouts; a statement from
 *   a host they don't supply is 404; their pages render.
 *
 * Usage: node scripts/partner-portal-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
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
const PSLUG = `portal-partner-${suffix}`
const ASK = `test-portal-ask-${suffix}`
const GUEST = `Portal guest ${suffix}`
const PHONE = '024 000 0012'
const codes = new Set()
const eventKeys = []
const userIds = []
let partnerId = null
let productId = null
let wxProductId = null
let payoutId = null
let affId = null
let otherAffId = null
let affPayoutId = null
const groupPlans = []
let ip = 0

async function book(guests = 2, date = inDays(30), extra = {}, headers = {}) {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date, guests, stops: [ASK], idempotencyKey: randomUUID(), contact: { name: GUEST, phone: PHONE }, acceptTerms: true, ...extra }, `10.80.0.${++ip}`, headers)
  if (r.json?.code) codes.add(r.json.code)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  return r.json
}
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.81.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
}
const view = async b => (await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)).json
const lineOf = async b => (await db.query(`SELECT l.* FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [b.code])).rows[0]
const P = `/api/partner/${PSLUG}`

// The minute's jobs, asked for while waiting instead of waiting for the clock: six waits of a minute took the admin group past its limit (D68)
const minutes = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
minutes.on('error', () => {})
await minutes.start()
const nextMinute = async () => {
  await minutes.send('bookings.partner-timeouts', {})
  await sleep(3000)
}
/** One whole run of the job, over */
async function minuteOver() {
  const id = await minutes.send('bookings.partner-timeouts', {})
  for (let i = 0; i < 90; i++) {
    const state = (await db.query(`SELECT state FROM pgboss.job WHERE id = $1`, [id])).rows[0]?.state
    if (state === 'completed') return
    if (['failed', 'cancelled'].includes(state)) break
    await sleep(1000)
  }
  throw new Error('the minute job did not run to its end')
}

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  partnerId = randomUUID()
  const pship = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_partner, joined_as) VALUES ($1, $2, $3, true, 'partner')`, [partnerId, `Portal partner ${suffix}`, PSLUG])
  await db.query(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES ($1, $2, $3, 'net_rate')`, [pship, host, partnerId])
  // A business number not on the allowlist: the SMS is held by the outbox
  await db.query(`INSERT INTO partner_profile (id, organization_id, partner_type, whatsapp_contact) VALUES (gen_random_uuid(), $1, 'restaurant', '+233205550101')`, [partnerId])
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Portal check lunch', 'per_person', 20000, 26300, 'on_request', 'published', true, true, current_date) RETURNING id`,
  [host, partnerId, pship, ASK])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{12:30}', 20, current_date)`, [host, productId])

  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const staff = {}
  for (const role of ['member', 'owner']) {
    const email = `portal-${role}-${suffix}@example.com`
    const password = `Pp-${suffix}-Passw0rd!`
    r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Portal ${role}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const id = (await db.query(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).rows[0].id
    userIds.push(id)
    await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), partnerId, id, role])
    staff[role] = person(H)
    r = await staff[role]('POST', '/api/auth/sign-in/email', { email, password }, `10.82.0.${role === 'member' ? 1 : 2}`)
    if (r.status !== 200) throw new Error(`sign-in as ${role} returned ${r.status}`)
  }
  const owner = staff.owner
  const anon = person(H)

  console.log('== signed out, and a member who reads')
  for (const path of [`${P}/home`, `${P}/trips`, `${P}/money`]) {
    r = await anon('GET', path); check(r.status === 401, `signed out: GET ${path.replace(PSLUG, 'p')} → 401 (got ${r.status})`)
  }
  r = await anon('POST', `${P}/lines/${randomUUID()}/answer`, { answer: 'accept' }); check(r.status === 401, `signed out: answer → 401 (got ${r.status})`)

  console.log('== a paid ask is on the partner\'s Home, with no guest details')
  const b1 = await book(3)
  r = await owner('GET', `${P}/home`)
  check(r.status === 200 && r.json.asks.length === 0, `before payment there is nothing to answer (got ${r.status}, ${r.json?.asks?.length})`)
  await payNow(b1)
  check((await view(b1)).status === 'awaiting_partner', 'paid: awaiting_partner')
  r = await owner('GET', `${P}/home`)
  const ask = r.json?.asks?.find(a => a.code === b1.code)
  check(r.status === 200 && ask && ask.toPartnerPesewas === 60000 && ask.unitNetPesewas === 20000 && ask.state === 'to_answer' && ask.partnerDueAt && r.json.canAnswer === true, `the ask: 3 × 200.00 = 600.00 to them, with its deadline (got ${JSON.stringify(ask)?.slice(0, 160)})`)
  check(!r.text.includes(GUEST) && !/240000012|024 000 0012/.test(r.text) && !/[:,]26300\b/.test(r.text) && !/unitPrice|amountPesewas|contact/.test(r.text), 'no guest name, phone, guest price or contact in the partner\'s view')
  r = await staff.member('GET', `${P}/home`)
  check(r.status === 200 && r.json.canAnswer === false && r.json.asks.some(a => a.code === b1.code), `a member sees the ask but may not answer (canAnswer ${r.json?.canAnswer})`)
  r = await staff.member('POST', `${P}/lines/${ask.lineId}/answer`, { answer: 'accept' })
  check(r.status === 403, `a member's yes → 403 (got ${r.status})`)

  console.log('== the minute job tells the partner once')
  let told = null
  for (let i = 0; i < 25 && !told; i++) {
    told = (await lineOf(b1)).partner_notified_at
    if (!told) await nextMinute()
  }
  const audits = (await db.query(`SELECT status, details FROM audit_log WHERE action = 'partner.ask_told' AND target_id = $1`, [b1.code])).rows
  check(!!told && audits.length === 1, `told once (notified ${told ? 'yes' : 'no'}, ${audits.length} audit row)`)
  const d = JSON.parse(audits[0]?.details ?? '{}')
  // CI sets up both email and a stand-in SMS, and neither the owner nor the business number is on the allowlist: both must be held
  check(d.sms === 'held' && d.email === 'held' && !/@|\+233|0205550101/.test(audits[0]?.details ?? ''), `the SMS and the email held by the outbox; no address in the audit (${audits[0]?.details})`)

  console.log('== yes confirms; a stop is answered once')
  r = await owner('POST', `${P}/lines/${ask.lineId}/answer`, { answer: 'accept' })
  check(r.status === 200 && r.json?.code === b1.code && (await view(b1)).status === 'confirmed', `the partner's yes: confirmed (got ${r.status} ${r.json?.result})`)
  const l1 = await lineOf(b1)
  check(l1.status === 'accepted' && l1.answered_by === userIds[1], 'the line is accepted, by the partner\'s owner')
  r = await owner('POST', `${P}/lines/${ask.lineId}/answer`, { answer: 'accept' })
  check(r.status === 409, `a second answer → 409 (got ${r.status})`)

  console.log('== a booking from a surprise plan tells the partner (#134, D180)')
  const groupCall = async (path, body, token) => {
    const res = await fetch(H + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.82.0.${++ip}`, ...(token ? { 'x-group-member': token } : {}) }, body: JSON.stringify(body) })
    return { status: res.status, json: await res.json().catch(() => null) }
  }
  const sharePlan = phone => groupCall('/api/groups', { plan: { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [{ product: ASK, label: 'Ask' }] }, firstName: 'Efua', phone })
  const shared = await sharePlan('+44 7700 900310')
  const plainPlan = await sharePlan('+44 7700 900311')
  const gCode = shared.json?.code
  // Booked first, made a surprise after: the booking says so from then on, read from the plan.
  // Only an organiser books a shared plan, by their token (#101, D177)
  const bs = await book(2, inDays(30), { group: gCode }, { 'x-group-member': shared.json?.token })
  const bp = await book(2, inDays(30), { group: plainPlan.json?.code }, { 'x-group-member': plainPlan.json?.token })
  await payNow(bs)
  check((await view(bs)).surprise === false, 'before the plan is a surprise, its booking isn\'t')
  r = await groupCall(`/api/groups/${gCode}/act`, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.' }, shared.json?.token)
  check(shared.status === 201 && r.status === 200, `the shared plan made a surprise after booking (${shared.status}, ${r.status})`)
  r = await owner('GET', `${P}/home`)
  const sAsk = r.json?.asks?.find(a => a.code === bs.code)
  check(sAsk?.surprise === true && !r.text.includes('Kojo'), `the partner's Home marks it a surprise and never names the guest of honour (${sAsk?.surprise})`)
  r = await owner('GET', `${P}/trips?when=upcoming`)
  check(r.json?.stops?.find(x => x.code === bs.code)?.surprise === true && !r.text.includes('Kojo'), `Trips marks it too (${r.json?.stops?.find(x => x.code === bs.code)?.surprise})`)
  check((await view(bs)).surprise === true && (await view(bp)).surprise === false, 'the booker\'s page knows it is a surprise; a plain plan\'s booking isn\'t')
  const tripOf = async b => (await admin('GET', `/api/bookings/${b.code}/trip?token=${encodeURIComponent(b.token)}`)).json?.path
  const sPath = await tripOf(bs)
  check(!!sPath && (await admin('GET', `/api/trips/${sPath.slice(3)}`)).status === 404, `a surprise has no trip card to forward: its link answers 404 (${sPath})`)
  const b1Path = await tripOf(b1)
  check(!!b1Path && (await admin('GET', `/api/trips/${b1Path.slice(3)}`)).status === 200, 'a plain booking\'s trip card still opens')
  r = await groupCall(`/api/groups/${gCode}/act`, { do: 'surprise', on: false }, shared.json?.token)
  check((await view(bs)).surprise === false, 'turned off: the booking is no longer a surprise')
  // Its bookings keep the plan (ON DELETE restrict, D177): the plans go after the bookings, at the end
  groupPlans.push(gCode, plainPlan.json?.code)

  console.log('== no needs a reason and the confirm; then cancels and refunds in full')
  const b2 = await book(2)
  await payNow(b2)
  const ask2 = (await owner('GET', `${P}/home`)).json.asks.find(a => a.code === b2.code)
  r = await owner('POST', `${P}/lines/${ask2.lineId}/answer`, { answer: 'decline' })
  check(r.status === 400, `no without a reason or the confirm → 400 (got ${r.status})`)
  r = await owner('POST', `${P}/lines/${ask2.lineId}/answer`, { answer: 'decline', reason: 'weather', confirm: true })
  check(r.status === 400, `an unknown reason → 400 (got ${r.status})`)
  r = await owner('POST', `${P}/lines/${ask2.lineId}/answer`, { answer: 'decline', reason: 'closed', confirm: false })
  check(r.status === 400, `confirm false → 400 (got ${r.status})`)
  const refundsBefore = paystack.state.refunds.length
  r = await owner('POST', `${P}/lines/${ask2.lineId}/answer`, { answer: 'decline', reason: 'closed', confirm: true })
  const v2 = await view(b2)
  const l2 = await lineOf(b2)
  check(r.status === 200 && v2.status === 'cancelled' && v2.cancelReason === 'partner_declined' && l2.decline_reason === 'partner' && l2.partner_reason === 'closed', `the partner's no, without two-step sign-in: cancelled, reason kept (got ${r.status} ${v2.status} ${l2.partner_reason})`)
  check(paystack.state.refunds.length === refundsBefore + 1, 'and every payment refunded in full')
  const a2 = (await db.query(`SELECT details FROM audit_log WHERE action = 'booking.line_declined' AND target_id = $1`, [b2.code])).rows[0]
  check(/"by":"partner"/.test(a2?.details ?? '') && /"reason":"closed"/.test(a2?.details ?? ''), `audited as the partner's, with the reason (${a2?.details})`)

  console.log('== a booking not paid yet: not shown, and can\'t be answered')
  const b3 = await book(2)
  const l3 = await lineOf(b3)
  r = await owner('GET', `${P}/home`)
  check(!r.text.includes(b3.code), 'not on Home before payment')
  r = await owner('POST', `${P}/lines/${l3.id}/answer`, { answer: 'accept' })
  check(r.status === 409 && /hasn't paid/.test(r.text), `answering it → 409 (got ${r.status})`)
  // Cancelled before it was ever paid: still never shown (D169)
  await db.query(`UPDATE booking SET status = 'cancelled', cancel_reason = 'guest' WHERE code = $1`, [b3.code])
  r = await owner('GET', `${P}/trips?when=upcoming`)
  check(r.status === 200 && !r.text.includes(b3.code), 'an unpaid booking the guest cancelled is not in Trips')

  console.log('== after the deadline a partner\'s yes is too late')
  const b4 = await book(2)
  await payNow(b4)
  const l4 = await lineOf(b4)
  await db.query(`UPDATE booking_line SET partner_due_at = now() + interval '2 seconds' WHERE id = $1`, [l4.id])
  await sleep(3000)
  r = await owner('GET', `${P}/home`)
  check(!r.json.asks.some(a => a.code === b4.code), 'past its deadline, the ask leaves Home')
  r = await owner('POST', `${P}/lines/${l4.id}/answer`, { answer: 'accept' })
  check(r.status === 409 && (await view(b4)).status !== 'confirmed', `a yes after the deadline → 409, not confirmed (got ${r.status}: ${r.json?.statusMessage})`)

  console.log('== the same stop on two days: each answered and timed out on its own (#506)')
  const b5 = await book(2)
  await payNow(b5)
  const l5 = await lineOf(b5)
  const twin = randomUUID()
  await db.query(`INSERT INTO booking_line (id, organization_id, booking_id, product_id, supplier_organization_id, product_slug, label, booking_mode, sort_order, day, on_date, status, asked, partner_due_at, units, unit_label, unit_net_pesewas)
    SELECT $2, organization_id, booking_id, product_id, supplier_organization_id, product_slug, label, booking_mode, 1, 1, on_date + 1, 'requested', true, partner_due_at, units, unit_label, unit_net_pesewas FROM booking_line WHERE id = $1`, [l5.id, twin])
  r = await owner('POST', `${P}/lines/${l5.id}/answer`, { answer: 'accept' })
  check(r.status === 200 && r.json?.result === 'line accepted' && (await view(b5)).status === 'awaiting_partner', `day 1's yes leaves day 2 waiting (${r.json?.result})`)
  await db.query(`UPDATE booking_line SET partner_due_at = now() - interval '1 minute' WHERE id = $1`, [twin])
  let v5 = await view(b5)
  for (let i = 0; i < 25 && v5.status !== 'cancelled'; i++) { await nextMinute(); v5 = await view(b5) }
  check(v5.status === 'cancelled' && v5.cancelReason === 'partner_timeout', `day 2 times out on its own: cancelled, partner_timeout (got ${v5.status} ${v5.cancelReason})`)

  console.log('== Trips and Your money')
  r = await owner('GET', `${P}/trips?when=upcoming`)
  const s1 = r.json?.stops?.find(s => s.code === b1.code)
  const s2 = r.json?.stops?.find(s => s.code === b2.code)
  check(r.status === 200 && s1?.state === 'said_yes' && s2?.state === 'said_no' && !r.json.stops.some(s => s.code === b3.code), `upcoming: said yes, said no; the unpaid one isn't there (${s1?.state}, ${s2?.state})`)
  check(!r.text.includes(GUEST) && !/240000012|024 000 0012/.test(r.text), 'no guest details in Trips')
  payoutId = randomUUID()
  const week = inDays(-7)
  await db.query(`INSERT INTO payout (id, organization_id, partner_organization_id, code, week_of, amount_pesewas, status, method, reference, paid_at) VALUES ($1, $2, $3, $4, $5, 60000, 'paid', 'manual', 'MOMO123', now())`, [payoutId, host, partnerId, `PO-PORTAL-${suffix}`, week])
  await db.query(`INSERT INTO payout_item (id, organization_id, payout_id, booking_line_id, kind, booking_code, label, on_date, units, unit_net_pesewas, keeps_percent, amount_pesewas)
    VALUES (gen_random_uuid(), $1, $2, $3, 'delivered', $4, 'Portal check lunch', $5, 3, 20000, 100, 60000)`, [host, payoutId, l1.id, b1.code, week])
  r = await owner('GET', `${P}/money`)
  const po = r.json?.payouts?.find(p => p.id === payoutId)
  check(r.status === 200 && po?.status === 'paid' && po.reference === 'MOMO123' && po.stops === 1 && r.json.statements.some(s => s.hostId === host && s.month === week.slice(0, 7)), `their payout, paid with its reference, and the month's statement (${JSON.stringify(po)?.slice(0, 120)})`)
  r = await owner('GET', `${P}/statement?host=${host}&month=${week.slice(0, 7)}&format=csv`)
  check(r.status === 200 && r.text.includes(b1.code) && !r.text.includes(GUEST), `the statement as CSV, no guest details (got ${r.status})`)
  r = await owner('GET', `${P}/statement?host=${host}&month=${week.slice(0, 7)}&format=pdf`)
  check(r.status === 200 && r.text.startsWith('%PDF'), `and as PDF (got ${r.status})`)
  r = await owner('GET', `${P}/statement?host=${randomUUID()}&month=${week.slice(0, 7)}&format=csv`)
  check(r.status === 404, `a host they don't supply → 404 (got ${r.status})`)

  console.log('== a partner that is also an affiliate: its affiliate payouts on Your money, apart from its partner payouts (#610, D228)')
  r = await owner('GET', `${P}/money`)
  check(r.status === 200 && r.json.affiliate === null, 'a partner that is no affiliate has no affiliate side')
  affId = (await db.query(`INSERT INTO affiliate (id, slug, name, partner_organization_id) VALUES (gen_random_uuid(), $1, 'Portal affiliate', $2) RETURNING id`, [`portal-aff-${suffix}`, partnerId])).rows[0].id
  otherAffId = (await db.query(`INSERT INTO affiliate (id, slug, name) VALUES (gen_random_uuid(), $1, 'Someone else') RETURNING id`, [`portal-other-${suffix}`])).rows[0].id
  const bid = (code) => `(SELECT id FROM booking WHERE code = '${code}')`
  affPayoutId = randomUUID()
  await db.query(`INSERT INTO payout (id, organization_id, affiliate_id, code, week_of, amount_pesewas, status, method, reference, paid_at) VALUES ($1, $2, $3, $4, $5, 8000, 'paid', 'manual', 'AFFMOMO9', now())`, [affPayoutId, host, affId, `PO-PAFF-${suffix}`, week])
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, status, payout_id, paid_at, reference) VALUES (gen_random_uuid(), $1, ${bid(b1.code)}, $2, $3, 8000, 8000, 'paid', $4, now(), 'AFFMOMO9')`, [affId, b1.code, week, affPayoutId])
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas) VALUES (gen_random_uuid(), $1, ${bid(b2.code)}, $2, $3, 1500, 1500)`, [affId, b2.code, week])
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas) VALUES (gen_random_uuid(), $1, ${bid(b3.code)}, $2, $3, 999, 999)`, [otherAffId, b3.code, week])
  r = await owner('GET', `${P}/money`)
  const ap = r.json?.affiliate?.payouts?.find(p => p.id === affPayoutId)
  check(r.status === 200 && ap?.status === 'paid' && ap.reference === 'AFFMOMO9' && ap.stops === 1 && r.json.affiliate.waitingPesewas === 1500 && r.json.affiliate.owedPesewas === 0, `its affiliate payout, paid with its reference, and what is still waiting (${JSON.stringify(r.json?.affiliate)?.slice(0, 160)})`)
  check(!r.json.payouts.some(p => p.id === affPayoutId) && r.json.owedPesewas === 0 && r.json.payouts.some(p => p.id === payoutId), 'its affiliate payout is not among its partner payouts, and does not add to what is owed as a partner')
  check(r.json.affiliate.statements.some(x => x.hostId === host && x.affiliateId === affId && x.month === week.slice(0, 7)) && !JSON.stringify(r.json).includes(otherAffId), "the affiliate's statement month is listed; another affiliate's earnings are not")
  // Marked paid by hand in System, on no payout; and one affiliate payout still open (#648, D284)
  check(r.json.affiliate.paidByHand?.length === 0 && (await owner('GET', `${P}/home`)).json?.affiliateOwedPesewas === 0, 'nothing paid by hand yet, and Home has no affiliate payout to add')
  await db.query(`UPDATE affiliate_earning SET status = 'paid', paid_at = now(), reference = 'HANDMOMO1', withheld_pesewas = 100, wht_rate_bp = 667 WHERE affiliate_id = $1 AND booking_code = $2`, [affId, b2.code])
  await db.query(`UPDATE affiliate_earning SET status = 'paid', paid_at = now(), reference = 'OTHERHAND' WHERE affiliate_id = $1`, [otherAffId])
  await db.query(`UPDATE payout SET status = 'owed', withheld_pesewas = 500 WHERE id = $1`, [affPayoutId])
  r = await owner('GET', `${P}/money`)
  const hand = r.json?.affiliate?.paidByHand
  check(hand?.length === 1 && hand[0].amountPesewas === 1500 && hand[0].withheldPesewas === 100 && hand[0].reference === 'HANDMOMO1' && hand[0].bookings === 1 && !!hand[0].paidAt && r.json.affiliate.waitingPesewas === 0 && !r.text.includes('OTHERHAND'), `an earning paid by hand shows as paid, with its reference; another affiliate's never (${JSON.stringify(hand)})`)
  const homeOwed = (await owner('GET', `${P}/home`)).json
  check(homeOwed?.owedPesewas === 0 && homeOwed.affiliateOwedPesewas === 7500, `Home has the open affiliate payout, less its tax, apart from the partner's own (${homeOwed?.owedPesewas} ${homeOwed?.affiliateOwedPesewas})`)
  r = await owner('GET', `/admin/${PSLUG}/partner/money`)
  check(/Paid by hand, not on a payout/.test(r.text) && r.text.includes('HANDMOMO1'), 'and Your money says it was paid by hand')
  r = await owner('GET', `/admin/${PSLUG}`)
  check(/Owed to you, not paid yet/.test(r.text) && r.text.includes('GH₵75') && /All as an affiliate/.test(r.text), 'Home shows it, all as an affiliate')
  await db.query(`UPDATE payout SET status = 'owed' WHERE id = $1`, [payoutId])
  const mine = (await owner('GET', `${P}/home`)).json?.owedPesewas
  r = await owner('GET', `/admin/${PSLUG}`)
  const cedis = n => `GH₵${(n / 100).toLocaleString('en-GB', { minimumFractionDigits: n % 100 ? 2 : 0 })}`
  check(mine > 0 && r.text.includes(cedis(mine + 7500)) && r.text.includes(`${cedis(mine)} for your stops, GH₵75 as an affiliate`), `with both owed, Home shows the two together and how much is which (${mine})`)
  await db.query(`UPDATE payout SET status = 'paid' WHERE id = $1`, [payoutId])
  await db.query(`UPDATE affiliate_earning SET status = 'owed', paid_at = NULL, reference = NULL, withheld_pesewas = 0, wht_rate_bp = 0 WHERE affiliate_id = ANY($1) AND payout_id IS NULL`, [[affId, otherAffId]])
  await db.query(`UPDATE payout SET status = 'paid', withheld_pesewas = 0 WHERE id = $1`, [affPayoutId])

  r = await owner('GET', `${P}/statement?host=${host}&affiliate=${affId}&month=${week.slice(0, 7)}&format=csv`)
  check(r.status === 200 && r.text.includes(b1.code) && r.text.includes(b2.code) && !r.text.includes(b3.code) && !r.text.includes(GUEST) && /Affiliate statement/.test(r.disposition ?? ''), `its affiliate statement as CSV, named as one: its own earnings only, no guest details (got ${r.status}, ${r.disposition})`)
  r = await owner('GET', `${P}/statement?host=${host}&affiliate=${affId}&month=${week.slice(0, 7)}&format=pdf`)
  check(r.status === 200 && r.text.startsWith('%PDF'), `and as PDF (got ${r.status})`)
  r = await owner('GET', `${P}/statement?host=${host}&affiliate=${otherAffId}&month=${week.slice(0, 7)}&format=csv`)
  check(r.status === 404 && !r.text.includes(b3.code), `another affiliate's statement → 404 (got ${r.status})`)
  r = await owner('GET', `${P}/statement?host=${host}&month=${week.slice(0, 7)}&format=csv`)
  check(r.status === 200 && !r.text.includes(b2.code), 'its partner statement is unchanged: no affiliate earnings in it')

  console.log('== weather: a warning, a move asked, the partner\'s yes and no (#135, D181)')
  if (!process.env.NUXT_WEATHER_API_BASE?.startsWith('http://localhost:')) {
    failures.push('NUXT_WEATHER_API_BASE must be a stand-in on localhost (here and on the server)')
  }
  else {
    const WX = `test-portal-wx-${suffix}`
    const day = inDays(3)
    wxProductId = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, lat, lng, outdoors, weather_rain_mm, weather_wind_kmh)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Portal check cruise', 'per_person', 20000, 26300, 'instant', 'published', true, true, current_date, 120, 6.2546, 0.0839, true, 2, 30) RETURNING id`,
    [host, partnerId, pship, WX])).rows[0].id
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
      VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00,14:00,16:00}', 6, current_date)`, [host, wxProductId])
    // The stand-in forecast: dry until 13:00, a storm from 14:00 (rain 4.2 mm an hour, wind 10 m/s)
    const hours = []
    for (let h = 0; h < 24; h++) hours.push({ time: `${day}T${String(h).padStart(2, '0')}:00:00Z`, data: { instant: { details: { wind_speed: h >= 14 ? 10 : 3, air_temperature: 30 } }, next_1_hours: { details: { precipitation_amount: h >= 14 ? 4.2 : 0 } } } })
    const asked = []
    const met = createServer((req, res) => {
      asked.push({ url: req.url, ua: req.headers['user-agent'] })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ properties: { timeseries: hours } }))
    })
    await new Promise(ok => met.listen(Number(new URL(process.env.NUXT_WEATHER_API_BASE).port), ok))
    try {
      const bw = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: day, guests: 2, stops: [WX], times: { [WX]: '14:00' }, idempotencyKey: randomUUID(), contact: { name: GUEST, phone: PHONE }, acceptTerms: true }, `10.83.0.${++ip}`)
      if (bw.json?.code) codes.add(bw.json.code)
      check(bw.status === 201, `booked the cruise at 14:00 (${bw.status} ${bw.text.slice(0, 80)})`)
      await payNow(bw.json)
      const boss = new PgBoss({ connectionString: url })
      boss.on('error', () => {})
      await boss.start()
      await boss.send('booking.weather', {})
      let line = null
      for (let i = 0; i < 25 && !line?.weather; i++) {
        await sleep(2000)
        line = (await db.query(`SELECT l.weather, l.weather_told FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [bw.json.code])).rows[0]
      }
      // A second run within the hour: nothing is due, so no new forecast request and no second warning
      await boss.send('booking.weather', {})
      await sleep(6000)
      await boss.stop({ graceful: false })
      const again = (await db.query(`SELECT l.weather_told FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [bw.json.code])).rows[0]
      check(JSON.stringify(again?.weather_told) === JSON.stringify(line?.weather_told) && asked.length === 1, `a second run asks again for nothing and warns no one twice (${asked.length} requests, ${JSON.stringify(again?.weather_told)})`)
      check(line?.weather?.askable === true, 'a move can be asked: before the day, with a partner who can answer')
      check(line?.weather?.over === true && line.weather.better?.time === '10:00' && line.weather.rainMm === 4.2 && line.weather.windKmh === 36, `the forecast crosses the lines and 10:00 is better (${JSON.stringify(line?.weather)?.slice(0, 160)})`)
      check(asked.length === 1 && asked[0].url.includes('lat=6.255') && asked[0].url.includes('lon=0.084') && !!asked[0].ua, `one forecast asked for, at the stop's place, with a User-Agent (${asked[0]?.url})`)
      check(!!line?.weather_told && Object.values(line.weather_told).every(v => ['held', 'not_configured', 'sent', 'no_address'].includes(v)), `the guest warned once per channel (${JSON.stringify(line?.weather_told)})`)
      let gv = await view(bw.json)
      check(gv.lines[0].weather?.over === true && gv.lines[0].weather.options.some(o => o.time === '10:00' && o.room && !o.over) && gv.lines[0].weather.options.some(o => o.time === '16:00' && o.over), 'the booking page gets the forecast and the other departures')
      const wx = (body, tok = bw.json.token) => admin('POST', `/api/bookings/${bw.json.code}/weather`, { token: tok, product: WX, day: 0, ...body }, `10.84.0.${++ip}`)
      r = await wx({ to: '10:00' }, 'nope-nope-nope')
      check(r.status === 404, `a wrong token → 404 (${r.status})`)
      r = await wx({ to: '11:00' })
      check(r.status === 400, `a time it doesn't run → 400 (${r.status})`)
      await db.query(`UPDATE slot SET booked = capacity WHERE product_id = $1 AND on_date = $2 AND start_time = '10:00'`, [wxProductId, day])
      r = await wx({ to: '10:00' })
      check(r.status === 409, `a full departure → 409 (${r.status} ${r.text.slice(0, 80)})`)
      await db.query(`UPDATE slot SET booked = 0 WHERE product_id = $1 AND on_date = $2 AND start_time = '10:00'`, [wxProductId, day])
      r = await wx({ to: '10:00' })
      check(r.status === 200 && r.json?.asked === true, `the guest asks to move to 10:00 (${r.status} ${r.text.slice(0, 80)})`)
      r = await wx({ to: '16:00' })
      check(r.status === 409, `a second ask while one waits → 409 (${r.status})`)
      gv = await view(bw.json)
      check(gv.lines[0].startTime?.startsWith('14:00') && gv.lines[0].move?.to === '10:00' && gv.lines[0].move.answer === null, 'nothing moves before the partner says yes')
      r = await owner('GET', `${P}/home`)
      const mv = r.json?.moves?.find(m => m.code === bw.json.code)
      check(!!mv && mv.moveTo === '10:00' && !r.text.includes(GUEST), 'the partner\'s Home lists the move, with no guest details')
      let told = null
      for (let i = 0; i < 25 && !told; i++) {
        told = (await db.query(`SELECT status, details FROM audit_log WHERE action = 'partner.move_told' AND target_id = $1`, [bw.json.code])).rows[0]
        if (!told) await nextMinute()
      }
      const tellings = (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'partner.move_told' AND target_id = $1`, [bw.json.code])).rows[0].n
      check(!!told && tellings === 1 && !/@|\+233|0205550101/.test(told.details), `the partner told once by the minute job (${tellings}), no address in the audit (${told?.details})`)
      r = await staff.member('POST', `${P}/lines/${mv.lineId}/move`, { answer: 'yes' })
      check(r.status === 403, `a member's yes → 403 (${r.status})`)
      r = await owner('POST', `${P}/lines/${mv.lineId}/move`, { answer: 'yes' })
      const slots = Object.fromEntries((await db.query(`SELECT start_time, booked FROM slot WHERE product_id = $1 AND on_date = $2`, [wxProductId, day])).rows.map(x => [x.start_time, x.booked]))
      gv = await view(bw.json)
      check(r.status === 200 && gv.lines[0].startTime?.startsWith('10:00') && gv.lines[0].move?.answer === 'yes' && slots['10:00'] === 2 && slots['14:00'] === 0, `yes moves the stop and its 2 places from 14:00 to 10:00 (${r.status}, slots ${JSON.stringify(slots)})`)
      r = await owner('POST', `${P}/lines/${mv.lineId}/move`, { answer: 'yes' })
      check(r.status === 409, `answering again → 409 (${r.status})`)
      // The forecast crosses the line again, so the only thing in the way is the one ask a stop has had
      await db.query(`UPDATE booking_line SET weather = $1 WHERE id = $2`, [line.weather, mv.lineId])
      r = await wx({ to: '16:00' })
      check(r.status === 409 && r.text.includes('already been asked'), `one move asked per stop: asking again → 409 (${r.status} ${r.json?.statusMessage})`)
      // A fresh ask on the same stop, to see a no (as if it were another booking's)
      await db.query(`UPDATE booking_line SET move_to = NULL, move_asked_at = NULL, move_notified_at = now(), move_answer = NULL, move_answered_at = NULL, weather = $1 WHERE id = $2`, [line.weather, mv.lineId])
      r = await wx({ to: '16:00' })
      check(r.status === 200, `asked for 16:00 (${r.status} ${r.text.slice(0, 80)})`)
      r = await owner('POST', `${P}/lines/${mv.lineId}/move`, { answer: 'no' })
      gv = await view(bw.json)
      check(r.status === 200 && gv.lines[0].startTime?.startsWith('10:00') && gv.lines[0].move?.answer === 'no', `no leaves it at 10:00 (${r.status})`)
      r = await wx({ keep: true })
      check(r.status === 200 && (await view(bw.json)).lines[0].weatherKept === true, 'the guest keeps the time')

      console.log('== weather: a partner with no login, answered by staff (#536, D229)')
      // No owner or admin who can sign in: the partner's own two step down to members while this runs
      const demoted = (await db.query(`UPDATE member SET role = 'member' WHERE organization_id = $1 AND role IN ('owner', 'admin') RETURNING user_id, role`, [partnerId])).rows
      try {
        const bn = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: day, guests: 2, stops: [WX], times: { [WX]: '14:00' }, idempotencyKey: randomUUID(), contact: { name: GUEST, phone: PHONE }, acceptTerms: true }, `10.83.0.${++ip}`)
        if (bn.json?.code) codes.add(bn.json.code)
        check(bn.status === 201, `booked the cruise at 14:00 again (${bn.status})`)
        await payNow(bn.json)
        const boss2 = new PgBoss({ connectionString: url })
        boss2.on('error', () => {})
        await boss2.start()
        await boss2.send('booking.weather', {})
        await boss2.stop({ graceful: false })
        let nl = null
        for (let i = 0; i < 25 && !nl?.weather; i++) {
          await sleep(3000)
          nl = (await db.query(`SELECT l.id, l.weather FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [bn.json.code])).rows[0]
        }
        check(nl?.weather?.over === true && nl.weather.askable === true, `with no partner login a move can still be asked (askable ${nl?.weather?.askable})`)
        r = await admin('POST', `/api/bookings/${bn.json.code}/weather`, { token: bn.json.token, product: WX, day: 0, to: '16:00' }, `10.84.0.${++ip}`)
        check(r.status === 200 && r.json?.asked === true, `the guest asks to move to 16:00 (${r.status} ${r.text.slice(0, 80)})`)
        let staffTold = null
        for (let i = 0; i < 25 && !staffTold; i++) {
          staffTold = (await db.query(`SELECT details FROM audit_log WHERE action = 'partner.move_told' AND target_id = $1`, [bn.json.code])).rows[0]
          if (!staffTold) await nextMinute()
        }
        const sd = JSON.parse(staffTold?.details ?? '{}')
        check(sd.staff === true && ['held', 'sent', 'not_configured'].includes(sd.email) && !('sms' in sd) && !/@|\+233|0205550101|0240000012|024 000 0012/.test(staffTold?.details ?? ''), `the host's staff told by email, not the partner, no address in the audit (${staffTold?.details})`)
        const HM = `/api/host/senchi/bookings/${bn.json.code}/lines/${WX}/move`
        r = await anon('POST', HM, { answer: 'yes', day: 0 }); check(r.status === 401, `signed out: staff's answer → 401 (${r.status})`)
        r = await owner('POST', HM, { answer: 'yes', day: 0 }); check(r.status === 403 || r.status === 404, `the partner's own people can't use the host's route (${r.status})`)
        // A member of the host reads the booking but can't record the answer
        const hmEmail = `portal-host-member-${suffix}@example.com`
        const hmPassword = `Hm-${suffix}-Passw0rd!`
        r = await admin('POST', '/api/auth/admin/create-user', { email: hmEmail, password: hmPassword, name: 'Portal host member', role: 'user' })
        const hmId = (await db.query(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [hmEmail])).rows[0]?.id
        if (hmId) userIds.push(hmId)
        await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'member', now())`, [randomUUID(), host, hmId])
        const hostMember = person(H)
        await hostMember('POST', '/api/auth/sign-in/email', { email: hmEmail, password: hmPassword }, '10.82.0.9')
        r = await hostMember('POST', HM, { answer: 'yes', day: 0 }); check(r.status === 403, `a member of the host → 403 (${r.status})`)
        r = await admin('POST', HM, { answer: 'maybe', day: 0 }); check(r.status === 400, `an answer that isn't yes or no → 400 (${r.status})`)
        r = await admin('POST', `/api/host/senchi/bookings/${bn.json.code}/lines/${WX}/move`, { answer: 'yes', day: 1 }); check(r.status === 404, `a stop not on that day → 404 (${r.status})`)
        r = await admin('POST', HM, { answer: 'yes', day: 0 })
        const sl = Object.fromEntries((await db.query(`SELECT start_time, booked FROM slot WHERE product_id = $1 AND on_date = $2`, [wxProductId, day])).rows.map(x => [x.start_time, x.booked]))
        const nv = await view(bn.json)
        check(r.status === 200 && nv.lines[0].startTime?.startsWith('16:00') && nv.lines[0].move?.answer === 'yes' && sl['16:00'] === 2 && sl['14:00'] === 0, `staff's yes moves the stop and its 2 places from 14:00 to 16:00 (${r.status} ${r.text.slice(0, 60)}, slots ${JSON.stringify(sl)})`)
        const how = (await db.query(`SELECT details FROM audit_log WHERE action = 'booking.move_accepted' AND target_id = $1`, [bn.json.code])).rows[0]
        check(JSON.parse(how?.details ?? '{}').by === 'staff', `audited as staff's (${how?.details})`)
        r = await admin('POST', HM, { answer: 'no', day: 0 }); check(r.status === 409, `answering again → 409 (${r.status})`)
        let toldGuest = null
        for (let i = 0; i < 25 && !toldGuest?.move_answer_told?.sms; i++) {
          toldGuest = (await db.query(`SELECT move_answer_told FROM booking_line WHERE id = $1`, [nl.id])).rows[0]
          if (!toldGuest?.move_answer_told?.sms) await nextMinute()
        }
        const ga = (await db.query(`SELECT count(*)::int AS n, bool_or(details ~ '@|[+]233|0240000012') AS leak FROM audit_log WHERE action = 'weather_move_answer' AND target_id = (SELECT id::text FROM booking WHERE code = $1)`, [bn.json.code])).rows[0]
        // The guest gave a phone only, so the answer goes by SMS (held: not on the allowlist), once
        check(toldGuest?.move_answer_told?.sms === 'held' && !toldGuest.move_answer_told.email && ga.n === 1 && !ga.leak, `the guest told the answer once, by SMS, held by the outbox (${JSON.stringify(toldGuest?.move_answer_told)}, ${ga.n} audit row)`)
        // A channel that can't be sent (an SMS outside Ghana is not_configured) isn't tried again every minute; only a failed one is
        await db.query(`UPDATE booking_line SET move_answer_told = '{"sms":"not_configured"}' WHERE id = $1`, [nl.id])
        await minuteOver()
        const again = (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'weather_move_answer' AND target_id = (SELECT id::text FROM booking WHERE code = $1)`, [bn.json.code])).rows[0].n
        check(again === 1, `not_configured is not tried again by the next minute's run (${again} audit rows)`)
      }
      finally {
        for (const d of demoted) await db.query(`UPDATE member SET role = $1 WHERE organization_id = $2 AND user_id = $3`, [d.role, partnerId, d.user_id])
      }
    }
    finally {
      met.close()
    }
  }

  console.log('== their pages render')
  for (const page of [`/admin/${PSLUG}`, `/admin/${PSLUG}/partner/trips`, `/admin/${PSLUG}/partner/money`]) {
    r = await owner('GET', page)
    check(r.status === 200 && !r.text.includes(GUEST), `${page.replace(PSLUG, 'p')} renders (got ${r.status})`)
  }
  // The affiliate side (#610) renders on Your money while the partner is an affiliate, with its payout's reference
  r = await owner('GET', `/admin/${PSLUG}/partner/money`)
  check(r.text.includes('Owed to you as an affiliate') && r.text.includes('AFFMOMO9'), 'Your money shows its affiliate side, with the affiliate payout')
  r = await owner('GET', `/admin/${PSLUG}`)
  check(/bookings? to answer|Nothing to answer/.test(r.text) && r.text.includes('data-mode="partner"'), 'Home is the partner Home, in partner mode')
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await minutes.stop({ graceful: false }).catch(() => {})
  const ids = [...codes]
  await db.query(`DELETE FROM affiliate_earning WHERE affiliate_id = ANY($1)`, [[affId, otherAffId].filter(Boolean)]).catch(e => console.error(e))
  if (affPayoutId) await db.query(`DELETE FROM payout WHERE id = $1`, [affPayoutId]).catch(e => console.error(e))
  await db.query(`DELETE FROM affiliate WHERE id = ANY($1)`, [[affId, otherAffId].filter(Boolean)]).catch(e => console.error(e))
  if (payoutId) {
    await db.query(`DELETE FROM payout_item WHERE payout_id = $1`, [payoutId])
    await db.query(`DELETE FROM payout WHERE id = $1`, [payoutId])
  }
  if (ids.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (groupPlans.some(Boolean)) await db.query(`DELETE FROM group_plan WHERE code = ANY($1)`, [groupPlans.filter(Boolean)])
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  for (const pid of [productId, wxProductId].filter(Boolean)) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [pid])
    await db.query(`DELETE FROM product WHERE id = $1`, [pid])
  }
  for (const uid of userIds) {
    await db.query(`DELETE FROM member WHERE user_id = $1`, [uid])
    await db.query(`DELETE FROM session WHERE user_id = $1`, [uid])
    await db.query(`DELETE FROM account WHERE user_id = $1`, [uid])
  }
  if (partnerId) {
    await db.query(`DELETE FROM partnership WHERE partner_organization_id = $1`, [partnerId])
    await db.query(`DELETE FROM organization WHERE id = $1`, [partnerId]).catch(e => console.error(`partner left behind: ${e.message}`))
  }
  for (const uid of userIds) await db.query(`DELETE FROM "user" WHERE id = $1`, [uid]).catch(() => {})
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} partner login check(s) failed`)
  process.exit(1)
}
console.log('\nAll partner login checks passed')
