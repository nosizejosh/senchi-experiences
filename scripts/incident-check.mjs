#!/usr/bin/env node
/**
 * When a trip goes wrong, end to end (#1113, D476, D477), with stand-ins for
 * Paystack and Arkesel. Starts its own copy of the production build with
 * WhatsApp off, so no other server may run on this database.
 *
 * - who may, each way in; the runbooks and emergency numbers: read by whoever
 *   is on duty, changed by a sys-admin with two-step sign-in, every version kept;
 * - somebody hurt: the numbers and the nearest hospital, before anything else;
 * - one nobody has taken: duty called, R28's playbook at its minute, the first
 *   response timed from when we were told;
 * - every amount held against the booking's own preview; beyond the terms, a
 *   request that moves nothing until somebody else approves it, never twice for
 *   the same money, and shared between those who paid;
 * - yesterday's trips and stays still going on;
 * - a message to the guest once, however often it is pressed;
 * - closing it opens a corrective action once; a forgotten guest's words go;
 * - no number, name or typed word in the server's log or the event log.
 *
 * Usage: SERVER_LOG=server.log NODE_ENV=test node scripts/incident-check.mjs
 * Needs the smoke test's environment and the catalogue seeds. Removes what it made.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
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
const LOG = process.env.SERVER_LOG ?? '/tmp/incident-check.log'
const logFrom = (() => { try { return readFileSync(LOG, 'utf8').length } catch { return 0 } })()
const [TOKEN, SECRET, PHONE_ID] = ['ci-whatsapp-access-token', 'ci-whatsapp-app-secret', '100200300400500']
const GUEST = '+233240000081'
const PARTNER = '+233205550181'
const FIRST = '+233240000083'
const SECOND = '+233240000084'
const STRANGER = '+233240000085'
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
const log = openSync(LOG, 'a')
let server, exited, browser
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

const [admin, first, plain, anon, owner] = Array.from({ length: 5 }, () => person(H))
const made = { users: [], orgs: [], products: [], codes: [], eventKeys: [] }
let ip = 0
const API = '/api/trip-days'

/** Straight into the settings: who may save them is rulebook-check's. A time past midnight never comes */
const setting = (key, value) => q('INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()', [key, JSON.stringify(value)])
/** As they ship, but that partners are asked at any hour: this check may run at night */
const DAYS = { callMinutes: 10, callRounds: 3, chaseMinutes: 60, chaseTimes: 3, nights: 'any', nightFrom: 1260, nightTo: 360, handMinutes: 10, standIns: 3, driverDays: 30 }
const settle = () => sleep(16_000)
async function look() {
  const r = await admin('POST', '/api/admin/playbooks/look')
  if (r.status !== 202) throw new Error(`asking for a look returned ${r.status}`)
  const state = await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [r.json.job]))?.state, x => ['completed', 'failed'].includes(x), { ceilingMs: 60_000 })
  if (state !== 'completed') throw new Error(`the look: ${state}`)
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
  return { code: r.json.code, lines, line: lines[0].id }
}
const SLUG = { own: `td-own-${s}`, ask: `td-ask-${s}`, other: `td-other-${s}` }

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
const MINE = `key IN ('rules.r28', 'rules.playbooks', 'rules.trip_days')`
const before = { settings: await q(`SELECT key, value, updated_by, updated_at FROM platform_setting WHERE ${MINE}`), roster: await q('SELECT id FROM duty_person WHERE ended_at IS NULL') }

async function work() {
  await q('UPDATE duty_person SET ended_at = now() WHERE ended_at IS NULL')
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  await setting('rules.trip_days', DAYS)
  await start(false)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  await q('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
  const adminId = (await one('SELECT id FROM "user" WHERE email = $1', [adminEmail])).id
  const mine = await makePartner(`td-mine-${s}`, `Check Boats ${s}`, PARTNER)
  const next = await makePartner(`td-next-${s}`, `Check Canoes ${s}`, '+233205550182')
  const cruise = await makeProduct(mine, SLUG.ask, 'Check cruise', { mode: 'instant', times: ['23:58', '23:59'] })
  await makeProduct(next, SLUG.other, 'Check canoe', { mode: 'instant', times: ['23:59'] })
  await makeProduct({ id: host, deal: null }, SLUG.own, 'Check own walk', { mode: 'instant', times: ['23:59'] })
  // By the VRA Hospital, and 78 km from it
  await q('UPDATE product SET lat = 6.27, lng = 0.06 WHERE id = $1', [cruise])
  const firstId = await makeUser(first, platform, 'member', 'Esi Duty')
  await makeUser(plain, null, null, 'Nobody Here')
  await makeUser(owner, mine.id, 'owner', 'Boat Owner')
  const all = [0, 1, 2, 3, 4, 5, 6]
  const INC = `${API}/incidents`

  console.log('== who may')
  const nobody = randomUUID()
  const [key, key2] = [randomUUID(), randomUUID()]
  const routes = [['GET', INC], ['POST', INC, {}], ['GET', `${INC}/${nobody}`], ['POST', `${INC}/${nobody}/take`], ['POST', `${INC}/${nobody}/told`, {}], ['POST', `${INC}/${nobody}/steps`, {}], ['POST', `${INC}/${nobody}/note`, {}], ['POST', `${INC}/${nobody}/message`, { words: 'Hello there', key }], ['POST', `${INC}/${nobody}/refund`, { amountPesewas: 100, why: 'Because', key }], ['POST', `${INC}/${nobody}/close`, {}], ['POST', `${INC}/${nobody}/reopen`], ['GET', `${API}/runbooks/medical`], ['PUT', `${API}/runbooks/medical`, {}]]
  const codes = async who => [...new Set((await Promise.all(routes.map(([m, p, b]) => who(m, p, b)))).map(x => x.status))].join()
  const seen = { out: await codes(anon), plain: await codes(plain), partner: await codes(owner), team: await codes(first) }
  check(seen.out === '401' && seen.plain === '403' && seen.partner === '403' && seen.team === '403', `every route: signed out 401; somebody else, a partner, one of the team who isn't on duty 403 (${JSON.stringify(seen)})`)
  for (const path of ['incidents', 'runbooks', `incidents/${nobody}`]) check((await first('GET', `/admin/82brands/trip-days/${path}`)).status === 404 && (await anon('GET', `/admin/82brands/trip-days/${path}`)).status === 302, `the page ${path.slice(0, 12)}: 404 for them, sign-in when signed out`)
  let v = (await admin('GET', `${API}/roster`)).json
  r = await admin('PUT', `${API}/roster`, { people: [{ userId: firstId, phone: '024 000 0083', weekdays: all }, { userId: adminId, phone: '024 000 0084', weekdays: all }], reason: 'Incidents check', basedOn: v.version })
  if (r.status !== 200) throw new Error(`the roster: ${r.status}`)

  console.log('== the runbooks')
  const RB = `${API}/runbooks`
  r = await first('GET', `${RB}/emergency`)
  check(r.json?.versions.length === 1 && r.json.versions[0].version === 0 && r.json.versions[0].content.numbers[0].number === '112' && r.json.versions[0].content.hospitals[0].name === 'VRA Hospital, Akosombo' && r.json.canEdit === false && [...r.json.versions[0].content.numbers, ...r.json.versions[0].content.hospitals].every(x => x.rungOn === null), 'the numbers as they began: 112 first, the VRA Hospital, none said to be rung')
  const emergency = r.json.versions[0].content
  const put = (who, kind, content, basedOn, reason = 'Incidents check') => who('PUT', `${RB}/${kind}`, { content, basedOn, reason })
  check((await put(first, 'emergency', emergency, 0)).status === 403, 'somebody on duty reads them and can\'t change them')
  await q('UPDATE "user" SET two_factor_enabled = false WHERE email = $1', [adminEmail])
  check((await put(admin, 'emergency', emergency, 0)).status === 403, 'nor a sys-admin without two-step sign-in')
  await q('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
  const bad = [await put(admin, 'emergency', { ...emergency, numbers: [] }, 0), await put(admin, 'emergency', { ...emergency, numbers: [{ name: 'X1', number: 'ring me', rungOn: null }] }, 0), await put(admin, 'emergency', { ...emergency, numbers: [{ ...emergency.numbers[0], rungOn: inDays(2) }] }, 0), await put(admin, 'weather', { steps: [], message: '' }, 0), await put(admin, 'weather', { steps: [{ id: 'a', text: 'Ring them', opens: null }], message: 'Hi {phone}' }, 0), await put(admin, 'emergency', emergency, 0, ''), await put(admin, 'fire', emergency, 0)]
  check(bad.map(x => x.status).join() === '422,422,422,422,422,400,404', `no numbers, not a number, rung on a day to come, no steps, a word it can't fill in, no reason, no such runbook: ${bad.map(x => x.status)}`)
  const far = { name: 'Check Hospital, Accra', address: 'Accra', lat: 5.6, lng: -0.18, number: '024 000 0099', rungOn: inDays(0) }
  r = await put(admin, 'emergency', { ...emergency, hospitals: [far, ...emergency.hospitals] }, 0)
  check(r.status === 200 && r.json.versions[0].version === 1 && r.json.versions[0].content.hospitals[0].number === '+233240000099' && r.json.versions[1].version === 0, 'saved as the next version; the first stays')
  check((await put(admin, 'emergency', emergency, 0)).status === 409, 'an older page can\'t undo it: 409')
  const noShow = (await first('GET', `${RB}/partner_no_show`)).json.versions[0].content

  console.log('== somebody is hurt')
  const b1 = await book([SLUG.ask, SLUG.other], inDays(1))
  const ours = b1.lines.find(l => l.product_slug === SLUG.ask), theirs = b1.lines.find(l => l.product_slug === SLUG.other)
  const board = (await first('GET', API)).json
  const onBoard = board.trips.tomorrow.find(t => t.code === b1.code).stops.find(x => x.lineId === ours.id)
  check(board.emergency.numbers[0].number === '112' && board.emergency.hospitals.length === 2 && onBoard.at?.lat === 6.27, 'the board has the numbers and where the stop is before anything is asked')
  const report = (who, line, kind, o = {}) => who('POST', INC, { line, kind, mine: true, ...o })
  r = await report(first, ours.id, 'medical')
  const hurt = r.json.id
  const view = async (id, who = first) => (await who('GET', `${INC}/${id}`)).json
  let i = await view(hurt)
  check(r.status === 201 && i.emergency.numbers[0].number === '112' && i.emergency.near[0].hospital.name === 'VRA Hospital, Akosombo' && i.emergency.near[0].metres < 2000 && i.emergency.near[1].metres > 70_000 && i.message === '', `the nearest hospital first, ${i.emergency?.near[0].metres} m; the other ${i.emergency?.near[1].metres} m; nothing drafted`)
  check(i.answeredBy !== null && i.steps[0].id === 'safe' && !JSON.stringify(i).includes(NAME) && !JSON.stringify(i).includes('0000081'), 'whoever opened it has it; no name or number of the guest is in it')
  const again = await report(admin, ours.id, 'medical', { mine: false })
  check(again.status === 200 && again.json.already && again.json.id === hurt && again.json.by === 'Esi Duty' && !(await one('SELECT 1 AS x FROM duty_call WHERE subject = $1', [`incident:${hurt}`])), `reported again: the same one, with who has it, and nobody is called (${again.json?.by})`)
  const tell = (id, minutesAgo) => first('POST', `${INC}/${id}/told`, { toldAt: new Date(Date.now() - minutesAgo * 60_000).toISOString() })
  check((await tell(hurt, -3)).status === 422 && (await tell(hurt, 26 * 60)).status === 422 && (await tell(hurt, 12)).status === 200 && (i = await view(hurt)) && (new Date(i.answeredAt) - new Date(i.toldAt)) / 60_000 > 11 && i.log.some(x => x.what === 'told' && x.told === i.toldAt), 'we were told twelve minutes earlier: put right, and timed from then; not after somebody took it, nor a day before')

  console.log('== the partner didn\'t come, and nobody has it')
  const told = new Date(Date.now() - 20 * 60_000).toISOString()
  check((await report(first, ours.id, 'partner_no_show', { toldAt: new Date(Date.now() - 30 * 3_600_000).toISOString() })).status === 422 && (await report(first, nobody, 'weather')).status === 404 && (await report(first, ours.id, 'fire')).status === 400, 'told more than a day ago 422; no such stop 404; no such trouble 400')
  await setting('rules.playbooks', { 'incident-call': 'on' })
  await setting('rules.r28', { minutes: 15, level: 2, moneyLevel: 1 })
  await settle()
  r = await report(first, ours.id, 'partner_no_show', { mine: false, toldAt: told })
  const gone = r.json.id
  await idle()
  const twice = await report(admin, ours.id, 'partner_no_show', { mine: false })
  check(twice.json.id === gone && twice.json.by === null && Number((await one('SELECT count(*) AS n FROM duty_call WHERE subject = $1', [`incident:${gone}`])).n) === 1, 'reported again before anybody has it: still being called, by the one call')
  const call = await one('SELECT * FROM duty_call WHERE subject = $1', [`incident:${gone}`])
  check(call?.status === 'calling' && texts(FIRST).length === 1 && /Partner didn't come: Check cruise/.test(texts(FIRST)[0]) && texts(FIRST)[0].includes(b1.code) && !texts(FIRST)[0].includes(NAME), `whoever is on duty is called: ${texts(FIRST)[0]}`)
  const looked = await waitFor(() => one(`SELECT * FROM rule_run WHERE playbook = 'incident-call' AND subject = $1`, [`incident:${gone}`]), x => x && ['done', 'nothing'].includes(x.status), { ceilingMs: 60_000 })
  check(looked?.status === 'done' && looked.crossed[0].value > 15 && texts(FIRST).length === 1, `over R28's 15 minutes its playbook looks at once, and calls nobody twice (${looked?.status}, ${looked?.crossed?.[0]?.value}: ${looked?.result})`)
  const open = (await first('GET', API)).json
  check(open.incidents.length === 2 && open.trips.tomorrow.find(t => t.code === b1.code).trouble && open.calls.some(c => c.incident === gone), 'it is on the board, and so is the call')
  const taken = await Promise.all([first, admin].map(p => p('POST', `${API}/calls/${call.id}/take`)))
  i = await view(gone)
  check(taken.filter(x => x.json.mine).length === 1 && i.answeredAt && (new Date(i.answeredAt) - new Date(i.toldAt)) / 60_000 >= 20, 'taking the call is the first response, timed from when we were told')
  await look()
  check((await one(`SELECT ended_at FROM rule_run WHERE id = $1`, [looked.id])).ended_at !== null, 'and the breach is over')
  const measured = await one(`SELECT value, unit, why FROM rule_measure WHERE measure = 'incident_first_response' AND part = '' ORDER BY day DESC LIMIT 1`)
  check(Number(measured?.value) >= 20 && measured.unit === 'count', `R28's number is the slowest of today: ${measured?.value} minutes`)

  // Told on one day and taken on the next: it counts on the day it was taken
  const real = await one('SELECT told_at, answered_at FROM trip_incident WHERE id = $1', [gone])
  await q(`UPDATE trip_incident SET told_at = date_trunc('day', now()) - interval '10 hours', answered_at = date_trunc('day', now()) WHERE id = $1`, [gone])
  await look()
  const late28 = await one(`SELECT value FROM rule_measure WHERE measure = 'incident_first_response' AND part = '' ORDER BY day DESC LIMIT 1`)
  check(Number(late28?.value) === 600, `told before midnight and taken after it, it isn't lost: ${late28?.value} minutes`)
  await q('UPDATE trip_incident SET told_at = $2, answered_at = $3 WHERE id = $1', [gone, real.told_at, real.answered_at])

  console.log('== its steps')
  check(i.steps.map(x => x.text).join() === noShow.steps.map(x => x.text).join() && i.message.includes('Check cruise at 23:5'), `the runbook as it is, with the stop filled in: ${i.message}`)
  await put(admin, 'partner_no_show', { steps: [{ id: 'only', text: 'Ring Josh', opens: null }], message: '' }, 0)
  check((await view(gone)).steps.length === noShow.steps.length, 'a runbook changed since leaves this one as it began')
  const step = (id, name, done, who = first) => who('POST', `${INC}/${id}/steps`, { step: name, done })
  await Promise.all([step(gone, 'partner', true), step(gone, 'partner', true, admin)])
  await step(gone, 'guest', true); await step(gone, 'guest', false)
  i = await view(gone)
  check(i.steps[0].done && !i.steps[1].done && i.log.filter(l => l.what === 'step_done').length === 2 && (await step(gone, 'none', true)).status === 404, 'ticked by two at once: once; unticked; no such step 404')
  r = await first('GET', `${API}/stops/${ours.id}/stand-ins`)
  check(r.json?.standIns.some(x => x.product === SLUG.other), 'who could stand in')

  console.log('== what the guest can have: the engine\'s own amounts')
  const paid = Number((await one(`SELECT sum(amount_pesewas) AS n FROM payment p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 AND p.status = 'success'`, [b1.code])).n)
  const cancel = async why => (await admin('GET', `/api/host/senchi/bookings/${b1.code}/cancel?why=${why}`)).json
  const [full, own] = [await cancel('full_refund'), await cancel('guest')]
  const remedy = (x, k) => x.remedies.find(y => y.key === k)
  check(paid > 0 && full.refundPesewas === paid && remedy(i, 'everything')?.amountPesewas === full.refundPesewas && remedy(i, 'everything').onBooking && remedy(i, 'another_day')?.amountPesewas === 0, `a partner's fault: everything back (${remedy(i, 'everything')?.title}) or another day at no cost`)
  check(remedy(i, 'this_stop')?.amountPesewas === ours.amount_pesewas && remedy(i, 'this_stop').askUpTo === paid, `or this stop alone, ${remedy(i, 'this_stop')?.title}, asked for`)
  const late = (await report(first, theirs.id, 'late_guest')).json.id
  const l = await view(late)
  check(remedy(l, 'own_terms')?.amountPesewas === own.refundPesewas && own.refundPesewas < paid && !remedy(l, 'everything') && remedy(l, 'more')?.askUpTo === paid, `a guest who is late: their own terms (${remedy(l, 'own_terms')?.title}), never everything`)

  console.log('== money beyond the terms waits for somebody else')
  const ask = (id, amountPesewas, k, who = first, why = 'The boat never came') => who('POST', `${INC}/${id}/refund`, { amountPesewas, why, key: k })
  check((await ask(gone, paid + 1, randomUUID())).status === 422 && (await ask(gone, 50, randomUUID())).status === 400 && (await ask(gone, 1000, randomUUID(), first, '')).status === 422, 'more than they paid 422; under GH₵1 400; no reason 422')
  const [a1, a2] = await Promise.all([ask(gone, ours.amount_pesewas, key), ask(gone, ours.amount_pesewas, key)])
  const waiting = await q(`SELECT * FROM approval WHERE requested_by = $1 AND created_at >= $2`, [firstId, startedAt])
  const refunds = async () => Number((await one(`SELECT count(*) AS n FROM payment_refund f JOIN payment p ON p.id = f.payment_id JOIN booking b ON b.id = p.booking_id WHERE b.code = $1`, [b1.code])).n)
  check([a1, a2].some(x => x.status === 201) && [a1, a2].every(x => [201, 409].includes(x.status)) && waiting.length === 1 && waiting[0].status === 'waiting' && waiting[0].input.amountPesewas === ours.amount_pesewas && await refunds() === 0, `pressed twice: one request in the approvals inbox, and nothing has gone back (${waiting.length}, ${waiting[0]?.status})`)
  const [same, more] = [await ask(gone, ours.amount_pesewas, key), await ask(gone, ours.amount_pesewas + 100, key)]
  check(same.status === 201 && same.json.asked === 1 && more.status === 409 && Number((await one('SELECT count(*) AS n FROM approval WHERE requested_by = $1 AND created_at >= $2', [firstId, startedAt])).n) === 1, `pressed again after a lost answer it says one waits, and asks for no more; for another amount 409 (${same.status}, ${more.status})`)
  i = await view(gone)
  check(!remedy(i, 'this_stop') && /asked for already/.test(remedy(i, 'more')?.says) && remedy(i, 'more').askUpTo === paid - ours.amount_pesewas && (await ask(gone, paid - ours.amount_pesewas + 100, randomUUID(), admin)).status === 422, `while it waits, nobody can ask for the same money: ${remedy(i, 'more')?.says}`)
  const inbox = (await admin('GET', '/api/admin/approvals')).json.waiting.find(x => x.id === waiting[0].id)
  r = await admin('POST', `/api/admin/approvals/${waiting[0].id}/approve`, { seal: inbox?.seal })
  i = await view(gone)
  check(r.status === 200 && await refunds() === 1 && i.log.find(x => x.what === 'refund_asked').approvals[0] === 'approved', `approved by another: it goes, and the incident says so (${r.status}, ${i.log.find(x => x.what === 'refund_asked')?.approvals})`)

  check(!remedy(i, 'this_stop') && remedy(i, 'more').askUpTo === paid - ours.amount_pesewas, 'and once it has gone, the stop\'s price isn\'t offered again')

  // Two friends paid half each, and one ordered breakfast on top (D179, #66)
  const pair = await book([SLUG.ask], inDays(1))
  const p1 = await one('SELECT p.*, b.id AS b FROM payment p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1', [pair.code])
  const half = Math.floor(p1.amount_pesewas / 2)
  const payer = (await one(`INSERT INTO booking_payer (id, organization_id, booking_id, number, name) VALUES (gen_random_uuid(), $1, $2, 2, $3) RETURNING id`, [host, p1.b, NAME])).id
  // Everything about the first row before the second is written, or changing it would keep it again after
  await q('UPDATE payment SET amount_pesewas = $2, paystack_transaction_id = NULL WHERE id = $1', [p1.id, p1.amount_pesewas - half])
  // The friend paid first, though their row was written second: whose refund is asked for first follows who paid, not how the rows are kept (#1310)
  await q(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paid_at, paystack_transaction_id) SELECT gen_random_uuid(), $1, $2, $3, 'share', 1, $4, $5, 'success', paid_at - interval '1 minute', $7 FROM payment WHERE id = $6`, [host, p1.b, payer, `${pair.code}-2-1`, half, p1.id, paystack.state.nextId++])
  const theirsToo = (await report(first, pair.line, 'complaint')).json.id
  const splitKey = randomUUID()
  // Paystack never took the second one, it seems: the first half is asked for, the second refused
  const refused = await ask(theirsToo, 20_000, splitKey, admin)
  const halves = () => q(`SELECT input->>'reference' AS ref, (input->>'amountPesewas')::int AS n FROM approval WHERE input->>'reference' LIKE $1`, [`${pair.code}%`])
  const onlyOne = (await halves()).length
  await q('UPDATE payment SET paystack_transaction_id = $2 WHERE id = $1', [p1.id, p1.paystack_transaction_id])
  const whole = await ask(theirsToo, 20_000, splitKey, admin)
  const both = await halves()
  check(refused.status === 409 && onlyOne === 1 && whole.status === 201 && whole.json.asked === 2, `half of it refused says so, and pressed again only the rest is asked for (${refused.status}, ${onlyOne}, then ${whole.status}, ${whole.json?.asked})`)
  check(both.length === 2 && new Set(both.map(x => x.ref)).size === 2 && both.every(x => Math.abs(x.n - 10_000) <= 1) && both.reduce((n, x) => n + x.n, 0) === 20_000, `two who paid half each get half each back (${both.map(x => x.n)})`)
  await q(`UPDATE booking SET on_credit_at = now(), credit_due_on = current_date WHERE code = $1`, [pair.code])
  const owed = await view(theirsToo)
  const noShowOn = (await report(first, pair.line, 'partner_no_show')).json.id
  check(!owed.remedies.some(x => x.askUpTo) && /invoice/.test(remedy(owed, 'more')?.title) && (await ask(theirsToo, 1000, randomUUID())).status === 409 && remedy(await view(noShowOn), 'another_day')?.onBooking === false, `on a company's account nothing is asked for here, and another day isn't promised: ${remedy(await view(noShowOn), 'another_day')?.says}`)
  await q('UPDATE booking SET on_credit_at = NULL, credit_due_on = NULL WHERE code = $1', [pair.code])
  check((await view(noShowOn)).remedies.find(x => x.key === 'another_day').onBooking, 'off it, another day is offered')
  // Cancelled while it is still open: they can be rung, and the stop that came off isn't offered back
  await q(`UPDATE booking_line SET status = 'cancelled' WHERE booking_id = $1`, [p1.b])
  await q(`UPDATE booking SET status = 'cancelled', cancel_reason = 'guest', cancelled_at = now() WHERE id = $1`, [p1.b])
  const reached = await first('GET', `${API}/bookings/${pair.code}/contact`)
  check(reached.status === 200 && reached.json.phone === GUEST && !remedy(await view(theirsToo), 'this_stop'), `the booking cancelled with it open: the guest can still be rung (${reached.status}), and a stop that came off isn't given back again`)

  console.log('== yesterday, and a stay still going on')
  const old = await book([SLUG.own], inDays(1))
  const back = (days, kind, nights) => Promise.all([q('UPDATE booking SET on_date = current_date - $2::int, nights = $3 WHERE code = $1', [old.code, days, nights]), q('UPDATE booking_line SET on_date = current_date - $2::int WHERE id = $1', [old.line, days]), q('UPDATE product SET kind = $2 WHERE slug = $1', [SLUG.own, kind])])
  await back(1, 'experience', null)
  let now3 = (await first('GET', API)).json.trips
  const has3 = day => now3[day].some(t => t.code === old.code)
  check(has3('yesterday') && !has3('today') && !has3('tomorrow') && now3.yesterday.every(t => t.over), 'yesterday\'s trips are there, after midnight')
  await back(3, 'stay_night', 5)
  now3 = (await first('GET', API)).json.trips
  const staying = now3.today.find(t => t.code === old.code)?.stops[0]
  const ill = await report(first, old.line, 'medical')
  check(staying?.staying === inDays(2) && !has3('yesterday') && ill.status === 201 && (await first('GET', `${API}/bookings/${old.code}/contact`)).status === 200, `a guest on day four of a stay is on today's board, and can be written down and rung (until ${staying?.staying}, ${ill.status})`)
  await back(3, 'stay_night', 1)
  check((await report(first, old.line, 'complaint')).status === 404, 'a stay that is over isn\'t')
  await back(-1, 'experience', null)

  console.log('== a message to the guest')
  const news = () => texts(GUEST).filter(t => /We found another boat/.test(t))
  const write = (id, words, k, who = first) => who('POST', `${INC}/${id}/message`, { words, key: k })
  const sentTwo = await Promise.all([write(gone, '  We found another boat.\nIt leaves at 23:59 ', key2), write(gone, 'We found another boat. It leaves at 23:59', key2)])
  check(sentTwo.every(x => x.status === 200) && news().length === 1 && news()[0].includes('We found another boat. It leaves at 23:59.') && news()[0].includes(b1.code), `pressed twice: one, in one line: ${news()[0]?.slice(0, 120)}`)
  check((await write(gone, 'We found another boat. It leaves at 23:45', key2)).status === 409 && news().length === 1, 'the same press with other words isn\'t sent as the first ones: 409')
  check((await write(late, 'Other words', key2)).status === 409 && (await write(gone, 'x', randomUUID())).status === 422, 'another incident\'s press 409; no words 422')
  await first('POST', `${INC}/${gone}/note`, { note: `Spoke to ${NAME}` })

  console.log('== closing it')
  const shut = (id, fault, outcome = 'Another boat took them') => first('POST', `${INC}/${id}/close`, { fault, outcome })
  check((await shut(gone, 'moon')).status === 400 && (await shut(gone, 'partner', '')).status === 422, 'whose doing, and what it came to')
  check((await shut(gone, 'partner')).status === 200 && (await step(gone, 'guest', true)).status === 409, 'closed: nothing is added to it')
  const act = await one(`SELECT * FROM corrective_action WHERE kind = 'incident' AND $1 = ANY(subjects)`, [`partner:${mine.id}`])
  const actions = Number((await one(`SELECT count(*) AS n FROM corrective_action_event WHERE trigger_key = $1`, [`incident:${gone}`])).n)
  check(act?.booking_code === b1.code && act.title === 'Partner didn\'t come: Check cruise' && actions === 1, `a corrective action opened for the partner, once: ${act?.title}`)
  await first('POST', `${INC}/${gone}/reopen`)
  check((await view(gone)).closedAt === null && (await shut(gone, 'partner')).status === 200, 'opened again, and closed again')
  const b2 = await book([SLUG.ask, SLUG.own], inDays(1))
  const second = (await report(first, b2.lines.find(x => x.product_slug === SLUG.ask).id, 'complaint')).json.id
  const mineOwn = (await report(first, b2.lines.find(x => x.product_slug === SLUG.own).id, 'complaint')).json.id
  // The complaint on the pair's booking and its no-show may be theirs until they are closed; the medical one isn't
  const openBefore = (await view(second)).partnerBefore
  await shut(theirsToo, 'guest')
  check(openBefore === 3 && (await view(second)).partnerBefore === 2 && !(await one(`SELECT 1 AS x FROM corrective_action_event e JOIN corrective_action a ON a.id = e.action_id WHERE e.trigger_key = $1 AND $2 = ANY(a.subjects)`, [`incident:${theirsToo}`, `partner:${mine.id}`])) && !!(await one(`SELECT 1 AS x FROM corrective_action_event WHERE trigger_key = $1`, [`incident:${theirsToo}`])), `closed as the guest's doing, it is off the partner's record (${openBefore}, then 2)`)
  check((await shut(mineOwn, 'partner')).status === 422 && (await shut(mineOwn, 'us')).status === 200, 'the host\'s own stop is never a partner\'s doing')

  console.log('== on a phone and a laptop')
  const b3 = await book([SLUG.ask], inDays(1))
  if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true })
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  const errors = []
  for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1366, height: 768 }]]) {
    const ctx = await browser.newContext({ viewport, hasTouch: size === 'phone', isMobile: size === 'phone', serviceWorkers: 'block' })
    const page = await ctx.newPage()
    page.on('pageerror', e => errors.push(`${size}: ${e.message}`))
    await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: `td-esi-duty-${s}@example.com`, password: `Td-${s}-Passw0rd!` }, headers: { origin: H, 'x-forwarded-for': `10.98.0.${++ip}` } })
    const settled = () => page.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running'))
    const looks = async (what) => {
      await settled()
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      check(!violations.length && wide <= 0, `${size}, ${what}: no axe problems, nothing wider than the screen${violations.map(v => ` (${v.id}: ${v.nodes[0]?.target?.join(' ')})`).join('')}${wide > 0 ? ` (${wide}px)` : ''}`)
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${size}-${what.replace(/\W+/g, '-')}.png` })
    }
    await page.goto(`${H}/admin/82brands/trip-days`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Emergency' }).click()
    check(await page.getByRole('link', { name: /Any emergency: 112/ }).isVisible(), `${size}: the numbers are one tap away with no stop chosen`)
    await looks('emergency')
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    await looks('the board')
    await page.getByRole('tab', { name: /Tomorrow/ }).click()
    const trip = page.getByRole('article', { name: new RegExp(b3.code) })
    await trip.getByRole('button', { name: 'Something\'s wrong' }).click()
    await looks('the kinds of trouble')
    // No signal: the numbers are there all the same, and it says what isn't written down
    await ctx.setOffline(true)
    await page.getByRole('button', { name: /Medical or safety/ }).click()
    const call112 = page.getByRole('link', { name: /Any emergency: 112/ })
    await page.getByText('Not written down yet. Ring first, then try again.').waitFor()
    check(await call112.getAttribute('href') === 'tel:112' && await page.getByText('VRA Hospital, Akosombo').isVisible() && await page.getByText('Not rung yet').first().isVisible(), `${size}: with no signal, 112 and the hospital are on the screen at once, and say nobody has rung them`)
    await looks('medical, before anything else')
    // The board asks again every 30 seconds: with no answer, nothing on it goes
    const stale = page.getByText(/No signal, or no answer\. This is from \d\d:\d\d/)
    await stale.waitFor({ state: 'attached', timeout: 45_000 })
    check(await call112.isVisible(), `${size}: half a minute later the board has asked and had no answer, and 112 is still there`)
    await ctx.setOffline(false)
    await page.getByRole('link', { name: 'Open the steps' }).waitFor()
    check(true, `${size}: the signal back, it is written down by itself`)
    await page.getByRole('link', { name: 'Open the steps' }).click()
    await page.getByRole('heading', { name: 'Ring for help first' }).waitFor()
    const [numbersAt, stepsAt] = await Promise.all([page.getByRole('region', { name: 'Emergency numbers' }).boundingBox(), page.getByRole('list', { name: 'Steps' }).boundingBox()])
    check(numbersAt.y < stepsAt.y, `${size}: on its page they are above the steps too`)
    await looks('a medical incident')
    if (size === 'phone') {
      await ctx.setOffline(true)
      await stale.waitFor({ timeout: 45_000 })
      check(await call112.isVisible() && await page.getByRole('list', { name: 'Steps' }).isVisible(), 'and on its own page the numbers and the steps stay too')
      await ctx.setOffline(false)
    }
    await page.goto(`${H}/admin/82brands/trip-days/incidents/${second}`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'What they can have' }).click()
    await page.getByRole('button', { name: 'Ask for it' }).first().click()
    await page.getByRole('dialog', { name: 'Ask for money back' }).waitFor()
    await looks('asking for money back')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'The message' }).click()
    await looks('a complaint')
    await page.goto(`${H}/admin/82brands/trip-days/incidents`, { waitUntil: 'networkidle' })
    await looks('what went wrong')
    await page.goto(`${H}/admin/82brands/trip-days/runbooks?kind=partner_no_show`, { waitUntil: 'networkidle' })
    check(!await page.getByRole('button', { name: 'Change it' }).isVisible(), `${size}: somebody on duty reads a runbook and has nothing to change it with`)
    await looks('a runbook')
    await ctx.close()
  }
  check(!errors.length, `no page broke (${errors.join('; ') || 'none'})`)

  console.log('== a guest who is forgotten')
  const before8 = Number((await one(`SELECT count(*) AS n FROM trip_incident_event WHERE incident_id = $1 AND words IS NOT NULL`, [gone])).n)
  await q('UPDATE booking SET forgotten_at = now() WHERE code = $1', [b1.code])
  await q(`INSERT INTO pgboss.job (name, data) VALUES ('tripdays.tidy', '{}')`)
  await wakeWorker(db, 'tripdays.tidy')
  const words = await waitFor(async () => Number((await one(`SELECT count(*) AS n FROM trip_incident_event WHERE incident_id = $1 AND words IS NOT NULL`, [gone])).n), n => n === 0)
  const kept = await one('SELECT outcome, message, fault, kind FROM trip_incident WHERE id = $1', [gone])
  check(before8 > 2 && words === 0 && kept.outcome === null && kept.message === '' && kept.fault === 'partner', `what people typed goes that night; what kind it was and whose doing stay (${before8} → ${words})`)
  await q('UPDATE booking SET forgotten_at = NULL WHERE code = $1', [b1.code])

  // #1292, D519: with the setting on, nothing typed after they are forgotten is kept
  await setting('rules.trip_days', { ...DAYS, guestData: 'on' })
  await settle()
  const goneCode = (await one('SELECT booking_code AS code FROM trip_incident WHERE id = $1', [second])).code
  await q('UPDATE booking SET forgotten_at = now() WHERE code = $1', [goneCode])
  await first('POST', `${INC}/${second}/reopen`)
  const noted = await first('POST', `${INC}/${second}/note`, { note: 'Typed afterwards' })
  const wrote = await write(second, 'Typed afterwards', randomUUID())
  const sought = await ask(second, 1000, randomUUID(), first, 'Typed afterwards')
  const shutNow = await shut(second, 'us', 'Typed afterwards')
  const left = await one(`SELECT i.outcome, (SELECT count(*)::int FROM trip_incident_event e WHERE e.incident_id = i.id AND e.words LIKE '%Typed afterwards%') AS words, (SELECT count(*)::int FROM approval a WHERE a.created_at >= $2 AND a.why::text LIKE '%Typed afterwards%') AS asked FROM trip_incident i WHERE i.id = $1`, [second, startedAt])
  check(noted.status === 410 && wrote.status === 410, `a note or a message about a forgotten guest is refused (${noted.status}, ${wrote.status})`)
  check(sought.status === 201 && shutNow.status === 200 && left.words === 0 && left.asked === 0 && left.outcome === null, `money can still be asked for and it can be closed, with nothing typed kept (${sought.status}, ${shutNow.status}, ${JSON.stringify(left)})`)
  await q('UPDATE booking SET forgotten_at = NULL WHERE code = $1', [goneCode])
  await setting('rules.trip_days', DAYS)

  console.log('== nothing about anyone in the logs')
  const out = readFileSync(LOG, 'utf8').slice(logFrom)
  const numbers = /24 ?000 ?008[1-6]|20 ?555 ?018[12]/
  check(out.length > 1000 && !numbers.test(out) && !out.includes(NAME) && !out.includes('another boat') && !out.includes('[unhandled]'), 'the server\'s log')
  const trail = JSON.stringify(await q('SELECT * FROM activity_event WHERE at >= $1', [startedAt]))
  const said = await q(`SELECT action, facts FROM activity_event WHERE at >= $1 AND action LIKE 'incident.%'`, [startedAt])
  // The one word it holds, if it holds any, said by its event
  const leak = JSON.parse(trail).filter(e => numbers.test(JSON.stringify(e)) || JSON.stringify(e).includes(NAME) || JSON.stringify(e).includes('another boat'))
  const missing = ['opened', 'answered', 'step_done', 'step_undone', 'message', 'refund_asked', 'note', 'told', 'closed', 'reopened', 'runbook_changed', 'words_cleared'].filter(x => !said.some(e => e.action === `incident.${x}`))
  check(!missing.length && said.some(e => e.action === 'incident.step_done' && e.facts.step === 'partner') && said.some(e => e.action === 'incident.answered' && e.facts.minutes >= 20) && !numbers.test(trail) && !trail.includes(NAME) && !trail.includes('another boat'), `the event log has every step, with no name, number or words (missing: ${missing.join() || 'none'}; ${JSON.stringify(leak).slice(0, 400)})`)
}

const hadTwoStep = (await one('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail]))?.was ?? false
try { await work() }
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await browser?.close()
  await stop().catch(() => {})
  await q('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, hadTwoStep])
  closeSync(log)
  await q(`DELETE FROM pgboss.job WHERE name = 'tripdays.next'`)
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  for (const x of before.settings) await q('INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, $4)', [x.key, JSON.stringify(x.value), x.updated_by, x.updated_at])
  await q(`DELETE FROM corrective_action_event WHERE trigger_key LIKE 'incident:%' AND created_at >= $1`, [startedAt])
  await q(`DELETE FROM corrective_action WHERE kind = 'incident' AND created_at >= $1`, [startedAt])
  await q('DELETE FROM trip_incident_event WHERE at >= $1', [startedAt])
  await q('DELETE FROM trip_incident WHERE created_at >= $1', [startedAt])
  await q('DELETE FROM runbook_version WHERE created_at >= $1', [startedAt])
  await q('DELETE FROM approval WHERE created_at >= $1', [startedAt])
  await q('DELETE FROM duty_call WHERE created_at >= $1', [startedAt])
  await q('DELETE FROM duty_day')
  await q('DELETE FROM duty_person WHERE created_at >= $1', [startedAt])
  await q('UPDATE duty_person SET ended_at = NULL WHERE id = ANY($1)', [before.roster.map(x => x.id)])
  await q('DELETE FROM rule_run WHERE created_at >= $1', [startedAt])
  await q(`DELETE FROM rule_measure WHERE measure IN ('incident_first_response')`)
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
  console.error(`\n${failures.length} incident check(s) failed`)
  process.exit(1)
}
console.log('\nAll incident checks passed')
