#!/usr/bin/env node
/**
 * In-stay ordering end to end (#66, D309 to D312), against a running server,
 * its database and a stand-in Paystack (scripts/lib).
 *
 * - The card: a flat's page answers its label only; an unknown or switched-off code is 404.
 * - Who can order: the booking's own link, or its code and the last four digits; every mismatch,
 *   and a booking that isn't there today, gets the same 404; a pass from another flat, a changed
 *   card or a made-up one is 401; the tries run out (429).
 * - The menu: only published, instant things marked for it, at the server's prices; one sold only
 *   in the flats is on no public page, plan or API.
 * - An order: a price in the request is refused, a changed one 409, the same key gives the same
 *   order, places are held, one more than there is room for is 409; nothing is on the booking
 *   until Paystack's own record agrees; then its lines, total, in-stay part and places are.
 * - Late, twice and wrong: an order paid after its time and without a place is refunded in full;
 *   a second payment goes back; the trip's own late notice never refunds the trip's money.
 * - The host: signed out 401, another host 403; Today for the phone has no contact or code, and
 *   says how many of a group each flat and stop is for (#915); taps
 *   count once, out of order they never go back, one after a refusal is too late, someone else's
 *   are refused.
 * - Can't do it: a member's no takes it off and leaves the money owed; an owner without two-step
 *   sign-in can't send it; with it, exactly the item's price goes back, once.
 * - A gift card (#724) pays for all of an order or none of it, once; its refund goes back onto it.
 * - A guest moves or cancels their own order (#724) inside the window it was placed with, and
 *   never one on its way or a partner's that costs money; the refund goes once, lost answer included.
 * - On a company's credit (#723) an order is on the bill, inside the host's most and the company's
 *   credit left; nothing is paid or refunded; the invoice has it once, after they leave.
 * - No contact, note or first name in the log or the audit rows.
 *
 * With KEEP_IN_STAY=1 it leaves a staying booking and writes the flat's page to .in-stay-page and
 * its code and digits to .in-stay-stay (CI is thrown away after).
 * Usage: node scripts/in-stay-check.mjs http://localhost:3000
 * Needs what trip-companion-check.mjs needs. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, fakePaystack, handled, notify, person, refundNotice, runJob, sleep, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { sameDayFor } from './lib/new-day.mjs'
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
const one = async (q, v = []) => (await db.query(q, v)).rows[0]
const suffix = randomUUID().slice(0, 6)
const GUEST = `Abena Instay${suffix}`
const PHONE = '024 000 0066'
/** Where the guest's phone, surname or note is in this text, with what is around it; null when nowhere. Not inside a random id: one in 5,000 has the phone's last four digits (#981) */
const tells = (text, words = /Instay|0066/) => {
  const plain = text.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '<id>')
  const at = plain.search(words)
  return at < 0 ? null : plain.slice(Math.max(0, at - 40), at + 20)
}
const NOTE = `No fish ${suffix}`
// The stay, its orders and the host's Today are all for the day the check starts on (#1051)
await sameDayFor(3)
const today = new Date().toISOString().slice(0, 10)
const plus = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const cardCode = () => Array.from({ length: 12 }, () => ALPHABET[Math.floor(Math.random() * 32)]).join('')
const keep = process.env.KEEP_IN_STAY === '1'
const made = { products: [], users: [], codes: [], orgs: [], events: [], cards: [], companies: [] }
const adminEmail = adminEmails.split(',')[0].trim()
let adminTwoStep = false
let ruleWas
let ip = 0
const from = () => `10.66.${Math.floor(++ip / 250)}.${ip % 250 + 1}`
const admin = person(H)
const anon = person(H)

/** The minute's jobs, run now to their end, so the check doesn't wait for the clock (CI minutes, D68) */
async function minuteJob(name = 'bookings.partner-timeouts') {
  const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
  boss.on('error', () => {})
  await boss.start()
  try { await runJob(db, boss, name) }
  finally { await boss.stop({ graceful: false }) }
}

/** A public call with a phone's pass */
async function guest(method, path, { pass, body, addr } = {}) {
  const res = await fetch(`${H}${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(pass ? { 'x-stay-pass': pass } : {}), 'x-real-ip': addr ?? from() }, body: body ? JSON.stringify(body) : undefined })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* a page */ }
  return { status: res.status, json, text }
}
async function paid(reference, amount, at) {
  const id = paystack.state.nextId++
  paystack.state.charges.set(reference, { amount, status: 'success', id, ...(at ? { paidAt: at } : {}) })
  await notify(H, sk, 'charge.success', { id, reference, amount, currency: 'GHS', status: 'success' })
  made.events.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
}

try {
  const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`))?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  // Two flats and a menu of this run's own, so the seeds and other checks are untouched
  const product = async (slug, o) => {
    const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, notice_hours, min_guests, max_guests, in_stay, status, rate_in_writing, terms_on_file, tested_on, partnership_id)
      VALUES (gen_random_uuid(), $1, $11, $2, $3, $4, $5, $6, $6, $7, $8, 1, $9, $10, 'published', true, true, current_date, $12) RETURNING id`, [host, slug, o.kind, o.name, o.basis, o.price, o.mode ?? 'instant', o.notice ?? 0, o.max ?? null, o.inStay ?? 'no', o.partner?.org ?? host, o.partner?.id ?? null])
    made.products.push(id)
    if (o.times) await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, $4, current_date)`, [host, id, o.times, o.places])
    return id
  }
  const S = { flat: `check-flat-a-${suffix}`, other: `check-flat-b-${suffix}`, breakfast: `check-breakfast-${suffix}`, cake: `check-cake-${suffix}`, asked: `check-asked-${suffix}` }
  const flatA = await product(S.flat, { kind: 'stay_night', name: 'Check flat A', basis: 'night', price: 10000, max: 2, times: ['14:00'], places: 1 })
  const flatB = await product(S.other, { kind: 'stay_night', name: 'Check flat B', basis: 'night', price: 10000, max: 2, times: ['14:00'], places: 1 })
  const breakfast = await product(S.breakfast, { kind: 'meal', name: 'Check breakfast', basis: 'per_person', price: 15000, inStay: 'only', times: ['08:30'], places: 3 })
  const cake = await product(S.cake, { kind: 'add_on', name: 'Check cake', basis: 'group', price: 20000, inStay: 'also' })
  await product(S.asked, { kind: 'meal', name: 'Check asked', basis: 'per_person', price: 9000, mode: 'on_request', inStay: 'also' })
  // A partner's trip, for what its partner is told
  const partner = await one(`SELECT p.id, p.partner_organization_id AS org FROM partnership p JOIN organization o ON o.id = p.partner_organization_id WHERE p.host_organization_id = $1 AND o.slug = 'dodi-world'`, [host])
  S.boat = `check-boat-${suffix}`
  if (!keep) await product(S.boat, { kind: 'experience', name: 'Check boat', basis: 'group', price: 40000, inStay: 'also', partner })
  // For the browser check: no notice, so it works at any hour the check runs
  if (keep) {
    await product(`check-eggs-${suffix}`, { kind: 'meal', name: 'Check eggs', basis: 'per_person', price: 15000, inStay: 'only', times: ['08:30', '09:30'], places: 8 })
    await product(`check-dinner-${suffix}`, { kind: 'meal', name: 'Check dinner', basis: 'per_person', price: 25000, inStay: 'only', times: ['23:45'], places: 8 })
    await product(`check-ride-${suffix}`, { kind: 'transfer', name: 'Check ride', basis: 'car', price: 12000, max: 4, inStay: 'also', times: ['23:45'], places: 3 })
    // One ride in three vehicles (#1012, D419)
    for (const [slug, name, vehicle, max, price, places] of [['cars', 'Check car', 'car', 4, 12000, 3], ['big', 'Check big car', 'big_car', 6, 16000, 1], ['mini', 'Check minibus', 'minibus', 14, 28000, 1]]) {
      const id = await product(`check-${slug}-${suffix}`, { kind: 'transfer', name, basis: 'car', price, max, inStay: 'also', times: ['23:45'], places })
      await db.query('UPDATE product SET vehicle = $2, ride = $3 WHERE id = $1', [id, vehicle, 'Check trip'])
    }
    // …and one whose vehicles don't run at the same times: the van isn't here today, and the coach has no timetable
    for (const [slug, name, vehicle, max, price, places] of [['hopcar', 'Check hop car', 'car', 4, 11000, 1], ['hopvan', 'Check hop van', 'big_car', 6, 15000, 1], ['hopbus', 'Check hop coach', 'bus', 30, 90000, 0]]) {
      const id = await product(`check-${slug}-${suffix}`, { kind: 'transfer', name, basis: 'car', price, max, inStay: 'also', ...(places ? { times: ['23:45'], places } : {}) })
      await db.query('UPDATE product SET vehicle = $2, ride = $3 WHERE id = $1', [id, vehicle, 'Check hop'])
      if (slug === 'hopvan') await db.query(`INSERT INTO schedule_exception (id, organization_id, product_id, on_date, closed) VALUES (gen_random_uuid(), $1, $2, $3, true)`, [host, id, today])
    }
  }
  const unit = async (p, label) => { const code = cardCode(); await db.query(`INSERT INTO stay_unit (id, organization_id, product_id, label, code) VALUES (gen_random_uuid(), $1, $2, $3, $4)`, [host, p, label, code]); return code }
  const A = await unit(flatA, `A${suffix}`)
  const B = await unit(flatB, `B${suffix}`)

  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  adminTwoStep = (await one(`SELECT two_factor_enabled AS t FROM "user" WHERE email = $1`, [adminEmail])).t ?? false
  ruleWas = (await one(`SELECT value FROM platform_setting WHERE key = 'rules.in-stay'`))?.value ?? null
  /** Changes System's in-stay rules, as a sys-admin with two-step sign-in */
  const rule = async (patch) => {
    await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
    const now = (await admin('GET', '/api/admin/rules/in-stay', undefined, from())).json
    const x = await admin('PUT', '/api/admin/rules/in-stay', { settings: { ...now.settings, ...patch }, reason: 'In-stay check', basedOn: now.updatedAt }, from())
    if (x.status !== 200) throw new Error(`in-stay rules not saved: ${x.status} ${x.text.slice(0, 200)}`)
  }
  const staff = {}
  for (const [role, org] of [['member', host], ['owner', host], ['outsider', null], ...(keep ? [['second', host]] : [])]) {
    const email = `instay-${role}-${suffix}@example.com`
    const password = `Is-${suffix}-Passw0rd!`
    r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Ama ${role}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const id = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).id
    made.users.push(id)
    let into = org
    if (!into) {
      into = randomUUID()
      made.orgs.push(into)
      await db.query(`INSERT INTO organization (id, name, slug, is_host, joined_as) VALUES ($1, $2, $3, true, 'host')`, [into, `Other host ${suffix}`, `other-host-${suffix}`])
    }
    await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), into, id, org ? (role === 'second' ? 'member' : role) : 'owner'])
    staff[role] = Object.assign(person(H), { id })
    r = await staff[role]('POST', '/api/auth/sign-in/email', { email, password }, from())
    if (r.status !== 200) throw new Error(`sign-in as ${role} returned ${r.status}`)
  }
  const book = async (stops, date, name = GUEST, guests = 2) => {
    let x = await admin('POST', '/api/bookings', { theme: 'romantic-weekend', date, nights: 2, guests, stops: [stops].flat(), idempotencyKey: randomUUID(), contact: { name, phone: PHONE }, acceptTerms: true }, from())
    if (x.status !== 201) throw new Error(`booking returned ${x.status}: ${x.text.slice(0, 200)}`)
    const b = x.json
    made.codes.push(b.code)
    x = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, from())
    if (x.status !== 200) throw new Error(`checkout returned ${x.status}: ${x.text.slice(0, 200)}`)
    b.reference = x.json.reference
    b.amount = x.json.amountPesewas
    await paid(b.reference, b.amount)
    return b
  }
  const stay = await book(S.flat, today)
  const later = await book(S.other, plus(30))
  const bk = async c => one(`SELECT status, total_pesewas, in_stay_pesewas FROM booking WHERE code = $1`, [c])
  const start = await bk(stay.code)
  check(start.status === 'paid' && start.in_stay_pesewas === 0, `a stay from today, paid in full (got ${JSON.stringify(start)})`)

  console.log('== the card, and who can order')
  r = await guest('GET', `/api/in-stay/${A}`); check(r.status === 200 && Object.keys(r.json).sort().join() === 'host,unit', `the card says its flat and host only (got ${r.status} ${r.text.slice(0, 80)})`)
  r = await guest('GET', `/api/in-stay/${cardCode()}`); check(r.status === 404, `a code nobody has → 404 (got ${r.status})`)
  r = await guest('GET', `/in/${A}`); check(r.status === 200 && r.text.includes('Which') === false && /What would you like\?/.test(r.text) && !r.text.includes('Abena'), `the page renders with no guest's name (got ${r.status})`)
  const open = (code, body, addr) => guest('POST', `/api/in-stay/${code}/open`, { body, addr })
  r = await guest('GET', `/api/in-stay/${A}/menu`); check(r.status === 401, `the menu without a pass → 401 (got ${r.status})`)
  const wrong = []
  for (const body of [{ booking: stay.code, last4: '0067' }, { booking: 'SNCH-AAAAAA', last4: '0066' }, { booking: later.code, last4: '0066' }, { booking: stay.code, token: later.token }]) wrong.push(await open(A, body))
  check(wrong.every(x => x.status === 404 && x.json.statusMessage === wrong[0].json.statusMessage), `wrong digits, code, day or link: the same 404 (got ${wrong.map(x => x.status).join()})`)
  r = await open(B, { booking: stay.code, last4: '0066' }); check(r.status === 404, `another flat's card → 404 (got ${r.status})`)
  r = await open(A, { booking: stay.code, last4: '0066', note: 'x' }); check(r.status === 400, `anything else in the body → 400 (got ${r.status})`)
  r = await open(A, { booking: stay.code.toLowerCase(), last4: '0066' })
  check(r.status === 200 && r.json.pass?.startsWith(stay.code), `the code, in small letters, and the digits → a pass (got ${r.status} ${r.text.slice(0, 80)})`)
  const pass = r.json.pass
  r = await open(A, { booking: stay.code, token: stay.token }); check(r.status === 200, `the booking's own link → a pass (got ${r.status})`)
  r = await guest('GET', `/api/in-stay/${B}/menu`, { pass }); check(r.status === 401, `the pass on another flat → 401 (got ${r.status})`)
  r = await guest('GET', `/api/in-stay/${A}/menu`, { pass: pass.slice(0, -4) + 'aaaa' }); check(r.status === 401, `a changed pass → 401 (got ${r.status})`)
  r = await guest('GET', `/api/bookings/${stay.code}?token=${encodeURIComponent(pass)}`); check(r.status === 404, `a pass doesn't open the booking (got ${r.status})`)
  let last = 0
  for (let i = 0; i < 12; i++) last = (await open(A, { booking: 'SNCH-BBBBBB', last4: String(1000 + i) })).status
  check(last === 429, `after 10 tries at one booking → 429, whatever the address (got ${last})`)

  console.log('== the menu')
  const menu = async (p = pass) => (await guest('GET', `/api/in-stay/${A}/menu`, { pass: p })).json
  let m = await menu()
  const mine = m.items.filter(i => i.product.endsWith(suffix) && !/eggs|dinner|boat|ride|cars|big|mini|hop/.test(i.product))
  const bf = m.items.find(i => i.product === S.breakfast)
  check(mine.map(i => i.product).sort().join() === [S.breakfast, S.cake].sort().join(), `the instant things marked for it, not one that asks first (got ${mine.map(i => i.product).join()})`)
  check(m.firstName === 'Abena' && !tells(JSON.stringify(m)) && !/net/i.test(JSON.stringify(m)), `first name only; no phone, surname or partner rate (${tells(JSON.stringify(m)) ?? 'none'})`)
  check(bf.unitPricePesewas === 15000 && bf.times.some(t => t.date === plus(1) && t.time === '08:30' && t.left === 3), `breakfast at GH₵150 a person, tomorrow 08:30, 3 places (got ${JSON.stringify(bf.times)})`)
  check(!bf.times.some(t => t.date > plus(2)), 'nothing after they leave')
  r = await guest('GET', `/api/experiences/${S.breakfast}`); check(r.status === 404, `sold only in the flats: no public page (got ${r.status})`)
  r = await guest('GET', `/api/v1/availability?product=${S.breakfast}&date=${plus(3)}`); check(r.status === 404, `nor in the public API (got ${r.status})`)
  r = await guest('POST', '/api/plan/quote', { body: { theme: 'romantic-weekend', date: plus(3), guests: 2, stops: [S.breakfast] } }); check(r.status === 400, `nor in a plan (got ${r.status})`)
  r = await guest('GET', `/api/experiences/${S.cake}`); check(r.status === 200, `on both: its page stays (got ${r.status})`)

  console.log('== an order')
  const order = (items, o = {}) => guest('POST', `/api/in-stay/${A}/orders`, { pass: o.pass ?? pass, body: { items, idempotencyKey: o.key ?? randomUUID(), expectedTotalPesewas: o.total, ...(o.note ? { note: o.note } : {}), ...(o.extra ?? {}) } })
  const B2 = { product: S.breakfast, date: plus(1), time: '08:30', people: 2 }
  const C1 = { product: S.cake, date: today, time: '', people: 2 }
  r = await order([{ ...B2, amountPesewas: 1 }], { total: 30000 }); check(r.status === 400, `an amount in the request → 400 (got ${r.status})`)
  r = await order([B2], { total: 100 }); check(r.status === 409 && r.json.data?.totalPesewas === 30000, `a price that isn't the server's → 409 with the real one (got ${r.status} ${JSON.stringify(r.json?.data)})`)
  r = await order([{ ...B2, date: plus(5) }], { total: 30000 }); check(r.status === 409, `after they leave → 409 (got ${r.status})`)
  r = await order([{ product: S.asked, date: plus(1), time: '', people: 1 }], { total: 9000 }); check(r.status === 409, `something not on the menu → 409 (got ${r.status})`)
  const key = randomUUID()
  r = await order([B2, C1], { total: 50000, key, note: NOTE })
  check(r.status === 200 && r.json.amountPesewas === 50000 && r.json.authorizationUrl, `breakfast for 2 and a cake: GH₵500 to pay (got ${r.status} ${r.text.slice(0, 120)})`)
  const first = r.json
  r = await order([B2, C1], { total: 50000, key, note: NOTE }); check(r.json?.order === first.order && r.json.reference === first.reference && r.json.reused, `the same key: the same order and checkout (got ${r.status})`)
  r = await order([B2], { total: 30000, key }); check(r.status === 409, `the same key, other things → 409 (got ${r.status})`)
  const slot = async (p, d, t) => one(`SELECT held, booked FROM slot WHERE product_id = $1 AND on_date = $2 AND start_time = $3`, [p, d, t])
  let s = await slot(breakfast, plus(1), '08:30'); check(s.held === 2 && s.booked === 0, `2 places held (got ${JSON.stringify(s)})`)
  check((await bk(stay.code)).total_pesewas === start.total_pesewas, 'nothing on the booking before it is paid')
  m = await menu(); check(m.orders[0].status === 'awaiting_payment' && m.orders[0].paying, 'the guest sees it waiting to be paid')
  await paid(first.reference, 50000)
  let b = await bk(stay.code)
  check(b.status === 'paid' && b.total_pesewas === start.total_pesewas + 50000 && b.in_stay_pesewas === 50000, `paid: the booking's total and in-stay part grow by it (got ${JSON.stringify(b)})`)
  s = await slot(breakfast, plus(1), '08:30'); check(s.held === 0 && s.booked === 2, `its places are booked (got ${JSON.stringify(s)})`)
  const lines = (await db.query(`SELECT product_slug, status, amount_pesewas, on_date::text AS d, day FROM booking_line WHERE stay_order_id = $1 ORDER BY sort_order`, [first.order])).rows
  check(lines.length === 2 && lines.every(l => l.status === 'accepted') && lines.find(l => l.product_slug === S.breakfast).day === 1, `two lines on the booking (got ${JSON.stringify(lines)})`)
  const taxes = (await one(`SELECT tax_breakdown FROM booking WHERE code = $1`, [stay.code])).tax_breakdown
  check(!!taxes, 'its taxes are worked out again')
  m = await menu(); check(m.orders[0].items.every(i => i.status === 'new' && /letting your host know/.test(i.title)), `the guest reads that I'm letting the host know (got ${m.orders[0].items.map(i => i.title).join(' | ')})`)
  r = await guest('GET', `/api/bookings/${stay.code}?token=${encodeURIComponent(stay.token)}`)
  check(r.json.inStay.menus[0]?.path === `/in/${A}` && r.json.inStay.orders.length === 1 && r.json.lines.filter(l => l.inStay).length === 2, 'the booking\'s page has the orders and the way to the menu')
  r = await guest('GET', `/api/bookings/${stay.code}/trip?token=${encodeURIComponent(stay.token)}`)
  const card = await guest('GET', `/api/trips/${r.json.path.slice(3)}`)
  check(card.status === 200 && !card.text.includes(S.cake), 'the trip card others can see leaves the orders out')

  console.log('== full, late, twice, and the trip\'s own money')
  r = await order([B2], { total: 30000 }); check(r.status === 409, `2 more breakfasts with 1 place left → 409 (got ${r.status} ${r.json?.statusMessage})`)
  r = await order([{ ...B2, people: 1 }], { total: 15000 })
  const lateOne = r.json
  await db.query(`UPDATE stay_order SET hold_until = now() - interval '5 minutes' WHERE id = $1`, [lateOne.order])
  await db.query(`UPDATE hold SET expires_at = now() - interval '5 minutes' WHERE stay_order_item_id IN (SELECT id FROM stay_order_item WHERE order_id = $1)`, [lateOne.order])
  r = await guest('POST', `/api/in-stay/${A}/orders/${lateOne.order}/pay`, { pass, body: {} }); check(r.status === 409, `paying after its time → 409 (got ${r.status})`)
  const refundsOf = async ref => (await db.query(`SELECT r.amount_pesewas, r.reason, r.status FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1`, [ref])).rows
  await paid(lateOne.reference, 15000)
  let back = await refundsOf(lateOne.reference)
  check(back.length === 1 && back[0].amount_pesewas === 15000 && back[0].reason === 'late_payment', `paid after its time: refunded in full (got ${JSON.stringify(back)})`)
  check((await bk(stay.code)).total_pesewas === start.total_pesewas + 50000, 'and the booking is as it was')
  m = await menu(); check(m.orders.find(o => o.id === lateOne.order)?.moneyBack === true, 'and the page can say all of it is on its way back')
  // Ordered again before paying, then the first payment lands: it buys nothing twice
  const replaced = (await order([C1], { total: 20000 })).json
  const newer = (await order([{ ...C1, date: plus(1) }], { total: 20000 })).json
  await paid(replaced.reference, 20000)
  back = await refundsOf(replaced.reference); check(back.length === 1 && back[0].amount_pesewas === 20000 && (await bk(stay.code)).total_pesewas === start.total_pesewas + 50000, `an order replaced by a newer one goes back when its payment lands (got ${JSON.stringify(back)})`)
  await db.query(`UPDATE stay_order SET hold_until = now() - interval '1 minute' WHERE id = $1`, [newer.order])
  // Paid at Paystack in time, the notice after the sweep let it go: kept, because its place is still free
  r = await order([{ ...B2, people: 1 }], { total: 15000 })
  const slow = r.json
  await db.query(`UPDATE stay_order SET status = 'ended', ended_reason = 'unpaid', hold_until = now() - interval '1 minute' WHERE id = $1`, [slow.order])
  await db.query(`UPDATE slot SET held = 0 WHERE product_id = $1`, [breakfast])
  await db.query(`UPDATE hold SET status = 'released', expires_at = now() - interval '1 minute' WHERE stay_order_item_id IN (SELECT id FROM stay_order_item WHERE order_id = $1)`, [slow.order])
  await paid(slow.reference, 15000, new Date(Date.now() - 120_000).toISOString())
  check((await one(`SELECT status FROM stay_order WHERE id = $1`, [slow.order])).status === 'paid', 'paid in time but the notice came late: kept')
  s = await slot(breakfast, plus(1), '08:30'); check(s.booked === 3 && s.held === 0, `all 3 places booked, none held (got ${JSON.stringify(s)})`)
  // A second checkout for a paid order
  const payer = (await one(`SELECT p.payer_id, p.organization_id, p.booking_id FROM payment p WHERE p.reference = $1`, [first.reference]))
  const twice = `${stay.code}-90`
  await db.query(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, stay_order_id) VALUES (gen_random_uuid(), $1, $2, $3, 'balance', 90, $4, 50000, $5)`, [payer.organization_id, payer.booking_id, payer.payer_id, twice, first.order])
  await paid(twice, 50000)
  back = await refundsOf(twice); check(back.length === 1 && back[0].amount_pesewas === 50000, `a second payment for one order goes back (got ${JSON.stringify(back)})`)

  console.log('== an order is not a stop of the trip, nor the company\'s')
  r = await guest('POST', `/api/bookings/${stay.code}/weather`, { body: { token: stay.token, product: S.cake, day: 0, keep: true } })
  check(r.status === 404, `the weather never moves or keeps an order (got ${r.status} ${r.json?.statusMessage})`)
  const company = randomUUID()
  await db.query(`INSERT INTO corporate_account (id, organization_id, name) VALUES ($1, $2, $3)`, [company, host, `In-stay company ${suffix}`])
  await db.query(`UPDATE booking SET corporate_account_id = $1 WHERE code = $2`, [company, stay.code])
  r = await admin('POST', `/api/host/senchi/bookings/${stay.code}/invoices`, {}, from())
  const inv = await one(`SELECT i.total_pesewas, i.content::text AS words FROM invoice i JOIN booking b ON b.id = i.booking_id WHERE b.code = $1`, [stay.code])
  check(r.status === 200 && inv?.total_pesewas === start.total_pesewas && !inv.words.includes('Check cake'), `a company's invoice has the stay, not the guest's cake (got ${r.status} ${inv?.total_pesewas})`)
  await db.query(`DELETE FROM invoice WHERE account_id = $1`, [company]); await db.query(`UPDATE booking SET corporate_account_id = NULL WHERE code = $1`, [stay.code]); await db.query(`DELETE FROM corporate_account WHERE id = $1`, [company])

  console.log('== a checkout is for one thing')
  // A balance still to pay that comes to the same as a weather change's own open checkout (or an order's) must not reuse it
  const lb = await one(`SELECT b.id, b.organization_id, l.id AS line, p.id AS payer FROM booking b JOIN booking_line l ON l.booking_id = b.id JOIN booking_payer p ON p.booking_id = b.id WHERE b.code = $1 LIMIT 1`, [later.code])
  await db.query(`UPDATE booking SET total_pesewas = total_pesewas + 5000, status = 'confirmed' WHERE id = $1`, [lb.id])
  const owe = (await one(`SELECT (b.total_pesewas - (SELECT sum(amount_pesewas) FROM payment WHERE booking_id = b.id AND status = 'success'))::int AS n FROM booking b WHERE b.id = $1`, [lb.id])).n
  const change = randomUUID()
  await db.query(`INSERT INTO weather_change (id, organization_id, booking_id, line_id, kind, from_date, from_time, to_date, to_time, to_day, quantity, added_pesewas, difference_pesewas, total_before_pesewas, total_after_pesewas, priced, suppliers) VALUES ($1, $2, $3, $4, 'next_day', current_date, '10:00', current_date + 1, '10:00', 1, 2, 0, 0, 1000, 1000, '{}', '[]')`, [change, lb.organization_id, lb.id, lb.line])
  await db.query(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, weather_change_id, authorization_url) VALUES (gen_random_uuid(), $1, $2, $3, 'balance', 80, $4, $6, $5, 'https://checkout.paystack.test/change')`, [lb.organization_id, lb.id, lb.payer, `${later.code}-80`, change, owe])
  r = await guest('POST', `/api/bookings/${later.code}/pay`, { body: { token: later.token } })
  check(r.status === 200 && r.json.amountPesewas === owe && r.json.reference !== `${later.code}-80`, `the balance gets its own checkout, not the weather change's (got ${r.status} ${r.json?.reference} ${r.json?.amountPesewas})`)

  console.log('== the host app')
  const HD = '/api/host/senchi/in-stay'
  for (const [m2, p, body] of [['GET', '/day'], ['POST', '/taps', { taps: [] }], ['GET', '/setup'], ['POST', '/push', {}], ['PUT', `/menu/${cake}`, { inStay: 'no' }], ['POST', `/units/${flatA}/code`, {}]]) {
    r = await anon(m2, `${HD}${p}`, body, from()); check(r.status === 401, `signed out ${m2} ${p.replace(/[0-9a-f-]{36}/, ':id')} → 401 (got ${r.status})`)
  }
  r = await staff.outsider('GET', `${HD}/day`); check(r.status === 403, `another host's owner → 403 (got ${r.status})`)
  r = await staff.member('GET', `${HD}/setup`); check(r.status === 403, `a member doesn't get the codes → 403 (got ${r.status})`)
  const day = async who => (await who('GET', `${HD}/day`)).json
  let d = await day(staff.member)
  const item = p => d.items.find(i => i.label.startsWith(p) && i.unit === `A${suffix}`)
  check(item('Check breakfast for 2')?.status === 'new' && item('Check cake').note === NOTE && d.canRefund === false, `a member's Today has the orders and the note (got ${JSON.stringify(d.items.map(i => i.label))})`)
  check(!JSON.stringify(d).includes(stay.code) && !tells(JSON.stringify(d)), `no booking code, phone or surname goes to the phone (${tells(JSON.stringify(d)) ?? 'none'})`)
  const st = d.stays.find(x => x.unit === `A${suffix}`)
  check(st?.from === today && st.until === plus(2) && st.arriveTime === '14:00' && st.arrivedAt === null, `the stay arrives today at 14:00 (got ${JSON.stringify(st)})`)
  // Five people in two flats, two of them in a car: each says its own few (#915). Not beside a kept stay, whose browser check reads the same Today
  if (!keep) {
    const F = { big: `check-five-big-${suffix}`, small: `check-five-small-${suffix}`, car: `check-five-car-${suffix}`, walk: `check-five-walk-${suffix}`, pickup: `check-five-pickup-${suffix}` }
    await unit(await product(F.big, { kind: 'stay_night', name: 'Five big flat', basis: 'night', price: 10000, max: 4, times: ['14:00'], places: 1 }), `Big ${suffix}`)
    const small = await unit(await product(F.small, { kind: 'stay_night', name: 'Five small flat', basis: 'night', price: 10000, max: 2, times: ['14:00'], places: 1 }), `Small ${suffix}`)
    await product(F.car, { kind: 'transfer', name: 'Five car', basis: 'car', price: 10000, max: 4 })
    await product(F.walk, { kind: 'experience', name: 'Five walk', basis: 'group', price: 10000, max: 10 })
    const pickup = await product(F.pickup, { kind: 'transfer', name: 'Five pick-up', basis: 'car', price: 10000, max: 4 })
    await db.query(`UPDATE product SET airport_pickup = true WHERE id = $1`, [pickup])
    await book([{ product: F.big, guests: 3 }, { product: F.small, guests: 2 }, { product: F.car, day: 1, guests: 2 }, { product: F.walk, day: 1 }, { product: F.pickup, arrivals: [{ flight: 'KQ508', at: '12:30', day: 1, people: 4, childSeats: 0, bags: 2 }] }], today, 'Five Together', 5)
    const seenBy = await day(staff.member)
    const theirs = [...seenBy.stays, ...seenBy.stops].filter(x => x.who === 'Five').map(x => `${x.label ?? x.unit}: ${x.guests}`.replace(` ${suffix}`, '')).sort().join(', ')
    check(theirs === 'Big: 3, Five car: 2, Five pick-up: 4, Five walk: 5, Small: 2', `each flat and stop says how many of the five it is for (${theirs})`)

    // Ordering from the flat for two: the guest says how many, never the booking's five (#1012, D419)
    const five = made.codes.at(-1)
    // The host says yes to the car, the walk and the pick-up, so the stay is going ahead, paid in full
    await db.query(`UPDATE booking_line SET status = 'accepted' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [five])
    await db.query(`UPDATE booking SET status = 'paid' WHERE code = $1`, [five])
    const ride = await product(`check-ride-${suffix}`, { kind: 'transfer', name: 'Check ride', basis: 'car', price: 12000, max: 4, inStay: 'also', times: ['10:00'], places: 3 })
    r = await open(small, { booking: five, last4: '0066' })
    if (r.status !== 200) throw new Error(`the small flat's card returned ${r.status}: ${r.text.slice(0, 200)}`)
    const theirPass = r.json.pass
    const fm = (await guest('GET', `/api/in-stay/${small}/menu`, { pass: theirPass })).json
    const asked = Object.fromEntries(['check-ride', 'check-breakfast', 'check-cake'].map(x => [x, fm.items.find(i => i.product.startsWith(x) && i.product.endsWith(suffix))]))
    const rideMenu = asked['check-ride']
    check(rideMenu?.asks && rideMenu.seats === 4 && rideMenu.unitPricePesewas === 12000 && rideMenu.unitWords === 'a car, for up to 4' && rideMenu.minPeople === 1 && rideMenu.maxPeople === 10, `a car asks how many people, at one car's price (got ${JSON.stringify({ ...rideMenu, times: undefined })})`)
    check(asked['check-breakfast']?.asks && asked['check-breakfast'].minPeople === 1 && asked['check-cake']?.asks === false, `so does breakfast; a cake, one price whoever comes, doesn't (${asked['check-breakfast']?.asks}, ${asked['check-cake']?.asks})`)
    const orderRide = (people, total) => guest('POST', `/api/in-stay/${small}/orders`, { pass: theirPass, body: { items: [{ product: `check-ride-${suffix}`, date: plus(1), time: '10:00', people }], idempotencyKey: randomUUID(), expectedTotalPesewas: total } })
    r = await orderRide(11, 36000); check(r.status === 400, `past the host's most for one thing → 400 (got ${r.status})`)
    r = await orderRide(5, 12000); check(r.status === 409 && r.json.data?.totalPesewas === 24000, `five in one car's price → 409 with two cars' (got ${r.status} ${r.json?.data?.totalPesewas})`)
    const kept = async () => one(`SELECT i.people, i.units, i.unit_label, i.amount_pesewas AS amount, (SELECT held FROM slot WHERE product_id = $1 AND on_date = $2 AND start_time = '10:00') AS held FROM stay_order_item i JOIN booking b ON b.id = i.booking_id WHERE b.code = $3 ORDER BY i.created_at DESC LIMIT 1`, [ride, plus(1), five])
    r = await orderRide(2, 12000)
    let k = await kept()
    check(r.status === 200 && r.json.amountPesewas === 12000 && k.people === 2 && k.units === 1 && k.held === 1, `for the two of them: one car, though five are on the booking (got ${r.status} ${JSON.stringify(k)})`)
    r = await orderRide(5, 24000)
    k = await kept()
    check(r.status === 200 && k.people === 5 && k.units === 2 && k.held === 2 && k.unit_label === '2 cars for 5 people', `for five: two cars, priced and held (got ${r.status} ${JSON.stringify(k)})`)
    await paid(r.json.reference, 24000)
    r = await orderRide(5, 24000); check(r.status === 409, `five more, with one car left → 409 (got ${r.status} ${r.json?.statusMessage})`)
    // The same ride in other vehicles: the host says so on the product, and the menu tells them apart (#1012, D419)
    const HP = id => `/api/host/senchi/products/${id}`
    const mini = await product(`check-mini-${suffix}`, { kind: 'transfer', name: 'Check minibus', basis: 'car', price: 28000, max: 14, inStay: 'also', times: ['10:00'], places: 2 })
    r = await admin('PATCH', HP(ride), { ride: ' Check  trip ' }, from()); check(r.status === 200, `the host names the ride (got ${r.status} ${r.json?.statusMessage ?? ''})`)
    r = await admin('PATCH', HP(mini), { vehicle: 'minibus', ride: 'Check trip' }, from()); check(r.status === 200, `and the vehicle (got ${r.status} ${r.json?.statusMessage ?? ''})`)
    r = await admin('PATCH', HP(mini), { vehicle: 'rocket' }, from()); check(r.status === 400, `not one there isn't → 400 (got ${r.status})`)
    r = await admin('PATCH', HP(mini), { maxGuests: null }, from()); check(r.status === 400 && /how many people the vehicle takes/.test(r.json?.statusMessage), `nor one that doesn't say how many it takes → 400 (got ${r.status} ${r.json?.statusMessage})`)
    r = await admin('PATCH', HP(cake), { vehicle: 'bus', ride: 'Check trip' }, from())
    const cakeNow = await one('SELECT vehicle, ride FROM product WHERE id = $1', [cake]); check(r.status === 200 && cakeNow.vehicle === null && cakeNow.ride === null, `a cake is no vehicle (got ${r.status} ${JSON.stringify(cakeNow)})`)
    const trip = (await guest('GET', `/api/in-stay/${small}/menu`, { pass: theirPass })).json.items.filter(i => i.ride)
    const inTrip = trip.filter(i => i.product.endsWith(suffix)).map(i => `${i.ride}: ${i.unit.one}, takes ${i.seats}, up to ${i.maxPeople}`).sort().join(' | ')
    check(inTrip === 'Check trip: car, takes 4, up to 14 | Check trip: minibus, takes 14, up to 14', `one ride, two vehicles, each for as many as the biggest takes, past the host's ten (got ${inTrip})`)
    const orderMini = (people, total) => guest('POST', `/api/in-stay/${small}/orders`, { pass: theirPass, body: { items: [{ product: `check-mini-${suffix}`, date: plus(1), time: '10:00', people }], idempotencyKey: randomUUID(), expectedTotalPesewas: total } })
    r = await orderMini(15, 56000); check(r.status === 400, `fifteen in minibuses for fourteen, past the most → 400 (got ${r.status})`)
    r = await orderMini(12, 28000); check(r.status === 200, `twelve in one minibus, at its price (got ${r.status} ${r.json?.statusMessage ?? ''})`)
    const inMini = await one(`SELECT units, unit_label FROM stay_order_item WHERE product_id = $1 ORDER BY created_at DESC LIMIT 1`, [mini])
    check(inMini?.units === 1 && inMini.unit_label === '1 minibus for 12 people', `and it says a minibus, not a car (got ${JSON.stringify(inMini)})`)
    const hostSees = (await day(staff.member)).items.find(i => i.label.startsWith('Check ride'))?.label
    check(hostSees === 'Check ride for 5 people (2 cars)', `the host reads who it's for (got ${hostSees})`)
    const onBill = await one(`SELECT l.units, l.unit_label FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.product_slug = $2`, [five, `check-ride-${suffix}`])
    check(onBill?.units === 2 && onBill.unit_label === '2 cars for 5 people', `and so does the booking's line (got ${JSON.stringify(onBill)})`)
  }
  const tap = (who, taps, user = who.id) => who('POST', `${HD}/taps`, { user, taps })
  const cakeId = item('Check cake').id
  const bfId = item('Check breakfast for 2').id
  const at = min => new Date(Date.now() - min * 60_000).toISOString()
  const t1 = { id: randomUUID(), kind: 'on_way', item: cakeId, at: at(0) }
  r = await tap(staff.member, [t1]); check(r.json?.results?.[0]?.result === 'ok', `on its way (got ${r.status} ${r.text.slice(0, 100)})`)
  r = await tap(staff.member, [t1, { id: randomUUID(), kind: 'seen', item: cakeId, at: at(1) }])
  check(r.json.results.every(x => x.result === 'ok'), 'the same tap again, and an older one that waited for signal, are taken')
  d = await day(staff.member); check(item('Check cake').status === 'on_way', `and it stays on its way (got ${item('Check cake').status})`)
  check((await one(`SELECT count(*)::int AS n FROM stay_tap WHERE item_id = $1`, [cakeId])).n === 2, 'each tap is kept once')
  r = await tap(staff.member, [{ id: randomUUID(), kind: 'seen', item: bfId, at: '2020-01-01T00:00:00.000Z' }])
  const seenAt = (await one(`SELECT i.status_at, o.paid_at FROM stay_order_item i JOIN stay_order o ON o.id = i.order_id WHERE i.id = $1`, [bfId]))
  check(seenAt.status_at.getTime() === seenAt.paid_at.getTime(), 'a phone with a wrong clock: the time is kept to when it was paid')
  r = await tap(staff.member, [{ id: randomUUID(), kind: 'arrived', line: st.lineId, at: at(0) }]); d = await day(staff.member)
  check(r.json.results[0].result === 'ok' && !!d.stays.find(x => x.lineId === st.lineId).arrivedAt, 'they\'re in')
  r = await tap(staff.member, [{ id: randomUUID(), kind: 'done', item: cakeId, at: at(0) }], staff.owner.id); check(r.status === 409, `taps kept by someone else on this phone → 409 (got ${r.status})`)
  r = await tap(staff.outsider, [{ id: randomUUID(), kind: 'done', item: cakeId, at: at(0) }]); check(r.status === 403, `another host's owner taps → 403 (got ${r.status})`)
  r = await staff.outsider('POST', `/api/host/other-host-${suffix}/in-stay/taps`, { user: staff.outsider.id, taps: [{ id: randomUUID(), kind: 'done', item: cakeId, at: at(0) }] }); check(r.json?.results?.[0]?.result === 'gone', `under their own address: not theirs (got ${r.text.slice(0, 80)})`)
  m = await menu(); const g = m.orders.flatMap(o => o.items).find(i => i.id === cakeId); check(g.title === 'On its way' && /Ama's tap at/.test(g.line), `the guest sees Ama's tap (got ${g.title}: ${g.line})`)

  console.log('== the host can\'t do it')
  r = await staff.member('POST', `${HD}/items/${bfId}/cant`, { reason: 'cook' }); check(r.status === 400, `without confirming → 400 (got ${r.status})`)
  r = await staff.outsider('POST', `/api/host/other-host-${suffix}/in-stay/items/${bfId}/cant`, { reason: 'cook', confirm: true }); check(r.status === 404, `another host → 404 (got ${r.status})`)
  r = await staff.member('POST', `${HD}/items/${bfId}/cant`, { reason: 'cook', confirm: true }); check(r.status === 200 && r.json.refund === 'owed' && r.json.amountPesewas === 30000, `a member's no: GH₵300 is owed back (got ${r.status} ${r.text.slice(0, 100)})`)
  b = await bk(stay.code); check(b.status === 'paid' && b.total_pesewas === start.total_pesewas + 35000 && b.in_stay_pesewas === 35000, `off the booking (got ${JSON.stringify(b)})`)
  s = await slot(breakfast, plus(1), '08:30'); check(s.booked === 1, `its 2 places are back (got ${JSON.stringify(s)})`)
  r = await tap(staff.member, [{ id: randomUUID(), kind: 'on_way', item: bfId, at: at(0) }]); check(r.json.results[0].result === 'too_late', `a tap that waited, after the no: too late (got ${r.text.slice(0, 80)})`)
  m = await menu(); const no = m.orders.flatMap(o => o.items).find(i => i.id === bfId); check(/cook isn't free/.test(no.line) && /your host is sending it/.test(no.line), `the guest is told why, and that it's coming back (got ${no.line})`)
  // While GH₵300 is owed, a repeat of the trip's own notice must not refund the trip's money
  paystack.state.charges.set(stay.reference, { ...paystack.state.charges.get(stay.reference) })
  await notify(H, sk, 'charge.success', { id: 66_000_000 + Math.floor(Math.random() * 1e6), reference: stay.reference, amount: stay.amount, currency: 'GHS', status: 'success' })
  await sleep(2500) // nothing should go back
  check((await refundsOf(stay.reference)).length === 0, 'the trip\'s own notice again refunds nothing')
  r = await staff.member('POST', `${HD}/items/${bfId}/refund`, { confirm: true }); check(r.status === 403, `a member can't send it → 403 (got ${r.status})`)
  r = await staff.owner('POST', `${HD}/items/${bfId}/refund`, { confirm: true }); check(r.status === 403, `an owner without two-step sign-in → 403 (got ${r.status})`)
  const h = await staff.owner('GET', '/api/host/senchi/today'); const owed = h.json.orders.find(o => o.item === bfId); check(owed?.owed && owed.late && owed.title.startsWith('Send GH₵300 back'), `Today asks for it, in red (got ${JSON.stringify(owed)})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [staff.owner.id])
  const [x, y] = await Promise.all([staff.owner('POST', `${HD}/items/${bfId}/refund`, { confirm: true }), staff.owner('POST', `${HD}/items/${bfId}/refund`, { confirm: true })])
  check([x.status, y.status].sort().join() === '200,409', `sent once, however often it's tapped (got ${x.status}, ${y.status})`)
  back = await refundsOf(first.reference); check(back.length === 1 && back[0].amount_pesewas === 30000, `exactly the breakfasts' GH₵300 (got ${JSON.stringify(back)})`)
  r = await staff.owner('POST', `${HD}/items/${cakeId}/cant`, { reason: 'stock', confirm: true }); check(r.json?.refund === 'sent', `an owner with two-step sign-in: no, and sent at once (got ${r.status} ${r.text.slice(0, 100)})`)
  b = await bk(stay.code); check(b.total_pesewas === start.total_pesewas + 15000, `one breakfast left on the booking (got ${JSON.stringify(b)})`)
  // The move itself is move-check.mjs's; here, that what was refused above is no part of it (#793, D366)
  r = await staff.owner('GET', `/api/host/senchi/bookings/${stay.code}/move?date=${plus(9)}&keepPrice=true`); check(r.status === 200 && r.json.orders.going.length + r.json.orders.off.length === 1, `changing its day would move the one order still to do, and says so (got ${r.status} ${JSON.stringify(r.json?.orders ?? r.json?.message)})`)

  if (!keep) {
    // No notice and two sittings, tomorrow, so it works at any hour the check runs
    S.supper = `check-supper-${suffix}`
    const supper = await product(S.supper, { kind: 'meal', name: 'Check supper', basis: 'per_person', price: 10000, inStay: 'only', times: ['18:00', '21:00'], places: 4 })
    const T2 = { product: S.supper, date: plus(1), time: '18:00', people: 2 }
    const items = async (label, st) => (await menu()).orders.flatMap(o => o.items).filter(i => i.label.startsWith(label) && (!st || i.status === st))
    const total = async () => (await bk(stay.code)).total_pesewas
    const change = (what, id, body, p = pass, card = A) => guest('POST', `/api/in-stay/${card}/items/${id}/${what}`, { pass: p, body })

    console.log('== a gift card pays for an order (#724)')
    const giftCode = (n) => { const c = Array.from({ length: 12 }, () => '23456789ABCDEFGHJKMNPQRSTVWXYZ'[Math.floor(Math.random() * 30)]).join(''); return { n, code: `SNX-${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}` } }
    const gc = giftCode(50000)
    const small = giftCode(5000)
    for (const c of [gc, small]) made.cards.push((await one(`INSERT INTO gift_card (id, code, code_last4, status, source, amount_pesewas, balance_pesewas, valid_until, extend_days, issued_at) VALUES (gen_random_uuid(), $1, $2, 'active', 'sale', $3, $3, current_date + 300, 30, now()) RETURNING id`, [c.code, c.code.slice(-4), c.n])).id)
    const balance = async i => (await one(`SELECT balance_pesewas AS n FROM gift_card WHERE id = $1`, [made.cards[i]])).n
    const before = await total()
    const inits = paystack.state.inits.length
    r = await order([T2], { total: 20000, extra: { hold: true } })
    const gifted = r.json
    check(r.status === 200 && !gifted.authorizationUrl && paystack.state.inits.length === inits, `placed for a card to pay: no checkout is opened (got ${r.status} ${r.text.slice(0, 80)})`)
    const byCard = (id, code, p = pass) => guest('POST', `/api/in-stay/${A}/orders/${id}/gift-card`, { pass: p, body: { code } })
    r = await byCard(gifted.order, 'SNX-2222-2222-2222'); check(r.status === 404, `a card nobody has → 404 (got ${r.status})`)
    r = await byCard(gifted.order, small.code); check(r.status === 409 && /has GH₵50 left and this order is GH₵200/.test(r.json?.statusMessage) && await balance(1) === 5000, `a card with too little pays none of it (got ${r.status} ${r.json?.statusMessage})`)
    r = await byCard(gifted.order, gc.code, 'x'); check(r.status === 401, `without a pass → 401 (got ${r.status})`)
    const two = await Promise.all([byCard(gifted.order, gc.code), byCard(gifted.order, gc.code)])
    check(two.map(x => x.status).sort().join() === '200,409' && await balance(0) === 30000, `two taps: paid once, GH₵300 left on the card (got ${two.map(x => x.status)}, ${await balance(0)})`)
    check(await total() === before + 20000 && (await items('Check supper', 'new')).length === 1, 'and the order is on the booking like any other')
    let sl = await slot(supper, plus(1), '18:00'); check(sl.booked === 2 && sl.held === 0, `its places are booked (got ${JSON.stringify(sl)})`)

    console.log('== the guest moves it, and cancels it (#724)')
    let it = (await items('Check supper', 'new'))[0]
    check(it.change?.until === `${plus(1)}T16:00:00.000Z`, `until 2 hours before by default (got ${JSON.stringify(it.change)})`)
    r = await change('move', it.id, { date: plus(1), time: '21:00' }, 'x'); check(r.status === 401, `without a pass → 401 (got ${r.status})`)
    r = await change('move', it.id, { date: plus(5), time: '21:00' }); check(r.status === 409, `to after they leave → 409 (got ${r.status})`)
    await db.query(`INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity, booked) VALUES (gen_random_uuid(), $1, $2, $3, '18:00', 4, 3) ON CONFLICT (product_id, on_date, start_time) DO UPDATE SET booked = 3`, [host, supper, plus(2)])
    r = await change('move', it.id, { date: plus(1), time: '18:00' }); check(r.status === 400, `to its own time → 400 (got ${r.status})`)
    const old = { id: randomUUID(), kind: 'seen', item: it.id, at: new Date().toISOString() }
    r = await change('move', it.id, { date: plus(1), time: '21:00' }); check(r.status === 200, `to 21:00 (got ${r.status} ${r.json?.statusMessage ?? ''})`)
    r = await change('move', it.id, { date: plus(1), time: '21:00' }); check(r.status === 200, `the same move sent twice is one move (got ${r.status})`)
    const [was, is] = [await slot(supper, plus(1), '18:00'), await slot(supper, plus(1), '21:00')]
    check(was.booked === 0 && is.booked === 2, `its places moved with it (got ${was.booked}, ${is.booked})`)
    const ln = await one(`SELECT l.start_time, l.on_date::text AS d FROM booking_line l JOIN stay_order_item i ON i.booking_line_id = l.id WHERE i.id = $1`, [it.id])
    check(ln.start_time.startsWith('21:00') && await total() === before + 20000, `so did its line, at the same price (got ${JSON.stringify(ln)})`)
    r = await tap(staff.member, [old]); d = await day(staff.member)
    check(r.json.results[0].result === 'too_late' && d.items.find(i => i.id === it.id).status === 'new' && !!d.items.find(i => i.id === it.id).movedAt, `a tap made before the move says nothing of the new time (got ${r.json.results[0].result})`)
    // A phone whose clock is slow: it was showing the move, so its tap counts
    r = await tap(staff.member, [{ ...old, id: randomUUID(), moved: d.items.find(i => i.id === it.id).movedAt }])
    check(r.json.results[0].result === 'ok' && (await day(staff.member)).items.find(i => i.id === it.id).status === 'seen', `one made after it, by a phone whose clock is slow, counts (got ${r.json.results[0].result})`)
    await db.query(`UPDATE stay_order_item SET status = 'new', status_at = NULL WHERE id = $1`, [it.id])
    const pushed = c => one(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'push_in_stay_change' AND target_id = $1 AND details LIKE $2`, [stay.code, `%${c}%`])
    check((await pushed('moved')).n === 1, 'the host\'s phones are told once')
    r = await change('cancel', it.id, {}); check(r.status === 400, `cancelling asks to confirm → 400 (got ${r.status})`)
    const cancels = await Promise.all([change('cancel', it.id, { confirm: true }), change('cancel', it.id, { confirm: true })])
    check(cancels.every(x => x.status === 200) && await balance(0) === 50000, `two taps: all GH₵200 back on the card, once (got ${cancels.map(x => x.status)}, ${await balance(0)})`)
    check(await total() === before && (await slot(supper, plus(1), '21:00')).booked === 0, 'off the booking, and its places are free')
    m = await menu(); check(m.orders.flatMap(o => o.items).find(i => i.id === it.id)?.title === 'You cancelled this', 'the page says they cancelled it')
    r = await staff.owner('POST', `${HD}/items/${it.id}/cant`, { reason: 'cook', confirm: true }); check(r.status === 409, `the host can't refuse it too (got ${r.status} ${r.json?.statusMessage})`)

    // Paid at Paystack, and its answer to the refund is lost: never sent twice (#752's trap)
    r = await order([T2], { total: 20000 }); const byMomo = r.json
    await paid(byMomo.reference, 20000)
    it = (await items('Check supper', 'new'))[0]
    paystack.state.refundLost = true
    const askedBefore = paystack.state.refunds.length
    r = await change('cancel', it.id, { confirm: true })
    paystack.state.refundLost = false
    const askedOnce = paystack.state.refunds.length
    check(r.status === 200 && r.json.refund === 'unclear', `no clear answer from Paystack: a person checks (got ${r.status} ${r.json?.refund})`)
    r = await change('cancel', it.id, { confirm: true })
    const sr = await staff.owner('POST', `${HD}/items/${it.id}/refund`, { confirm: true })
    check(r.json?.refund === 'sent' && sr.status === 409 && paystack.state.refunds.length === askedOnce, `it isn't sent again, by them or by the host (got ${r.json?.refund}, ${sr.status}; ${askedOnce - askedBefore} asked)`)
    back = await refundsOf(byMomo.reference); check(back.length === 1 && back[0].amount_pesewas === 20000 && back[0].reason === 'cancelled' && back[0].status === 'pending', `one refund, counted as going back (got ${JSON.stringify(back)})`)

    // The window is the order's own: a rule changed since doesn't touch it
    r = await order([T2, { product: S.boat, date: plus(1), time: '', people: 2 }], { total: 60000 }); const kept = r.json
    await paid(kept.reference, 60000)
    it = (await items('Check supper', 'new'))[0]
    const trip = (await items('Check boat', 'new'))[0]
    r = await change('cancel', trip.id, { confirm: true }); check(r.status === 409 && /Someone outside/.test(r.json.statusMessage) && /Someone outside/.test(trip.change.why), `a partner's thing it would cost money to drop: ask a person (got ${r.status} ${r.json?.statusMessage})`)
    await rule({ changeHours: 48 })
    r = await order([C1], { total: 20000, extra: { hold: true } })
    check((await one(`SELECT change_hours AS h FROM stay_order WHERE id = $1`, [r.json.order])).h === 48 && (await one(`SELECT change_hours AS h FROM stay_order WHERE id = $1`, [kept.order])).h === 2, 'a new window is for new orders; this one keeps its 2 hours')
    r = await change('move', it.id, { date: plus(1), time: '21:00' }); check(r.status === 200, `so it still moves (got ${r.status} ${r.json?.statusMessage ?? ''})`)
    await db.query(`UPDATE stay_order SET change_hours = 48 WHERE id = $1`, [kept.order])
    r = await change('cancel', it.id, { confirm: true }); check(r.status === 409 && /too close/.test(r.json.statusMessage), `past its window → 409 (got ${r.status} ${r.json?.statusMessage})`)
    await db.query(`UPDATE stay_order SET change_hours = 2 WHERE id = $1`, [kept.order])
    await tap(staff.member, [{ id: randomUUID(), kind: 'on_way', item: it.id, at: at(0) }])
    r = await change('cancel', it.id, { confirm: true }); check(r.status === 409 && /already on it/.test(r.json.statusMessage), `on its way → 409 (got ${r.status} ${r.json?.statusMessage})`)
    await rule({ changeHours: 2 })
    // Back as it was for what follows: only what those checks made is left
    for (const id of [it.id, trip.id]) await staff.owner('POST', `${HD}/items/${id}/cant`, { reason: 'other', confirm: true })
    await db.query(`UPDATE stay_order SET hold_until = now() - interval '1 minute' WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'awaiting_payment'`, [stay.code])

    console.log('== on a stay a company pays for on credit (#723)')
    await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
    r = await admin('POST', '/api/host/senchi/companies', { name: `In-stay Works ${suffix} Ltd`, tin: 'C0012345678' }, from())
    const co = r.json?.id
    made.companies.push(co)
    r = await admin('PUT', `/api/host/senchi/companies/${co}/credit`, { credit: { days: 30, limitPesewas: 200_000 } }, from())
    if (r.status !== 200) throw new Error(`credit not granted: ${r.status} ${r.text.slice(0, 160)}`)
    r = await admin('POST', '/api/bookings', { theme: 'romantic-weekend', date: today, nights: 2, guests: 2, stops: [S.other], idempotencyKey: randomUUID(), contact: { name: GUEST, phone: PHONE }, acceptTerms: true }, from())
    const work = r.json
    made.codes.push(work.code)
    await admin('POST', `/api/host/senchi/bookings/${work.code}/company`, { accountId: co }, from())
    r = await admin('POST', `/api/host/senchi/bookings/${work.code}/invoices`, {}, from())
    const inv1 = r.json?.number
    const stayCost = (await bk(work.code)).total_pesewas
    r = await admin('POST', `/api/host/senchi/bookings/${work.code}/credit`, { confirm: true, expectPesewas: stayCost }, from())
    check(r.status === 200 && (await bk(work.code)).status === 'confirmed', `a stay on credit, nothing paid (got ${r.status} ${r.json?.statusMessage ?? ''})`)
    const wPass = (await open(B, { booking: work.code, token: work.token })).json.pass
    const wMenu = async () => (await guest('GET', `/api/in-stay/${B}/menu`, { pass: wPass })).json
    const wOrder = (list, t, o = {}) => guest('POST', `/api/in-stay/${B}/orders`, { pass: wPass, body: { items: list, idempotencyKey: o.key ?? randomUUID(), expectedTotalPesewas: t } })
    let w = await wMenu()
    check(w.cant === null && w.onCompany?.roomPesewas === 100000 && w.giftCards === false && !/200000|2,000/.test(JSON.stringify(w.onCompany)), `the menu opens, with GH₵1,000 of room by default and nothing about the company's own credit (got ${JSON.stringify([w.cant, w.onCompany])})`)
    const asks = paystack.state.inits.length
    const wKey = randomUUID()
    r = await wOrder([T2], 1); check(r.status === 409, `a price that isn't the server's → 409 (got ${r.status})`)
    r = await wOrder([T2], 20000, { key: wKey })
    const billed = r.json
    check(r.status === 200 && billed.onCredit === true && billed.authorizationUrl === null && paystack.state.inits.length === asks, `ordered with no payment asked for (got ${r.status} ${r.text.slice(0, 100)})`)
    r = await wOrder([T2], 20000, { key: wKey }); check(r.json?.order === billed.order, 'the same key: the same order')
    let wb = await bk(work.code)
    const pays = async () => (await one(`SELECT count(*)::int AS n FROM payment p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1`, [work.code])).n
    check(wb.status === 'confirmed' && wb.total_pesewas === stayCost + 20000 && wb.in_stay_pesewas === 0 && await pays() === 0, `it is in what the company owes, and nothing is marked paid (got ${JSON.stringify(wb)})`)
    r = await admin('GET', `/api/host/senchi/companies/${co}`, undefined, from()); check(r.json?.credit?.owedPesewas === stayCost + 20000, `and in its credit used (got ${r.json?.credit?.owedPesewas})`)
    r = await guest('POST', `/api/in-stay/${B}/orders/${billed.order}/pay`, { pass: wPass, body: {} }); check(r.status === 409, `there is nothing to pay on it (got ${r.status})`)
    d = await day(staff.member); check(d.items.some(i => i.unit === `B${suffix}` && i.onCredit && i.status === 'new'), 'the host has it, marked as on the bill')
    w = await wMenu(); check(w.onCompany.roomPesewas === 80000 && w.orders[0].items[0].title === 'Ordered. I\'m letting your host know', `the guest reads that it's ordered, never paid (got ${w.orders[0].items[0].title})`)
    // The host's most for one stay, then the company's own credit left
    r = await wOrder([0, 1, 2].map(n => ({ ...C1, date: plus(n) })).concat([{ product: S.boat, date: plus(1), time: '', people: 2 }]), 100000); check(r.status === 409 && /can't take that/.test(r.json.statusMessage), `past GH₵1,000 for the stay → 409 (got ${r.status} ${r.json?.statusMessage})`)
    await db.query(`UPDATE corporate_account SET credit_limit_pesewas = $1 WHERE id = $2`, [stayCost + 30000, co])
    r = await wOrder([C1], 20000); check(r.status === 409, `past the company's credit left → 409 (got ${r.status})`)
    await db.query(`UPDATE corporate_account SET credit_limit_pesewas = 200000 WHERE id = $1`, [co])
    check((await bk(work.code)).total_pesewas === stayCost + 20000, 'and nothing of either was kept')
    const race = await Promise.all([1, 2, 3].map(() => wOrder([{ ...C1, date: plus(1) }, { ...C1, date: plus(2) }], 40000)))
    check(race.filter(x => x.status === 200).length === 2 && (await bk(work.code)).total_pesewas === stayCost + 100000, `three orders at once: only the two that fit (got ${race.map(x => x.status)})`)
    // Taken off: by the guest, and by the host
    w = await wMenu()
    const [c1, c2] = w.orders.flatMap(o => o.items).filter(i => i.label === 'Check cake')
    r = await change('cancel', c1.id, { confirm: true }, wPass, B); check(r.status === 200 && r.json.refund === 'none', `the guest cancels one: off the bill, nothing to refund (got ${r.status} ${r.json?.refund})`)
    r = await staff.member('POST', `${HD}/items/${c2.id}/cant`, { reason: 'stock', confirm: true }); check(r.status === 200 && r.json.refund === 'none', `the host refuses one: the same (got ${r.status} ${r.json?.refund})`)
    r = await staff.owner('POST', `${HD}/items/${c2.id}/refund`, { confirm: true }); check(r.status === 409, `and it can't be "refunded" (got ${r.status})`)
    wb = await bk(work.code)
    check(wb.total_pesewas === stayCost + 60000 && (await one(`SELECT count(*)::int AS n FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1`, [work.code])).n === 0 && (await one(`SELECT count(*)::int AS n FROM money_attention WHERE booking_code = $1`, [work.code])).n === 0, `GH₵400 less owed, with no refund made or asked for (got ${JSON.stringify(wb)})`)
    // The company pays its bill by bank, then its guest orders again: it owes that, so the booking isn't paid any more
    r = await admin('POST', `/api/host/senchi/bookings/${work.code}/transfers`, { amountPesewas: wb.total_pesewas, receivedOn: today, reference: `IS-${suffix}`, seen: true }, from())
    check(r.status === 200 && (await bk(work.code)).status === 'paid', `paid by bank (got ${r.status} ${r.text.slice(0, 120)})`)
    // For tomorrow: after 22:00 today's is too close to its end to cancel
    r = await wOrder([{ ...C1, date: plus(1) }], 20000); wb = await bk(work.code)
    check(r.status === 200 && wb.status === 'confirmed' && wb.total_pesewas === stayCost + 80000, `another cake: the company owes GH₵200 again (got ${r.status} ${JSON.stringify(wb)})`)
    r = await change('cancel', (await wMenu()).orders[0].items[0].id, { confirm: true }, wPass, B); check(r.status === 200 && (await bk(work.code)).status === 'paid', `cancelled: paid again (got ${(await bk(work.code)).status})`)
    // Something the company had paid for comes off: to pay back by bank, unless the guest orders again
    const owedBack = () => one(`SELECT amount_pesewas AS amount FROM money_attention WHERE booking_code = $1 AND status = 'open' AND dedupe_key LIKE 'in_stay_credit_over:%'`, [work.code])
    check(!await owedBack(), 'nothing to pay back yet')
    const cake = (await wMenu()).orders.flatMap(o => o.items).find(i => i.label === 'Check cake' && i.status === 'new')
    r = await change('cancel', cake.id, { confirm: true }, wPass, B); check(r.status === 200 && (await owedBack())?.amount === 20000, `one the company had paid for is cancelled: GH₵200 to pay back by bank (got ${(await owedBack())?.amount})`)
    // The server stopped before telling Josh (#847): the five-minute sweep does, though an alert like it was closed before that item came off
    await db.query(`UPDATE money_attention SET status = 'resolved', resolved_at = now() - interval '1 hour' WHERE booking_code = $1 AND dedupe_key LIKE 'in_stay_credit_over:%'`, [work.code])
    await db.query(`UPDATE booking SET updated_at = now() - interval '11 minutes' WHERE code = $1`, [work.code])
    await db.query(`UPDATE bank_transfer SET recorded_at = now() - interval '2 hours' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [work.code])
    await minuteJob('payments.event-sweep'); check((await owedBack())?.amount === 20000, `a stop kept that from Josh: the sweep raises it (got ${(await owedBack())?.amount})`)
    r = await wOrder([{ ...C1, date: plus(1) }], 20000); wb = await bk(work.code)
    check(r.status === 200 && wb.status === 'paid' && !await owedBack(), `ordered again: that money covers it, so it stays paid and nobody is asked to pay it back (got ${wb.status}, ${(await owedBack())?.amount})`)
    r = await change('cancel', r.json.order && (await wMenu()).orders[0].items[0].id, { confirm: true }, wPass, B)
    r = await admin('POST', `/api/host/senchi/bookings/${work.code}/paybacks`, { amountPesewas: 20000, sentOn: today, reference: `ISB-${suffix}`, sent: true }, from())
    check(r.status === 200 && !await owedBack() && (await bk(work.code)).status === 'paid', `paid back and recorded: nothing left to do (got ${r.status} ${r.json?.statusMessage ?? ''})`)
    // The invoice: left alone during the stay, then replaced once
    const invoices = async () => (await db.query(`SELECT i.number, i.status, i.total_pesewas AS total, i.content::text AS words FROM invoice i JOIN booking b ON b.id = i.booking_id WHERE b.code = $1 ORDER BY i.issued_at`, [work.code])).rows
    let inv = await invoices(); check(inv.length === 1 && inv[0].number === inv1 && inv[0].total === stayCost, `during the stay the invoice is left alone (got ${inv.map(i => `${i.number} ${i.status} ${i.total}`)})`)
    await db.query(`UPDATE booking SET on_date = current_date - 3 WHERE code = $1`, [work.code])
    await minuteJob()
    inv = await waitFor(invoices, x => x.length >= 2, { ceilingMs: 90_000 })
    check(inv.length === 2 && inv[0].status === 'void' && inv[1].status === 'issued' && inv[1].total === stayCost + 40000 && inv[1].words.includes('Check supper') && inv[1].words.includes('Check cake'), `after they leave, one invoice with what was ordered (got ${inv.map(i => `${i.number} ${i.status} ${i.total}`)})`)
    await minuteJob()
    check((await invoices()).length === 2, 'and it is replaced once, not every minute')
    await db.query(`UPDATE "user" SET two_factor_enabled = $1 WHERE email = $2`, [adminTwoStep, adminEmail])

    console.log('== the stay is cancelled with money still owed for an order')
    r = await order([C1], { total: 20000 })
    const lastOrder = r.json
    await paid(lastOrder.reference, 20000)
    d = await day(staff.member)
    const owedId = d.items.find(i => i.label === 'Check cake' && i.unit === `A${suffix}` && i.status === 'new').id
    // Two mornings in one order, and a partner's boat
    r = await order([{ ...C1, date: plus(1) }, { ...C1, date: plus(2) }, { product: S.boat, date: plus(1), time: '', people: 2 }], { total: 80000 })
    check(r.status === 200 && r.json.amountPesewas === 80000, `the same thing on two days, and a boat, in one payment (got ${r.status} ${r.text.slice(0, 80)})`)
    await paid(r.json.reference, 80000)
    const three = (await day(staff.member)).items.filter(i => i.status === 'new' && i.unit === `A${suffix}` && !(i.id === owedId))
    const boat = three.find(i => i.label === 'Check boat').id
    const told = action => one(`SELECT count(*)::int AS n FROM audit_log WHERE action = $1 AND target_id = $2`, [action, stay.code])
    await minuteJob()
    await waitFor(() => told('partner.in_stay_told'), x => x.n, { ceilingMs: 90_000 })
    check((await told('partner.in_stay_told')).n === 1 && (await one(`SELECT supplier_organization_id = (SELECT supplier_organization_id FROM stay_order_item WHERE id = $2) AS theirs FROM activity_event WHERE action = 'partner.in_stay_told' AND booking_code = $1`, [stay.code, boat])).theirs, 'its partner is told, and reads it in its own activity')
    // Its partner is paused (#1232, D523): nothing of theirs can be ordered without asking, so it is off the menu; what was ordered stays
    const sells = async () => (await menu()).items.some(i => i.product === S.boat)
    const on = await sells()
    await db.query('UPDATE partnership SET instant_paused_at = now() WHERE id = $1', [partner.id])
    const paused = await sells()
    r = await order([{ product: S.boat, date: plus(1), time: '', people: 2 }], { total: 40000 })
    check(on && !paused && r.status === 409 && /isn't on the menu any more/.test(r.json?.statusMessage), `a paused partner's boat is off the menu, and an order for it → 409 (got ${on}, ${paused}, ${r.status} ${r.json?.statusMessage})`)
    const ours = (await menu()).items.map(i => i.product)
    check(ours.includes(S.cake) && ours.includes(S.breakfast), 'the host\'s own things stay on it')
    check((await day(staff.member)).items.find(i => i.id === boat)?.status === 'new', 'the boat ordered before the pause stands')
    r = await staff.owner('GET', `${HD}/setup`); check(r.json?.menu?.find(x => x.name === 'Check boat')?.problem?.includes('instant booking is paused') && r.json.menu.find(x => x.name === 'Check cake')?.problem === null, `the host's page says why (got ${r.json?.menu?.find(x => x.name === 'Check boat')?.problem})`)
    // An agreement that keeps nothing, so the guest may move it: not while paused, since a new time would need the partner's yes
    await db.query(`UPDATE stay_order_item SET partner_terms = '[{"minDaysBefore":0,"partnerKeepsPercent":0}]' WHERE id = $1`, [boat])
    r = await change('move', boat, { date: plus(2), time: '' }); check(r.status === 409, `nor can it go to a new time meanwhile → 409 (got ${r.status})`)
    await db.query('UPDATE partnership SET instant_paused_at = NULL WHERE id = $1', [partner.id])
    check(await sells(), 'the pause lifted, it is on the menu again')
    // Moved by the guest: told once, with the new day (#1155)
    r = await change('move', boat, { date: plus(2), time: '' })
    await minuteJob()
    const change1 = await one(`SELECT tell_partner, tell_host, changed_at FROM stay_order_item WHERE id = $1`, [boat])
    const log1 = (await db.query(`SELECT kind, subject, channel FROM message_log WHERE line_id = (SELECT booking_line_id FROM stay_order_item WHERE id = $1) AND kind IN ('in_stay_moved', 'in_stay_off')`, [boat])).rows
    check(r.status === 200 && (await told('partner.in_stay_moved')).n === 1 && change1.tell_partner === null && change1.tell_host === null && log1.every(x => x.kind === 'in_stay_moved' && x.subject === `${boat}:${change1.changed_at.getTime()}`) && log1.length >= 1, `its partner is told the new day once, by a message named for that change (got ${r.status} ${JSON.stringify(log1)})`)
    r = await staff.member('POST', `${HD}/items/${boat}/cant`, { reason: 'other', confirm: true })
    await minuteJob()
    check(r.status === 200 && (await told('partner.in_stay_off')).n === 1, `and told not to come, once, when the host calls it off (got ${r.status})`)
    // Paystack takes a refund but its answer is lost: never sent twice
    paystack.state.refundLost = true
    const asked = paystack.state.refunds.length
    r = await staff.owner('POST', `${HD}/items/${boat}/refund`, { confirm: true }); check(r.status === 502, `no clear answer from Paystack (got ${r.status})`)
    paystack.state.refundLost = false
    r = await staff.owner('POST', `${HD}/items/${boat}/refund`, { confirm: true }); check(r.status === 409 && paystack.state.refunds.length - asked <= 2, `it isn't sent again (got ${r.status}; ${paystack.state.refunds.length - asked} asked)`)
    check((await one(`SELECT r.status FROM stay_order_item i JOIN payment_refund r ON r.id = i.refund_id WHERE i.id = $1`, [boat])).status === 'pending', 'its money stays counted as going back')
    // One already on a partner's payout
    const cakeTomorrow = three.find(i => i.label === 'Check cake').id
    const po = randomUUID()
    await db.query(`INSERT INTO payout (id, organization_id, partner_organization_id, code, week_of, status, amount_pesewas, method, reference, paid_at) VALUES ($1, $2, $3, $4, current_date, 'paid', 100, 'manual', 'x', now())`, [po, host, partner.org, `PO-IS-${suffix}`])
    await db.query(`INSERT INTO payout_item (id, organization_id, payout_id, booking_line_id, booking_code, label, on_date, kind, units, unit_net_pesewas, amount_pesewas) SELECT gen_random_uuid(), $1, $2, booking_line_id, 'x', label, on_date, 'delivered', 1, 100, 100 FROM stay_order_item WHERE id = $3`, [host, po, cakeTomorrow])
    r = await staff.owner('POST', `${HD}/items/${cakeTomorrow}/cant`, { reason: 'other', confirm: true }); check(r.status === 409, `one whose partner's payout is made up can't be refused (got ${r.status} ${r.json?.statusMessage})`)
    await db.query(`DELETE FROM payout_item WHERE payout_id = $1`, [po]); await db.query(`DELETE FROM payout WHERE id = $1`, [po])
    // Its refund is refused by Paystack later: owed again, and the guest isn't told it was sent
    r = await staff.owner('POST', `${HD}/items/${owedId}/cant`, { reason: 'stock', confirm: true })
    await refundNotice(H, sk, db, 'refund.failed', { reference: lastOrder.reference, amount: 20000 })
    await waitFor(() => one(`SELECT refund_id FROM stay_order_item WHERE id = $1`, [owedId]), x => !x.refund_id)
    m = await menu(); const again = m.orders.flatMap(o => o.items).find(i => i.id === owedId)
    check(again.refundSent === false && /your host is sending it/.test(again.line), `Paystack couldn't send it: owed again (got ${again.line})`)
    // The same, when the server stopped between Paystack's no and saying so (#847): the sweep makes it owed again and says it
    const failedOne = (await one(`SELECT r.id FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1 AND r.status = 'failed' ORDER BY r.created_at DESC LIMIT 1`, [lastOrder.reference])).id
    const itemsOf = () => one(`SELECT count(*)::int AS n FROM money_attention WHERE dedupe_key = $1 AND status = 'open'`, [`in_stay_cant:${owedId}`])
    await db.query('UPDATE stay_order_item SET refund_id = $2 WHERE id = $1', [owedId, failedOne])
    await db.query(`UPDATE payment_refund SET updated_at = now() - interval '11 minutes' WHERE id = $1`, [failedOne])
    await db.query(`DELETE FROM money_attention WHERE dedupe_key = $1`, [`in_stay_cant:${owedId}`])
    await minuteJob('payments.event-sweep')
    check((await one('SELECT refund_id FROM stay_order_item WHERE id = $1', [owedId])).refund_id === null && (await itemsOf()).n === 1, `a stop kept Paystack's no from everyone: owed again, and raised (${(await itemsOf()).n})`)
    await db.query(`UPDATE booking SET status = 'completed' WHERE code = $1`, [stay.code])
    let t = (await staff.owner('GET', '/api/host/senchi/today')).json.orders.find(o => o.item === owedId); check(t?.owed, 'the stay is over: Today still asks for it')
    await db.query(`UPDATE booking SET status = 'paid' WHERE code = $1`, [stay.code])
    const had = (await one(`SELECT coalesce(sum(r.amount_pesewas), 0)::int AS n FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.status <> 'failed'`, [stay.code])).n
    const paidIn = (await one(`SELECT sum(p.amount_pesewas)::int AS n FROM payment p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 AND p.status = 'success'`, [stay.code])).n
    r = await staff.owner('GET', `/api/host/senchi/bookings/${stay.code}/cancel?why=full_refund`)
    r = await staff.owner('POST', `/api/host/senchi/bookings/${stay.code}/cancel`, { why: 'full_refund', expectRefundPesewas: paidIn - had, reason: 'In-stay check' }); check(r.status === 200, `cancelled with a full refund of what's left, GH₵${(paidIn - had) / 100} (got ${r.status} ${r.text.slice(0, 160)})`)
    r = await staff.owner('POST', `${HD}/items/${owedId}/refund`, { confirm: true }); check(r.status === 409, `the order's money can't be sent a second time (got ${r.status})`)
    const now = (await one(`SELECT sum(r.amount_pesewas)::int AS n FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.status <> 'failed'`, [stay.code])).n
    check(now === paidIn, `all of it went back, once (got ${now} of ${paidIn})`)
    check(!(await staff.owner('GET', '/api/host/senchi/today')).json.orders.some(o => o.code === stay.code), 'and Today asks for nothing more')
    check((await one(`SELECT count(*)::int AS n FROM money_attention WHERE booking_code = $1 AND status = 'open' AND dedupe_key LIKE 'in_stay_cant:%'`, [stay.code])).n === 0, 'nor does the money list')
    // Paystack refuses an order's money after the cancellation, and the server stopped before saying so (#847): no item points at it, so it is raised as the booking's
    const gone = await one(`SELECT r.id, p.reference FROM payment_refund r JOIN payment p ON p.id = r.payment_id JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND p.stay_order_id IS NOT NULL AND r.reason = 'cancelled' ORDER BY r.created_at DESC LIMIT 1`, [stay.code])
    await db.query(`UPDATE payment_refund SET status = 'failed', updated_at = now() - interval '11 minutes' WHERE id = $1`, [gone?.id])
    await db.query('DELETE FROM money_attention WHERE reference = $1', [gone?.reference])
    await minuteJob('payments.event-sweep')
    check((await one(`SELECT count(*)::int AS n FROM money_attention WHERE dedupe_key = $1`, [`refund_failed:${gone?.id}`])).n === 1, 'an order\'s money refused after the cancellation, and nobody told: the sweep raises it')
  }

  console.log('== cards and the menu')
  r = await staff.owner('GET', `${HD}/setup`); check(r.json?.flats?.find(f => f.product === flatA)?.unit.code === A, `an owner sees each flat's code (got ${r.status})`)
  r = await staff.owner('PUT', `${HD}/menu/${made.products[4]}`, { inStay: 'only' }); check(r.status === 409, `something that asks first can't go on (got ${r.status} ${r.json?.statusMessage})`)
  r = await staff.outsider('PUT', `/api/host/other-host-${suffix}/in-stay/menu/${cake}`, { inStay: 'no' }); check(r.status === 404, `another host's thing → 404 (got ${r.status})`)
  r = await staff.owner('PUT', `${HD}/units/${flatB}`, { active: true, label: `A${suffix}` }); check(r.status === 409, `two flats with one name → 409 (got ${r.status})`)
  r = await staff.owner('PUT', `${HD}/units/${flatB}`, { active: false, label: `B${suffix}` }); check(r.status === 200, `a card switched off (got ${r.status})`)
  r = await guest('GET', `/api/in-stay/${B}`); check(r.status === 404, `is 404 (got ${r.status})`)
  if (!keep) {
    r = await staff.owner('POST', `${HD}/units/${flatA}/code`, {}); const now = r.json?.flats?.find(f => f.product === flatA)?.unit.code
    check(r.status === 200 && now !== A, 'a new code')
    r = await guest('GET', `/api/in-stay/${now}/menu`, { pass }); check(r.status === 401, `the old card's pass on the new one → 401 (got ${r.status})`)
    r = await guest('GET', `/api/in-stay/${A}/menu`, { pass }); check(r.status === 404, `the old card → 404 (got ${r.status})`)
  }

  console.log('== nothing about the guest in logs')
  const audits = (await db.query(`SELECT details FROM audit_log WHERE target_id = ANY($1)`, [made.codes])).rows.map(a => a.details ?? '').join('\n')
  check(!tells(audits, /Instay|0066|No fish/), `no name, number or note in the audit rows (${tells(audits, /Instay|0066|No fish/) ?? 'none'})`)
  const log = process.env.SERVER_LOG ?? 'server.log'
  if (process.env.SERVER_LOG && !existsSync(log)) check(false, `${log} is missing, so the log wasn't checked`)
  if (existsSync(log)) check(!new RegExp(`Instay${suffix}|240000066|${NOTE}`).test(readFileSync(log, 'utf8')), 'nor in the server log')
  if (keep) {
    // Off sale, so no later check meets these flats on a public page; the stay in them goes on
    await db.query(`UPDATE product SET status = 'unpublished' WHERE id = ANY($1)`, [[flatA, flatB]])
    writeFileSync('.in-stay-page', `/in/${A}`)
    writeFileSync('.in-stay-stay', JSON.stringify({ card: A, unit: `A${suffix}`, code: stay.code, token: stay.token, last4: '0066', eggs: `check-eggs-${suffix}`, dinner: `check-dinner-${suffix}`, second: { email: `instay-second-${suffix}@example.com`, password: `Is-${suffix}-Passw0rd!` }, member: { email: `instay-member-${suffix}@example.com`, password: `Is-${suffix}-Passw0rd!` } }))
  }
}
catch (e) {
  failures.push(String(e.stack ?? e))
  console.error(`FAIL ${e.stack ?? e}`)
}
finally {
  if (!keep) {
    const ids = (await db.query(`SELECT id FROM booking WHERE code = ANY($1)`, [made.codes])).rows.map(r => r.id)
    const del = async (q, v) => { await db.query(q, v).catch(e => console.error(`clean-up: ${e.message}`)) }
    await del(`UPDATE "user" SET two_factor_enabled = $1 WHERE email = $2`, [adminTwoStep, adminEmail])
    if (ruleWas !== undefined) await del(ruleWas === null ? `DELETE FROM platform_setting WHERE key = 'rules.in-stay' AND $1::jsonb IS NULL` : `UPDATE platform_setting SET value = $1 WHERE key = 'rules.in-stay'`, [ruleWas === null ? null : JSON.stringify(ruleWas)])
    await del(`DELETE FROM gift_card_entry WHERE gift_card_id = ANY($1)`, [made.cards])
    await del(`DELETE FROM bank_transfer WHERE booking_id = ANY($1)`, [ids])
    await del(`DELETE FROM invoice WHERE booking_id = ANY($1)`, [ids])
    await del(`UPDATE stay_order_item SET booking_line_id = NULL WHERE booking_id = ANY($1)`, [ids])
    await del(`UPDATE payment SET weather_change_id = NULL WHERE booking_id = ANY($1)`, [ids])
    for (const t of ['weather_change', 'stay_tap', 'stay_order_item', 'stay_order', 'receipt', 'payment_refund', 'payment', 'booking_payer', 'hold', 'booking_line']) await del(`DELETE FROM ${t} WHERE booking_id = ANY($1)`, [ids])
    await del(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [made.codes])
    await del(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [made.events])
    await del(`DELETE FROM booking WHERE id = ANY($1)`, [ids])
    await del(`DELETE FROM gift_card WHERE id = ANY($1)`, [made.cards])
    await del(`DELETE FROM corporate_account WHERE id = ANY($1)`, [made.companies])
    for (const t of ['stay_unit', 'slot', 'schedule_rule']) await del(`DELETE FROM ${t} WHERE product_id = ANY($1)`, [made.products])
    await del(`DELETE FROM product WHERE id = ANY($1)`, [made.products])
    await del(`DELETE FROM "user" WHERE id = ANY($1)`, [made.users])
    await del(`DELETE FROM organization WHERE id = ANY($1)`, [made.orgs])
  }
  await db.end()
  paystack.server?.close?.()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nIn-stay ordering works')
process.exit(failures.length ? 1 : 0)
