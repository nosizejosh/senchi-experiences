/**
 * Moving a booking to another day (#377, D145), against a running server,
 * its database and a stand-in Paystack:
 *
 * - a booked day moves with its places (old slot freed, new slot booked), its
 *   stops' dates, the catalogue's price for the new day and a new balance date;
 *   money already paid stays; the reason is in the history;
 * - keeping the price, a cheaper day than what's paid (refused), a full new day
 *   (refused, nothing changes), a booking being paid, a past day, no reason;
 * - a stop for part of the group, moved or swapped for the weather, is priced and
 *   counted for those few (#829, D363);
 * - a stay with one more night after a weather change is on two lines, each moved
 *   with its own nights; its partner is paid for the rooms and nights it has now (#834, #835, D364);
 * - a stop booked before its product had a schedule takes places when it moves; a
 *   departure keeps its time or is refused; a stay takes the night's own slot (#836, D365);
 * - a stay moves with what its guest ordered in the flat; what the menu doesn't offer
 *   then is cancelled and refunded, once, only as the box said; refused while one is
 *   being paid, once one is served, or when the host has set it so (#793, D366);
 * - partner stops need staff to say the partners agreed;
 * - a product that now takes fewer people a car (or a group): the new number is
 *   priced, held and written on the stop, or the move is refused; a kept price
 *   keeps the number it was sold with (#809, D348);
 * - a quote keeps its prices and its last day to pay is never after the trip;
 * - signed out and a member can't move.
 *
 * Usage: NODE_ENV=test node scripts/move-check.mjs http://localhost:3000
 * Needs the same environment as quote-check.mjs, plus NUXT_WEATHER_API_BASE (a
 * port on localhost) and NUXT_WEATHER_USER_AGENT on the server. Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person, sleep, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_WEATHER_API_BASE: wxBase } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword || !wxBase?.startsWith('http://localhost:')) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD and NUXT_WEATHER_API_BASE (localhost) must be set')
  process.exit(2)
}

// The stand-in MET Norway the weather change's next day needs: dry every day
const met = createServer((req, res) => {
  const timeseries = Array.from({ length: 16 * 24 }, (_, h) => ({ time: `${inDays(Math.floor(h / 24))}T${String(h % 24).padStart(2, '0')}:00:00Z`, data: { instant: { details: { wind_speed: 2, air_temperature: 29 } }, next_1_hours: { details: { precipitation_amount: 0 } } } }))
  res.writeHead(200, { 'content-type': 'application/json', expires: new Date(Date.now() + 1000).toUTCString() })
  res.end(JSON.stringify({ properties: { timeseries } }))
})
await new Promise(ok => met.listen(Number(new URL(wxBase).port), ok))

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const admin = person(H)
const RUN = randomUUID().slice(0, 6)
const SLUG = `test-move-check-${RUN}`
const PARTNER_SLUG = `${SLUG}-partner`
const MEMBER_EMAIL = `move-member-${RUN}@example.com`
const MEMBER_PASSWORD = `Move-Check-${RUN}-Passw0rd!`
const codes = new Set()
const eventKeys = []
const productIds = []
let memberId = null
let twoStepWas = null
let rulesWere = null
let ip = 0

async function book(body) {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact: { name: 'Move check guest', email: 'move-check@example.com' }, acceptTerms: true, ...body }, `10.73.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r
}
const view = async b => (await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)).json
const move = (b, body, who = admin) => who('POST', `/api/host/senchi/bookings/${b.code}/move`, body)
const preview = (b, date, keep) => admin('GET', `/api/host/senchi/bookings/${b.code}/move?date=${date}${keep ? '&keepPrice=true' : ''}`)
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.74.0.${++ip}`)
  if (c.status !== 200) return { checkout: c }
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  return { checkout: c, event: await handled(db, `charge.success:${id}`) }
}
const slotBooked = async (productId, date) => (await db.query(`SELECT coalesce(sum(booked), 0)::int AS n FROM slot WHERE product_id = $1 AND on_date = $2`, [productId, date])).rows[0].n

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  const deal = (await db.query(`SELECT p.id, p.partner_organization_id FROM partnership p JOIN organization o ON o.id = p.partner_organization_id WHERE p.host_organization_id = $1 AND o.slug = 'dodi-world'`, [host])).rows[0]
  for (const [slug, supplier, partnership] of [[SLUG, host, null], [PARTNER_SLUG, deal.partner_organization_id, deal.id]]) {
    const id = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', 20000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, supplier, partnership, slug, slug === SLUG ? 'Move check outing' : 'Move check partner outing'])).rows[0].id
    productIds.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
      VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 8, current_date)`, [host, id])
  }
  const [pid] = productIds

  console.log('== a booked day moves with its places, dates and the new day\'s price')
  const d1 = inDays(30)
  const d2 = inDays(37)
  r = await book({ theme: 'anniversary-or-birthday', date: d1, guests: 2, stops: [SLUG] })
  const a = r.json
  check(r.status === 201 && a.status === 'awaiting_payment', `booked (${r.status} ${a?.status})`)
  r = await move(a, { date: d2, reason: 'Guest asked' })
  check(r.status === 409 && /paying now/.test(r.text), `a booking being paid can't move (got ${r.status})`)
  await payNow(a)
  let v = await view(a)
  check(v.status === 'confirmed', `deposit paid: confirmed (${v.status})`)
  const paid = v.depositPesewas
  const dueBefore = v.balanceDueDate
  check(await slotBooked(pid, d1) === 2, 'two places booked on the first day')
  r = await move(a, { date: d2 })
  check(r.status === 400 && /why it changes/.test(r.text), `no reason → 400 (got ${r.status})`)
  r = await move(a, { date: inDays(-1), reason: 'Guest asked' })
  check(r.status === 400 && /passed/.test(r.text), `a day that has passed → 400 (got ${r.status})`)
  await db.query(`UPDATE product SET guest_price_pesewas = 25000 WHERE id = $1`, [pid])
  r = await preview(a, d2)
  check(r.status === 200 && r.json?.totalPesewas === 50000 && r.json?.totalBeforePesewas === 40000 && r.json?.changePesewas === 10000 && r.json?.paidPesewas === paid, `preview: GH₵500 on the new day, was GH₵400, paid stays (${r.json?.totalPesewas}, paid ${r.json?.paidPesewas})`)
  r = await preview(a, d2, true)
  check(r.status === 200 && r.json?.totalPesewas === 40000 && r.json?.priceKept === true, `preview keeping the price: GH₵400 (${r.json?.totalPesewas})`)
  check(await slotBooked(pid, d2) === 0 && (await view(a)).date === d1, 'a preview changes nothing')
  r = await move(a, { date: d2, reason: 'Guest asked for the next weekend' })
  v = await view(a)
  check(r.status === 200 && v.date === d2 && v.lines[0].date === d2 && v.totalPesewas === 50000 && v.status === 'confirmed', `moved: ${v.date}, its stop too, GH₵500, still confirmed (${r.status})`)
  check(dueBefore && v.balanceDueDate === r.json?.balanceDueDate && v.balanceDueDate === inDays(30), `the balance date follows the new day, 7 days later (${dueBefore} → ${v.balanceDueDate})`)
  check(await slotBooked(pid, d1) === 0 && await slotBooked(pid, d2) === 2, 'the places moved: the old day freed, the new day booked')
  const holds = (await db.query(`SELECT h.status, count(*)::int AS n FROM hold h JOIN booking b ON b.id = h.booking_id WHERE b.code = $1 GROUP BY h.status ORDER BY h.status`, [a.code])).rows.map(x => `${x.status}:${x.n}`).join()
  check(holds === 'converted:1,released:1', `the old hold released, a new one converted (${holds})`)
  const hist = (await db.query(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'booking.date_changed'`, [a.code])).rows
  check(hist.length === 1 && /next weekend/.test(hist[0].details) && !/move-check@/.test(hist[0].details), 'in the history with the reason, no guest details')
  const pay2 = await payNow(a)
  check(pay2.checkout.json?.amountPesewas === 50000 - paid && (await view(a)).status === 'paid', `the balance is the new total less what was paid (${pay2.checkout.json?.amountPesewas})`)

  console.log('== cheaper than what\'s paid, a full day, keeping the price')
  await db.query(`UPDATE product SET guest_price_pesewas = 10000 WHERE id = $1`, [pid])
  r = await move(a, { date: inDays(44), reason: 'Guest asked' })
  check(r.status === 409 && /costs less than the guest has paid/.test(r.text), `a day cheaper than what's paid is refused (got ${r.status})`)
  const d3 = inDays(51)
  // Out to d3 and back makes d3's slot; then it is filled by someone else
  r = await move(a, { date: d3, reason: 'warm the slot', keepPrice: true })
  const back = await move(a, { date: d2, reason: 'back again', keepPrice: true })
  check(r.status === 200 && back.status === 200 && await slotBooked(pid, d3) === 0, `out and back: d3's slot made and empty again (${r.status}, ${back.status})`)
  await db.query(`UPDATE slot SET booked = capacity WHERE product_id = $1 AND on_date = $2`, [pid, d3])
  r = await move(a, { date: d3, reason: 'Guest asked', keepPrice: true })
  v = await view(a)
  check(r.status === 409 && /No room on the new day/.test(r.text) && v.date === d2 && await slotBooked(pid, d2) === 2, `a full new day is refused and nothing changes (got ${r.status}, still ${v.date})`)
  r = await move(a, { date: inDays(58), reason: 'Kept at the old price', keepPrice: true })
  v = await view(a)
  check(r.status === 200 && v.totalPesewas === 50000 && v.status === 'paid', `keeping the price moves it at GH₵500, still paid (${r.status} ${v.totalPesewas} ${v.status})`)

  console.log('== a stay moved by fewer days than it lasts keeps its own nights')
  const stayId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'stay_night', 'Move check room', 'night', 60000, 2, 'instant', 'published', true, true, current_date) RETURNING id`, [host, `${SLUG}-stay`])).rows[0].id
  productIds.push(stayId)
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{}', 1, current_date)`, [host, stayId])
  const s1 = inDays(60)
  r = await book({ theme: 'anniversary-or-birthday', date: s1, guests: 2, nights: 3, stops: [`${SLUG}-stay`] })
  const st = r.json
  await payNow(st)
  check((await view(st)).status === 'confirmed', `a 3-night stay in the only room, booked (${r.status} ${st?.status})`)
  r = await move(st, { date: inDays(61), reason: 'Arriving a day later', keepPrice: true })
  const nights = (await db.query(`SELECT s.on_date::text AS d, s.booked FROM slot s WHERE s.product_id = $1 AND s.booked > 0 ORDER BY s.on_date`, [stayId])).rows.map(x => `${x.d}:${x.booked}`).join()
  check(r.status === 200 && nights === [61, 62, 63].map(n => `${inDays(n)}:1`).join(), `moved a day: two of its nights are its own, so it fits (${r.status}; ${nights})`)

  console.log('== a car or a group that now takes fewer people: the new number is held, as it is priced (#809, D348)')
  const counted = async (code) => {
    const rows = (await db.query(`SELECT l.on_date::text AS d, l.units, l.unit_label AS label, l.amount_pesewas AS amount, (SELECT coalesce(sum(h.quantity), 0)::int FROM hold h WHERE h.booking_line_id = l.id AND h.status = 'converted') AS held FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order`, [code])).rows
    return rows.map(l => `${l.units}/${l.held}/${l.label}/${l.amount}`).join()
  }
  const perCar = async (slug, basis, stock, extra = {}) => {
    const id = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on, airport_pickup)
      VALUES (gen_random_uuid(), $1, $1, $2, $3, $4, $5, 20000, 4, 'instant', 'published', true, true, current_date, $6) RETURNING id`, [host, slug, extra.kind ?? 'experience', `Move check ${basis}`, basis, !!extra.pickup])).rows[0].id
    productIds.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
      VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, $4, current_date)`, [host, id, extra.pickup || extra.allDay ? '{}' : '{10:00}', stock])
    return id
  }
  for (const [basis, one, two] of [['car', '1 car', '2 cars'], ['group', '1 group', '2 groups']]) {
    const id = await perCar(`${SLUG}-${basis}`, basis, 3)
    r = await book({ theme: 'anniversary-or-birthday', date: d1, guests: 4, stops: [`${SLUG}-${basis}`] })
    const c = r.json
    await payNow(c)
    check(await counted(c.code) === `1/1/${one}/20000` && await slotBooked(id, d1) === 1, `${basis}: 4 people booked in one (${await counted(c.code)})`)
    await db.query(`UPDATE product SET max_guests = 2 WHERE id = $1`, [id])
    r = await preview(c, d2)
    check(r.json?.totalPesewas === 40000 && JSON.stringify(r.json?.counts) === JSON.stringify([{ label: `Move check ${basis}`, from: one, to: two }]), `${basis}: the preview prices two and says so (${r.json?.totalPesewas}, ${JSON.stringify(r.json?.counts)})`)
    r = await move(c, { date: d2, reason: 'Guest asked' })
    check(r.status === 200 && await counted(c.code) === `2/2/${two}/40000` && await slotBooked(id, d2) === 2 && await slotBooked(id, d1) === 0, `${basis}: moved, two priced, two held, and the stop says two (${r.status}; units/held/label/price ${await counted(c.code)}; the day has ${await slotBooked(id, d2)})`)
    // One left on the next day, where the old number would fit and the new one doesn't
    const d4 = inDays(65)
    await db.query(`INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity, booked) VALUES (gen_random_uuid(), $1, $2, $3, '10:00', 3, 2)`, [host, id, d4])
    await db.query(`UPDATE product SET max_guests = 4 WHERE id = $1`, [id])
    r = await move(c, { date: inDays(44), reason: 'Roomier now' })
    check(r.status === 200 && await counted(c.code) === `1/1/${one}/20000` && await slotBooked(id, inDays(44)) === 1, `${basis}: one is enough again, so one is held and the other goes back (${r.status}; ${await counted(c.code)})`)
    await db.query(`UPDATE product SET max_guests = 2 WHERE id = $1`, [id])
    r = await move(c, { date: d4, reason: 'Guest asked' })
    check(r.status === 409 && r.json?.message?.includes(`No room on the new day for Move check ${basis}, which now needs ${two} (${one} booked).`) && await counted(c.code) === `1/1/${one}/20000` && await slotBooked(id, d4) === 2, `${basis}: room for one but not two is refused, saying why, and nothing changes (${r.status} ${r.json?.message})`)
    r = await preview(c, d4, true)
    check(r.json?.priceKept === true && r.json?.counts?.[0]?.to === two, `${basis}: keeping the price, the preview still says it needs two (${JSON.stringify(r.json?.counts)})`)
    r = await move(c, { date: d4, reason: 'Kept as sold', keepPrice: true })
    check(r.status === 200 && await counted(c.code) === `1/1/${one}/20000` && await slotBooked(id, d4) === 3, `${basis}: a kept price keeps the number it was sold with, priced and held alike (${r.status}; ${await counted(c.code)})`)
  }
  // A partner with one car, a stay with one room: the new number never fits, the old one still does
  for (const [slug, basis, one, two] of [[`${SLUG}-one-car`, 'car', '1 car', '2 cars'], [`${SLUG}-one-room`, 'night', '1 room × 1 night', '2 rooms × 1 night']]) {
    const id = await perCar(slug, basis, 1, basis === 'night' ? { kind: 'stay_night', pickup: false, allDay: true } : {})
    r = await book({ theme: 'anniversary-or-birthday', date: d1, guests: 4, ...(basis === 'night' ? { nights: 1 } : {}), stops: [slug] })
    const c = r.json
    await payNow(c)
    await db.query(`UPDATE product SET max_guests = 2 WHERE id = $1`, [id])
    r = await move(c, { date: d2, reason: 'Guest asked' })
    check(r.status === 409 && r.json?.message?.includes(`Move check ${basis}, which now needs ${two} (${one} booked).`) && await counted(c.code) === `1/1/${one}/20000`, `only one ${basis === 'night' ? 'room' : 'car'} to have: refused, saying why (${r.status} ${r.json?.message})`)
    r = await preview(c, d2, true)
    check(r.status === 200 && r.json?.counts?.[0]?.to === two, `with the price kept it can move, and says it needs two (${r.status} ${JSON.stringify(r.json?.counts ?? r.json?.message)})`)
    r = await move(c, { date: d2, reason: 'Kept as sold', keepPrice: true })
    check(r.status === 200 && await counted(c.code) === `1/1/${one}/20000` && await slotBooked(id, d2) === 1, `and moves with the one it was sold with (${r.status}; ${await counted(c.code)})`)
    if (basis !== 'night') continue
    await db.query(`UPDATE product SET min_nights = 2 WHERE id = $1`, [id])
    r = await move(c, { date: inDays(44), reason: 'Too few nights', keepPrice: true })
    check(r.status === 409 && /Not open on the new day/.test(r.text), `a kept price doesn't skip the stay's fewest nights (${r.status} ${r.json?.message ?? ''})`)
    await db.query(`UPDATE product SET min_nights = 1 WHERE id = $1`, [id])
    // One more night after a weather change (D261) is a second line on the same stay: no false "now takes"
    await db.query(`UPDATE product SET max_guests = 4 WHERE id = $1`, [id])
    await db.query(`UPDATE booking SET nights = 2 WHERE code = $1`, [c.code])
    await db.query(`INSERT INTO booking_line SELECT (jsonb_populate_record(l, jsonb_build_object('id', gen_random_uuid(), 'day', 1, 'on_date', l.on_date + 1, 'sort_order', l.sort_order + 1))).* FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [c.code])
    r = await preview(c, d1)
    check(r.status === 200 && r.json?.counts?.length === 0, `a stay with one more night, on two lines, isn't said to need more (${r.status} ${JSON.stringify(r.json?.counts ?? r.json?.message)})`)
  }
  // Two flights on one pick-up: each line holds its own cars
  const pickId = await perCar(`${SLUG}-pickup`, 'car', 9, { pickup: true, kind: 'transfer' })
  r = await book({ theme: 'anniversary-or-birthday', date: d1, guests: 4, stops: [{ product: `${SLUG}-pickup`, arrivals: [{ flight: 'KL 589', at: '09:00', people: 3, childSeats: 0, bags: 0 }, { flight: 'BA 78', at: '20:00', people: 1, childSeats: 0, bags: 0 }] }] })
  const f = r.json
  await payNow(f)
  check(await counted(f.code) === '1/1/1 car/20000,1/1/1 car/20000', `two flights, a car each (${r.status}; ${await counted(f.code)})`)
  await db.query(`UPDATE product SET max_guests = 2 WHERE id = $1`, [pickId])
  r = await move(f, { date: d2, reason: 'Guest asked' })
  check(r.status === 200 && await counted(f.code) === '2/2/2 cars/40000,1/1/1 car/20000' && await slotBooked(pickId, d2) === 3, `moved: two cars for the three, still one for the other (${r.status}; ${await counted(f.code)})`)

  console.log('== a stop for part of the group is moved for those few, not for everyone (#829, D363)')
  const shareOf = async code => (await db.query(`SELECT l.guests FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order, l.created_at`, [code])).rows.map(x => x.guests ?? 'all').join()
  const someId = await perCar(`${SLUG}-some`, 'car', 3)
  const flat = { kind: 'stay_night', allDay: true }
  const flatA = await perCar(`${SLUG}-flat-a`, 'night', 2, flat)
  const flatB = await perCar(`${SLUG}-flat-b`, 'night', 2, flat)
  r = await book({ theme: 'anniversary-or-birthday', date: d1, guests: 8, nights: 2, stops: [{ product: `${SLUG}-some`, guests: 2 }, { product: `${SLUG}-flat-a`, guests: 5 }, { product: `${SLUG}-flat-b`, guests: 3 }] })
  const w = r.json
  await payNow(w)
  const shared = '1/1/1 car/20000,4/4/2 rooms × 2 nights/80000,2/2/1 room × 2 nights/40000'
  check(await counted(w.code) === shared && await shareOf(w.code) === '2,5,3', `8 people: a car for 2, a flat for 5 and one for 3, each kept on its stop (${r.status}; ${await counted(w.code)}; ${await shareOf(w.code)})`)
  r = await preview(w, d2)
  check(r.json?.totalPesewas === 140000 && r.json?.counts?.length === 0, `the preview prices each for its own few, and says nothing changes (${r.json?.totalPesewas ?? r.json?.message}, ${JSON.stringify(r.json?.counts)})`)
  r = await move(w, { date: d2, reason: 'Guest asked' })
  check(r.status === 200 && await counted(w.code) === shared && await slotBooked(someId, d2) === 1 && await slotBooked(flatA, d2) === 2 && await slotBooked(flatB, d2) === 1, `moved: one car, two rooms and one room, priced and held as they were (${r.status} ${r.json?.message ?? ''}; ${await counted(w.code)})`)
  await db.query(`UPDATE product SET max_guests = 1 WHERE id = $1`, [someId])
  r = await preview(w, inDays(44))
  check(JSON.stringify(r.json?.counts) === JSON.stringify([{ label: 'Move check car', from: '1 car', to: '2 cars' }]), `cars that now take one: two for the two of them, not eight (${JSON.stringify(r.json?.counts ?? r.json?.message)})`)
  await db.query(`UPDATE product SET max_guests = 4 WHERE id = $1`, [someId])
  // Made before the share was kept: nothing says how many, so everyone, as before
  await db.query(`UPDATE booking_line l SET guests = NULL FROM booking b WHERE b.id = l.booking_id AND b.code = $1 AND l.product_slug = $2`, [w.code, `${SLUG}-some`])
  r = await preview(w, inDays(44))
  check(JSON.stringify(r.json?.counts) === JSON.stringify([{ label: 'Move check car', from: '1 car', to: '2 cars' }]), `a booking from before it was kept is still counted for all eight, and staff are told (${JSON.stringify(r.json?.counts ?? r.json?.message)})`)
  // The weather's swap is priced for the same few, and the new stop is theirs
  await db.query(`UPDATE product SET guest_price_pesewas = 20000, outdoors = true WHERE id = $1`, [pid])
  const classSlug = `${SLUG}-class`
  await perCar(classSlug, 'per_person', 8, { kind: 'meal' })
  r = await book({ theme: 'anniversary-or-birthday', date: d1, guests: 8, stops: [{ product: SLUG, guests: 2 }] })
  const rain = r.json
  const paidRain = await payNow(rain)
  if (paidRain.checkout.json?.amountPesewas < 40000) await payNow(rain)
  await db.query(`UPDATE booking_line l SET weather = jsonb_build_object('checkedAt', now(), 'rainMm', 4.2, 'windKmh', 36, 'tempC', 29, 'over', true, 'better', null, 'options', '[]'::jsonb, 'askable', true) FROM booking b WHERE b.id = l.booking_id AND b.code = $1`, [rain.code])
  r = await admin('GET', `/api/bookings/${rain.code}/weather-change?token=${encodeURIComponent(rain.token)}&product=${SLUG}&day=0`)
  const swap = r.json?.swaps?.find(x => x.product === classSlug)
  check(swap?.pricePesewas === 40000, `a weather swap for 2 of the 8 is priced for 2 (${r.status} ${swap?.pricePesewas ?? JSON.stringify(r.json)?.slice(0, 200)})`)
  await db.query(`UPDATE booking_line l SET refund_tiers = '[{"minDaysBefore":0,"refundPercent":100}]' FROM booking b WHERE b.id = l.booking_id AND b.code = $1`, [rain.code])
  await admin('POST', `/api/bookings/${rain.code}/weather-change`, { token: rain.token, product: SLUG, day: 0, kind: 'swap', swap: classSlug }, `10.75.0.${++ip}`)
  const asked = (await db.query(`SELECT c.id FROM weather_change c JOIN booking b ON b.id = c.booking_id WHERE b.code = $1`, [rain.code])).rows[0]
  r = asked && await admin('POST', `/api/host/senchi/bookings/${rain.code}/weather-changes/${asked.id}/answer`, { answer: 'yes', supplier: host })
  check(r?.status === 200 && await shareOf(rain.code) === '2,2', `swapped: the new stop is for the same 2 (${r?.status} ${r?.json?.status}; ${await shareOf(rain.code)})`)

  // The next day after rain, for a few of the group; and one more night at both of their flats
  const showers = `${SLUG}-showers`
  const showersId = await perCar(showers, 'per_person', 8)
  await db.query(`UPDATE product SET outdoors = true, lat = 6.31, lng = 0.07, duration_minutes = 60, weather_rain_mm = 2, weather_wind_kmh = 30 WHERE id = $1`, [showersId])
  const rainOn = (code, product) => db.query(`UPDATE booking_line l SET weather = jsonb_build_object('checkedAt', now(), 'rainMm', 4.2, 'windKmh', 36, 'tempC', 29, 'over', true, 'better', null, 'options', '[]'::jsonb, 'askable', true) FROM booking b WHERE b.id = l.booking_id AND b.code = $1 AND l.product_slug = $2`, [code, product])
  const nextDay = async (day) => {
    r = await book({ theme: 'anniversary-or-birthday', date: inDays(day === 1 ? 4 : 9), guests: 8, nights: 2, stops: [{ product: `${SLUG}-flat-a`, guests: 5 }, { product: `${SLUG}-flat-b`, guests: 3 }, { product: showers, day, guests: 2 }] })
    const b = r.json
    await payNow(b)
    if ((await view(b)).status !== 'paid') await payNow(b)
    await rainOn(b.code, showers)
    return (await admin('GET', `/api/bookings/${b.code}/weather-change?token=${encodeURIComponent(b.token)}&product=${showers}&day=${day}`, undefined, `10.75.0.${++ip}`)).json
  }
  let wet = await nextDay(1)
  check(wet?.nextDay?.addedPesewas === 40000 && wet.nextDay.differencePesewas === 0, `the next day for 2 of the 8 costs what it did (${JSON.stringify(wet?.nextDay ?? wet?.nextDayWhy)})`)
  wet = await nextDay(2)
  check(wet?.nextDay?.extraNight && wet.nextDay.severalStays && wet.nextDay.differencePesewas === 60000, `on the last day, one more night at both flats, two rooms and one (#914; ${JSON.stringify(wet?.nextDay ?? wet?.nextDayWhy)})`)
  // Staff take a flat off a quote: the share left isn't the whole group's, and the booking still moves
  r = await book({ theme: 'anniversary-or-birthday', date: d1, guests: 12, nights: 1, stops: [{ product: `${SLUG}-flat-a`, guests: 7 }, { product: `${SLUG}-flat-b`, guests: 5 }] })
  const fewer = r.json
  r = await admin('POST', `/api/host/senchi/bookings/${fewer.code}/quote`, { lines: [{ product: `${SLUG}-flat-a`, amountPesewas: 40000 }], remove: [`${SLUG}-flat-b`], validUntil: inDays(10) })
  check(r.status === 200, `quoted without the second flat (${r.status} ${r.json?.message ?? ''})`)
  await payNow(fewer)
  if ((await view(fewer)).status !== 'paid') await payNow(fewer)
  r = await move(fewer, { date: inDays(52), reason: 'Guest asked' })
  check(r.status === 200 && (await view(fewer)).totalPesewas === 40000, `a paid quote with a flat taken off moves at its price (${r.status} ${r.json?.message ?? ''})`)

  console.log('== a partner\'s stay on two lines, after a weather change\'s extra night: each line has its own nights, and the partner its rate for each (#834, #835, D364)')
  const paidLines = async code => (await db.query(`SELECT l.day, l.units, l.unit_label AS label, l.amount_pesewas AS amount, l.unit_net_pesewas AS unit, l.net_pesewas AS net, (SELECT coalesce(sum(h.quantity), 0)::int FROM hold h WHERE h.booking_line_id = l.id AND h.status = 'converted') AS held FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.price_basis = 'night' ORDER BY l.day, l.sort_order`, [code])).rows.map(l => `day ${l.day}: ${l.label}, ${l.held} held, ${l.amount}, partner ${l.net ?? l.units * l.unit}`)
  const same = (got, want) => JSON.stringify(got) === JSON.stringify(want)
  // Dodi World's room: GH₵600 and GH₵750 at weekends to guests, GH₵450 and GH₵550 to the partner; four sleep in one
  const lodgeSlug = `${SLUG}-lodge`
  const lodge = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, weekend_rate_pesewas, weekend_guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'stay_night', 'Move check lodge', 'night', 45000, 60000, 55000, 75000, 4, 'instant', 'published', true, true, current_date) RETURNING id`, [host, deal.partner_organization_id, deal.id, lodgeSlug])).rows[0].id
  const boatSlug = `${SLUG}-boat`
  const boat = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, lat, lng, outdoors, weather_rain_mm, weather_wind_kmh)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Move check boat', 'per_person', 10000, 'instant', 'published', true, true, current_date, 120, 6.31, 0.07, true, 2, 30) RETURNING id`, [host, boatSlug])).rows[0].id
  productIds.push(lodge, boat)
  for (const [id, times, cap] of [[lodge, '{14:00}', 4], [boat, '{14:00}', 12]]) await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, $4, current_date)`, [host, id, times, cap])
  // Tuesday and Wednesday nights, the boat on Thursday, the day they leave: it moves to Friday, and they stay Thursday night too
  const tue = Array.from({ length: 7 }, (_, n) => 4 + n).find(n => new Date(`${inDays(n)}T00:00:00Z`).getUTCDay() === 2)
  const stayLonger = async (stops) => {
    r = await book({ theme: 'anniversary-or-birthday', date: inDays(tue), guests: 4, nights: 2, stops: [...stops, { product: boatSlug, day: 2 }] })
    const b = r.json
    await payNow(b)
    if ((await view(b)).status !== 'paid') await payNow(b)
    await rainOn(b.code, boatSlug)
    r = await admin('POST', `/api/bookings/${b.code}/weather-change`, { token: b.token, product: boatSlug, day: 2, kind: 'next_day' }, `10.75.0.${++ip}`)
    check(r.status === 200, `the boat asked for a day later, with one more night (${r.status} ${r.json?.message ?? ''})`)
    const wc = (await db.query(`SELECT c.id FROM weather_change c JOIN booking b ON b.id = c.booking_id WHERE b.code = $1`, [b.code])).rows[0]
    for (const supplier of [host, deal.partner_organization_id]) await admin('POST', `/api/host/senchi/bookings/${b.code}/weather-changes/${wc?.id}/answer`, { answer: 'yes', supplier })
    r = await admin('POST', `/api/bookings/${b.code}/weather-change/pay`, { token: b.token, change: wc?.id }, `10.74.0.${++ip}`)
    const id = paystack.state.nextId++
    paystack.state.charges.set(r.json?.reference, { amount: r.json?.amountPesewas, status: 'success', id })
    await notify(H, sk, 'charge.success', { id, reference: r.json?.reference, amount: r.json?.amountPesewas, currency: 'GHS', status: 'success' })
    eventKeys.push(`charge.success:${id}`)
    await handled(db, `charge.success:${id}`)
    return b
  }
  const t = await stayLonger([lodgeSlug])
  const asSold = ['day 0: 1 room × 2 nights, 2 held, 120000, partner 90000', 'day 2: 1 room × 1 night, 1 held, 60000, partner 45000']
  check(same(await paidLines(t.code), asSold), `three weekday nights on two lines, as the weather change leaves them (${(await paidLines(t.code)).join(' | ')})`)
  // Thursday, two weeks on: a weekday night and two weekend nights
  const thu = tue + 16
  r = await preview(t, inDays(thu))
  check(r.json?.totalPesewas === 250000 && r.json?.counts?.length === 0, `Thursday to Sunday: GH₵2,100 for the stay and GH₵400 for the boat, and no number changes (${r.json?.totalPesewas ?? r.json?.message}, ${JSON.stringify(r.json?.counts)})`)
  check(same(r.json?.partnerPay?.map(p => `${p.label}: ${p.fromPesewas} to ${p.toPesewas}`), ['Move check lodge: 90000 to 100000', 'Move check lodge · one more night: 45000 to 55000']), `the box says what the partner is paid now, before staff agree it (${JSON.stringify(r.json?.partnerPay)})`)
  r = await move(t, { date: inDays(thu), reason: 'Guest asked', partnersAgreed: true })
  check(r.status === 200 && same(await paidLines(t.code), ['day 0: 1 room × 2 nights, 2 held, 135000, partner 100000', 'day 2: 1 room × 1 night, 1 held, 75000, partner 55000']), `moved: each line has its own nights' price, and the partner GH₵450 for Thursday, GH₵550 for Friday and Saturday (${r.status} ${r.json?.message ?? ''}; ${(await paidLines(t.code)).join(' | ')})`)
  // The lodge now sleeps two a room; its rates went up since, which a booking made before never takes on (D145)
  await db.query(`UPDATE product SET max_guests = 2, net_rate_pesewas = 48000, weekend_rate_pesewas = 58000 WHERE id = $1`, [lodge])
  r = await preview(t, inDays(thu + 7))
  check(r.json?.totalPesewas === 460000 && same(r.json?.counts?.map(c => `${c.label}: ${c.from} to ${c.to}`), ['Move check lodge: 1 room × 2 nights to 2 rooms × 2 nights', 'Move check lodge · one more night: 1 room × 1 night to 2 rooms × 1 night']), `a week later it needs two rooms every night: the box says so for both lines (${r.json?.totalPesewas ?? r.json?.message}, ${JSON.stringify(r.json?.counts)})`)
  r = await move(t, { date: inDays(thu + 7), reason: 'Guest asked', partnersAgreed: true })
  check(r.status === 200 && same(await paidLines(t.code), ['day 0: 2 rooms × 2 nights, 4 held, 270000, partner 200000', 'day 2: 2 rooms × 1 night, 2 held, 150000, partner 110000']), `moved: two rooms priced, held and paid to the partner, at the rates it was booked at (${r.status}; ${(await paidLines(t.code)).join(' | ')})`)
  const sum = (await db.query(`SELECT b.total_pesewas AS total, sum(l.amount_pesewas)::int AS lines FROM booking b JOIN booking_line l ON l.booking_id = b.id WHERE b.code = $1 GROUP BY b.id`, [t.code])).rows[0]
  check(sum.total === sum.lines, `the lines add up to the total (${sum.lines}, ${sum.total})`)
  r = await move(t, { date: inDays(tue + 28), reason: 'Kept as sold', partnersAgreed: true, keepPrice: true })
  check(r.status === 200 && same(await paidLines(t.code), ['day 0: 2 rooms × 2 nights, 4 held, 270000, partner 200000', 'day 2: 2 rooms × 1 night, 2 held, 150000, partner 110000']), `a kept price keeps the partner's pay too (${r.status}; ${(await paidLines(t.code)).join(' | ')})`)
  // Weekend nights a company's card paid for: the guest's price says nothing of the kind of night, and the partner still goes back to weekday pay
  await db.query(`UPDATE product SET max_guests = 4, net_rate_pesewas = 45000, weekend_rate_pesewas = 55000 WHERE id = $1`, [lodge])
  r = await book({ theme: 'anniversary-or-birthday', date: inDays(thu + 22), guests: 4, nights: 2, stops: [lodgeSlug] })
  const card = r.json
  await payNow(card)
  if ((await view(card)).status !== 'paid') await payNow(card)
  await db.query(`UPDATE booking_line l SET night_rates = NULL, unit_price_pesewas = 60000, amount_pesewas = 120000 FROM booking b WHERE b.id = l.booking_id AND b.code = $1`, [card.code])
  await db.query(`UPDATE booking SET total_pesewas = 120000 WHERE code = $1`, [card.code])
  await db.query(`UPDATE payment SET amount_pesewas = 60000 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [card.code])
  const wasPaid = await paidLines(card.code)
  r = await move(card, { date: inDays(tue + 42), reason: 'Guest asked', partnersAgreed: true })
  check(r.status === 200 && same(wasPaid, ['day 0: 1 room × 2 nights, 2 held, 120000, partner 110000']) && same(await paidLines(card.code), ['day 0: 1 room × 2 nights, 2 held, 120000, partner 90000']), `Friday and Saturday on a company's card, moved to Tuesday: the partner is paid for weekdays (${r.status} ${r.json?.message ?? ''}; ${wasPaid} → ${await paidLines(card.code)})`)
  // Two stays on one trip, from before shares were kept: only one got the extra night, and the other pays for the two nights it has
  const spare = `${SLUG}-spare`
  await perCar(spare, 'night', 2, flat)
  const both = await stayLonger([lodgeSlug, spare])
  // Since #914 both get it: this one is made as it was before, with the spare's extra night taken off again
  check((await paidLines(both.code)).length === 4, `both stays have the extra night (${(await paidLines(both.code)).join(' | ')})`)
  const extra = (await db.query(`SELECT l.id, l.amount_pesewas AS amount, b.id AS booking, h.id AS hold, h.slot_id AS slot FROM booking_line l JOIN booking b ON b.id = l.booking_id JOIN hold h ON h.booking_line_id = l.id WHERE b.code = $1 AND l.product_slug = $2 AND l.day = 2`, [both.code, spare])).rows[0]
  await db.query(`UPDATE slot SET booked = booked - 1 WHERE id = $1`, [extra.slot])
  await db.query(`DELETE FROM hold WHERE id = $1`, [extra.hold])
  await db.query(`DELETE FROM booking_line WHERE id = $1`, [extra.id])
  await db.query(`UPDATE booking SET total_pesewas = total_pesewas - $2 WHERE id = $1`, [extra.booking, extra.amount])
  await db.query(`UPDATE payment SET amount_pesewas = amount_pesewas - $2 WHERE booking_id = $1 AND weather_change_id IS NOT NULL`, [extra.booking, extra.amount])
  r = await move(both, { date: inDays(tue + 49), reason: 'Guest asked', partnersAgreed: true })
  const three = await paidLines(both.code)
  check(r.status === 200 && same(three.map(x => x.replace(/, partner.*/, '')), ['day 0: 1 room × 2 nights, 2 held, 120000', 'day 0: 1 room × 2 nights, 2 held, 40000', 'day 2: 1 room × 1 night, 1 held, 60000']) && (await view(both)).totalPesewas === 260000, `the other stay stays two nights, held and priced (${r.status} ${r.json?.message ?? ''}; ${three.join(' | ')}; ${(await view(both)).totalPesewas})`)

  console.log('== a stop booked before its product had a schedule takes places when it moves, and a departure keeps its time (#836, D365)')
  const bare = async (slug, basis, extra = {}) => {
    const id = await perCar(slug, basis, 1, extra)
    await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [id])
    return id
  }
  const opens = (id, times, cap, from = 'current_date') => db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, $4, ${from})`, [host, id, times, cap])
  const heldOn = async code => (await db.query(`SELECT l.product_slug AS p, s.on_date::text AS d, s.start_time AS t, h.quantity AS q, l.start_time AS says FROM hold h JOIN slot s ON s.id = h.slot_id JOIN booking_line l ON l.id = h.booking_line_id JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND h.status = 'converted' ORDER BY l.sort_order, s.on_date`, [code])).rows.map(h => `${h.p.replace(`${SLUG}-`, '')} ${h.d} ${h.t || 'all day'} ×${h.q}, says ${h.says || 'no time'}`)
  const walkId = await bare(`${SLUG}-walk`, 'per_person')
  const cabinId = await bare(`${SLUG}-cabin`, 'night', flat)
  const early = async (n) => {
    r = await book({ theme: 'anniversary-or-birthday', date: inDays(n), guests: 3, nights: 2, stops: [`${SLUG}-cabin`, `${SLUG}-walk`] })
    const b = r.json
    await payNow(b)
    for (const p of ['cabin', 'walk']) await admin('POST', `/api/host/senchi/bookings/${b.code}/lines/${SLUG}-${p}/answer`, { answer: 'accept' })
    if ((await view(b)).status !== 'paid') await payNow(b)
    return b
  }
  const e = await early(70)
  const eKept = await early(71)
  const eFull = await early(72)
  check((await view(e)).status === 'paid' && (await heldOn(e.code)).length === 0, `a stay and a walk with no schedule yet: booked, holding nothing (${(await view(e)).status}, ${(await heldOn(e.code)).length})`)
  // Now they have one: the 10:00 walk has two places left on the new day, so the three go at 15:00
  await opens(walkId, '{10:00,15:00}', 6)
  await opens(cabinId, '{14:00}', 1)
  await db.query(`INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity, booked) VALUES (gen_random_uuid(), $1, $2, $3, '10:00', 6, 4)`, [host, walkId, inDays(80)])
  r = await move(e, { date: inDays(80), reason: 'Guest asked' })
  check(r.status === 200 && same(await heldOn(e.code), [`cabin ${inDays(80)} 14:00 ×1, says 14:00`, `cabin ${inDays(81)} 14:00 ×1, says 14:00`, `walk ${inDays(80)} 15:00 ×3, says 15:00`]), `moved: the room for both nights, and three places on the first walk with room (${r.status} ${r.json?.message ?? ''}; ${(await heldOn(e.code)).join(' | ')})`)
  r = await move(eFull, { date: inDays(81), reason: 'Guest asked' })
  check(r.status === 409 && /No room on the new day for Move check night|Not open on the new day: Move check night/.test(r.json?.message) && (await heldOn(eFull.code)).length === 0, `the only cabin is taken a night of theirs: refused, and nothing changes (${r.status} ${r.json?.message})`)
  r = await move(eKept, { date: inDays(90), reason: 'Kept as sold', keepPrice: true })
  check(r.status === 200 && same(await heldOn(eKept.code), [`cabin ${inDays(90)} 14:00 ×1, says 14:00`, `cabin ${inDays(91)} 14:00 ×1, says 14:00`, `walk ${inDays(90)} 10:00 ×3, says 10:00`]), `a kept price takes its places too (${r.status}; ${(await heldOn(eKept.code)).join(' | ')})`)
  // A day with every walk full: refused, naming the walk
  await db.query(`INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity, booked) SELECT gen_random_uuid(), $1, $2, $3, t, 6, 6 FROM unnest(ARRAY['10:00', '15:00']) t`, [host, walkId, inDays(95)])
  r = await move(eFull, { date: inDays(95), reason: 'Guest asked' })
  check(r.status === 409 && r.json?.message?.includes('No room on the new day for Move check per_person.') && (await heldOn(eFull.code)).length === 0, `every walk that day is full: refused, and nothing changes (${r.status} ${r.json?.message})`)
  // The 15:00 walk stops running: the booking isn't put on the 10:00. Its old slots are still there, one closed and one not swept yet
  await db.query(`INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity, booked, closed) VALUES (gen_random_uuid(), $1, $2, $3, '15:00', 6, 0, true), (gen_random_uuid(), $1, $2, $4, '15:00', 6, 0, false)`, [host, walkId, inDays(100), inDays(104)])
  await db.query(`UPDATE schedule_rule SET start_times = '{10:00}' WHERE product_id = $1`, [walkId])
  for (const n of [100, 104]) {
    r = await move(e, { date: inDays(n), reason: 'Guest asked' })
    check(r.status === 409 && r.json?.message?.includes(`Move check per_person doesn't run at 15:00 on the new day.`) && (await view(e)).date === inDays(80), `a departure the new day doesn't run is refused, saying so, whatever slot is left of it (${r.status} ${r.json?.message})`)
  }
  await db.query(`UPDATE slot SET closed = false WHERE product_id = $1`, [walkId])
  // Check-in moves to 15:00: the nights are still theirs to take
  await db.query(`UPDATE schedule_rule SET start_times = '{10:00,15:00}' WHERE product_id = $1`, [walkId])
  await db.query(`UPDATE schedule_rule SET start_times = '{15:00}' WHERE product_id = $1`, [cabinId])
  r = await move(e, { date: inDays(100), reason: 'Guest asked' })
  check(r.status === 200 && same(await heldOn(e.code), [`cabin ${inDays(100)} 15:00 ×1, says 15:00`, `cabin ${inDays(101)} 15:00 ×1, says 15:00`, `walk ${inDays(100)} 15:00 ×3, says 15:00`]), `a stay whose check-in time changed moves to the new one (${r.status} ${r.json?.message ?? ''}; ${(await heldOn(e.code)).join(' | ')})`)
  // The walk loses its schedule: like one that never had it, its place goes back and none is taken
  await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [walkId])
  r = await move(e, { date: inDays(120), reason: 'Guest asked' })
  check(r.status === 200 && same((await heldOn(e.code)).map(x => x.split(' ')[0]), ['cabin', 'cabin']) && await slotBooked(walkId, inDays(100)) === 0, `a stop with no schedule any more moves and holds nothing (${r.status} ${r.json?.message ?? ''}; ${await heldOn(e.code)})`)
  await opens(walkId, '{10:00,15:00}', 6)
  // A paid quote holding one night of two, the other having had no slot: it takes both
  await db.query(`UPDATE hold SET status = 'released' WHERE id = (SELECT h.id FROM hold h JOIN slot s ON s.id = h.slot_id JOIN booking b ON b.id = h.booking_id WHERE b.code = $1 AND h.status = 'converted' AND s.product_id = $2 ORDER BY s.on_date DESC LIMIT 1)`, [e.code, cabinId])
  await db.query(`UPDATE slot SET booked = 0 WHERE product_id = $1 AND on_date = $2`, [cabinId, inDays(121)])
  r = await move(e, { date: inDays(130), reason: 'Guest asked' })
  check(r.status === 200 && (await heldOn(e.code)).filter(x => x.startsWith('cabin')).length === 2, `a stay that held one of its two nights takes both (${r.status} ${r.json?.message ?? ''}; ${await heldOn(e.code)})`)
  // A day the host priced: the walk runs twice and a quote keeps no time, so none is held (#1355, D525), but its nights are (#274)
  await perCar(`${SLUG}-hall`, 'night', 3, flat)
  await db.query(`UPDATE schedule_rule SET capacity_per_slot = 12 WHERE product_id = $1`, [walkId])
  r = await book({ theme: 'team-day-out', date: inDays(110), guests: 12, nights: 1, stops: [`${SLUG}-walk`, `${SLUG}-hall`] })
  const hostDay = r.json
  await admin('POST', `/api/host/senchi/bookings/${hostDay.code}/quote`, { lines: hostDay.lines.map(l => ({ product: l.product, amountPesewas: l.amountPesewas ?? 20000 })), validUntil: inDays(20) })
  await payNow(hostDay)
  if ((await view(hostDay)).status !== 'paid') await payNow(hostDay)
  const quotedHeld = (await heldOn(hostDay.code)).map(x => x.split(' ')[0])
  r = await move(hostDay, { date: inDays(112), reason: 'Team moved' })
  check(r.status === 200 && same(quotedHeld, ['hall']) && same((await heldOn(hostDay.code)).map(x => x.split(' ')[0]), ['hall']), `a paid quote still holds its nights and no departure (${r.status} ${r.json?.message ?? ''}; ${quotedHeld} → ${await heldOn(hostDay.code)})`)

  console.log('== a stay moves with what its guest ordered in the flat; what the menu doesn\'t offer then is cancelled and refunded (#793, D366)')
  const roomSlug = `${SLUG}-orders`
  const roomId = await perCar(roomSlug, 'night', 1, { kind: 'stay_night', allDay: true })
  const thing = async (name, basis, price, times, places) => {
    const slug = `${SLUG}-${name}`
    const id = await perCar(slug, basis, places ?? 1, { kind: 'meal' })
    await db.query(`UPDATE product SET name = $2, guest_price_pesewas = $3, max_guests = NULL, in_stay = 'only', notice_hours = 0 WHERE id = $1`, [id, `Move check ${name}`, price])
    await db.query(times ? `UPDATE schedule_rule SET start_times = '${times}' WHERE product_id = $1` : `DELETE FROM schedule_rule WHERE product_id = $1`, [id])
    return { id, slug, name: `Move check ${name}` }
  }
  const eggs = await thing('eggs', 'per_person', 15000, '{08:30}', 2)
  const flowers = await thing('flowers', 'group', 20000)
  const picnic = await thing('picnic', 'group', 30000, '{12:00}', 1)
  // The flowers and the picnic are a partner's, the breakfast the host's own
  await db.query(`UPDATE product SET supplier_organization_id = $2, partnership_id = $3 WHERE id = ANY($1)`, [[flowers.id, picnic.id], deal.partner_organization_id, deal.id])
  const partnerTold = async code => (await db.query(`SELECT a.action FROM audit_log a WHERE a.target_id = $1 AND a.action IN ('partner.in_stay_moved', 'partner.in_stay_off') ORDER BY a.action`, [code])).rows.map(x => x.action.slice(16))
  const unitCode = Array.from({ length: 12 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('')
  await db.query(`INSERT INTO stay_unit (id, organization_id, product_id, label, code) VALUES (gen_random_uuid(), $1, $2, $3, $4)`, [host, roomId, `Move ${RUN}`, unitCode])
  r = await book({ theme: 'anniversary-or-birthday', date: inDays(0), guests: 2, nights: 3, stops: [roomSlug] })
  const stay = r.json
  await payNow(stay)
  if ((await view(stay)).status !== 'paid') await payNow(stay)
  // They're in, by the host app; then put off to tomorrow: tomorrow they still have to arrive (#954)
  const todayIn = async () => (await admin('GET', '/api/host/senchi/in-stay/day')).json
  const line793 = (await db.query(`SELECT l.id FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [stay.code])).rows[0].id
  const hostDay793 = await todayIn()
  await admin('POST', '/api/host/senchi/in-stay/taps', { user: hostDay793.user, taps: [{ id: randomUUID(), kind: 'arrived', line: line793, at: new Date().toISOString() }] })
  const wasIn = (await todayIn()).stays.find(x => x.lineId === line793)?.arrivedAt
  r = await move(stay, { date: inDays(1), reason: 'Back tomorrow' })
  const isIn = (await todayIn()).stays.find(x => x.lineId === line793)
  check(!!wasIn && r.status === 200 && isIn?.from === inDays(1) && isIn.arrivedAt === null, `moved after "They're in": the host app has them arriving on the new day (${wasIn}, ${r.status}, ${JSON.stringify(isIn)})`)
  await move(stay, { date: inDays(0), reason: 'Today after all' })
  r = await admin('POST', '/api/host/senchi/in-stay/taps', { user: hostDay793.user, taps: [{ id: randomUUID(), kind: 'left', line: line793, at: `${inDays(-1)}T23:00:00.000Z` }] })
  check(r.json?.results?.[0]?.result === 'too_late', `tapped with no signal the day before the stay as it is now, and sent today: it doesn't count (${JSON.stringify(r.json?.results ?? r.json?.message)})`)
  const flat793 = async (method, path, body, pass) => admin(method, `/api/in-stay/${unitCode}${path}`, body, `10.76.0.${++ip}`, pass ? { 'x-stay-pass': pass } : {})
  const pass = (await flat793('POST', '/open', { booking: stay.code, token: stay.token })).json?.pass
  const orderNow = (items, total) => flat793('POST', '/orders', { items, idempotencyKey: randomUUID(), expectedTotalPesewas: total }, pass)
  const payOrder = async (o) => {
    const id = paystack.state.nextId++
    paystack.state.charges.set(o.reference, { amount: o.amountPesewas, status: 'success', id })
    await notify(H, sk, 'charge.success', { id, reference: o.reference, amount: o.amountPesewas, currency: 'GHS', status: 'success' })
    eventKeys.push(`charge.success:${id}`)
    return handled(db, `charge.success:${id}`)
  }
  const things = async () => (await db.query(`SELECT i.id, i.product_slug AS p, i.on_date::text AS d, l.on_date::text AS ld, l.day, i.status AS s, l.status AS ls, i.refund_id IS NOT NULL AS sent, i.moved_at IS NOT NULL AS moved, (SELECT coalesce(sum(h.quantity), 0)::int FROM hold h WHERE h.stay_order_item_id = i.id AND h.status = 'converted') AS held FROM stay_order_item i LEFT JOIN booking_line l ON l.id = i.booking_line_id JOIN booking b ON b.id = i.booking_id WHERE b.code = $1 AND i.status <> 'waiting' ORDER BY i.on_date, i.start_time, i.id`, [stay.code])).rows
  const bk = async () => (await db.query(`SELECT status, on_date::text AS d, total_pesewas AS total, in_stay_pesewas AS stay FROM booking WHERE code = $1`, [stay.code])).rows[0]
  twoStepWas = (await db.query(`SELECT two_factor_enabled AS t FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).rows[0]?.t ?? false
  const twoStep = on => db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmails.split(',')[0].trim(), on])
  // Two breakfasts, on both mornings, all the places there are; flowers any time; a picnic
  const mornings = [1, 2].map(n => ({ product: eggs.slug, date: inDays(n), time: '08:30', people: 2 }))
  r = await orderNow([...mornings, { product: flowers.slug, date: inDays(1), time: '', people: 2 }, { product: picnic.slug, date: inDays(1), time: '12:00', people: 2 }], 110000)
  const first = r.json
  check(r.status === 200, `ordered in the flat: GH₵1,100 (${r.status} ${r.text.slice(0, 160)})`)
  r = await preview(stay, inDays(7))
  check(r.status === 409 && /paying for something they ordered/.test(r.json?.message), `while the guest is paying for it, the stay doesn't move (${r.status} ${r.json?.message})`)
  await payOrder(first)
  const before = await bk()
  await db.query(`UPDATE booking_line l SET partner_notified_at = now() FROM booking b WHERE b.id = l.booking_id AND b.code = $1 AND l.supplier_organization_id <> l.organization_id`, [stay.code])
  check(before.status === 'paid' && before.stay === 110000, `paid, and on the booking (${JSON.stringify(before)})`)
  const e1 = (await things()).find(i => i.p === eggs.slug)
  await db.query(`UPDATE stay_order_item SET status = 'seen', status_at = now() WHERE id = $1`, [e1.id])
  // The picnic doesn't run on its new day
  await db.query(`INSERT INTO schedule_exception (id, organization_id, product_id, on_date, closed) VALUES (gen_random_uuid(), $1, $2, $3, true)`, [host, picnic.id, inDays(8)])
  r = await preview(stay, inDays(7))
  const box = r.json
  check(r.status === 200 && same(box.orders.going.map(o => `${o.label} ${o.from} > ${o.to} ${o.time}`.trim()), [`Move check flowers ${inDays(1)} > ${inDays(8)}`, `Move check eggs for 2 ${inDays(1)} > ${inDays(8)} 08:30`, `Move check eggs for 2 ${inDays(2)} > ${inDays(9)} 08:30`]) && same(box.orders.off.map(o => `${o.label} ${o.amountPesewas}`), ['Move check picnic 30000']), `the box: three move, the picnic is cancelled and refunded (${r.status} ${JSON.stringify(box?.orders ?? box?.message)})`)
  check(box.totalBeforePesewas === before.total && box.totalPesewas === before.total - 30000 && box.paidPesewas === before.total - 30000 && box.leftPesewas === 0 && box.stops.length === 1, `its money: the total less the picnic, all paid, and only the stay among the stops (${box.totalBeforePesewas}, ${box.totalPesewas}, ${box.paidPesewas}, ${box.leftPesewas}, ${box.stops?.length})`)
  check((await bk()).d === inDays(0) && (await things()).every(i => !i.moved), 'a preview changes nothing')
  r = await move(stay, { date: inDays(7), reason: 'Guest is ill', ordersOff: box.orders.off.map(o => o.id) })
  check(box.needsPartners === true && r.status === 400 && r.json?.data?.needsPartners === true, `a partner brings the flowers, so staff tick that they agreed (${box.needsPartners}, ${r.status})`)
  r = await move(stay, { date: inDays(7), reason: 'Guest is ill', partnersAgreed: true })
  check(r.status === 409 && r.json?.data?.orders === true && (await bk()).d === inDays(0) && paystack.state.refunds.length === 0, `not told that the picnic goes back: refused, nothing moved or refunded (${r.status} ${r.json?.message})`)
  await twoStep(true)
  r = await move(stay, { date: inDays(7), reason: 'Guest is ill', partnersAgreed: true, ordersOff: box.orders.off.map(o => o.id) })
  await twoStep(false)
  let now = await things()
  check(r.status === 200 && r.json?.refunds === 'sent' && same(now.map(i => `${i.p.replace(`${SLUG}-`, '')} ${i.d} ${i.s} ×${i.held}`), [`picnic ${inDays(1)} cant ×0`, `flowers ${inDays(8)} new ×0`, `eggs ${inDays(8)} new ×2`, `eggs ${inDays(9)} new ×2`]), `moved a week: new again for the host, on their new mornings, the picnic off (${r.status} ${r.json?.message ?? r.json?.refunds}; ${JSON.stringify(now.map(i => [i.p.slice(-6), i.d, i.s, i.held]))})`)
  check(now.filter(i => i.s === 'new').every(i => i.ld === i.d && i.day === (i.d === inDays(8) ? 1 : 2)) && now[0].ls === 'declined' && now[0].sent, `the booking's lines say the same (${JSON.stringify(now.map(i => [i.ld, i.day, i.ls]))})`)
  check(paystack.state.refunds.length === 1 && paystack.state.refunds[0].amount === 30000, `exactly the picnic's price goes back, once (${JSON.stringify(paystack.state.refunds.map(x => x.amount))})`)
  check(await slotBooked(eggs.id, inDays(1)) === 0 && await slotBooked(eggs.id, inDays(8)) === 2 && await slotBooked(picnic.id, inDays(1)) === 0, 'the old places are free, the new ones booked')
  const after = await bk()
  check(after.status === 'paid' && after.total === before.total - 30000 && after.stay === 80000, `the booking is paid, GH₵300 less, GH₵800 of orders on it (${JSON.stringify(after)})`)
  const told = (await admin('GET', `/api/bookings/${stay.code}?token=${encodeURIComponent(stay.token)}`)).json.inStay.orders.flatMap(o => o.items)
  check(told.some(i => i.title === 'Off, as your stay moved' && /on its way back/.test(i.line)) && told.filter(i => /^Moved/.test(i.title)).length === 3, `the guest reads both (${told.map(i => i.title).join(' | ')})`)
  const kept = (await db.query(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'booking.date_changed' ORDER BY id DESC LIMIT 1`, [stay.code])).rows[0].details
  check(/Move check flowers moved, Move check eggs moved/.test(kept) && / off/.test(kept) && /"refunds":1/.test(kept) && !/move-check@|Move check guest/.test(kept), 'the history has what moved and what went back, no guest details')
  check(same(await partnerTold(stay.code), ['moved', 'off']), `the partner hears of both: a new time for the flowers, the picnic not needed (${(await partnerTold(stay.code)).join()})`)
  const why = (await db.query(`SELECT r.reason FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1`, [stay.code])).rows.map(x => x.reason)
  check(same(why, ['cancelled']), `nobody said no, so the refund doesn't say a partner did (${why.join()})`)
  // One day on, the first morning is the second's old one: its own places don't stand in its way. The second morning's eggs move past them
  r = await preview(stay, inDays(8))
  check(r.json?.orders?.off.length === 0 && r.json.orders.going.length === 3, `a day later: its own two places on the next morning don't count against it (${JSON.stringify(r.json?.orders ?? r.json?.message)})`)
  // …but someone else's do, and a day dearer than what's paid leaves the refund to send while the stay is part paid
  await db.query(`INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity, booked) VALUES (gen_random_uuid(), $1, $2, $3, '08:30', 2, 1) ON CONFLICT (product_id, on_date, start_time) DO UPDATE SET booked = 1`, [host, eggs.id, inDays(15)])
  await db.query(`UPDATE product SET guest_price_pesewas = 25000 WHERE id = $1`, [roomId])
  r = await preview(stay, inDays(14))
  check(same(r.json?.orders?.off.map(o => o.date), [inDays(8)]) && r.json.leftPesewas === 15000, `the first morning has one place left, for two: that breakfast goes back; three nights cost GH₵150 more (${JSON.stringify(r.json?.orders?.off ?? r.json?.message)}, ${r.json?.leftPesewas})`)
  r = await move(stay, { date: inDays(14), reason: 'Later still', partnersAgreed: true, ordersOff: r.json.orders.off.map(o => o.id) })
  now = await things()
  const owed = now.find(i => i.p === eggs.slug && i.s === 'cant')
  check(r.status === 200 && r.json?.refunds === 'owed' && owed && !owed.sent && (await bk()).status === 'confirmed' && paystack.state.refunds.length === 1, `without two-step sign-in it is owed, not sent; the stay has GH₵150 to pay (${r.status} ${r.json?.message ?? r.json?.refunds}, ${(await bk()).status})`)
  // Its GH₵300 waits to go back: it neither hides the GH₵150 from the guest nor pays it
  v = await view(stay)
  check(v.totalPesewas - v.netPesewas === 15000, `the guest's page asks for the GH₵150 while the refund waits (total ${v.totalPesewas}, paid ${v.netPesewas})`)
  const part = await admin('POST', `/api/bookings/${stay.code}/pay`, { token: stay.token }, `10.74.0.${++ip}`)
  await db.query(`UPDATE payment SET amount_pesewas = 1000 WHERE reference = $1`, [part.json?.reference])
  await payOrder({ reference: part.json?.reference, amountPesewas: 1000 })
  check(part.json?.amountPesewas === 15000 && (await bk()).status === 'confirmed', `GH₵10 of it paid, as a small gift card would: still GH₵140 to pay (${part.json?.amountPesewas}, ${(await bk()).status})`)
  const today793 = (await admin('GET', '/api/host/senchi/in-stay/day')).json
  check(today793.items.find(i => i.id === owed?.id)?.stayMoved === true, `the host app is told it came off with the move, not that it could not be done (${JSON.stringify(today793.items.find(i => i.id === owed?.id))})`)
  const raised = (await db.query(`SELECT count(*)::int AS n FROM money_attention WHERE booking_code = $1 AND dedupe_key = $2 AND status = 'open'`, [stay.code, `in_stay_cant:${owed?.id}`])).rows[0].n
  await twoStep(true)
  r = await admin('POST', `/api/host/senchi/in-stay/items/${owed?.id}/refund`, { confirm: true })
  await twoStep(false)
  check(raised === 1 && r.status === 200 && paystack.state.refunds.length === 2 && paystack.state.refunds[1].amount === 30000, `raised to 82Brands, and an owner sends it though the stay isn't paid in full (${raised}, ${r.status} ${r.json?.message ?? ''})`)
  const rest = await payNow(stay)
  check(rest.checkout.json?.amountPesewas === 14000 && (await bk()).status === 'paid', `the last GH₵140 pays it off (${rest.checkout.json?.amountPesewas}, ${(await bk()).status})`)
  // One let go unpaid can't come back for days that aren't the stay's any more
  await db.query(`UPDATE booking SET on_date = $2 WHERE code = $1`, [stay.code, inDays(0)])
  await db.query(`UPDATE booking_line l SET on_date = $2::date + l.day FROM booking b WHERE b.id = l.booking_id AND b.code = $1`, [stay.code, inDays(0)])
  const pass2 = (await flat793('POST', '/open', { booking: stay.code, token: stay.token })).json?.pass
  r = await flat793('POST', '/orders', { items: [{ product: flowers.slug, date: inDays(1), time: '', people: 2 }], idempotencyKey: randomUUID(), expectedTotalPesewas: 20000 }, pass2)
  const slow = r.json
  await db.query(`UPDATE stay_order SET status = 'ended', ended_reason = 'unpaid' WHERE id = $1`, [slow.order])
  await db.query(`UPDATE stay_order_item i SET on_date = l.on_date FROM booking_line l WHERE l.id = i.booking_line_id AND i.booking_id = (SELECT id FROM booking WHERE code = $1)`, [stay.code])
  r = await move(stay, { date: inDays(21), reason: 'Moved with one unpaid', keepPrice: true, partnersAgreed: true })
  const stayBefore = (await bk()).stay
  await payOrder(slow)
  const slowBack = (await db.query(`SELECT r.amount_pesewas AS a FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1`, [slow.reference])).rows
  check(r.status === 200 && (await bk()).stay === stayBefore && same(slowBack.map(x => x.a), [20000]), `an order let go unpaid, its payment coming in after the move: it goes back in full (${r.status} ${r.json?.message ?? ''}; ${JSON.stringify(slowBack)})`)
  // The trip has its own breakfast and the guest orders two more: the new morning has three places, so the trip's go first
  const brunch = await thing('brunch', 'per_person', 10000, '{10:00}', 4)
  await db.query(`UPDATE product SET in_stay = 'also' WHERE id = $1`, [brunch.id])
  const room2 = `${SLUG}-orders-2`
  const room2Id = await perCar(room2, 'night', 1, { kind: 'stay_night', allDay: true })
  const unit2 = Array.from({ length: 12 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('')
  await db.query(`INSERT INTO stay_unit (id, organization_id, product_id, label, code) VALUES (gen_random_uuid(), $1, $2, $3, $4)`, [host, room2Id, `M2 ${RUN}`, unit2])
  r = await book({ theme: 'anniversary-or-birthday', date: inDays(0), guests: 2, nights: 2, stops: [room2, { product: brunch.slug, day: 1 }] })
  const twice = r.json
  await payNow(twice)
  if ((await view(twice)).status !== 'paid') await payNow(twice)
  const door = (path, body, headers = {}) => admin('POST', `/api/in-stay/${unit2}${path}`, body, `10.76.0.${++ip}`, headers)
  const pass3 = (await door('/open', { booking: twice.code, token: twice.token })).json?.pass
  r = await door('/orders', { items: [{ product: brunch.slug, date: inDays(1), time: '10:00', people: 2 }], idempotencyKey: randomUUID(), expectedTotalPesewas: 20000 }, { 'x-stay-pass': pass3 })
  await payOrder(r.json)
  await db.query(`INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity, booked) VALUES (gen_random_uuid(), $1, $2, $3, '10:00', 4, 1)`, [host, brunch.id, inDays(8)])
  r = await preview(twice, inDays(7))
  const offBoth = r.json?.orders?.off ?? []
  check(r.status === 200 && offBoth.length === 1 && r.json.orders.going.length === 0, `three places for the trip's two and the order's two: the order goes back (${r.status} ${JSON.stringify(r.json?.orders ?? r.json?.message)})`)
  r = await move(twice, { date: inDays(7), reason: 'Guest asked', ordersOff: offBoth.map(o => o.id) })
  check(r.status === 200 && await slotBooked(brunch.id, inDays(8)) === 3 && await slotBooked(brunch.id, inDays(1)) === 0, `and the stay moves, with the trip's own two (${r.status} ${r.json?.message ?? ''}, ${await slotBooked(brunch.id, inDays(8))})`)
  // The host's own rule, and something already served
  const rules = (await admin('GET', '/api/admin/rules/in-stay')).json
  rulesWere = rules.settings
  await twoStep(true)
  r = await admin('PUT', '/api/admin/rules/in-stay', { settings: { ...rules.settings, stayMoves: 'refuse' }, reason: 'Move check', basedOn: rules.updatedAt })
  check(rules.settings?.stayMoves === 'move' && r.status === 200, `the rule: they move by default, and it can be set (${rules.settings?.stayMoves}, ${r.status} ${r.text.slice(0, 120)})`)
  await waitFor(async () => (await preview(stay, inDays(28))).status, x => x === 409)
  r = await preview(stay, inDays(28))
  check(r.status === 409 && /your booking rules keep such a stay on its days/.test(r.json?.message), `set to refuse: refused, saying where (${r.status} ${r.json?.message})`)
  const again = (await admin('GET', '/api/admin/rules/in-stay')).json
  await admin('PUT', '/api/admin/rules/in-stay', { settings: rules.settings, reason: 'Move check: put back', basedOn: again.updatedAt })
  rulesWere = null
  await twoStep(false)
  await waitFor(async () => (await preview(stay, inDays(28))).status, x => x === 200)
  await db.query(`UPDATE stay_order_item SET status = 'done', status_at = now() WHERE id = $1`, [(await things()).find(i => i.s === 'new').id])
  r = await preview(stay, inDays(28))
  check(r.status === 409 && /The stay has begun: Move check .* is done/.test(r.json?.message), `something served: refused, naming it (${r.status} ${r.json?.message})`)

  console.log('== partner stops need the partners to agree')
  r = await book({ theme: 'anniversary-or-birthday', date: d1, guests: 2, stops: [PARTNER_SLUG] })
  const p = r.json
  await payNow(p)
  r = await move(p, { date: d2, reason: 'Guest asked' })
  check(r.status === 400 && r.json?.data?.needsPartners === true, `without the partners' yes → 400 (got ${r.status})`)
  r = await move(p, { date: d2, reason: 'Guest asked', partnersAgreed: true })
  check(r.status === 200 && (await view(p)).date === d2, `with it, moved (got ${r.status})`)

  console.log('== a quote keeps its prices and its last day')
  r = await book({ theme: 'team-day-out', date: inDays(40), guests: 15 })
  const q = r.json
  await admin('POST', `/api/host/senchi/bookings/${q.code}/quote`, { lines: q.lines.map(l => ({ product: l.product, amountPesewas: 100000 })), validUntil: inDays(20) })
  r = await move(q, { date: inDays(14), reason: 'Team moved the offsite' })
  v = await view(q)
  check(r.status === 200 && v.status === 'quoted' && v.totalPesewas === 100000 * q.lines.length && v.quoteValidUntil === inDays(14) && v.lines.every(l => l.date === inDays(14)), `moved earlier: same prices, pay by the new day (${v.quoteValidUntil})`)

  console.log('== who may move')
  const signedOut = person(H)
  r = await move(a, { date: d2, reason: 'nope' }, signedOut)
  check(r.status === 401 || r.status === 403, `signed out → refused (got ${r.status})`)
  r = await admin('POST', '/api/auth/admin/create-user', { email: MEMBER_EMAIL, password: MEMBER_PASSWORD, name: 'Move check member', role: 'user' })
  memberId = r.json?.user?.id
  await db.query(`UPDATE "user" SET email_verified = true WHERE id = $1`, [memberId])
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'member', now())`, [host, memberId])
  await sleep(11_000) // the sign-in rate-limit window (#126)
  const member = person(H)
  await member('POST', '/api/auth/sign-in/email', { email: MEMBER_EMAIL, password: MEMBER_PASSWORD })
  r = await move(a, { date: d2, reason: 'nope' }, member)
  check(r.status === 403, `a member → 403 (got ${r.status})`)
  r = await member('GET', `/api/host/senchi/bookings/${a.code}/move?date=${d2}`)
  check(r.status === 403, `a member can't preview either (got ${r.status})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  // The admin's two-step sign-in and the in-stay rules as they were, however far this got
  if (rulesWere) {
    const at = (await admin('GET', '/api/admin/rules/in-stay').catch(() => null))?.json?.updatedAt
    await admin('PUT', '/api/admin/rules/in-stay', { settings: rulesWere, reason: 'Move check: put back', basedOn: at }).catch(() => {})
  }
  if (twoStepWas !== null) await db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmails.split(',')[0].trim(), twoStepWas])
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    for (const t of ['stay_tap', 'stay_order_item']) await db.query(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM stay_order WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM weather_change WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (productIds.length) {
    for (const t of ['stay_unit', 'slot']) await db.query(`DELETE FROM ${t} WHERE product_id = ANY($1)`, [productIds])
    await db.query(`DELETE FROM product WHERE id = ANY($1)`, [productIds])
  }
  if (memberId) {
    for (const t of ['member', 'session', 'account']) await db.query(`DELETE FROM ${t} WHERE user_id = $1`, [memberId])
    await db.query(`DELETE FROM "user" WHERE id = $1`, [memberId])
  }
  await db.end()
  paystack.close()
  met.close()
}

if (failures.length) {
  console.error(`\n${failures.length} move check(s) failed`)
  process.exit(1)
}
console.log('\nAll move checks passed')
