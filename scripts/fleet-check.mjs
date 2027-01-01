#!/usr/bin/env node
/**
 * Cars for hire, end to end (#1118, D527, D528):
 *
 * - a partner's owner adds a car: each wrong answer is named beside its box,
 *   a plate once on a list, and one way of pricing (two at once is refused);
 * - it can't go until 82Brands has said yes and read its papers; the yes
 *   needs two-step sign-in and the version read;
 * - a new plate sends a partner's papers back to be read; one hired only
 *   without a driver waits for the insurer;
 * - a ride sold "as many as on its list" has as many places as cars that can
 *   go: fewer when one is off the road or a paper ran out, off sale at none;
 * - a new price waits for 82Brands while guests keep the old one;
 * - a host's own car needs no yes, and a price guests are sold asks for
 *   two-step sign-in and a reason;
 * - a team member reads and changes nothing; nobody outside reads a plate:
 *   not on a guest's page, in the public API, the event log or the server's log;
 * - the two lists: an area a car is priced by stays, and an old version is refused;
 * - on a phone: a car added by hand and its price changed from by the day to by
 *   distance, one form at a time; axe at both widths.
 *
 * Usage: SERVER_LOG=server.log node scripts/fleet-check.mjs http://localhost:3000
 * SHOTS=<folder> keeps pictures. Needs the smoke test's environment, Chrome and
 * the catalogue seeds. Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { checker, inDays, person, runJob, savePrice, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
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
const one = async (q, v = []) => (await db.query(q, v)).rows[0]
const s = randomUUID().slice(0, 6)
const adminEmail = adminEmails.split(',')[0].trim()
const PSLUG = `fleet-partner-${s}`, RIDE = `fleet-ride-${s}`
const admin = person(H), owner = person(H), member = person(H), anon = person(H)
/** Plates only this check uses, so one found anywhere is ours */
const digits = String(1000 + Math.floor(Math.random() * 8999))
const PLATES = ['GT', 'GW', 'GE', 'GN', 'GR', 'GC'].map(r => `${r} ${digits}-20`)
const day = { mode: 'day', area: 'Accra', insidePesewas: 90_000, outsidePesewas: 160_000, driver: 'always', driverPesewas: null }
const dearer = { ...day, insidePesewas: 110_000 }
const car = (plate, o = {}) => ({ type: 'car', seats: 4, make: 'Toyota', model: 'Corolla', year: 2019, colour: 'Silver', plate, airCon: true, bigBags: 2, childSeats: 1, price: day, ...o })
const made = { users: [], cars: [] }
let browser, twoStepWas = null, boss
const V = `/api/org/vehicles`
const at = `?slug=${PSLUG}`
const twoStep = on => db.query('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, on])

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword }, '10.99.0.1')
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await one('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail])).was
  await twoStep(false)
  const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`)).id
  made.org = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_partner, joined_as) VALUES ($1, $2, $3, true, 'partner')`, [made.org, `Fleet partner ${s}`, PSLUG])
  const deal = randomUUID()
  await db.query(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES ($1, $2, $3, 'net_rate')`, [deal, host, made.org])
  await db.query(`INSERT INTO partner_profile (id, organization_id, partner_type) VALUES (gen_random_uuid(), $1, 'driver')`, [made.org])
  for (const [who, role, n] of [[owner, 'owner', 2], [member, 'member', 3]]) {
    const [email, password] = [`fleet-${role}-${s}@example.com`, `Fl-${s}-Passw0rd!`]
    r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Fleet ${role}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const id = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).id
    made.users.push(id)
    await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, $3, now())`, [made.org, id, role])
    r = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.99.0.${n}`)
    if (r.status !== 200) throw new Error(`sign-in as ${role} returned ${r.status}`)
  }
  const add = async (body, who = owner, q = at) => { const x = await who('POST', V + q, body); if (x.json?.id) made.cars.push(x.json.id); return x }
  const list = async (who = owner, q = at) => (await who('GET', V + q)).json
  const carOf = async id => (await list()).cars.find(c => c.id === id)

  console.log('== an owner adds a car')
  r = await anon('GET', V + at); check(r.status === 401, `signed out → 401 (got ${r.status})`)
  r = await member('POST', V + at, car(PLATES[0])); check(r.status === 403, `a team member adds one → 403 (got ${r.status})`)
  r = await add(car('not a plate', { seats: 0, year: 1960, make: '', price: { ...day, insidePesewas: null, outsidePesewas: null } }))
  const fields = (r.json?.data?.problems ?? []).map(p => p.field).sort().join(' ')
  check(r.status === 422 && fields === 'make plate price seats year', `five wrong answers, each named (got ${r.status} ${fields})`)
  r = await add(car(PLATES[0], { price: { ...day, kmPesewas: 900 } })); check(r.status === 400, `priced by the day and by distance at once → 400 (got ${r.status})`)
  r = await add(car(PLATES[0], { price: { ...day, area: 'Atlantis' } })); check(r.status === 422 && r.json?.data?.problems?.[0]?.field === 'price', `an area that isn't on the list → 422 (got ${r.status})`)
  r = await add(car(PLATES[0].toLowerCase())); const a = r.json?.id
  check(r.status === 201 || r.status === 200, `a car with everything right is on the list (got ${r.status} ${r.text.slice(0, 160)})`)
  r = await add(car(PLATES[0].replace(' ', '-'))); check(r.status === 409 && !r.json?.id, `the same plate written another way → 409 (got ${r.status})`)
  const b = (await add(car(PLATES[1]))).json?.id
  let l = await list()
  check(l.cars.length === 2 && l.choices.length === 1 && l.choices[0].cars.length === 2 && l.choices[0].free === 0, `two alike are one choice, and neither can go yet (got ${JSON.stringify(l.choices.map(c => [c.cars.length, c.free]))})`)
  check((await member('GET', V + at)).status === 200 && (await list(member)).canEdit === false, 'a team member reads the list and can\'t change it')

  console.log('== its papers, and 82Brands\' yes')
  const fileFor = async () => { const id = randomUUID(); await db.query(`INSERT INTO file (id, organization_id, original_name, file_name, mime_type, file_type, size, path, storage_provider) VALUES ($1, $2, 'paper.pdf', 'p.pdf', 'application/pdf', 'application', 5, $3, 'local')`, [id, made.org, `org/${made.org}/fc/${id}.pdf`]); return id }
  const paper = async (id, kind, expiresOn = inDays(200)) => owner('POST', `${V}/${id}/papers${at}`, { kind, expiresOn, fileId: await fileFor() })
  r = await paper(a, 'insurance', inDays(-1)); check(r.status === 400, `a paper that has already run out → 400 (got ${r.status})`)
  for (const id of [a, b]) for (const kind of ['insurance', 'roadworthy']) { r = await paper(id, kind); if (r.status >= 300) check(false, `add ${kind} (got ${r.status} ${r.text.slice(0, 160)})`) }
  check((await carOf(a)).goes.ok === false, 'with its papers in but nobody\'s yes it still can\'t go')
  const waiting = async () => (await admin('GET', '/api/admin/vehicles')).json.owners.find(o => o.id === made.org)
  let w = await waiting()
  check(w?.cars.length === 2 && w.cars[0].papers.length === 2, `82Brands sees both cars and their papers (got ${w?.cars.length})`)
  const say = (cars, o) => admin('POST', '/api/admin/vehicles/answer', { cars: cars.map(c => ({ id: c.id, seenAt: c.seenAt })), yes: true, ...o })
  r = await say(w.cars); check(r.status === 403, `yes without two-step sign-in → 403 (got ${r.status})`)
  await twoStep(true)
  r = await say([{ ...w.cars[0], seenAt: '2020-01-01T00:00:00.000Z' }]); check(r.status === 409, `yes to a version nobody read → 409 (got ${r.status})`)
  r = await say(w.cars); check(r.status === 200 && r.json.answered === 2, `yes to both at once (got ${r.status} ${r.text.slice(0, 120)})`)
  check((await carOf(a)).goes.why === 'paper_unchecked', `and it waits for its papers to be read (got ${(await carOf(a)).goes.why})`)
  for (const p of w.cars.flatMap(c => c.papers)) { r = await admin('POST', `/api/admin/vehicles/papers/${p.id}`, { ok: true, expiresOn: p.expiresOn, plate: w.cars.find(c => c.papers.includes(p)).plate }); if (r.status !== 200) check(false, `paper checked (got ${r.status} ${r.text.slice(0, 120)})`) }
  check((await carOf(a)).goes.ok && (await carOf(b)).goes.ok, 'with a yes and good papers, both can go')
  const c3 = (await add(car(PLATES[2]))).json.id
  r = await paper(c3, 'insurance')
  const back = (await carOf(c3)).papers[0]
  r = await admin('POST', `/api/admin/vehicles/papers/${back.id}`, { ok: false, note: 'The photo is cut off', plate: PLATES[2] })
  check(r.status === 200 && (await carOf(c3)).papers[0].note === 'The photo is cut off', `a paper sent back says why to its owner (got ${r.status})`)

  console.log('== a ride sold from the list')
  made.ride = (await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on, rate_is_estimate, vehicle)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'transfer', 'Fleet check ride', 'car', 60000, 4, 'on_request', 'draft', true, true, current_date, false, 'car') RETURNING id`, [host, made.org, deal, RIDE])).id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{}', 9, current_date)`, [host, made.ride])
  // A day given places of its own before the ride follows the list
  await db.query(`INSERT INTO schedule_exception (id, organization_id, product_id, on_date, closed, capacity) VALUES (gen_random_uuid(), $1, $2, $3, false, 7)`, [host, made.ride, inDays(40)])
  const P = `/api/host/senchi/products/${made.ride}`
  const places = async () => (await one('SELECT capacity_per_slot AS n FROM schedule_rule WHERE product_id = $1', [made.ride])).n
  const status = async () => (await one('SELECT status FROM product WHERE id = $1', [made.ride])).status
  r = await savePrice(admin, P, { fromFleet: true, status: 'published' })
  check(r.status === 200 && await places() === 2 && await status() === 'published', `it goes on sale with a place for each car that can go: 2, not the 9 typed (got ${r.status} ${await places()} ${await status()} ${r.status === 200 ? '' : JSON.stringify(r.json?.data)})`)
  check((await one('SELECT count(*)::int AS n FROM schedule_exception WHERE product_id = $1', [made.ride])).n === 0, 'a day that had 7 places of its own follows the list too')
  r = await admin('POST', `${P}/exceptions`, { onDate: inDays(41), closed: false, capacity: 7, note: null }); check(r.status === 400, `and can't be given its own again → 400 (got ${r.status})`)
  const change = async (id, body, who = owner, q = at) => who('PATCH', `${V}/${id}${q}`, { ...body, seenAt: (await who('GET', `${V}/${id}${q}`)).json?.car?.seenAt ?? new Date().toISOString() })
  r = await change(b, { offRoad: true }); check(r.status === 200 && await places() === 1, `one off the road: 1 place (got ${r.status} ${await places()})`)
  r = await change(b, { offRoad: false }); check(await places() === 2, `back on it: 2 (got ${await places()})`)
  r = await owner('PATCH', `${V}/${b}${at}`, { offRoad: true, seenAt: '2020-01-01T00:00:00.000Z' }); check(r.status === 409, `a change from an old page → 409 (got ${r.status})`)
  r = await change(b, { car: car(PLATES[1], { price: { ...day, driver: 'never' } }) })
  const alone = (await waiting()).cars.find(c => c.id === b)
  r = await say([alone], { reason: 'Hired without a driver' })
  check((await carOf(b)).goes.why === 'self_drive' && await places() === 1, `a car hired only without a driver waits for the insurer, and takes its place away (got ${(await carOf(b)).goes.why} ${await places()})`)
  await change(b, { car: car(PLATES[1]) })
  await say([(await waiting()).cars.find(c => c.id === b)], { reason: 'With a driver again' })
  check(await places() === 2, `with a driver again: 2 (got ${await places()})`)
  boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
  boss.on('error', () => {})
  await boss.start()
  await db.query(`UPDATE vehicle_paper SET expires_on = current_date - 1 WHERE vehicle_id = $1 AND kind = 'roadworthy'`, [b])
  await runJob(db, boss, 'catalogue.fleet')
  check(await places() === 1 && (await carOf(b)).goes.why === 'paper_out', `a roadworthy certificate that ran out yesterday: gone by the morning (${await places()} ${(await carOf(b)).goes.why})`)
  r = await change(a, { offRoad: true })
  check(await status() === 'unpublished', `with no car left it comes off sale (got ${await status()})`)
  r = await savePrice(admin, P, { status: 'published' }); check(r.status === 422 && /No car/.test(r.text), `and can't go back on until one can (got ${r.status})`)
  await change(a, { offRoad: false })
  check(await status() === 'unpublished', 'a car back on the road never puts it on sale by itself')

  console.log('== a new price waits; guests keep the old one')
  const asIs = (await carOf(a))
  r = await change(a, { car: car(PLATES[0], { price: dearer }) })
  check(r.status === 200 && r.json.waits === true, `a new price is asked for (got ${r.status} ${r.text.slice(0, 120)})`)
  let now = await carOf(a)
  check(now.price.insidePesewas === asIs.price.insidePesewas && now.asked?.price.insidePesewas === 110_000 && now.goes.ok, 'the old price stands and the car still goes')
  w = (await waiting()).cars.find(c => c.id === a)
  r = await say([w], { reason: '' }); check(r.status === 400, `taken without a reason → 400 (got ${r.status})`)
  r = await say([w], { yes: false, note: 'Higher than we agreed' }); now = await carOf(a)
  check(r.status === 200 && !now.asked && now.askedNote === 'Higher than we agreed' && now.price.insidePesewas === 90_000, `not taken: the old one stays and its owner reads why (got ${r.status})`)
  await change(a, { car: car(PLATES[0], { price: dearer }) })
  w = (await waiting()).cars.find(c => c.id === a)
  r = await say([w], { reason: 'Diesel went up' }); now = (await owner('GET', `${V}/${a}${at}`)).json
  check(r.status === 200 && now.car.price.insidePesewas === 110_000 && now.history.some(h => h.reason === 'Diesel went up'), `taken: the new price, with who and why in its history (got ${r.status})`)
  check(!(await waiting())?.cars.some(c => c.id === a), 'and it waits for nothing')
  r = await change(a, { car: car(PLATES[0], { price: dearer, colour: 'Grey' }) }); check(r.status === 200 && r.json.waits === false, `a new colour needs no yes (got ${r.status} ${r.json?.waits})`)
  check((await carOf(a)).askedNote === null, 'the note about the old ask is gone')

  r = await change(a, { car: car(PLATES[0], { price: dearer, colour: 'Grey', seats: 7, childSeats: 5 }) }); check(r.status === 200 && r.json.waits, `more seats with more children's seats is asked for, not an error (got ${r.status} ${r.text.slice(0, 100)})`)
  r = await change(a, { car: car(PLATES[0], { price: dearer, colour: 'Grey', seats: 2, childSeats: 5 }) }); check(r.status === 422 && r.json.data.problems[0].field === 'childSeats', `more children's seats than seats is named (got ${r.status})`)
  r = await change(a, { car: car(PLATES[0], { price: dearer, colour: 'Grey' }) }); check((await carOf(a)).asked === null, 'asked back to what it was: nothing waits')

  console.log('== a new plate')
  const NEW = `GR ${digits}-AD`
  r = await change(a, { car: car(NEW, { price: dearer, colour: 'Grey' }) })
  now = await carOf(a)
  check(r.status === 200 && now.plate === NEW && now.goes.why === 'paper_unchecked', `its papers go back to be read, and it can't go until then (got ${r.status} ${now.goes.why})`)
  const again = (await waiting()).cars.find(c => c.id === a)
  r = await admin('POST', `/api/admin/vehicles/papers/${again.papers[0].id}`, { ok: true, expiresOn: again.papers[0].expiresOn, plate: PLATES[0] }); check(r.status === 409, `a paper read against the old plate → 409 (got ${r.status})`)
  for (const p of again.papers) await admin('POST', `/api/admin/vehicles/papers/${p.id}`, { ok: true, expiresOn: p.expiresOn, plate: NEW })
  check((await carOf(a)).goes.ok, 'read again, it can go')
  await change(a, { car: car(PLATES[0], { price: dearer, colour: 'Grey' }) })
  await db.query('UPDATE organization SET is_host = true WHERE id = $1', [made.org])
  check((await waiting())?.cars.some(c => c.id === a), 'its owner becomes a host meanwhile: what it was waiting for still waits for 82Brands')
  await db.query('UPDATE organization SET is_host = false WHERE id = $1', [made.org])
  for (const p of again.papers) await admin('POST', `/api/admin/vehicles/papers/${p.id}`, { ok: true, expiresOn: p.expiresOn, plate: PLATES[0] })

  console.log('== a host\'s own car')
  const SN = '?slug=senchi'
  r = await add(car(PLATES[3]), admin, SN); const h = r.json?.id
  let own = (await admin('GET', `${V}/${h}${SN}`)).json
  check(own?.car?.cleared === true && own.ownYes === true, `needs no yes from 82Brands (got ${r.status} ${own?.car?.cleared})`)
  await twoStep(false)
  r = await change(h, { car: car(PLATES[3], { price: dearer }), reason: 'Diesel went up' }, admin, SN); check(r.status === 403, `its price without two-step sign-in → 403 (got ${r.status})`)
  await twoStep(true)
  r = await change(h, { car: car(PLATES[3], { price: dearer }) }, admin, SN); check(r.status === 400, `its price without a reason → 400 (got ${r.status})`)
  r = await change(h, { car: car(PLATES[3], { price: dearer }), reason: 'Diesel went up' }, admin, SN); check(r.status === 200 && r.json.waits === false, `with both it changes at once (got ${r.status})`)
  check(!(await admin('GET', '/api/admin/vehicles')).text.includes(PLATES[3]), 'and 82Brands is asked nothing')

  console.log('== 82Brands\' lists')
  const areas = (await admin('GET', '/api/admin/fleet/areas')).json
  const without = structuredClone(areas.value); without.GH.cities = without.GH.cities.filter(c => c !== 'Accra')
  r = await admin('PUT', '/api/admin/fleet/areas', { value: without, reason: 'A check', basedOn: areas.updatedAt }); check(r.status === 409 && /Accra/.test(r.text), `an area a car is priced by stays (got ${r.status})`)
  r = await admin('PUT', '/api/admin/fleet/areas', { value: areas.value, reason: 'A check', basedOn: '2020-01-01T00:00:00.000Z' }); check(r.status === 409, `an old version → 409 (got ${r.status})`)
  const types = (await admin('GET', '/api/admin/fleet/types')).json
  r = await admin('PUT', '/api/admin/fleet/types', { value: types.value.filter(t => t.key !== 'car'), reason: 'A check', basedOn: types.updatedAt }); check(r.status === 409, `a type some car is stays (got ${r.status})`)

  console.log('== a photo')
  const jpg = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#8fa3b0' } }).jpeg().toBuffer()
  const form = new FormData(); form.append('file', new Blob([jpg], { type: 'image/jpeg' }), 'car.jpg')
  const got = await owner.form(`${V}/${a}/photos${at}`, form)
  const photo = (await carOf(a)).photos[0]
  check(got < 300 && photo, `a photo is on the car (got ${got})`)
  check((await owner('GET', `${V}/${a}/photos/${photo}${at}`)).status === 200 && (await anon('GET', `${V}/${a}/photos/${photo}${at}`)).status === 401, 'its owner sees it, nobody signed out does')

  console.log('== on a phone and a laptop')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  const as = async (who, size) => {
    const phone = size === 'phone'
    const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' })
    await ctx.addCookies(who.cookies().split('; ').map(kv => ({ name: kv.slice(0, kv.indexOf('=')), value: kv.slice(kv.indexOf('=') + 1), url: H })))
    return ctx
  }
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false }) }
  const axe = async (p, label) => { const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze(); check(!violations.length, `axe: ${label} (${violations.map(v => `${v.id}: ${v.nodes[0]?.target}`).join(' | ') || 'no problems'})`) }
  const fits = async (p, label) => check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${label} doesn't scroll sideways`)
  for (const size of ['phone', 'laptop']) {
    const errors = []
    let ctx = await as(owner, size)
    let p = await ctx.newPage()
    p.on('pageerror', e => errors.push(e.message))
    await p.goto(`${H}/admin/${PSLUG}/cars`, { waitUntil: 'networkidle' })
    check(await p.locator('html').getAttribute('data-mode') === 'partner', `${size}: partner colours`)
    await axe(p, `the list, ${size}`); await fits(p, `the list, ${size}`); await shot(p, `cars-${size}`)
    await p.goto(`${H}/admin/${PSLUG}/cars/${a}`, { waitUntil: 'networkidle' })
    check(!(await p.title()).includes(digits), 'the plate isn\'t in the tab\'s name')
    await axe(p, `a car, ${size}`); await fits(p, `a car, ${size}`); await shot(p, `car-${size}`)
    if (size === 'phone') {
      await p.goto(`${H}/admin/${PSLUG}/cars/new`, { waitUntil: 'networkidle' })
      await axe(p, 'a new car'); await shot(p, 'new-1-phone')
      await p.getByRole('button', { name: 'Next: its price' }).click()
      check(await p.getByText('Say who made it, such as Toyota.').isVisible(), 'what is missing is said beside its box')
      await p.getByRole('group', { name: 'What is it?' }).locator('label', { hasText: 'Minibus' }).click()
      await p.getByLabel('Seats for guests').fill('14')
      for (const [label, words] of [['Make', 'Toyota'], ['Model', 'Hiace'], ['Year', '2018'], ['Colour', 'White'], ['Number plate', PLATES[4]]]) await p.getByLabel(label, { exact: true }).fill(words)
      await p.getByRole('button', { name: 'Next: its price' }).click()
      const pick = async (label, option) => { await p.getByLabel(label).click(); await p.getByRole('option', { name: option, exact: true }).click(); await p.getByRole('listbox').waitFor({ state: 'hidden' }) }
      await p.getByLabel('Which area?').waitFor()
      check(await p.getByLabel('A kilometre').count() === 0, 'by the day: no box for a kilometre')
      await pick('Which area?', 'Kumasi')
      await p.getByLabel('A day in Kumasi').fill('1,500')
      await p.getByLabel('A day outside it').fill('2200')
      await p.getByRole('group', { name: 'Does it come with a driver?' }).locator('label', { hasText: 'Optional' }).click()
      await p.getByLabel('A driver adds, a day').fill('200')
      check(/What you'd be paid/.test(await p.locator('#car-form').innerText()) && /The guest pays for fuel\./.test(await p.locator('#car-form').innerText()), 'what they\'d be paid, and who pays for fuel, are beside the price')
      await axe(p, 'by the day'); await shot(p, 'new-2-by-day-phone')
      await pick('How do you price this car?', 'By distance')
      check(await p.getByLabel('Which area?').count() === 0 && await p.getByLabel('A kilometre').count() === 1, 'by distance: only its own two boxes')
      await p.getByLabel('A kilometre').fill('12')
      await p.getByLabel('Least for a trip').fill('250')
      await axe(p, 'by distance'); await shot(p, 'new-3-by-distance-phone')
      await p.getByRole('button', { name: 'Save this car' }).click()
      await p.waitForURL(u => /\/cars\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 15_000 })
      const saved = await one(`SELECT id, seats, price FROM vehicle WHERE organization_id = $1 AND plate = $2`, [made.org, PLATES[4]])
      if (saved) made.cars.push(saved.id)
      check(saved?.seats === 14 && JSON.stringify(Object.entries(saved.price).sort()) === JSON.stringify([['kmPesewas', 1200], ['leastPesewas', 25000], ['mode', 'km']]), `saved by distance, with nothing of the other way (got ${JSON.stringify(saved?.price)})`)
      await p.getByRole('switch', { name: 'On the road' }).click()
      const off = await waitFor(() => one('SELECT off_road_since AS t FROM vehicle WHERE id = $1', [saved?.id]), x => !!x?.t, { ceilingMs: 10_000 })
      check(!!off?.t, 'one tap takes it off the road')
    }
    await ctx.close()
    ctx = await as(admin, size)
    p = await ctx.newPage()
    p.on('pageerror', e => errors.push(e.message))
    await p.goto(`${H}/admin/82brands/system/fleet`, { waitUntil: 'networkidle' })
    check(await p.getByText(PLATES[4]).first().isVisible(), `${size}: the new car waits in System`)
    await axe(p, `System, ${size}`); await fits(p, `System, ${size}`); await shot(p, `system-${size}`)
    await p.goto(`${H}/admin/senchi/catalogue/products/${made.ride}`, { waitUntil: 'networkidle' })
    const box = p.getByLabel(/^As many as Fleet partner/)
    check(await box.isChecked(), `${size}: the ride's page says it follows the list`)
    await box.scrollIntoViewIfNeeded(); await shot(p, `ride-${size}`)
    check(!errors.length, `${size}: no page errors (${errors[0] ?? ''})`)
    await ctx.close()
  }

  console.log('== the plate stays with its owner and 82Brands')
  r = await owner('DELETE', `${V}/${b}${at}`); check(r.status === 200 && (await one('SELECT retired_at FROM vehicle WHERE id = $1', [b])).retired_at, `one they no longer have is off the list and kept (got ${r.status})`)
  r = await add(car(PLATES[1])); check(r.status < 300, `and its plate can be used again (got ${r.status})`)
  await twoStep(true)
  const waits = (await waiting()).cars.filter(c => !c.cleared && c.price)
  await say(waits)
  r = await savePrice(admin, P, { status: 'published' })
  check(r.status === 200, `the ride is on sale again (got ${r.status} ${r.status === 200 ? '' : r.text.slice(0, 160)})`)
  for (const [path, seen] of [[`/experiences/${RIDE}`, 'Fleet check ride'], [`/api/v1/experiences/${RIDE}`, 'Fleet check ride'], ['/api/v1/experiences', RIDE], [`/api/experiences/${RIDE}`, 'Fleet check ride']]) {
    const page = await waitFor(() => anon('GET', path), x => x.status === 200 && x.text.includes(seen), { ceilingMs: 15_000 })
    check(page.status === 200 && page.text.includes(seen) && !page.text.includes(`${digits}-`), `${path.replace(RIDE, ':ride')} has the ride and no plate (got ${page.status})`)
  }
  const events = await one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE e::text LIKE $1)::int AS plates FROM activity_event e WHERE organization_id = $2 OR subject_id = ANY($3)`, [`%${digits}-20%`, made.org, made.cars])
  check(events.n > 10 && events.plates === 0, `what happened is written down, with no plate in it (${events.n} events, ${events.plates} with a plate)`)
  if (SERVER_LOG) { const log = readFileSync(SERVER_LOG, 'utf8'); check(!log.includes(`${digits}-20`), 'no plate in the server\'s log') }
}
catch (e) { check(false, `stopped: ${e.stack?.split('\n').slice(0, 3).join(' ') ?? e}`) }
finally {
  await browser?.close()
  await boss?.stop({ graceful: false }).catch(() => {})
  if (made.ride) { for (const t of ['slot', 'schedule_rule', 'schedule_exception']) await db.query(`DELETE FROM ${t} WHERE product_id = $1`, [made.ride]); await db.query('DELETE FROM product WHERE id = $1', [made.ride]) }
  for (const id of made.cars) { await db.query(`DELETE FROM setting_change WHERE key = $1`, [`vehicle.price@${id}`]); await db.query('DELETE FROM vehicle WHERE id = $1', [id]) }
  if (made.users.length) await db.query('DELETE FROM session WHERE user_id = ANY($1)', [made.users])
  if (made.org) await db.query('DELETE FROM file WHERE organization_id = $1', [made.org])
  if (made.org) await db.query('DELETE FROM organization WHERE id = $1', [made.org])
  for (const id of made.users) await db.query('DELETE FROM "user" WHERE id = $1', [id])
  if (twoStepWas !== null) await twoStep(twoStepWas)
  await db.end()
}
console.log(failures.length ? `\n${failures.length} FAILED\n${failures.map(f => `- ${f}`).join('\n')}` : '\nAll good')
process.exit(failures.length ? 1 : 0)
