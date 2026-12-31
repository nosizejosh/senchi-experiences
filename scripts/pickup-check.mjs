#!/usr/bin/env node
/**
 * Airport pick-ups end to end against a running server and its database
 * (#540, D262), with the seeded test pick-up (seeds/test-stays.json):
 *
 * - the quote prices one line per arrival, each for its own cars (seats and
 *   big bags), on its own day;
 * - more children's seats than the pick-up has, more people landing than the
 *   group, and flights on a stop that isn't a pick-up are refused;
 * - booking needs every arrival's flight and landing time, and a pick-up
 *   sent with no arrivals at all is refused on the guest site;
 * - the public API takes no flights: an assistant's pick-up is one car count
 *   for the whole group;
 * - a booking holds each arrival's cars and keeps one line per arrival with
 *   its flight and landing time;
 *   the guest's page and the staff page show them; the audit log never does;
 * - flights landing close together share cars when they say they may (#737,
 *   D333): one car's price, held once, on the first to land; the time they
 *   may be apart is System → Planner's;
 * - a staff quote shares a pick-up's price between its arrivals, to the
 *   pesewa.
 *
 * Usage: node scripts/pickup-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD (as in smoke.yml), the catalogue seeds,
 * and the admin as an owner of Senchi Retreat. Removes what it made.
 * Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}

const failures = []
const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) failures.push(label)
}

/** A person with a cookie jar. `ip` sets the address the rate limiter sees */
function person() {
  const jar = new Map()
  async function call(method, path, body, ip) {
    const headers = { origin: H }
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (ip) headers['x-forwarded-for'] = ip
    const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';')
      const i = pair.indexOf('=')
      const v = pair.slice(i + 1)
      if (v) jar.set(pair.slice(0, i), v)
      else jar.delete(pair.slice(0, i))
    }
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* empty */ }
    return { status: res.status, text, json }
  }
  return { call }
}

const iso = d => d.toISOString().slice(0, 10)
const inDays = n => iso(new Date(Date.now() + n * 86_400_000))
const DATE = inDays(33)
const PICKUP = 'test-kotoka-pickup'
const contact = { name: 'Pickup check guest', phone: '024 000 0000' }
const two = [
  { flight: 'kl589', at: '16:20', people: 3, childSeats: 1, bags: 4 },
  { flight: 'ba 81', at: '07:05', people: 2, childSeats: 0, bags: 9 }
]
const trip = (arrivals, extra = {}) => ({ theme: 'lake-day-out', date: DATE, guests: 5, stops: [{ product: PICKUP, arrivals }], ...extra })

const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const codes = new Set()

try {
  const seeded = (await db.query(`SELECT max_guests, bags_per_car, child_seats, guest_price_pesewas FROM product WHERE slug = $1 AND status = 'published' AND airport_pickup`, [PICKUP])).rows[0]
  if (!seeded) throw new Error(`Seed the catalogue first (${PICKUP} missing)`)
  const car = seeded.guest_price_pesewas

  console.log('== the quote: one line per arrival, its own cars')
  const guest = person()
  let r = await guest.call('POST', '/api/plan/quote', trip(two), '10.40.0.1')
  const [a, b] = r.json?.lines ?? []
  check(r.status === 200 && r.json.lines.length === 2, `two arrivals, two lines (got ${r.status}, ${r.json?.lines?.length})`)
  check(a?.arrival === 0 && a.units === 1 && a.amountPesewas === car && a.note === 'A car for up to 4 and 4 big bags', `3 people and 4 big bags: a car (got ${JSON.stringify(a && { units: a.units, amount: a.amountPesewas, note: a.note })})`)
  check(b?.arrival === 1 && b.units === 3 && b.amountPesewas === 3 * car && b.note === '3 cars for 2 people and 9 big bags', `2 people and 9 big bags: 3 cars (got ${JSON.stringify(b && { units: b.units, note: b.note })})`)
  check(r.json?.totalPesewas === 4 * car, `the total is 4 cars (got ${r.json?.totalPesewas})`)
  check(!r.text.includes('KL 589') && !r.text.includes('kl589'), 'the quote never says the flight back')
  r = await guest.call('POST', '/api/plan/quote', { ...trip([{ people: 2, childSeats: 0, bags: 1 }, { people: 1, childSeats: 0, bags: 1, day: 1 }]), stops: [{ product: PICKUP, arrivals: [{ people: 2, childSeats: 0, bags: 1 }, { people: 1, childSeats: 0, bags: 1, day: 1 }] }, 'test-riverside-room'], guests: 3, nights: 2 }, '10.40.0.2')
  check(r.status === 200 && r.json.lines[1]?.day === 1 && r.json.lines[1]?.date === inDays(34), `an arrival on the second day is priced on that day (got ${r.status}, ${JSON.stringify(r.json?.lines?.[1] && { day: r.json.lines[1].day, date: r.json.lines[1].date })})`)

  console.log('== refused')
  r = await guest.call('POST', '/api/plan/quote', trip([{ people: 3, childSeats: 2, bags: 3 }], { guests: 3 }), '10.40.0.3')
  check(r.status === 400 && /has 1 children's seat\. For more, use Ask a person/.test(r.text), `more children's seats than the pick-up has: 400 (got ${r.status})`)
  r = await guest.call('POST', '/api/plan/quote', trip(two, { guests: 4 }), '10.40.0.4')
  check(r.status === 400 && /More people land than are in the group/.test(r.text), `more people landing than the group: 400 (got ${r.status})`)
  r = await guest.call('POST', '/api/plan/quote', { theme: 'lake-day-out', date: DATE, guests: 2, stops: [{ product: 'test-riverside-room', arrivals: [{ people: 2 }] }] }, '10.40.0.5')
  check(r.status === 400 && /Flights go only on an airport pick-up/.test(r.text), `flights on a stop that isn't a pick-up: 400 (got ${r.status})`)

  console.log('== the public API takes no flights')
  r = await guest.call('POST', '/api/v1/quotes', trip(two), '10.40.0.6')
  check(r.status === 200 && r.json?.lines?.length === 1 && r.json.lines[0].units === 2, `one line, 2 cars for 5 people (got ${r.status}, ${JSON.stringify(r.json?.lines?.map(l => l.units))})`)

  console.log('== booking it')
  const admin = person()
  r = await admin.call('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  r = await admin.call('POST', '/api/bookings', { ...trip([{ ...two[0], flight: '' }, two[1]]), idempotencyKey: randomUUID(), contact, acceptTerms: true }, '10.40.1.1')
  check(r.status === 400 && /Add the flight number for Kotoka arrivals to Senchi\./.test(r.text), `no flight number: 400 (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin.call('POST', '/api/bookings', { theme: 'lake-day-out', date: DATE, guests: 5, stops: [PICKUP], idempotencyKey: randomUUID(), contact, acceptTerms: true }, '10.40.1.5')
  check(r.status === 400 && /Add the flight number and when it lands for Kotoka arrivals to Senchi\./.test(r.text), `the pick-up with no arrivals at all: 400 (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin.call('POST', '/api/bookings', { ...trip([two[0], { ...two[1], at: '' }]), idempotencyKey: randomUUID(), contact, acceptTerms: true }, '10.40.1.2')
  check(r.status === 400 && /Add when it lands/.test(r.text), `no landing time: 400 (got ${r.status})`)
  r = await admin.call('POST', '/api/bookings', { ...trip(two), idempotencyKey: randomUUID(), contact, acceptTerms: true }, '10.40.1.3')
  const booked = r.json
  codes.add(booked?.code)
  check(r.status === 201 && booked?.totalPesewas === 4 * car, `booked at 4 cars (got ${r.status}, ${booked?.totalPesewas})`)
  const held = (await db.query(`SELECT l.status, (SELECT sum(h.quantity)::int FROM hold h WHERE h.booking_line_id = l.id) AS cars FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order`, [booked?.code])).rows
  check(booked?.status === 'awaiting_payment' && held.every(l => l.status === 'held') && held.map(l => l.cars).join() === '1,3', `the cars are held for 15 minutes, 1 and 3 (got ${booked?.status}, ${JSON.stringify(held)})`)
  const lines = (await db.query(`SELECT l.start_time, l.units, l.arrival FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order`, [booked?.code])).rows
  check(lines.length === 2 && lines[0].arrival?.flight === 'KL 589' && lines[0].start_time === '16:20' && lines[0].units === 1 && lines[1].arrival?.flight === 'BA 81' && lines[1].start_time === '07:05' && lines[1].units === 3, `one line per arrival, with its flight and landing time (got ${JSON.stringify(lines)})`)
  const sorted = o => JSON.stringify(Object.fromEntries(Object.entries(o ?? {}).sort()))
  check(sorted(lines[0]?.arrival) === sorted({ flight: 'KL 589', at: '16:20', people: 3, childSeats: 1, bags: 4 }), 'the arrival keeps its people, children\'s seats and big bags')
  r = await guest.call('GET', `/api/bookings/${booked?.code}?token=${encodeURIComponent(booked?.token ?? '')}`)
  check(r.status === 200 && r.json?.lines?.[0]?.arrival?.flight === 'KL 589', `the guest's page has the flight (got ${r.status})`)
  r = await admin.call('GET', `/api/host/senchi/bookings/${booked?.code}`)
  check(r.status === 200 && r.json?.lines?.some(l => l.arrival?.flight === 'BA 81'), `the staff page has the flight (got ${r.status})`)
  const audit = (await db.query(`SELECT details FROM audit_log WHERE target_id = $1`, [booked?.code])).rows.map(x => x.details ?? '').join(' ')
  check(audit.length > 0 && !/KL ?589|BA ?81/i.test(audit), 'the audit log never has the flight')

  console.log('== flights landing close together share cars (#737, D333)')
  const close = (share, second = '16:45') => [{ flight: 'kl589', at: '16:20', people: 2, childSeats: 0, bags: 2, ...(share ? { share } : {}) }, { flight: 'ba 81', at: second, people: 2, childSeats: 0, bags: 2, ...(share ? { share } : {}) }]
  r = await guest.call('POST', '/api/plan/quote', trip(close(false), { guests: 4 }), '10.40.2.1')
  check(r.json?.totalPesewas === 2 * car, `nobody said they may share: two cars (got ${r.json?.totalPesewas})`)
  r = await guest.call('POST', '/api/plan/quote', trip(close(true), { guests: 4 }), '10.40.2.2')
  check(r.json?.totalPesewas === car && r.json.lines.map(l => l.units).join() === '1,0' && /Rides with the 16:20 flight/.test(r.json.lines[1].note), `25 minutes apart: one car, and who waits is said (got ${r.json?.totalPesewas}, ${JSON.stringify(r.json?.lines?.map(l => [l.units, l.note]))})`)
  r = await guest.call('POST', '/api/plan/quote', trip(close(true, '17:21'), { guests: 4 }), '10.40.2.3')
  check(r.json?.totalPesewas === 2 * car, `61 minutes apart: two cars (got ${r.json?.totalPesewas})`)
  r = await admin.call('POST', '/api/bookings', { ...trip(close(true), { guests: 4 }), idempotencyKey: randomUUID(), contact, acceptTerms: true, expectedTotalPesewas: car }, '10.40.2.4')
  const together = r.json
  codes.add(together?.code)
  check(r.status === 201 && together?.totalPesewas === car && together.priceChanged === false, `booked at one car (got ${r.status}, ${together?.totalPesewas})`)
  const ride = (await db.query(`SELECT l.units, l.amount_pesewas, l.arrival, (SELECT coalesce(sum(h.quantity), 0)::int FROM hold h WHERE h.booking_line_id = l.id) AS cars FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order`, [together?.code])).rows
  check(ride.length === 2 && ride.map(l => l.cars).join() === '1,0' && ride.every(l => l.arrival?.ride?.first === '16:20' && l.arrival.ride.last === '16:45') && ride[1].amount_pesewas === 0, `the car is held once, and each flight's line says it shares (got ${JSON.stringify(ride)})`)
  const kept = (await db.query(`SELECT rules->'airport_pickup'->>'shareMinutes' AS m FROM booking WHERE code = $1`, [together?.code])).rows[0]?.m
  check(kept === '60', `the booking keeps the time it was made with (got ${kept})`)
  // A move keeps the ride from the booking's own lines: this one as made when flights 85 minutes apart could share, which 60 wouldn't now
  await db.query(`UPDATE booking SET status = 'paid', hold_expires_at = NULL WHERE code = $1`, [together?.code])
  await db.query(`UPDATE booking_line l SET arrival = jsonb_set(CASE WHEN l.start_time = '16:45' THEN jsonb_set(l.arrival, '{at}', '"17:45"') ELSE l.arrival END, '{ride,last}', '"17:45"'), start_time = CASE WHEN l.start_time = '16:45' THEN '17:45' ELSE l.start_time END FROM booking b WHERE b.id = l.booking_id AND b.code = $1`, [together?.code])
  r = await admin.call('POST', `/api/host/senchi/bookings/${together?.code}/move`, { date: inDays(50), reason: 'The ride stays whole', partnersAgreed: true })
  const movedRide = (await db.query(`SELECT l.on_date::text AS d, l.units FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order`, [together?.code])).rows
  const movedTotal = (await db.query(`SELECT total_pesewas FROM booking WHERE code = $1`, [together?.code])).rows[0]?.total_pesewas
  check(r.status === 200 && movedTotal === car && movedRide.map(l => `${l.d} ${l.units}`).join() === `${inDays(50)} 1,${inDays(50)} 0`, `moved to another day, the ride stays whole at one car (got ${r.status} ${r.status === 200 ? "" : r.json?.statusMessage}, ${movedTotal}, ${JSON.stringify(movedRide)})`)

  // A partner who confirms each booking is asked once for a ride, on the flight that has the cars
  await db.query(`UPDATE product SET booking_mode = 'on_request' WHERE slug = $1`, [PICKUP])
  try {
    r = await admin.call('POST', '/api/bookings', { ...trip(close(true), { guests: 4 }), idempotencyKey: randomUUID(), contact, acceptTerms: true }, '10.40.2.5')
  }
  finally {
    await db.query(`UPDATE product SET booking_mode = 'instant' WHERE slug = $1`, [PICKUP])
  }
  codes.add(r.json?.code)
  const askedOf = (await db.query(`SELECT l.status, l.unit_label FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order`, [r.json?.code])).rows
  check(askedOf.map(l => `${l.status}: ${l.unit_label}`).join(' | ') === 'requested: 1 car for 2 flights, 16:20 to 16:45 | held: 2 people in the 16:20 flight\'s cars', `the partner is asked once for the ride (got ${JSON.stringify(askedOf)})`)

  console.log('== a staff quote shares the pick-up\'s price between its arrivals')
  r = await admin.call('POST', '/api/bookings', { ...trip(two, { theme: 'team-day-out', guests: 5 }), idempotencyKey: randomUUID(), contact, acceptTerms: true }, '10.40.1.4')
  const asked = r.json
  codes.add(asked?.code)
  check(r.status === 201 && asked?.status === 'requested', `a team day-out with a pick-up is a request (got ${r.status}, ${asked?.status})`)
  r = await admin.call('POST', `/api/host/senchi/bookings/${asked?.code}/quote`, { lines: [{ product: PICKUP, amountPesewas: 400000, reason: 'Two cars at the group rate' }], validUntil: inDays(7) })
  const shared = (await db.query(`SELECT l.amount_pesewas FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order`, [asked?.code])).rows.map(x => x.amount_pesewas)
  const total = (await db.query(`SELECT total_pesewas FROM booking WHERE code = $1`, [asked?.code])).rows[0]?.total_pesewas
  check(r.status === 200 && JSON.stringify(shared) === JSON.stringify([100000, 300000]) && total === 400000, `GH₵4,000 shared by cars, 1 and 3, adding up to the total (got ${r.status}, ${JSON.stringify(shared)}, ${total})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  if (codes.size) await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [[...codes].filter(Boolean)])
  await db.query(`DELETE FROM booking WHERE contact_name = 'Pickup check guest'`)
  await db.query(`UPDATE slot SET held = 0 WHERE held > 0 AND NOT EXISTS (SELECT 1 FROM hold h WHERE h.slot_id = slot.id AND h.status = 'active')`)
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} pick-up check(s) failed`)
  process.exit(1)
}
console.log('\nAll pick-up checks passed')
