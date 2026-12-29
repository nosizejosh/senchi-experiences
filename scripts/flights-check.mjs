#!/usr/bin/env node
/**
 * The flight home and flights on a shared plan (#644, D298), end to end
 * against the production build, with the seeded test driver's pick-up and
 * drop-off (seeds/test-stays.json):
 *
 * - a departure is priced for its cars, on the day its car leaves; one whose
 *   car would leave after the trip, or with no flight or time, is refused;
 * - a booking's drop-off line starts when the car leaves, not the flight,
 *   also for a flight after midnight; the guest's page says both; the trip
 *   card that is shared has no flight; the audit log neither;
 * - a member of a shared plan gives their own flights: they and the
 *   organisers see them, another member and a reader see only how many gave
 *   one; two people on one flight share its car in the organiser's planner;
 * - a flight off the trip's dates is refused, one left behind when the dates
 *   move says so; once booked no more are taken; leaving removes them;
 * - in a browser: the planner offers the drop-off, times the car as the
 *   server does, and the organiser's planner starts from the group's flights.
 *
 *   NODE_ENV=test node scripts/flights-check.mjs [base-url]
 *
 * Needs the smoke test's environment, the catalogue seeds, the admin's
 * password and Chrome (CHROME_PATH elsewhere). Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { AxeBuilder } from '@axe-core/playwright'
import { checker, inDays, person } from './lib/money-test.mjs'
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
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const PICKUP = 'test-kotoka-pickup'
const DROP = 'test-kotoka-dropoff'
const STAY = 'senchi-f1'
// A Sunday about five weeks away: no stay asks for more than one night then
const OFF = [36, 37, 38, 39, 40, 41, 42].find(n => new Date(`${inDays(n)}T00:00:00Z`).getUTCDay() === 0)
const DATE = inDays(OFF)
const contact = { name: 'Flights check guest', phone: '024 000 0077' }
const codes = new Set()
const groups = new Set()
let browser = null
const post = (path, body, token) => fetch(H + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.96.0.2', ...(token ? { 'x-group-member': token } : {}) }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, text: await r.clone().text(), json: await r.json().catch(() => null) }))
const view = (code, token) => fetch(`${H}/api/groups/${code}`, { headers: token ? { 'x-group-member': token } : {} }).then(async r => ({ text: await r.clone().text(), json: await r.json() }))

/** A booking of this check's, with the places it held given back */
async function remove(code) {
  await db.query('UPDATE slot s SET booked = greatest(0, s.booked - h.quantity) FROM hold h JOIN booking b ON b.id = h.booking_id WHERE h.slot_id = s.id AND b.code = $1 AND h.status IN (\'active\', \'converted\')', [code]).catch(e => console.error(e.message))
  await db.query('DELETE FROM booking WHERE code = $1', [code])
  codes.delete(code)
}

try {
  const seeded = (await db.query('SELECT slug, guest_price_pesewas FROM product WHERE slug = ANY($1) AND status = \'published\'', [[PICKUP, DROP, STAY]])).rows
  if (seeded.length !== 3) throw new Error(`Seed the catalogue first (have ${seeded.map(r => r.slug)})`)
  const car = seeded.find(r => r.slug === DROP).guest_price_pesewas

  console.log('== the flight home: priced and refused')
  const trip = (departures, extra = {}) => ({ theme: 'lake-day-out', date: DATE, guests: 5, stops: [{ product: DROP, arrivals: departures }], ...extra })
  const f = (o = {}) => ({ flight: 'KL 590', at: '21:40', people: 2, childSeats: 0, bags: 2, ...o })
  let r = await post('/api/plan/quote', trip([f(), f({ flight: 'BA 78', at: '00:30', day: 1, people: 3, bags: 6 })]))
  check(r.status === 200 && r.json.lines.map(l => `${l.units}:${l.day}`).join() === '1:0,2:0' && r.json.totalPesewas === 3 * car, `two flights, 3 cars, both on the day (got ${r.status} ${r.json?.lines?.map(l => `${l.units}:${l.day}`)})`)
  check(!/KL ?590|BA ?78/.test(r.text), 'the quote never says the flight back')
  r = await post('/api/plan/quote', trip([f({ at: '10:00', day: 1 })]))
  check(r.status === 400 && /the day after your trip ends/.test(r.text), `a car that would leave after the trip: 400 (got ${r.status} ${r.json?.statusMessage})`)
  r = await post('/api/plan/quote', trip([f({ people: 4 }), f({ people: 2 })]))
  check(r.status === 400 && /More people fly home than are in the group/.test(r.text), `more people flying than the group: 400 (got ${r.status})`)
  r = await post('/api/v1/quotes', { theme: 'lake-day-out', date: DATE, guests: 5, stops: [DROP] })
  check(r.status === 200 && r.json.lines[0].units === 2 && !/"arrival|KL 590/.test(r.text), `the public API prices it by the car, with no flights (got ${r.status} ${r.text.slice(0, 90)})`)

  console.log('== booking it')
  const admin = person(H)
  r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const book = body => admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact, acceptTerms: true, ...body }, '10.96.0.1')
  r = await book(trip([f({ flight: '' })]))
  check(r.status === 400 && /Add the flight number for Senchi to Kotoka departures/.test(r.text), `no flight number: 400 (got ${r.status})`)
  r = await book({ ...trip([f()]), stops: [DROP] })
  check(r.status === 400 && /when it leaves/.test(r.text), `a drop-off with no flights at all: 400 (got ${r.status})`)
  const nights = { nights: 1, guests: 2, theme: 'romantic-weekend' }
  r = await book({ ...trip([], nights), stops: [{ product: PICKUP, arrivals: [{ flight: 'KL 589', at: '09:00', people: 2, childSeats: 0, bags: 2 }] }, STAY, { product: DROP, arrivals: [f({ day: 1, people: 1, bags: 1 }), f({ flight: 'BA 78', at: '00:30', day: 2, people: 1, bags: 1 })] }] })
  if (r.json?.code) codes.add(r.json.code)
  const booked = r.json
  const lines = booked?.code ? (await db.query('SELECT day, start_time, arrival FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND product_slug = $2 ORDER BY sort_order', [booked.code, DROP])).rows : []
  const carMin = t => Number(t?.slice(0, 2)) * 60 + Number(t?.slice(3, 5))
  check(r.status === 201 && lines.length === 2 && lines.every(l => l.day === 1 && l.arrival.out), `booked: two flights home, both cars on the day you leave (got ${r.status} ${r.json?.statusMessage ?? ''} ${JSON.stringify(r.json?.data ?? '')})`)
  check(lines[0]?.arrival.at === '21:40' && carMin(lines[0].start_time) <= 18 * 60 + 40 - 60 && carMin(lines[0].start_time) >= 16 * 60, `the line starts when the car leaves: ${lines[0]?.start_time} for 21:40`)
  check(lines[1]?.arrival.nextDay === true && carMin(lines[1].start_time) === carMin(lines[0].start_time) + 170, `a flight at 00:30 the next morning has its car the evening before: ${lines[1]?.start_time}`)
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
  const open = async (o = {}) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, ...o })
    await c.route(/images\.unsplash\.com/, x => x.abort())
    return c
  }
  const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: false }) }
  /** No WCAG 2.1 A or AA problem in this state, which axe-check.mjs's pages don't reach */
  const axe = async (page, what) => {
    const found = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations
    check(!found.length, `axe: ${what} (${found.map(v => `${v.id}: ${v.nodes[0]?.html.slice(0, 90)}`).join('; ')})`)
  }
  let ctx = await open()
  let page = await ctx.newPage()
  await db.query('UPDATE booking SET status = \'confirmed\', hold_expires_at = NULL WHERE code = $1', [booked.code])
  await page.goto(`${H}/booking/${booked.code}?token=${encodeURIComponent(booked.token)}`, { waitUntil: 'networkidle' })
  const words = await page.locator('body').innerText()
  check(words.includes('Your drive to the airport') && words.includes(`car leaves at ${lines[0].start_time.slice(0, 5)}`) && words.includes('Flight KL 590, leaves 21:40') && words.includes('leaves 00:30 the next morning'), 'the guest\'s page says when the car leaves and for which flight')
  // Moved (#377): the car stays as booked although the driver now wants to be there an hour earlier, and staff are told of the flights
  await db.query('UPDATE product SET dropoff_lead_minutes = 360 WHERE slug = $1', [DROP])
  r = await admin('GET', `/api/host/senchi/bookings/${booked.code}/move?date=${inDays(OFF + 7)}`)
  await db.query('UPDATE product SET dropoff_lead_minutes = 180 WHERE slug = $1', [DROP])
  check(r.status === 200 && r.json.flights?.length === 3 && r.json.flights.some(x => x.includes('KL 590')), `moving it: allowed, with its flights to check (${r.status} ${r.json?.statusMessage ?? r.json?.flights?.length})`)
  await page.getByText('Your drive to the airport').scrollIntoViewIfNeeded().catch(() => {})
  await shot(page, 'hub')
  const card = (await db.query('SELECT 1 FROM audit_log WHERE created_at > now() - interval \'10 minutes\' AND details::text ~* \'KL ?590|BA ?78\'')).rowCount
  check(card === 0, 'the audit log never has the flight')
  await ctx.close()

  console.log('== the planner: offered, and timed as the server does')
  ctx = await open()
  await ctx.addInitScript(() => localStorage.setItem('senchi:near-from', JSON.stringify({ slug: 'kotoka-airport' })))
  page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const asked = []
  page.on('request', x => { if (x.url().endsWith('/api/plan/quote')) asked.push(x.postData() ?? '') })
  await page.goto(`${H}/plan/lake-day-out`, { waitUntil: 'networkidle' })
  const offer = page.getByRole('button', { name: 'Add the drop-off' })
  await offer.waitFor({ timeout: 10_000 }).catch(() => {})
  check(await offer.count() === 1, `starting from Kotoka, the planner offers the drop-off`)
  await shot(page, 'offer')
  await offer.click()
  const home = page.locator('.pk', { hasText: 'Airport drop-off' })
  await home.waitFor({ timeout: 10_000 })
  await home.getByLabel('Flight number').fill('kl590')
  await home.getByLabel('Flight number').blur()
  await home.getByLabel('Leaves, Ghana time').fill('21:40')
  await home.getByLabel('Leaves, Ghana time').blur()
  await page.waitForTimeout(1500)
  const cardWords = await home.innerText()
  const at = /car leaves at\s+(\d\d:\d\d)/i.exec(cardWords)?.[1]
  // The day as the planner priced it, booked with the flight: the server's own car time
  const priced = JSON.parse(asked.at(-1) ?? 'null')
  check(!!priced && !/kl ?590|21:40/i.test(asked.join()), 'pricing never sends the flight or its time')
  r = await book({ ...priced, stops: priced.stops.map(s => typeof s === 'object' && s.arrivals ? { ...s, arrivals: s.arrivals.map(a => ({ ...a, flight: 'KL 590', at: '21:40' })) } : s) })
  if (r.json?.code) codes.add(r.json.code)
  const same = r.json?.code ? (await db.query('SELECT start_time FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND product_slug = $2', [r.json.code, DROP])).rows[0]?.start_time : null
  check(!!at && same === at, `the card's time for the car (${at}) is the one the booking keeps (${same}; ${r.status} ${r.json?.statusMessage ?? ''})`)
  check(/At the airport for the 21:40 flight/.test(await page.locator('.sky-wrap').innerText()), 'the day ends at the airport')
  await home.scrollIntoViewIfNeeded()
  await shot(page, 'planner')
  await axe(page, 'the planner with a flight home')
  await home.getByRole('button', { name: /the morning after/ }).click()
  await page.waitForTimeout(300)
  check(/the day after your trip ends/.test(await home.innerText()), 'a flight the next evening says its car would leave after the trip')
  check(!errors.length, `no page errors (${errors[0] ?? ''})`)
  await ctx.close()

  console.log('== flights on a shared plan: who sees them')
  const plan = { theme: 'stay-by-the-volta', name: 'Flights check', date: DATE, guests: 4, nights: 1, stops: [{ product: STAY, label: 'Flat F1' }] }
  r = await post('/api/groups', { plan, firstName: 'Ama', phone: '+447700900201' })
  if (r.status !== 201) throw new Error(`starting the plan returned ${r.status} ${r.text}`)
  const code = r.json.code
  groups.add(code)
  const ama = r.json.token
  const join = async (firstName, phone) => (await post(`/api/groups/${code}/join`, { firstName, phone })).json.token
  const kofi = await join('Kofi', '+447700900202')
  const esi = await join('Esi', '+447700900203')
  const act = (token, body) => post(`/api/groups/${code}/act`, body, token)
  const mine = (o = {}) => ({ flight: 'kl589', at: '08:10', date: DATE, people: 1, childSeats: 0, bags: 2, ...o })
  r = await act(kofi, { do: 'flight', way: 'in', flight: mine() })
  check(r.status === 200, `a member adds their own flight (got ${r.status} ${r.text.slice(0, 100)})`)
  await act(esi, { do: 'flight', way: 'in', flight: mine({ flight: 'KL 589', people: 2, childSeats: 1 }) })
  await act(esi, { do: 'flight', way: 'out', flight: mine({ flight: 'KL 590', at: '00:30', date: inDays(OFF + 2), people: 2 }) })
  for (const [who, o, why] of [['off the trip\'s dates', { date: inDays(OFF + 4) }, /one of the trip's days/], ['with no number', { flight: 'soon' }, /flight number/], ['for more than the group', { people: 5 }, /1 to 4/]]) {
    r = await act(kofi, { do: 'flight', way: 'in', flight: mine(o) })
    check(r.status === 400 && why.test(r.text), `a flight ${who}: 400 (got ${r.status} ${r.json?.statusMessage})`)
  }
  r = await act(null, { do: 'flight', way: 'in', flight: mine() })
  check(r.status === 401, `someone who hasn't joined can't (got ${r.status})`)
  const [asKofi, asEsi, asAma, asReader] = [await view(code, kofi), await view(code, esi), await view(code, ama), await view(code)]
  check(asKofi.json.flights.mine.in?.flight === 'KL 589' && asKofi.json.flights.all === null && !asKofi.text.includes('KL 590') && asKofi.json.flights.added === 2, 'a member sees their own flight and how many gave one, never another\'s')
  check(asEsi.json.flights.mine.out?.day === 2 && asEsi.json.flights.mine.in?.people === 2, 'each member sees their own, the flight home on the morning after')
  check(asAma.json.flights.all?.map(x => x.firstName).join() === 'Kofi,Esi', `an organiser sees everyone's (${asAma.json.flights.all?.map(x => x.firstName)})`)
  check(asReader.json.flights === null && !/KL 5/.test(asReader.text), 'a reader with the link sees none, not even how many')

  console.log('== the organiser\'s planner starts from them')
  // The flat was the first booking's that night: a night sold is gone everywhere a guest looks (#274, D314), so the planner would pick another
  await remove(booked.code)
  ctx = await open()
  await ctx.addInitScript(([c, t]) => localStorage.setItem(`senchi:group:${c}`, t), [code, ama])
  page = await ctx.newPage()
  // Booking is closed to guests before the launch: a sys-admin sees Book
  await ctx.request.post(`${H}/api/auth/sign-in/email`, { headers: { origin: H }, data: { email: adminEmails.split(',')[0].trim(), password: adminPassword } })
  await page.goto(`${H}/g/${code}`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /^Flights/ }).click()
  await page.getByRole('heading', { name: 'Everyone\'s, for the organisers' }).waitFor()
  await shot(page, 'group-sheet')
  await page.getByRole('button', { name: 'Add my flight in' }).click()
  await page.getByLabel('Flight number').fill('BA 81')
  await page.getByLabel('Flight number').blur()
  await page.getByLabel('Lands, Ghana time').fill('19:30')
  await page.getByLabel('Lands, Ghana time').blur()
  await shot(page, 'group-form')
  await axe(page, 'my flight on a shared plan')
  await page.getByRole('button', { name: 'Save my flight' }).click()
  await page.getByText('Saved. The organisers can see it.').waitFor({ timeout: 8000 }).catch(() => {})
  check((await view(code, ama)).json.flights.mine.in?.flight === 'BA 81', 'the sheet saves my own flight')
  await page.goto(`${H}/plan/stay-by-the-volta?g=${code}`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Add the pick-up' }).click()
  const cards = page.locator('.pk')
  await cards.first().waitFor()
  await page.waitForTimeout(500)
  const people = await cards.evaluateAll(els => els.map(el => [...el.querySelectorAll('input')].map(i => i.value).join(' ')))
  check(people.join('|') === 'KL 589 08:10|BA 81 19:30', `Kofi and Esi share KL 589, Ama comes on BA 81 (${people.join('|')})`)
  check(await cards.first().getByText('People', { exact: true }).locator('xpath=../..').innerText().then(t => /3/.test(t)).catch(() => false), 'with 3 people on the shared one')
  await shot(page, 'group-planner')
  await page.getByRole('button', { name: 'Add the drop-off' }).click()
  await page.getByRole('button', { name: /^(Book|Ask to book)$/ }).click()
  const bar = page.locator('.group-bar [role="alert"]')
  await bar.waitFor({ timeout: 5000 }).catch(() => {})
  check(await page.locator('dialog[open]').count() === 0 && /isn't in the group's plan yet/.test(await bar.innerText().catch(() => '')), 'Book waits until the cars are in the plan the group shares')
  await page.getByRole('button', { name: 'Save for the group' }).click()
  await page.waitForURL(/\/g\//, { timeout: 10_000 }).catch(async () => console.log(await page.locator('.group-bar').innerText()))
  const stored = (await db.query('SELECT plan::text AS p FROM group_plan WHERE code = $1', [code])).rows[0].p
  check(stored.includes(PICKUP) && !/KL 589|BA 81|"arrivals"/.test(stored), 'the plan the group shares still has no flight in it')
  await ctx.close()
  const group = (await view(code, kofi)).json
  const [stayStop, dropStop] = [STAY, DROP].map(x => group.stops.find(s => s.product === x))
  check(dropStop?.day === 1 && stayStop?.day === 0 && group.stops.at(-1).product === DROP, `the group's page has the drive to the airport last, on the day they leave (day ${dropStop?.day}, ${dropStop?.time})`)

  console.log('== dates that move, booking, leaving')
  const now = (await view(code, ama)).json
  r = await act(ama, { do: 'plan', version: now.planRev, plan: { ...now.plannerPlan, date: inDays(OFF + 14) } })
  const moved = (await view(code, esi)).json
  check(r.status === 200 && moved.flights.mine.in.day === null && moved.flights.mine.in.date === DATE, `the plan moves, the flight doesn't: it says it's off the trip's dates (got ${r.status})`)
  await act(ama, { do: 'plan', version: moved.planRev, plan: { ...now.plannerPlan, date: DATE } })
  await act(esi, { do: 'leave' })
  const left = (await db.query('SELECT count(*)::int AS n FROM group_member m JOIN group_plan g ON g.id = m.group_id WHERE g.code = $1 AND m.flights::text LIKE \'%590%\'', [code])).rows[0].n
  check(left === 0, 'leaving the plan removes the flights at once')
  const groupBook = await admin('POST', '/api/bookings', { group: code, theme: 'stay-by-the-volta', date: DATE, guests: 4, nights: 1, stops: [STAY, { product: PICKUP, arrivals: [{ flight: 'KL 589', at: '08:10', day: 0, people: 1, childSeats: 0, bags: 2 }, { flight: 'BA 81', at: '19:35', day: 0, people: 1, childSeats: 0, bags: 1 }] }, { product: DROP, arrivals: [f({ day: 1, people: 1 })] }], idempotencyKey: randomUUID(), contact, acceptTerms: true }, '10.96.0.3', { 'x-group-member': ama })
  if (groupBook.json?.code) codes.add(groupBook.json.code)
  check(groupBook.status === 201 && groupBook.json.lines.some(l => l.arrival?.flight === 'KL 589'), `the organiser books the plan with its flights (got ${groupBook.status} ${groupBook.json?.statusMessage ?? ''})`)
  r = await act(kofi, { do: 'flight', way: 'in', flight: mine({ at: '09:00' }) })
  check(r.status === 409 && /The trip is booked/.test(r.text), `then a member's change is refused, and says to tell an organiser (got ${r.status})`)
  check((await view(code, kofi)).json.flights.open === false, 'and their Flights button goes')
  // Booked, the page lists the booking's own stops (#753); each flight stays its member's and the organisers' (D298)
  await db.query('UPDATE booking SET status = \'confirmed\' WHERE code = $1', [groupBook.json?.code])
  const read = await view(code)
  const meets = read.json.stops.filter(s => s.product === PICKUP)
  check(read.json.booked && meets.length === 1 && !/08:10|19:35|KL 589|BA 81/.test(read.text), `booked with two flights in: a reader sees one pick-up and no landing time (${meets.map(s => s.time)}, ${read.text.match(/08:10|19:35|KL 589|BA 81/g) ?? 'none'})`)
  await db.query('UPDATE booking SET status = \'cancelled\', cancel_reason = \'guest\' WHERE code = $1', [groupBook.json?.code])
  const after = (await view(code, kofi)).json
  r = await act(kofi, { do: 'flight', way: 'in', flight: mine({ at: '09:00' }) })
  check(after.flights.open === true && r.status === 200, `cancelled: they can give their flight again (open ${after.flights.open}, ${r.status})`)
}
catch (e) {
  console.error(e)
  failures.push(String(e?.message ?? e))
}
finally {
  await browser?.close()
  for (const code of codes) await remove(code)
  for (const code of groups) await db.query('DELETE FROM group_plan WHERE code = $1', [code])
  await db.end()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll flight checks passed')
process.exit(failures.length ? 1 : 0)
