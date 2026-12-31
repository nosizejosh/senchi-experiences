#!/usr/bin/env node
/**
 * The trip on the day end to end (#132, D204 to D207), against a running
 * server, its database and a stand-in Paystack (scripts/lib).
 *
 * A booking with a pick-up and a boat trip, paid, then moved to today:
 * - before the day, the live route says `{ live: false }`; on the day it
 *   gives both stops at their times, the transfer partner's business number,
 *   and no taps yet; a wrong token is 404; the trip card shows the pick-up
 *   at its held departure too (#566);
 * - signed out, a partner's status and contact routes are 401; a member of
 *   the partner reads Today but can't tap (403);
 * - the owner taps On my way with 40 minutes (refused without minutes, with
 *   45, or with a boat's tap on a pick-up: 400), Here, then Undo; the guest
 *   sees each, and the undone one is gone; a second undo is 409;
 * - the lead guest's number: 403 for the boat, 403 outside 2 hours of the
 *   pick-up, then the first name and phone inside it, with one
 *   trip_contact_view row; the number is in no audit row and the server log
 *   never holds it;
 * - the guest checks in at the boat (refused at the pick-up, 409; a body with
 *   a position, 400), can undo it, and checks in again by the phone noticing;
 *   the partner's Today shows "checked_in";
 * - a tap on a stop that isn't today is 409;
 * - share: on gives a /live/<token> path; the family page shows the first
 *   name only, the stops and the headline, and none of: surname, phone,
 *   code, amount; opening counts, ?poll=1 doesn't; the same link comes back;
 *   off stops it at once ("stopped"); on again makes a new link and the old
 *   one stays stopped; a surprise can't be shared (409);
 * - the booking page and the family page render.
 *
 * With KEEP_LIVE=1 it leaves the live booking, its partner and the family
 * link, and writes their pages to .live-page for the axe and Lighthouse
 * steps (CI is thrown away after).
 *
 * Usage: node scripts/trip-companion-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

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
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const admin = person(H)
const anon = person(H)
const suffix = randomUUID().slice(0, 6)
const PSLUG = `live-partner-${suffix}`
const PICKUP = `test-live-pickup-${suffix}`
const BOAT = `test-live-boat-${suffix}`
const GUEST = `Efua Live${suffix}`
const PHONE = '024 000 0013'
const PHONE_E164 = '+233240000013'
const BUSINESS = '+233205550132'
const codes = new Set()
const eventKeys = []
const userIds = []
const productIds = []
let partnerId = null
let ip = 0
const keep = process.env.KEEP_LIVE === '1'
/** System → Reminders' rows this run made, removed after; the admin's two-step sign-in as it was */
const rulesMade = []
let twoStepWas = null

// Times on today's clock (Accra is GMT): the pick-up 5 minutes ago (inside its contact window, not late yet), the boat after it
const pad = n => String(n).padStart(2, '0')
const clockOf = d => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
const today = new Date().toISOString().slice(0, 10)
const startOfDay = Date.parse(`${today}T00:00:00Z`)
const pickupAt = new Date(Math.max(Date.now() - 5 * 60_000, startOfDay))
const boatAt = new Date(Math.min(pickupAt.getTime() + 60 * 60_000, startOfDay + (23 * 60 + 59) * 60_000))
const PICKUP_TIME = clockOf(pickupAt)
const BOAT_TIME = clockOf(boatAt)

async function product(host, pship, slug, kind, name, extra = '') {
  const id = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on${extra ? ', meeting_point, lat, lng' : ''})
    VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, 'per_person', 10000, 13200, 'instant', 'published', true, true, current_date${extra ? ', $7, $8, $9' : ''}) RETURNING id`,
  extra ? [host, partnerId, pship, slug, kind, name, ...extra] : [host, partnerId, pship, slug, kind, name])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, 20, current_date)`, [host, id, [kind === 'transfer' ? '07:00' : '09:00']])
  productIds.push(id)
  return id
}

async function bookAndPay() {
  const r = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: inDays(30), guests: 2, stops: [PICKUP, BOAT], idempotencyKey: randomUUID(), contact: { name: GUEST, phone: PHONE }, acceptTerms: true }, `10.90.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  const b = r.json
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.91.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  return b
}
/** Moves a paid booking to today, at the check's times */
async function toToday(b) {
  await db.query(`UPDATE booking SET on_date = $2 WHERE code = $1`, [b.code, today])
  await db.query(`UPDATE booking_line SET on_date = $2, start_time = CASE WHEN product_slug = $3 THEN $4 ELSE $5 END WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code, today, PICKUP, PICKUP_TIME, BOAT_TIME])
}
const lineId = async (b, slug) => (await db.query(`SELECT l.id FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.product_slug = $2`, [b.code, slug])).rows[0].id
const P = `/api/partner/${PSLUG}`

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  const theme = (await db.query(`SELECT slug FROM theme WHERE slug = 'lake-day-out'`)).rows[0]
  if (!theme) throw new Error('Seed the catalogue first (no lake-day-out theme)')
  partnerId = randomUUID()
  const pship = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_partner, joined_as) VALUES ($1, $2, $3, true, 'partner')`, [partnerId, `Live Transfers ${suffix}`, PSLUG])
  await db.query(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES ($1, $2, $3, 'net_rate')`, [pship, host, partnerId])
  await db.query(`INSERT INTO partner_profile (id, organization_id, partner_type, whatsapp_contact) VALUES (gen_random_uuid(), $1, 'driver', $2)`, [partnerId, BUSINESS])
  await product(host, pship, PICKUP, 'transfer', 'Pick-up in East Legon')
  await product(host, pship, BOAT, 'experience', 'Island cruise', ['Akosombo port', 6.2927, 0.0496])

  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const staff = {}
  for (const role of ['member', 'owner']) {
    const email = `live-${role}-${suffix}@example.com`
    const password = `Lv-${suffix}-Passw0rd!`
    r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Live ${role}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const id = (await db.query(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).rows[0].id
    userIds.push(id)
    await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), partnerId, id, role])
    staff[role] = person(H)
    r = await staff[role]('POST', '/api/auth/sign-in/email', { email, password }, `10.92.0.${role === 'member' ? 1 : 2}`)
    if (r.status !== 200) throw new Error(`sign-in as ${role} returned ${r.status}`)
  }
  const owner = staff.owner

  console.log('== before the day, and on the day')
  const b = await bookAndPay()
  const live = () => anon('GET', `/api/bookings/${b.code}/live?token=${encodeURIComponent(b.token)}`, undefined, `10.93.0.${++ip}`)
  r = await live(); check(r.status === 200 && r.json?.live === false, `30 days out: { live: false } (got ${r.status} ${r.text.slice(0, 60)})`)
  r = await anon('GET', `/api/bookings/${b.code}/live?token=nope.nope`); check(r.status === 404, `a wrong token → 404 (got ${r.status})`)
  await toToday(b)
  const pickup = await lineId(b, PICKUP)
  const boat = await lineId(b, BOAT)
  r = await live()
  check(r.status === 200 && r.json?.live === true, `on the day: live (got ${r.status} ${r.text.slice(0, 80)})`)
  const pStop = r.json?.stops?.find(s => s.lineId === pickup)
  const bStop = r.json?.stops?.find(s => s.lineId === boat)
  check(pStop?.transfer === true && pStop.time === PICKUP_TIME && pStop.phone === BUSINESS && pStop.who === `Live Transfers ${suffix}`, `the pick-up at ${PICKUP_TIME} with the partner's business number (got ${JSON.stringify(pStop)})`)
  check(bStop?.transfer === false && bStop.time === BOAT_TIME && bStop.place === 'Akosombo port' && bStop.lat === 6.2927 && bStop.phone === null, `the boat at ${BOAT_TIME} with its meeting place, and no number (got ${JSON.stringify(bStop)})`)
  check(Array.isArray(r.json?.events) && r.json.events.length === 0 && r.json.share?.on === false && r.json.canShare === true, 'no taps yet, not shared, can share')
  // The trip card shows the pick-up at the departure its line holds, not the layout's time (#566)
  r = await anon('GET', `/api/bookings/${b.code}/trip?token=${encodeURIComponent(b.token)}`, undefined, `10.93.0.${++ip}`)
  const card = r.status === 200 ? await anon('GET', `/api/trips/${r.json.path.slice(3)}`, undefined, `10.93.0.${++ip}`) : r
  const cardPickup = card.json?.stops?.find(s => s.product === PICKUP)
  check(card.status === 200 && cardPickup?.time === PICKUP_TIME, `the trip card's pick-up at ${PICKUP_TIME}, its held departure (#566) (got ${card.status} ${JSON.stringify(cardPickup)})`)
  check(!r.text.includes(PHONE_E164) && !r.text.includes('0240000013'), 'the guest\'s own number is not in the live answer')

  console.log('== Plan it with your group is counted per occasion: a number, never whose booking (#320, D293)')
  {
    const taps = async () => Number((await db.query('select coalesce(sum(count), 0)::int as n from group_share_tap where organization_id = (select organization_id from booking where code = $1) and theme_slug = (select theme_slug from booking where code = $1) and on_date = (now() at time zone \'UTC\')::date', [b.code])).rows[0].n)
    const ask = (token, tap) => anon('GET', `/api/bookings/${b.code}/trip?token=${encodeURIComponent(token)}${tap}`, undefined, `10.93.0.${++ip}`)
    const before = await taps()
    await ask(b.token, '')
    check(await taps() === before, 'asking for the card\'s link without the button counts nothing')
    let t = await ask('nope.nope', '&tap=1')
    check(t.status === 404 && await taps() === before, `a wrong token counts nothing (got ${t.status})`)
    t = await ask(b.token, '&tap=1')
    check(t.status === 200 && /^\/t\//.test(t.json?.path ?? '') && await taps() === before + 1, `a tap counts one and still gives the link (got ${t.status}, ${await taps() - before})`)
    await ask(b.token, '&tap=1')
    check(await taps() === before + 1, 'a double tap counts once')
  }

  console.log('== System → Reminders: the live day\'s and reminders\' timings are settings (#660, D274)')
  {
    const adminEmail = adminEmails.split(',')[0].trim()
    const had = (await db.query(`SELECT key FROM platform_setting WHERE key IN ('rules.live_day', 'rules.reminders')`)).rows.map(x => x.key)
    rulesMade.push(...['rules.live_day', 'rules.reminders'].filter(k => !had.includes(k)))
    twoStepWas = (await db.query(`SELECT two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])).rows[0].two_factor_enabled
    r = await anon('GET', '/api/admin/rules/live_day'); check(r.status === 401 || r.status === 403, `signed out → refused (got ${r.status})`)
    r = await admin('GET', '/api/admin/rules/live_day')
    check(r.status === 200 && r.json.settings.lateMinutes === 15 && r.json.settings.nearMetres === 300 && r.json.settings.endHours === 3, `the live day's defaults: 15 minutes, 300 metres, 3 hours (got ${r.status} ${JSON.stringify(r.json?.settings)})`)
    const was = r.json
    const put = (g, settings, reason, basedOn) => admin('PUT', `/api/admin/rules/${g}`, { settings, reason, basedOn })
    await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
    r = await put('live_day', { ...was.settings, lateMinutes: 30 }, 'Trip check', was.updatedAt); check(r.status === 403, `without two-step sign-in → 403 (got ${r.status})`)
    await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
    r = await put('live_day', { ...was.settings, lateMinutes: 61 }, 'Trip check', was.updatedAt); check(r.status === 422, `61 minutes → 422 (got ${r.status} ${r.text.slice(0, 80)})`)
    r = await put('live_day', { ...was.settings, nearMetres: 325 }, 'Trip check', was.updatedAt); check(r.status === 422 && /steps of 50 metres/.test(r.text), `325 metres, off its steps → 422 (got ${r.status} ${r.text.slice(0, 80)})`)
    r = await put('live_day', { lateMinutes: 30 }, 'Trip check', was.updatedAt); check(r.status === 422, `a save missing fields → 422 (got ${r.status})`)
    r = await put('live_day', { ...was.settings, lateMinutes: 30, nearMetres: 1000 }, 'Trip check', was.updatedAt); check(r.status === 200, `30 minutes and 1,000 metres saved (got ${r.status} ${r.text.slice(0, 80)})`)
    r = await put('live_day', { ...was.settings, endHours: 4 }, 'Trip check', was.updatedAt); check(r.status === 409, `saved on an old version → 409 (got ${r.status})`)
    r = await live()
    check(r.json?.timings?.lateMinutes === 30 && r.json.timings.nearMetres === 1000 && r.json.timings.endHours === 3, `the live view sends the new timings (got ${JSON.stringify(r.json?.timings)})`)
    const audit = (await db.query(`SELECT details FROM audit_log WHERE action = 'rules.settings_changed' AND target_id = 'rules.live_day' ORDER BY created_at DESC LIMIT 1`)).rows[0]?.details ?? ''
    check(/Trip check/.test(audit) && JSON.parse(audit).change.some(c => c.field === 'lateMinutes' && c.before === 15 && c.after === 30), `audited with the reason and the change (got ${String(audit).slice(0, 120)})`)
    r = await admin('GET', '/api/admin/rules/reminders')
    const rem = r.json
    r = await put('reminders', { ...rem.settings, pushDaysAhead: 3, pushFrom: 510 }, 'Trip check', rem.updatedAt); check(r.status === 422 && /on the hour/.test(r.text), `08:30, not on the hour → 422 (got ${r.status} ${r.text.slice(0, 80)})`)
    r = await put('reminders', { ...rem.settings, pushDaysAhead: 3 }, 'Trip check', rem.updatedAt); check(r.status === 200, `push reminders 3 days ahead saved (got ${r.status})`)
    r = await anon('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`, undefined, `10.93.0.${++ip}`)
    check(r.json?.reminderDays === 3, `the booking page says 3 days (got ${r.json?.reminderDays})`)
    r = await anon('GET', `/booking/${b.code}?token=${encodeURIComponent(b.token)}`, undefined, `10.93.0.${++ip}`)
    check(r.status === 200, `the booking page renders with them (got ${r.status})`)
    for (const g of ['live_day', 'reminders']) {
      const cur = (await admin('GET', `/api/admin/rules/${g}`)).json
      r = await put(g, cur.defaults, 'Trip check: back to defaults', cur.updatedAt); check(r.status === 200, `${g} back to its defaults (got ${r.status})`)
    }
    r = await live(); check(r.json?.timings?.lateMinutes === 15 && r.json.timings.nearMetres === 300, 'the live view is back on the defaults')

    console.log('== System → Planner: the day\'s rules are settings, and a booking keeps its own (#661, D275)')
    const madeWith = (await db.query(`SELECT rules FROM booking WHERE code = $1`, [b.code])).rows[0]?.rules
    // Its boat leaves from Akosombo's port, so the drive it keeps is the estimate to there (D470), not the setting
    check(madeWith?.planner_day?.driveMinutes === 100 && madeWith?.near_you?.roadKmh === 70 && madeWith?.airport_pickup?.waitMinutes === 45, `the booking kept the day it was made with (got ${JSON.stringify(madeWith)?.slice(0, 120)})`)
    const day = (await admin('GET', '/api/admin/rules/planner_day')).json
    rulesMade.push(...['rules.planner_day', 'rules.airport_pickup'].filter(k => !had.includes(k)))
    r = await put('planner_day', { ...day.settings, pickup: 425 }, 'Trip check', day.updatedAt); check(r.status === 422 && /15-minute steps/.test(r.text), `07:05, not in quarter hours → 422 (got ${r.status} ${r.text.slice(0, 80)})`)
    r = await put('planner_day', { ...day.settings, lunchFrom: 840, lunchLastStart: 810 }, 'Trip check', day.updatedAt); check(r.status === 422 && /last start/.test(r.text), `lunch's last start before it is served → 422 (got ${r.status})`)
    r = await put('planner_day', { ...day.settings, driveMinutes: 150 }, 'Trip check', day.updatedAt); check(r.status === 200, `150 minutes by road saved (got ${r.status} ${r.text.slice(0, 80)})`)
    r = await anon('GET', '/api/planner-rules', undefined, `10.93.0.${++ip}`)
    check(r.status === 200 && r.json?.day?.driveMinutes === 150 && r.json?.deck?.deckMax === 10 && r.json?.pickup?.maxArrivals === 8, `the public rules say 150 minutes (got ${r.status} ${JSON.stringify(r.json?.day)?.slice(0, 80)})`)
    r = await anon('GET', '/plan/lake-day-out', undefined, `10.93.0.${++ip}`)
    check(r.status === 200 && r.text.includes('About 2 h 30 on the Akosombo road'), `the planner lays the day out with them, on the server (got ${r.status})`)
    r = await anon('GET', `/api/bookings/${b.code}/trip?token=${encodeURIComponent(b.token)}`, undefined, `10.93.0.${++ip}`)
    const card2 = r.status === 200 ? await anon('GET', `/api/trips/${r.json.path.slice(3)}`, undefined, `10.93.0.${++ip}`) : r
    check(card2.status === 200 && card2.json?.stops?.find(s => s.product === PICKUP)?.time === PICKUP_TIME && card2.json?.stops?.find(s => s.product === BOAT)?.time === BOAT_TIME, `the booked trip's card keeps its times (got ${card2.status})`)
    const pick = (await admin('GET', '/api/admin/rules/airport_pickup')).json
    r = await put('airport_pickup', { ...pick.settings, maxArrivals: 2 }, 'Trip check', pick.updatedAt); check(r.status === 200, `two arrivals a pick-up saved (got ${r.status})`)
    const airport = (await db.query(`SELECT slug FROM product WHERE airport_pickup AND status = 'published' LIMIT 1`)).rows[0]?.slug
    if (airport) {
      const arrival = { people: 1, bags: 1 }
      r = await anon('POST', '/api/plan/quote', { theme: 'lake-day-out', date: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10), guests: 3, stops: [{ product: airport, arrivals: [arrival, arrival, arrival] }] }, `10.93.0.${++ip}`)
      check(r.status === 400 && /at most 2 flights/.test(r.text), `a third flight → 400 (got ${r.status} ${r.text.slice(0, 100)})`)
    }
    else check(false, 'a published airport pick-up to quote (seed-catalogue makes one)')
    for (const g of ['planner_day', 'airport_pickup']) {
      const cur = (await admin('GET', `/api/admin/rules/${g}`)).json
      r = await put(g, cur.defaults, 'Trip check: back to defaults', cur.updatedAt); check(r.status === 200, `${g} back to its defaults (got ${r.status})`)
    }
  }

  console.log('== who may tap')
  r = await anon('POST', `${P}/lines/${pickup}/status`, { kind: 'here' }); check(r.status === 401, `signed out: tap → 401 (got ${r.status})`)
  r = await anon('GET', `${P}/lines/${pickup}/contact`); check(r.status === 401, `signed out: the guest's number → 401 (got ${r.status})`)
  r = await staff.member('GET', `${P}/home`); check(r.status === 200 && r.json?.today?.length === 2 && r.json.canAnswer === false, `a member reads Today's 2 stops (got ${r.status} ${r.json?.today?.length})`)
  check(!r.text.includes(GUEST) && !r.text.includes(PHONE_E164), 'Today names no guest and no number')
  r = await staff.member('POST', `${P}/lines/${pickup}/status`, { kind: 'on_my_way', minutes: 40 }); check(r.status === 403, `a member can't tap (got ${r.status})`)
  r = await staff.member('GET', `${P}/lines/${pickup}/contact`); check(r.status === 403, `a member can't read the guest's number (got ${r.status})`)

  r = await admin('POST', `${P}/lines/${pickup}/status`, { kind: 'here' }); check(r.status === 403, `a sys-admin who isn't a member can't tap (got ${r.status})`)

  console.log('== a stop still to answer can\'t be tapped, and shows no number')
  await db.query(`UPDATE booking SET status = 'awaiting_partner' WHERE code = $1`, [b.code])
  await db.query(`UPDATE booking_line SET status = 'requested', asked = true WHERE id = $1`, [pickup])
  r = await owner('POST', `${P}/lines/${pickup}/status`, { kind: 'on_my_way', minutes: 40 }); check(r.status === 409, `tap a pick-up still to answer → 409 (got ${r.status})`)
  r = await owner('GET', `${P}/lines/${pickup}/contact`); check(r.status === 409 && !r.text.includes(PHONE_E164), `its guest's number → 409 (got ${r.status})`)
  r = await owner('GET', `${P}/home`); check(!r.json?.today?.some(s => s.lineId === pickup), 'Today leaves it out')
  const paidStatus = (await db.query(`SELECT status FROM booking WHERE code = $1`, [b.code])).rows[0].status
  await db.query(`UPDATE booking_line SET status = 'held', asked = false WHERE id = $1`, [pickup])
  await db.query(`UPDATE booking SET status = $2 WHERE code = $1`, [b.code, paidStatus === 'awaiting_partner' ? 'paid' : paidStatus])

  console.log('== the partner taps')
  r = await owner('POST', `${P}/lines/${pickup}/status`, { kind: 'on_my_way' }); check(r.status === 400, `On my way without minutes → 400 (got ${r.status})`)
  r = await owner('POST', `${P}/lines/${pickup}/status`, { kind: 'on_my_way', minutes: 45 }); check(r.status === 400, `45 minutes → 400 (got ${r.status})`)
  r = await owner('POST', `${P}/lines/${pickup}/status`, { kind: 'boarding' }); check(r.status === 400, `Boarding on a pick-up → 400 (got ${r.status})`)
  r = await owner('POST', `${P}/lines/${boat}/status`, { kind: 'here' }); check(r.status === 400, `Here on a boat → 400 (got ${r.status})`)
  r = await owner('POST', `${P}/lines/${pickup}/status`, { kind: 'on_my_way', minutes: 40 }); check(r.status === 200 && r.json?.latest?.kind === 'on_my_way' && r.json.latest.minutes === 40, `On my way, 40 min (got ${r.status} ${r.text.slice(0, 80)})`)
  r = await owner('POST', `${P}/lines/${pickup}/status`, { kind: 'here' }); check(r.status === 200 && r.json?.latest?.kind === 'here' && r.json.undo, `Here (got ${r.status})`)
  const hereId = r.json?.undo
  r = await live(); check(r.json?.events?.length === 2 && r.json.events.at(-1).kind === 'here', `the guest sees both taps (got ${r.json?.events?.map(e => e.kind)})`)
  r = await owner('POST', `${P}/lines/${pickup}/status`, { undo: hereId }); check(r.status === 200 && r.json?.latest?.kind === 'on_my_way', `Undo Here: back to On my way (got ${r.status} ${r.json?.latest?.kind})`)
  r = await owner('POST', `${P}/lines/${pickup}/status`, { undo: hereId }); check(r.status === 409, `undo the same tap again → 409 (got ${r.status})`)
  r = await live()
  const kinds = r.json?.events?.map(e => e.kind)
  check(kinds?.join(',') === 'on_my_way,here,undone', `the rows are kept: on_my_way, here, undone (got ${kinds})`)
  const by = (await db.query(`SELECT count(*)::int AS n FROM trip_event WHERE booking_line_id = $1 AND source = 'partner' AND by_user_id = $2`, [pickup, userIds[1]])).rows[0].n
  check(by === 3, `each tap names the owner who made it (got ${by})`)

  console.log('== the lead guest\'s number, for a pick-up only, inside its window')
  r = await owner('GET', `${P}/lines/${boat}/contact`); check(r.status === 403 && !r.text.includes(PHONE_E164), `the boat → 403 (got ${r.status})`)
  // Both stops move 3 hours (later, or earlier near midnight), so the day's order stays as planned
  const shift = boatAt.getTime() + 3 * 3_600_000 < startOfDay + 86_400_000 ? 3 * 3_600_000 : -3 * 3_600_000
  const away = clockOf(new Date(pickupAt.getTime() + shift))
  await db.query(`UPDATE booking_line SET start_time = $2 WHERE id = $1`, [pickup, away])
  await db.query(`UPDATE booking_line SET start_time = $2 WHERE id = $1`, [boat, clockOf(new Date(boatAt.getTime() + shift))])
  r = await live(); check(r.json?.stops?.find(s => s.lineId === pickup)?.time === away, `the pick-up now shows ${away} (got ${r.json?.stops?.find(s => s.lineId === pickup)?.time})`)
  r = await owner('GET', `${P}/lines/${pickup}/contact`); check(r.status === 403 && !r.text.includes(PHONE_E164), `3 hours from the pick-up (${away}) → 403 (got ${r.status})`)
  r = await owner('GET', `${P}/home`); check(r.json?.today?.find(s => s.lineId === pickup)?.contactOpen === false, 'Today says the number is closed then')
  await db.query(`UPDATE booking_line SET start_time = $2 WHERE id = $1`, [pickup, PICKUP_TIME])
  await db.query(`UPDATE booking_line SET start_time = $2 WHERE id = $1`, [boat, BOAT_TIME])
  r = await owner('GET', `${P}/home`); check(r.json?.today?.find(s => s.lineId === pickup)?.contactOpen === true, 'and open at the pick-up\'s time')
  r = await owner('GET', `${P}/lines/${pickup}/contact`)
  check(r.status === 200 && r.json?.firstName === 'Efua' && r.json.phone === PHONE_E164, `inside the window: first name and phone (got ${r.status} ${JSON.stringify(r.json)})`)
  check(!r.text.includes(`Live${suffix}`), 'only the first name, never the surname')
  const views = (await db.query(`SELECT count(*)::int AS n FROM trip_contact_view WHERE booking_line_id = $1 AND user_id = $2 AND partner_organization_id = $3`, [pickup, userIds[1], partnerId])).rows[0].n
  check(views === 1, `one view kept, with who and which partner (got ${views})`)
  const leaked = (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE details LIKE '%' || $1 || '%' OR details LIKE '%0240000013%'`, [PHONE_E164])).rows[0].n
  check(leaked === 0, `no audit row holds the guest's number (got ${leaked})`)

  console.log('== the guest checks in')
  const checkin = body => anon('POST', `/api/bookings/${b.code}/checkin`, { token: b.token, ...body }, `10.94.0.${++ip}`)
  r = await checkin({ line: pickup, how: 'tap' }); check(r.status === 409, `check in at a pick-up → 409 (got ${r.status})`)
  r = await anon('POST', `/api/bookings/${b.code}/checkin`, { token: 'nope.nope-nope-nope', line: boat, how: 'tap' }); check(r.status === 404, `check in with a wrong token → 404 (got ${r.status})`)
  r = await anon('POST', `/api/bookings/${b.code}/share`, { token: 'nope.nope-nope-nope', on: true }); check(r.status === 404, `share with a wrong token → 404 (got ${r.status})`)
  r = await checkin({ line: boat, how: 'tap', lat: 6.29, lng: 0.04 }); check(r.status === 400, `a body with a position → 400 (got ${r.status})`)
  r = await checkin({ line: boat, how: 'tap' }); check(r.status === 200 && r.json?.events?.at(-1)?.kind === 'checked_in', `I'm here (got ${r.status} ${r.text.slice(0, 80)})`)
  const mine = r.json?.events?.at(-1)?.id
  r = await checkin({ line: boat, undo: mine }); check(r.status === 200, `Undo, I'm not there yet (got ${r.status})`)
  r = await checkin({ line: boat, how: 'noticed' }); check(r.status === 200 && r.json?.already === false, `checked in by the phone noticing (got ${r.status})`)
  r = await checkin({ line: boat, how: 'tap' }); check(r.status === 200 && r.json?.already === true, 'a second check-in changes nothing')
  const how = (await db.query(`SELECT how FROM trip_event WHERE booking_line_id = $1 AND kind = 'checked_in' ORDER BY created_at DESC LIMIT 1`, [boat])).rows[0]?.how
  check(how === 'noticed', `kept as noticed, with no position (got ${how})`)
  const cols = (await db.query(`SELECT string_agg(column_name, ',' ORDER BY column_name) AS c FROM information_schema.columns WHERE table_name = 'trip_event'`)).rows[0].c
  check(!/lat|lng|location|position/.test(cols), `trip_event has no place to keep a position (${cols})`)
  r = await owner('GET', `${P}/home`); check(r.json?.today?.find(s => s.lineId === boat)?.latest?.kind === 'checked_in', 'the partner\'s Today shows the guest checked in')

  console.log('== a stop that isn\'t today')
  const yesterday2 = new Date(startOfDay - 2 * 86_400_000).toISOString().slice(0, 10)
  await db.query(`UPDATE booking_line SET on_date = $2 WHERE id = $1`, [boat, yesterday2])
  r = await owner('POST', `${P}/lines/${boat}/status`, { kind: 'back' }); check(r.status === 409, `two days ago → 409 (got ${r.status})`)
  await db.query(`UPDATE booking_line SET on_date = $2 WHERE id = $1`, [boat, today])

  console.log('== share my trip')
  const share = on => anon('POST', `/api/bookings/${b.code}/share`, { token: b.token, on }, `10.95.0.${++ip}`)
  r = await share(true); check(r.status === 200 && r.json?.on === true && /^\/live\/[\w-]{32}$/.test(r.json.path ?? ''), `on: a /live link (got ${r.status} ${r.text.slice(0, 80)})`)
  const path1 = r.json?.path
  r = await share(true); check(r.json?.path === path1, 'on again gives back the same link')
  const stored = (await db.query(`SELECT token_hash FROM trip_share WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])).rows
  check(stored.length === 1 && !stored[0].token_hash.includes(path1.slice(6)), 'one row, keeping only the hash')
  const fam = (p, q = '') => anon('GET', `/api/live/${p.slice(6)}${q}`, undefined, `10.96.0.${++ip}`)
  r = await fam(path1)
  check(r.status === 200 && r.json?.state === 'on' && r.json.name === 'Efua' && r.json.stops?.length === 2, `family see Efua's 2 stops (got ${r.status} ${r.text.slice(0, 80)})`)
  check(r.json?.stops?.find(s => s.label === 'Island cruise')?.status === 'Arrived', 'the boat says Arrived')
  for (const secret of [`Live${suffix}`, PHONE_E164, '0240000013', BUSINESS, b.code, 'Pesewas', 'lat', 'token']) {
    check(!r.text.includes(secret), `the family answer holds no ${secret === BUSINESS ? 'business number' : secret === b.code ? 'booking code' : secret}`)
  }
  check(r.text.length < 4000, `small (${r.text.length} bytes)`)
  await fam(path1, '?poll=1')
  await fam(path1)
  const opened = (await db.query(`SELECT opened FROM trip_share WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND stopped_at IS NULL`, [b.code])).rows[0]?.opened
  check(opened === 2, `opened twice; the poll isn't counted (got ${opened})`)
  r = await live(); check(r.json?.share?.on === true && r.json.share.opened === 2 && r.json.share.path === path1, 'the booking page shows the link and Opened 2 times')
  r = await fam('/live/' + 'x'.repeat(32)); check(r.status === 404, `an unknown link → 404 (got ${r.status})`)
  r = await share(false); check(r.status === 200 && r.json?.on === false, 'Stop sharing')
  r = await fam(path1); check(r.status === 200 && r.json?.state === 'stopped' && !r.json.stops && !r.json.headline, `the link says only that it stopped (got ${r.text.slice(0, 80)})`)
  r = await share(true); check(r.json?.on === true && r.json.path !== path1, 'on again makes a new link')
  r = await fam(path1); check(r.json?.state === 'stopped', 'the old link stays stopped')
  // A surprise can't be shared (D180)
  const gp = (await db.query(`INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on, surprise, surprise_code) VALUES (gen_random_uuid(), $1, 'lake-day-out', '{}'::jsonb, current_date, current_date + 1, '{"for":"Kojo"}'::jsonb, $2) RETURNING id`, [`LV${suffix}`.toUpperCase(), `lvs${suffix}`])).rows[0]?.id
  {
    await share(false)
    await db.query(`UPDATE booking SET group_plan_id = $2 WHERE code = $1`, [b.code, gp])
    r = await share(true); check(r.status === 409, `a surprise → 409 (got ${r.status})`)
    r = await live(); check(r.json?.canShare === false, 'and the page offers no sharing')
    await db.query(`UPDATE booking SET group_plan_id = NULL WHERE code = $1`, [b.code])
    await db.query(`DELETE FROM group_plan WHERE id = $1`, [gp])
  }

  console.log('== the pages render')
  const owed = (await anon('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)).json
  r = await anon('GET', `/booking/${b.code}?token=${encodeURIComponent(b.token)}`)
  check(r.status === 200 && r.text.includes('Right now') && r.text.includes('See the whole day'), `the booking page leads with Now (got ${r.status})`)
  // The server decides: Now or Next up in the first HTML, never both (Next up stays only while money is owed)
  if (owed?.netPesewas >= owed?.totalPesewas) check(!r.text.includes('id="next-h"'), 'paid in full: the server sends no Next up on the day')
  else check(r.text.includes('id="next-h"') && r.text.includes('Pay'), 'money still owed: Next up and Pay stay on the day')
  r = await share(true)
  r = await anon('GET', r.json.path)
  check(r.status === 200 && /Efua(&#39;|')s trip/.test(r.text), `the family page renders (got ${r.status})`)
  check(!/<html[^>]*data-motion="still"/.test(r.text), 'and it isn\'t still on a day out')
  // A funeral: the family's page is still, with the calm logo (#870, D355), and says so without naming the occasion
  const was = (await db.query(`SELECT theme_slug FROM booking WHERE code = $1`, [b.code])).rows[0].theme_slug
  await db.query(`UPDATE booking SET theme_slug = 'funeral-weekend' WHERE code = $1`, [b.code])
  const kin = (await share(true)).json.path
  const [calm, says] = [await anon('GET', kin), await fam(kin, '?poll=1')]
  await db.query(`UPDATE booking SET theme_slug = $2 WHERE code = $1`, [b.code, was])
  check(/<html[^>]*data-motion="still"/.test(calm.text) && says.json?.quiet === true && !/funeral/i.test(says.text), `a funeral's family page is still, and its answer doesn't say why (got ${says.text.slice(0, 80)})`)
  check(r.text.includes('noindex') && !r.text.includes(PHONE_E164) && !r.text.includes(b.code), 'noindex, with no number or code')
  r = await owner('GET', `/admin/${PSLUG}`)
  check(r.status === 200 && r.text.includes('Today, 2 trips'), `the partner Home shows Today (got ${r.status})`)
  if (keep) {
    const fam = (await share(true)).json?.path
    writeFileSync('.live-page', `/booking/${b.code}?token=${encodeURIComponent(b.token)} ${fam}\n`)
    console.log('kept for axe and Lighthouse: .live-page')
  }
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = keep ? [] : [...codes]
  if (keep) productIds.length = 0
  if (keep) userIds.length = 0
  if (keep) partnerId = null
  if (ids.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (rulesMade.length) {
    await db.query(`DELETE FROM setting_change WHERE key = ANY($1)`, [rulesMade])
    await db.query(`DELETE FROM platform_setting WHERE key = ANY($1)`, [rulesMade])
  }
  if (twoStepWas !== null) await db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmails.split(',')[0].trim(), twoStepWas])
  for (const pid of productIds) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [pid])
    await db.query(`DELETE FROM product WHERE id = $1`, [pid])
  }
  for (const uid of userIds) {
    await db.query(`DELETE FROM member WHERE user_id = $1`, [uid])
    await db.query(`DELETE FROM session WHERE user_id = $1`, [uid])
    await db.query(`DELETE FROM account WHERE user_id = $1`, [uid])
  }
  if (partnerId) {
    await db.query(`DELETE FROM partner_profile WHERE organization_id = $1`, [partnerId])
    await db.query(`DELETE FROM partnership WHERE partner_organization_id = $1`, [partnerId])
    await db.query(`DELETE FROM organization WHERE id = $1`, [partnerId]).catch(e => console.error(`partner left behind: ${e.message}`))
  }
  for (const uid of userIds) await db.query(`DELETE FROM "user" WHERE id = $1`, [uid]).catch(() => {})
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) FAILED`)
  process.exit(1)
}
console.log('\nAll trip companion checks passed')
