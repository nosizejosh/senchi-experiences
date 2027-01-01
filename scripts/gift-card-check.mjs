#!/usr/bin/env node
/**
 * Gift cards, referral codes, affiliate links and offer codes set in the
 * dashboard (#62, D170, D171), against a running server, its database and a
 * stand-in Paystack (scripts/lib).
 *
 * - settings: signed out 401, a host owner 403, a sys-admin reads; saving
 *   needs two-step sign-in, a reason, values inside their bounds and the
 *   version read; the history keeps the change;
 * - buying: refused while off and outside the range; a card is pending until
 *   Paystack's own record confirms the amount; a wrong amount issues nothing
 *   and is raised; a repeated notice issues once; the card's page shows the
 *   code, never the buyer's contact;
 * - paying: a wrong code 404; a card that covers part of the deposit leaves
 *   the holds and asks Paystack for the rest; a card that covers it moves the
 *   booking on; an empty card can't pay; tries are limited per address;
 * - refunds: a refund of a card payment goes back onto the card at once,
 *   with its use-by date at least 30 days out; when the hold runs out after a
 *   card paid part, the card gets it back; an unused card can go back to its
 *   buyer within the window (Paystack refunds it), a used one can't;
 * - freezing stops a card paying, with a reason and a tick;
 * - referral: a guest who earned a code gets one (the hourly job), it shows
 *   on their booking, though never on a funeral's page (#1006); it can't be used on their own phone, only for a
 *   friend's first booking; the friend's money off comes from the settings;
 *   the referrer's gift card comes once the friend's trip is done, once;
 * - affiliates: added with two-step sign-in; their link takes the setting's
 *   money off inside the window only; the booking is theirs (medium
 *   `affiliate`, terms copied); a completed trip earns the share of margin,
 *   less after a part refund and nothing after a full one (#845);
 *   less than the smallest payout carries;
 * - offer codes: added and changed in the dashboard, kept from the seed;
 * - no full card code or buyer contact in the audit log.
 *
 * Usage: node scripts/gift-card-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Puts the settings back and removes what it made. Refuses
 * to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, fakePaystack, handled, inDays, notify, paidOrder, person, refundNotice, runJob, sleep, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { siteBrand } from '../layers/themes/shared/utils/siteBrand.ts'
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
await boss.start()
const admin = person(H)
const guest = person(H)
const suffix = randomUUID().slice(0, 6)
const PARTNER_SLUG = `test-gift-partner-${suffix}`
const STOP = `test-gift-stop-${suffix}`
const AFF = `check-aff-${suffix}`
const OFFER = `GC${suffix.toUpperCase().replace(/[^A-Z0-9]/g, '')}X`
const BUYER = `gift-buyer-${suffix}@example.com`
const OWNER_PHONE = '024 555 0201'
const FRIEND_PHONE = '024 555 0202'
const codes = new Set()
const cardIds = new Set()
const eventKeys = []
const productIds = []
const userIds = []
let partnerId = null
let partnershipId = null
let affiliateId = null
let twoFactorUser = null
let savedSettings
let ip = 0
const started = new Date()
const SNX = /^SNX-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/

async function book(body, who = admin) {
  const r = await who('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Akosua Gift-check', phone: OWNER_PHONE }, acceptTerms: true, ...body }, `10.80.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r
}
/** Paystack takes what the booking asks for now; the notice settles it */
async function payByPaystack(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.81.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  return c.json
}
async function payInFull(b) {
  await payByPaystack(b)
  const view = await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)
  if (view.json.totalPesewas > view.json.netPesewas) await payByPaystack(b)
}
/** Buys a card and has Paystack confirm `paid` pesewas */
async function buyCard(amount, paid = amount) {
  const r = await guest('POST', '/api/gift', { amountPesewas: amount, recipientName: 'Esi', fromName: 'Kofi', note: 'Happy birthday', sendTo: BUYER }, `10.82.0.${++ip}`)
  if (r.status !== 200) return { r }
  const card = (await db.query('SELECT * FROM gift_card WHERE purchase_reference = $1', [r.json.reference])).rows[0]
  cardIds.add(card.id)
  const id = paystack.state.nextId++
  paystack.state.charges.set(r.json.reference, { amount: paid, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: r.json.reference, amount: paid, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  return { r, id, card: (await db.query('SELECT * FROM gift_card WHERE id = $1', [card.id])).rows[0] }
}
const cardRow = id => db.query('SELECT * FROM gift_card WHERE id = $1', [id]).then(r => r.rows[0])
const bookingRow = code => db.query('SELECT * FROM booking WHERE code = $1', [code]).then(r => r.rows[0])
const payCard = (b, code, at = `10.83.0.${++ip}`) => guest('POST', `/api/bookings/${b.code}/gift-card`, { token: b.token, code }, at)
/** A refund of each payment of a booking, in full or this much of it, with Paystack still working on it; the refunds' ids */
const onItsWay = async (code, part = null) => (await db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status) SELECT gen_random_uuid(), p.organization_id, p.booking_id, p.id, coalesce($2::int, p.amount_pesewas), 'admin', 'pending' FROM payment p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 AND p.status = 'success' RETURNING id`, [code, part])).rows.map(x => x.id)
/** The trip happened: its days move to last week */
async function happened(b) {
  await db.query(`UPDATE booking SET on_date = current_date - 3 WHERE code = $1`, [b.code])
  await db.query(`UPDATE booking_line SET on_date = current_date - 3 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])
}
/** Runs a job now and waits for it: the hourly code job, or the five-minute payment sweep */
const runCodeJobs = (queue = 'codes.hourly') => runJob(db, boss, queue)
async function settings() {
  const r = await admin('GET', '/api/admin/codes/settings')
  return r.json
}
async function save(change, reason = 'gift card check') {
  const s = await settings()
  const next = structuredClone(s.settings)
  change(next)
  return admin('PUT', '/api/admin/codes/settings', { settings: next, reason, basedOn: s.updatedAt })
}

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  savedSettings = (await db.query(`SELECT value FROM platform_setting WHERE key = 'codes'`)).rows[0]?.value ?? null
  partnerId = randomUUID()
  partnershipId = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_partner) VALUES ($1, $2, $3, true)`, [partnerId, `Gift check partner ${suffix}`, PARTNER_SLUG])
  await db.query(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES ($1, $2, $3, 'net_rate')`, [partnershipId, host, partnerId])
  // A partner's stop sold at 250.00 a person, 200.00 to the partner: 50.00 a person kept
  const pid = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Gift check boat', 'per_person', 20000, 25000, 'instant', 'published', true, true, current_date) RETURNING id`,
  [host, partnerId, partnershipId, STOP])).rows[0].id
  productIds.push(pid)
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 60, current_date)`, [host, pid])

  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const adminId = (await db.query(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).rows[0].id
  // A host owner: no sys-admin, so none of this
  const email = `gift-owner-${suffix}@example.com`
  const password = `Gc-${suffix}-Passw0rd!`
  r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: 'Gift check owner', role: 'user' })
  if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
  const ownerId = (await db.query(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).rows[0].id
  userIds.push(ownerId)
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'owner', now())`, [randomUUID(), host, ownerId])
  const owner = person(H)
  r = await owner('POST', '/api/auth/sign-in/email', { email, password }, '10.84.0.1')
  if (r.status !== 200) throw new Error(`owner sign-in returned ${r.status}`)

  console.log('== who may see and change the settings and the lists')
  const anon = person(H)
  const reads = ['/api/admin/codes/settings', '/api/admin/gift-cards', '/api/admin/codes/referrals', '/api/admin/affiliates', '/api/admin/offer-codes']
  for (const path of reads) {
    const a = await anon('GET', path)
    const o = await owner('GET', path)
    check(a.status === 401 && o.status === 403, `${path}: signed out 401, a host owner 403 (got ${a.status}, ${o.status})`)
  }
  r = await owner('PUT', '/api/admin/codes/settings', { settings: {}, reason: 'nope', basedOn: null })
  check(r.status === 403, `a host owner can't save the settings (got ${r.status})`)
  let s = await settings()
  check(!!s?.settings?.giftCards && s.defaults.giftCards.selling === false, 'a sys-admin reads the settings and their first values (all off)')
  r = await save(x => { x.giftCards.selling = true })
  check(r.status === 403 && /Two-step/i.test(r.text), `without two-step sign-in a sys-admin can't save (got ${r.status})`)
  twoFactorUser = adminId
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  r = await save(x => { x.giftCards.maxPesewas = 200_000_000 })
  check(r.status === 422 && r.text.includes('giftCards.maxPesewas'), `a GH₵2,000,000 card is refused (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await save(x => { x.giftCards.selling = true }, '')
  check(r.status === 400, `a save needs a reason (got ${r.status})`)
  if ((await settings()).settings.giftCards.selling) await save(x => { x.giftCards.selling = false })
  await sleep(16_000) // each server process keeps the settings 15 seconds
  r = await guest('POST', '/api/gift', { amountPesewas: 30000, recipientName: 'Esi', fromName: 'Kofi', sendTo: BUYER }, '10.82.0.250')
  check(r.status === 409 && /aren't on sale/.test(r.text), `while sales are off, buying is refused (got ${r.status})`)
  r = await save(x => {
    Object.assign(x.giftCards, { selling: true, minPesewas: 20000, maxPesewas: 500000, refundDays: 14, extendDays: 30, triesPerMinute: 10, triesPerDayPerBooking: 30, cardsPerBuyerPerDay: 10, hostIds: null })
    Object.assign(x.referral, { enabled: true, friendOffPesewas: 10000, friendMinPesewas: 50000, referrerRewardPesewas: 10000, referrerCapPerYear: 10, codeAfter: 'paid_booking' })
    Object.assign(x.affiliate, { enabled: true, shareKind: 'margin_percent', shareValue: 1000, guestOffPesewas: 5000, linkDays: 30, minPayoutPesewas: 5000 })
  })
  check(r.status === 200 && r.json.changes.length > 0, `a sys-admin with two-step sign-in saves, with a reason (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('PUT', '/api/admin/codes/settings', { settings: s.settings, reason: 'stale', basedOn: s.updatedAt })
  check(r.status === 409, `a save based on an older version is refused (got ${r.status})`)
  s = await settings()
  r = await admin('PUT', '/api/admin/codes/settings', { settings: s.settings, reason: 'gift card check', basedOn: s.updatedAt })
  check(r.status === 400 && /Nothing changed/.test(r.text), `a save that changes nothing says so (got ${r.status})`)
  check(s.history[0]?.reason === 'gift card check' && s.history[0].changes.some(c => c.field === 'giftCards.selling'), 'the history keeps the change and its reason')

  console.log('== the public settings the guest site reads')
  await sleep(16_000) // the settings are kept 15 seconds in each server process
  r = await anon('GET', '/api/codes/site')
  check(r.status === 200 && r.json.linkDays === 30 && r.json.giftCardsSelling === true && r.json.referral?.friendOffPesewas === 10000 && Object.keys(r.json).sort().join() === 'giftCardsSelling,linkDays,referral', `GET /api/codes/site: the link window, sales on, the friend's offer, nothing else (${r.text.slice(0, 120)})`)
  r = await anon('GET', '/api/gift/buy')
  check(r.status === 200 && r.json.selling === true && Array.isArray(r.json.presetsPesewas) && r.json.minPesewas === 20000, `GET /api/gift/buy: the amounts on sale (${r.text.slice(0, 120)})`)

  console.log('== buying: pending until Paystack confirms; issued once, for the amount paid')
  r = await guest('POST', '/api/gift', { amountPesewas: 19900, recipientName: 'Esi', fromName: 'Kofi', sendTo: BUYER }, '10.82.0.251')
  check(r.status === 400, `an amount outside the range is refused (got ${r.status})`)
  r = await guest('POST', '/api/gift', { amountPesewas: 30000, recipientName: 'Esi', fromName: 'Kofi', sendTo: '0123' }, '10.82.0.252')
  check(r.status === 400, `nowhere to send it is refused (got ${r.status})`)
  const wrong = await buyCard(30000, 20000)
  check(wrong.r.status === 200 && /^GC-[0-9A-F]{8}-1$/.test(wrong.r.json.reference) && !!wrong.r.json.authorizationUrl, `the buyer goes to Paystack (${wrong.r.json?.reference})`)
  check(wrong.card?.status === 'mismatch' && wrong.card.code === null && wrong.card.balance_pesewas === 0, `Paystack took 200.00 for a 300.00 card: nothing issued (${wrong.card?.status})`)
  const raised = (await db.query(`SELECT 1 FROM money_attention WHERE dedupe_key = $1`, [`gift_mismatch:${wrong.r.json.reference}`])).rows.length
  check(raised === 1, 'and it is raised for Josh')
  const pending = await guest('POST', '/api/gift', { amountPesewas: 30000, recipientName: 'Esi', fromName: 'Kofi', sendTo: BUYER }, '10.82.0.253')
  cardIds.add((await db.query('SELECT id FROM gift_card WHERE purchase_reference = $1', [pending.json.reference])).rows[0].id)
  let view = await guest('GET', `/api/gift/${pending.json.token}`)
  check(view.status === 200 && view.json.status === 'pending' && view.json.code === null, `before Paystack confirms, the card's page has no code (${view.json?.status})`)
  check((await guest('GET', `/api/gift/${pending.json.token.slice(0, -2)}xx`)).status === 404, 'a changed link is 404')
  const c1 = await buyCard(30000)
  check(c1.card?.status === 'active' && SNX.test(c1.card.code) && c1.card.balance_pesewas === 30000 && c1.card.code_last4 === c1.card.code.slice(-4), `paid in full: active, a 12-character code, 300.00 on it (${c1.card?.status} ${c1.card?.balance_pesewas})`)
  await notify(H, sk, 'charge.success', { id: c1.id, reference: c1.r.json.reference, amount: 30000, currency: 'GHS', status: 'success' })
  await sleep(1500) // nothing more should happen, so there is nothing to wait for
  const issues = (await db.query(`SELECT count(*)::int AS n FROM gift_card_entry WHERE gift_card_id = $1 AND kind = 'issue'`, [c1.card.id])).rows[0].n
  check(issues === 1, `the same notice again issues nothing more (${issues} issue)`)
  view = await guest('GET', `/api/gift/${c1.r.json.token}`)
  check(view.json?.code === c1.card.code && view.json.balancePesewas === 30000 && view.json.recipientName === 'Esi' && !view.text.includes(BUYER), 'the card\'s page shows its code and balance, never the buyer\'s contact')
  const sent = (await db.query(`SELECT details FROM audit_log WHERE action = 'gift_card.sent' AND target_id = $1`, [c1.card.id])).rows[0]
  check(!!sent && /"result":"(held|sent|not_configured)"/.test(sent.details), `the card was sent through the outbox (${sent?.details})`)

  console.log('== paying: part of a deposit waits for the rest; a whole deposit moves on')
  r = await book({ guests: 6 })
  const b1 = r.json
  check(r.status === 201 && b1.totalPesewas === 150000 && b1.depositPesewas > 30000, `a booking for 6: 1,500.00, deposit ${b1.depositPesewas / 100}`)
  r = await payCard(b1, 'SNX-0000-0000-0000')
  check(r.status === 404, `a wrong code: 404 (got ${r.status})`)
  r = await payCard(b1, c1.card.code.toLowerCase().replace(/-/g, ' '))
  check(r.status === 200 && r.json.paidPesewas === 30000 && r.json.leftOnCardPesewas === 0 && r.json.stillDuePesewas === b1.depositPesewas - 30000, `the card pays 300.00, typed loosely (${r.status} ${JSON.stringify(r.json)})`)
  let row = await bookingRow(b1.code)
  const holds = (await db.query(`SELECT count(*)::int AS n FROM hold WHERE booking_id = $1 AND status = 'active'`, [row.id])).rows[0].n
  check(row.status === 'awaiting_payment' && holds > 0, `short of the deposit: still awaiting payment, holds kept (${row.status}, ${holds})`)
  const rest = await payByPaystack(b1)
  check(rest.amountPesewas === b1.depositPesewas - 30000 && rest.purpose === 'deposit', `Paystack is asked for the rest of the deposit (${rest.amountPesewas} ${rest.purpose})`)
  row = await bookingRow(b1.code)
  check(!['awaiting_payment', 'expired'].includes(row.status), `with the rest in, the booking moves on (${row.status})`)
  r = await payCard(b1, c1.card.code)
  check(r.status === 409 && /nothing left|nothing to pay/i.test(r.text), `an empty card can't pay (got ${r.status})`)
  const gcPay = (await db.query(`SELECT * FROM payment WHERE booking_id = $1 AND method = 'gift_card'`, [row.id])).rows[0]
  check(gcPay?.status === 'success' && gcPay.amount_pesewas === 30000 && gcPay.gift_card_id === c1.card.id && /-GC$/.test(gcPay.reference), 'the card\'s payment is recorded, tied to the card')

  console.log('== a refund of a card payment goes back onto the card at once')
  const paystackRefundsBefore = paystack.state.refunds.length
  r = await admin('POST', '/api/payments/refunds', { reference: gcPay.reference, amountPesewas: 10000 })
  check(r.status === 200 && r.json.status === 'processed', `a 100.00 refund of the card payment: processed (${r.status} ${r.json?.status})`)
  let card = await cardRow(c1.card.id)
  const floor = new Date(Date.now() + 29 * 86_400_000).toISOString().slice(0, 10)
  check(card.balance_pesewas === 10000 && String(card.valid_until).slice(0, 10) >= floor && paystack.state.refunds.length === paystackRefundsBefore, `back on the card, not to Paystack; use-by at least 30 days out (${card.balance_pesewas}, ${card.valid_until})`)

  // As a stop between the two leaves it (#792, D343): the refund is on record, the card has nothing yet
  const reserved = randomUUID()
  await db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, created_at) SELECT $1, organization_id, booking_id, id, 5000, 'partner_declined', 'pending', now() - interval '11 minutes' FROM payment WHERE reference = $2`, [reserved, gcPay.reference])
  for (let i = 0; i < 2; i++) await runCodeJobs('payments.event-sweep')
  card = await cardRow(c1.card.id)
  const finished = (await db.query('SELECT status FROM payment_refund WHERE id = $1', [reserved])).rows[0].status
  check(card.balance_pesewas === 15000 && finished === 'processed' && paystack.state.refunds.length === paystackRefundsBefore, `one the server stopped before finishing: the sweep puts 50.00 back on the card, once (${finished}, ${card.balance_pesewas})`)

  console.log('== a hold that runs out after a card paid part gives the card its money back')
  const c2 = await buyCard(30000)
  r = await book({ guests: 6 })
  const b2 = r.json
  r = await payCard(b2, c2.card.code)
  check(r.status === 200 && r.json.paidPesewas === 30000, 'the card pays part of a deposit')
  await db.query(`UPDATE hold SET expires_at = now() - interval '1 second' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b2.code])
  await db.query(`UPDATE booking SET hold_expires_at = now() - interval '1 second' WHERE code = $1`, [b2.code])
  card = await waitFor(() => cardRow(c2.card.id), c => c.balance_pesewas === 30000, { ceilingMs: 100_000, everyMs: 1000 })
  const b2Status = (await bookingRow(b2.code)).status
  check(b2Status === 'refunded' && card.balance_pesewas === 30000, `the booking expired, the card has its 300.00 back, and the booking reads refunded (${b2Status}, ${card.balance_pesewas})`)

  console.log('== a card that covers the deposit moves the booking on; freezing stops it')
  r = await book({ guests: 1 })
  const b3 = r.json
  r = await admin('POST', `/api/admin/gift-cards/${c2.card.id}/action`, { action: 'freeze', reason: 'checking freeze' })
  check(r.status === 400, `freezing needs the tick (got ${r.status})`)
  r = await owner('POST', `/api/admin/gift-cards/${c2.card.id}/action`, { action: 'freeze', reason: 'checking freeze', confirm: true })
  check(r.status === 403, `a host owner can't freeze (got ${r.status})`)
  r = await admin('POST', `/api/admin/gift-cards/${c2.card.id}/action`, { action: 'freeze', reason: 'checking freeze', confirm: true })
  check(r.status === 200 && r.json.status === 'frozen', 'a sys-admin freezes it')
  r = await payCard(b3, c2.card.code)
  check(r.status === 409 && /on hold/.test(r.text), `a frozen card can't pay (got ${r.status})`)
  r = await admin('POST', `/api/admin/gift-cards/${c2.card.id}/action`, { action: 'unfreeze', reason: 'checked', confirm: true })
  check(r.status === 200, 'and unfreezes it')
  r = await payCard(b3, c2.card.code)
  row = await bookingRow(b3.code)
  check(r.status === 200 && r.json.paidPesewas === b3.depositPesewas && !['awaiting_payment', 'expired'].includes(row.status), `the deposit is paid by card and the booking moves on (${r.json?.paidPesewas} ${row.status})`)

  console.log('== tries are limited per address')
  const statuses = []
  for (let i = 0; i < 12; i++) statuses.push((await payCard(b3, `SNX-0000-0000-00${String(i).padStart(2, '0')}`, '10.85.0.9')).status)
  check(statuses.slice(0, 10).every(x => x === 404) && statuses.slice(10).every(x => x === 429), `ten wrong tries a minute, then 429 (${statuses.join(',')})`)

  console.log('== an unused card can go back to its buyer within the window; a used one can\'t')
  const c3 = await buyCard(20000)
  r = await admin('POST', `/api/admin/gift-cards/${c1.card.id}/action`, { action: 'refund', reason: 'used', confirm: true })
  check(r.status === 409, `a used card can't go back to the buyer (got ${r.status})`)
  r = await admin('POST', `/api/admin/gift-cards/${c3.card.id}/action`, { action: 'refund', reason: 'buyer asked', confirm: true })
  const back = paystack.state.refunds.find(x => x.transaction === c3.id)
  check(r.status === 200 && r.json.status === 'refunding' && !!back, `Paystack is asked to refund the purchase (${r.status} ${r.json?.status})`)
  check((await payCard(b3, c3.card.code)).status === 409, 'a card being refunded can\'t pay')
  if (back) {
    eventKeys.push((await refundNotice(H, sk, db, 'refund.processed', { reference: c3.card.purchase_reference, amount: 20000 }, 60)).key)
  }
  card = await cardRow(c3.card.id)
  check(card.status === 'refunded' && card.balance_pesewas === 0, `Paystack confirms: refunded (${card.status})`)
  // Its answer lost, then news that it failed (#777, D341): freed only when the news says which try
  const cLost = await buyCard(20000)
  const back2 = () => admin('POST', `/api/admin/gift-cards/${cLost.card.id}/action`, { action: 'refund', reason: 'buyer asked', confirm: true })
  const news = async (status, refundReference) => eventKeys.push((await refundNotice(H, sk, db, `refund.${status}`, { reference: cLost.card.purchase_reference, amount: 20000, refundReference }, 60)).key)
  const raisedOn = async () => (await db.query('SELECT dedupe_key AS key FROM money_attention WHERE reference = $1', [cLost.card.purchase_reference])).rows.length
  const tryIds = async () => (await db.query(`SELECT id FROM gift_card_entry WHERE gift_card_id = $1 AND kind = 'buyer_refund' ORDER BY created_at`, [cLost.card.id])).rows.map(x => x.id)
  paystack.state.refundLost = true
  await back2()
  paystack.state.refundLost = false
  const raised1 = await raisedOn()
  await db.query(`UPDATE money_attention SET status = 'resolved', resolved_at = now() WHERE reference = $1`, [cLost.card.purchase_reference])
  await news('failed')
  card = await cardRow(cLost.card.id)
  check(raised1 === 1 && card.status === 'refunding' && card.balance_pesewas === 0 && await raisedOn() === 2, `failed, but not which try: the card stays on hold and it is raised again, though the lost answer was marked resolved (${card.status}, ${await raisedOn()} raised)`)
  const [first] = await tryIds()
  await news('failed', first)
  card = await cardRow(cLost.card.id)
  check(card.status === 'active' && card.balance_pesewas === 20000, `failed, with our own reference: the card is usable again with its balance (${card.status}, ${card.balance_pesewas})`)
  await back2()
  const [, second] = await tryIds()
  await news('processed', first)
  check((await cardRow(cLost.card.id)).status === 'refunding', 'news of the first try says nothing about the second')
  await news('processed', second)
  check((await cardRow(cLost.card.id)).status === 'refunded', 'news of the second closes it')
  // The server stopped before Paystack's answer was saved (#792, D343): raised once, not sent again, and Paystack's news closes it
  const cStop = await buyCard(20000)
  await admin('POST', `/api/admin/gift-cards/${cStop.card.id}/action`, { action: 'refund', reason: 'buyer asked', confirm: true })
  await db.query('UPDATE gift_card SET buyer_refund_paystack_id = NULL WHERE id = $1', [cStop.card.id])
  const itemsOf = async () => (await db.query('SELECT kind, detail FROM money_attention WHERE reference = $1', [cStop.card.purchase_reference])).rows
  await runCodeJobs('payments.event-sweep')
  check((await itemsOf()).length === 0, 'a card just put on hold isn\'t raised: its answer may be on its way')
  await db.query(`UPDATE gift_card_entry SET created_at = now() - interval '11 minutes' WHERE gift_card_id = $1 AND kind = 'buyer_refund'`, [cStop.card.id])
  const askedPaystack = paystack.state.refunds.length
  for (let i = 0; i < 2; i++) await runCodeJobs('payments.event-sweep')
  const held = await itemsOf()
  check(held.length === 1 && held[0].detail.includes(cStop.card.code_last4) && !held[0].detail.includes(cStop.card.code) && paystack.state.refunds.length === askedPaystack, `on hold with no answer kept for 10 minutes: raised once by its last four, nothing sent again (${held.length} raised)`)
  eventKeys.push((await refundNotice(H, sk, db, 'refund.processed', { reference: cStop.card.purchase_reference, amount: 20000 }, 60)).key)
  check((await cardRow(cStop.card.id)).status === 'refunded', 'and Paystack\'s news of it closes the card')
  // Paystack answers when asked by our reference (#778, D368): one it has paid back is closed with no news of it; one it never had is sent
  const listed = { ours: null, found: true }
  paystack.state.route = ({ method, url, send }) => {
    if (url.pathname !== '/refund' || method !== 'GET') return false
    const x = listed.found && url.searchParams.get('reference') === listed.ours?.reference ? [{ id: listed.ours.id, transaction: listed.ours.transaction, amount: 20000, currency: 'GHS', status: 'processed' }] : []
    send(200, { status: true, message: 'Refunds retrieved', data: x, meta: { total: x.length } })
    return true
  }
  for (const found of [true, false]) {
    const c = await buyCard(20000)
    await admin('POST', `/api/admin/gift-cards/${c.card.id}/action`, { action: 'refund', reason: 'buyer asked', confirm: true })
    await db.query('UPDATE gift_card SET buyer_refund_paystack_id = NULL WHERE id = $1', [c.card.id])
    await db.query(`UPDATE gift_card_entry SET created_at = now() - interval '11 minutes' WHERE gift_card_id = $1 AND kind = 'buyer_refund'`, [c.card.id])
    Object.assign(listed, { ours: paystack.state.refunds.at(-1), found })
    if (!found) paystack.state.refunds.pop()
    const sent = paystack.state.refunds.length
    await runCodeJobs('payments.event-sweep')
    const now = await cardRow(c.card.id)
    const told = (await db.query('SELECT 1 FROM money_attention WHERE reference = $1', [c.card.purchase_reference])).rows.length
    if (found) check(now.status === 'refunded' && paystack.state.refunds.length === sent && !told, `Paystack has it, paid back: the card is closed, nothing sent, nobody bothered (${now.status}, ${told} raised)`)
    else check(now.status === 'refunding' && now.buyer_refund_paystack_id !== null && paystack.state.refunds.length === sent + 1 && paystack.state.refunds.at(-1).reference === listed.ours.reference && !told, `Paystack never had it: sent, with the same reference (${now.status}, ${paystack.state.refunds.length - sent} sent, ${told} raised)`)
  }
  paystack.state.route = null
  r = await admin('GET', '/api/admin/gift-cards')
  check(r.status === 200 && !r.text.includes(c1.card.code) && !r.text.includes(BUYER) && r.json.cards.some(c => c.last4 === c1.card.code_last4), 'the back office lists cards by their last four, never the code or the buyer')

  console.log('== expiry, a code used twice at once, settings that apply only to new cards')
  const c4 = await buyCard(30000)
  const [x1, x2] = [(await book({ guests: 6 })).json, (await book({ guests: 6 })).json]
  const both = await Promise.all([payCard(x1, c4.card.code), payCard(x2, c4.card.code)])
  const spent = both.filter(x => x.status === 200).reduce((n, x) => n + x.json.paidPesewas, 0)
  const ledger = (await db.query(`SELECT coalesce(sum(amount_pesewas), 0)::int AS n FROM gift_card_entry WHERE gift_card_id = $1 AND kind = 'spend'`, [c4.card.id])).rows[0].n
  check(spent === 30000 && ledger === -30000 && (await cardRow(c4.card.id)).balance_pesewas === 0 && both.some(x => x.status === 409), `the same code on two bookings at once spends 300.00 once (${both.map(x => x.status).join(',')}, spent ${spent}, ledger ${ledger})`)
  const c5 = await buyCard(30000)
  // Bought three days ago and run out yesterday: bought today, on the 1st it would run out the month before it was sold, and this month wouldn't add up (#1400)
  await db.query(`UPDATE gift_card SET valid_until = current_date - 1, issued_at = issued_at - interval '3 days', created_at = created_at - interval '3 days' WHERE id = $1`, [c5.card.id])
  await db.query(`UPDATE gift_card_entry SET created_at = created_at - interval '3 days' WHERE gift_card_id = $1`, [c5.card.id])
  r = await payCard(x2, c5.card.code)
  check(r.status === 409 && /run out of time/.test(r.text), `a card past its use-by date can't pay (got ${r.status})`)
  view = await guest('GET', `/api/gift/${c5.r.json.token}`)
  check(view.json?.status === 'expired', `its page says it has run out (${view.json?.status})`)
  const until = async id => (await db.query('SELECT valid_until::text AS d FROM gift_card WHERE id = $1', [id])).rows[0].d
  const c1Until = await until(c1.card.id)
  r = await save(x => { x.giftCards.validMonths = 6 })
  await sleep(16_000) // as above: the settings are kept 15 seconds
  const c6 = await buyCard(30000)
  // To the day, counted by Postgres from the card's own sale: a short month ends on its last day, so 31 December and six months is 30 June (docs/code/55, Month ends)
  const c6Until = await until(c6.card.id)
  const sixMonths = (await db.query("SELECT ((created_at AT TIME ZONE 'UTC')::date + interval '6 months')::date::text AS d FROM gift_card WHERE id = $1", [c6.card.id])).rows[0].d
  check(r.status === 200 && await until(c1.card.id) === c1Until && c6Until === sixMonths, `6 months from now on: a new card ends ${c6Until} (${sixMonths}), an older one keeps ${c1Until}`)
  await save(x => { x.giftCards.validMonths = 12 })

  console.log('== every change route: signed out 401, a host owner 403')
  for (const [method, path, body] of [['POST', '/api/admin/affiliates', { slug: 'x-nope', name: 'x', reason: 'nope' }], ['PUT', `/api/admin/affiliates/${randomUUID()}`, { slug: 'x-nope', name: 'x', reason: 'nope' }], ['POST', `/api/admin/affiliates/${randomUUID()}/paid`, { reference: 'nope', confirm: true }], ['POST', `/api/admin/gift-cards/${c6.card.id}/action`, { action: 'freeze', reason: 'nope', confirm: true }], ['PUT', '/api/admin/offer-codes', { code: 'NOPE', create: true, label: 'x', amounts: {}, maxUses: 1, active: true, reason: 'nope' }], ['PUT', '/api/admin/codes/settings', { settings: {}, reason: 'nope', basedOn: null }]]) {
    const a = await anon(method, path, body)
    const o = await owner(method, path, body)
    check(a.status === 401 && o.status === 403, `${method} ${path.replace(/[0-9a-f-]{36}/, ':id')}: signed out 401, a host owner 403 (got ${a.status}, ${o.status})`)
  }
  check((await cardRow(c6.card.id)).status === 'active', 'and nothing changed')

  console.log('== referral codes: earned, shown, a friend\'s first booking only, the reward once the trip is done')
  r = await book({ guests: 2, contact: { name: 'Akosua Gift-check', phone: OWNER_PHONE } })
  const ownerBooking = r.json
  await payInFull(ownerBooking)
  check(await runCodeJobs() === 'completed', 'the hourly code job runs')
  const ref = (await db.query(`SELECT c.code FROM promo_code c JOIN booking o ON o.id = c.owner_booking_id WHERE c.kind = 'referral' AND o.contact_phone = '+233245550201'`)).rows[0]?.code
  check(/^AKO[0-9A-HJKMNP-TV-Z]{4}$/.test(ref ?? ''), `a paid booking earns its guest a code from their first name (${ref})`)
  view = await guest('GET', `/api/bookings/${ownerBooking.code}?token=${encodeURIComponent(ownerBooking.token)}`)
  check(view.json?.referral?.code === `AKO-${ref?.slice(3)}` && view.json.referral.friendOffPesewas === 10000, `their booking page shows it (${JSON.stringify(view.json?.referral)})`)
  {
    // What is read on the page, not the data its script carries: the card is there for a day out, and never on a funeral's page (#1006)
    const CARD = /Send a friend your code/
    const words = async () => {
      const p = await guest('GET', `/booking/${ownerBooking.code}?token=${encodeURIComponent(ownerBooking.token)}`)
      return p.status === 200 ? p.text.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') : `status ${p.status}`
    }
    const was = (await bookingRow(ownerBooking.code)).theme_slug
    const day = await words()
    await db.query(`UPDATE booking SET theme_slug = 'funeral-weekend' WHERE code = $1`, [ownerBooking.code])
    const quiet = await words()
    const still = await guest('GET', `/api/bookings/${ownerBooking.code}?token=${encodeURIComponent(ownerBooking.token)}`)
    await db.query(`UPDATE booking SET theme_slug = $2 WHERE code = $1`, [ownerBooking.code, was])
    check(CARD.test(day) && day.includes(`AKO-${ref?.slice(3)}`), `the page offers "Send a friend your code" with it (${day.match(CARD)?.[0] ?? day.slice(0, 40)})`)
    check(/Group/.test(quiet) && !CARD.test(quiet) && !quiet.includes(`AKO-${ref?.slice(3)}`), `a funeral weekend's page has no such card (${quiet.match(CARD)?.[0] ?? 'none'})`)
    check(still.json?.referral?.code === `AKO-${ref?.slice(3)}`, 'and the code is still theirs')
  }
  r = await book({ guests: 2, code: ref, contact: { name: 'Akosua Again', phone: OWNER_PHONE } })
  check(r.status === 409 && /your own code/.test(r.text), `not on the owner's own phone (got ${r.status})`)
  r = await guest('POST', '/api/plan/quote', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [STOP], code: ref }, '10.86.0.1')
  check(r.json?.totalPesewas === 40000, `the friend's quote: 500.00 less 100.00 (${r.json?.totalPesewas})`)
  r = await book({ guests: 2, code: `${ref.slice(0, 3)}-${ref.slice(3)}`, contact: { name: 'Yaw Friend', phone: FRIEND_PHONE } })
  const friend = r.json
  check(r.status === 201 && friend.discountPesewas === 10000 && friend.totalPesewas === 40000, `a friend's first booking takes 100.00 off (${r.status} ${friend?.discountPesewas})`)
  check((await bookingRow(friend.code)).code_terms?.kind === 'referral', 'and copies the referral terms')
  r = await book({ guests: 2, code: ref, contact: { name: 'Yaw Friend', phone: FRIEND_PHONE } })
  check(r.status === 409 && /first booking/.test(r.text), `a second booking held at the same time can't use it (got ${r.status})`)
  await payInFull(friend)
  r = await book({ guests: 2, code: ref, contact: { name: 'Yaw Friend', phone: FRIEND_PHONE } })
  check(r.status === 409 && /first booking/.test(r.text), `the friend's second booking can't use it (got ${r.status})`)
  await runCodeJobs()
  check(!(await bookingRow(friend.code)).referral_settled_at, 'no reward before the friend\'s trip')
  await happened(friend)
  // All of it on its way back (#791, D342): nothing yet, and not settled either, since that refund may fail
  const friendBack = await onItsWay(friend.code)
  await runCodeJobs()
  check(!(await bookingRow(friend.code)).referral_settled_at && (await db.query(`SELECT count(*)::int AS n FROM gift_card WHERE referral_code = $1`, [ref])).rows[0].n === 0, 'the trip done but its money on its way back: no reward, and it waits')
  // It failed, so the guest is still owed it: the reward waits until someone has dealt with it
  await db.query(`UPDATE payment_refund SET status = 'failed' WHERE id = ANY($1)`, [friendBack])
  const owed = (await db.query(`INSERT INTO money_attention (id, kind, dedupe_key, booking_code, detail) VALUES (gen_random_uuid(), 'refund_failed', $1, $2, 'gift card check') RETURNING id`, [`refund_failed:check-${suffix}`, friend.code])).rows[0].id
  await runCodeJobs()
  check(!(await bookingRow(friend.code)).referral_settled_at, 'that refund failed and nobody has dealt with it: still no reward')
  await db.query(`UPDATE money_attention SET status = 'resolved', resolved_at = now() WHERE id = $1`, [owed])
  // Part of it on its way (#845, D367): the card depends on how much stays, so it waits for that too
  const partBack = await onItsWay(friend.code, 1000)
  await runCodeJobs()
  check(!(await bookingRow(friend.code)).referral_settled_at, 'GH₵10 of it on its way back: the reward waits to know what was kept')
  await db.query(`UPDATE payment_refund SET status = 'processed', processed_at = now() WHERE id = ANY($1)`, [partBack])
  // The friend paid GH₵400 in two parts, so GH₵20 went back: 38,000 of 40,000 kept
  await runCodeJobs()
  const reward = (await db.query(`SELECT * FROM gift_card WHERE referral_code = $1 AND source = 'referral'`, [ref])).rows
  for (const c of reward) cardIds.add(c.id)
  check(reward.length === 1 && reward[0].status === 'active' && reward[0].balance_pesewas === 10000 - 250 * partBack.length && partBack.length > 0 && reward[0].send_to === '+233245550201', `the trip done and GH₵${partBack.length * 10} of GH₵400 paid back: the referrer gets their card by SMS, smaller in proportion (${reward.length}, ${reward[0]?.balance_pesewas})`)
  check(reward[0]?.from_name === siteBrand().name, `from the platform, not its host (${reward[0]?.from_name})`)
  await runCodeJobs()
  check((await db.query(`SELECT count(*)::int AS n FROM gift_card WHERE referral_code = $1`, [ref])).rows[0].n === 1, 'once')
  // A friend whose trip was cancelled earns the referrer nothing, even with money kept
  r = await book({ guests: 2, code: ref, contact: { name: 'Efua Cancelled', phone: '024 555 0204' } })
  const cancelled = r.json
  await payByPaystack(cancelled)
  await happened(cancelled)
  await db.query(`UPDATE booking SET status = 'cancelled', cancel_reason = 'guest', cancelled_at = now() WHERE code = $1`, [cancelled.code])
  await runCodeJobs()
  row = await bookingRow(cancelled.code)
  check(!!row.referral_settled_at && (await db.query(`SELECT count(*)::int AS n FROM gift_card WHERE referral_code = $1`, [ref])).rows[0].n === 1, 'a friend\'s cancelled trip settles with no card, even with a deposit kept')
  // The friend now has a paid booking too: they get their own code
  const friendCodes = (await db.query(`SELECT c.code FROM promo_code c JOIN booking o ON o.id = c.owner_booking_id WHERE c.kind = 'referral' AND o.contact_phone = '+233245550202'`)).rows
  check(friendCodes.length === 1, 'and the friend has a code of their own')

  console.log('== affiliates: their link, its window, the share of margin once the trip is done')
  r = await admin('POST', '/api/admin/affiliates', { slug: AFF, name: 'Check Creator', reason: 'gift card check' })
  affiliateId = r.json?.id
  check(r.status === 200 && !!affiliateId, `a sys-admin adds an affiliate (${r.status})`)
  r = await admin('POST', '/api/admin/affiliates', { slug: AFF, name: 'Copy', reason: 'gift card check' })
  check(r.status === 409, `the link name is taken (got ${r.status})`)
  r = await admin('POST', '/api/admin/affiliates', { slug: `x-${suffix}`, name: 'Phone', payoutRecipientRef: '0245550000', reason: 'gift card check' })
  check(r.status === 422 && /never a phone/.test(r.text), `a payout phone number is refused: Paystack's code only (got ${r.status})`)
  const quote = (days, slug = AFF) => guest('POST', '/api/plan/quote', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [STOP], ref: { slug, days } }, `10.86.0.${++ip}`)
  r = await quote(1)
  check(r.json?.totalPesewas === 45000, `inside the window the link takes 50.00 off (${r.json?.totalPesewas})`)
  r = await quote(30)
  check(r.json?.totalPesewas === 50000, `30 days after the click it doesn't (${r.json?.totalPesewas})`)
  r = await quote(1, 'someone-else')
  check(r.json?.totalPesewas === 50000, `another link takes nothing off (${r.json?.totalPesewas})`)
  r = await book({ guests: 2, ref: { slug: AFF, days: 1 }, attribution: { source: AFF, medium: 'partner', days: 1 }, contact: { name: 'Ama Linked', phone: '024 555 0203' } })
  const linked = r.json
  if (r.status !== 201) console.log(r.status, r.text.slice(0, 300))
  row = await bookingRow(linked?.code)
  check(r.status === 201 && row.affiliate_id === affiliateId && row.medium === 'affiliate' && row.code_terms?.shareValue === 1000 && row.total_pesewas === 45000, `the booking is theirs, with the terms copied (${row.medium} ${JSON.stringify(row.code_terms)})`)
  await payInFull(linked)
  await happened(linked)
  // Part of its money on its way back (#791, D342): nothing earned until Paystack says how that ends. This one fails, so it earns below
  const linkedBack = await onItsWay(linked.code, 10000)
  await runCodeJobs()
  check((await db.query(`SELECT count(*)::int AS n FROM affiliate_earning WHERE booking_id = $1`, [row.id])).rows[0].n === 0, 'the trip done but GH₵100 of it on its way back: nothing earned yet')
  await db.query(`UPDATE payment_refund SET status = 'failed' WHERE id = ANY($1)`, [linkedBack])
  // A second payment held to be sent back isn't kept money either (D268): Paystack's fee below is on GH₵450, not GH₵550
  await db.query(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paystack_transaction_id, paid_at, refund_held_at) SELECT gen_random_uuid(), organization_id, booking_id, payer_id, 'balance', 9, $2, 10000, 'success', $3, now(), now() FROM payment WHERE booking_id = $1 LIMIT 1`, [row.id, `${linked.code}-9`, paystack.state.nextId++])
  await runCodeJobs()
  const earned = (await db.query(`SELECT * FROM affiliate_earning WHERE booking_id = $1`, [row.id])).rows[0]
  // Kept: 2 × 50.00 = 100.00, less 50.00 off, less 1.95% of 450.00 (8.78) = 41.22; 10% = 4.12
  check(earned?.margin_pesewas === 4122 && earned.amount_pesewas === 412 && earned.status === 'owed', `margin 41.22, share 4.12 (${earned?.margin_pesewas} ${earned?.amount_pesewas})`)
  r = await admin('POST', `/api/admin/affiliates/${affiliateId}/paid`, { reference: 'momo-check', confirm: true, expectPesewas: 412 })
  // Early in a month the trip (3 days ago) is last month's: then it's the payout list's, not this page's (D228)
  check(r.status === 409 && /carries|payout list/.test(r.text), `less than the smallest payout carries to next month, or last month's goes on the payout list (got ${r.status})`)
  r = await admin('GET', '/api/admin/affiliates')
  check(r.json?.find(a => a.id === affiliateId)?.owedPesewas === 412, 'the list shows what\'s owed')

  console.log('== a trip refunded in part, or in full beside an in-stay order (#845, D367)')
  /** A trip by the affiliate's link, paid GH₵450 and over */
  const linkedTrip = async (n, pays = payInFull) => {
    const b = await book({ guests: 2, ref: { slug: AFF, days: 1 }, attribution: { source: AFF, medium: 'partner', days: 1 }, contact: { name: 'Ama Refunded', phone: `024 555 03${n}` } })
    if (b.status !== 201) throw new Error(`booking returned ${b.status}: ${b.text.slice(0, 200)}`)
    await pays(b.json)
    return b.json
  }
  /** This much of the trip paid back, over its payments */
  const paidBack = async (code, pesewas) => {
    for (const p of (await db.query(`SELECT p.id, p.organization_id, p.booking_id, p.amount_pesewas AS amount FROM payment p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 AND p.status = 'success' AND p.stay_order_id IS NULL ORDER BY p.amount_pesewas DESC`, [code])).rows) {
      const back = Math.min(pesewas, p.amount)
      if (back > 0) await db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, processed_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, 'admin', 'processed', now())`, [p.organization_id, p.booking_id, p.id, back])
      pesewas -= back
    }
  }
  const earnedOn = async code => (await db.query('SELECT margin_pesewas AS margin, amount_pesewas AS amount, margin_parts AS parts FROM affiliate_earning WHERE booking_code = $1', [code])).rows[0] ?? null
  const partly = await linkedTrip('01')
  await happened(partly)
  await paidBack(partly.code, 40000)
  // Kept 50.00 of 450.00: a ninth of 100.00 - 50.00 - 1.95% of 450.00 (8.78) = 4.58; 10% = 0.45
  await runCodeJobs()
  let e = await earnedOn(partly.code)
  check(e?.margin === 458 && e.amount === 45 && e.parts.keptPesewas === 5000 && e.parts.totalPesewas === 45000, `GH₵400 of GH₵450 paid back: margin 4.58, share 0.45, not more than before (${e?.margin} ${e?.amount})`)
  // A trip refunded in full beside an order in the flat that was kept: the order alone earns nothing
  const inFlat = await linkedTrip('02')
  await paidOrder(db, inFlat.code, 6000, paystack.state.nextId++)
  await happened(inFlat)
  await paidBack(inFlat.code, 45000)
  const kept = (await db.query(`UPDATE booking SET code_terms = code_terms || $2::jsonb WHERE code = $1 RETURNING status`, [inFlat.code, JSON.stringify({ kind: 'referral', code: ref, ownerBookingId: (await bookingRow(ownerBooking.code)).id, referrerRewardPesewas: 10000, referrerCapPerYear: 10, affiliate: { shareKind: 'margin_percent', shareValue: 1000, partRefund: 'in_proportion' } })])).rows[0].status
  const cardsBefore = (await db.query('SELECT count(*)::int AS n FROM gift_card WHERE referral_code = $1', [ref])).rows[0].n
  await runCodeJobs()
  row = await bookingRow(inFlat.code)
  check(kept === 'paid' && await earnedOn(inFlat.code) === null, 'a trip refunded in full beside a kept order: the affiliate earns nothing')
  check(!!row.referral_settled_at && (await db.query('SELECT count(*)::int AS n FROM gift_card WHERE referral_code = $1', [ref])).rows[0].n === cardsBefore, 'nor does a friend who sent them')
  // A fixed amount a booking falls the same way
  r = await admin('PUT', `/api/admin/affiliates/${affiliateId}`, { slug: AFF, name: 'Check Creator', shareKind: 'fixed', shareValue: 5000, active: true, reason: 'gift card check' })
  const fixed = await linkedTrip('03')
  check(r.status === 200 && (await bookingRow(fixed.code)).code_terms?.partRefund === 'in_proportion', `a fixed GH₵50 a booking, and what a part refund does is copied with it (${r.status})`)
  await happened(fixed)
  await paidBack(fixed.code, 40000)
  await runCodeJobs()
  e = await earnedOn(fixed.code)
  check(e?.amount === 555, `GH₵400 of GH₵450 paid back: GH₵5.55 of the fixed GH₵50 (${e?.amount})`)
  // The setting the other way: whole while anything is kept, for bookings made after it
  r = await save((x) => { x.affiliate.partRefund = 'nearly' })
  check(r.status === 422 && /affiliate\.partRefund/.test(r.text), `only the two choices are taken (${r.status})`)
  r = await save((x) => { x.affiliate.partRefund = 'whole' })
  const whole = await linkedTrip('04')
  // One made before there was a choice has none kept: in proportion, whatever today's setting says
  const older = await linkedTrip('05')
  await db.query(`UPDATE booking SET code_terms = code_terms - 'partRefund' WHERE code = $1`, [older.code])
  for (const b of [whole, older]) {
    await happened(b)
    await paidBack(b.code, 40000)
  }
  // `older` is worked out while the setting says whole, `whole` once it no longer does: each by what it kept
  await db.query(`UPDATE booking SET affiliate_id = NULL WHERE code = $1`, [whole.code])
  await runCodeJobs()
  e = await earnedOn(older.code)
  check(e?.amount === 555 && await earnedOn(whole.code) === null, `one from before the setting falls in proportion, though it now says whole (${e?.amount})`)
  await save((x) => { x.affiliate.partRefund = 'in_proportion' })
  await db.query(`UPDATE booking SET affiliate_id = $2 WHERE code = $1`, [whole.code, affiliateId])
  await runCodeJobs()
  e = await earnedOn(whole.code)
  check(r.status === 200 && e?.amount === 5000 && e.margin === 4122 && e.parts.keptPesewas === 5000, `one booked while it said whole stays whole: GH₵50, on the margin as if nothing went back, with what was kept (${e?.amount} ${e?.margin} ${e?.parts.keptPesewas})`)
  // The same for a friend's code: booked while it says whole, given after it no longer does
  r = await save((x) => { x.referral.partRefund = 'whole' })
  const friend2 = await book({ guests: 2, code: ref, contact: { name: 'Kojo Friend', phone: '024 555 0306' } })
  await save((x) => { x.referral.partRefund = 'in_proportion' })
  if (friend2.status === 201) await payInFull(friend2.json)
  await happened(friend2.json)
  await paidBack(friend2.json.code, 20000)
  await runCodeJobs()
  const given = (await db.query(`SELECT c.id, c.balance_pesewas AS n FROM gift_card c JOIN gift_card_entry g ON g.gift_card_id = c.id WHERE g.booking_code = $1 AND c.source = 'referral'`, [friend2.json.code])).rows
  for (const c of given) cardIds.add(c.id)
  check(r.status === 200 && friend2.status === 201 && given.length === 1 && given[0].n === 10000, `a friend's booking made while it said whole: the whole GH₵100, half its trip refunded (${friend2.status}, ${given.map(x => x.n)})`)
  // Paid by a company's bank transfer, part of it paid back by bank: the same sum, with no Paystack fee
  const byBank = await linkedTrip('07', () => {})
  const row7 = await bookingRow(byBank.code)
  for (const [direction, n] of [['in', 45000], ['out', 22500]]) await db.query(`INSERT INTO bank_transfer (id, organization_id, booking_id, direction, amount_pesewas, received_on, bank_reference) VALUES (gen_random_uuid(), $1, $2, $3, $4, current_date, 'GCB CHECK')`, [row7.organization_id, row7.id, direction, n])
  await db.query(`UPDATE booking SET status = 'paid', on_credit_at = now() WHERE code = $1`, [byBank.code])
  await happened(byBank)
  await runCodeJobs()
  e = await earnedOn(byBank.code)
  check(e?.margin === 2500 && e.amount === 2500, `paid by bank and half of it paid back: half of the GH₵50 margin, half of the fixed GH₵50 (${e?.margin} ${e?.amount})`)
  await admin('PUT', `/api/admin/affiliates/${affiliateId}`, { slug: AFF, name: 'Check Creator', shareKind: null, shareValue: null, active: true, reason: 'gift card check' })

  console.log('== offer codes are set in the dashboard')
  const offer = { code: OFFER, create: true, label: 'Check offer', amounts: { 'anniversary-or-birthday': 5000 }, minSpend: {}, maxUses: 5, startsOn: null, endsOn: null, active: true, reason: 'gift card check' }
  r = await owner('PUT', '/api/admin/offer-codes', offer)
  check(r.status === 403, `a host owner can't add one (got ${r.status})`)
  r = await admin('PUT', '/api/admin/offer-codes', { ...offer, amounts: { 'anniversary-or-birthday': 5050 } })
  check(r.status === 422, `part cedis are refused (got ${r.status})`)
  r = await admin('PUT', '/api/admin/offer-codes', offer)
  check(r.status === 200, `a sys-admin adds an offer code (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('PUT', '/api/admin/offer-codes', offer)
  check(r.status === 409, `the same code twice is refused (got ${r.status})`)
  r = await admin('PUT', '/api/admin/offer-codes', { ...offer, create: false, maxUses: 6 })
  const offerRow = (await db.query(`SELECT * FROM promo_code WHERE code = $1`, [OFFER])).rows[0]
  check(r.status === 200 && offerRow?.max_uses === 6 && !!offerRow.edited_at, 'changing it marks it as set here, so the seed leaves it alone')
  r = await guest('POST', '/api/plan/quote', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [STOP], code: OFFER.toLowerCase() }, '10.86.0.200')
  check(r.json?.totalPesewas === 45000, `it takes its amount off (${r.json?.totalPesewas})`)

  console.log('== forgetting the buyer clears where cards went, and the cards keep working')
  r = await admin('POST', '/api/admin/guests/forget', { q: BUYER, expect: { bookings: 0, signups: 0 } })
  card = await cardRow(c6.card.id)
  check(r.status === 200 && card.send_to === null && card.recipient_name === null && card.note === null && card.status === 'active' && card.balance_pesewas === 30000, `forgotten: no address, names or message on the card; still 300.00 to spend (${r.status})`)
  check(paystack.state.inits.filter(i => /^GC-/.test(i.reference)).every(i => i.email !== BUYER), 'Paystack was never given the card\'s address')

  console.log('== monthly totals for Finance, from the ledger (#538, D227)')
  // Cards in months nothing else touches (Feb to April 2001): one sold and part spent with a booking refund back onto it,
  // one sold taxed at its sale and refunded to its buyer, one referral reward that runs out mid-March with money on it,
  // one taxed card whose buyer refund Paystack turned down in April, and a sale at 23:59:59 on 31 March
  const at = d => d.includes('T') ? d : `${d}T10:00:00Z`
  const mk = async (o) => {
    const id = randomUUID()
    cardIds.add(id)
    await db.query(`INSERT INTO gift_card (id, status, source, amount_pesewas, balance_pesewas, valid_until, extend_days, issued_at, tax_breakdown) VALUES ($1, $2, $3, $4, $5, $6, 30, $7, $8)`, [id, o.status, o.source, o.amount, o.balance, o.until, at(o.issued), o.tax ? JSON.stringify({ totalPesewas: o.amount, netPesewas: o.amount - o.tax, taxes: [{ key: 'vat', label: 'VAT', rateBp: 1500, amountPesewas: o.tax }], lines: [] }) : null])
    let bal = 0
    for (const [kind, amount, day, withRefund] of o.moves) {
      bal += amount
      await db.query(`INSERT INTO gift_card_entry (id, gift_card_id, kind, amount_pesewas, balance_after_pesewas, refund_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [randomUUID(), id, kind, amount, bal, withRefund ? randomUUID() : null, at(day)])
    }
  }
  await mk({ status: 'active', source: 'sale', amount: 50000, balance: 35000, until: '2001-12-31', issued: '2001-02-10', moves: [['issue', 50000, '2001-02-10'], ['spend', -20000, '2001-03-05'], ['refund_back', 5000, '2001-03-06', true]] })
  await mk({ status: 'refunded', source: 'sale', amount: 30000, balance: 0, until: '2001-12-31', issued: '2001-03-01', tax: 4462, moves: [['issue', 30000, '2001-03-01'], ['buyer_refund', -30000, '2001-03-02']] })
  await mk({ status: 'active', source: 'referral', amount: 10000, balance: 10000, until: '2001-03-15', issued: '2001-02-20', moves: [['issue', 10000, '2001-02-20']] })
  await mk({ status: 'active', source: 'sale', amount: 20000, balance: 20000, until: '2001-12-31', issued: '2001-03-20', tax: 2975, moves: [['issue', 20000, '2001-03-20'], ['buyer_refund', -20000, '2001-03-25'], ['refund_back', 20000, '2001-04-02']] })
  await mk({ status: 'active', source: 'sale', amount: 7000, balance: 7000, until: '2001-12-31', issued: '2001-03-31T23:59:59Z', moves: [['issue', 7000, '2001-03-31T23:59:59Z']] })
  r = await anon('GET', '/api/admin/gift-cards/monthly?from=2001-02&to=2001-04')
  const o = await owner('GET', '/api/admin/gift-cards/monthly?from=2001-02&to=2001-04')
  check(r.status === 401 && o.status === 403, `signed out 401, a host owner 403 (got ${r.status}, ${o.status})`)
  r = await admin('GET', '/api/admin/gift-cards/monthly?from=2001-02&to=2001-04')
  const [feb, mar, apr] = r.json?.rows ?? []
  check(feb?.cardsSold === 1 && feb.soldPesewas === 50000 && feb.rewardsPesewas === 10000 && feb.heldPesewas === 60000 && feb.addsUp && feb.saleFeesPesewas === 975, `February: one card sold for 500.00, a 100.00 reward, 600.00 held at the end, adds up from January (${JSON.stringify(feb)})`)
  check(mar?.cardsSold === 3 && mar.soldPesewas === 57000 && mar.saleTaxesPesewas === 7437 && mar.spentPesewas === 20000 && mar.refundedBackPesewas === 5000 && mar.refundedToBuyersPesewas === 50000 && mar.taxesRefundedPesewas === 7437, `March: 570.00 sold (the 23:59:59 sale on the 31st included) with 74.37 of taxes, 200.00 spent, 50.00 booking refund back, 500.00 and its 74.37 of taxes to buyers (${JSON.stringify(mar)})`)
  check(mar?.cardsExpired === 1 && mar.expiredPesewas === 10000 && mar.heldPesewas === 42000 && mar.addsUp, `the reward ran out on 15 March with 100.00 on it; 420.00 held at the end; adds up (${mar?.expiredPesewas}, ${mar?.heldPesewas}, ${mar?.addsUp})`)
  check(apr?.refundedBackPesewas === 0 && apr.refundedToBuyersPesewas === -20000 && apr.taxesRefundedPesewas === -2975 && apr.heldPesewas === 62000 && apr.addsUp && apr.cardsSold === 0, `April: the buyer refund Paystack turned down comes off refunds to buyers (−200.00) and its taxes off taxes refunded, not counted as refunded back; adds up (${JSON.stringify(apr)})`)
  r = await admin('GET', '/api/admin/gift-cards/monthly?from=2001-02&to=2001-04&format=csv')
  check(r.status === 200 && r.text.includes('2001-03,3,570.00,74.37,0.00,200.00,50.00,500.00,74.37,1,100.00,420.00,yes,11.12') && !/SNX-|@/.test(r.text), `the CSV: one row a month with its check, no code or buyer (${r.text.split('\n')[2]?.trim()})`)
  // The real flows above (buying, paying, refunds back, a buyer refund, freezing) leave this month adding up, and a card
  // whose use-by date is later this month (or today) is still held, not lost between held and expired
  const now = new Date()
  const thisMonth = now.toISOString().slice(0, 7)
  const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7)
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10)
  const beforeNow = (await admin('GET', `/api/admin/gift-cards/monthly?from=${thisMonth}&to=${thisMonth}`)).json?.rows?.[0]
  await mk({ status: 'active', source: 'referral', amount: 4000, balance: 4000, until: monthEnd, issued: `${lastMonth}-01`, moves: [['issue', 4000, `${lastMonth}-01`]] })
  r = await admin('GET', `/api/admin/gift-cards/monthly?from=${lastMonth}&to=${thisMonth}`)
  const [lm, tm] = r.json?.rows ?? []
  check(lm?.addsUp && tm?.addsUp && tm.heldPesewas === (beforeNow?.heldPesewas ?? -1) + 4000 && tm.expiredPesewas === beforeNow?.expiredPesewas, `this month adds up after the real flows, and a card valid until ${monthEnd} is held, not expired (${JSON.stringify(tm)})`)

  // The month's report (#802, D370): what cards paid is in Takings with no Paystack fee on it, as Paystack took its fee when they were sold
  r = await admin('GET', `/api/host/senchi/reports/monthly?from=${thisMonth}&to=${thisMonth}`)
  const report = r.json?.rows?.find(x => x.theme === 'all')
  const byCard = (await db.query(`SELECT coalesce(sum(amount_pesewas), 0)::int AS n FROM payment WHERE organization_id = $1 AND status = 'success' AND method = 'gift_card' AND to_char(paid_at AT TIME ZONE 'UTC', 'YYYY-MM') = $2`, [host, thisMonth])).rows[0].n
  const feeOn = report && report.takingsPesewas - report.transfersPesewas - byCard
  check(byCard > 0 && report?.giftCardsPesewas === byCard && Math.abs(report.feesPesewas - feeOn * 0.0195) <= 1, `Reports: ${byCard} by gift card in Takings, and Paystack's fee only on the other ${feeOn} (${report?.giftCardsPesewas}, ${report?.feesPesewas})`)
  check(tm.saleFeesPesewas === Math.round(tm.soldPesewas * 0.0195) && tm.saleFeesPesewas > 0, `the fee on the cards sold this month is in the cards' own totals (${tm.saleFeesPesewas} on ${tm.soldPesewas})`)

  console.log('== nothing that spends a card, or reaches the buyer, is in the audit log')
  const logs = (await db.query(`SELECT action, target_id, details FROM audit_log WHERE created_at >= $1`, [started])).rows
  const text = JSON.stringify(logs)
  const fullCodes = [c1.card.code, c2.card.code, c3.card.code, c4.card.code, c6.card.code].filter(Boolean)
  check(fullCodes.every(c => !text.includes(c)) && !text.includes(BUYER) && !text.includes('5550201'), 'no full card code, buyer email or phone in the audit log')
}
catch (err) {
  console.error(err)
  failures.push(String(err))
}
finally {
  const ids = [...codes]
  const cards = [...cardIds, ...(await db.query(`SELECT id FROM gift_card WHERE send_to = $1 OR send_to IN ('+233245550201', '+233245550202', '+233245550204')`, [BUYER])).rows.map(r => r.id)]
  if (ids.length) {
    await db.query(`DELETE FROM affiliate_earning WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM promo_code WHERE kind = 'referral' AND owner_booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM gift_card_entry WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM bank_transfer WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM hold WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`UPDATE payment SET stay_order_id = NULL WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM stay_order WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking_line WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking_payer WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (cards.length) {
    await db.query(`DELETE FROM money_attention WHERE reference IN (SELECT purchase_reference FROM gift_card WHERE id = ANY($1))`, [cards])
    await db.query(`DELETE FROM gift_card_entry WHERE gift_card_id = ANY($1)`, [cards])
    await db.query(`DELETE FROM gift_card WHERE id = ANY($1)`, [cards])
  }
  if (affiliateId) await db.query(`DELETE FROM affiliate WHERE id = $1`, [affiliateId])
  await db.query(`DELETE FROM setting_change WHERE created_at >= $1 AND (reason = 'gift card check' OR key = $2 OR key LIKE 'affiliate:%' AND reason = 'gift card check')`, [started, `promo:${OFFER}`])
  await db.query(`DELETE FROM promo_code WHERE code = $1`, [OFFER])
  if (savedSettings) await db.query(`UPDATE platform_setting SET value = $1 WHERE key = 'codes'`, [JSON.stringify(savedSettings)])
  else await db.query(`DELETE FROM platform_setting WHERE key = 'codes'`)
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
    await db.query(`DELETE FROM partnership WHERE id = $1`, [partnershipId])
    await db.query(`DELETE FROM organization WHERE id = $1`, [partnerId]).catch(() => {})
  }
  await boss.stop({ graceful: false }).catch(() => {})
  await db.end()
  paystack.close()
}
// A held email's subject can name the card's recipient: the log never carries it (#612)
if (process.env.SERVER_LOG) {
  const { readFileSync } = await import('node:fs')
  const log = readFileSync(process.env.SERVER_LOG, 'utf8')
  check(!/\bEsi\b/.test(log) && !log.includes(BUYER), 'the server log has no recipient\'s name or buyer\'s address')
}
if (failures.length) {
  console.error(`${failures.length} gift card check(s) failed`)
  process.exit(1)
}
console.log('All gift card, referral and affiliate checks passed')
