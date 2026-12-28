#!/usr/bin/env node
/**
 * People around (#935, D384, D387) against a running server and its database,
 * on a walk and trips made for this run; it takes away what it made.
 *
 * - off by default: nothing on the booking, nothing from its address; a host's
 *   own switch, a funeral, a surprise, an unpaid or cancelled trip: the same
 * - only the booking's own link opens it; it is turned on by a yes to the
 *   18-and-over words, kept with the day and the version
 * - a number shows from three other people up, and only of trips that meet in
 *   the same region; there is no list of people in any answer
 * - tables: a partner's timed thing only, never the host's own; asked, answered
 *   by the one who opened it, the meeting place only after a yes, the last
 *   seat once, and gone with a cancelled booking or a tap on Turn off
 * - no answer to one guest ever holds another's surname, number, booking code
 *   or where they stay; nothing of it is logged
 * - forgetting, on request and by the nightly job, clears the name, what they
 *   were up for, tables and asks, and keeps the day they said they're 18
 * - the chat after a yes (#982, D409): only its two people, nothing with a
 *   number, an email or a link in it, closed by a block and by anything that
 *   takes either away, which all read the same
 * - a report hides whoever it is about, on every trip of theirs, until an
 *   admin has read the chat; the queue is the admins', opening it is in the event log,
 *   and the team is told why and never who
 * - the two messages (D410): once each, held off the allowlist, naming nobody
 *
 *   node scripts/around-check.mjs http://localhost:3000
 * KEEP_AROUND=1 leaves it switched on with five trips for the browser checks
 * (.around-page: one's address, and a chat's; .around-keep: all). Refuses NODE_ENV=production.
 */
import { createHmac, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, inDays, person, runJob, waitFor, withTwoStep } from './lib/money-test.mjs'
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
const q = async (sql, v) => (await db.query(sql, v)).rows
const RUN = randomUUID().slice(0, 6)
const CODE = RUN.replace(/[01]/g, '2')
const WALK = `test-around-walk-${RUN}`
const HOME = `test-around-home-${RUN}`
const FAR = `test-around-far-${RUN}`
const adminEmail = adminEmails.split(',')[0].trim()
const admin = person(H)
const guest = person(H)
let ip = 0
const from = () => `10.79.${Math.floor(++ip / 250)}.${ip % 250 + 1}`
const made = { codes: [], products: [], group: null }
const ADULT = '2026-12-26'
const SURNAME = 'Aroundcheck'
let was = null
let hostWas = null

/** A paid trip that starts today for three nights, with the stops given as [product, day, time] */
async function trip(name, stops = [[WALK, 2, '07:30']], { theme = 'lake-day-out', status = 'paid', start = 0, nights = 3, phone = null } = {}) {
  phone ??= `+23324${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`
  const r = await admin('POST', '/api/bookings', { theme, date: inDays(20), guests: 1, stops: stops.map(s => s[0]), idempotencyKey: randomUUID(), contact: { name: `${name} ${SURNAME}`, phone }, acceptTerms: true }, from())
  if (r.status !== 201) throw new Error(`booking returned ${r.status} ${r.text.slice(0, 200)}`)
  made.codes.push(r.json.code)
  const [b] = await q('UPDATE booking SET on_date = $2, nights = $3, status = $4 WHERE code = $1 RETURNING id', [r.json.code, inDays(start), nights, status])
  for (const [slug, day, time] of stops) await q(`UPDATE booking_line SET on_date = $3, day = $4, start_time = $5, status = 'accepted' WHERE booking_id = $1 AND product_slug = $2`, [b.id, slug, inDays(start + day), day, time])
  const t = { name, id: b.id, code: r.json.code, token: r.json.token, phone, got: [] }
  const keep = (x) => { t.got.push(x.text); return x }
  t.look = async (token = t.token) => keep(await guest('GET', `/api/bookings/${t.code}/around?token=${encodeURIComponent(token)}`, undefined, from()))
  t.act = async (act, token = t.token) => keep(await guest('POST', `/api/bookings/${t.code}/around`, { token, act }, from()))
  t.on = (ups = ['early-hike'], more = {}) => t.act({ do: 'on', adult: ADULT, firstName: name, ups, daysBefore: 3, ...more })
  t.up = (view, key) => view.ups.find(u => u.key === key)
  t.chat = async (id, token = t.token) => keep(await guest('GET', `/api/bookings/${t.code}/around/chats/${id}?token=${encodeURIComponent(token)}`, undefined, from()))
  t.inChat = async (id, act, token = t.token) => keep(await guest('POST', `/api/bookings/${t.code}/around/chats/${id}`, { token, act }, from()))
  t.say = (id, text, mid = randomUUID()) => t.inChat(id, { do: 'say', id: mid, text })
  return t
}
/** Changes the settings as a sys-admin with two-step sign-in */
/** What a number or an email is held by, as `contactHash()` makes it */
const keyOf = contact => createHmac('sha256', process.env.NUXT_BETTER_AUTH_SECRET).update(`whatsapp-contact:${contact}`).digest('hex')
const save = (path, patch) => withTwoStep(db, adminEmail, async () => {
  const now = (await admin('GET', path)).json
  const r = await admin('PUT', path, { settings: { ...now.settings, ...patch }, reason: 'People around check', basedOn: now.updatedAt })
  if (r.status !== 200) throw new Error(`${path} returned ${r.status} ${r.text.slice(0, 200)}`)
})
const RULES = '/api/admin/rules/people-around'
const HOST = '/api/host/senchi/rules/people-around-stays'

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  was = (await q(`SELECT value FROM platform_setting WHERE key = 'rules.people-around'`))[0]?.value ?? null
  const [base] = await q(`SELECT organization_id, supplier_organization_id, partnership_id FROM product WHERE slug = 'test-gorge-walk'`)
  if (!base) throw new Error('test-gorge-walk is missing: run scripts/seed-catalogue.mjs first')
  hostWas = (await q(`SELECT key, value FROM platform_setting WHERE key = 'rules.people-around-stays@' || $1`, [base.organization_id]))[0] ?? null
  if (hostWas) await q('DELETE FROM platform_setting WHERE key = $1', [hostWas.key])
  const add = async (slug, name, own, lat, lng, meet) => {
    const [p] = await q(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, notice_hours, lat, lng, meeting_point)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', 1000, 23500, 'instant', 'published', true, true, current_date, 24, $6, $7, $8) RETURNING id`, [base.organization_id, own ? base.organization_id : base.supplier_organization_id, own ? null : base.partnership_id, slug, name, lat, lng, meet])
    made.products.push(p.id)
  }
  // Named to sort last: the gates take the first thing to do by name as their sample page
  await add(WALK, 'Zz check walk', false, 6.24, 0.095, 'secretmark gate')
  await add(HOME, 'Zz check supper at home', true, 6.21, 0.08, 'secretmark kitchen')
  await add(FAR, 'Zz check market', false, 6.6885, -1.6244, 'secretmark market')

  console.log('== off')
  if (was) await save(RULES, { open: 'off' })
  const esi = await trip('Esi', [[WALK, 2, '07:30'], [HOME, 1, '19:00']], { theme: 'anniversary-or-birthday' })
  // A setting this check took away is still in the server's memory for 15 seconds
  r = await waitFor(() => esi.look(), x => x.json?.why === 'off', { ceilingMs: 20_000 })
  check(r.json?.why === 'off' && !r.json.on && r.json.stops.length === 0, 'off by default: the page says so and nothing more')
  check((await esi.on()).status === 409 && !(await q('SELECT 1 FROM around_person WHERE booking_id = $1', [esi.id])).length, 'and it can\'t be turned on')
  const own = async t => (await guest('GET', `/api/bookings/${t.code}?token=${encodeURIComponent(t.token)}`, undefined, from())).json
  check((await own(esi))?.around === null, 'the booking\'s page has nothing of it')
  r = await guest('GET', RULES)
  check(r.status === 401, 'its switch is 82Brands\'')

  console.log('== turning it on')
  await save(RULES, { open: 'on' })
  check((await own(esi))?.around?.on === false, 'switched on: the booking offers it')
  const dela = await trip('Dela')
  check((await esi.look(dela.token)).status === 404 && (await esi.look('')).status === 404 && (await esi.act({ do: 'off' }, dela.token)).status === 404, 'another booking\'s link, or none: 404')
  r = await esi.look()
  check(r.json?.on === false && r.json.me.firstName === 'Esi' && r.json.me.area === 'Eastern' && r.json.ups.every(u => u.count === null && !u.tables.length), 'before it\'s on: what others would see of me, and nothing of anyone')
  check((await esi.on(['early-hike'], { adult: '' })).status === 422 && (await esi.on(['early-hike'], { adult: 'yes' })).status === 422, 'without a yes to the 18-and-over words: refused')
  check((await esi.on([])).status === 422 && (await esi.on(['lake-day', 'early-hike', 'dinner-out', 'live-music'])).status === 422 && (await esi.on(['early-hike'], { firstName: 'Esi 0245550199' })).status === 422, 'nothing picked, too much picked, a number in the name: refused')
  r = await esi.on()
  const [row] = await q('SELECT adult_at, adult_version FROM around_person WHERE booking_id = $1', [esi.id])
  check(r.status === 200 && r.json.on && r.json.me.open && row.adult_version === ADULT && Date.now() - new Date(row.adult_at) < 60_000, 'on, with the day and the wording of the yes kept')

  console.log('== never here')
  const never = {
    quiet: await trip('Abla', undefined, { theme: 'funeral-weekend' }),
    booking: await trip('Baaba', undefined, { status: 'awaiting_payment' }),
    over: await trip('Cobi', undefined, { start: -5 }),
    surprise: await trip('Dzifa')
  }
  made.group = randomUUID()
  await q(`INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on, surprise, surprise_code) VALUES ($1, $2, 'lake-day-out', '{"theme":"lake-day-out","stops":[],"guests":2,"date":"2030-01-01"}', current_date, current_date, '{"name":"Dzifa"}', $3)`, [made.group, `aa${CODE}bbbb`, `ss${CODE}cccc`])
  await q('UPDATE booking SET group_plan_id = $2 WHERE id = $1', [never.surprise.id, made.group])
  for (const [why, t] of Object.entries(never)) {
    r = await t.look()
    check(r.json?.why === why && (await t.on()).status === 409 && (await own(t))?.around === null, `${why === 'quiet' ? 'a funeral' : why === 'booking' ? 'a trip not paid for' : why === 'over' ? 'a trip that is over' : 'a surprise'}: not offered, and can't be turned on (${r.json?.why})`)
  }

  console.log('== how many')
  await dela.on()
  const kofi = await trip('Kofi')
  await kofi.on()
  r = await esi.look()
  check(esi.up(r.json, 'early-hike').count === null, 'two others up for it: no number')
  const yaa = await trip('Yaa')
  await yaa.on(['early-hike', 'lake-day'])
  r = await esi.look()
  check(esi.up(r.json, 'early-hike').count === 3 && esi.up(r.json, 'lake-day').count === null, 'three others: 3, never counting me')
  const again = [await trip('Kofi', undefined, { phone: kofi.phone }), await trip('Esi', undefined, { phone: esi.phone })]
  for (const x of again) await x.on(['lake-day', 'early-hike'])
  r = await esi.look()
  check(esi.up(r.json, 'early-hike').count === 3 && esi.up(r.json, 'lake-day').count === null, 'someone with two trips is one person, and my own other trip is nobody')
  const far = await trip('Kwaku', [[FAR, 2, '10:00']])
  await far.on()
  const later = await trip('Sena', undefined, { start: 3, nights: 1 })
  await later.on(['early-hike'], { daysBefore: 0 })
  r = await esi.look()
  check(esi.up(r.json, 'early-hike').count === 3 && (await far.look()).json.ups.every(u => u.count === null), 'someone in another region, and someone whose days aren\'t open yet, count for nobody')
  r = await later.look()
  check(r.json.on && !r.json.me.open && r.json.ups.every(u => u.count === null && !u.tables.length), 'and until their own days open they see nobody')
  const soon = await trip('Panyin', undefined, { start: 1, nights: 2 })
  await soon.on(['lake-day'], { daysBefore: 3 })
  check(esi.up((await esi.look()).json, 'lake-day').count === 3, 'someone whose trip starts tomorrow counts from the days they chose')
  await save(RULES, { daysBefore: 0 })
  check(esi.up((await esi.look()).json, 'lake-day').count === null && !(await soon.look()).json.me.open, 'fewer days in System: they are out of sight at once, though they chose more')
  await save(RULES, { daysBefore: 3 })
  await soon.act({ do: 'off' })
  await q(`UPDATE booking_line l SET product_id = p.id FROM product p WHERE p.slug = $2 AND l.booking_id = $1`, [far.id, WALK])
  check((await far.look()).json.me.area === 'Eastern', 'a trip that changes region takes them along')
  await q(`UPDATE booking_line l SET product_id = p.id FROM product p WHERE p.slug = $2 AND l.booking_id = $1`, [far.id, FAR])
  check(!JSON.stringify((await esi.look()).json).match(/Dela|Kofi|Yaa|Sena|Kwaku/), 'nobody\'s name is in what I\'m sent: there is no list of people')

  console.log('== a table')
  r = await esi.look()
  check(r.json.stops.length === 1 && r.json.stops[0].what === 'Zz check walk' && r.json.stops[0].up === 'early-hike', 'my walk can be a table; supper where I\'m staying can\'t')
  const [home] = await q('SELECT id FROM booking_line WHERE booking_id = $1 AND product_slug = $2', [esi.id, HOME])
  check((await esi.act({ do: 'open', stop: home.id, up: 'dinner-out', seats: 2 })).status === 409, 'not even by asking the server for it')
  const [notMine] = await q('SELECT id FROM booking_line WHERE booking_id = $1', [dela.id])
  check((await esi.act({ do: 'open', stop: notMine.id, up: 'early-hike', seats: 2 })).status === 409, 'nor someone else\'s stop')
  const [room] = await q(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, booking_mode, status) VALUES (gen_random_uuid(), $1, $2, $3, $4, 'stay_night', 'Zz check lodge', 'night', 'instant', 'draft') RETURNING id`, [base.organization_id, base.supplier_organization_id, base.partnership_id, `test-around-room-${RUN}`])
  made.products.push(room.id)
  await q(`UPDATE booking_line SET product_id = $2 WHERE id = $1`, [home.id, room.id])
  check(!(await esi.look()).json.stops.length, 'nor a walk run by the lodge I sleep at')
  await q(`UPDATE booking_line l SET product_id = p.id FROM product p WHERE p.slug = $2 AND l.id = $1`, [home.id, HOME])
  const opens = await Promise.all([1, 2].map(() => esi.act({ do: 'open', stop: r.json.stops[0].id, up: 'early-hike', seats: 1 })))
  check(opens.map(x => x.status).sort().join() === '200,409', `opened twice at once: one table (${opens.map(x => x.status).join(' ')})`)
  r = await dela.look()
  const t = dela.up(r.json, 'early-hike').tables[0]
  check(t?.kind === 'Early hike' && t.startedBy === 'Esi' && t.occasion === 'Anniversary or birthday' && t.part === 'morning' && t.date === inDays(2) && t.aboutPesewas === 24000 && t.left === 1 && t.told === null, 'others see the kind of thing, the day, its part, about what it costs and the seats')
  const [{ name: partner }] = await q('SELECT name FROM organization WHERE id = $1', [base.supplier_organization_id])
  /** What says where someone will be: its name, partner, time, exact price, address on our site and meeting point */
  const exact = ['Zz check walk', partner, '07:30', '23500', WALK, 'secretmark gate']
  // Someone who hasn't booked the walk themselves: every answer they get, looking, asking and taking it back
  const nii = await trip('Nii', [[HOME, 1, '19:00']])
  await nii.on(['live-music'])
  await nii.act({ do: 'ask', table: t.id })
  await nii.act({ do: 'withdraw', ask: (await nii.look()).json.myAsks[0].id })
  const told = exact.filter(w => nii.got.join('\n').includes(w))
  check(nii.got.length === 4 && nii.got.join('').includes('Early hike') && !told.length, `no answer before a yes says what it is, when, with whom, the price or where${told.length ? ` (${told.join(', ')})` : ''}`)
  check(!(await far.look()).json.ups.some(u => u.tables.length), 'not in another region')
  check((await esi.act({ do: 'ask', table: t.id })).status === 409, 'nobody asks at their own')
  check((await later.act({ do: 'ask', table: t.id })).status === 409 && (await far.act({ do: 'ask', table: t.id })).status === 409, 'nor someone who can\'t see it')
  await dela.act({ do: 'ask', table: t.id })
  await kofi.act({ do: 'ask', table: t.id })
  r = await dela.look()
  check(r.json.myAsks.length === 1 && r.json.myAsks[0].answer === null && r.json.myAsks[0].meet === null && !dela.up(r.json, 'early-hike').tables.length, 'asked: waiting, with no meeting place')
  check(!dela.up(r.json, 'early-hike').tables.length && r.json.myAsks[0].what === 'Early hike' && r.json.myAsks[0].table.told === null, 'nor what it is')
  check((await own(esi))?.around?.waiting === 2, 'the booking of whoever opened it says two are waiting')
  r = await esi.look()
  const asks = r.json.myTables[0].asks
  check(asks.length === 2 && asks[0].who.firstName === 'Dela' && Object.keys(asks[0].who).sort().join() === 'area,first,firstName,occasion,until', 'they see who asks: a first name, an occasion, days and a region')
  check((await dela.act({ do: 'answer', ask: asks[0].id, yes: true })).status === 404, 'only whoever opened it answers')
  const seats = await Promise.all(asks.map(a => esi.act({ do: 'answer', ask: a.id, yes: true })))
  check(seats.map(x => x.status).sort().join() === '200,409', `two yeses at once for the last seat: one (${seats.map(x => x.status).join(' ')})`)
  const [inOne, outOne] = seats[0].status === 200 ? [dela, kofi] : [kofi, dela]
  r = await inOne.look()
  check(r.json.myAsks[0].answer === 'yes' && r.json.myAsks[0].meet?.point === 'secretmark gate' && r.json.myAsks[0].meet.book === `/plan/lake-day-out?with=${WALK}&date=${inDays(2)}&guests=1`, 'after the yes: where to meet, and the way to book their own place')
  check(r.json.myAsks[0].table.told?.what === 'Zz check walk' && r.json.myAsks[0].table.told.time === '07:30' && r.json.myAsks[0].table.told.partner === partner && r.json.myAsks[0].table.told.pricePesewas === 23500, 'and what it is, when, with whom and the price')
  r = await outOne.look()
  check(r.json.myAsks[0].meet === null && r.json.myAsks[0].table.told === null, 'the other still hasn\'t any of it')
  check(!yaa.up((await yaa.look()).json, 'early-hike').tables.length, 'a full table is nobody else\'s to see')
  r = await guest('GET', `/plan/lake-day-out?with=${WALK}&date=${inDays(2)}&guests=1`)
  check(r.status === 200 && r.text.includes('Zz check walk'), 'and that link opens a day with it on')
  await esi.act({ do: 'answer', ask: asks.find(a => a.who.firstName === outOne.name).id, yes: false })
  r = await outOne.look()
  check(r.json.myAsks[0].answer === 'no' && r.json.myAsks[0].table === null && r.json.myAsks[0].what === 'Early hike' && (await outOne.act({ do: 'ask', table: t.id })).status === 409, 'not this time: said once, and not asked again')

  await esi.act({ do: 'close', table: t.id })
  r = await inOne.look()
  check(r.json.myAsks[0].table === null && r.json.myAsks[0].what === 'Zz check walk' && r.json.myAsks[0].answer === 'yes', 'closed after a yes: it names which one')
  await esi.act({ do: 'open', stop: (await esi.look()).json.stops[0].id, up: 'early-hike', seats: 2 })
  await inOne.act({ do: 'withdraw', ask: r.json.myAsks[0].id })
  await outOne.act({ do: 'withdraw', ask: (await outOne.look()).json.myAsks[0].id })
  const t2 = inOne.up((await inOne.look()).json, 'early-hike').tables[0]
  const other = await trip(outOne.name, undefined, { phone: outOne.phone })
  await other.on()
  check(t2 && !outOne.up((await outOne.look()).json, 'early-hike').tables.length && !other.up((await other.look()).json, 'early-hike').tables.length, 'their next table isn\'t offered to someone they told not this time, nor to another trip of theirs')
  check((await outOne.act({ do: 'ask', table: t2.id })).status === 409 && (await other.act({ do: 'ask', table: t2.id })).status === 409, 'and asking anyway is refused')
  await inOne.act({ do: 'ask', table: t2.id })
  await esi.act({ do: 'answer', ask: (await esi.look()).json.myTables[0].asks[0].id, yes: true })
  await q(`UPDATE booking_line SET on_date = current_date, start_time = '00:01' WHERE booking_id = $1 AND product_slug = $2`, [esi.id, WALK])
  r = await inOne.look()
  check(r.json.myAsks[0].table && r.json.myAsks[0].meet?.point === 'secretmark gate' && r.json.myAsks[0].moved === true, 'on its day, begun or not, whoever is joining still has where to meet, and reads that the day changed')
  await q(`UPDATE booking_line SET on_date = $3, start_time = '07:30' WHERE booking_id = $1 AND product_slug = $2`, [esi.id, WALK, inDays(2)])

  console.log('== it ends')
  await q(`UPDATE booking SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [inOne.id])
  r = await esi.look()
  check(r.json.myTables[0].left === 2 && !r.json.myTables[0].asks.length && (await inOne.look()).json.why === 'booking', 'a cancelled trip gives its seat back, and its guest sees nobody')
  await yaa.act({ do: 'ask', table: t2.id })
  await q(`UPDATE booking_line SET start_time = '08:15' WHERE booking_id = $1 AND product_slug = $2`, [esi.id, WALK])
  check((await yaa.look()).json.myAsks[0].table.told === null && (await esi.look()).json.myTables[0].told.time === '08:15', 'the booking moved: the table says the new time to whoever opened it, and nothing to someone waiting')
  await esi.act({ do: 'off' })
  r = await yaa.look()
  check(r.json.myAsks[0].table === null && r.json.ups.every(u => !u.tables.length) && !(await esi.look()).json.on, 'turned off: their table is gone at once')
  check((await esi.on()).status === 200 && !(await esi.look()).json.myTables.length, 'on again takes a new yes, and starts with no table')
  hostWas ??= { key: `rules.people-around-stays@${base.organization_id}`, value: null }
  await save(HOST, { offered: 'off' })
  r = (await own(esi))?.around
  check((await esi.look()).json.why === 'host' && r?.on === false && r.chats === true && (await own(dela))?.around?.on !== true, 'the host says no: gone from their guests, on or not, but for the way to a closed chat')
  await save(HOST, { offered: 'on' })
  await save(RULES, { open: 'off' })
  r = await esi.look()
  check(r.json.why === 'off' && r.json.mine === true && (await yaa.act({ do: 'off' })).status === 200, '82Brands switches it off: gone, and turning it off still works')
  await save(RULES, { open: 'on' })

  console.log('== the chat after a yes (#982)')
  const REPORTS = '/api/admin/around/reports'
  // Two fresh people, and a third who only looks on
  const ama = await trip('Ama')
  const kojo = await trip('Kojo')
  const lookOn = await trip('Lookon')
  for (const x of [ama, kojo, lookOn]) await x.on()
  await ama.act({ do: 'open', stop: (await ama.look()).json.stops[0].id, up: 'early-hike', seats: 2 })
  const joins = async (x) => {
    const id = x.up((await x.look()).json, 'early-hike').tables.find(k => k.startedBy === 'Ama')?.id
    await x.act({ do: 'ask', table: id })
    return (await x.look()).json.myAsks.at(-1).id
  }
  const joinsAt = async (x, table) => { await x.act({ do: 'ask', table }); return (await x.look()).json.myAsks.at(-1).id }
  const chat = await joins(kojo)
  check((await kojo.chat(chat)).status === 404 && (await kojo.say(chat, 'hello?')).status === 404 && !(await kojo.look()).json.chats.length, 'asked and not answered: there is no chat')
  await ama.act({ do: 'answer', ask: chat, yes: true })
  r = await kojo.look()
  check(r.json.chats.length === 1 && r.json.chats[0].open && r.json.chats[0].firstName === 'Ama' && (await ama.look()).json.chats[0]?.firstName === 'Kojo', 'after the yes each has the chat, by first name')
  check((await lookOn.chat(chat)).status === 404 && (await lookOn.say(chat, 'hi')).status === 404 && (await lookOn.inChat(chat, { do: 'report', reason: 'other', message: null })).status === 404 && (await guest('GET', `/api/bookings/${ama.code}/around/chats/${chat}?token=${encodeURIComponent(lookOn.token)}`, undefined, from())).status === 404, 'nobody else\'s link opens it, writes in it or reports it: 404')
  const once = randomUUID()
  await ama.say(chat, 'Hi! First time up there?', once)
  await ama.say(chat, 'Hi! First time up there?', once)
  r = await kojo.look()
  check(r.json.chats[0].unread === 1 && (await own(kojo)).around.unread === 1, 'a message sent twice by a bad signal is one, and the booking says there is one to read')
  await kojo.inChat(chat, { do: 'read' })
  check((await kojo.look()).json.chats[0].unread === 0 && (await ama.look()).json.chats[0].unread === 0, 'read: nothing is new to either')
  // Its last seven digits: three of them turn up in a random id
  const NUMBER = /555\s?0199/
  r = await kojo.say(chat, 'Yes! Call me on 024 555 0199 or kojo@example.com, or wa.me/233245550199')
  const [kept] = await q('SELECT body, left_out::text AS left FROM around_message WHERE ask_id = $1 AND person_id <> (SELECT p.id FROM around_person p WHERE p.booking_id = $2)', [chat, ama.id])
  check(r.status === 200 && r.json.messages.at(-1).left.length === 3 && !NUMBER.test(r.text + JSON.stringify(kept)) && !/example|wa\.me/.test(r.text + JSON.stringify(kept)), `a number, an email and a link: taken out, and kept nowhere (${kept.body})`)
  check((await kojo.say(chat, '   ')).status === 422 && (await kojo.say(chat, 'x'.repeat(501))).status === 422, 'nothing, or too much: refused')
  r = await ama.chat(chat)
  check(r.json.who.firstName === 'Kojo' && r.json.about.what === 'Zz check walk' && r.json.messages.map(m => m.mine).join() === 'true,false' && Object.keys(r.json).sort().join() === 'about,blocked,closed,firstName,hidden,id,messages,open,who', 'each reads whose is whose, and what it is about')

  console.log('== the two messages (D410)')
  const newsOf = async ask => await q(`SELECT kind, channel, status, booking_id FROM message_log WHERE subject = $1 AND kind LIKE 'around_%' ORDER BY kind, channel`, [ask])
  const news = await waitFor(() => newsOf(chat), x => x.some(m => m.kind === 'around_ask') && x.some(m => m.kind === 'around_yes'), { ceilingMs: 30_000 })
  check(news.filter(m => m.kind === 'around_ask').every(m => m.booking_id === ama.id) && news.filter(m => m.kind === 'around_yes').every(m => m.booking_id === kojo.id) && news.every(m => m.status === 'held'), `whoever opened it hears of the ask, whoever asked of the yes; both held, off the allowlist (${news.map(m => `${m.kind} ${m.channel} ${m.status}`).join(', ')})`)
  const second = await joins(lookOn)
  const third = await trip('Third')
  await third.on()
  const skipped = await joins(third)
  await waitFor(() => newsOf(second), x => x.length > 0, { ceilingMs: 30_000 })
  const looked = await waitFor(async () => (await q(`SELECT state FROM pgboss.job WHERE name = 'around.tell' AND data->>'ask' = $1`, [skipped]))[0]?.state, x => x === 'completed', { ceilingMs: 30_000 })
  check(looked === 'completed' && (await newsOf(second)).some(m => m.kind === 'around_ask') && !(await newsOf(skipped)).length, 'someone with an ask waiting already isn\'t told of the next')
  await third.act({ do: 'withdraw', ask: skipped })
  await ama.act({ do: 'answer', ask: second, yes: true })

  console.log('== block')
  r = await lookOn.inChat(second, { do: 'block' })
  check(r.status === 200 && r.json.closed === 'blocked' && !r.json.open && r.json.who === null && r.json.about === null, 'blocked: the chat is closed, and says no more of them than a first name')
  r = await ama.chat(second)
  check(r.json.closed === 'gone' && r.json.about === null && r.json.who === null && (await ama.say(second, 'why?')).status === 409, 'the one blocked reads only that they have gone, and can\'t write')
  r = await lookOn.look()
  check(!JSON.stringify(r.json.ups).includes('Ama') && r.json.myAsks.every(a => a.table === null) && !(await ama.look()).json.myTables[0].asks.some(a => a.who.firstName === 'Lookon') && (await ama.look()).json.myTables[0].left === 1, 'neither sees the other\'s table or ask, and the seat is free again')
  const again2 = await trip('Lookon', undefined, { phone: lookOn.phone })
  await again2.on()
  const amaTable = (await ama.look()).json.myTables[0].id
  check(!JSON.stringify((await again2.look()).json).includes('Ama') && (await again2.act({ do: 'ask', table: amaTable })).status === 409, 'nor on another trip of theirs')

  console.log('== report')
  const before = await third.look()
  check(third.up(before.json, 'early-hike').tables.some(k => k.startedBy === 'Ama'), 'before it, others see her table')
  const said = (await kojo.chat(chat)).json.messages.find(m => !m.mine).id
  check((await kojo.inChat(chat, { do: 'report', reason: 'because', message: null })).status === 422, 'without a reason: refused')
  const both = await Promise.all([1, 2].map(() => kojo.inChat(chat, { do: 'report', reason: 'money', message: said })))
  const reports = await q('SELECT id, message_id, outcome FROM around_report WHERE ask_id = $1', [chat])
  check(both.every(x => x.status === 200 && x.json.closed === 'reported') && reports.length === 1 && reports[0].message_id === said, `reported twice at once: one report, about that message (${reports.length})`)
  check(!JSON.stringify((await third.look()).json.ups).includes('Ama') && (await third.act({ do: 'ask', table: amaTable })).status === 409, 'she is hidden from everyone at once, her table with her')
  r = await ama.look()
  check(r.json.why === 'hidden' && !/report/i.test(r.text) && (await own(ama)).around?.on === false && (await own(ama)).around.chats === true && (await ama.chat(chat)).json.closed === 'mine' && (await ama.on()).status === 409, 'she reads only that it is paused, and turning it on again doesn\'t bring her back')
  // Booked with a number and an email, she comes back with the email alone
  const byEmail = await trip('Ama')
  await q(`UPDATE booking SET contact_phone = null, contact_email = 'Ama.check@example.com' WHERE id = $1`, [byEmail.id])
  check((await byEmail.look()).json.why === null, 'another Ama, by email only, is nobody we know')
  await q(`UPDATE around_report SET about_keys = $2 WHERE id = $1`, [reports[0].id, JSON.stringify([...(await q('SELECT about_keys AS k FROM around_report WHERE id = $1', [reports[0].id]))[0].k, keyOf('ama.check@example.com')])])
  check((await byEmail.look()).json.why === 'hidden', 'reported on a trip with both, she is hidden on one with either')
  const herOther = await trip('Ama', undefined, { phone: ama.phone })
  check((await herOther.on()).status === 409 && (await herOther.look()).json.why === 'hidden', 'nor does another trip of hers')
  const told2 = await waitFor(async () => (await q('SELECT notified_via AS via FROM around_report WHERE id = $1', [reports[0].id]))[0], x => !!x?.via, { ceilingMs: 45_000 })
  check(!!told2?.via, `the team's alert goes at once (${told2?.via === 'none' ? 'none: no email service is set up here' : told2?.via})`)
  check((await guest('GET', REPORTS)).status === 401 && (await guest('GET', `${REPORTS}/${reports[0].id}`)).status === 401 && (await guest('POST', `${REPORTS}/${reports[0].id}`, { outcome: 'back', note: 'no' })).status === 401, 'the queue is the admins\'')
  r = await admin('GET', REPORTS)
  const card = r.json.waiting.find(x => x.id === reports[0].id)
  check(card?.reason === 'They asked for money' && card.about.firstName === 'Ama' && card.by.firstName === 'Kojo' && !card.opened && !r.text.includes('First time up there'), 'it is in the queue, with none of the words')
  const settle = body => withTwoStep(db, adminEmail, () => admin('POST', `${REPORTS}/${reports[0].id}`, body))
  check((await settle({ outcome: 'back', note: 'not read' })).status === 409, 'nothing is settled before the chat is opened')
  const erase = await withTwoStep(db, adminEmail, () => admin('POST', '/api/admin/guests/forget', { q: ama.phone, expect: { bookings: 2, signups: 0 } }))
  check(erase.status === 409, `nor can her data be cleared from under it (${erase.json?.statusMessage ?? erase.status})`)
  r = await admin('GET', `${REPORTS}/${reports[0].id}`)
  check(r.json.messages.length === 2 && r.json.messages[0].text === 'Hi! First time up there?' && r.json.messages[0].reported && r.json.messages[0].from === 'about' && !NUMBER.test(r.text), 'an admin reads the chat, with the message it is about marked')
  check((await q(`SELECT 1 FROM activity_event WHERE action = 'around.report_read' AND subject_id = $1::text AND actor_user_id IS NOT NULL`, [reports[0].id])).length === 1, 'and that they did is in the event log, with who')
  // A host reads its own events in Settings → Activity (#991): never these
  const events = await q(`SELECT level, organization_id, booking_code, facts::text AS facts FROM activity_event WHERE subject_type = 'around_report' AND subject_id = $1::text`, [reports[0].id])
  check(events.length >= 2 && events.every(e => e.level === 'platform' && !e.organization_id && !e.booking_code) && !JSON.stringify(events).includes(kojo.code), `the event log has it for 82Brands alone, and not who reported (${events.length})`)
  check(!JSON.stringify((await third.look()).json.ups).includes('Ama'), 'read and not settled: still hidden')
  check((await admin('POST', `${REPORTS}/${reports[0].id}`, { outcome: 'back', note: 'A joke between them' })).status === 403, 'settling it needs two-step sign-in')
  check((await settle({ outcome: 'off', note: 'Asked for money' })).status === 200 && (await ama.look()).json.why === 'kept_off', 'kept off: she stays hidden')
  check((await settle({ outcome: 'back', note: 'It was about the walk' })).status === 200 && (await ama.look()).json.why === null && third.up((await third.look()).json, 'early-hike').tables.some(k => k.startedBy === 'Ama'), 'put right: others see her again')
  check((await settle({ outcome: 'off', note: 'Changed my mind' })).status === 409, 'and that can\'t be turned round without a new report')
  check((await kojo.look()).json.myAsks.every(a => a.table === null) && (await kojo.chat(chat)).json.closed === 'blocked', 'never by whoever reported her')
  r = await kojo.inChat(chat, { do: 'report', reason: 'other', message: null })
  check(r.json.closed === 'reported' && r.json.hidden === false && (await ama.look()).json.why === null, 'reported again by the same guest after it came to nothing: it waits to be read, and hides nobody')
  const [more] = await q('SELECT id FROM around_report WHERE ask_id = $1 AND outcome IS NULL', [chat])
  r = await admin('GET', `${REPORTS}/${more.id}`)
  check(r.json.others === 1 && r.json.hides === false && r.json.hidden === false, 'and whoever reads it sees that, and how many others there are')
  await withTwoStep(db, adminEmail, () => admin('POST', `${REPORTS}/${more.id}`, { outcome: 'back', note: 'The same again' }))

  console.log('== who sits beside whom')
  // Kojo has blocked Ama: neither can take a seat at a table where the other sits
  const host3 = await trip('Hostess')
  await host3.on()
  await host3.act({ do: 'open', stop: (await host3.look()).json.stops[0].id, up: 'early-hike', seats: 3 })
  const hers = (await host3.look()).json.myTables[0].id
  await kojo.act({ do: 'ask', table: hers })
  await host3.act({ do: 'answer', ask: (await host3.look()).json.myTables[0].asks[0].id, yes: true })
  check(!ama.up((await ama.look()).json, 'early-hike').tables.some(k => k.id === hers) && (await ama.act({ do: 'ask', table: hers })).status === 409 && third.up((await third.look()).json, 'early-hike').tables.some(k => k.id === hers), 'a table where someone I am kept apart from sits is not offered to me, and is to others')
  // Said yes, then the seat given back and asked for again: the chat, and the way to report it, stay
  const kj = (await host3.look()).json.chats[0].id
  await kojo.act({ do: 'withdraw', ask: kj })
  await kojo.act({ do: 'ask', table: hers })
  r = await host3.chat(kj)
  check(r.status === 200 && r.json.closed === 'seat' && (await host3.look()).json.chats.length === 1, 'giving the seat back and asking again takes no chat away')
  await host3.act({ do: 'answer', ask: kj, yes: true })
  check((await host3.chat(kj)).json.open === true, 'a new yes opens it again')
  // Someone whose ask waits, and whose trip is then cancelled, no longer keeps the next ask quiet
  const gone1 = await trip('Gone')
  await gone1.on()
  await joinsAt(gone1, hers)
  await q(`UPDATE booking SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [gone1.id])
  const next = await joinsAt(third, hers)
  check((await waitFor(() => newsOf(next), x => x.length > 0, { ceilingMs: 30_000 })).some(m => m.booking_id === host3.id), 'an ask from somebody who has gone doesn\'t keep the next one quiet')
  await third.act({ do: 'withdraw', ask: next })
  await host3.act({ do: 'close', table: hers })
  r = await kojo.chat(kj)
  check(r.json.closed === 'seat' && r.json.about === null && (await kojo.say(kj, 'still on?')).status === 409, 'the table closed: so is its chat, with nothing more of what or when')

  console.log('== a chat ends')
  await joins(third)
  // Ama's own table, newest of what Third asked for
  const late = (await ama.look()).json.myTables[0].asks.find(a => a.who.firstName === 'Third').id
  await ama.act({ do: 'answer', ask: late, yes: true })
  await third.say(late, 'See you there')
  await third.act({ do: 'off' })
  r = await ama.chat(late)
  check(r.json.closed === 'gone' && (await ama.say(late, 'hello?')).status === 409 && r.json.messages.length === 1, 'they turned it off: it reads as a block does, and what was said can still be read')
  await q(`UPDATE booking SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [ama.id])
  r = await own(ama)
  check((await ama.chat(late)).json.closed === 'mine' && r.around?.on === false && r.around.chats === true, 'my own trip cancelled: closed, and the booking still leads to it')
  check((await ama.inChat(late, { do: 'report', reason: 'uncomfortable', message: null })).json?.closed === 'reported', 'and it can still be reported')
  // Old enough to forget, but for the report nobody has read
  await q('UPDATE booking SET on_date = current_date - 60 WHERE id = ANY($1)', [[ama.id, third.id, kojo.id]])
  const boss2 = new PgBoss({ connectionString: url, supervise: false, schedule: false })
  await boss2.start()
  await runJob(db, boss2, 'around.forget')
  const messages = async ask => (await q('SELECT count(*)::int AS n FROM around_message WHERE ask_id = $1', [ask]))[0].n
  check(await messages(late) === 1, 'the nightly forgetting leaves a chat that a report waits on')
  const [waiting] = await q('SELECT id FROM around_report WHERE ask_id = $1 AND outcome IS NULL', [late])
  await admin('GET', `${REPORTS}/${waiting.id}`)
  await withTwoStep(db, adminEmail, () => admin('POST', `${REPORTS}/${waiting.id}`, { outcome: 'back', note: 'Nothing in it' }))
  const kojoCopy = await withTwoStep(db, adminEmail, () => admin('POST', '/api/admin/guests/export', { q: kojo.phone }))
  check(kojoCopy.json?.bookings?.[0]?.peopleAround?.[0]?.blockedSomeoneAt?.length === 1 && !JSON.stringify(kojoCopy.json).includes('Ama'), 'and that they blocked someone, without who')
  const mineToo = await withTwoStep(db, adminEmail, () => admin('POST', '/api/admin/guests/export', { q: third.phone }))
  check(JSON.stringify(mineToo.json).includes('See you there') && !/uncomfortable|Ama/.test(JSON.stringify(mineToo.json)), 'a guest\'s own copy has what they wrote, and not that somebody reported them')
  await runJob(db, boss2, 'around.forget')
  await boss2.stop({ graceful: false })
  // Forgotten since: the bookings no longer say who they were, and the block still does
  const [b1] = await q('SELECT by_keys AS a, about_keys AS b FROM around_block WHERE by_person_id = (SELECT id FROM around_person WHERE booking_id = $1)', [kojo.id])
  check(b1.a.includes(keyOf(kojo.phone)) && b1.b.includes(keyOf(ama.phone)) && !JSON.stringify(b1).includes(ama.phone.slice(-7)), 'a block is held by keyed hashes, so it outlasts the bookings it came from')
  check(await messages(late) === 0 && await messages(chat) === 0 && (await q('SELECT outcome FROM around_report WHERE id = $1', [reports[0].id]))[0]?.outcome === 'back', 'once it is read they go, both sides\' words, and what became of the report stays')

  console.log('== what goes, and what never went out')
  // What people asking were ever sent, their own stops left out (they booked the same walk themselves)
  const sent = x => x.got.map((g) => { try { return JSON.stringify({ ...JSON.parse(g), stops: [], myTables: [] }) }
    catch { return g } }).join('\n')
  for (const x of [outOne, yaa]) {
    const leaked = exact.filter(w => sent(x).includes(w))
    check(sent(x).includes('Early hike') && !leaked.length, `${x === yaa ? 'someone left waiting' : 'someone told not this time'}: not one answer said what, when, with whom, the price or where${leaked.length ? ` (${leaked.join(', ')})` : ''}`)
  }
  const refused = await withTwoStep(db, adminEmail, () => admin('POST', '/api/admin/guests/export', { q: outOne.phone }))
  const theirAsks = refused.json?.bookings?.flatMap(b => b.peopleAround.flatMap(p => p.asked)) ?? []
  check(theirAsks.length > 0 && theirAsks.every(a => a.answer === 'yes' || a.what === 'Early hike'), `nor does their own copy of what we hold (${JSON.stringify(theirAsks.map(a => [a.answer, a.what]))})`)
  const copy = await withTwoStep(db, adminEmail, () => admin('POST', '/api/admin/guests/export', { q: esi.phone }))
  check(copy.status === 200 && JSON.stringify(copy.json).includes('saidOver18At') && !JSON.stringify(copy.json).match(/Dela|Kofi|Yaa/), 'a guest\'s own copy has what they turned on, and nobody else')
  await q('UPDATE booking SET on_date = current_date - 40 WHERE id = $1', [esi.id])
  const boss = new PgBoss({ connectionString: url, supervise: false, schedule: false })
  await boss.start()
  await runJob(db, boss, 'around.forget')
  await boss.stop({ graceful: false })
  const [gone] = await q(`SELECT first_name AS n, ups::text AS u, adult_version AS v, (SELECT count(*)::int FROM around_table t WHERE t.person_id = p.id) AS tables FROM around_person p WHERE booking_id = $1`, [esi.id])
  check(gone.n === '' && gone.u === '[]' && gone.tables === 0 && gone.v === ADULT, `a month after the trip: no name, nothing they were up for, no tables; the yes stays (${JSON.stringify(gone)})`)
  await q(`UPDATE booking SET on_date = current_date - 40, status = 'completed' WHERE id = $1`, [yaa.id])
  await q('UPDATE booking_line SET on_date = current_date - 38 WHERE booking_id = $1', [yaa.id])
  r = await withTwoStep(db, adminEmail, async () => await admin('POST', '/api/admin/guests/forget', { q: yaa.phone, expect: { bookings: 1, signups: 0 } }))
  const [asked] = await q(`SELECT first_name AS n, (SELECT count(*)::int FROM around_ask a WHERE a.person_id = p.id) AS asks FROM around_person p WHERE booking_id = $1`, [yaa.id])
  check(asked.n === '' && asked.asks === 0, `forgotten on request: the same (${r.status} ${r.status === 200 ? '' : r.text.slice(0, 160)}${JSON.stringify(asked)})`)

  const everybody = [esi, dela, kofi, yaa, far, later, ama, kojo, lookOn, third, host3]
  for (const me of everybody) {
    const all = me.got.join('\n')
    const theirs = everybody.filter(x => x !== me).flatMap(x => [x.code, x.phone, x.id])
    const leaked = [SURNAME, 'secretmark kitchen', 'at home', 'lodge', ...theirs].filter(w => all.includes(w))
    // My own page names my own supper nowhere either: it can't be a table
    check(me.got.length > 2 && !leaked.length, `${me.name}: ${me.got.length} answers, none with a surname, a number, another booking or a place to stay${leaked.length ? ` (${leaked.join(', ')})` : ''}`)
  }
  const audit = await q(`SELECT details FROM audit_log WHERE created_at > now() - interval '15 minutes' AND (details LIKE '%Esi%' OR details LIKE '%Kojo%' OR details LIKE '%First time up%')`)
  check(!audit.length, 'the audit log has nobody\'s name')
  if (process.env.SERVER_LOG && existsSync(process.env.SERVER_LOG)) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(!log.includes(SURNAME) && !everybody.some(x => log.includes(x.phone)) && !log.includes('First time up there'), 'nor has the server log')
  }

  if (process.env.KEEP_AROUND) {
    const keep = [await trip('Adwoa', undefined, { theme: 'anniversary-or-birthday' }), await trip('Kwesi'), await trip('Mansa'), await trip('Fiifi'), await trip('Akua')]
    for (const k of keep.slice(1)) await k.on(k.name === 'Kwesi' ? ['early-hike', 'dinner-out'] : ['early-hike', 'lake-day'])
    made.codes = made.codes.filter(c => !keep.some(k => k.code === c))
    made.products = made.products.slice(1)
    was = { ...((await admin('GET', RULES)).json.settings) }
    // A chat between two of them, for its page's own Lighthouse
    const [, one, two, other3] = keep
    await two.act({ do: 'open', stop: (await two.look()).json.stops[0].id, up: 'early-hike', seats: 1 })
    await other3.act({ do: 'ask', table: (await two.look()).json.myTables[0].id })
    const talk = (await other3.look()).json.myAsks[0].id
    await two.act({ do: 'answer', ask: talk, yes: true })
    for (const [x, t] of [[two, 'Hi! Are you doing the walk on Sunday too?'], [other3, 'Yes, first time. Shall we go up together?'], [two, 'Love that. My number is 0245550199']]) await x.say(talk, t)
    writeFileSync('.around-page', `/around/${one.code}?token=${encodeURIComponent(one.token)} /around/${other3.code}/chat/${talk}?token=${encodeURIComponent(other3.token)}`)
    writeFileSync('.around-keep', JSON.stringify({ walk: WALK, trips: keep.map(k => ({ name: k.name, code: k.code, token: k.token })) }))
  }
}
catch (e) {
  check(false, `the check ran to its end: ${e.stack ?? e}`)
}
finally {
  if (made.codes.length) {
    const ids = (await q('SELECT id FROM booking WHERE code = ANY($1)', [made.codes])).map(b => b.id)
    for (const t of ['booking_note', 'message_log', 'booking_payment', 'booking_payer', 'slot_hold', 'booking_line']) await q(`DELETE FROM ${t} WHERE booking_id = ANY($1)`, [ids]).catch(() => {})
    await q('DELETE FROM booking WHERE id = ANY($1)', [ids]).catch(e => console.log(`left some bookings: ${e.message}`))
  }
  if (made.group) await q('DELETE FROM group_plan WHERE id = $1', [made.group]).catch(() => {})
  if (made.products.length) await q('DELETE FROM product WHERE id = ANY($1)', [made.products]).catch(e => console.log(`left a product: ${e.message}`))
  if (was) await q(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.people-around'`, [was])
  else await q(`DELETE FROM platform_setting WHERE key = 'rules.people-around'`)
  if (hostWas) await q('DELETE FROM platform_setting WHERE key = $1', [hostWas.key])
  if (hostWas?.value) await q('INSERT INTO platform_setting (key, value) VALUES ($1, $2)', [hostWas.key, hostWas.value])
  await db.end()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nPeople around behaves')
process.exit(failures.length ? 1 : 0)
