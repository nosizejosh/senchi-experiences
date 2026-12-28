#!/usr/bin/env node
/**
 * The pipeline (#1095, D439, D440), against a running server and its database:
 *
 * - who may: signed out 401; a host's admin, a partner's owner and a member of
 *   82Brands who isn't a sys-admin 403 on every route, and 404 on the pages;
 * - a lead: added, twice refused, changed field by field, moved; two people
 *   changing different fields keep both; its next step's age starts again only
 *   when the step or its day changes;
 * - quotes: a request linked, once; when they asked is never later than the
 *   booking; the first quote's time is kept when it is sent again before the
 *   job looks; the lead moves to Quoted, never one already lost, nor with the
 *   setting off; the measures say what was linked;
 * - won: a Company at the host with its rate card, once for two taps; one the
 *   host already has is linked; an organiser is refused;
 * - a CSV: read without saving, then added once, partners skipped by name;
 * - no name, step or note in the server's log, the audit log or the event log;
 * - the board and the list on a phone and a laptop, with axe, and a lead moved
 *   and won by tapping.
 *
 * Usage: node scripts/pipeline-check.mjs http://localhost:3000. SERVER_LOG
 * names the server's log; SHOTS a folder for screenshots. Removes what it
 * made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, inDays, person, waitFor, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (sql, params) => (await db.query(sql, params)).rows
const adminEmail = adminEmails.split(',')[0].trim()
const P = '/api/admin/pipeline'
const s = randomUUID().slice(0, 6)
const password = `Pi-${s}-Passw0rd!`
const started = new Date()
const users = [], codes = [], accounts = [], leads = []
let ip = 0
let browser
const admin = person(H), anon = person(H)
/** Words nobody but the pipeline's own tables may hold */
const SECRET = `Abena Quarshie ${s}`

async function someone(name, slug, role) {
  const email = `pipeline-${name}-${s}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Pipeline check ${name}`, role: 'user' })
  const [u] = await q(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])
  users.push(u.id)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $2, $3, now() FROM organization WHERE slug = $1`, [slug, u.id, role])
  const who = person(H)
  const r = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.120.0.${++ip}`)
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  return who
}
async function add(body) {
  const r = await admin('POST', P, body)
  if (r.json?.id) leads.push(r.json.id)
  return r
}
async function request() {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact: { name: 'Pipeline check guest', email: 'pipeline-check@example.com' }, acceptTerms: true, theme: 'team-day-out', date: inDays(40), guests: 20 }, `10.121.0.${++ip}`)
  if (r.status !== 201 || r.json.status !== 'requested') throw new Error(`no request to quote: ${r.status} ${r.text.slice(0, 200)}`)
  codes.push(r.json.code)
  return r.json.code
}
async function quote(code, more = 0) {
  const b = (await admin('GET', `/api/host/senchi/bookings/${code}`)).json
  const lines = (await q(`SELECT product_slug, amount_pesewas FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.status <> 'cancelled'`, [code])).map(l => ({ product: l.product_slug, amountPesewas: 200000 + more, reason: 'Pipeline check' }))
  const r = await admin('POST', `/api/host/senchi/bookings/${code}/quote`, { lines, validUntil: inDays(7) })
  if (r.status !== 200) throw new Error(`quote ${code} (${b?.status}): ${r.status} ${r.text.slice(0, 200)}`)
}
const leadOf = async id => (await admin('GET', `${P}/${id}`)).json
const setting = async (key, value) => {
  const now = (await admin('GET', '/api/admin/rules/pipeline')).json
  return withTwoStep(db, adminEmail, () => admin('PUT', '/api/admin/rules/pipeline', { settings: { ...now.settings, [key]: value }, reason: 'Pipeline check', basedOn: now.updatedAt }))
}
const ruleBefore = (await q(`SELECT value FROM platform_setting WHERE key = 'rules.pipeline'`))[0]

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const hostAdmin = await someone('host-admin', 'senchi', 'admin')
  const partner = await someone('partner-owner', 'dodi-world', 'owner')
  const staff = await someone('platform-member', '82brands', 'admin')

  console.log('== a lead')
  const acme = `Pipeline Acme ${s}`
  r = await add({ kind: 'company', name: `  ${acme} `, contactName: SECRET, contactRole: 'HR lead', valuePesewas: 1200000, source: 'A friend', nextStep: `Ring ${SECRET}`, nextOn: inDays(3), notes: `Met ${SECRET} at church` })
  const a = r.json?.id
  check(r.status === 200 && !!a, `added (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  let l = (await leadOf(a)).lead
  check(l.name === acme && l.stage === 'found' && l.ownerId && l.contactName === SECRET && l.valuePesewas === 1200000, `kept tidy, found, and the one who added it owns it (${l.name}, ${l.stage}, ${l.ownerName})`)
  r = await add({ kind: 'company', name: acme.toUpperCase() })
  check(r.status === 409 && /already in the pipeline/.test(r.text), `the same name twice is refused (got ${r.status})`)
  r = await add({ kind: 'sponsor', name: acme })
  check(r.status === 200, `the same business may be a sponsor too (got ${r.status})`)
  r = await add({ kind: 'company', name: `No day ${s}`, nextOn: inDays(1) })
  check(r.status === 422 && /what happens/.test(r.text), `a day with no step is refused (got ${r.status})`)
  r = await add({ kind: 'charity', name: `Charity ${s}` })
  check(r.status === 400, `a kind that isn't one is refused (got ${r.status})`)
  r = await add({ kind: 'company', name: `Given away ${s}`, ownerId: users[0] })
  check(r.status === 422 && /sys-admin/.test(r.text), `it can't be given to someone who can't open it (got ${r.status})`)

  console.log('== who may')
  const code0 = await request()
  const all = [
    ['GET', P], ['POST', P, { kind: 'company', name: `Taken ${s}` }], ['POST', `${P}/import`, { csv: `name,kind\nTaken ${s},company`, confirm: true }], ['GET', `${P}/${a}`], ['PATCH', `${P}/${a}`, { stage: 'lost' }],
    ['POST', `${P}/${a}/company`, { host: 'senchi', company: { name: `Taken ${s}` } }], ['POST', `${P}/${a}/quotes`, { code: code0 }], ['DELETE', `${P}/${a}/quotes/${code0}`], ['GET', '/api/admin/rules/pipeline']
  ]
  for (const [who, call, want] of [['signed out', anon, 401], ['a host\'s admin', hostAdmin, 403], ['a partner\'s owner', partner, 403], ['82Brands\' own admin who isn\'t a sys-admin', staff, 403]]) {
    const got = []
    let leaked = false
    for (const [m, p, b] of all) { const x = await call(m, p, b); got.push(x.status); leaked ||= x.text.includes(acme) }
    check(got.every(x => x === want) && !leaked, `${who}: ${want} on all ${all.length} routes (got ${got.join()})`)
  }
  for (const [who, call] of [['a host\'s admin', hostAdmin], ['a partner\'s owner', partner]]) {
    const got = []
    for (const p of ['/admin/82brands/system/pipeline', `/admin/82brands/system/pipeline/${a}`]) { const x = await call('GET', p); got.push(x.status, x.text.includes(acme)) }
    check(got.join() === '404,false,404,false', `${who}: the pages are 404 (got ${got.join()})`)
  }
  l = (await leadOf(a)).lead
  check(l.stage === 'found' && !(await q(`SELECT 1 FROM pipeline_lead WHERE name = $1`, [`Taken ${s}`])).length && !(await q(`SELECT 1 FROM pipeline_quote WHERE lead_id = $1`, [a])).length, 'and nothing they tried changed anything')

  console.log('== changing it')
  await q(`UPDATE pipeline_lead SET next_changed_at = now() - interval '9 days', stage_at = now() - interval '9 days' WHERE id = $1`, [a])
  // Two pages open at once: each sends only its own field
  await Promise.all([admin('PATCH', `${P}/${a}`, { valuePesewas: 900000 }), admin('PATCH', `${P}/${a}`, { source: 'An event' })])
  l = (await leadOf(a)).lead
  check(l.valuePesewas === 900000 && l.source === 'An event' && l.contactName === SECRET, `two people changing two fields keep both (${l.valuePesewas}, ${l.source})`)
  const age = async () => (await q(`SELECT round(extract(epoch FROM now() - next_changed_at) / 86400)::int AS next, round(extract(epoch FROM now() - stage_at) / 86400)::int AS stage FROM pipeline_lead WHERE id = $1`, [a]))[0]
  let days = await age()
  check(days.next === 9 && days.stage === 9, `neither starts the next step or the stage again (${days.next}, ${days.stage} days)`)
  r = await admin('PATCH', `${P}/${a}`, { stage: 'approached' })
  days = await age()
  check(r.status === 200 && days.stage === 0 && days.next === 9, `a move starts the stage's days, not the next step's (${days.stage}, ${days.next})`)
  r = await admin('PATCH', `${P}/${a}`, { stage: 'approached' })
  check(r.json?.changed === false, 'the same again changes nothing')
  r = await admin('PATCH', `${P}/${a}`, { nextOn: null })
  days = await age()
  check(r.status === 200 && days.next === 0, `taking the day off starts the next step's age (${days.next})`)
  r = await admin('PATCH', `${P}/${randomUUID()}`, { stage: 'lost' })
  check(r.status === 404, `no such lead: 404 (got ${r.status})`)
  const before = (await admin('GET', P)).json.measures.nextStep
  await q(`UPDATE pipeline_lead SET next_changed_at = now() - interval '4000 days' WHERE id = $1`, [a])
  let m = (await admin('GET', P)).json.measures.nextStep
  check(m.oldestDays === 4000 && m.without === before.without, `an open lead with no day: 4,000 days without one (${m.oldestDays})`)
  await admin('PATCH', `${P}/${a}`, { nextStep: 'Send the offer', nextOn: inDays(-2) })
  m = (await admin('GET', P)).json.measures.nextStep
  check(m.without === before.without && m.oldestDays < 4000, `with a day that passed, it counts from that day (${m.oldestDays})`)
  await admin('PATCH', `${P}/${a}`, { nextOn: inDays(2) })
  m = (await admin('GET', P)).json.measures.nextStep
  check(m.without === before.without - 1, `with a day ahead, it isn't counted (${before.without} to ${m.without})`)

  console.log('== quotes')
  const b2 = (await add({ kind: 'institution', name: `Pipeline School ${s}` })).json.id
  r = await admin('POST', `${P}/${a}/quotes`, { code: 'SNCH-ZZZZZZ' })
  check(r.status === 404, `a code that isn't there: 404 (got ${r.status})`)
  let page = await leadOf(a)
  check(page.choices.some(c => c.code === code0) && !JSON.stringify(page.choices).includes('Pipeline check guest'), 'the request is offered, its guest not named')
  r = await admin('POST', `${P}/${a}/quotes`, { code: code0, askedAt: new Date(Date.now() + 3_600_000).toISOString() })
  check(r.status === 422, `asked later than now is refused (got ${r.status})`)
  await q(`UPDATE booking SET created_at = now() - interval '5 hours' WHERE code = $1`, [code0])
  r = await admin('POST', `${P}/${a}/quotes`, { code: code0, askedAt: new Date(Date.now() - 3_600_000).toISOString() })
  check(r.status === 422 && /already here/.test(r.text), `asked after the booking was made is refused (got ${r.status})`)
  r = await admin('POST', `${P}/${a}/quotes`, { code: code0.toLowerCase() })
  page = await leadOf(a)
  const asked = page.quotes[0]?.askedAt
  check(r.status === 200 && page.quotes.length === 1 && Math.round((Date.now() - Date.parse(asked)) / 3_600_000) === 5 && page.quotes[0].quotedAt === null, `linked: asked when the booking was made (${asked})`)
  check(!page.choices.some(c => c.code === code0), 'and no longer offered')
  r = await admin('POST', `${P}/${b2}/quotes`, { code: code0 })
  check(r.status === 409 && r.text.includes(acme), `a second lead can't have it, and it says who does (got ${r.status})`)
  r = await admin('POST', `${P}/${a}/quotes`, { code: code0, askedAt: new Date(Date.now() - 26 * 3_600_000).toISOString() })
  page = await leadOf(a)
  check(r.status === 200 && page.quotes.length === 1 && Math.round((Date.now() - Date.parse(page.quotes[0].askedAt)) / 3_600_000) === 26, 'they rang the day before: the time is corrected, not added twice')
  m = (await admin('GET', P)).json.measures.quotes
  check(m.waiting >= 1 && m.longestWaitHours >= 25.9, `it waits, 26 hours so far (${m.waiting}, ${m.longestWaitHours?.toFixed(1)})`)

  // Sent, and sent again before the job looked: the first is the one that counts
  await quote(code0)
  const firstAt = (await q(`SELECT quoted_at FROM booking WHERE code = $1`, [code0]))[0].quoted_at
  await quote(code0, 5000)
  const lastAt = (await q(`SELECT quoted_at FROM booking WHERE code = $1`, [code0]))[0].quoted_at
  const kept = await waitFor(async () => (await q(`SELECT k.quoted_at FROM pipeline_quote k JOIN booking b ON b.id = k.booking_id WHERE b.code = $1`, [code0]))[0]?.quoted_at, v => !!v, { ceilingMs: 90_000 })
  check(!!kept && lastAt > firstAt && Math.abs(kept - firstAt) < (lastAt - firstAt) / 2, `the job keeps the first quote's time (${kept?.toISOString()}; sent ${firstAt.toISOString()}, again ${lastAt.toISOString()})`)
  // The booking has only the last time now, so this one can only come from the event log
  await q(`UPDATE pipeline_quote SET quoted_at = NULL WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [code0])
  const fromLog = await waitFor(async () => (await q(`SELECT k.quoted_at FROM pipeline_quote k JOIN booking b ON b.id = k.booking_id WHERE b.code = $1`, [code0]))[0]?.quoted_at, v => !!v, { ceilingMs: 90_000 })
  check(!!fromLog && Math.abs(fromLog - firstAt) < (lastAt - firstAt) / 2, `and finds it in the event log when the booking has forgotten it (${fromLog?.toISOString()})`)
  l = (await leadOf(a)).lead
  check(l.stage === 'quoted', `and the lead is Quoted by itself (${l.stage})`)
  m = (await admin('GET', P)).json.measures.quotes
  check(m.answered >= 1 && m.slowestHours >= 25.9, `the time to quote is measured (${m.answered}, slowest ${m.slowestHours?.toFixed(1)} h)`)
  await admin('PATCH', `${P}/${a}`, { stage: 'talking' })
  await quote(code0, 9000)
  r = await admin('POST', `${P}/${a}/quotes`, { code: code0 })
  page = await leadOf(a)
  check(page.lead.stage === 'talking', `moved back by hand, a later quote leaves it (${page.lead.stage})`)
  check(Math.round((Date.now() - Date.parse(page.quotes[0].askedAt)) / 3_600_000) === 26, `linked again with no time, it keeps the one that was corrected (${page.quotes[0].askedAt})`)

  await admin('DELETE', `${P}/${a}/quotes/${code0}`)
  await admin('POST', `${P}/${a}/quotes`, { code: code0, askedAt: new Date(Date.now() - 26 * 3_600_000).toISOString() })
  page = await leadOf(a)
  check(!!page.quotes[0]?.quotedAt && page.lead.stage === 'talking', `taken off and linked again, it is timed and the lead stays where it was put (${page.lead.stage})`)

  // Already quoted when linked: known at once. A lost lead stays lost; with the setting off none moves
  const code1 = await request()
  await quote(code1)
  const late = (await add({ kind: 'company', name: `Pipeline Late ${s}` })).json.id
  await admin('POST', `${P}/${late}/quotes`, { code: code1 })
  page = await leadOf(late)
  check(!!page.quotes[0]?.quotedAt && page.lead.stage === 'quoted', `a lead added after its quote went out is Quoted once linked (${page.lead.stage})`)
  await admin('DELETE', `${P}/${late}/quotes/${code1}`)
  await admin('PATCH', `${P}/${b2}`, { stage: 'lost' })
  r = await admin('POST', `${P}/${b2}/quotes`, { code: code1 })
  page = await leadOf(b2)
  check(r.status === 200 && !!page.quotes[0]?.quotedAt && page.lead.stage === 'lost', `linked after it was quoted: timed at once, and a lost lead stays lost (${page.lead.stage})`)
  r = await admin('DELETE', `${P}/${a}/quotes/${code1}`)
  check(r.status === 404, `another lead's quote can't be taken off here (got ${r.status})`)
  r = await admin('DELETE', `${P}/${b2}/quotes/${code1}`)
  check(r.status === 200 && (await leadOf(b2)).quotes.length === 0 && (await q(`SELECT 1 FROM booking WHERE code = $1`, [code1])).length === 1, 'taken off its own lead, the booking untouched')
  r = await setting('quoteMoves', 'off')
  check(r.status === 200, `the setting is saved with two-step sign-in and a reason (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  await admin('PATCH', `${P}/${b2}`, { stage: 'talking' })
  await admin('POST', `${P}/${b2}/quotes`, { code: code1 })
  page = await leadOf(b2)
  check(!!page.quotes[0]?.quotedAt && page.lead.stage === 'talking', `with it off, the time is kept and the lead stays (${page.lead.stage})`)
  await setting('quoteMoves', 'on')
  r = await admin('PUT', '/api/admin/rules/pipeline', { settings: { soonDays: 7, closedDays: 90, quoteMoves: 'on', measureDays: 90, importRows: 500 }, reason: 'Pipeline check', basedOn: null })
  check(r.status === 403, `without two-step sign-in it isn't saved (got ${r.status})`)

  console.log('== won')
  const sponsor = leads[1]
  r = await admin('POST', `${P}/${sponsor}/company`, { host: 'senchi', company: { name: acme } })
  check(r.status === 409 && !(await q(`SELECT 1 FROM corporate_account WHERE name = $1`, [acme])).length, `a sponsor doesn't become a Company, and none is made (got ${r.status})`)
  r = await admin('POST', `${P}/${a}/company`, { host: 'dodi-world', company: { name: acme } })
  check(r.status === 404, `only a host has Companies (got ${r.status})`)
  r = await admin('POST', `${P}/${a}/company`, { host: 'senchi', company: { name: acme, tin: 'C/1' } })
  check(r.status === 422 && /TIN/.test(r.text) && (await leadOf(a)).lead.stage === 'talking', `a bad TIN is refused in the Company's own words, and the lead isn't won (got ${r.status})`)
  // While the lead is being saved elsewhere, a second tap is refused at once and makes nothing
  const other = new pg.Client({ connectionString: url })
  await other.connect()
  await other.query('BEGIN')
  await other.query('SELECT 1 FROM pipeline_lead WHERE id = $1 FOR UPDATE', [a])
  const tap = admin('POST', `${P}/${a}/company`, { host: 'senchi', company: { name: `${acme} second tap` } })
  let told = null
  void tap.then((x) => { told = x })
  r = await waitFor(() => told, x => !!x, { ceilingMs: 5000 }) ?? { status: 'still waiting', text: '' }
  await other.query('ROLLBACK')
  await other.end()
  await tap
  const extra = await q(`SELECT id FROM corporate_account WHERE name = $1`, [`${acme} second tap`])
  accounts.push(...extra.map(x => x.id))
  check(r.status === 409 && /being saved/.test(r.text) && !extra.length, `a tap while the first is being saved is refused, and makes no Company (got ${r.status}, ${extra.length})`)
  const body = { host: 'senchi', company: { name: acme, tin: 'C0012345678', notes: 'Invoices to finance' } }
  const two = await Promise.all([admin('POST', `${P}/${a}/company`, body), admin('POST', `${P}/${a}/company`, body)])
  const made = await q(`SELECT id, notes FROM corporate_account WHERE name = $1`, [acme])
  accounts.push(...made.map(x => x.id))
  check(two.map(x => x.status).sort().join() === '200,409' && made.length === 1, `two taps make one Company (got ${two.map(x => x.status)}, ${made.length})`)
  page = await leadOf(a)
  check(page.lead.stage === 'won' && page.company?.id === made[0].id && page.company.hostSlug === 'senchi' && page.company.card === null && !made[0].notes.includes(SECRET), `won: it is a Company at Senchi with no card yet, and the lead's own notes stay here (${page.lead.stage})`)
  // Its rate card, by the host's own route
  const co = (await admin('GET', `/api/host/senchi/companies/${made[0].id}`)).json
  const cruise = co.products.find(p => p.slug === 'dodi-island-cruise')
  const card = { validFrom: inDays(0), validTo: inDays(300), reason: 'Agreed with HR', prices: [{ productId: cruise.id, priceBasis: cruise.priceBasis, unitPricePesewas: cruise.floorPesewas + 1000 }] }
  r = await admin('POST', `/api/host/senchi/companies/${made[0].id}/cards`, card)
  check(r.status === 403, `its rate card asks for two-step sign-in, as always (got ${r.status})`)
  r = await withTwoStep(db, adminEmail, () => admin('POST', `/api/host/senchi/companies/${made[0].id}/cards`, card))
  page = await leadOf(a)
  check(r.status === 200 && page.company.card?.to === inDays(300), `and the lead shows the card in force (${JSON.stringify(page.company.card)})`)
  // One the host already has
  const again = (await add({ kind: 'institution', name: acme })).json.id
  r = await admin('POST', `${P}/${again}/company`, { host: 'senchi', company: { name: acme } })
  check(r.status === 409 && r.json?.data?.id === made[0].id && (await leadOf(again)).lead.stage === 'found', `a name the host has already is refused, naming it (got ${r.status})`)
  r = await admin('POST', `${P}/${again}/company`, { host: 'senchi', accountId: made[0].id })
  check(r.status === 200 && (await leadOf(again)).company?.id === made[0].id, `and can be linked instead (got ${r.status})`)
  r = await admin('PATCH', `${P}/${again}`, { kind: 'sponsor' })
  check(r.status === 409, `a Company can't turn into a sponsor (got ${r.status})`)

  console.log('== a CSV')
  const csv = `name,kind,contact,stage,value,next,nextDate,owner\r\nCSV One ${s},corporate,${SECRET},Quote sent,"12,000",Ring,${inDays(5)},nobody@example.com\r\nCSV Two ${s},institution,,Target,,,,\r\nCSV Boat ${s},partner,,Identified,,,,\r\n${acme},corporate,,Target,,,,\r\n`
  r = await admin('POST', `${P}/import`, { csv })
  check(r.status === 200 && r.json.added === 0 && r.json.leads.length === 2 && r.json.skipped.length === 2 && !r.json.leads[0].ownerFound && !(await q(`SELECT 1 FROM pipeline_lead WHERE name LIKE $1`, [`CSV %${s}`])).length, `read first: 2 to add, 2 skipped, nothing saved (${JSON.stringify(r.json?.skipped)})`)
  r = await admin('POST', `${P}/import`, { csv, confirm: true })
  const got = await q(`SELECT id, name, stage, value_pesewas, next_on::text, owner_id IS NOT NULL AS owned FROM pipeline_lead WHERE name LIKE $1 ORDER BY name`, [`CSV %${s}`])
  leads.push(...got.map(x => x.id))
  check(r.json?.added === 2 && got.length === 2 && got[0].stage === 'quoted' && got[0].value_pesewas === 1200000 && got[0].next_on === inDays(5) && got.every(x => x.owned), `added, with stages, values and days (${JSON.stringify(got[0])})`)
  r = await admin('POST', `${P}/import`, { csv, confirm: true })
  check(r.json?.added === 0 && r.json.skipped.length === 4, `the same file again adds nothing (${r.json?.added})`)
  r = await admin('POST', `${P}/import`, { csv: 'who,what\na,b' })
  check(r.status === 422 && /name and kind/.test(r.text), `a file without its columns is refused (got ${r.status})`)

  console.log('== on the screen')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  const errors = []
  for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1366, height: 768 }]]) {
    const ctx = await browser.newContext({ viewport, hasTouch: size === 'phone', isMobile: size === 'phone', serviceWorkers: 'block' })
    const pg_ = await ctx.newPage()
    pg_.on('pageerror', e => errors.push(`${size}: ${e.message}`))
    await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { origin: H, 'x-forwarded-for': `10.122.0.${++ip}` } })
    const looks = async (what) => {
      const { violations } = await new AxeBuilder({ page: pg_ }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      const wide = await pg_.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      check(!violations.length && wide <= 0, `${size}, ${what}: no axe problems, nothing wider than the screen${violations.map(v => ` (${v.id}: ${v.nodes[0]?.target?.join(' ')})`).join('')}${wide > 0 ? ` (${wide}px)` : ''}`)
      if (SHOTS) await pg_.screenshot({ path: `${SHOTS}/${size}-${what.replace(/\W+/g, '-')}.png` })
    }
    /** A window that is still sliding in reads as see-through to axe */
    const settled = () => pg_.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running'))
    const ready = () => pg_.waitForFunction(() => window.useNuxtApp?.()?.isHydrating === false || document.querySelector('#__nuxt')?.__vue_app__, null, { timeout: 30_000 })
    await pg_.goto(`${H}/admin/82brands/system/pipeline`, { waitUntil: 'networkidle' })
    await ready()
    check(await pg_.getByRole('region', { name: 'Board, scrolls sideways' }).isVisible(), `${size}: the board is what opens`)
    await looks('the board')
    // Move one by its own list
    const mover = `CSV Two ${s}`
    const to = size === 'phone' ? 'Approached' : 'Talking'
    await pg_.getByRole('combobox', { name: `Stage of ${mover}` }).click()
    await pg_.getByRole('option', { name: to, exact: true }).click()
    const stage = await waitFor(async () => (await q(`SELECT stage FROM pipeline_lead WHERE name = $1`, [mover]))[0].stage, v => v === to.toLowerCase(), { ceilingMs: 10_000 })
    check(stage === to.toLowerCase(), `${size}: moved to ${to} from its card (${stage})`)
    await pg_.waitForFunction(([n, col]) => [...document.querySelectorAll(`section[aria-label="${col}"] a`)].some(x => x.textContent?.trim() === n), [mover, to], { timeout: 10_000 }).then(() => check(true, `${size}: and its card is in that column`), () => check(false, `${size}: its card is in the ${to} column`))
    await pg_.getByRole('button', { name: 'List', exact: true }).click()
    await pg_.waitForURL(/view=list/)
    await looks('the list')
    // Overdue only
    await q(`UPDATE pipeline_lead SET next_step = 'Ring', next_on = current_date - 1 WHERE id = $1`, [b2])
    await pg_.goto(`${H}/admin/82brands/system/pipeline?view=list&next=late`, { waitUntil: 'networkidle' })
    const shown = await pg_.getByRole('list', { name: 'Leads' }).getByRole('link').allTextContents()
    check(shown.includes(`Pipeline School ${s}`) && !shown.includes(mover), `${size}: the overdue filter shows only what is late (${shown.length})`)
    await pg_.goto(`${H}/admin/82brands/system/pipeline?view=list&stage=won`, { waitUntil: 'networkidle' })
    const won = await pg_.getByRole('list', { name: 'Leads' }).getByRole('link').allTextContents()
    check(won.includes(acme) && !won.includes(mover), `${size}: the stage filter shows only the won (${won.length})`)
    await pg_.goto(`${H}/admin/82brands/system/pipeline/${a}`, { waitUntil: 'networkidle' })
    await looks('a lead')
    if (size === 'laptop') {
      await pg_.getByLabel('Where it came from').fill('Typed on the page')
      await pg_.getByRole('button', { name: 'Save', exact: true }).first().click()
      const src = await waitFor(async () => (await q(`SELECT source FROM pipeline_lead WHERE id = $1`, [a]))[0].source, v => v === 'Typed on the page', { ceilingMs: 10_000 })
      check(src === 'Typed on the page', `a field typed on the page is saved (${src})`)
      await pg_.getByRole('button', { name: 'Link a quote' }).click()
      await pg_.getByRole('dialog').waitFor()
      await settled()
      await looks('linking a quote')
      await pg_.keyboard.press('Escape')
    }
    else {
      // Won from the board on a phone: it asks about the Company first
      await pg_.goto(`${H}/admin/82brands/system/pipeline?stage=quoted`, { waitUntil: 'networkidle' })
      await pg_.getByRole('combobox', { name: `Stage of CSV One ${s}` }).click()
      await pg_.getByRole('option', { name: 'Won', exact: true }).click()
      const box = pg_.getByRole('dialog')
      await box.waitFor()
      await settled()
      await looks('winning a lead')
      check((await q(`SELECT stage FROM pipeline_lead WHERE name = $1`, [`CSV One ${s}`]))[0].stage === 'quoted', 'phone: nothing is won until it is said')
      const hostBox = box.getByRole('combobox').first()
      if (/Choose/.test(await hostBox.textContent())) { await hostBox.click(); await pg_.getByRole('option', { name: 'Senchi Retreat' }).click() }
      await box.getByRole('button', { name: 'Make it a Company' }).click()
      await box.getByText('its rate card').waitFor({ timeout: 10_000 })
      const row = await q(`SELECT l.stage, c.id, c.notes FROM pipeline_lead l LEFT JOIN corporate_account c ON c.id = l.account_id WHERE l.name = $1`, [`CSV One ${s}`])
      if (row[0]?.id) accounts.push(row[0].id)
      check(row[0]?.stage === 'won' && !!row[0].id, `phone: it is won and a Company (${row[0]?.stage})`)
      check(!row[0]?.notes, `phone: and nobody at the host is told the lead's contact (${row[0]?.notes ?? 'no notes'})`)
      await box.getByText('Choose what they buy').click()
      await pg_.getByRole('option', { name: /cruise/i }).first().click()
      await box.getByLabel(/^Their price/).fill('950.50')
      await box.getByLabel('Why these prices').fill('Agreed on the phone')
      await settled()
      await looks('its rate card')
      const saved = await withTwoStep(db, adminEmail, async () => {
        await box.getByRole('button', { name: 'Save the rate card' }).click()
        return waitFor(async () => (await q(`SELECT count(*)::int AS n FROM rate_card WHERE account_id = $1`, [row[0].id]))[0].n, n => n === 1, { ceilingMs: 10_000 })
      })
      const price = (await q(`SELECT p.unit_price_pesewas AS n FROM rate_card_price p JOIN rate_card c ON c.id = p.rate_card_id WHERE c.account_id = $1`, [row[0].id]))[0]?.n
      check(saved === 1 && price === 95050, `phone: and its rate card is saved from the same window, to the pesewa (${price})`)
    }
    await ctx.close()
  }
  check(!errors.length, `no page errors (${errors.join('; ')})`)

  console.log('== what is written down')
  const events = await q(`SELECT action, level, organization_id, row_to_json(e)::text AS row FROM activity_event e WHERE at >= $1 AND action LIKE 'pipeline.%'`, [started])
  const seen = new Set(events.map(e => e.action))
  check(['lead_added', 'lead_changed', 'stage_changed', 'lead_won', 'leads_imported', 'quote_linked', 'quote_changed', 'quote_unlinked'].every(x => seen.has(`pipeline.${x}`)), `each step leaves its event (${[...seen].join()})`)
  check(events.every(e => e.level === 'platform' && !e.organization_id), 'all of them 82Brands\' own, none a host\'s')
  check(!events.some(e => e.row.includes('Quarshie') || e.row.includes(s)), 'with no name, step or note in any')
  check(events.some(e => e.action === 'pipeline.stage_changed' && /"after": ?"approached"/.test(e.row)), 'and the stage it moved to is said')
  const audit = (await q(`SELECT count(*)::int AS n FROM audit_log WHERE created_at >= $1 AND details LIKE $2`, [started, `%${SECRET}%`]))[0].n
  check(audit === 0, `no contact in the audit log (${audit})`)
  if (process.env.SERVER_LOG) check(!readFileSync(process.env.SERVER_LOG, 'utf8').includes(SECRET), 'nor in the server\'s log')
}
catch (err) {
  console.error(err)
  failures.push(`stopped: ${err.message}`)
}
finally {
  await browser?.close().catch(() => {})
  await q(`DELETE FROM pipeline_lead WHERE id = ANY($1) OR name LIKE $2`, [leads, `%${s}`])
  if (codes.length) {
    const ids = (await q(`SELECT id FROM booking WHERE code = ANY($1)`, [codes])).map(x => x.id)
    await q(`DELETE FROM activity_event WHERE booking_id = ANY($1)`, [ids])
    await q(`DELETE FROM booking WHERE id = ANY($1)`, [ids])
  }
  for (const id of accounts) {
    await q(`DELETE FROM setting_change WHERE key = $1`, [`company.prices@${id}`])
    await q(`DELETE FROM rate_card WHERE account_id = $1`, [id])
    await q(`DELETE FROM corporate_account WHERE id = $1`, [id])
  }
  if (ruleBefore) await q(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.pipeline'`, [ruleBefore.value])
  else await q(`DELETE FROM platform_setting WHERE key = 'rules.pipeline'`)
  await q(`DELETE FROM setting_change WHERE key = 'rules.pipeline' AND created_at >= $1`, [started])
  for (const id of users) {
    for (const t of ['member', 'session', 'account']) await q(`DELETE FROM ${t} WHERE user_id = $1`, [id])
    await q(`DELETE FROM "user" WHERE id = $1`, [id]).catch(() => {}) // audit rows may keep a reference
  }
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} pipeline check(s) failed`)
  process.exit(1)
}
console.log('\nAll pipeline checks passed')
