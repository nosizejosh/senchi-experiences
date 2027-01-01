#!/usr/bin/env node
/**
 * The price of a trip, end to end (#1121, D531, D532):
 *
 * - a partner says what its trips cost; 82Brands says yes, with two-step
 *   sign-in and the version read; a change waits while guests pay the old one;
 * - a host's own asks for two-step sign-in and a reason;
 * - a product priced by the trip stays off sale while the switch is off, and
 *   nobody is given a price by the trip;
 * - on, two places and a number of people give a price: by the kilometre with
 *   the empty ones, a fixed price one way, a day's hire with a fuel estimate
 *   beside it, and never anything the request says;
 * - what the quote says is what the booking charges, and what its owner is
 *   paid; the booking keeps its road, and moving its day charges by it;
 * - a company's agreed price counts while it covers the trip;
 * - a team member reads and changes nothing; on a phone and a laptop the page
 *   saves what is typed, and axe finds nothing.
 *
 * Usage: node scripts/ride-price-check.mjs http://localhost:3000
 * SHOTS=<folder> keeps pictures. Needs the smoke test's environment, Chrome and
 * the catalogue seeds. Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, inDays, person, savePrice } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const one = async (q, v = []) => (await db.query(q, v)).rows[0]
const s = randomUUID().slice(0, 6)
const adminEmail = adminEmails.split(',')[0].trim()
const PSLUG = `ride-partner-${s}`, RIDE = `ride-by-trip-${s}`, DAYRIDE = `ride-by-day-${s}`, PLAIN = `ride-plain-${s}`
const admin = person(H), owner = person(H), member = person(H), anon = person(H)
const made = { users: [], products: [], bookings: [] }
const T = '/api/org/ride-terms', at = `?slug=${PSLUG}`
const twoStep = on => db.query('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, on])
/** As the back office's own axe gate */
const AXE = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const RULE = 'rules.rides'
let browser, twoStepWas = null, ruleWas
/** The setting, as System saves it; the server keeps a copy for a few seconds, so each is waited for by what it does */
const sell = async (on) => {
  const read = (await admin('GET', '/api/admin/rules/rides')).json
  if (read.settings.sellTrips === (on ? 'yes' : 'no')) return
  const r = await admin('PUT', '/api/admin/rules/rides', { settings: { ...read.settings, sellTrips: on ? 'yes' : 'no' }, reason: 'A check sells by the trip', basedOn: read.updatedAt })
  if (r.status !== 200) throw new Error(`saving the setting returned ${r.status}: ${r.text.slice(0, 300)}`)
}
/** Our own 15% and Paystack's 1.95%, up to the cedi (D35) */
const guestOf = net => Math.ceil(net * 1.15 / (1 - 0.0195) / 100) * 100

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword }, '10.98.0.1')
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await one('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail])).was
  ruleWas = await one('SELECT value, updated_at FROM platform_setting WHERE key = $1', [RULE])
  await twoStep(true)
  const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`)).id
  made.org = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_partner, joined_as) VALUES ($1, $2, $3, true, 'partner')`, [made.org, `Ride partner ${s}`, PSLUG])
  const deal = randomUUID()
  // A commission agreement: a car's own price is what its owner is paid all the same (D528)
  await db.query(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis, commission_percent) VALUES ($1, $2, $3, 'commission', 20)`, [deal, host, made.org])
  await db.query(`INSERT INTO partner_profile (id, organization_id, partner_type) VALUES (gen_random_uuid(), $1, 'driver')`, [made.org])
  for (const [who, role, n] of [[owner, 'owner', 2], [member, 'member', 3]]) {
    const [email, password] = [`ride-${role}-${s}@example.com`, `Rd-${s}-Passw0rd!`]
    r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Ride ${role}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const id = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).id
    made.users.push(id)
    await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, $3, now())`, [made.org, id, role])
    r = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.98.0.${n}`)
    if (r.status !== 200) throw new Error(`sign-in as ${role} returned ${r.status}`)
  }
  /** A car that can go: looked at, with both papers read */
  const addCar = async (n, type, seats, price) => {
    const [id, doc] = [randomUUID(), randomUUID()]
    await db.query(`INSERT INTO vehicle (id, organization_id, type, seats, make, model, year, colour, plate, plate_key, price, cleared_at) VALUES ($1, $2, $3, $4, 'Toyota', 'Check', 2020, 'White', $5, $6, $7, now())`, [id, made.org, type, seats, `RP ${n}-20`, `RP${n}20`, price])
    await db.query(`INSERT INTO file (id, organization_id, original_name, file_name, mime_type, file_type, size, path, storage_provider) VALUES ($1, $2, 'p.pdf', 'p.pdf', 'application/pdf', 'application', 5, $3, 'local')`, [doc, made.org, `org/${made.org}/rp/${doc}.pdf`])
    for (const kind of ['insurance', 'roadworthy']) await db.query(`INSERT INTO vehicle_paper (id, organization_id, vehicle_id, kind, expires_on, file_id, checked_at) VALUES (gen_random_uuid(), $1, $2, $3, current_date + 300, $4, now())`, [made.org, id, kind, doc])
    return id
  }
  const KM9 = { mode: 'km', kmPesewas: 900, leastPesewas: 15_000, waitPesewas: 4000 }
  const first = await addCar(1001, 'car', 4, KM9)
  await addCar(1002, 'car', 4, KM9)
  await addCar(1003, 'big_car', 6, { mode: 'day', area: 'Greater Accra', insidePesewas: 120_000, outsidePesewas: 150_000, driver: 'optional', driverPesewas: 20_000 })

  console.log('== what an owner\'s trips cost')
  const TERMS = { baseId: 'tema', reachKm: 200, comePercent: 0, homePercent: 50, routes: [] }
  const view = async (who = owner, q = at) => (await who('GET', T + q)).json
  r = await anon('GET', T + at); check(r.status === 401, `signed out → 401 (got ${r.status})`)
  r = await member('PUT', T + at, { ...TERMS, seenAt: null }); check(r.status === 403, `a team member changes it → 403 (got ${r.status})`)
  check((await view(member)).canEdit === false, 'and reads it')
  r = await owner('PUT', T + at, { ...TERMS, baseId: 'atlantis', seenAt: null }); check(r.status === 422, `a town that isn't on the list → 422 (got ${r.status})`)
  r = await owner('PUT', T + at, { ...TERMS, reachKm: 5000, seenAt: null }); check(r.status === 422, `further than the limit → 422 (got ${r.status})`)
  r = await owner('PUT', T + at, { ...TERMS, base: { lat: 5, lng: 0 }, seenAt: null }); check(r.status === 400, `a point typed into the request → 400 (got ${r.status})`)
  r = await owner('PUT', T + at, { ...TERMS, routes: [{ fromId: 'accra', toId: 'ho', bothWays: true, prices: [{ type: 'bus', seats: 29, pesewas: 100 }] }], seenAt: null }); check(r.status === 422, `a fixed price for a car it hasn't got → 422 (got ${r.status})`)
  r = await owner('PUT', T + at, { ...TERMS, seenAt: null }); check(r.status === 200 && r.json.waits === true, `a partner's first waits for 82Brands (got ${r.status} ${r.text.slice(0, 120)})`)
  const waiting = async () => (await admin('GET', '/api/admin/ride-terms')).json.waiting.find(w => w.orgId === made.org)
  let w = await waiting()
  check(w?.first === true && w.changes.includes('Starts from: Tema'), `82Brands reads it in words (got ${JSON.stringify(w?.changes)})`)
  const say = o => admin('POST', '/api/admin/ride-terms/answer', { orgId: made.org, seenAt: w.seenAt, yes: true, ...o })
  await twoStep(false)
  r = await say({}); check(r.status === 403, `yes without two-step sign-in → 403 (got ${r.status})`)
  await twoStep(true)
  r = await owner('POST', '/api/admin/ride-terms/answer', { orgId: made.org, seenAt: w.seenAt, yes: true }); check(r.status === 403, `its owner says yes to itself → 403 (got ${r.status})`)
  r = await say({ seenAt: '2020-01-01T00:00:00.000Z' }); check(r.status === 409, `yes to a version nobody read → 409 (got ${r.status})`)
  r = await say({}); check(r.status === 200 && (await view()).terms?.base.name === 'Tema' && !(await waiting()), `yes: it stands, and waits for nothing (got ${r.status})`)
  const ROUTE = { fromId: 'kotoka-airport', toId: 'akosombo', bothWays: true, prices: [{ type: 'car', seats: 4, pesewas: 130_000 }] }
  r = await owner('PUT', T + at, { ...TERMS, routes: [ROUTE], seenAt: '2020-01-01T00:00:00.000Z' }); check(r.status === 409, `a change from an old page → 409 (got ${r.status})`)

  console.log('== nothing is sold by the trip until the switch is on')
  const product = async (slug, vehicle, seats) => {
    const id = (await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on, rate_is_estimate, vehicle)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'transfer', $5, 'car', $6, 'instant', 'draft', true, true, current_date, false, $7) RETURNING id`, [host, made.org, deal, slug, `Ride check ${slug.slice(5, 11)}`, seats, vehicle])).id
    made.products.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{}', 9, current_date)`, [host, id])
    return `/api/host/senchi/products/${id}`
  }
  const [P, D] = [await product(RIDE, 'car', 4), await product(DAYRIDE, 'big_car', 6)]
  await product(PLAIN, 'bus', 30)
  await db.query(`UPDATE product SET status = 'published', public_price_pesewas = 50000, guest_price_pesewas = 60000 WHERE slug = $1`, [PLAIN])
  await sell(false)
  r = await savePrice(admin, P, { fromFleet: true, tripPriced: true, status: 'published' })
  check(r.status === 422 && /by the trip is off/.test(r.text), `it can't go on sale → 422 (got ${r.status} ${r.text.slice(0, 200)})`)
  const WHEN = inDays(30)
  const trip = (from, to, waitHours) => ({ from: `builtin:${from}`, to: `builtin:${to}`, ...(waitHours ? { waitHours } : {}) })
  let n = 10
  const quote = (stops, o = {}) => anon('POST', '/api/plan/quote', { theme: 'lake-day-out', date: WHEN, guests: 4, stops, ...o }, `10.98.1.${n++}`)
  // On sale at one price, then ticked while the switch is off: refused too
  await db.query(`UPDATE product SET status = 'published', net_rate_pesewas = 50000, guest_price_pesewas = 60000, public_price_pesewas = 60000 WHERE slug = $1`, [RIDE])
  r = await savePrice(admin, P, { fromFleet: true, tripPriced: true })
  check(r.status === 422 && /by the trip is off/.test(r.text), `nor can one already on sale turn to it → 422 (got ${r.status} ${r.text.slice(0, 200)})`)
  await db.query(`UPDATE product SET status = 'draft', net_rate_pesewas = null, guest_price_pesewas = null, public_price_pesewas = null WHERE slug = $1`, [RIDE])
  await sell(true)
  r = await savePrice(admin, P, { fromFleet: true, tripPriced: true, status: 'published' })
  check(r.status === 200, `on, it can (got ${r.status} ${r.status === 200 ? '' : JSON.stringify(r.json?.data ?? r.text.slice(0, 200))})`)
  const from = await one('SELECT net_rate_pesewas AS net, guest_price_pesewas AS guest FROM product WHERE slug = $1', [RIDE])
  check(from.net === 15_000 && from.guest === guestOf(15_000), `its own price is the least a trip can cost (got ${from.net} ${from.guest})`)
  r = await savePrice(admin, D, { fromFleet: true, tripPriced: true, status: 'published' }); check(r.status === 200, `and the one hired by the day (got ${r.status} ${r.status === 200 ? '' : JSON.stringify(r.json?.data ?? r.text.slice(0, 200))})`)

  console.log('== two places and a number of people give a price')
  const line = (x, slug = RIDE) => x.json?.lines?.find(l => l.product === slug)
  const KIA = trip('kotoka-airport', 'akosombo')
  // 23.5 km out, 105.2 with the guest and 91.6 home: 946.80 + half of 824.40 (the boards' own trip)
  const roads = (await owner('POST', `${T}/roads${at}`, { baseId: 'tema', fromId: 'kotoka-airport', toId: 'akosombo' })).json?.roads
  check(roads?.out > 20 && roads.trip > 90 && roads.home > 80, `the road from its base and back (got ${JSON.stringify(roads)})`)
  const net = Math.round((roads.trip * 900 + roads.home * 450) / 100) * 100
  r = await quote([{ product: RIDE, trip: KIA }])
  let l = line(r)
  check(r.status === 200 && l.amountPesewas === guestOf(net) && l.units === 1, `a car for four: what its owner is paid, our markup and the fee (got ${l?.amountPesewas}, want ${guestOf(net)})`)
  check(l?.label.endsWith(': Kotoka airport to Akosombo') && r.json.trips[RIDE].km === Math.round(roads.trip) && r.json.trips[RIDE].fuelEstimatePesewas === null, `it says where, about how far, and no fuel, which is in the price (got ${l?.label} ${JSON.stringify(r.json?.trips)})`)
  check(!/netRate|"net|legs/.test(r.text) && !r.text.includes(String(net)), 'and nothing of what its owner is paid')
  l = line(await quote([{ product: RIDE, trip: KIA }], { guests: 7 })); check(l?.units === 2 && l.amountPesewas === 2 * guestOf(net), `seven need two cars (got ${l?.units} ${l?.amountPesewas})`)
  l = line(await quote([{ product: RIDE, trip: KIA }], { guests: 9 })); check(l?.availability === 'closed' && l.amountPesewas === null && /Not enough cars/.test(l.note), `nine need three, and there are two (got ${l?.availability} ${l?.note})`)
  l = line(await quote([{ product: RIDE, trip: trip('kotoka-airport', 'akosombo', 3) }]))
  const back = Math.round((2 * roads.trip * 900 + 3 * 4000 + roads.out * 450) / 100) * 100
  check(l?.amountPesewas === guestOf(back) && l.label.endsWith('and back'), `it waits three hours and brings them back (got ${l?.amountPesewas}, want ${guestOf(back)})`)
  l = line(await quote([{ product: RIDE, trip: trip('kotoka-airport', 'kumasi') }])); check(l?.availability === 'closed' && /Further/.test(l.note), `further than they go (got ${l?.availability} ${l?.note})`)
  r = await quote([{ product: RIDE }]); check(line(r)?.availability === 'closed' && /where from/.test(line(r).note), `with no places it asks for them (got ${line(r)?.note})`)
  r = await quote([{ product: RIDE, trip: { ...KIA, km: 1 } }]); check(r.status === 400, `a distance in the request → 400 (got ${r.status})`)
  r = await quote([{ product: RIDE, trip: KIA, guestPricePesewas: 100, netPesewas: 1 }]); check(line(r)?.amountPesewas === guestOf(net), `an amount in the request changes nothing (got ${line(r)?.amountPesewas})`)
  r = await quote([{ product: RIDE, trip: trip('kotoka-airport', 'atlantis') }]); check(r.status === 400, `a place nobody knows → 400 (got ${r.status})`)
  r = await quote([{ product: 'dodi-island-cruise', trip: KIA }]); check(r.status === 400, `places on a stop that isn't a ride → 400 (got ${r.status})`)

  console.log('== a day\'s hire, with our fuel estimate beside it')
  r = await quote([{ product: DAYRIDE, trip: KIA }]); l = line(r, DAYRIDE)
  check(l?.amountPesewas === guestOf(170_000), `outside its area, the driver in it (got ${l?.amountPesewas}, want ${guestOf(170_000)})`)
  const fuel = Math.round(2 * roads.trip / 100 * 12 * 1380 / 100) * 100
  check(r.json?.trips?.[DAYRIDE]?.fuelEstimatePesewas === fuel && r.json.totalPesewas === l.amountPesewas, `the fuel is an estimate of its own and in no total (got ${r.json?.trips?.[DAYRIDE]?.fuelEstimatePesewas}, total ${r.json?.totalPesewas})`)
  l = line(await quote([{ product: DAYRIDE, trip: trip('accra', 'tema') }]), DAYRIDE); check(l?.amountPesewas === guestOf(140_000), `inside it at both ends, the inside price (got ${l?.amountPesewas})`)

  console.log('== a fixed price waits for a yes, then wins one way')
  r = await owner('PUT', T + at, { ...TERMS, routes: [ROUTE], seenAt: (await view()).seenAt }); check(r.status === 200 && r.json.waits, `asked for (got ${r.status} ${r.text.slice(0, 120)})`)
  check(line(await quote([{ product: RIDE, trip: KIA }]))?.amountPesewas === guestOf(net), 'guests pay the old one until then')
  w = await waiting()
  r = await say({}); check(r.status === 400, `taken without a reason → 400 (got ${r.status})`)
  r = await say({ yes: false, words: 'Too low for diesel' }); check(r.status === 200 && (await view()).askedNote === 'Too low for diesel' && !(await view()).asked, `not taken: its owner reads why (got ${r.status})`)
  await owner('PUT', T + at, { ...TERMS, routes: [ROUTE], seenAt: (await view()).seenAt })
  w = await waiting()
  r = await say({ words: 'Agreed by phone' }); check(r.status === 200 && (await view()).history.some(h => h.reason === 'Agreed by phone' && h.changes.length === 1), `taken, with why in its history (got ${r.status})`)
  check(line(await quote([{ product: RIDE, trip: KIA }]))?.amountPesewas === guestOf(130_000), 'the fixed price wins')
  check(line(await quote([{ product: RIDE, trip: trip('akosombo', 'kotoka-airport') }]))?.amountPesewas === guestOf(130_000), 'the other way too')
  check(line(await quote([{ product: RIDE, trip: trip('kotoka-airport', 'akosombo', 3) }]))?.amountPesewas === guestOf(back), 'there and back still goes by the kilometre')

  console.log('== the booking charges what the quote said, and keeps its road')
  const body = { theme: 'lake-day-out', date: WHEN, guests: 2, stops: [{ product: RIDE, trip: trip('tema', 'akosombo') }], idempotencyKey: randomUUID(), contact: { name: 'Ride Check', phone: `+23324${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`, email: `ride-guest-${s}@example.com` }, acceptTerms: true }
  const said = line(await quote(body.stops, { guests: 2 }))
  r = await admin('POST', '/api/bookings', body, '10.98.2.1')
  const code = r.json?.code
  const kept = code ? await one(`SELECT l.*, b.total_pesewas AS total FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [code]) : null
  if (code) made.bookings.push(code)
  check(!!kept && kept.amount_pesewas === said.amountPesewas && kept.total === said.amountPesewas, `charged what it said (got ${r.status} ${kept?.amount_pesewas}, want ${said?.amountPesewas} ${code ? '' : r.text.slice(0, 200)})`)
  const trip1 = kept?.trip
  check(trip1?.from.name === 'Tema' && trip1.to.name === 'Akosombo' && trip1.how === 'km' && trip1.roads.trip > 80 && trip1.roads.by === 'builtin', `it keeps where, how far and who measured it (got ${JSON.stringify(trip1)?.slice(0, 200)})`)
  const owes = Math.round((trip1.roads.trip * 900 + trip1.roads.home * 450) / 100) * 100
  check(kept.unit_net_pesewas === owes && guestOf(owes) === kept.amount_pesewas, `its owner is paid what the car's price came to, not the price less 20% (got ${kept?.unit_net_pesewas}, want ${owes})`)
  await db.query(`UPDATE booking SET status = 'confirmed', hold_expires_at = null WHERE code = $1`, [code])
  r = await savePrice(admin, P, { tripPriced: false }); check(r.status === 409 && /booked/.test(r.text), `how it is priced can't change while somebody has booked it → 409 (got ${r.status} ${r.text.slice(0, 120)})`)
  // Its owner's prices double; what is booked doesn't
  await db.query(`UPDATE vehicle SET price = jsonb_set(price, '{kmPesewas}', '1800') WHERE organization_id = $1 AND price->>'mode' = 'km'`, [made.org])
  const move = `/api/host/senchi/bookings/${code}/move`
  r = await admin('GET', `${move}?date=${inDays(33)}`)
  check(r.status === 200 && r.json.totalPesewas === kept.total && r.json.partnerPay.length === 0, `moved to another day it costs what it cost (got ${r.status} ${r.json?.totalPesewas}, want ${kept.total})`)
  check(line(await quote(body.stops, { guests: 2 }))?.amountPesewas > kept.amount_pesewas, 'while a new one costs more')
  await sell(false)
  r = await admin('GET', `${move}?date=${inDays(33)}`); check(r.status === 200, `and can still be moved with the switch off (got ${r.status} ${r.text.slice(0, 120)})`)
  await db.query(`UPDATE vehicle SET price = jsonb_set(price, '{kmPesewas}', '900') WHERE organization_id = $1 AND price->>'mode' = 'km'`, [made.org])
  r = await quote([{ product: RIDE, trip: KIA }, PLAIN])
  check(r.status === 200 && line(r)?.availability === 'closed' && line(r).amountPesewas === null && line(r, PLAIN)?.amountPesewas > 0, `off, no new one is priced, and the day's other stops are (got ${r.status} ${line(r)?.availability} ${line(r)?.note})`)
  await sell(true)

  console.log('== nowhere says or charges the least as the price')
  r = await anon('GET', `/api/v1/availability?product=${RIDE}&date=${WHEN}&guests=2`); check(r.status === 200 && r.json.days[0].amountPesewas === null && /where it goes/.test(r.json.days[0].note), `the public API names no amount without the places (got ${r.status} ${JSON.stringify(r.json?.days?.[0])})`)
  r = await anon('GET', `/api/experiences/${RIDE}`); check(r.json?.priceFrom === true && r.json.tripPriced === undefined, `its page says from (got ${r.json?.priceFrom})`)
  r = await admin('POST', '/api/bookings', { ...body, stops: [PLAIN], guests: 2, idempotencyKey: randomUUID() }, '10.98.2.2')
  if (r.json?.code) made.bookings.push(r.json.code)
  await db.query(`UPDATE booking SET status = 'requested', hold_expires_at = null WHERE code = $1`, [r.json?.code])
  r = await admin('POST', `/api/host/senchi/bookings/${r.json?.code}/quote`, { lines: [{ product: PLAIN, amountPesewas: 90_000, reason: 'Check' }, { product: RIDE, amountPesewas: 150_000 }], add: [{ product: RIDE, day: 0 }], validUntil: inDays(5) })
  check(r.status === 400 && /where it goes/.test(r.text), `staff can't add one to a quote without its places → 400 (got ${r.status} ${r.text.slice(0, 160)})`)
  await db.query(`UPDATE product SET in_stay = 'also' WHERE slug = $1`, [RIDE])
  const menu = (await admin('GET', '/api/host/senchi/in-stay/setup')).json?.menu?.find(m => m.product === made.products[0])
  check(menu?.problem === 'Its price is for where it goes', `nor is it on a flat's menu (got ${JSON.stringify(menu)})`)

  console.log('== a company\'s agreed price')
  const acct = randomUUID(), card = randomUUID()
  made.acct = acct
  await db.query(`INSERT INTO corporate_account (id, organization_id, name) VALUES ($1, $2, $3)`, [acct, host, `Ride company ${s}`])
  await db.query(`INSERT INTO rate_card (id, organization_id, account_id, valid_from, valid_to) VALUES ($1, $2, $3, current_date, current_date + 200)`, [card, host, acct])
  const agreed = 150_000
  await db.query(`INSERT INTO rate_card_price (id, rate_card_id, organization_id, product_id, unit_price_pesewas) VALUES (gen_random_uuid(), $1, $2, $3, $4)`, [card, host, made.products[0], agreed])
  const link = await admin('POST', `/api/host/senchi/companies/${acct}/link`, {})
  const company = /\/c\/([\w-]+)/.exec(link.text)?.[1]
  check(!!company, `a link for its people (got ${link.status} ${link.text.slice(0, 120)})`)
  l = line(await quote([{ product: RIDE, trip: KIA }], { company })); check(l?.amountPesewas === agreed, `its agreed price for a car (got ${l?.amountPesewas}, usual ${guestOf(130_000)})`)
  l = line(await quote([{ product: RIDE, trip: trip('kotoka-airport', 'akosombo', 3) }], { company })); check(l?.amountPesewas === guestOf(back), `never under what the trip costs us: a longer one is its own price (got ${l?.amountPesewas})`)

  console.log('== where a guest went is forgotten with them')
  await db.query(`UPDATE booking SET status = 'completed', on_date = current_date - 40 WHERE code = $1`, [code])
  await db.query(`UPDATE booking_line SET on_date = current_date - 40 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [code])
  await db.query(`UPDATE booking SET status = 'cancelled' WHERE code = ANY($1) AND code <> $2`, [made.bookings, code])
  const q = body.contact.email
  r = await admin('POST', '/api/admin/guests/export', { q }); check(r.json?.bookings?.find(b => b.code === code)?.stops[0]?.trip?.to.name === 'Akosombo', `their copy says where (got ${r.status} ${JSON.stringify(r.json?.bookings?.[0]?.stops?.[0])?.slice(0, 200)})`)
  const found = (await admin('POST', '/api/admin/guests/find', { q })).json
  r = await admin('POST', '/api/admin/guests/forget', { q, expect: { bookings: found?.bookings?.length ?? found?.counts?.bookings ?? 2, signups: 0 } })
  const gone = await one(`SELECT label, trip, amount_pesewas FROM booking_line WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [code])
  check(r.status === 200 && !/Tema|Akosombo/.test(JSON.stringify(gone)) && gone.trip.roads.trip > 80 && gone.amount_pesewas === kept.amount_pesewas, `forgotten, the places go and the price stays (got ${r.status} ${r.text.slice(0, 100)} ${JSON.stringify(gone).slice(0, 200)})`)

  console.log('== a host\'s own')
  made.hostTerms = await one('SELECT * FROM ride_terms WHERE organization_id = $1', [host])
  if (!made.hostTerms) {
    made.hostClean = true
    const SN = '?slug=senchi'
    r = await admin('PUT', T + SN, { ...TERMS, seenAt: null }); check(r.status === 200 && !r.json.waits && (await view(admin, SN)).terms, `its first needs nobody's yes (got ${r.status} ${r.text.slice(0, 120)})`)
    const seenAt = (await view(admin, SN)).seenAt
    r = await admin('PUT', T + SN, { ...TERMS, reachKm: 150, seenAt }); check(r.status === 400, `a change without a reason → 400 (got ${r.status})`)
    await twoStep(false)
    r = await admin('PUT', T + SN, { ...TERMS, reachKm: 150, reason: 'Shorter days', seenAt }); check(r.status === 403, `or without two-step sign-in → 403 (got ${r.status})`)
    await twoStep(true)
    r = await admin('PUT', T + SN, { ...TERMS, reachKm: 150, reason: 'Shorter days', seenAt }); check(r.status === 200, `with both it changes at once (got ${r.status})`)
  }

  console.log('== on a phone and a laptop')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1440, height: 900 }]]) {
    const ctx = await browser.newContext({ viewport, baseURL: H })
    await ctx.request.post('/api/auth/sign-in/email', { data: { email: `ride-owner-${s}@example.com`, password: `Rd-${s}-Passw0rd!` }, headers: { 'x-real-ip': `10.98.3.${name.length}`, 'origin': H } })
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    const shot = async what => SHOTS && page.screenshot({ path: `${SHOTS}/ride-price-${what}-${name}.png`, fullPage: true })
    await page.goto(`/admin/${PSLUG}/cars/trips`, { waitUntil: 'networkidle' })
    await page.getByText('You\'d be paid').waitFor({ timeout: 15_000 })
    const paid = () => page.locator('section', { has: page.locator('#try') }).innerText()
    check((await paid()).includes('GH₵1,300') && (await paid()).includes('Your fixed price for this route'), `${name}: the fixed price, tried (got ${(await paid()).replace(/\s+/g, ' ').slice(-120)})`)
    await page.getByRole('switch', { name: 'It waits, and brings them back' }).click()
    await page.getByText('3 hours waiting').waitFor()
    check((await paid()).includes(`GH₵${(back / 100).toLocaleString('en-GB')}`) && (await paid()).includes('3 hours waiting'), `${name}: there and back, part by part (got ${(await paid()).replace(/\s+/g, ' ').slice(-160)})`)
    await shot('there-and-back')
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    check(wide <= 0, `${name}: nothing runs off the side (${wide})`)
    let axe = await new AxeBuilder({ page }).withTags(AXE).analyze()
    check(!axe.violations.length, `${name}: axe finds nothing (${axe.violations.map(v => `${v.id}: ${v.nodes[0]?.target}`).join('; ')})`)
    await page.getByRole('button', { name: 'Add a route' }).click()
    // Until it has finished opening: axe reads half-faded colours otherwise
    await page.getByRole('dialog').evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {}))) })
    axe = await new AxeBuilder({ page }).withTags(AXE).include('[role="dialog"]').analyze()
    check(!axe.violations.length, `${name}: nor in a route's sheet (${axe.violations.map(v => `${v.id}: ${v.nodes[0]?.target}`).join('; ')})`)
    await shot('route')
    const dialog = page.getByRole('dialog')
    for (const [label, typed] of [['From', 'Accra'], ['To', 'Ada Foah']]) {
      await dialog.getByLabel(label, { exact: true }).click()
      await page.getByPlaceholder('Search').last().fill(typed)
      await page.getByRole('option', { name: new RegExp(`^${typed}`) }).first().click()
    }
    await dialog.getByLabel('Car, 4 seats').fill(name === 'phone' ? '1,100' : '1150')
    await dialog.getByRole('button', { name: 'Keep this route' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Save, and ask 82Brands' }).click()
    await page.getByText('Waiting for 82Brands').first().waitFor({ timeout: 10_000 })
    const asked = (await view()).asked?.routes.find(x => x.from.name === 'Accra')
    check(asked?.prices[0].pesewas === (name === 'phone' ? 110_000 : 115_000), `${name}: a route typed by hand is asked for (got ${JSON.stringify(asked?.prices)})`)
    await shot('waiting')
    await db.query('UPDATE ride_terms SET asked = null, asked_at = null WHERE organization_id = $1', [made.org])
    check(!errors.length, `${name}: no error in the page (${errors.join('; ').slice(0, 200)})`)
    if (name === 'phone') {
      await page.goto(`/admin/${PSLUG}/cars/${first}`, { waitUntil: 'networkidle' })
      await page.getByLabel('An hour of waiting').waitFor()
      check(await page.getByLabel('An hour of waiting').inputValue() === '40', 'phone: an hour of waiting is on the car\'s own price')
      await shot('car')
    }
    await ctx.close()
  }
}
catch (e) { check(false, `stopped: ${e.stack?.split('\n').slice(0, 3).join(' ') ?? e}`) }
finally {
  await browser?.close()
  const gone = (q, v) => db.query(q, v).catch(e => console.warn(`  tidy: ${e.message}`))
  for (const code of made.bookings) {
    const b = (await one('SELECT id FROM booking WHERE code = $1', [code]))?.id
    if (b) { for (const t of ['hold', 'booking_payer', 'booking_note', 'message_log', 'booking_line']) await gone(`DELETE FROM ${t} WHERE booking_id = $1`, [b]); await gone('DELETE FROM booking WHERE id = $1', [b]) }
  }
  if (made.acct) { await gone('DELETE FROM company_link WHERE account_id = $1', [made.acct]); await gone('DELETE FROM rate_card_price WHERE rate_card_id IN (SELECT id FROM rate_card WHERE account_id = $1)', [made.acct]); await gone('DELETE FROM rate_card WHERE account_id = $1', [made.acct]); await gone('DELETE FROM corporate_account WHERE id = $1', [made.acct]) }
  for (const id of made.products) { for (const t of ['slot', 'schedule_rule', 'schedule_exception']) await gone(`DELETE FROM ${t} WHERE product_id = $1`, [id]); await gone('DELETE FROM product WHERE id = $1', [id]) }
  if (made.hostClean) { const h = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`)).id; await gone('DELETE FROM ride_terms WHERE organization_id = $1', [h]); await gone('DELETE FROM setting_change WHERE key = $1', [`ride.terms@${h}`]) }
  if (made.org) { await gone('DELETE FROM setting_change WHERE key = $1', [`ride.terms@${made.org}`]); await gone('DELETE FROM vehicle WHERE organization_id = $1', [made.org]); await gone('DELETE FROM file WHERE organization_id = $1', [made.org]) }
  if (made.users.length) await gone('DELETE FROM session WHERE user_id = ANY($1)', [made.users])
  if (made.org) await gone('DELETE FROM organization WHERE id = $1', [made.org])
  for (const id of made.users) await gone('DELETE FROM "user" WHERE id = $1', [id])
  if (ruleWas) await gone('UPDATE platform_setting SET value = $2, updated_at = $3 WHERE key = $1', [RULE, ruleWas.value, ruleWas.updated_at])
  else await gone('DELETE FROM platform_setting WHERE key = $1', [RULE])
  if (twoStepWas !== null) await twoStep(twoStepWas)
  await db.end()
}
console.log(failures.length ? `\n${failures.length} FAILED\n${failures.map(f => `- ${f}`).join('\n')}` : '\nAll good')
process.exit(failures.length ? 1 : 0)
