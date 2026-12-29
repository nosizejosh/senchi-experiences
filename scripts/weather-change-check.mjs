/**
 * Weather changes (#590, D261), against a running server, its database, a
 * stand-in Paystack and a stand-in MET Norway:
 *
 * - the choices are priced by the server: the next day inside a trip (same
 *   price), on a last day with one more night at the stay (the night's price),
 *   none for a day trip; indoor swaps of the same host with room, the dropped
 *   stop's terms refunded;
 * - a wrong token, a choice not on offer, a second ask, a same-day move while
 *   one waits, and staff's Change the date while one waits, are all refused;
 * - nothing is held until every supplier says yes; one no ends it;
 * - the same price applies at once: the stop moves with its places;
 * - more to pay: the places are held to the deadline, the checkout is the
 *   change's amount (never the request's), and the change applies only after
 *   the server verifies the payment: one more night as its own line, the trip a
 *   day longer, the total up by the difference; a second checkout is refused;
 * - less: applied at once, the old stop cancelled as swapped, its money owed
 *   back sent only by staff with two-step sign-in and confirm, once;
 * - not paid by the deadline: ended by the minute job, places back, and a
 *   payment that lands afterwards refunded in full;
 * - as many cars, places and rooms as the change is priced for are looked for,
 *   held and written on the stop: a car that now takes fewer people (or more),
 *   one more night, and swaps between a car and a price a person (#828, D359);
 * - two stops of a trip's last day add one more night once, even with one room
 *   (#901, D397): while the first asks for it the second waits, two asked at
 *   the same moment leave one, and once it is there the second moves inside the
 *   longer trip; one paid in time and verified after another added the night
 *   doesn't add a second, and is refunded in full; and the other way round, the
 *   change still waiting to be paid ends at once, with its places back;
 * - or both are asked for together (#1008, D463): one change with one more
 *   night, one ask to a partner with both stops, held, paid and moved as one,
 *   and one no leaves both where they were;
 * - on a stay with orders from the flat (#846, D360): a paid trip stays paid,
 *   so its orders can still be done, refused and refunded; a trip never drops
 *   below a cedi of its own; a company's bank transfers above the new total
 *   are raised once to be paid back;
 * - each supplier's outcome is its own (#839, D361): after a crash part way or a
 *   refused email only those left out are told again, after 10 minutes and then
 *   less often, for a day, and never news that no longer stands;
 * - the guest and the suppliers are told through the outbox; no guest contact
 *   in the audit log;
 * - System → Weather (#651, D268): saving is for a sys-admin with two-step
 *   sign-in, a reason, values in bounds and the version read; a change keeps
 *   the time to pay it was asked under; new asks follow the new hours; a swap
 *   can give back in full; swaps and next-day moves can be turned off; a
 *   late payment can be left for the host, who refunds it from the booking.
 *
 * Usage: NODE_ENV=test node scripts/weather-change-check.mjs http://localhost:3000
 * Needs the environment of move-check.mjs plus NUXT_WEATHER_API_BASE (a port
 * on localhost) and NUXT_WEATHER_USER_AGENT, here and on the server. Removes
 * what it made.
 */
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, fakePaystack, handled, inDays, notify, paidOrder, person, refundNotice, sleep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_WEATHER_API_BASE: wxBase } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword || !wxBase?.startsWith('http://localhost:') || !process.env.NUXT_WEATHER_USER_AGENT) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD, NUXT_WEATHER_API_BASE (localhost) and NUXT_WEATHER_USER_AGENT must be set')
  process.exit(2)
}

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const admin = person(H)
const RUN = randomUUID().slice(0, 6)
const WX = `test-wxc-cruise-${RUN}`
const STAY = `test-wxc-room-${RUN}`
const SWAP = `test-wxc-class-${RUN}`
const codes = new Set()
const eventKeys = []
const productIds = []
const adminEmail = adminEmails.split(',')[0].trim()
let ip = 0
let twoStepWas = null
let rulesWere = null
let companyId = null

// The stand-in forecast: on each trip day a storm from 13:00 (rain 4.2 mm, wind 36 km/h); the day after, dry
const stormy = new Set()
const met = createServer((req, res) => {
  const hours = []
  for (let d = 0; d < 16; d++) {
    const day = inDays(d)
    for (let h = 0; h < 24; h++) {
      const wet = stormy.has(day) && h >= 13
      hours.push({ time: `${day}T${String(h).padStart(2, '0')}:00:00Z`, data: { instant: { details: { wind_speed: wet ? 10 : 2, air_temperature: 29 } }, next_1_hours: { details: { precipitation_amount: wet ? 4.2 : 0 } } } })
    }
  }
  res.writeHead(200, { 'content-type': 'application/json', expires: new Date(Date.now() + 1000).toUTCString() })
  res.end(JSON.stringify({ properties: { timeseries: hours } }))
})
await new Promise(ok => met.listen(Number(new URL(wxBase).port), ok))

async function book(body) {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact: { name: 'Weather change guest', email: 'wxc-guest@example.com', phone: '+233240000098' }, acceptTerms: true, ...body }, `10.91.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r
}
const view = async b => (await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)).json
async function payStart(path, body) {
  return admin('POST', path, body, `10.92.0.${++ip}`)
}
async function settle(reference, amount, paidAt) {
  const id = paystack.state.nextId++
  paystack.state.charges.set(reference, { amount, status: 'success', id, ...(paidAt ? { paidAt } : {}) })
  await notify(H, sk, 'charge.success', { id, reference, amount, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  return handled(db, `charge.success:${id}`)
}
async function payInFull(b) {
  const c = await payStart(`/api/bookings/${b.code}/pay`, { token: b.token })
  return settle(c.json.reference, c.json.amountPesewas)
}
/* Marks a stop over its line as the hourly job would, so the choices can be asked (D181's forecast job is proven in partner-portal-check.mjs) */
async function stormOn(code, product) {
  await db.query(`UPDATE booking_line l SET weather = jsonb_build_object('checkedAt', now(), 'rainMm', 4.2, 'windKmh', 36, 'tempC', 29, 'over', true, 'better', null, 'options', '[]'::jsonb, 'askable', true)
    FROM booking b WHERE b.id = l.booking_id AND b.code = $1 AND l.product_slug = $2`, [code, product])
}
const offers = (b, day, product = WX) => admin('GET', `/api/bookings/${b.code}/weather-change?token=${encodeURIComponent(b.token)}&product=${product}&day=${day}`, undefined, `10.93.0.${++ip}`)
const ask = (b, day, body, token = b.token, product = WX) => admin('POST', `/api/bookings/${b.code}/weather-change`, { token, product, day, ...body }, `10.94.0.${++ip}`)
const change = async code => (await db.query(`SELECT c.* FROM weather_change c JOIN booking b ON b.id = c.booking_id WHERE b.code = $1 ORDER BY c.asked_at DESC LIMIT 1`, [code])).rows[0]
const record = (b, c, supplier, answer, who = admin) => who('POST', `/api/host/senchi/bookings/${b.code}/weather-changes/${c.id}/answer`, { answer, supplier })
const slotUse = async (productId, date, time) => (await db.query(`SELECT coalesce(sum(booked), 0)::int AS booked, coalesce(sum(held), 0)::int AS held FROM slot WHERE product_id = $1 AND on_date = $2 AND start_time = $3`, [productId, date, time])).rows[0]
const refundRows = async code => (await db.query(`SELECT id, status, amount_pesewas FROM payment_refund WHERE booking_id = (SELECT id FROM booking WHERE code = $1) ORDER BY created_at`, [code])).rows
const raisedFor = async code => (await db.query(`SELECT dedupe_key, detail FROM money_attention WHERE booking_code = $1 AND status = 'open' ORDER BY created_at`, [code])).rows
async function minuteJob() {
  const boss = new PgBoss({ connectionString: url })
  boss.on('error', () => {})
  await boss.start()
  await boss.send('bookings.partner-timeouts', {})
  await sleep(6000)
  await boss.stop({ graceful: false })
}

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = (await db.query(`SELECT id, name FROM organization WHERE slug = 'senchi'`)).rows[0]
  const deal = (await db.query(`SELECT p.id, p.partner_organization_id, o.name FROM partnership p JOIN organization o ON o.id = p.partner_organization_id WHERE p.host_organization_id = $1 AND o.slug = 'dodi-world'`, [host.id])).rows[0]
  const dodi = deal.partner_organization_id
  // The cruise: Dodi World's, outdoors, 14:00 and 10:00, GH₵263 a person (the partner gets GH₵200)
  const cruise = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, lat, lng, outdoors, weather_rain_mm, weather_wind_kmh)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Weather check cruise', 'per_person', 20000, 26300, 'instant', 'published', true, true, current_date, 120, 6.2546, 0.0839, true, 2, 30) RETURNING id`, [host.id, dodi, deal.id, WX])).rows[0].id
  // The room: Senchi's own, GH₵600 a night, four rooms
  const room = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'stay_night', 'Weather check room', 'night', 60000, 2, 'instant', 'published', true, true, current_date) RETURNING id`, [host.id, STAY])).rows[0].id
  // The indoor class: Senchi's own, GH₵100 a person, at 14:00
  const klass = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, outdoors)
    VALUES (gen_random_uuid(), $1, $1, $2, 'meal', 'Weather check cooking class', 'per_person', 10000, 'instant', 'published', true, true, current_date, 90, false) RETURNING id`, [host.id, SWAP])).rows[0].id
  productIds.push(cruise, room, klass)
  for (const [id, times, cap] of [[cruise, '{10:00,14:00}', 6], [room, '{14:00}', 4], [klass, '{14:00}', 6]]) {
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, $4, current_date)`, [host.id, id, times, cap])
  }

  console.log('== A: inside a two-night trip, the next day at the same price applies on the partner\'s yes')
  const dA = inDays(3)
  stormy.add(inDays(4))
  r = await book({ theme: 'anniversary-or-birthday', date: dA, guests: 2, nights: 2, stops: [STAY, { product: WX, day: 1 }], times: { [WX]: '14:00' } })
  const a = r.json
  check(r.status === 201, `booked: two nights and the cruise on day 1 at 14:00 (${r.status} ${r.text.slice(0, 80)})`)
  r = await offers(a, 1)
  check(r.status === 200 && /being paid/.test(r.json?.why ?? '') && !r.json.nextDay && !r.json.swaps.length, `while it's being paid nothing is offered (${r.status} ${r.json?.why})`)
  await payInFull(a)
  let v = await view(a)
  check(v.status === 'paid', `paid in full (${v.status})`)
  r = await offers(a, 1)
  check(r.status === 200 && /outdoor stops/.test(r.json?.why ?? ''), `under the line nothing is offered (${r.json?.why})`)
  await stormOn(a.code, WX)
  r = await offers(a, 1)
  const oa = r.json
  check(r.status === 200 && !oa.why && oa.nextDay?.toDate === inDays(5) && oa.nextDay.toTime === '14:00' && oa.nextDay.extraNight === false && oa.nextDay.differencePesewas === 0 && oa.nextDay.rainMm === 0, `the next day: ${inDays(5)} 14:00, dry, no extra night, the same price (${JSON.stringify(oa?.nextDay)})`)
  check(oa.nextDay?.suppliers?.length === 1 && oa.nextDay.suppliers[0] === deal.name, `only ${deal.name} must say yes (${oa.nextDay?.suppliers})`)
  // Inside 7 days the launch terms keep the cruise's price, so the class is added in full (D261: added price − the terms' refund)
  const swA = oa.swaps?.find(s => s.product === SWAP)
  check(swA?.supplier === host.name && swA.pricePesewas === 20000 && swA.refundPesewas === 0 && swA.differencePesewas === 20000, `the indoor class is a swap: GH₵200, nothing back for the cruise 4 days out, GH₵200 more (${JSON.stringify(swA)})`)
  r = await admin('GET', `/api/bookings/${a.code}/weather-change?token=nope-nope-nope&product=${WX}&day=1`)
  check(r.status === 404, `a wrong token → 404 (${r.status})`)
  r = await ask(a, 1, { kind: 'next_day' }, 'nope-nope-nope')
  check(r.status === 404, `asking with a wrong token → 404 (${r.status})`)
  r = await ask(a, 1, { kind: 'swap', swap: 'not-on-offer' })
  check(r.status === 409, `a swap not on offer → 409 (${r.status} ${r.text.slice(0, 60)})`)
  r = await ask(a, 1, { kind: 'next_day', amountPesewas: 1 })
  check(r.status === 200 && r.json?.asked === true && r.json.differencePesewas === 0, `asked for the next day; an amount sent is ignored (${r.status} ${r.text.slice(0, 80)})`)
  r = await ask(a, 1, { kind: 'next_day' })
  check(r.status === 409 && /already asked/.test(r.text), `a second ask → 409 (${r.status})`)
  r = await admin('POST', `/api/bookings/${a.code}/weather`, { token: a.token, product: WX, day: 1, to: '10:00' }, `10.95.0.${++ip}`)
  check(r.status === 409, `a same-day move while a change waits → 409 (${r.status})`)
  r = await admin('GET', `/api/host/senchi/bookings/${a.code}/move?date=${inDays(20)}`)
  check(r.status === 409 && /weather change is waiting/.test(r.text), `staff can't change the date while it waits (${r.status})`)
  let ca = await change(a.code)
  check(ca.status === 'asked' && (await db.query(`SELECT count(*)::int AS n FROM hold WHERE weather_change_id = $1`, [ca.id])).rows[0].n === 0, 'nothing held while it waits for the yes')
  const before = { old: await slotUse(cruise, inDays(4), '14:00'), next: await slotUse(cruise, inDays(5), '14:00') }
  r = await record(a, ca, randomUUID(), 'yes')
  check(r.status === 404, `an answer for someone who isn't asked → 404 (${r.status})`)
  r = await record(a, ca, dodi, 'yes')
  ca = await change(a.code)
  v = await view(a)
  const la = v.lines.find(l => l.product === WX)
  check(r.status === 200 && ca.status === 'applied' && la.date === inDays(5) && la.day === 2 && la.startTime === '14:00', `applied at once: the cruise on ${la?.date}, day 2 (${r.status} ${ca.status})`)
  check(v.totalPesewas === (await db.query(`SELECT total_before_pesewas AS t FROM weather_change WHERE id = $1`, [ca.id])).rows[0].t && v.status === 'paid', `the same total, still paid (${v.totalPesewas} ${v.status})`)
  const after = { old: await slotUse(cruise, inDays(4), '14:00'), next: await slotUse(cruise, inDays(5), '14:00') }
  check(after.old.booked === before.old.booked - 2 && after.next.booked === before.next.booked + 2 && after.next.held === 0, `the two places moved a day (${JSON.stringify(before)} → ${JSON.stringify(after)})`)
  r = await offers(a, 2)
  check(r.status === 200 && !!r.json?.why, `once moved it's not offered again (${r.json?.why})`)

  console.log('== B: on a last day, one more night at the stay: both say yes, the guest pays, the server applies it')
  const dB = inDays(5)
  stormy.add(inDays(6))
  r = await book({ theme: 'anniversary-or-birthday', date: dB, guests: 2, nights: 1, stops: [STAY, { product: WX, day: 1 }], times: { [WX]: '14:00' } })
  const bb = r.json
  await payInFull(bb)
  await stormOn(bb.code, WX)
  v = await view(bb)
  const totalB = v.totalPesewas
  // One room only for this part, so the guest's own places can't make their extra night full (#274)
  const rooms = async (n) => {
    await db.query(`UPDATE schedule_rule SET capacity_per_slot = $2 WHERE product_id = $1`, [room, n])
    await db.query(`UPDATE slot SET capacity = $2 WHERE product_id = $1`, [room, n])
  }
  await rooms(1)
  // The room now takes two nights or more: that's for arrivals, so the guest already there can still have one more (#209)
  await db.query(`UPDATE product SET min_nights = 2 WHERE slug = $1`, [STAY])
  r = await offers(bb, 1)
  await db.query(`UPDATE product SET min_nights = 1 WHERE slug = $1`, [STAY])
  const ob = r.json
  check(r.status === 200 && ob.nextDay?.extraNight === true && ob.nextDay.toDate === inDays(7) && ob.nextDay.differencePesewas === 60000 && ob.nextDay.stayLabel, `the next day with one more night: GH₵600 more (${JSON.stringify(ob?.nextDay)} ${ob?.nextDayWhy} ${ob?.why})`)
  check(ob.nextDay?.suppliers?.length === 2 && ob.nextDay.suppliers.includes(deal.name) && ob.nextDay.suppliers.includes(host.name), `both ${deal.name} and ${host.name} must say yes (${ob.nextDay?.suppliers})`)
  r = await ask(bb, 1, { kind: 'next_day' })
  let cb = await change(bb.code)
  check(r.status === 200 && cb.extra_night === true && cb.difference_pesewas === 60000, `asked (${r.status})`)
  r = await record(bb, cb, dodi, 'yes')
  cb = await change(bb.code)
  check(r.status === 200 && r.json?.status === 'asked' && cb.status === 'asked' && cb.events.some(e => e.kind === 'answer'), `one yes: still waiting for the other (${r.json?.status})`)
  r = await record(bb, cb, dodi, 'yes')
  check(r.status === 409, `the same supplier can't answer twice (${r.status})`)
  const yesAt = Date.now()
  r = await record(bb, cb, host.id, 'yes')
  cb = await change(bb.code)
  const deadline = Math.min(yesAt + 24 * 3_600_000, Date.parse(`${inDays(7)}T12:00:00Z`), Date.parse(`${inDays(6)}T12:00:00Z`))
  check(r.status === 200 && cb.status === 'held' && cb.pay_pesewas === 60000 && Math.abs(new Date(cb.hold_until).getTime() - deadline) < 60_000, `every yes: held until ${cb.hold_until}, GH₵600 to pay (${r.json?.status})`)
  const heldRows = (await db.query(`SELECT h.status, s.on_date::text AS d, s.start_time FROM hold h JOIN slot s ON s.id = h.slot_id WHERE h.weather_change_id = $1 ORDER BY s.start_time`, [cb.id])).rows
  check(heldRows.length === 2 && heldRows.every(h => h.status === 'active') && heldRows.some(h => h.d === inDays(6) && h.start_time === '14:00') && heldRows.some(h => h.d === inDays(7) && h.start_time === '14:00'), `held: the room on ${inDays(6)} and the cruise on ${inDays(7)} (${JSON.stringify(heldRows)})`)
  v = await view(bb)
  check(v.totalPesewas === totalB && v.nights === 1 && v.lines.find(l => l.product === WX).date === inDays(6), 'nothing changed before payment')
  const wcView = v.weatherChanges?.find(c => c.status === 'held')
  check(wcView?.payPesewas === 60000 && !!wcView.holdUntil && wcView.suppliers.every(s => s.answer === 'yes') && !JSON.stringify(wcView).includes(dodi), 'the booking page shows the hold, its amount and the answers, no partner ids')
  const payPath = `/api/bookings/${bb.code}/weather-change/pay`
  r = await payStart(payPath, { token: 'nope-nope-nope', change: cb.id })
  check(r.status === 404, `paying with a wrong token → 404 (${r.status})`)
  r = await payStart(payPath, { token: bb.token, change: cb.id, amountPesewas: 100 })
  const ref1 = r.json?.reference
  check(r.status === 200 && r.json.amountPesewas === 60000 && paystack.state.inits.at(-1)?.amount === 60000, `the checkout is the change's GH₵600, whatever is sent (${r.status} ${r.json?.amountPesewas})`)
  r = await payStart(payPath, { token: bb.token, change: cb.id })
  check(r.status === 200 && r.json.reused === true && r.json.reference === ref1, 'a second tap reopens the same checkout')
  const st = await settle(ref1, 60000)
  cb = await change(bb.code)
  v = await view(bb)
  const night = v.lines.find(l => /one more night/.test(l.label))
  check(st?.state === 'processed' && /applied/.test(st.note) && cb.status === 'applied', `verified by the server: applied (${st?.note})`)
  check(v.nights === 2 && v.totalPesewas === totalB + 60000 && v.status === 'paid' && v.lines.find(l => l.product === WX).date === inDays(7) && night?.date === inDays(6) && night.amountPesewas === 60000 && night.status === 'accepted', `the trip is a day longer, one more night as its own line, GH₵600 more, paid (${v.nights}, ${v.totalPesewas}, ${night?.date})`)
  check((await slotUse(room, inDays(6), '14:00')).held === 0 && (await db.query(`SELECT count(*)::int AS n FROM hold WHERE weather_change_id = $1 AND status = 'converted'`, [cb.id])).rows[0].n === 2, 'its holds became booked places')
  await rooms(4)
  r = await payStart(payPath, { token: bb.token, change: cb.id })
  check(r.status === 409, `paying again → 409 (${r.status})`)

  console.log('== C: a day trip gets no next day; a cheaper indoor swap applies at once and the money goes back with two-step sign-in')
  const dC = inDays(2)
  r = await book({ theme: 'anniversary-or-birthday', date: dC, guests: 2, stops: [WX], times: { [WX]: '14:00' } })
  const c = r.json
  await payInFull(c)
  await stormOn(c.code, WX)
  // The cruise's own terms give everything back (so the swap's money shows)
  await db.query(`UPDATE booking_line l SET refund_tiers = '[{"minDaysBefore":0,"refundPercent":100}]' FROM booking b WHERE b.id = l.booking_id AND b.code = $1 AND l.product_slug = $2`, [c.code, WX])
  v = await view(c)
  const paidC = v.paidPesewas
  r = await offers(c, 0)
  const oc = r.json
  const sw = oc.swaps?.find(s => s.product === SWAP)
  check(r.status === 200 && oc.nextDay === null && /day trip/.test(oc.nextDayWhy ?? ''), `a day trip: no next day (${oc.nextDayWhy})`)
  check(sw?.pricePesewas === 20000 && sw.refundPesewas === 52600 && sw.differencePesewas === -32600, `the class: GH₵200, the cruise's GH₵526 back, GH₵326 less (${JSON.stringify(sw)})`)
  r = await ask(c, 0, { kind: 'swap', swap: SWAP })
  let cc = await change(c.code)
  r = await record(c, cc, host.id, 'yes')
  cc = await change(c.code)
  v = await view(c)
  check(r.status === 200 && cc.status === 'applied' && cc.back_pesewas === 32600 && v.totalPesewas === 20000 && v.status === 'paid', `applied at once: GH₵200 total, GH₵326 owed back (${cc.status}, ${cc.back_pesewas}, ${v.totalPesewas})`)
  const lc = (await db.query(`SELECT l.product_slug, l.status, l.swapped_at IS NOT NULL AS swapped, l.amount_pesewas FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.created_at`, [c.code])).rows
  check(lc.length === 2 && lc[0].product_slug === WX && lc[0].status === 'cancelled' && lc[0].swapped && lc[1].product_slug === SWAP && lc[1].status === 'accepted' && lc[1].amount_pesewas === 20000, `the cruise cancelled as swapped, the class accepted (${JSON.stringify(lc)})`)
  check((await slotUse(cruise, dC, '14:00')).booked === 0 && (await slotUse(klass, dC, '14:00')).booked === 2, 'the places moved from the cruise to the class')
  check(v.paidPesewas === paidC && !(await db.query(`SELECT 1 FROM payment_refund WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [c.code])).rows.length, 'nothing sent back on its own')
  const refundPath = `/api/host/senchi/bookings/${c.code}/weather-changes/${cc.id}/refund`
  twoStepWas = (await db.query(`SELECT two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])).rows[0].two_factor_enabled
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
  r = await admin('POST', refundPath, { confirm: true })
  check(r.status === 403 && /Two-step/.test(r.text), `without two-step sign-in → 403 (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  r = await admin('POST', refundPath, {})
  check(r.status === 400, `without confirm → 400 (${r.status})`)
  r = await admin('POST', refundPath, { confirm: true })
  const refunds = (await db.query(`SELECT amount_pesewas, reason, status FROM payment_refund WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [c.code])).rows
  check(r.status === 200 && r.json?.amountPesewas === 32600 && refunds.length === 1 && refunds[0].amount_pesewas === 32600 && paystack.state.refunds.at(-1)?.amount === 32600, `sent: GH₵326, once, to Paystack (${r.status} ${JSON.stringify(refunds)})`)
  r = await admin('POST', refundPath, { confirm: true })
  check(r.status === 409, `sending again → 409 (${r.status})`)
  // The same refund again, as if new, with Paystack's answer lost (#752): pending, raised, never sent twice
  await db.query(`DELETE FROM payment_refund WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [c.code])
  await db.query(`UPDATE weather_change SET refund_sent_at = null WHERE id = $1`, [cc.id])
  let askedLost = paystack.state.refunds.length
  paystack.state.refundLost = true
  r = await admin('POST', refundPath, { confirm: true })
  paystack.state.refundLost = false
  let lostRows = await refundRows(c.code)
  check(r.status === 200 && r.json?.refundsUnclear?.length === 1 && !r.json.refundsNotStarted.length && lostRows.length === 1 && lostRows[0].status === 'pending', `no clear answer: reported so, and it stays pending (${r.status} ${JSON.stringify(lostRows)})`)
  let raised = await raisedFor(c.code)
  check(raised.length === 1 && raised[0].dedupe_key === `refund_unsent:${lostRows[0].id}` && !/refused/.test(raised[0].detail), `raised once for a person, not as refused (${raised.map(x => x.dedupe_key.split(':')[0])})`)
  r = await admin('POST', refundPath, { confirm: true })
  check(r.status === 409 && paystack.state.refunds.length - askedLost === 1, `it can't be sent again (${r.status}, Paystack asked ${paystack.state.refunds.length - askedLost} time(s))`)
  // The payout list reads a swapped stop as a late cancellation from the day of the swap, at the rate it was booked at (D84)
  const gone = (await db.query(`SELECT l.swapped_at::date::text AS d, l.unit_net_pesewas AS net, l.supplier_organization_id AS partner FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.product_slug = $2`, [c.code, WX])).rows[0]
  check(gone.d === inDays(0) && gone.net === 20000 && gone.partner === dodi, `the swapped cruise keeps Dodi World's rate and the day of the swap for the payout list (${JSON.stringify(gone)})`)

  console.log('== L: 30 pesewas owed back: GH₵1 goes, and nobody pays the other 70, a later cancellation included (#981, D390)')
  const staffChange = async code => (await admin('GET', `/api/host/senchi/bookings/${code}`)).json
  const goesBack = async (code) => {
    for (const x of (await db.query(`SELECT p.reference, f.amount_pesewas + f.rounded_up_pesewas AS amount FROM payment_refund f JOIN payment p ON p.id = f.payment_id JOIN booking b ON b.id = f.booking_id WHERE b.code = $1 AND f.status = 'pending' AND f.paystack_refund_id IS NOT NULL`, [code])).rows) {
      eventKeys.push((await refundNotice(H, sk, db, 'refund.processed', { reference: x.reference, amount: x.amount })).key)
    }
  }
  await db.query('UPDATE product SET guest_price_pesewas = 26285 WHERE id = $1', [klass])
  try {
    r = await book({ theme: 'anniversary-or-birthday', date: inDays(8), guests: 2, stops: [WX], times: { [WX]: '14:00' } })
    const l = r.json
    await payInFull(l)
    if ((await view(l)).status !== 'paid') await payInFull(l)
    await stormOn(l.code, WX)
    await db.query(`UPDATE booking_line l SET refund_tiers = '[{"minDaysBefore":0,"refundPercent":100}]' FROM booking b WHERE b.id = l.booking_id AND b.code = $1`, [l.code])
    r = await ask(l, 0, { kind: 'swap', swap: SWAP })
    let lch = await change(l.code)
    if (lch) await record(l, lch, host.id, 'yes')
    lch = await change(l.code)
    let sl = await staffChange(l.code)
    check(lch?.status === 'applied' && lch.back_pesewas === 30 && sl.staffWeatherChanges[0].sends?.sendsPesewas === 100 && sl.staffWeatherChanges[0].sends.byHandPesewas === 0, `0.30 owed back; the button says 1.00 goes (${lch?.status}, ${lch?.back_pesewas}, ${JSON.stringify(sl.staffWeatherChanges?.[0]?.sends)})`)
    r = await admin('POST', `/api/host/senchi/bookings/${l.code}/weather-changes/${lch.id}/refund`, { confirm: true })
    sl = await staffChange(l.code)
    check(r.status === 200 && paystack.state.refunds.at(-1)?.amount === 100 && sl.onItsWayPesewas === 100, `1.00 is sent, and shown on its way (${r.status}, ${paystack.state.refunds.at(-1)?.amount}, ${sl.onItsWayPesewas})`)
    await goesBack(l.code)
    v = await view(l)
    check(v.status === 'paid' && v.netPesewas === 52570 && v.refundedPesewas === 100, `the trip stays paid at 525.70, and the guest sees 1.00 refunded (${v.status}, ${v.netPesewas}, ${v.refundedPesewas})`)
    const ends = why => admin('GET', `/api/host/senchi/bookings/${l.code}/cancel?why=${why}`)
    r = await ends('guest')
    check(r.json?.keptPesewas === 26285 && r.json?.refundPesewas === 26285, `cancelled at half back: half of 525.70, not 0.70 less (${r.json?.keptPesewas}, ${r.json?.refundPesewas})`)
    r = await ends('full_refund')
    check(r.json?.refundPesewas === 52500, `a full refund is all that is left at Paystack (${r.json?.refundPesewas})`)
    r = await admin('POST', `/api/host/senchi/bookings/${l.code}/cancel`, { why: 'full_refund', expectRefundPesewas: 52500, reason: 'Weather check' })
    await goesBack(l.code)
    v = await view(l)
    check(r.status === 200 && v.status === 'refunded' && v.netPesewas === 0 && v.refundedPesewas === 52600, `and it ends refunded, with nothing kept (${r.status}, ${v.status}, ${v.netPesewas}, ${v.refundedPesewas})`)
  }
  finally { await db.query('UPDATE product SET guest_price_pesewas = 10000 WHERE id = $1', [klass]) }

  console.log('== D: one no ends it; not paid in time ends it, and a payment after that goes back in full')
  const dD = inDays(7)
  stormy.add(inDays(8))
  r = await book({ theme: 'anniversary-or-birthday', date: dD, guests: 2, nights: 1, stops: [STAY, { product: WX, day: 1 }], times: { [WX]: '14:00' } })
  const d = r.json
  await payInFull(d)
  await stormOn(d.code, WX)
  r = await ask(d, 1, { kind: 'next_day' })
  let cd = await change(d.code)
  r = await record(d, cd, host.id, 'no')
  cd = await change(d.code)
  check(r.status === 200 && cd.status === 'declined' && (await view(d)).nights === 1, `a no: declined, nothing changed (${cd.status})`)
  r = await ask(d, 1, { kind: 'next_day' })
  cd = await change(d.code)
  check(r.status === 200 && cd.status === 'asked', `another can be asked after a no (${r.status})`)
  // The minute job tells each supplier once: Dodi World (no login here) and Senchi's own room, both through Senchi's staff by email
  await minuteJob()
  const toldAsk = (await db.query(`SELECT details FROM audit_log WHERE action = 'partner.change_told' AND target_id = $1`, [d.code])).rows
  cd = await change(d.code)
  check(toldAsk.length === 1 && !!cd.notified_at && /stop staff email (held|sent|not_configured)/.test(toldAsk[0].details) && /stay staff email (held|sent|not_configured)/.test(toldAsk[0].details), `each supplier told once, through the outbox (${toldAsk[0]?.details})`)
  await minuteJob()
  check((await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'partner.change_told' AND target_id = $1`, [d.code])).rows[0].n === 1, 'a second run tells no one again')
  await record(d, cd, dodi, 'yes')
  await record(d, cd, host.id, 'yes')
  cd = await change(d.code)
  r = await payStart(`/api/bookings/${d.code}/weather-change/pay`, { token: d.token, change: cd.id })
  const lateRef = r.json?.reference
  check(cd.status === 'held' && r.status === 200, `held, checkout opened (${cd.status})`)
  await db.query(`UPDATE weather_change SET hold_until = now() - interval '1 minute' WHERE id = $1`, [cd.id])
  await db.query(`UPDATE hold SET expires_at = now() - interval '1 minute' WHERE weather_change_id = $1`, [cd.id])
  await minuteJob()
  cd = await change(d.code)
  check(cd.status === 'ended' && cd.ended_reason === 'unpaid' && (await db.query(`SELECT count(*)::int AS n FROM hold WHERE weather_change_id = $1 AND status = 'active'`, [cd.id])).rows[0].n === 0, `not paid in time: ended by the minute job, its holds gone (${cd.status} ${cd.ended_reason})`)
  check((await slotUse(room, inDays(8), '14:00')).held === 0, 'the room\'s held count is back')
  r = await payStart(`/api/bookings/${d.code}/weather-change/pay`, { token: d.token, change: cd.id })
  check(r.status === 409 && /run out/.test(r.text), `paying after the deadline → 409 (${r.status})`)
  const late = await settle(lateRef, 60000, new Date().toISOString())
  v = await view(d)
  const back = (await db.query(`SELECT r.amount_pesewas, r.reason FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1`, [lateRef])).rows
  check(/refund/.test(late?.note ?? '') && back.length === 1 && back[0].amount_pesewas === 60000 && back[0].reason === 'late_payment' && v.nights === 1 && v.lines.find(l => l.product === WX).date === inDays(8), `a payment after the deadline: refunded in full, the plan as it was (${late?.note}; ${JSON.stringify(back)})`)

  console.log('== E: a second payment for one change goes back; paid after the deadline goes back; paid in time but verified late applies')
  const heldChange = async (date) => {
    stormy.add(inDays(date + 1))
    const bk = (await book({ theme: 'anniversary-or-birthday', date: inDays(date), guests: 2, nights: 1, stops: [STAY, { product: WX, day: 1 }], times: { [WX]: '14:00' } })).json
    await payInFull(bk)
    await stormOn(bk.code, WX)
    const asked = await ask(bk, 1, { kind: 'next_day' })
    if (asked.status !== 200) throw new Error(`asking on ${inDays(date)} failed: ${asked.status} ${asked.text.slice(0, 160)}`)
    let ch = await change(bk.code)
    await record(bk, ch, dodi, 'yes')
    await record(bk, ch, host.id, 'yes')
    ch = await change(bk.code)
    return { bk, ch }
  }
  const e1 = await heldChange(8)
  const pathE = `/api/bookings/${e1.bk.code}/weather-change/pay`
  const first = (await payStart(pathE, { token: e1.bk.token, change: e1.ch.id })).json
  // After 30 minutes a second tap opens a new checkout; both get paid at Paystack
  await db.query(`UPDATE payment SET created_at = now() - interval '31 minutes' WHERE reference = $1`, [first.reference])
  const second = (await payStart(pathE, { token: e1.bk.token, change: e1.ch.id })).json
  check(second?.reference && second.reference !== first.reference, `a new checkout after 30 minutes (${first.reference} → ${second?.reference})`)
  const totalE = (await view(e1.bk)).totalPesewas
  // The first was paid first at Paystack, but its notice comes in second: the second applied it, so the first goes back
  const s2 = await settle(second.reference, 60000, new Date().toISOString())
  const s1 = await settle(first.reference, 60000, new Date(Date.now() - 120_000).toISOString())
  const refundedE = (await db.query(`SELECT p.reference, r.amount_pesewas FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = ANY($1)`, [[first.reference, second.reference]])).rows
  v = await view(e1.bk)
  check(/applied/.test(s2?.note) && /refund/.test(s1?.note) && refundedE.length === 1 && refundedE[0].reference === first.reference && refundedE[0].amount_pesewas === 60000 && v.totalPesewas === totalE + 60000, `the one that applied it is kept, the other refunded in full, the total up once (${s2?.note}; ${s1?.note}; ${JSON.stringify(refundedE)})`)
  const e2 = await heldChange(9)
  const late2 = (await payStart(`/api/bookings/${e2.bk.code}/weather-change/pay`, { token: e2.bk.token, change: e2.ch.id })).json
  await db.query(`UPDATE weather_change SET hold_until = now() - interval '1 minute' WHERE id = $1`, [e2.ch.id])
  const s3 = await settle(late2.reference, 60000, new Date().toISOString())
  // The server's own minute job may end it unpaid meanwhile (its deadline is past): either way it isn't applied
  const c3 = await change(e2.bk.code)
  check(/refund/.test(s3?.note) && (c3.status === 'held' || (c3.status === 'ended' && c3.ended_reason === 'unpaid')) && (await view(e2.bk)).nights === 1, `paid at Paystack after the deadline: not applied, refunded (${s3?.note}; ${c3.status})`)
  const e3 = await heldChange(11)
  const inTime = (await payStart(`/api/bookings/${e3.bk.code}/weather-change/pay`, { token: e3.bk.token, change: e3.ch.id })).json
  const paidAt = new Date(Date.now() - 60_000).toISOString()
  await db.query(`UPDATE weather_change SET hold_until = now() - interval '30 seconds' WHERE id = $1`, [e3.ch.id])
  await db.query(`UPDATE hold SET expires_at = now() - interval '30 seconds' WHERE weather_change_id = $1`, [e3.ch.id])
  await minuteJob()
  check((await change(e3.bk.code)).ended_reason === 'unpaid', 'the minute job ended it unpaid')
  const s4 = await settle(inTime.reference, 60000, paidAt)
  check(/applied/.test(s4?.note) && (await change(e3.bk.code)).status === 'applied' && (await view(e3.bk)).nights === 2, `paid at Paystack before the deadline, verified after the job ended it: applied, its places still free (${s4?.note})`)

  console.log('== M: two stops of the last day, one more night: added once, with one room (#901, D397)')
  {
    // A walk at 10:00, outdoors, Dodi World's too, and a stay with a single room, both this section's own
    const WALK = `test-wxc-walk-${RUN}`
    const HUT = `test-wxc-hut-${RUN}`
    const walk = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, lat, lng, outdoors, weather_rain_mm, weather_wind_kmh)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Weather check walk', 'per_person', 10000, 13200, 'instant', 'published', true, true, current_date, 60, 6.2546, 0.0839, true, 2, 30) RETURNING id`, [host.id, dodi, deal.id, WALK])).rows[0].id
    const hut = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $1, $2, 'stay_night', 'Weather check hut', 'night', 60000, 2, 'instant', 'published', true, true, current_date) RETURNING id`, [host.id, HUT])).rows[0].id
    productIds.push(walk, hut)
    for (const [id, times, cap] of [[walk, '{10:00}', 6], [hut, '{14:00}', 1]]) {
      await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, $4, current_date)`, [host.id, id, times, cap])
    }
    /** A one-night trip from day `d` in the hut, paid, with the cruise and the walk on its last day, both in the rain */
    const twoStops = async (d, first = WX, second = WALK) => {
      const made = await book({ theme: 'anniversary-or-birthday', date: inDays(d), guests: 2, nights: 1, stops: [HUT, { product: first, day: 1 }, { product: second, day: 1 }], times: { [first]: '14:00', [second]: '10:00' } })
      if (made.status !== 201) throw new Error(`booking the two stops returned ${made.status} ${made.text.slice(0, 160)}`)
      await payInFull(made.json)
      for (const x of [first, second]) await stormOn(made.json.code, x)
      return made.json
    }
    const changesOf = async code => (await db.query(`SELECT c.*, l.product_slug FROM weather_change c JOIN booking b ON b.id = c.booking_id JOIN booking_line l ON l.id = c.line_id WHERE b.code = $1 ORDER BY c.asked_at`, [code])).rows
    const changeOf = async (code, slug) => (await changesOf(code)).findLast(c => c.product_slug === slug)
    /** Every supplier of a change says yes */
    const allYes = async (b, slug) => {
      const c = await changeOf(b.code, slug)
      for (const id of new Set(c.suppliers.map(x => x.organizationId))) await record(b, c, id, 'yes')
      return changeOf(b.code, slug)
    }
    const nightsSold = async code => (await db.query(`SELECT s.on_date::text AS d, sum(h.quantity)::int AS n FROM hold h JOIN slot s ON s.id = h.slot_id JOIN booking b ON b.id = h.booking_id WHERE b.code = $1 AND s.product_id = $2 AND h.status IN ('active', 'converted') GROUP BY 1 ORDER BY 1`, [code, hut])).rows.map(x => `${x.d}:${x.n}`).join()

    const m1 = await twoStops(5)
    const was = (await view(m1)).totalPesewas
    r = await ask(m1, 1, { kind: 'next_day' })
    check(r.status === 200 && r.json.differencePesewas === 60000, `the cruise asks for the next day, with one more night (${r.status} ${r.json?.differencePesewas})`)
    r = await offers(m1, 1, WALK)
    check(r.status === 200 && r.json.nextDay === null && r.json.nextDayWaits === true && r.json.nextDayWhy === 'One more night is already asked for with Weather check cruise. Once that\'s settled, I can ask to move this one too, if there\'s still time.', `the walk isn't offered a second one, and the page says why (${JSON.stringify(r.json?.nextDay)?.slice(0, 90)} ${r.json?.nextDayWhy})`)
    r = await ask(m1, 1, { kind: 'next_day' }, m1.token, WALK)
    check(r.status === 409 && (await changesOf(m1.code)).length === 1, `nor can it be asked for (${r.status} ${r.json?.statusMessage ?? r.text.slice(0, 80)})`)
    const c1 = await allYes(m1, WX)
    check(c1.status === 'held' && await nightsSold(m1.code) === `${inDays(5)}:1,${inDays(6)}:1`, `every yes: the hut's one room is held for the second night (${c1.status}; ${await nightsSold(m1.code)})`)
    r = await offers(m1, 1, WALK)
    check(r.json?.nextDay === null && r.json.nextDayWaits === true, 'while it is held and unpaid the walk still waits')
    const pay1 = (await payStart(`/api/bookings/${m1.code}/weather-change/pay`, { token: m1.token, change: c1.id })).json
    await settle(pay1.reference, 60000)
    let vm = await view(m1)
    check(vm.nights === 2 && vm.totalPesewas === was + 60000, `paid: two nights, GH₵600 more (${vm.nights}, ${vm.totalPesewas - was})`)
    r = await offers(m1, 1, WALK)
    check(r.json?.nextDay?.toDate === inDays(7) && r.json.nextDay.extraNight === false && r.json.nextDay.differencePesewas === 0 && r.json.nextDayWaits === false, `now the walk can follow, inside the longer trip, at no cost (${JSON.stringify(r.json?.nextDay)?.slice(0, 160)} ${r.json?.nextDayWhy})`)
    await ask(m1, 1, { kind: 'next_day' }, m1.token, WALK)
    const c2 = await allYes(m1, WALK)
    vm = await view(m1)
    const onDay = slug => vm.lines.find(l => l.product === slug)?.date
    check(c2.status === 'applied' && onDay(WX) === inDays(7) && onDay(WALK) === inDays(7) && vm.nights === 2 && vm.totalPesewas === was + 60000 && await nightsSold(m1.code) === `${inDays(5)}:1,${inDays(6)}:1`, `both stops on ${inDays(7)}, two nights, each night booked once, paid for once (${c2.status}; ${onDay(WX)}, ${onDay(WALK)}; ${vm.nights} nights; +${vm.totalPesewas - was}; ${await nightsSold(m1.code)})`)

    const m2 = await twoStops(9)
    const both = await Promise.all([ask(m2, 1, { kind: 'next_day' }), ask(m2, 1, { kind: 'next_day' }, m2.token, WALK)])
    const rows2 = await changesOf(m2.code)
    check(both.map(x => x.status).sort().join() === '200,409' && rows2.filter(c => c.extra_night).length === 1, `asked at the same moment: one is taken (${both.map(x => x.status)}; ${rows2.length} asked)`)

    // Paid in time, but verified only after the other stop's change had added the night. Two rooms here, so there is one it could wrongly take
    await db.query(`UPDATE schedule_rule SET capacity_per_slot = 2 WHERE product_id = $1`, [hut])
    await db.query(`UPDATE slot SET capacity = 2 WHERE product_id = $1`, [hut])
    const m3 = await twoStops(13)
    await ask(m3, 1, { kind: 'next_day' })
    const slow = await allYes(m3, WX)
    const slowPay = (await payStart(`/api/bookings/${m3.code}/weather-change/pay`, { token: m3.token, change: slow.id })).json
    const paidAt = new Date(Date.now() - 60_000).toISOString()
    await db.query(`UPDATE weather_change SET hold_until = now() - interval '30 seconds' WHERE id = $1`, [slow.id])
    await db.query(`UPDATE hold SET expires_at = now() - interval '30 seconds' WHERE weather_change_id = $1`, [slow.id])
    await minuteJob()
    check((await changeOf(m3.code, WX)).ended_reason === 'unpaid', 'the first one\'s time ran out')
    const total3 = (await view(m3)).totalPesewas
    r = await ask(m3, 1, { kind: 'next_day' }, m3.token, WALK)
    const other = await allYes(m3, WALK)
    const otherPay = (await payStart(`/api/bookings/${m3.code}/weather-change/pay`, { token: m3.token, change: other.id })).json
    await settle(otherPay.reference, 60000)
    const st3 = await settle(slowPay.reference, 60000, paidAt)
    vm = await view(m3)
    const back3 = (await db.query(`SELECT p.reference, f.amount_pesewas FROM payment_refund f JOIN payment p ON p.id = f.payment_id JOIN booking b ON b.id = f.booking_id WHERE b.code = $1`, [m3.code])).rows
    check(r.status === 200 && vm.nights === 2 && vm.totalPesewas === total3 + 60000 && await nightsSold(m3.code) === `${inDays(13)}:1,${inDays(14)}:1`, `the walk added the night; the cruise's late notice adds no second one (${vm.nights} nights; +${vm.totalPesewas - total3}; ${await nightsSold(m3.code)}; ${st3?.note})`)
    check(back3.length === 1 && back3[0].reference === slowPay.reference && back3[0].amount_pesewas === 60000 && (await changeOf(m3.code, WX)).status === 'ended', `and its GH₵600 goes back in full (${JSON.stringify(back3)})`)

    // The other way round: the late notice adds the night while the other stop's change is held and its guest at Paystack
    // On the same dates as the one before, so a third room
    await db.query(`UPDATE schedule_rule SET capacity_per_slot = 3 WHERE product_id = $1`, [hut])
    await db.query(`UPDATE slot SET capacity = 3 WHERE product_id = $1`, [hut])
    const m4 = await twoStops(13)
    const asks4 = async (...with_) => {
      const got = await ask(m4, 1, { kind: 'next_day' }, ...with_)
      if (got.status !== 200) throw new Error(`asking for the next day returned ${got.status}: ${got.text.slice(0, 160)}`)
    }
    await asks4()
    const first4 = await allYes(m4, WX)
    const firstPay = (await payStart(`/api/bookings/${m4.code}/weather-change/pay`, { token: m4.token, change: first4.id })).json
    const paidAt4 = new Date(Date.now() - 60_000).toISOString()
    await db.query(`UPDATE weather_change SET hold_until = now() - interval '30 seconds' WHERE id = $1`, [first4.id])
    await db.query(`UPDATE hold SET expires_at = now() - interval '30 seconds' WHERE weather_change_id = $1`, [first4.id])
    await minuteJob()
    const total4 = (await view(m4)).totalPesewas
    await asks4(m4.token, WALK)
    const second4 = await allYes(m4, WALK)
    const secondPay = (await payStart(`/api/bookings/${m4.code}/weather-change/pay`, { token: m4.token, change: second4.id })).json
    await settle(firstPay.reference, 60000, paidAt4)
    vm = await view(m4)
    const ended4 = await changeOf(m4.code, WALK)
    check(second4.status === 'held' && vm.nights === 2 && ended4.status === 'ended' && ended4.events.at(-1).why === 'night_added' && await nightsSold(m4.code) === `${inDays(13)}:1,${inDays(14)}:1`, `the cruise's late notice adds the night, and the walk's change, held for one of its own, ends with its room back (${second4.status}, then ${ended4.status} ${ended4.events.at(-1).why}; ${vm.nights} nights; ${await nightsSold(m4.code)})`)
    r = await payStart(`/api/bookings/${m4.code}/weather-change/pay`, { token: m4.token, change: second4.id })
    check(r.status === 409, `nothing more is charged for it (${r.status})`)
    await settle(secondPay.reference, 60000)
    vm = await view(m4)
    const back4 = (await db.query(`SELECT p.reference, f.amount_pesewas FROM payment_refund f JOIN payment p ON p.id = f.payment_id JOIN booking b ON b.id = f.booking_id WHERE b.code = $1`, [m4.code])).rows
    check(vm.nights === 2 && vm.totalPesewas === total4 + 60000 && back4.length === 1 && back4[0].reference === secondPay.reference && back4[0].amount_pesewas === 60000, `the guest who was at Paystack for it gets it all back (${vm.nights} nights; +${vm.totalPesewas - total4}; ${JSON.stringify(back4)})`)
    r = await offers(m4, 1, WALK)
    check(r.json?.nextDay?.extraNight === false && r.json.nextDay.differencePesewas === 0, `and the walk can follow at no cost (${JSON.stringify(r.json?.nextDay)?.slice(0, 120)} ${r.json?.nextDayWhy})`)

    // Both at once (#1008, D463), with one room again: one change, one night, one price, one yes from each
    console.log('== N: both stops asked for together, with the one more night (#1008, D463)')
    // Its own two stops, both Dodi World's, so its places are only its own
    const SAIL = `test-wxc-sail-${RUN}`
    const HIKE = `test-wxc-hike-${RUN}`
    const outdoors = {}
    for (const [slug, name, time] of [[SAIL, 'Weather check sail', '14:00'], [HIKE, 'Weather check hike', '10:00']]) {
      outdoors[slug] = (await db.query(`
        INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, lat, lng, outdoors, weather_rain_mm, weather_wind_kmh)
        VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', 10000, 13200, 'instant', 'published', true, true, current_date, 60, 6.2546, 0.0839, true, 2, 30) RETURNING id`, [host.id, dodi, deal.id, slug, name])).rows[0].id
      productIds.push(outdoors[slug])
      await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, 6, current_date)`, [host.id, outdoors[slug], `{${time}}`])
    }
    const [sail, hike] = [outdoors[SAIL], outdoors[HIKE]]
    const n1 = await twoStops(9, SAIL, HIKE)
    const { totalPesewas: wasN, status: statusN } = await view(n1)
    await offers(n1, 1, SAIL)
    // The next night has a single room
    await db.query(`UPDATE slot SET capacity = 1 WHERE product_id = $1 AND on_date = $2`, [hut, inDays(10)])
    r = await offers(n1, 1, SAIL)
    const t1 = r.json?.nextDay?.together
    check(r.json?.nextDay?.differencePesewas === 60000 && t1?.stops.length === 1 && t1.stops[0].label === 'Weather check hike' && t1.stops[0].toTime === '10:00' && t1.differencePesewas === 60000 && t1.suppliers.length === 2, `the sail's card offers both, for the one night's GH₵600 (${JSON.stringify(t1)?.slice(0, 200)} ${r.json?.nextDayWhy})`)
    check((await offers(n1, 1, HIKE)).json?.nextDay?.together?.stops[0]?.label === 'Weather check sail', 'and so does the hike\'s')
    await db.query(`UPDATE booking_line l SET weather_kept_at = now() FROM booking b WHERE b.id = l.booking_id AND b.code = $1 AND l.product_slug = $2`, [n1.code, HIKE])
    check((await offers(n1, 1, SAIL)).json?.nextDay?.together === null, 'a hike the guest chose to keep isn\'t taken along')
    await db.query(`UPDATE booking_line l SET weather_kept_at = null FROM booking b WHERE b.id = l.booking_id AND b.code = $1`, [n1.code])
    r = await ask(n1, 1, { kind: 'next_day', together: [HIKE, WX] }, n1.token, SAIL)
    check(r.status === 409 && /just changed/.test(r.text) && !(await changesOf(n1.code)).length, `other stops than the ones that can move now: asked to pick again, nothing asked (${r.status} ${r.json?.statusMessage})`)
    r = await ask(n1, 1, { kind: 'next_day', together: [HIKE] }, n1.token, SAIL)
    const cn = await changeOf(n1.code, SAIL)
    check(r.status === 200 && r.json.differencePesewas === 60000 && cn.suppliers.map(x => x.role).sort().join() === 'stay,stop' && cn.priced.also.length === 1, `asked once: Dodi World for both stops, Senchi for the night (${r.status} ${JSON.stringify(cn.suppliers.map(x => `${x.name} ${x.role}`))})`)
    r = await ask(n1, 1, { kind: 'next_day' }, n1.token, HIKE)
    check(r.status === 409 && /already asked/.test(r.text) && (await changesOf(n1.code)).length === 1, `the hike can't be asked for by itself meanwhile (${r.status} ${r.json?.statusMessage})`)
    r = await ask(n1, 1, { kind: 'swap', swap: SWAP }, n1.token, HIKE)
    check(r.status === 409 && /already asked/.test(r.text), `nor swapped (${r.status} ${r.json?.statusMessage})`)
    let vn = await view(n1)
    const hikeCard = vn.weatherChanges.find(c => c.product === HIKE)
    check(hikeCard?.with === 'Weather check sail' && hikeCard.id === cn.id && hikeCard.toTime === '10:00' && !vn.weatherOffers[`${HIKE}-1`], `the hike's card says it moves with the sail, and offers nothing (${JSON.stringify(hikeCard)?.slice(0, 140)})`)
    const heldN = await allYes(n1, SAIL)
    const usesN = async d => [(await slotUse(sail, inDays(d), '14:00')).held, (await slotUse(hike, inDays(d), '10:00')).held].join()
    check(heldN.status === 'held' && heldN.pay_pesewas === 60000 && await nightsSold(n1.code) === `${inDays(9)}:1,${inDays(10)}:1` && await usesN(11) === '2,2', `every yes: both stops and the hut's one room are held, for GH₵600 (${heldN.status}; ${await nightsSold(n1.code)}; ${await usesN(11)})`)
    const payN = (await payStart(`/api/bookings/${n1.code}/weather-change/pay`, { token: n1.token, change: heldN.id })).json
    await settle(payN.reference, 60000)
    vn = await view(n1)
    const dayN = slug => vn.lines.find(l => l.product === slug)?.date
    check(vn.nights === 2 && vn.totalPesewas === wasN + 60000 && vn.status === statusN && dayN(SAIL) === inDays(11) && dayN(HIKE) === inDays(11) && vn.lines.filter(l => l.product === HUT).length === 2, `paid: both on ${inDays(11)}, two nights, one night's price (${vn.nights}; +${vn.totalPesewas - wasN}; ${dayN(SAIL)}, ${dayN(HIKE)}; ${vn.status})`)
    check((await slotUse(sail, inDays(10), '14:00')).booked === 0 && (await slotUse(hike, inDays(10), '10:00')).booked === 0 && (await slotUse(sail, inDays(11), '14:00')).booked === 2 && (await slotUse(hike, inDays(11), '10:00')).booked === 2 && await usesN(11) === '0,0', 'the old day\'s places of both went back, and the new day\'s are booked')
    await stormOn(n1.code, HIKE)
    r = await offers(n1, 2, HIKE)
    check(r.json?.nextDay === null && /moved once/.test(r.json.nextDayWhy ?? ''), `the hike has had its one move too (${r.json?.nextDayWhy})`)

    const n2 = await twoStops(13, SAIL, HIKE)
    const wasN2 = await view(n2)
    // The hike's next departure is full: only the sail is offered
    check((await offers(n2, 1, SAIL)).json?.nextDay?.together?.stops.length === 1, 'with room for both, both are offered')
    const had = (await slotUse(hike, inDays(15), '10:00')).booked
    await db.query(`UPDATE slot SET booked = capacity WHERE product_id = $1 AND on_date = $2`, [hike, inDays(15)])
    r = await offers(n2, 1, SAIL)
    check((await slotUse(hike, inDays(15), '10:00')).booked === 6 && r.json?.nextDay?.differencePesewas === 60000 && r.json.nextDay.together === null, `the hike full the next day: only the sail is offered (${JSON.stringify(r.json?.nextDay?.together)})`)
    await db.query(`UPDATE slot SET booked = $3 WHERE product_id = $1 AND on_date = $2`, [hike, inDays(15), had])
    await ask(n2, 1, { kind: 'next_day', together: [SAIL] }, n2.token, HIKE)
    const noN = await changeOf(n2.code, HIKE)
    r = await record(n2, noN, dodi, 'no')
    vn = await view(n2)
    check(r.status === 200 && (await changeOf(n2.code, HIKE)).status === 'declined' && vn.totalPesewas === wasN2.totalPesewas && vn.nights === 1 && [SAIL, HIKE].every(x => vn.lines.find(l => l.product === x).date === inDays(14)), `one no leaves both where they were, nothing charged (${r.status} ${vn.nights} night)`)
    check((await offers(n2, 1, SAIL)).json?.nextDay?.toDate === inDays(15), 'and either can be asked for again')

    // Paid in time, but verified only after the sail was swapped for the class: neither moves, and it all goes back
    await ask(n2, 1, { kind: 'next_day', together: [SAIL] }, n2.token, HIKE)
    const lateN = await allYes(n2, HIKE)
    const latePay = (await payStart(`/api/bookings/${n2.code}/weather-change/pay`, { token: n2.token, change: lateN.id })).json
    const latePaidAt = new Date(Date.now() - 60_000).toISOString()
    await db.query(`UPDATE weather_change SET hold_until = now() - interval '30 seconds' WHERE id = $1`, [lateN.id])
    await db.query(`UPDATE hold SET expires_at = now() - interval '30 seconds' WHERE weather_change_id = $1`, [lateN.id])
    await minuteJob()
    r = await ask(n2, 1, { kind: 'swap', swap: SWAP }, n2.token, SAIL)
    const swapN = await allYes(n2, SAIL)
    if (swapN.status === 'held') await settle((await payStart(`/api/bookings/${n2.code}/weather-change/pay`, { token: n2.token, change: swapN.id })).json.reference, swapN.pay_pesewas)
    const swappedN = (await changeOf(n2.code, SAIL)).status
    const totalN = (await view(n2)).totalPesewas
    const usedN = [(await slotUse(sail, inDays(15), '14:00')).booked, (await slotUse(hike, inDays(15), '10:00')).booked].join()
    await settle(latePay.reference, lateN.pay_pesewas, latePaidAt)
    vn = await view(n2)
    const backN = (await db.query(`SELECT f.amount_pesewas FROM payment_refund f JOIN payment p ON p.id = f.payment_id WHERE p.reference = $1`, [latePay.reference])).rows
    check(r.status === 200 && swappedN === 'applied' && vn.nights === 1 && vn.totalPesewas === totalN && vn.lines.find(l => l.product === HIKE).date === inDays(14) && !vn.lines.some(l => l.product === SAIL && l.status !== 'cancelled') && usedN === [(await slotUse(sail, inDays(15), '14:00')).booked, (await slotUse(hike, inDays(15), '10:00')).booked].join() && backN.length === 1 && backN[0].amount_pesewas === lateN.pay_pesewas, `the sail swapped before the payment for both was verified: nothing moves, no place is taken, and it goes back in full (${r.status} ${swappedN}; ${vn.nights} night; ${vn.lines.find(l => l.product === HIKE)?.date}; ${JSON.stringify(backN)})`)
  }

  console.log('== F: money owed back isn\'t sent after a cancellation; the cancellation keeps the swapped stop\'s share')
  const f = (await book({ theme: 'anniversary-or-birthday', date: inDays(2), guests: 2, stops: [WX], times: { [WX]: '14:00' } })).json
  await payInFull(f)
  await stormOn(f.code, WX)
  await db.query(`UPDATE booking_line l SET refund_tiers = '[{"minDaysBefore":0,"refundPercent":50}]' FROM booking b WHERE b.id = l.booking_id AND b.code = $1 AND l.product_slug = $2`, [f.code, WX])
  await ask(f, 0, { kind: 'swap', swap: SWAP })
  let cf = await change(f.code)
  await record(f, cf, host.id, 'yes')
  cf = await change(f.code)
  // GH₵526 paid; half the cruise back (GH₵263) less the class (GH₵200): GH₵63 owed back; the cruise keeps GH₵263
  check(cf.status === 'applied' && cf.refund_pesewas === 26300 && cf.back_pesewas === 6300 && (await view(f)).totalPesewas === 46300, `swapped: GH₵63 owed back, total GH₵463 (${cf.back_pesewas}, ${(await view(f)).totalPesewas})`)
  r = await admin('GET', `/api/host/senchi/bookings/${f.code}/cancel?why=guest`)
  const expectF = r.json?.refundPesewas
  // Kept: the class under the launch terms inside 7 days (GH₵200) and the cruise's GH₵263 already kept: GH₵526 − 463 = GH₵63 back
  check(r.status === 200 && expectF === 6300 && r.json.keptPesewas === 46300, `the cancellation keeps the cruise's GH₵263 and the class: GH₵63 back (${r.status} ${expectF} kept ${r.json?.keptPesewas})`)
  r = await admin('POST', `/api/host/senchi/bookings/${f.code}/cancel`, { why: 'guest', expectRefundPesewas: expectF })
  check(r.status === 200, `cancelled (${r.status} ${r.text.slice(0, 80)})`)
  r = await admin('POST', `/api/host/senchi/bookings/${f.code}/weather-changes/${cf.id}/refund`, { confirm: true })
  const fRefunds = (await db.query(`SELECT coalesce(sum(amount_pesewas), 0)::int AS n FROM payment_refund WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [f.code])).rows[0].n
  check(r.status === 409 && /ended|already been sent/.test(r.text) && fRefunds === 6300, `the change's refund can't be sent after it: GH₵63 back in all, once (${r.status}, ${fRefunds})`)

  console.log('== I: in-stay orders are paid by themselves: a change never marks a trip that still owes as paid (#772, D310)')
  const swappedWith = async (before, date = inDays(2)) => {
    const b = (await book({ theme: 'anniversary-or-birthday', date, guests: 2, stops: [WX], times: { [WX]: '14:00' } })).json
    await payInFull(b)
    await stormOn(b.code, WX)
    await db.query(`UPDATE booking_line l SET refund_tiers = '[{"minDaysBefore":0,"refundPercent":50}]' FROM booking b WHERE b.id = l.booking_id AND b.code = $1 AND l.product_slug = $2`, [b.code, WX])
    await before(b.code)
    await ask(b, 0, { kind: 'swap', swap: SWAP })
    await record(b, await change(b.code), host.id, 'yes')
    return { b, change: await change(b.code), view: await view(b) }
  }
  /** GH₵526 for the trip, of which this much is in, and a paid order of GH₵50 from the flat on top */
  const inStay = paidPesewas => swappedWith(async (code) => {
    await db.query(`UPDATE payment SET amount_pesewas = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [code, paidPesewas])
    if (paidPesewas < 52600) await db.query(`UPDATE booking SET status = 'confirmed' WHERE code = $1`, [code])
    await paidOrder(db, code, 5000, paystack.state.nextId++)
  })
  // GH₵526 − 263 back for the cruise + 200 for the class = GH₵463 for the trip, GH₵513 with the order.
  // GH₵420 in is GH₵43 short, though with the order's GH₵50 it would look like enough
  const owing = await inStay(42000)
  check(owing.change.status === 'applied' && owing.view.totalPesewas === 51300 && owing.view.status === 'confirmed', `GH₵420 in of GH₵463: applied, and still booked, not paid (${owing.change.status}, ${owing.view.totalPesewas}, ${owing.view.status})`)
  const settled = await inStay(52600)
  check(settled.change.back_pesewas === 6300 && settled.view.totalPesewas === 51300 && settled.view.status === 'paid', `GH₵526 in: GH₵63 owed back, and paid (${settled.change.back_pesewas}, ${settled.view.status})`)
  // A company's bank transfer counts as paid too (D254): the change used to put the trip back to booked with everything left
  const byBank = await swappedWith(async (code) => {
    await db.query(`UPDATE payment SET amount_pesewas = 100 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [code])
    await db.query('UPDATE booking SET on_credit_at = now() WHERE code = $1', [code])
    await db.query(`INSERT INTO bank_transfer (id, organization_id, booking_id, amount_pesewas, received_on, bank_reference) SELECT gen_random_uuid(), organization_id, id, 52500, current_date, 'WX-CHECK' FROM booking WHERE code = $1`, [code])
  }, inDays(3)) // the class is full on the other day
  check(byBank.change.status === 'applied' && byBank.view.status === 'paid', `paid by bank transfer: still paid once it applies (${byBank.change.status}, ${byBank.view.status})`)
  // GH₵526 in, GH₵463 to pay: GH₵63 of the transfers is the company's again, and only a person can send it (#846, D360)
  const backByBank = async () => (await db.query(`SELECT amount_pesewas AS amount, detail FROM money_attention WHERE booking_code = $1 AND dedupe_key = $2`, [byBank.b.code, `in_stay_credit_over:${byBank.b.code}`])).rows
  await minuteJob()
  const due = await backByBank()
  check(byBank.change.back_pesewas === 0 && due.length === 1 && due[0].amount === 6300 && /weather change made it cheaper/.test(due[0].detail), `the bank transfer's GH₵63 is raised to be paid back (${JSON.stringify(due)})`)
  await db.query(`UPDATE money_attention SET status = 'resolved', resolved_at = now() WHERE booking_code = $1`, [byBank.b.code])
  await minuteJob()
  check((await db.query(`SELECT count(*)::int AS n FROM money_attention WHERE booking_code = $1 AND status = 'open'`, [byBank.b.code])).rows[0].n === 0, 'once: a person who has dealt with it isn\'t told again')
  // A large offer code: GH₵50 for the trip and a GH₵50 order. GH₵63 less leaves the trip a cedi, and the order untouched
  const small = await swappedWith(async (code) => {
    await db.query(`UPDATE payment SET amount_pesewas = 5000 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [code])
    await db.query(`UPDATE booking SET total_pesewas = 5000, discount_pesewas = 47600, promo_code = 'WXCHECK' WHERE code = $1`, [code])
    await paidOrder(db, code, 5000, paystack.state.nextId++)
  }, inDays(3))
  check(small.change.status === 'applied' && small.view.totalPesewas === 5100 && small.change.back_pesewas === 4900 && small.view.status === 'paid', `a change past a large offer code: GH₵1 for the trip, the GH₵50 order on top (${small.change.status}, ${small.view.totalPesewas}, ${small.change.back_pesewas}, ${small.view.status})`)
  check([owing, settled, small].every(x => x.change.total_after_pesewas === x.view.totalPesewas - 5000), `the change keeps the trip's own total after it, without the orders (${[owing, settled, small].map(x => x.change.total_after_pesewas)})`)

  console.log('== J: as many cars, places and rooms as it is priced for (#828, D359)')
  {
    const make = async (slug, kind, name, basis, price, max, o = {}) => {
      const mine = o.host === true
      const id = (await db.query(`
        INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, lat, lng, outdoors, weather_rain_mm, weather_wind_kmh)
        VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'instant', 'published', true, true, current_date, 60, 6.2546, 0.0839, $11, 2, 30) RETURNING id`,
      [host.id, mine ? host.id : dodi, mine ? null : deal.id, slug, kind, name, basis, mine ? null : Math.round(price * 0.7), price, max, !!o.outdoors])).rows[0].id
      productIds.push(id)
      await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{14:00}', $3, current_date)`, [host.id, id, o.places])
      return id
    }
    const seats = (id, n) => db.query(`UPDATE product SET max_guests = $2 WHERE id = $1`, [id, n])
    const placesOn = async (id, n) => {
      await db.query(`UPDATE schedule_rule SET capacity_per_slot = $2 WHERE product_id = $1`, [id, n])
      await db.query(`UPDATE slot SET capacity = $2 WHERE product_id = $1`, [id, n])
    }
    const held = async c => (await db.query(`SELECT string_agg(s.on_date::text || ' ' || h.quantity, ', ' ORDER BY s.on_date) AS t FROM hold h JOIN slot s ON s.id = h.slot_id WHERE h.weather_change_id = $1`, [c.id])).rows[0].t
    const stop = async (b, slug) => (await db.query(`SELECT l.units, l.unit_label AS label, l.amount_pesewas AS amount FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.product_slug = $2 AND l.status <> 'cancelled' ORDER BY l.created_at DESC LIMIT 1`, [b.code, slug])).rows[0]
    /** Four people, on a trip whose second day is over the line; the day after is dry */
    const four = async (stops, nights, slug) => {
      const b = (await book({ theme: 'anniversary-or-birthday', date: inDays(9), guests: 4, ...(nights ? { nights } : {}), stops, times: { [slug]: '14:00' } })).json
      await payInFull(b)
      await stormOn(b.code, slug)
      return b
    }
    const [CAR, CABIN, TABLE] = ['car', 'cabin', 'table'].map(x => `test-wxc-${x}-${RUN}`)
    const car = await make(CAR, 'experience', 'Weather check open car', 'car', 40000, 4, { outdoors: true, places: 1 })
    const cabin = await make(CABIN, 'stay_night', 'Weather check cabin', 'night', 60000, 4, { host: true, places: 6 })
    const table = await make(TABLE, 'meal', 'Weather check long table', 'group', 90000, 10, { host: true, places: 1 })

    // Booked with one car for four; a car now takes two
    const j1 = await four([{ product: CAR, day: 1 }], 2, CAR)
    check((await stop(j1, CAR)).label === '1 car', `booked with one car for four (${JSON.stringify(await stop(j1, CAR))})`)
    await seats(car, 2)
    let oj = (await offers(j1, 1, CAR)).json
    check(!oj.nextDay && oj.nextDayWhy === '14:00 the next day hasn\'t room for 2 cars, which it now takes.', `one car left the next day, and it now takes two: not offered, and why (${oj.nextDayWhy} ${JSON.stringify(oj.nextDay)})`)
    await placesOn(car, 2)
    oj = (await offers(j1, 1, CAR)).json
    check(oj.nextDay?.differencePesewas === 40000 && oj.nextDay.count?.from === '1 car' && oj.nextDay.count.to === '2 cars', `with two left: GH₵400 more, and it says 2 cars, not 1 (${JSON.stringify(oj.nextDay)} ${oj.nextDayWhy})`)
    await ask(j1, 1, { kind: 'next_day' }, j1.token, CAR)
    let cj = await change(j1.code)
    const asks = (await admin('GET', `/api/host/senchi/bookings/${j1.code}`)).json?.staffWeatherChanges?.[0]?.words
    check(/, now 2 cars \(1 car booked\)$/.test(asks ?? ''), `whoever answers sees the new number (${asks})`)
    await record(j1, cj, dodi, 'yes')
    cj = await change(j1.code)
    check(cj?.status === 'held' && await held(cj) === `${inDays(11)} 2`, `held: both cars (${cj?.status}: ${cj && await held(cj)})`)
    const payJ = (await payStart(`/api/bookings/${j1.code}/weather-change/pay`, { token: j1.token, change: cj.id })).json
    await settle(payJ.reference, payJ.amountPesewas)
    let sj = await stop(j1, CAR)
    check(payJ.amountPesewas === 40000 && sj.units === 2 && sj.label === '2 cars' && sj.amount === 80000 && (await slotUse(car, inDays(11), '14:00')).booked === 2 && (await slotUse(car, inDays(10), '14:00')).booked === 0, `paid: two cars booked, on the stop and in its price (${JSON.stringify(sj)}, ${JSON.stringify(await slotUse(car, inDays(11), '14:00'))})`)

    // Booked with two; a car takes four again
    await placesOn(car, 4)
    const j2 = await four([{ product: CAR, day: 1 }], 2, CAR)
    await seats(car, 4)
    await ask(j2, 1, { kind: 'next_day' }, j2.token, CAR)
    await record(j2, await change(j2.code), dodi, 'yes')
    cj = await change(j2.code)
    sj = await stop(j2, CAR)
    check(cj?.status === 'applied' && await held(cj) === `${inDays(11)} 1` && sj.units === 1 && sj.label === '1 car' && sj.amount === 40000 && (await slotUse(car, inDays(11), '14:00')).booked === 3, `the other way: one car booked and priced, the second goes back (${cj?.status}: ${cj && await held(cj)}, ${JSON.stringify(sj)})`)

    const payFor = async (b, c) => {
      const p = (await payStart(`/api/bookings/${b.code}/weather-change/pay`, { token: b.token, change: c.id })).json
      await settle(p.reference, p.amountPesewas)
    }

    // One more night: a cabin for four now sleeps two. One free that night isn't enough
    const j3 = await four([CABIN, { product: CAR, day: 1 }], 1, CAR)
    await seats(cabin, 2)
    await placesOn(cabin, 1)
    oj = (await offers(j3, 1, CAR)).json
    check(!oj.nextDay && /no room for one more night/.test(oj.nextDayWhy ?? ''), `one cabin free, and it now takes two: not offered (${oj.nextDayWhy})`)
    await placesOn(cabin, 6)
    oj = (await offers(j3, 1, CAR)).json
    check(oj.nextDay?.nightCount?.from === '1 room' && oj.nextDay.nightCount.to === '2 rooms' && oj.nextDay.count === null, `the guest is told the night is two rooms (${JSON.stringify(oj.nextDay)})`)
    await ask(j3, 1, { kind: 'next_day' }, j3.token, CAR)
    cj = await change(j3.code)
    const nightAsk = (await admin('GET', `/api/host/senchi/bookings/${j3.code}`)).json?.staffWeatherChanges?.[0]?.words
    check(/, with one more night, now 2 rooms \(1 room booked\)$/.test(nightAsk ?? ''), `and so is whoever answers (${nightAsk})`)
    // Fixed when asked: what a car or a cabin takes after that changes nothing
    await seats(cabin, 4)
    await seats(car, 1)
    await record(j3, cj, dodi, 'yes')
    await record(j3, cj, host.id, 'yes')
    await seats(car, 4)
    cj = await change(j3.code)
    check(cj?.status === 'held' && cj.pay_pesewas === 120000 && await held(cj) === `${inDays(10)} 2, ${inDays(11)} 1`, `held as it was asked: two cabins, one car, GH₵1,200 (${cj?.status} ${cj?.pay_pesewas}: ${cj && await held(cj)})`)
    await payFor(j3, cj)
    const nightLine = await stop(j3, CABIN)
    check(nightLine.units === 2 && nightLine.label === '2 rooms × 1 night' && nightLine.amount === 120000 && (await slotUse(cabin, inDays(10), '14:00')).booked === 2, `paid: the night is two rooms on the booking, and booked (${JSON.stringify(nightLine)})`)

    // Swaps: a car for a price a person, and the other way round. Three places left aren't four
    const klassPlaces = n => db.query(`UPDATE slot SET capacity = $2 WHERE product_id = $1 AND on_date = $3`, [klass, n, inDays(9)])
    const j4 = await four([CAR], 0, CAR)
    await offers(j4, 0, CAR) // makes the class's slot that day
    await klassPlaces(3)
    oj = (await offers(j4, 0, CAR)).json
    check(!oj.swaps?.some(x => x.product === SWAP) && oj.swaps?.some(x => x.product === TABLE), `three places left in the class for four people: not offered (${JSON.stringify(oj.swaps?.map(x => x.label))})`)
    await klassPlaces(6)
    await ask(j4, 0, { kind: 'swap', swap: SWAP }, j4.token, CAR)
    await record(j4, await change(j4.code), host.id, 'yes')
    cj = await change(j4.code)
    check(cj?.status === 'held' && await held(cj) === `${inDays(9)} 4`, `one car swapped for the class: four places held (${cj?.status}: ${cj && await held(cj)})`)
    await payFor(j4, cj)
    sj = await stop(j4, SWAP)
    check(sj?.units === 4 && sj.label === '4 people' && (await slotUse(klass, inDays(9), '14:00')).booked === 4, `paid: four places on the booking, and booked (${JSON.stringify(sj)})`)
    const j5 = await four([WX], 0, WX)
    oj = (await offers(j5, 0)).json
    const tableOffer = oj.swaps?.find(x => x.product === TABLE)
    check(tableOffer?.pricePesewas === 90000, `four places swapped for one table: offered while the one table is free (${JSON.stringify(oj.swaps?.map(x => x.label))})`)
    await ask(j5, 0, { kind: 'swap', swap: TABLE })
    // As one asked before the number was kept: the dropped stop's four, and no count of its own (it goes by the price's)
    await db.query(`UPDATE weather_change SET quantity = 4, priced = priced #- '{swap,places}' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [j5.code])
    await record(j5, await change(j5.code), host.id, 'yes')
    cj = await change(j5.code)
    check(await held(cj) === `${inDays(9)} 1`, `and one is held, for one asked before this too (${cj?.status}: ${cj && await held(cj)})`)
    console.log('== K: a stay with orders from the flat: a paid trip stays paid, and its orders go on (#846, D360)')
    const cake = await make(`test-wxc-cake-${RUN}`, 'add_on', 'Weather check cake', 'group', 20000, 10, { host: true, places: 9 })
    await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [cake])
    await db.query(`UPDATE product SET in_stay = 'only', outdoors = false, notice_hours = 0 WHERE id = $1`, [cake])
    const card = Array.from({ length: 12 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('')
    await db.query(`INSERT INTO stay_unit (id, organization_id, product_id, label, code) VALUES (gen_random_uuid(), $1, $2, $3, $4)`, [host.id, cabin, `Wx ${RUN}`, card])
    const k = (await book({ theme: 'anniversary-or-birthday', date: inDays(0), guests: 2, nights: 2, stops: [CABIN, { product: CAR, day: 1 }], times: { [CAR]: '14:00' } })).json
    const kPay = (await payStart(`/api/bookings/${k.code}/pay`, { token: k.token })).json
    await settle(kPay.reference, kPay.amountPesewas)
    const passOf = async b => (await admin('POST', `/api/in-stay/${card}/open`, { booking: b.code, token: b.token }, `10.97.0.${++ip}`)).json?.pass
    const orderCake = (pass, date) => admin('POST', `/api/in-stay/${card}/orders`, { items: [{ product: `test-wxc-cake-${RUN}`, date, time: '', people: 2 }], idempotencyKey: randomUUID(), expectedTotalPesewas: 20000 }, `10.97.0.${++ip}`, { 'x-stay-pass': pass })
    const pass = await passOf(k)
    // The last for tomorrow: late in the evening today's is too close to its end to cancel
    for (const date of [inDays(0), inDays(0), inDays(1)]) await settle((await orderCake(pass, date)).json.reference, 20000)
    const items = (await db.query(`SELECT i.id FROM stay_order_item i JOIN booking b ON b.id = i.booking_id WHERE b.code = $1 AND i.status = 'new' ORDER BY i.on_date, i.id`, [k.code])).rows.map(x => x.id)
    r = await admin('POST', '/api/payments/refunds', { reference: kPay.reference, amountPesewas: 5000 })
    const givenBack = await refundNotice(H, sk, db, 'refund.processed', { reference: kPay.reference, amount: 5000 })
    eventKeys.push(givenBack.key)
    let vk = await view(k)
    check(items.length === 3 && r.status === 200 && vk.status === 'paid' && vk.netPesewas === vk.totalPesewas - 5000, `a paid stay with three cakes ordered, and GH₵50 given back as a goodwill: still paid (${items.length}, ${r.status}, ${vk.status})`)
    await stormOn(k.code, CAR)
    await ask(k, 1, { kind: 'next_day' }, k.token, CAR)
    await record(k, await change(k.code), dodi, 'yes')
    vk = await view(k)
    check((await change(k.code)).status === 'applied' && vk.status === 'paid', `the stop moves a day at the same price: still paid (${vk.status})`)
    const page = (await admin('GET', `/booking/${k.code}?token=${encodeURIComponent(k.token)}`)).text
    r = await payStart(`/api/bookings/${k.code}/pay`, { token: k.token })
    check(page.includes(k.code) && !page.includes('Left to pay') && r.status === 409, `the booking page asks for nothing, and checkout has nothing to charge (${r.status})`)
    const me = (await db.query(`SELECT id FROM "user" WHERE email = $1`, [adminEmail])).rows[0].id
    const tap = async id => (await admin('POST', '/api/host/senchi/in-stay/taps', { user: me, taps: [{ id: randomUUID(), kind: 'seen', item: id, at: new Date().toISOString() }] })).json?.results?.[0]?.result
    const cant = id => admin('POST', `/api/host/senchi/in-stay/items/${id}/cant`, { reason: 'cook', confirm: true })
    const tapped = await tap(items[0])
    r = await cant(items[0])
    check(tapped === 'ok' && r.status === 200 && r.json.refund === 'sent' && r.json.amountPesewas === 20000, `the host marks a cake seen, then can't do it: its GH₵200 goes back (${tapped}, ${r.status} ${JSON.stringify(r.json)})`)
    // One a change had already put back to booked before this, or that owes something of its own
    await db.query(`UPDATE booking SET status = 'confirmed' WHERE code = $1`, [k.code])
    const again = await tap(items[1])
    r = await cant(items[1])
    check(again === 'ok' && r.status === 200 && r.json.refund === 'sent', `the same while the trip itself isn't paid: the order was (${again}, ${r.status} ${JSON.stringify(r.json)})`)
    const today = (await admin('GET', '/api/host/senchi/today')).text
    r = await admin('POST', `/api/in-stay/${card}/items/${items[2]}/cancel`, { confirm: true }, `10.97.0.${++ip}`, { 'x-stay-pass': pass })
    check(today.includes(items[2]) && r.status === 200 && r.json.refund === 'sent', `Today still lists the last cake, and the guest can cancel it (${today.includes(items[2])}, ${r.status} ${JSON.stringify(r.json)})`)

    // The same on a company's credit, by its own routes: an order there is in the total and not in the orders the guest paid for (D336)
    r = await admin('POST', '/api/host/senchi/companies', { name: `Weather Works ${RUN} Ltd`, tin: 'C0012345678' })
    companyId = r.json.id
    await admin('PUT', `/api/host/senchi/companies/${companyId}/credit`, { credit: { days: 30, limitPesewas: 900_000 } })
    const kc = (await book({ theme: 'anniversary-or-birthday', date: inDays(0), guests: 2, nights: 2, stops: [CABIN, { product: CAR, day: 1 }], times: { [CAR]: '14:00' } })).json
    // A large offer code: GH₵50 left of the trip
    const full = (await view(kc)).totalPesewas
    await db.query(`UPDATE booking SET total_pesewas = 5000, deposit_pesewas = 5000, balance_pesewas = 0, discount_pesewas = $2, promo_code = 'WXCHECK' WHERE code = $1`, [kc.code, full - 5000])
    await admin('POST', `/api/host/senchi/bookings/${kc.code}/company`, { accountId: companyId })
    await admin('POST', `/api/host/senchi/bookings/${kc.code}/invoices`, {})
    r = await admin('POST', `/api/host/senchi/bookings/${kc.code}/credit`, { confirm: true, expectPesewas: 5000 })
    const onCredit = await orderCake(await passOf(kc), inDays(0))
    const wire = await admin('POST', `/api/host/senchi/bookings/${kc.code}/transfers`, { amountPesewas: 25000, receivedOn: inDays(0), reference: `WX-${RUN}`, seen: true })
    let vc = await view(kc)
    check(r.status === 200 && onCredit.json?.onCredit === true && wire.status === 200 && vc.totalPesewas === 25000 && vc.status === 'paid', `a company's stay on credit, GH₵50 and a GH₵200 cake on its bill, paid by bank (${r.status} ${r.json?.statusMessage ?? ''} ${onCredit.status} ${wire.status} ${vc.totalPesewas} ${vc.status})`)
    await stormOn(kc.code, CAR)
    await db.query(`UPDATE booking_line l SET refund_tiers = '[{"minDaysBefore":0,"refundPercent":100}]' FROM booking b WHERE b.id = l.booking_id AND b.code = $1 AND l.product_slug = $2`, [kc.code, CAR])
    await ask(kc, 1, { kind: 'swap', swap: SWAP }, kc.token, CAR)
    await record(kc, await change(kc.code), host.id, 'yes')
    vc = await view(kc)
    await minuteJob()
    const dueC = (await db.query(`SELECT amount_pesewas AS amount FROM money_attention WHERE booking_code = $1 AND status = 'open'`, [kc.code])).rows
    check(vc.totalPesewas === 20100 && vc.status === 'paid' && dueC.length === 1 && dueC[0].amount === 4900, `GH₵200 less: GH₵1 for the trip, the cake still on the bill, GH₵49 to pay back by bank (${vc.totalPesewas} ${vc.status} ${JSON.stringify(dueC)})`)
    const cakeC = (await db.query(`SELECT i.id FROM stay_order_item i JOIN booking b ON b.id = i.booking_id WHERE b.code = $1`, [kc.code])).rows[0].id
    r = await cant(cakeC)
    vc = await view(kc)
    check(r.status === 200 && r.json.refund === 'none' && vc.totalPesewas === 100, `and the host can still refuse the cake (${r.status} ${vc.totalPesewas})`)
    // Its cars and rooms are out of the way of what follows, and the table isn't offered below
    await db.query(`UPDATE product SET status = 'draft' WHERE id = ANY($1)`, [[car, cabin, table, cake]])
  }

  console.log('== G: after a same-day move is declined, the next day and swaps are still offered')
  stormy.add(inDays(4))
  const g = (await book({ theme: 'anniversary-or-birthday', date: inDays(3), guests: 2, nights: 1, stops: [STAY, { product: WX, day: 1 }], times: { [WX]: '14:00' } })).json
  await payInFull(g)
  await stormOn(g.code, WX)
  r = await admin('POST', `/api/bookings/${g.code}/weather`, { token: g.token, product: WX, day: 1, to: '10:00' }, `10.96.0.${++ip}`)
  check(r.status === 200, `a same-day move asked (${r.status} ${r.text.slice(0, 80)})`)
  v = await view(g)
  check(!v.weatherOffers?.[`${WX}-1`], 'while it waits, no other choices')
  r = await admin('POST', `/api/host/senchi/bookings/${g.code}/lines/${WX}/move`, { answer: 'no', day: 1 })
  v = await view(g)
  check(r.status === 200 && (v.weatherOffers?.[`${WX}-1`]?.swaps?.length ?? 0) > 0, `after the no, the choices come with the booking (${r.status} ${JSON.stringify(v.weatherOffers)?.slice(0, 120)})`)

  console.log('== H: System → Weather: the calls as settings (#651, D268)')
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  r = await admin('GET', '/api/admin/rules/weather')
  rulesWere = r.json?.settings ?? null
  const R0 = r.json
  check(r.status === 200 && R0.defaults.payHours === 24 && R0.defaults.beforeStopHours === 2 && R0.defaults.maxSwaps === 3 && R0.defaults.nextDayMoves === 1 && R0.defaults.latePayment === 'refund' && R0.defaults.swapRefund === 'terms' && R0.defaults.shares === 'off', `the defaults are as built (${r.status} ${JSON.stringify(R0?.defaults)})`)
  const anon = person(H)
  check((await anon('GET', '/api/admin/rules/weather')).status === 401 && (await anon('PUT', '/api/admin/rules/weather', { settings: R0.settings, reason: 'x', basedOn: null })).status === 401, 'signed out: 401')
  check((await admin('GET', '/api/admin/rules/nope')).status === 404, 'an unknown group: 404')
  const put = (settings, reason = 'Weather check', basedOn = R0.updatedAt) => admin('PUT', '/api/admin/rules/weather', { settings, reason, basedOn })
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
  r = await put({ ...R0.settings, payHours: 6 })
  check(r.status === 403 && /Two-step/.test(r.text), `without two-step sign-in → 403 (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  r = await put({ ...R0.settings, payHours: 73 })
  check(r.status === 422 && /1 hour to 72 hours/.test(r.text), `73 hours → 422 (${r.status})`)
  r = await put({ ...R0.settings, shares: 'on' })
  check(r.status === 422, `groups paying in shares: only one of the choices → 422 (${r.status})`)
  r = await put({ ...R0.settings, payHours: 6 }, '')
  check(r.status === 400, `no reason → 400 (${r.status})`)
  r = await put({ ...R0.settings, payHours: 6 }, 'Weather check', '2020-01-01T00:00:00.000Z')
  check(r.status === 409, `an old version → 409 (${r.status})`)

  // Asked under the defaults, answered after the save: it keeps 24 hours to pay
  const h1 = (await book({ theme: 'anniversary-or-birthday', date: inDays(13), guests: 2, nights: 1, stops: [STAY, { product: WX, day: 1 }], times: { [WX]: '14:00' } })).json
  await payInFull(h1)
  await stormOn(h1.code, WX)
  r = await ask(h1, 1, { kind: 'next_day' })
  check(r.status === 200, `asked under the defaults (${r.status} ${r.text.slice(0, 80)})`)
  r = await put({ ...R0.settings, payHours: 6, beforeStopHours: 3, latePayment: 'raise', swapRefund: 'full' })
  const R1 = r.json
  const savedAudit = (await db.query(`SELECT details FROM audit_log WHERE action = 'rules.settings_changed' AND target_id = 'rules.weather' ORDER BY created_at DESC LIMIT 1`)).rows[0]?.details ?? ''
  check(r.status === 200 && R1.changes.length === 4 && savedAudit.includes('"reason":"Weather check"') && JSON.parse(savedAudit).change.some(c => c.field === 'payHours' && c.before === 24 && c.after === 6), `saved with a reason, audited (${r.status} ${JSON.stringify(R1?.changes)}; ${savedAudit.slice(0, 120)})`)
  r = await admin('GET', '/api/admin/rules/weather')
  check(r.json?.history?.[0]?.reason === 'Weather check' && r.json.settings.payHours === 6, 'the history keeps who and why')
  let ch1 = await change(h1.code)
  await record(h1, ch1, dodi, 'yes')
  const yes1 = Date.now()
  await record(h1, ch1, host.id, 'yes')
  ch1 = await change(h1.code)
  check(ch1.status === 'held' && Math.abs(new Date(ch1.hold_until).getTime() - (yes1 + 24 * 3_600_000)) < 60_000, `asked before the save: still 24 hours to pay (${ch1.hold_until})`)

  // Asked after: 6 hours to pay, and a late payment left for the host
  const h2 = (await book({ theme: 'anniversary-or-birthday', date: inDays(12), guests: 2, nights: 1, stops: [STAY, { product: WX, day: 1 }], times: { [WX]: '14:00' } })).json
  await payInFull(h2)
  await stormOn(h2.code, WX)
  r = await ask(h2, 1, { kind: 'next_day' })
  let ch2 = await change(h2.code)
  check(r.status === 200 && ch2.rules?.payHours === 6 && ch2.rules.latePayment === 'raise', `asked after the save: it keeps the new rules (${r.status} ${r.text.slice(0, 80)} ${JSON.stringify(ch2?.rules)})`)
  await record(h2, ch2, dodi, 'yes')
  const yes2 = Date.now()
  await record(h2, ch2, host.id, 'yes')
  ch2 = await change(h2.code)
  // 6 hours after the yes, but never later than 3 hours before the stop as it stands or the new one
  const want2 = Math.min(yes2 + 6 * 3_600_000, Date.parse(`${ch2.from_date instanceof Date ? ch2.from_date.toISOString().slice(0, 10) : ch2.from_date}T14:00:00Z`) - 3 * 3_600_000)
  check(ch2.status === 'held' && Math.abs(new Date(ch2.hold_until).getTime() - want2) < 60_000, `6 hours to pay, inside 3 hours before the stop (${ch2.hold_until})`)
  const lateH = (await payStart(`/api/bookings/${h2.code}/weather-change/pay`, { token: h2.token, change: ch2.id })).json
  const vH0 = await view(h2)
  await db.query(`UPDATE weather_change SET hold_until = now() - interval '1 minute' WHERE id = $1`, [ch2.id])
  const sH = await settle(lateH.reference, 60000, new Date().toISOString())
  const payH = (await db.query(`SELECT id FROM payment WHERE reference = $1`, [lateH.reference])).rows[0]
  const refH = (await db.query(`SELECT count(*)::int AS n FROM payment_refund WHERE payment_id = $1`, [payH.id])).rows[0].n
  const attH = (await db.query(`SELECT kind FROM money_attention WHERE dedupe_key = $1`, [`change_late:${payH.id}`])).rows
  const heldH = (await db.query(`SELECT refund_held_at IS NOT NULL AS held FROM payment WHERE id = $1`, [payH.id])).rows[0].held
  const vH = await view(h2)
  check(!/refund/.test(sH?.note ?? '') && refH === 0 && heldH && attH[0]?.kind === 'refund_not_started', `paid after its deadline: not refunded by itself, held and raised (${sH?.note}; ${refH}; ${heldH}; ${JSON.stringify(attH)})`)
  check(vH.paidPesewas === vH0.paidPesewas && vH.status === vH0.status && vH.totalPesewas === vH0.totalPesewas && vH.nights === 1, `the held payment isn't the booking's money: paid ${vH0.paidPesewas} → ${vH.paidPesewas}, ${vH0.status} → ${vH.status}`)
  r = await admin('GET', `/api/host/senchi/bookings/${h2.code}`)
  const toRefund = r.json?.staffWeatherChanges?.find(c => c.id === ch2.id)?.paymentsToRefund ?? []
  check(toRefund.length === 1 && toRefund[0].id === payH.id && toRefund[0].amountPesewas === 60000, `the booking's page shows it to refund (${JSON.stringify(toRefund)})`)
  await minuteJob()
  const toldH = (await change(h2.code)).told
  check(!!toldH[`late:${payH.id}`]?.email, `the host's owners and admins told once (${JSON.stringify(toldH[`late:${payH.id}`])})`)
  const refundH = `/api/host/senchi/bookings/${h2.code}/weather-changes/${ch2.id}/refund`
  r = await admin('POST', refundH, { confirm: true, paymentId: randomUUID() })
  check(r.status === 404, `another payment → 404 (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
  r = await admin('POST', refundH, { confirm: true, paymentId: payH.id })
  check(r.status === 403, `without two-step sign-in → 403 (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  r = await admin('POST', refundH, { confirm: true, paymentId: payH.id })
  const backH = (await db.query(`SELECT amount_pesewas, reason FROM payment_refund WHERE payment_id = $1`, [payH.id])).rows
  const attDone = (await db.query(`SELECT status FROM money_attention WHERE dedupe_key = $1`, [`change_late:${payH.id}`])).rows[0]?.status
  check(r.status === 200 && backH.length === 1 && backH[0].amount_pesewas === 60000 && backH[0].reason === 'late_payment' && attDone === 'resolved', `refunded in full by staff, Josh's notice resolved (${r.status} ${JSON.stringify(backH)} ${attDone})`)
  r = await admin('POST', refundH, { confirm: true, paymentId: payH.id })
  check(r.status === 409, `refunding again → 409 (${r.status})`)

  // Held again, as if new, with Paystack's answer lost (#752): not held for another try, pending, raised, never sent twice
  await db.query(`DELETE FROM payment_refund WHERE payment_id = $1`, [payH.id])
  await db.query(`UPDATE payment SET refund_held_at = now() WHERE id = $1`, [payH.id])
  askedLost = paystack.state.refunds.length
  paystack.state.refundLost = true
  r = await admin('POST', refundH, { confirm: true, paymentId: payH.id })
  paystack.state.refundLost = false
  lostRows = await refundRows(h2.code)
  raised = await raisedFor(h2.code)
  check(r.status === 200 && r.json?.refundsUnclear?.length === 1 && lostRows.length === 1 && lostRows[0].status === 'pending', `a late payment's refund with no clear answer stays pending (${r.status} ${JSON.stringify(lostRows)})`)
  check(raised.some(x => x.dedupe_key === `refund_unsent:${lostRows[0].id}`) && !raised.some(x => /refused/.test(x.detail)), `raised for a person, not as refused (${raised.map(x => x.dedupe_key.split(':')[0])})`)
  r = await admin('POST', refundH, { confirm: true, paymentId: payH.id })
  check(r.status === 409 && paystack.state.refunds.length - askedLost === 1, `it can't be sent again (${r.status}, Paystack asked ${paystack.state.refunds.length - askedLost} time(s))`)

  // Asked under "refund by itself": a late payment for it is still refunded by itself after the save
  const late1 = (await payStart(`/api/bookings/${h1.code}/weather-change/pay`, { token: h1.token, change: ch1.id })).json
  await db.query(`UPDATE weather_change SET hold_until = now() - interval '1 minute' WHERE id = $1`, [ch1.id])
  const s1H = await settle(late1.reference, 60000, new Date().toISOString())
  const back1 = (await db.query(`SELECT r.reason FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1`, [late1.reference])).rows
  check(/refund of late_payment/.test(s1H?.note ?? '') && back1[0]?.reason === 'late_payment', `a change asked before the save keeps "refund by itself" (${s1H?.note})`)

  // A swap gives back in full: GH₵526 back for the cruise, even inside 7 days
  const h3 = (await book({ theme: 'anniversary-or-birthday', date: inDays(1), guests: 2, stops: [WX], times: { [WX]: '14:00' } })).json
  await payInFull(h3)
  await stormOn(h3.code, WX)
  r = await offers(h3, 0)
  const swH = r.json?.swaps?.find(x => x.product === SWAP)
  check(swH?.refundPesewas === 52600 && swH.differencePesewas === -32600, `a swap gives back in full: GH₵526 back, GH₵326 less (${JSON.stringify(swH)})`)

  // Or a set percentage: half of GH₵526
  r = await admin('GET', '/api/admin/rules/weather')
  r = await put({ ...r.json.settings, swapRefund: 'percent', swapRefundPercent: 50 }, 'Weather check half', r.json.updatedAt)
  const swHalf = (await offers(h3, 0)).json?.swaps?.find(x => x.product === SWAP)
  check(r.status === 200 && swHalf?.refundPesewas === 26300 && swHalf.differencePesewas === -6300, `a set 50%: GH₵263 back, GH₵63 less (${JSON.stringify(swHalf)})`)

  // Swaps and the next day off
  r = await admin('GET', '/api/admin/rules/weather')
  r = await put({ ...r.json.settings, maxSwaps: 0, nextDayMoves: 0 }, 'Weather check off', r.json.updatedAt)
  check(r.status === 200, `swaps and next-day moves off (${r.status} ${r.text.slice(0, 80)})`)
  r = await offers(h3, 0)
  check(r.status === 200 && !r.json.why && r.json.swaps.length === 0 && r.json.nextDay === null && /isn't offered/.test(r.json.nextDayWhy ?? ''), `nothing offered (${JSON.stringify(r.json)?.slice(0, 160)})`)

  console.log('== messages: the guest and the suppliers told through the outbox, once; no guest contact in the audit log')
  await minuteJob()
  const told = (await db.query(`SELECT c.told, c.events, b.code FROM weather_change c JOIN booking b ON b.id = c.booking_id WHERE b.code = ANY($1)`, [[...codes]])).rows
  const allTold = told.every(t => t.events.every(e => t.told[e.key] && Object.values(t.told[e.key]).every(s => ['held', 'sent', 'not_configured', 'no_address'].includes(s))))
  check(told.length >= 4 && allTold, `every step told on each channel (${JSON.stringify(told.map(t => [t.code, Object.keys(t.told)]))})`)
  const audit = (await db.query(`SELECT details FROM audit_log WHERE target_id = ANY($1) AND (action LIKE 'booking.weather_change%' OR action IN ('partner.change_told', 'payment.weather_change_refund'))`, [[...codes]])).rows.map(x => String(x.details)).join('\n')
  check(audit.length > 0 && !/wxc-guest@|240000098|Weather change guest/.test(audit), 'the audit log names no guest contact')
  const outcomes = (await db.query(`SELECT details FROM audit_log WHERE action = 'partner.change_told' AND target_id = $1 AND details LIKE '%"outcome"%'`, [c.code])).rows.map(x => String(x.details)).join()
  check(/"outcome":"applied"/.test(outcomes) && /dropped staff (held|sent|not_configured)/.test(outcomes), `on a swap the partner whose stop goes is told too, through Senchi's staff when it has no login (${outcomes.slice(0, 160)})`)

  console.log('== L: each supplier has its own outcome, and one left out is told later (#839, D361)')
  {
    const FINAL = /^(held|sent|not_configured|no_address)$/
    const first = (await change(c.code)).told
    check(first['suppliers:applied']?.email === 'done' && FINAL.test(first['supplier:applied:swap']?.email) && FINAL.test(first['supplier:applied:dropped']?.email), `the swap's partner and the dropped one each have theirs (${JSON.stringify(Object.fromEntries(Object.entries(first).filter(([k]) => k.startsWith('supplier'))))})`)
    const round = first['suppliers:applied']
    check(Date.now() - Date.parse(round.since) < 30 * 60_000 && Date.parse(round.at) >= Date.parse(round.since), `and when they were first and last tried (${round.since}, ${round.at})`)
    /** Puts a change's round back to how a crash or a refusal leaves it: `at` its last try and `since` its first, in minutes ago */
    const leave = async (code, kind, { email, at, since, own = {}, old = false }) => {
      const was = await change(code)
      const kept = Object.fromEntries(Object.entries(was.told).filter(([k]) => !k.startsWith('supplier')))
      const ago = m => new Date(Date.now() - m * 60_000).toISOString()
      await db.query(`UPDATE weather_change SET told = $2, updated_at = $3${old ? ', applied_at = $3' : ''} WHERE id = $1`, [was.id, JSON.stringify({ ...kept, [`suppliers:${kind}`]: old ? { email } : { email, at: ago(at), since: ago(since) }, ...Object.fromEntries(Object.entries(own).map(([k, s]) => [`supplier:${kind}:${k}`, { email: s }])) }), old ? ago(at) : new Date().toISOString()])
      return (await tellings(code)).length
    }
    const tellings = async code => (await db.query(`SELECT details, status FROM audit_log WHERE action = 'partner.change_told' AND target_id = $1 AND details LIKE '%"outcome"%' ORDER BY created_at`, [code])).rows
    const had = {
      crash: await leave(c.code, 'applied', { email: 'sending', at: 11, since: 11, own: { swap: 'held' } }),
      refused: await leave(owing.b.code, 'applied', { email: 'failed', at: 11, since: 11, own: { swap: 'failed', dropped: 'held' } }),
      before: await leave(settled.b.code, 'applied', { email: 'sending', at: 11, old: true }),
      going: await leave(a.code, 'applied', { email: 'sending', at: 2, since: 2 }),
      often: await leave(bb.code, 'applied', { email: 'failed', at: 15, since: 120, own: { stop: 'failed', stay: 'held' } }),
      over: await leave(d.code, 'ended', { email: 'failed', at: 400, since: 24 * 60, own: { stop: 'failed', stay: 'held' } }),
      // Swapped, refused, then the booking was cancelled (F): the class isn't confirmed any more, and the cruise is still off
      cancelled: await leave(f.code, 'applied', { email: 'failed', at: 11, since: 11, own: { swap: 'failed', dropped: 'failed' } }),
      // Ended and refused, and a later change of the same stop applied meanwhile: "everything stays as it was" isn't so
      later: await leave(e1.bk.code, 'applied', { email: 'done', at: 11, since: 11 })
    }
    const e1c = await change(e1.bk.code)
    const old = (await db.query(`INSERT INTO weather_change (id, organization_id, booking_id, line_id, kind, status, ended_reason, from_date, from_time, to_date, to_time, to_day, extra_night, quantity, added_pesewas, difference_pesewas, total_before_pesewas, total_after_pesewas, priced, suppliers, events, told, asked_at, notified_at, ended_at)
      SELECT gen_random_uuid(), organization_id, booking_id, line_id, kind, 'ended', 'unpaid', from_date, from_time, to_date, to_time, to_day, false, quantity, added_pesewas, difference_pesewas, total_before_pesewas, total_after_pesewas, priced, suppliers, $2, $3, asked_at - interval '1 hour', now(), now() - interval '11 minutes' FROM weather_change WHERE id = $1 RETURNING id`,
    [e1c.id, JSON.stringify([{ key: 'ended', kind: 'ended', at: new Date().toISOString() }]), JSON.stringify({ ended: { email: 'held' }, 'suppliers:ended': { email: 'failed', at: new Date(Date.now() - 11 * 60_000), since: new Date(Date.now() - 11 * 60_000) }, 'supplier:ended:stop': { email: 'failed' } })])).rows[0].id
    // It ended unpaid, then applied when its payment was verified (E): only what stands is told
    const e3c = await change(e3.bk.code)
    await db.query(`UPDATE weather_change SET told = told - 'suppliers:ended' - 'suppliers:applied' - 'supplier:applied:stop' - 'supplier:applied:stay' - 'supplier:ended:stop' - 'supplier:ended:stay' WHERE id = $1`, [e3c.id])
    const hadE3 = (await tellings(e3.bk.code)).length
    await minuteJob()
    // Who was told, and how, is beside the event (#1037)
    const toldIn = x => (JSON.parse(x.details).about ?? '').split('; ')
    const words = async (code, n) => (await tellings(code)).slice(n).flatMap(toldIn).join(', ')
    const cancelledNow = await words(f.code, had.cancelled)
    check(/swap out_of_date/.test(cancelledNow) && /dropped (staff )?(held|sent|not_configured)/.test(cancelledNow), `cancelled since: the class isn't confirmed to anyone, and the cruise's partner still hears it's off (${cancelledNow})`)
    const laterNow = await words(e1.bk.code, had.later)
    check(/^stop out_of_date, stay out_of_date$/.test(laterNow) && (await db.query('SELECT told FROM weather_change WHERE id = $1', [old])).rows[0].told['suppliers:ended'].email === 'done', `a later change of the stop applied: the older "not going ahead" isn't told (${laterNow})`)
    const now = async (code, n) => (await tellings(code)).slice(n).map(x => toldIn(x).map(t => t.split(' ')[0]).join('+')).join(', ')
    check(await now(c.code, had.crash) === 'dropped' && (await change(c.code)).told['suppliers:applied'].email === 'done', `the server stopped after the first: only the other is told, once (${await now(c.code, had.crash)})`)
    check(await now(owing.b.code, had.refused) === 'swap', `one email was refused: that one again, not the other (${await now(owing.b.code, had.refused)})`)
    check(await now(settled.b.code, had.before) === 'swap+dropped', `left part way before outcomes were kept: both, and Resend drops a repeat (${await now(settled.b.code, had.before)})`)
    check(await now(a.code, had.going) === '' && await now(bb.code, had.often) === '' && await now(d.code, had.over) === '', `not one being told now, nor one refused for two hours and tried 15 minutes ago, nor after a day (${[await now(a.code, had.going), await now(bb.code, had.often), await now(d.code, had.over)].map(x => x || 'none')})`)
    const dc = await change(d.code)
    const unheard = (await db.query(`SELECT detail FROM money_attention WHERE dedupe_key = $1`, [`untold:outcome:${dc.id}:ended`])).rows
    check(unheard.length === 1 && unheard[0].detail.includes(dc.suppliers.find(x => x.role === 'stop').name) && !unheard[0].detail.includes(dc.suppliers.find(x => x.role === 'stay').name) && dc.told['suppliers:ended'].email === 'gave_up', `after a day of refusals a person is told to call the one who never heard, once (#949, D398: ${unheard.map(x => x.detail)})`)
    const again = (await change(owing.b.code)).told['suppliers:applied']
    check(Date.now() - Date.parse(again.since) > 11 * 60_000 && Date.now() - Date.parse(again.at) < 60_000, `another try keeps when the first was, so it ends within Resend's day (${again.since}, ${again.at})`)
    const e3told = (await tellings(e3.bk.code)).slice(hadE3).map(x => JSON.parse(x.details).outcome)
    check(e3c.events.some(e => e.kind === 'ended') && e3told.join() === 'applied', `a change that ended and then applied after all: told as confirmed, never as ended after it (${e3told})`)
  }
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  // System → Weather back as it was
  if (rulesWere) {
    const now = await admin('GET', '/api/admin/rules/weather').catch(() => null)
    if (now?.json) await admin('PUT', '/api/admin/rules/weather', { settings: rulesWere, reason: 'Weather check: put back', basedOn: now.json.updatedAt }).catch(() => {})
  }
  if (twoStepWas !== null) await db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmail, twoStepWas])
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    for (const t of ['stay_tap', 'stay_order_item']) await db.query(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM weather_change WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    for (const t of ['stay_order', 'bank_transfer']) await db.query(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM invoice WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
    if (companyId) await db.query(`DELETE FROM corporate_account WHERE id = $1`, [companyId])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (productIds.length) {
    await db.query(`DELETE FROM stay_unit WHERE product_id = ANY($1)`, [productIds])
    await db.query(`DELETE FROM slot WHERE product_id = ANY($1)`, [productIds])
    await db.query(`DELETE FROM schedule_rule WHERE product_id = ANY($1)`, [productIds])
    await db.query(`DELETE FROM product WHERE id = ANY($1)`, [productIds])
  }
  await db.end()
  paystack.close()
  met.close()
}
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('\nAll weather change checks passed')
