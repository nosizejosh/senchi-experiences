#!/usr/bin/env node
/**
 * Airbnb, Booking.com and other channels' calendars (#65, D316), against a
 * running server, its database, a stand-in Paystack (scripts/lib) and a
 * stand-in channel on NUXT_CHANNEL_TEST_BASE (localhost only). A suite with
 * a studio, and a room of its own, made for this run:
 *
 * - who may connect one, and which links are refused;
 * - a night taken there is full everywhere here, the suite with its studio's;
 *   a date closed by hand closes that stay alone;
 * - a guest can't book a night sold there a moment ago;
 * - our calendar: dates only, never the channel's own nights, a wrong or
 *   replaced link refused;
 * - our own nights coming back are not counted, and open again when the
 *   booking here is cancelled;
 * - a calendar that fails, is cut short or isn't one frees nothing;
 * - nights sold twice are found whatever sold them, told once, and closed;
 * - the calendar page's data (#145) shows every party on its nights, a night
 *   sold twice as two rows, and no echo, contact detail or link;
 * - the channel's link is never shown, logged or audited.
 *
 * Usage: node scripts/channel-check.mjs http://localhost:3000
 * Needs the same variables and seeds as scripts/quote-check.mjs, and
 * NUXT_CHANNEL_TEST_BASE here and on the server; SERVER_LOG to read its log.
 * Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, fakePaystack, handled, inDays, notify, person, sleep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_CHANNEL_TEST_BASE: channelBase } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword || !channelBase?.startsWith('http://localhost:')) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD and NUXT_CHANNEL_TEST_BASE (localhost) must be set')
  process.exit(2)
}

const { check, failures } = checker()
const same = (got, want, label) => check(JSON.stringify(got) === JSON.stringify(want), `${label} (${JSON.stringify(got)}${JSON.stringify(got) === JSON.stringify(want) ? '' : `, want ${JSON.stringify(want)}`})`)
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const boss = new PgBoss({ connectionString: url, schema: 'pgboss', max: 1, supervise: false, schedule: false, migrate: false })
await boss.start()
const one = async (q, v) => (await db.query(q, v)).rows[0]
const admin = person(H)
const guest = person(H)
const RUN = randomUUID().slice(0, 6)
const ROOM = `test-channel-room-${RUN}`
const SUITE = `test-channel-suite-${RUN}`
const STUDIO = `test-channel-studio-${RUN}`
const THEME = 'stay-by-the-volta'
const SECRET = `s3cr3t${RUN}`
const codes = new Set()
const eventKeys = []
const ids = {}

let ip = 0
const from = () => `10.78.${Math.floor(++ip / 250)}.${ip % 250 + 1}`
const compact = iso => iso.replaceAll('-', '')
const plus = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The stand-in channel: each calendar's events ({ on, nights, words }) or a way to fail */
const calendars = new Map()
const asked = []
const channel = createServer((req, res) => {
  const name = /^\/([a-z]+)\.ics/.exec(req.url)?.[1]
  asked.push(name)
  const c = calendars.get(name)
  if (!c || c === 404) { res.writeHead(404); return res.end() }
  if (c === 500) { res.writeHead(500); return res.end() }
  if (typeof c === 'string' && c.startsWith('to:')) { res.writeHead(302, { location: c.slice(3) }); return res.end() }
  if (c === 'page') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><title>Sign in</title>') }
  const text = ['BEGIN:VCALENDAR', 'PRODID:-//Stand-in//EN', ...(Array.isArray(c) ? c : c.cut).flatMap(e => ['BEGIN:VEVENT', `DTSTART;VALUE=DATE:${compact(e.on)}`, `DTEND;VALUE=DATE:${compact(plus(e.on, e.nights ?? 1))}`, `UID:${e.on}@standin`, `SUMMARY:${e.words}`, 'DESCRIPTION:Phone Number (Last 4 Digits): 4417', 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n')
  res.writeHead(200, { 'content-type': 'text/calendar' })
  res.end(Array.isArray(c) ? text : text.slice(0, text.length - 40))
})
await new Promise(ok => channel.listen(Number(new URL(channelBase).port), ok))
const linkOf = name => `${channelBase}/${name}.ics?s=${SECRET}`

async function book(stops, date, nights = 1, guests = 2, theme = THEME) {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact: { name: 'Channel check guest', email: `channel-check-${++ip}@example.com` }, acceptTerms: true, theme, date, nights, guests, stops }, from())
  if (r.json?.code) codes.add(r.json.code)
  return r
}
async function pay(b) {
  const c = (await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, from())).json
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.reference, { amount: c.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.reference, amount: c.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  const ev = await handled(db, `charge.success:${id}`)
  if (!/confirmed|paid/.test(ev?.note ?? '')) throw new Error(`not booked: ${ev?.note}`)
}
/** As a cancellation gives the places back */
async function cancel(b) {
  await db.query(`UPDATE slot SET booked = booked - h.quantity FROM hold h WHERE h.slot_id = slot.id AND h.status = 'converted' AND h.booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])
  await db.query(`UPDATE hold SET status = 'released' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])
  await db.query(`UPDATE booking SET status = 'cancelled' WHERE code = $1`, [b.code])
}
const nightOf = async (slug, date) => (await guest('POST', '/api/plan/quote', { theme: THEME, date, guests: 2, nights: 1, stops: [slug] }, from())).json?.lines?.[0]?.availability
const nightsOf = async (slug, dates) => Promise.all(dates.map(d => nightOf(slug, d)))
const channels = (slug, who = admin) => who('GET', `/api/host/senchi/products/${ids[slug]}/channels`)
const feed = async (slug, name) => (await channels(slug)).json?.feeds.find(f => f.channel === name)
const patch = (slug, id, body) => admin('PATCH', `/api/host/senchi/products/${ids[slug]}/channels/${id}`, body)
async function read(slug, name) {
  const f = await feed(slug, name)
  const r = await patch(slug, f.id, { read: true })
  if (r.status !== 200) throw new Error(`read returned ${r.status}`)
}
/** What a channel gets when it reads ours: status, headers and the nights in it */
async function ours(link, person = false) {
  const res = await new Promise((ok, no) => request(link.replace(/^https?:\/\/[^/]+/, H), { headers: { 'x-forwarded-for': from(), ...(person ? { 'sec-fetch-mode': 'navigate' } : {}) } }, async (m) => {
    let body = ''
    for await (const c of m) body += c
    ok({ status: m.statusCode, headers: new Headers(m.headers), text: async () => body })
  }).on('error', no).end())
  const text = await res.text()
  const nights = new Set()
  for (const m of text.matchAll(/DTSTART;VALUE=DATE:(\d{8})\r\nDTEND;VALUE=DATE:(\d{8})/g)) {
    const iso = s => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`
    for (let d = iso(m[1]); d < iso(m[2]); d = plus(d, 1)) nights.add(d)
  }
  return { status: res.status, type: res.headers.get('content-type'), robots: res.headers.get('x-robots-tag'), text, has: d => nights.has(d) }
}
async function job() {
  const id = await boss.send('channels.sync', {})
  for (let i = 0; i < 80; i++) {
    const state = (await one(`SELECT state FROM pgboss.job WHERE id = $1`, [id]))?.state
    if (state === 'completed') return
    if (state === 'failed') throw new Error('the job failed')
    await sleep(500)
  }
  throw new Error('the job did not run')
}

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = await one(`SELECT id FROM organization WHERE slug = 'senchi'`)
  const make = async (slug, name, price, sleeps, kind = 'stay_night', basis = 'night', rooms = 1) => {
    const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on, rate_is_estimate, part_of_product_id)
      VALUES (gen_random_uuid(), $1, $1, $2, $3, $4, $5, 50000, $6, $7, 'instant', 'published', true, true, current_date, false, $8) RETURNING id`, [host.id, slug, kind, name, basis, price, sleeps, slug === STUDIO ? ids[SUITE] : null])
    if (rooms) await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{14:00}', $3, current_date)`, [host.id, id, rooms])
    ids[slug] = id
  }
  await make(ROOM, 'Channel check room', 60000, 2)
  await make(SUITE, 'Channel check suite', 90000, 4)
  await make(STUDIO, 'Channel check studio', 50000, 2)
  await make(`test-channel-meal-${RUN}`, 'Channel check meal', 5000, 4, 'meal', 'per_person')
  await make(`test-channel-many-${RUN}`, 'Channel check rooms', 60000, 2, 'stay_night', 'night', 3)
  await make(`test-channel-none-${RUN}`, 'Channel check no schedule', 60000, 2, 'stay_night', 'night', 0)
  const add = (slug, body, who = admin) => who('POST', `/api/host/senchi/products/${ids[slug]}/channels`, body)

  console.log('== connecting one')
  const D = inDays(70)
  calendars.set('roomair', [{ on: D, nights: 2, words: 'Reserved' }, { on: plus(D, 4), words: 'Airbnb (Not available)' }])
  const anon = person(H)
  same([(await channels(ROOM, anon)).status, (await add(ROOM, { channel: 'airbnb', importUrl: linkOf('roomair') }, anon)).status], [401, 401], 'signed out: refused')
  for (const [body, why, says] of [
    [{ channel: 'airbnb', importUrl: 'https://example.com/a.ics' }, 'not Airbnb\'s site'],
    [{ channel: 'booking', importUrl: 'https://www.airbnb.com/calendar/ical/1.ics' }, 'Airbnb\'s link as Booking.com\'s'],
    [{ channel: 'other', name: 'X', importUrl: 'http://example.com/a.ics' }, 'not https'],
    [{ channel: 'other', name: 'X', importUrl: 'https://169.254.169.254/latest' }, 'an address, not a website'],
    [{ channel: 'other', name: 'X', importUrl: 'https://senchi.example.com/api/calendar/x.ics' }, 'our own calendar', /our calendar's link/],
    [{ channel: 'other', importUrl: 'https://example.com/a.ics' }, 'no name'],
    [{ channel: 'vrbo', importUrl: linkOf('roomair') }, 'a channel we don\'t know']
  ]) {
    r = await add(ROOM, body)
    check(r.status === 400 && (!says || says.test(r.text)), `refused: ${why} (${r.status} ${(r.message ?? r.json?.statusMessage ?? '').slice(0, 60)})`)
  }
  same([(await add(`test-channel-meal-${RUN}`, { channel: 'airbnb', importUrl: linkOf('roomair') })).status, (await add(`test-channel-many-${RUN}`, { channel: 'airbnb', importUrl: linkOf('roomair') })).status, (await add(`test-channel-none-${RUN}`, { channel: 'airbnb', importUrl: linkOf('roomair') })).status], [409, 409, 409], 'not a meal, a stay of three rooms, or one with no schedule')
  same(await one(`SELECT count(*)::int AS n FROM channel_feed WHERE organization_id = $1 AND import_url LIKE '%' || $2 || '%'`, [host.id, SECRET]), { n: 0 }, 'nothing kept so far')
  r = await add(ROOM, { channel: 'airbnb', importUrl: linkOf('roomair') })
  check(r.status === 200, `Airbnb connected (${r.status} ${r.text.slice(0, 90)})`)
  r = await add(ROOM, { channel: 'airbnb', importUrl: linkOf('other') })
  check(r.status === 409, `one Airbnb listing a stay (${r.status})`)
  r = await add(STUDIO, { channel: 'airbnb', importUrl: linkOf('roomair') })
  check(r.status === 409, `the same link on another stay: refused (${r.status})`)
  let list = await channels(ROOM)
  let f = list.json.feeds[0]
  same([f.name, f.site, f.nights, f.lastError, f.exportedAt], ['Airbnb', 'localhost', 3, null, null], 'read at once: three nights taken there')
  check(!list.text.includes(SECRET) && /\/api\/calendar\/[\w.-]+\.ics$/.test(f.ourLink), 'its link isn\'t sent back, ours is')

  console.log('== taken there, full here')
  same(await nightsOf(ROOM, [D, plus(D, 1), plus(D, 2), plus(D, 4)]), ['full', 'full', 'open', 'full'], 'two nights booked and one closed on Airbnb')
  r = await guest('GET', `/api/v1/availability?product=${ROOM}&date=${D}&guests=2&nights=1`, undefined, from())
  check(/full/.test(JSON.stringify(r.json?.days?.[0] ?? {})), 'and in the public API')
  r = await book([ROOM], plus(D, 1), 2)
  check(r.status === 409, `nor can it be booked (${r.status})`)
  calendars.set('studioair', [{ on: D, words: 'Reserved' }, { on: plus(D, 1), words: 'Airbnb (Not available)' }])
  await add(STUDIO, { channel: 'airbnb', importUrl: linkOf('studioair') })
  same([await nightsOf(STUDIO, [D, plus(D, 1), plus(D, 2)]), await nightsOf(SUITE, [D, plus(D, 1), plus(D, 2)])], [['full', 'full', 'open'], ['full', 'open', 'open']], 'the studio booked there takes the suite; closed there by hand, only the studio')
  await patch(STUDIO, (await feed(STUDIO, 'airbnb')).id, { closedCounts: false })
  same(await nightsOf(STUDIO, [D, plus(D, 1)]), ['full', 'open'], 'dates closed by hand can be left out')

  console.log('== sold there a moment ago')
  calendars.set('roomair', [{ on: D, nights: 2, words: 'Reserved' }, { on: plus(D, 6), words: 'Reserved' }])
  same(await nightOf(ROOM, plus(D, 6)), 'open', 'not read yet: it still looks open')
  await db.query(`UPDATE channel_feed SET last_read_at = now() - interval '6 minutes' WHERE id = $1`, [f.id])
  r = await book([ROOM], plus(D, 6))
  check(r.status === 409, `booking it reads Airbnb first, and says no (${r.status})`)
  await db.query(`UPDATE channel_feed SET last_read_at = now() - interval '2 minutes' WHERE id = $1`, [f.id])
  const reads = asked.length
  const B1 = plus(D, 8)
  r = await book([ROOM], B1)
  const b1 = r.json
  same([r.status, asked.length - reads], [201, 0], 'one read two minutes ago isn\'t read again')
  same(await nightOf(ROOM, plus(D, 4)), 'open', 'the date opened again on Airbnb is open here')

  console.log('== our calendar, for Airbnb')
  let cal = await ours(f.ourLink, true)
  same([cal.status, cal.has(inDays(0)), (await feed(ROOM, 'airbnb')).exportedAt, (await one(`SELECT count(*)::int AS n FROM channel_served WHERE feed_id = $1`, [f.id])).n], [200, true, null, 0], 'opened in a browser it shows, and isn\'t taken for Airbnb reading it')
  cal = await ours(f.ourLink)
  same([cal.status, cal.type, cal.robots], [200, 'text/calendar; charset=utf-8', 'noindex, nofollow'], 'a calendar, never indexed')
  same([cal.has(inDays(0)), cal.has(inDays(1)), cal.has(B1), cal.has(D)], [true, false, false, false], 'tonight is kept back; a guest still paying and Airbnb\'s own nights are not in it')
  await pay(b1)
  cal = await ours(f.ourLink)
  same([cal.has(B1), cal.has(plus(B1, 1))], [true, false], 'once paid, the night is')
  check(!cal.text.includes(b1.code) && !/Channel check|guest/i.test(cal.text) && !cal.text.includes(SECRET), 'dates only: no code, name or link')
  same([(await ours(f.ourLink.replace(/.\.ics$/, m => `${m[0] === 'A' ? 'B' : 'A'}.ics`))).status, (await ours(f.ourLink.replace(/\.1\./, '.2.'))).status, (await ours(`${H}/api/calendar/x.ics`)).status], [404, 404, 404], 'a changed link: not found')
  const studioLink = (await feed(STUDIO, 'airbnb')).ourLink
  const B2 = plus(D, 10)
  const suiteBooked = (await book([SUITE], B2)).json
  await pay(suiteBooked)
  same((await ours(studioLink)).has(B2), true, 'the suite sold here closes the studio there')
  await db.query(`INSERT INTO schedule_exception (id, organization_id, product_id, on_date, closed) VALUES (gen_random_uuid(), $1, $2, $3, true)`, [host.id, ids[STUDIO], plus(D, 12)])
  same((await ours(studioLink)).has(plus(D, 12)), true, 'as does closing it here')

  console.log('== our own nights coming back')
  calendars.set('roombooking', [{ on: plus(D, 14), words: 'CLOSED - Not available' }])
  await add(ROOM, { channel: 'booking', importUrl: linkOf('roombooking') })
  const bk = await feed(ROOM, 'booking')
  same((await ours(bk.ourLink)).has(D), true, 'Booking.com is told of Airbnb\'s booking')
  same((await ours(f.ourLink)).has(plus(D, 14)), true, 'and Airbnb of Booking.com\'s closed night')
  // Booking.com closes what we told it, and its own calendar says so
  calendars.set('roombooking', [plus(D, 14), D, plus(D, 1), plus(D, 6), B1].map(on => ({ on, words: 'CLOSED - Not available' })))
  await read(ROOM, 'booking')
  await job()
  same((await channels(ROOM)).json.clashes, [], 'its echo of our nights isn\'t a second booking')
  await cancel(b1)
  same(await nightOf(ROOM, B1), 'open', 'the booking here is cancelled: its night is open here at once, though Booking.com still shows it closed')
  await ours(bk.ourLink)
  same(await nightOf(ROOM, B1), 'open', 'and still once Booking.com has read ours')
  const again = (await book([ROOM], B1)).json
  await pay(again)
  await ours(bk.ourLink)
  await job()
  same((await channels(ROOM)).json.clashes, [], 'booked here again while Booking.com still shows the old closed date: no clash')
  await cancel(again)
  await ours(bk.ourLink)
  calendars.set('roombooking', [plus(D, 14), D, plus(D, 1), plus(D, 6)].map(on => ({ on, words: 'CLOSED - Not available' })))
  await read(ROOM, 'booking')
  calendars.set('roombooking', [plus(D, 14), D, plus(D, 1), plus(D, 6), B1].map(on => ({ on, words: 'CLOSED - Not available' })))
  await read(ROOM, 'booking')
  same(await nightOf(ROOM, B1), 'full', 'opened there and then sold there: theirs, not our echo')
  // Freed here, and sold there before we next read: the night never left their calendar
  const B3 = plus(D, 16)
  const b3 = (await book([ROOM], B3)).json
  await pay(b3)
  await ours(bk.ourLink)
  calendars.set('roombooking', [plus(D, 14), D, plus(D, 1), plus(D, 6), B1, B3].map(on => ({ on, words: 'CLOSED - Not available' })))
  await read(ROOM, 'booking')
  await cancel(b3)
  await ours(bk.ourLink)
  same(await nightOf(ROOM, B3), 'open', 'just freed: theirs is given ten minutes to catch up')
  await db.query(`UPDATE channel_served SET dropped_at = now() - interval '11 minutes', first_served_at = first_served_at - interval '1 hour' WHERE feed_id = $1 AND on_date = $2`, [bk.id, B3])
  await db.query(`UPDATE channel_night SET first_seen_at = first_seen_at - interval '30 minutes' WHERE feed_id = $1 AND on_date = $2`, [bk.id, B3])
  await db.query(`UPDATE channel_feed SET last_read_at = now() - interval '6 minutes' WHERE id = $1`, [bk.id])
  r = await book([ROOM], B3)
  check(r.status === 409, `still there ten minutes on: read before booking, and taken as sold there (${r.status})`)
  // Airbnb's booking on a night we also told it was taken is cancelled there: what stays closed is our own block
  await db.query(`UPDATE channel_feed SET last_read_at = now() - interval '1 minute' WHERE id = $1`, [f.id])
  calendars.set('roomair', [{ on: B1, words: 'Reserved' }, { on: plus(D, 6), words: 'Reserved' }])
  await read(ROOM, 'airbnb')
  await ours(f.ourLink)
  calendars.set('roomair', [{ on: B1, words: 'Airbnb (Not available)' }, { on: plus(D, 6), words: 'Reserved' }])
  await read(ROOM, 'airbnb')
  calendars.set('roombooking', [plus(D, 14), D, plus(D, 1), plus(D, 6)].map(on => ({ on, words: 'CLOSED - Not available' })))
  await read(ROOM, 'booking')
  same(await nightOf(ROOM, B1), 'open', 'a booking cancelled on Airbnb, closed there only because we said so: open')
  calendars.set('roomair', [{ on: plus(D, 6), words: 'Reserved' }])
  await read(ROOM, 'airbnb')
  same((await ours(bk.ourLink)).has(D), false, 'cancelled on Airbnb: Booking.com is told it is free')
  same(await nightOf(ROOM, D), 'open', 'and it is open here')

  console.log('== a calendar that can\'t be read')
  for (const [bad, why] of [[404, /no longer works/], [500, /error \(500\)/], ['page', /doesn't lead to a calendar/], [{ cut: [{ on: plus(D, 6), words: 'Reserved' }] }, /cut short|never ends/], ['to:https://example.com/a.ics', /isn't the channel's own/], [`to:${channelBase}/roomair.ics`, /round in circles/]]) {
    calendars.set('roomair', bad)
    await read(ROOM, 'airbnb')
    const x = await feed(ROOM, 'airbnb')
    check(why.test(x.lastError ?? '') && x.nights === 1 && await nightOf(ROOM, plus(D, 6)) === 'full', `${typeof bad === 'object' ? 'cut short' : String(bad).slice(0, 30)}: said so, and its nights stand ("${x.lastError}")`)
  }
  await db.query(`UPDATE channel_feed SET last_read_at = now() - interval '7 hours' WHERE id = $1`, [f.id])
  await job()
  check((await one(`SELECT alerted_at FROM channel_feed WHERE id = $1`, [f.id])).alerted_at != null, 'after six hours the host is told')
  calendars.set('roomair', [{ on: plus(D, 6), words: 'Reserved' }])
  await read(ROOM, 'airbnb')
  same([(await feed(ROOM, 'airbnb')).lastError, (await one(`SELECT alerted_at FROM channel_feed WHERE id = $1`, [f.id])).alerted_at], [null, null], 'read again: all clear')

  console.log('== nights sold twice')
  // Sold there after our last read and before it read ours: the read before we answer finds it as theirs
  const C = plus(D, 20)
  const c1 = (await book([ROOM], C)).json
  await pay(c1)
  calendars.set('roombooking', [plus(D, 14), C].map(on => ({ on, words: 'CLOSED - Not available' })))
  await db.query(`UPDATE channel_feed SET last_read_at = now() - interval '5 minutes' WHERE id = $1`, [bk.id])
  same((await ours(bk.ourLink)).has(C), true, 'Booking.com sold a night just before we told it the night was taken')
  // A quote's price was agreed with the guest, so paying it takes the night whoever has it (D314)
  const Q = plus(D, 24)
  const q = (await book([SUITE], Q, 1, 4, 'team-day-out')).json
  await admin('POST', `/api/host/senchi/bookings/${q.code}/quote`, { lines: [{ product: SUITE, amountPesewas: 50000, reason: 'Channel check price' }], validUntil: inDays(5) })
  const q1 = (await book([STUDIO], Q)).json
  await pay(q1)
  await pay(q)
  await job()
  list = (await channels(ROOM)).json.clashes
  same(list.map(c => [c.onDate, c.parties.map(p => p.code ?? p.channelName)]), [[C, [c1.code, 'Booking.com']]], 'the booking here and Booking.com\'s')
  const suiteClash = (await channels(STUDIO)).json.clashes
  same(suiteClash.map(c => [c.onDate, c.parties.map(p => p.code).sort()]), [[Q, [q.code, q1.code].sort()]], 'a paid quote for the suite and a studio booking, on the studio\'s page too')
  console.log('== one calendar for every channel (#145)')
  r = await admin('GET', `/api/host/senchi/calendar?from=${D}&days=28`)
  const row = slug => r.json?.stays.find(s => s.id === ids[slug])
  const line = slug => row(slug)?.rows.map(cells => cells.filter(c => c.span || (c.state && c.state !== 'open')).map(c => `${c.from.slice(8)}+${c.nights} ${c.span ? `${c.span.code ?? c.span.label}${c.span.kind ? ` ${c.span.kind}` : ''}` : c.state}`).join(', '))
  const d = n => plus(D, n).slice(8)
  same(line(ROOM), [`${d(6)}+1 Airbnb booking, ${d(14)}+1 Booking.com unclear, ${d(20)}+1 ${c1.code}`, `${d(20)}+1 Booking.com unclear`], 'the room: Airbnb, Booking.com, and the night sold twice on two rows')
  same(line(SUITE), [`${d(0)}+1 shared, ${d(10)}+1 ${suiteBooked.code}, ${d(24)}+1 ${q.code}`], 'the suite: its own bookings, and the night its studio is sold')
  same(line(STUDIO), [`${d(0)}+1 Airbnb booking, ${d(10)}+1 shared, ${d(12)}+1 closed, ${d(24)}+1 ${q1.code}`], 'the studio: Airbnb\'s booking, the night the suite is sold, a date closed here; not the date closed on Airbnb that is still on sale here')
  await patch(STUDIO, (await feed(STUDIO, 'airbnb')).id, { closedCounts: true })
  r = await admin('GET', `/api/host/senchi/calendar?from=${D}&days=28`)
  check(line(STUDIO)[0].includes(`${d(1)}+1 Airbnb closed`), 'and that date too once it counts')
  await book([ROOM], plus(D, 40), 5)
  const cut = (await admin('GET', `/api/host/senchi/calendar?from=${plus(D, 43)}&days=7`)).json.stays.find(s => s.id === ids[ROOM]).rows[0][0]
  same([cut.nights, cut.before, cut.span.from, cut.span.to, cut.span.paying], [2, true, plus(D, 40), plus(D, 45), true], 'a stay seen from its fourth night says its own dates')
  await db.query(`UPDATE product SET status = 'draft' WHERE id = $1`, [ids[SUITE]])
  r = await admin('GET', `/api/host/senchi/calendar?from=${D}&days=28`)
  same(row(SUITE)?.rows[0].filter(c => c.state === 'open').length, 0, 'off sale with bookings kept: listed, and none of its nights look open')
  await db.query(`UPDATE product SET status = 'published' WHERE id = $1`, [ids[SUITE]])
  same(row(STUDIO)?.partOf, ids[SUITE], 'the studio is listed under its suite')
  check(r.json.stays.every(s => s.rows.every(cells => cells.reduce((n, c) => n + c.nights, 0) === 28)), 'every row adds up to the 28 nights shown')
  same(r.json.clashes.filter(c => Object.values(ids).includes(c.productId)).map(c => c.onDate), [C, Q], 'both nights sold twice are listed')
  check(/Channel check guest/.test(r.text) && !/@example\.com|\+233/.test(r.text) && !r.text.includes(SECRET) && !r.text.includes('/api/calendar/'), 'names, never an email, a phone or a calendar link')
  same([(await anon('GET', '/api/host/senchi/calendar')).status, (await admin('GET', '/api/host/senchi/calendar?days=400')).status, (await admin('GET', '/api/host/senchi/calendar?from=soon')).status], [401, 400, 400], 'signed out, too long and not a date: refused')

  console.log('== telling the host')
  const told = await one(`SELECT notified_at, notified_via FROM stay_clash WHERE id = $1`, [list[0].id])
  check(told.notified_at != null && ['email', 'none'].includes(told.notified_via), `the host is told (${told.notified_via})`)
  await job()
  same((await one(`SELECT notified_at FROM stay_clash WHERE id = $1`, [list[0].id])).notified_at, told.notified_at, 'once')
  same((await anon('PATCH', `/api/host/senchi/clashes/${list[0].id}`)).status, 401, 'signed out can\'t mark it')
  r = await admin('PATCH', `/api/host/senchi/clashes/${list[0].id}`)
  same([r.status, (await channels(ROOM)).json.clashes], [200, []], 'dealt with: off the list')
  await job()
  same((await channels(ROOM)).json.clashes, [], 'and stays off')
  await cancel(q1)
  await job()
  check((await one(`SELECT resolved_at FROM stay_clash WHERE id = $1`, [suiteClash[0].id])).resolved_at != null, 'one cancelled: it closes by itself')

  console.log('== another listing on the same calendar')
  // What it had before we ever told it anything is its own, though the old listing was told of the night
  const L = plus(D, 28)
  await pay((await book([ROOM], L)).json)
  await ours(bk.ourLink)
  calendars.set('newlisting', [{ on: L, words: 'CLOSED - Not available' }])
  await patch(ROOM, bk.id, { importUrl: linkOf('newlisting') })
  await job()
  same((await channels(ROOM)).json.clashes.map(c => c.onDate), [L], 'its link changed to another listing, booked that night already: a clash')

  console.log('== a new link, and disconnecting')
  r = await patch(ROOM, f.id, { newLink: true })
  const next = (await feed(ROOM, 'airbnb')).ourLink
  same([r.status, next !== f.ourLink, (await ours(f.ourLink)).status, (await ours(next)).status], [200, true, 404, 200], 'the old link stops, the new one works')
  same(await nightOf(ROOM, plus(D, 6)), 'full', 'Airbnb\'s booking is still counted')
  r = await admin('DELETE', `/api/host/senchi/products/${ids[STUDIO]}/channels/${f.id}`)
  check(r.status === 404, `not through another stay (${r.status})`)
  r = await admin('DELETE', `/api/host/senchi/products/${ids[ROOM]}/channels/${f.id}`)
  same([r.status, (await ours(next)).status, await nightOf(ROOM, plus(D, 6))], [200, 404, 'open'], 'disconnected: our link stops and its nights open')

  console.log('== the channel\'s link and guests stay private')
  const audit = (await db.query(`SELECT action, details FROM audit_log WHERE target_id = ANY($1) AND action LIKE 'channel.%'`, [Object.values(ids)])).rows
  check(audit.length >= 5 && !JSON.stringify(audit).includes(SECRET) && !JSON.stringify(audit).includes(channelBase), `${audit.length} changes audited, none with the link`)
  const kept = JSON.stringify((await db.query(`SELECT * FROM channel_night WHERE organization_id = $1`, [host.id])).rows)
  check(!/4417|Reserved|CLOSED/.test(kept), 'a channel\'s words about its guests are never kept')
  if (process.env.SERVER_LOG) check(!readFileSync(process.env.SERVER_LOG, 'utf8').includes(SECRET), 'nor is the link in the server\'s log')
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const list = [...codes]
  const products = Object.values(ids)
  const feedIds = (await db.query(`SELECT id FROM channel_feed WHERE product_id = ANY($1)`, [products])).rows.map(x => x.id)
  await db.query(`DELETE FROM channel_feed WHERE id = ANY($1)`, [feedIds])
  await db.query(`DELETE FROM stay_clash WHERE product_id = ANY($1)`, [products])
  if (list.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [list])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [list])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [list])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [list])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  await db.query(`DELETE FROM slot WHERE product_id = ANY($1)`, [products])
  await db.query(`UPDATE product SET part_of_product_id = NULL WHERE id = ANY($1)`, [products])
  await db.query(`DELETE FROM product WHERE id = ANY($1)`, [products])
  await boss.stop({ graceful: false })
  await db.end()
  paystack.close()
  channel.close()
}
if (failures.length) {
  console.error(`\n${failures.length} channel check(s) failed`)
  process.exit(1)
}
console.log('\nAll channel checks passed')
