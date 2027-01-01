#!/usr/bin/env node
/**
 * Trip days end to end (#1112, D474, D475), with stand-ins for Meta, Paystack
 * and Arkesel. Starts its own copy of the production build twice, first with
 * WhatsApp off, as it ships, then with it on: no other server may run on this
 * database, since its jobs would take these messages.
 *
 * - who may open the board, the roster and the partner's Drivers page, each
 *   way in: signed out, somebody else, another partner, someone taken off;
 * - the roster: two-step sign-in, only 82Brands' own team, a day of its own;
 * - every playbook off, nothing goes; on, nothing before its time; at its
 *   time the partner is asked once however many looks, by text and email,
 *   with nothing about the guest;
 * - asked again when it is due, and not once it has answered or somebody
 *   undid it;
 * - whoever is on duty is called, with who could stand in; the next after the
 *   wait; nobody after somebody takes it; the team when nobody does;
 * - a driver: asked for on the morning, entered by its own partner alone, sent
 *   to the guest once and again when it changes;
 * - the guest's number is a look that is written down;
 * - with WhatsApp on: the same as templates; Yes from the partner's number
 *   confirms, and I've got it counts only from someone on duty's own number;
 * - no number, and no guest's name, in the server's log or the event log.
 *
 * Usage: SERVER_LOG=server.log NODE_ENV=test node scripts/trip-days-check.mjs
 * Needs the smoke test's environment and the catalogue seeds. Removes what it made.
 */
import { spawn } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person, sleep, waitFor, wakeWorker } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD')
  process.exit(2)
}
if (await fetch(`${H}/api/health`).catch(() => null)) {
  console.error('Stop the server on port 3000 first: its jobs would take these messages')
  process.exit(2)
}

const { check, failures } = checker()
const LOG = process.env.SERVER_LOG ?? '/tmp/trip-days-check.log'
const logFrom = (() => { try { return readFileSync(LOG, 'utf8').length } catch { return 0 } })()
const [TOKEN, SECRET, PHONE_ID] = ['ci-whatsapp-access-token', 'ci-whatsapp-app-secret', '100200300400500']
const GUEST = '+233240000081'
const PARTNER = '+233205550181'
const FIRST = '+233240000083'
const SECOND = '+233240000084'
const STRANGER = '+233240000085'
const DRIVER = '+233240000086'
const s = randomUUID().slice(0, 6)
const NAME = `Tripday Guest ${s}`
const adminEmail = adminEmails.split(',')[0].trim()

/* Meta and Arkesel */
const wa = []
const meta = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    const id = `wamid.td.${s}${wa.length}`
    if (!req.url.includes('/message_templates')) wa.push({ id, ...JSON.parse(raw || '{}') })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(req.url.includes('/message_templates') ? { data: [] } : { messages: [{ id }] }))
  })
})
await new Promise(r => meta.listen(4014, '127.0.0.1', r))
const sms = []
const arkesel = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => { sms.push(JSON.parse(raw)); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ status: 'success', data: [{ id: `ark-${sms.length}` }] })) })
})
await new Promise(r => arkesel.listen(4011, '127.0.0.1', r))
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (text, args = []) => (await db.query(text, args)).rows
const one = async (text, args = []) => (await q(text, args))[0]
const startedAt = (await one('SELECT now() AS t')).t
const texts = to => sms.filter(m => m.recipients[0] === to.slice(1)).map(m => m.message)
/** What the guest was told about the driver; receipts reach them too */
const driverTexts = () => texts(GUEST).filter(t => /your driver/.test(t))
const sent = (to, name) => wa.filter(m => m.to === to.slice(1) && (!name || m.template?.name === name))
const words = m => m.template.components.find(c => c.type === 'body').parameters.map(p => p.text)
const taps = (from, payload) => {
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, messages: [{ from: from.slice(1), from_user_id: `GH.${from.slice(-9)}`, id: `wamid.in.${randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'button', button: { payload, text: 'x' } }] } }] }] })
  return fetch(`${H}/api/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}` }, body: raw })
}

const log = openSync(LOG, 'a')
let server, exited
async function start(whatsapp) {
  server = spawn(process.execPath, ['.output/server/index.mjs'], {
    env: {
      ...process.env, NODE_ENV: 'production', PORT: '3000', NUXT_APP_URL: H, NUXT_MESSAGES_LIVE: 'false', NUXT_MESSAGES_ALLOWLIST: [GUEST, PARTNER, FIRST, SECOND, STRANGER].join(','), NUXT_ATTENTION_PHONES: STRANGER,
      NUXT_SMS_PROVIDER: 'arkesel', NUXT_SMS_API_KEY: 'ci-sms-dummy', NUXT_SMS_SENDER_ID: 'SenchiCI', NUXT_SMS_API_BASE: 'http://localhost:4011',
      ...(whatsapp ? { NUXT_WHATSAPP_ENABLED: 'true', NUXT_WHATSAPP_ACCESS_TOKEN: TOKEN, NUXT_WHATSAPP_PHONE_NUMBER_ID: PHONE_ID, NUXT_WHATSAPP_APP_SECRET: SECRET, NUXT_WHATSAPP_VERIFY_TOKEN: 'ci-whatsapp-verify-token-0123', NUXT_WHATSAPP_API_BASE: 'http://localhost:4014' } : {})
    },
    stdio: ['ignore', log, log]
  })
  exited = new Promise(resolve => server.once('exit', resolve))
  const up = await waitFor(() => fetch(`${H}/api/health`).then(r => r.ok).catch(() => false), ok => ok, { ceilingMs: 60_000 })
  if (!up) throw new Error('the server didn\'t start')
}
async function stop() {
  server?.kill('SIGTERM')
  const gone = () => !server || server.exitCode !== null || server.signalCode !== null
  if (!await waitFor(gone, x => x, { ceilingMs: 15_000 })) server.kill('SIGKILL')
  await exited
}

const [admin, first, plain, anon, owner, member, other, hostAdmin] = Array.from({ length: 8 }, () => person(H))
const made = { users: [], orgs: [], products: [], codes: [], eventKeys: [] }
let ip = 0
const API = '/api/trip-days'

/** Straight into the settings: who may save them is rulebook-check's. A time past midnight never comes */
const setting = (key, value) => q('INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()', [key, JSON.stringify(value)])
const NEVER = 1500
/** As they ship, but that partners are asked at any hour: this check may run at night */
const DAYS = { callMinutes: 10, callRounds: 3, chaseMinutes: 60, chaseTimes: 3, nights: 'any', nightFrom: 1260, nightTo: 360, handMinutes: 10, standIns: 3, driverDays: 30, rideGapMinutes: 30, rideUnknownMinutes: 120 }
/** An hour from now, or 23:59: inside the two hours before a pick-up, when its guest is told who is driving (#1123, D533) */
const soonAt = () => { const d = new Date(); const m = Math.min(d.getUTCHours() * 60 + d.getUTCMinutes() + 60, 1439); return [Math.floor(m / 60), m % 60].map(n => String(n).padStart(2, '0')).join(':') }
/** Its partner was first asked two hours ago */
const askedBefore = async (line) => {
  await waitFor(async () => (await one('SELECT partner_notified_at AS at FROM booking_line WHERE id = $1', [line])).at, x => x, { ceilingMs: 90_000 })
  await q(`UPDATE booking_line SET partner_notified_at = now() - interval '2 hours' WHERE id = $1`, [line])
}
const switches = on => setting('rules.playbooks', { 'refunds-pause': 'off', 'answers-pause': 'off', 'overdue-credit': 'off', 'fixed-costs-freeze': 'off', 'reserve-freeze': 'off', 'stop-rule': 'off', 'stops-chase': 'off', 'stops-call': 'off', 'drivers-chase': 'off', 'drivers-call': 'off', 'cars-chase': 'off', 'cars-host': 'off', ...Object.fromEntries(on.map(k => [k, 'on'])) })
/** The server keeps a rule it read for 15 seconds, and nothing outside it can see that copy go: the one fixed wait here */
const settle = () => sleep(16_000)
async function look() {
  const r = await admin('POST', '/api/admin/playbooks/look')
  if (r.status !== 202) throw new Error(`asking for a look returned ${r.status}`)
  const state = await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [r.json.job]))?.state, x => ['completed', 'failed'].includes(x), { ceilingMs: 60_000 })
  if (state !== 'completed') throw new Error(`the look: ${state}`)
}
/** Those that did something: one that found nothing to do is looked at again */
const runs = (playbook, line, nothing = false) => q(`SELECT * FROM rule_run WHERE playbook = $1 AND subject = $2 AND created_at >= $3 AND (status = 'nothing') = ${nothing} ORDER BY created_at`, [playbook, `stop:${line}`, startedAt])
/** What waits for its time is due now */
async function due(what) {
  const jobs = await q(`UPDATE pgboss.job SET start_after = now() WHERE name = 'tripdays.next' AND state IN ('created', 'retry') AND start_after > now() AND data->>'do' = $1 RETURNING id`, [what])
  await wakeWorker(db, 'tripdays.next')
  await waitFor(async () => Number((await one(`SELECT count(*) AS n FROM pgboss.job WHERE id = ANY($1) AND state NOT IN ('completed', 'failed', 'cancelled')`, [jobs.map(j => j.id)])).n), n => n === 0, { ceilingMs: 60_000 })
  return jobs.length
}
const idle = () => waitFor(async () => Number((await one(`SELECT count(*) AS n FROM pgboss.job WHERE name = 'tripdays.next' AND state IN ('created', 'retry', 'active') AND start_after <= now()`)).n), n => n === 0, { ceilingMs: 60_000 })

async function book(stops, date) {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date, guests: 3, stops, idempotencyKey: randomUUID(), contact: { name: NAME, phone: GUEST }, acceptTerms: true }, `10.95.0.${++ip}`)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  made.codes.push(r.json.code)
  const c = await admin('POST', `/api/bookings/${r.json.code}/pay`, { token: r.json.token }, `10.96.0.${ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  made.eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  const lines = await q('SELECT l.*, b.status AS booking_status FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order', [r.json.code])
  return { code: r.json.code, token: r.json.token, lines, line: lines[0].id }
}
const statusOf = async code => (await one('SELECT status FROM booking WHERE code = $1', [code])).status
const events = (action, code) => q('SELECT * FROM activity_event WHERE action = $1 AND at >= $2 AND ($3::text IS NULL OR booking_code = $3) ORDER BY at', [action, startedAt, code ?? null])
const SLUG = { own: `td-own-${s}`, ask: `td-ask-${s}`, other: `td-other-${s}`, untried: `td-untried-${s}`, car: `td-car-${s}` }

async function makePartner(slug, name, phone) {
  const id = randomUUID()
  made.orgs.push(id)
  await q(`INSERT INTO organization (id, name, slug, is_partner, joined_as) VALUES ($1, $2, $3, true, 'partner')`, [id, name, slug])
  const { id: deal } = await one(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES (gen_random_uuid(), $1, $2, 'net_rate') RETURNING id`, [host, id])
  await q(`INSERT INTO partner_profile (id, organization_id, partner_type, whatsapp_contact) VALUES (gen_random_uuid(), $1, 'restaurant', $2)`, [id, phone])
  return { id, deal }
}
async function makeProduct(p, slug, name, o = {}) {
  const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, max_guests, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, meeting_point)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, 20000, 26300, $9, $10, true, true, $11, 'Kotoka Terminal 3') RETURNING id`, [host, p.id, p.deal, slug, o.kind ?? 'experience', name, o.basis ?? 'per_person', o.seats ?? null, o.mode ?? 'on_request', o.status ?? 'published', o.tested === false ? null : new Date().toISOString().slice(0, 10)])
  made.products.push(id)
  await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, 40, current_date)`, [host, id, o.times ?? ['12:30']])
  return id
}
async function makeUser(who, orgId, role, name) {
  const [email, password] = [`td-${name.toLowerCase().replaceAll(' ', '-')}-${s}@example.com`, `Td-${s}-Passw0rd!`]
  const r = await admin('POST', '/api/auth/admin/create-user', { email, password, name, role: 'user' })
  if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
  const { id } = await one('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [email])
  made.users.push(id)
  if (orgId) await q('INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, $3, now())', [orgId, id, role])
  const signedIn = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.97.0.${made.users.length}`)
  if (signedIn.status !== 200) throw new Error(`sign-in as ${name} returned ${signedIn.status}`)
  return id
}

const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`))?.id
const platform = (await one('SELECT id FROM organization WHERE is_platform'))?.id
if (!host || !platform) throw new Error('Seed the catalogue first')
const MINE = `key IN ('rules.r26', 'rules.r27', 'rules.playbooks', 'rules.trip_days', 'rules.live_day')`
const before = { settings: await q(`SELECT key, value, updated_by, updated_at FROM platform_setting WHERE ${MINE}`), roster: await q('SELECT id FROM duty_person WHERE ended_at IS NULL') }

async function work() {
  await q('UPDATE duty_person SET ended_at = now() WHERE ended_at IS NULL')
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  await start(false)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  // On after the sign-in: there is no app behind it, so a later one would ask for a code
  await q('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
  const adminId = (await one('SELECT id FROM "user" WHERE email = $1', [adminEmail])).id
  const mine = await makePartner(`td-mine-${s}`, `Check Boats ${s}`, PARTNER)
  const next = await makePartner(`td-next-${s}`, `Check Canoes ${s}`, '+233205550182')
  await makeProduct(mine, SLUG.ask, 'Check cruise')
  await makeProduct(next, SLUG.other, 'Check canoe', { mode: 'instant', times: ['13:00'] })
  await makeProduct(next, SLUG.untried, 'Check raft', { status: 'draft', tested: false })
  await makeProduct(mine, SLUG.car, 'Check pick-up', { kind: 'transfer', basis: 'car', seats: 4, mode: 'instant', times: ['23:59'] })
  await makeProduct({ id: host, deal: null }, SLUG.own, 'Check own car', { kind: 'transfer', basis: 'car', seats: 4, mode: 'instant', times: ['23:59'] })
  const firstId = await makeUser(first, platform, 'member', 'Esi Duty')
  await makeUser(plain, null, null, 'Nobody Here')
  await makeUser(owner, mine.id, 'owner', 'Boat Owner')
  await makeUser(member, mine.id, 'member', 'Boat Hand')
  await makeUser(other, next.id, 'owner', 'Canoe Owner')

  console.log('== who may')
  const nobody = randomUUID()
  const routes = [['GET', API], ['GET', `${API}/roster`], ['GET', `${API}/bookings/SNCH-AAAAAA/contact`], ['GET', `${API}/stops/${nobody}/stand-ins`], ['POST', `${API}/stops/${nobody}/ask`, { what: 'partner' }], ['PUT', `${API}/stops/${nobody}/driver`, {}], ['POST', `${API}/stops/${nobody}/driver-told`, { version: 1 }], ['POST', `${API}/calls/${nobody}/take`], ['PUT', `${API}/roster`, {}], ['PUT', `${API}/roster/days/${inDays(1)}`, {}]]
  const codes = async who => [...new Set((await Promise.all(routes.map(([m, p, b]) => who(m, p, b)))).map(x => x.status))].join()
  const seen = { out: await codes(anon), plain: await codes(plain), partner: await codes(owner), team: await codes(first) }
  check(seen.out === '401' && seen.plain === '403' && seen.partner === '403' && seen.team === '403', `every route: signed out 401; somebody else, a partner, and one of the team who isn't on duty 403 (${JSON.stringify(seen)})`)
  const page = async who => (await who('GET', '/admin/82brands/trip-days')).status
  check(await page(plain) === 404 && await page(first) === 404 && await page(anon) === 302 && await page(admin) === 200, 'the page: 404 for them, sign-in when signed out, open to a sys-admin')

  console.log('== the roster')
  const roster = (people, basedOn, reason = 'Trip days check') => admin('PUT', `${API}/roster`, { people, reason, basedOn })
  const all = [0, 1, 2, 3, 4, 5, 6]
  let v = (await admin('GET', `${API}/roster`)).json
  check(v.people.length === 0 && v.choices.some(c => c.id === firstId) && !v.choices.some(c => c.name === 'Nobody Here'), 'empty, and only the team can be put on it')
  await q('UPDATE "user" SET two_factor_enabled = false WHERE email = $1', [adminEmail])
  r = await roster([{ userId: firstId, phone: '024 000 0083', weekdays: all }], v.version)
  check(r.status === 403, `without two-step sign-in: ${r.status}`)
  await q('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
  const wrong = [await roster([{ userId: made.users[1], phone: '024 000 0085', weekdays: all }], v.version), await roster([{ userId: firstId, phone: '12', weekdays: all }], v.version), await roster([{ userId: firstId, phone: '024 000 0083', weekdays: [] }], v.version), await roster([{ userId: firstId, phone: '024 000 0083', weekdays: all }], v.version, '')]
  check(wrong.map(x => x.status).join() === '422,422,422,400', `someone not of the team, no real number, no day, no reason: ${wrong.map(x => x.status)}`)
  r = await roster([{ userId: firstId, phone: '024 000 0083', weekdays: all }, { userId: adminId, phone: '024 000 0084', weekdays: all }], v.version)
  check(r.status === 200 && r.json.people.map(p => p.phone).join() === `${FIRST},${SECOND}`, `saved, in order (${r.status} ${JSON.stringify(r.json?.people?.map(p => p.name))})`)
  check((await roster([], v.version)).status === 409, 'an older page can\'t undo it: 409')
  v = (await first('GET', `${API}/roster`)).json
  check(v.people.length === 2 && v.people.every(p => p.phone === null) && v.choices.length === 0, 'someone on duty reads who is on, without numbers')
  check((await first('PUT', `${API}/roster`, { people: [], reason: 'Trip days check', basedOn: v.version })).status === 403 && await page(first) === 200, 'and can open the board, but not change the roster')
  const [e] = await events('tripdays.roster_changed')
  check(e && e.level === 'platform' && !/24 ?000/.test(JSON.stringify(e)), 'the change is written down, with no number')

  console.log('== a stop with no yes: nothing until its playbook is on, and its time has come')
  const b1 = await book([SLUG.ask], inDays(1))
  const late = { by: NEVER, pageAt: NEVER + 1, level: 2 }
  check(b1.lines[0].status === 'requested' && b1.lines[0].booking_status === 'awaiting_partner', `it waits for the partner (${b1.lines[0].status}, ${b1.lines[0].booking_status})`)
  // The first ask, by text and email, is the booking's own; what follows is ours
  await waitFor(async () => (await one('SELECT partner_notified_at AS at FROM booking_line WHERE id = $1', [b1.line])).at, x => x, { ceilingMs: 90_000 })
  const asked0 = texts(PARTNER).length
  await setting('rules.r26', { by: 0, pageAt: 1, level: 2 })
  await setting('rules.trip_days', DAYS)
  await settle(); await look()
  check((await runs('stops-chase', b1.line)).length === 0 && texts(PARTNER).length === asked0, 'every playbook off: nothing')
  await setting('rules.r26', late)
  await switches(['stops-chase', 'stops-call'])
  await settle(); await look()
  check((await runs('stops-chase', b1.line)).length === 0 && texts(PARTNER).length === asked0, 'on, and before the time to confirm by: nothing')
  await setting('rules.r26', { ...late, by: 0 })
  await settle(); await look()
  check((await runs('stops-chase', b1.line, true)).length === 1 && (await runs('stops-chase', b1.line)).length === 0 && texts(PARTNER).length === asked0, 'at its time, and first asked a minute ago: not again yet')
  await askedBefore(b1.line); await look()
  let run = (await runs('stops-chase', b1.line))[0]
  check(run?.status === 'done' && run.level === 2 && texts(PARTNER).length === asked0 + 1, `asked long enough ago: the partner is asked by text (${run?.status}: ${run?.result})`)
  const chase = texts(PARTNER).at(-1)
  check(/still need your yes or no by /.test(chase) && chase.includes(b1.code) && !chase.includes(NAME) && !chase.includes('240000081'), 'it names the stop and the code, never the guest')
  const logged = await q(`SELECT channel, status FROM message_log WHERE kind = 'partner_chase' AND line_id = $1 ORDER BY channel`, [b1.line])
  check(logged.map(x => x.channel).join() === 'email,sms', `and by email, as other notices do (${JSON.stringify(logged)})`)
  await look(); await look()
  check((await runs('stops-chase', b1.line)).length === 1 && texts(PARTNER).length === asked0 + 1, 'two more looks: still one')
  check(await due('chase') === 1 && texts(PARTNER).length === asked0 + 2, `an hour on it is asked again (${texts(PARTNER).length - asked0})`)

  console.log('== it stops when somebody undoes it, or the answer is there')
  r = await admin('POST', `/api/admin/playbooks/runs/${run.id}/undo`, {})
  check(r.status === 200, `undone: ${r.json?.result ?? r.text.slice(0, 120)}`)
  await due('chase'); await look()
  check(texts(PARTNER).length === asked0 + 2, 'nothing more is sent')
  const b2 = await book([SLUG.ask], inDays(1))
  await askedBefore(b2.line)
  await look()
  const asked2 = texts(PARTNER).length
  check((await runs('stops-chase', b2.line))[0]?.status === 'done', 'another booking\'s stop is a run of its own')
  // Midnight: it is today's now, with a time to confirm by that hasn't come yet today
  await q('UPDATE booking SET on_date = current_date WHERE code = $1', [b2.code])
  await q('UPDATE booking_line SET on_date = current_date WHERE id = $1', [b2.line])
  await switches(['stops-chase'])
  await setting('rules.r26', late)
  await settle(); await look()
  check(!(await runs('stops-chase', b2.line))[0].ended_at, 'its day comes with no answer: that isn\'t the end of it')
  await setting('rules.r26', { ...late, by: 0 })
  await switches([])
  await due('chase')
  check(texts(PARTNER).length === asked2, 'switched off meanwhile: nothing more goes')
  await switches(['stops-chase'])
  r = await owner('POST', `/api/partner/td-mine-${s}/lines/${b2.line}/answer`, { answer: 'accept' })
  check(r.status === 200 && await statusOf(b2.code) !== 'awaiting_partner', `the partner says yes (${r.status}, ${await statusOf(b2.code)})`)
  await due('chase'); await look()
  run = (await runs('stops-chase', b2.line))[0]
  check(texts(PARTNER).length === asked2 && !!run.ended_at, `and hears no more; the breach is over (${texts(PARTNER).length - asked2}, ended ${!!run.ended_at})`)

  await switches(['stops-chase', 'stops-call'])

  console.log('== by hand, from the board')
  r = await first('GET', API)
  const trip = r.json?.trips?.tomorrow?.find(t => t.code === b1.code)
  check(r.status === 200 && trip?.stops[0].answer === 'waiting' && trip.stops[0].dueAt && trip.lead === 'Tripday' && !r.text.includes('240000081') && !r.text.includes(NAME), 'the board has tomorrow\'s trip, waiting, with a first name and no number')
  check(trip?.leftPesewas === 0 && r.json.onDuty[0] === 'Esi Duty', `what is left to pay (${trip?.leftPesewas}), and who is on duty (${r.json?.onDuty})`)
  r = await first('POST', `${API}/stops/${b1.line}/ask`, { what: 'partner' })
  check(r.status === 409 && /less than 10 minutes ago/.test(r.json?.statusMessage), `asked just now: ${r.status} ${r.json?.statusMessage}`)
  await q(`UPDATE message_log SET created_at = created_at - interval '3 hours' WHERE kind = 'partner_chase' AND line_id = $1`, [b1.line])
  const [h1, h2] = await Promise.all([1, 2].map(() => first('POST', `${API}/stops/${b1.line}/ask`, { what: 'partner' })))
  check([h1, h2].some(x => x.status === 200) && texts(PARTNER).length === asked2 + 1, `two taps at once send one (${h1.status}, ${h2.status}, ${texts(PARTNER).length - asked2})`)
  r = await first('GET', `${API}/stops/${b1.line}/stand-ins`)
  check(r.json?.standIns?.some(x => x.product === SLUG.other && x.time === '13:00') && !r.json.standIns.some(x => [SLUG.ask, SLUG.untried].includes(x.product)), `who could stand in: tried in person, another partner, with room (${r.json?.standIns?.map(x => x.name)})`)

  console.log('== still no yes: whoever is on duty is called')
  await setting('rules.r26', { by: 0, pageAt: 1, level: 2 })
  await settle(); await look(); await idle()
  let call = await one(`SELECT * FROM duty_call WHERE subject = $1 ORDER BY created_at DESC`, [`stop:${b1.line}`])
  check(call?.status === 'calling' && call.step === 1 && texts(FIRST).length === 1 && texts(SECOND).length === 0, `the first on the roster, alone (${call?.status}, ${texts(FIRST).length}, ${texts(SECOND).length})`)
  check(/has no yes yet/.test(texts(FIRST)[0]) && texts(FIRST)[0].includes(`trip-days?call=${call.id}`) && /Check canoe/.test(texts(FIRST)[0]) && !texts(FIRST)[0].includes(NAME), `it says what, who could stand in, and where to tap: ${texts(FIRST)[0]}`)
  const wait = (new Date(call.next_at) - new Date(call.created_at)) / 60_000
  check(wait > 9 && wait < 11.5, `the next is called in ten minutes (${wait.toFixed(1)})`)
  await due('call'); await idle()
  check(texts(FIRST).length === 1 && texts(SECOND).length === 1, 'nobody took it: the next person is called')
  const takes = await Promise.all([first, admin].map(p => p('POST', `${API}/calls/${call.id}/take`)))
  check(takes.every(x => x.status === 200) && takes.filter(x => x.json.mine).length === 1 && takes.some(x => !x.json.mine && /Esi|\w+/.test(x.json.by)), `two take it at once: one has it, the other is told who (${JSON.stringify(takes.map(x => x.json))})`)
  await due('call'); await look(); await idle()
  check(texts(FIRST).length === 1 && texts(SECOND).length === 1, 'and nobody else is called')

  console.log('== nobody answers')
  await setting('rules.trip_days', { ...DAYS, callRounds: 1 })
  await settle()
  const b3 = await book([SLUG.ask], inDays(1))
  await askedBefore(b3.line)
  await look(); await idle()
  await due('call'); await idle(); await due('call'); await idle()
  call = await one('SELECT * FROM duty_call WHERE subject = $1', [`stop:${b3.line}`])
  check(call?.status === 'nobody' && call.step === 2 && !!call.told_at && texts(STRANGER).some(t => /no yes yet/.test(t)), `everyone was called once, then the team was told (${call?.status}, ${call?.step} calls)`)
  r = await first('POST', `${API}/calls/${call.id}/take`)
  check(r.status === 200 && r.json.mine, 'it can still be taken')
  await owner('POST', `/api/partner/td-mine-${s}/lines/${b3.line}/answer`, { answer: 'accept' })

  console.log('== a day of its own, and someone taken off')
  r = await admin('PUT', `${API}/roster/days/${inDays(0)}`, { people: [adminId] })
  check(r.status === 200, `today is set (${r.status})`)
  const b4 = await book([SLUG.ask], inDays(1))
  await askedBefore(b4.line)
  const [f0, s0] = [texts(FIRST).length, texts(SECOND).length]
  await look(); await idle()
  check(r.status === 200 && texts(SECOND).length === s0 + 1 && texts(FIRST).length === f0, 'today\'s own order is who is called')
  await owner('POST', `/api/partner/td-mine-${s}/lines/${b4.line}/answer`, { answer: 'accept' })
  await due('call'); await idle()
  check((await one('SELECT status FROM duty_call WHERE subject = $1', [`stop:${b4.line}`])).status === 'over' && texts(SECOND).length === s0 + 1, 'answered meanwhile: the call ends by itself')
  await admin('PUT', `${API}/roster/days/${inDays(0)}`, { people: [] })
  await q('DELETE FROM member WHERE user_id = $1', [firstId])
  check((await first('GET', API)).status === 403, 'someone who leaves the team can\'t open the board any more')
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'member', now())`, [platform, firstId])

  console.log('== who is driving')
  const b5 = await book([SLUG.car], inDays(1))
  // Its day has come, and its time nearly
  const at5 = soonAt()
  await q('UPDATE booking SET on_date = current_date WHERE code = $1', [b5.code])
  await q('UPDATE booking_line SET on_date = current_date, start_time = $2 WHERE id = $1', [b5.line, at5])
  check(['confirmed', 'paid'].includes(await statusOf(b5.code)), `a pick-up today, going ahead (${await statusOf(b5.code)})`)
  await switches(['drivers-chase'])
  await setting('rules.r27', { by: 1, checkAt: 0, eveAt: NEVER, eveCallAt: NEVER + 1, level: 2 })
  await settle()
  const p0 = texts(PARTNER).length
  await look()
  check(texts(PARTNER).length === p0 + 1 && /who is driving/.test(texts(PARTNER).at(-1)) && texts(PARTNER).at(-1).includes('/partner/drivers'), 'the partner is asked who is driving, with a link to say')
  const D = `/api/partner/td-mine-${s}/drivers`
  const car = { name: 'Kofi Check', phone: '024 000 0086', car: 'White Hiace, GR 1234-24' }
  const list = await owner('GET', D)
  check(list.json?.pickups?.some(p => p.lineId === b5.line && !p.driver) && !list.text.includes(NAME) && !list.text.includes('240000081'), 'it is on the partner\'s Drivers page, with nothing about the guest')
  const tries = [await anon('GET', D), await other('GET', D), await member('PUT', `${D}/${b5.line}`, car), await other('PUT', `/api/partner/td-next-${s}/drivers/${b5.line}`, car), await owner('PUT', `${D}/${b1.line}`, car), await owner('PUT', `${D}/${b5.line}`, { ...car, phone: '12' })]
  check(tries.map(x => x.status).join() === '401,403,403,404,409,422', `signed out, another partner, a member, another's stop, a stop that is no pick-up, no real number: ${tries.map(x => x.status)}`)
  r = await owner('PUT', `${D}/${b5.line}`, car)
  await idle()
  const told = driverTexts().at(-1) ?? ''
  check(r.status === 200 && driverTexts().length === 1 && ['Kofi Check', DRIVER, 'White Hiace, GR 1234-24', at5, b5.code].every(x => told.includes(x)), `the guest is sent the name, number and car: ${told}`)
  await owner('PUT', `${D}/${b5.line}`, car); await idle()
  check(driverTexts().length === 1, 'the same again sends nothing')
  await due('chase'); await look()
  check(texts(PARTNER).length === p0 + 1 && !!(await runs('drivers-chase', b5.line))[0]?.ended_at, 'the partner isn\'t asked again: it is over')
  r = await first('PUT', `${API}/stops/${b5.line}/driver`, { ...car, name: 'Yaw Check' }); await idle()
  check(r.status === 200 && driverTexts().length === 2 && driverTexts().at(-1).includes('Yaw Check'), 'another driver, from the board: the guest is told again')
  const board = (await first('GET', API)).json.trips.today.find(t => t.code === b5.code)
  check(board?.stops[0].driver?.withGuest === true && board.stops[0].driver.version === 2, 'and the board says the guest has it')

  await setting('rules.r27', { by: 480, checkAt: 450, eveAt: 1080, eveCallAt: 1200, level: 2 })
  await settle()
  const b8 = await book([SLUG.car], inDays(3))
  r = await owner('PUT', `${D}/${b8.line}`, { ...car, name: 'Ato Check' }); await idle()
  const job = await one(`SELECT start_after FROM pgboss.job WHERE name = 'tripdays.next' AND data->>'line' = $1`, [b8.line])
  check(r.status === 200 && !driverTexts().some(t => t.includes('Ato Check')) && Math.abs(job.start_after - Date.parse(`${inDays(3)}T21:59:00Z`)) < 5000, `entered three days ahead: the guest hears two hours before it starts, not before (${job?.start_after?.toISOString()})`)
  const moved8 = async (day) => {
    await q(`UPDATE booking SET on_date = ${day} WHERE code = $1`, [b8.code])
    await q(`UPDATE booking_line SET on_date = ${day} WHERE id = $1`, [b8.line])
  }
  await moved8('current_date + 1')
  await due('tell-driver'); await idle()
  check(!driverTexts().some(t => t.includes('Ato Check')), 'the day before, a job that runs early tells nobody')
  await moved8('current_date')
  await q('UPDATE booking_line SET start_time = $2 WHERE id = $1', [b8.line, soonAt()])
  await due('tell-driver'); await idle()
  check(driverTexts().filter(t => t.includes('Ato Check')).length === 1, 'and does then, with every playbook off or on')

  // Moved by the booking layer, which knows nothing of drivers
  // As if that was yesterday: each day's details go once
  await q('UPDATE trip_driver SET told_for = current_date - 1 WHERE booking_line_id = $1', [b8.line])
  await q(`UPDATE message_log SET subject = replace(subject, $2, $3) WHERE kind = 'driver_details' AND subject LIKE $1 || ':%'`, [b8.line, inDays(0), inDays(-1)])
  await moved8('current_date + 2')
  let mine8 = (await owner('GET', D)).json.pickups.find(p => p.lineId === b8.line)
  await moved8('current_date')
  await q(`INSERT INTO pgboss.job (name, data) VALUES ('tripdays.tidy', '{}')`)
  await wakeWorker(db, 'tripdays.tidy')
  await waitFor(async () => (await one(`SELECT count(*) AS n FROM pgboss.job WHERE name = 'tripdays.next' AND state = 'created' AND data->>'line' = $1`, [b8.line])).n > 0 || driverTexts().filter(t => t.includes('Ato Check')).length > 1, x => x)
  await due('tell-driver'); await idle()
  const again = driverTexts().filter(t => t.includes('Ato Check'))
  mine8 = { before: mine8?.driver.withGuest, after: (await owner('GET', D)).json.pickups.find(p => p.lineId === b8.line)?.driver.withGuest }
  check(mine8.before === false && again.length === 2 && again[0] !== again[1] && mine8.after, `moved to another day: the guest hasn't it, and is told the new day (${JSON.stringify(mine8)}, ${again.length})`)

  const b9 = await book([SLUG.own], inDays(1))
  await q('UPDATE booking SET on_date = current_date WHERE code = $1', [b9.code])
  await q('UPDATE booking_line SET on_date = current_date, start_time = $2 WHERE id = $1', [b9.line, soonAt()])
  await makeUser(hostAdmin, host, 'admin', 'Host Admin')
  const HD = '/api/partner/senchi/drivers'
  const hosts = await hostAdmin('GET', HD)
  r = await hostAdmin('PUT', `${HD}/${b9.line}`, { ...car, name: 'Host Driver' }); await idle()
  check(hosts.json?.pickups?.some(p => p.lineId === b9.line) && !hosts.json.pickups.some(p => p.lineId === b5.line) && r.status === 200 && driverTexts().some(t => t.includes('Host Driver')) && (await hostAdmin('PUT', `${HD}/${b5.line}`, car)).status === 404, `a host says who drives its own pick-ups, and not a partner's that has a login (${hosts.status}, ${r.status})`)

  console.log('== the guest\'s number is a look')
  r = await first('GET', `${API}/bookings/${b5.code}/contact`)
  await first('GET', `${API}/bookings/${b5.code}/contact`)
  await waitFor(() => events('tripdays.contact_opened', b5.code), x => x.length)
  const looks = await events('tripdays.contact_opened', b5.code)
  check(r.json?.phone === GUEST && looks.length === 1 && looks[0].kind === 'access' && looks[0].actor_user_id === firstId, `shown to whoever is on duty, and written down once (${r.status}, ${looks.length}, ${looks[0]?.kind})`)
  const b6 = await book([SLUG.other], inDays(9))
  check((await first('GET', `${API}/bookings/${b6.code}/contact`)).status === 404, 'a trip next week isn\'t theirs to ring')

  console.log('== the same with WhatsApp on')
  await stop()
  await switches(['stops-chase', 'stops-call'])
  await setting('rules.trip_days', DAYS)
  await start(true)
  const smsWere = [texts(PARTNER).length, texts(FIRST).length]
  const b7 = await book([SLUG.ask], inDays(1))
  await askedBefore(b7.line)
  await look(); await idle()
  const tpl = sent(PARTNER, 'partner_chase').find(m => words(m).includes(b7.code))
  const buttons = tpl?.template.components.filter(c => c.type === 'button').map(c => c.parameters[0].payload ?? c.parameters[0].text)
  check(!!tpl && buttons.join() === `ask:yes:${b7.line},ask:no:${b7.line},td-mine-${s}/partner` && !JSON.stringify(tpl).includes(NAME), `the partner is asked by the approved template, with Yes, No and its page (${buttons})`)
  const page7 = sent(FIRST, 'duty_page').at(-1)
  const call7 = await one('SELECT * FROM duty_call WHERE subject = $1', [`stop:${b7.line}`])
  check(!!page7 && page7.template.components.find(c => c.type === 'button').parameters[0].payload === `duty:take:${call7.id}`, 'whoever is on duty is called by the template, with I\'ve got it')
  check(texts(PARTNER).length === smsWere[0] && texts(FIRST).length === smsWere[1], 'and no text beside them')
  // No word from Meta that it arrived: a text at half the wait, while it is still hers to take
  const sweep = async (minutes) => {
    await q(`UPDATE message_log SET sent_at = now() - make_interval(mins => $2) WHERE kind = 'duty_page' AND subject LIKE $1 AND channel = 'whatsapp'`, [`${call7.id}:%`, minutes])
    const { id } = await one(`INSERT INTO pgboss.job (name, data) VALUES ('whatsapp.sweep', '{}') RETURNING id`)
    await wakeWorker(db, 'whatsapp.sweep')
    await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [id]))?.state, x => ['completed', 'failed'].includes(x))
    return texts(FIRST).length - smsWere[1]
  }
  check(await sweep(4) === 0 && await sweep(6) === 1, 'not delivered: a text follows after five of the ten minutes')
  await taps(GUEST, `duty:take:${call7.id}`); await taps(PARTNER, `duty:take:${call7.id}`)
  await waitFor(async () => Number((await one(`SELECT count(*) AS n FROM whatsapp_event WHERE state = 'received'`)).n), n => n === 0)
  check((await one('SELECT status FROM duty_call WHERE id = $1', [call7.id])).status === 'calling', 'the guest\'s tap, and the partner\'s, take nothing')
  await taps(FIRST, `duty:take:${call7.id}`)
  const taken = await waitFor(() => one('SELECT * FROM duty_call WHERE id = $1', [call7.id]), x => x.status === 'taken')
  check(taken.status === 'taken' && taken.taken_by === firstId, `hers does (${taken.status})`)
  const thanks = await waitFor(async () => sent(FIRST).filter(m => m.type === 'text').at(-1)?.text.body, x => x)
  check(/it's yours/.test(thanks ?? ''), `and she is thanked: ${thanks}`)
  await taps(PARTNER, `ask:yes:${b7.line}`)
  check(await waitFor(() => statusOf(b7.code), x => x !== 'awaiting_partner') !== 'awaiting_partner', `the partner's Yes on the chaser confirms the booking (${await statusOf(b7.code)})`)

  console.log('== the guest\'s own driver on the day (#1289)')
  // An hour from now, so the morning message is due at any hour. Within ten minutes of midnight that hour is tomorrow: wait for the new day
  await waitFor(() => new Date(), d => d.getUTCHours() * 60 + d.getUTCMinutes() < 1430, { ceilingMs: 11 * 60_000 })
  const soon = soonAt()
  const todayTrip = async (stops) => {
    const b = await book(stops, inDays(1))
    await q('UPDATE booking SET on_date = current_date WHERE code = $1', [b.code])
    for (const l of b.lines) await q('UPDATE booking_line SET on_date = current_date, start_time = $2 WHERE id = $1', [l.id, soon])
    return b
  }
  const driven = await todayTrip([SLUG.car])
  const undriven = await todayTrip([SLUG.car])
  const ama = { name: 'Ama Check', phone: '024 000 0086', car: 'Blue Vitz, GR 9-24' }
  r = await first('PUT', `${API}/stops/${driven.line}/driver`, ama); await idle()
  check(r.status === 200, `a driver for one of two pick-ups today (${r.status})`)
  const dayOf = async b => (await anon('GET', `/api/bookings/${b.code}/live?token=${b.token}`, undefined, `10.98.0.${++ip}`)).json
  const pickupOf = async (b) => {
    const s = (await dayOf(b))?.stops?.find(x => x.lineId === b.line)
    return s && { driver: s.driver, phone: s.phone }
  }
  /** Sends this trip's morning message again, and gives its meeting blank */
  const morning = async (b) => {
    const mine = () => sent(GUEST, 'trip_today').filter(m => words(m).includes(b.code))
    // One the minute's own sweep claimed first is let finish, then forgotten
    await waitFor(async () => Number((await one(`SELECT count(*) AS n FROM message_log WHERE kind = 'trip_today' AND status = 'sending'`)).n), n => n === 0, { ceilingMs: 60_000 })
    await q(`DELETE FROM message_log WHERE kind = 'trip_today' AND subject = (SELECT id::text FROM booking WHERE code = $1) || ':' || current_date::text`, [b.code])
    const had = mine().length
    await q(`INSERT INTO pgboss.job (name, data) VALUES ('whatsapp.sweep', '{}')`)
    await wakeWorker(db, 'whatsapp.sweep')
    const got = await waitFor(mine, x => x.length > had, { ceilingMs: 90_000 })
    return got.length > had ? words(got.at(-1))[1] : ''
  }
  const theirs = m => !m.includes('Ama Check') && !m.includes(DRIVER) && m.includes('with Check Boats') && m.includes(PARTNER)
  let shown = await pickupOf(driven)
  let msg = await morning(driven)
  check(shown?.driver === null && shown.phone === PARTNER && theirs(msg), `switched off, as shipped: the partner's number on the page and in the morning (${JSON.stringify(shown)}; ${msg})`)
  await setting('rules.live_day', { lateMinutes: 15, nearMetres: 300, endHours: 3, drivers: 'on' })
  await settle()
  shown = await pickupOf(driven)
  check(shown?.driver?.name === 'Ama Check' && shown.driver.phone === DRIVER && shown.driver.car === ama.car, `on: the page has the driver's own name, number and car (${JSON.stringify(shown)})`)
  msg = await morning(driven)
  check(msg === `Pick-up at ${soon}. Your driver is Ama Check, ${DRIVER}, in ${ama.car}.`, `and so does the morning message (${msg})`)
  const named = await waitFor(() => events('tripdays.driver_in_morning', driven.code), x => x.length)
  check(named.length >= 1 && JSON.stringify(named[0]).includes(driven.line), `which is written down by the line's id (${named.length})`)
  shown = await pickupOf(undriven)
  msg = await morning(undriven)
  check(shown?.driver === null && shown.phone === PARTNER && theirs(msg) && !(await events('tripdays.driver_in_morning', undriven.code)).length, `no driver entered: the partner's number, as before (${JSON.stringify(shown)}; ${msg})`)
  const link = await anon('POST', `/api/bookings/${driven.code}/share`, { token: driven.token, on: true }, `10.98.0.${++ip}`)
  const family = await anon('GET', `/api/live/${String(link.json?.path ?? '').split('/').pop()}`, undefined, `10.98.0.${++ip}`)
  check(family.status === 200 && family.json?.stops?.length > 0 && !family.text.includes('Ama Check') && !family.text.includes(DRIVER.slice(1)) && !family.text.includes(ama.car), `the family link has no driver (${link.status}, ${family.status})`)
  // A later day's pick-up waits for its own day, as the message does
  const stay = await todayTrip([SLUG.car, SLUG.own, SLUG.other])
  // Only a trip with a night has a second day: the third stop's product stands in for it from here on
  await q(`UPDATE product SET kind = 'stay_night' WHERE slug = $1`, [SLUG.other])
  await q('UPDATE booking SET nights = 1 WHERE code = $1', [stay.code])
  await q('UPDATE booking_line SET day = 1, on_date = current_date + 1 WHERE id = $1', [stay.lines[1].id])
  const entered = await first('PUT', `${API}/stops/${stay.lines[1].id}/driver`, { ...ama, name: 'Tomorrow Check' }); await idle()
  const later = (await dayOf(stay))?.stops?.find(x => x.lineId === stay.lines[1].id)
  check(entered.status === 200 && !!later && later.date === inDays(1) && later.transfer && later.driver === null, `tomorrow's pick-up, its driver entered, shows none on today's page (${entered.status} ${JSON.stringify(later && { date: later.date, driver: later.driver })})`)
  // The tidy clears the row (driverDays after the trip): gone from both
  await q('DELETE FROM trip_driver WHERE booking_line_id = $1', [driven.line])
  shown = await pickupOf(driven)
  msg = await morning(driven)
  check(shown?.driver === null && theirs(msg), `the row cleared: gone from the page and the message (${JSON.stringify(shown)}; ${msg})`)

  console.log('== nothing about anyone in the logs')
  const out = readFileSync(LOG, 'utf8').slice(logFrom)
  const numbers = /24 ?000 ?008[1-6]|20 ?555 ?018[12]/
  check(out.length > 1000 && !numbers.test(out) && !out.includes(NAME) && !out.includes('Kofi Check') && !out.includes('Ama Check') && !out.includes('[unhandled]'), 'the server\'s log')
  const trail = JSON.stringify(await q('SELECT e.*, w.about, w.reason, w.error FROM activity_event e LEFT JOIN activity_words w ON w.event_id = e.id WHERE e.at >= $1', [startedAt]))
  check(trail.includes('tripdays.chased') && !numbers.test(trail) && !trail.includes(NAME) && !trail.includes('Kofi Check') && !trail.includes('Ama Check'), 'the event log')
}

const hadTwoStep = (await one('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail]))?.was ?? false
try { await work() }
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await stop().catch(() => {})
  await q('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, hadTwoStep])
  closeSync(log)
  await q(`DELETE FROM pgboss.job WHERE name = 'tripdays.next'`)
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  for (const x of before.settings) await q('INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, $4)', [x.key, JSON.stringify(x.value), x.updated_by, x.updated_at])
  await q('DELETE FROM duty_call WHERE created_at >= $1', [startedAt])
  await q('DELETE FROM duty_day')
  await q('DELETE FROM duty_person WHERE created_at >= $1', [startedAt])
  await q('UPDATE duty_person SET ended_at = NULL WHERE id = ANY($1)', [before.roster.map(x => x.id)])
  await q('DELETE FROM rule_run WHERE created_at >= $1', [startedAt])
  await q(`DELETE FROM rule_measure WHERE measure IN ('stops_confirmed_by', 'driver_details_by')`)
  await q('DELETE FROM message_log WHERE created_at >= $1', [startedAt])
  await q('DELETE FROM whatsapp_event WHERE received_at >= $1', [startedAt])
  await q('DELETE FROM whatsapp_chat WHERE contact = ANY($1)', [[GUEST, PARTNER, FIRST]])
  await q('DELETE FROM money_attention WHERE booking_code = ANY($1)', [made.codes])
  for (const t of ['payment_refund', 'hold', 'payment']) await q(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [made.codes])
  await q('DELETE FROM booking WHERE code = ANY($1)', [made.codes])
  await q('DELETE FROM payment_event WHERE event_key = ANY($1)', [made.eventKeys])
  await q('DELETE FROM slot WHERE product_id = ANY($1)', [made.products])
  await q('DELETE FROM product WHERE id = ANY($1)', [made.products])
  await q('DELETE FROM "user" WHERE id = ANY($1)', [made.users])
  await q('DELETE FROM partnership WHERE partner_organization_id = ANY($1)', [made.orgs])
  await q('DELETE FROM organization WHERE id = ANY($1)', [made.orgs])
  await db.end()
  paystack.close()
  for (const x of [meta, arkesel]) x.close()
}
if (failures.length) {
  console.error(`\n${failures.length} trip days check(s) failed`)
  process.exit(1)
}
console.log('\nAll trip days checks passed')
