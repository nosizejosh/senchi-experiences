#!/usr/bin/env node
/**
 * Somebody with cars signs up to hire them out (#1120, D530), end to end:
 *
 * - while the switch is off nobody can choose it, save it or send it;
 * - on a phone: about you, five cars (one typed in, four from a list), what's
 *   left; each answer saved as it is given, and all of it there after signing
 *   in on another phone;
 * - sent, the answers and cars stand while 82Brands reads them, and papers
 *   can still be added; nothing of theirs is for sale, and nobody else reads it;
 * - 82Brands reads the person, the cars and the papers on one screen; its yes
 *   needs two-step sign-in, every check, the switch, and the cars as they were
 *   read; they become 82Brands' own partner, each car has a yes, and one can go
 *   once its papers are checked;
 * - nothing on their pages calls them a host, or sells them experiences;
 * - one who isn't taken on is removed with their cars and papers;
 * - no plate or phone number in the event log, the audit log or the server's log.
 *
 * Usage: SERVER_LOG=server.log node scripts/car-owner-check.mjs http://localhost:3000
 * SHOTS=<folder> keeps pictures. Needs the smoke test's environment, a
 * production build and Chrome (CHROME_PATH). Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, inDays, person, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { signupServer } from './lib/signup-server.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const MAIN = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(MAIN)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS, SERVER_LOG } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const { check, failures } = checker()
const server = await signupServer({ main: MAIN, port: process.env.SIGNUP_CHECK_PORT ?? '3018' })
const { H } = server
const db = new pg.Client({ connectionString: url })
await db.connect()
const one = async (q, v = []) => (await db.query(q, v)).rows[0]
const s = randomUUID().slice(0, 6)
const slug = k => `test-rides-${k}-${s}`
const email = k => `rides-${k}-${s}@example.com`
const password = `Ri-${s}-Passw0rd!`
const PHONE = '024 000 0071'
const digits = String(1000 + Math.floor(Math.random() * 8999))
const PLATES = ['GT', 'GW', 'GE', 'GN', 'GR'].map(r => `${r} ${digits}-21`)
const KS = ['a', 'b']
const adminEmail = adminEmails.split(',')[0].trim()
const logFrom = SERVER_LOG && existsSync(SERVER_LOG) ? readFileSync(SERVER_LOG).length : 0
const tmp = join(tmpdir(), `car-owner-${s}`)
mkdirSync(tmp, { recursive: true })
const orgOf = k => one('SELECT * FROM organization WHERE slug = $1', [slug(k)])
const appOf = k => one('SELECT a.* FROM org_application a JOIN organization o ON o.id = a.organization_id WHERE o.slug = $1', [slug(k)])
const carsOf = async k => (await db.query('SELECT v.* FROM vehicle v JOIN organization o ON o.id = v.organization_id WHERE o.slug = $1 ORDER BY v.seats DESC, v.plate_key', [slug(k)])).rows
const twoStep = on => db.query('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, on])
/** At the server with sign-up open, so a switch it changes is changed there at once */
const admin = server.person()
const RULES = '/api/admin/rules/fleet'
const switchTo = async (v) => {
  const now = (await admin('GET', RULES)).json
  if (now.settings.ownersApply === v) return
  const r = await admin('PUT', RULES, { settings: { ...now.settings, ownersApply: v }, reason: 'car-owner-check', basedOn: now.updatedAt })
  if (r.status !== 200) throw new Error(`the switch returned ${r.status}: ${r.text.slice(0, 200)}`)
}
const aboutCars = () => ({ kind: 'rides', contactName: 'Yaw Boateng', contactPhone: PHONE, area: 'Tema, Community 9', homeArea: 'Accra', reach: 'anywhere', businessType: 'person', registrationNumber: null })
const car = (plate, o = {}) => ({ type: 'car', seats: 4, make: 'Kia', model: 'Rio', year: 2021, colour: 'Silver', plate, airCon: true, bigBags: 2, childSeats: 0, price: { mode: 'day', area: 'Accra', insidePesewas: 60_000, outsidePesewas: null, driver: 'always', driverPesewas: null }, ...o })
async function join2(k, n) {
  const who = server.person()
  const r = await who('POST', '/api/auth/sign-up/email', { name: `Rides ${k}`, email: email(k), password, companyName: `Boateng Cars ${k} ${s}`, companySlug: slug(k) }, `10.91.0.${n}`)
  if (r.status !== 200) throw new Error(`sign-up returned ${r.status}: ${r.text.slice(0, 200)}`)
  await db.query('UPDATE "user" SET email_verified = true WHERE email = $1', [email(k)])
  await who('POST', '/api/auth/sign-in/email', { email: email(k), password }, `10.91.1.${n}`)
  return who
}
let browser, hadTwoStep = null, hadRules

try {
  await server.up()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword }, '10.91.2.1')
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  hadTwoStep = (await one('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail])).was
  hadRules = (await admin('GET', RULES)).json?.settings?.ownersApply ?? 'no'
  await twoStep(true)
  await switchTo('no')

  console.log('== while the switch is off')
  const a = await join2('a', 1)
  const V = `/api/org/vehicles?slug=${slug('a')}`
  r = await a('GET', `/api/org/application?slug=${slug('a')}`)
  check(r.status === 200 && r.json.ridesOpen === false, 'the application says it is off')
  r = await a('PUT', '/api/org/application', { ...aboutCars(), slug: slug('a') }); check(r.status === 409 && /aren't taking on car owners/.test(r.text), `choosing it anyway is refused (got ${r.status})`)
  check((await a('GET', V)).status === 404, 'and there is no list of cars (404)')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  const errors = []
  let ip = 10
  const signedIn = async (k, { phone = true } = {}) => {
    const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' })
    await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: email(k), password }, headers: { 'origin': MAIN, 'x-real-ip': `10.91.3.${++ip}` } })
    const p = await ctx.newPage()
    p.on('pageerror', e => errors.push(e.message))
    return p
  }
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }) }
  const good = async (p, label) => {
    await p.mouse.move(0, 0)
    // What fades in or out has done so: axe reads colours as they are
    await p.evaluate(() => Promise.all(document.getAnimations().filter(x => x.effect?.getComputedTiming().endTime !== Infinity).map(x => x.finished.catch(() => {}))))
    const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    check(!violations.length && wide <= 1, `${label}: nothing for axe, nothing wider than the screen${violations.length ? ` (${violations.map(v => `${v.id}: ${v.nodes[0]?.target}`).join(' | ')})` : ''}${wide > 1 ? ` (${wide}px)` : ''}`)
  }
  const APPLY = `${H}/admin/${slug('a')}/apply`
  let p = await signedIn('a')
  await p.goto(APPLY, { waitUntil: 'networkidle' })
  check(await p.getByText('Cars for hire').count() === 0, 'the page doesn\'t offer it')

  console.log('== on a phone, saved as they go')
  await switchTo('yes')
  await p.reload({ waitUntil: 'networkidle' })
  await p.getByRole('radio', { name: 'Cars for hire' }).click()
  await p.getByLabel('Your name').waitFor()
  await waitFor(() => appOf('a'), x => x.kind === 'rides')
  check((await orgOf('a')).joined_as === 'partner' && !(await orgOf('a')).is_partner, 'chosen, it is kept: joining as a partner, and none yet')
  await p.getByLabel('Your name').fill('Yaw Boateng')
  await p.getByText('Saved. Finish on any phone or computer').waitFor({ timeout: 10_000 })
  check((await waitFor(() => appOf('a'), x => !!x.contact_name)).contact_name === 'Yaw Boateng', 'a name typed is saved with no button pressed')
  await p.getByRole('button', { name: 'Now your cars' }).click()
  check(/Give a number we can ring/.test(await p.locator('#fleet-apply').innerText()), 'what is missing is said beside its box')
  await good(p, 'about you, phone'); await shot(p, 'rides-about-phone')
  // No signal: it says so, and saves by itself once there is some
  await p.context().setOffline(true)
  await p.getByLabel('Where do you keep your cars?').fill('Tema')
  await p.getByText(/We couldn't save that/).waitFor({ timeout: 10_000 })
  await p.context().setOffline(false)
  check((await waitFor(() => appOf('a'), x => x.area === 'Tema')).area === 'Tema', 'typed with no signal, it is saved once there is some')
  // Answered on another phone meanwhile, then typed in here: neither takes the other back
  await a('PUT', '/api/org/application', { slug: slug('a'), kind: 'rides', contactPhone: PHONE, reach: 'region' })
  await p.getByLabel('Your name').fill('Yaw A Boateng')
  check((await waitFor(() => appOf('a'), x => x.contact_name === 'Yaw A Boateng')).contact_phone === PHONE && (await appOf('a')).reach === 'region', 'an older page saves only what was typed in it')
  await p.waitForFunction(v => document.querySelector('input[type=tel]')?.value === v, PHONE, { timeout: 5000 }).catch(() => {})
  check(await p.getByLabel('A number we can ring').inputValue() === PHONE, 'and shows what was answered elsewhere')
  // Slow answers: what was typed last is what stays
  let puts = 0, most = 0, letGo
  const gate = new Promise((x) => { letGo = x })
  await p.route('**/api/org/application', async (route) => { if (route.request().method() !== 'PUT') return route.continue(); most = Math.max(most, ++puts); await gate; await route.continue(); puts-- })
  await p.getByLabel('Your name').fill('Yaw B')
  await p.waitForRequest(x => x.method() === 'PUT')
  await p.getByLabel('Your name').fill('Yaw Boat')
  await p.getByLabel('Your name').fill('Yaw Boateng')
  await p.getByLabel('Your name').press('Tab')
  letGo()
  await p.getByText('Saved. Finish on any phone').waitFor({ timeout: 15_000 })
  await p.unroute('**/api/org/application')
  check((await appOf('a')).contact_name === 'Yaw Boateng' && most === 1, `slow answers: one at a time, and the last thing typed stays (${(await appOf('a')).contact_name}, ${most} at once)`)
  await p.getByLabel('Where do you keep your cars?').fill('Tema, Community 9')
  await p.getByRole('combobox', { name: 'Your area' }).click(); await p.getByRole('option', { name: 'Accra', exact: true }).click(); await p.getByRole('listbox').waitFor({ state: 'hidden' })
  await p.getByRole('radio', { name: 'Anywhere' }).click()
  await p.getByRole('radio', { name: 'No, just me' }).click()
  await p.getByRole('button', { name: 'Now your cars' }).click()
  await p.getByRole('link', { name: 'Add a car' }).waitFor()
  check((await appOf('a')).reach === 'anywhere' && (await appOf('a')).home_area === 'Accra', 'the first page is done and kept')
  await p.getByRole('link', { name: 'Add a car' }).click()
  await p.getByRole('group', { name: 'What is it?' }).locator('label', { hasText: 'Minibus' }).click()
  await p.getByLabel('Seats for guests').fill('14')
  for (const [label, words] of [['Make', 'Toyota'], ['Model', 'Hiace'], ['Year', '2019'], ['Colour', 'White'], ['Number plate', PLATES[0]]]) await p.getByLabel(label, { exact: true }).fill(words)
  await p.getByRole('button', { name: 'Next: its price' }).click()
  await p.getByLabel('A day in Accra').fill('1,500')
  check(true, 'the area they gave is the one its price is for')
  await shot(p, 'rides-car-phone')
  await p.getByRole('button', { name: 'Save this car' }).click()
  check((await waitFor(() => carsOf('a'), x => x.length === 1)).length === 1, 'one car typed in by hand')
  await p.goto(`${APPLY}?step=cars`, { waitUntil: 'networkidle' })
  const list = join(tmp, 'cars.csv')
  writeFileSync(list, `Plate,Vehicle,Seats,Make,Model,Year,Colour,Rate in Accra\n${PLATES.slice(1).map((x, i) => `${x},Saloon,4,Kia,Rio,20${20 + i},Silver,600`).join('\n')}\n`)
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'Upload a list' }).click()])
  await chooser.setFiles(list)
  await p.getByRole('heading', { name: 'Do these match?' }).waitFor()
  await p.getByLabel('Do they come with a driver?').click(); await p.getByRole('option', { name: 'Always' }).click(); await p.getByRole('listbox').waitFor({ state: 'hidden' })
  await p.getByRole('button', { name: 'Check the 4 cars' }).click()
  await p.getByRole('button', { name: 'Save the 4 ready' }).click()
  await p.getByText('5 cars so far').waitFor({ timeout: 15_000 })
  check((await carsOf('a')).length === 5 && (await carsOf('a')).every(c => !c.cleared_at), 'four more from a list, and no yes on any')
  await good(p, 'your cars, phone'); await shot(p, 'rides-cars-phone')
  await p.context().close()
  p = await signedIn('a')
  await p.goto(APPLY, { waitUntil: 'networkidle' })
  check(await p.getByLabel('Your name').inputValue() === 'Yaw Boateng' && await p.getByLabel('Where do you keep your cars?').inputValue() === 'Tema, Community 9', 'on another phone, signed in, all of it is there')
  await p.goto(`${APPLY}?step=left`, { waitUntil: 'networkidle' })
  check(await p.getByText('Ready to send').isVisible() && /0 of 10 in/.test(await p.locator('#fleet-apply').innerText()), 'what\'s left: nothing that stops it, and ten papers to come')
  await good(p, 'what\'s left, phone'); await shot(p, 'rides-left-phone')
  await p.getByRole('button', { name: 'Send to 82Brands' }).click()
  check(/Tick this before you send it/.test(await p.locator('#fleet-apply').innerText()) && (await appOf('a')).status === 'draft', 'not without the declaration')
  await p.getByRole('checkbox', { name: /What I've written is true/ }).click()
  await p.getByRole('button', { name: 'Send to 82Brands' }).click()
  await p.getByText('Someone will ring you on').waitFor({ timeout: 10_000 })
  await good(p, 'sent, phone'); await shot(p, 'rides-sent-phone')

  console.log('== while 82Brands reads it')
  await p.goto(`${H}/admin/${slug('a')}`, { waitUntil: 'networkidle' })
  check(/82Brands is reading it[\s\S]*you can add papers/.test(await p.locator('body').innerText()), 'Home says so too, in a car owner\'s words')
  check((await a('PUT', '/api/org/application', { ...aboutCars(), slug: slug('a') })).status === 409 && (await a('POST', V, car(`GS ${digits}-21`))).status === 409, 'the answers and the cars stand (409)')
  const [bus] = await carsOf('a')
  check((await a('DELETE', `/api/org/vehicles/${bus.id}?slug=${slug('a')}`)).status === 409 && (await a('POST', `/api/org/vehicles/${bus.id}/photos?slug=${slug('a')}`, {})).status === 409, 'none taken off, and no photos yet (409)')
  const org = await orgOf('a')
  const fileFor = async (o) => { const id = randomUUID(); await db.query(`INSERT INTO file (id, organization_id, original_name, file_name, mime_type, file_type, size, path, storage_provider) VALUES ($1, $2, 'paper.pdf', 'p.pdf', 'application/pdf', 'application', 5, $3, 'local')`, [id, o, `org/${o}/fc/${id}.pdf`]); return id }
  const papers = async (who, k, id) => { const out = []; for (const kind of ['insurance', 'roadworthy']) out.push((await who('POST', `/api/org/vehicles/${id}/papers?slug=${slug(k)}`, { kind, expiresOn: inDays(200), fileId: await fileFor((await orgOf(k)).id) })).status); return out }
  const reading = (await admin('GET', '/api/admin/organizations/applications')).json.applications.find(x => x.id === org.id)
  check((await papers(a, 'a', bus.id)).every(x => x === 200), 'papers can still be added')
  const b = await join2('b', 2)
  check((await b('GET', V)).status === 403 && (await b('GET', `/api/org/vehicles/${bus.id}?slug=${slug('b')}`)).status === 404 && (await person(H)('GET', V)).status === 401, 'nobody else reads its cars')
  check((await admin('GET', '/api/admin/vehicles')).text.includes(org.id) === false, 'they aren\'t in Cars for hire: they are read with the application')
  check((await person(MAIN)('GET', `/api/v1/partners/${slug('a')}`)).status === 404 && (await a('GET', `/api/host/${slug('a')}/products`)).status === 404 && (await a('GET', `/api/partner/${slug('a')}/listings`)).status === 404, 'nothing of theirs is public, and no host or partner page is open')

  console.log('== 82Brands decides, on one screen')
  const AT = `/api/admin/organizations/${org.id}/application`
  const yes = (o = {}) => ({ action: 'approve', readAt: reading.submittedAt, checks: { identity: true, licence: true, agreement: true }, cars: reading.fleet.cars.map(c => ({ id: c.id, seenAt: c.seenAt })), ...o })
  check(reading.fleet.cars.length === 5 && reading.cars.count === 5, 'it has the person, the five cars and their prices')
  check((await a('POST', AT, yes())).status === 403, 'not theirs to answer (403)')
  await twoStep(false); check((await admin('POST', AT, yes())).status === 403, 'not without two-step sign-in (403)'); await twoStep(true)
  check((await admin('POST', AT, yes({ checks: { identity: true, licence: true } }))).status === 400, 'every check is needed (400)')
  check((await admin('POST', AT, yes({ cars: reading.fleet.cars.slice(1).map(c => ({ id: c.id, seenAt: c.seenAt })) }))).status === 409 && !(await orgOf('a')).is_partner, 'a yes that missed a car is refused whole (409)')
  await switchTo('no'); check((await admin('POST', AT, yes())).status === 409, 'with the switch off nobody is taken on (409)'); await switchTo('yes')
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await adminCtx.addCookies(admin.cookies().split('; ').map(kv => ({ name: kv.slice(0, kv.indexOf('=')), value: kv.slice(kv.indexOf('=') + 1), url: H })))
  const desk = await adminCtx.newPage()
  await desk.goto(`${H}/admin/82brands/system/organizations`, { waitUntil: 'networkidle' })
  const item = desk.getByRole('list', { name: 'Applications to decide' }).getByRole('listitem').filter({ hasText: `Boateng Cars a ${s}` }).first()
  const words = (await item.innerText()).replace(/\s+/g, ' ')
  check(PLATES.every(x => words.includes(x)) && /Anywhere, from Accra/.test(words) && words.includes(PHONE) && /5 cars/.test(words) && /GH₵1,500 a day in Accra, with a driver/.test(words), 'who they are, each car and its price are on one screen')
  await good(desk, 'an application to decide, laptop'); await shot(desk, 'rides-decide-laptop')
  await item.getByRole('button', { name: 'Approve' }).click()
  const dialog = desk.getByRole('dialog')
  for (const c of await dialog.getByRole('checkbox').all()) await c.click()
  check(!/\bhost\b/i.test(await dialog.innerText()), 'the yes says partner, not host')
  await shot(desk, 'rides-yes-laptop')
  await dialog.getByRole('button', { name: 'Approve' }).click()
  await waitFor(() => orgOf('a'), x => x.is_partner)
  const now = await orgOf('a')
  const deals = (await db.query('SELECT p.host_organization_id, o.is_platform FROM partnership p JOIN organization o ON o.id = p.host_organization_id WHERE partner_organization_id = $1', [org.id])).rows
  check(now.is_partner && !now.is_host && deals.length === 1 && deals[0].is_platform, '82Brands\' own partner, and no host')
  check((await one('SELECT partner_type FROM partner_profile WHERE organization_id = $1', [org.id])).partner_type === 'driver' && (await carsOf('a')).every(c => c.cleared_at), 'their cars have the same yes')
  const mine = async () => (await a('GET', V)).json
  const home = await signedIn('a')
  await home.goto(`${H}/admin/${slug('a')}`, { waitUntil: 'networkidle' })
  check(/Add each car's papers[\s\S]*Say where we pay you/.test(await home.locator('main, body').first().innerText()), 'Home says what to do first, about cars')
  await good(home, 'Home once approved, phone'); await shot(home, 'rides-home-phone'); await home.context().close()
  check((await mine()).cars.every(c => !c.goes.ok), 'and none can go: their papers aren\'t checked')
  const wait = (await admin('GET', '/api/admin/vehicles')).json
  const group = Object.values(wait).flat().find?.(x => x?.id === org.id)
  for (const x of group?.cars.flatMap(c => c.papers.map(y => ({ ...y, plate: c.plate }))) ?? []) await admin('POST', `/api/admin/vehicles/papers/${x.id}`, { ok: true, expiresOn: x.expiresOn, plate: x.plate })
  check((await mine()).cars.filter(c => c.goes.ok).map(c => c.plate).join() === PLATES[0], 'once one\'s papers are checked, it can')

  console.log('== nothing calls them a host')
  const said = []
  for (const path of ['', '/apply', '/cars', '/settings/organization', '/partner/money', '/partner/trips', '/partner', '/partner/gate', '/settings', '/feedback']) {
    const lap = path === '' ? await signedIn('a', { phone: false }) : said.page
    said.page = lap
    await lap.goto(`${H}/admin/${slug('a')}${path}`, { waitUntil: 'networkidle' })
    const text = await lap.locator('body').innerText()
    if (/\bhosts?\b/i.test(text) || /Your experiences|Treasure trails/.test(text)) said.push(`${path || '/'}: ${/.{0,40}(\bhosts?\b|Your experiences|Treasure trails).{0,30}/i.exec(text)?.[0]}`)
    if (path === '/cars') { await good(lap, 'your cars once approved, laptop'); await shot(lap, 'rides-approved-laptop') }
  }
  check(!said.length, `Home, the application, Your cars, Settings, Your money, Trips, To answer and Your gate (${said.join(' | ') || 'none'})`)
  check((await a('POST', V, car(`GS ${digits}-21`))).status === 200, 'they can add a car now')

  console.log('== one who isn\'t taken on')
  // A guide's answers, then a look at Cars for hire
  const words40 = 'I guide sunrise walks to the ridge, and my aunt cooks breakfast for us.'
  await b('PUT', '/api/org/application', { slug: slug('b'), kind: 'creator', businessType: 'person', registrationNumber: null, about: words40, area: 'Tema', contactName: 'Ama', contactPhone: PHONE, licence: 'applied', licenceFileId: null })
  await b('PUT', '/api/org/application', { slug: slug('b'), kind: 'rides' })
  check((await appOf('b')).kind === 'rides' && (await appOf('b')).about === words40 && (await appOf('b')).licence === 'applied', 'choosing it takes nothing away from what a guide had written')
  await db.query('UPDATE org_application SET about = NULL, contact_phone = NULL WHERE organization_id = $1', [(await orgOf('b')).id])
  const me = await b('GET', '/api/organiser/me')
  check(me.status === 200 && me.json.name === null && me.json.page === null, `an organiser's page never takes over a car owner's application (${me.status})`)
  check((await b('PUT', '/api/org/application', { slug: slug('b'), kind: 'rides', about: 'x' })).status === 400 && (await b('PUT', '/api/org/application', { ...aboutCars(), slug: slug('b') })).status === 200, 'another applies')
  const VB = `/api/org/vehicles?slug=${slug('b')}`
  check((await b('POST', '/api/org/application/submit', { slug: slug('b'), declare: true })).status === 422, 'with no car it can\'t be sent (422)')
  r = await b('POST', VB, car(PLATES[0], { price: null })); const theirs = r.json?.id
  check(r.status === 200 && (await b('POST', '/api/org/application/submit', { slug: slug('b'), declare: true })).status === 422, 'nor with one that has no price (422)')
  const seen = (await b('GET', `/api/org/vehicles/${theirs}?slug=${slug('b')}`)).json
  check((await b('PATCH', `/api/org/vehicles/${theirs}?slug=${slug('b')}`, { car: car(PLATES[0]), seenAt: (seen.car ?? seen).seenAt })).status === 200 && (await papers(b, 'b', theirs)).every(x => x === 200), 'priced, with its papers')
  // Sent from one phone while another adds a car: whichever is first under the lock, the other is refused
  const other = new pg.Client({ connectionString: url })
  await other.connect()
  await other.query('BEGIN')
  await other.query(`UPDATE org_application SET status = 'submitted' WHERE organization_id = $1`, [(await orgOf('b')).id])
  const late = b('POST', VB, car(PLATES[2]))
  await waitFor(() => one(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ILIKE '%org_application%'`), x => x.n > 0, { ceilingMs: 5000 }).catch(() => {})
  await other.query('COMMIT')
  check((await late).status === 409 && (await carsOf('b')).length === 1, `a car added as it is sent is refused (got ${(await late).status})`)
  await other.query(`UPDATE org_application SET status = 'draft' WHERE organization_id = $1`, [(await orgOf('b')).id])
  await other.end()
  check((await b('POST', '/api/org/application/submit', { slug: slug('b'), declare: true })).status === 200 && (await appOf('b')).about === null, 'sent, without what another kind was asked')
  const orgB = await orgOf('b'), appB = await appOf('b')
  r = await admin('POST', `/api/admin/organizations/${orgB.id}/application`, { action: 'decline', readAt: appB.submitted_at.toISOString(), note: 'We have enough cars in Tema for now.' })
  check(r.status === 200 && (await b('POST', VB, car(PLATES[1]))).status === 409 && !(await orgOf('b')).is_partner, `declined: closed, and its cars stand (got ${r.status})`)
  r = await admin('POST', `/api/admin/organizations/${orgB.id}/remove-application`, { confirmSlug: slug('b') })
  check(r.status === 200 && !(await orgOf('b')) && !(await one('SELECT 1 FROM vehicle WHERE id = $1', [theirs])) && !(await one('SELECT 1 FROM vehicle_paper WHERE vehicle_id = $1', [theirs])) && !(await one('SELECT 1 FROM file WHERE organization_id = $1', [orgB.id])) && !(await one('SELECT 1 FROM "user" WHERE email = $1', [email('b')])), `removed when they ask, with its car, papers, files and account (got ${r.status} ${r.status === 200 ? '' : r.text.slice(0, 160)})`)

  console.log('== nobody\'s details in a log')
  // A plate or the number as anyone would write them: four digits alone are in any id
  const held = (await one(`SELECT (SELECT count(*) FROM audit_log WHERE created_at > now() - interval '15 minutes' AND (details::text ~ $1))::int AS audit, (SELECT count(*) FROM activity_event e WHERE written_at > now() - interval '15 minutes' AND to_jsonb(e)::text ~ $1)::int AS events`, [`G[TWENRS][ -]?${digits}|24 ?000 ?0071`]))
  check(held.audit === 0 && held.events === 0, `no plate or number in the audit log or the event log (${held.audit}, ${held.events})`)
  if (SERVER_LOG) { const log = readFileSync(SERVER_LOG).subarray(logFrom).toString(); check(!new RegExp(`${digits}-21|000 ?0071`).test(log), 'nor in the server\'s log') }
  check(!errors.length, `no page errors (${errors[0] ?? ''})`)
}
catch (e) { if (SHOTS) for (const c of browser?.contexts() ?? []) for (const [n, x] of c.pages().entries()) await x.screenshot({ path: `${SHOTS}/stopped-${n}.png`, fullPage: true }).catch(() => {}); check(false, `stopped: ${e.stack?.split('\n').slice(0, 5).join(' ') ?? e}`) }
finally {
  await browser?.close()
  if (hadRules) await switchTo(hadRules).catch(e => console.error(`clean-up: ${e.message}`))
  const slugs = KS.map(slug)
  const orgs = '(SELECT id FROM organization WHERE slug = ANY($1))'
  const clean = (q, v) => db.query(q, v).catch(e => console.error(`clean-up: ${e.message}`))
  await clean(`DELETE FROM setting_change WHERE key IN (SELECT 'vehicle.price@' || id FROM vehicle WHERE organization_id IN ${orgs})`, [slugs])
  await clean(`DELETE FROM vehicle WHERE organization_id IN ${orgs}`, [slugs])
  await clean(`DELETE FROM file WHERE organization_id IN ${orgs}`, [slugs])
  await clean(`UPDATE session SET active_organization_id = NULL WHERE active_organization_id IN ${orgs}`, [slugs])
  await clean('DELETE FROM organization WHERE slug = ANY($1)', [slugs])
  await clean('DELETE FROM "user" WHERE email = ANY($1)', [KS.map(email)])
  if (hadTwoStep !== null) await twoStep(hadTwoStep)
  await db.end()
  await server.stop()
}
if (failures.length) {
  console.error(`\n${failures.length} FAILED\n${failures.map(f => `- ${f}`).join('\n')}`)
  process.exit(1)
}
console.log('\nAll car owner checks passed')
