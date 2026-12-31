#!/usr/bin/env node
/**
 * Field reports and scouts' check-ins end to end (#1108, D495, D496), with
 * stand-ins for Arkesel, Resend and GitHub. Starts its own copy of the production
 * build: no other server may run on this database, since its jobs would take
 * these calls.
 *
 * - off, nothing is taken and nothing is shown; who may switch it on;
 * - each way in: signed out, another scout, somebody on the team who isn't on
 *   duty, somebody on duty, a sys-admin;
 * - a safety report calls the first on the roster at once, by text, with
 *   nothing that was typed; sent twice it is one report and one call; past the
 *   day's most it still goes; taking the call answers it and nobody else is
 *   called; it can't be closed without a note, by the route or by the table;
 * - the other kinds: an email to whoever has the kind, a call when it is
 *   urgent and duty's; late, a call or one email more, and nothing once
 *   somebody has it; whoever is on duty reads only what is theirs, and what
 *   they were called about;
 * - a photo is kept once, drawn again, read by whoever may read its report;
 * - an issue: a sys-admin's, once, with contacts taken out and nobody named;
 * - a check-in: one at a time, a missed one calls duty with nothing of where
 *   they went, out or safe ends the calls, off doesn't strand anybody;
 * - what is past its time goes, and nobody's who is still out;
 * - no name, number, place or word in the server's log or the event log.
 *
 * Usage: SERVER_LOG=server.log NODE_ENV=test node scripts/field-report-check.mjs
 * Needs the smoke test's environment. Removes what it made.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import sharp from 'sharp'
import { checker, person, runJob, waitFor, wakeWorker, withTwoStep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD')
  process.exit(2)
}
if (await fetch(`${H}/api/health`).catch(() => null)) {
  console.error('Stop the server on port 3000 first: its jobs would take these calls')
  process.exit(2)
}

const { check, failures } = checker()
const same = (got, want, label) => check(JSON.stringify(got) === JSON.stringify(want), `${label}${JSON.stringify(got) === JSON.stringify(want) ? '' : ` (got ${JSON.stringify(got)}, not ${JSON.stringify(want)})`}`)
const LOG = process.env.SERVER_LOG ?? '/tmp/field-report-check.log'
const logFrom = (() => { try { return readFileSync(LOG, 'utf8').length } catch { return 0 } })()
const logged = () => readFileSync(LOG, 'utf8').slice(logFrom)
const [FIRST, SECOND, SCOUT] = ['+233240000071', '+233240000072', '+233240000073']
const s = randomUUID().slice(0, 6)
const NOTE = `Kwabena fell by the jetty ${s}`
const GOING = `Zongo market ${s}`
const DONE = `Taken home by his sister ${s}`
const PIN = { lat: 6.2719283, lng: 0.0571829 }
const adminEmail = adminEmails.split(',')[0].trim()

const sms = []
const arkesel = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => { sms.push(JSON.parse(raw)); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ status: 'success', data: [{ id: `ark-${sms.length}` }] })) })
})
await new Promise(r => arkesel.listen(4011, '127.0.0.1', r))
const issues = []
let githubDown = false
const github = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    // The security scan's issues are asked for here too: only an issue that is opened counts
    if (req.method !== 'POST') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('[]') }
    if (githubDown === 'silent') { issues.push({ silent: true }); return req.socket.destroy() }
    if (githubDown) { res.writeHead(503); return res.end() }
    issues.push(JSON.parse(raw))
    res.writeHead(201, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ number: 9000 + issues.length, html_url: 'https://github.test/x' }))
  })
})
await new Promise(r => github.listen(4019, r))
const mail = []
let mailDown = false
const resend = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    res.writeHead(mailDown ? 500 : 200, { 'content-type': 'application/json' })
    if (mailDown) return res.end(JSON.stringify({ name: 'internal_server_error', message: 'down' }))
    mail.push({ ...JSON.parse(raw), key: req.headers['idempotency-key'] })
    res.end(JSON.stringify({ id: randomUUID() }))
  })
})
await new Promise(r => resend.listen(4017, r))
/** The emails about one report, by the link in them */
const mails = id => mail.filter(m => m.text?.includes(`report=${id}`))
const texts = to => sms.filter(m => m.recipients[0] === to.slice(1)).map(m => m.message)

const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (text, args = []) => (await db.query(text, args)).rows
const one = async (text, args = []) => (await q(text, args))[0]
const boss = new PgBoss({ connectionString: url, schema: 'pgboss', max: 1, supervise: false, schedule: false })
const startedAt = (await one('SELECT now() AS t')).t

const log = openSync(LOG, 'a')
const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: { ...process.env, NODE_ENV: 'production', PORT: '3000', NUXT_APP_URL: H, NUXT_MESSAGES_LIVE: 'false', NUXT_MESSAGES_ALLOWLIST: [FIRST, SECOND, `fr-esi-${s}@example.com`].join(','), NUXT_RESEND_API_KEY: 're_field_report_check', RESEND_BASE_URL: 'http://localhost:4017', NUXT_SMS_PROVIDER: 'arkesel', NUXT_SMS_API_KEY: 'ci-sms-dummy', NUXT_SMS_SENDER_ID: 'SenchiCI', NUXT_SMS_API_BASE: 'http://localhost:4011', NUXT_GITHUB_API_URL: 'http://localhost:4019', NUXT_GITHUB_ISSUES_TOKEN: 'ci-github-stand-in' },
  stdio: ['ignore', log, log]
})
const exited = new Promise(resolve => server.once('exit', resolve))

const [admin, ama, kojo, esi, plain, nobody] = Array.from({ length: 6 }, () => person(H))
const emails = { ama: `fr-ama-${s}@example.com`, kojo: `fr-kojo-${s}@example.com`, esi: `fr-esi-${s}@example.com`, plain: `fr-plain-${s}@example.com` }
const password = `Fr-${s}-Passw0rd!`
const users = {}
const duty = [randomUUID(), randomUUID()]
let org, wasDay, wasSettings
const today = () => new Date().toISOString().slice(0, 10)
const SCOUT_API = '/api/scout/82brands'
const DESK = '/api/trip-days/field'
const RULES = ['rules.field-reports', 'rules.field-report-owners']

async function signIn(who, email, pass) {
  // The limit is by address: each from their own
  const r = await waitFor(() => who('POST', '/api/auth/sign-in/email', { email, password: pass }), x => x.status !== 429, { ceilingMs: 60_000, everyMs: 3000 })
  if (r.status !== 200) throw new Error(`sign-in for ${email} returned ${r.status}`)
}
const settings = async (change, status = 200) => {
  const now = await admin('GET', '/api/admin/rules/field-reports')
  const r = await withTwoStep(db, adminEmail, () => admin('PUT', '/api/admin/rules/field-reports', { settings: { ...now.json.settings, ...change }, reason: 'A check changes it', basedOn: now.json.updatedAt }))
  if (r.status !== status) throw new Error(`the settings returned ${r.status}: ${r.text.slice(0, 200)}`)
}
const owners = async (change) => {
  const now = (await admin('GET', '/api/admin/scouts/report-owners')).json
  return withTwoStep(db, adminEmail, () => admin('PUT', '/api/admin/scouts/report-owners', { owners: { ...Object.fromEntries(now.kinds.map(k => [k.key, k.owner])), ...change }, reason: 'A check changes it', basedOn: now.updatedAt }))
}
const report = (over = {}) => ({ id: randomUUID(), kind: 'partner', urgency: 'today', note: NOTE, photo: false, at: new Date().toISOString(), where: null, ...over })
const send = async (over, who = ama) => { const r = report(over); return { r, res: await who('POST', `${SCOUT_API}/reports`, r) } }
const checkIn = (over = {}) => ({ id: randomUUID(), going: GOING, phone: '0240000073', where: PIN, at: new Date().toISOString(), backBy: new Date(Date.now() + 3_600_000).toISOString(), ...over })
/** What is asked for about one thing has run */
const ran = (what, key, id) => waitFor(async () => (await one(`SELECT state FROM pgboss.job WHERE name = 'field.reports' AND data->>'do' = $1 AND data->>$2 = $3`, [what, key, id]))?.state, x => x === 'completed', { ceilingMs: 40_000 })
/** What waits for its time is due now */
async function due(what, key, id) {
  await q(`UPDATE pgboss.job SET start_after = now() WHERE name = 'field.reports' AND data->>'do' = $1 AND data->>$2 = $3 AND state IN ('created', 'retry')`, [what, key, id])
  await wakeWorker(db, 'field.reports')
  return ran(what, key, id)
}
const calls = subject => q('SELECT * FROM duty_call WHERE subject = $1 ORDER BY created_at', [subject])
const row = id => one('SELECT * FROM field_report WHERE id = $1', [id])
const called = (subject, n = 1) => waitFor(async () => (await calls(subject))[0]?.step ?? 0, x => x >= n, { ceilingMs: 30_000 })

try {
  const up = await waitFor(() => fetch(`${H}/api/health`).then(r => r.ok).catch(() => false), ok => ok, { ceilingMs: 60_000 })
  if (!up) throw new Error('the server didn\'t start')
  await boss.start()
  org = (await one(`SELECT id FROM organization WHERE slug = '82brands'`)).id
  wasSettings = await q('SELECT * FROM platform_setting WHERE key = ANY($1)', [RULES])
  await q('DELETE FROM platform_setting WHERE key = ANY($1)', [RULES])
  await signIn(admin, adminEmail, adminPassword)
  for (const [who, email] of Object.entries(emails)) {
    const r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: { ama: `Ama Scoutname${s}`, kojo: 'Kojo Other', esi: 'Esi Duty', plain: 'Plain Member' }[who], role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}`)
    users[who] = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).id
    await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), org, users[who], ['ama', 'kojo'].includes(who) ? 'scout' : 'member'])
  }
  for (const [who, email] of [[ama, emails.ama], [kojo, emails.kojo], [esi, emails.esi], [plain, emails.plain]]) await signIn(who, email, password)
  // Esi, then the sys-admin, whoever else is on the roster of this database
  const adminId = (await one('SELECT id FROM "user" WHERE email = $1', [adminEmail])).id
  await q('UPDATE duty_person SET ended_at = now(), phone = null WHERE user_id = $1 AND ended_at IS NULL', [adminId])
  await q(`INSERT INTO duty_person (id, organization_id, user_id, name, phone, position) VALUES ($1, $3, $4, 'Esi Duty', $5, 1), ($2, $3, $6, 'Second', $7, 2)`, [duty[0], duty[1], org, users.esi, FIRST, adminId, SECOND])
  wasDay = await one('SELECT * FROM duty_day WHERE organization_id = $1 AND on_date = $2', [org, today()])
  await q('DELETE FROM duty_day WHERE organization_id = $1 AND on_date = $2', [org, today()])
  await q('INSERT INTO duty_day (id, organization_id, on_date, people) VALUES ($1, $2, $3, $4)', [randomUUID(), org, today(), JSON.stringify(duty)])

  console.log('== off, as it ships')
  let r = await ama('GET', `${SCOUT_API}/home`); check(r.json.field?.on === false && r.json.field.emergency.some(n => n.number === '112'), 'the phone hears that it is off, and has the emergency numbers')
  let { res, r: sent } = await send({ kind: 'safety' }); check(res.status === 409 && res.json.data.reason === 'off' && !await row(sent.id), `a report isn't taken, and says nobody has seen it (${res.status}: ${res.json.statusMessage})`)
  r = await ama('POST', `${SCOUT_API}/check-ins`, checkIn()); check(r.status === 409 && r.json.data.reason === 'off', `nor a check-in (${r.status})`)
  r = await admin('GET', '/api/trip-days'); check(r.json.field === false, 'and the board has no way to it')
  r = await admin('PUT', '/api/admin/rules/field-reports', { settings: { open: 'on' }, reason: 'without two-step', basedOn: null }); check(r.status === 403, `switching it on needs two-step sign-in (${r.status})`)
  await settings({ open: 'on' })
  r = await admin('GET', '/api/trip-days'); check(r.json.field === true, 'on, the board has it')

  console.log('== each way in')
  for (const [who, name, want] of [[nobody, 'signed out', 401], [ama, 'a scout', 403], [plain, 'on the team and not on duty', 403], [esi, 'on duty', 200], [admin, 'a sys-admin', 200]]) {
    r = await who('GET', DESK); check(r.status === want, `the page for ${name}: ${want} (${r.status})`)
  }
  for (const [who, name, want] of [[nobody, 'signed out', 401], [esi, 'on duty and no scout', 403], [admin, 'a sys-admin and no scout', 403]]) {
    ({ res } = await send({}, who)); check(res.status === want, `a report from ${name}: ${want} (${res.status})`)
    r = await who('POST', `${SCOUT_API}/check-ins`, checkIn()); check(r.status === want, `a check-in from ${name}: ${want} (${r.status})`)
  }
  r = await esi('GET', '/api/admin/scouts/report-owners'); check(r.status === 403, `who has which: sys-admins only (${r.status})`)
  r = await admin('PUT', '/api/admin/scouts/report-owners', { owners: { guest: 'duty', partner: 'duty', site: 'duty' }, reason: 'x', basedOn: null }); check(r.status === 403, `and to change it, two-step sign-in (${r.status})`)

  console.log('== safety')
  ;({ res, r: sent } = await send({ kind: 'safety', urgency: 'later', where: PIN }))
  const safety = sent
  check(res.status === 200 && res.json.reports[0]?.state === 'sent', `a safety report is taken, and the phone keeps where it stands (${res.status})`)
  let at = await waitFor(() => texts(FIRST).length, n => n > 0, { ceilingMs: 20_000 })
  const waited = (await one(`SELECT extract(epoch FROM (l.created_at - f.created_at)) AS s FROM message_log l, field_report f, duty_call c WHERE f.id = $1 AND c.subject = 'report:' || f.id AND l.subject = c.id || ':0' ORDER BY l.created_at LIMIT 1`, [sent.id]))?.s
  check(at === 1 && waited < 10, `the first on the roster is texted at once (${Number(waited).toFixed(1)} s)`)
  const said = texts(FIRST)[0] ?? ''
  check(said.includes('SAFETY report from Ama') && !said.includes(NOTE) && !said.includes(s) && said.includes('trip-days?call='), `the text says safety and the scout's first name, and nothing that was typed (${said.slice(0, 90)}…)`)
  let x = await row(sent.id)
  check(x.urgency === 'now' && Math.round((x.due_at - x.created_at) / 60_000) === 15, 'safety is now, whatever was said, with safety\'s own clock')
  await ama('POST', `${SCOUT_API}/reports`, sent)
  await Promise.all([ama('POST', `${SCOUT_API}/reports`, sent), ama('POST', `${SCOUT_API}/reports`, sent)])
  same([(await q('SELECT id FROM field_report WHERE id = $1', [sent.id])).length, (await calls(`report:${sent.id}`)).length], [1, 1], 'sent again, and twice at once: one report and one call')
  r = await kojo('POST', `${SCOUT_API}/reports`, sent); check(r.status === 409 && !r.text.includes(NOTE), `another scout with the same id gets nothing of it (${r.status})`)
  r = await kojo('GET', `${SCOUT_API}/home`); same(r.json.field.reports, [], 'nor in their own list')
  r = await esi('POST', `${DESK}/reports/${sent.id}/close`, { note: '  ok ' }); check(r.status === 422 && !(await row(sent.id)).closed_at && !(await row(sent.id)).answered_at, `closing it with nothing said is refused, and doesn't answer it either (${r.json?.statusMessage})`)
  const [call] = await calls(`report:${sent.id}`)
  r = await esi('POST', `/api/trip-days/calls/${call.id}/take`)
  x = await row(sent.id)
  check(r.json.mine && x.answered_by === users.esi && (await calls(`report:${sent.id}`))[0].status === 'taken', 'taking the call answers the report')
  r = await ama('GET', `${SCOUT_API}/home`); check(r.json.field.reports[0].state === 'answered', 'and the scout\'s phone hears that somebody has it')
  // The next person's turn comes and goes
  await q(`UPDATE pgboss.job SET start_after = now() WHERE name = 'tripdays.next' AND data->>'call' = $1 AND state = 'created'`, [call.id]); await wakeWorker(db, 'tripdays.next')
  await waitFor(async () => Number((await one(`SELECT count(*) AS n FROM pgboss.job WHERE name = 'tripdays.next' AND data->>'call' = $1 AND state <> 'completed'`, [call.id])).n), n => n === 0)
  check(texts(SECOND).length === 0, 'nobody else is called')
  const table = await q('UPDATE field_report SET closed_at = now(), close_note = \'  \' WHERE id = $1', [sent.id]).then(() => 'closed', e => e.constraint)
  same(table, 'field_report_safety_check', 'the table refuses one closed without a note as well')
  r = await esi('POST', `${DESK}/reports/${sent.id}/close`, { note: DONE }); check(r.status === 200 && (await row(sent.id)).close_note === DONE, `with what was done, it closes (${r.status})`)
  r = await esi('POST', `${DESK}/reports/${sent.id}/close`, { note: 'again' }); check(r.status === 409, `once (${r.status})`)

  console.log('== taken on its page: the calls end')
  ;({ r: sent } = await send({ kind: 'safety', note: null }))
  await called(`report:${sent.id}`)
  r = await admin('POST', `${DESK}/reports/${sent.id}/take`); check(r.json?.mine === true, 'I\'ve got it, on the page')
  same((await calls(`report:${sent.id}`))[0].status, 'over', 'the call is over')
  r = await esi('POST', `${DESK}/reports/${sent.id}/take`); check(r.json?.mine === false, `the second is told who has it (${r.json?.by})`)

  console.log('== a server that stopped half way')
  ;({ r: sent } = await send({ kind: 'safety', note: null })); await called(`report:${sent.id}`)
  // The call was taken, and the report never heard
  await q(`UPDATE duty_call SET status = 'taken', taken_by = $2, taken_at = now() WHERE subject = $1`, [`report:${sent.id}`, users.esi])
  await due('late', 'report', sent.id)
  same((await row(sent.id)).answered_by, users.esi, 'the call taken and the report not told: its time puts it right')
  ;({ r: sent } = await send({ kind: 'safety', note: null })); await called(`report:${sent.id}`)
  await q(`DELETE FROM duty_call WHERE subject = $1`, [`report:${sent.id}`])
  await due('late', 'report', sent.id)
  check(await called(`report:${sent.id}`) >= 1, 'marked as called and no call kept: its time starts one')
  await admin('POST', `${DESK}/reports/${sent.id}/take`)

  console.log('== the other kinds')
  ;({ r: sent } = await send({ kind: 'partner', urgency: 'now' }))
  const partner = sent
  await ran('tell', 'report', sent.id)
  let [m, ...more] = mails(partner.id)
  check(m && !more.length && String(m.to) === adminEmail && !(await calls(`report:${partner.id}`)).length, `a partner's: one email to whoever has it, and nobody is called (${m?.to}: ${m?.subject})`)
  check(!JSON.stringify(m ?? {}).includes(s), 'with nothing that was typed, nor who sent it')
  r = await esi('GET', DESK); check(!r.json.reports.some(p => p.id === partner.id) && r.json.reports.some(p => p.id === safety.id), 'on duty reads safety, and not a kind somebody else has')
  for (const [verb, path, body] of [['POST', 'take'], ['POST', 'close', { note: 'x' }], ['GET', 'photo']]) { r = await esi(verb, `${DESK}/reports/${partner.id}/${path}`, body); check(r.status === 404, `nor by its id: ${path} → 404 (${r.status})`) }
  r = await admin('GET', DESK); check(r.json.reports.find(p => p.id === partner.id)?.note === NOTE && r.json.week.partner >= 1, 'a sys-admin reads it, and the week\'s count')
  await due('late', 'report', partner.id)
  check(await called(`report:${partner.id}`) >= 1 && await waitFor(() => texts(FIRST).some(t => t.includes('Report about a partner')), y => y), '"right now", its time up and nobody has it: whoever is on duty is called')
  r = await esi('GET', DESK); check(r.json.reports.some(p => p.id === partner.id), 'and may read what they were called about')
  await admin('POST', `${DESK}/reports/${partner.id}/take`)

  ;({ r: sent } = await send({ kind: 'site', urgency: 'today' }))
  await due('late', 'report', sent.id)
  m = mails(sent.id).filter(x => x.subject.startsWith('Late'))
  check(m.length === 1 && [m[0].to].flat().includes(adminEmail) && !(await calls(`report:${sent.id}`)).length, `"today", late: one email more, and no call (${m[0]?.subject})`)
  mailDown = true
  ;({ r: sent } = await send({ kind: 'site', urgency: 'today' }))
  await waitFor(async () => (await one(`SELECT state FROM pgboss.job WHERE name = 'field.reports' AND data->>'do' = 'tell' AND data->>'report' = $1`, [sent.id]))?.state, x => x === 'retry')
  mailDown = false
  await due('tell', 'report', sent.id)
  same(mails(sent.id).length, 1, 'an email that was refused goes when it is tried again, once')
  await admin('POST', `${DESK}/reports/${sent.id}/take`)
  await due('late', 'report', sent.id)
  same(mails(sent.id).length, 1, 'one somebody has says nothing when its time comes')
  same((await q('SELECT id FROM activity_event WHERE action = \'field_report.late\' AND subject_id = $1', [sent.id])).length, 0, 'nor is it written down as late')

  ;({ r: sent } = await send({ kind: 'guest', urgency: 'later' })); await ran('tell', 'report', sent.id)
  same(mails(sent.id).map(x => String(x.to)), [emails.esi], 'a guest\'s that can wait: an email to the first on duty')
  ;({ r: sent } = await send({ kind: 'guest', urgency: 'now' })); check(await called(`report:${sent.id}`) >= 1, 'a guest\'s, urgent, and duty\'s by default: called at once')
  await esi('POST', `${DESK}/reports/${sent.id}/close`, { note: '' }); check((await row(sent.id)).closed_at !== null, 'and it may be closed with nothing said')
  r = await owners({ guest: 'platform-owner' }); check(r.status === 200, `who has guests' reports is changed (${r.status})`)
  ;({ r: sent } = await send({ kind: 'guest', urgency: 'now' })); await ran('tell', 'report', sent.id)
  check(!(await calls(`report:${sent.id}`)).length, 'now nobody on duty is called for one')
  r = await owners({ guest: users.plain }); check(r.status === 422, `only a sys-admin can be chosen by name (${r.status})`)

  console.log('== a day\'s most')
  await settings({ aDay: 5 })
  let last
  for (let i = 0; i < 6; i++) last = (await send({ urgency: 'later' })).res
  check(last.status === 429 && last.json.data.reason === 'day', `past the most a day, it waits on the phone (${last.status})`)
  ;({ res } = await send({ kind: 'safety', note: null })); check(res.status === 200, `a safety report still goes (${res.status})`)
  await q(`DELETE FROM field_report WHERE scout_id = $1`, [users.kojo])
  for (let i = 0; i < 6; i++) await send({ kind: 'safety', note: null }, kojo)
  ;({ res } = await send({ urgency: 'later' }, kojo)); check(res.status === 200, `and six of them use up none of the others (${res.status})`)
  await settings({ aDay: 200 })

  console.log('== what is wrong with one')
  for (const [bad, want] of [[{ note: null }, 422], [{ note: 'x'.repeat(1001) }, 422], [{ kind: 'weather' }, 400], [{ where: { lat: 95, lng: 0 } }, 422], [{ id: 'x' }, 400]]) { ({ res } = await send(bad)); check(res.status === want, `${JSON.stringify(bad).slice(0, 40)} → ${want} (${res.status})`) }

  console.log('== its photo')
  ;({ r: sent } = await send({ kind: 'safety', note: null, photo: true }))
  const photo = randomUUID()
  const picture = await sharp({ create: { width: 3000, height: 900, channels: 3, background: '#996633' } }).withExif({ IFD0: { Copyright: `Exif ${s}` } }).jpeg().toBuffer()
  const form = (id, bytes = picture) => { const f = new FormData(); f.set('id', id); f.set('photo', new Blob([bytes]), 'photo.jpg'); return f }
  r = await admin('GET', DESK); check(r.json.reports.find(p => p.id === sent.id)?.photo === 'coming', 'before it is here the page says it is on its way')
  same(await kojo.form(`${SCOUT_API}/reports/${sent.id}/photo`, form(photo)), 404, 'another scout can\'t add one')
  same(await ama.form(`${SCOUT_API}/reports/${sent.id}/photo`, form(photo, Buffer.from('<svg/>'))), 415, 'something that isn\'t a photo is refused')
  same(await ama.form(`${SCOUT_API}/reports/${sent.id}/photo`, form(photo)), 200, 'its scout does')
  same([await ama.form(`${SCOUT_API}/reports/${sent.id}/photo`, form(photo)), await ama.form(`${SCOUT_API}/reports/${sent.id}/photo`, form(randomUUID())), (await row(sent.id)).photo_id], [200, 200, photo], 'sent again it is kept once')
  const got = await fetch(`${H}${DESK}/reports/${sent.id}/photo`, { headers: { cookie: esi.cookies() } })
  const bytes = Buffer.from(await got.arrayBuffer())
  const meta = await sharp(bytes).metadata().catch(() => ({}))
  check(got.status === 200 && meta.format === 'webp' && meta.width === 2048 && !bytes.includes(`Exif ${s}`), `whoever is on duty sees it, drawn again (${meta.format}, ${meta.width} wide)`)
  for (const [who, name, want] of [[nobody, 'signed out', 401], [ama, 'the scout', 403], [plain, 'not on duty', 403]]) { r = await who('GET', `${DESK}/reports/${sent.id}/photo`); check(r.status === want, `the photo for ${name}: ${want} (${r.status})`) }
  const pictured = sent.id
  // The copy that would be left behind if the server had stopped: its report has it, so it stays
  await due('drop-photo', 'photo', photo)
  check((await fetch(`${H}${DESK}/reports/${pictured}/photo`, { headers: { cookie: esi.cookies() } })).status === 200, 'the clear-up of half-kept photos leaves it alone')

  console.log('== an issue')
  ;({ r: sent } = await send({ kind: 'site', urgency: 'later' }))
  const words = { title: 'The map is blank', words: 'On 3G it never draws. Ring 024 555 0199 or a@b.co' }
  r = await esi('POST', `${DESK}/reports/${sent.id}/issue`, words); check(r.status === 403, `isn't for somebody on duty (${r.status})`)
  r = await admin('POST', `${DESK}/reports/${partner.id}/issue`, words); check(r.status === 422, `nor for a partner's report (${r.status})`)
  githubDown = true
  r = await admin('POST', `${DESK}/reports/${sent.id}/issue`, words); check(r.status === 502 && !(await row(sent.id)).issue_number, `GitHub refuses it: nothing is saved (${r.status})`)
  githubDown = 'silent'
  r = await admin('POST', `${DESK}/reports/${sent.id}/issue`, words); const inDoubt = [r.status, r.json?.statusMessage?.includes('may be open already')]
  r = await admin('POST', `${DESK}/reports/${sent.id}/issue`, words)
  same([...inDoubt, r.status, issues.length], [502, true, 409, 1], 'GitHub takes it and its answer is lost: it says to look there first, and a second press at once opens no other')
  issues.length = 0
  await q('UPDATE field_report SET issue_asked_at = now() - interval \'3 minutes\' WHERE id = $1', [sent.id])
  githubDown = false
  const two = await Promise.all([admin('POST', `${DESK}/reports/${sent.id}/issue`, words), admin('POST', `${DESK}/reports/${sent.id}/issue`, words)])
  r = await admin('POST', `${DESK}/reports/${sent.id}/issue`, words)
  check(issues.length === 1 && r.json.number === 9001 && two.some(t => t.status === 200), `it can be tried again; pressed twice at once and once more, one is opened (${two.map(t => t.status)}, ${issues.length})`)
  const issue = JSON.stringify(issues[0] ?? {})
  check(issue.includes('[Field] The map is blank') && issue.includes(`report=${sent.id}`) && !/024 555|a@b\.co|Ama|Scoutname/.test(issue) && !issue.includes(NOTE), 'with what was read, contacts taken out, a link, and nothing of the scout or their note')
  check((await row(sent.id)).answered_at !== null, 'and the report is answered')

  console.log('== a day out')
  let day = checkIn()
  r = await ama('POST', `${SCOUT_API}/check-ins`, day); check(r.json?.checkIn?.id === day.id && r.json.phone === SCOUT, `in, and the phone keeps the number for next time (${r.json?.phone})`)
  await ama('POST', `${SCOUT_API}/check-ins`, day)
  r = await kojo('POST', `${SCOUT_API}/check-ins/${day.id}/out`, {}); check(r.status === 404, `another scout can't check them out (${r.status})`)
  r = await esi('GET', DESK); const seen = r.json.out.find(c => c.id === day.id)
  check(r.json.out.filter(c => c.scout.startsWith('Ama')).length === 1 && seen?.going === GOING && seen.phone === SCOUT && seen.where?.lat === PIN.lat && !seen.missed, 'sent twice it is one, and duty sees where, until when and what to ring')
  const again = checkIn()
  await ama('POST', `${SCOUT_API}/check-ins`, again)
  same([(await one('SELECT out_how FROM field_check_in WHERE id = $1', [day.id])).out_how, (await q('SELECT id FROM field_check_in WHERE scout_id = $1 AND out_at IS NULL', [users.ama])).length], ['again', 1], 'checking in again ends the one before')
  // Another phone's, or one that failed at first: said before the one they are out on, and here after it
  const older = checkIn({ at: new Date(Date.now() - 14_400_000).toISOString(), backBy: new Date(Date.now() - 7_200_000).toISOString() })
  r = await ama('POST', `${SCOUT_API}/check-ins`, older)
  const olderOut = await ama('POST', `${SCOUT_API}/check-ins/${older.id}/out`, { at: new Date(Date.now() - 7_200_000).toISOString() })
  same([r.status, r.json?.checkIn?.id, olderOut.status, olderOut.json?.checkIn?.id, (await one('SELECT out_how FROM field_check_in WHERE id = $1', [older.id])).out_how], [200, again.id, 200, again.id, 'again'], 'an older check-in and its check-out that arrive late leave them out on the newer one')
  let textsBefore = texts(FIRST).length
  await due('missed', 'checkIn', day.id)
  same((await calls(`checkin:${day.id}`)).length, 0, 'whose time then passes with nobody called')
  const wait = await one(`SELECT extract(epoch FROM (start_after - $2::timestamptz)) / 60 AS m FROM pgboss.job WHERE name = 'field.reports' AND data->>'checkIn' = $1`, [again.id, again.backBy])
  check(Math.round(wait.m) === 30, `it is looked at 30 minutes after they said (${Number(wait.m).toFixed(1)})`)
  await due('missed', 'checkIn', again.id)
  await called(`checkin:${again.id}`)
  await waitFor(() => texts(FIRST).length, n => n > textsBefore)
  const missed = texts(FIRST).at(-1)
  check(missed.includes('Ama, a scout, hasn\'t checked out') && !missed.includes(GOING) && !missed.includes('0073'), `not back: whoever is on duty is called, with nothing of where they went (${missed.slice(0, 80)}…)`)
  r = await esi('GET', DESK); check(r.json.out.find(c => c.id === again.id)?.missed === true, 'and the page says so')
  r = await ama('POST', `${SCOUT_API}/check-ins/${again.id}/out`, { at: new Date().toISOString() })
  same([r.json?.checkIn, (await calls(`checkin:${again.id}`))[0].status], [null, 'over'], 'they check out, and the calls end')

  day = checkIn()
  await ama('POST', `${SCOUT_API}/check-ins`, day); await due('missed', 'checkIn', day.id); await called(`checkin:${day.id}`)
  await esi('POST', `/api/trip-days/calls/${(await calls(`checkin:${day.id}`))[0].id}/take`)
  check((await one('SELECT out_at FROM field_check_in WHERE id = $1', [day.id])).out_at === null, 'taking the call doesn\'t say they are safe')
  r = await esi('POST', `${DESK}/check-ins/${day.id}/safe`, { note: ' ' }); check(r.status === 422, `safe needs how they know (${r.status})`)
  r = await esi('POST', `${DESK}/check-ins/${day.id}/safe`, { note: 'I rang her' }); same([r.status, (await one('SELECT out_how FROM field_check_in WHERE id = $1', [day.id])).out_how], [200, 'desk'], 'then it ends')
  r = await ama('POST', `${SCOUT_API}/check-ins/${day.id}/out`, {}); check(r.status === 200, `their own check-out, late, is no refusal (${r.status})`)

  // No signal all day: both arrive after the time back
  const late = checkIn({ at: new Date(Date.now() - 7_200_000).toISOString(), backBy: new Date(Date.now() - 3_600_000).toISOString(), where: null })
  await ama('POST', `${SCOUT_API}/check-ins`, late)
  const grace = await one(`SELECT extract(epoch FROM (start_after - now())) / 60 AS m FROM pgboss.job WHERE name = 'field.reports' AND data->>'checkIn' = $1`, [late.id])
  check(grace.m > 28 && grace.m < 31, `one that reached us after its time back gives the check-out time to follow (${Number(grace.m).toFixed(0)} minutes)`)
  await ama('POST', `${SCOUT_API}/check-ins/${late.id}/out`, {})
  const ahead = checkIn({ at: new Date(Date.now() + 86_400_000).toISOString(), backBy: new Date(Date.now() + 90_000_000).toISOString() })
  await ama('POST', `${SCOUT_API}/check-ins`, ahead)
  const soon = await one(`SELECT extract(epoch FROM (start_after - now())) / 60 AS m FROM pgboss.job WHERE name = 'field.reports' AND data->>'checkIn' = $1`, [ahead.id])
  check(soon.m > 87 && soon.m < 91, `a phone whose clock is a day ahead, out for an hour: looked at in an hour and a half, not a day later (${Number(soon.m).toFixed(0)} minutes)`)
  for (const [bad, want] of [[{ going: ' ' }, 422], [{ phone: '12' }, 422], [{ backBy: new Date(Date.now() - 1000).toISOString() }, 422]]) { r = await ama('POST', `${SCOUT_API}/check-ins`, checkIn(bad)); check(r.status === want, `${Object.keys(bad)[0]} wrong → ${want} (${r.status})`) }

  console.log('== switched off with somebody out')
  await settings({ open: 'off' })
  await due('missed', 'checkIn', ahead.id)
  check(await called(`checkin:${ahead.id}`) >= 1, 'they are still looked for')
  r = await ama('POST', `${SCOUT_API}/check-ins/${ahead.id}/out`, {}); check(r.status === 200, `and can still check out (${r.status})`)
  await settings({ open: 'on' })

  console.log('== what is past its time')
  const out = checkIn()
  await kojo('POST', `${SCOUT_API}/check-ins`, out)
  const old = { days: `now() - interval '31 days'`, months: `now() - interval '13 months'` }
  await q(`UPDATE field_check_in SET created_at = ${old.days} WHERE id = ANY($1)`, [[again.id, out.id]])
  await q(`UPDATE field_report SET created_at = ${old.days} WHERE id = $1`, [safety.id])
  await admin('POST', `${DESK}/reports/${pictured}/close`, { note: DONE })
  await q(`UPDATE field_report SET closed_at = ${old.months} WHERE id = $1`, [pictured])
  const kept = await row(partner.id)
  await runJob(db, boss, 'field.reports-tidy')
  await ran('drop-photo', 'photo', photo)
  const c = await one('SELECT * FROM field_check_in WHERE id = $1', [again.id])
  same([c.lat, c.lng, c.going, c.phone, !!c.in_at, !!c.missed_at], [null, null, null, null, true, true], 'after 30 days where a scout was, was going and their number are gone, and that they were out stays')
  check((await one('SELECT going FROM field_check_in WHERE id = $1', [out.id])).going === GOING, 'but not of somebody still out')
  x = await row(safety.id); same([x.lat, x.note === NOTE], [null, true], 'a report\'s place goes too, and what was written not yet')
  x = await row(pictured); same([x.note, x.close_note, x.photo_id, !!x.cleared_at, !!x.closed_at], [null, null, null, true, true], '12 months after it closed, the words and the photo go and the report stays')
  await waitFor(async () => (await one(`SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'field.reports' AND data->>'photo' = $1 AND state <> 'completed'`, [photo])).n, n => n === 0)
  r = await admin('GET', `${DESK}/reports/${pictured}/photo`); check(r.status === 404, `the photo isn't served (${r.status})`)
  same(await row(partner.id), kept, 'one that isn\'t closed is left alone')

  console.log('== nothing in a log')
  const events = JSON.stringify([...await q('SELECT * FROM activity_event WHERE at >= $1', [startedAt]), ...await q('SELECT * FROM activity_words')])
  const file = logged()
  for (const [what, word] of [['what was written', NOTE], ['what was done', DONE], ['where they were going', GOING], ['where they were', '6.27192'], ['their number', '240000073'], ['a number on duty', '240000071'], ['the scout\'s name', `Scoutname${s}`]]) check(!events.includes(word) && !file.includes(word), `${what} is in neither log`)
  const about = await q(`SELECT DISTINCT action FROM activity_event WHERE at >= $1 AND (action LIKE 'field_report.%' OR action LIKE 'check_in.%') ORDER BY action`, [startedAt])
  same(about.map(e => e.action), ['check_in.ended', 'check_in.missed', 'check_in.started', 'field_report.answered', 'field_report.closed', 'field_report.issue_opened', 'field_report.late', 'field_report.photo_added', 'field_report.sent', 'field_report.tidied'], 'and each thing that happened is an event')
  check(!/Could not start the reports|Unhandled|TypeError/.test(file), 'and the server had no trouble')
}
catch (e) {
  check(false, `it ran to the end: ${e.stack ?? e.message}`)
}
finally {
  server.kill('SIGTERM')
  await exited
  closeSync(log)
  await boss.stop({ graceful: false }).catch(() => {})
  const ids = Object.values(users)
  await q(`DELETE FROM pgboss.job WHERE name = 'field.reports' AND created_on >= $1`, [startedAt])
  await q(`DELETE FROM message_log WHERE created_at >= $1 AND kind = 'duty_page'`, [startedAt])
  await q('DELETE FROM duty_call WHERE created_at >= $1', [startedAt])
  await q('DELETE FROM field_report WHERE scout_id = ANY($1)', [ids])
  await q('DELETE FROM field_check_in WHERE scout_id = ANY($1)', [ids])
  if (org) await q('DELETE FROM duty_day WHERE organization_id = $1 AND on_date = $2', [org, today()])
  if (wasDay) await q('INSERT INTO duty_day (id, organization_id, on_date, people, set_by) VALUES ($1, $2, $3, $4, $5)', [wasDay.id, wasDay.organization_id, today(), JSON.stringify(wasDay.people), wasDay.set_by])
  await q('DELETE FROM duty_person WHERE id = ANY($1)', [duty])
  await q('DELETE FROM platform_setting WHERE key = ANY($1)', [RULES])
  for (const w of wasSettings ?? []) await q('INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, $4)', [w.key, JSON.stringify(w.value), w.updated_by, w.updated_at])
  await q('DELETE FROM setting_change WHERE key = ANY($1) AND created_at >= $2', [RULES, startedAt])
  await q('DELETE FROM member WHERE user_id = ANY($1)', [ids])
  await q('DELETE FROM "user" WHERE id = ANY($1)', [ids])
  await db.end()
  arkesel.close()
  github.close()
  resend.close()
}
console.log(failures.length ? `\n${failures.length} field report checks failed` : '\nAll field report checks passed')
process.exit(failures.length ? 1 : 0)
