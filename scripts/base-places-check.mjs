#!/usr/bin/env node
/**
 * Starter places (#1306, D482, D483), against a running server and a stand-in
 * PlacesGH on localhost (the server is started with NUXT_BASE_PLACES_TEST_BASE):
 *
 * - who may: a sys-admin reads the list and sees how many; taking it all out
 *   needs two-step sign-in and the words typed;
 * - every page is read, each row keeps its source and licence, and no phone,
 *   email or photo of theirs is kept anywhere;
 * - the same list again changes nothing; one that breaks off, or comes back
 *   half as long, changes nothing and says why; a changed one is followed,
 *   and what is gone is marked;
 * - a scout sees those in their own open areas, once each, of the kinds the
 *   setting shows, and none that somebody found already; a hospital never;
 * - a prospect started from one points at it and holds only what the scout
 *   typed; the row is offered to nobody after; a second one, or one from a row
 *   that isn't there, is still added; none of this makes an atlas entry of a
 *   row, moves R23's grid, or shows on a guest's search;
 * - a business cleared because it asked isn't offered to the next scout;
 * - taken out, scouts' work stays, the month's job doesn't bring it back, and
 *   read again by hand nothing already found is offered.
 *
 * Usage: node scripts/base-places-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS,
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD and NUXT_BASE_PLACES_TEST_BASE.
 * SERVER_LOG: the server's log to look through. Removes what it made. Refuses
 * NODE_ENV=production, and a database that holds a real copy of the list.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, person as jar, runJob, sleep, waitFor, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_BASE_PLACES_TEST_BASE: theirs } = process.env
if (!url || !adminEmails || !adminPassword || !/^http:\/\/localhost:\d+$/.test(theirs ?? '')) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD and NUXT_BASE_PLACES_TEST_BASE (localhost) must be set')
  process.exit(2)
}
const adminEmail = adminEmails.split(',')[0].trim()
const db = new pg.Client({ connectionString: url })
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const { check, failures } = checker()

const s = randomUUID().slice(0, 8)
const password = `Bp-${s}-Passw0rd!`
const people = { ama: `base-a-${s}@example.com`, kojo: `base-b-${s}@example.com` }
const users = {}
const areas = []
const HERE = { lat: 6.2036, lng: 0.0893 }
const north = metres => ({ lat: HERE.lat + metres / 111_195, lng: HERE.lng })
const API = '/api/admin/base-places'
const RULES = '/api/admin/rules/starter-places'

/* ---- the stand-in: their two lists, in the shape of their published schema (apps/api/src/modules/{places,areas}/schemas.ts) */
const id = (kind, n) => `gh_${kind}_ck${String(n).padStart(10, '0')}`
const PHONE = '+233 24 777 0101'
const place = (n, name, category, at, more = {}) => ({
  id: id('pl', n), name, display_name: name, alt_names: [], category, location: at,
  area: { region: { id: 'GH-EP', name: 'Eastern' }, district: { id: 'gh_ds_x', name: 'Asuogyaman District', type: 'district' }, locality: { id: id('lc', 1), name: `Atimpoku ${s}`, type: 'town' }, neighbourhood: null },
  address: null, digital_address: null, digital_address_center: null, bounds: null, postcode: null, plus_code: '6CQXGQWM+JR', directions_url: 'https://www.google.com/maps/',
  attributes: { phone: PHONE, email: ['owner@places.test'] }, image: { url: 'https://photos.test/x.jpg', source: 'osm', license: null, attribution: null },
  status: 'active', verification: 'unverified', confidence: 0.55, last_verified_at: null, updated_at: '2026-12-21T14:23:12.094Z', distance_m: null, ...more
})
const LODGE = `Mavline Lodge ${s}`
const FALLS = `Asenema Falls ${s}`
const first = () => [
  place(1, LODGE, 'tourism.hotel', north(500)),
  // The same waterfall twice, 30 metres apart, as theirs has one today
  place(2, FALLS, 'tourism.attraction', north(1000)), place(3, FALLS, 'tourism.attraction', north(1030)),
  place(4, `Bead Market ${s}`, 'shopping.market', north(1500)),
  place(5, `Volta Clinic ${s}`, 'health.hospital', north(600)),
  place(6, `Faraway Inn ${s}`, 'tourism.guest_house', north(60_000)),
  // One nobody can read: no point
  { ...place(7, `Nowhere ${s}`, 'tourism.hotel', null) },
  // Enough round the other area to be too many for a phone
  ...Array.from({ length: 12 }, (_, i) => place(20 + i, `Hall ${i} ${s}`, 'business.event_space', north(60_300 + i * 200))),
  ...Array.from({ length: 220 }, (_, i) => place(100 + i, `Fuel ${i} ${s}`, 'transport.fuel_station', north(70_000 + i * 50)))
]
const town = (n, name) => ({ id: id('lc', n), name, type: 'town', location: north(n * 100), population: 1200, region: { id: 'GH-EP', name: 'Eastern' }, district: null, parent: null })
const lists = { places: first(), towns: Array.from({ length: 130 }, (_, i) => town(i + 1, `Town ${i} ${s}`)) }
let broken = false
const asked = []
const standIn = createServer((req, res) => {
  const u = new URL(req.url, theirs)
  asked.push(req.url)
  const list = { '/v1/places': lists.places, '/v1/localities': lists.towns }[u.pathname]
  const from = Number(u.searchParams.get('cursor') ?? 0)
  const most = Number(u.searchParams.get('limit') ?? 20)
  if (!list || (broken && from > 0)) return void res.writeHead(404).end('{}')
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: list.slice(from, from + most), next_cursor: from + most < list.length ? String(from + most) : null }))
})

async function signIn(who, email, pass) {
  for (let i = 0; i < 4; i++) {
    const r = await who('POST', '/api/auth/sign-in/email', { email, password: pass })
    if (r.status === 200) return
    if (r.status !== 429) throw new Error(`sign-in for ${email} returned ${r.status}`)
    // The sign-in limit's window (#126): nothing to see until it is over
    await sleep(11_000)
  }
  throw new Error(`sign-in for ${email} kept returning 429`)
}
const rowsNow = async () => JSON.stringify([await q('SELECT * FROM base_place ORDER BY id'), await q('SELECT * FROM base_town ORDER BY id')])

await db.connect()
if ((await one(`SELECT count(*)::int AS n FROM base_place WHERE id NOT LIKE 'gh\\_pl\\_ck%'`)).n) {
  console.error('This database holds a real copy of the list, which this check would take out. Use another.')
  await db.end()
  process.exit(2)
}
await new Promise(r => standIn.listen(Number(new URL(theirs).port), r))
const boss = new PgBoss({ connectionString: url })
boss.on('error', () => {})
const began = new Date()
try {
  await boss.start()
  const org = (await one(`SELECT id FROM organization WHERE slug = '82brands'`)).id
  const admin = jar(H)
  await signIn(admin, adminEmail, adminPassword)
  for (const [who, email] of Object.entries(people)) {
    const r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Base ${who}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    users[who] = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).id
    await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'scout', now())`, [randomUUID(), org, users[who]])
  }
  for (const [name, at, who] of [[`Here ${s}`, HERE, ['ama', 'kojo']], [`There ${s}`, north(60_000), ['kojo']]]) {
    const area = randomUUID()
    areas.push(area)
    await q(`INSERT INTO field_area (id, organization_id, name, lat, lng, radius_metres) VALUES ($1, $2, $3, $4, $5, 5000)`, [area, org, name, at.lat, at.lng])
    for (const w of who) await q(`INSERT INTO field_area_scout (area_id, organization_id, user_id) VALUES ($1, $2, $3)`, [area, org, users[w]])
  }
  const [ama, kojo, nobody] = [jar(H), jar(H), jar(H)]
  await signIn(ama, people.ama, password)
  await signIn(kojo, people.kojo, password)
  const office = async () => (await admin('GET', API)).json
  const starters = async who => (await who('GET', '/api/scout/82brands/home')).json?.starters
  const names = async who => (await starters(who))?.list.map(x => x.name)
  /** Reads the list as the button does, and waits for the job to end */
  const read = async () => {
    const r = await admin('POST', `${API}/read`)
    if (r.status !== 200) return r
    return (await waitFor(office, o => !o.reading, { ceilingMs: 60_000 })).last
  }

  console.log('== who may')
  for (const [m, path, body] of [['GET', API], ['POST', `${API}/read`], ['POST', `${API}/remove`, { confirm: 'TAKE OUT' }]]) {
    const [a, b] = [await nobody(m, path, body), await ama(m, path, body)]
    check(a.status === 401 && b.status === 403, `${m} ${path}: signed out 401, a scout 403 (got ${a.status}, ${b.status})`)
  }
  let r = await admin('POST', `${API}/remove`, { confirm: 'TAKE OUT' }); check(r.status === 403 && /two-step/i.test(r.text), `taking it out without two-step sign-in → 403 (got ${r.status})`)
  let o = await office(); check(o.last?.status !== 'done' && o.held.all === 0, 'nothing is held before it is read')
  check(await runJob(db, boss, 'field.base-places') === 'completed' && (await office()).held.all === 0 && !asked.length, 'the month\'s job reads nothing until somebody has')

  console.log('== read once')
  const grid = async () => JSON.stringify((await admin('GET', '/api/admin/atlas')).json.coverage)
  const entries = async () => (await one('SELECT count(*)::int AS n FROM atlas_entry')).n
  const before = [await grid(), await entries()]
  const last = await read()
  o = await office()
  check(last.status === 'done' && last.places === 238 && last.towns === 130 && last.added === 368 && last.skipped === 1 && last.by, `every page is read: 238 places and 130 towns, one row left out (${JSON.stringify(last)})`)
  check(JSON.stringify([o.held.sights, o.held.stays, o.held.markets, o.held.other, o.held.towns]) === '[2,2,13,221,130]', `and counted by what they are for (${JSON.stringify(o.held)})`)
  check(asked.length === 5 && new Set(asked).size === 5 && asked[0].includes('include_unverified=true'), `five pages, none asked for twice (${asked.length})`)
  const odd = await one(`SELECT count(*)::int AS n FROM (SELECT source, licence, read_at FROM base_place UNION ALL SELECT source, licence, read_at FROM base_town) x WHERE source <> 'placesgh' OR licence <> 'ODbL-1.0' OR read_at < $1`, [began])
  check(odd.n === 0, 'each row keeps its source, its licence and when it was read')
  const kept = await rowsNow()
  check(kept.includes(LODGE) && !/24 777|places\.test|photos\.test/.test(kept), 'and no phone, email or photo of theirs')
  check(JSON.stringify([await grid(), await entries()]) === JSON.stringify(before), 'no atlas entry is made, and R23\'s grid is as it was')

  console.log('== read again')
  let l = await read(); check(l.status === 'done' && l.added + l.changed + l.gone === 0 && await rowsNow() === kept, `the same list again changes nothing (${JSON.stringify(l)})`)
  broken = true
  l = await read(); check(l.status === 'failed' && l.reason === 'odd_answer' && await rowsNow() === kept, `one that breaks off after a page changes nothing, and says so (${l.reason})`)
  broken = false
  lists.places = first().slice(0, 60)
  l = await read(); check(l.status === 'failed' && l.reason === 'too_few' && await rowsNow() === kept, `a list less than half as long changes nothing (${l.reason})`)
  lists.places = first()
  await q(`INSERT INTO base_read (id, started_at) VALUES ($1, now())`, [randomUUID()])
  r = await admin('POST', `${API}/read`); check(r.status === 409, `while one is going on, another → 409 (got ${r.status})`)
  // As it is half an hour on: this one broke off, and the others are older still
  await q(`UPDATE base_read SET started_at = started_at - CASE WHEN status = 'running' THEN interval '31 minutes' ELSE interval '1 hour' END`)
  check((await office()).last?.status === 'stopped', 'one that broke off half an hour ago is said to have stopped')
  l = await read(); check(l.status === 'done', 'and doesn\'t hold up the next')

  console.log('== what a scout sees')
  check(JSON.stringify(await names(ama)) === JSON.stringify([LODGE, FALLS, `Bead Market ${s}`]), `those in their own areas, nearest the middle first, the waterfall once, never the hospital (${JSON.stringify(await names(ama))})`)
  check((await names(kojo)).includes(`Faraway Inn ${s}`), 'another scout\'s other area is theirs alone')
  check(!/24 777|confidence|licence|gone/.test(JSON.stringify(await starters(ama))), 'a name, what it is, the town and the pin, and nothing else')
  await withTwoStep(db, adminEmail, async () => {
    const rules = (await admin('GET', RULES)).json
    const put = (settings, basedOn) => admin('PUT', RULES, { settings: { ...rules.settings, ...settings }, basedOn, reason: 'base-places-check' })
    const saved = await put({ stays: 'no', mostOnPhone: 10 }, rules.updatedAt)
    const off = await waitFor(() => names(ama), n => !n.includes(LODGE))
    check(saved.status === 200 && JSON.stringify(off) === JSON.stringify([FALLS, `Bead Market ${s}`]), `with places to stay off, the lodge isn't there (${JSON.stringify(off)})`)
    const many = await waitFor(() => starters(kojo), x => x.list.length === 10)
    check(many.list.length === 10 && many.more, `no more than the setting on one phone, and it says there are others (${many.list.length}, ${many.more})`)
    await put({}, (await admin('GET', RULES)).json.updatedAt)
    await waitFor(() => names(ama), n => n.includes(LODGE))
  })

  const { tag } = await starters(ama)
  const same = (await (await fetch(`${H}/api/scout/82brands/home`, { headers: { cookie: ama.cookies(), 'x-starters': tag } })).json()).starters
  check(same.tag === tag && !same.list, 'a phone that has the list already isn\'t sent it again')

  console.log('== a prospect started from one')
  const add = (who, body) => who('POST', '/api/scout/82brands/prospects', { id: randomUUID(), category: 'stay', ...north(505), ...body })
  const MINE = `Mavis's Place ${s}`
  r = await add(ama, { name: MINE, basePlace: id('pl', 1) }); const mine = r.json?.id
  let row = await one('SELECT * FROM field_prospect WHERE id = $1', [mine])
  check(r.status === 200 && row.base_place_id === id('pl', 1) && row.name === MINE && row.contact_phone === null && row.category === 'stay', `is added as the scout typed it, and points at the row (${r.status})`)
  check(!(await names(ama)).includes(LODGE) && !(await names(kojo)).includes(LODGE), 'the row is offered to nobody after that')
  const entry = await one('SELECT name, lat, about, source FROM atlas_entry WHERE prospect_id = $1', [mine])
  check(entry.name === null && entry.lat === null && entry.about === null && entry.source === 'scout', 'its atlas entry has nothing of the row')
  const cell = JSON.parse(await grid()).rows.find(x => x.area === `Here ${s}`)?.cells.find(c => c.category === 'stay')
  check(cell?.heard === 1 && cell.located === 0, `with nobody to ask for yet it is heard of, not located, among places to stay (${JSON.stringify(cell)})`)
  r = await add(kojo, { name: `Another ${s}`, ...north(900), basePlace: id('pl', 1) }); row = await one('SELECT base_place_id FROM field_prospect WHERE id = $1', [r.json?.id])
  check(r.status === 200 && row.base_place_id === null, `another scout who had it on their phone still adds theirs, without the pointer (${r.status})`)
  r = await add(kojo, { name: `Ghost ${s}`, ...north(1900), basePlace: 'gh_pl_nothere00000' }); row = await one('SELECT base_place_id FROM field_prospect WHERE id = $1', [r.json?.id])
  check(r.status === 200 && row.base_place_id === null, `so is one from a row that isn't there (${r.status})`)
  r = await add(kojo, { name: `Weaver ${s}`, ...north(1950), basePlace: id('pl', 6) }); row = await one('SELECT base_place_id FROM field_prospect WHERE id = $1', [r.json?.id])
  check(r.status === 200 && row.base_place_id === null && (await names(kojo)).includes(`Faraway Inn ${s}`), 'and one 58 km from the place it was started from, which stays on the list')
  r = await add(ama, { name: `Nana's Rocks ${s}`, category: 'nature', ...north(1010), basePlace: id('pl', 2) })
  check(r.status === 200 && !(await names(ama)).includes(FALLS), 'started under the sign\'s own name, the waterfall\'s twin on the list goes with it')
  r = await add(kojo, { name: `Bead Market ${s}`, category: 'craft', ...north(1510) })
  check(r.status === 200 && !(await names(ama)).includes(`Bead Market ${s}`), 'one found without the list is taken off it too, by name and place')

  console.log('== their list changes')
  lists.places = first().filter(p => p.id !== id('pl', 1) && p.id !== id('pl', 4)).concat(place(8, `New Lodge ${s}`, 'tourism.hotel', north(2000)))
  lists.places.find(p => p.id === id('pl', 5)).name = `Volta Hospital ${s}`
  lists.places.find(p => p.id === id('pl', 6)).location = null
  l = await read(); check(l.added === 1 && l.changed === 1 && l.gone === 2 && l.skipped === 2, `one new, one changed, two gone; one we can't read this time isn't gone (${JSON.stringify(l)})`)
  check((await q('SELECT id FROM base_place WHERE gone_at IS NOT NULL')).length === 2 && (await one('SELECT base_place_id FROM field_prospect WHERE id = $1', [mine])).base_place_id === id('pl', 1), 'what is gone is marked, and the prospect still says where it came from')
  check(JSON.stringify(await names(ama)) === JSON.stringify([`New Lodge ${s}`]), `a scout sees the new one, and none that are gone (${JSON.stringify(await names(ama))})`)
  lists.places = first()
  broken = true
  const tries = await runJob(db, boss, 'field.base-places', {}, { ends: ['retry'] })
  broken = false
  await q(`DELETE FROM pgboss.job WHERE name = 'field.base-places' AND state = 'retry'`)
  check(tries === 'retry' && (await office()).last.status === 'failed', `the month's job is tried again when it fails (${tries})`)
  check(await runJob(db, boss, 'field.base-places') === 'completed' && (await office()).last.by === null && (await q('SELECT id FROM base_place WHERE gone_at IS NOT NULL')).length === 1, 'the month\'s job reads it now: two are back, and the new one is gone')

  console.log('== no guest sees one')
  for (const path of [`/api/places`, `/api/v1/experiences`, '/sitemap.xml', '/near/accra']) {
    const x = path === '/api/places' ? await nobody('POST', path, { do: 'suggest', typed: LODGE }) : await nobody('GET', path)
    check(x.status === 200 && !x.text.includes(s), `${path}: none of them (${x.status})`)
  }

  console.log('== a business that asks to be deleted')
  await withTwoStep(db, adminEmail, async () => { r = await admin('POST', `/api/admin/scouts/prospects/${mine}/clear`, { expectName: MINE }) })
  check(r.status === 200 && !(await one('SELECT 1 FROM field_prospect WHERE id = $1', [mine])) && !(await names(ama)).includes(LODGE), `is gone, and the place on the list isn't offered to the next scout (${r.status})`)
  const skipped = await q('SELECT * FROM base_skip')
  check(skipped.length === 1 && skipped[0].base_place_id === id('pl', 1) && !JSON.stringify(skipped).includes(s), 'by their id, and nothing of the business')

  console.log('== taken out')
  await withTwoStep(db, adminEmail, async () => {
    r = await admin('POST', `${API}/remove`, { confirm: 'yes' }); check(r.status === 400, `without the words → 400 (got ${r.status})`)
    r = await admin('POST', `${API}/remove`, { confirm: 'TAKE OUT' }); check(r.status === 200 && r.json.places === 239 && r.json.towns === 130, `all of it goes (${r.text.slice(0, 120)})`)
    r = await admin('POST', `${API}/remove`, { confirm: 'TAKE OUT' }); check(r.status === 409, `a second time → 409 (got ${r.status})`)
  })
  row = await one('SELECT base_place_id FROM field_prospect WHERE name = $1', [`Nana's Rocks ${s}`])
  check(row?.base_place_id === id('pl', 2) && (await starters(ama)).list.length === 0, 'the scouts\' prospects stay, and their list is empty')
  const n = asked.length
  check(await runJob(db, boss, 'field.base-places') === 'completed' && (await office()).held.all === 0 && asked.length === n, 'the month\'s job doesn\'t bring it back')
  l = await read(); check(l.status === 'done' && JSON.stringify(await names(ama)) === '[]', `read again by hand, what was found and what was cleared aren't offered (${JSON.stringify(await names(ama))})`)

  console.log('== what is written down')
  const said = await q(`SELECT action, outcome, facts, actor_kind FROM activity_event WHERE action LIKE 'base\\_places.%' AND at >= $1 ORDER BY at`, [began])
  const has = (action, f = () => true) => said.some(x => x.action === action && f(x))
  check(has('base_places.read', x => x.facts.added === 368) && has('base_places.read', x => x.actor_kind === 'job') && has('base_places.read_failed', x => x.outcome === 'failure' && x.facts.reason === 'too_few') && has('base_places.removed', x => x.facts.items === 369), `each read, failure and removal, with counts (${said.length})`)
  check(!JSON.stringify(said).includes(s), 'and no name')
  if (process.env.SERVER_LOG) {
    if (!existsSync(process.env.SERVER_LOG)) throw new Error(`no server log at ${process.env.SERVER_LOG}`)
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(log.includes('[base places] 238 places and 130 towns') && !log.includes(LODGE) && !log.includes(MINE), 'the server\'s log has the counts, and no name')
  }
}
finally {
  await boss.stop({ graceful: false }).catch(() => {})
  standIn.close()
  await q(`DELETE FROM field_prospect WHERE area_id = ANY($1)`, [areas]).catch(e => console.error(e.message))
  await q(`DELETE FROM field_area WHERE id = ANY($1)`, [areas]).catch(e => console.error(e.message))
  for (const t of ['base_place', 'base_town', 'base_read', 'base_skip']) await q(`DELETE FROM ${t}`).catch(e => console.error(e.message))
  await q(`DELETE FROM setting_change WHERE key = 'rules.starter-places' AND created_at >= $1`, [began]).catch(e => console.error(e.message))
  await q(`DELETE FROM platform_setting WHERE key = 'rules.starter-places'`).catch(e => console.error(e.message))
  await q(`DELETE FROM "user" WHERE id = ANY($1)`, [Object.values(users)]).catch(e => console.error(e.message))
  await db.end()
}
console.log(failures.length ? `\n${failures.length} starter place checks FAILED:\n- ${failures.join('\n- ')}` : '\nAll starter place checks passed')
process.exit(failures.length ? 1 : 0)
