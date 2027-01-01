/**
 * Weather changes on a booking paid in shares (#642, D288), against a running
 * server, its database and a stand-in Paystack:
 *
 * - by default nothing is offered: the group is told to ask a person;
 * - the organiser pays what is more: only their share grows, and the shares
 *   add up to the new total;
 * - each pays their part: the server sets every part; a paid part waits, held,
 *   and counts as nothing on the booking; the change applies with the last
 *   one, whoever pays it; the organiser can pay everything left, and what they
 *   paid too much (someone else paid meanwhile) goes back once;
 * - a part missing at the deadline: nothing changes, every part goes back in
 *   full by itself, and one that lands afterwards too;
 * - a cheaper change shrinks every share and gives each payer back their own
 *   money, sent once by staff with two-step sign-in; while it waits to be sent
 *   nobody is asked for less because of it;
 * - where the organiser's place is free, a choice the trip has no room for isn't
 *   offered, and the card says to ask a person (#1334);
 * - an in-stay order beside the shares is no part of them (#776);
 * - members see whose parts are in, not the others' amounts; a stranger and a
 *   member with no part can't pay one; everyone with a part is told once, by
 *   the outbox, with no contact in the audit log;
 * - a group in two flats gets one more night at both or at neither: priced,
 *   asked of each supplier for its own flat, held, paid and booked together,
 *   each flat for its own few (#914, D413);
 * - whoever is asked for a swap reads how many it is for (#900, D412);
 * - on a company's booking the next day, one more night and a swap are at its
 *   rate card's prices, the card of the trip's first day, and at the
 *   catalogue's off the card or beside an offer code (#1013, D414).
 *
 * Usage: NODE_ENV=test node scripts/weather-shares-check.mjs http://localhost:3000
 * Needs the environment of split-check.mjs, plus NUXT_WEATHER_API_BASE (a port on
 * localhost) and NUXT_WEATHER_USER_AGENT on the server. Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, fakePaystack, handled, inDays, notify, paidOrder, person, sleep, waitFor } from './lib/money-test.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_WEATHER_API_BASE: wxBase } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword || !wxBase?.startsWith('http://localhost')) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD and NUXT_WEATHER_API_BASE (localhost) must be set')
  process.exit(2)
}

const { check, failures } = checker()
const fake = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const RUN = randomUUID().slice(0, 6)
const WX = `test-wxs-cruise-${RUN}`
const SWAP = `test-wxs-class-${RUN}`
const PRICE = 26_300
const CLASS = 10_000
const TOTAL = 3 * PRICE
const DAY = inDays(5)
const PHONES = ['+447700900411', '+447700900412', '+447700900413']
const adminEmail = adminEmails.split(',')[0].trim()
const codes = new Set()
const groups = new Set()
const productIds = []
const eventKeys = []
const userIds = []
let ip = 0
let twoStepWas = null
let companyId = null
let rulesWere

// The stand-in forecast: dry every day, so the next day is always better
const met = createServer((req, res) => {
  const hours = Array.from({ length: 14 * 24 }, (_, n) => ({ time: `${inDays(Math.floor(n / 24))}T${String(n % 24).padStart(2, '0')}:00:00Z`, data: { instant: { details: { wind_speed: 2, air_temperature: 29 } }, next_1_hours: { details: { precipitation_amount: 0 } } } }))
  res.writeHead(200, { 'content-type': 'application/json', 'expires': new Date(Date.now() + 1000).toUTCString() })
  res.end(JSON.stringify({ properties: { timeseries: hours } }))
})
await new Promise(ok => met.listen(Number(new URL(wxBase).port), ok))

const jar = new Map()
async function call(method, path, body, token, signedIn = true) {
  const headers = { origin: H, 'x-forwarded-for': `10.31.${Math.floor(++ip / 200)}.${ip % 200}` }
  if (jar.size && signedIn) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (token) headers['x-group-member'] = token
  const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [p] = c.split(';')
    const i = p.indexOf('=')
    if (p.slice(i + 1)) jar.set(p.slice(0, i), p.slice(i + 1))
  }
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* not JSON */ }
  return { status: res.status, json, text }
}
const one = (text, args) => db.query(text, args).then(r => r.rows[0])
/** Paystack says `reference` was paid, and sends the notice; waits for the job */
async function paid(reference, amount) {
  const id = fake.state.nextId++
  fake.state.charges.set(reference, { amount, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference, amount, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`)
}
/** A group of three, booked, split equally and paid: GH₵263 each, the cruise's storm marked as the forecast job would */
async function trip() {
  const names = ['Ama', 'Kofi', 'Esi']
  const plan = { theme: 'anniversary-or-birthday', name: 'Weather shares check', date: DAY, guests: 3, stops: [{ product: WX, label: 'Weather shares cruise' }] }
  const made = await call('POST', '/api/groups', { plan, firstName: names[0], phone: PHONES[0] })
  if (made.status !== 201) throw new Error(`sharing returned ${made.status}: ${made.text.slice(0, 200)}`)
  const group = made.json.code
  groups.add(group)
  const tokens = [made.json.token]
  for (const i of [1, 2]) tokens.push((await call('POST', `/api/groups/${group}/join`, { firstName: names[i], phone: PHONES[i] })).json.token)
  for (const t of tokens) await call('POST', `/api/groups/${group}/act`, { do: 'coming' }, t)
  const b = (await call('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: DAY, guests: 1, stops: ['not-what-is-booked'], group, idempotencyKey: randomUUID(), contact: { name: 'Weather shares organiser', phone: PHONES[0] }, acceptTerms: true }, tokens[0])).json
  if (!b?.code) throw new Error(`not booked: ${JSON.stringify(b).slice(0, 200)}`)
  codes.add(b.code)
  const v = (await call('GET', `/api/groups/${group}`, undefined, tokens[0])).json
  const req = { method: 'equal', members: v.roster.map(r => r.memberId).filter(id => id && id !== v.booking.bookedBy) }
  const preview = (await call('POST', `/api/groups/${group}/split`, { do: 'preview', ...req }, tokens[0])).json
  await call('POST', `/api/groups/${group}/split`, { do: 'start', ...req, expect: preview.shares.map(s => s.sharePesewas) }, tokens[0])
  for (const t of tokens) {
    const p = await call('POST', `/api/groups/${group}/pay`, {}, t)
    await paid(p.json.reference, p.json.amountPesewas)
  }
  await db.query(`UPDATE booking_line l SET weather = jsonb_build_object('checkedAt', now(), 'rainMm', 4.2, 'windKmh', 36, 'tempC', 29, 'over', true, 'better', null, 'options', '[]'::jsonb, 'askable', true) FROM booking b WHERE b.id = l.booking_id AND b.code = $1`, [b.code])
  return { ...b, group, tokens }
}
const booking = code => one('SELECT status, total_pesewas AS total FROM booking WHERE code = $1', [code])
const shares = code => db.query('SELECT p.share_pesewas AS s FROM booking_payer p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 ORDER BY p.number', [code]).then(r => r.rows.map(x => x.s))
const change = code => one(`SELECT c.* FROM weather_change c JOIN booking b ON b.id = c.booking_id WHERE b.code = $1 ORDER BY c.asked_at DESC LIMIT 1`, [code])
const refunds = code => db.query(`SELECT r.amount_pesewas AS amount, r.reason, r.weather_change_id AS change, p.reference, y.number FROM payment_refund r JOIN payment p ON p.id = r.payment_id JOIN booking_payer y ON y.id = p.payer_id JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 ORDER BY y.number, r.created_at`, [code]).then(r => r.rows)
const offers = b => call('GET', `/api/bookings/${b.code}/weather-change?token=${encodeURIComponent(b.token)}&product=${WX}&day=0`).then(r => r.json)
const groupView = (b, i) => call('GET', `/api/groups/${b.group}`, undefined, b.tokens[i]).then(r => r.json)
/** The organiser asks for the class, and the host says yes */
async function swapped(b) {
  const r = await call('POST', `/api/bookings/${b.code}/weather-change`, { token: b.token, product: WX, day: 0, kind: 'swap', swap: SWAP })
  if (r.status !== 200) throw new Error(`not asked: ${r.status} ${r.text.slice(0, 200)}`)
  const c = await change(b.code)
  const yes = await call('POST', `/api/host/senchi/bookings/${b.code}/weather-changes/${c.id}/answer`, { answer: 'yes', supplier: c.suppliers[0].organizationId })
  if (yes.status !== 200) throw new Error(`no yes: ${yes.status} ${yes.text.slice(0, 200)}`)
  return change(b.code)
}
const payPart = (b, i, c) => call('POST', `/api/groups/${b.group}/pay`, { change: c.id }, b.tokens[i])
const payAsOrganiser = (b, c, rest) => call('POST', `/api/bookings/${b.code}/weather-change/pay`, { token: b.token, change: c.id, ...(rest ? { rest: true } : {}) })
async function minuteJob() {
  const boss = new PgBoss({ connectionString: url })
  boss.on('error', () => {})
  await boss.start()
  const id = await boss.send('bookings.partner-timeouts', {})
  // Until the job has run, not for a fixed time (#823): a slow runner takes longer, and 90 s is where that becomes a failure
  const state = await waitFor(async () => (await db.query('SELECT state FROM pgboss.job WHERE id = $1', [id])).rows[0]?.state, st => ['completed', 'failed', 'cancelled'].includes(st), { ceilingMs: 90_000 })
  if (state !== 'completed') throw new Error(`the timeouts job ended as ${state}`)
  await boss.stop({ graceful: false })
}
async function rules(patch) {
  const now = (await call('GET', '/api/admin/rules/weather')).json
  if (Object.entries(patch).every(([k, v]) => now.settings[k] === v)) return
  const r = await call('PUT', '/api/admin/rules/weather', { settings: { ...now.settings, ...patch }, reason: 'Weather shares check', basedOn: now.updatedAt })
  if (r.status !== 200) throw new Error(`rules not saved: ${r.status} ${r.text.slice(0, 200)}`)
}
const sum = list => list.reduce((n, x) => n + x, 0)

try {
  let r = await call('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`)).id
  const deal = await one(`SELECT p.id, p.partner_organization_id AS partner FROM partnership p JOIN organization o ON o.id = p.partner_organization_id WHERE p.host_organization_id = $1 AND o.slug = 'dodi-world'`, [host])
  const cruise = (await one(`
    INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, outdoors, weather_rain_mm, weather_wind_kmh)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Weather shares cruise', 'per_person', 20000, $5, 'instant', 'published', true, true, current_date, 120, true, 2, 30) RETURNING id`, [host, deal.partner, deal.id, WX, PRICE])).id
  const klass = (await one(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, outdoors)
    VALUES (gen_random_uuid(), $1, $1, $2, 'meal', 'Weather shares class', 'per_person', $3, 'instant', 'published', true, true, current_date, 90, false) RETURNING id`, [host, SWAP, CLASS])).id
  productIds.push(cruise, klass)
  for (const id of productIds) await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{14:00}', 40, current_date)`, [host, id])
  twoStepWas = (await one(`SELECT two_factor_enabled AS on FROM "user" WHERE email = $1`, [adminEmail])).on
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  rulesWere = (await one(`SELECT value FROM platform_setting WHERE key = 'rules.weather'`))?.value ?? null
  await rules({ shares: 'off', swapRefund: 'terms' })

  console.log('== not offered by default')
  const a = await trip()
  check((await booking(a.code)).status === 'paid' && (await shares(a.code)).join() === [PRICE, PRICE, PRICE].join(), `three people paid GH₵263 each (${await shares(a.code)})`)
  let o = await offers(a)
  check(/pays in shares, so ask us/.test(o?.why ?? '') && !o.swaps.length, `told to ask a person (${o?.why})`)
  r = await call('POST', `/api/bookings/${a.code}/weather-change`, { token: a.token, product: WX, day: 0, kind: 'swap', swap: SWAP })
  check(r.status === 409, `and asking is refused (${r.status})`)

  console.log('== the organiser pays what is more')
  await rules({ shares: 'organiser' })
  o = await offers(a)
  check(o?.shares === 'organiser' && o.swaps[0]?.differencePesewas === 3 * CLASS && o.swaps[0].yourPartPesewas === null, `the class is offered at GH₵300 more (${JSON.stringify(o?.swaps?.[0])})`)
  await call('POST', `/api/groups/${a.group}/act`, { do: 'comment', target: `stop:${WX}`, body: 'I can\'t wait' }, a.tokens[1])
  const sawA = (await groupView(a, 1)).version
  let c = await swapped(a)
  check(c.status === 'held' && c.pay_pesewas === 3 * CLASS && c.parts === null, `held for the organiser to pay GH₵300 (${c.status} ${c.pay_pesewas})`)
  r = await payPart(a, 1, c)
  check(r.status === 404, `nobody else has a part of it (${r.status})`)
  r = await payAsOrganiser(a, c)
  check(r.status === 200 && r.json.amountPesewas === 3 * CLASS, `the organiser is asked for GH₵300 (${r.json?.amountPesewas})`)
  await paid(r.json.reference, r.json.amountPesewas)
  let b = await booking(a.code)
  let s = await shares(a.code)
  check((await change(a.code)).status === 'applied' && b.total === TOTAL + 3 * CLASS && b.status === 'paid' && s.join() === [PRICE + 3 * CLASS, PRICE, PRICE].join(), `applied: only the organiser's share grew, and the shares add up to GH₵1,089 (${s}, ${b.total}, ${b.status})`)
  check((await refunds(a.code)).length === 0, 'nothing refunded')

  console.log('== the group\'s plan lists where the stop went (#753)')
  const listed = v => v.stops.map(x => `${x.product === SWAP ? 'class' : x.product === WX ? 'cruise' : x.product} ${x.time}`).join()
  let v = await groupView(a, 1)
  r = await call('GET', `/api/groups/${a.group}?since=${sawA}`)
  check(!r.json.same && listed(r.json) === 'class 14:00', `an open page of someone who hasn't joined looks again after the swap (${r.json.same ? 'same' : listed(r.json)})`)
  check(listed(v) === 'class 14:00' && v.stops[0].amountPesewas === 3 * CLASS && v.total === null, `swapped: the class at its price, not the cruise, and no old total (${listed(v)}, ${v.stops[0]?.amountPesewas}, ${JSON.stringify(v.total)})`)
  check(v.comments.some(x => x.body === 'I can\'t wait' && x.stop === SWAP), `a comment on the cruise is now with the class (${JSON.stringify(v.comments.map(x => x.stop))})`)
  r = await call('POST', `/api/groups/${a.group}/act`, { do: 'comment', target: `stop:${SWAP}`, body: 'Indoors it is' }, a.tokens[1])
  check(r.status === 200, `and the class can be commented on (${r.status} ${r.json?.statusMessage ?? ''})`)
  for (const [what, body] of [['asking the group', { do: 'ask', stop: WX, kind: 'keep' }], ['saving a plan', { do: 'plan', version: v.planRev, plan: v.plan }]]) {
    r = await call('POST', `/api/groups/${a.group}/act`, body, a.tokens[0])
    check(r.status === 409 && /booked/.test(r.json?.statusMessage ?? ''), `booked: ${what} is refused (${r.status} ${r.json?.statusMessage ?? ''})`)
  }
  // A same-day move (D181): asked for as the guest's page does, answered by the host's staff
  const m = await trip()
  v = await groupView(m, 1)
  const before = v.version
  check(listed(v) === 'cruise 14:00' && v.total?.totalPesewas === TOTAL, `booked and nothing moved: the plan as they made it (${listed(v)}, ${v.total?.totalPesewas})`)
  await db.query(`INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity) VALUES (gen_random_uuid(), $1, $2, $3, '16:00', 40) ON CONFLICT DO NOTHING`, [host, cruise, DAY])
  await db.query(`UPDATE booking_line l SET move_to = '16:00', move_asked_at = now(), move_notified_at = now() FROM booking b WHERE b.id = l.booking_id AND b.code = $1`, [m.code])
  r = await call('POST', `/api/host/senchi/bookings/${m.code}/lines/${WX}/move`, { answer: 'yes', day: 0 })
  check(r.status === 200, `the partner's yes, recorded (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await call('GET', `/api/groups/${m.group}?since=${before}`)
  check(!r.json.same && listed(r.json) === 'cruise 16:00', `moved: an open page looks again and lists 16:00 (${r.json.same ? 'same' : listed(r.json)})`)

  // Staff change the date: the pass says the day the stops do
  const nextDay = new Date(Date.parse(DAY) + 86_400_000).toISOString().slice(0, 10)
  const sawM = r.json.version
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from, valid_to) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{16:00}', 40, $3, $3)`, [host, cruise, nextDay])
  r = await call('POST', `/api/host/senchi/bookings/${m.code}/move`, { date: nextDay, reason: 'Weather shares check', keepPrice: true, partnersAgreed: true })
  check(r.status === 200, `staff change the date (${r.status} ${r.json?.statusMessage ?? r.text.slice(0, 120)})`)
  r = await call('GET', `/api/groups/${m.group}?since=${sawM}`)
  check(!r.json.same && r.json.date === nextDay && r.json.stops[0].date === nextDay && r.json.total === null, `an open page looks again: ${nextDay} on the pass and the stop (${r.json.same ? 'same' : `${r.json.date} ${r.json.stops[0].date}`})`)

  console.log('== each pays their part')
  await rules({ shares: 'everyone' })
  const d = await trip()
  o = await offers(d)
  check(o?.shares === 'everyone' && o.swaps[0]?.yourPartPesewas === CLASS, `the organiser sees their own part, GH₵100 (${o?.swaps?.[0]?.yourPartPesewas})`)
  c = await swapped(d)
  check(c.status === 'held' && c.parts?.map(p => p.payPesewas).join() === [CLASS, CLASS, CLASS].join() && c.parts.every(p => !p.paymentId), `held: three parts of GH₵100 (${JSON.stringify(c.parts?.map(p => p.payPesewas))})`)
  v = await groupView(d, 1)
  check(v.booking.changes.length === 1 && v.booking.changes[0].minePesewas === CLASS && v.booking.changes[0].parts.filter(p => p.payPesewas != null).length === 1, `a member sees their own part and nobody else's amount (${JSON.stringify(v.booking.changes)})`)
  check((await groupView(d, 0)).booking.changes[0].parts.every(p => p.payPesewas === CLASS), 'the organiser sees them all')
  // Every payer's receipt links to the booking page, so it says how many parts are in and never whose or how much (D217, #624)
  const page = (await call('GET', `/api/bookings/${d.code}?token=${encodeURIComponent(d.token)}`)).json.weatherChanges[0]
  check(page.group.paid === 0 && page.group.of === 3 && page.group.restPesewas === 3 * CLASS && !/Kofi|Esi/.test(JSON.stringify(page)), `the booking page counts the parts and names nobody (${JSON.stringify(page.group)})`)
  r = await call('POST', `/api/groups/${d.group}/pay`, { change: c.id }, undefined, false)
  check(r.status === 401, `a stranger can't pay one (${r.status})`)
  r = await payPart(a, 1, c)
  check(r.status === 404, `nor a member of another group (${r.status})`)
  r = await payPart(d, 1, c)
  check(r.status === 200 && r.json.amountPesewas === CLASS && /-P2-/.test(r.json.reference), `Kofi is asked for his GH₵100 (${r.json?.amountPesewas} ${r.json?.reference})`)
  await paid(r.json.reference, CLASS)
  c = await change(d.code)
  b = await booking(d.code)
  const held = await one('SELECT refund_held_at IS NOT NULL AS held FROM payment WHERE reference = $1', [r.json.reference])
  check(c.status === 'held' && c.parts.filter(p => p.paymentId).length === 1 && held.held && b.total === TOTAL && b.status === 'paid', `his part waits: nothing has changed (${c.status}, ${b.total})`)
  r = await payPart(d, 1, c)
  check(r.status === 409 && /Your part of this change is paid/.test(r.text), `he isn't asked twice (${r.status})`)
  const staff = (await call('GET', `/api/host/senchi/bookings/${d.code}`)).json
  check(staff.staffWeatherChanges?.[0]?.parts?.paid === 1 && staff.staffWeatherChanges[0].parts.of === 3 && !staff.staffWeatherChanges[0].paymentsToRefund.length, `staff see 1 of 3 in, and nothing to refund (${JSON.stringify(staff.staffWeatherChanges?.[0]?.parts)})`)
  r = await call('POST', `/api/host/senchi/bookings/${d.code}/weather-changes/${c.id}/refund`, { confirm: true, paymentId: c.parts.find(p => p.paymentId).paymentId })
  check(r.status === 409, `and can't refund his part while it waits (${r.status})`)
  // Ama pays her own part twice (two checkouts, the first too old to reuse): the second never pays for someone else
  const first = await payAsOrganiser(d, c)
  await db.query(`UPDATE payment SET created_at = now() - interval '40 minutes' WHERE reference = $1`, [first.json.reference])
  const again = await payAsOrganiser(d, c)
  await paid(first.json.reference, CLASS)
  await paid(again.json.reference, CLASS)
  // The refund of the second payment, not a moment later (#823)
  let back = await waitFor(() => refunds(d.code), r => r.length >= 1)
  c = await change(d.code)
  check(first.json.reference !== again.json.reference && c.status === 'held' && c.parts.filter(p => p.paymentId).length === 2 && back.length === 1 && back[0].amount === CLASS && back[0].reference === again.json.reference, `the organiser's own part paid twice: one kept, one back, Esi's still open (${c.status}, ${JSON.stringify(back)})`)

  const g = await trip()
  c = await swapped(g)
  r = await payPart(g, 1, c)
  await paid(r.json.reference, CLASS)
  // Ama pays everything left; Esi pays hers before Ama's payment lands
  const all = await payAsOrganiser(g, c, true)
  check(all.status === 200 && all.json.amountPesewas === 2 * CLASS, `the organiser can pay everything left, GH₵200 (${all.json?.amountPesewas})`)
  r = await payPart(g, 2, c)
  await paid(r.json.reference, CLASS)
  await paid(all.json.reference, 2 * CLASS)
  // Applied, and the organiser's GH₵100 for Esi on its way back (#823)
  back = await waitFor(() => refunds(g.code), r => r.length >= 1)
  c = await waitFor(() => change(g.code), x => x.status === 'applied')
  b = await booking(g.code)
  s = await shares(g.code)
  check(c.status === 'applied' && b.total === TOTAL + 3 * CLASS && b.status === 'paid' && s.join() === Array(3).fill(PRICE + CLASS).join(), `every part in: applied, GH₵363 each (${s}, ${b.total}, ${b.status})`)
  check(back.length === 1 && back[0].amount === CLASS && back[0].number === 1 && back[0].reason === 'overpaid', `the GH₵100 the organiser paid for Esi goes back, once (${JSON.stringify(back)})`)
  v = await groupView(g, 0)
  check(v.booking.payers.every(p => p.leftPesewas === 0) && v.booking.changes.length === 1 && v.booking.changes[0].applied && v.booking.paidPesewas === TOTAL + 3 * CLASS, `the plan says everyone has paid, and that the day changed (${v.booking.paidPesewas})`)

  console.log('== a part missing at the deadline')
  const e = await trip()
  c = await swapped(e)
  r = await payPart(e, 1, c)
  await paid(r.json.reference, CLASS)
  // The server's own minute job may have told him in the seconds before he paid: what counts is that he isn't told after
  const kofiTold = !!(await change(e.code)).told['part:2']
  const late = await payPart(e, 2, c)
  await minuteJob()
  c = await change(e.code)
  check(!!c.told['part:3'] && !!c.told['part:2'] === kofiTold && !c.told['part:1'] && !!c.told.held, `Esi was told her part; Kofi had paid already, and the organiser has the change's own message (${Object.keys(c.told)})`)
  await db.query(`UPDATE weather_change SET hold_until = now() - interval '1 minute' WHERE id = $1`, [c.id])
  await minuteJob()
  await minuteJob()
  c = await change(e.code)
  back = await refunds(e.code)
  b = await booking(e.code)
  check(c.status === 'ended' && c.ended_reason === 'unpaid' && b.total === TOTAL && b.status === 'paid' && (await shares(e.code)).join() === [PRICE, PRICE, PRICE].join(), `ended: the plan and the shares as they were (${c.status} ${c.ended_reason}, ${b.total})`)
  check(back.length === 1 && back[0].amount === CLASS && back[0].number === 2, `Kofi's part went back in full, by itself, once (${JSON.stringify(back)})`)
  // Kofi's again, as if new, with Paystack's answer lost (#752): two more minutes send it once, pending and raised
  await db.query(`DELETE FROM payment_refund WHERE payment_id = (SELECT id FROM payment WHERE reference = $1)`, [r.json.reference])
  await db.query('UPDATE payment SET refund_held_at = now() WHERE reference = $1', [r.json.reference])
  const askedLost = fake.state.refunds.length
  fake.state.refundLost = true
  await minuteJob()
  fake.state.refundLost = false
  await minuteJob()
  const lost = await one('SELECT f.id, f.status, p.refund_held_at IS NOT NULL AS held FROM payment_refund f JOIN payment p ON p.id = f.payment_id WHERE p.reference = $1', [r.json.reference])
  const raised = (await db.query(`SELECT dedupe_key AS key, detail FROM money_attention WHERE booking_code = $1`, [e.code])).rows
  check(lost?.status === 'pending' && !lost.held && fake.state.refunds.length - askedLost === 1, `no clear answer to a part's refund: pending, not held for another try, asked once (${JSON.stringify(lost)}, ${fake.state.refunds.length - askedLost} asked)`)
  check(raised.filter(x => x.key === `refund_unsent:${lost?.id}`).length === 1 && !raised.some(x => /refused/.test(x.detail)), `raised for a person, not as refused (${raised.map(x => x.key.split(':')[0])})`)
  await paid(late.json.reference, CLASS)
  // Esi's payment landing after the end goes back too: wait for that refund (#823)
  back = await waitFor(() => refunds(e.code), r => r.length >= 2)
  check(back.length === 2 && back[1].amount === CLASS && back[1].number === 3 && (await change(e.code)).status === 'ended', `Esi's, landing after, too (${back.map(x => x.amount)})`)

  console.log('== a cheaper change')
  await rules({ shares: 'everyone', swapRefund: 'full' })
  const f = await trip()
  o = await offers(f)
  const less = TOTAL - 3 * CLASS
  check(o?.swaps[0]?.differencePesewas === -less && o.swaps[0].yourPartPesewas === null, `GH₵489 less (${o?.swaps?.[0]?.differencePesewas})`)
  c = await swapped(f)
  b = await booking(f.code)
  s = await shares(f.code)
  check(c.status === 'applied' && b.total === 3 * CLASS && b.status === 'paid' && s.join() === [CLASS, CLASS, CLASS].join() && c.back_pesewas === less && sum(c.backs.map(x => x.amountPesewas)) === less, `applied at once: GH₵100 each, GH₵489 to give back (${s}, ${c.back_pesewas})`)
  v = await groupView(f, 0)
  check(v.booking.payers.every(p => p.paidPesewas === CLASS && p.leftPesewas === 0), `money still to be sent back doesn't count toward a share (${v.booking.payers.map(p => p.paidPesewas)})`)
  r = await call('POST', `/api/host/senchi/bookings/${f.code}/weather-changes/${c.id}/refund`, { confirm: true })
  back = await refunds(f.code)
  check(r.status === 200 && back.length === 3 && back.map(x => x.amount).join() === [PRICE - CLASS, PRICE - CLASS, PRICE - CLASS].join() && back.map(x => x.number).join() === '1,2,3' && back.every(x => x.change === c.id), `sent: GH₵163 to each, on their own payment (${JSON.stringify(back.map(x => [x.number, x.amount]))})`)
  r = await call('POST', `/api/host/senchi/bookings/${f.code}/weather-changes/${c.id}/refund`, { confirm: true })
  check(r.status === 409, `once (${r.status})`)
  v = await groupView(f, 0)
  check(v.booking.payers.every(p => p.leftPesewas === 0) && v.booking.paidPesewas === 3 * CLASS, `and the plan still says GH₵300 of GH₵300 paid (${v.booking.paidPesewas})`)
  console.log('== with the organiser\'s place free, no choice that leaves the trip under what is owed (#1334)')
  const free = await trip()
  o = await offers(free)
  check(o?.swaps[0]?.differencePesewas === -less && !o.nextDayWaits, `no place given: the class is offered, as above (${o?.swaps?.[0]?.differencePesewas})`)
  // GH₵100 off for the place: GH₵689, of which the cruise's partner keeps GH₵600 when it is swapped this late, and the class is the host's GH₵300
  await db.query(`UPDATE booking SET rules = coalesce(rules, '{}'::jsonb) || '{"organiser_reward":{"people":2,"percent":100,"feeBp":195}}'::jsonb, organiser_reward_pesewas = 10000, discount_pesewas = 10000, promo_code = 'organiser-place', total_pesewas = total_pesewas - 10000 WHERE code = $1`, [free.code])
  o = await offers(free)
  check(o?.swaps.length === 0 && o.nextDay === null && o.nextDayWaits && /Ask us, and we'll arrange it/.test(o.nextDayWhy), `the place given: the class isn't offered, and the card says to ask us (${JSON.stringify(o)})`)
  check(!/margin|owed|free place|\d{3}/i.test(o?.nextDayWhy ?? '1000'), 'with nothing in it about what is ours')
  r = await call('POST', `/api/bookings/${free.code}/weather-change`, { token: free.token, product: WX, day: 0, kind: 'swap', swap: SWAP })
  check(r.status === 409 && !await change(free.code), `and asking for it anyway is refused (${r.status})`)
  await rules({ swapRefund: 'terms' })
  o = await offers(free)
  check(o?.swaps[0]?.differencePesewas === 3 * CLASS && !o.nextDayWaits, `nothing given back for the cruise, so there is room: offered at GH₵300 more (${o?.swaps?.[0]?.differencePesewas})`)
  await rules({ swapRefund: 'full' })
  console.log('== in-stay orders beside the shares: paid, kept and refunded by themselves (#776, D310)')
  /** The organiser has paid for an order of GH₵50 from the flat on top of their share: orders are always payer 1's */
  const withOrder = async () => {
    const t = await trip()
    await paidOrder(db, t.code, 5000, fake.state.nextId++)
    return t
  }
  // Cheaper: the same trip as above, GH₵163 back to each, and the order's GH₵50 to nobody
  const k = await withOrder()
  c = await swapped(k)
  b = await booking(k.code)
  s = await shares(k.code)
  check(c.status === 'applied' && b.total === 3 * CLASS + 5000 && b.status === 'paid' && s.join() === [CLASS, CLASS, CLASS].join(), `cheaper: GH₵100 each, and the GH₵50 order beside them (${s}, ${b.total}, ${b.status})`)
  r = await call('POST', `/api/host/senchi/bookings/${k.code}/weather-changes/${c.id}/refund`, { confirm: true })
  back = await refunds(k.code)
  check(r.status === 200 && c.back_pesewas === less && back.map(x => `${x.number}:${x.amount}`).join() === [1, 2, 3].map(n => `${n}:${PRICE - CLASS}`).join() && !back.some(x => /-99$/.test(x.reference)), `GH₵163 back to each, on their share's payment, never the order's (${c.back_pesewas}, ${JSON.stringify(back.map(x => [x.number, x.amount]))})`)
  // Dearer, the organiser paying: only their share grows, by what the change costs
  await rules({ shares: 'organiser', swapRefund: 'terms' })
  const w = await withOrder()
  c = await swapped(w)
  r = await payAsOrganiser(w, c)
  await paid(r.json.reference, r.json.amountPesewas)
  b = await booking(w.code)
  s = await shares(w.code)
  check((await change(w.code)).status === 'applied' && b.total === TOTAL + 3 * CLASS + 5000 && b.status === 'paid' && s.join() === [PRICE + 3 * CLASS, PRICE, PRICE].join() && !(await refunds(w.code)).length, `dearer: the organiser's share grows by GH₵300, not GH₵350 (${s}, ${b.total}, ${b.status})`)

  console.log('== a split paid by deposit: one has paid in full, the others part')
  await rules({ shares: 'everyone', swapRefund: 'percent', swapRefundPercent: 50 })
  const h = await trip()
  await db.query(`UPDATE payment SET amount_pesewas = 10000 WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND payer_id IN (SELECT y.id FROM booking_payer y WHERE y.number > 1)`, [h.code])
  await db.query(`UPDATE booking SET status = 'confirmed', balance_due_date = current_date + 2, policy = jsonb_set(coalesce(policy, '{}'::jsonb), '{splitPays}', '"deposit"') WHERE code = $1`, [h.code])
  c = await swapped(h)
  b = await booking(h.code)
  s = await shares(h.code)
  // Half of GH₵789 back, rounded down, less the class: GH₵694.50, so GH₵231.50 each
  check(c.status === 'applied' && b.total === 69_450 && b.status === 'confirmed' && s.join() === '23150,23150,23150' && c.back_pesewas === PRICE - 23_150, `smaller shares; only Ama, who had paid in full, is owed (${s}, ${c.back_pesewas}, ${b.status})`)
  const seen = (await call('GET', `/api/bookings/${h.code}?token=${encodeURIComponent(h.token)}`)).json
  check(seen.netPesewas === 43_150 && seen.totalPesewas - seen.netPesewas === 2 * 13_150, `the page still says what the others owe, though Ama's money hasn't gone back yet (${seen.totalPesewas - seen.netPesewas})`)
  // Cancelled 5 days before, when the terms keep everything: what Ama is owed is hers all the same
  const plan = (await call('GET', `/api/host/senchi/bookings/${h.code}/cancel?why=guest`)).json
  r = await call('POST', `/api/host/senchi/bookings/${h.code}/cancel`, { why: 'guest', expectRefundPesewas: plan.refundPesewas })
  back = await refunds(h.code)
  check(r.status === 200 && plan.refundPesewas === 3150 && back.length === 1 && back[0].number === 1 && back[0].amount === 3150, `cancelled before it was sent: Ama's GH₵31.50 goes back to her, and nobody else's share of it (${plan.refundPesewas}, ${JSON.stringify(back)})`)
  const told = await one(`SELECT count(*)::int AS n FROM audit_log WHERE target_id = ANY($1) AND (details LIKE '%7700900%' OR details LIKE '%Kofi%')`, [[...codes]])
  check(told.n === 0, 'no name or number in the history')

  console.log('== a group in two flats: one more night at both, or at neither (#914, D413)')
  const lodge = await one(`SELECT p.id, p.partner_organization_id AS partner, o.name FROM partnership p JOIN organization o ON o.id = p.partner_organization_id WHERE p.host_organization_id = $1 AND o.slug = 'launch-lodge'`, [host]) // not a test lodge: those go on their stockUntil (#625)
  const make = async (slug, kind, name, basis, price, max, by, places, outdoors = false) => {
    const { id } = await one(`
      INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, lat, lng, outdoors, weather_rain_mm, weather_wind_kmh)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'instant', 'published', true, true, current_date, 60, 6.9113, 0.9127, $11, 2, 30) RETURNING id`,
    [host, by?.partner ?? host, by?.id ?? null, `test-wxs-${slug}-${RUN}`, kind, name, basis, by ? Math.round(price * 0.7) : null, price, max, outdoors])
    productIds.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{14:00}', $3, current_date)`, [host, id, places])
    return id
  }
  await make('flat', 'stay_night', 'Wx big flat', 'night', 60000, 4, null, 1)
  const cabin = await make('cabin', 'stay_night', 'Wx cabin', 'night', 40000, 2, lodge, 2)
  await make('boat', 'experience', 'Wx boat', 'per_person', 10000, 20, deal, 20, true)
  const [FLAT, CABIN, BOAT, TABLE] = ['flat', 'cabin', 'boat', 'table'].map(x => `test-wxs-${x}-${RUN}`)
  /** Five of them: three in Senchi's flat, two in the lodge's cabin; the boat on the last day, over its line */
  const five = async (boatFor = {}, { from = 5, company } = {}) => {
    const x = (await call('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(from), guests: 5, nights: 2, company, stops: [{ product: FLAT, guests: 3 }, { product: CABIN, guests: 2 }, { product: BOAT, day: 2, ...boatFor }], times: { [BOAT]: '14:00' }, idempotencyKey: randomUUID(), contact: { name: 'Weather flats guest', phone: PHONES[0] }, acceptTerms: true })).json
    if (!x?.code) throw new Error(`not booked: ${JSON.stringify(x).slice(0, 200)}`)
    codes.add(x.code)
    for (let i = 0; i < 2 && (await booking(x.code)).status !== 'paid'; i++) {
      const p = (await call('POST', `/api/bookings/${x.code}/pay`, { token: x.token })).json
      await paid(p.reference, p.amountPesewas)
    }
    await db.query(`UPDATE booking_line l SET weather = jsonb_build_object('checkedAt', now(), 'rainMm', 4.2, 'windKmh', 36, 'tempC', 29, 'over', true, 'better', null, 'options', '[]'::jsonb, 'askable', true) FROM booking b WHERE b.id = l.booking_id AND b.code = $1 AND l.product_slug = $2`, [x.code, BOAT])
    return x
  }
  const choices = x => call('GET', `/api/bookings/${x.code}/weather-change?token=${encodeURIComponent(x.token)}&product=${BOAT}&day=2`).then(y => y.json)
  const askFor = (x, choice) => call('POST', `/api/bookings/${x.code}/weather-change`, { token: x.token, product: BOAT, day: 2, ...choice })
  const says = (x, supplier, answer = 'yes', ch) => call('POST', `/api/host/senchi/bookings/${x.code}/weather-changes/${ch.id}/answer`, { answer, supplier })
  const nightsHeld = async (x, status) => (await db.query(`SELECT l.product_slug AS p, h.quantity AS q FROM hold h JOIN slot t ON t.id = h.slot_id JOIN booking_line l ON l.id = h.booking_line_id JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND h.status = $2 AND t.on_date = $3 AND l.price_basis = 'night' ORDER BY 1 DESC`, [x.code, status, inDays(7)])).rows.map(y => `${y.p === FLAT ? 'flat' : 'cabin'} ${y.q}`).join()
  // The lodge's owner, who answers on their own Home
  const ownerEmail = `wxs-owner-${RUN}@example.com`
  const ownerPassword = `Wx-${RUN}-Passw0rd!`
  await call('POST', '/api/auth/admin/create-user', { email: ownerEmail, password: ownerPassword, name: 'Lodge owner', role: 'user' })
  const ownerId = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [ownerEmail])).id
  userIds.push(ownerId)
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'owner', now())`, [lodge.partner, ownerId])
  const owner = person(H)
  await owner('POST', '/api/auth/sign-in/email', { email: ownerEmail, password: ownerPassword }, '10.32.0.1')
  const home = async () => (await owner('GET', '/api/partner/launch-lodge/home', undefined, '10.32.0.1')).json?.changes ?? []

  const n = await five()
  const N_TOTAL = 2 * 60000 + 2 * 40000 + 5 * 10000
  check((await booking(n.code)).total === N_TOTAL, `five people, two flats, two nights, and a boat: GH₵2,500 (${(await booking(n.code)).total})`)
  // The cabins fill for the night after: nobody gets it, and the guest reads which one is full
  await choices(n) // makes that night's slots
  await db.query('UPDATE slot SET capacity = 0 WHERE product_id = $1 AND on_date = $2', [cabin, inDays(7)])
  o = await choices(n)
  check(o?.nextDay === null && o.nextDayWhy === 'Wx cabin has no room for one more night.', `room at one of the two: not offered, naming the full one (${o?.nextDayWhy ?? JSON.stringify(o?.nextDay)})`)
  await db.query('UPDATE slot SET capacity = 2 WHERE product_id = $1 AND on_date = $2', [cabin, inDays(7)])
  o = await choices(n)
  check(o?.nextDay?.severalStays && o.nextDay.stayLabel === 'Wx big flat and Wx cabin' && o.nextDay.differencePesewas === 100000 && o.nextDay.suppliers.join() === `Dodi World,Senchi Retreat,${lodge.name}`, `room at both: offered at both nights' price, GH₵1,000 more (${JSON.stringify(o?.nextDay ?? o?.nextDayWhy)})`)
  r = await askFor(n, { kind: 'next_day' })
  c = await change(n.code)
  check(r.status === 200 && c.suppliers.map(x => x.role).join() === 'stop,stay,stay', `the boat's partner and each flat's supplier are asked (${r.status} ${JSON.stringify(c?.suppliers?.map(x => `${x.role} ${x.name}`))})`)
  const staffWords = async x => (await call('GET', `/api/host/senchi/bookings/${x.code}`)).json?.staffWeatherChanges?.[0]?.words ?? ''
  check(/with one more night at Wx big flat and Wx cabin$/.test(await staffWords(n)), `staff read both flats (${await staffWords(n)})`)
  let mine = await home()
  check(mine.length === 1 && /with one more night at Wx cabin$/.test(mine[0].words) && !/big flat/.test(mine[0].words), `the lodge reads its own cabin only (${mine[0]?.words})`)
  await minuteJob()
  const askLog = (await one(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'partner.change_told' ORDER BY created_at LIMIT 1`, [n.code]))?.details ?? ''
  check(/\bstay staff email (held|sent|not_configured)\b/.test(askLog) && new RegExp(`\\bstay:${lodge.partner} email (held|sent|not_configured)\\b`).test(askLog), `both stays are told, each under a key of its own (${askLog})`)
  // Each on record by itself before it goes (#949, D398): one row for the role would leave the lodge untold
  const rows = (await db.query(`SELECT subject FROM message_log WHERE kind = 'change_ask' AND subject LIKE $1 ORDER BY subject`, [`${c.id}:%`])).rows.map(x => x.subject.slice(c.id.length + 1)).join()
  check(rows === `stay,stay:${lodge.partner},stop`, `and each ask has a record of its own (${rows})`)
  // The lodge says no on its own Home: nothing is held anywhere
  r = await owner('POST', `/api/partner/launch-lodge/weather-changes/${c.id}`, { answer: 'no' }, '10.32.0.1')
  check(r.status === 200 && (await change(n.code)).status === 'declined' && await nightsHeld(n, 'active') === '', `the lodge says no: nothing changes, nothing is held (${r.status} ${(await change(n.code)).status})`)
  // One asked before #914 kept the first stay alone: the last yes ends it, rather than leave the cabin's two with no bed
  await askFor(n, { kind: 'next_day' })
  c = await change(n.code)
  await db.query(`UPDATE weather_change SET priced = (priced - 'nights') || jsonb_build_object('stay', priced->'nights'->0->'price') WHERE id = $1`, [c.id])
  for (const supplier of [deal.partner, host, lodge.partner]) await says(n, supplier, 'yes', c)
  c = await change(n.code)
  check(c.status === 'ended' && c.pay_pesewas === 0 && await nightsHeld(n, 'active') === '' && (await booking(n.code)).total === N_TOTAL, `asked before this, for one of the two: ended, nothing held or charged (${c.status} ${c.ended_reason})`)
  // Asked again, and all three say yes
  await askFor(n, { kind: 'next_day' })
  c = await change(n.code)
  await says(n, deal.partner, 'yes', c)
  await says(n, host, 'yes', c)
  check((await change(n.code)).status === 'asked' && await nightsHeld(n, 'active') === '', 'two yeses of three: still waiting, nothing held')
  r = await owner('POST', `/api/partner/launch-lodge/weather-changes/${c.id}`, { answer: 'yes' }, '10.32.0.1')
  c = await change(n.code)
  check(c.status === 'held' && c.pay_pesewas === 100000 && await nightsHeld(n, 'active') === 'flat 1,cabin 1', `the last yes holds both nights (${r.status} ${c.status} ${c.pay_pesewas}, ${await nightsHeld(n, 'active')})`)
  r = await call('POST', `/api/bookings/${n.code}/weather-change/pay`, { token: n.token, change: c.id })
  await paid(r.json.reference, r.json.amountPesewas)
  b = await one('SELECT status, total_pesewas AS total, nights FROM booking WHERE code = $1', [n.code])
  const added = (await db.query(`SELECT l.label, l.guests, l.day, l.amount_pesewas AS amount, l.unit_net_pesewas AS net FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.price_basis = 'night' AND l.day = 2 ORDER BY l.sort_order`, [n.code])).rows
  check(r.json.amountPesewas === 100000 && b.status === 'paid' && b.nights === 3 && b.total === N_TOTAL + 100000 && await nightsHeld(n, 'converted') === 'flat 1,cabin 1', `paid: three nights, both booked, GH₵3,500 (${JSON.stringify(b)}, ${await nightsHeld(n, 'converted')})`)
  check(added.map(x => `${x.label}: ${x.guests}, ${x.amount}, ${x.net}`).join(' | ') === 'Wx big flat · one more night: 3, 60000, null | Wx cabin · one more night: 2, 40000, 28000' , `each flat has its own line, for its own few, at its supplier's rate (${added.map(x => `${x.label}: ${x.guests}, ${x.amount}, ${x.net}`).join(' | ')})`)
  await minuteJob()
  const outcome = Object.keys((await change(n.code)).told).filter(k => k.startsWith('supplier:applied')).sort().join()
  check(outcome === `supplier:applied:stay,supplier:applied:stay:${lodge.partner},supplier:applied:stop`, `each supplier hears it is confirmed, both stays by themselves (${outcome})`)
  // Staff move the whole stay after it: both flats, all three nights, still for their own few
  r = await call('POST', `/api/host/senchi/bookings/${n.code}/move`, { date: inDays(20), reason: 'Weather flats check', partnersAgreed: true })
  check(r.status === 200 && r.json.totalPesewas === N_TOTAL + 100000, `and the stay still moves to another day at the same price (${r.status} ${r.json?.totalPesewas ?? r.json?.message})`)

  console.log('== whoever is asked for a swap reads how many it is for (#900, D412)')
  await make('table', 'meal', 'Wx lunch table', 'group', 26000, 8, lodge, 3)
  const two = await five({ guests: 2 })
  for (const [swap, words] of [[TABLE, 'for 1 group (2 people)'], [SWAP, 'for 2 people']]) {
    r = await askFor(two, { kind: 'swap', swap })
    c = await change(two.code)
    const what = await staffWords(two)
    check(r.status === 200 && what.includes(` ${words}, `), `asked for two of the five: "${words}" (${r.status} ${what || r.text.slice(0, 160)})`)
    if (swap === TABLE) {
      mine = await home()
      check(mine.length === 1 && mine[0].words.includes(` ${words}, `), `on the lodge's own Home too (${mine[0]?.words})`)
    }
    const guestReads = (await call('GET', `/api/bookings/${two.code}?token=${encodeURIComponent(two.token)}`)).text
    check(!guestReads.includes('"swapFor"') && !guestReads.includes(words), 'and the guest isn\'t told their own number')
    await says(two, c.suppliers[0].organizationId, 'no', c)
  }

  console.log('== a company\'s booking changes at its agreed prices (#1013, D414)')
  const boat = productIds.at(-2)
  companyId = (await call('POST', '/api/host/senchi/companies', { name: `Weather Company ${RUN} Ltd` })).json?.id
  const agreed = { [boat]: 9000, [cabin]: 36000, [klass]: 9000 }
  const basisOf = new Map((await db.query('SELECT id, price_basis FROM product WHERE id = ANY($1)', [Object.keys(agreed)])).rows.map(p => [p.id, p.price_basis]))
  r = await call('POST', `/api/host/senchi/companies/${companyId}/cards`, { validFrom: inDays(0), validTo: inDays(200), reason: 'Weather shares check', prices: Object.entries(agreed).map(([productId, unitPricePesewas]) => ({ productId, priceBasis: basisOf.get(productId), unitPricePesewas })) })
  if (r.status !== 200) throw new Error(`no rate card: ${r.status} ${r.text.slice(0, 200)}`)
  const company = (await call('POST', `/api/host/senchi/companies/${companyId}/link`)).json.url.split('/c/')[1]
  const w5 = await five({}, { from: 9, company })
  // The big flat and the lunch table aren't on the card
  const W_TOTAL = 2 * 60000 + 2 * 36000 + 5 * 9000
  check((await booking(w5.code)).total === W_TOTAL, `booked through the company's link: the boat at GH₵90 and the cabin at GH₵360 (${(await booking(w5.code)).total})`)
  o = await choices(w5)
  check(o?.nextDay?.addedPesewas === 5 * 9000 + 60000 + 36000 && o.nextDay.differencePesewas === 96000, `the next day: the boat costs what it did, and one more night is the flat's usual price and the cabin's agreed one (${o?.nextDay?.differencePesewas ?? o?.nextDayWhy})`)
  const swapAt = slug => o?.swaps.find(x => x.product === slug)?.pricePesewas
  check(swapAt(SWAP) === 5 * 9000 && swapAt(TABLE) === 26000, `a swap on the card is at its price, one that isn't at the usual one (${swapAt(SWAP)}, ${swapAt(TABLE)})`)
  // The trip was booked on the card of its first day, so rain on a later one doesn't take it off the card
  await db.query('UPDATE rate_card SET valid_to = $2 WHERE account_id = $1', [companyId, inDays(9)])
  o = await choices(w5)
  check(o?.nextDay?.addedPesewas === 5 * 9000 + 60000 + 36000, `a card whose last day is the trip's first: still at the agreed prices (${o?.nextDay?.addedPesewas ?? o?.nextDayWhy})`)
  await db.query('UPDATE rate_card SET valid_to = $2 WHERE account_id = $1', [companyId, inDays(8)])
  o = await choices(w5)
  check(o?.nextDay?.addedPesewas === 5 * 10000 + 60000 + 40000, `one that ended before the trip: the usual prices (${o?.nextDay?.addedPesewas ?? o?.nextDayWhy})`)
  await db.query('UPDATE rate_card SET valid_to = $2 WHERE account_id = $1', [companyId, inDays(200)])
  // A weekend or peak price gives way to the agreed one, as when booking (D313)
  await db.query(`UPDATE product SET peak_guest_price_pesewas = 45000, peak_rate_pesewas = 30000, peak_dates = $2::jsonb WHERE id = $1`, [cabin, JSON.stringify([{ from: inDays(11), to: inDays(11), name: 'Check peak' }])])
  o = await choices(w5)
  check(o?.nextDay?.addedPesewas === 5 * 9000 + 60000 + 36000, `a peak night: the cabin is still at its agreed price (${o?.nextDay?.addedPesewas ?? o?.nextDayWhy})`)
  // With an offer code's money off, the agreed prices don't come off on top (D256)
  await db.query(`UPDATE booking SET promo_code = 'WXS-CHECK', discount_pesewas = 100 WHERE code = $1`, [w5.code])
  o = await choices(w5)
  check(o?.nextDay?.addedPesewas === 5 * 10000 + 60000 + 45000, `beside an offer code: the usual prices, the peak night's too (${o?.nextDay?.addedPesewas ?? o?.nextDayWhy})`)
  await db.query('UPDATE booking SET promo_code = NULL, discount_pesewas = 0 WHERE code = $1', [w5.code])
  await db.query(`UPDATE product SET peak_guest_price_pesewas = NULL, peak_rate_pesewas = NULL, peak_dates = '[]'::jsonb WHERE id = $1`, [cabin])
  r = await askFor(w5, { kind: 'next_day' })
  c = await change(w5.code)
  for (const supplier of [deal.partner, host, lodge.partner]) await says(w5, supplier, 'yes', c)
  r = await call('POST', `/api/bookings/${w5.code}/weather-change/pay`, { token: w5.token, change: c.id })
  await paid(r.json.reference, r.json.amountPesewas)
  b = await booking(w5.code)
  const at = (await db.query(`SELECT l.unit_price_pesewas AS p FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND (l.product_slug = $2 OR (l.product_slug = $3 AND l.day = 2)) ORDER BY l.product_slug = $2 DESC`, [w5.code, BOAT, CABIN])).rows.map(x => x.p).join()
  check(r.json.amountPesewas === 96000 && b.status === 'paid' && b.total === W_TOTAL + 96000 && at === '9000,36000', `asked, agreed and paid at those prices: GH₵960 more (${r.json.amountPesewas}, ${b.total}, ${at})`)
}
catch (err) {
  check(false, `crashed: ${err.stack ?? err}`)
}
finally {
  if (rulesWere === null) await db.query(`DELETE FROM platform_setting WHERE key = 'rules.weather'`)
  else if (rulesWere) await db.query(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.weather'`, [rulesWere])
  if (rulesWere !== undefined) await sleep(16_000) // the server keeps its rules 15 s: the next check starts from the ones it was given
  if (twoStepWas !== null) await db.query(`UPDATE "user" SET two_factor_enabled = $1 WHERE email = $2`, [twoStepWas, adminEmail])
  const ids = [...codes]
  if (ids.length) {
    for (const t of ['hold', 'weather_change', 'receipt', 'payer_reminder', 'payment_refund', 'payment', 'booking_line', 'booking_payer']) await db.query(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids]).catch(() => {})
    await db.query('DELETE FROM money_attention WHERE booking_code = ANY($1)', [ids])
    await db.query('DELETE FROM stay_order WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [ids])
    await db.query('DELETE FROM booking WHERE code = ANY($1)', [ids]).catch(err => console.error('left behind:', err.message))
  }
  if (companyId) {
    for (const t of ['company_link', 'rate_card_price', 'rate_card']) await db.query(t === 'rate_card_price' ? 'DELETE FROM rate_card_price WHERE rate_card_id IN (SELECT id FROM rate_card WHERE account_id = $1)' : `DELETE FROM ${t} WHERE account_id = $1`, [companyId])
    await db.query('DELETE FROM corporate_account WHERE id = $1', [companyId])
  }
  for (const g of groups) await db.query('DELETE FROM group_plan WHERE code = $1', [g]).catch(() => {})
  for (const id of productIds) {
    for (const t of ['slot', 'schedule_rule']) await db.query(`DELETE FROM ${t} WHERE product_id = $1`, [id]).catch(() => {})
    await db.query('DELETE FROM product WHERE id = $1', [id]).catch(() => {})
  }
  for (const t of ['member', 'session', 'account']) await db.query(`DELETE FROM ${t} WHERE user_id = ANY($1)`, [userIds]).catch(() => {})
  await db.query('DELETE FROM "user" WHERE id = ANY($1)', [userIds]).catch(() => {})
  if (eventKeys.length) await db.query('DELETE FROM payment_event WHERE event_key = ANY($1)', [eventKeys])
  await db.end()
  met.close()
  fake.close()
}

if (failures.length) {
  console.error(`\n${failures.length} weather shares check(s) failed`)
  process.exit(1)
}
console.log('\nAll weather shares checks passed')
