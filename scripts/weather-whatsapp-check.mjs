/**
 * Weather news a refusal or a stop left unsent (#831, D362; #949, D398), with
 * stand-ins for Meta, Resend, Paystack and MET Norway. Starts its own copy of the production build
 * with WhatsApp on, as whatsapp-check.mjs does: no other server may run on
 * this database. Most guests are on numbers outside Ghana, which no text of
 * ours reaches, and gave no email.
 *
 * - a warning, a move's answer and a change's step Meta puts off each go
 *   later, once: not within 10 minutes, and no more often than that while
 *   Meta still says to wait;
 * - only a change's latest step goes, never one it has moved on from;
 * - the server really killed while Meta is answering, before the email and
 *   with it gone: the phone gets it later, once, and the email isn't repeated;
 * - nothing to a number that replied STOP, nor about a stop the guest chose
 *   to keep;
 * - on a number in Ghana, a text or WhatsApp, never both, and Meta isn't
 *   asked every minute because a text was refused;
 * - an ask, a move and the notice of a refund to send, by email to the host's
 *   staff (#949, D398): each goes later, once, when the server was killed while
 *   sending it or the email service refused it; not within 10 minutes; and one
 *   refused for a day, or for an hour with the stop tomorrow, is raised for a
 *   person, once. Not to a supplier who has answered, nor about a refund
 *   whose booking has been cancelled;
 * - a partner's ask on a new booking and the notices of an in-stay order
 *   (#1007, D462): the same, and a person is told to call in time to answer or
 *   before the order is due; one refused and then moved goes with the new time;
 *   the host's phones aren't taken as told when none could be;
 * - an order moved or called off after its partner heard of it (#1155): the
 *   server killed while telling them, or before it began, and an email refused:
 *   they hear once, later, or a person is told to call before they set out;
 * - no number in the log.
 *
 * Usage: SERVER_LOG=server.log NODE_ENV=test node scripts/weather-whatsapp-check.mjs
 * Needs the smoke test's environment and the catalogue seeds. Removes what it made.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, fakePaystack, handled, inDays, notify, paidOrder, person, waitFor } from './lib/money-test.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_WEATHER_API_BASE: wxBase } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword || !wxBase?.startsWith('http://localhost:')) {
  console.error('Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD and NUXT_WEATHER_API_BASE (localhost)')
  process.exit(2)
}
if (await fetch(`${H}/api/health`).catch(() => null)) {
  console.error('Stop the server on port 3000 first: its jobs would take these messages')
  process.exit(2)
}

const { check, failures } = checker()
const LOG = process.env.SERVER_LOG ?? '/tmp/weather-whatsapp-check.log'
const logFrom = (() => { try { return readFileSync(LOG, 'utf8').length } catch { return 0 } })()
const RUN = randomUUID().slice(0, 6)
const PHONES = [...Array.from({ length: 7 }, (_, i) => `+44770090051${i}`), '+233240000071', '+233240000072', '+233240000073']
const [WARNED, MOVED, CHANGED, CRASHED, STOPPED, KEPT, BUSY, TEXTED, REFUSED, LATER] = PHONES
const TOKEN = 'ci-weather-whatsapp-token'
const WX = `test-wxw-cruise-${RUN}`
const IN = `test-wxw-class-${RUN}`
const WX_NAME = `Wxw cruise ${RUN}`
const ASK = `test-wxw-lunch-${RUN}`
const DAY = inDays(3)

/* Meta: every try is kept; `busy` numbers are told to wait (https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes, 130429) */
const tries = []
const busy = new Set(PHONES)
/** The next message to this number finds the server killed before Meta's answer */
let killOn = null
const meta = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    const body = JSON.parse(raw || '{}')
    const wait = busy.has(`+${body.to}`)
    const words = JSON.stringify(body.template?.components ?? '')
    if (killOn === `+${body.to}` && words.includes(WX_NAME)) {
      killOn = null
      tries.push({ to: `+${body.to}`, wait: true, words })
      return server.kill('SIGKILL')
    }
    tries.push({ to: `+${body.to}`, wait, words })
    res.writeHead(wait ? 400 : 200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(wait ? { error: { code: 130429, message: 'Rate limit hit' } } : { messages: [{ id: `wamid.${RUN}${tries.length}` }] }))
  })
})
await new Promise(ok => meta.listen(4014, '127.0.0.1', ok))
/* Arkesel: refuses the numbers in `noText` */
const texts = []
const noText = new Set()
const arkesel = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    const body = JSON.parse(raw)
    const no = noText.has(`+${body.recipients[0]}`)
    if (!no) texts.push({ to: `+${body.recipients[0]}`, words: body.message })
    res.writeHead(no ? 422 : 200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(no ? { status: 'error', message: 'Insufficient balance' } : { status: 'success', data: [{ id: `ark-${texts.length}` }] }))
  })
})
await new Promise(ok => arkesel.listen(4011, '127.0.0.1', ok))
/* Resend: a repeat of a key it took answers as the first did and sends nothing (https://resend.com/docs/dashboard/emails/idempotency-keys); a refusal is a 422 with a name and a message (https://resend.com/docs/api-reference/errors) */
const mails = { tries: [], went: new Map(), refuse: false, killOn: null }
/** The first email about this booking that says `about` kills the server. Set before the app can owe it: the server's own run each minute may send it (#1400) */
const killOnEmail = about => (code) => { mails.killOn = { code, about } }
const resend = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    const { subject, text } = JSON.parse(raw)
    const key = req.headers['idempotency-key']
    mails.tries.push({ key, subject })
    // Killed before Resend had it: nothing went
    if (mails.killOn && subject.includes(mails.killOn.code) && subject.includes(mails.killOn.about)) {
      mails.killOn = null
      return server.kill('SIGKILL')
    }
    if (!mails.refuse && !mails.went.has(key)) mails.went.set(key, { subject, text })
    res.writeHead(mails.refuse ? 422 : 200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(mails.refuse ? { statusCode: 422, name: 'validation_error', message: 'The sender is not verified' } : { id: randomUUID() }))
  })
})
await new Promise(ok => resend.listen(4015, '127.0.0.1', ok))
const met = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ properties: { timeseries: Array.from({ length: 24 }, (_, h) => ({ time: `${DAY}T${String(h).padStart(2, '0')}:00:00Z`, data: { instant: { details: { wind_speed: 3, air_temperature: 30 } }, next_1_hours: { details: { precipitation_amount: 4.2 } } } })) } }))
})
await new Promise(ok => met.listen(Number(new URL(wxBase).port), '127.0.0.1', ok))
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
boss.on('error', () => {})
await boss.start()

const log = openSync(LOG, 'a')
const start = () => spawn(process.execPath, [`${process.env.BUILD_OUTPUT ?? '.output'}/server/index.mjs`], {
  env: {
    ...process.env, NODE_ENV: 'production', PORT: '3000', NUXT_APP_URL: H, NUXT_MESSAGES_LIVE: 'false', NUXT_MESSAGES_ALLOWLIST: PHONES.join(','), NUXT_WEATHER_USER_AGENT: 'SenchiCI/1.0 ci@example.com',
    NUXT_WHATSAPP_ENABLED: 'true', NUXT_WHATSAPP_ACCESS_TOKEN: TOKEN, NUXT_WHATSAPP_PHONE_NUMBER_ID: '100200300400501', NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID: '900800700601', NUXT_WHATSAPP_APP_SECRET: 'ci-weather-whatsapp-secret',
    NUXT_WHATSAPP_VERIFY_TOKEN: 'ci-weather-whatsapp-verify', NUXT_WHATSAPP_API_BASE: 'http://localhost:4014',
    // Resend's own SDK reads its address here
    NUXT_RESEND_API_KEY: 're_ci_dummy', RESEND_BASE_URL: 'http://localhost:4015'
  },
  stdio: ['ignore', log, log]
})
let server = start()
const up = async () => {
  if (!await waitFor(() => fetch(`${H}/api/health`).then(x => x.ok).catch(() => false), Boolean, { ceilingMs: 60_000 })) throw new Error('the server did not start')
}
const gone = () => server.exitCode !== null || server.signalCode !== null
/** Waits for the kill, then starts the server again; the job it died in is put away, so it doesn't come back by itself */
async function restart() {
  if (!await waitFor(gone, Boolean, { ceilingMs: 60_000 })) throw new Error(`the server was never killed: the ${mails.killOn ? `email "${mails.killOn.about}"` : 'WhatsApp message'} it should die on didn't come`)
  await db.query(`UPDATE pgboss.job SET state = 'cancelled' WHERE state = 'active' AND name IN ('booking.weather', 'bookings.partner-timeouts')`)
  server = start()
  await up()
}

const admin = person(H)
const codes = []
const products = []
const eventKeys = []
/** Senchi's other owners and admins, members while its emails are counted, and the membership made for the sys-admin */
let steppedDown = []
const madeMembers = []
const madeUsers = []
/** Dodi World's own number, put back at the end */
let dodi = null
let ip = 0
const from = () => `10.98.0.${++ip}`
const one = async (text, args) => (await db.query(text, args)).rows[0]
/** Runs a queue's job now and waits until it has */
async function job(queue) {
  const id = await boss.send(queue, {})
  const state = await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [id]))?.state, s => ['completed', 'failed', 'cancelled'].includes(s), { ceilingMs: 90_000 })
  if (state !== 'completed') throw new Error(`${queue} ended as ${state}`)
}
const minute = () => job('bookings.partner-timeouts')
/** `booked` is told the code before the booking is paid, when nobody is owed a message about it yet */
async function trip(phone, email, slug = WX, booked) {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: DAY, guests: 2, stops: [slug], times: { [slug]: '14:00' }, idempotencyKey: randomUUID(), contact: { name: `Wxw Guest ${RUN}`, phone, ...(email ? { email } : {}) }, acceptTerms: true }, from())
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  const b = r.json
  codes.push(b.code)
  booked?.(b.code)
  const c = (await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, from())).json
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.reference, { amount: c.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.reference, amount: c.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  return b
}
const line = b => one('SELECT l.* FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order LIMIT 1', [b.code])
const owed = async (b, kind) => (await db.query(`SELECT m.subject, m.status, m.retry FROM message_log m JOIN booking b ON b.id = m.booking_id WHERE b.code = $1 AND m.kind = $2 AND m.channel = 'whatsapp' ORDER BY m.created_at`, [b.code, kind])).rows
/** As if the last try of every weather message was 11 minutes ago */
const later = () => db.query(`UPDATE message_log SET updated_at = now() - interval '11 minutes' WHERE kind LIKE 'weather%' AND channel = 'whatsapp' AND booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])
/** Weather news tried to a number: other messages (the receipt, booking confirmed) go by WhatsApp too */
const news = (phone, went) => tries.filter(t => t.to === phone && t.words.includes(WX_NAME) && (went === undefined || t.wait !== went))
const free = phone => busy.delete(phone)

try {
  await up()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`)).id
  const deal = await one(`SELECT p.id, p.partner_organization_id AS partner FROM partnership p JOIN organization o ON o.id = p.partner_organization_id WHERE p.host_organization_id = $1 AND o.slug = 'dodi-world'`, [host])
  for (const [slug, name, kind, sup, part, outdoors] of [[WX, WX_NAME, 'experience', deal.partner, deal.id, true], [IN, `Wxw class ${RUN}`, 'meal', host, null, false], [ASK, `Wxw lunch ${RUN}`, 'meal', deal.partner, deal.id, false]]) {
    const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, lat, lng, outdoors, weather_rain_mm)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, 'per_person', $7, 26300, 'instant', 'published', true, true, current_date, 60, 6.2546, 0.0839, $8, 2) RETURNING id`, [host, sup, part, slug, kind, name, part ? 20000 : null, outdoors])
    products.push(id)
    if (slug === ASK) await db.query(`UPDATE product SET booking_mode = 'on_request' WHERE id = $1`, [id])
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00,14:00}', 100, current_date)`, [host, id])
  }
  const b = {}
  for (const [k, phone, email] of [['warned', WARNED], ['moved', MOVED], ['changed', CHANGED], ['stopped', STOPPED], ['kept', KEPT], ['busy', BUSY], ['texted', TEXTED], ['refused', REFUSED], ['later', LATER]]) b[k] = await trip(phone, email)

  console.log('== a warning Meta puts off')
  noText.add(REFUSED).add(LATER)
  await job('booking.weather')
  const told = (await line(b.warned)).weather_told
  const row = (await owed(b.warned, 'weather_alert'))[0]
  check(news(WARNED).length === 1 && row?.status === 'failed' && row.retry && told?.sms === 'not_configured' && !told.whatsapp, `Meta says to wait, and no text of ours reaches a number outside Ghana (${news(WARNED).length} tries, ${JSON.stringify(row)}, ${JSON.stringify(told)})`)
  for (const p of [WARNED, MOVED, CHANGED, STOPPED, KEPT, TEXTED, REFUSED]) free(p)
  await minute()
  check(news(WARNED).length === 1, `not tried again within 10 minutes, though Meta is free (${news(WARNED).length} tries)`)
  // Meanwhile: one replies STOP to us, one keeps the time
  await db.query('INSERT INTO whatsapp_stop (contact_hash) SELECT to_hash FROM message_log m JOIN booking b ON b.id = m.booking_id WHERE b.code = $1 AND m.kind = $2 AND m.channel = $3', [b.stopped.code, 'weather_alert', 'whatsapp'])
  r = await admin('POST', `/api/bookings/${b.kept.code}/weather`, { token: b.kept.token, product: WX, day: 0, keep: true }, from())
  if (r.status !== 200) throw new Error(`keeping the time returned ${r.status}: ${r.text.slice(0, 160)}`)
  await later()
  await minute()
  await minute()
  check(news(WARNED, true).length === 1 && (await line(b.warned)).weather_told?.whatsapp === 'sent', `11 minutes later it goes, once over two runs, and is noted (${news(WARNED, true).length}, ${JSON.stringify((await line(b.warned)).weather_told)})`)
  check(news(BUSY).length === 2, `while Meta still says to wait: one more try in two runs, not one a run (${news(BUSY).length} in all)`)
  const logged = words => readFileSync(LOG, 'utf8').slice(logFrom).split('\n').filter(x => x.includes(words)).length
  check(news(STOPPED, true).length === 0 && logged(`warned again ${b.stopped.code}`) === 0 && logged(`warned again ${b.warned.code}`) === 1, `nothing to a number that replied STOP, and it isn't taken up at all (${news(STOPPED, true).length}, ${logged(`warned again ${b.stopped.code}`)})`)
  const about = (phone, list = texts) => list.filter(t => t.to === phone && t.words.includes(WX_NAME))
  check(about(TEXTED).length === 1 && news(TEXTED, true).length === 0, `in Ghana a text went at once, and WhatsApp never follows it (${about(TEXTED).length}, ${news(TEXTED, true).length})`)
  check(about(REFUSED).length === 0 && news(REFUSED, true).length === 1, `one whose text was refused: WhatsApp later, once (${about(REFUSED).length}, ${news(REFUSED, true).length})`)
  check(news(KEPT, true).length === 0, `nor a warning once the guest has kept the time (${news(KEPT, true).length})`)
  await later()
  await minute()
  check(news(WARNED).length === 2 && news(REFUSED, true).length === 1, `and never again (${news(WARNED).length}, ${news(REFUSED, true).length})`)

  console.log('== the server killed while Meta answers')
  free(CRASHED)
  b.crashed = await trip(CRASHED, `wxw-${RUN}@example.com`)
  const emails = async kind => (await db.query(`SELECT 1 FROM audit_log WHERE action = $2 AND target_id = (SELECT id::text FROM booking WHERE code = $1) AND details LIKE '%"channel":"email"%'`, [b.crashed.code, kind])).rows.length
  killOn = CRASHED
  await boss.send('booking.weather', {})
  await restart()
  const left = { row: (await owed(b.crashed, 'weather_alert'))[0]?.status, told: (await line(b.crashed)).weather_told }
  await minute()
  const soon = news(CRASHED, true).length
  await later()
  await minute()
  await minute()
  check(left.row === 'sending' && left.told === null && soon === 0 && news(CRASHED, true).length === 1 && await emails('weather_alert') === 1, `a warning: on their phone 10 minutes later and by email, once each (${JSON.stringify(left)}, ${soon}, ${news(CRASHED, true).length}, ${await emails('weather_alert')})`)
  r = await admin('POST', `/api/bookings/${b.crashed.code}/weather`, { token: b.crashed.token, product: WX, day: 0, to: '10:00' }, from())
  if (r.status !== 200) throw new Error(`asking for the move returned ${r.status}: ${r.text.slice(0, 160)}`)
  killOn = CRASHED
  r = await admin('POST', `/api/host/senchi/bookings/${b.crashed.code}/lines/${WX}/move`, { answer: 'yes', day: 0 })
  if (r.status !== 200) throw new Error(`the answer returned ${r.status}: ${r.text.slice(0, 160)}`)
  await boss.send('bookings.partner-timeouts', {})
  await restart()
  await minute()
  const mailed = await emails('weather_move_answer')
  await later()
  await minute()
  await minute()
  const answered = news(CRASHED, true).filter(t => t.words.includes('10:00'))
  check(mailed === 1 && answered.length === 1 && await emails('weather_move_answer') === 1, `an answer whose email went the minute after: their phone gets it too, and no second email (${mailed}, ${answered.length}, ${await emails('weather_move_answer')})`)

  console.log('== the answer to a move Meta puts off')
  busy.add(MOVED)
  const before = news(MOVED).length
  r = await admin('POST', `/api/bookings/${b.moved.code}/weather`, { token: b.moved.token, product: WX, day: 0, to: '10:00' }, from())
  if (r.status !== 200) throw new Error(`asking for the move returned ${r.status}: ${r.text.slice(0, 160)}`)
  r = await admin('POST', `/api/host/senchi/bookings/${b.moved.code}/lines/${WX}/move`, { answer: 'yes', day: 0 })
  if (r.status !== 200) throw new Error(`the answer returned ${r.status}: ${r.text.slice(0, 160)}`)
  await minute()
  const put = news(MOVED).length - before
  free(MOVED)
  await minute()
  const still = news(MOVED).length - before
  await later()
  await minute()
  await minute()
  const got = news(MOVED, true).filter(t => t.words.includes('10:00'))
  check(put === 1 && still === 1 && got.length === 1 && (await line(b.moved)).move_answer_told?.whatsapp === 'sent', `put off, then sent once after 10 minutes (${put}, ${still}, ${got.length}, ${JSON.stringify((await line(b.moved)).move_answer_told)})`)

  console.log('== in Ghana, with the text refused and Meta saying to wait')
  r = await admin('POST', `/api/bookings/${b.later.code}/weather`, { token: b.later.token, product: WX, day: 0, to: '10:00' }, from())
  if (r.status !== 200) throw new Error(`asking for the move returned ${r.status}: ${r.text.slice(0, 160)}`)
  r = await admin('POST', `/api/host/senchi/bookings/${b.later.code}/lines/${WX}/move`, { answer: 'yes', day: 0 })
  if (r.status !== 200) throw new Error(`the answer returned ${r.status}: ${r.text.slice(0, 160)}`)
  const asked = () => news(LATER).filter(t => t.words.includes('10:00')).length
  for (let i = 0; i < 3; i++) await minute()
  const inARow = asked()
  // They reply STOP: the text is all that is left, and goes now
  const hash = (await one(`SELECT to_hash FROM message_log WHERE kind = 'weather_move_answer' AND channel = 'whatsapp' AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.later.code])).to_hash
  await db.query('INSERT INTO whatsapp_stop (contact_hash) VALUES ($1)', [hash])
  noText.delete(LATER)
  await minute()
  const text = about(LATER).filter(t => t.words.includes('10:00')).length
  // …then START, with Meta free: they have it already
  await db.query('DELETE FROM whatsapp_stop WHERE contact_hash = $1', [hash])
  free(LATER)
  await later()
  await minute()
  check(inARow === 1 && text === 1 && asked() === 1 && about(LATER).filter(t => t.words.includes('10:00')).length === 1, `Meta is asked once in three runs, the text goes after a STOP, and WhatsApp never follows it (${inARow}, ${text}, ${asked()})`)

  console.log('== a change\'s steps Meta puts off: only the latest goes')
  busy.add(CHANGED)
  r = await admin('POST', `/api/bookings/${b.changed.code}/weather-change`, { token: b.changed.token, product: WX, day: 0, kind: 'swap', swap: IN }, from())
  if (r.status !== 200) throw new Error(`asking for the change returned ${r.status}: ${r.text.slice(0, 160)}`)
  const change = () => one('SELECT c.* FROM weather_change c JOIN booking b ON b.id = c.booking_id WHERE b.code = $1', [b.changed.code])
  await minute()
  r = await admin('POST', `/api/host/senchi/bookings/${b.changed.code}/weather-changes/${(await change()).id}/answer`, { answer: 'no', supplier: host })
  if (r.status !== 200) throw new Error(`the no returned ${r.status}: ${r.text.slice(0, 160)}`)
  await minute()
  const steps = await owed(b.changed, 'weather_change')
  check(steps.length === 2 && steps.every(s => s.status === 'failed' && s.retry), `asked, then declined: both put off (${JSON.stringify(steps.map(s => s.subject.split(':')[1]))})`)
  free(CHANGED)
  await later()
  const had = news(CHANGED, true).length
  await minute()
  await later()
  await minute()
  const went = news(CHANGED, true).slice(had)
  check(went.length === 1 && /can't do it/.test(went[0].words), `the no goes, once; "asked, nothing changes until they say yes" never follows it (${went.length}: ${went[0]?.words.slice(0, 160)})`)

  console.log('== emails to staff about the weather: refused, or the server killed while sending (#949, D398)')
  {
    // The host's emails go to the sys-admin alone, whom the outbox lets through
    const adminId = (await one(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).id
    steppedDown = (await db.query(`UPDATE member SET role = 'member' WHERE organization_id = $1 AND role IN ('owner', 'admin') AND user_id <> $2 RETURNING id, (SELECT m.role FROM member m WHERE m.id = member.id) AS was`, [host, adminId])).rows
    const mine = await one(`SELECT id, role FROM member WHERE organization_id = $1 AND user_id = $2`, [host, adminId])
    if (!mine) madeMembers.push((await one(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'owner', now()) RETURNING id`, [host, adminId])).id)
    // The class now costs less than the cruise, whose terms give all of it back: a swap owes money back
    await db.query(`UPDATE product SET guest_price_pesewas = 10000 WHERE slug = $1`, [IN])
    const m = {}
    for (const [i, k] of ['killed', 'refused', 'move', 'refund', 'day', 'dayMove', 'dayRefund', 'tomorrow', 'answered', 'gone'].entries()) m[k] = await trip(`+44770090061${i}`)
    await db.query(`UPDATE booking_line SET refund_tiers = '[{"minDaysBefore":0,"refundPercent":100}]' WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [[m.refund.code, m.dayRefund.code, m.gone.code]])
    await job('booking.weather')
    const swap = async (x) => {
      const got = await admin('POST', `/api/bookings/${x.code}/weather-change`, { token: x.token, product: WX, day: 0, kind: 'swap', swap: IN }, from())
      if (got.status !== 200) throw new Error(`asking for the swap returned ${got.status}: ${got.text.slice(0, 160)}`)
    }
    const changeOf = x => one('SELECT c.* FROM weather_change c JOIN booking b ON b.id = c.booking_id WHERE b.code = $1', [x.code])
    const tried = x => mails.tries.filter(t => t.subject.includes(x.code)).length
    /** Every try of the email about it, its repeats with the same key too; the alert to a person is an email of its own */
    const triesOf = (x, about) => mails.tries.filter(t => t.subject.includes(x.code) && t.subject.startsWith(about)).length
    const sentTo = (x, about = '') => [...mails.went.values()].filter(t => t.subject.includes(x.code) && t.subject.includes(about)).length
    const kept = async x => (await db.query(`SELECT m.status FROM message_log m JOIN booking b ON b.id = m.booking_id WHERE b.code = $1 AND m.channel = 'email' AND m.audience = 'staff'`, [x.code])).rows.map(t => t.status).join()
    /** As if the last try of every email to staff was 11 minutes ago */
    const elevenLater = () => db.query(`UPDATE message_log SET updated_at = now() - interval '11 minutes' WHERE channel = 'email' AND audience = 'staff' AND booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])

    killOnEmail('Weather change')(m.killed.code)
    await swap(m.killed)
    await boss.send('bookings.partner-timeouts', {})
    await restart()
    const leftBy = { row: await kept(m.killed), marked: !!(await changeOf(m.killed)).notified_at }
    await minute()
    const soonAfter = tried(m.killed)
    await elevenLater()
    await minute()
    await minute()
    check(leftBy.row === 'sending' && !leftBy.marked && soonAfter === 1 && sentTo(m.killed, 'Weather change') === 1 && tried(m.killed) === 2 && !!(await changeOf(m.killed)).notified_at, `an ask the server was killed while sending: not within 10 minutes, then once (${JSON.stringify(leftBy)}; ${soonAfter}, ${tried(m.killed)} tries, ${sentTo(m.killed, 'Weather change')} went)`)

    const move = async (x) => {
      const got = await admin('POST', `/api/bookings/${x.code}/weather`, { token: x.token, product: WX, day: 0, to: '10:00' }, from())
      if (got.status !== 200) throw new Error(`asking for the move returned ${got.status}: ${got.text.slice(0, 160)}`)
    }
    /** A swap to the cheaper class, agreed: GH₵326 waits to be sent back */
    const owes = async (x) => {
      await swap(x)
      const got = await admin('POST', `/api/host/senchi/bookings/${x.code}/weather-changes/${(await changeOf(x)).id}/answer`, { answer: 'yes', supplier: host })
      const back = (await changeOf(x)).back_pesewas
      if (got.status !== 200 || back !== 32600) throw new Error(`the swap owes ${back} back, not 32600 (${got.status} ${got.text.slice(0, 160)})`)
    }
    mails.refuse = true
    await swap(m.refused)
    await move(m.move)
    await owes(m.refund)
    for (let i = 0; i < 3; i++) await minute()
    const ABOUT = 'Send a refund of GH₵326.00'
    const once = [tried(m.refused), tried(m.move), triesOf(m.refund, ABOUT)]
    const moveMarked = !!(await line(m.move)).move_notified_at
    mails.refuse = false
    await minute()
    const early = [tried(m.refused), tried(m.move), triesOf(m.refund, ABOUT)]
    await elevenLater()
    await minute()
    await minute()
    check(once[0] === 1 && early[0] === 1 && sentTo(m.refused, 'Weather change') === 1, `an ask Resend refused: tried once in three runs, not within 10 minutes, then it goes once (${once[0]}, ${early[0]}, ${sentTo(m.refused, 'Weather change')})`)
    check(once[1] === 1 && early[1] === 1 && !moveMarked && sentTo(m.move) === 1 && !!(await line(m.move)).move_notified_at, `a move the same, and it is marked as told only then (${once[1]}, ${early[1]}, ${sentTo(m.move)})`)
    check(once[2] === 1 && early[2] === 1 && sentTo(m.refund, ABOUT) === 1 && (await changeOf(m.refund)).told.refund_due?.email, `the notice of a refund to send the same (${once[2]}, ${early[2]}, ${sentTo(m.refund, ABOUT)})`)
    await elevenLater()
    await minute()
    const all = [tried(m.killed), tried(m.refused), tried(m.move), triesOf(m.refund, ABOUT)]
    check(all.join() === '2,2,2,2', `and never again: two tries each (${all})`)

    // Refused for a day: a person is told, once, and it is left alone
    mails.refuse = true
    await swap(m.day)
    await move(m.dayMove)
    await owes(m.dayRefund)
    await minute()
    const aged = (list, first, last) => db.query(`UPDATE message_log SET created_at = now() - $2::interval, updated_at = now() - $3::interval WHERE channel = 'email' AND audience = 'staff' AND booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [list.map(x => x.code), first, last])
    await aged([m.day, m.dayMove, m.dayRefund], '23 hours', '7 hours')
    const tries = () => [triesOf(m.day, 'Weather change'), tried(m.dayMove), triesOf(m.dayRefund, ABOUT)]
    const raised = async x => (await db.query(`SELECT dedupe_key AS key, detail, status FROM money_attention WHERE booking_code = $1`, [x.code])).rows
    const triedBy = tries()
    const moveTries = triedBy[1]
    await minute()
    await minute()
    const [ask1, move1, refund1] = await Promise.all([m.day, m.dayMove, m.dayRefund].map(raised))
    check(ask1.length === 1 && ask1[0].key.startsWith('untold:ask:') && /couldn't be told/.test(ask1[0].detail) && triesOf(m.day, 'Weather change') === triedBy[0] && !!(await changeOf(m.day)).notified_at, `an ask refused for a day: raised once for a person to call them, and not tried again (${ask1.map(x => x.detail)})`)
    check(move1.length === 1 && move1[0].key.startsWith('untold:move:') && mails.tries.filter(t => t.subject.includes(m.dayMove.code) && !t.subject.includes('A message that matters')).length === moveTries && !!(await line(m.dayMove)).move_notified_at, `a move the same (${move1.map(x => x.detail)})`)
    check(refund1.length === 1 && refund1[0].key.startsWith('untold:refund_due:') && triesOf(m.dayRefund, ABOUT) === triedBy[2] && (await changeOf(m.dayRefund)).told.refund_due.email === 'gave_up', `and the notice of a refund to send (${refund1.map(x => x.detail)})`)

    // Tomorrow's stop: its ask ends at midnight, so an hour of refusals is enough to call them, and the tries go on
    await swap(m.tomorrow)
    await minute()
    await db.query(`UPDATE weather_change SET from_date = current_date + 1 WHERE id = $1`, [(await changeOf(m.tomorrow)).id])
    await aged([m.tomorrow], '50 minutes', '5 minutes')
    await minute()
    const tooSoon = (await raised(m.tomorrow)).length
    await aged([m.tomorrow], '61 minutes', '5 minutes')
    await minute()
    await minute()
    const soon1 = await raised(m.tomorrow)
    const open = !(await changeOf(m.tomorrow)).notified_at
    mails.refuse = false
    await aged([m.tomorrow], '80 minutes', '21 minutes')
    await minute()
    check(tooSoon === 0 && soon1.length === 1 && soon1[0].key.startsWith('untold:ask:') && open && sentTo(m.tomorrow, 'Weather change') === 1, `an ask about tomorrow: a person is told after an hour, not a day, and it still goes when the email service takes it (${tooSoon}, ${soon1.length}, ${open}, ${sentTo(m.tomorrow, 'Weather change')})`)

    // Two suppliers, and one has said yes on their Home: only the other is asked
    mails.refuse = true
    await swap(m.answered)
    await db.query(`UPDATE weather_change SET suppliers = suppliers || jsonb_build_array(jsonb_build_object('role', 'stop', 'organizationId', $2::text, 'name', 'Said yes', 'answer', 'yes')) WHERE id = $1`, [(await changeOf(m.answered)).id, host])
    await minute()
    check(triesOf(m.answered, 'Weather change') === 1 && await kept(m.answered) === 'failed', `a supplier who has answered isn't asked (${triesOf(m.answered, 'Weather change')} email)`)

    // Refused, and then the booking is cancelled: what goes back is the cancellation's now, so nobody is told to send this
    await owes(m.gone)
    await minute()
    const before = triesOf(m.gone, ABOUT)
    await db.query(`UPDATE booking SET status = 'cancelled' WHERE code = $1`, [m.gone.code])
    await aged([m.gone], '23 hours', '7 hours')
    await minute()
    check(before === 1 && triesOf(m.gone, ABOUT) === 1 && !(await raised(m.gone)).length, `a refund notice stops with its booking (${before}, ${triesOf(m.gone, ABOUT)}, ${(await raised(m.gone)).length} raised)`)
    mails.refuse = false
  }

  console.log('== a partner\'s ask on a new booking, and an order from the flat (#1007, D462)')
  {
    const adminId = (await one(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).id
    // Dodi World's emails go to the sys-admin alone, whom the outbox lets through, and it has no number
    dodi = await one(`SELECT o.id, p.whatsapp_contact AS phone FROM organization o JOIN partner_profile p ON p.organization_id = o.id WHERE o.slug = 'dodi-world'`)
    steppedDown.push(...(await db.query(`UPDATE member SET role = 'member' WHERE organization_id = $1 AND role IN ('owner', 'admin') AND user_id <> $2 RETURNING id, (SELECT m.role FROM member m WHERE m.id = member.id) AS was`, [dodi.id, adminId])).rows)
    if (!await one(`SELECT id FROM member WHERE organization_id = $1 AND user_id = $2`, [dodi.id, adminId])) madeMembers.push((await one(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'owner', now()) RETURNING id`, [dodi.id, adminId])).id)
    const number = phone => db.query('UPDATE partner_profile SET whatsapp_contact = $2 WHERE organization_id = $1', [dodi.id, phone])
    await number(null)
    const KINDS = ['partner_ask', 'in_stay_partner', 'in_stay_late', 'in_stay_moved', 'in_stay_off']
    const tried = (x, about = '') => mails.tries.filter(t => t.subject.includes(x.code) && t.subject.includes(about) && !t.subject.includes('A message that matters')).length
    const sentTo = (x, about = '') => [...mails.went.values()].filter(t => t.subject.includes(x.code) && t.subject.includes(about) && !t.subject.includes('A message that matters'))
    const aged = (x, first, last) => db.query(`UPDATE message_log SET created_at = now() - $2::interval, updated_at = now() - $3::interval WHERE kind = ANY($4) AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [x.code, first, last, KINDS])
    const raised = async x => (await db.query(`SELECT dedupe_key AS key, detail FROM money_attention WHERE booking_code = $1`, [x.code])).rows
    const row = async (x, kind) => (await db.query(`SELECT m.status FROM message_log m JOIN booking b ON b.id = m.booking_id WHERE b.code = $1 AND m.kind = $2 AND m.channel = 'email'`, [x.code, kind])).rows.map(t => t.status).join()
    const ask = (phone = '+447700900620', booked) => trip(phone, null, ASK, booked)
    // Nothing may ask while the bookings are being made
    mails.refuse = true
    const a = { refused: await ask(), hour: await ask('+447700900621'), soon: await ask('+447700900622') }
    if ((await line(a.refused)).status !== 'requested') throw new Error('the lunch is not on request')
    for (let i = 0; i < 3; i++) await minute()
    const early = [tried(a.refused), (await line(a.refused)).partner_notified_at]
    // The third is due in 20 minutes: half the time from the first refusal is up before an hour is
    await aged(a.hour, '61 minutes', '5 minutes')
    await aged(a.soon, '21 minutes', '5 minutes')
    await db.query(`UPDATE booking_line SET partner_due_at = now() + interval '20 minutes' WHERE id = $1`, [(await line(a.soon)).id])
    await minute()
    await minute()
    const [told0, told1, told2] = [await raised(a.refused), await raised(a.hour), await raised(a.soon)]
    check(told0.length === 0 && told1.length === 1 && told1[0].key.startsWith('untold:partner_ask:') && /couldn't be asked for Wxw lunch .*Call them, then record their yes or no/.test(told1[0].detail) && !(await line(a.hour)).partner_notified_at, `an ask refused for an hour: a person is told to call, once, and the tries go on (${told0.length}, ${told1.map(x => x.detail)})`)
    check(told2.length === 1, `with 20 minutes left to answer, sooner than an hour (${told2.length})`)
    mails.refuse = false
    await aged(a.refused, '30 minutes', '11 minutes')
    await minute()
    await minute()
    check(early[0] === 1 && early[1] === null && sentTo(a.refused, 'Please answer').length === 1 && tried(a.refused) === 2 && !!(await line(a.refused)).partner_notified_at, `an ask the email service refused: tried once in three runs, not marked as told, then it goes once (${early[0]}, ${early[1]}, ${sentTo(a.refused, 'Please answer').length}, ${tried(a.refused)} tries)`)

    a.killed = await ask('+447700900623', killOnEmail('Please answer'))
    await boss.send('bookings.partner-timeouts', {})
    await restart()
    const leftBy = { row: await row(a.killed, 'partner_ask'), marked: !!(await line(a.killed)).partner_notified_at }
    await minute()
    const soonAfter = tried(a.killed)
    await aged(a.killed, '12 minutes', '11 minutes')
    await minute()
    await minute()
    check(leftBy.row === 'sending' && !leftBy.marked && soonAfter === 1 && sentTo(a.killed).length === 1 && tried(a.killed) === 2 && !!(await line(a.killed)).partner_notified_at, `the server killed while sending an ask: not within 10 minutes, then once (${JSON.stringify(leftBy)}; ${soonAfter}, ${tried(a.killed)} tries, ${sentTo(a.killed).length} went)`)

    // Their phone has it: nobody needs to call, though the email is refused
    mails.refuse = true
    await number(TEXTED)
    a.phoned = await ask('+447700900624')
    await minute()
    await aged(a.phoned, '61 minutes', '5 minutes')
    await minute()
    const onPhone = tries.filter(t => t.to === TEXTED && !t.wait && t.words.includes(a.phoned.code)).length
    check(onPhone === 1 && !(await raised(a.phoned)).length && !(await line(a.phoned)).partner_notified_at, `their phone has it: nobody is told to call, and the email is still tried (${onPhone}, ${(await raised(a.phoned)).length})`)
    // …and called off before the email went, they are told so: they had heard of it
    await db.query(`UPDATE booking_line SET status = 'cancelled' WHERE id = $1`, [(await line(a.phoned)).id])
    await db.query(`UPDATE booking SET status = 'cancelled', cancel_reason = 'guest' WHERE code = $1`, [a.phoned.code])
    await db.query(`INSERT INTO activity_event (id, level, kind, organization_id, actor_kind, action, booking_id, booking_code, subject_type, subject_id) SELECT gen_random_uuid(), 'tenant', 'booking', organization_id, 'system', 'booking.cancelled', id, code, 'booking', code FROM booking WHERE code = $1`, [a.phoned.code])
    await job('whatsapp.sweep')
    const off = tries.filter(t => t.to === TEXTED && t.words.includes(a.phoned.code) && t.words.includes(`Wxw lunch ${RUN}`)).length
    check(off === 2, `a booking called off meanwhile: they are told, having heard of it by phone (${off - 1})`)
    // Every message refused: one was called instead, as card 8 asked. The other said yes while its email was still on its way
    const called = [a.hour, a.soon]
    await db.query(`DELETE FROM money_attention WHERE booking_code = $1`, [a.soon.code])
    await db.query(`UPDATE message_log SET status = 'sending' WHERE kind = 'partner_ask' AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [a.soon.code])
    for (const x of called) {
      await db.query(`UPDATE booking_line SET status = 'cancelled', partner_notified_at = NULL, answered_at = NULL WHERE id = $1`, [(await line(x)).id])
      await db.query(`UPDATE booking SET status = 'cancelled', cancel_reason = 'guest' WHERE code = $1`, [x.code])
      await db.query(`INSERT INTO activity_event (id, level, kind, organization_id, actor_kind, action, booking_id, booking_code, subject_type, subject_id) SELECT gen_random_uuid(), 'tenant', 'booking', organization_id, 'system', 'booking.cancelled', id, code, 'booking', code FROM booking WHERE code = $1`, [x.code])
    }
    // Their number was put on file since, so the ask reached it: as if it hadn't
    await db.query(`DELETE FROM message_log WHERE channel <> 'email' AND booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [called.map(x => x.code)])
    const heardBy = x => tries.filter(t => t.to === TEXTED && t.words.includes(x.code)).length
    const before = called.map(heardBy)
    await job('whatsapp.sweep')
    const heardOff = called.map((x, i) => heardBy(x) - before[i])
    check(heardOff.join() === '1,1', `called off after a person was asked to call them, or while the ask was still on its way: they are told (${heardOff})`)
    await number(null)

    const unit = (await one('SELECT u.id, u.label FROM stay_unit u WHERE u.organization_id = $1 LIMIT 1', [host]))
    if (!unit) throw new Error('no flat with a card to order from')
    /** A paid order for one thing on a trip, as joinBooking() leaves it */
    const order = async (phone, slug, supplier, time = '18:00', booked) => {
      const x = await trip(phone, null, WX, booked)
      await paidOrder(db, x.code, 26300, paystack.state.nextId++)
      const o = await one('SELECT o.id, o.booking_id FROM stay_order o JOIN booking b ON b.id = o.booking_id WHERE b.code = $1', [x.code])
      const p = await one('SELECT id, name FROM product WHERE slug = $1', [slug])
      const l = await one(`INSERT INTO booking_line (id, organization_id, booking_id, product_id, supplier_organization_id, product_slug, label, price_basis, booking_mode, sort_order, day, on_date, start_time, units, unit_label, unit_price_pesewas, amount_pesewas, status, unit_net_pesewas, stay_order_id)
        VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, 'per_person', 'instant', 9, 0, $7, $8, 1, '1 person', 26300, 26300, 'accepted', 20000, $9) RETURNING id`, [host, o.booking_id, p.id, supplier, slug, p.name, DAY, time, o.id])
      const i = await one(`INSERT INTO stay_order_item (id, organization_id, order_id, booking_id, product_id, supplier_organization_id, product_slug, label, price_basis, on_date, start_time, people, units, unit_label, unit_price_pesewas, amount_pesewas, unit_net_pesewas, booking_line_id, status)
        VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, 'per_person', $8, $9, 1, 1, '1 person', 26300, 26300, 20000, $10, 'new') RETURNING id`, [host, o.id, o.booking_id, p.id, supplier, slug, p.name, DAY, time, l.id])
      return { ...x, order: o.id, item: i.id, line: l.id }
    }
    const orderRow = x => one('SELECT * FROM stay_order WHERE id = $1', [x.order])
    const lineRow = x => one('SELECT * FROM booking_line WHERE id = $1', [x.line])
    mails.refuse = true
    const o = { refused: await order('+447700900630', ASK, dodi.id), moved: await order('+447700900631', ASK, dodi.id), called: await order('+447700900632', ASK, dodi.id) }
    await minute()
    await minute()
    const once = [tried(o.refused, 'Booked:'), (await lineRow(o.refused)).partner_notified_at]
    // Moved before the partner had heard of it
    await db.query(`UPDATE booking_line SET start_time = '19:30' WHERE id = $1`, [o.moved.line])
    await aged(o.called, '61 minutes', '5 minutes')
    await minute()
    const call = await raised(o.called)
    mails.refuse = false
    await aged(o.refused, '30 minutes', '11 minutes')
    await aged(o.moved, '30 minutes', '11 minutes')
    await minute()
    await minute()
    check(once[0] === 1 && once[1] === null && sentTo(o.refused, 'Booked:').length === 1 && !!(await lineRow(o.refused)).partner_notified_at, `a partner's notice of an order, refused: once in two runs, then it goes once (${once[0]}, ${once[1]}, ${sentTo(o.refused, 'Booked:').length})`)
    check(sentTo(o.moved).length === 1 && / 19:30\./.test(sentTo(o.moved)[0].text), `moved before they had heard: one notice, with the new time (${sentTo(o.moved).map(t => t.text.split('\n')[0])})`)
    check(call.length === 1 && call[0].key.startsWith('untold:in_stay_partner:') && /couldn't be told/.test(call[0].detail), `refused for an hour: a person is told to call them (${call.map(x => x.detail)})`)
    o.killed = await order('+447700900633', ASK, dodi.id, '18:00', killOnEmail('Booked:'))
    await boss.send('bookings.partner-timeouts', {})
    await restart()
    const midway = [await row(o.killed, 'in_stay_partner'), (await lineRow(o.killed)).partner_notified_at]
    await aged(o.killed, '12 minutes', '11 minutes')
    await minute()
    await minute()
    check(midway[0] === 'sending' && midway[1] === null && sentTo(o.killed, 'Booked:').length === 1, `the server killed while telling them: they hear once, later (${midway}, ${sentTo(o.killed, 'Booked:').length})`)

    // Paid at the last minute: told of up to two hours after its time, then a person calls, once
    const at = async (x, ago) => db.query(`UPDATE booking_line SET on_date = ((now() at time zone 'utc') - $2::interval)::date, start_time = to_char((now() at time zone 'utc') - $2::interval, 'HH24:MI') WHERE id = $1`, [x.line, ago])
    mails.refuse = true
    o.justNow = await order('+447700900636', ASK, dodi.id)
    o.over = await order('+447700900637', ASK, dodi.id)
    await db.query('DELETE FROM message_log WHERE line_id = ANY($1)', [[o.justNow.line, o.over.line]])
    await at(o.justNow, '20 minutes')
    await at(o.over, '3 hours')
    mails.refuse = false
    await minute()
    await minute()
    const overCall = await raised(o.over)
    check(sentTo(o.justNow, 'Booked:').length === 1 && !sentTo(o.over).length && overCall.length === 1 && /was never told: its time had passed/.test(overCall[0].detail) && !!(await lineRow(o.over)).partner_notified_at, `an order whose time has just passed is still told; one three hours gone is a person's to call about (${sentTo(o.justNow, 'Booked:').length}, ${overCall.map(x => x.detail)})`)

    // Moved or called off once they have heard of it (#1155)
    const attention = async x => (await db.query(`SELECT split_part(dedupe_key, ':', 2) || ' ' || status AS s FROM money_attention WHERE booking_code = $1 AND dedupe_key LIKE 'untold:in_stay_%' ORDER BY 1`, [x.code])).rows.map(a => a.s)
    const itemRow = x => one('SELECT * FROM stay_order_item WHERE id = $1', [x.item])
    const callOff = x => admin('POST', `/api/host/senchi/in-stay/items/${x.item}/cant`, { reason: 'other', confirm: true }).catch(e => ({ status: `gone: ${e.cause?.code ?? e.message}` }))
    /** As guestMove() leaves it, and the server stopped before a word was sent */
    const movedTo = (x, time, from = '18:00') => db.query(`WITH l AS (UPDATE booking_line SET start_time = $2 WHERE id = $3) UPDATE stay_order_item SET start_time = $2, status = 'new', moved_at = date_trunc('milliseconds', now()), changed_at = date_trunc('milliseconds', now()), tell_partner = 'moved', tell_host = 'moved', told_for = (on_date + $4::time) AT TIME ZONE 'utc' WHERE id = $1`, [x.item, time, x.line, from])
    const c = { off: await order('+447700900640', ASK, dodi.id), moved: await order('+447700900641', ASK, dodi.id), both: await order('+447700900642', ASK, dodi.id), refused: await order('+447700900643', ASK, dodi.id), phoned: await order('+447700900644', ASK, dodi.id) }
    await minute()
    const heardFirst = Object.values(c).map(x => sentTo(x, 'Booked:').length).join()
    // The host's own no: the server dies with the email half sent
    killOnEmail('Not needed')(c.off.code)
    const lost = await callOff(c.off)
    await restart()
    const atStop = [(await itemRow(c.off)).status, (await itemRow(c.off)).tell_partner, await row(c.off, 'in_stay_off')]
    await minute()
    const tooSoon = sentTo(c.off, 'Not needed').length
    await aged(c.off, '12 minutes', '11 minutes')
    await minute()
    await minute()
    check(heardFirst === '1,1,1,1,1' && String(lost.status).startsWith('gone') && atStop.join() === 'cant,off,sending' && tooSoon === 0 && sentTo(c.off, 'Not needed').length === 1 && / has called off Wxw lunch .* 18:00\. Please don't go\./.test(sentTo(c.off, 'Not needed')[0].text) && (await itemRow(c.off)).tell_partner === null, `the server killed while telling a partner not to come: they hear once, later (${heardFirst}; ${lost.status}; ${atStop}; ${tooSoon}, ${sentTo(c.off, 'Not needed').length})`)
    // Moved, and the server stopped before it began; told once over three runs
    await movedTo(c.moved, '19:30')
    await minute()
    await minute()
    await minute()
    check(sentTo(c.moved, 'New time').length === 1 && tried(c.moved, 'New time') === 1 && / It is now Wxw lunch .* 19:30\./.test(sentTo(c.moved, 'New time')[0].text) && (await itemRow(c.moved)).tell_partner === null, `stopped before a new time was told at all: the next minute tells it, once (${tried(c.moved, 'New time')} tries)`)
    // Moved again later: another message
    await movedTo(c.moved, '20:00', '19:30')
    await minute()
    check(sentTo(c.moved, 'New time').length === 2 && / 20:00\./.test(sentTo(c.moved, 'New time')[1].text), `moved a second time: told again (${sentTo(c.moved, 'New time').length})`)
    // Moved and called off before they heard of the move: one message, by the time they know
    await movedTo(c.both, '21:00')
    const both = await callOff(c.both)
    await minute()
    check(both.status === 200 && !sentTo(c.both, 'New time').length && sentTo(c.both, 'Not needed').length === 1 && / 18:00\. Please don't go/.test(sentTo(c.both, 'Not needed')[0].text), `a move they never heard of, then called off: not to come at 18:00, which is when they would have (${sentTo(c.both, 'Not needed').map(t => t.text.split('\n')[0])})`)
    // Refused: tried again, and for an hour a person calls; their phone having it, nobody does
    mails.refuse = true
    const no = await callOff(c.refused)
    await minute()
    const onceOff = tried(c.refused, 'Not needed')
    await aged(c.refused, '61 minutes', '5 minutes')
    await minute()
    await minute()
    const callOffs = (await raised(c.refused)).filter(x => x.key.startsWith('untold:'))
    await number(TEXTED)
    const byPhone = await callOff(c.phoned)
    await minute()
    await aged(c.phoned, '61 minutes', '5 minutes')
    await minute()
    const rang = tries.filter(t => t.to === TEXTED && t.words.includes(c.phoned.code)).length + texts.filter(t => t.to === TEXTED && t.words.includes(c.phoned.code)).length
    check(no.status === 200 && onceOff === 1 && callOffs.length === 1 && callOffs[0].key.startsWith('untold:in_stay_off:') && /has called off Wxw lunch .*couldn't be told: every message was refused\. Call them\./.test(callOffs[0].detail), `a call-off refused for an hour: a person is told to call them, once (${onceOff}, ${callOffs.map(x => x.detail)})`)
    check(byPhone.status === 200 && rang === 1 && !(await raised(c.phoned)).some(x => x.key.startsWith('untold:')), `by phone at once, once, and nobody is told to call (${rang})`)
    // A new time they had by text while the email was still refused, then called off: not to come at the time they have now
    c.half = await order('+447700900646', ASK, dodi.id)
    mails.refuse = false
    await minute()
    mails.refuse = true
    await movedTo(c.half, '19:30')
    await minute()
    const halfTold = (await itemRow(c.half)).tell_partner
    const halfOff = await callOff(c.half)
    const offWords = [...tries, ...texts].filter(t => t.to === TEXTED && t.words.includes(c.half.code) && t.words.includes('Not needed')).map(t => t.words)
    check(halfTold === 'moved' && halfOff.status === 200 && offWords.length === 1 && / 19:30\. /.test(offWords[0]), `a new time they had by text only, then called off: not to come at 19:30 (${halfTold}, ${offWords})`)
    await number(null)
    // A new time a person was asked to call about, then called off: that call isn't needed, and they still have 18:00
    c.call = await order('+447700900647', ASK, dodi.id)
    mails.refuse = false
    await minute()
    mails.refuse = true
    await movedTo(c.call, '20:30')
    await minute()
    await aged(c.call, '61 minutes', '5 minutes')
    await minute()
    const askedToCall = await attention(c.call)
    mails.refuse = false
    await callOff(c.call)
    await minute()
    check(askedToCall.join() === 'in_stay_moved open' && (await attention(c.call)).join() === 'in_stay_moved resolved' && sentTo(c.call, 'Not needed').length === 1 && / 18:00\. Please don't go/.test(sentTo(c.call, 'Not needed')[0].text), `a move a person was asked to call about, then called off: no call needed, and not to come at 18:00 (${askedToCall}; ${await attention(c.call)}; ${sentTo(c.call, 'Not needed').map(t => t.text.split('\n')[0])})`)
    mails.refuse = false
    await aged(c.refused, '90 minutes', '30 minutes')
    await minute()
    await minute()
    check(sentTo(c.refused, 'Not needed').length === 1 && (await itemRow(c.refused)).tell_partner === null, `and it still goes once the email service takes it (${sentTo(c.refused, 'Not needed').length})`)
    // Over by the time anybody could be told
    c.over = await order('+447700900645', ASK, dodi.id)
    await minute()
    await movedTo(c.over, '18:30')
    await db.query(`UPDATE booking_line SET on_date = ((now() at time zone 'utc') - interval '3 hours')::date, start_time = to_char((now() at time zone 'utc') - interval '3 hours', 'HH24:MI') WHERE id = $1`, [c.over.line])
    await minute()
    await minute()
    const overMoved = (await raised(c.over)).filter(x => x.key.startsWith('untold:in_stay_moved:'))
    check(!sentTo(c.over, 'New time').length && overMoved.length === 1 && /was never told: its time had passed/.test(overMoved[0].detail) && (await itemRow(c.over)).tell_partner === null, `a new time three hours gone isn't sent: a person calls (${overMoved.map(x => x.detail)})`)

    // The host's own: a phone no push service takes, and an order nobody looks at
    await db.query(`INSERT INTO host_push (id, organization_id, user_id, endpoint, p256dh, auth) VALUES (gen_random_uuid(), $1, $2, $3, 'not-a-key', 'not-a-key')`, [host, adminId, `https://fcm.googleapis.com/fcm/send/wxw-${RUN}`])
    // …and one whose person has left the host: gone for good, it isn't a phone that got it
    const left = (await one(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES (gen_random_uuid(), 'Left', $1, true, now(), now()) RETURNING id`, [`wxw-${RUN}@example.com`])).id
    madeUsers.push(left)
    await db.query(`INSERT INTO host_push (id, organization_id, user_id, endpoint, p256dh, auth) VALUES (gen_random_uuid(), $1, $2, $3, 'not-a-key', 'not-a-key')`, [host, left, `https://fcm.googleapis.com/fcm/send/left/wxw-${RUN}`])
    mails.refuse = true
    const h = { seen: await order('+447700900634', IN, host), call: await order('+447700900635', IN, host), off: await order('+447700900638', IN, host) }
    // Two things in one order
    await db.query(`INSERT INTO stay_order_item (id, organization_id, order_id, booking_id, product_id, supplier_organization_id, product_slug, label, price_basis, on_date, start_time, people, units, unit_label, unit_price_pesewas, amount_pesewas, unit_net_pesewas, status)
      SELECT gen_random_uuid(), organization_id, order_id, booking_id, product_id, supplier_organization_id, product_slug, label, price_basis, on_date, '20:00', people, units, unit_label, unit_price_pesewas, amount_pesewas, unit_net_pesewas, 'new' FROM stay_order_item WHERE id = $1`, [h.seen.item])
    // A stay called off: nobody is chased about its order
    await db.query(`UPDATE booking SET status = 'cancelled', cancel_reason = 'guest' WHERE code = $1`, [h.off.code])
    await minute()
    const pushed = (await orderRow(h.seen)).notified_at
    await db.query(`UPDATE stay_order SET paid_at = now() - interval '3 hours' WHERE id = ANY($1)`, [[h.seen.order, h.call.order, h.off.order]])
    await minute()
    await minute()
    const late = [tried(h.seen, 'Not seen yet'), (await orderRow(h.seen)).late_told_at]
    check(pushed === null && !!(await orderRow(h.seen)).notified_at, `an order no phone could be told of isn't taken as told, until the owners are emailed instead (${pushed})`)
    await aged(h.call, '61 minutes', '5 minutes')
    await minute()
    const callHost = await raised(h.call)
    mails.refuse = false
    await aged(h.seen, '30 minutes', '11 minutes')
    await minute()
    await minute()
    check(late[0] === 1 && late[1] === null && sentTo(h.seen, 'Not seen yet').length === 1 && !!(await orderRow(h.seen)).late_told_at, `the email that nobody has seen an order, refused: once in two runs, then it goes once (${late}, ${sentTo(h.seen, 'Not seen yet').length})`)
    check(callHost.length === 1 && callHost[0].key.startsWith('untold:in_stay_late:') && /Nobody at .* has seen an order/.test(callHost[0].detail), `refused for an hour: a person is told to call the host (${callHost.map(x => x.detail)})`)
    check(!tried(h.off, 'Not seen yet') && !(await raised(h.off)).length && !(await orderRow(h.off)).notified_at, `the order of a stay that was called off: no phone, no email, nobody to call (${tried(h.off, 'Not seen yet')})`)
    // A guest's cancelling no phone could be told of is tried each minute while an order may go unseen, and no longer (#1155)
    mails.refuse = false
    h.cancelled = await order('+447700900646', IN, host)
    await db.query(`UPDATE stay_order SET notified_at = now() WHERE id = $1`, [h.cancelled.order])
    await db.query(`UPDATE stay_order_item SET status = 'cant', cant_reason = 'other', guest_cancelled_at = now(), changed_at = date_trunc('milliseconds', now()), tell_host = 'cancelled', told_for = now() WHERE id = $1`, [h.cancelled.item])
    await minute()
    const unsaid = (await one('SELECT tell_host FROM stay_order_item WHERE id = $1', [h.cancelled.item])).tell_host
    await db.query(`UPDATE stay_order_item SET changed_at = changed_at - interval '20 minutes' WHERE id = $1`, [h.cancelled.item])
    await minute()
    const givenUp = (await one('SELECT tell_host FROM stay_order_item WHERE id = $1', [h.cancelled.item])).tell_host
    check(unsaid === 'cancelled' && givenUp === null, `a cancelled order no phone could be told of isn't taken as told until then (${unsaid}, ${givenUp})`)
    // A move makes that one new again, though the other is still unseen, and the owners hear of it too
    await db.query(`UPDATE stay_order_item SET moved_at = now() - interval '2 hours' WHERE id = $1`, [h.seen.item])
    await db.query(`UPDATE stay_order SET late_told_at = NULL WHERE id = $1`, [h.seen.order])
    await minute()
    await minute()
    check(sentTo(h.seen, 'Not seen yet').length === 2, `moved, so new again, and still not seen: they are emailed about that, once (${sentTo(h.seen, 'Not seen yet').length})`)
  }

  const kept = readFileSync(LOG, 'utf8').slice(logFrom)
  check(!/44 ?7700 ?900[56][0-9]|24 ?000 ?007[123]/.test(kept) && !kept.includes(`wxw-${RUN}@`) && !kept.includes(TOKEN) && !kept.includes('[unhandled]'), 'no number, address or token in the log, and no unhandled error')
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  server.kill()
  if (!await waitFor(gone, Boolean, { ceilingMs: 15_000 })) server.kill('SIGKILL')
  closeSync(log)
  for (const x of steppedDown) await db.query('UPDATE member SET role = $2 WHERE id = $1', [x.id, x.was])
  if (madeMembers.length) await db.query('DELETE FROM member WHERE id = ANY($1)', [madeMembers])
  if (dodi) await db.query('UPDATE partner_profile SET whatsapp_contact = $2 WHERE organization_id = $1', [dodi.id, dodi.phone])
  await db.query(`DELETE FROM host_push WHERE endpoint LIKE $1`, [`%/wxw-${RUN}`])
  if (madeUsers.length) await db.query('DELETE FROM "user" WHERE id = ANY($1)', [madeUsers])
  await db.query('DELETE FROM money_attention WHERE booking_code = ANY($1)', [codes])
  await db.query(`DELETE FROM whatsapp_stop WHERE contact_hash IN (SELECT to_hash FROM message_log m JOIN booking b ON b.id = m.booking_id WHERE b.code = ANY($1))`, [codes])
  const ids = (await db.query('SELECT id FROM booking WHERE code = ANY($1)', [codes])).rows.map(x => x.id)
  for (const t of ['stay_tap', 'payment_refund', 'hold', 'weather_change', 'payment']) await db.query(`DELETE FROM ${t} WHERE booking_id = ANY($1)`, [ids])
  await db.query('DELETE FROM stay_order_item WHERE booking_id = ANY($1)', [ids])
  await db.query('UPDATE booking_line SET stay_order_id = NULL WHERE booking_id = ANY($1)', [ids])
  await db.query('DELETE FROM stay_order WHERE booking_id = ANY($1)', [ids])
  await db.query('DELETE FROM booking WHERE id = ANY($1)', [ids])
  if (eventKeys.length) await db.query('DELETE FROM payment_event WHERE event_key = ANY($1)', [eventKeys])
  for (const t of ['slot', 'schedule_rule']) await db.query(`DELETE FROM ${t} WHERE product_id = ANY($1)`, [products])
  await db.query('DELETE FROM product WHERE id = ANY($1)', [products])
  await boss.stop({ graceful: false })
  await db.end()
  paystack.close()
  meta.close()
  arkesel.close()
  resend.close()
  met.close()
}
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('\nAll weather WhatsApp checks passed')
