#!/usr/bin/env node
/**
 * Rooms that share a space (#274, D63, D314), against a running server, its
 * database and a stand-in Paystack (scripts/lib). A suite sold whole or as
 * two studios, made for this run:
 *
 * - the product page links a part to its whole, and refuses what can't be one;
 * - selling a studio takes the suite off the planner, the Stays door,
 *   suggestions and the public API that night, and leaves the other studio;
 *   selling the suite takes both;
 * - one booking can hold both studios, never the suite with a studio;
 * - people booking the suite and a studio at the same moment: never both;
 * - closing a studio leaves the suite on sale;
 * - a payment after the hold ran out is refunded when a studio went meanwhile;
 * - moving a booking checks the shared rooms, and not its own nights;
 * - a paid quote takes its nights, though a quote held nothing;
 * - with the suite off sale, four are priced in the two studios together, by name, on the
 *   Stays door, the calendar and the ranges, and one studio sold makes it taken (#867).
 *
 * Usage: node scripts/room-inventory-check.mjs http://localhost:3000
 * Needs the same variables and seeds as scripts/quote-check.mjs. Removes
 * what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person } from './lib/money-test.mjs'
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
const same = (got, want, label) => check(JSON.stringify(got) === JSON.stringify(want), `${label} (${JSON.stringify(got)}${JSON.stringify(got) === JSON.stringify(want) ? '' : `, want ${JSON.stringify(want)}`})`)
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
const one = async (q, v) => (await db.query(q, v)).rows[0]
const admin = person(H)
const guest = person(H)
const RUN = randomUUID().slice(0, 6)
const SUITE = `test-room-suite-${RUN}`
const GARDEN = `test-room-garden-${RUN}`
const DECK = `test-room-deck-${RUN}`
const THEME = 'stay-by-the-volta'
const codes = new Set()
const eventKeys = []
const productIds = []
/** Stays taken off sale while the rooms are looked at alone (#867) */
const offSale = []
let ip = 0
const from = () => `10.76.${Math.floor(++ip / 250)}.${ip % 250 + 1}`

/** Booked by the first super admin (booking isn't open to guests yet), each time for a contact of its own */
async function book(stops, date, nights = 1, guests = 2, theme = THEME) {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact: { name: 'Room check guest', email: `room-check-${++ip}@example.com` }, acceptTerms: true, theme, date, nights, guests, stops }, from())
  if (r.json?.code) codes.add(r.json.code)
  return r
}
const view = async b => (await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`, undefined, from())).json
const checkout = b => admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, from())
async function settle(c) {
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.reference, { amount: c.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.reference, amount: c.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  return handled(db, `charge.success:${id}`)
}
/** What a guest sees of the three on a night: the planner's quote, the public API, the calendar in When and who, the Stays door and suggestions */
async function shown(date, nights = 1) {
  const out = {}
  for (const slug of [SUITE, GARDEN, DECK]) {
    const q = await guest('POST', '/api/plan/quote', { theme: THEME, date, guests: 2, nights, stops: [slug] }, from())
    const v1 = await guest('GET', `/api/v1/availability?product=${slug}&date=${date}&guests=2&nights=${nights}`, undefined, from())
    out[slug] = [q.json?.lines?.[0]?.availability, v1.json?.days?.[0]?.status ?? v1.json?.days?.[0]?.availability]
  }
  const door = await guest('GET', `/api/stays?date=${date}&nights=${nights}&guests=2`, undefined, from())
  const s = await guest('GET', `/api/stays/suggest?date=${date}&nights=${nights}&guests=2&occasion=${THEME}`, undefined, from())
  // The calendar in When and who (#827): the night itself, and the range
  for (const slug of [SUITE, GARDEN, DECK]) {
    const c = await guest('GET', `/api/stays/nights?stay=${slug}&guests=2&from=${date}&to=${date}&ranges=${date}:${nights}`, undefined, from())
    const word = x => !x ? 'none' : x.free ? 'open' : x.why === 'taken' ? 'full' : x.why
    out[slug].push(`${word(c.json?.nights?.[0])}/${word(c.json?.ranges?.[0])}`)
  }
  for (const slug of [SUITE, GARDEN, DECK]) {
    out[slug].push(door.json?.stays.find(x => x.slug === slug)?.availability)
    out[slug].push(!!s.json?.options.some(o => o.key === slug))
  }
  return [SUITE, GARDEN, DECK].map(slug => out[slug].map(x => x === true ? 'suggested' : x === false ? '-' : x).join(' '))
}
const OPEN = 'open open open/open open suggested'
const FULL = 'full full full/full full -'

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = await one(`SELECT id FROM organization WHERE slug = 'senchi'`)
  const make = async (slug, name, price, sleeps = 2, supplier = host.id, partnershipId = null, kind = 'stay_night', basis = 'night') => {
    const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on, rate_is_estimate, stay_fit)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, 50000, $8, $9, 'instant', 'published', true, true, current_date, false, $10) RETURNING id`, [host.id, supplier, partnershipId, slug, kind, name, basis, price, sleeps, JSON.stringify({ suits: [THEME], together: `room-check-${RUN}` })])
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{14:00}', 1, current_date)`, [host.id, id])
    productIds.push(id)
    return id
  }
  // Cheap, so suggestions always have them in the first twelve
  const suite = await make(SUITE, 'Room check suite', 3000, 4)
  const garden = await make(GARDEN, 'Room check garden studio', 1600)
  const deck = await make(DECK, 'Room check deck studio', 1700)
  const save = (id, body) => admin('PATCH', `/api/host/senchi/products/${id}`, body)

  console.log('== part of another stay, on the product\'s page')
  const deal = await one(`SELECT id, partner_organization_id AS partner FROM partnership WHERE host_organization_id = $1 ORDER BY created_at LIMIT 1`, [host.id])
  const lodge = await make(`test-room-lodge-${RUN}`, 'Room check lodge', 9900, 2, deal.partner, deal.id)
  const meal = await make(`test-room-meal-${RUN}`, 'Room check meal', 9900, 2, host.id, null, 'meal', 'per_person')
  r = await guest('PATCH', `/api/host/senchi/products/${garden}`, { partOfProductId: suite })
  check(r.status === 401, `signed out: refused (${r.status})`)
  r = await save(garden, { partOfProductId: garden })
  check(r.status === 400 && /part of itself/.test(r.text), `not part of itself (${r.status})`)
  r = await save(garden, { partOfProductId: lodge })
  check(r.status === 400 && /another supplier/.test(r.text), `not part of another supplier's stay (${r.status})`)
  r = await save(garden, { partOfProductId: meal })
  check(r.status === 400 && /one of your own stays/.test(r.text), `not part of a meal (${r.status})`)
  r = await save(meal, { partOfProductId: suite })
  check(r.status === 400 && /priced by the night/.test(r.text), `a meal is no part of a stay (${r.status})`)
  r = await save(garden, { partOfProductId: suite })
  const r2 = await save(deck, { partOfProductId: suite })
  same([r.status, r2.status], [200, 200], 'the two studios are part of the suite')
  r = await save(deck, { partOfProductId: garden })
  check(r.status === 400 && /itself a part/.test(r.text), `a part has no parts of its own (${r.status})`)
  r = await save(suite, { partOfProductId: deck })
  check(r.status === 400 && /is part of this one/.test(r.text), `a whole can't become a part (${r.status})`)
  r = await save(suite, { priceBasis: 'group' })
  check(r.status === 400 && /stay a night's stay/.test(r.text), `nor stop being a stay (${r.status})`)
  r = await admin('GET', `/api/host/senchi/products/${suite}`)
  same([r.json?.parts.map(p => p.name), r.json?.wholes], [['Room check deck studio', 'Room check garden studio'], []], 'the suite\'s page lists its parts')
  const log = await one(`SELECT details FROM audit_log WHERE target_id = $1 AND details LIKE '%partOf%' ORDER BY created_at DESC LIMIT 1`, [garden])
  check(JSON.parse(log?.details ?? '{}').partOf?.after === suite, 'and the change is in the audit log')

  console.log('== what a sale takes, everywhere a guest looks')
  const A = inDays(70)
  same(await shown(A), [OPEN, OPEN, OPEN], 'a free night: all three open')
  r = await book([GARDEN], A, 2)
  const g = r.json
  check(r.status === 201, `the garden studio booked for two nights (${r.status} ${r.text.slice(0, 90)})`)
  same(await shown(A), [FULL, FULL, OPEN], 'the garden studio sold: the suite is full, the deck studio open')
  same(await shown(inDays(71)), [FULL, FULL, OPEN], 'and on its second night')
  same(await shown(inDays(72)), [OPEN, OPEN, OPEN], 'free again the day it leaves')
  r = await guest('GET', `/api/stays/suggest?date=${A}&nights=2&guests=2&occasion=${THEME}`, undefined, from())
  same(r.json?.taken?.filter(s => s.includes(RUN)).sort(), [GARDEN, SUITE], 'and the planner knows they are taken, not too small')
  r = await book([SUITE], inDays(71))
  check(r.status === 409, `the suite can't be booked on it (${r.status})`)
  r = await book([DECK], A)
  check(r.status === 201, `the deck studio can (${r.status})`)
  const B = inDays(74)
  r = await book([SUITE], B, 1, 4)
  const whole = r.json
  check(r.status === 201, `the suite booked on another night (${r.status})`)
  same(await shown(B), [FULL, FULL, FULL], 'the suite sold: both studios are full')
  await db.query(`UPDATE hold SET expires_at = now() - interval '1 minute' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [whole.code])
  same(await shown(B), [OPEN, OPEN, OPEN], 'its hold run out: all three open again')

  console.log('== the rooms a guest has stay in the suggestions, however they rank (#867)')
  {
    const K = inDays(96)
    const options = async keep => (await guest('GET', `/api/stays/suggest?date=${K}&nights=2&guests=9${keep ? `&keep=${encodeURIComponent(keep)}` : ''}`, undefined, from())).json.options.map(o => o.key.split('+').sort().join('+'))
    const top = await options()
    // Nine in five of Senchi's own flats: far more rooms than they need two of, so never near the top
    const mine = ['senchi-f2', 'senchi-f3', 'senchi-f4', 'senchi-f5a', 'senchi-f5b'].sort().join('+')
    const kept = await options(mine.split('+').reverse().join('+'))
    same([top.length, top.includes(mine), kept.length, kept.at(-1)], [12, false, 13, mine], 'five flats for nine: not in the first twelve, and there when the guest has them')
    same((await options('senchi-f2+senchi-f3')).length, 12, 'rooms that don\'t sleep everyone are not kept')
  }

  console.log('== no one stay fits: rooms put together (#867, D376)')
  {
    // Every other stay is off sale while this looks, so nothing else sleeps four; put back in finally
    offSale.push(...(await db.query(`UPDATE product SET status = 'unpublished' WHERE kind = 'stay_night' AND status = 'published' AND id <> ALL($1) RETURNING id`, [[garden, deck]])).rows.map(x => x.id))
    const N = inDays(96)
    const ask = async () => [
      (await guest('GET', `/api/stays/nights?guests=4&from=${N}&to=${N}&ranges=${N}:2`, undefined, from())).json,
      (await guest('GET', `/api/stays?date=${N}&nights=2&guests=4`, undefined, from())).json,
      (await guest('GET', `/api/stays/suggest?date=${N}&nights=2&guests=4`, undefined, from())).json
    ]
    const [prices, list, suggested] = await ask()
    const both = [GARDEN, DECK].sort()
    same([prices.ranges[0].free, prices.ranges[0].pricePesewas, prices.ranges[0].together?.map(t => t.slug).sort(), prices.ranges[0].sleeps], [true, 2 * (1600 + 1700), both, 4], 'two nights for four: the two studios, named, at both their prices')
    same([prices.nights[0].free, prices.nights[0].pricePesewas], [true, 1600 + 1700], 'the calendar has the night at the same')
    same([list.together?.amountPesewas, list.together?.rooms.map(t => t.slug).sort(), list.stays.every(s => s.tooSmall)], [6600, both, true], 'the Stays door has them too, where every stay alone is too small')
    same(suggested.options.map(o => [o.key.split('+').sort().join(), o.totalPesewas]), [[both.join(), 6600]], 'which is what the planner suggests, at its price')
    const alone = (await guest('GET', `/api/stays/nights?guests=2&ranges=${N}:2`, undefined, from())).json.ranges[0]
    same([alone.pricePesewas, alone.together], [3200, undefined], 'two people still get the one studio')
    r = await book([DECK], N)
    const [sold, door] = await ask()
    same([r.status, sold.ranges[0].why, sold.nights[0].why, door.together], [201, 'taken', 'taken', null], 'one studio sold: taken, not too small')
    await db.query(`UPDATE product SET status = 'published' WHERE id = ANY($1)`, [offSale])
  }

  console.log('== one booking')
  const C = inDays(76)
  r = await guest('POST', '/api/plan/quote', { theme: THEME, date: C, guests: 6, nights: 1, stops: [{ product: SUITE, guests: 4 }, { product: GARDEN, guests: 2 }] }, from())
  same([r.json?.bookable, r.json?.lines.map(l => l.availability)], [false, ['open', 'full']], 'the suite with its own garden studio: the studio reads full')
  r = await book([{ product: SUITE, guests: 4 }, { product: GARDEN, guests: 2 }], C, 1, 6)
  check(r.status === 409, `and can't be booked (${r.status})`)
  r = await guest('GET', `/api/stays/suggest?date=${C}&nights=1&guests=6&occasion=${THEME}`, undefined, from())
  const pairs = r.json?.options.filter(o => o.picks.some(p => p.slug === SUITE) && o.picks.length > 1).map(o => o.key)
  same(pairs, [], 'nor is it suggested')
  r = await book([{ product: GARDEN, guests: 2 }, { product: DECK, guests: 2 }], C, 1, 4)
  check(r.status === 201, `both studios together: booked (${r.status} ${r.text.slice(0, 90)})`)

  console.log('== at the same moment')
  let both = 0
  let sold = 0
  for (let n = 0; n < 6; n++) {
    const night = inDays(80 + n)
    // No slots made yet: the rooms' own rows aren't there to lock, so the space itself has to be
    const got = await Promise.all([SUITE, GARDEN, SUITE, DECK, GARDEN, SUITE].map(s => book([s], night)))
    const won = got.map((x, i) => x.status === 201 ? [SUITE, GARDEN, SUITE, DECK, GARDEN, SUITE][i] : null).filter(Boolean)
    if (got.some(x => ![201, 409].includes(x.status))) check(false, `every answer is booked or full (${got.map(x => x.status)})`)
    if (won.includes(SUITE) && won.length > 1) both += 1
    if (new Set(won).size !== won.length) both += 1
    if (won.length) sold += 1
  }
  same([both, sold], [0, 6], 'six nights, six bookings each at once: never the suite with a studio, never one twice, and always someone gets a room')

  console.log('== closing a studio')
  const D = inDays(90)
  r = await admin('POST', `/api/host/senchi/products/${garden}/exceptions`, { onDate: D, closed: true, capacity: null, note: null })
  check(r.status === 200 || r.status === 201, `the garden studio closed for a night (${r.status} ${r.text.slice(0, 80)})`)
  same(await shown(D), [OPEN, 'closed closed closed/closed closed -', OPEN], 'the suite and the deck studio stay on sale')

  console.log('== paid after the hold ran out')
  const E = inDays(92)
  r = await book([SUITE], E)
  const late = r.json
  const c = (await checkout(late)).json
  await db.query(`UPDATE hold SET expires_at = now() - interval '1 minute' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [late.code])
  await db.query(`UPDATE booking SET hold_expires_at = now() - interval '1 minute' WHERE code = $1`, [late.code])
  r = await book([DECK], E)
  check(r.status === 201, `someone books the deck studio meanwhile (${r.status})`)
  let ev = await settle(c)
  same([ev?.note?.includes('late_payment'), (await view(late)).status], [true, 'expired'], 'the suite\'s late payment is refunded, not confirmed')
  const E2 = inDays(94)
  const late2 = (await book([SUITE], E2)).json
  const c2 = (await checkout(late2)).json
  await db.query(`UPDATE hold SET expires_at = now() - interval '1 minute' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [late2.code])
  ev = await settle(c2)
  check(['confirmed', 'paid'].includes((await view(late2)).status), `late with nobody else in: confirmed (${ev?.note})`)
  same(await shown(E2), [FULL, FULL, FULL], 'and its night is taken')

  console.log('== moving a booking')
  const paid = await settle((await checkout(g)).json)
  check(/confirmed|paid/.test(paid?.note ?? ''), `the garden studio paid (${paid?.note})`)
  const move = (b, date) => admin('POST', `/api/host/senchi/bookings/${b.code}/move`, { date, reason: 'Room check' })
  r = await move(g, E2)
  check(r.status === 409, `not onto the suite's night (${r.status} ${r.message ?? ''})`)
  r = await move(g, inDays(71))
  check(r.status === 200, `one night on, over its own second night (${r.status} ${r.text.slice(0, 90)})`)
  same(await shown(inDays(72)), [FULL, FULL, OPEN], 'the new second night is taken')
  same((await shown(A))[1], OPEN, 'and the old first night is free')

  console.log('== a quote, once paid')
  const Q = inDays(100)
  r = await book([SUITE], Q, 2, 4, 'team-day-out')
  const quoted = r.json
  check(r.status === 201 && quoted.status === 'requested', `a team day-out asks for a quote (${r.status} ${quoted?.status} ${r.text.slice(0, 80)})`)
  r = await admin('POST', `/api/host/senchi/bookings/${quoted.code}/quote`, { lines: [{ product: SUITE, amountPesewas: 50000, reason: 'Room check price' }], validUntil: inDays(5) })
  check(r.status === 200, `quoted (${r.status} ${r.json?.statusMessage ?? r.json?.result})`)
  same(await shown(Q, 2), [OPEN, OPEN, OPEN], 'a quote takes nothing yet')
  await settle((await checkout(quoted)).json)
  same(await shown(Q, 2), [FULL, FULL, FULL], 'paid: the suite\'s nights are taken')
  same((await shown(inDays(102)))[0], OPEN, 'and not the night after')

  console.log('== a quote and someone at checkout, a closed night, and a quote that ran out')
  const makeQuote = async (date) => {
    const b = (await book([SUITE], date, 1, 4, 'team-day-out')).json
    const s = await admin('POST', `/api/host/senchi/bookings/${b.code}/quote`, { lines: [{ product: SUITE, amountPesewas: 50000, reason: 'Room check price' }], validUntil: inDays(5) })
    if (s.status !== 200) throw new Error(`quote refused: ${s.text.slice(0, 200)}`)
    return b
  }
  const X = inDays(104)
  const qx = await makeQuote(X)
  const atCheckout = (await book([GARDEN], X)).json
  await settle((await checkout(qx)).json)
  same((await view(qx)).status === 'confirmed' || (await view(qx)).status === 'paid', true, 'the quote is paid while a guest is at checkout for the garden studio')
  await settle((await checkout(atCheckout)).json)
  check(['confirmed', 'paid'].includes((await view(atCheckout)).status), `that guest pays in time and keeps the room (${(await view(atCheckout)).status})`)
  const Y = inDays(106)
  const qy = await makeQuote(Y)
  await admin('POST', `/api/host/senchi/products/${suite}/exceptions`, { onDate: Y, closed: true, capacity: null, note: null })
  await settle((await checkout(qy)).json)
  check(['confirmed', 'paid'].includes((await view(qy)).status), 'a quote for a night the host closed is confirmed: the host agreed it')
  same((await shown(Y))[1], FULL, 'and takes its studios')
  const expire = b => db.query(`UPDATE booking SET status = 'expired', quote_valid_until = current_date - 1 WHERE code = $1`, [b.code])
  const Z = inDays(108)
  const qz = await makeQuote(Z)
  const cz = (await checkout(qz)).json
  await expire(qz)
  await book([DECK], Z)
  ev = await settle(cz)
  same([ev?.note?.includes('late_payment'), (await view(qz)).status], [true, 'expired'], 'a quote that ran out, paid after a studio went: refunded')
  const V = inDays(110)
  const qv = await makeQuote(V)
  const cv = (await checkout(qv)).json
  await expire(qv)
  ev = await settle(cv)
  check(['confirmed', 'paid'].includes((await view(qv)).status), `paid late with the night still free: confirmed (${ev?.note})`)
  same((await shown(V))[0], FULL, 'and its night is taken')
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  if (offSale.length) await db.query(`UPDATE product SET status = 'published' WHERE id = ANY($1)`, [offSale])
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  await db.query(`DELETE FROM slot WHERE product_id = ANY($1)`, [productIds])
  await db.query(`UPDATE product SET part_of_product_id = NULL WHERE id = ANY($1)`, [productIds])
  await db.query(`DELETE FROM product WHERE id = ANY($1)`, [productIds])
  await db.end()
  paystack.close()
}
if (failures.length) {
  console.error(`\n${failures.length} room inventory check(s) failed`)
  process.exit(1)
}
console.log('\nAll room inventory checks passed')
