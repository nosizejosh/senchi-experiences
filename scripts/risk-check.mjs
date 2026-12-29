#!/usr/bin/env node
/**
 * The risk register and the dated papers (#1125, D447, D448), against a
 * running server and its database:
 *
 * - signed out is 401, a signed-in user and a host's own admin 403 on every route;
 * - the plan's sixteen risks and four papers are there once, the highest score
 *   first, and a restart's job adds none again, not even one renamed or closed;
 * - a risk is red while a rule it names is, whatever its score;
 * - a new score, a close and a new date each need a reason, keep who, when and
 *   why, and are in the event log without what was typed; an older page is refused;
 * - a review 36 days old and a paper 30 days from lapsing each open one task,
 *   once, and doing it ends it; R38 says the same at once.
 *
 * Usage: NODE_ENV=test node scripts/risk-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD. Puts the register and the series back,
 * but for lines in the event log.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, person, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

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
const q = async (text, args = []) => (await db.query(text, args)).rows
const one = async (text, args = []) => (await q(text, args))[0]
const same = (got, want, label) => check(got === want, `${label}: ${got}${got === want ? '' : ` (wanted ${want})`}`)
const [admin, plain, hostAdmin, anon] = [person(H), person(H), person(H), person(H)]
const s = randomUUID().slice(0, 8)
const people = { plain: { email: `risk-plain-${s}@example.com`, password: `Risk-${randomUUID()}` }, host: { email: `risk-host-${s}@example.com`, password: `Risk-${randomUUID()}` } }
const made = []
const day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const TABLES = ['risk_task', 'risk_change', 'risk', 'risk_obligation']
const TYPED = 'Kwame said so on 0244000000'

const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
boss.on('error', () => {})
await boss.start()
const OVER = ['completed', 'failed', 'cancelled']
/** The morning's job, now */
async function morning() {
  const id = await boss.send('rules.risk-tasks', {})
  const state = await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [id]))?.state, x => OVER.includes(x), { ceilingMs: 60_000 })
  if (state !== 'completed') throw new Error(`the register's job: ${state}`)
}
// The hour's run writes R38's row too: keep clear of it, and of the morning's
const ownRun = d => [6, 7, 8].includes(d.getUTCMinutes()) || (d.getUTCHours() === 6 && [36, 37, 38, 46, 47, 48].includes(d.getUTCMinutes()))
await waitFor(async () => new Date(), d => !ownRun(d), { ceilingMs: 360_000 })
for (const t of [...TABLES, 'rule_measure']) await q(`CREATE TEMP TABLE before_${t} AS SELECT * FROM ${t}`)
await q(`CREATE TEMP TABLE before_setting AS SELECT * FROM platform_setting WHERE key = 'rules.r38'`)
const startedAt = (await one('SELECT now() AS t')).t
try {
  for (const t of TABLES) await q(`DELETE FROM ${t}`)
  await q(`DELETE FROM platform_setting WHERE key = 'rules.r38'`)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  for (const k of ['plain', 'host']) {
    r = await admin('POST', '/api/auth/admin/create-user', { ...people[k], name: `Risk ${k}`, role: 'user' })
    made.push(r.json?.user?.id)
    await q('UPDATE "user" SET email_verified = true WHERE id = $1', [made.at(-1)])
  }
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT $1, id, $2, 'admin', now() FROM organization WHERE slug = 'senchi'`, [randomUUID(), made[1]])
  for (const [who, k] of [[plain, 'plain'], [hostAdmin, 'host']]) if ((r = await who('POST', '/api/auth/sign-in/email', people[k])).status !== 200) throw new Error(`${k} sign-in returned ${r.status}`)

  console.log('== the plan\'s risks load, once')
  await morning()
  const room = async () => (await admin('GET', '/api/admin/control-room')).json
  let reg = (await room()).register
  const risk = name => [...reg.risks, ...reg.closed.risks].find(x => x.name === name)
  const paper = name => [...reg.papers, ...reg.closed.papers].find(x => x.name === name)
  same(`${reg.risks.length} ${reg.papers.length}`, '16 4', 'risks and papers')
  same(reg.risks.map(x => x.score).join(' '), '20 16 15 12 12 12 12 12 12 10 10 9 8 8 8 8', 'by score')
  same(reg.risks.every(x => x.reviewedOn === '2026-12-28'), true, 'last reviewed the day Josh kept the scores')
  // From here on as if they were reviewed today, or what is due would depend on the day this runs
  await q('UPDATE risk SET reviewed_on = $1', [day(0)])
  await morning()
  check(reg.papers.every(x => x.state === 'none' && x.says === 'It needs a date'), `a paper with no date is never fine: ${reg.papers.map(x => x.state).join()}`)
  same((await room()).rules.find(x => x.id === 'R38').state, 'none', 'and R38 can\'t say it is inside')

  console.log('== who may read and change it')
  const [aRisk, aPaper] = [risk('Fraud').id, paper('Insurance').id]
  const input = { name: `Check ${s}`, category: 'supply', likelihood: 5, impact: 5, ownerId: null, warningRules: ['R26'], signs: null, mitigations: 'Watch it.' }
  const date = { name: `Date ${s}`, kind: 'other', lapsesOn: day(200), everyMonths: null, ownerId: null, note: null }
  const routes = [['POST', '/api/admin/risks', input], ['GET', `/api/admin/risks/${aRisk}`], ['PATCH', `/api/admin/risks/${aRisk}`, { likelihood: 1, reason: 'no', basedOn: 'x' }], ['POST', `/api/admin/risks/${aRisk}/review`, { basedOn: 'x' }], ['POST', `/api/admin/risks/${aRisk}/close`, { closed: true, reason: 'no', basedOn: 'x' }],
    ['POST', '/api/admin/risk-papers', date], ['GET', `/api/admin/risk-papers/${aPaper}`], ['PATCH', `/api/admin/risk-papers/${aPaper}`, { note: 'x', reason: 'no', basedOn: 'x' }], ['POST', `/api/admin/risk-papers/${aPaper}/close`, { closed: true, reason: 'no', basedOn: 'x' }]]
  for (const [who, want, label] of [[anon, 401, 'signed out'], [plain, 403, 'signed in, no sys-admin'], [hostAdmin, 403, 'a host\'s own admin']]) same([...new Set((await Promise.all(routes.map(([m, p, b]) => who(m, p, b)))).map(x => x.status))].join(), String(want), `${label}, ${routes.length} routes`)
  same(Number((await one('SELECT count(*) AS n FROM risk_change')).n), 20, 'and nothing of theirs was kept: lines in the history')

  console.log('== a crossed rule makes its risk red')
  const [platform] = await q('SELECT id FROM organization WHERE is_platform')
  const put = (measure, on, part, unit, value) => q('INSERT INTO rule_measure (id, organization_id, measure, day, part, unit, value) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6)', [platform.id, measure, on, part, unit, value])
  await q(`DELETE FROM rule_measure WHERE measure = 'vat_turnover_12m'`)
  await put('vat_turnover_12m', day(-1), 'guest_price', 'pesewas', 1000)
  reg = (await room()).register
  same(risk('VAT falls on the full guest price').state, 'green', 'VAT, far from the line')
  await q(`UPDATE rule_measure SET value = 46000000 WHERE measure = 'vat_turnover_12m'`)
  reg = (await room()).register
  same(`${risk('VAT falls on the full guest price').state} ${risk('VAT falls on the full guest price').warnings.map(w => `${w.id} ${w.state}`)}`, 'red R4 red', 'VAT past the first warning')
  const vat = risk('VAT falls on the full guest price')
  const send = (x, body, path = '') => admin(path ? 'POST' : 'PATCH', `/api/admin/risks/${x.id}${path}`, { basedOn: x.updatedAt, ...body })
  same((await send(vat, { likelihood: 1, impact: 1, reason: 'Scored as low as it goes' })).status, 200, 'its score, down to 1')
  reg = (await room()).register
  same(`${risk(vat.name).score} ${risk(vat.name).state} ${reg.risks.at(-1).name === vat.name}`, '1 red true', 'still red, and last by score')

  console.log('== a change needs a reason, and is kept')
  const fraud = risk('Fraud')
  const refused = []
  for (const body of [{ likelihood: 4 }, { likelihood: 4, reason: ' a ' }, { likelihood: 9, reason: 'Too much' }, { warningRules: [`R${99}`], reason: 'No such rule' }, { ownerId: made[0], reason: 'Not a sys-admin' }]) refused.push((await send(fraud, body)).status)
  refused.push((await send(fraud, { closed: true }, '/close')).status)
  same(refused.join(' '), '422 422 422 422 422 422', 'no reason, too short a one, a 9, a rule there isn\'t, an owner who isn\'t a sys-admin, a close with no reason')
  same((await send(fraud, { likelihood: 5, reason: TYPED })).status, 200, 'with one')
  same((await send(fraud, { impact: 1, reason: 'From an older page' })).status, 409, 'from a page opened before it')
  let h = (await admin('GET', `/api/admin/risks/${fraud.id}`)).json.history
  same(`${h[0].what} ${h[0].changes.map(c => `${c.field} ${c.before}>${c.after}`)} ${h[0].reason === TYPED} ${!!h[0].by}`, 'changed How likely 3>5 true true', 'the history')
  const logged = await q(`SELECT coalesce(facts::text, '') || coalesce(change::text, '') AS t, id FROM activity_event WHERE action = 'risk.changed' AND subject_id = $1 AND at >= $2`, [fraud.id, startedAt])
  check(logged.length === 1 && logged[0].t.includes('"after": 5') && !logged[0].t.includes('Kwame'), `the event log: the score and no words: ${logged[0]?.t}`)
  const beside = await one('SELECT reason FROM activity_words WHERE event_id = $1', [logged[0]?.id])
  check(beside?.reason?.includes('Kwame') && !beside.reason.includes('0244000000'), `the reason beside it, without the number: ${beside?.reason}`)
  reg = (await room()).register
  same((await send(risk('Fraud'), { closed: true, reason: 'Nothing to steal' }, '/close')).status, 200, 'closing it')
  reg = (await room()).register
  same(`${reg.risks.length} ${reg.closed.risks[0].name}`, '15 Fraud', 'gone from the open ones, and still there')
  same((await send(risk('Fraud'), { likelihood: 1, reason: 'While it is closed' })).status, 409, 'a closed one can\'t be changed')
  const slow = risk('Bookings come too slowly')
  same((await send(slow, { name: 'Sales come too slowly', reason: 'A better name' })).status, 200, 'one renamed')
  await morning()
  reg = (await room()).register
  same(`${reg.risks.length} ${reg.closed.risks.length} ${!!risk('Bookings come too slowly')}`, '15 1 false', 'the job adds neither the closed nor the renamed one again')
  same((await send(risk('Fraud'), { closed: false, reason: 'It is one after all' }, '/close')).status, 200, 'opened again')
  const twice = await admin('POST', '/api/admin/risks', { ...input, name: 'fraud' })
  same(`${twice.status} ${twice.json.statusMessage}`, '409 There is an open risk with that name already.', 'a second of one name')
  const added = await admin('POST', '/api/admin/risks', input)
  reg = (await room()).register
  same(`${added.status} ${reg.risks[0].name}`, `200 ${input.name}`, 'a new one, 5 by 5, is first')

  console.log('== a review that is late opens one task')
  const tasks = async () => q('SELECT * FROM risk_task WHERE done_at IS NULL')
  same((await tasks()).length, 0, 'none to begin with')
  const cash = risk('Cash runs short')
  await q('UPDATE risk SET reviewed_on = $1 WHERE id = $2', [day(-35), cash.id])
  await morning()
  same((await tasks()).length, 0, 'at 35 days, none')
  await q('UPDATE risk SET reviewed_on = $1 WHERE id = $2', [day(-36), cash.id])
  await morning()
  await morning()
  same((await tasks()).map(t => `${t.risk_id === cash.id} ${t.days}`).join(), 'true 36', 'at 36 days one, after two mornings')
  const r38 = async () => (await room()).rules.find(x => x.id === 'R38')
  const late = await r38()
  same(`${late.state} ${late.lines[0].label} ${late.lines[0].value}`, 'red Cash runs short, since its review 36 days', 'R38')
  same(late.tasks.map(t => `${t.label} > ${t.to}`).join(), '1 risk to review > control-room#risks', 'and its button')
  const behind = (await admin('GET', `/api/admin/control-room/behind?measure=risk_review&part=${encodeURIComponent(late.lines[0].part)}`)).json
  same(behind.sections.map(x => x.rows.map(y => `${y.label}, ${y.note}`)).flat().join(), `Cash runs short, last reviewed ${day(-36)}`, 'what is behind it')
  // Someone else's change ends nobody's task but its own: a limit that moved is no one's doing
  await q('UPDATE risk SET reviewed_on = $1 WHERE id = $2', [day(-40), risk('Fraud').id])
  await morning()
  same((await tasks()).length, 2, 'a second late one')
  await q(`INSERT INTO platform_setting (key, value) VALUES ('rules.r38', '{"reviewDays": 38, "lapseDays": 30, "level": 1}')`)
  reg = (await room()).register
  same((await send(risk('What we keep slips'), { signs: 'A slow month', reason: 'Something else to look for' })).status, 200, 'R38 moves to 38 days, and another risk is changed')
  same(JSON.stringify(await q('SELECT done_by FROM risk_task WHERE risk_id = $1 AND done_at IS NOT NULL', [cash.id])), '[{"done_by":null}]', 'the one no longer late ends, by nobody')
  await q(`DELETE FROM platform_setting WHERE key = 'rules.r38'`)
  await q('UPDATE risk SET reviewed_on = $1 WHERE id = $2', [day(0), risk('Fraud').id])
  await morning()
  same((await send(cash, {}, '/review')).status, 200, 'Reviewed, nothing to change')
  same(`${(await tasks()).length} ${(await r38()).state}`, '0 none', 'the task is done, and R38 says so at once')
  same(Number((await one('SELECT count(*) AS n FROM risk_task WHERE risk_id = $1 AND done_by IS NOT NULL', [cash.id])).n), 1, 'by whom')

  console.log('== a paper near its day opens one')
  reg = (await room()).register
  const pay = (x, body, path = '') => admin(path ? 'POST' : 'PATCH', `/api/admin/risk-papers/${x.id}${path}`, { basedOn: x.updatedAt, ...body })
  same((await pay(paper('Insurance'), { lapsesOn: day(31) })).status, 422, 'a date without a reason')
  same((await pay(paper('Insurance'), { lapsesOn: '2027-02-30', reason: 'From the policy' })).status, 422, '30 February')
  same((await pay(paper('Insurance'), { lapsesOn: day(31), everyMonths: 12, reason: 'From the policy' })).status, 200, '31 days off')
  reg = (await room()).register
  same(`${paper('Insurance').state} ${(await tasks()).length}`, 'green 0', 'not due yet')
  same((await pay(paper('Insurance'), { lapsesOn: day(30), reason: 'Read it wrong' })).status, 200, '30 days off')
  reg = (await room()).register
  same(`${paper('Insurance').state} ${(await tasks()).length} ${paper('Insurance').says}`, 'red 1 Lapses in 30 days', 'due, with its task at once')
  same((await r38()).state, 'red', 'R38')
  same((await pay(paper('Insurance'), { lapsesOn: paper('Insurance').next, reason: 'Paid for another year' })).status, 200, 'renewed to the same day next year')
  h = (await admin('GET', `/api/admin/risk-papers/${aPaper}`)).json.history
  reg = (await room()).register
  same(`${h[0].what} ${paper('Insurance').state} ${(await tasks()).length}`, 'renewed green 0', 'its history, its colour, its task')
  const blank = await pay(paper('Insurance'), { lapsesOn: null, reason: 'Take it off' })
  same(`${blank.status} ${blank.json.statusMessage}`, '422 It keeps a date once it has one. Give the right day, or close it.', 'its date can\'t be taken away')
  // A monthly filing, filed on its day: clear until ten days before the next
  same((await pay(paper('Tax filings'), { lapsesOn: day(0), everyMonths: 1, reason: 'Every month' })).status, 200, 'a monthly filing due today')
  reg = (await room()).register
  same(`${paper('Tax filings').state} ${(await tasks()).length}`, 'red 1', 'is due')
  same((await pay(paper('Tax filings'), { lapsesOn: paper('Tax filings').next, reason: 'Filed' })).status, 200, 'filed')
  reg = (await room()).register
  same(`${paper('Tax filings').state} ${(await tasks()).length} ${(await one('SELECT count(*) AS n FROM risk_task WHERE obligation_id = $1 AND done_by IS NOT NULL', [paper('Tax filings').id])).n}`, 'green 0 1', 'is clear until the next, its task done by whoever filed it')
  // R38's own limit moves when it is due
  await q(`INSERT INTO platform_setting (key, value) VALUES ('rules.r38', '{"reviewDays": 35, "lapseDays": 180, "level": 1}')`)
  same((await pay(paper('Tourism licence'), { lapsesOn: day(170), reason: 'From the certificate' })).status, 200, 'another, 170 days off, with R38 at 180')
  reg = (await room()).register
  same(`${paper('Tourism licence').state} ${(await tasks()).length}`, 'red 1', 'is due')
  same((await pay(paper('Tax filings'), { closed: true, reason: 'The accountant keeps these' }, '/close')).status, 200, 'one not needed any more, closed')
  const week = (await admin('GET', '/api/admin/control-room/week')).json
  same(`${week.risks.waiting.reviews} ${week.risks.waiting.papers}`, '0 1', 'the week\'s summary says what waits')
  const page = await admin('GET', '/admin/82brands/system/control-room')
  check(page.status === 200 && page.text.includes('Dates to keep') && page.text.includes('Tourism licence'), 'the page shows them')
}
finally {
  await boss.stop({ graceful: false }).catch(() => {})
  const undo = async (what, f) => { try { await f() } catch (e) { failures.push(what); console.error(`FAIL not put back: ${what}: ${e.message}`) } }
  await undo('the register', async () => {
    for (const t of TABLES) await q(`DELETE FROM ${t}`)
    for (const t of [...TABLES].reverse()) await q(`INSERT INTO ${t} SELECT * FROM before_${t}`)
  })
  await undo('the series', async () => { await q('DELETE FROM rule_measure'); await q('INSERT INTO rule_measure SELECT * FROM before_rule_measure') })
  await undo('R38', async () => { await q(`DELETE FROM platform_setting WHERE key = 'rules.r38'`); await q('INSERT INTO platform_setting SELECT * FROM before_setting') })
  await undo('people', () => q('DELETE FROM "user" WHERE id = ANY($1)', [made.filter(Boolean)]))
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} risk check(s) failed`)
  process.exit(1)
}
console.log('\nAll risk checks passed')
