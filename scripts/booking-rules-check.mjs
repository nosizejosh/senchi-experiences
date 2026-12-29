#!/usr/bin/env node
/**
 * System → Bookings (#657, D267, D270), against a running server and its
 * database:
 *
 * - the group's defaults are the code's old numbers; signed out 401; saving
 *   needs a sys-admin with two-step sign-in, values in bounds, the cross
 *   checks, a reason and the version read; it is audited;
 * - GET /api/booking-rules is public and gives only the numbers guests read
 *   and the terms' version;
 * - after a change: the terms page, the API description and the MCP tools say
 *   the new numbers; the terms version is new and an old one is refused; a
 *   booking is held for the new time; one more booking for the same person on
 *   the same stop is refused at the new cap; a group above the new size asks
 *   for a quote; a date past the new horizon is refused in months.
 *
 * Usage: NODE_ENV=test node scripts/booking-rules-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Puts the rules
 * and two-step sign-in back and removes what it made.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, inDays, person, sleep } from './lib/money-test.mjs'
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
const admin = person(H)
const anon = person(H)
const adminEmail = adminEmails.split(',')[0].trim()
const STOP = `test-rules-boat-${randomUUID().slice(0, 6)}`
/** A second stop, for a host to add to a request (#916) */
const EXTRA = `${STOP}-extra`
const codes = new Set()
const groupCodes = []
let productId = null
let extraId = null
let twoStepWas = null
let rulesWere = null

/** An agent's booking (signed in as the sys-admin, so it runs before booking opens): `via` agent, so the cap per contact applies */
const agentBook = (o = {}, ip = '10.86.0.1') => admin('POST', '/api/v1/bookings', { theme: 'lake-day-out', date: inDays(33), guests: 2, stops: [STOP], contact: { name: 'Rules check guest', phone: '024 000 0057', email: 'rules-check@example.test' }, agent: { name: 'Rules check' }, ...o }, ip, { 'idempotency-key': randomUUID() })
const minutesLeft = b => (Date.parse(b.holdExpiresAt) - Date.now()) / 60_000
/** The rules cache for 15 seconds in each process (D268): wait it out after a save */
const settle = () => sleep(15_500)

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Rules check boat', 'per_person', 30000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, STOP])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 40, current_date)`, [host, productId])
  extraId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Rules check drumming', 'per_person', 10000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, EXTRA])).rows[0].id
  // A closed day 70 days out: listed under the default 90 days, not under 60
  await db.query(`INSERT INTO schedule_exception (id, organization_id, product_id, on_date, closed) VALUES (gen_random_uuid(), $1, $2, $3, true)`, [host, productId, inDays(70)])

  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await db.query(`SELECT two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])).rows[0].two_factor_enabled

  console.log('== the group and its defaults (#657)')
  r = await admin('GET', '/api/admin/rules/booking')
  const R0 = r.json
  rulesWere = R0?.settings ?? null
  const D = { holdMinutes: 15, holdsPerContact: 3, horizonDays: 548, slotDays: 120, listDays: 90, earliestDays: 0, sameDayUntil: 'none', weekendNights: '5,6', midweekNights: '2,3', cheapestWeeks: 6 }
  check(r.status === 200 && JSON.stringify(R0.defaults) === JSON.stringify(D) && R0.fields.length === 10, `the defaults are the code's old numbers (${r.status} ${JSON.stringify(R0?.defaults)})`)
  check((await anon('GET', '/api/admin/rules/booking')).status === 401 && (await anon('PUT', '/api/admin/rules/booking', { settings: D, reason: 'x', basedOn: null })).status === 401, 'signed out: 401')

  r = await anon('GET', '/api/booking-rules')
  const W0 = r.json
  check(r.status === 200 && Object.keys(W0).sort().join() === 'cheapestWeeks,earliestDays,holdMinutes,holdsPerContact,horizonDays,launchTerms,listDays,midweekNights,partnerAnswer,quoteAboveGuests,sameDayUntil,termsVersion,weekendNights' && /^terms-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}$/.test(W0.termsVersion), `GET /api/booking-rules: public, the guest numbers and the terms version only (${r.text.slice(0, 160)})`)

  r = await anon('GET', `/api/v1/experiences/${STOP}`, undefined, '10.86.0.10')
  check(r.status === 200 && r.json?.schedule?.closedDates?.includes(inDays(70)), `a closed day 70 days out is listed under 90 days (${r.status} ${JSON.stringify(r.json?.schedule?.closedDates)})`)

  console.log('== a booking made under the defaults')
  const before = (await agentBook({}, '10.86.0.9')).json
  if (before?.code) codes.add(before.code)
  check(before?.status === 'awaiting_payment' && minutesLeft(before) > 14 && minutesLeft(before) <= 15.1, `held 15 minutes (${before?.status} ${before && minutesLeft(before).toFixed(1)})`)

  console.log('== saving: two-step sign-in, bounds, cross checks, a reason, the version read')
  const put = (settings, reason = 'Rules check', basedOn = R0.updatedAt) => admin('PUT', '/api/admin/rules/booking', { settings, reason, basedOn })
  const want = { ...R0.settings, holdMinutes: 20, holdsPerContact: 1, horizonDays: 365, slotDays: 120, listDays: 60, earliestDays: 1, weekendNights: '4,5,6' }
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
  r = await put(want)
  check(r.status === 403 && /Two-step/.test(r.text), `without two-step sign-in → 403 (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  r = await put({ ...want, holdMinutes: 9 })
  check(r.status === 422 && /10 minutes to 30 minutes/.test(r.text), `9 minutes → 422 (${r.status})`)
  r = await put({ ...want, holdMinutes: 31 })
  check(r.status === 422, `31 minutes, longer than a checkout link is reused → 422 (${r.status})`)
  r = await put({ ...want, earliestDays: 15 })
  check(r.status === 422 && /0 days to 14 days/.test(r.text), `15 days before the first day → 422 (${r.status}) (#858)`)
  r = await put({ ...want, sameDayUntil: '24' })
  check(r.status === 422, `same-day bookings closing at 24 → 422 (${r.status}) (#863)`)
  r = await put({ ...want, midweekNights: '3,4' })
  check(r.status === 422 && /can't be on a weekend night/.test(r.json?.statusMessage ?? ''), `a midweek escape on a weekend night → 422 (${r.status} ${r.json?.statusMessage}) (#827)`)
  r = await put({ ...want, horizonDays: 100 })
  check(r.status === 422 && /Departures can't be made further ahead/.test(r.json?.statusMessage ?? ''), `departures past the horizon → 422 (${r.status} ${r.json?.statusMessage})`)
  r = await put({ ...want, horizonDays: 120, listDays: 121 })
  check(r.status === 422 && /list closed dates further ahead/.test(r.json?.statusMessage ?? ''), `closed dates listed past the horizon → 422 (${r.status})`)
  r = await put(want, '')
  check(r.status === 400, `no reason → 400 (${r.status})`)
  r = await put(want, 'Rules check', '2020-01-01T00:00:00.000Z')
  check(r.status === 409, `an old version → 409 (${r.status})`)
  r = await put(want)
  const audit = (await db.query(`SELECT details FROM audit_log WHERE action = 'rules.settings_changed' AND target_id = 'rules.booking' ORDER BY created_at DESC LIMIT 1`)).rows[0]?.details ?? ''
  check(r.status === 200 && r.json.changes.length === 6 && JSON.parse(audit).change.length === 6 && JSON.parse(audit).change.some(c => c.field === 'holdMinutes' && c.before === 15 && c.after === 20) && audit.includes('"reason":"Rules check"'), `saved, six changes, audited (${r.status} ${audit.slice(0, 140)})`)
  await settle()

  console.log('== what guests and agents read says the new numbers')
  r = await anon('GET', '/api/booking-rules')
  const W1 = r.json
  check(W1?.holdMinutes === 20 && W1.holdsPerContact === 1 && W1.horizonDays === 365 && W1.listDays === 60 && W1.earliestDays === 1 && W1.weekendNights?.join() === '4,5,6' && W1.termsVersion !== W0.termsVersion && W1.termsVersion.startsWith(`${W0.termsVersion}-`), `the new numbers and a new terms version (${JSON.stringify(W1)})`)
  r = await anon('GET', `/api/v1/experiences/${STOP}`, undefined, '10.86.0.10')
  check(r.status === 200 && !r.json?.schedule?.closedDates?.includes(inDays(70)), `…and not under 60, at once (${r.status} ${JSON.stringify(r.json?.schedule?.closedDates)})`)
  r = await anon('GET', '/terms')
  check(r.status === 200 && /held for 20 minutes/.test(r.text) && !/held for 15 minutes/.test(r.text), 'the terms page says 20 minutes')
  r = await anon('GET', '/api/v1/openapi.json')
  check(/holds its places for 20 minutes/.test(r.text) && /already has 1 booking waiting/.test(r.text) && /from tomorrow up to 12 months ahead/.test(r.text) && /next 60 days/.test(r.text) && !/15 minutes|18 months|has 3 bookings/.test(r.text), 'the API description says 20 minutes, 12 months, 60 days')
  r = await fetch(`${H}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
  const tools = await r.text()
  check(/holds the places for 20 minutes/.test(tools) && /at most 1 booking waiting to be paid/.test(tools) && /tomorrow to 12 months ahead/.test(tools) && !/15 minutes|at most 3 bookings/.test(tools), `the MCP tools say 20 minutes, 1 booking, 12 months (${r.status})`)

  console.log('== the server follows them')
  // The first day people can book from (#858, D350): with 1, today is refused everywhere a day is asked for, and the guest pages offer tomorrow first
  const todayIso = new Date().toISOString().slice(0, 10)
  r = await anon('GET', `/api/stays?date=${todayIso}&nights=1&guests=2`)
  check(r.status === 400 && /start from tomorrow/.test(r.json?.statusMessage ?? r.text), `stays for today → 400, bookings start from tomorrow (${r.status} ${r.json?.statusMessage})`)
  r = await anon('GET', `/api/v1/availability?product=${STOP}&date=${todayIso}&guests=2`, undefined, '10.86.0.11')
  check(r.status === 400 && /start from tomorrow/.test(r.json?.statusMessage ?? r.text), `the public API for today → 400 (${r.status})`)
  // The Stays door opens on this weekend by the setting (#827, D353), Thursday to Saturday now, from tomorrow at the earliest, whatever the address asks
  const weekendDay = d => [4, 5, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())
  let opens = 1
  while (!weekendDay(inDays(opens))) opens++
  let stays = 0
  while (weekendDay(inDays(opens + stays))) stays++
  r = await anon('GET', `/?start=stays&date=${todayIso}&nights=1`)
  const shows = name => r.text.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))?.[0].match(/value="([^"]*)"/)?.[1]
  check(r.status === 200 && shows('date') === inDays(opens) && shows('nights') === String(stays), `the Stays door shows a Thursday to Saturday weekend, not today (${shows('date')} for ${shows('nights')}, wanted ${inDays(opens)} for ${stays})`)
  r = await anon('GET', `/api/stays/nights?guests=2&from=${todayIso}&to=${inDays(1)}&ranges=${todayIso}:1,${inDays(1)}:1`, undefined, '10.86.0.12')
  check(r.status === 200 && r.json.nights.map(n => n.date).join() === inDays(1) && r.json.ranges.map(n => n.date).join() === inDays(1), `the calendar's prices leave today out (${JSON.stringify(r.json?.nights?.map(n => n.date))})`)
  r = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: inDays(34), guests: 2, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Rules check guest', phone: '024 000 0058' }, acceptTerms: true, termsVersion: W0.termsVersion }, '10.86.0.2')
  check(r.status === 409 && r.json?.data?.termsChanged === true, `the old terms version is refused: read them again (${r.status})`)
  r = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: inDays(34), guests: 2, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Rules check guest', phone: '024 000 0058' }, acceptTerms: true, termsVersion: W1.termsVersion }, '10.86.0.3')
  if (r.json?.code) codes.add(r.json.code)
  const stored = r.json?.code ? (await db.query(`SELECT terms_version FROM booking WHERE code = $1`, [r.json.code])).rows[0]?.terms_version : null
  check(r.status === 201 && r.json.status === 'awaiting_payment' && minutesLeft(r.json) > 19 && minutesLeft(r.json) <= 20.1 && stored === W1.termsVersion, `the new version: held 20 minutes, the version stored (${r.status} ${r.json && minutesLeft(r.json).toFixed(1)} ${stored})`)
  const first = await agentBook({ contact: { name: 'Rules cap guest', phone: '024 000 0059' } }, '10.86.0.4')
  if (first.json?.code) codes.add(first.json.code)
  const second = await agentBook({ contact: { name: 'Rules cap guest', phone: '024 000 0059' } }, '10.86.0.5')
  if (second.json?.code) codes.add(second.json.code)
  check(first.status === 201 && second.status === 409 && second.json?.data?.heldCap?.includes(STOP) && /already have 1 booking waiting to be paid for Rules check boat/.test(second.text), `the cap is 1: a second for the same person → 409, in the singular (${first.status} ${second.status} ${second.json?.statusMessage})`)
  r = await anon('GET', `/api/v1/availability?product=${STOP}&date=${inDays(366)}`, undefined, '10.86.0.8')
  check(r.status === 400 && /12 months ahead/.test(r.text), `a day past 365 days → 400 "12 months" (${r.status} ${r.json?.statusMessage})`)
  r = await anon('GET', `/api/v1/availability?product=${STOP}&date=${inDays(364)}`, undefined, '10.86.0.8')
  check(r.status === 200, `a day inside 365 days → 200 (${r.status})`)
  r = await admin('GET', '/api/admin/rules/booking')
  check(r.json?.history?.[0]?.reason === 'Rules check' && r.json.settings.holdMinutes === 20, 'the history keeps who and why')

  // The hour same-day bookings close (#863, D374). Before 06:00 no cut-off there is has come yet, so today must still be open then
  console.log('== same-day bookings close at an hour')
  const hour = new Date().getUTCHours()
  const cut = String(Math.max(hour, 6))
  const todayNow = new Date().toISOString().slice(0, 10)
  r = await put({ ...rulesWere, earliestDays: 0, sameDayUntil: 'none' }, 'Rules check: no cut-off', r.json.updatedAt)
  await settle()
  const asked = (await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: todayNow, guests: 12, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Rules check guest', phone: '024 000 0056' }, acceptTerms: true }, '10.86.0.19')).json
  if (asked?.code) codes.add(asked.code)
  check(asked?.status === 'requested', `with no cut-off, a group of 12 asks for today (${asked?.status} ${asked?.statusMessage ?? ''})`)
  const groupPlan = { theme: 'lake-day-out', date: todayNow, guests: 2, stops: [{ product: STOP, label: 'Rules check boat' }, { product: EXTRA, label: 'Rules check extra' }] }
  const shared = await anon('POST', '/api/groups', { plan: groupPlan, firstName: 'Ama', phone: '+44 7700 900356' }, '10.86.0.20')
  if (shared.json?.code) groupCodes.push(shared.json.code)
  check(shared.status === 201, `and a group shares a plan for today (${shared.status} ${shared.json?.statusMessage ?? ''})`)
  r = await admin('GET', '/api/admin/rules/booking')
  r = await put({ ...rulesWere, earliestDays: 0, sameDayUntil: cut }, 'Rules check: cut-off', r.json.updatedAt)
  check(r.status === 200, `the cut-off is saved (${r.status} ${r.json?.statusMessage ?? ''})`)
  await settle()
  const closed = hour >= 6
  const says = `Bookings for today closed at ${cut.padStart(2, '0')}:00. The first day now is tomorrow.`
  const asks = [
    ['stays', await anon('GET', `/api/stays?date=${todayNow}&nights=1&guests=2`, undefined, '10.86.0.13')],
    ['suggestions', await anon('GET', `/api/stays/suggest?date=${todayNow}&nights=1&guests=2`, undefined, '10.86.0.14')],
    ['the public API', await anon('GET', `/api/v1/availability?product=${STOP}&date=${todayNow}&guests=2`, undefined, '10.86.0.15')],
    ['the planner\'s quote', await anon('POST', '/api/plan/quote', { theme: 'lake-day-out', date: todayNow, guests: 2, stops: [STOP] }, '10.86.0.16')]
  ]
  for (const [what, a] of asks) check(closed ? a.status === 400 && a.text.includes(says) : a.status === 200, `${what} for today at ${hour}:00, closing at ${cut}:00 → ${closed ? 'refused, saying when it closed' : 'still open'} (${a.status} ${a.json?.statusMessage ?? ''})`)
  if (closed) {
    const late = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: todayNow, guests: 2, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Rules check guest', phone: '024 000 0057' }, acceptTerms: true }, '10.86.0.17')
    if (late.json?.code) codes.add(late.json.code)
    check(late.status === 400 && late.text.includes(says), `a booking for today after it → 400 (${late.status} ${late.json?.statusMessage})`)
  }
  r = await anon('GET', `/api/stays/nights?guests=2&from=${todayNow}&to=${inDays(1)}`, undefined, '10.86.0.18')
  check(r.json?.nights?.[0]?.date === (closed ? inDays(1) : todayNow), `the calendar's first night is ${closed ? 'tomorrow' : 'today'} (${r.json?.nights?.[0]?.date})`)
  r = await anon('GET', `/?start=stays&date=${todayNow}&nights=1`)
  check(shows('date') === todayNow ? !closed : closed, `the Stays door, asked for today, opens on ${shows('date')}`)
  r = await anon('GET', '/api/v1/openapi.json')
  check(r.text.includes(`from today (until ${cut.padStart(2, '0')}:00, then tomorrow) up to`), 'the API description says the rule, not the hour it was read')
  // What was asked for before it carries on (#916): its host still adds a stop and sends the quote
  r = await admin('POST', `/api/host/senchi/bookings/${asked.code}/quote`, { validUntil: todayNow, lines: [STOP, EXTRA].map(p => ({ product: p, amountPesewas: 100000, reason: 'Rules check' })), add: [{ product: EXTRA }] })
  check(r.status === 200, `a request for today, made before it closed: its host adds a stop and sends the quote (${r.status} ${r.json?.statusMessage ?? ''})`)
  // And an organiser still changes the group's plan for today; a new one for today is a new day to book
  const act = body => anon('POST', `/api/groups/${shared.json.code}/act`, body, '10.86.0.21', { 'x-group-member': shared.json.token })
  r = await act({ do: 'plan', version: 1, plan: { ...groupPlan, stops: groupPlan.stops.slice(0, 1) } })
  check(r.status === 200, `a group's plan for today, shared before it closed: its organiser takes a stop off (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await anon('POST', '/api/groups', { plan: groupPlan, firstName: 'Ama', phone: '+44 7700 900357' }, '10.86.0.22')
  if (r.json?.code) groupCodes.push(r.json.code)
  check(closed ? r.status === 400 && r.text.includes(says) : r.status === 201, `a new group plan for today → ${closed ? 'refused, saying when it closed' : 'still open'} (${r.status} ${r.json?.statusMessage ?? ''})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  if (rulesWere) {
    const now = await admin('GET', '/api/admin/rules/booking').catch(() => null)
    if (now?.json && JSON.stringify(now.json.settings) !== JSON.stringify(rulesWere)) {
      await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
      await admin('PUT', '/api/admin/rules/booking', { settings: rulesWere, reason: 'Rules check: put back', basedOn: now.json.updatedAt }).catch(() => {})
    }
  }
  if (twoStepWas !== null) await db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmail, twoStepWas])
  const ids = [...codes]
  if (ids.length) await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  if (groupCodes.length) await db.query(`DELETE FROM group_plan WHERE code = ANY($1)`, [groupCodes])
  if (extraId) await db.query(`DELETE FROM product WHERE id = $1`, [extraId])
  if (productId) {
    await db.query(`DELETE FROM hold WHERE slot_id IN (SELECT id FROM slot WHERE product_id = $1)`, [productId])
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM schedule_exception WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.end()
  // The next check reads the defaults: let every process's 15-second copy of these rules run out
  if (rulesWere) await settle()
}

console.log(failures.length ? `\n${failures.length} failed` : '\nall booking-rules checks passed')
process.exit(failures.length ? 1 : 0)
