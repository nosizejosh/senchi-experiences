#!/usr/bin/env node
/**
 * A ride in several vehicles, on the planner (#1083, D419), against a running
 * server, its database and a real browser:
 *
 * - the host says on each product what it is and which ride it is for, and any
 *   number of seats: a bus for 20 or for 28;
 * - the quote lists every vehicle of the ride with its price for everyone and
 *   marks the lowest; one sold out, closed that day or short of children's
 *   seats says why;
 * - an airport pick-up is never offered as a ride into town, nor another
 *   host's, one off sale or one sold only in the flats;
 * - a plan starts in the lowest price; the guest's own pick stays as the group
 *   grows and after a reload, with its flight; a link keeps the vehicle sent;
 * - the booking names the vehicle: "2 minibuses", not "2 cars".
 *
 * Usage: NODE_ENV=test node scripts/ride-vehicles-check.mjs http://localhost:3000
 * Needs the environment of flights-check.mjs. Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { AxeBuilder } from '@axe-core/playwright'
import { checker, inDays, person } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const one = (q, v = []) => db.query(q, v).then(r => r.rows[0])
const RUN = randomUUID().slice(0, 6)
const slugOf = k => `aa-ride-${k}-${RUN}`
const DATE = inDays(33)
const codes = []
const ids = {}
let browser
let n = 0
const admin = person(H)
const guest = person(H)
const from = () => `10.97.${Math.floor(++n / 200)}.${n % 200}`

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword }, from())
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`)).id
  const other = (await one(`SELECT id FROM organization WHERE slug = '82brands'`)).id
  const make = async (k, name, seats, price, o = {}) => {
    ids[k] = (await one(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, max_guests, booking_mode, status, in_stay, rate_in_writing, terms_on_file, tested_on, duration_minutes, airport_pickup, bags_per_car, child_seats, airport_dropoff, dropoff_lead_minutes)
      VALUES (gen_random_uuid(), $1, $1, $2, 'transfer', $3, 'car', $4, $5, 'instant', $6, $7, true, true, current_date, 90, $8, $9, $10, $11, $12) RETURNING id`,
    [o.org ?? host, slugOf(k), name, price, seats, o.status ?? 'published', o.inStay ?? 'no', !!o.airport, o.bags ?? null, o.childSeats ?? null, !!o.home, o.lead ?? null])).id
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{}', $3, current_date)`, [o.org ?? host, ids[k], o.places ?? 10])
  }
  // A lift into town in four sizes, an airport pick-up in three, and four that must not be offered
  await make('car', 'AA lift: car', 4, 20000)
  await make('mini', 'AA lift: minibus', 14, 45000)
  await make('bus20', 'AA lift: small bus', 20, 70000, { places: 1 })
  await make('bus28', 'AA lift: big bus', 28, 90000)
  await make('air', 'AA airport car', 4, 10000, { airport: true, bags: 4, childSeats: 1 })
  await make('airbig', 'AA airport big car', 6, 13000, { airport: true, bags: 6, childSeats: 2 })
  await make('airmini', 'AA airport minibus', 14, 30000, { airport: true, bags: 14, childSeats: 0 })
  // Home again: the big car's host wants six hours at the airport, so it can't make a dawn flight on a day out
  await make('home', 'AA home car', 4, 12000, { home: true, bags: 4 })
  await make('homebig', 'AA home big car', 6, 11000, { home: true, bags: 6, lead: 360 })
  await make('draft', 'AA lift: draft', 6, 100, { status: 'draft' })
  await make('flat', 'AA lift: flats only', 6, 100, { inStay: 'only' })
  await make('theirs', 'AA lift: another host', 6, 100, { org: other })

  console.log('== the host says what each is, with any number of seats')
  const HP = k => `/api/host/senchi/products/${ids[k]}`
  const LIFT = { car: 'car', mini: 'minibus', bus20: 'bus', bus28: 'bus', draft: 'big_car', flat: 'big_car' }
  for (const [k, vehicle] of Object.entries(LIFT)) {
    r = await admin('PATCH', HP(k), { vehicle, ride: 'AA lift' }, from())
    if (r.status !== 200) throw new Error(`saving ${k} returned ${r.status}: ${r.text.slice(0, 200)}`)
  }
  for (const [k, vehicle] of Object.entries({ air: 'car', airbig: 'big_car', airmini: 'minibus', home: 'car', homebig: 'big_car' })) await admin('PATCH', HP(k), { vehicle, ride: 'aa  LIFT' }, from())
  await db.query(`UPDATE product SET vehicle = 'big_car', ride = 'AA lift' WHERE id = $1`, [ids.theirs])
  r = await admin('PATCH', HP('bus20'), { maxGuests: 22 }, from())
  check(r.status === 200 && (await one('SELECT max_guests AS m FROM product WHERE id = $1', [ids.bus20])).m === 22, `a bus for 20 becomes one for 22 (got ${r.status})`)

  console.log('== the quote: every vehicle of the ride, with its price')
  const quote = (guests, stops, extra = {}) => guest('POST', '/api/plan/quote', { theme: 'lake-day-out', date: DATE, guests, stops, ...extra }, from())
  const said = (q, k) => (q.json?.vehicles?.[slugOf(k)] ?? []).map(v => `${v.words}: ${v.amountPesewas}${v.why ? ` (${v.why})` : ''}${v.lowest ? ' *' : ''}`).join(' | ')
  r = await quote(7, [slugOf('car')])
  check(said(r, 'car') === '2 cars, take 4 each: 40000 * | Minibus, takes 14: 45000 | Bus, takes 22: 70000 | Bus, takes 28: 90000', `seven people: each vehicle for all of them, the lowest marked; no pick-up, draft, flat's or other host's (got ${r.status} ${said(r, 'car')})`)
  check(r.json?.totalPesewas === 40000 && r.json.lines[0].unitLabel === '2 cars', `the total is the vehicle on the plan (got ${r.json?.totalPesewas})`)
  r = await quote(16, [slugOf('mini')])
  check(said(r, 'mini') === '4 cars, take 4 each: 80000 | 2 minibuses, take 14 each: 90000 | Bus, takes 22: 70000 * | Bus, takes 28: 90000' && r.json.lines[0].unitLabel === '2 minibuses' && r.json.lines[0].note === 'Up to 14 people a minibus', `sixteen: the bus for 22 is the lowest, and the line says minibuses (got ${said(r, 'mini')}; ${r.json?.lines?.[0]?.unitLabel})`)
  await db.query(`INSERT INTO schedule_exception (id, organization_id, product_id, on_date, closed) VALUES (gen_random_uuid(), $1, $2, $3, true)`, [host, ids.mini, DATE])
  r = await quote(30, [slugOf('car')])
  check(/Minibus|minibuses, take 14 each: \d+ \(Not running that day\)/.test(said(r, 'car')) && /2 buses, take 22 each: \d+ \(Not enough free that day\)/.test(said(r, 'car')), `one closed that day and one without two free say so (got ${said(r, 'car')})`)
  await db.query('DELETE FROM schedule_exception WHERE product_id = $1', [ids.mini])
  const flight = o => ({ people: 5, childSeats: 0, bags: 5, ...o })
  r = await quote(5, [{ product: slugOf('air'), arrivals: [flight()] }])
  check(said(r, 'air') === '2 cars, take 4 each: 20000 | Big car, takes 6: 13000 * | Minibus, takes 14: 30000', `a flight with five: cars by people and bags, apart from the lift into town (got ${said(r, 'air')})`)
  r = await quote(5, [{ product: slugOf('air'), arrivals: [flight({ childSeats: 1 })] }])
  check(/Minibus, takes 14: null \(Not enough children's seats\)/.test(said(r, 'air')) && /Big car, takes 6: 13000 \*/.test(said(r, 'air')), `a child's seat: the minibus has none, and says so (got ${said(r, 'air')})`)
  r = await quote(5, [{ product: slugOf('air'), arrivals: [flight({ people: 3, bags: 3 }), flight({ people: 2, bags: 2 })] }])
  check(said(r, 'air').startsWith('2 cars, take 4 each: 20000 * | 2 big cars, take 6 each: 26000'), `two flights: a vehicle each (got ${said(r, 'air')})`)
  r = await quote(2, [{ product: slugOf('home'), arrivals: [{ people: 2, childSeats: 0, bags: 2, at: '06:30' }] }])
  check(r.status === 200 && said(r, 'home') === "Car, takes 4: 12000 * | Big car, takes 6: null (Can't make that flight)", `a flight home one vehicle can't make: the others are still offered (got ${r.status} ${said(r, 'home') || r.text.slice(0, 120)})`)
  r = await quote(2, ['test-kotoka-pickup'])
  check(r.status === 200 && !('vehicles' in r.json), `a ride with one vehicle: nothing to choose (got ${r.status})`)
  check(!/net|"ride"|organization/i.test(JSON.stringify((await quote(7, [slugOf('car')])).json.vehicles)), 'no partner rate or organisation goes with them')

  console.log('== booked')
  r = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: DATE, guests: 16, stops: [slugOf('mini')], idempotencyKey: randomUUID(), contact: { name: 'Ride check guest', phone: '024 000 0000' }, acceptTerms: true }, from())
  if (r.json?.code) codes.push(r.json.code)
  const line = await one(`SELECT l.unit_label, l.units, l.amount_pesewas AS amount FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [r.json?.code])
  check([200, 201].includes(r.status) && line?.unit_label === '2 minibuses' && line.units === 2 && line.amount === 90000, `sixteen in two minibuses (got ${r.status} ${JSON.stringify(line)})`)

  console.log('== on a phone')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  const open = async (init) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
    await c.route(/images\.unsplash\.com/, x => x.abort())
    if (init) await c.addInitScript(init)
    return c
  }
  const shot = async (p, name) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }
  const picks = p => p.locator('fieldset.vp')
  const words = async p => (await picks(p).locator('label').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim()).join(' | ')
  const on = async p => (await picks(p).locator('label.is-on').innerText()).replace(/\s+/g, ' ').trim()
  // The list and the pick come with the same answer, so nothing more is waited for once it reads right
  const settled = (p, re) => p.waitForFunction(r => new RegExp(r).test((document.querySelector('fieldset.vp label.is-on')?.innerText ?? '').replace(/\s+/g, ' ').trim()), re.source, { timeout: 10_000 }).then(() => true, () => false)

  // Landing at Kotoka: the pick-up is put in for them, in the lowest price for the group
  let c = await open(() => localStorage.setItem('senchi:near-from', JSON.stringify({ slug: 'kotoka-airport' })))
  let p = await c.newPage()
  const errors = []
  p.on('pageerror', e => errors.push(e.message))
  await p.goto(`${H}/plan/lake-day-out`, { waitUntil: 'networkidle' })
  await picks(p).waitFor({ timeout: 15_000 })
  check(await settled(p, /^Car, takes 4 GH₵100$/), `two landing: the car, the lowest price (got ${await words(p)})`)
  const card = p.locator('.pick-wrap').first()
  await card.getByLabel('Flight number').fill('KL 589')
  await card.getByLabel('Flight number').blur()
  await picks(p).locator('label', { hasText: 'Big car' }).click()
  check(await settled(p, /^Big car, takes 6 GH₵130$/) && await card.getByLabel('Flight number').inputValue() === 'KL 589', `they take the big car, and the flight stays (got ${await on(p)})`)
  await picks(p).scrollIntoViewIfNeeded()
  await shot(p, 'planner-pickup')
  const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  check(!violations.length, `axe: choosing on the planner (got ${violations.map(v => `${v.id}: ${v.nodes[0]?.target}`).join(' | ') || 'no problems'})`)
  await p.waitForFunction(slug => Object.values({ ...localStorage }).some(v => v.includes(slug)), slugOf('airbig'), { timeout: 5_000 }).catch(() => {})
  await p.reload({ waitUntil: 'networkidle' })
  check(await settled(p, /^Big car, takes 6 GH₵130$/), `after a reload it is still the big car, not the lowest (got ${await on(p).catch(() => 'none')})`)
  check(!errors.length, `no page errors (${errors[0] ?? ''})`)
  await c.close()

  // From the keyboard, a pick keeps its place in the list
  c = await open()
  p = await c.newPage()
  await p.goto(`${H}/plan/lake-day-out?with=${slugOf('car')}&guests=2`, { waitUntil: 'networkidle' })
  await picks(p).locator('input:checked').focus()
  await p.keyboard.press('ArrowDown')
  await settled(p, /^Minibus, takes 14/)
  const held = await p.evaluate(() => document.activeElement?.closest('label')?.innerText ?? document.activeElement?.tagName)
  await p.waitForLoadState('networkidle')
  check(/Minibus/.test(held) && /Minibus/.test(await p.evaluate(() => document.activeElement?.closest('label')?.innerText ?? '')), `arrow down picks the minibus and focus stays on it (got ${held})`)
  // Said on top of a ride already planned: that ride changes, it isn't added twice
  await p.fill('#plan-talk', 'add the AA lift car')
  await p.press('#plan-talk', 'Enter')
  check(await settled(p, /^Car, takes 4/) && await picks(p).count() === 1, `the ride said again in another vehicle is still one ride (${await picks(p).count()}, ${await on(p)})`)
  await p.fill('#plan-talk', 'make it a bus')
  await p.press('#plan-talk', 'Enter')
  check(await settled(p, /^Bus, takes 22/) && await picks(p).count() === 1, `"make it a bus": the cheaper bus (got ${await on(p)})`)
  await c.close()

  // Two of them in one link: one ride
  c = await open()
  p = await c.newPage()
  await p.goto(`${H}/plan/lake-day-out?with=${slugOf('car')},${slugOf('mini')}&guests=2`, { waitUntil: 'networkidle' })
  check(await settled(p, /^Car, takes 4 GH₵200$/) && await picks(p).count() === 1, `a link with two vehicles of one ride opens with one (${await picks(p).count()})`)
  await c.close()

  // The vehicle they chose doesn't run that day: the lowest that does, and it says so
  await db.query(`INSERT INTO schedule_exception (id, organization_id, product_id, on_date, closed) VALUES (gen_random_uuid(), $1, $2, $3, true)`, [host, ids.mini, DATE])
  c = await open()
  p = await c.newPage()
  await p.goto(`${H}/plan/lake-day-out?with=${slugOf('mini')}&guests=3&date=${DATE}`, { waitUntil: 'networkidle' })
  check(await settled(p, /^Car, takes 4 GH₵200$/) && /Changed to AA lift: car\. AA lift: minibus: not running that day\./.test(await p.locator('body').innerText()), `a chosen minibus closed that day gives way to the car, and says so (got ${await on(p)})`)
  await c.close()

  // The flight home: the cheaper big car can't make a dawn flight, which only the phone knows
  c = await open()
  p = await c.newPage()
  await p.goto(`${H}/plan/lake-day-out?with=${slugOf('home')}&guests=2`, { waitUntil: 'networkidle' })
  await picks(p).locator('label', { hasText: 'Big car' }).click()
  await settled(p, /^Big car, takes 6 GH₵110$/)
  const leaves = p.locator('.pick-wrap').getByLabel('Leaves, Ghana time')
  await leaves.fill('06:30')
  await leaves.blur()
  check(await settled(p, /^Car, takes 4 GH₵120$/) && /Big car, takes 6 Can't make that flight/.test(await words(p)), `a 06:30 flight home: the car, since the big car can't make it (got ${await words(p)}; on: ${await on(p)})`)
  await c.close()

  // Children's seats: as many as the ride's best vehicle has, and the stop moves to one that has them
  c = await open()
  p = await c.newPage()
  await p.goto(`${H}/plan/lake-day-out?with=${slugOf('air')}&guests=3`, { waitUntil: 'networkidle' })
  await settled(p, /^Car, takes 4 GH₵100$/)
  for (let i = 0; i < 2; i++) await p.getByRole('button', { name: "More: children's seats" }).click()
  check(await settled(p, /^Big car, takes 6 GH₵130$/) && /Car, takes 4 Not enough children's seats/.test(await words(p)), `two children's seats: the big car, which has them (got ${await words(p)}; on: ${await on(p)})`)
  await c.close()

  // Sent a link with a car in it: that vehicle, however many come
  c = await open()
  p = await c.newPage()
  await p.goto(`${H}/plan/lake-day-out?with=${slugOf('mini')}&guests=3`, { waitUntil: 'networkidle' })
  await picks(p).waitFor({ timeout: 15_000 })
  check(await settled(p, /^Minibus, takes 14/) && /^Car, takes 4 GH₵200 \|/.test(await words(p)), `a link's minibus stays, with the car's lower price beside it (got ${await words(p)}; on: ${await on(p)})`)
  await picks(p).locator('label', { hasText: 'Car, takes 4' }).click()
  await settled(p, /^Car, takes 4/)
  for (let i = 0; i < 2; i++) await p.click('[aria-label="One more person"]')
  check(await settled(p, /^2 cars, take 4 each GH₵400$/), `five: a second car, since they chose cars (got ${await on(p)})`)
  await picks(p).scrollIntoViewIfNeeded()
  await shot(p, 'planner-lift')
  await c.close()

  // Their own day: the ride is one thing to add, not four
  c = await open()
  p = await c.newPage()
  await p.goto(`${H}/plan/lake-day-out?own=day`, { waitUntil: 'networkidle' })
  const kind = p.getByRole('group', { name: 'Add by kind' }).getByRole('button', { name: 'Getting there' })
  if (await kind.count()) {
    await kind.click()
    const listed = (await p.locator('dialog .option').allInnerTexts()).filter(t => /AA lift/.test(t) && !/another host/.test(t)).length
    check(/GH₵200 a car/.test((await p.locator('dialog .option').allInnerTexts()).find(t => /AA lift: car/.test(t)) ?? ''), 'and it is shown at its lowest price')
    check(listed === 1, `one line to add for the lift, whatever its vehicles (got ${listed})`)
    await p.locator('dialog .option', { hasText: 'AA lift', hasNotText: 'another host' }).getByRole('button', { name: 'Add' }).click()
    await picks(p).waitFor({ timeout: 15_000 })
    check(await settled(p, /^Car, takes 4 GH₵200$/), `added in the lowest price (got ${await on(p)})`)
  }
  else check(false, 'Add by kind has no button for a ride')
  await c.close()

  // Said by name, the vehicle is theirs, not the lowest
  c = await open()
  p = await c.newPage()
  await p.goto(`${H}/plan/lake-day-out?own=day`, { waitUntil: 'networkidle' })
  const talk = p.locator('form input[type=text], form input:not([type])').last()
  await talk.fill('add the AA lift minibus')
  await talk.press('Enter')
  await picks(p).waitFor({ timeout: 15_000 }).catch(() => {})
  check(await settled(p, /^Minibus, takes 14 GH₵450$/), `"add the AA lift minibus" keeps the minibus (got ${await on(p).catch(() => 'none')})`)
  await c.close()
}
catch (e) {
  console.error(e)
  failures.push(String(e?.message ?? e))
}
finally {
  await browser?.close()
  if (codes.length) {
    for (const t of ['hold', 'booking_line', 'booking_payer', 'payment']) await db.query(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes]).catch(() => {})
    await db.query('DELETE FROM booking WHERE code = ANY($1)', [codes]).catch(e => console.error('left behind:', e.message))
  }
  // Off sale through the app first, so its public list forgets them
  if (ids.car) await admin('PATCH', `/api/host/senchi/products/${ids.car}`, { status: 'unpublished' }, from()).catch(() => {})
  for (const id of Object.values(ids)) {
    for (const t of ['schedule_exception', 'slot', 'schedule_rule']) await db.query(`DELETE FROM ${t} WHERE product_id = $1`, [id]).catch(() => {})
    await db.query('DELETE FROM product WHERE id = $1', [id]).catch(e => console.error('left behind:', e.message))
  }
  await db.end()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll ride vehicle checks passed')
process.exit(failures.length ? 1 : 0)
