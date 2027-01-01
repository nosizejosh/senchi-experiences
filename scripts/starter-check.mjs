#!/usr/bin/env node
/**
 * Starter places and ours (#1306, D482, D483), against a running server and a
 * stand-in for PlacesGH:
 *
 * - who may: sys-admins bring them in, with two-step sign-in; a scout sees
 *   those in their own open areas; nobody else sees one;
 * - the import: only the kinds we use are asked for, a wait we are told to
 *   make is made, an answer cut off is asked for again, what isn't whole, closed
 *   or in Ghana is left, two of one are one, no phone number of theirs is kept,
 *   and a list that comes back empty or under half as long deletes nothing;
 * - proving: ours is made and what the open data said is gone in one step, by
 *   a place, a prospect or a "not there"; a pin copied from theirs is refused;
 *   two scouts at one gate make one; nothing settled comes back;
 * - on a phone with no signal, and sent when it is back; a guest then finds it
 *   by typing, to start from or go to (#1321), and that is sent nowhere;
 * - finished with: not a row is left, and ours stay.
 *
 * Usage: NODE_ENV=test node scripts/starter-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS,
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the server started with
 * NUXT_STARTER_TEST_BASE=http://localhost:4021. SERVER_LOG: its log to look
 * through. SHOTS=<folder> keeps pictures. Starter places there before are put
 * back. Refuses NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, person as jar, waitFor, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS } = process.env
const adminEmail = adminEmails.split(',')[0].trim()
const db = new pg.Client({ connectionString: url })
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const { check, failures } = checker()
const same = (a, b, what) => check(JSON.stringify(a) === JSON.stringify(b), `${what} (${JSON.stringify(a)})`)

const s = randomUUID().slice(0, 8).replace(/\d/g, d => 'ghijklmnop'[d])
// Far from every seeded place, in a corner of the north, so nothing of ours is near
const HERE = { lat: 10.41, lng: -1.21 }
const north = (metres, p = HERE) => ({ lat: Number((p.lat + metres / 111_195).toFixed(7)), lng: p.lng })
const pl = n => `gh_pl_${s}${String(n).padStart(4, '0')}`
const lc = n => `gh_lc_${s}${String(n).padStart(4, '0')}`
const PHONE = '+233555019283'
const place = (n, name, category, location, more = {}) => ({ id: pl(n), name, category, location, status: 'active', area: { region: { id: 'GH-NP', name: 'Northern' }, locality: { name: 'Tolon' } }, attributes: { phone: [PHONE] }, address: 'Never keep this line', ...more })
const N = { inn: `Zebra Guest House ${s}`, falls: `Zebra Falls ${s}`, hotel: `Zebra Hotel ${s}`, hospital: `Zebra Hospital ${s}`, fuel: `Zebra Fuel ${s}`, far: `Zebra Far Fort ${s}`, town: `Zebratown ${s}` }
let served = {
  'tourism.attraction': [[place(1, N.falls, 'tourism.attraction', north(500)), place(2, N.falls.toUpperCase(), 'tourism.attraction', north(620))], [place(3, `Gone Zebra ${s}`, 'tourism.attraction', north(100), { status: 'closed' }), place(4, `Zebra Abroad ${s}`, 'tourism.attraction', { lat: 51.5, lng: -0.1 }), { id: 'x', name: 'Not whole' }]],
  'tourism.heritage': [[place(5, N.far, 'tourism.heritage', { lat: 5.1, lng: -1.24 }), place(10, `Zebra Palace ${s}`, 'tourism.heritage', { lat: 8, lng: -1.2 })]],
  'tourism.hotel': [[place(6, N.hotel, 'tourism.hotel', north(900))]],
  'health.hospital': [[place(7, N.hospital, 'health.hospital', north(1500))]],
  'transport.fuel_station': [[place(8, N.fuel, 'transport.fuel_station', north(-700)), place(9, `<img src=x onerror=alert(1)> ${s}`, 'transport.fuel_station', north(-1100))]],
  'towns': [[{ id: lc(1), name: N.town, type: 'village', location: HERE, region: { name: 'Northern' }, district: { name: 'Tolon District' } }, { id: lc(2), name: `Few Zebra Houses ${s}`, type: 'hamlet', location: HERE }]]
}
const asked = []
let slowDown = 1
let cutOff = 0
let sameAgain = false
const theirs = createServer((req, res) => {
  const u = new URL(req.url, 'http://x')
  asked.push(req.url)
  // Cut off on the way: half of a good answer, and a 200
  const send = (status, body, headers = {}) => { const text = JSON.stringify(body); res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(status === 200 && cutOff-- > 0 ? text.slice(0, text.length / 2) : text) }
  if (slowDown-- > 0) return send(429, { error: 'slow down' }, { 'retry-after': '1' })
  const pages = served[u.pathname === '/v1/localities' ? 'towns' : u.searchParams.get('category')] ?? [[]]
  const i = Number(u.searchParams.get('cursor') ?? 0)
  send(200, { data: pages[i] ?? [], next_cursor: sameAgain ? '0' : i + 1 < pages.length ? String(i + 1) : null })
})
await new Promise((resolve, reject) => { theirs.once('error', reject); theirs.listen(4021, resolve) })

const password = `St-${s}-Passw0rd!`
const people = { ama: `starter-a-${s}@example.com`, kojo: `starter-b-${s}@example.com` }
const users = {}
const areas = []
/** The sign-in's rate limit (#126) can say wait */
async function signIn(who, email, pass) {
  const r = await waitFor(() => who('POST', '/api/auth/sign-in/email', { email, password: pass }), x => x.status !== 429, { ceilingMs: 60_000, everyMs: 11_000 })
  if (r.status !== 200) throw new Error(`sign-in for ${email} returned ${r.status}`)
}
await db.connect()
const before = { rows: await q('SELECT * FROM starter_place'), runs: await q('SELECT * FROM starter_run'), rules: await one(`SELECT * FROM platform_setting WHERE key = 'rules.starter'`) }
let browser = null
try {
  await q('DELETE FROM starter_place'); await q('DELETE FROM starter_run'); await q(`DELETE FROM platform_setting WHERE key = 'rules.starter'`)
  const org = (await one(`SELECT id FROM organization WHERE is_platform`)).id
  const [admin, ama, kojo, nobody] = [jar(H), jar(H), jar(H), jar(H)]
  await signIn(admin, adminEmail, adminPassword)
  for (const [who, email] of Object.entries(people)) {
    const r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Starter ${who}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}`)
    users[who] = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).id
    await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'scout', now())`, [randomUUID(), org, users[who]])
  }
  for (const [name, at, who] of [['Zebra', HERE, ['ama', 'kojo']], ['Zebra far', { lat: 5.1, lng: -1.24 }, ['kojo']]]) {
    const id = randomUUID()
    areas.push(id)
    await q(`INSERT INTO field_area (id, organization_id, name, lat, lng, radius_metres) VALUES ($1, $2, $3, $4, $5, 3000)`, [id, org, `${name} ${s}`, at.lat, at.lng])
    for (const w of who) await q(`INSERT INTO field_area_scout (area_id, organization_id, user_id) VALUES ($1, $2, $3)`, [id, org, users[w]])
  }
  await signIn(ama, people.ama, password)
  await signIn(kojo, people.kojo, password)
  const A = '/api/admin/starter'
  const S = '/api/scout/82brands'
  const office = async () => (await admin('GET', A)).json
  const home = async who => (await who('GET', `${S}/home`)).json
  const row = id => one('SELECT * FROM starter_place WHERE id = $1', [id])
  const bringIn = async () => {
    const r = await withTwoStep(db, adminEmail, () => admin('POST', `${A}/import`))
    if (r.status !== 200) throw new Error(`import returned ${r.status}: ${r.text}`)
    return await waitFor(async () => (await office()).run, run => run?.state !== 'running', { ceilingMs: 60_000 })
  }

  console.log('== who may')
  let r
  const routes = [['GET', A], ['POST', `${A}/import`], ['POST', `${A}/drop`, { use: 'road' }], ['POST', `${A}/finish`, { reason: 'No' }], ['PATCH', `${A}/places/${randomUUID()}`, { off: true }]]
  for (const [m, p, b] of routes) same([(await nobody(m, p, b)).status, (await ama(m, p, b)).status], [401, 403], `${m} ${p.replace(/[0-9a-f-]{36}/, ':id')}: signed out 401, a scout 403`)
  for (const [m, p, b] of [['POST', `${S}/places`, {}], ['PATCH', `${S}/places/${randomUUID()}`, {}], ['POST', `${S}/starter/${pl(1)}/gone`, { why: 'not_there' }]]) same([(await nobody(m, p, b)).status, (await admin(m, p, b)).status], [401, 403], `${m} ${p.replace(/[0-9a-f-]{36}/, ':id')}: signed out 401, a sys-admin who isn't a scout 403`)
  same((await admin('POST', `${A}/import`)).status, 403, 'bringing them in without two-step sign-in')

  console.log('== bringing them in')
  const run = await bringIn()
  same([run.state, run.problem], ['done', null], 'it finished, past being asked to wait')
  check(asked.length > 20 && !asked.some(u => /religion|finance|school|court|government/.test(u)) && asked.every(u => /limit=100/.test(u)), `only the kinds we use are asked for, 100 a page (${asked.length} questions)`)
  const open = await q(`SELECT id, use, what, name, town, region FROM starter_place WHERE outcome IS NULL ORDER BY id`)
  same(open.map(x => x.id).sort(), [lc(1), pl(1), pl(10), pl(5), pl(6), pl(7), pl(8), pl(9)].sort(), 'closed, abroad, not whole and a hamlet are left out, and two of one are one')
  same([(await row(pl(2))).outcome, (await row(pl(2))).name], ['double', null], 'the second of the two is settled')
  same(open.find(x => x.id === pl(1)), { id: pl(1), use: 'see', what: 'Sight', name: N.falls, town: 'Tolon', region: 'Northern' }, 'what is kept of one')
  check(!JSON.stringify(await q('SELECT * FROM starter_place')).match(/555019283|Never keep/), 'no phone number or address of theirs is kept')
  r = await office()
  same([r.waitingInAll, r.waiting.see, r.waiting.hospital, r.waiting.town, r.settled], [8, 3, 1, 1, { double: 1 }], 'System counts them')

  console.log('== on a scout\'s list')
  const mine = await home(ama)
  same(mine.starter.map(x => x.name).sort(), [N.falls, N.fuel, N.hospital, N.hotel, N.town, `<img src=x onerror=alert(1)> ${s}`].sort(), 'those in their own area, and none elsewhere')
  same((await home(kojo)).starter.some(x => x.name === N.far), true, 'one on another area sees that area\'s')
  await q(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('rules.starter', $1, now())`, [JSON.stringify({ show_road: 'no' })])
  check(!(await waitFor(async () => (await home(ama)).starter, l => !l.some(x => x.use === 'road'), { ceilingMs: 70_000, everyMs: 1000 })).some(x => x.use === 'road'), 'a kind switched off leaves the phones')
  await q(`DELETE FROM platform_setting WHERE key = 'rules.starter'`)
  // The server remembers a setting for a while
  await waitFor(async () => (await home(ama)).starter, l => l.some(x => x.use === 'road'), { ceilingMs: 70_000, everyMs: 1000 })

  console.log('== proving')
  const now = () => new Date().toISOString()
  const id = randomUUID()
  const said = { id, starter: pl(7), use: 'hospital', name: `${N.hospital} Annex`, ...north(1540), provedAt: now() }
  same((await ama('POST', `${S}/places`, { ...said, ...north(1500) })).json?.data?.reason, 'check', 'a pin that is theirs to the last figure is refused')
  r = await ama('POST', `${S}/places`, said)
  const gone = await row(pl(7))
  check(r.status === 200 && r.json.name === said.name, `proved (${r.status})`)
  same([gone.outcome, gone.name, gone.use, gone.what, gone.lat, gone.town, gone.region], ['place', null, null, null, null, null, null], 'ours is made, and all the open data said of it is gone')
  await ama('POST', `${S}/places`, said)
  same((await one('SELECT count(*)::int AS n FROM our_place WHERE organization_id = $1 AND name = $2', [org, said.name])).n, 1, 'sent twice, it is one')
  same((await ama('POST', `${S}/places`, { ...said, id: randomUUID(), starter: null, name: 'Out there', lat: 5.1, lng: -1.24 })).json?.data?.reason, 'outside', 'outside their areas is refused')
  same((await kojo('POST', `${S}/places`, { ...said, id: randomUUID(), starter: null })).json?.data?.reason, 'have_it', 'the same place again is refused')
  // One elsewhere can't be emptied by naming it, though what the scout saw is kept
  const sly = randomUUID()
  same([(await ama('POST', `${S}/places`, { id: sly, starter: pl(5), use: 'market', name: `Zebra Market ${s}`, ...north(-300), provedAt: now() })).status, (await row(pl(5))).name], [200, N.far], 'naming a starter place that isn\'t in their areas leaves it as it is')
  // Two scouts at one gate, both from the list on their phones
  const [a1, a2] = await Promise.all([ama, kojo].map(w => w('POST', `${S}/places`, { id: randomUUID(), starter: pl(1), use: 'see', name: N.falls, ...north(w === ama ? 505 : 515), provedAt: now() })))
  same([a1.status, a2.status, a1.json.id === a2.json.id, (await one('SELECT count(*)::int AS n FROM our_place WHERE name = $1', [N.falls])).n], [200, 200, true, 1], 'two scouts prove one place at once: one is made, and both are told')
  // A prospect takes a starter place's place
  const prospect = randomUUID()
  r = await ama('POST', `${S}/prospects`, { id: prospect, starter: pl(6), name: N.hotel, category: 'stay', ...north(905), foundAt: now() })
  same([r.status, (await row(pl(6))).outcome, (await one('SELECT category FROM field_prospect WHERE id = $1', [prospect]))?.category ?? null], [200, 'prospect', 'stay'], 'a hotel becomes a prospect of the kind Places to stay, and the starter place goes')
  same((await ama('POST', `${S}/starter/${pl(5)}/gone`, { why: 'not_there' })).status, 404, 'one on nobody\'s area of theirs can\'t be taken off')
  same([(await ama('POST', `${S}/starter/${pl(9)}/gone`, { why: 'not_there' })).status, (await row(pl(9))).outcome, (await row(pl(9))).name], [200, 'not_there', null], 'not there: it goes, for everyone')
  // Checked again: a newer look wins, an older one sent late doesn't
  const later = new Date(Date.now() + 1000).toISOString()
  const was = { name: said.name, use: 'hospital' }
  await kojo('PATCH', `${S}/places/${id}`, { use: 'hospital', name: `${N.hospital} Main`, ...north(1550), provedAt: later, was })
  await ama('PATCH', `${S}/places/${id}`, { use: 'hospital', name: 'Older', ...north(1500), provedAt: said.provedAt, was })
  same((await one('SELECT name, scout_id AS by FROM our_place WHERE id = $1', [id])), { name: `${N.hospital} Main`, by: users.kojo }, 'checked again by another scout; an older look sent late changes nothing')
  same((await ama('POST', `${S}/places`, said)).status, 200, 'its first answer was lost: sent again after that, it is still theirs')
  await admin('PATCH', `/api/admin/starter/places/${id}`, { name: `${N.hospital} Office` })
  const kept = { use: 'hospital', ...north(1560), was: { name: `${N.hospital} Main`, use: 'hospital' } }
  const next = n => new Date(Date.now() + n).toISOString()
  same([(await kojo('PATCH', `${S}/places/${id}`, { ...kept, name: `${N.hospital} Main`, provedAt: next(2000) })).json?.name, (await kojo('PATCH', `${S}/places/${id}`, { ...kept, name: 'Third', provedAt: next(3000) })).json?.data?.reason], [`${N.hospital} Office`, 'changed'], 'the pin is checked and the office\'s name stands; another name over it is refused')

  console.log('== brought in again')
  served = { ...served, 'tourism.attraction': [[place(1, N.falls, 'tourism.attraction', north(500))]], 'tourism.heritage': [[place(10, `Zebra Palace ${s}`, 'tourism.heritage', { lat: 8, lng: -1.2 })]], 'transport.fuel_station': [[place(8, `${N.fuel} Renamed`, 'transport.fuel_station', north(-700))]] }
  await bringIn()
  same([(await row(pl(1))).outcome, (await row(pl(6))).name, (await row(pl(8))).name, await row(pl(5)) ?? null], ['place', null, `${N.fuel} Renamed`, null], 'what is settled stays settled, a new name is taken, and what they dropped goes')

  console.log('== a bad day on their side')
  const pharmacies = n => [Array.from({ length: n }, (_, i) => place(100 + i, `Zebra Pharmacy ${i} ${s}`, 'health.pharmacy', { lat: 8 + i / 100, lng: -1.2 }))]
  const held = async () => (await one(`SELECT count(*)::int AS n FROM starter_place WHERE outcome IS NULL AND what = 'Pharmacy'`)).n
  const rowsNow = async () => (await one(`SELECT count(*)::int AS n FROM starter_place WHERE outcome IS NULL`)).n
  served = { ...served, 'health.pharmacy': pharmacies(30) }
  cutOff = 2
  same([(await bringIn()).state, await held()], ['done', 30], 'an answer cut off twice is asked for again')
  const all = await rowsNow()
  served = { ...served, 'health.pharmacy': [[]], 'tourism.heritage': [[place(11, `Zebra Other Palace ${s}`, 'tourism.heritage', { lat: 8, lng: -1.3 })]] }
  let bad = await bringIn()
  check(bad.state === 'stopped' && /"Pharmacy" came back without 30 of the 30 we hold\. Nothing was deleted/.test(bad.problem) && await rowsNow() === all + 1, `an empty list deletes nothing, of any list (${bad.problem} ${await rowsNow()} rows, ${all} before)`)
  served = { ...served, 'tourism.heritage': [[place(10, `Zebra Palace ${s}`, 'tourism.heritage', { lat: 8, lng: -1.2 }), place(11, `Zebra Other Palace ${s}`, 'tourism.heritage', { lat: 8, lng: -1.3 })]], 'health.pharmacy': pharmacies(14) }
  bad = await bringIn()
  check(bad.state === 'stopped' && /without 16 of the 30 we hold/.test(bad.problem) && await held() === 30, `under half as long, nor does that (${bad.problem} ${await held()} held)`)
  sameAgain = true
  bad = await bringIn()
  check(bad.state === 'stopped' && /wasn't what we expected/.test(bad.problem) && await held() === 30, `a page that leads to itself isn't the end of a list (${bad.problem} ${await held()} held)`)
  sameAgain = false
  // Most are settled: their list looks long beside what is left, and still nothing goes
  await q(`UPDATE starter_place SET use = NULL, what = NULL, name = NULL, lat = NULL, lng = NULL, town = NULL, region = NULL, outcome = 'have_it', settled_at = now() WHERE id = ANY($1)`, [Array.from({ length: 14 }, (_, i) => pl(100 + i))])
  bad = await bringIn()
  check(bad.state === 'stopped' && /without 16 of the 16 we hold/.test(bad.problem) && await held() === 16, `nor when what is missing is most of what is left (${bad.problem} ${await held()} held)`)
  served = { ...served, 'health.pharmacy': pharmacies(28), 'tourism.guest_house': [[place(12, N.inn, 'tourism.guest_house', north(-400))]] }
  same([(await bringIn()).state, await held()], ['done', 14], 'a list a little shorter is believed: the two they dropped go')

  console.log('== a phone, with no signal')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  const phone = async (jarOf, at) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, geolocation: { latitude: at.lat, longitude: at.lng, accuracy: 8 }, permissions: ['geolocation'] })
    if (jarOf) await ctx.addCookies(jarOf.cookies().split('; ').map(c => ({ name: c.slice(0, c.indexOf('=')), value: c.slice(c.indexOf('=') + 1), url: H })))
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('dialog', d => d.accept())
    return { ctx, page, errors }
  }
  const shot = async (page, name, full = false) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: full }) }
  const axe = async (page, what) => {
    const v = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations
    same(v.map(x => `${x.id} ${x.nodes[0]?.target}`), [], `axe: ${what}`)
  }
  const p = await phone(ama, north(-690))
  await p.page.goto(`${H}/scout/82brands`, { waitUntil: 'networkidle' })
  await p.page.getByRole('button', { name: /Places to check/ }).tap()
  await p.page.getByRole('button', { name: 'Nearest to me first' }).tap()
  const first = p.page.locator('.list .row').first()
  await waitFor(() => first.innerText(), t => t.includes('Renamed'))
  check(/Renamed[\s\S]*about 100 m/.test(await first.innerText()), `the nearest is first, with how far (${(await first.innerText()).replace(/\s+/g, ' ')})`)
  await axe(p.page, 'places to check'); await shot(p.page, 'scout-near')
  await p.ctx.setOffline(true)
  await first.tap()
  await axe(p.page, 'one place'); await shot(p.page, 'scout-starter')
  await p.page.getByRole('button', { name: 'It\'s here: put it on our map' }).tap()
  check(await p.page.getByLabel(/Its name/).inputValue() === '' && await p.page.getByText(`The list calls it ${N.fuel} Renamed`).count() === 1, 'the name is the scout\'s to write: theirs is shown, never filled in')
  await p.page.getByLabel(/Its name/).fill(`${N.fuel} Sign`)
  await p.page.getByRole('button', { name: 'I\'m standing here' }).tap()
  await p.page.getByText('Your phone is sure to within').waitFor()
  check(await p.page.getByText('paste a pin').count() === 0, 'a place is proved by standing there: no pin to paste')
  await axe(p.page, 'the form'); await shot(p.page, 'scout-place-form', true)
  await p.page.getByRole('button', { name: 'Save', exact: true }).tap()
  await p.page.getByRole('button', { name: /On our map/ }).tap()
  await p.page.locator('.list .row', { hasText: 'Sign' }).getByText('waiting to send').waitFor()
  check(await p.page.locator('.list .row', { hasText: 'Sign' }).isDisabled(), 'and can\'t be checked again before it is sent')
  check((await row(pl(8))).name !== null, 'nothing is sent with no signal, and the phone shows it as ours')
  await shot(p.page, 'scout-ours')
  await p.ctx.setOffline(false)
  await p.page.evaluate(() => window.dispatchEvent(new Event('online')))
  same((await waitFor(() => row(pl(8)), x => x.outcome !== null)).outcome, 'place', 'the signal is back: it is sent, and the starter place goes')
  await waitFor(() => p.page.locator('.list .row', { hasText: 'Sign' }).innerText(), t => t.includes('checked'))
  // From a guest house (#1318): its kind is chosen already, and saved it is one
  await p.page.goto(`${H}/scout/82brands`, { waitUntil: 'networkidle' })
  await p.page.getByRole('button', { name: /Places to check/ }).tap()
  await p.page.locator('.list .row', { hasText: N.inn }).tap()
  await p.page.getByRole('button', { name: 'It\'s here, and could sell with us' }).tap()
  const stayKind = p.page.getByRole('radio', { name: 'Places to stay' })
  check(await stayKind.count() === 1 && await stayKind.isChecked(), 'starting from a guest house, Places to stay is chosen already')
  await axe(p.page, 'a prospect from a guest house'); await shot(p.page, 'scout-prospect-stay', true)
  await p.page.getByRole('textbox', { name: /^Name/ }).fill(`${N.inn} Sign`)
  await p.page.getByRole('button', { name: 'I\'m standing here' }).tap()
  await p.page.getByText('Your phone is sure to within').waitFor()
  await p.page.getByRole('button', { name: 'Save', exact: true }).tap()
  const made = await waitFor(() => one('SELECT category FROM field_prospect WHERE name = $1', [`${N.inn} Sign`]), x => !!x, { ceilingMs: 20_000 })
  same([made?.category ?? null, (await row(pl(12)))?.outcome ?? null], ['stay', 'prospect'], 'saved from the phone, it is a prospect of that kind')
  same(p.errors, [], 'no script error on the scout\'s phone')

  console.log('== guests')
  const proven = async () => (await nobody('GET', '/api/places/proven')).json.places
  const list = await waitFor(proven, l => l.some(x => x.name.includes('Sign')), { ceilingMs: 90_000, everyMs: 1000 })
  same(Object.keys(list.find(x => x.name === N.falls)).sort(), ['lat', 'lng', 'name', 'region', 'use'], 'a proved place, and nothing but its name, use, pin and region')
  const read = await Promise.all(['/', '/api/places/proven', '/api/planner-rules', '/api/v1/experiences', '/sitemap.xml', '/llms-full.txt', '/api/v1/stays'].map(async x => (await nobody('GET', x)).text))
  check(!read.some(t => t.includes(N.town) || t.includes('Renamed') || t.includes(N.hotel) || t.includes(N.inn)), 'a starter place and a prospect, a place to stay among them, are on no public page or route')
  const g = await phone(null, HERE)
  const sent = []
  g.page.on('request', x => { sent.push(`${decodeURIComponent(x.url())} ${x.postData() ?? ''} ${JSON.stringify(x.headers())}`) })
  await g.page.goto(H, { waitUntil: 'networkidle' })
  await g.page.locator('.near-chip').tap()
  await g.page.locator('#n-type').fill('zebra falls')
  await g.page.locator('[data-found]').first().tap()
  same((await g.page.locator('.near-chip').innerText()).trim(), `From ${N.falls}`, 'a guest types its name and starts from it')

  // The same places as where they are going (#1321): the Stays door, and in their own words
  const goingTo = async () => JSON.parse(await g.page.evaluate(() => localStorage.getItem('senchi:near-to')) ?? 'null')
  const slide = g.page.locator('dialog.slide-sheet')
  await g.page.goto(`${H}/stays`, { waitUntil: 'networkidle' })
  await g.page.locator('[data-when-who]').tap()
  await slide.locator('[data-elsewhere]').tap()
  await slide.locator('#ww-place').fill('zebra falls')
  await slide.locator('[data-found]', { hasText: N.falls }).tap({ timeout: 8000 })
  await slide.locator('.use').tap()
  same((await goingTo())?.name, N.falls, 'Somewhere else on the Stays door finds it, and the phone keeps it')
  await slide.waitFor({ state: 'hidden' })
  const door = (await waitFor(() => g.page.locator('[data-nowhere]').innerText().catch(() => ''), t => t.includes(N.falls), { ceilingMs: 10_000 })).replace(/\s+/g, ' ')
  check(door.startsWith(`I have nowhere within 2 h of ${N.falls} yet.`) && /by road/.test(door), `it says how far the nearest stay is from it (${door.slice(0, 160)})`)
  await shot(g.page, 'guest-stays-from-one', true); await axe(g.page, 'stays from a proved place')
  await g.page.evaluate(() => localStorage.removeItem('senchi:near-to'))
  await g.page.goto(H, { waitUntil: 'networkidle' })
  await g.page.locator('#tell-me').fill('A quiet weekend near zebra fal')
  await g.page.locator('[data-tell-places] button', { hasText: N.falls }).tap({ timeout: 8000 })
  await axe(g.page, 'Tell me, offering one')
  await g.page.keyboard.press('Enter')
  const chip = await waitFor(() => g.page.locator('[data-chip="to"]').innerText(), t => t.includes('Zebra'), { ceilingMs: 10_000 })
  const ways = await g.page.locator('[data-tile]').evaluateAll(l => l.map(e => decodeURIComponent(e.getAttribute('href'))))
  same([chip.trim(), (await goingTo())?.name, ways.length > 2, ways.some(l => /zebra/i.test(l))], [`Near ${N.falls}`, N.falls, true, false], 'Tell me offers it, says it back and keeps it, and no way on carries it')
  await shot(g.page, 'guest-tell-me-one', true); await axe(g.page, 'Tell me, near a proved place')
  await g.page.locator('[data-chip="from"]').tap()
  await g.page.locator('#heard-from').fill('zebra falls')
  await g.page.locator('[data-found]', { hasText: N.falls }).tap({ timeout: 8000 })
  same((await g.page.locator('[data-chip="from"]').innerText()).trim(), `From ${N.falls}`, 'and its Starting from chip finds it')

  // Our list comes late, or not at all: what they picked stands, and the towns are found as ever
  let letGo
  const opened = new Promise(z => { letGo = z })
  let none = false
  await g.page.route('**/api/places/proven', async (r) => { if (none) return r.abort(); await opened; await r.continue() })
  await g.page.evaluate(() => localStorage.clear())
  await g.page.goto(H, { waitUntil: 'domcontentloaded' })
  await g.page.locator('#tell-me').fill(`A quiet weekend near ${N.falls}`)
  await g.page.keyboard.press('Enter')
  await g.page.locator('[data-chip="to"]').tap()
  await g.page.locator('#heard-to').fill('akosom')
  await g.page.locator('[data-found]').first().tap()
  same((await goingTo())?.name, 'Akosombo', 'a town is found before our list is here')
  letGo()
  // My answer says "near" only once the list has read the words
  await waitFor(() => g.page.locator('#tell-reply').innerText(), t => / near /.test(t), { ceilingMs: 10_000 })
  same([(await goingTo())?.name, (await g.page.locator('[data-chip="to"]').innerText()).trim(), / near Akosombo\./.test(await g.page.locator('#tell-reply').innerText())], ['Akosombo', 'Near Akosombo', true], 'the list comes late, and doesn\'t change what they picked')
  none = true
  await g.page.goto(`${H}/stays`, { waitUntil: 'networkidle' })
  await g.page.locator('[data-when-who]').tap()
  await slide.locator('[data-elsewhere]').tap()
  await slide.locator('#ww-place').fill('kuma')
  same((await slide.locator('[data-found]').first().innerText()).includes('Kumasi'), true, 'with no list at all, the towns are found')
  await g.page.unroute('**/api/places/proven')
  // Forgotten, like a town
  await g.page.evaluate(p => localStorage.setItem('senchi:near-to', p), JSON.stringify({ slug: null, name: N.falls, lat: 10.4, lng: -1.2, spot: true }))
  await g.page.goto(H, { waitUntil: 'networkidle' })
  const heading = (await g.page.locator('#exp-heading').innerText()).trim()
  await g.page.locator('.near-chip[aria-haspopup]').tap()
  await g.page.getByRole('button', { name: 'Forget my place' }).tap()
  same([heading.includes(N.falls), await goingTo()], [true, null], 'kept, it is what Experiences are near; Forget my place forgets it')
  await g.page.goto(H, { waitUntil: 'networkidle' })
  await g.page.locator('#tell-me').fill(`A quiet weekend near ${N.falls}`)
  await g.page.keyboard.press('Enter')
  await waitFor(() => g.page.locator('[data-chip="to"]').innerText(), t => t.includes('Zebra'), { ceilingMs: 10_000 })
  await g.page.locator('[data-tile]').first().tap()
  await g.page.waitForURL(/\/plan/); await g.page.waitForLoadState('networkidle')
  check(sent.length > 20 && !sent.some(x => /zebra/i.test(x)), `and it was sent nowhere, on the way or in a page's address (${sent.length} requests, ${sent.filter(x => /zebra/i.test(x)).slice(0, 2).join(' ').slice(0, 200)})`)
  same(g.errors, [], 'no script error for the guest')

  console.log('== System')
  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await desk.addCookies(admin.cookies().split('; ').map(c => ({ name: c.slice(0, c.indexOf('=')), value: c.slice(c.indexOf('=') + 1), url: H })))
  const sys = await desk.newPage()
  await sys.goto(`${H}/admin/82brands/system/starter`, { waitUntil: 'networkidle' })
  await sys.getByText(N.falls).first().waitFor()
  await axe(sys, 'System → Starter places'); await shot(sys, 'system-starter', true)
  await sys.setViewportSize({ width: 390, height: 844 })
  await axe(sys, 'and on a phone'); await shot(sys, 'system-starter-phone', true)
  same((await admin('PATCH', `${A}/places/${id}`, { off: true })).status, 200, 'one of ours is taken off')
  check(!(await home(ama)).ours.some(x => x.id === id) && !(await waitFor(proven, l => !l.some(x => x.name === `${N.hospital} Office`), { ceilingMs: 90_000, everyMs: 1000 })).some(x => x.name === `${N.hospital} Office`), 'scouts and guests no longer see it')
  same([(await admin('PATCH', `${A}/places/${id}`, { off: false, name: `${N.hospital} Back` })).status, (await home(ama)).ours.some(x => x.name === `${N.hospital} Back`)], [200, true], 'put back, under a name put right')

  console.log('== finished with')
  same((await admin('POST', `${A}/finish`, { reason: 'Done' })).status, 403, 'not without two-step sign-in')
  r = await withTwoStep(db, adminEmail, () => admin('POST', `${A}/drop`, { use: 'town', region: 'Northern' }))
  same([r.json, (await row(lc(1))).outcome], [{ dropped: 1 }, 'dropped'], 'a kind nobody will check is let go')
  r = await withTwoStep(db, adminEmail, () => admin('POST', `${A}/finish`, { reason: `The scouts are done ${s}` }))
  same([r.status, (await one('SELECT count(*)::int AS n FROM starter_place')).n, (await one('SELECT count(*)::int AS n FROM our_place WHERE area_id = ANY($1)', [areas])).n], [200, 0, 4], 'every row of the open data is gone, and ours stay')

  console.log('== written down, with nobody\'s words')
  const said2 = await q(`SELECT action, facts, change FROM activity_event WHERE (action LIKE 'starter.%' OR action LIKE 'place.%') AND at > now() - interval '15 minutes'`)
  same([...new Set(said2.map(e => e.action))].sort(), ['place.changed', 'place.checked', 'place.proved', 'place.put_back', 'place.taken_off', 'starter.dropped', 'starter.finished', 'starter.gone', 'starter.import_started', 'starter.imported'], 'each step is in the log')
  check(!JSON.stringify(said2).includes(s), 'with no name in it')
  if (process.env.SERVER_LOG) check(!/zebra|5550192/i.test(readFileSync(process.env.SERVER_LOG, 'utf8')), 'nor in the server\'s log')
}
catch (e) {
  check(false, `stopped: ${e.stack}`)
}
finally {
  await browser?.close()
  theirs.close()
  await q('DELETE FROM starter_place'); await q('DELETE FROM starter_run')
  for (const x of before.runs) await q('INSERT INTO starter_run SELECT * FROM jsonb_populate_record(null::starter_run, $1)', [x])
  if (before.rows.length) await q('INSERT INTO starter_place SELECT * FROM jsonb_populate_recordset(null::starter_place, $1)', [JSON.stringify(before.rows)])
  await q(`DELETE FROM platform_setting WHERE key = 'rules.starter'`)
  if (before.rules) await q('INSERT INTO platform_setting SELECT * FROM jsonb_populate_record(null::platform_setting, $1)', [before.rules])
  await q('DELETE FROM our_place WHERE area_id = ANY($1)', [areas])
  for (const { id } of await q('SELECT id FROM field_prospect WHERE area_id = ANY($1)', [areas])) await q('DELETE FROM field_prospect WHERE id = $1', [id])
  await q('DELETE FROM field_area WHERE id = ANY($1)', [areas])
  await q(`DELETE FROM "user" WHERE email = ANY($1)`, [Object.values(people)])
  await db.end()
}
console.log(failures.length ? `\n${failures.length} starter checks failed` : '\nAll starter place checks passed')
process.exit(failures.length ? 1 : 0)
