#!/usr/bin/env node
/**
 * From a sent pack to a product tried in person (#1106, D456), against a
 * running server and its database:
 *
 * - who may: signed out 401; a host's admin, 82Brands' own admin and a scout,
 *   none of them a sys-admin, 403 on every route and no page;
 * - a pack is in the queue the moment it is sent, whatever sent it, and packs
 *   sent before this existed too (0156_pack_checks.sql is run on one);
 * - whoever brought the partner can't ring, test or be the tester, in the app
 *   and in the table;
 * - a no in the call or the test goes back to the scout with why, and never
 *   with what we wrote for ourselves; sent again, it starts from the call;
 * - the scout's fee is earned by the call, once;
 * - two people at once: one counts;
 * - a pack that passed is a draft product through the partner's listing: the
 *   pack's own price, not in writing yet, so it can't be published;
 * - the atlas follows; the wait is counted; a business we rang is kept;
 * - no contact or note in a list, an event or the log;
 * - the pages on a phone and a laptop, and the scout's own, with axe.
 *
 * Usage: node scripts/verify-check.mjs http://localhost:3000. SERVER_LOG names
 * the server's log; SHOTS a folder for screenshots. Removes what it made.
 * Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, person, waitFor, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS, SERVER_LOG } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const adminEmail = adminEmails.split(',')[0].trim()
const V = '/api/admin/verify'
const s = randomUUID().slice(0, 6)
const password = `Vr-${s}-Passw0rd!`
const started = new Date()
const today = started.toISOString().slice(0, 10)
const later = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
const users = [], areas = [], products = []
let ip = 0
let browser, boss
const admin = person(H), anon = person(H)
const WHO = `Yaw Mensah ${s}`, PHONE = `+23354${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`
const OURS = `The captain was on his phone ${s}`, TOLD = `The price for children is missing ${s}`
const PLACE = { lat: 6.71, lng: 0.33 }

async function someone(name, slug, role, platformRole = 'user') {
  const email = `verify-${name}-${s}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Verify ${name}`, role: 'user' })
  const u = await one(`UPDATE "user" SET email_verified = true, role = $2 WHERE email = $1 RETURNING id`, [email, platformRole])
  users.push(u.id)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $2, $3, now() FROM organization WHERE slug = $1`, [slug, u.id, role])
  const who = person(H)
  const r = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.140.0.${++ip}`)
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  return { who, id: u.id, email }
}
const events = async (action, id) => q(`SELECT e.actor_user_id AS who, e.facts, e.change, w.reason, w.about FROM activity_event e LEFT JOIN activity_words w ON w.event_id = e.id WHERE e.action = $1 AND e.at >= $2 AND ($3::text IS NULL OR e.subject_id = $3) ORDER BY e.at`, [action, started, id ?? null])
const S = '/api/scout/82brands/prospects'
const PACK = { kind: 'experience', bookingMode: 'on_request', outing: 'water', rates: [{ label: 'The boat', pesewas: 60_000, basis: 'car' }, { label: 'Adult', pesewas: 15_050, basis: 'per_person' }], included: ['Life jackets', 'A guide'], days: [0, 6], places: 12, noticeHours: 24, meeting: { lat: 6.7101, lng: 0.3302 }, meetingNote: 'By the blue gate' }
let north = 0
/** A prospect with a whole pack, sent the way a phone sends it. Its photos are rows alone: sending counts them and opens none */
async function sent(scout, name, over = {}, contact = { contactName: WHO, contactPhone: null }) {
  const id = randomUUID()
  north += 400
  let r = await scout.who('POST', S, { id, name: `${name} ${s}`, category: 'water', lat: PLACE.lat + north / 111_195, lng: PLACE.lng, ...contact })
  if (r.status !== 200) throw new Error(`adding ${name} returned ${r.status} ${r.text}`)
  r = await scout.who('PATCH', `${S}/${id}/pack`, { change: { ...PACK, ...over }, was: { outing: 'water', rates: [], included: [], days: [] } })
  if (r.status !== 200) throw new Error(`filling ${name}'s pack returned ${r.status} ${r.text}`)
  await q(`INSERT INTO field_photo (id, organization_id, prospect_id, kind) SELECT gen_random_uuid(), organization_id, id, k FROM field_prospect, unnest(array['photo', 'photo', 'photo', 'licence', 'insurance']) k WHERE id = $1`, [id])
  r = await scout.who('POST', `${S}/${id}/pack/send`)
  if (r.status !== 200) throw new Error(`sending ${name} returned ${r.status} ${r.text}`)
  return id
}
const round = async prospect => (await one('SELECT id FROM field_verify WHERE prospect_id = $1 ORDER BY sent_at DESC LIMIT 1', [prospect]))?.id
const row = async id => one('SELECT *, test_day::text AS test_day, tested_on::text AS tested_on FROM field_verify WHERE id = $1', [id])
const page = async id => (await admin('GET', `${V}/${id}`)).json
const queue = async () => (await admin('GET', V)).json
const mine = async (scout, id) => (await scout.who('GET', '/api/scout/82brands/home')).json.prospects.find(p => p.id === id)
const YES = { answered: true, points: { rates: true, days: true, agreed: true } }
const ALL = Object.fromEntries(['lifejackets', 'equipment', 'safety', 'papers', 'ontime', 'lasted', 'included', 'price', 'meeting', 'toilet', 'send'].map(k => [k, 'yes']))
const call = (id, body = YES, who = admin) => who('POST', `${V}/${id}/call`, body)

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const adminId = (await one(`SELECT id FROM "user" WHERE email = $1`, [adminEmail])).id
  const host = await someone('host-admin', 'senchi', 'admin')
  const staff = await someone('staff', '82brands', 'admin')
  const ama = await someone('scout-ama', '82brands', 'scout')
  // On the team, a sys-admin, and a scout too: allowed into the page, never for a partner they brought
  const both = await someone('both', '82brands', 'admin,scout', 'sys-admin')
  const area = (await admin('POST', '/api/admin/scouts/areas', { name: `Verify check ${s}`, ...PLACE, radiusMetres: 20_000 })).json.id
  areas.push(area)
  await admin('PUT', `/api/admin/scouts/areas/${area}/scouts`, { scouts: [ama.id, both.id] })

  console.log('== in the queue once it is sent')
  // With where its gate is, and the pin of the place everybody knows, 80 m before it (#1307)
  const gate = { landmark: 'Total station', place: 'after', side: 'left', from: 'Accra', to: 'Ho', landmarkPin: { lat: 6.70938, lng: 0.3302 }, landmarkWithin: 6, within: 5, on: today, spot: null }
  const boat = await sent(ama, 'Verify boat', { gate }, { contactName: WHO, contactPhone: PHONE })
  let id = await round(boat)
  let l = (await queue()).waiting.find(x => x.id === id)
  check(l?.stage === 'call' && l.waiting === 0 && !l.late && l.scout === 'Verify scout-ama' && l.area === `Verify check ${s}`, `a sent pack waits for its call, with whose it is (${l?.stage}, ${l?.waiting} hours)`)
  check((await mine(ama, boat)).check?.stage === 'call', 'and its scout reads that we\'ll ring')
  let p = await page(id)
  check(p.script.find(x => x.key === 'rates').read.includes('Adult: GH₵150.50 a person') && p.script.find(x => x.key === 'days').read.join() === 'Sat, Sun,12 people each time,1 day before' && p.asked.length === 11, `the script reads out the pack, and a boat is asked all eleven lines (${p.asked.length})`)
  const lists = [await admin('GET', V), await admin('GET', `${V}/${id}`), await admin('GET', '/admin/82brands/system/verify'), await admin('GET', `/admin/82brands/system/verify/${id}`)]
  check(lists.every(x => x.status === 200 && x.text.includes(`Verify boat ${s}`) && ![WHO, PHONE].some(w => x.text.includes(w))), `its contact is on no list, page or answer (${lists.map(x => x.status)})`)
  await db.query('BEGIN')
  await q('DELETE FROM field_verify WHERE prospect_id = $1', [boat])
  await q(readFileSync('supabase/migrations/0156_pack_checks.sql', 'utf8').split('--> statement-breakpoint').at(-1))
  const moved = await q('SELECT v.stage, v.sent_at = k.submitted_at AS same, v.scout_id FROM field_verify v JOIN field_pack k ON k.prospect_id = v.prospect_id WHERE v.prospect_id = $1', [boat])
  await db.query('ROLLBACK')
  check(moved.length === 1 && moved[0].stage === 'call' && moved[0].same && moved[0].scout_id === ama.id, `a pack sent before this existed waits from the day it was sent (${JSON.stringify(moved)})`)

  console.log('== who may')
  const routes = [['GET', V], ['GET', `${V}/${id}`], ['POST', `${V}/${id}/call`, YES], ['PUT', `${V}/${id}/test`, { day: today, tester: adminId }], ['POST', `${V}/${id}/test`, { on: today, tester: adminId, answers: ALL }], ['POST', `${V}/${id}/back`, { note: 'x' }], ['POST', `${V}/${id}/product`, { productId: randomUUID() }]]
  for (const [name, who, want] of [['signed out', anon, 401], ['a host\'s admin', host.who, 403], ['82Brands\' admin who isn\'t a sys-admin', staff.who, 403], ['the scout', ama.who, 403]]) {
    const got = []
    for (const [m, path, b] of routes) { const x = await who(m, path, b); got.push(x.status) }
    check(got.every(x => x === want), `${name}: ${want} on all ${routes.length} routes (${[...new Set(got)]})`)
  }
  for (const path of ['/admin/82brands/system/verify', `/admin/82brands/system/verify/${id}`]) {
    const got = [await anon('GET', path), await staff.who('GET', path), await ama.who('GET', path)]
    check(got.every(x => x.status !== 200 && !x.text.includes(`Verify boat ${s}`)), `${path.replace(id, '…')} isn't drawn for them (${got.map(x => x.status)})`)
  }
  check((await row(id)).stage === 'call', 'and nothing they tried moved it')

  console.log('== the call')
  r = await call(id, { answered: false }); check(r.status === 200 && (await row(id)).tries === 1 && (await queue()).waiting.some(x => x.id === id && x.tries === 1), `nobody answered: counted, and it stays (${r.status})`)
  r = await call(id, { answered: true, points: { rates: false, days: true, agreed: true } }); check(r.status === 422 && (await row(id)).stage === 'call', `a no with nothing for the scout → 422 (got ${r.status})`)
  r = await call(id, { answered: true, points: { rates: true, days: true } }); check(r.status === 400, `a point left out → 400 (got ${r.status})`)
  r = await call(id, { answered: true, points: { rates: false, days: true, agreed: true }, note: TOLD })
  let m = await mine(ama, boat)
  check(r.status === 200 && m.check.stage === 'returned' && m.check.why.join() === 'The prices weren\'t right' && m.check.note === TOLD && m.pack.status === 'draft', `a no goes back to the scout with why, and the pack is open again (${m.check.stage}: ${m.check.why})`)
  check((await one('SELECT count(*)::int AS n FROM field_verify WHERE prospect_id = $1 AND fee_earned_at IS NOT NULL', [boat])).n === 0, 'and no fee is earned')
  r = await call(id); check(r.status === 409, `what went back can't pass → 409 (got ${r.status})`)
  r = await ama.who('POST', `${S}/${boat}/pack/send`, { seen: null }); check(r.status === 409 && r.json.data.reason === 'returned' && (await mine(ama, boat)).check.note === TOLD, `the phone sending it again, its answer lost, doesn't bring it back unread → 409 (got ${r.status} ${r.json?.data?.reason})`)
  r = await ama.who('PATCH', `${S}/${boat}/pack`, { change: { rates: [...PACK.rates, { label: 'Child', pesewas: 8000, basis: 'per_person' }] }, was: { rates: PACK.rates } }); check(r.status === 200, `the scout puts it right (${r.status})`)
  r = await ama.who('POST', `${S}/${boat}/pack/send`, { seen: id }); check(r.status === 200, `once she has read why, it goes (${r.status})`)
  const again = await round(boat)
  p = await page(again)
  check(again !== id && p.stage === 'call' && p.past.length === 1 && p.past[0].note === TOLD && p.script.find(x => x.key === 'rates').read.length === 3, 'sent again, it starts from the call, with what went back before')
  id = again
  const twice = await Promise.all([call(id), call(id)])
  check(String(twice.map(x => x.status).sort()) === '200,409' && (await row(id)).stage === 'test' && (await row(id)).called_by === adminId, `two at once: one counts (${twice.map(x => x.status)})`)
  check((await mine(ama, boat)).check.stage === 'test', 'the scout reads that somebody goes to try it')
  const fee = await events('prospect.fee_earned', boat)
  check(fee.length === 1 && fee[0].facts.person === ama.id && !!(await row(id)).fee_earned_at, `the call earns the scout's fee, once (${fee.length})`)

  console.log('== never by whoever brought them')
  const own = await sent(both, 'Verify own')
  let ownId = await round(own)
  r = await call(ownId, YES, both.who); check(r.status === 403 && (await row(ownId)).stage === 'call', `a sys-admin who brought them can't make the call → 403 (got ${r.status})`)
  p = (await both.who('GET', `${V}/${ownId}`)).json
  check(p.mine && !p.team.some(t => t.id === both.id) && p.team.some(t => t.id === adminId), 'the page says so, and they aren\'t in the list of who goes')
  r = await call(ownId); check(r.status === 200, `somebody else does (${r.status})`)
  r = await admin('PUT', `${V}/${ownId}/test`, { day: later(3), tester: both.id }); check(r.status === 422, `nor be booked to test it → 422 (got ${r.status})`)
  r = await admin('POST', `${V}/${ownId}/test`, { on: today, tester: both.id, answers: ALL }); check(r.status === 422 && (await row(ownId)).stage === 'test', `nor be the one who tested it → 422 (got ${r.status})`)
  r = await both.who('POST', `${V}/${ownId}/test`, { on: today, tester: adminId, answers: ALL }); check(r.status === 403, `nor write it down for somebody → 403 (got ${r.status})`)
  for (const col of ['tester_id', 'called_by', 'recorded_by']) {
    const said = await q(`UPDATE field_verify SET ${col} = $2 WHERE id = $1`, [ownId, both.id]).then(() => 'taken', e => e.constraint)
    check(said === 'field_verify_tester_check', `and the table itself refuses it as ${col} (${said})`)
  }
  await q('UPDATE field_prospect SET scout_id = $2 WHERE id = $1', [own, ama.id])
  r = await admin('PUT', `${V}/${ownId}/test`, { day: later(3), tester: both.id }); check(r.status === 422, `handed to another scout, whoever brought them still can't → 422 (got ${r.status})`)
  await q('UPDATE field_prospect SET scout_id = $2 WHERE id = $1', [own, both.id])

  // Two scouts, one experience: hers without a phone, theirs with one; the atlas makes them one by itself (D453)
  const hers = await sent(ama, 'Verify twin'), theirs = randomUUID()
  const at = await one('SELECT name, lat, lng FROM field_prospect WHERE id = $1', [hers])
  await both.who('POST', S, { id: theirs, name: at.name, category: 'water', lat: at.lat, lng: at.lng, contactName: WHO, contactPhone: '0209991234' })
  await both.who('PATCH', `${S}/${theirs}/pack`, { change: PACK, was: { outing: 'water', rates: [], included: [], days: [] } })
  await q(`INSERT INTO field_photo (id, organization_id, prospect_id, kind) SELECT gen_random_uuid(), organization_id, id, k FROM field_prospect, unnest(array['photo', 'photo', 'photo', 'licence', 'insurance']) k WHERE id = $1`, [theirs])
  await both.who('POST', `${S}/${theirs}/pack/send`, { seen: null })
  const herId = await round(hers), theirId = await round(theirs)
  r = await call(herId, YES, both.who); check(r.status === 403, `another scout who found the same one can't check hers → 403 (got ${r.status})`)
  await call(herId); await call(theirId)
  check((await one('SELECT count(*)::int AS n FROM field_verify WHERE prospect_id = ANY($1) AND fee_earned_at IS NOT NULL', [[hers, theirs]])).n === 1 && !!(await row(herId)).fee_earned_at, 'and the partner earns one fee, for whoever\'s pack passed first')

  console.log('== the test')
  r = await admin('PUT', `${V}/${id}/test`, { day: '2020-01-01', tester: staff.id }); check(r.status === 422, `booked in the past → 422 (got ${r.status})`)
  r = await admin('PUT', `${V}/${id}/test`, { day: later(3), tester: ama.id }); check(r.status === 422, `a scout isn't on the team → 422 (got ${r.status})`)
  r = await admin('PUT', `${V}/${id}/test`, { day: later(3), tester: staff.id })
  l = (await queue()).waiting.find(x => x.id === id)
  check(r.status === 200 && l.testDay === later(3) && l.tester === 'Verify staff', `booked, with the day and who goes (${l.testDay}, ${l.tester})`)
  const test = body => admin('POST', `${V}/${id}/test`, { on: today, tester: staff.id, answers: ALL, ...body })
  r = await test({ on: later(1) }); check(r.status === 422, `tried tomorrow → 422 (got ${r.status})`)
  const ten = Object.fromEntries(Object.entries(ALL).filter(([k]) => k !== 'toilet'))
  r = await test({ answers: ten }); check(r.status === 422 && r.json.data.missing.join() === 'toilet', `a line left out → 422, naming it (${r.status})`)
  r = await test({ answers: { ...ALL, lifejackets: 'na' } }); check(r.status === 422, `"doesn't apply" for life jackets on a boat → 422 (got ${r.status})`)
  r = await test({ answers: { ...ALL, lifejackets: 'no' } }); check(r.status === 422 && (await row(id)).stage === 'test', `a must that failed, with nothing for the scout → 422 (got ${r.status})`)
  r = await test({ answers: { ...ALL, lifejackets: 'no', ontime: 'no' }, note: OURS, back: `Two jackets short ${s}` })
  const home = await ama.who('GET', '/api/scout/82brands/home')
  m = home.json.prospects.find(x => x.id === boat)
  check(r.status === 200 && m.check.stage === 'returned' && m.check.why.join() === 'Not everyone had a life jacket on' && m.check.note === `Two jackets short ${s}`, `no life jackets: back to the scout with that, and not the late start (${m.check.why})`)
  check(!home.text.includes(OURS) && !home.text.includes('Verify staff'), 'who tested and what we wrote for ourselves stay with us')
  const atlasOf = async prospect => (await admin('GET', `/api/admin/atlas/${(await one('SELECT id FROM atlas_entry WHERE prospect_id = $1', [prospect])).id}`)).json
  let e = await atlasOf(boat)
  check(e.stage === 'located' && e.facts.triedResult === 'again', `the atlas says try it again (${e.stage}, ${e.facts.triedResult})`)
  r = await ama.who('POST', `${S}/${boat}/pack/send`); check(r.status === 200, `a phone from before this, which says nothing, still sends (${r.status})`)
  id = await round(boat)
  check((await atlasOf(boat)).stage === 'located', 'sent again isn\'t verified yet')
  await call(id)
  check((await atlasOf(boat)).stage === 'verified', 'our call makes it verified')
  check((await events('prospect.fee_earned', boat)).length === 1 && (await one('SELECT count(*)::int AS n FROM field_verify WHERE prospect_id = $1 AND fee_earned_at IS NOT NULL', [boat])).n === 1, 'and a second call that passes earns no second fee')
  // Held by someone else, it waits its turn rather than writing over them
  const other = new pg.Client({ connectionString: url })
  await other.connect()
  await other.query('BEGIN')
  await other.query('SELECT 1 FROM field_prospect WHERE id = $1 FOR UPDATE', [boat])
  let answered = false
  const slow = admin('POST', `${V}/${id}/test`, { on: today, tester: staff.id, answers: { ...ALL, toilet: 'no' }, note: OURS }).then((x) => { answered = true; return x })
  const waited = !!(await waitFor(() => one(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()`), x => x.n > 0, { ceilingMs: 15_000 }))?.n && !answered
  await other.query('COMMIT')
  await other.end()
  r = await slow
  check(waited && r.status === 200 && (await row(id)).stage === 'passed', `no clean toilet is written down and it passes, after waiting for whoever held it (${r.status})`)
  check((await atlasOf(boat)).stage === 'tried', 'tried and good in the atlas')
  r = await ama.who('POST', `${S}/${boat}/pack/take-back`); check(r.status === 409 && r.json.data.reason === 'passed' && (await one('SELECT status FROM field_pack WHERE prospect_id = $1', [boat])).status === 'submitted', `what passed can't be taken back → 409 (got ${r.status})`)
  r = await ama.who('PATCH', `${S}/${boat}/pack`, { change: { places: 9 }, was: { places: 12 } }); check(r.status === 409 && r.json.data.reason === 'passed', `nor changed, and it isn't told to take it back → 409 (got ${r.status} ${r.json?.data?.reason})`)
  check(String((await events('prospect.test_passed', boat)).map(x => [x.facts.person, x.facts.onDate])) === `${staff.id},${today}`, 'the event says who tested and when')

  console.log('== taken back, and a no')
  const back = await sent(ama, 'Verify back')
  const backId = await round(back)
  await ama.who('POST', `${S}/${back}/pack/take-back`)
  r = await call(backId); check(r.status === 409 && r.json.statusMessage.includes('took it back') && !(await queue()).waiting.some(x => x.id === backId), `taken back while it waits, it leaves the queue and can't be passed (${r.status})`)
  await ama.who('POST', `${S}/${back}/pack/send`)
  await ama.who('POST', `${S}/${back}/visits`, { id: randomUUID(), outcome: 'declined' })
  const noId = await round(back)
  r = await call(noId); check(r.status === 409 && (await queue()).waiting.find(x => x.id === noId)?.saidNo, `they told the scout no since: it can't pass, and the queue says so (${r.status})`)
  r = await admin('POST', `${V}/${noId}/back`, { note: ' ' }); check(r.status === 422, `sent back with no word → 422 (got ${r.status})`)
  r = await admin('POST', `${V}/${noId}/back`, { note: 'They changed their mind.' }); check(r.status === 200 && (await mine(ama, back)).check.note === 'They changed their mind.', `sent back (${r.status})`)

  console.log('== how long it waits')
  await q(`UPDATE field_verify SET sent_at = now() - interval '49 hours' WHERE id = $1`, [ownId])
  await q(`UPDATE field_verify SET called_at = now() - interval '14 days' - interval '1 hour' WHERE id = $1`, [ownId])
  const o = await queue()
  l = o.waiting.find(x => x.id === ownId)
  check(l.late && l.waiting === 14 * 24 + 1 && o.waiting.indexOf(l) <= o.waiting.findIndex(x => !x.late), `a test that waited 14 days is late, and first (${l.waiting} hours)`)
  check(o.middle.call != null && o.middle.test != null, `the middle wait for each check (${o.middle.call} and ${o.middle.test} hours)`)
  await q(`INSERT INTO field_verify (organization_id, prospect_id, scout_id, stage, sent_at, failed_at, failed, ended_at) SELECT organization_id, id, scout_id, 'returned', now() - interval '110 hours', 'call', '["rates"]', now() - interval '10 hours' FROM field_prospect, generate_series(1, 60) WHERE id = $1`, [back])
  check((await queue()).middle.call === 100, `a call that sent the pack back counts as well (${(await queue()).middle.call} hours)`)
  await q(`DELETE FROM field_verify WHERE prospect_id = $1 AND sent_at < now() - interval '100 hours'`, [back])
  await withTwoStep(db, adminEmail, async () => {
    const now = (await admin('GET', '/api/admin/rules/pack-checks')).json
    r = await admin('PUT', '/api/admin/rules/pack-checks', { settings: { ...now.settings, testDays: 400 }, reason: 'verify-check', basedOn: now.updatedAt }); check(r.status === 422, `a setting past its bounds → 422 (got ${r.status})`)
    const put = async (settings, reason) => admin('PUT', '/api/admin/rules/pack-checks', { settings: { ...now.settings, ...settings }, reason, basedOn: (await admin('GET', '/api/admin/rules/pack-checks')).json.updatedAt })
    try {
      r = await put({ feeAt: 'test', lateMinutes: 60 }, 'verify-check')
      const slowFee = await sent(ama, 'Verify fee')
      const feeId = await round(slowFee)
      await call(feeId)
      const afterCall = !!(await row(feeId)).fee_earned_at
      await admin('POST', `${V}/${feeId}/test`, { on: today, tester: staff.id, answers: ALL })
      check(r.status === 200 && !afterCall && !!(await row(feeId)).fee_earned_at, `with the fee set to the test, the call earns none and the test does (${r.status})`)
      check((await page(id)).asked.some(i => i.ask.includes('15 minutes')) && (await page(feeId)).asked.some(i => i.ask.includes('60 minutes')), 'a test already written down keeps the lines it was asked, whatever the settings say now')
    }
    finally { check((await put({}, 'verify-check, put back')).status === 200, 'put back') }
  })
  boss = new PgBoss({ connectionString: url, schedule: false, supervise: false })
  boss.on('error', () => {})
  await boss.start()
  const clearOut = async () => { const job = await boss.send('field.retention', {}); return (await waitFor(() => boss.getJobById('field.retention', job), j => ['completed', 'failed'].includes(j?.state), { ceilingMs: 60_000 }))?.state }
  const old = `now() - interval '30 months'`
  const age = async (prospect, rung) => {
    await q(`UPDATE field_prospect SET created_at = ${old}, updated_at = ${old} WHERE id = $1`, [prospect])
    await q(`UPDATE field_pack SET updated_at = ${old} WHERE prospect_id = $1`, [prospect])
    await q(`UPDATE field_photo SET created_at = ${old} WHERE prospect_id = $1`, [prospect])
    await q(`UPDATE field_visit SET created_at = ${old} WHERE prospect_id = $1`, [prospect])
    if (!rung) await q(`UPDATE field_verify SET updated_at = ${old} WHERE prospect_id = $1`, [prospect])
  }
  const rung = await sent(ama, 'Verify rung'), quiet = await sent(ama, 'Verify quiet')
  await age(rung, true); await age(quiet, false)
  const job = await clearOut()
  check(job === 'completed' && !!(await one('SELECT 1 FROM field_prospect WHERE id = $1', [rung])) && !(await one('SELECT 1 FROM field_prospect WHERE id = $1', [quiet])) && !(await one('SELECT 1 FROM field_verify WHERE prospect_id = $1', [quiet])), `a business we rang lately is kept by the nightly clear-out; one nobody touched goes with its checks (${job})`)

  console.log('== the draft product')
  p = await page(id)
  const deal = await one(`SELECT ps.id, h.slug AS host, p.name FROM partnership ps JOIN organization h ON h.id = ps.host_organization_id JOIN organization p ON p.id = ps.partner_organization_id WHERE ps.status = 'active' AND h.is_host AND ps.rate_basis = 'net_rate' ORDER BY p.name LIMIT 1`)
  check(p.stage === 'passed' && p.listing.agreements.some(a => a.id === deal.id) && p.listing.no === null, 'passed, it can go under an agreement in force')
  const give = { partnershipId: deal.id, name: `Verify sunset boat ${s}`, description: 'An hour on the water as the sun goes down, with a guide who knows the birds.', rate: 1, groups: 1, excluded: ['Drinks'], alsoIncluded: [], bring: [], meetingPoint: 'By the blue gate', durationMinutes: 60, minGuests: 1, maxGuests: 12, times: ['16:30'], outdoors: true }
  const make = body => admin('POST', `${V}/${id}/product`, body)
  r = await make({ ...give, pricePesewas: 100 }); check(r.status === 400, `a price that is sent → 400 (got ${r.status})`)
  r = await make({ ...give, rate: 0 }); check(r.status === 422, `the price for the whole boat trip by car can't be a listing's → 422 (got ${r.status})`)
  r = await make({ ...give, description: 'Too short' }); check(r.status === 422 && /at least 40/.test(r.json.statusMessage), `what is missing is said in words (${r.json?.statusMessage})`)
  r = await make({ ...give, partnershipId: randomUUID() }); check(r.status === 409, `an agreement there isn't → 409 (got ${r.status})`)
  const both2 = await Promise.all([make(give), make(give)])
  const made = both2.find(x => x.status === 200)?.json.productId
  if (made) products.push(made)
  check(String(both2.map(x => x.status).sort()) === '200,409' && (await one('SELECT count(*)::int AS n FROM product WHERE name = $1', [give.name])).n === 1, `made twice at once, there is one (${both2.map(x => x.status)})`)
  const g = await one(`SELECT p.*, p.tested_on::text AS tested, o.slug AS host, l.status AS listing, l.details->>'pricePesewas' AS said, (SELECT days_of_week FROM schedule_rule r WHERE r.product_id = p.id) AS days FROM product p JOIN organization o ON o.id = p.organization_id JOIN partner_listing l ON l.product_id = p.id WHERE p.id = $1`, [made])
  check(g.status === 'draft' && g.net_rate_pesewas === 15_050 && g.said === '15050' && g.listing === 'accepted' && g.host === deal.host && g.tested === today && String(g.days) === '0,6' && String(g.included) === 'Life jackets,A guide' && g.needs_licence, `a draft of the host's, by a partner's listing, at the pack's own GH₵150.50, with its days and what is included (${g.status}, ${g.net_rate_pesewas})`)
  check(g.rate_in_writing === false && g.rate_is_estimate === true && g.lat === 6.7101, 'its rate was said, not written, so it is still an estimate')
  const pinned = await one(`SELECT * FROM gate WHERE product_id = $1 OR (kind = 'business' AND organization_id = $2)`, [made, g.supplier_organization_id])
  check(pinned?.product_id === made && pinned.landmark === 'Total station' && pinned.place === 'after' && pinned.look === 'By the blue gate' && pinned.landmark_lat === 6.70938 && pinned.checked_by === 'scout' && g.meeting_point.includes('80 m after the Total station'), `the gate the scout pinned is its own, for a partner who sells other things too (${pinned?.kind}, ${pinned?.checked_by}, ${g.meeting_point})`)
  const publish = await q(`UPDATE product SET status = 'published', terms_on_file = true, licence_on_file = true WHERE id = $1`, [made]).then(() => 'taken', x => x.constraint)
  check(publish === 'product_publish_check', `so it can't be published until it is in writing (${publish})`)
  check((await anon('GET', `/experiences/${g.slug}`)).status === 404, 'and no guest can open it')
  check(g.tested_by === staff.id, 'with who tried it')
  const told = [...await events('listing.host_told'), ...await events('listing.partner_told')]
  check(!told.length && (await events('listing.accepted', made)).length === 1, `the listing is on record, and nobody was emailed about it (${told.length})`)
  p = await page(id)
  check(p.listed && p.product.id === made && p.product.host === deal.host && !(await queue()).waiting.some(x => x.id === id) && (await queue()).done.some(x => x.id === id && x.listed), 'it is done, and out of the queue')
  check((await one('SELECT product_id FROM atlas_entry WHERE prospect_id = $1', [boat])).product_id === made && (await atlasOf(boat)).stage === 'tried', 'its atlas entry is that product, not bookable yet')
  r = await admin('POST', `${V}/${id}/back`, { note: 'Too late' }); check(r.status === 409, `it can't go back to the scout any more → 409 (got ${r.status})`)
  const ride = await sent(ama, 'Verify ride', { kind: 'transfer', outing: 'neither' })
  const rideId = await round(ride)
  await call(rideId)
  r = await admin('POST', `${V}/${rideId}/test`, { on: today, tester: staff.id, answers: Object.fromEntries((await page(rideId)).asked.map(i => [i.key, i.na ? 'na' : 'yes'])) })
  p = await page(rideId)
  check(r.status === 200 && p.listing.no?.includes('Add it in Catalogue'), `a ride passes, and is added in Catalogue by hand (${p.listing?.no})`)
  r = await admin('POST', `${V}/${rideId}/product`, give); check(r.status === 422, `never through a listing → 422 (got ${r.status})`)
  await q('UPDATE product SET tested_on = NULL, tested_by = NULL WHERE id = $1', [made])
  r = await admin('POST', `${V}/${rideId}/product`, { productId: made })
  check(r.status === 200 && r.json.tied === false && (await row(rideId)).product_id === made, `then it is that product, and the page is told the atlas has it elsewhere (${r.status}, ${r.json?.tied})`)
  check(String(Object.values(await one('SELECT tested_on::text, tested_by FROM product WHERE id = $1', [made]))) === `${today},${staff.id}`, 'which gets the day it was tried, and by whom')
  check((await one('SELECT product_id FROM atlas_entry WHERE prospect_id = $1', [ride])).product_id === null, 'which stays one atlas entry\'s alone')

  /** One that passed, ready for its product */
  const passed = async (name, over = {}) => { const p1 = await sent(ama, name, over); const r1 = await round(p1); await call(r1); await admin('POST', `${V}/${r1}/test`, { on: today, tester: staff.id, answers: ALL }); return [p1, r1] }
  const [never, neverId] = await passed('Verify shrine')
  const neverEntry = (await one('SELECT id FROM atlas_entry WHERE prospect_id = $1', [never])).id
  await admin('PATCH', `/api/admin/atlas/${neverEntry}`, { notForSale: true })
  r = await admin('POST', `${V}/${neverId}/product`, { ...give, name: `Verify shrine ${s}` })
  check(r.status === 422 && /for sale/.test(r.json.statusMessage) && !(await one('SELECT 1 FROM product WHERE name = $1', [`Verify shrine ${s}`])) && !(await row(neverId)).listed_at, `what the atlas says isn't for sale makes no product → 422 (got ${r.status})`)
  r = await admin('POST', `${V}/${neverId}/product`, { productId: made }); check(r.status === 422, `nor is it tied to one → 422 (got ${r.status})`)
  const [, whole] = await passed('Verify whole boat', { rates: [{ label: 'The boat', pesewas: 60_000, basis: 'group' }] })
  const was = await one('SELECT rate_basis, commission_percent FROM partnership WHERE id = $1', [deal.id])
  let sold
  try {
    await q(`UPDATE partnership SET rate_basis = 'commission', commission_percent = 15 WHERE id = $1`, [deal.id])
    r = await admin('POST', `${V}/${whole}/product`, { ...give, name: `Verify whole boat ${s}`, rate: 0, groups: 2 })
    if (r.json?.productId) products.push(r.json.productId)
    sold = await one('SELECT p.public_price_pesewas AS public, p.net_rate_pesewas AS net, p.price_basis AS basis, (SELECT capacity_per_slot FROM schedule_rule x WHERE x.product_id = p.id) AS each FROM product p WHERE p.id = $1', [r.json?.productId])
  }
  finally { await q('UPDATE partnership SET rate_basis = $2, commission_percent = $3 WHERE id = $1', [deal.id, was.rate_basis, was.commission_percent]) }
  check(sold?.public === 60_000 && sold.net === null && sold.basis === 'group' && sold.each === 2, `the whole boat, on commission: what a guest pays them is the public price, and two boats go each time, not twelve (${JSON.stringify(sold)})`)

  console.log('== what is written down')
  const log = await q(`SELECT e.action, e.facts::text || coalesce(e.change::text, '') || coalesce(w.reason, '') || coalesce(w.about, '') AS said FROM activity_event e LEFT JOIN activity_words w ON w.event_id = e.id WHERE e.at >= $1 AND e.action LIKE 'prospect.%'`, [started])
  const actions = new Set(log.map(x => x.action))
  check(['call_tried', 'call_passed', 'test_booked', 'test_passed', 'sent_back', 'fee_earned', 'listed'].every(a => actions.has(`prospect.${a}`)) && !log.some(x => [WHO, PHONE, OURS, TOLD].some(w => x.said?.includes(w))), `every step is an event, and none holds a contact or a note (${log.length})`)
  await withTwoStep(db, adminEmail, async () => {
    const held = await admin('POST', '/api/admin/guests/export', { q: PHONE })
    check(held.status === 200 && [OURS, TOLD, WHO].every(w => held.text.includes(w)) && !held.text.includes('Verify staff') && !held.text.includes('Verify scout-ama'), `the person's own copy has what we wrote about them, never who wrote it (${held.status})`)
  })
  if (SERVER_LOG) check(![WHO, PHONE, OURS, TOLD].some(w => readFileSync(SERVER_LOG, 'utf8').includes(w)), 'nor does the server\'s log')

  console.log('== on the screen')
  const callMe = await sent(ama, 'Verify canoe'), testMe = await sent(ama, 'Verify paddle'), listMe = await sent(ama, 'Verify sail')
  await call(await round(testMe))
  await call(await round(listMe))
  await admin('POST', `${V}/${await round(listMe)}/test`, { on: today, tester: staff.id, answers: ALL })
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  const errors = []
  for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1366, height: 768 }]]) {
    const ctx = await browser.newContext({ viewport, hasTouch: size === 'phone', isMobile: size === 'phone', serviceWorkers: 'block' })
    const pg1 = await ctx.newPage()
    pg1.on('pageerror', x => errors.push(`${size}: ${x.message}`))
    await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { origin: H, 'x-forwarded-for': `10.142.0.${++ip}` } })
    const looksFine = async (what, on = pg1) => {
      await on.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running'))
      const { violations } = await new AxeBuilder({ page: on }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      const wide = await on.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      check(!violations.length && wide <= 0, `${size}, ${what}: no axe problems, nothing wider than the screen${violations.map(v => ` (${v.id}: ${v.nodes[0]?.target?.join(' ')})`).join('')}${wide > 0 ? ` (${wide}px)` : ''}`)
      if (SHOTS) await on.screenshot({ path: `${SHOTS}/${size}-${what.replace(/\W+/g, '-')}.png` })
    }
    const open = async (prospect) => { await pg1.goto(`${H}/admin/82brands/system/verify/${await round(prospect)}`, { waitUntil: 'networkidle' }) }
    await pg1.goto(`${H}/admin/82brands/system/verify`, { waitUntil: 'networkidle' })
    await pg1.getByRole('link', { name: new RegExp(`Verify canoe ${s}`) }).waitFor()
    await looksFine('the queue')
    await open(callMe)
    await looksFine('the call')
    const point = name => pg1.getByRole('group', { name })
    await point(/prices are right/).getByRole('button', { name: 'No', exact: true }).click()
    await point(/days, places and notice/).getByRole('button', { name: 'Yes', exact: true }).click()
    await point(/agreed to work/).getByRole('button', { name: 'Yes', exact: true }).click()
    const sendBackButton = pg1.getByRole('button', { name: 'Send it back', exact: true })
    check(await sendBackButton.isDisabled(), `${size}: a no can't be sent without a word for the scout`)
    await pg1.getByLabel('What the scout should put right').fill('Ask again about children.')
    await looksFine('a no in the call')
    if (size === 'laptop') { await sendBackButton.click(); await pg1.getByText('Sent back to the scout').first().waitFor(); check((await mine(ama, callMe)).check.note === 'Ask again about children.', 'laptop: sent back from the page, the scout has the note') }
    await open(testMe)
    await looksFine('the test')
    for (const i of (await page(await round(testMe))).asked) await pg1.getByRole('group', { name: i.ask }).getByRole('button', { name: 'Yes', exact: true }).click()
    await pg1.getByRole('combobox', { name: 'Who tried it' }).click()
    await pg1.getByRole('option', { name: 'Verify staff' }).click()
    await pg1.getByRole('button', { name: 'It passed', exact: true }).scrollIntoViewIfNeeded()
    await looksFine('the checklist answered')
    if (size === 'laptop') { await pg1.getByRole('button', { name: 'It passed', exact: true }).click(); await pg1.getByRole('heading', { name: 'Make the draft product' }).waitFor(); check((await row(await round(testMe))).stage === 'passed', 'laptop: passed from the page, and it goes on to the product') }
    await open(listMe)
    await pg1.getByRole('heading', { name: 'Make the draft product' }).waitFor()
    await looksFine('the draft product')
    if (size === 'laptop') {
      await pg1.getByLabel('The partner\'s agreement').click()
      await pg1.getByRole('option', { name: new RegExp(`^${deal.name}, for`) }).first().click()
      await pg1.getByLabel('What guests do').fill('An hour under sail with the crew, along the shore and back before dark.')
      await pg1.getByLabel('How many hours it takes').fill('1')
      await pg1.getByLabel('Start times').fill('9:00, 14:30')
      await pg1.getByRole('button', { name: 'Make the draft', exact: true }).click()
      await pg1.getByRole('heading', { name: 'In Catalogue' }).waitFor()
      const x = await one('SELECT v.product_id AS id, p.duration_minutes AS minutes, (SELECT start_times FROM schedule_rule r WHERE r.product_id = p.id) AS times FROM field_verify v JOIN product p ON p.id = v.product_id WHERE v.id = $1', [await round(listMe)])
      products.push(x.id)
      check(x.minutes === 60 && String(x.times) === '09:00,14:30', `laptop: the draft is made from the page (${x.minutes} minutes, ${x.times})`)
      await looksFine('in Catalogue')
    }
    await ctx.close()
  }
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
  await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: ama.email, password }, headers: { origin: H, 'x-forwarded-for': `10.142.0.${++ip}` } })
  const phone = await ctx.newPage()
  phone.on('pageerror', x => errors.push(`scout: ${x.message}`))
  await phone.goto(`${H}/scout/82brands`, { waitUntil: 'networkidle' })
  await phone.getByRole('button', { name: new RegExp(`Verify canoe ${s}`) }).click()
  await phone.getByText('We sent it back').waitFor()
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/scout-sent-back.png` })
  await phone.getByRole('button', { name: /We sent it back/ }).click()
  check(await phone.getByText('The prices weren\'t right').isVisible() && await phone.getByText('Ask again about children.').isVisible() && await phone.getByRole('button', { name: 'Send the pack' }).isVisible(), 'the scout reads why on the phone, and can send it again')
  const { violations } = await new AxeBuilder({ page: phone }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  check(!violations.length, `the scout's pack: no axe problems${violations.map(v => ` (${v.id})`)}`)
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/scout-pack-sent-back.png` })
  await phone.goto(`${H}/scout/82brands`, { waitUntil: 'networkidle' })
  await phone.getByRole('button', { name: new RegExp(`Verify boat ${s}`) }).click()
  await phone.getByText('It passed. Well done.').waitFor()
  await phone.getByRole('button', { name: /Passed/ }).click()
  check(await phone.getByRole('button', { name: 'Take it back' }).count() === 0, 'one that passed has no Take it back')
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/scout-passed.png` })
  await ctx.close()
  check(!errors.length, `no errors on any page (${errors.join('; ') || 'none'})`)
}
catch (e) {
  failures.push(String(e))
  console.error(e)
}
finally {
  await browser?.close().catch(() => {})
  await boss?.stop({ graceful: false }).catch(() => {})
  // An entry that was tried stays when its business goes, so it is taken away by name: left there, it fills the next run's "might be the same"
  for (const a of areas) await q('DELETE FROM field_prospect WHERE area_id = $1', [a]).catch(() => {})
  await q('DELETE FROM atlas_entry WHERE name LIKE $1', [`Verify %${s}`]).catch(e => console.error(`left atlas entries: ${e.message}`))
  for (const g of products) await q('DELETE FROM product WHERE id = $1', [g]).catch(e => console.error(`left product ${g}: ${e.message}`))
  await q('DELETE FROM partner_listing WHERE details->>\'name\' LIKE $1', [`%${s}`]).catch(() => {})
  for (const a of areas) await q('DELETE FROM field_area WHERE id = $1', [a]).catch(() => {})
  for (const u of users) await q('DELETE FROM "user" WHERE id = $1', [u]).catch(() => {})
  await db.end()
}
console.log(failures.length ? `\n${failures.length} FAILED:\n- ${failures.join('\n- ')}` : '\nAll pack checks passed')
process.exit(failures.length ? 1 : 0)
