#!/usr/bin/env node
/**
 * Which car is coming (#1123, D533, D534) end to end, with stand-ins for
 * Paystack and Arkesel. Starts its own copy of the production build: no other
 * server may run on this database, since its jobs would take these messages.
 *
 * - who may see what can go and choose it, each way in;
 * - a car or a driver out at that time isn't offered and is refused, two people
 *   choosing at once get one car, and one that can't go is never sent;
 * - a bigger car goes for the same price; a smaller one only once the guest
 *   has said yes, from their own booking, in time; its owner is then paid that
 *   car's price and the difference waits for a person's yes, never sent;
 * - the guest reads the car and a first name before, the plate and the number
 *   only from two hours before, and is sent them once;
 * - a ride that moves needs its car chosen again;
 * - the evening before, its owner is reminded and then its host;
 * - the pages on a phone and a laptop, with axe; no plate or number in a log.
 *
 * Usage: SERVER_LOG=server.log NODE_ENV=test node scripts/ride-car-check.mjs
 * SHOTS=<folder> keeps pictures. Needs the smoke test's environment, Chrome
 * and the catalogue seeds. Removes what it made.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, fakePaystack, handled, inDays, notify, person, sleep, waitFor, wakeWorker } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD')
  process.exit(2)
}
if (await fetch(`${H}/api/health`).catch(() => null)) {
  console.error('Stop the server on port 3000 first: its jobs would take these messages')
  process.exit(2)
}

const { check, failures } = checker()
const { SHOTS } = process.env
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const LOG = process.env.SERVER_LOG ?? '/tmp/ride-car-check.log'
const logFrom = (() => { try { return readFileSync(LOG, 'utf8').length } catch { return 0 } })()
const [GUEST, PARTNER] = ['+233240000091', '+233205550191']
const KWAME = '+233240000093'
const s = randomUUID().slice(0, 6)
const NAME = `Ridecar Guest ${s}`
const CODE = `RC${s.toUpperCase()}`
const adminEmail = adminEmails.split(',')[0].trim()

/* Arkesel */
const sms = []
const arkesel = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => { sms.push(JSON.parse(raw)); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ status: 'success', data: [{ id: `ark-${sms.length}` }] })) })
})
await new Promise(r => arkesel.listen(4011, '127.0.0.1', r))
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (text, args = []) => (await db.query(text, args)).rows
const one = async (text, args = []) => (await q(text, args))[0]
const startedAt = (await one('SELECT now() AS t')).t
const texts = to => sms.filter(m => m.recipients[0] === to.slice(1)).map(m => m.message)
const driverTexts = code => texts(GUEST).filter(t => /your driver/.test(t) && t.includes(code))

const log = openSync(LOG, 'a')
let server, exited, browser
async function start() {
  server = spawn(process.execPath, ['.output/server/index.mjs'], {
    env: { ...process.env, NODE_ENV: 'production', PORT: '3000', NUXT_APP_URL: H, NUXT_MESSAGES_LIVE: 'false', NUXT_MESSAGES_ALLOWLIST: [GUEST, PARTNER].join(','), NUXT_SMS_PROVIDER: 'arkesel', NUXT_SMS_API_KEY: 'ci-sms-dummy', NUXT_SMS_SENDER_ID: 'SenchiCI', NUXT_SMS_API_BASE: 'http://localhost:4011' },
    stdio: ['ignore', log, log]
  })
  exited = new Promise(resolve => server.once('exit', resolve))
  if (!await waitFor(() => fetch(`${H}/api/health`).then(r => r.ok).catch(() => false), ok => ok, { ceilingMs: 60_000 })) throw new Error('the server didn\'t start')
}
async function stop() {
  server?.kill('SIGTERM')
  const gone = () => !server || server.exitCode !== null || server.signalCode !== null
  if (!await waitFor(gone, x => x, { ceilingMs: 15_000 })) server.kill('SIGKILL')
  await exited
}

const [admin, anon, owner, member, other, hostAdmin] = Array.from({ length: 6 }, () => person(H))
const made = { users: [], orgs: [], products: [], codes: [], eventKeys: [] }
let ip = 0
const guestIp = () => `10.91.${Math.floor(++ip / 200)}.${ip % 200}`
const setting = (key, value) => q('INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()', [key, JSON.stringify(value)])
/** The server keeps a rule it read for 15 seconds, and nothing outside it can see that copy go: the one fixed wait here */
const settle = () => sleep(16_000)
async function look() {
  const r = await admin('POST', '/api/admin/playbooks/look')
  if (r.status !== 202) throw new Error(`asking for a look returned ${r.status}`)
  const state = await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [r.json.job]))?.state, x => ['completed', 'failed'].includes(x), { ceilingMs: 60_000 })
  if (state !== 'completed') throw new Error(`the look: ${state}`)
}
const idle = () => waitFor(async () => Number((await one(`SELECT count(*) AS n FROM pgboss.job WHERE name = 'tripdays.next' AND state IN ('created', 'retry', 'active') AND start_after <= now()`)).n), n => n === 0, { ceilingMs: 60_000 })
const jobs = (what, line) => q(`SELECT start_after, state FROM pgboss.job WHERE name = 'tripdays.next' AND data->>'do' = $1 AND data->>'line' = $2 ORDER BY created_on`, [what, line])

const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`))?.id
if (!host) throw new Error('Seed the catalogue first')
const MINE = `key IN ('rules.r27', 'rules.playbooks', 'rules.trip_days', 'rules.rides', 'rules.live_day')`
const before = { settings: await q(`SELECT key, value, updated_by, updated_at FROM platform_setting WHERE ${MINE}`) }
const SLUG = { trip: `rc-trip-${s}`, mini: `rc-mini-${s}`, big: `rc-big-${s}`, alone: `rc-alone-${s}` }
const RIDES = { sellTrips: 'yes', routeKm: 5, cityKm: 15, mostReachKm: 800, mostRoutes: 40, mostWaitHours: 12, petrolLitrePesewas: 1380, dieselLitrePesewas: 1728, litresCar: 9, litresBigCar: 12, litresMinibus: 12, litresBus: 22 }

async function makePartner(name, slug, phone) {
  const id = randomUUID()
  made.orgs.push(id)
  await q(`INSERT INTO organization (id, name, slug, is_partner, joined_as) VALUES ($1, $2, $3, true, 'partner')`, [id, name, slug])
  const { id: deal } = await one(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES (gen_random_uuid(), $1, $2, 'net_rate') RETURNING id`, [host, id])
  await q(`INSERT INTO partner_profile (id, organization_id, partner_type, whatsapp_contact) VALUES (gen_random_uuid(), $1, 'driver', $2)`, [id, phone])
  return { id, deal, slug }
}
async function makeUser(who, orgId, role, name) {
  const [email, password] = [`rc-${name.toLowerCase().replaceAll(' ', '-')}-${s}@example.com`, `Rc-${s}-Passw0rd!`]
  const r = await admin('POST', '/api/auth/admin/create-user', { email, password, name, role: 'user' })
  if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
  const { id } = await one('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [email])
  made.users.push(id)
  await q('INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, $3, now())', [orgId, id, role])
  const signedIn = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.97.1.${made.users.length}`)
  if (signedIn.status !== 200) throw new Error(`sign-in as ${name} returned ${signedIn.status}`)
  return { email, password }
}
const PLATE = n => `RC ${n}-21`
/** A car on a list, looked at, with both papers read and in date */
async function addCar(org, n, type, seats, o = {}) {
  const [id, doc] = [randomUUID(), randomUUID()]
  await q(`INSERT INTO vehicle (id, organization_id, type, seats, make, model, year, colour, plate, plate_key, price, cleared_at, big_bags, off_road_since) VALUES ($1, $2, $3, $4, 'Toyota', $5, 2020, $6, $7, $8, $9, now(), 6, $10)`, [id, org, type, seats, o.model ?? 'Hiace', o.colour ?? 'White', PLATE(n), `RC${n}21`, { mode: 'km', kmPesewas: o.km ?? 2000, leastPesewas: 20_000 }, o.offRoad ? new Date() : null])
  await q(`INSERT INTO file (id, organization_id, original_name, file_name, mime_type, file_type, size, path, storage_provider) VALUES ($1, $2, 'p.pdf', 'p.pdf', 'application/pdf', 'application', 5, $3, 'local')`, [doc, org, `org/${org}/rc/${doc}.pdf`])
  for (const kind of ['insurance', 'roadworthy']) await q(`INSERT INTO vehicle_paper (id, organization_id, vehicle_id, kind, expires_on, file_id, checked_at) VALUES (gen_random_uuid(), $1, $2, $3, current_date + $5::int, $4, now())`, [org, id, kind, doc, o.papersDays ?? 300])
  return id
}
async function makeProduct(p, slug, name, vehicle, seats, o = {}) {
  const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, max_guests, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, vehicle, from_fleet, trip_priced, ride, duration_minutes)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'transfer', $5, 'car', $6, $7, $8, 'instant', 'published', true, true, current_date, $9, $10, $10, $11, 60) RETURNING id`, [host, p.id, p.deal, slug, name, seats, o.net ?? 20_000, o.guest ?? 26_300, vehicle, !!o.trip, o.ride ?? null])
  made.products.push(id)
  await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, 40, current_date)`, [host, id, o.times ?? ['07:00', '09:00', '15:00']])
  return id
}
/** Booked and paid for. `time`: when its car goes, which a host would have agreed */
async function book(stops, date, guests, time, promo) {
  const r = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date, guests, stops, ...(promo ? { code: promo } : {}), idempotencyKey: randomUUID(), contact: { name: NAME, phone: GUEST }, acceptTerms: true }, guestIp())
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 300)}`)
  made.codes.push(r.json.code)
  const c = await admin('POST', `/api/bookings/${r.json.code}/pay`, { token: r.json.token }, guestIp())
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  made.eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  const code = r.json.code
  if (time) await q('UPDATE booking_line SET start_time = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)', [code, time])
  const line = await one('SELECT l.*, b.status AS booking_status FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order LIMIT 1', [code])
  return { code, token: r.json.token, line: line.id, row: line }
}
const view = async b => (await anon('GET', `/api/bookings/${b.code}?token=${b.token}`, undefined, guestIp()))
const rideOf = async b => (await view(b)).json?.rides?.[0]
const answer = (b, id, yes, token = b.token) => anon('POST', `/api/bookings/${b.code}/ride-car`, { token, id, yes }, guestIp())
const moveTo = async (b, day, time) => {
  await q(`UPDATE booking SET on_date = ${day} WHERE code = $1`, [b.code])
  await q(`UPDATE booking_line SET on_date = ${day}, start_time = coalesce($2, start_time) WHERE id = $1`, [b.line, time ?? null])
}
const hhmm = ms => new Date(ms).toISOString().slice(11, 16)

async function work() {
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  await setting('rules.rides', RIDES)
  await start()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  await q('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
  const mine = await makePartner(`Check Cars ${s}`, `rc-mine-${s}`, PARTNER)
  const next = await makePartner(`Check Vans ${s}`, `rc-next-${s}`, '+233205550192')
  const cars = {
    a: await addCar(mine.id, 1001, 'minibus', 14), b: await addCar(mine.id, 1002, 'minibus', 14), bus: await addCar(mine.id, 1003, 'bus', 29, { model: 'Coaster' }),
    small: await addCar(mine.id, 1004, 'big_car', 6, { km: 1000, model: 'Highlander', colour: 'Black' }), off: await addCar(mine.id, 1005, 'minibus', 14, { offRoad: true }), papers: await addCar(mine.id, 1006, 'minibus', 14, { papersDays: 2 }), tiny: await addCar(mine.id, 1007, 'car', 4, { km: 700, model: 'Vitz' })
  }
  const theirs = await addCar(next.id, 2001, 'minibus', 14)
  const TEMA = { id: 'tema', name: 'Tema', lat: 5.6698, lng: -0.0166, region: 'Greater Accra' }
  await q(`INSERT INTO ride_terms (organization_id, terms, cleared_at) VALUES ($1, $2, now())`, [mine.id, { base: TEMA, reachKm: 300, comePercent: 0, homePercent: 50, routes: [] }])
  await makeProduct(mine, SLUG.trip, 'Ride by minibus', 'minibus', 14, { trip: true })
  await makeProduct(mine, SLUG.mini, 'To the lake by minibus', 'minibus', 14, { ride: `Lake ${s}`, net: 90_000, guest: 105_600 })
  await makeProduct(mine, SLUG.big, 'To the lake by big car', 'big_car', 6, { ride: `Lake ${s}`, net: 60_000, guest: 70_400 })
  await makeProduct(mine, SLUG.alone, 'To the market by minibus', 'minibus', 14, { net: 50_000, guest: 58_700 })
  const login = await makeUser(owner, mine.id, 'owner', 'Car Owner')
  await makeUser(member, mine.id, 'member', 'Car Hand')
  await makeUser(other, next.id, 'owner', 'Van Owner')
  await makeUser(hostAdmin, host, 'admin', 'Host Admin')
  const D = `/api/partner/${mine.slug}/drivers`
  const at = b => `${D}/${b.line}/cars`
  const kwame = { no: 1, name: 'Kwame Check', phone: '024 000 0093' }
  const yaw = { no: 1, name: 'Yaw Check', phone: '024 000 0094' }
  const TRIP = { product: SLUG.trip, trip: { from: 'builtin:kotoka-airport', to: 'builtin:akosombo' } }
  const DAY = inDays(5)

  console.log('== who may choose, and what can go')
  const b1 = await book([TRIP], DAY, 6, '07:00')
  const tries = [await anon('GET', at(b1)), await member('GET', at(b1)), await other('GET', at(b1)), await other('GET', `/api/partner/${next.slug}/drivers/${b1.line}/cars`), await member('PUT', at(b1), { ...kwame, vehicle: cars.a }), await other('PUT', `/api/partner/${next.slug}/drivers/${b1.line}/cars`, { ...kwame, vehicle: theirs })]
  check(tries.map(x => x.status).join() === '401,403,403,404,403,404', `signed out, a member, another partner each way: ${tries.map(x => x.status)}`)
  r = await owner('GET', at(b1))
  const of = (x, id) => x.json?.choices?.find(c => c.id === id)
  check(r.status === 200 && ['a', 'b'].every(k => of(r, cars[k]).fit === 'same' && !of(r, cars[k]).why) && of(r, cars.bus).fit === 'bigger' && of(r, cars.small).fit === 'smaller', `its own cars by size (${r.status} ${JSON.stringify(r.json?.choices?.map(c => [c.plate, c.fit, c.why]))})`)
  check(/road/i.test(of(r, cars.off).why) && /ran out/.test(of(r, cars.papers).why) && /4 seats, and they need 6/.test(of(r, cars.tiny).why), 'off the road, a paper that runs out first, and too few seats, each with why')
  check(!r.text.includes(NAME) && !r.text.includes('240000091') && !r.text.includes(PLATE(2001)), 'nothing about the guest, and nobody else\'s cars')
  const refused = [await owner('PUT', at(b1), { ...kwame, vehicle: cars.off }), await owner('PUT', at(b1), { ...kwame, vehicle: cars.papers }), await owner('PUT', at(b1), { ...kwame, vehicle: cars.tiny }), await owner('PUT', at(b1), { ...kwame, vehicle: theirs }), await owner('PUT', at(b1), { ...kwame, vehicle: cars.a, phone: '12' }), await owner('PUT', at(b1), { ...kwame, no: 2, vehicle: cars.a }), await owner('PUT', at(b1), { ...kwame, vehicle: cars.a, fit: 'same' })]
  check(refused.map(x => x.status).join() === '409,409,409,404,422,404,400', `sent all the same: off the road, no paper, no seats, another's car, no number, a second car, a fit of its own: ${refused.map(x => x.status)}`)
  check((await owner('PUT', `${D}/${b1.line}`, { name: 'Kofi', phone: '024 000 0093', car: 'Some car, GR 1-20' })).status === 409, 'a ride sold from the list takes no car typed in')

  console.log('== a car like they booked goes at once')
  r = await owner('PUT', at(b1), { ...kwame, vehicle: cars.a }); await idle()
  check(r.status === 200 && r.json.asked === false && !driverTexts(b1.code).length, `chosen, and the guest isn't written to yet (${r.status} ${r.text.slice(0, 120)})`)
  let v = await view(b1)
  let ride = v.json?.rides?.[0]
  check(ride?.cars[0]?.words === 'White Toyota Hiace' && ride.cars[0].driver === 'Kwame' && ride.cars[0].plate === null && ride.cars[0].phone === null && ride.opensAt === `${DAY}T05:00:00.000Z`, `the guest reads the car, a first name and when the rest shows (${JSON.stringify(ride)?.slice(0, 260)})`)
  check(!/RC ?1001|240000093|Kwame Check/.test(v.text), 'and nothing of the plate, the number or a surname is in the answer')
  const [job] = await jobs('tell-driver', b1.line)
  check(!!job && Math.abs(new Date(job.start_after) - Date.parse(`${DAY}T05:00:00Z`)) < 5000, `they are written to two hours before (${job?.start_after?.toISOString()})`)
  await owner('PUT', at(b1), { ...kwame, vehicle: cars.a })
  check((await jobs('tell-driver', b1.line)).length === 1, 'the same again changes nothing')

  console.log('== out at that time: not offered, and refused')
  const b2 = await book([TRIP], DAY, 6, '09:00')
  r = await owner('GET', at(b2))
  const until = of(r, cars.a).why
  check(/^Out until \d\d:\d\d$/.test(until ?? '') && r.json.drivers.find(d => d.name === 'Kwame Check')?.why === until, `the car and its driver are out (${until})`)
  const busy = [await owner('PUT', at(b2), { ...yaw, vehicle: cars.a }), await owner('PUT', at(b2), { ...kwame, vehicle: cars.b })]
  check(busy.every(x => x.status === 409) && /driving another ride/.test(busy[1].text), `the car and the driver, each refused (${busy.map(x => x.status)})`)
  const b3 = await book([TRIP], DAY, 6, '18:00')
  check((await owner('PUT', at(b3), { ...kwame, vehicle: cars.a })).status === 200, 'both are back for a ride that evening')
  const b4 = await book([TRIP], DAY, 6, '09:30')
  const two = await Promise.all([owner('PUT', at(b2), { ...yaw, vehicle: cars.b }), owner('PUT', at(b4), { no: 1, name: 'Ama Check', phone: '024 000 0095', vehicle: cars.b })])
  check(two.map(x => x.status).sort().join() === '200,409', `two at once for one car: one has it (${two.map(x => x.status)})`)
  const without = two[0].status === 200 ? b4 : b2

  console.log('== a bigger one for the same price')
  const paid0 = (await one('SELECT amount_pesewas AS a, unit_net_pesewas AS n, net_pesewas AS t FROM booking_line WHERE id = $1', [without.line]))
  r = await owner('PUT', at(without), { no: 1, name: 'Esi Check', phone: '024 000 0096', vehicle: cars.bus })
  const paid1 = (await one('SELECT amount_pesewas AS a, unit_net_pesewas AS n, net_pesewas AS t FROM booking_line WHERE id = $1', [without.line]))
  check(r.status === 200 && r.json.asked === false && JSON.stringify(paid0) === JSON.stringify(paid1), `goes with no question, and no amount changes (${r.status})`)

  console.log('== a smaller one only if the guest says yes')
  const b5 = await book([TRIP], inDays(8), 6, '07:00')
  const line5 = await one('SELECT unit_price_pesewas AS price, unit_net_pesewas AS net, trip FROM booking_line WHERE id = $1', [b5.line])
  r = await owner('GET', at(b5))
  const small = of(r, cars.small)
  // The same road in its own price: 10 cedis a kilometre, and half of that on the way home
  const net = Math.round((line5.trip.roads.trip * 1000 + line5.trip.roads.home * 500) / 100) * 100
  const guestPays = Math.ceil(net * 1.15 / (1 - 0.0195) / 100) * 100
  check(small.paid === net && small.back === line5.price - guestPays && small.back > 0, `it says what its owner is paid and the guest gets back (got ${small.paid} ${small.back}, want ${net} ${line5.price - guestPays})`)
  r = await owner('PUT', at(b5), { ...kwame, vehicle: cars.small, back: small.back - 100 }); check(r.status === 409 && /changed/.test(r.text), `another amount than was shown → 409 (${r.status})`)
  r = await owner('PUT', at(b5), { ...kwame, vehicle: cars.small, back: small.back }); await idle()
  const asked = texts(GUEST).filter(t => t.includes('smaller car') && t.includes(b5.code))
  check(r.status === 200 && r.json.asked && asked.length === 1 && /Black Toyota Highlander with 6 seats/.test(asked[0]) && asked[0].includes(`/booking/${b5.code}`) && !asked[0].includes('RC 1004'), `the guest is asked once, with the way to their booking (${asked[0]})`)
  let mineNow = (await owner('GET', D)).json.pickups.find(p => p.lineId === b5.line)
  check(mineNow.ride.needsCar && mineNow.ride.cars[0].state === 'asked' && !(await one('SELECT 1 FROM trip_driver WHERE booking_line_id = $1', [b5.line])), 'until they answer, the ride has no car')
  ride = await rideOf(b5)
  check(ride?.ask?.backPesewas === small.back && ride.ask.seats === 6 && !ride.cars.length, `the question is on their booking (${JSON.stringify(ride?.ask)})`)
  const wrong = [await answer(b5, ride.ask.id, true, b1.token), await answer(b1, ride.ask.id, true), await answer(b5, randomUUID(), true), await anon('POST', `/api/bookings/${b5.code}/ride-car`, { token: b5.token, id: ride.ask.id, yes: true, backPesewas: 1 }, guestIp())]
  check(wrong.map(x => x.status).join() === '404,404,404,400', `another booking's link, another booking's question, none, an amount of their own: ${wrong.map(x => x.status)}`)
  r = await answer(b5, ride.ask.id, false)
  mineNow = (await owner('GET', D)).json.pickups.find(p => p.lineId === b5.line)
  check(r.status === 200 && mineNow.ride.refused && mineNow.ride.needsCar && (await answer(b5, ride.ask.id, true)).status === 409, `no: the one they booked has to go, and the answer stands (${r.status})`)
  await owner('PUT', at(b5), { ...kwame, vehicle: cars.small, back: small.back }); await idle()
  ride = await rideOf(b5)
  const both = await Promise.all([answer(b5, ride.ask.id, true), answer(b5, ride.ask.id, true)]); await idle()
  const after = await one('SELECT amount_pesewas AS a, net_pesewas AS net, unit_price_pesewas AS price FROM booking_line WHERE id = $1', [b5.line])
  const waiting = await waitFor(() => q(`SELECT * FROM approval WHERE kind = 'refund' AND created_at >= $1 AND input->>'reference' LIKE $2`, [startedAt, `${b5.code}%`]), x => x.length > 0)
  check(both.every(x => x.status === 200) && waiting.length === 1 && Number(waiting[0].input.amountPesewas) === small.back && waiting[0].status === 'waiting', `yes, tapped twice: the difference waits once for a person (${both.map(x => x.status)}, ${waiting.length}, ${waiting[0]?.input?.amountPesewas})`)
  check(after.net === net && after.price === line5.price && !(await q('SELECT 1 FROM payment_refund WHERE booking_id = (SELECT id FROM booking WHERE code = $1)', [b5.code])).length && !paystack.state.refunds?.length, `its owner is paid that car's price, and no money has moved (${after.net})`)
  check((await rideOf(b5)).cars[0].words === 'Black Toyota Highlander', 'and the guest reads the smaller car now')
  r = await owner('GET', at(b5)); check(of(r, cars.small).fit === 'same' && of(r, cars.a).fit === 'bigger' && r.json.paidNow === net, 'anything from its size up can go now, at that price')
  const no = await admin('POST', `/api/admin/approvals/${waiting[0].id}/decline`, { reason: 'Ride car check' })
  const told5 = await waitFor(() => q(`SELECT kind, amount_pesewas FROM money_attention WHERE booking_code = $1`, [b5.code]), x => x.length > 0)
  check(no.status === 200 && told5.length === 1 && told5[0].kind === 'refund_not_started' && told5[0].amount_pesewas === small.back, `somebody declines it: the team is told the guest was promised it (${no.status}, ${JSON.stringify(told5)})`)

  console.log('== a second smaller one, and a price with an offer code')
  const b12 = await book([TRIP], inDays(15), 4, '07:00')
  const sayYes = async (b, car) => {
    const c = of(await owner('GET', at(b)), car)
    const sent = await owner('PUT', at(b), { ...kwame, vehicle: car, back: c.back })
    const q1 = (await rideOf(b))?.ask
    const a = await answer(b, q1?.id, true); await idle()
    return { back: c.back, ok: sent.status === 200 && a.status === 200 }
  }
  const refundsOf = async b => (await q(`SELECT (input->>'amountPesewas')::int AS n FROM approval WHERE kind = 'refund' AND created_at >= $1 AND input->>'reference' LIKE $2 ORDER BY created_at`, [startedAt, `${b.code}%`])).map(x => x.n)
  // The 4-seat car alone, asked of a booking that never had the other
  const b13 = await book([TRIP], inDays(16), 4, '07:00')
  const alone = of(await owner('GET', at(b13)), cars.tiny).back
  const [first, second] = [await sayYes(b12, cars.small), await sayYes(b12, cars.tiny)]
  const gone = await refundsOf(b12)
  check(first.ok && second.ok && gone.length === 2 && first.back + second.back === alone && gone[0] + gone[1] === alone, `a big car, then a smaller one yet: together what the small one alone gives back (${gone} = ${alone})`)
  await q(`INSERT INTO promo_code (id, code, label, amounts, max_uses) VALUES (gen_random_uuid(), $1, 'Ride car check', '{"lake-day-out": 50000}', 9)`, [CODE])
  const b14 = await book([TRIP], inDays(17), 4, '07:00', CODE)
  const paid14 = await one('SELECT total_pesewas AS total, discount_pesewas AS off FROM booking WHERE code = $1', [b14.code])
  const part = of(await owner('GET', at(b14)), cars.tiny).back
  const want = alone * paid14.total / (paid14.total + paid14.off)
  check(paid14.off === 50_000 && Math.abs(part - want) <= 1, `with GH₵500 off by a code they get back the part they paid (got ${part}, want ${Math.round(want)} of ${alone})`)

  console.log('== the question closes')
  const b6 = await book([{ product: SLUG.mini }], inDays(9), 5, '07:00')
  r = await owner('GET', at(b6)); const lake = of(r, cars.small)
  check(lake.paid === 60_000 && lake.back === 105_600 - 70_400, `a ride with one price: what the same ride costs in a car like it (${lake.paid} ${lake.back})`)
  await owner('PUT', at(b6), { ...kwame, vehicle: cars.small, back: lake.back }); await idle()
  ride = await rideOf(b6)
  await q(`UPDATE ride_car SET ask_until = now() - interval '1 minute' WHERE id = $1`, [ride.ask.id])
  r = await answer(b6, ride.ask.id, true)
  check(r.status === 409 && !(await rideOf(b6)) && (await owner('GET', D)).json.pickups.find(p => p.lineId === b6.line).ride.cars[0].state === 'lapsed', `no answer by then: the one they booked stays (${r.status})`)
  const b7 = await book([{ product: SLUG.alone }], inDays(9), 5, '15:00')
  check(/can't work out/.test(of(await owner('GET', at(b7)), cars.small).why), 'with nothing to say what a smaller one costs, it isn\'t offered')
  const b8 = await book([TRIP], inDays(1), 6, '23:30')
  await moveTo(b8, 'current_date')
  check(/Too late/.test(of(await owner('GET', at(b8)), cars.small).why), 'nor on the day')

  console.log('== the plate and the number, from two hours before')
  // An hour from now, unless that is tomorrow
  const soon = hhmm(Math.min(Date.now() + 3_600_000, Date.parse(`${inDays(0)}T23:59:00Z`)))
  await moveTo(b1, 'current_date', soon)
  const moved = (await owner('GET', D)).json.pickups.find(p => p.lineId === b1.line)
  check(moved?.ride.needsCar && !moved.driver && !(await rideOf(b1)), 'moved to another day: its car has to be chosen again')
  // The job asked for before the move, or the night's look, has nothing to send
  await q(`UPDATE pgboss.job SET start_after = now() WHERE name = 'tripdays.next' AND state = 'created' AND data->>'line' = $1`, [b1.line])
  await wakeWorker(db, 'tripdays.next'); await idle()
  check(!driverTexts(b1.code).length, 'and the guest isn\'t sent the car of the day it was on')
  // Its papers are good today, and the evening ride is another day's
  r = await owner('PUT', at(b1), { ...kwame, vehicle: cars.a }); await idle()
  const told = driverTexts(b1.code)
  check(r.status === 200 && told.length === 1 && [PLATE(1001), 'Kwame Check', KWAME, soon].every(x => told[0].includes(x)), `chosen inside the two hours: the guest is sent it at once, and once (${told.length}: ${told[0]})`)
  const live = await anon('GET', `/api/bookings/${b1.code}/live?token=${b1.token}`, undefined, guestIp())
  const stop1 = live.json?.stops?.find(x => x.lineId === b1.line)
  check(stop1?.cars?.[0]?.plate === PLATE(1001) && stop1.cars[0].phone === KWAME && stop1.cars[0].driver === 'Kwame', `the live day has the plate and the number (${JSON.stringify(stop1?.cars)})`)
  const staff = await hostAdmin('GET', `/api/host/senchi/bookings/${b1.code}`)
  check(staff.status === 200 && staff.text.includes(b1.code) && !/RC ?1001|240000093/.test(staff.text), `nor does a host's own page of the booking (${staff.status})`)
  const link = await anon('POST', `/api/bookings/${b1.code}/share`, { token: b1.token, on: true }, guestIp())
  const family = await anon('GET', `/api/live/${String(link.json?.path ?? '').split('/').pop()}`, undefined, guestIp())
  check(family.status === 200 && !/RC ?1001|Kwame|240000093/.test(family.text), `the family link has neither (${family.status})`)
  const late = await view(b3); check(!/RC ?1001|240000093/.test(late.text), 'nor has another trip of the same car')

  console.log('== a car that can\'t go any more')
  const b15 = await book([TRIP], inDays(3), 6, '12:00')
  await owner('PUT', at(b15), { ...yaw, vehicle: cars.b }); await idle()
  check((await rideOf(b15))?.cars.length === 1, 'chosen, and on the guest\'s page')
  // The morning of the trip: its day is here, and the car broke down
  const toDay = async () => { await moveTo(b15, 'current_date', soon); await q('UPDATE ride_car SET for_date = current_date WHERE booking_line_id = $1', [b15.line]) }
  await toDay()
  await q('UPDATE vehicle SET off_road_since = now() WHERE id = $1', [cars.b])
  const kick = async () => { await q(`UPDATE pgboss.job SET start_after = now() WHERE name = 'tripdays.next' AND state = 'created' AND data->>'line' = $1`, [b15.line]); await wakeWorker(db, 'tripdays.next'); await idle() }
  const mailed = () => q(`SELECT id FROM activity_event WHERE action = 'ride.car_cant_go_emailed' AND subject_id = $1 AND at >= $2`, [mine.id, startedAt])
  await kick(); await kick()
  const board15 = (await owner('GET', D)).json.pickups.find(p => p.lineId === b15.line)
  const live15 = await anon('GET', `/api/bookings/${b15.code}/live?token=${b15.token}`, undefined, guestIp())
  check(!driverTexts(b15.code).length && (await mailed()).length === 1 && board15.ride.needsCar && !/RC ?1002|240000094/.test(live15.text) && !(await rideOf(b15)), `broken down that morning: the guest isn't sent it and doesn't read it, and its owner hears once (${driverTexts(b15.code).length}, ${(await mailed()).length}, ${board15.ride.cars[0]?.problem})`)
  await q('UPDATE vehicle SET off_road_since = NULL WHERE id = $1', [cars.b])
  await kick()
  check(driverTexts(b15.code).length === 1 && driverTexts(b15.code)[0].includes(PLATE(1002)), 'mended: the guest is sent it, with nobody choosing again')

  console.log('== the evening before')
  const b9 = await book([TRIP], inDays(1), 6, '12:00')
  await setting('rules.playbooks', { 'cars-chase': 'on', 'cars-host': 'on' })
  await setting('rules.trip_days', { callMinutes: 10, callRounds: 3, chaseMinutes: 60, chaseTimes: 3, nights: 'any', nightFrom: 1260, nightTo: 360, handMinutes: 10, standIns: 3, hospitalKm: 40, numberDays: 90, driverDays: 30, rideGapMinutes: 30, rideUnknownMinutes: 120, guestData: 'off' })
  // The evening's time has come, and the host's hasn't
  await setting('rules.r27', { by: 1438, checkAt: 1437, eveAt: 0, eveCallAt: 1439, level: 2 })
  await settle()
  const asks = () => texts(PARTNER).filter(t => t.includes(b9.code))
  const toHost = () => q(`SELECT * FROM message_log WHERE kind = 'driver_ask' AND audience = 'staff' AND line_id = $1`, [b9.line])
  await look(); await look()
  check(asks().length === 1 && asks()[0].includes('/partner/drivers') && !(await toHost()).length, `its owner is reminded once, its host not yet (${asks().length} ${asks()[0]})`)
  const hosts = (await hostAdmin('GET', '/api/partner/senchi/drivers')).json
  check(hosts.waiting.some(w => w.lineId === b9.line && w.by === `Check Cars ${s}`) && !hosts.waiting.some(w => w.lineId === b1.line) && !(await owner('GET', D)).json.waiting.length, 'the host sees the ride with no car, and not the one that has')
  await setting('rules.r27', { by: 1438, checkAt: 1437, eveAt: 0, eveCallAt: 1, level: 2 })
  await settle(); await look(); await look()
  check((await toHost()).length === 1, `then its host is told, once (${(await toHost()).length})`)
  await owner('PUT', at(b9), { ...yaw, vehicle: cars.b }); await look()
  const runs = await q(`SELECT playbook, ended_at FROM rule_run WHERE subject = $1 AND created_at >= $2`, [`stop:${b9.line}`, startedAt])
  check(runs.length >= 2 && runs.every(x => x.ended_at), `chosen: both are over (${JSON.stringify(runs.map(x => [x.playbook, !!x.ended_at]))})`)

  console.log('== on a phone and a laptop')
  const b10 = await book([TRIP], inDays(12), 6, '07:00')
  await owner('PUT', at(b10), { ...yaw, vehicle: cars.small, back: small.back }); await idle()
  const b11 = await book([TRIP], inDays(13), 6, '07:00')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  const AXE = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
  for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1440, height: 900 }]]) {
    const ctx = await browser.newContext({ viewport, baseURL: H })
    await ctx.request.post('/api/auth/sign-in/email', { data: login, headers: { 'x-real-ip': `10.98.4.${name.length}`, 'origin': H } })
    const guest = await browser.newContext({ viewport, baseURL: H, extraHTTPHeaders: { 'x-real-ip': `10.98.5.${name.length}` } })
    for (const [what, c, path, ready] of [
      ['drivers', ctx, `/admin/${mine.slug}/partner/drivers`, 'RC 1001-21'], ['choose', ctx, `/admin/${mine.slug}/partner/drivers/${b11.line}`, 'What they booked'],
      ['guest-before', guest, `/booking/${b3.code}?token=${encodeURIComponent(b3.token)}`, 'Kwame is driving'], ['guest-question', guest, `/booking/${b10.code}?token=${encodeURIComponent(b10.token)}`, 'Is a smaller car all right'], ['guest-live', guest, `/booking/${b1.code}?token=${encodeURIComponent(b1.token)}`, 'Look for']
    ]) {
      const page = await c.newPage()
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      await page.goto(path, { waitUntil: 'networkidle' })
      await page.getByText(ready).first().waitFor({ timeout: 20_000 })
      if (what === 'choose') {
        await page.getByText('RC 1004-21').click()
        await page.getByText('We ask the guest first').waitFor()
      }
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/ride-car-${what}-${name}.png`, fullPage: what !== 'guest-live' })
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      const bad = (await new AxeBuilder({ page }).withTags(AXE).analyze()).violations.map(x => `${x.id}: ${x.nodes[0]?.target}`)
      check(wide <= 0 && !bad.length && !errors.length, `${name}, ${what}: no sideways scroll, no axe problem, no error (${wide} ${bad} ${errors})`)
      await page.close()
    }
    await ctx.close(); await guest.close()
  }
  // The question, answered with a tap
  const tap = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: H })
  const page = await tap.newPage()
  await page.goto(`/booking/${b10.code}?token=${encodeURIComponent(b10.token)}`, { waitUntil: 'networkidle' })
  await page.route('**/api/bookings/**', x => x.abort())
  await page.getByRole('button', { name: 'Yes, the smaller car is fine' }).click()
  await page.getByText('Check your signal and try again').waitFor({ timeout: 20_000 })
  check(await page.getByText('Is a smaller car all right').count() === 1 && await page.getByText(b10.code).count() > 0, 'with no signal the question and the page stay, and say so')
  await page.unroute('**/api/bookings/**')
  await page.getByRole('button', { name: 'Yes, the smaller car is fine' }).click()
  await page.getByText('Yaw is driving').waitFor({ timeout: 20_000 })
  check(!(await page.getByText('Is a smaller car all right').count()), 'tapped on the phone: the question goes and the car is there')

  console.log('== nothing about anyone in the logs')
  const out = readFileSync(LOG, 'utf8').slice(logFrom)
  const numbers = /24 ?000 ?009[1-6]|20 ?555 ?019[12]|RC ?100\d/
  check(out.length > 500 && !numbers.test(out) && !out.includes(NAME) && !out.includes('Kwame Check') && !out.includes('[unhandled]'), 'the server\'s log')
  const trail = JSON.stringify(await q('SELECT e.*, w.about, w.reason, w.error FROM activity_event e LEFT JOIN activity_words w ON w.event_id = e.id WHERE e.at >= $1', [startedAt]))
  check(['ride.car_chosen', 'ride.car_asked', 'ride.car_agreed', 'ride.car_refused'].every(a => trail.includes(a)) && !numbers.test(trail) && !trail.includes(NAME) && !trail.includes('Kwame Check'), 'the event log, which has each choice and answer')
}

const hadTwoStep = (await one('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail]))?.was ?? false
try { await work() }
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await browser?.close().catch(() => {})
  await stop().catch(() => {})
  await q('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, hadTwoStep])
  closeSync(log)
  await q(`DELETE FROM pgboss.job WHERE name = 'tripdays.next'`)
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  for (const x of before.settings) await q('INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, $4)', [x.key, JSON.stringify(x.value), x.updated_by, x.updated_at])
  await q('DELETE FROM approval WHERE created_at >= $1', [startedAt])
  await q('DELETE FROM rule_run WHERE created_at >= $1', [startedAt])
  await q(`DELETE FROM rule_measure WHERE measure IN ('driver_details_by', 'ride_cars_by')`)
  await q('DELETE FROM message_log WHERE created_at >= $1', [startedAt])
  await q('DELETE FROM money_attention WHERE booking_code = ANY($1)', [made.codes])
  for (const t of ['payment_refund', 'hold', 'payment']) await q(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [made.codes])
  await q('DELETE FROM booking WHERE code = ANY($1)', [made.codes])
  await q('DELETE FROM payment_event WHERE event_key = ANY($1)', [made.eventKeys])
  await q('DELETE FROM promo_code WHERE code = $1', [CODE])
  await q('DELETE FROM slot WHERE product_id = ANY($1)', [made.products])
  await q('DELETE FROM product WHERE id = ANY($1)', [made.products])
  for (const t of ['vehicle_paper', 'vehicle', 'file']) await q(`DELETE FROM ${t} WHERE organization_id = ANY($1)`, [made.orgs])
  await q('DELETE FROM "user" WHERE id = ANY($1)', [made.users])
  await q('DELETE FROM partnership WHERE partner_organization_id = ANY($1)', [made.orgs])
  await q('DELETE FROM organization WHERE id = ANY($1)', [made.orgs])
  await db.end()
  paystack.close()
  arkesel.close()
}
if (failures.length) {
  console.error(`\n${failures.length} ride car check(s) failed`)
  failures.forEach(f => console.error(`- ${f}`))
  process.exit(1)
}
console.log('\nAll ride car checks passed')
