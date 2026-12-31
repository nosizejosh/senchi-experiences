#!/usr/bin/env node
/**
 * Pin the gate end to end (#1307, D484, D485), on phones in a real browser
 * and through the API, with stand-ins for Meta, Paystack and Arkesel. Starts
 * its own copy of the production build with WhatsApp on: no other server may
 * run on this database, since its jobs would take these messages.
 *
 * - a partner at the gate: one photo, which takes the pin with it, the place
 *   everybody knows, two taps and a line, timed; a phone that isn't sure, one
 *   far from the town, and one that won't say where it is;
 * - its link: no sign-in, both ways round, the photo at a phone's size, the
 *   phone's own maps app at the pin, and all of it again with no signal;
 * - public only while something of theirs is on sale: never sold is a 404,
 *   off sale says so and shows no pin;
 * - a link sent to the partner: one gate and nothing else, stopped by the
 *   next one, over after its days; to their number on file alone;
 * - the host: its own gate for one product, never the partner's changed;
 * - a gate that moved: the same link shows the new one, and says so;
 * - the morning message, by WhatsApp and by text, with the way and the link;
 * - a guest's own gate: only for whoever drives them, only from its day, gone
 *   with the trip, and when the guest is forgotten;
 * - axe at both widths; no number, name, link or pin in the server's log or
 *   the event log.
 *
 * Usage: SERVER_LOG=server.log NODE_ENV=test node scripts/gate-check.mjs
 * GATE_SHOTS=<folder> keeps a picture of each step. Needs the smoke test's
 * environment, Chrome and the catalogue seeds. Removes what it made.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { checker, fakePaystack, handled, inDays, notify, person, runJob, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { sameDayFor } from './lib/new-day.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD')
  process.exit(2)
}
if (await fetch(`${H}/api/health`).catch(() => null)) {
  console.error('Stop the server on port 3000 first: its jobs would take these messages')
  process.exit(2)
}
const { check, failures } = checker()
const SHOTS = process.env.GATE_SHOTS
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const LOG = process.env.SERVER_LOG ?? '/tmp/gate-check.log'
const logFrom = (() => { try { return readFileSync(LOG, 'utf8').length } catch { return 0 } })()
const s = randomUUID().slice(0, 6)
const [GUEST, TEXTED, PARTNER] = ['+233240000091', '+233240000092', '+233205550191']
const NAME = `Gate Guest ${s}`
const adminEmail = adminEmails.split(',')[0].trim()
/** Off the Accra road, 83 m past the station; and the gate again once it has moved */
const GATE = { lat: 6.20361, lng: 0.08912 }
const STATION = { lat: 6.20286, lng: 0.08912 }
const MOVED = { lat: 6.20491, lng: 0.08912 }
const HOME = { lat: 5.63871, lng: -0.16203 }
const SLUG = { partner: `gate-walks-${s}`, other: `gate-other-${s}`, walk: `gate-walk-${s}`, tour: `gate-tour-${s}`, car: `gate-car-${s}`, own: `gate-own-${s}` }

/** A gate to take a photo of: drawn, so no real one is in the repository */
const scene = (gate = '#1d5fa8') => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fc4dd"/><stop offset="1" stop-color="#e6f1ee"/></linearGradient></defs><rect width="1600" height="1200" fill="url(#s)"/><ellipse cx="260" cy="430" rx="260" ry="210" fill="#3f7a45"/><ellipse cx="1390" cy="400" rx="300" ry="230" fill="#4c8a4e"/><rect y="500" width="1600" height="300" fill="#e9d6b4"/><rect y="485" width="1600" height="26" fill="#b98f5e"/><rect x="590" y="430" width="50" height="380" fill="#d9c39c"/><rect x="960" y="430" width="50" height="380" fill="#d9c39c"/><rect x="640" y="470" width="320" height="340" fill="${gate}"/><path d="M800 470v340M640 560h320M640 700h320" stroke="#0f3d70" stroke-width="10"/><rect y="800" width="1600" height="400" fill="#c08a57"/><path d="M560 1200L650 810h300l110 390z" fill="#b17a49"/></svg>`)).jpeg({ quality: 88 }).withMetadata({ exif: { IFD0: { Copyright: 'gate-check-exif' } } }).toBuffer()
const photo = await scene(), photo2 = await scene('#b3372b')

/* Meta and Arkesel */
const wa = [], sms = []
const listen = (port, answer) => new Promise((resolve) => {
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => { raw += c })
    req.on('end', () => { const [status, body] = answer(req, raw); res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) })
  }).listen(port, '127.0.0.1', () => resolve(server))
})
const meta = await listen(4014, (req, raw) => {
  if (req.url.includes('/message_templates')) return [200, { data: [] }]
  const m = JSON.parse(raw || '{}')
  if (m.to === TEXTED.slice(1)) return [400, { error: { code: 131026, message: 'Message undeliverable' } }]
  wa.push(m)
  return [200, { messages: [{ id: `wamid.gate.${s}.${wa.length}` }] }]
})
const arkesel = await listen(4011, (_, raw) => { sms.push(JSON.parse(raw)); return [200, { status: 'success', data: [{ id: `ark-${sms.length}` }] }] })
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (text, args = []) => (await db.query(text, args)).rows
const one = async (text, args = []) => (await q(text, args))[0]
const startedAt = (await one('SELECT now() AS t')).t
const texts = to => sms.filter(m => m.recipients[0] === to.slice(1)).map(m => m.message)
const whats = (to, name) => wa.filter(m => m.to === to.slice(1) && m.template?.name === name)
const values = m => m.template.components.find(c => c.type === 'body').parameters.map(p => p.text)
const suffix = m => m.template.components.find(c => c.type === 'button')?.parameters[0].text

const log = openSync(LOG, 'a')
let server, exited, browser, boss
async function start() {
  server = spawn(process.execPath, ['.output/server/index.mjs'], {
    env: {
      ...process.env, NODE_ENV: 'production', PORT: '3000', NUXT_APP_URL: H, NUXT_MESSAGES_LIVE: 'false', NUXT_MESSAGES_ALLOWLIST: [GUEST, TEXTED, PARTNER].join(','),
      NUXT_SMS_PROVIDER: 'arkesel', NUXT_SMS_API_KEY: 'ci-sms-dummy', NUXT_SMS_SENDER_ID: 'SenchiCI', NUXT_SMS_API_BASE: 'http://localhost:4011',
      NUXT_WHATSAPP_ENABLED: 'true', NUXT_WHATSAPP_ACCESS_TOKEN: 'ci-whatsapp-access-token', NUXT_WHATSAPP_PHONE_NUMBER_ID: '100200300400500', NUXT_WHATSAPP_APP_SECRET: 'ci-whatsapp-app-secret', NUXT_WHATSAPP_VERIFY_TOKEN: 'ci-whatsapp-verify-token-0123', NUXT_WHATSAPP_API_BASE: 'http://localhost:4014'
    },
    stdio: ['ignore', log, log]
  })
  exited = new Promise(resolve => server.once('exit', resolve))
  if (!await waitFor(() => fetch(`${H}/api/health`).then(r => r.ok).catch(() => false), ok => ok, { ceilingMs: 60_000 })) throw new Error('the server didn\'t start')
}
async function stop() {
  server?.kill('SIGTERM')
  const gone = () => !server || server.exitCode !== null || server.signalCode !== null
  if (!await waitFor(gone, x => x, { ceilingMs: 15_000 })) server.kill('SIGKILL')
  await exited
}

const [admin, anon, owner, hand, other, hostAdmin] = Array.from({ length: 6 }, () => person(H))
const made = { users: [], orgs: [], products: [], codes: [], eventKeys: [] }
let ip = 0
const events = action => q('SELECT * FROM activity_event WHERE action = $1 AND at >= $2 ORDER BY at', [action, startedAt])
const setting = (key, value) => q('INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()', [key, JSON.stringify(value)])
const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`))?.id
if (!host) throw new Error('Seed the catalogue first')

async function makePartner(slug, name, phone) {
  const id = randomUUID()
  made.orgs.push(id)
  await q(`INSERT INTO organization (id, name, slug, is_partner, joined_as) VALUES ($1, $2, $3, true, 'partner')`, [id, name, slug])
  const { id: deal } = await one(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES (gen_random_uuid(), $1, $2, 'net_rate') RETURNING id`, [host, id])
  await q(`INSERT INTO partner_profile (id, organization_id, partner_type, whatsapp_contact) VALUES (gen_random_uuid(), $1, 'restaurant', $2)`, [id, phone])
  return { id, deal }
}
async function makeProduct(p, slug, name, o = {}) {
  const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, max_guests, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, meeting_point, lat, lng, place_town)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, 20000, 26300, 'instant', $9, true, true, current_date, $10, 6.1833, 0.0833, 'Senchi') RETURNING id`, [host, p.id, p.deal, slug, o.kind ?? 'experience', name, o.basis ?? 'per_person', o.seats ?? null, o.status ?? 'published', o.words ?? 'Near the gorge'])
  made.products.push(id)
  await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, 40, current_date)`, [host, id, o.times ?? [STARTS]])
  return id
}
async function makeUser(who, orgId, role, name) {
  const [email, password] = [`gate-${name.toLowerCase().replaceAll(' ', '-')}-${s}@example.com`, `Ga-${s}-Passw0rd!`]
  const r = await admin('POST', '/api/auth/admin/create-user', { email, password, name, role: 'user' })
  if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
  const { id } = await one('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [email])
  made.users.push(id)
  await q('INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, $3, now())', [orgId, id, role])
  const signedIn = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.151.0.${made.users.length}`)
  if (signedIn.status !== 200) throw new Error(`sign-in as ${name} returned ${signedIn.status}`)
}
/** Pins through the API, as the form does */
async function pin(who, path, about, picture = null) {
  const form = new FormData()
  form.set('about', JSON.stringify(about))
  if (picture) form.set('photo', new Blob([picture], { type: 'image/jpeg' }), 'gate.jpg')
  const res = await fetch(H + path, { method: 'POST', headers: { origin: H, cookie: who.cookies() }, body: form })
  return { status: res.status, json: await res.json().catch(() => null) }
}
async function book(slug, contact) {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(1), guests: 2, stops: [slug], idempotencyKey: randomUUID(), contact: { name: NAME, phone: contact }, acceptTerms: true }, `10.152.0.${++ip}`)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  made.codes.push(r.json.code)
  const c = await admin('POST', `/api/bookings/${r.json.code}/pay`, { token: r.json.token }, `10.153.0.${ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  made.eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  return { code: r.json.code, token: r.json.token, line: (await one('SELECT l.id FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.product_slug = $2', [r.json.code, slug])).id }
}
const moveTo = async (code, days) => {
  await q('UPDATE booking SET on_date = current_date + $2::int WHERE code = $1', [code, days])
  await q('UPDATE booking_line SET on_date = current_date + $2::int WHERE booking_id = (SELECT id FROM booking WHERE code = $1)', [code, days])
}

/* ---------- a phone ---------- */
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36'
async function phone(at, o = {}) {
  const ctx = await browser.newContext({ viewport: o.wide ? { width: 1280, height: 860 } : { width: 390, height: 844 }, deviceScaleFactor: o.wide ? 1 : 2, hasTouch: !o.wide, isMobile: !o.wide, userAgent: o.wide ? undefined : o.agent ?? ANDROID, geolocation: at ? { latitude: at.lat, longitude: at.lng, accuracy: o.within ?? 6 } : undefined, permissions: at ? ['geolocation', 'clipboard-read', 'clipboard-write'] : [], serviceWorkers: o.worker ? 'allow' : 'block', baseURL: H })
  if (o.as) await ctx.addCookies(o.as.cookies().split('; ').map((c) => { const i = c.indexOf('='); return { name: c.slice(0, i), value: c.slice(i + 1), url: H } }))
  const page = await ctx.newPage()
  page.on('pageerror', e => failures.push(`page error: ${e.message}`))
  return { ctx, page }
}
/** Ready once the app has started: a tap before it does nothing */
const open = async (page, path) => {
  await page.goto(path, { waitUntil: 'load' })
  await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.$nuxt?.isHydrating === false, null, { timeout: 20_000 })
}
/** The tap that opens the camera is the one that takes the pin */
async function takePhoto(page, words, buffer) {
  const [camera] = await Promise.all([page.waitForEvent('filechooser'), page.getByText(words, { exact: true }).click()])
  await camera.setFiles({ name: 'gate.jpg', mimeType: 'image/jpeg', buffer })
}
const shot = async (page, name, fullPage = true) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }) }
async function axe(page, name) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check(!violations.length && wide <= 0, `${name}: axe finds nothing, and it fits (${violations.map(v => `${v.id} ${v.nodes[0].target}`).join('; ') || 'nothing'}, ${wide} px over)`)
}
const words = async page => (await page.locator('body').innerText()).replace(/\s+/g, ' ')

/** A start time today that the morning message is due for now: from 05:00 a late one is; before that, one two hours and a half away (its message goes up to three hours before) */
const minute = new Date().getUTCHours() * 60 + new Date().getUTCMinutes()
const STARTS = minute >= 300 ? '23:59' : `${String(Math.floor((minute + 150) / 60)).padStart(2, '0')}:${String((minute + 150) % 60).padStart(2, '0')}`

async function work() {
  await start()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const walks = await makePartner(SLUG.partner, `Gorge Walks ${s}`, PARTNER)
  const cars = await makePartner(SLUG.other, `Check Cabs ${s}`, '+233205550192')
  const walk = await makeProduct(walks, SLUG.walk, 'Guided gorge walk', { status: 'draft' })
  const tour = await makeProduct(walks, SLUG.tour, 'Weaving hour', { status: 'draft' })
  await makeProduct(cars, SLUG.car, 'Check pick-up', { kind: 'transfer', basis: 'car', seats: 4, words: null })
  await makeUser(owner, walks.id, 'owner', 'Walks Owner')
  await makeUser(hand, walks.id, 'member', 'Walks Hand')
  await makeUser(other, cars.id, 'owner', 'Cabs Owner')
  await makeUser(hostAdmin, host, 'admin', 'Host Admin')
  const PUBLIC = `/at/${SLUG.partner}`, MINE = `/api/partner/${SLUG.partner}/gate`
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome', args: ['--no-sandbox'] })

  console.log('== who may pin it')
  const about = { landmark: 'Total station', place: 'after', side: 'left', from: 'Accra', to: 'Akosombo', look: 'Blue gate. Hoot twice', pin: { ...GATE, within: 6 }, there: true, spot: { x: 50, y: 55 } }
  const tried = [(await pin(anon, MINE, about, photo)).status, (await pin(hand, MINE, about, photo)).status, (await pin(other, MINE, about, photo)).status]
  check(tried.join() === '401,403,403', `signed out 401; one of theirs who can't answer for them, and another business 403 (${tried})`)
  check((await hand('GET', MINE)).json?.canEdit === false, 'their member reads it')
  const bad = [await pin(owner, MINE, { ...about, landmark: '' }, photo), await pin(owner, MINE, { ...about, look: 'Call 024 123 4567' }, photo), await pin(owner, MINE, { ...about, pin: null }, photo), await pin(owner, MINE, { ...about, from: 'Nowhere' }, photo), await pin(owner, MINE, about, Buffer.from('not a photo')), await pin(owner, MINE, { ...about, pin: { lat: 51.5, lng: 0.1, within: 5 } }, photo)]
  check(bad.every(x => x.status >= 400 && x.status < 500 && x.json?.statusMessage) && !(await one('SELECT id FROM gate WHERE organization_id = $1', [walks.id])), `no landmark, a phone number, no pin, a town we don't know, no photo in the file, a pin abroad: refused, nothing kept (${bad.map(x => x.status)})`)

  console.log('== a partner at the gate, on a phone')
  const p = await phone(GATE, { as: owner })
  await open(p.page, `/admin/${SLUG.partner}/partner/gate`)
  await shot(p.page, 'partner-1-start')
  const from = Date.now()
  await takePhoto(p.page, 'Take the photo', photo)
  await p.page.getByText('Pinned where you stand').waitFor({ timeout: 20_000 })
  await p.page.locator('#gate-landmark').pressSequentially('Total station', { delay: 180 })
  await p.page.getByText('After it', { exact: true }).click()
  await p.page.getByText('On the left', { exact: true }).click()
  await p.page.locator('#gate-look').pressSequentially('Blue gate. Hoot twice', { delay: 180 })
  await p.page.getByText('People will read').waitFor()
  await axe(p.page, 'pinning it')
  await shot(p.page, 'partner-2-filled')
  await p.page.getByRole('button', { name: 'Make my link' }).click()
  await p.page.getByText('Your gate is pinned').waitFor({ timeout: 20_000 })
  const took = Math.round((Date.now() - from) / 1000)
  check(took < 60, `the photo, the words at a slow typist's speed and the taps: ${took} seconds with axe in the middle`)
  await shot(p.page, 'partner-3-made')
  let row = await one('SELECT * FROM gate WHERE organization_id = $1 AND kind = $2', [walks.id, 'business'])
  check(row && Math.abs(row.lat - GATE.lat) < 1e-6 && row.landmark === 'Total station' && row.from_town === 'Accra' && row.to_town === 'Akosombo' && row.checked_by === 'partner' && row.photo_id && row.version === 1, `kept: the pin, the words, Accra to ${row?.to_town}, checked today`)
  check(/It starts working when you go on sale/.test(await words(p.page)), 'and it says the link starts working when they are on sale')

  console.log('== public only while something of theirs is on sale')
  const codes = async path => (await anon('GET', path, undefined, '10.154.0.1')).status
  const photoAt = `/api/gates/photo/${row.photo_id}/750.webp`
  check([await codes(PUBLIC), await codes(`${PUBLIC}/${SLUG.walk}`), await codes(`/api/gates/at/${SLUG.partner}`), await codes(photoAt), await codes('/at/nobody-here')].join() === '404,404,404,404,404', 'never sold: its page, its answer and its photo are the same 404 as no such business')
  await q(`UPDATE product SET status = 'published' WHERE id = $1`, [walk])
  check([await codes(PUBLIC), await codes(`${PUBLIC}/${SLUG.walk}`), await codes(photoAt), await codes(`${PUBLIC}/${SLUG.tour}`)].join() === '200,200,200,404', 'one on sale: both links open, and the draft has none')
  const synced = await one('SELECT meeting_point, lat, lng FROM product WHERE id = $1', [walk])
  check(Math.abs(synced.lat - GATE.lat) < 1e-6 && synced.meeting_point.includes('after the Total station'), `and what guests are told is the gate now: ${synced.meeting_point}`)
  const image = await fetch(`${H}${photoAt}`)
  const bytes = Buffer.from(await image.arrayBuffer())
  const seen = await sharp(bytes).metadata()
  check(image.headers.get('content-type') === 'image/webp' && seen.width === 750 && !seen.exif && bytes.length < 120_000, `its photo for a phone: ${seen.width} px, ${Math.round(bytes.length / 1024)} KB, nothing hidden in it`)
  const card = await fetch(`${H}/api/gates/card/${SLUG.partner}`)
  const cardAt = await sharp(Buffer.from(await card.arrayBuffer())).metadata()
  check(card.ok && cardAt.width === 1200 && cardAt.height === 630, `its picture for a message: ${cardAt.width} by ${cardAt.height} (${card.status})`)

  console.log('== the link, on a guest\'s phone')
  const g = await phone(null, { worker: true })
  await open(g.page, `${PUBLIC}/${SLUG.walk}`)
  const h1 = () => g.page.locator('h1:visible').innerText()
  check(await h1() === 'Just after the Total station, on your left', `no metres before the landmark has a pin: ${await h1()}`)
  const go = g.page.locator('[data-directions]').first()
  check((await go.getAttribute('href')).startsWith(`geo:${GATE.lat},${GATE.lng}`), `Directions opens the phone's own maps app at the pin (${await go.getAttribute('href')})`)
  const html = (await anon('GET', `${PUBLIC}/${SLUG.walk}`)).text
  check(html.includes(`destination=${GATE.lat},${GATE.lng}`) && html.includes('noindex') && html.includes('og:image') && !/maplibre|mapbox/i.test(html), 'and before the app starts, Google Maps at the same pin; not for searches; no map on the page')
  await axe(g.page, 'the link')
  await shot(g.page, 'link-1-just-after')
  await g.page.getByRole('button', { name: /^From (?!Accra)/ }).click()
  check(/^On your right, just before the Total station/.test(await h1()), `coming the other way: ${await h1()}`)
  await shot(g.page, 'link-2-other-way')

  console.log('== the landmark\'s own pin, offered after')
  const unsure = await owner('POST', `${MINE}/landmark`, { pin: { ...STATION, within: 140 } })
  check(unsure.status === 422, `a phone sure to 140 m: ${unsure.status} ${unsure.json?.statusMessage}`)
  await p.ctx.setGeolocation({ latitude: STATION.lat, longitude: STATION.lng, accuracy: 5 })
  await p.page.getByRole('button', { name: 'I\'m at Total station' }).click()
  await p.page.getByText('80 m').first().waitFor({ timeout: 20_000 })
  await shot(p.page, 'partner-4-metres')
  await open(g.page, `${PUBLIC}/${SLUG.walk}`)
  check(await h1() === '80 m after the Total station, on your left', `the same link: ${await h1()}`)
  await shot(g.page, 'link-3-metres')
  await g.page.locator('.gg-road button').first().click()
  await g.page.getByText('looking for this gate').waitFor()
  await axe(g.page, 'the photo, to show somebody')
  await shot(g.page, 'link-4-photo', false)
  await g.page.keyboard.press('Escape')

  console.log('== with no signal')
  await waitFor(() => g.page.evaluate(async () => !!navigator.serviceWorker.controller || !!(await navigator.serviceWorker.getRegistration())?.active), x => x, { ceilingMs: 30_000 })
  await open(g.page, `${PUBLIC}/${SLUG.walk}`)
  await waitFor(() => g.page.evaluate(async a => (await (await caches.open('senchi-gates')).keys()).some(k => k.url.includes(a)) && (await (await caches.open('senchi-gate-photos')).keys()).length >= 2, PUBLIC), x => x, { ceilingMs: 20_000 })
  await g.ctx.setOffline(true)
  await g.page.goto(`${PUBLIC}/${SLUG.walk}`, { waitUntil: 'load' }).catch(() => {})
  const drawn = await waitFor(() => g.page.evaluate(() => [...document.images].filter(i => i.src.includes('/api/gates/photo/') && i.complete && i.naturalWidth > 0).length).catch(() => 0), n => n > 0, { ceilingMs: 15_000 })
  check(await h1() === '80 m after the Total station, on your left' && drawn > 0 && (await words(g.page)).includes('No signal'), `opened again with no signal: the words, the road and the photo (${drawn} drawn)`)
  await shot(g.page, 'link-5-no-signal')
  await g.ctx.setOffline(false)
  const iphone = await phone(null, { agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' })
  await open(iphone.page, `${PUBLIC}/${SLUG.walk}`)
  check((await iphone.page.locator('[data-directions]').first().getAttribute('href')).startsWith(`https://maps.apple.com/?daddr=${GATE.lat},${GATE.lng}`), 'an iPhone: Apple Maps, at the pin')
  await iphone.ctx.close()
  const wide = await phone(null, { wide: true })
  await open(wide.page, `${PUBLIC}/${SLUG.walk}`)
  await axe(wide.page, 'the link on a laptop')
  await shot(wide.page, 'link-laptop')

  console.log('== the product\'s page')
  await open(wide.page, `/experiences/${SLUG.walk}`)
  check((await words(wide.page)).includes('after the Total station') && (await wide.page.getByRole('link', { name: /^Directions/ }).first().getAttribute('href')).includes(`${GATE.lat},${GATE.lng}`), 'says where the gate is, and its Directions opens the pin')
  await open(g.page, `/experiences/${SLUG.walk}`)
  await shot(g.page, 'product-phone')
  await shot(wide.page, 'product-laptop')

  console.log('== the host: ask them, and a gate of its own for one product')
  const ASK = `/api/host/senchi/products/${tour}/gate`
  const refused = [(await anon('POST', `${ASK}/ask`, { send: true })).status, (await owner('POST', `${ASK}/ask`, { send: true })).status, (await hostAdmin('POST', `${ASK}/ask`, { send: true, phone: GUEST })).status]
  check(refused.join() === '401,403,400', `signed out 401, the partner 403, and a number in the request is refused (${refused})`)
  const h = await phone(null, { wide: true, as: hostAdmin })
  await open(h.page, `/admin/senchi/catalogue/products/${tour}`)
  await h.page.getByRole('button', { name: /Ask them to pin it/ }).scrollIntoViewIfNeeded()
  await axe(h.page, 'where guests meet, on a product')
  await shot(h.page, 'host-1-product')
  r = await hostAdmin('POST', `${ASK}/ask`, { send: true })
  const [sent] = whats(PARTNER, 'gate_ask')
  check(r.status === 200 && r.json.sent?.channel === 'whatsapp' && values(sent).slice(-3).join('|') === `Gorge Walks ${s}|Weaving hour|14 days` && r.json.path === null, `asked by WhatsApp, at their number on file; the host isn't given a link to the partner's own gate (${JSON.stringify(r.json?.sent)}, ${sent && values(sent)})`)
  const first = `/pin/${suffix(sent)}`
  check(await codes(first) === 200, 'the link they got opens')
  const theirs = await phone({ lat: GATE.lat, lng: GATE.lng })
  await open(theirs.page, first)
  await shot(theirs.page, 'ask-1-theirs')
  check(await theirs.page.getByRole('button', { name: 'Change it' }).isVisible(), 'and it can change their gate, with nobody signed in')
  await theirs.ctx.close()
  const second = (await hostAdmin('POST', `${ASK}/ask`, { send: false })).json.path
  check(await codes(first) === 410 && await codes(second) === 200 && whats(PARTNER, 'gate_ask').length === 1, 'only made, it goes nowhere; and a new link stops the one before')
  const token = second.split('/').at(-1)
  check([await codes(`/api/gates/pin/${token.slice(0, -1)}x`), await codes('/api/gates/pin/short'), (await pin(anon, `/api/gates/pin/${first.split('/').at(-1)}`, about, photo)).status].join() === '410,410,410', 'a letter changed, a short one and the stopped one: 410')
  const a = await phone({ lat: 6.2301, lng: 0.09 }, { within: 140 })
  await open(a.page, second)
  await a.page.getByText('I can\'t take a photo now').click()
  await a.page.getByText('Only sure to within 140 m').waitFor({ timeout: 40_000 })
  await axe(a.page, 'a phone that isn\'t sure')
  await shot(a.page, 'ask-2-unsure')
  await a.ctx.setGeolocation({ latitude: 6.31, longitude: 0.09, accuracy: 5 })
  await a.page.getByRole('button', { name: 'Try again' }).click()
  await a.page.getByText(/This is \d+ km from/).waitFor({ timeout: 20_000 })
  await shot(a.page, 'ask-3-far')
  await a.ctx.close()
  const off = await phone(null)
  await open(off.page, second)
  await off.page.getByText('I can\'t take a photo now').click()
  await off.page.getByText('Your phone isn\'t sharing where you are').waitFor({ timeout: 20_000 })
  await shot(off.page, 'ask-4-no-location')
  await off.ctx.close()
  await q(`UPDATE gate_ask SET ends_at = now() - interval '1 minute' WHERE product_id = $1`, [tour])
  check(await codes(second) === 410, 'past its days: 410')
  const ended = await phone(null)
  await open(ended.page, second)
  await shot(ended.page, 'ask-5-ended')
  await ended.ctx.close()

  r = await hostAdmin('GET', ASK)
  check(r.json.theirs === true && r.json.page.version === null && r.json.page.gate?.landmark === 'Total station', 'the host sees the partner\'s gate, and that it is theirs')
  const mine = { landmark: 'Total station', place: 'across', side: 'right', from: 'Accra', to: 'Akosombo', look: 'Green door', pin: null, there: false }
  check((await pin(owner, ASK, { ...mine, seen: null })).status === 403, 'the partner can\'t save the host\'s')
  r = await pin(hostAdmin, ASK, { ...mine, seen: null })
  const now = await q(`SELECT kind, product_id, place, look, lat, checked_on, photo_id, version FROM gate WHERE organization_id = ANY($1) ORDER BY kind`, [[walks.id, host]])
  check(r.status === 200 && now.length === 2 && now[0].place === 'after' && now[1].place === 'across' && now[1].lat === now[0].lat && now[1].photo_id && now[1].photo_id !== now[0].photo_id, `the host's answers make one for that product alone, from the partner's pin and photo; theirs stays (${r.status} ${r.json?.statusMessage ?? ''})`)
  const stale = await pin(hostAdmin, ASK, { ...mine, look: 'Red door', seen: 7 })
  check(stale.status === 409, `an older page: ${stale.status} ${stale.json?.statusMessage}`)
  await q(`UPDATE product SET status = 'published' WHERE id = $1`, [tour])
  await open(g.page, `${PUBLIC}/${SLUG.tour}`)
  check(await h1() === 'Across from the Total station, on your right', `its own link shows its own gate: ${await h1()}`)
  await shot(g.page, 'link-6-across')
  await open(h.page, `/admin/senchi/catalogue/products/${tour}`)
  await h.page.locator('#gate').scrollIntoViewIfNeeded()
  if (SHOTS) await h.page.locator('#gate').screenshot({ path: `${SHOTS}/host-2-own.png` })

  console.log('== back to the partner\'s')
  await open(h.page, `/admin/senchi/catalogue/products/${tour}`)
  h.page.once('dialog', x => x.accept())
  await h.page.getByRole('button', { name: 'Use theirs again' }).click()
  await waitFor(async () => (await q(`SELECT 1 FROM gate WHERE product_id = $1`, [tour])).length, n => n === 0, { ceilingMs: 15_000 })
  await open(g.page, `${PUBLIC}/${SLUG.tour}`)
  const back = await one('SELECT meeting_point FROM product WHERE id = $1', [tour])
  check(await h1() === '80 m after the Total station, on your left' && back.meeting_point.includes('80 m after') && (await fetch(`${H}${ASK}?seen=1`, { method: 'DELETE', headers: { origin: H, cookie: hostAdmin.cookies() } })).status === 409, `its own is off, and it follows the partner's again; twice is refused: ${await h1()}`)
  await h.ctx.close()
  const fresh = await hostAdmin('POST', '/api/host/senchi/products', { slug: `gate-new-${s}`, name: 'Made after the gate', kind: 'experience', priceBasis: 'per_person', bookingMode: 'instant', partnershipId: walks.deal })
  if (fresh.json?.id) made.products.push(fresh.json.id)
  const born = fresh.json?.id && await one('SELECT meeting_point, lat FROM product WHERE id = $1', [fresh.json.id])
  check(born?.lat === GATE.lat && born.meeting_point.includes('Total station'), `a product made now meets there from the start (${fresh.status}, ${born?.meeting_point})`)

  console.log('== a lane, no photo, nothing near it')
  r = await pin(hostAdmin, ASK, { ...mine, place: 'lane', side: null, from: null, to: null, photoOff: true, seen: null })
  await open(g.page, `${PUBLIC}/${SLUG.tour}`)
  check(r.status === 200 && await h1() === 'Down the lane by the Total station' && !(await g.page.getByRole('button', { name: /^From / }).count()), `one way in: ${await h1()}`)
  await axe(g.page, 'a lane with no photo')
  await shot(g.page, 'link-7-lane')
  r = await pin(hostAdmin, ASK, { landmark: '', place: null, side: null, from: null, to: null, look: '', pin: { lat: 6.2037, lng: 0.0891, within: null }, there: false, seen: 1 })
  await open(g.page, `${PUBLIC}/${SLUG.tour}`)
  check(r.status === 200 && /^Gorge Walks .*' gate$|^Gorge Walks .*'s gate$/.test(await h1()) && !/Checked at the gate/.test(await words(g.page)), `a pin alone: ${await h1()}, and it doesn't say it was checked`)
  await shot(g.page, 'link-8-pin-only')

  console.log('== the morning message')
  await sameDayFor(12)
  await setting('rules.messages', { tripFirstDays: 7, tripSecondDays: 2, tripTodayFrom: 300, tripTodayLead: 180, balanceDaysAhead: 3, partnerReconfirmHours: 24, reviews: 'on', reviewDays: 1, openings: 'on', openingWaitMinutes: 60, partnerAnswers: 'buttons', urgentTextMinutes: 30, undeliveredHours: 12, missesBeforePerson: 2, chatEmailGapHours: 1 })
  const [b1, b2] = [await book(SLUG.walk, GUEST), await book(SLUG.walk, TEXTED)]
  const live = await phone({ lat: 5.6, lng: -0.19 })
  for (const b of [b1, b2]) await moveTo(b.code, 0)
  boss = new PgBoss({ connectionString: url, schedule: false, supervise: false })
  boss.on('error', () => {})
  await boss.start()
  await waitFor(async () => {
    await runJob(db, boss, 'whatsapp.sweep').catch(() => {})
    return whats(GUEST, 'trip_today').length && texts(TEXTED).some(t => /Meet at \d\d:\d\d, 80 m/.test(t))
  }, x => x, { ceilingMs: 60_000, everyMs: 2000 })
  const morning = whats(GUEST, 'trip_today')[0]
  const way = `80 m after the Total station, on your left from Accra. Blue gate. Hoot twice. ${H}${PUBLIC}/${SLUG.walk}`
  check(!!morning && values(morning).some(v => /^Meet at \d\d:\d\d, /.test(v) && v.endsWith(`, ${way}`)), `by WhatsApp: ${morning && values(morning).find(v => v.startsWith('Meet'))}`)
  const text = texts(TEXTED).find(t => /Meet at \d\d:\d\d, 80 m/.test(t)) ?? ''
  check(text.includes(way), `by text (${text.length} characters): ${text}`)
  await open(live.page, `/booking/${b1.code}?token=${encodeURIComponent(b1.token)}`)
  check((await words(live.page)).includes('80 m after the Total station'), 'their booking\'s page has it on the day')
  await axe(live.page, 'the booking on its day')
  await shot(live.page, 'booking-today')

  console.log('== the gate moves')
  await open(p.page, `/admin/${SLUG.partner}/partner/gate`)
  await p.page.getByRole('button', { name: 'Change it' }).click()
  await p.ctx.setGeolocation({ latitude: MOVED.lat, longitude: MOVED.lng, accuracy: 140 })
  await takePhoto(p.page, 'Take a new photo', photo2)
  await p.page.getByRole('button', { name: 'Save' }).click()
  const wait = await p.page.getByText('Wait for the pin, or say the gate hasn\'t moved.').isVisible()
  check(wait && (await one(`SELECT version FROM gate WHERE organization_id = $1 AND kind = 'business'`, [walks.id])).version === 2, 'a new photo with no new pin isn\'t saved over the old pin')
  await p.ctx.setGeolocation({ latitude: MOVED.lat, longitude: MOVED.lng, accuracy: 4 })
  r = await pin(owner, MINE, { ...about, look: 'Red gate', pin: { ...MOVED, within: 4 }, landmarkPin: { ...STATION, within: 5 } }, photo2)
  await open(g.page, `${PUBLIC}/${SLUG.walk}`)
  check(r.status === 200 && /The gate moved on/.test(await words(g.page)) && /^230 m after/.test(await h1()), `the link already sent shows the new one, and says it moved: ${await h1()}`)
  await shot(g.page, 'link-9-moved')
  await open(live.page, `/booking/${b1.code}?token=${encodeURIComponent(b1.token)}`)
  check(/230 m after/.test(await words(live.page)), 'and so does the booking')
  const gone = await waitFor(async () => (await fetch(`${H}${photoAt}`)).status, x => x === 404, { ceilingMs: 20_000 })
  check(gone === 404, 'the photo before it is gone')

  console.log('== off sale')
  await q(`UPDATE product SET status = 'unpublished' WHERE id = ANY($1)`, [[walk, tour]])
  await open(g.page, `${PUBLIC}/${SLUG.walk}`)
  const closed = await anon('GET', `/api/gates/at/${SLUG.partner}/${SLUG.walk}`)
  const newPhoto = (await one(`SELECT photo_id AS id FROM gate WHERE organization_id = $1 AND kind = 'business'`, [walks.id])).id
  check(closed.json?.state === 'off' && !closed.text.includes('6.20') && /isn't taking guests now/.test(await words(g.page)) && await codes(`/api/gates/photo/${newPhoto}/750.webp`) === 404, 'the link says they take no guests now, with no pin, no words and no photo')
  await axe(g.page, 'off sale')
  await shot(g.page, 'link-10-off-sale')
  await open(live.page, `/booking/${b1.code}?token=${encodeURIComponent(b1.token)}`)
  check(/230 m after/.test(await words(live.page)), 'somebody who has booked still sees where to go')
  await shot(live.page, 'booking-off-sale')
  const pic = await live.page.evaluate(() => [...document.images].filter(i => i.src.includes('/api/gates/photo/')).map(i => i.naturalWidth))
  check(pic.length > 0 && pic.every(w => w > 0), `with the photo, at an address of their own (${pic})`)

  console.log('== a guest\'s own gate')
  const ride = await book(SLUG.car, GUEST)
  await moveTo(ride.code, 2)
  const RIDE = `/api/bookings/${ride.code}/gate?token=${encodeURIComponent(ride.token)}`
  check([(await anon('GET', `/api/bookings/${ride.code}/gate`)).status, (await anon('GET', `/api/bookings/${ride.code}/gate?token=wrong`)).status, (await pin(anon, `/api/bookings/${ride.code}/gate?token=wrong&line=${ride.line}`, { pin: { ...HOME, within: 5 } })).status].every(x => x >= 400 && x < 500), 'without their booking\'s own link: refused')
  const u = await phone(HOME)
  await open(u.page, `/booking/${ride.code}?token=${encodeURIComponent(ride.token)}`)
  await shot(u.page, 'guest-0-booking')
  await open(u.page, `/pickup/${ride.code}?token=${encodeURIComponent(ride.token)}`)
  await u.page.getByText('I\'m standing at it').click()
  await u.page.getByText(/sure to within 6 m/).waitFor({ timeout: 20_000 })
  await axe(u.page, 'pinning a home')
  await shot(u.page, 'guest-1-pin')
  r = await pin(anon, `${RIDE}&line=${ride.line}`, { landmark: 'the big mango tree', look: 'Black gate, ring the bell', pin: { ...HOME, within: 6 }, there: true, spot: { x: 50, y: 50 } }, photo)
  check(r.status === 200 && r.json.rides[0].gate?.landmark === 'the big mango tree', `pinned (${r.status} ${r.json?.statusMessage ?? ''})`)
  await open(u.page, `/pickup/${ride.code}?token=${encodeURIComponent(ride.token)}`)
  await shot(u.page, 'guest-2-pinned')
  const GIVE = slug => `/api/partner/${slug}/drivers/${ride.line}/gate`
  r = await other('POST', GIVE(SLUG.other))
  check(r.status === 403, `two days before, whoever drives them can't open it: ${r.status} ${r.json?.statusMessage}`)
  await moveTo(ride.code, 0)
  const given = [(await anon('POST', GIVE(SLUG.other))).status, (await owner('POST', GIVE(SLUG.partner))).status, (await owner('POST', GIVE(SLUG.other))).status, (await hostAdmin('POST', GIVE('senchi'))).status]
  check(given.join() === '401,404,403,404', `on the day: signed out 401, another partner 404 and 403, the host whose partner says for itself 404 (${given})`)
  r = await other('POST', GIVE(SLUG.other))
  const key = r.json?.path ?? '/gate/none'
  check(r.status === 200 && /^\/gate\/[\w-]{22}\.[\w-]{22}$/.test(key), `whoever drives them gets the link (${r.status} ${r.json?.statusMessage ?? ''})`)
  const list = await other('GET', `/api/partner/${SLUG.other}/drivers`)
  check(list.status === 200 && !list.text.includes('5.638') && !list.text.includes(key.slice(6)) && list.text.includes('"open":true'), 'their list says there is one, and holds neither the pin nor the link')
  const d = await phone(null, { worker: true })
  await open(d.page, key)
  const shown = await words(d.page)
  check(/big mango tree/.test(shown) && /Black gate/.test(shown) && !shown.includes(NAME) && !shown.includes(ride.code) && (await d.page.locator('[data-directions]').first().getAttribute('href')).startsWith(`geo:${HOME.lat},${HOME.lng}`), 'the driver\'s page: the way, and nobody\'s name or code')
  await axe(d.page, 'the driver\'s page')
  await shot(d.page, 'guest-3-driver')
  const guestPhoto = (await one(`SELECT photo_id AS id FROM gate WHERE booking_line_id = $1`, [ride.line])).id
  check([await codes(`/api/gates/photo/${guestPhoto}/750.webp`), await codes(`${key.slice(0, -1)}${key.at(-1) === 'A' ? 'B' : 'A'}`)].join() === '404,410', 'its photo by itself is a 404, and a letter changed in the link ends it')
  const cab = await phone(null, { wide: true, as: other })
  await open(cab.page, `/admin/${SLUG.other}/partner/drivers`)
  await axe(cab.page, 'the drivers\' list')
  await shot(cab.page, 'guest-4-drivers')
  await cab.ctx.close()
  // It leaves the driver's phone once it is over, whichever page of ours they open next
  const onPhone = () => d.page.evaluate(async () => (await (await caches.open('senchi-gates')).keys()).filter(k => k.url.includes('/gate/')).length + (await (await caches.open('senchi-gate-photos')).keys()).length)
  const had = await waitFor(onPhone, n => n >= 3, { ceilingMs: 30_000 })
  await d.page.evaluate(() => { const e = JSON.parse(localStorage.getItem('senchi-gate-ends')); for (const k in e) e[k].at = Date.now() - 1000; localStorage.setItem('senchi-gate-ends', JSON.stringify(e)) })
  await open(d.page, '/saved')
  check(had >= 3 && await waitFor(onPhone, n => n === 0, { ceilingMs: 10_000 }) === 0 && !await d.page.evaluate(() => localStorage.getItem('senchi-gate-ends')), `kept for no signal (${had} things), and gone from the phone once it is over`)
  // Moved: the link for the day before opens nothing, and the new day's isn't open yet
  await moveTo(ride.code, 3)
  check(await codes(key) === 410, 'the ride moves to another day: the link given for this one stops')
  await moveTo(ride.code, 0)
  check(await codes(key) === 200, 'and back')
  // Two nights: whoever takes them home needs it on the last day
  await moveTo(ride.code, -2)
  const night = (await one(`INSERT INTO booking_line (id, organization_id, booking_id, product_id, supplier_organization_id, product_slug, label, booking_mode, sort_order, on_date, status) SELECT gen_random_uuid(), $2, b.id, p.id, p.supplier_organization_id, p.slug, p.name, p.booking_mode, 9, b.on_date, 'held' FROM booking b, product p WHERE b.code = $1 AND p.kind = 'stay_night' AND p.organization_id = $2 LIMIT 1 RETURNING id`, [ride.code, host])).id
  await q('UPDATE booking SET nights = 2 WHERE code = $1', [ride.code])
  r = await other('POST', GIVE(SLUG.other))
  check(r.status === 200 && await codes(r.json.path) === 200, `a trip of two nights: it opens on the day they go home (${r.status})`)
  await q('DELETE FROM booking_line WHERE id = $1', [night])
  check(await codes(key) === 410 && (await other('POST', GIVE(SLUG.other))).status === 410, 'the trip is over: the link has stopped, and no new one is given')
  await open(d.page, key).catch(() => {})
  check(/stopped/i.test(await words(d.page)) && !/mango/.test(await words(d.page)), 'and its page says so')
  await shot(d.page, 'guest-5-ended')
  await runJob(db, boss, 'gates.guests-clear')
  check(!(await one('SELECT id FROM gate WHERE booking_line_id = $1', [ride.line])), 'that night it is deleted')
  const last = await book(SLUG.car, GUEST)
  await pin(anon, `/api/bookings/${last.code}/gate?token=${encodeURIComponent(last.token)}&line=${last.line}`, { landmark: '', look: '', pin: { ...HOME, within: 6 }, there: true })
  check(!!(await one('SELECT id FROM gate WHERE booking_line_id = $1', [last.line])), 'another, with a pin alone')
  r = await anon('DELETE', `/api/bookings/${last.code}/gate?token=${encodeURIComponent(last.token)}&line=${last.line}`)
  check(r.status === 200 && !(await one('SELECT id FROM gate WHERE booking_line_id = $1', [last.line])), `taken off by the guest (${r.status})`)
  for (const x of [p, g, wide, live, u, d]) await x.ctx.close()

  console.log('== nothing private is written down')
  const kinds = {}
  for (const k of ['gate.pinned', 'gate.changed', 'gate.asked', 'gate.given', 'gate.removed', 'gate.guests_cleared']) kinds[k] = (await events(k)).length
  check(Object.values(kinds).every(n => n > 0), `each is in the event log (${JSON.stringify(kinds)})`)
  const private_ = [NAME, '240000091', '240000092', '205550191', '6.2036', '5.6387', 'mango', token, first.split('/').at(-1), key.slice(6), ride.token]
  const trail = JSON.stringify(await q('SELECT e.*, w.about, w.reason, w.error FROM activity_event e LEFT JOIN activity_words w ON w.event_id = e.id WHERE e.at >= $1', [startedAt]))
  const out = readFileSync(LOG, 'utf8').slice(logFrom)
  const inTrail = private_.filter(x => trail.includes(x)), inLog = private_.filter(x => out.includes(x))
  check(!inTrail.length && !inLog.length && out.length > 1000 && !out.includes('[unhandled]'), `no name, number, pin, landmark or link in either log (event log: ${inTrail.join() || 'none'}; server: ${inLog.join() || 'none'})`)
}

const before = await q(`SELECT key, value, updated_by, updated_at FROM platform_setting WHERE key = 'rules.messages'`)
try { await work() }
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await browser?.close().catch(() => {})
  await boss?.stop({ graceful: false }).catch(() => {})
  const photos = (await q(`SELECT photo_id AS id FROM gate WHERE organization_id = ANY($1) OR product_id = ANY($2)`, [made.orgs, made.products])).flatMap(x => x.id ?? [])
  if (photos.length) console.log(`   ${photos.length} photos' copies stay in this machine's store`)
  await stop().catch(() => {})
  closeSync(log)
  await q(`DELETE FROM platform_setting WHERE key = 'rules.messages'`)
  for (const x of before) await q('INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, $4)', [x.key, JSON.stringify(x.value), x.updated_by, x.updated_at])
  await q(`DELETE FROM message_log WHERE created_at >= $1`, [startedAt])
  await q('DELETE FROM whatsapp_event WHERE received_at >= $1', [startedAt])
  await q('DELETE FROM whatsapp_chat WHERE contact = ANY($1)', [[GUEST, TEXTED, PARTNER]])
  await q('DELETE FROM money_attention WHERE booking_code = ANY($1)', [made.codes])
  for (const t of ['payment_refund', 'hold', 'payment']) await q(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [made.codes])
  await q('DELETE FROM booking WHERE code = ANY($1)', [made.codes])
  await q('DELETE FROM payment_event WHERE event_key = ANY($1)', [made.eventKeys])
  await q('DELETE FROM slot WHERE product_id = ANY($1)', [made.products])
  await q('DELETE FROM product WHERE id = ANY($1)', [made.products])
  await q('DELETE FROM "user" WHERE id = ANY($1)', [made.users])
  await q('DELETE FROM partnership WHERE partner_organization_id = ANY($1)', [made.orgs])
  await q('DELETE FROM organization WHERE id = ANY($1)', [made.orgs])
  await db.end()
  paystack.close()
  for (const x of [meta, arkesel]) x.close()
}
if (failures.length) {
  console.error(`\n${failures.length} gate check(s) failed:\n${failures.map(f => `  ${f}`).join('\n')}`)
  process.exit(1)
}
console.log('\nAll gate checks passed')
