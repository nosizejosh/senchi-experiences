#!/usr/bin/env node
/**
 * What scouts are paid (#1107, D503), against a running server and its
 * database, with a stand-in Paystack:
 *
 * - who may: signed out 401; a host's admin, 82Brands' own admin and a scout
 *   refused on every route, the platform's payout list too;
 * - off, nothing is worked out, and what was earned while it was off never is;
 * - the fee by the call, the month's base and transport by days in the field,
 *   the first completed booking: once each, however often the list is built;
 * - a fee taken back comes off what is owed, once, inside its days, and never
 *   takes a payout below nothing; a paid one is left as it was; undone when it
 *   was a mistake, until its payout is sent or paid (#1332);
 * - tax held back at the individuals' rate; pay now with its code; Mark paid;
 * - a business that is cleared leaves the line and takes its name;
 * - switched off and on again; a transfer that failed; a booking whose refund
 *   isn't settled; a second scout for a business whose first fee went back;
 *   a scout whose account is deleted: each is owed once;
 * - no one else on 82Brands' team reads what a scout is paid, in What happened;
 * - R22 from the same lines; no name in an event or the log;
 * - the page on a phone and a laptop, with axe.
 *
 * Usage: node scripts/scout-pay-check.mjs http://localhost:3000. SERVER_LOG
 * names the server's log; SHOTS a folder for screenshots. Removes what it
 * made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, fakePaystack, handled, inDays, notify, person, waitFor, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_PAYSTACK_SECRET_KEY: sk, SHOTS, SERVER_LOG } = process.env
if (!url || !adminEmails || !adminPassword || !sk) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD and NUXT_PAYSTACK_SECRET_KEY must be set')
  process.exit(2)
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const paystack = await fakePaystack(sk)
const adminEmail = adminEmails.split(',')[0].trim()
const API = '/api/admin/scout-pay', LIST = '/api/host/82brands/payouts'
const s = randomUUID().slice(0, 6)
const password = `Sp-${s}-Passw0rd!`
const started = new Date()
const NAME = `Scoutpay ${s}`
const users = [], areas = [], partners = [], productIds = [], codes = [], eventKeys = []
let ip = 0, browser
const admin = person(H), anon = person(H)
const day = d => new Date(d).toISOString().slice(0, 10)
const today = day(Date.now())
/** The month before this one: its days, and its last */
const lastMonth = (() => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCDate(0); return day(d) })()
const inLast = n => `${lastMonth.slice(0, 8)}${String(n).padStart(2, '0')}`

async function someone(name, slug, role) {
  const email = `scoutpay-${name}-${s}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: `${NAME} ${name}`, role: 'user' })
  const u = await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])
  users.push(u.id)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $2, $3, now() FROM organization WHERE slug = $1`, [slug, u.id, role])
  const who = person(H)
  const r = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.150.0.${++ip}`)
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  return { who, id: u.id, email }
}
let platform, area, north = 0
/** A prospect found on a day, with its pack sent: the database puts it in the queue */
async function sent(scout, name, on = today) {
  const id = randomUUID()
  north += 0.01
  await q(`INSERT INTO field_prospect (id, organization_id, area_id, scout_id, name, category, lat, lng, status, found_at) VALUES ($1, $2, $3, $4, $5, 'water', $6, 0.4, 'agreed', $7)`, [id, platform, area, scout.id, `${NAME} ${name}`, 6.5 + north, `${on}T09:00:00Z`])
  await q(`INSERT INTO field_pack (id, organization_id, prospect_id, kind, outing, rates, days, places, notice_hours, status, submitted_at) VALUES (gen_random_uuid(), $1, $2, 'experience', 'neither', '[{"label":"Adult","pesewas":15000,"basis":"per_person"}]', '[0,6]', 12, 24, 'submitted', now())`, [platform, id])
  return id
}
const round = async prospect => (await one('SELECT id FROM field_verify WHERE prospect_id = $1 ORDER BY sent_at DESC LIMIT 1', [prospect])).id
/** The call passes, by the office: the scout's fee is earned */
async function rung(prospect) {
  const r = await admin('POST', `/api/admin/verify/${await round(prospect)}/call`, { answered: true, points: { rates: true, days: true, agreed: true } })
  if (r.status !== 200) throw new Error(`the call returned ${r.status} ${r.text}`)
}
const build = () => admin('POST', `${LIST}/build`)
const payee = async scout => (await one('SELECT id FROM affiliate WHERE scout_id = $1', [scout.id]))?.id
const lines = async scout => q(`SELECT l.id, l.kind, l.amount_pesewas AS amount, l.on_date::text AS on, l.field_days AS days, l.booking_code AS code, p.code AS payout, p.status FROM scout_pay_line l LEFT JOIN payout p ON p.id = l.payout_id WHERE l.affiliate_id = (SELECT id FROM affiliate WHERE scout_id = $1) ORDER BY l.on_date, l.created_at, l.kind`, [scout.id])
const kinds = async scout => (await lines(scout)).map(l => `${l.kind}:${l.amount}`).sort().join()
/** Their open payout, as the list shows it */
const owed = async scout => (await admin('GET', LIST)).json.payouts.find(p => p.status === 'owed' && p.partner === `${NAME} ${scout.name}`)
const rules = async () => (await admin('GET', '/api/admin/rules/scout-pay')).json
const put = async (settings) => { const now = await rules(); return admin('PUT', '/api/admin/rules/scout-pay', { settings: { ...now.settings, ...settings }, reason: 'scout-pay-check', basedOn: now.updatedAt }) }
const take = (id, over = {}, who = admin) => who('POST', `${API}/lines/${id}/take-back`, { why: 'false_details', expectPesewas: 8_000, note: 'They never heard of us', confirm: true, ...over })
const undo = (id, over = {}, who = admin) => who('POST', `${API}/lines/${id}/undo`, { reason: 'The wrong scout\'s fee', confirm: true, ...over })
/** The newest line that took a fee back */
const backLine = async scout => (await one(`SELECT l.id, l.amount_pesewas AS amount FROM scout_pay_line l WHERE l.kind = 'claw_back' AND l.affiliate_id = (SELECT id FROM affiliate WHERE scout_id = $1) ORDER BY l.created_at DESC LIMIT 1`, [scout.id]))
/** Whether the page offers Undo on it */
const canUndo = async id => (await admin('GET', API)).json.people.flatMap(x => x.lines).find(l => l.id === id)?.undo
let taxWas

/** A partner with something on sale, tied to a pack that passed */
async function onSale(prospect, name) {
  const org = randomUUID(), deal = randomUUID(), id = randomUUID()
  const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`)).id
  await q(`INSERT INTO organization (id, name, slug, is_partner) VALUES ($1, $2, $3, true)`, [org, `${NAME} ${name} Ltd`, `scoutpay-${name}-${s}`])
  partners.push(org)
  await q(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES ($1, $2, $3, 'net_rate')`, [deal, host, org])
  await q(`INSERT INTO partner_profile (id, organization_id, partner_type) VALUES (gen_random_uuid(), $1, 'cruise')`, [org])
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES ($1, $2, $3, $4, $5, 'experience', $6, 'per_person', 20000, 25000, 'instant', 'published', true, true, current_date)`, [id, host, org, deal, `scoutpay-${name}-${s}`, `${NAME} ${name}`])
  productIds.push(id)
  await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 40, current_date)`, [host, id])
  if (prospect) await q(`UPDATE field_verify SET product_id = $2, listed_at = now() WHERE id = $1`, [await round(prospect), id])
  return { org, slug: `scoutpay-${name}-${s}` }
}
/** A booking of it, paid, whose day is over */
async function completed(stop, on) {
  const b = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [stop], idempotencyKey: randomUUID(), contact: { name: 'Scoutpay guest', phone: '024 000 0007' }, acceptTerms: true }, `10.151.0.${++ip}`)
  if (b.status !== 201) throw new Error(`booking returned ${b.status}: ${b.text.slice(0, 200)}`)
  codes.push(b.json.code)
  // All of it, so the trip is paid once its day is over
  await q(`UPDATE booking SET deposit_pesewas = NULL WHERE code = $1`, [b.json.code]).catch(() => {})
  const c = await admin('POST', `/api/bookings/${b.json.code}/pay`, { token: b.json.token }, `10.152.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  await q(`UPDATE booking SET on_date = $2, status = 'paid' WHERE code = $1`, [b.json.code, on])
  await q(`UPDATE booking_line SET on_date = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.json.code, on])
  return b.json.code
}

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  platform = (await one(`SELECT id FROM organization WHERE slug = '82brands'`)).id
  const host = await someone('host-admin', 'senchi', 'admin')
  const staff = await someone('staff', '82brands', 'admin')
  const ama = Object.assign(await someone('ama', '82brands', 'scout'), { name: 'ama' })
  const kojo = Object.assign(await someone('kojo', '82brands', 'scout'), { name: 'kojo' })
  area = randomUUID()
  await q(`INSERT INTO field_area (id, organization_id, name, lat, lng, radius_metres) VALUES ($1, $2, $3, 6.5, 0.4, 50000)`, [area, platform, NAME])
  areas.push(area)

  console.log('== who may')
  const some = randomUUID()
  const doors = [['GET', API], ['POST', `${API}/lines/${some}/take-back`, { why: 'false_details', expectPesewas: 1, confirm: true }], ['POST', `${API}/lines/${some}/undo`, { reason: 'By mistake', confirm: true }], ['PUT', `${API}/people/${some}`, { recipient: 'RCP_abc123' }], ['GET', LIST], ['POST', `${LIST}/build`], ['GET', `${LIST}/${some}`], ['POST', `${LIST}/${some}/paid`, { reference: 'MP2027.1', expectPesewas: 1 }], ['POST', `${LIST}/${some}/send`, { expectPesewas: 1 }], ['POST', `${LIST}/${some}/check`], ['GET', `${LIST}/statement?affiliate=${some}&month=2027-01`]]
  for (const [who, name, want] of [[anon, 'signed out', [401]], [host.who, 'a host\'s admin', [403]], [staff.who, '82Brands\' own admin', [403, 404]], [ama.who, 'a scout', [403]]]) {
    const got = []
    for (const [m, p, b] of doors) got.push((await who(m, p, b)).status)
    check(got.every(x => want.includes(x)), `${name} is refused every route (${[...new Set(got)]})`)
  }
  for (const who of [staff, ama]) check([302, 404].includes((await who.who('GET', '/admin/82brands/system/scout-pay')).status), 'and the page isn\'t drawn for them')
  r = await put({ pay: 'on' })
  check(r.status === 403, `the switch needs two-step sign-in (${r.status})`)
  check((await take(some)).status === 403 && (await undo(some)).status === 403 && (await admin('PUT', `${API}/people/${some}`, { recipient: 'RCP_abc123' })).status === 403, 'so do a claw-back, undoing one and a payout account')

  // Signed in before two-step sign-in is marked on: there is no app behind it to answer with
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  const screens = []
  for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1366, height: 768 }]]) {
    const ctx = await browser.newContext({ viewport, hasTouch: size === 'phone', isMobile: size === 'phone', serviceWorkers: 'block' })
    await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { origin: H, 'x-forwarded-for': `10.153.0.${++ip}` } })
    screens.push([size, ctx])
  }

  await withTwoStep(db, adminEmail, async () => {
    console.log('== off: nothing is worked out, and what was earned meanwhile never is')
    check((await rules()).settings.pay === 'off', 'off until somebody switches it on')
    const before = await sent(ama, 'before')
    await rung(before)
    r = await build()
    check(r.status === 200 && r.json.scoutLines === 0 && !(await payee(ama)), `the list takes nothing (${r.status})`)
    check((await put({ partnerPesewas: 8_050 })).status === 422, 'an amount outside its steps is refused')
    r = await put({ pay: 'on' })
    check(r.status === 200, `switched on (${r.status} ${r.text.slice(0, 80)})`)
    await build()
    check(!(await payee(ama)), 'a fee earned before that was paid by hand: still nothing')

    console.log('== a verified partner')
    const boat = await sent(ama, 'boat')
    await build()
    check(!(await payee(ama)), 'a pack that waits for its call earns nothing')
    await rung(boat)
    r = await build()
    check(await kinds(ama) === 'partner:8000' && r.json.scoutLines === 1, `the call earns GH₵80 (${await kinds(ama)})`)
    r = await build()
    check(await kinds(ama) === 'partner:8000' && r.json.scoutLines === 0, 'built again, it is there once')
    let p = await owed(ama)
    check(p?.payeeKind === 'scout' && p.amountPesewas === 8_000 && p.stops === 1, `it is on the platform's list, as a scout's (${p?.payeeKind}, ${p?.amountPesewas})`)
    r = await admin('GET', `${LIST}/${p.id}`)
    check(r.json.items?.[0]?.label === `Verified partner: ${NAME} boat`, `the line names what earned it (${r.json.items?.[0]?.label})`)
    check(!(await admin('GET', '/api/host/senchi/payouts')).text.includes(NAME), 'no host\'s list has it')
    check(!(await admin('GET', '/api/admin/affiliates')).text.includes(NAME), 'nor the affiliates\' page')

    console.log('== the month\'s base, and transport and data with it')
    // Pay went on some months ago, and what was earned before today stays earned under it
    await q(`UPDATE setting_change SET created_at = created_at - interval '70 days' WHERE key = 'rules.scout-pay'`)
    await q(`DELETE FROM field_prospect WHERE id = $1`, [before])
    const visit = (scout, prospect, on) => q(`INSERT INTO field_visit (id, organization_id, prospect_id, scout_id, outcome, visited_at) VALUES (gen_random_uuid(), $1, $2, $3, 'met', $4)`, [platform, prospect, scout.id, `${on}T10:00:00Z`])
    const shop = await sent(kojo, 'shop', inLast(1))
    for (let d = 1; d <= 12; d++) await visit(ama, boat, inLast(d))
    await visit(ama, boat, inLast(12))
    for (let d = 1; d <= 11; d++) await visit(kojo, shop, inLast(d))
    await build()
    check(await kinds(ama) === 'base:40000,partner:8000,transport:15000', `12 days in the field earn GH₵400 and GH₵150 (${await kinds(ama)})`)
    check((await lines(ama)).filter(l => l.kind !== 'partner').every(l => l.on === lastMonth && l.days === 12), 'dated the month\'s last day, with the days that earned them')
    check(!(await payee(kojo)), '11 days, and a prospect added on one of them, earn none')
    await visit(kojo, shop, inLast(20))
    await build()
    check(await kinds(kojo) === 'base:40000,transport:15000', `a twelfth day that reached us late earns it (${await kinds(kojo)})`)

    console.log('== a partner\'s first completed booking')
    const sale = await onSale(boat, 'boat')
    // Its call was ten days ago, so what is completed since is the scout's doing
    await q(`UPDATE field_verify SET fee_earned_at = now() - interval '10 days' WHERE id = $1`, [await round(boat)])
    await completed(sale.slug, inDays(-1))
    const first = codes.at(-1)
    await completed(sale.slug, inDays(-1))
    await build()
    const bonus = (await lines(ama)).filter(l => l.kind === 'first_booking')
    check(bonus.length === 1 && bonus[0].amount === 10_000 && bonus[0].code === first, `GH₵100 for the first one, once (${bonus.map(b => b.code)})`)
    const old = await onSale(shop, 'shop')
    const before3 = await completed(old.slug, inDays(-3))
    await rung(shop)
    // One sold before the scout came, whose refund isn't settled: the next one isn't the first
    await completed(old.slug, inDays(-1))
    const refund = (await one(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status) SELECT gen_random_uuid(), b.organization_id, b.id, p.id, 100, 'admin', 'pending' FROM booking b JOIN payment p ON p.booking_id = b.id WHERE b.code = $1 LIMIT 1 RETURNING id`, [before3]))?.id
    await q(`UPDATE field_verify SET fee_earned_at = now() - interval '2 days' WHERE id = $1`, [await round(shop)])
    await build()
    check(refund && !(await lines(kojo)).some(l => l.kind === 'first_booking'), 'while an earlier booking\'s refund isn\'t settled, the one after isn\'t the first')
    await q(`DELETE FROM payment_refund WHERE id = $1`, [refund])
    await build()
    check(!(await lines(kojo)).some(l => l.kind === 'first_booking'), 'a partner who sold with us before their fee was earned gives no bonus')

    console.log('== a fee taken back')
    const fee = (await lines(ama)).find(l => l.kind === 'partner')
    const was = await owed(ama)
    check((await take(fee.id, { expectPesewas: 7_900 })).status === 409, 'another amount than the fee\'s is refused')
    check((await take(fee.id, { confirm: undefined })).status === 400, 'so is one nobody confirmed')
    check((await take((await lines(ama)).find(l => l.kind === 'base').id, { expectPesewas: 40_000 })).status === 404, 'a base can\'t be taken back')
    r = await Promise.all([take(fee.id), take(fee.id)])
    check(r.map(x => x.status).sort().join() === '200,409', `two at once: one counts (${r.map(x => x.status)})`)
    p = await owed(ama)
    check(p.id === was.id && p.amountPesewas === was.amountPesewas - 8_000, `it is off what is owed at once (${was.amountPesewas} → ${p.amountPesewas})`)
    await build()
    check((await owed(ama)).amountPesewas === p.amountPesewas, 'and once: the next build takes no more')

    console.log('== taken back by mistake, and undone')
    const mistake = await backLine(ama)
    check((await undo(mistake.id, { reason: ' ' })).status === 400 && (await undo(mistake.id, { confirm: undefined })).status === 400 && (await undo(mistake.id, { amountPesewas: 9_000 })).status === 400, 'undoing needs a reason and a yes, and names no amount')
    check((await undo(fee.id)).status === 404 && (await undo(some)).status === 404, 'only a line that took a fee back can be undone')
    r = await Promise.all([undo(mistake.id), undo(mistake.id)])
    check(r.map(x => x.status).sort().join() === '200,404' && r.find(x => x.status === 200).json.payout === was.code, `two at once: one counts (${r.map(x => x.status)})`)
    p = await owed(ama)
    check(p.id === was.id && p.amountPesewas === was.amountPesewas && !(await backLine(ama)), `the payout is what it was, and the line is gone (${p.amountPesewas})`)
    await build()
    check((await owed(ama)).amountPesewas === was.amountPesewas && await kinds(ama) === 'base:40000,first_booking:10000,partner:8000,transport:15000', `the next build changes nothing (${await kinds(ama)})`)
    const now1 = (await admin('GET', API)).json.people.find(x => x.name === `${NAME} ama`)
    check(now1.takenBack === 0 && now1.lines.find(l => l.id === fee.id)?.until, 'the page counts no fee taken back, and this one can be again')
    check((await take(fee.id)).status === 200, 'and is, this time meant')
    const late = (await lines(kojo)).find(l => l.kind === 'partner')
    await q(`UPDATE scout_pay_line SET on_date = current_date - 61 WHERE id = $1`, [late.id])
    r = await take(late.id)
    check(r.status === 409 && /60 days/.test(r.text), `after 60 days it is refused (${r.status})`)
    await q(`UPDATE scout_pay_line SET on_date = current_date - 60 WHERE id = $1`, [late.id])

    console.log('== tax, and paying')
    const tax = (await admin('GET', '/api/admin/taxes')).json
    taxWas = tax.settings.withholding
    r = await admin('PUT', '/api/admin/taxes', { settings: { ...tax.settings, withholding: { ...taxWas, on: true, thresholdPesewas: 0 } }, reason: 'scout-pay-check', basedOn: tax.updatedAt })
    check(r.status === 200, `withholding on (${r.status} ${r.text.slice(0, 100)})`)
    await build()
    p = await owed(ama)
    check(p.amountPesewas === 65_000 && p.whtRateBp === 750 && p.withheldPesewas === 4_875, `7.5% of GH₵650 is held back (${p.withheldPesewas})`)
    check((await admin('POST', `${LIST}/${p.id}/paid`, { reference: `MP.${s}`, expectPesewas: 65_000 })).status === 409, 'Mark paid with the amount before tax is refused')
    if (process.env.NUXT_PAYOUTS_ENABLED === 'true') {
      r = await admin('POST', `${LIST}/${p.id}/send`, { expectPesewas: 60_125 })
      check(r.status === 409 && /recipient/.test(r.text), `pay now needs their account (${r.status})`)
    }
    check((await admin('PUT', `${API}/people/${await payee(ama)}`, { recipient: '0240000005' })).status === 400, 'a phone number is no recipient')
    check((await admin('PUT', `${API}/people/${await payee(ama)}`, { recipient: `RCP_scout${s}` })).status === 200, 'Paystack\'s code is')
    if (process.env.NUXT_PAYOUTS_ENABLED === 'true') {
      r = await admin('POST', `${LIST}/${p.id}/send`, { expectPesewas: 60_125 })
      check(r.json?.status === 'awaiting_otp' && [...paystack.state.transfers.values()].some(t => t.recipient === `RCP_scout${s}` && t.amount === 60_125), `pay now sends what is left, to them, and waits for the code (${r.json?.status})`)
      r = await admin('POST', `${LIST}/${p.id}/otp`, { otp: '123456' })
      check(r.json?.status === 'paid', `the code pays it, on Paystack's own record (${r.json?.status})`)
    }
    else {
      check((await admin('POST', `${LIST}/${p.id}/send`, { expectPesewas: 60_125 })).status === 409 && !paystack.state.transfers.size, 'payouts off: pay now is refused, and nothing is sent')
      check((await admin('POST', `${LIST}/${p.id}/paid`, { reference: `MP.${s}`, expectPesewas: 60_125 })).status === 200, 'a payment by hand is marked')
    }
    r = await undo((await backLine(ama)).id)
    check(r.status === 409 && /by hand/.test(r.text) && (await one('SELECT amount_pesewas AS n, withheld_pesewas AS w FROM payout WHERE id = $1', [p.id])).n === 65_000, `once the payout is paid, it can't be undone: pay it back by hand (${r.status})`)
    r = await admin('GET', `${LIST}/statement?affiliate=${await payee(ama)}&month=${lastMonth.slice(0, 7)}&format=csv`)
    check(r.status === 200 && r.text.includes('12 days in the field') && r.text.includes('sent 601.25'), `their statement has each line, and the tax (${r.status})`)
    check((await admin('GET', `${LIST}/statement?affiliate=${await payee(ama)}&month=${lastMonth.slice(0, 7)}&format=pdf`)).text.startsWith('%PDF'), 'as a PDF too')

    console.log('== a claw-back after the money went')
    const again = await sent(ama, 'second')
    await rung(again)
    await build()
    const paidLine = (await lines(ama)).filter(l => l.kind === 'partner').at(-1)
    p = await owed(ama)
    r = await admin('POST', `${LIST}/${p.id}/paid`, { reference: `MP2.${s}`, expectPesewas: 7_400 })
    check(r.status === 200, `a second payout is paid by hand (${r.status})`)
    r = await take(paidLine.id, { why: 'never_agreed' })
    check(r.status === 200 && r.json.payout === null, 'a paid fee is taken back: nothing is owed to take it off yet')
    await build()
    check(!(await owed(ama)), 'a claw-back alone makes no payout')
    const loose = await backLine(ama)
    r = await undo(loose.id)
    await build()
    check(r.status === 200 && r.json.payout === null && !(await owed(ama)) && (await backLine(ama)).id !== loose.id, `on no payout yet, it is undone, and nothing is owed either way (${r.status})`)
    check((await take(paidLine.id, { why: 'never_agreed' })).status === 200, 'then taken back again')
    await build()
    check((await one('SELECT amount_pesewas AS n FROM payout WHERE id = $1', [p.id])).n === 8_000, 'and the paid one is as it was')
    await rung(await sent(ama, 'third'))
    await rung(await sent(ama, 'fourth'))
    await build()
    check((await owed(ama)).amountPesewas === 8_000, `it comes off the next: two fees less one (${(await owed(ama)).amountPesewas})`)
    const fromList = (await backLine(ama)).id
    // Cleared, and nothing says which business it was
    const theirs = (await one('SELECT prospect_id AS id FROM scout_pay_line WHERE id = $1', [fromList])).id
    await q('UPDATE scout_pay_line SET prospect_id = NULL WHERE id = $1', [fromList])
    check((r = await undo(fromList)).status === 409 && /cleared/.test(r.text) && !(await canUndo(fromList)), `for a business since cleared, it can't be undone, nor is it offered (${r.status})`)
    await q('UPDATE scout_pay_line SET prospect_id = $2 WHERE id = $1', [fromList, theirs])
    check(await canUndo(fromList), 'on a payout still to pay, the page offers it')
    r = await undo(fromList)
    p = await owed(ama)
    check(r.status === 200 && p.amountPesewas === 16_000 && p.withheldPesewas === 1_200, `undone there, the payout and its tax are worked out again (${p.amountPesewas}, ${p.withheldPesewas} withheld)`)
    await take(paidLine.id, { why: 'never_agreed' })
    p = await owed(ama)
    check(p.amountPesewas === 8_000 && p.withheldPesewas === 600, `and again when it is taken back after all (${p.amountPesewas}, ${p.withheldPesewas} withheld)`)

    console.log('== a transfer that failed is still to pay')
    await rung(await sent(ama, 'failing'))
    await build()
    p = await owed(ama)
    await q(`UPDATE payout SET status = 'failed', failure = 'scout-pay-check' WHERE id = $1`, [p.id])
    const onFailed = (await lines(ama)).filter(l => l.kind === 'partner' && l.payout === p.code).at(-1)
    r = await take(onFailed.id)
    check(r.json?.payout === p.code && (await one('SELECT amount_pesewas AS n FROM payout WHERE id = $1', [p.id])).n === p.amountPesewas - 8_000, `a fee on it comes off it before it is sent again (${r.json?.payout})`)
    const sending = await backLine(ama)
    await q(`UPDATE payout SET status = 'awaiting_otp' WHERE id = $1`, [p.id])
    check((await undo(sending.id)).status === 409, 'while it is being sent again, it can\'t be undone')
    await q(`UPDATE payout SET status = 'failed' WHERE id = $1`, [p.id])
    r = await undo(sending.id)
    const again2 = await one('SELECT status, amount_pesewas AS n, withheld_pesewas AS w FROM payout WHERE id = $1', [p.id])
    check(r.status === 200 && again2.status === 'failed' && again2.n === p.amountPesewas && again2.w === p.withheldPesewas, `undone on one that failed, it is as it was (${again2.n}, ${again2.w} withheld)`)
    check((await take(onFailed.id)).status === 200, 'and taken back after all')

    console.log('== switched off, and on again')
    await rung(await sent(kojo, 'while-on'))
    check((await put({ pay: 'off' })).status === 200, 'off')
    const offAt = await sent(kojo, 'while-off')
    await rung(offAt)
    r = await build()
    check(r.json.scoutLines === 1, `a fee earned while it was on still joins, off or not (${r.json.scoutLines})`)
    check((await put({ pay: 'on' })).status === 200, 'on')
    r = await build()
    check(r.json.scoutLines === 0, `the one earned while it was off never does, and none joins twice (${r.json.scoutLines})`)

    console.log('== two scouts, one business')
    const same = `twice-${s}`
    const falsePack = await sent(ama, same)
    await rung(falsePack)
    await build()
    check((await take((await lines(ama)).filter(l => l.kind === 'partner').at(-1).id)).status === 200, 'the first scout\'s false pack: its fee goes back')
    const truePack = await sent(kojo, same)
    await q('UPDATE field_prospect p SET lat = f.lat, lng = f.lng FROM field_prospect f WHERE p.id = $1 AND f.id = $2', [truePack, falsePack])
    // One business in the atlas, as somebody there says: without that the first fee wouldn't be in the way at all
    const entry = async id => (await one('SELECT id, merged_into AS into FROM atlas_entry WHERE prospect_id = $1', [id]))
    const [theFalse, theTrue] = [await entry(falsePack), await entry(truePack)]
    r = theFalse.into || theTrue.into ? { status: 200 } : await admin('POST', `/api/admin/atlas/${theTrue.id}/merge`, { into: theFalse.id })
    check(r.status === 200, `the atlas has them as one (${r.status} ${r.text ?? ''})`)
    await rung(truePack)
    check(!!(await one('SELECT fee_earned_at AS at FROM field_verify WHERE id = $1', [await round(truePack)])).at, 'the second, who brought them properly, earns theirs')
    const falseBack = await backLine(ama)
    r = await undo(falseBack.id)
    check(r.status === 409 && /Another fee stands/.test(r.text) && (await backLine(ama)).id === falseBack.id && !(await canUndo(falseBack.id)), `so the first one's stays taken back: one business, one fee, and the page doesn't offer it (${r.status})`)

    console.log('== a scout whose account goes')
    const leaver = Object.assign(await someone('leaver', '82brands', 'scout'), { name: 'leaver' })
    const last = await sent(leaver, 'last')
    await rung(last)
    // The days that earn a base, all this month by the record's own clock: enough of them only by setting the number low
    await put({ fieldDays: 1 })
    const go = () => admin('POST', '/api/admin/users/remove', { userId: leaver.id, confirmEmail: leaver.email })
    r = await go()
    check(r.status === 409 && /month ends/.test(r.text), `one with this month's base earned isn't deleted yet (${r.status})`)
    await put({ fieldDays: 12 })
    r = await go()
    const left = await one(`SELECT l.amount_pesewas AS n FROM scout_pay_line l JOIN affiliate a ON a.id = l.affiliate_id WHERE a.slug = $1`, [`s-${leaver.id}`])
    check(r.status === 200 && left?.n === 8_000, `deleted the day their fee was earned, they are still owed it (${r.status}, ${left?.n})`)

    console.log('== who reads it in What happened')
    const paidOne = (await one(`SELECT p.id, p.code FROM payout p JOIN affiliate a ON a.id = p.affiliate_id WHERE a.scout_id = $1 AND p.status = 'paid' LIMIT 1`, [ama.id]))
    // Codes are used again once a run has tidied up: only this one's
    await q(`DELETE FROM activity_event WHERE subject_id = $1 AND at < $2`, [paidOne.code, started]).catch(() => {})
    r = await staff.who('GET', '/api/org/activity?slug=82brands')
    check(r.status === 200 && !r.text.includes(paidOne.code) && !r.text.includes(paidOne.id), `82Brands' own admin sees no scout's payout (${r.status})`)
    const its = await q(`SELECT level FROM activity_event WHERE subject_id IN ($1, $2) AND at >= $3`, [paidOne.id, paidOne.code, started])
    check(its.length && its.every(e => e.level === 'platform'), `each event of it is for sys-admins (${its.length})`)

    console.log('== a business that asks to be cleared')
    const gone = await sent(ama, 'gone')
    await rung(gone)
    r = await admin('POST', `/api/admin/scouts/prospects/${gone}/clear`, { expectName: `${NAME} gone` })
    check(r.status === 200, `cleared the day its fee was earned (${r.status})`)
    const office = (await admin('GET', API)).json.people.find(x => x.name === `${NAME} ama`)
    check(office.lines.some(l => l.words === 'Verified partner: a business since cleared' && l.amountPesewas === 8_000) && !JSON.stringify(office).includes(`${NAME} gone`), 'its scout is still paid, and its name is gone')
    check(office.takenBack === 4, `the page counts the fees taken back (${office.takenBack})`)

    console.log('== R22, from the same lines')
    await q(`UPDATE field_verify SET stage = 'passed', called_at = sent_at, tested_on = $2, tested_at = now(), ended_at = $3 WHERE prospect_id = ANY($1)`, [[boat, shop], inLast(20), `${inLast(20)}T12:00:00Z`])
    r = await admin('POST', '/api/admin/measures', { from: lastMonth, to: lastMonth })
    const m = part => one(`SELECT value, top, bottom FROM rule_measure WHERE measure = 'cost_per_tested_experience' AND part = $2 AND day = $1`, [lastMonth, part])
    const spent = Number((await one(`SELECT sum(amount_pesewas) AS n FROM scout_pay_line WHERE kind <> 'first_booking' AND on_date BETWEEN $1 AND $2`, [inLast(1), lastMonth])).n)
    const got = await waitFor(() => m(''), x => x?.value != null, { ceilingMs: 90_000 })
    check(Number(got?.top) === spent && Number(got?.bottom) === 2 && Number(got?.value) === Math.round(spent / 2), `each cost ${got?.value} pesewas: ${got?.top} over ${got?.bottom}`)
    check(Number((await m('first_time'))?.value) === 10_000, `both first packs passed (${(await m('first_time'))?.value})`)

    console.log('== the page')
    const errors = []
    for (const [size, ctx] of screens) {
      const tab = await ctx.newPage()
      tab.on('pageerror', x => errors.push(`${size}: ${x.message}`))
      await tab.goto(`${H}/admin/82brands/system/scout-pay`, { waitUntil: 'networkidle' })
      const looksFine = async (what) => {
        await tab.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running'))
        const { violations } = await new AxeBuilder({ page: tab }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
        const wide = await tab.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        check(!violations.length && wide <= 0, `${size}, ${what}: no axe problems, nothing wider than the screen${violations.map(v => ` (${v.id}: ${v.nodes[0]?.target?.join(' ')})`).join('')}${wide > 0 ? ` (${wide}px)` : ''}`)
        if (SHOTS) await tab.screenshot({ path: `${SHOTS}/${size}-${what.replace(/\W+/g, '-')}.png`, fullPage: what === 'the page' })
      }
      await tab.getByRole('heading', { name: `${NAME} ama` }).waitFor()
      await looksFine('the page')
      await tab.getByRole('button', { name: 'See the lines' }).first().click()
      await tab.getByRole('columnheader', { name: 'What earned it' }).waitFor()
      const button = tab.getByRole('button', { name: `Take back: Verified partner: ${NAME} ${size === 'phone' ? 'third' : 'fourth'}` })
      await button.click()
      const sure = tab.getByRole('button', { name: 'Take it back', exact: true })
      check(await sure.isDisabled(), `${size}: a fee isn't taken back without why`)
      await tab.getByRole('radio', { name: 'They say they never agreed' }).click()
      await looksFine('taking a fee back')
      if (size === 'laptop') {
        await sure.click()
        await tab.getByText('Fee taken back', { exact: true }).first().waitFor()
        check(await button.count() === 0, 'laptop: taken back from the page, once')
      }
      else await tab.getByRole('button', { name: 'Not now' }).click()
      // The phone opens one from before; the laptop undoes what it just took
      const undoing = tab.getByRole('button', { name: new RegExp(`^Undo: Fee taken back: ${NAME} `) }).first()
      await undoing.click()
      const undoIt = tab.getByRole('button', { name: 'Undo it', exact: true })
      check(await undoIt.isDisabled(), `${size}: nothing is undone without a reason`)
      await tab.getByLabel('Why').fill('Taken from the wrong one')
      await looksFine('undoing one')
      if (size === 'laptop') {
        await undoIt.click()
        await tab.getByText('Undone: the fee stands', { exact: true }).first().waitFor()
        await button.waitFor({ timeout: 10_000 }).catch(() => {})
        check(await button.count() === 1 && !(await one(`SELECT 1 FROM scout_pay_line b JOIN scout_pay_line f ON f.id = b.takes_back_id JOIN field_prospect p ON p.id = f.prospect_id WHERE p.name = $1`, [`${NAME} fourth`])), 'laptop: undone from the page, the fee can be taken back again')
      }
      await ctx.close()
    }
    check(!errors.length, `no errors on any page (${errors.join('; ') || 'none'})`)
  })

  console.log('== what is written down')
  const events = await q(`SELECT action, facts::text AS facts, organization_id AS org FROM activity_event WHERE action LIKE 'scout_pay.%' AND at >= $1`, [started])
  check(['scout_pay.worked_out', 'scout_pay.taken_back', 'scout_pay.take_back_undone', 'scout_pay.account_set'].every(a => events.some(e => e.action === a)), `each thing done is an event (${[...new Set(events.map(e => e.action))]})`)
  check(!events.some(e => e.facts.includes(NAME) || /RCP_|heard of us|wrong scout/.test(e.facts)), 'with no name, account or note in it')
  if (SERVER_LOG) { const log = readFileSync(SERVER_LOG, 'utf8'); check(!log.includes(NAME) && !log.includes(`RCP_scout${s}`), 'nor in the server\'s log') }
}
catch (e) {
  failures.push(String(e))
  console.error(e)
}
finally {
  await browser?.close().catch(() => {})
  const gone = async (sql, params) => q(sql, params).catch(e => console.error(`left behind: ${e.message}`))
  if (taxWas) await withTwoStep(db, adminEmail, async () => { const t = (await admin('GET', '/api/admin/taxes')).json; await admin('PUT', '/api/admin/taxes', { settings: { ...t.settings, withholding: taxWas }, reason: 'scout-pay-check', basedOn: t.updatedAt }) })
  await gone(`UPDATE scout_pay_line SET payout_id = NULL, takes_back_id = NULL, kind = 'partner', why = NULL, amount_pesewas = 1, verify_id = NULL WHERE kind = 'claw_back' AND affiliate_id IN (SELECT id FROM affiliate WHERE scout_id = ANY($1))`, [users])
  const theirs = (await q('SELECT id FROM affiliate WHERE scout_id = ANY($1) OR slug = ANY($2)', [users, users.map(u => `s-${u}`)])).map(x => x.id)
  await gone('DELETE FROM scout_pay_line WHERE affiliate_id = ANY($1)', [theirs])
  await gone('DELETE FROM payout_item WHERE booking_code = ANY($1)', [codes])
  await gone('DELETE FROM payout WHERE affiliate_id = ANY($1) OR partner_organization_id = ANY($2)', [theirs, partners])
  await gone('DELETE FROM affiliate WHERE id = ANY($1)', [theirs])
  for (const a of areas) { await gone('DELETE FROM field_prospect WHERE area_id = $1', [a]); await gone('DELETE FROM field_area WHERE id = $1', [a]) }
  await gone('DELETE FROM atlas_entry WHERE name LIKE $1', [`${NAME}%`])
  await gone('DELETE FROM payment_event WHERE event_key = ANY($1)', [eventKeys])
  await gone('DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [codes])
  await gone('DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [codes])
  await gone('DELETE FROM booking WHERE code = ANY($1)', [codes])
  await gone('DELETE FROM product WHERE id = ANY($1)', [productIds])
  await gone('DELETE FROM partnership WHERE partner_organization_id = ANY($1)', [partners])
  await gone('DELETE FROM organization WHERE id = ANY($1)', [partners])
  await gone(`DELETE FROM platform_setting WHERE key = 'rules.scout-pay'`)
  await gone(`DELETE FROM setting_change WHERE key = 'rules.scout-pay'`)
  await gone('DELETE FROM "user" WHERE id = ANY($1)', [users])
  await paystack.close?.()
  await db.end()
}
console.log(failures.length ? `\n${failures.length} FAILED` : '\nAll scout pay checks passed')
process.exit(failures.length ? 1 : 0)
