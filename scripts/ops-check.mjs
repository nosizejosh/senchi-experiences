#!/usr/bin/env node
/**
 * The ops API (#1092, D497, D498), against a running server:
 *
 * - who may: a token made by a sys-admin with two-step sign-in, for the tools
 *   it names; nothing with a cookie alone, a wrong, old or revoked token, one
 *   whose maker is no longer a sys-admin, or while it is switched off;
 * - what it reads holds nobody's name, number, email, note, rate or pin,
 *   planted in everything it reads and in a guest's booking;
 * - what it leaves is a draft: every table is read whole before and after
 *   each, and only the one it is for has changed, by one row in its first state;
 * - the MCP server gives the same, and lists a token's own tools alone;
 * - its limits hold for calls at once; each call is in the event log with its
 *   desk and never a word of it; the token itself is nowhere;
 * - System → Ops access on a phone and a laptop, with axe.
 *
 * Usage: NODE_ENV=test node scripts/ops-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD. SERVER_LOG: its log to look through.
 * SHOTS=<folder> keeps pictures. Refuses NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, person, withTwoStep } from './lib/money-test.mjs'
import { clearEvents } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS, SERVER_LOG } = process.env
const adminEmail = adminEmails.split(',')[0].trim()
const db = new pg.Client({ connectionString: url })
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const { check, failures } = checker()
const same = (a, b, what) => check(JSON.stringify(a) === JSON.stringify(b), `${what} (${JSON.stringify(a)})`)

const s = randomUUID().slice(0, 8).replace(/\d/g, d => 'ghijklmnop'[d])
const started = new Date()
const users = [], leads = [], entries = [], areas = []
const tokensSeen = []
const admin = person(H), anon = person(H)
const twice = work => withTwoStep(db, adminEmail, work)
const KEY = 'rules.ops-api'
const settingsBefore = []
let browser, ready = false, booking

/** What may be in no answer: planted where each read looks, and in a guest's booking */
const PHONE = '+233555067891'
const SECRETS = [`Esi Lead ${s}`, `Kwabena Entry ${s}`, `Akua Guest ${s}`, `Note about her ${s}`, `Ring her sister ${s}`, `Organised by Yaw ${s}`, PHONE, PHONE.replace('+233', '0'), '055 506 7891', `esi-${s}@example.com`, `Loom rate ${s}`, '6.4512345']
const N = { company: `Zebra Foods ${s}`, entry: `Zebra Looms ${s}`, area: `Zebra Area ${s}` }
const PAGE = 'https://example.com/zebra'

const ops = async (token, name, args, ip) => anon('POST', `/api/ops/${name}`, args ?? {}, ip, token ? { authorization: `Bearer ${token}` } : {})
const mcp = async (token, method, params, id = 1) => anon('POST', '/api/ops/mcp', { jsonrpc: '2.0', id, method, params }, undefined, { authorization: `Bearer ${token}` })
async function setRules(settings) {
  const now = (await admin('GET', '/api/admin/rules/ops-api')).json
  const next = { ...now.settings, ...settings }
  if (JSON.stringify(next) === JSON.stringify(now.settings)) return
  const r = await twice(() => admin('PUT', '/api/admin/rules/ops-api', { settings: next, reason: 'Ops check', basedOn: now.updatedAt }))
  if (r.status !== 200) throw new Error(`settings: ${r.status} ${r.text}`)
}
async function token(desk, tools, more = {}) {
  const r = await twice(() => admin('POST', '/api/admin/ops/tokens', { desk, tools, label: `Ops check ${s}`, days: 1, ...more }))
  if (r.json?.token) tokensSeen.push(r.json.token)
  return { ...r.json, status: r.status, text: r.text }
}
async function someone(name, slug, role, platformRole = 'user') {
  const email = `ops-${name}-${s}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password: 'Ops-Check-Passw0rd!', name: `Ops check ${name}`, role: 'user' })
  const u = await one(`UPDATE "user" SET email_verified = true, role = $2 WHERE email = $1 RETURNING id`, [email, platformRole])
  users.push(u.id)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $2, $3, now() FROM organization WHERE slug = $1`, [slug, u.id, role])
  const who = person(H)
  const r = await who('POST', '/api/auth/sign-in/email', { email, password: 'Ops-Check-Passw0rd!' }, `10.131.0.${users.length}`)
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  return { who, id: u.id, email }
}

/** Every table of ours, read whole: what changed between two of these is what a call did. Left out: what the server's own jobs and this check's sign-ins write */
const NOT_LOOKED = new Set(['session', 'verification', 'ai_traffic', 'agent_call_day', 'activity_digest', 'rule_measure', 'place_use', 'payment_reconciliation', 'slot'])
let tables
async function everything() {
  tables ??= (await q(`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public'`)).map(x => x.t).filter(t => !NOT_LOOKED.has(t)).sort()
  const out = {}
  for (const t of tables) out[t] = await one(`SELECT count(*)::int AS n, coalesce(md5(string_agg(md5(x::text), '' ORDER BY md5(x::text))), '') AS sum FROM "${t}" x`)
  return out
}
const changedIn = (a, b) => Object.keys(b).filter(t => a[t].sum !== b[t].sum).map(t => `${t} ${b[t].n - a[t].n >= 0 ? '+' : ''}${b[t].n - a[t].n}`)

try {
  await db.connect()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  settingsBefore.push(...await q(`SELECT key, value FROM platform_setting WHERE key = $1`, [KEY]))
  await q(`DELETE FROM platform_setting WHERE key = $1`, [KEY])
  ready = true
  const platform = (await one(`SELECT id FROM organization WHERE is_platform`)).id
  const host = await someone('host', 'senchi', 'owner')

  console.log('== who may make a token')
  const T = '/api/admin/ops/tokens'
  const ask = { desk: 'finance', label: `Ops check ${s}`, tools: ['read_rules'], days: 1 }
  same([(await anon('GET', '/api/admin/ops')).status, (await anon('POST', T, ask)).status], [401, 401], 'signed out: 401')
  same([(await host.who('GET', '/api/admin/ops')).status, (await host.who('POST', T, ask)).status, (await host.who('POST', `${T}/${randomUUID()}/revoke`)).status, (await host.who('POST', `/api/admin/ops/drafts/${randomUUID()}/done`, { as: 'used' })).status], [403, 403, 403, 403], 'a host\'s owner: 403')
  await q(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
  check((await admin('POST', T, ask)).status === 403, 'a sys-admin without two-step sign-in: 403')
  const refused = []
  for (const bad of [{ desk: 'guests' }, { desk: 'ceo' }, { tools: [] }, { tools: ['send_message'] }, { tools: ['toString'] }, { days: 0 }, { days: 91 }, { days: 1.5 }, { label: ' ' }]) refused.push((await twice(() => admin('POST', T, { ...ask, ...bad }))).status)
  check(refused.every(x => x === 422), `a desk, a tool or days there can't be → 422 (${refused})`)
  const reads = ['read_rules', 'read_measures', 'read_statuses', 'read_pipeline', 'read_atlas', 'read_tasks'], leaves = ['create_draft', 'create_task', 'create_lead', 'create_atlas_entry']
  const all = await token('growth', [...reads, ...leaves])
  check(all.status === 200 && /^ops_[A-Za-z0-9_-]{43}$/.test(all.token), 'made with two-step sign-in, and shown once')
  const row = await one(`SELECT * FROM ops_token WHERE id = $1`, [all.id])
  check(!JSON.stringify(row).includes(all.token) && row.token_hash.length === 64 && row.ending === all.token.slice(-4), 'the database has its hash and its last four characters')
  r = await admin('GET', '/api/admin/ops')
  check(r.json.on === false && r.json.tokens.some(t => t.id === all.id && t.state === 'live') && !r.text.includes(row.token_hash) && !r.text.includes(all.token), 'the page lists it without its hash; the API is off as it starts')

  console.log('== who gets in')
  r = await ops(all.token, 'read_rules')
  check(r.status === 403 && r.json.data.why === 'switched_off', `switched off, a good token is refused (${r.status})`)
  await setRules({ switch: 'on', aMinute: 120, aDay: 100 })
  check((await ops(all.token, 'read_rules')).status === 200, 'switched on, it opens')
  same([(await ops(null, 'read_rules')).status, (await admin('POST', '/api/ops/read_rules', {})).status, (await admin('GET', '/api/ops')).status, (await admin('POST', '/api/ops/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status], [401, 401, 401, 401], 'no token, and a sys-admin\'s cookie alone: 401 at every door')
  const wrong = []
  for (const t of ['ops_', `ops_${'a'.repeat(43)}`, all.token.slice(0, -1), `${all.token}x`, row.token_hash, `ops_${row.token_hash.slice(0, 43)}`]) wrong.push((await ops(t, 'read_rules', {}, '10.131.1.1')).status)
  check(wrong.every(x => x === 401), `a wrong token, or its hash: 401 (${wrong})`)
  const flood = []
  for (let i = 0; i < 22; i++) flood.push((await ops(`ops_${'b'.repeat(43)}`, 'read_rules', {}, '10.131.1.2')).status)
  check(flood.slice(0, 20).every(x => x === 401) && flood.at(-1) === 429, `the 21st wrong one in a minute waits (${flood.at(-1)})`)
  const narrow = await token('finance', ['read_rules'])
  const got = {}
  for (const t of [...reads, ...leaves]) got[t] = (await ops(narrow.token, t)).status
  same(Object.entries(got).filter(([, x]) => x !== 403).map(([t]) => t), ['read_rules'], 'a token for one tool is refused every other')
  check((await ops(narrow.token, 'delete_everything')).status === 404, 'a tool there isn\'t: 404')
  same((await anon('GET', '/api/ops', undefined, undefined, { authorization: `Bearer ${narrow.token}` })).json.tools.map(t => t.name), ['read_rules'], 'it is told of its own tools alone')
  await q(`UPDATE ops_token SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second' WHERE id = $1`, [narrow.id])
  check((await ops(narrow.token, 'read_rules')).status === 401, 'run out: 401')
  const maker = await someone('maker', '82brands', 'admin', 'sys-admin')
  await q(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [maker.id])
  const theirs = (await maker.who('POST', T, ask)).json
  tokensSeen.push(theirs.token)
  const before = (await ops(theirs.token, 'read_rules')).status
  await q(`UPDATE "user" SET role = 'user' WHERE id = $1`, [maker.id])
  same([before, (await ops(theirs.token, 'read_rules')).status], [200, 401], 'whoever made it is no longer a sys-admin: it stops')
  check((await admin('GET', '/api/admin/ops')).json.tokens.find(t => t.id === theirs.id)?.state === 'lapsed', 'and the page says so')

  console.log('== what it reads')
  areas.push((await one(`INSERT INTO field_area (id, organization_id, name, lat, lng, radius_metres) VALUES (gen_random_uuid(), $1, $2, 6.4512345, 0.21, 3000) RETURNING id`, [platform, N.area])).id)
  for (const [kind, name] of [['company', N.company], ['organiser', `Organised by Yaw ${s}`]]) leads.push((await one(`INSERT INTO pipeline_lead (id, organization_id, kind, name, contact_name, contact_role, stage, next_step, next_on, notes, source) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 'found', $6, current_date, $7, $8) RETURNING id`, [platform, kind, name, SECRETS[0], SECRETS[9], SECRETS[4], SECRETS[3], PHONE])).id)
  entries.push((await one(`INSERT INTO atlas_entry (id, organization_id, source, name, category, area_id, lat, lng, contact_name, contact_phone, about, tried_on, tried_result, tried_note, consent_who, rates) VALUES (gen_random_uuid(), $1, 'office', $2, 'craft', $3, 6.4512345, 0.21, $4, $5, $6, current_date, 'good', $6, $4, $7) RETURNING id`, [platform, `${N.entry} ${PHONE}`, areas[0], SECRETS[1], PHONE, SECRETS[3], JSON.stringify([{ label: SECRETS[10], pesewas: 100, basis: 'per_person' }])])).id)
  // As if somebody's number had got into a task some other way: the last look takes it out
  await q(`INSERT INTO ai_desk_task (id, desk, work_key, why, title, note) VALUES (gen_random_uuid(), 'growth', $1, 'drafted', $2, $3)`, [`ops-check-${s}`, `Zebra task ${s}`, `Call ${PHONE} or ${SECRETS[9]}`])
  booking = await one(`SELECT id, contact_name FROM booking LIMIT 1`)
  if (booking) await q(`UPDATE booking SET contact_name = $2 WHERE id = $1`, [booking.id, SECRETS[2]])
  const said = {}
  for (const t of reads) { const x = await ops(all.token, t); said[t] = x; check(x.status === 200, `${t} answers (${x.status})`) }
  const leaks = Object.entries(said).flatMap(([t, x]) => SECRETS.filter(w => x.text.includes(w)).map(w => `${t}: ${w}`))
  same(leaks, [], 'no name, number, email, note, rate or pin in any of them')
  check(said.read_rules.json.rules.length > 20 && said.read_rules.json.rules.every(x => x.id && x.name && !('owner' in x)), `${said.read_rules.json.rules.length} rules, without whose each is`)
  check(said.read_pipeline.json.leads.some(l => l.name === N.company && l.stage === 'found' && l.hasNextStep) && said.read_pipeline.json.leads.some(l => l.name === 'An organiser'), 'the pipeline has the lead, and an organiser with no name')
  const e = said.read_atlas.json.entries.find(x => x.name.startsWith(N.entry))
  check(e?.name === `${N.entry} [number removed]` && e.stage === 'tried' && e.area === N.area, `the atlas has the entry, its number taken out of its name (${e?.name}, ${e?.stage})`)
  const t = said.read_tasks.json.tasks.find(x => x.title === `Zebra task ${s}`)
  same(t?.note, 'Call [number removed] or [email removed]', 'a task\'s number and email are taken out as it leaves')
  check(['from', 'to', 'counts', 'rules'].every(k => k in said.read_statuses.json) && said.read_statuses.json.rules.length === said.read_rules.json.rules.length, 'a week of statuses, one for each rule')
  const staff = (await q(`SELECT name FROM "user" WHERE role = 'sys-admin' AND length(name) > 5`)).map(x => x.name)
  same(Object.entries(said).filter(([, x]) => staff.some(n => x.text.includes(n))).map(([k]) => k), [], 'nor anybody on the team by name')
  check((await ops(all.token, 'read_atlas', { limit: 1 })).json.entries.length === 1 && (await ops(all.token, 'read_atlas', { area: N.area })).json.inAll === 1, 'a limit and an area are kept to')

  console.log('== what it leaves is a draft')
  const CALLS = {
    create_draft: { args: { kind: 'post', title: `Zebra draft ${s}`, body: `A day at the looms. Ring ${PHONE}.`, source: PAGE }, only: ['ops_draft +1'], is: async id => one(`SELECT status, body, done_at FROM ops_draft WHERE id = $1`, [id]), want: { status: 'waiting', body: 'A day at the looms. Ring [number removed].', done_at: null } },
    create_task: { args: { title: `Zebra ask ${s}`, note: `Mail ${SECRETS[9]}` }, only: ['ai_desk_task +1'], is: async id => one(`SELECT desk, why, note, done_at FROM ai_desk_task WHERE id = $1`, [id]), want: { desk: 'growth', why: 'drafted', note: 'Mail [email removed]', done_at: null } },
    create_lead: { args: { kind: 'company', name: `Zebra Cement ${s}`, source: PAGE, why: `They plan a team day. ${PHONE}` }, only: ['pipeline_lead +1'], is: async id => one(`SELECT stage, owner_id, created_by, contact_name, value_pesewas, next_step, notes FROM pipeline_lead WHERE id = $1`, [id]), want: { stage: 'found', owner_id: null, created_by: null, contact_name: null, value_pesewas: null, next_step: null, notes: `They plan a team day. [number removed]\n${PAGE}` } },
    create_atlas_entry: { args: { name: `Zebra Drums ${s}`, kind: 'culture', area: N.area, source: PAGE, why: 'Drummers teach a rhythm.' }, only: ['atlas_entry +1'], is: async id => one(`SELECT source, source_note, lat, contact_name, contact_phone, product_id, verified_on, tried_on, consent, created_by FROM atlas_entry WHERE id = $1`, [id]), want: { source: 'lead', source_note: PAGE, lat: null, contact_name: null, contact_phone: null, product_id: null, verified_on: null, tried_on: null, consent: 'not_asked', created_by: null } }
  }
  const LOG = ['activity_event', 'activity_words', 'ops_token']
  for (const [name, c] of Object.entries(CALLS)) {
    const was = await everything()
    r = await ops(all.token, name, c.args)
    const now = await everything()
    const moved = changedIn(was, now).filter(x => !LOG.includes(x.split(' ')[0]))
    if (name === 'create_lead' && r.json?.id) leads.push(r.json.id)
    if (name === 'create_atlas_entry' && r.json?.id) entries.push(r.json.id)
    check(r.status === 200, `${name}: ${r.status} ${r.json?.status ?? r.text.slice(0, 120)}`)
    same(moved, c.only, `${name} adds one row to one table, and every other is as it was`)
    same(await c.is(r.json.id), c.want, `${name}: in its first state`)
  }
  check((await admin('GET', `/api/admin/atlas/${entries.at(-1)}`)).json.stage === 'heard', 'the entry is only heard of')
  const was = await everything()
  const extra = []
  const THEIRS = { stage: 'won', status: 'used', ownerId: users[0], contactPhone: PHONE, lat: 6.2, lng: 0.1, productId: randomUUID(), valuePesewas: 100, desk: 'finance', publish: true }
  for (const [name, c] of Object.entries(CALLS)) for (const [k, v] of Object.entries(THEIRS)) extra.push((await ops(all.token, name, { ...c.args, [k]: v })).status)
  check(extra.length === 40 && extra.every(x => x === 400), `what a person decides, brought to each of them: 400, all ${extra.length} times`)
  same([(await ops(all.token, 'create_lead', CALLS.create_lead.args)).status, (await ops(all.token, 'create_lead', { ...CALLS.create_lead.args, name: `Ama ${PHONE}` })).status, (await ops(all.token, 'create_atlas_entry', { ...CALLS.create_atlas_entry.args, kind: 'nothing' })).status, (await ops(all.token, 'create_atlas_entry', { ...CALLS.create_atlas_entry.args, area: 'Nowhere' })).status], [409, 422, 422, 422], 'a lead we have, a number for a name, a kind and an area there aren\'t')
  same(changedIn(was, await everything()).filter(x => !LOG.includes(x.split(' ')[0])), [], 'and none of those left anything')

  console.log('== the same through MCP')
  r = await mcp(all.token, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'check', version: '1' } })
  check(r.status === 200 && r.json.result.serverInfo.name === 'ops', 'initialize answers')
  const one_ = await token('sales', ['read_pipeline', 'create_task'])
  same((await mcp(one_.token, 'tools/list')).json.result.tools.map(x => x.name), ['read_pipeline', 'create_task'], 'it lists a token\'s own tools')
  r = await mcp(one_.token, 'tools/call', { name: 'read_pipeline', arguments: { kind: 'company' } })
  same(r.json.result.structuredContent, (await ops(one_.token, 'read_pipeline', { kind: 'company' })).json, 'a tool answers what the API does')
  check((await mcp(one_.token, 'tools/call', { name: 'read_atlas', arguments: {} })).json.error?.code === -32602, 'another\'s tool isn\'t there')
  r = await mcp(one_.token, 'tools/call', { name: 'create_task', arguments: { title: 'x', done: true } })
  check(r.json.result.isError && r.json.result.structuredContent.error.data.problem === 'There is no "done" to give.', 'a refusal says what is wrong')
  same([(await anon('POST', '/api/ops/mcp', [])).status, (await anon('GET', '/api/ops/mcp', undefined, undefined, { authorization: `Bearer ${one_.token}` })).status], [401, 405], 'without a token nothing; there is no stream')

  console.log('== its limits')
  await setRules({ aDay: 5 })
  const few = await token('trip-days', ['create_task'])
  const at = await Promise.all(Array.from({ length: 12 }, (_, i) => ops(few.token, 'create_task', { title: `Zebra ${i} ${s}` })))
  same([at.filter(x => x.status === 200).length, at.filter(x => x.status === 429 && x.json.data.why === 'over_cap').length], [5, 7], 'five a day, for twelve asked at once')
  await q(`UPDATE ops_token SET left_on = left_on - 1 WHERE id = $1`, [few.id])
  check((await ops(few.token, 'create_task', { title: `Zebra next ${s}` })).status === 200, 'and again the next day')
  await setRules({ aMinute: 3 })
  const quick = await token('trip-days', ['read_tasks'])
  const fast = []
  for (let i = 0; i < 5; i++) fast.push((await ops(quick.token, 'read_tasks')).status)
  same(fast, [200, 200, 200, 429, 429], 'three a minute')

  console.log('== written down, and never the words')
  const events = await q(`SELECT action, outcome, actor_kind, actor_ref, subject_id, facts FROM activity_event WHERE action LIKE 'ops.%' AND at >= $1 ORDER BY at`, [started])
  const mine = events.filter(x => x.subject_id === few.id && x.action === 'ops.called')
  check(mine.length === 6 && mine.every(x => x.facts.desk === 'trip-days' && x.facts.tool === 'create_task' && x.actor_kind === 'agent' && x.actor_ref === 'ops'), `each call names its desk and tool (${mine.length})`)
  same(events.filter(x => x.subject_id === few.id && x.action === 'ops.refused').length, 7, 'so does each refusal')
  const inside = await one(`SELECT actor_kind, actor_ref FROM activity_event WHERE action = 'pipeline.lead_added' AND subject_id = $1`, [leads.at(-1)])
  same(inside, { actor_kind: 'agent', actor_ref: 'ops' }, 'the lead it added is the desk\'s in the log, nobody else\'s')
  const log = JSON.stringify(await q(`SELECT e.facts, e.change, w.* FROM activity_event e LEFT JOIN activity_words w ON w.event_id = e.id WHERE e.at >= $1`, [started]))
  same([...tokensSeen, ...SECRETS, 'Zebra'].filter(w => log.includes(w)), [], 'no word of it, and no token, is in the log')
  if (SERVER_LOG) { const l = readFileSync(SERVER_LOG, 'utf8'); same([...tokensSeen, ...SECRETS].filter(w => l.includes(w)), [], 'nor in the server\'s') }

  console.log('== System → Ops access')
  await setRules({ aMinute: 30 })
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] })
  await twice(async () => {
    for (const [size, width, height] of [['laptop', 1280, 860], ['phone', 390, 844]]) {
      const ctx = await browser.newContext({ viewport: { width, height }, permissions: ['clipboard-read', 'clipboard-write'] })
      await ctx.addCookies(admin.cookies().split('; ').map((c) => { const i = c.indexOf('='); return { name: c.slice(0, i), value: c.slice(i + 1), url: H } }))
      const p = await ctx.newPage()
      const wrongs = []
      p.on('pageerror', x => wrongs.push(String(x).slice(0, 200)))
      const look = async (what) => {
        const v = (await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations
        check(!v.length, `${size}: ${what}, no axe problems${v.length ? `: ${v.map(x => `${x.id} ${x.nodes[0].target}`).join('; ')}` : ''}`)
        if (SHOTS) await p.screenshot({ path: join(SHOTS, `ops-${what.replace(/\W+/g, '-')}-${size}.png`), fullPage: true })
      }
      await p.goto(`${H}/admin/82brands/system/ops`, { waitUntil: 'networkidle' })
      await look('the page')
      const title = `Zebra draft ${size} ${s}`
      await q(`INSERT INTO ops_draft (id, desk, kind, title, body) VALUES (gen_random_uuid(), 'growth', 'post', $1, 'Words to use')`, [title])
      await p.getByRole('button', { name: 'Make a token' }).click()
      const box = p.getByRole('dialog')
      await box.getByRole('button', { name: 'Make it' }).click()
      await box.getByRole('alert').waitFor()
      check((await box.getByRole('alert').textContent()).includes('Choose a desk'), `${size}: made with nothing chosen, it says what is missing`)
      await box.getByRole('combobox').click()
      await p.getByRole('option', { name: 'Finance' }).click()
      await box.getByLabel('What it is for').fill(`Zebra page ${size} ${s}`)
      await box.getByLabel('Rules', { exact: true }).click()
      await look('making one')
      await box.getByRole('button', { name: 'Make it' }).click()
      const shown = (await p.getByTestId('ops-token').textContent()).trim()
      tokensSeen.push(shown)
      check((await ops(shown, 'read_rules')).status === 200 && (await ops(shown, 'read_atlas')).status === 403, `${size}: the one it shows opens what was ticked, and no more`)
      await look('shown once')
      await box.getByRole('button', { name: 'Done' }).click()
      await p.getByText(`Zebra page ${size} ${s}`).waitFor()
      check(!(await p.content()).includes(shown), `${size}: closed, it is nowhere on the page`)
      await p.getByRole('button', { name: `Copy ${title}` }).click()
      same(await p.evaluate(() => navigator.clipboard.readText()), 'Words to use', `${size}: a draft is copied`)
      await p.getByRole('button', { name: `${title} was used` }).click()
      await p.getByText(`${title} is marked as used.`).waitFor()
      check((await one(`SELECT status, done_by FROM ops_draft WHERE title = $1`, [title])).status === 'used', `${size}: and marked as used`)
      await p.getByRole('button', { name: `Revoke Zebra page ${size} ${s}` }).click()
      await p.getByRole('button', { name: 'Revoke it' }).click()
      await p.getByText('It opens nothing from now on').waitFor()
      check((await ops(shown, 'read_rules')).status === 401, `${size}: revoked, its next call is refused`)
      same(wrongs, [], `${size}: no errors on the page`)
      await ctx.close()
    }
  })
}
finally {
  await browser?.close().catch(() => {})
  if (ready) {
    await q(`DELETE FROM ops_draft WHERE title LIKE $1`, [`Zebra%${s}`])
    await q(`DELETE FROM ai_desk_task WHERE title LIKE $1`, [`Zebra%${s}`])
    await q(`DELETE FROM pipeline_lead WHERE id = ANY($1)`, [leads])
    await q(`DELETE FROM atlas_entry WHERE id = ANY($1)`, [entries])
    await q(`DELETE FROM field_area WHERE id = ANY($1)`, [areas])
    await q(`DELETE FROM ops_token WHERE label LIKE $1`, [`%${s}`])
    if (booking) await q(`UPDATE booking SET contact_name = $2 WHERE id = $1`, [booking.id, booking.contact_name])
    await q(`DELETE FROM platform_setting WHERE key = $1`, [KEY])
    for (const x of settingsBefore) await q(`INSERT INTO platform_setting (key, value) VALUES ($1, $2)`, [x.key, x.value])
    await q(`DELETE FROM setting_change WHERE key = $1 AND created_at >= $2`, [KEY, started])
    await clearEvents(db, `action LIKE 'ops.%' AND at >= $1`, [started])
  }
  for (const id of users) {
    for (const t of ['member', 'session', 'account']) await q(`DELETE FROM ${t} WHERE user_id = $1`, [id])
    await q(`DELETE FROM "user" WHERE id = $1`, [id]).catch(() => {}) // the event log may keep a reference
  }
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} ops check(s) failed`)
  process.exit(1)
}
console.log('\nAll ops checks passed')
