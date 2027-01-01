#!/usr/bin/env node
/**
 * Finding places and roads (#1270, D467), against a running server, its
 * database and a stand-in Photon and OSRM (OpenStreetMap, hosted by us):
 *
 * - as it comes: our own list answers POST /api/places, and Home asks nothing;
 * - signed out: 120 questions a minute from an address, then 429; a question
 *   that isn't one is a 400; the setting and its status are sys-admins' only,
 *   saved with two-step sign-in, a reason and the version read;
 * - with OpenStreetMap chosen: landmarks and hotels come, a road is asked for
 *   once and then kept, stops at one place are one road, and a product that
 *   isn't on sale has none; when it fails or is slow, our own list answers;
 * - the public API's `near` (D469) keeps our own estimate and asks nobody;
 * - the most a month (R39) stops a company that charges, and is said on the page;
 * - on a phone: a landmark typed is found, chosen and on the cards; Near me and
 *   the map ask for the road from about a kilometre, only once the sheet has named
 *   who hears it (D468); the privacy notice says which it is, as its own version;
 * - no key, nothing typed and nobody's place is in an answer, a page, the
 *   built files, the database or the server's log.
 *
 * Usage: NODE_ENV=test node scripts/places-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, the catalogue seeds, and on the server
 * NUXT_PLACES_OSM_SEARCH_URL and NUXT_PLACES_OSM_ROADS_URL at
 * http://localhost:4020 and the made-up NUXT_PLACES_GOOGLE_KEY of smoke.yml;
 * SERVER_LOG to read its log. Puts the settings back and removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { chromium } from 'playwright-core'
import { checker, person, runJob, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_PLACES_OSM_SEARCH_URL: standIn, NUXT_PLACES_GOOGLE_KEY: googleKey } = process.env
if (!url || !adminEmails || !adminPassword || standIn !== 'http://localhost:4020' || !googleKey) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD, NUXT_PLACES_OSM_SEARCH_URL=http://localhost:4020 and NUXT_PLACES_GOOGLE_KEY must be set')
  process.exit(2)
}

const { check, failures } = checker()
const same = (got, want, label) => check(JSON.stringify(got) === JSON.stringify(want), `${label} (${JSON.stringify(got)}${JSON.stringify(got) === JSON.stringify(want) ? '' : `, want ${JSON.stringify(want)}`})`)

/* Photon (https://github.com/komoot/photon#search-results) and OSRM's table (https://project-osrm.org/docs/v5.24.0/api/#table-service), as documented */
const asked = []
let mode = 'ok'
const feature = (name, key, value, lat, lng) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: { osm_type: 'N', osm_id: 1, osm_key: key, osm_value: value, name, city: 'Accra', state: 'Greater Accra Region', country: 'Ghana', countrycode: 'GH' } })
const osm = createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost')
  asked.push(u)
  const send = (code, json) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)) }
  if (mode === 'down') return send(500, { message: `no answer for ${u.search}` })
  if (mode === 'slow') return void setTimeout(() => send(200, { features: [] }), 5000)
  if (u.pathname === '/api') return send(200, { type: 'FeatureCollection', features: /mall|zebra/i.test(u.searchParams.get('q')) ? [feature('Zebra Mall', 'shop', 'mall', 5.6212, -0.1735), feature('Zebra Mall Hotel', 'tourism', 'hotel', 5.6215, -0.173)] : [] })
  // 100 minutes to Senchi, 130 to anywhere else
  const to = u.pathname.split('/').at(-1).split(';').slice(1)
  return send(200, { code: 'Ok', durations: [to.map(p => p === '0.08,6.21' ? 6000 : 7800)], distances: [to.map(() => 90_000)] })
})
await new Promise(r => osm.listen(4020, r))
const calls = path => asked.filter(u => u.pathname.startsWith(path)).length

const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const admin = person(H)
const anon = person(H)
const adminEmail = adminEmails.split(',')[0].trim()
const RUN = randomUUID().slice(0, 6)
/** Two at one place, one elsewhere, and one nobody can buy */
const [LUNCH, WALK, FAR, DRAFT] = ['lunch', 'walk', 'far', 'draft'].map(n => `test-places-${n}-${RUN}`)
const SECRETS = [googleKey]
/** Words nobody else would type, to look for afterwards */
const TYPED = 'zebra mall 7731'
let ip = 0
/** What the page a guest has open named to them */
let told = null
const ask = (body, from = `10.97.0.${++ip}`) => anon('POST', '/api/places', { told, ...body }, from)
const accra = { lat: 5.6037, lng: -0.187 }
/** Settings are kept 15 seconds in each process (D268): until the pages are told of this one */
const answersNow = provider => waitFor(async () => (await anon('GET', '/api/planner-rules')).json?.places?.provider, p => p === provider)
/** One in trouble is left alone for half a minute: until it is asked again */
const askedAgain = async () => await waitFor(async () => (await ask({ do: 'suggest', typed: `mall ${randomUUID().slice(0, 4)}` })).json?.by, by => by === 'osm', { ceilingMs: 45_000, everyMs: 1000 }) === 'osm'
let twoStepWas = null
const settingsWere = (await db.query(`SELECT * FROM platform_setting WHERE key IN ('rules.places', 'rules.r39')`)).rows
const useWas = (await db.query('SELECT * FROM place_use')).rows
// Counted from nought, and put back at the end
await db.query('DELETE FROM place_use')
const setTo = async (key, value) => db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()`, [key, value])
/** What the stand-in answered, this run's and any that was stopped half way: a road kept from it would be read as the real one */
const began = new Date().toISOString()
const forget = async () => { for (const t of ['place_answer', 'road_time']) await db.query(`DELETE FROM ${t} WHERE provider = 'osm' OR created_at > '${began}'`) }
let browser = null
const boss = new PgBoss({ connectionString: url, schema: 'pgboss', max: 1, supervise: false, schedule: false, migrate: false })
await boss.start()

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  await forget()
  await db.query(`DELETE FROM platform_setting WHERE key IN ('rules.places', 'rules.r39')`)
  for (const [slug, lat, lng, status] of [[LUNCH, 6.21, 0.08, 'published'], [WALK, 6.2103, 0.0802, 'published'], [FAR, 5.783, 0.633, 'published'], [DRAFT, 6.3, 0.05, 'draft']]) {
    await db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, lat, lng)
      VALUES (gen_random_uuid(), $1, $1, $2, 'experience', $2, 'per_person', 30000, 'instant', $3, true, true, current_date, $4, $5)`, [host, slug, status, lat, lng])
  }
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`Sign in as the admin: ${r.status}`)
  twoStepWas = (await db.query(`SELECT two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])).rows[0].two_factor_enabled
  await answersNow('builtin')

  console.log('== as it comes: our own list, and nobody asked')
  r = await ask({ do: 'suggest', typed: 'ada' })
  check(r.status === 200 && r.json.by === 'builtin' && r.json.places[0]?.name === 'Ada Foah' && r.json.places[0].area === 'Greater Accra', `a town from our own list (${r.status} ${r.text.slice(0, 120)})`)
  r = await ask({ do: 'locate', id: r.json.places[0].id })
  same([r.status, r.json?.place?.lat, r.json?.place?.lng], [200, 5.783, 0.633], 'and its place')
  r = await ask({ do: 'suggest', typed: TYPED })
  same([r.status, r.json?.places], [200, []], 'a landmark it doesn\'t know: none, not an error')
  r = await ask({ do: 'roads', from: accra, to: [LUNCH, FAR, DRAFT, 'no-such-thing'] })
  const ours = r.json?.roads
  check(r.status === 200 && r.json.by === 'builtin' && Object.keys(ours).sort().join() === [LUNCH, FAR].sort().join() && ours[LUNCH].minutes > 60, `roads by our estimate, to what is on sale only (${r.text})`)
  r = await anon('GET', '/api/planner-rules')
  same(r.json?.places, { on: false, provider: 'builtin', company: null, name: null, credit: null }, 'the pages are told so')
  check(/nothing you type there is sent to us/.test((await anon('GET', '/privacy')).text), 'and so is the privacy notice')
  same(asked.length, 0, 'the map server was asked nothing')

  console.log('== who may ask, and how much')
  for (const [bad, what] of [[{}, 'nothing'], [{ do: 'suggest', typed: '' }, 'no words'], [{ do: 'suggest', typed: 'x'.repeat(81) }, 'too many words'], [{ do: 'locate', id: 'https://example.com' }, 'an address for an id'], [{ do: 'roads', from: { lat: 95, lng: 0 }, to: [LUNCH] }, 'nowhere on earth'], [{ do: 'roads', from: { lat: 51.5, lng: -0.12 }, to: [LUNCH] }, 'a start no road here reaches'], [{ do: 'roads', from: accra, to: [{ lat: 1, lng: 1 }] }, 'somewhere that isn\'t a product'], [{ do: 'suggest', typed: 'ada', provider: 'google' }, 'a company of its own']]) {
    r = await ask(bad)
    check(r.status === 400, `${what} → 400 (${r.status})`)
  }
  check(!(await anon('GET', '/api/places')).text.includes('"by"'), 'it can\'t be asked in an address, where a log would keep it')
  same([(await ask({ do: 'locate', id: 'builtin:atlantis' })).status, (await ask({ do: 'locate', id: 'google:ChIJabcdefghijk' })).status], [404, 404], 'a place nobody has, or another company\'s, is a 404')
  const many = await Promise.all(Array.from({ length: 125 }, () => ask({ do: 'suggest', typed: 'ada' }, '10.97.9.9')))
  same([many.filter(x => x.status === 200).length, many.filter(x => x.status === 429).length], [120, 5], '120 a minute from one address, then 429')
  check((await ask({ do: 'suggest', typed: 'ada' })).status === 200, 'another address is still answered')
  same([(await anon('GET', '/api/admin/places')).status, (await anon('GET', '/api/admin/rules/places')).status, (await anon('PUT', '/api/admin/rules/places', { settings: { provider: 'osm' }, reason: 'x', basedOn: null })).status], [401, 401, 401], 'the setting and its status, signed out: 401')

  console.log('== choosing OpenStreetMap')
  const put = (provider, reason = 'Places check', basedOn = null) => admin('PUT', '/api/admin/rules/places', { settings: { provider }, reason, basedOn })
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
  check((await put('osm')).status === 403, 'without two-step sign-in: 403')
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  same([(await put('bing')).status, (await put('osm', '')).status, (await put('osm', 'Places check', '2020-01-01T00:00:00.000Z')).status], [422, 400, 409], 'an unknown company, no reason, an old version: refused')
  r = await put('osm')
  const event = (await db.query(`SELECT change FROM activity_event WHERE action = 'rules.settings_changed' AND subject_id = 'rules.places' ORDER BY at DESC LIMIT 1`)).rows[0]
  check(r.status === 200 && event?.change?.[0]?.field === 'provider' && event.change[0].before === 'builtin' && event.change[0].after === 'osm', `saved and in the activity log (${r.status} ${JSON.stringify(event?.change)})`)
  await answersNow('osm')
  r = await admin('GET', '/api/admin/places')
  check(r.status === 200 && r.json.provider === 'osm' && r.json.ready && r.json.ours && r.json.most === 10_000 && Object.keys(r.json).sort().join() === 'most,ours,provider,ready,used', `the page's status: ready, ours, and no key (${r.text})`)
  same((await anon('GET', '/api/planner-rules')).json?.places, { on: true, provider: 'osm', company: 'osm', name: null, credit: '© OpenStreetMap contributors' }, 'the pages are told who answers')

  console.log('== landmarks, hotels and real roads')
  r = await ask({ do: 'suggest', typed: TYPED, near: accra })
  same([r.json?.by, asked.length], ['builtin', 0], 'a page opened before the switch, whose guest wasn\'t told: nobody new is asked')
  told = 'osm'
  r = await ask({ do: 'suggest', typed: TYPED, near: accra })
  same(r.json?.places?.map(p => [p.name, p.kind]), [['Zebra Mall', 'landmark'], ['Zebra Mall Hotel', 'hotel']], 'a landmark and a hotel')
  r = await ask({ do: 'locate', id: r.json.places[0].id })
  same([r.json?.place?.name, r.json?.place?.lat, r.json?.place?.town, r.json?.place?.region, r.json?.place?.country], ['Zebra Mall', 5.6212, 'Accra', 'Greater Accra', 'GH'], 'its place, in our words')
  const suggests = calls('/api')
  await ask({ do: 'suggest', typed: '  ZEBRA   mall 7731 ', near: accra })
  same(calls('/api'), suggests, 'typed again, however it is spaced: kept, not asked')
  r = await ask({ do: 'roads', from: accra, to: [LUNCH, WALK, FAR, DRAFT] })
  const table = asked.findLast(u => u.pathname.startsWith('/table'))
  check(r.json?.by === 'osm' && r.json.roads[LUNCH].minutes === 100 && r.json.roads[WALK].minutes === 100 && r.json.roads[FAR].minutes === 130 && !(DRAFT in r.json.roads), `real minutes, the two at one place alike (${r.text})`)
  check(table.pathname === '/table/v1/driving/-0.19,5.6;0.08,6.21;0.633,5.783', `one question, two roads, and the start only to a kilometre (${table.pathname})`)
  const tables = calls('/table')
  await ask({ do: 'roads', from: { lat: 5.6021, lng: -0.1893 }, to: [FAR, LUNCH] })
  same(calls('/table'), tables, 'from the next street: kept, not asked')

  console.log('== near, on the public API (D469)')
  const f2 = async (near) => {
    const j = (await anon('GET', `/api/v1/stays?near=${near}`, undefined, `10.97.0.${++ip}`)).json
    return j?.stays?.find(s => s.slug === 'senchi-f2')?.travel?.minutes ?? null
  }
  const before = asked.length
  const times = [await f2('5.6037,-0.187'), await f2('accra'), await f2('tamale')]
  check(times.every(m => m > 60 && m !== 100) && times[0] === times[1] && asked.length === before, `a spot or a town: our own estimate, and the map server hears nothing (${times.join(', ')} minutes, ${asked.length - before} questions)`)

  console.log('== when it fails, is slow, or a month is used up')
  mode = 'down'
  r = await ask({ do: 'suggest', typed: 'ada foah beach' })
  same([r.status, r.json?.by], [200, 'builtin'], 'down: our own list answers')
  const rested = asked.length
  r = await ask({ do: 'roads', from: { lat: 6.69, lng: -1.62 }, to: [LUNCH] })
  check(r.json?.by === 'builtin' && r.json.roads[LUNCH].minutes > 0 && asked.length === rested, 'and for half a minute it is left alone')
  mode = 'ok'
  check(await askedAgain(), 'then it is asked again')
  mode = 'slow'
  const slowFrom = Date.now()
  r = await ask({ do: 'suggest', typed: 'kumasi zoo' })
  check(r.json?.by === 'builtin' && Date.now() - slowFrom < 4500, `slow: answered in ${Date.now() - slowFrom} ms`)
  mode = 'ok'
  same(Number((await db.query(`SELECT count(*) FROM place_use WHERE provider = 'osm'`)).rows[0].count), 0, 'our own server\'s look-ups aren\'t counted')
  // Google charges, so R39 is counted first; at nought it is never asked, which is as well with a made-up key
  await setTo('rules.places', { provider: 'google' })
  await setTo('rules.r39', { lookups: 0, address: 500 })
  await answersNow('google')
  told = 'google'
  r = await ask({ do: 'suggest', typed: 'zebra crossing' })
  const status = (await admin('GET', '/api/admin/places')).json
  check(r.json?.by === 'builtin' && status.most === 0 && status.used === 0 && status.ready, `nothing left this month: our own list, and nothing counted (${JSON.stringify(status)})`)
  check(/look it up with Google, a map company/.test((await anon('GET', '/privacy')).text), 'the privacy notice names Google')
  const versions = [(await anon('GET', '/api/privacy-periods')).json?.version, (await anon('GET', '/api/themes/lake-day-out')).json?.consentToken?.split('.')[1]]
  check(/^privacy-.*-google$/.test(versions[0]) && versions[0] === versions[1], `as its own version, which a sign-up's page carries too (${versions.join(', ')})`)

  console.log('== on a phone')
  await setTo('rules.places', { provider: 'osm' })
  await answersNow('osm')
  told = 'osm'
  check(await askedAgain(), 'OpenStreetMap again')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, geolocation: { latitude: 5.6712, longitude: -0.0189 }, permissions: ['geolocation'], serviceWorkers: 'block' })
  await ctx.route(/images\.unsplash\.com/, x => x.abort())
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const sent = []
  page.on('request', q => { if (q.url().endsWith('/api/places')) sent.push(q.postDataJSON()) })
  await page.goto(H, { waitUntil: 'networkidle' })
  same(sent.length, 0, 'Home asks nothing before a start is chosen')
  const chip = page.locator('.near-chip')
  const sheet = page.locator('dialog.near-sheet')
  await chip.tap()
  const NEAR_SAYS = /I keep only the area, to about a kilometre, and work out the road from it on my own map server/
  const says = async () => (await sheet.innerText()).replace(/\s+/g, ' ')
  check(NEAR_SAYS.test(await says()), 'under Near me, before any tap: who hears the area (D468)')
  await sheet.locator('#n-type').fill('zebra')
  await sheet.locator('[data-place]').first().waitFor()
  same(await sheet.locator('[data-place] b').allInnerTexts(), ['Zebra Mall', 'Zebra Mall Hotel'], 'typing finds a landmark and a hotel')
  check((await sheet.innerText()).includes('© OpenStreetMap contributors'), 'with its credit')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'places-typed-phone.png') })
  // The first try fails on the way; the same line is tapped again, as the sheet says to
  await page.route('**/api/places', x => x.abort(), { times: 1 })
  await sheet.locator('[data-place]').first().tap()
  await sheet.getByText('I couldn\'t put that place on the road just now').waitFor()
  await sheet.locator('[data-place]').first().tap()
  await sheet.waitFor({ state: 'detached' })
  const card = page.locator('li', { has: page.locator(`a[href="/experiences/${LUNCH}"]`) }).last()
  await card.getByText('about 1 h 40 by road').waitFor({ timeout: 10_000 }).catch(() => {})
  const cardSays = await card.innerText().catch(() => 'no card')
  check((await chip.innerText()).trim() === 'From Zebra Mall' && /about 1 h 40 by road/.test(cardSays), `the chip says it, and the card has the real road (${(await chip.innerText()).trim()}; ${cardSays.replace(/\s+/g, ' ').slice(0, 120)})`)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'places-chosen-phone.png') })
  await chip.tap()
  same(await sheet.locator('.n-stop').last().locator('.font-bold').innerText(), 'You, at Zebra Mall', 'the road in the sheet starts at it')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'places-road-phone.png') })
  sent.length = 0
  const asksRoad = () => page.waitForRequest(q => q.url().endsWith('/api/places') && q.postDataJSON().do === 'roads', { timeout: 10_000 }).catch(() => null)
  check(NEAR_SAYS.test(await says()), 'and beside it once a place is chosen')
  let road = asksRoad()
  await sheet.getByRole('button', { name: 'Near me' }).tap()
  await page.waitForFunction(() => document.querySelector('.near-chip')?.innerText.includes('Near Tema'))
  await road
  await sheet.locator('#n-type').fill('GA-183-8164')
  await sheet.getByText('I can\'t read a GhanaPost GPS address yet').waitFor()
  check(sent.length > 0 && sent.at(-1).typed === 'GA-183-8164' && sent.at(-1).near === null, `but what is typed after it goes without where they are (${JSON.stringify(sent.at(-1))})`)
  same(sent.filter(q => q.do !== 'suggest').map(q => [q.do, q.from, q.told]), [['roads', { lat: 5.67, lng: -0.02 }, 'osm']], 'Near me asked for the road once, from about a kilometre (D468)')
  await page.reload({ waitUntil: 'networkidle' })
  same((await chip.innerText()).trim(), 'Near Tema', 'kept after a reload')
  // Kept from under another company, or from before there was one: the guest was told of neither
  for (const told of ['google', undefined]) {
    await page.evaluate(([k, t]) => localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), told: t })), ['senchi:near-from', told])
    sent.length = 0
    await page.reload({ waitUntil: 'networkidle' })
    check((await chip.innerText()).trim() === 'Near Tema' && sent.length === 0, `kept with ${told ?? 'no company'} named: still Near Tema, and nothing is sent (${JSON.stringify(sent)})`)
  }
  await chip.tap()
  await sheet.getByRole('button', { name: 'Set it on the map' }).tap()
  check(/to about a kilometre, and work out the road from it on my own map server/.test(await sheet.innerText()), 'the map says who hears the area before Use this place')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'places-map-phone.png') })
  road = asksRoad()
  await sheet.getByRole('button', { name: 'Use this place' }).tap()
  await road
  same(sent.map(q => [q.do, q.from]), [['roads', { lat: 5.67, lng: -0.02 }]], 'and then the road is asked for')
  await setTo('rules.places', { provider: 'google' })
  await answersNow('google')
  await page.evaluate(k => localStorage.removeItem(k), 'senchi:near-from')
  await page.reload({ waitUntil: 'networkidle' })
  await chip.tap()
  const named = await says()
  check(/look up the road from it with Google\./.test(named) && /also looked up with Google, and so is the road from a place you choose/.test(named), 'with Google chosen, the sheet names Google at both')
  // A trial tap waits for the sheet to stop moving
  await sheet.getByRole('button', { name: 'Near me' }).tap({ trial: true })
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'places-google-phone.png') })
  // Where they are going is never sent, whoever is chosen (D470)
  await page.evaluate(() => localStorage.clear())
  sent.length = 0
  await page.goto(`${H}/stays`, { waitUntil: 'networkidle' })
  await page.locator('[data-when-who]').tap()
  await page.locator('[data-elsewhere]').tap()
  const going = page.locator('#ww-place')
  await going.fill('zebra')
  await page.getByText('I don\'t know that place yet').waitFor()
  check(await page.locator('[data-place]').count() === 0 && !/Google/.test(await page.locator('dialog.slide-sheet').innerText()), 'where they are going is looked for in our own list only, and no company is named')
  await going.fill('kumas')
  await page.locator('[data-found]').first().tap()
  await page.locator('dialog.slide-sheet .use').tap()
  await page.locator('[data-nowhere]').waitFor()
  await page.goto(H, { waitUntil: 'networkidle' })
  await page.locator('#exp-heading', { hasText: 'Closest to Kumasi' }).waitFor()
  same(sent, [], 'and neither the words nor the place is sent, on the Stays door or Home')
  same(errors, [], 'no script error')

  console.log('== what is past its time goes at night')
  const hash = n => String(n).repeat(64)
  await db.query(`INSERT INTO place_answer (provider, kind, key, answer, expires_at) VALUES ('google', 'locate', $1, '{}', now() - interval '1 minute'), ('google', 'locate', $2, '{}', now() + interval '1 day'), ('osm', 'suggest', $3, '[]', null)`, [hash(1), hash(2), hash(3)])
  await runJob(db, boss, 'places.keep')
  same((await db.query('SELECT key FROM place_answer WHERE key = ANY($1) ORDER BY key', [[hash(1), hash(2), hash(3)]])).rows.map(x => x.key[0]), ['2', '3'], 'Google\'s past place is deleted, the others stay')

  console.log('== nothing that shouldn\'t be anywhere is')
  const pages = await Promise.all(['/', '/privacy', '/api/planner-rules', '/api/version'].map(async p => (await anon('GET', p)).text))
  check(!pages.some(t => SECRETS.some(s => t.includes(s)) || t.includes('localhost:4020')), 'no key and no map server\'s address in a page')
  const built = []
  const walk = d => readdirSync(d).forEach((n) => { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(m?js|json|html)$/.test(n)) built.push(p) })
  if (existsSync('.output')) walk('.output')
  check(built.length > 100 && !built.some(f => SECRETS.some(s => readFileSync(f, 'utf8').includes(s))), `nor in the ${built.length} files of the build`)
  const kept = JSON.stringify((await db.query('SELECT key FROM place_answer')).rows) + JSON.stringify((await db.query(`SELECT facts, subject_id FROM activity_event WHERE action LIKE 'places.%'`)).rows)
  check(kept.length > 60 && !/zebra|mall|kumasi/i.test(kept), `what was typed is in no key and no event (${kept.slice(-120)})`)
  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(log.includes('[places] osm: failed 500') && log.includes('[places] osm: timeout'), 'the server\'s log says a company failed, and the code')
    check(![TYPED, 'zebra', 'kumasi zoo', '5.6037', '-0.19,5.6', '5.6712', '5.67,', '"lat":5.67', ...SECRETS].some(s => log.toLowerCase().includes(s)), 'and never what was typed, a place or a key')
  }
}
catch (e) {
  check(false, `stopped: ${e.stack}`)
}
finally {
  await browser?.close()
  osm.close()
  await boss.stop({ graceful: false })
  await db.query('DELETE FROM product WHERE slug = ANY($1)', [[LUNCH, WALK, FAR, DRAFT]])
  await db.query(`DELETE FROM platform_setting WHERE key IN ('rules.places', 'rules.r39')`)
  for (const s of settingsWere) await db.query('INSERT INTO platform_setting SELECT * FROM jsonb_populate_record(null::platform_setting, $1)', [s])
  // The server remembers a setting for a while: the next check must not meet this one's map company
  await answersNow(settingsWere.find(s => s.key === 'rules.places')?.value?.provider ?? 'builtin')
  await db.query(`DELETE FROM setting_change WHERE key = 'rules.places' AND reason = 'Places check'`)
  await forget()
  await db.query('DELETE FROM place_use')
  for (const u of useWas) await db.query('INSERT INTO place_use SELECT * FROM jsonb_populate_record(null::place_use, $1)', [{ ...u, month: u.month.toLocaleDateString('en-CA') }])
  if (twoStepWas !== null) await db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmail, twoStepWas])
  await db.end()
}
console.log(failures.length ? `\n${failures.length} place checks failed` : '\nAll place checks passed')
process.exit(failures.length ? 1 : 0)
