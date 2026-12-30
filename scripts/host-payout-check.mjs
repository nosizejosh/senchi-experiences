#!/usr/bin/env node
/**
 * Paying hosts for their own stays and experiences (#730, D328), against a
 * running server, its database and a stand-in Paystack (scripts/lib).
 *
 * With NUXT_PAYOUTS_ENABLED=true:
 * - a host's own stop joins the host's own payout at its whole price, apart
 *   from its partner's; a stay only once its guests have left;
 * - nothing until 82Brands switches the host on, and then never a stop that was
 *   over before that day: it was paid another way;
 * - nothing while the guest still owes a balance: it shows as waiting, and
 *   joins once the balance is in;
 * - an offer code never lowers it, a founding guest's offer does; the taxes in
 *   it are taken off;
 * - a late cancellation: what the terms kept, cut to what is in;
 * - money sent back to a guest after the list was built stops the payment (409),
 *   and the next build takes it off in proportion;
 * - cancelling a trip after its day never brings back a stop paid by hand; a
 *   company's cancellation settled by hand never joins; something ordered in the
 *   flat waits for Done;
 * - only a sys-admin with two-step sign-in marks it paid or sends it; the host's
 *   owner can do neither, nor change what 82Brands set for it;
 * - the host's owner sets where it is paid, with two-step sign-in; the number is
 *   kept nowhere; a change waits;
 * - paid another way (Paying hosts: off): nothing joins and nothing is paid;
 * - the statement and the monthly totals name no guest and keep the host apart
 *   from partners.
 * - what 82Brands charges it (#731, D329): nothing by default; a commission on
 *   bookings made since it was set; or a subscription, each whole month once,
 *   never more than the payout has; only a sys-admin sets it;
 * - a month charged by mistake (#806, D371): only a sys-admin with two-step
 *   sign-in writes it off, with a reason; the payout to pay gives it back at once,
 *   it is never charged again, and one a sent payout took is refused.
 * With payouts off: no host can be switched on, nothing joins the list, no account can be set, and a payout
 * already there can't be marked paid. Run it on both (`docs/code/38-payouts.md`).
 *
 * Usage: node scripts/host-payout-check.mjs http://localhost:3000
 * Needs what scripts/payout-check.mjs needs. Removes what it made. Refuses to
 * run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person } from './lib/money-test.mjs'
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
const on = process.env.NUXT_PAYOUTS_ENABLED === 'true'

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const q = async (sql, args = []) => (await db.query(sql, args)).rows
const one = async (sql, args) => (await q(sql, args))[0]
const admin = person(H)
const s = randomUUID().slice(0, 6)
const HOST = `test-own-host-${s}`
const base = `/api/host/${HOST}`
const slugs = { own: `test-own-day-${s}`, other: `test-own-other-${s}`, partner: `test-own-partner-stop-${s}` }
const GUEST = 'Own stops guest'
const codes = []
const eventKeys = []
const userIds = []
let host = null
let partner = null
let deal = null
let adminId = null
let ip = 0

const day = d => new Date(d).toISOString().slice(0, 10)
const plus = (date, n) => day(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000)
const today = day(Date.now())
const yesterday = plus(today, -1)

async function book(stops, { date = inDays(3), guests = 2 } = {}) {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date, guests, stops, idempotencyKey: randomUUID(), contact: { name: GUEST, phone: '024 000 0017' }, acceptTerms: true }, `10.90.0.${++ip}`)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 300)}`)
  codes.push(r.json.code)
  return r.json
}
async function pay(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.91.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 300)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  return c.json.amountPesewas
}
const move = async (b, to) => {
  await q(`UPDATE booking SET on_date = $2 WHERE code = $1`, [b.code, to])
  await q(`UPDATE booking_line SET on_date = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code, to])
}
const statusOf = async b => (await one(`SELECT status FROM booking WHERE code = $1`, [b.code])).status
const build = (who = admin) => who('POST', `${base}/payouts/build`)
const own = () => one(`SELECT * FROM payout WHERE organization_id = $1 AND partner_organization_id = $1 AND status <> 'paid' ORDER BY created_at DESC LIMIT 1`, [host])
const items = async () => q(`SELECT i.* FROM payout_item i JOIN payout p ON p.id = i.payout_id WHERE p.organization_id = $1 AND p.partner_organization_id = $1`, [host])
const itemOf = async (b, slug = slugs.own) => (await q(`SELECT i.* FROM payout_item i JOIN booking_line l ON l.id = i.booking_line_id WHERE i.booking_code = $1 AND l.product_slug = $2`, [b.code, slug]))[0]
const left = p => p.amount_pesewas - p.withheld_pesewas - p.split_pesewas - p.charge_pesewas
const paid = (who, p, reference = 'MOMO-OWN-1', expectPesewas = left(p)) => who('POST', `${base}/payouts/${p.id}/paid`, { reference, expectPesewas })
const twoStep = (id, v) => q(`UPDATE "user" SET two_factor_enabled = $2 WHERE id = $1`, [id, v])
const rule = async (payOwn) => {
  const now = (await admin('GET', `${base}/rules/host-pay`)).json
  return await admin('PUT', `${base}/rules/host-pay`, { settings: { ...now.settings, payOwn }, reason: 'Own stops check', basedOn: now.updatedAt })
}

/** What 82Brands charges it (#731) */
const charge = async (settings, who = admin) => {
  const now = (await admin('GET', `${base}/rules/host-charge`)).json
  return await who('PUT', `${base}/rules/host-charge`, { settings: { ...now.settings, ...settings }, reason: 'Own stops check', basedOn: now.updatedAt })
}
const months = async () => q(`SELECT to_char(month, 'YYYY-MM') AS month, amount_pesewas FROM host_charge WHERE organization_id = $1 ORDER BY 1`, [host])

/** The host was switched on this many days ago, not today */
const onSince = days => q(`UPDATE setting_change SET created_at = now() - make_interval(days => $2) WHERE key = $1`, [`rules.host-pay@${host}`, days])

try {
  host = randomUUID()
  partner = randomUUID()
  deal = randomUUID()
  await q(`INSERT INTO organization (id, name, slug, is_host, joined_as, joined_via, host_since) VALUES ($1, $2, $3, true, 'host', 'platform', now() - interval '200 days')`, [host, `Own stops host ${s}`, HOST])
  await q(`INSERT INTO organization (id, name, slug, is_partner, joined_as) VALUES ($1, $2, $3, true, 'partner')`, [partner, `Own stops partner ${s}`, `test-own-partner-${s}`])
  await q(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES ($1, $2, $3, 'net_rate')`, [deal, host, partner])
  await q(`INSERT INTO partner_profile (id, organization_id, partner_type) VALUES (gen_random_uuid(), $1, 'cruise')`, [partner])
  for (const [slug, supplier, net, pship] of [[slugs.own, host, null, null], [slugs.other, host, null, null], [slugs.partner, partner, 20000, deal]]) {
    const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', $6, 25000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, supplier, pship, slug, `Own stops ${slug.split('-').slice(2, -1).join(' ')}`, net])
    await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, 40, current_date)`, [host, id, [slug === slugs.own ? '10:00' : slug === slugs.other ? '13:00' : '15:30']])
  }
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  adminId = (await one(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).id
  await twoStep(adminId, true)
  const staff = {}
  for (const role of ['owner', 'member']) {
    const email = `own-${role}-${s}@example.com`
    const password = `Ow-${s}-Passw0rd!`
    r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Own stops ${role}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const { id } = await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])
    userIds.push(id)
    await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), host, id, role])
    staff[role] = { id, call: person(H) }
    r = await staff[role].call('POST', '/api/auth/sign-in/email', { email, password }, `10.92.0.${role === 'owner' ? 1 : 2}`)
    if (r.status !== 200) throw new Error(`sign-in as ${role} returned ${r.status}`)
  }
  const owner = staff.owner.call
  const member = staff.member.call

  // Paid in full 3 days ahead, and its day was yesterday
  const b1 = await book([slugs.own, slugs.partner])
  await pay(b1)
  await move(b1, yesterday)

  if (!on) {
    console.log('== payouts switched off: hosts aren\'t paid from the list')
    r = await rule('on')
    check(r.status === 409, `the host can't be switched on (409, got ${r.status})`)
    // Switched on once, before payouts were switched off again
    await q(`INSERT INTO platform_setting (key, value) VALUES ($1, '{"payOwn":"on"}')`, [`rules.host-pay@${host}`])
    await q(`INSERT INTO setting_change (id, key, before, after, reason, created_at) VALUES (gen_random_uuid(), $1, '{"payOwn":"off"}', '{"payOwn":"on"}', 'x', now() - interval '60 days')`, [`rules.host-pay@${host}`])
    check((await admin('GET', '/api/admin/host-payouts')).json.hosts.find(h => h.id === host)?.on === true, 'System names it as still switched on')
    r = await build()
    check(r.status === 200 && (await items()).length === 0, `the build takes none of the host's own stops (${r.status}, ${(await items()).length})`)
    check(!!(await itemOf(b1, slugs.partner)), 'its partner\'s stop joins as before')
    r = await member('GET', `${base}/payouts`)
    check(r.json?.own?.on === false && r.json.own.waiting.length === 0, 'the page says nothing of its own stops')
    await twoStep(staff.owner.id, true)
    r = await owner('PUT', `${base}/payouts/account`, { name: 'Own Host', phone: '0240000117', network: 'MTN' })
    check(r.status === 409, `no payout account can be set (409, got ${r.status})`)
    const line = await one(`SELECT l.id FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.product_slug = $2`, [b1.code, slugs.own])
    const { id } = await one(`INSERT INTO payout (id, organization_id, partner_organization_id, code, week_of, amount_pesewas) VALUES (gen_random_uuid(), $1, $1, $2, current_date, 50000) RETURNING id`, [host, `PO-OWN-${s}`])
    await q(`INSERT INTO payout_item (id, organization_id, payout_id, booking_line_id, kind, booking_code, label, on_date, units, unit_net_pesewas, amount_pesewas, gross_pesewas, taxes_pesewas) VALUES (gen_random_uuid(), $1, $2, $3, 'delivered', $4, 'x', $5, 2, 25000, 50000, 50000, 0)`, [host, id, line.id, b1.code, yesterday])
    r = await paid(admin, await own())
    check(r.status === 409 && (await own()).status === 'owed', `one left from before can't be marked paid (409, got ${r.status})`)
  }
  else {
    console.log('== a host\'s own stop joins its own payout, at its whole price')
    check((await build(member)).status === 403, 'a member can\'t build the list (403)')
    r = await build()
    check(r.status === 200 && (await items()).length === 0 && (await member('GET', `${base}/payouts`)).json.own.on === false, 'off to begin with: nothing of the host\'s own joins')
    check((await rule('on')).status === 200, '82Brands switches it on, today')
    await build()
    check((await items()).length === 0 && (await member('GET', `${base}/payouts`)).json.own.waiting.length === 0, 'yesterday\'s stop was over before that day: paid another way, so it never joins')
    await onSince(60)
    r = await build(owner)
    let po = await own()
    let i = await itemOf(b1)
    check(r.status === 200 && r.json.hostStops === 1 && po?.amount_pesewas === 50000 && i.payout_id === po.id, `2 × 250.00 = 500.00 on the host's own payout (${r.json?.hostStops} ${po?.amount_pesewas})`)
    const pi = await itemOf(b1, slugs.partner)
    check(pi.payout_id !== po.id && pi.amount_pesewas === 40000 && pi.gross_pesewas === null, `the partner's stop is on the partner's payout at its rate, as before (${pi.amount_pesewas})`)
    r = await build(owner)
    check(r.json.hostStops === 0 && r.json.hostStopsTakenOff === 0 && (await items()).length === 1, `building again changes nothing (${r.json.hostStops} new, ${r.json.hostStopsTakenOff} off)`)
    r = await member('GET', `${base}/payouts`)
    const shown = r.json.payouts.find(p => p.id === po.id)
    check(shown?.payeeKind === 'host' && r.json.own.on === true && r.json.canTransfer === false, `a member sees it as the host's own (${shown?.payeeKind})`)

    const anon = person(H)
    check((await anon('GET', '/api/admin/host-payouts')).status === 401 && (await owner('GET', '/api/admin/host-payouts')).status === 403, 'the hosts\' list is 82Brands\' own: signed out 401, a host\'s owner 403')
    r = await admin('GET', '/api/admin/host-payouts')
    const mine = r.json?.hosts?.find(h => h.id === host)
    check(r.status === 200 && r.json.on === true && mine?.leftPesewas === 50000 && mine.accountSet === false && !r.json.hosts.some(h => h.slug === '82brands'), `82Brands sees what it owes each host, never itself (${JSON.stringify(mine)})`)

    console.log('== nothing until the guest has paid it all, and a stay only once its guests have left')
    const b2 = await book([slugs.own], { date: inDays(30) })
    const deposit = await pay(b2)
    await move(b2, yesterday)
    await build()
    check(deposit < 50000 && !(await itemOf(b2)), `a deposit of ${deposit / 100} in, the day over: not owed yet`)
    r = await member('GET', `${base}/payouts`)
    check(r.json.own.waiting.some(w => w.bookingCode === b2.code && w.why === 'not_paid_up'), 'the page says it waits for the guest\'s money')
    await pay(b2)
    check(await statusOf(b2) === 'paid', 'the balance is in')
    await build()
    check((await itemOf(b2))?.amount_pesewas === 50000, 'now it joins, whole')
    const b3 = await book([slugs.own])
    await pay(b3)
    await move(b3, plus(today, -3))
    await q(`UPDATE booking SET nights = 3 WHERE code = $1`, [b3.code])
    await q(`UPDATE booking_line SET price_basis = 'night' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b3.code])
    await build()
    check(!(await itemOf(b3)), 'a 3-night stay whose guests leave today isn\'t owed yet')
    await move(b3, plus(today, -4))
    await build()
    check(!!(await itemOf(b3)), 'the day after they leave, it is')

    console.log('== codes and taxes')
    const setCode = (b, off, founding) => q(`UPDATE booking SET promo_code = 'OWNCHECK', discount_pesewas = $2, total_pesewas = total_pesewas - $2, code_terms = $3 WHERE code = $1`, [b.code, off, founding ? { kind: 'founding' } : { kind: 'offer' }])
    await setCode(b3, 5000, false)
    await build()
    check((await itemOf(b3))?.amount_pesewas === 50000, `an offer code is 82Brands' cost: still 500.00 (${(await itemOf(b3))?.amount_pesewas})`)
    await q(`UPDATE booking SET code_terms = '{"kind":"founding"}' WHERE code = $1`, [b3.code])
    r = await build()
    check((await itemOf(b3))?.amount_pesewas === 45000 && r.json.hostStopsTakenOff === 1, `a founding guest's offer is the host's own: 450.00 (${(await itemOf(b3))?.amount_pesewas})`)
    const tax = (await admin('GET', '/api/admin/taxes')).json?.settings
    if (!tax?.lines) throw new Error('GET /api/admin/taxes gave no settings')
    for (const k of ['vat', 'nhil', 'getfund', 'tourism']) tax.lines[k].on = true
    await q(`UPDATE booking SET tax_terms = $2 WHERE code = $1`, [b1.code, tax])
    await build()
    i = await itemOf(b1)
    check(i.gross_pesewas === 50000 && i.taxes_pesewas === 8677 && i.amount_pesewas === 41323, `21% taxes in 500.00 are 86.77, which 82Brands pays: 413.23 to the host (${i.taxes_pesewas}, ${i.amount_pesewas})`)

    console.log('== a late cancellation: what was kept')
    const b4 = await book([slugs.own, slugs.partner], { date: inDays(10) })
    await pay(b4)
    let p = await admin('GET', `${base}/bookings/${b4.code}/cancel?why=guest`)
    r = await admin('POST', `${base}/bookings/${b4.code}/cancel`, { why: 'guest', expectRefundPesewas: p.json.refundPesewas })
    if (r.status !== 200) throw new Error(`cancel returned ${r.status}: ${r.text.slice(0, 200)}`)
    const kept = p.json.keptPesewas
    await build()
    i = await itemOf(b4)
    check(i?.kind === 'late_cancel' && i.keeps_percent === 50 && i.amount_pesewas <= 25000 && i.amount_pesewas === Math.floor(25000 * Math.min(1, kept / 50000)), `10 days before: half of 500.00, cut to what was kept of the booking (${kept} kept, ${i?.amount_pesewas} to the host)`)
    const b5 = await book([slugs.own], { date: inDays(10) })
    await pay(b5)
    p = await admin('GET', `${base}/bookings/${b5.code}/cancel?why=full_refund`)
    r = await admin('POST', `${base}/bookings/${b5.code}/cancel`, { why: 'full_refund', reason: 'The weather stopped the day', expectRefundPesewas: p.json.refundPesewas })
    await build()
    check(r.status === 200 && !(await itemOf(b5)), `a full refund owes nothing (${r.status} ${r.status === 200 ? '' : r.text.slice(0, 120)})`)

    console.log('== money that went back since the list was built stops the payment')
    po = await own()
    const pay2 = await one(`SELECT id, reference FROM payment WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'success' ORDER BY paid_at LIMIT 1`, [b2.code])
    await q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, status, reason) SELECT gen_random_uuid(), organization_id, booking_id, id, 100, 'pending', 'admin' FROM payment WHERE id = $1`, [pay2.id])
    r = await paid(admin, po)
    check(r.status === 409 && r.text.includes(b2.code) && (await own()).status === 'owed', `a refund on its way: refused, naming the booking (${r.status})`)
    r = await admin('POST', `${base}/payouts/${po.id}/send`, { expectPesewas: left(po) })
    check(r.status === 409 && paystack.state.transfers.size === 0, `Pay now refuses too, and nothing is sent (${r.status})`)
    r = await build()
    check(r.json.hostStopsTakenOff === 1 && !(await itemOf(b2)) && (await member('GET', `${base}/payouts`)).json.own.waiting.some(w => w.bookingCode === b2.code && w.why === 'refund_open'), 'while it is on its way the stop comes off and waits')
    await q(`UPDATE payment_refund SET status = 'processed' WHERE payment_id = $1`, [pay2.id])
    await build()
    check((await itemOf(b2))?.amount_pesewas === 49900, `once it has gone, 1.00 less: 499.00 (${(await itemOf(b2))?.amount_pesewas})`)
    await q(`UPDATE payment_refund SET amount_pesewas = (SELECT amount_pesewas FROM payment WHERE id = $1) WHERE payment_id = $1`, [pay2.id])
    const bal = await one(`SELECT id, amount_pesewas FROM payment WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'success' AND id <> $2`, [b2.code, pay2.id])
    await q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, status, reason) SELECT gen_random_uuid(), organization_id, booking_id, id, amount_pesewas, 'processed', 'admin' FROM payment WHERE id = $1`, [bal.id])
    await build()
    check(!(await itemOf(b2)), 'all of it sent back: nothing is owed')

    console.log('== only 82Brands pays it, and only 82Brands sets it')
    po = await own()
    await twoStep(staff.owner.id, true)
    r = await paid(owner, po)
    check(r.status === 403 && (await own()).status === 'owed', `the host's owner can't mark itself paid (403, got ${r.status})`)
    r = await owner('POST', `${base}/payouts/${po.id}/send`, { expectPesewas: left(po) })
    check(r.status === 403, `nor send it (403, got ${r.status})`)
    r = await owner('GET', `${base}/rules/host-pay`)
    check(r.status === 200 && r.json.canEdit === false && r.json.history.length === 0, `the owner reads what 82Brands set, without the reasons (${r.status} ${r.json?.canEdit})`)
    r = await owner('PUT', `${base}/rules/host-pay`, { settings: r.json.settings, reason: 'Mine now', basedOn: r.json.updatedAt })
    check(r.status === 403, `and can't change it (403, got ${r.status})`)
    r = await owner('DELETE', `${base}/rules/host-pay`, { reason: 'Mine now', basedOn: 'x' })
    check(r.status === 403, `nor clear it (403, got ${r.status})`)
    r = await rule('off')
    check(r.status === 200, `82Brands pays this host another way (${r.status})`)
    r = await paid(admin, po)
    check(r.status === 409 && (await own()).status === 'owed', `then its payout can't be marked paid (409, got ${r.status})`)
    r = await build()
    check((await items()).length === 0, 'and the next build takes its stops off')
    check((await member('GET', `${base}/payouts`)).json.payouts.every(x => x.payeeKind !== 'host'), 'an empty one isn\'t shown')
    await rule('on')
    await build()
    check((await items()).map(x => x.booking_code).join() === b4.code, 'on again today: only what happened from today joins')
    p = await admin('GET', `${base}/bookings/${b1.code}/cancel?why=guest`)
    r = await admin('POST', `${base}/bookings/${b1.code}/cancel`, { why: 'guest', expectRefundPesewas: p.json.refundPesewas })
    await build()
    check(r.status === 200 && (await statusOf(b1)) === 'cancelled' && !(await itemOf(b1)), `cancelling yesterday's trip today doesn't bring back a stop paid by hand (${r.status})`)
    await q(`UPDATE booking SET status = 'paid', cancelled_at = NULL, cancel_reason = NULL WHERE code = $1`, [b1.code])
    await q(`UPDATE booking_line SET status = 'held' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b1.code])
    await onSince(60)
    await q(`DELETE FROM setting_change WHERE key = $1 AND after->>'payOwn' = 'off'`, [`rules.host-pay@${host}`])
    await build()
    po = await own()
    check(po.amount_pesewas === (await items()).reduce((n, x) => n + x.amount_pesewas, 0) && po.amount_pesewas > 0, `on since before their day: they join (${po.amount_pesewas})`)

    console.log('== company credit and orders in the flat')
    const waits = async b => (await member('GET', `${base}/payouts`)).json.own.waiting.find(w => w.bookingCode === b.code)?.why ?? null
    await q(`UPDATE booking SET on_credit_at = now() WHERE code = $1`, [b4.code])
    await build()
    check(!(await itemOf(b4)) && (await waits(b4)) === null, 'a cancellation settled with the company by hand never joins')
    // …unless Finance puts its shares on the list (#921). Card money and GH₵100 by bank here: the partner's stop had joined by
    // itself, so this is about the host's alone, cut to what is in and never waiting for more
    const theirs = await itemOf(b4, slugs.partner)
    const card = async () => (await admin('GET', `${base}/bookings/${b4.code}`)).json.credit.byHand.shares
    let sc = await card()
    check(sc.hostPesewas === 25000 && !sc.partners.length && !sc.payouts.length, `the card offers the host's own, up to 250.00, and not the partner's (${JSON.stringify(sc)})`)
    r = await admin('POST', `${base}/bookings/${b4.code}/transfers`, { amountPesewas: 10000, receivedOn: today, reference: 'OWN 921', seen: true, shares: true })
    await build()
    let listed = await itemOf(b4)
    sc = await card()
    check(r.status === 200 && listed?.kind === 'late_cancel' && listed.amount_pesewas === Math.floor(25000 * Math.min(1, (kept + 10000) / 50000)) && (await waits(b4)) === null && sc.payouts.length === 1, `ticked with the transfer, the host's joins, cut to what is in (${r.status}, ${listed?.amount_pesewas} with ${kept + 10000} in)`)
    r = await admin('POST', `${base}/bookings/${b4.code}/charge-shares`, { on: false })
    check(r.status === 200 && !(await itemOf(b4)) && (await itemOf(b4, slugs.partner))?.payout_id === theirs?.payout_id && !!theirs, `taken off: it leaves the payout at once, and the partner's stays (${r.status})`)
    r = await admin('POST', `${base}/bookings/${b4.code}/charge-shares`, { on: true })
    await build()
    listed = await itemOf(b4)
    const wasPo = await one('SELECT status, paid_at FROM payout WHERE id = $1', [listed.payout_id])
    await q(`UPDATE payout SET status = 'paid', method = 'manual', reference = 'MM 921', paid_at = now() - interval '1 minute' WHERE id = $1`, [listed.payout_id])
    check((await card()).hostBefore.length === 1, 'the host paid before more of the charge came in: the card says so, for the rest to be paid by hand')
    await q('UPDATE payout SET status = $2, method = NULL, reference = NULL, paid_at = $3 WHERE id = $1', [listed.payout_id, wasPo.status, wasPo.paid_at])
    await admin('POST', `${base}/bookings/${b4.code}/charge-shares`, { on: false })
    await q(`DELETE FROM bank_transfer WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b4.code])
    // Its terms keep half of 500.00 and half of the partner's 500.00: the company owes 500.00
    const companyPaid = n => q(`UPDATE payment SET amount_pesewas = $2 WHERE id = (SELECT id FROM payment WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'success' LIMIT 1)`, [b4.code, n])
    await q(`UPDATE booking SET cancel_charge_pesewas = 50000 WHERE code = $1`, [b4.code])
    await companyPaid(50000)
    await build()
    check((await itemOf(b4))?.amount_pesewas === 25000, `one whose charge the company has paid does, whole (${(await itemOf(b4))?.amount_pesewas})`)
    await companyPaid(49900)
    await build()
    check(!(await itemOf(b4)) && (await waits(b4)) === 'on_credit', `short of the charge it waits, whole (${await waits(b4)})`)
    await companyPaid(kept)
    await q(`UPDATE booking SET on_credit_at = NULL, cancel_charge_pesewas = NULL WHERE code = $1`, [b4.code])
    const b0 = await book([slugs.other])
    await pay(b0)
    await move(b0, yesterday)
    const line0 = await one(`SELECT l.id, l.product_id, l.booking_id, l.amount_pesewas FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [b0.code])
    const { id: flat } = await one(`INSERT INTO stay_unit (id, organization_id, product_id, label, code) VALUES (gen_random_uuid(), $1, $2, 'F', $3) RETURNING id`, [host, line0.product_id, Array.from(randomUUID().replaceAll('-', '').slice(0, 12), c => 'ABCDEFGHJKLMNPQR'[parseInt(c, 16)]).join('')])
    const { id: order } = await one(`INSERT INTO stay_order (id, organization_id, booking_id, unit_id, idempotency_key, request_hash, status, applied_payment_id, total_pesewas, hold_until, paid_at) VALUES (gen_random_uuid(), $1, $2, $3, gen_random_uuid(), 'x', 'paid', gen_random_uuid(), $4, now(), now()) RETURNING id`, [host, line0.booking_id, flat, line0.amount_pesewas])
    await q(`INSERT INTO stay_order_item (id, organization_id, order_id, booking_id, product_id, supplier_organization_id, product_slug, label, price_basis, on_date, people, units, unit_label, unit_price_pesewas, amount_pesewas, status, booking_line_id) VALUES (gen_random_uuid(), $1, $2, $3, $4, $1, 'x', 'x', 'per_person', current_date, 1, 1, 'person', $5, $5, 'on_way', $6)`, [host, order, line0.booking_id, line0.product_id, line0.amount_pesewas, line0.id])
    await q(`UPDATE booking_line SET stay_order_id = $2 WHERE id = $1`, [line0.id, order])
    await build()
    check(!(await itemOf(b0, slugs.other)) && (await waits(b0)) === 'not_done', `something ordered in the flat waits for Done (${await waits(b0)})`)
    await q(`UPDATE stay_order_item SET status = 'done' WHERE order_id = $1`, [order])
    await build()
    check((await itemOf(b0, slugs.other))?.amount_pesewas === 50000, 'and joins once it is')
    po = await own()

    console.log('== where the host is paid')
    await twoStep(staff.owner.id, false)
    const account = { name: 'Own Host', phone: '0240000117', network: 'MTN' }
    check((await owner('PUT', `${base}/payouts/account`, account)).status === 403, 'setting it needs two-step sign-in (403)')
    check((await member('PUT', `${base}/payouts/account`, account)).status === 403, 'a member can\'t (403)')
    check((await admin('PUT', `${base}/payouts/account`, account)).status === 403, 'a sys-admin doesn\'t set it as the host (403)')
    await twoStep(staff.owner.id, true)
    r = await owner('PUT', `${base}/payouts/account`, account)
    check(r.status === 200 && r.json.hint === 'MTN ••• 117' && r.json.usableFrom === null && !/RCP_|0240000117/.test(r.text), `the first one is ready at once, by its last three digits (${r.status} ${r.json?.hint})`)
    r = await owner('PUT', `${base}/payouts/account`, { ...account, phone: '0240000118' })
    check(r.status === 200 && !!r.json.usableFrom, 'a change waits')
    r = await admin('POST', `${base}/payouts/${po.id}/send`, { expectPesewas: left(po) })
    check(r.status === 409 && paystack.state.transfers.size === 0, `Pay now waits with it (409, got ${r.status})`)
    r = await admin('POST', `${base}/payouts/recipients`, { partnerId: host, ...account, phone: '0240000119' })
    check(r.status === 200 && r.json.usableFrom === null, `82Brands registers it for them, ready at once (${r.status})`)
    const kept3 = (await one(`SELECT (SELECT string_agg(row_to_json(h)::text, '') FROM host_payout_account h WHERE organization_id = $1) || coalesce((SELECT string_agg(coalesce(details::text, ''), '') FROM audit_log WHERE target_id = $1::text), '') AS t`, [host])).t
    check(!/024000011[789]/.test(kept3) && !kept3.includes('Own Host'), 'neither the number nor the name is kept, in the account or the audit log')

    console.log('== paid by transfer, on Paystack\'s own record')
    r = await paid(admin, po, 'MOMO-OWN-2', left(po) + 1)
    check(r.status === 409, `a different amount from the one shown is refused (409, got ${r.status})`)
    r = await admin('POST', `${base}/payouts/${po.id}/send`, { expectPesewas: left(po) })
    const t = [...paystack.state.transfers.values()][0]
    check(r.status === 200 && r.json.status === 'awaiting_otp' && t.amount === left(po) && t.recipient === paystack.state.recipients.at(-1).code, `the exact amount, to the host's account (${r.status} ${r.json?.status} ${t?.amount})`)
    r = await admin('POST', `${base}/payouts/${po.id}/otp`, { otp: '123456' })
    const done = await one(`SELECT * FROM payout WHERE id = $1`, [po.id])
    check(done.status === 'paid' && done.method === 'paystack', `paid once Paystack says so (${r.status} ${done.status})`)
    const before = JSON.stringify(await q(`SELECT booking_code, amount_pesewas FROM payout_item WHERE payout_id = $1 ORDER BY 1`, [po.id]))
    await q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, status, reason) SELECT gen_random_uuid(), organization_id, booking_id, id, 100, 'processed', 'admin' FROM payment WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'success' LIMIT 1`, [b1.code])
    r = await build()
    check(JSON.stringify(await q(`SELECT booking_code, amount_pesewas FROM payout_item WHERE payout_id = $1 ORDER BY 1`, [po.id])) === before && r.json.hostStops === 0, 'a paid payout never changes, and its stops are never paid twice')

    console.log('== by hand, by a sys-admin with two-step sign-in')
    const b6 = await book([slugs.other])
    await pay(b6)
    await move(b6, yesterday)
    await build()
    po = await own()
    await twoStep(adminId, false)
    check((await paid(admin, po)).status === 403, 'without two-step sign-in it is refused (403)')
    await twoStep(adminId, true)
    r = await paid(admin, po, 'MOMO-OWN-3')
    check(r.status === 200 && (await one(`SELECT status FROM payout WHERE id = $1`, [po.id])).status === 'paid', `with it, marked paid (${r.status})`)

    console.log('== what 82Brands charges: nothing until it is set, then a commission on bookings made since')
    check(!(await items()).some(x => x.charge_pesewas !== 0), 'nothing was charged on any stop so far')
    r = await charge({ commissionPercent: 10 }, owner)
    check(r.status === 403, `the host's owner can't set it (403, got ${r.status})`)
    r = await owner('GET', `${base}/rules/host-charge`)
    check(r.status === 200 && r.json.canEdit === false && r.json.settings.commissionPercent === 0, 'it reads it')
    check((await charge({ commissionPercent: 31 })).status === 422, 'above 30% is refused (422)')
    const b7 = await book([slugs.own])
    r = await charge({ commissionPercent: 10 })
    check(r.status === 200, `82Brands sets 10% (${r.status})`)
    const b8 = await book([slugs.own, slugs.partner])
    for (const b of [b7, b8]) {
      await pay(b)
      await move(b, yesterday)
    }
    await build()
    i = await itemOf(b8)
    check((await itemOf(b7))?.amount_pesewas === 50000, `one booked before keeps its whole price (${(await itemOf(b7))?.amount_pesewas})`)
    check(i?.amount_pesewas === 45000 && i.charge_pesewas === 5000 && i.charge_percent === 10 && (await itemOf(b8, slugs.partner))?.amount_pesewas === 40000, `one booked since: 500.00 less 50.00, and nothing off the partner's (${i?.amount_pesewas}, ${i?.charge_pesewas})`)
    await charge({ commissionPercent: 20 })
    r = await build()
    check((await itemOf(b8))?.amount_pesewas === 45000 && r.json.hostStopsTakenOff === 0, 'raising it to 20% leaves both as booked')

    console.log('== or a subscription: a whole month, once, never more than the payout')
    r = await charge({ chargeBy: 'subscription', monthlyCedis: 200 })
    await onSince(90)
    r = await build()
    check(r.json.subscriptions === 0 && (await months()).length === 0, 'set this month: last month isn\'t charged')
    await q(`UPDATE setting_change SET created_at = now() - interval '80 days' WHERE key = $1 AND after->>'chargeBy' = 'subscription'`, [`rules.host-charge@${host}`])
    // It was on commission again as this month began, so this month's bookings keep theirs
    await q(`INSERT INTO setting_change (id, key, before, after, reason, created_at) VALUES (gen_random_uuid(), $1, '{"chargeBy":"subscription","commissionPercent":20,"monthlyCedis":200}', '{"chargeBy":"commission","commissionPercent":20,"monthlyCedis":200}', 'x', date_trunc('month', now()) - interval '1 hour')`, [`rules.host-charge@${host}`])
    await onSince(1)
    await build()
    check((await months()).length === 0, 'a month the host was paid another way isn\'t charged')
    await onSince(90)
    po = await own()
    const full = left(po)
    r = await build()
    const last = day(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 2, 1)).slice(0, 7)
    po = await own()
    check(r.json.subscriptions === 1 && JSON.stringify(await months()) === JSON.stringify([{ month: last, amount_pesewas: 20000 }]) && po.charge_pesewas === 20000 && left(po) === full - 20000, `last month's 200.00 comes off the payout (${full} → ${left(po)})`)
    r = await build()
    check(r.json.subscriptions === 0 && (await months()).length === 1 && (await own()).charge_pesewas === 20000, 'once, however often the list is built')
    r = await member('GET', `${base}/payouts/${po.id}`)
    check(JSON.stringify(r.json.charges) === JSON.stringify([{ month: last, amountPesewas: 20000 }]), 'the host sees which month')
    r = await paid(admin, po, 'MOMO-OWN-4', full)
    check(r.status === 409, `the amount before it is refused (409, got ${r.status})`)
    r = await paid(admin, po, 'MOMO-OWN-4')
    check(r.status === 200, `the amount after it is paid (${r.status})`)
    await q(`INSERT INTO host_charge (id, organization_id, month, amount_pesewas) VALUES (gen_random_uuid(), $1, '2020-01-01', 60000)`, [host])
    const [b9, b10] = [await book([slugs.own]), await book([slugs.own])]
    await pay(b9)
    await pay(b10)
    await move(b9, yesterday)
    await build()
    po = await own()
    const nine = po.amount_pesewas
    check(nine > 0 && nine < 60000 && po.charge_pesewas === nine && left(po) === 0, `600.00 owed and ${nine / 100} on the payout: all of it, never more (${po.charge_pesewas})`)
    r = await paid(admin, po, 'MOMO-OWN-5', 0)
    check(r.status === 400 && (await own()).status === 'owed', `nothing to send: a payment of 0 is refused, and it stays open (400, got ${r.status})`)
    r = await member('GET', `${base}/payouts`)
    check(r.json.own.owingPesewas === 60000 - nine, `the host sees what is still to come off (${r.json.own.owingPesewas})`)
    await move(b10, yesterday)
    await build()
    const after = await own()
    check(after.id === po.id && after.charge_pesewas === 60000 && left(after) === after.amount_pesewas - 60000 && left(after) > 0, `the next stop covers the rest (${after.amount_pesewas} − ${after.charge_pesewas})`)
    await q(`UPDATE payout SET status = 'failed', failure = 'x' WHERE id = $1`, [after.id])
    await q(`INSERT INTO host_charge (id, organization_id, month, amount_pesewas) VALUES (gen_random_uuid(), $1, '2020-02-01', 900000)`, [host])
    await build()
    const failed = await one(`SELECT * FROM payout WHERE id = $1`, [after.id])
    check(failed.charge_pesewas === 60000 && left(failed) === left(after), `a failed payout takes no more than when it was sent (${failed.charge_pesewas})`)
    r = await paid(admin, failed, 'MOMO-OWN-6')
    check(r.status === 200, `so it can still be paid (${r.status})`)

    console.log('== a month charged by mistake is written off (#806)')
    const off = (who, body, slug = HOST) => who('POST', `/api/admin/host-payouts/${slug}/write-off`, body)
    const feb = { month: '2020-02', expectPesewas: 900000, reason: 'Charged by mistake', confirm: true }
    const b11 = await book([slugs.own])
    await pay(b11)
    await move(b11, yesterday)
    await build()
    po = await own()
    check(po.amount_pesewas > 0 && po.charge_pesewas === po.amount_pesewas && left(po) === 0, `the wrong month takes the whole payout (${po.charge_pesewas})`)
    r = await member('GET', `${base}/payouts`)
    check(JSON.stringify(r.json.own.months) === JSON.stringify([{ month: '2020-02', amountPesewas: 900000, takenPesewas: 0, writtenOffPesewas: 0, leftPesewas: 900000 }]), `the host sees the month still to come off, not the ones paid (${JSON.stringify(r.json.own.months)})`)
    check((await off(anon, feb)).status === 401 && (await off(owner, feb)).status === 403 && (await off(member, feb)).status === 403, 'signed out 401; the host\'s owner and member 403')
    await twoStep(adminId, false)
    check((await off(admin, feb)).status === 403, 'a sys-admin without two-step sign-in is refused (403)')
    await twoStep(adminId, true)
    const wrong = await Promise.all([{ ...feb, confirm: undefined }, { ...feb, reason: ' x ' }, { ...feb, month: '2020-13' }, { ...feb, expectPesewas: 0 }].map(b => off(admin, b)))
    check(wrong.every(x => x.status === 400), `no tick, no reason, no month or no amount is refused (400, got ${wrong.map(x => x.status)})`)
    check((await off(admin, { ...feb, expectPesewas: 899999 })).status === 409, 'another amount than what is left is refused (409)')
    check((await off(admin, { ...feb, month: '2020-03' })).status === 404 && (await off(admin, feb, slugs.own)).status === 404, 'a month never charged, or no such host, is 404')
    r = await off(admin, { ...feb, month: last, expectPesewas: 20000 })
    check(r.status === 409 && /payout that was sent/.test(r.text), `a month a paid payout took is refused (409, got ${r.status})`)
    check((await own()).charge_pesewas === po.charge_pesewas && (await one(`SELECT coalesce(sum(written_off_pesewas), 0)::int AS n FROM host_charge WHERE organization_id = $1`, [host])).n === 0, 'and none of those changed anything')
    // Reports and Home, before and after: a month nobody took yet
    const [ly, lm] = last.split('-').map(Number)
    const older = new Date(Date.UTC(ly, lm - 2, 1)).toISOString().slice(0, 7)
    const olderEnd = new Date(Date.UTC(ly, lm - 1, 0)).toISOString().slice(0, 10)
    await q(`INSERT INTO host_charge (id, organization_id, month, amount_pesewas) VALUES (gen_random_uuid(), $1, $2, 30000)`, [host, `${older}-01`])
    const reported = async () => (await member('GET', `${base}/reports/monthly?from=${older}&to=${older}`)).json.rows.find(x => x.theme === 'all')?.subscriptionPesewas
    const homeSays = async () => (await admin('GET', `/api/admin/platform/home?from=${older}-01&to=${olderEnd}&period=daily`)).json.margin.subscriptionPesewas
    const [repBefore, homeBefore] = [await reported(), await homeSays()]
    // Two at once: one does it, the other finds nothing left
    const twice = await Promise.all([off(admin, feb), off(admin, feb)])
    check(twice.map(x => x.status).sort().join() === '200,409', `two at once: one writes it off (${twice.map(x => x.status)})`)
    let now = await one(`SELECT * FROM payout WHERE id = $1`, [po.id])
    check(now.amount_pesewas === po.amount_pesewas && now.charge_pesewas === 30000 && left(now) === po.amount_pesewas - 30000, `the payout gives it back at once, and takes the next month owed (${now.charge_pesewas})`)
    r = await off(admin, { month: older, expectPesewas: 30000, reason: 'Charged by mistake too', confirm: true })
    now = await one(`SELECT * FROM payout WHERE id = $1`, [po.id])
    check(r.status === 200 && now.charge_pesewas === 0 && left(now) === po.amount_pesewas, `with nothing owed it is whole (${r.status}, ${left(now)})`)
    const [repAfter, homeAfter] = [await reported(), await homeSays()]
    check(repBefore === 30000 && repAfter === 0 && homeBefore - homeAfter === 30000, `it leaves Reports and Our margin (${repBefore} → ${repAfter}, ${homeBefore} → ${homeAfter})`)
    r = await build()
    check((await own()).charge_pesewas === 0 && (await months()).find(m => m.month === '2020-02')?.amount_pesewas === 900000, 'the next build charges none of it again, and what was charged is kept on record')
    r = await member('GET', `${base}/payouts`)
    check(r.json.own.owingPesewas === 0 && r.json.own.months.length === 2 && r.json.own.months.every(m => m.leftPesewas === 0 && m.writtenOffPesewas > 0 && !('writeOffReason' in m)), 'the host sees both written off, without why')
    r = await admin('GET', `${base}/payouts`)
    check(r.json.own.months.find(m => m.month === '2020-02')?.writeOffReason === 'Charged by mistake', 'a sys-admin sees why')
    const logged = await q(`SELECT details FROM audit_log WHERE action = 'host_charge.written_off' AND target_id IN ($1, (SELECT id::text FROM organization WHERE slug = $1)) ORDER BY created_at`, [HOST])
    check(logged.length === 2 && logged[0].details.includes('"reason":"Charged by mistake"') && logged[0].details.includes('900000'), `the audit log has each once, with why (${logged.length})`)
    r = await paid(admin, now, 'MOMO-OWN-7')
    check(r.status === 200, `the payout is paid whole (${r.status})`)
    // Which payouts keep a month: one being sent does; one Paystack refused gives it back, and nothing else changes on it
    const owedMonth = async (m, n = 10000) => {
      await q(`INSERT INTO host_charge (id, organization_id, month, amount_pesewas) VALUES (gen_random_uuid(), $1, $2, $3)`, [host, `${m}-01`, n])
      const b = await book([slugs.own])
      await pay(b)
      await move(b, yesterday)
      await build()
      return await own()
    }
    const one5 = await owedMonth('2020-05')
    const may = { month: '2020-05', expectPesewas: 10000, reason: 'Charged by mistake', confirm: true }
    for (const status of ['sending', 'awaiting_otp']) {
      await q(`UPDATE payout SET status = $2 WHERE id = $1`, [one5.id, status])
      r = await off(admin, may)
      check(one5.charge_pesewas === 10000 && r.status === 409, `a month on a payout that is ${status} stays (409, got ${r.status})`)
    }
    await q(`UPDATE payout SET status = 'failed', failure = 'x' WHERE id = $1`, [one5.id])
    r = await off(admin, may)
    now = await one(`SELECT * FROM payout WHERE id = $1`, [one5.id])
    check(r.status === 200 && now.status === 'failed' && now.charge_pesewas === 0 && now.amount_pesewas === one5.amount_pesewas && left(now) === left(one5) + 10000, `on one Paystack refused it comes back, and the payout is still to pay (${r.status}, ${left(one5)} → ${left(now)})`)
    r = await paid(admin, now, 'MOMO-OWN-8')
    check(r.status === 200, `and it is paid whole (${r.status})`)
    // Paid and written off at once: only one of them, and the books say which
    const cross = await owedMonth('2020-06')
    const [p6, w6] = await Promise.all([paid(admin, cross, 'MOMO-OWN-9'), off(admin, { ...may, month: '2020-06' })])
    now = await one(`SELECT * FROM payout WHERE id = $1`, [cross.id])
    const june = await one(`SELECT written_off_pesewas AS n FROM host_charge WHERE organization_id = $1 AND month = '2020-06-01'`, [host])
    check(cross.charge_pesewas === 10000 && [p6.status, w6.status].sort().join() === '200,409' && (p6.status === 200 ? now.status === 'paid' && now.charge_pesewas === 10000 && june.n === 0 : now.status === 'owed' && now.charge_pesewas === 0 && june.n === 10000), `paid and written off at once: one of the two (${p6.status}, ${w6.status}; ${now.status}, ${now.charge_pesewas}, ${june.n})`)

    console.log('== the statement and the monthly totals')
    const month = yesterday.slice(0, 7)
    r = await member('GET', `${base}/payouts/statement?partner=${host}&month=${month}&format=csv`)
    const row = r.text.split('\r\n').find(l => l.includes(b1.code))
    check(r.status === 200 && r.text.split('\r\n')[0].endsWith(',your_price_ghs,taxes_ghs,commission_ghs') && row?.endsWith(',500.00,86.77,0.00') && row.includes(',413.23,'), `its statement gives the price, the taxes and what it got (${row})`)
    check(!r.text.includes(GUEST) && !r.text.includes('0000017') && !r.text.includes(slugs.partner), 'no guest, and none of the partner\'s stops')
    r = await member('GET', `${base}/payouts/statement?partner=${host}&month=${month}&format=pdf`)
    check(r.status === 200 && r.text.startsWith('%PDF') && r.text.includes('From: 82Brands'), 'the PDF is from 82Brands')
    r = await member('GET', `${base}/reports/monthly?from=${month}&to=${month}`)
    const all = r.json.rows.find(x => x.theme === 'all')
    const sums = await one(`SELECT coalesce(sum(i.amount_pesewas) FILTER (WHERE i.gross_pesewas IS NOT NULL), 0)::int AS own, coalesce(sum(i.amount_pesewas) FILTER (WHERE i.gross_pesewas IS NULL), 0)::int AS partners FROM payout_item i WHERE i.organization_id = $1 AND to_char(i.on_date, 'YYYY-MM') = $2`, [host, month])
    const charged = await one(`SELECT sum(charge_pesewas)::int AS n FROM payout_item WHERE organization_id = $1 AND to_char(on_date, 'YYYY-MM') = $2`, [host, month])
    check(charged.n > 0 && all.commissionPesewas === charged.n, `the commission is its own column (${all.commissionPesewas})`)
    r = await member('GET', `${base}/reports/monthly?from=${last}&to=${last}`)
    check(r.json.rows.find(x => x.theme === 'all').subscriptionPesewas === 20000, 'and the subscription is on the month it was for')
    // 82Brands' Home counts both in Our margin, over the same months as Reports (#807, D370)
    const lastDay = new Date(Date.UTC(+last.slice(0, 4), +last.slice(5, 7), 0)).toISOString().slice(0, 10)
    const homeOf = async (from, to) => (await admin('GET', `/api/admin/platform/home?from=${from}&to=${to}&period=daily`)).json?.margin
    const every = async (text, args) => (await one(text, args)).n
    const home = await homeOf(`${last}-01`, lastDay)
    const subs = await every(`SELECT coalesce(sum(amount_pesewas - written_off_pesewas), 0)::int AS n FROM host_charge WHERE to_char(month, 'YYYY-MM') = $1`, [last])
    const comm = await every(`SELECT coalesce(sum(charge_pesewas), 0)::int AS n FROM payout_item WHERE gross_pesewas IS NOT NULL AND to_char(on_date, 'YYYY-MM') = $1`, [last])
    check(home?.subscriptionPesewas === subs && subs >= 20000 && home.commissionPesewas === comm, `82Brands' Home: last month's margin has its subscription and commission (${home?.subscriptionPesewas}, ${home?.commissionPesewas})`)
    const short = await homeOf(`${last}-01`, new Date(Date.parse(lastDay) - 86_400_000).toISOString().slice(0, 10))
    check(short.subscriptionPesewas === 0 && home.pesewas - short.pesewas >= subs, `a subscription counts on its month's last day (${home.pesewas - short.pesewas} more with it)`)
    // The commission is by the stop's day: yesterday's, whatever month that is in
    const thatDay = await homeOf(yesterday, yesterday)
    const dayComm = await every(`SELECT coalesce(sum(charge_pesewas), 0)::int AS n FROM payout_item WHERE gross_pesewas IS NOT NULL AND on_date = $1`, [yesterday])
    check(dayComm > 0 && thatDay.commissionPesewas === dayComm && thatDay.pesewas >= dayComm, `and a commission on its stop's day, in the total (${thatDay.commissionPesewas} of ${thatDay.pesewas})`)
    r = await member('GET', `${base}/payouts/statement?partner=${host}&month=${month}&format=csv`)
    check(r.text.split('\r\n').find(l => l.includes(b8.code))?.endsWith(',500.00,0.00,50.00') && r.text.split('\r\n').some(l => l.includes(`subscription to 82Brands,${last},`) && l.includes('-200.00,')), `its statement gives the commission on the stop and the month of subscription on the payout (${r.text.split('\r\n').filter(l => l.includes(b8.code) || l.includes('subscription')).join(' / ')})`)
    check(all.hostOwedPesewas === sums.own && all.partnersOwedPesewas === sums.partners && sums.own > 0, `the host's own (${all.hostOwedPesewas}) is apart from partners' (${all.partnersOwedPesewas})`)
  }
}
catch (err) {
  console.error(err)
  failures.push(String(err))
}
finally {
  const quiet = (sql, args) => q(sql, args).catch(err => failures.push(`cleaning up: ${err.message}`))
  await quiet(`DELETE FROM payout_item WHERE organization_id = $1`, [host])
  await quiet(`DELETE FROM stay_order_item WHERE organization_id = $1`, [host])
  await quiet(`UPDATE booking_line SET stay_order_id = NULL WHERE organization_id = $1`, [host])
  for (const t of ['stay_order', 'stay_unit']) await quiet(`DELETE FROM ${t} WHERE organization_id = $1`, [host])
  for (const t of ['host_charge_take', 'host_charge']) await quiet(`DELETE FROM ${t} WHERE organization_id = $1`, [host])
  await quiet(`DELETE FROM money_attention WHERE booking_code = ANY($1) OR reference IN (SELECT code FROM payout WHERE organization_id = $2)`, [codes, host])
  await quiet(`DELETE FROM payout WHERE organization_id = $1`, [host])
  await quiet(`DELETE FROM host_payout_account WHERE organization_id = $1`, [host])
  await quiet(`DELETE FROM setting_change WHERE key = ANY($1)`, [[`rules.host-pay@${host}`, `rules.host-charge@${host}`]])
  await quiet(`DELETE FROM platform_setting WHERE key = ANY($1)`, [[`rules.host-pay@${host}`, `rules.host-charge@${host}`]])
  await quiet(`DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])
  await quiet(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])
  await quiet(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])
  await quiet(`DELETE FROM booking WHERE code = ANY($1)`, [codes])
  await quiet(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (adminId) await twoStep(adminId, false)
  for (const id of userIds) {
    await quiet(`DELETE FROM member WHERE user_id = $1`, [id])
    await quiet(`DELETE FROM session WHERE user_id = $1`, [id])
    await quiet(`DELETE FROM "user" WHERE id = $1`, [id])
  }
  for (const t of ['schedule_rule', 'slot']) await quiet(`DELETE FROM ${t} WHERE product_id IN (SELECT id FROM product WHERE organization_id = $1)`, [host])
  await quiet(`DELETE FROM product WHERE organization_id = $1`, [host])
  await quiet(`DELETE FROM partner_profile WHERE organization_id = $1`, [partner])
  await quiet(`DELETE FROM partnership WHERE id = $1`, [deal])
  await quiet(`DELETE FROM organization WHERE id = ANY($1)`, [[host, partner]])
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} host payout check(s) failed`)
  process.exit(1)
}
console.log(`\nAll host payout checks passed (payouts ${on ? 'on' : 'off'})`)
