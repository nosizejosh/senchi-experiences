#!/usr/bin/env node
/**
 * The guide, the atlas's public pages (#1128, D514 to D516), end to end, with
 * stand-ins for Meta and Arkesel. Starts its own copy of the production build
 * with WhatsApp on and bookings open, as tips-check.mjs does: no other server
 * may run on this database.
 *
 * - off, as it ships: no page, no photo, nothing in the sitemap or llms.txt,
 *   and nobody can ask to be told;
 * - only sys-admins write and publish, publishing only with two-step sign-in,
 *   a confirm and the very words that were read; words with a price, a number,
 *   a link, a pin or the name of who to ask for are refused;
 * - a page that can't be booked says its nearest town and nothing nearer:
 *   no contact, rate, pin, gate, meeting place or way there, on the page, in
 *   its data, the public API, the sitemap or llms.txt;
 * - not for sale, no yes on file, a no, turned down, only heard of, or in no
 *   open area: no page, the moment it is so;
 * - Tell me when: a number or an email, one tick, the same person once, never
 *   said back; the counts for staff and scouts alone; enough people put it
 *   first on the scouts' list;
 * - on sale: one message each, to who asked before, never twice, none after
 *   STOP or forgetting; then its page says Book, and it joins the public API;
 * - a number asked about, copied and forgotten as any guest's (R35);
 * - with no signal: the guide from the phone and how old it is, the map that
 *   can't come, and an ask kept on the phone that goes by itself;
 * - the way in, the map, the sheets and the office card in a real browser,
 *   with axe at two sizes; no number, email or name in the log or an event.
 *
 * Usage: SERVER_LOG=server.log NODE_ENV=test node scripts/guide-check.mjs
 * Needs the smoke test's environment and the catalogue seeds. Removes what it
 * made. SHOTS=<folder> keeps pictures; BUILD_OUTPUT runs another build.
 */
import { spawn } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { unpublishThenClear } from './lib/public-cache.mjs'
import { checker, person, runJob, savePrice, waitFor, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') { console.error('Refusing to run with NODE_ENV=production'); process.exit(2) }
const H = 'http://localhost:3000'
if (!process.env.BUILD_OUTPUT) requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS } = process.env
if (!url || !adminEmails || !adminPassword) { console.error('Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD'); process.exit(2) }
if (await fetch(`${H}/api/health`).catch(() => null)) { console.error('Stop the server on port 3000 first: its jobs would take these messages'); process.exit(2) }
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

const { check, failures } = checker()
const LOG = process.env.SERVER_LOG ?? '/tmp/guide-check.log'
const logFrom = (() => { try { return readFileSync(LOG, 'utf8').length } catch { return 0 } })()
/** Letters alone: words with it in pass the guard on numbers */
const s = randomUUID().replace(/[^a-f]/g, '').slice(0, 5).padEnd(5, 'q')
const started = new Date().toISOString()
const adminEmail = adminEmails.split(',')[0].trim()
const [TOKEN, SECRET, PHONE_ID] = ['ci-guide-token', 'ci-guide-secret', '100200300400503']
const n = i => `+2332400007${String(i).padStart(2, '0')}`
const [EFUA, KWAME, STOPPER, GONE, LATE, WRONG, RIGHT, OFFLINE] = [10, 11, 12, 13, 14, 15, 16, 17].map(n)
const MAIL = `guide-${s}@example.test`
const local = p => p.replace('+233', '0')
const MONEY = 98_765
/** What no page may give away of a place that can't be booked */
const WHO = `Akosua Testerman${s}`, PHONE = '+233555990117', RATE = `Lamp hour ${s}`, MEETING = `Blue kiosk ${s}`, WAY = `Left at the broken sign ${s}`, NOTE = `Heard from a driver ${s}`, NAMED = `Lamps man at the jetty ${s}`
const PIN = { lat: 6.22371, lng: 0.08893 }, MEET = { lat: 6.22468, lng: 0.08757 }
const SECRETS = [WHO, `Testerman${s}`, PHONE, local(PHONE), PHONE.slice(4), RATE, '987.65', String(MONEY), MEETING, WAY, NOTE, NAMED, '6.2237', '0.0889', '6.2246', '0.0875']

const wa = []
const meta = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    const body = JSON.parse(raw || '{}')
    wa.push({ to: `+${body.to}`, body })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ messages: [{ id: `wamid.${s}${wa.length}` }] }))
  })
})
await new Promise(ok => meta.listen(4014, '127.0.0.1', ok))
const arkesel = createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ status: 'success', data: [{ id: 'ark-1' }] })) }) })
await new Promise(ok => arkesel.listen(4011, '127.0.0.1', ok))

const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (text, params = []) => (await db.query(text, params)).rows
const one = async (text, params) => (await q(text, params))[0]
const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
boss.on('error', () => {})
const log = openSync(LOG, 'a')
const server = spawn(process.execPath, [`${process.env.BUILD_OUTPUT ?? '.output'}/server/index.mjs`], {
  env: {
    ...process.env, NODE_ENV: 'production', PORT: '3000', NUXT_APP_URL: H, NUXT_PUBLIC_BOOKING_OPEN: 'true', NUXT_MESSAGES_LIVE: 'false', NUXT_MESSAGES_ALLOWLIST: [EFUA, KWAME, STOPPER, GONE, LATE, OFFLINE].join(','), NUXT_CONCIERGE_WHATSAPP_ENABLED: 'false',
    NUXT_SMS_PROVIDER: 'arkesel', NUXT_SMS_API_KEY: 'ci-sms-dummy', NUXT_SMS_SENDER_ID: 'SenchiCI', NUXT_SMS_API_BASE: 'http://localhost:4011',
    NUXT_WHATSAPP_ENABLED: 'true', NUXT_WHATSAPP_ACCESS_TOKEN: TOKEN, NUXT_WHATSAPP_PHONE_NUMBER_ID: PHONE_ID, NUXT_WHATSAPP_APP_SECRET: SECRET, NUXT_WHATSAPP_VERIFY_TOKEN: 'ci-guide-verify-token-012', NUXT_WHATSAPP_API_BASE: 'http://localhost:4014'
  },
  stdio: ['ignore', log, log]
})
const exited = new Promise(resolve => server.once('exit', resolve))

const admin = person(H), anon = person(H)
const made = { entries: [], areas: [], products: [], users: [], prospects: [] }
const A = '/api/admin/atlas', G = '/api/admin/guide'
let ip = 0
const guest = (method, path, body) => anon(method, path, body, `10.151.${Math.floor(ip / 250)}.${ip++ % 250 + 1}`)
const setRules = (group, change) => withTwoStep(db, adminEmail, async () => {
  const now = (await admin('GET', `/api/admin/rules/${group}`)).json
  const r = await admin('PUT', `/api/admin/rules/${group}`, { settings: { ...now.settings, ...change }, reason: `Guide check ${s}`, basedOn: now.updatedAt })
  if (r.status !== 200) throw new Error(`${group} settings returned ${r.status} ${r.text.slice(0, 200)}`)
})
const twoStep = work => withTwoStep(db, adminEmail, work)
const change = (id, body) => admin('PATCH', `${A}/${id}`, body)
const yes = { consentWho: 'The family', consent: 'yes', consentOn: started.slice(0, 10) }
/** An entry as the office makes one: a pin, a contact, a yes */
async function entry(name, more = {}, phone = local(PHONE)) {
  const r = await admin('POST', A, { name: `${name} ${s}`, category: 'water', ...PIN, contactName: WHO, contactPhone: phone, sourceNote: NOTE })
  const id = r.json?.id
  if (!id) throw new Error(`no entry: ${r.status} ${r.text.slice(0, 200)}`)
  if (!made.entries.includes(id)) made.entries.push(id)
  const c = await change(id, { ...yes, ...more })
  if (c.status !== 200) throw new Error(`entry not changed: ${c.status} ${c.text.slice(0, 200)}`)
  return id
}
const words = (title, more = {}) => ({ title, lead: 'Go out on the Volta after dark with a fisherman and his lamps.', story: 'The boats go out once it is fully dark. A lamp hangs over the side and the fish come up to the light.', howLong: 'About three hours', photoId: null, photoAlt: null, seal: null, ...more })
const write = (id, body, who = admin) => who('PUT', `${G}/${id}/words`, body)
const office = async id => (await admin('GET', `${G}/${id}`)).json
const publish = async (id, who = admin) => twoStep(async () => who('POST', `${G}/${id}/publish`, { confirm: true, seal: (await office(id)).page?.seal ?? 'none' }))
/** Written and up, as the office does it; its address */
async function up(id, title, more) {
  const w = await write(id, words(title, more))
  if (w.status !== 200) throw new Error(`words not kept: ${w.status} ${w.text.slice(0, 200)}`)
  const r = await publish(id)
  if (r.status !== 200) throw new Error(`not published: ${r.status} ${r.text.slice(0, 200)}`)
  return r.json.path
}
const tell = (page, more) => guest('POST', '/api/guide/tell', { page, consent: true, wording: `Message me once, on WhatsApp, by text or by email, when ${more.title} can be booked. I can stop it at any time.`, ...Object.fromEntries(Object.entries(more).filter(([k]) => k !== 'title')) })
const waits = page => q('SELECT w.* FROM guide_wait w JOIN guide_page p ON p.id = w.page_id WHERE p.slug = $1 ORDER BY w.created_at', [page])
const opened = () => runJob(db, boss, 'guide.opened')
const told = (to, from = 0) => wa.slice(from).filter(x => x.to === to)
let browser
const before = await q(`SELECT key, value FROM platform_setting WHERE key = 'rules.guide'`)

try {
  await waitFor(() => fetch(`${H}/api/health`).catch(() => null), r => r?.ok, { ceilingMs: 90_000 })
  await boss.start()
  await waitFor(async () => (await q(`SELECT 1 FROM pgboss.queue WHERE name = 'guide.opened'`)).length, x => x === 1, { ceilingMs: 60_000 })
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  await q(`DELETE FROM platform_setting WHERE key = 'rules.guide'`)
  r = await admin('POST', '/api/admin/scouts/areas', { name: `Guide check ${s}`, lat: 6.22, lng: 0.09, radiusMetres: 5000 })
  made.areas.push(r.json.id)
  const staffPassword = `Gu-${s}-Passw0rd!`
  async function someone(name, role) {
    const email = `guide-${name}-${s}@example.com`
    await admin('POST', '/api/auth/admin/create-user', { email, password: staffPassword, name: `Guide check ${name}`, role: 'user' })
    const u = await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])
    made.users.push(u.id)
    await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $1, $2, now() FROM organization WHERE slug = '82brands'`, [u.id, role])
    const who = person(H)
    const x = await who('POST', '/api/auth/sign-in/email', { email, password: staffPassword }, `10.152.0.${++ip}`)
    if (x.status !== 200) throw new Error(`${name} sign-in returned ${x.status}`)
    return { who, id: u.id }
  }
  const staff = await someone('staff', 'admin')
  const scout = await someone('scout', 'scout')
  await admin('PUT', `/api/admin/scouts/areas/${made.areas[0]}/scouts`, { scouts: [scout.id] })

  console.log('== off, as it ships')
  const TITLE = `Lamp fishing ${s}`
  const lamps = await entry(NAMED, { rates: [{ label: RATE, pesewas: MONEY, basis: 'per_person' }], days: [5, 6], months: [11, 12, 1, 2, 3], meetingLat: MEET.lat, meetingLng: MEET.lng, meetingNote: MEETING, accessNote: WAY, verifiedOn: started.slice(0, 10) })
  const path = await up(lamps, TITLE)
  const slug = path.split('/').at(-1)
  const offPaths = ['/guide', path, '/api/guide', `/api/guide/places/${slug}`, `/api/guide/photos/${slug}`]
  let got = []
  for (const p of offPaths) got.push((await guest('GET', p)).status)
  check(got.every(x => x === 404), `published, and there is no page while the guide is off (${got})`)
  r = await tell(slug, { title: TITLE, phone: local(EFUA) })
  check(r.status === 404, `nor can anybody ask to be told (${r.status})`)
  got = []
  for (const p of ['/sitemap.xml', '/llms.txt', '/llms-full.txt', '/api/v1/guide']) { const x = await guest('GET', p); got.push(x.status === 200 && !x.text.includes(slug) && !x.text.includes('/guide')) }
  check(got.every(Boolean), `and nothing points at it from the sitemap, llms.txt or the public API (${got})`)

  console.log('== who may write and publish')
  const second = await entry('Second jetty', {}, '0555990119')
  for (const [name, who, want] of [['signed out', anon, 401], ['82Brands\' admin who isn\'t a sys-admin', staff.who, 403], ['a scout', scout.who, 403]]) {
    got = []
    for (const [m, p, b] of [['GET', `${G}/${second}`], ['GET', `${G}/asked`], ['PUT', `${G}/${second}/words`, words('Mine')], ['POST', `${G}/${second}/publish`, { confirm: true, seal: 'x' }], ['POST', `${G}/${second}/off`]]) got.push((await who(m, p, b)).status)
    check(got.every(x => x === want), `${name}: ${want} on all five routes (${[...new Set(got)]})`)
  }
  const bad = [['a price', { story: 'It costs GH₵ 200 and the boats go out once it is fully dark every night.' }], ['a phone', { lead: 'Ring 024 555 0199 and go out on the Volta after dark.' }], ['a link', { lead: 'See www.lampfishing.com and go out on the Volta after dark.' }], ['the way there', { story: 'Turn left at the second junction. The boats go out once it is fully dark.' }], ['a pin', { story: 'The boats wait at 6.22371, 0.08893 once it is fully dark, every single night.' }], ['who to ask for', { story: `Ask for Akosua at the water and she takes you out on the boats once it is dark.` }], ['their number in parts', { story: 'The boats go out once it is fully dark, 555 then 990 then 119, and the fish come up.' }]]
  for (const [what, w] of bad) { r = await write(second, words('Second jetty at dusk', w)); check(r.status === 422, `words with ${what} → 422 (got ${r.status} ${r.json?.statusMessage ?? ''})`) }
  r = await write(second, words('Second jetty at dusk'))
  const sealed = r.json?.seal
  check(r.status === 200 && !!sealed, `clean words are kept (${r.status})`)
  r = await write(second, words('Second jetty at dusk')); check(r.status === 409, `over words somebody saved meanwhile → 409 (got ${r.status})`)
  r = await admin('POST', `${G}/${second}/publish`, { confirm: true, seal: sealed }); check(r.status === 403, `publishing without two-step sign-in → 403 (got ${r.status})`)
  r = await twoStep(() => admin('POST', `${G}/${second}/publish`, { seal: sealed })); check(r.status === 400, `without the confirm → 400 (got ${r.status})`)
  r = await twoStep(() => admin('POST', `${G}/${second}/publish`, { confirm: true, seal: '2020-01-01T00:00:00.000Z' })); check(r.status === 409, `with words that aren't the ones read → 409 (got ${r.status})`)
  r = await publish(second); const secondSlug = r.json?.path?.split('/').at(-1)
  check(r.status === 200 && secondSlug === 'second-jetty-at-dusk', `with both, it is up at its own address (${r.status} ${r.json?.path})`)
  const live = (await office(second)).page.seal
  r = await write(second, words('Second jetty by night', { seal: live })); check(r.status === 403, `changing words guests can read asks for two-step sign-in too (got ${r.status})`)
  r = await twoStep(() => write(second, words('Second jetty by night', { seal: live }))); check(r.status === 400, `and the confirm (got ${r.status})`)
  r = await twoStep(() => write(second, words('Second jetty by night', { seal: live, confirm: true }))); check(r.status === 200 && (await office(second)).page.path === `/guide/${secondSlug}`, `then they change, and its address doesn't (${r.status})`)
  const ev = await q(`SELECT action FROM activity_event WHERE action LIKE 'guide.%' AND at >= $1`, [started])
  check(ev.filter(e => e.action === 'guide.published').length === 2 && ev.some(e => e.action === 'guide.words_saved'), `each is an event (${ev.length})`)

  console.log('== on, and what a page never gives away')
  await setRules('guide', { guide: 'on', wantedBy: 3, wantedDays: 30 })
  await waitFor(() => guest('GET', '/api/guide'), x => x.status === 200, { ceilingMs: 90_000, everyMs: 1000 })
  const areaSlug = (await one('SELECT guide_slug AS s FROM field_area WHERE id = $1', [made.areas[0]])).s
  const seen = {}
  for (const p of [path, `/api/guide/places/${slug}`, `/guide/in/${areaSlug}`, `/api/guide/in/${areaSlug}`, '/guide', '/api/guide', '/sitemap.xml', '/llms.txt', '/llms-full.txt', '/api/v1/guide', '/api/v1/openapi.json']) seen[p] = await guest('GET', p)
  check(Object.values(seen).every(x => x.status === 200), `every page and answer opens (${Object.values(seen).map(x => x.status)})`)
  const leaks = Object.entries(seen).flatMap(([p, x]) => SECRETS.filter(w => x.text.includes(w)).map(w => `${p}: ${w}`))
  check(!leaks.length, `a place that can't be booked gives away no contact, rate, pin, gate, meeting place or way there, on any of ${Object.keys(seen).length} (${leaks.join('; ') || 'nothing'})`)
  const page = seen[path].text
  check(!/maps\.google|google\.com\/maps|\/at\/|geo:|"GeoCoordinates"|Directions/.test(page), 'nor a map link, a gate link or directions')
  const data = seen[`/api/guide/places/${slug}`].json
  check(data.town === 'Senchi' && !data.book && !data.price && !('lat' in data), `it says only the nearest town (${data.town})`)
  const town = seen[`/api/guide/in/${areaSlug}`].json.map.towns.find(t => t.name === 'Senchi') ?? { name: '', lat: 0, lng: 0 }  // the towns come in the places' order, which other areas' places can change
  check(town.name === 'Senchi' && Math.abs(town.lat - PIN.lat) > 0.001 && !seen[`/api/guide/in/${areaSlug}`].json.map.pins.length, `its glow is the town's own middle, and it has no pin (${town.lat}, ${town.lng})`)
  check(page.includes(TITLE) && page.indexOf('Go out on the Volta after dark') < page.indexOf('What happens') && /can't book it yet|can&#39;t book it yet/.test(page), 'the page answers first, and says it can\'t be booked yet')
  const ld = [...page.matchAll(/<script[^>]*ld\+json[^>]*>(.*?)<\/script>/gs)].flatMap(m => JSON.parse(m[1])['@graph'])
  check(ld.some(x => x['@type'] === 'TouristTrip' && x.name === TITLE && !x.offers) && ld.some(x => x['@type'] === 'BreadcrumbList'), `its JSON-LD names the trip and offers nothing (${ld.map(x => x['@type'])})`)
  check(seen['/sitemap.xml'].text.includes(path) && seen['/llms.txt'].text.includes(`${TITLE}`) && !seen['/api/v1/guide'].json.places.some(p => p.url.includes(slug)), 'the sitemap and llms.txt name it; the public API lists only what can be booked')
  check(!/asked|waiting|wanted/i.test(JSON.stringify(data)), 'and no guest is told how many are waiting')

  console.log('== no page at all')
  for (const [what, to, back] of [
    ['whoever may say yes said no', { consent: 'no', consentOn: started.slice(0, 10) }, yes], ['nobody asked them yet', { consent: 'not_asked', consentOn: null }, yes], ['it isn\'t for sale', { notForSale: true }, { notForSale: false }],
    ['we tried it and turned it down', { triedOn: started.slice(0, 10), triedResult: 'no' }, { triedOn: null, triedResult: null }], ['it is only heard of', { contactName: null, contactPhone: null }, { contactName: WHO, contactPhone: local(PHONE) }], ['it is in no open area', { lat: 9.4, lng: -0.84 }, PIN]
  ]) {
    const c = await change(lamps, to)
    const [a, b, d] = [await guest('GET', path), await guest('GET', `/api/guide/in/${areaSlug}`), await guest('GET', '/sitemap.xml')]
    const again = await change(lamps, back)
    check(c.status === 200 && a.status === 404 && !b.text.includes(slug) && !d.text.includes(slug) && again.status === 200 && (await guest('GET', path)).status === 200, `${what}: no page, at once, and it comes back when that changes (${c.status} ${a.status} ${again.status})`)
  }
  const never = await entry('No yes yet', { consent: 'not_asked', consentOn: null, ...PIN, contactPhone: '0555990118', contactName: 'Nobody' })
  await write(never, words('No yes yet'))
  r = await publish(never); check(r.status === 422 && /yes on file/.test(r.json?.statusMessage ?? ''), `without a yes on file it can't be published (${r.status} ${r.json?.statusMessage})`)

  console.log('== tell me when')
  for (const [what, b, want] of [['no tick', { phone: local(EFUA), consent: false }, 400], ['nothing to reach them by', {}, 400], ['both', { phone: local(EFUA), email: MAIL }, 400], ['a short number', { phone: '024 123' }, 400], ['other words', { phone: local(EFUA), wording: 'Send me offers' }, 409]]) { r = await tell(slug, { title: TITLE, ...b }); check(r.status === want, `${what} → ${want} (got ${r.status})`) }
  check(!(await waits(slug)).length, 'and none of those is kept')
  for (const p of [EFUA, KWAME, STOPPER, GONE]) { r = await tell(slug, { title: TITLE, phone: local(p), wordingToken: data.token }); if (r.status !== 200) throw new Error(`asking returned ${r.status} ${r.text}`) }
  const firstAnswer = String(Object.keys(r.json))
  r = await tell(slug, { title: TITLE, phone: EFUA })
  check(r.status === 200 && String(Object.keys(r.json)) === firstAnswer && (await waits(slug)).length === 4, `asked again, the same person is one, and the answer doesn't tell (${(await waits(slug)).length})`)
  r = await tell(slug, { title: TITLE, email: MAIL.toUpperCase() })
  const w = await waits(slug)
  check(r.status === 200 && w.length === 5 && w.every(x => x.consent_at && /Message me once/.test(x.consent_wording) && /^privacy-/.test(x.consent_version)) && w.at(-1).email === MAIL, 'a number or an email, each with the words, the time and the privacy notice they agreed to')
  let o = await office(lamps)
  const typo = (await tell(slug, { title: TITLE, phone: WRONG })).json.ask
  const theirs = (await tell(slug, { title: TITLE, phone: EFUA })).json.ask
  check(typo && theirs && typo !== theirs && !w.some(x => x.id === theirs), 'the answer gives something to change the number by, and for somebody we had already it is nobody\'s')
  await tell(slug, { title: TITLE, phone: RIGHT, instead: theirs })
  await tell(slug, { title: TITLE, phone: RIGHT, instead: typo })
  const now = (await waits(slug)).map(x => x.phone)
  check(now.includes(RIGHT) && !now.includes(WRONG) && now.includes(EFUA) && now.length === 6, `a number typed wrong goes when it is changed, and nobody else's can be taken off (${now.length})`)
  await q('DELETE FROM guide_wait WHERE phone = $1', [RIGHT])
  const list = (await admin('GET', `${G}/asked`)).json
  check(o.asked === 5 && o.waiting === 5 && list.entries[lamps]?.asked === 5 && list.entries[lamps].wanted, `staff see how many, never who (${o.asked} asked)`)
  check(![EFUA, KWAME, MAIL].some(x => JSON.stringify([o, list]).includes(x)), 'no number or email is in what they see')
  let phone = (await scout.who('GET', '/api/scout/82brands/home'))
  check(phone.json.askedFor?.some(a => a.title === TITLE && a.asked === 5 && a.path === path) && !phone.text.includes(NAMED) && !SECRETS.some(x => phone.text.includes(x)), `nobody has it, so every scout on its area reads its title first, and nothing of ours (${JSON.stringify(phone.json.askedFor)})`)
  const p2 = randomUUID()
  made.prospects.push(p2)
  await scout.who('POST', '/api/scout/82brands/prospects', { id: p2, name: `${NAMED} ${s}`, category: 'water', ...PIN, contactName: null, contactPhone: local(PHONE) })
  const home = (await scout.who('GET', '/api/scout/82brands/home')).json
  check(Object.values(home.wanted ?? {}).includes(5), `once it is a scout's own, it is first on their list (${JSON.stringify(home.wanted)})`)
  check(!home.askedFor.length, 'and no longer one nobody has')

  console.log('== a person\'s own')
  const about = await admin('POST', '/api/admin/guests/find', { q: GONE })
  check(about.status === 200 && about.text.includes(TITLE), `what we hold of a number says what they asked for (${about.status})`)
  await withTwoStep(db, adminEmail, async () => { r = await admin('POST', '/api/admin/guests/forget', { q: GONE, expect: { bookings: 0, signups: 1 } }) })
  const g = (await waits(slug)).filter(x => x.forgotten_at)
  check(r.status === 200 && g.length === 1 && !g[0].phone && (await office(lamps)).asked === 5, `forgotten, the number goes and the count stays (${r.status} ${r.text.slice(0, 120)})`)

  console.log('== on sale')
  const product = randomUUID()
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    SELECT $1, id, id, $2, 'experience', $3, 'per_person', 12300, 'instant', 'published', true, true, current_date FROM organization WHERE slug = 'senchi'`, [product, `guide-check-${s}`, `Guide check boats ${s}`])
  made.products.push(product)
  // Made with SQL, so nothing said the public lists are old; a change through the API does, as publishing one would (#177)
  const saved = await savePrice(admin, `/api/host/senchi/products/${product}`, { description: 'Boats for the guide check.' })
  if (saved.status !== 200) throw new Error(`product not saved: ${saved.status} ${saved.text.slice(0, 200)}`)
  const stop = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, messages: [{ from: STOPPER.slice(1), id: `wamid.guide-${s}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'STOP' } }] } }] }] })
  await fetch(`${H}/api/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(stop).digest('hex')}` }, body: stop })
  await waitFor(() => q('SELECT 1 FROM whatsapp_stop WHERE stopped_at >= $1', [started]), x => x.length, { ceilingMs: 30_000 })
  await opened()
  check(!told(EFUA).length, 'nobody is told before it can be booked')
  const at = wa.length
  r = await change(lamps, { triedOn: started.slice(0, 10), triedResult: 'good', productId: product })
  if (r.status !== 200) throw new Error(`not put on sale: ${r.status} ${r.text}`)
  await opened()
  check(!told(EFUA, at).length, 'nor in the minutes after, so a mistake can be taken off first')
  const wait = (await one(`SELECT value FROM platform_setting WHERE key = 'rules.messages'`))?.value?.openingWaitMinutes ?? 60
  await q(`UPDATE guide_page SET opened_at = now() - make_interval(mins => $2) - interval '5 seconds' WHERE slug = $1`, [slug, wait])
  await q(`UPDATE guide_wait SET consent_at = now() - make_interval(mins => $2) - interval '1 hour' WHERE page_id = (SELECT id FROM guide_page WHERE slug = $1)`, [slug, wait])
  await opened()
  const body = JSON.stringify(told(EFUA, at)[0]?.body ?? '')
  check(told(EFUA, at).length === 1 && told(KWAME, at).length === 1 && body.includes(TITLE) && body.includes(`experiences/guide-check-${s}`), `each who asked is told once, with what to open (${told(EFUA, at).length}, ${told(KWAME, at).length}) ${body ? '' : 'no message'}`)
  check(!told(STOPPER, at).length && !told(GONE, at).length, `never who said STOP, or was forgotten (${told(STOPPER, at).length}, ${told(GONE, at).length})`)
  const mails = await q(`SELECT status FROM message_log WHERE kind = 'guide_open' AND channel = 'email' AND created_at >= $1`, [started])
  check(mails.length === 1, `and by email who gave one (${mails.map(m => m.status)})`)
  await opened(); await opened()
  check(told(EFUA, at).length === 1 && told(KWAME, at).length === 1, 'never twice')
  check((await office(lamps)).waiting === 1, `who was told isn't waiting any more (${(await office(lamps)).waiting}: the one who said STOP)`)
  r = await tell(slug, { title: TITLE, phone: OFFLINE, agreedAt: new Date(Date.now() - 3 * 3_600_000).toISOString() })
  await opened()
  check(r.status === 200 && told(OFFLINE, at).length === 1, `one agreed before it opened, and sent from a phone with no signal after, is kept and told (${r.status}, ${told(OFFLINE, at).length})`)
  // Two reports of one place, each with a page, put together after the first was told
  const twinId = await entry('Lamps again', {}, '0555990116')
  const twin = (await up(twinId, `Lamps again ${s}`)).split('/').at(-1)
  await tell(twin, { title: `Lamps again ${s}`, phone: EFUA })
  await tell(twin, { title: `Lamps again ${s}`, phone: LATE })
  await q(`UPDATE guide_wait SET consent_at = now() - interval '5 hours' WHERE page_id = (SELECT id FROM guide_page WHERE slug = $1)`, [twin])
  r = await admin('POST', `${A}/${twinId}/merge`, { into: lamps })
  await opened()
  await q(`UPDATE guide_page SET opened_at = now() - make_interval(mins => $2) - interval '5 seconds' WHERE slug = $1`, [twin, wait])
  // The first page opened longer ago than the job looks back, so only the log knows she was told
  await q(`UPDATE guide_page SET opened_at = now() - interval '8 days' WHERE slug = $1`, [slug])
  await opened()
  check(r.status === 200 && told(LATE, at).length === 1 && told(EFUA, at).length === 1, `two pages that turned out to be one place tell nobody twice, and do tell who asked on the other (${told(EFUA, at).length}, ${told(LATE, at).length})`)
  await change(lamps, { triedResult: 'no', triedOn: started.slice(0, 10) })
  const turned = (await guest('GET', path)).status
  await change(lamps, { triedResult: 'good', triedOn: started.slice(0, 10) })
  check(turned === 404 && (await guest('GET', path)).status === 200, `turned down the last time, it has no page even while its product is on sale (${turned})`)
  r = await tell(slug, { title: TITLE, phone: local(WRONG) })
  check(r.status === 409 && r.json?.data?.bookable, `who asks now is told it can be booked (${r.status})`)
  const sold = await guest('GET', path)
  const v1 = (await guest('GET', '/api/v1/guide')).json.places.find(p => p.url.endsWith(path))
  const price = (await guest('GET', `/api/experiences/guide-check-${s}`)).json?.guestPricePesewas
  check(sold.text.includes(`/experiences/guide-check-${s}`) && v1?.experience.slug === `guide-check-${s}`, 'its page has the way to book, and the public API lists it')
  check(price > 0 && sold.text.includes(`${price / 100}`.split('.')[0]), `at the price its own page says (${price})`)
  check(!SECRETS.some(x => sold.text.includes(x)), 'and still no contact, rate or note of ours')
  r = await admin('POST', `${G}/${lamps}/off`); check(r.status === 200 && (await guest('GET', path)).status === 404, `taken off, it is gone at once (${r.status})`)
  await publish(lamps)

  console.log('== in a browser')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1280, height: 800 }]]) {
    const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', reducedMotion: 'reduce', extraHTTPHeaders: { 'x-forwarded-for': `10.153.0.${++ip % 250 + 1}` } })
    const pg1 = await ctx.newPage()
    const bad1 = []
    pg1.on('pageerror', e => bad1.push(String(e)))
    const axe = async (name, guestPage = true) => {
      if (SHOTS) await pg1.screenshot({ path: `${SHOTS}/${name}-${size}.png`, fullPage: true })
      const res = await new AxeBuilder({ page: pg1 }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', ...(guestPage ? ['best-practice'] : [])]).analyze()
      const wide = await pg1.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      check(!res.violations.length && wide <= 0, `${name} at ${size}: no axe problem, nothing too wide (${res.violations.map(v => `${v.id} ${v.nodes[0].target}`).join('; ') || wide})`)
    }
    await pg1.goto(`${H}/guide/in/${areaSlug}`, { waitUntil: 'networkidle' })
    check(!(await pg1.evaluate(() => performance.getEntriesByType('resource').some(x => /GuideMap/.test(x.name)))), `the map isn't loaded with the page (${size})`)
    await axe('guide-way')
    await pg1.getByRole('button', { name: /on the map/ }).click()
    await pg1.locator('[data-guide-map]').waitFor()
    await axe('guide-map')
    await pg1.getByRole('button', { name: /Or just tell me/ }).click()
    await pg1.getByLabel(/What you're after/).fill('fishing with the boys, four of us')
    await axe('guide-talk')
    const asked = []
    pg1.on('request', x => asked.push(`${x.url()} ${x.postData() ?? ''}`))
    await pg1.getByRole('button', { name: 'Show me' }).last().click()
    await pg1.waitForURL(/what=fishing/)
    check(!asked.some(u => /boys/.test(u)) && !/boys/.test(pg1.url()) && await pg1.getByText('4 of us').isVisible(), `what they typed goes nowhere, only what was heard (${new URL(pg1.url()).search})`)
    await pg1.goto(`${H}/guide/${secondSlug}`, { waitUntil: 'networkidle' })
    await axe('guide-story')
    await pg1.getByRole('button', { name: 'Tell me when' }).click()
    check(!(await pg1.locator('dialog input[type=checkbox]').isChecked()), `the tick starts empty (${size})`)
    await pg1.locator('dialog button[type=submit]').click()
    await pg1.getByText('Type your number first').waitFor()
    await axe('guide-tell')
    await pg1.getByRole('button', { name: 'Use email instead' }).click()
    await pg1.getByLabel('Your email').fill(`guide-${size}-${s}@example.test`)
    await pg1.locator('dialog input[type=checkbox]').check()
    await pg1.locator('dialog button[type=submit]').click()
    await pg1.getByText('Done. I\'ll message you').waitFor()
    await axe('guide-done')
    await pg1.goto(`${H}${path}`, { waitUntil: 'networkidle' })
    await axe('guide-bookable')
    await ctx.addCookies(admin.cookies().split('; ').map(c => ({ name: c.slice(0, c.indexOf('=')), value: c.slice(c.indexOf('=') + 1), url: H })))
    for (const [name, p] of [['guide-office', `/admin/82brands/system/atlas/${lamps}`], ['guide-atlas', '/admin/82brands/system/atlas']]) { await pg1.goto(`${H}${p}`, { waitUntil: 'networkidle' }); await axe(name, false) }
    check(!bad1.length, `no error in the page (${bad1.join('; ') || 'none'})`)
    await ctx.close()
  }

  console.log('== with no signal')
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', extraHTTPHeaders: { 'x-forwarded-for': '10.154.0.1' } })
    const p1 = await ctx.newPage()
    await p1.goto(`${H}/guide/${secondSlug}`, { waitUntil: 'networkidle' })
    await p1.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await p1.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 }).catch(() => {})
    await p1.reload({ waitUntil: 'networkidle' })
    await p1.goto(`${H}/guide/in/${areaSlug}`, { waitUntil: 'networkidle' })
    await ctx.setOffline(true)
    await p1.goto(`${H}/guide/in/${areaSlug}`)
    await p1.getByText(/No signal\. This is the guide as I had it at \d{1,2}:\d\d (this|yesterday|on)/).waitFor({ timeout: 15_000 })
    check(await p1.getByText('I need a signal to check a day and book it.').isVisible() && await p1.getByText('I keep your number on this phone and send it later.').first().isVisible(), 'the guide opens from the phone, says how old it is, and what needs a signal (the line is once per place kept on the phone)')
    if (SHOTS) await p1.screenshot({ path: `${SHOTS}/guide-offline-phone.png`, fullPage: true })
    await p1.getByRole('button', { name: /on the map/ }).click()
    await p1.getByText('The map didn\'t load').waitFor()
    check(await p1.getByText('The same places, town by town').isVisible(), 'a map that can\'t come says so, with the same places by town')
    if (SHOTS) await p1.screenshot({ path: `${SHOTS}/guide-no-map-phone.png`, fullPage: true })
    await p1.goto(`${H}/guide/${secondSlug}`)
    await p1.getByRole('button', { name: 'Tell me when' }).click()
    await p1.getByRole('button', { name: 'Use email instead' }).click()
    await p1.getByLabel('Your email').fill(`guide-later-${s}@example.test`)
    await p1.locator('#guide-tell input[type=checkbox]').check()
    await p1.locator('button[form=guide-tell]').click()
    await p1.getByText('No signal, so I\'ve kept it on this phone').waitFor({ timeout: 20_000 })
    if (SHOTS) await p1.screenshot({ path: `${SHOTS}/guide-kept-phone.png` })
    const sent = Date.now()
    await ctx.setOffline(false)
    const kept = await waitFor(async () => (await waits(secondSlug)).find(x => x.email === `guide-later-${s}@example.test`), Boolean, { ceilingMs: 60_000 })
    check(kept && Math.abs(new Date(kept.consent_at).getTime() - sent) < 30_000, `one sent with no signal waits on the phone and goes by itself, with the time they agreed (${kept?.consent_at?.toISOString() ?? 'never came'})`)
    await ctx.close()
  }
  o = await office(second)
  check(o.asked === 3, `and all three are counted (${o.asked})`)

  const out = readFileSync(LOG, 'utf8').slice(logFrom)
  const all = await q('SELECT a::text AS x FROM activity_event a WHERE at >= $1', [started])
  const secret = [EFUA, KWAME, STOPPER, GONE, LATE, WRONG, RIGHT, OFFLINE, PHONE].flatMap(p => [p, p.slice(4)]).concat(MAIL, WHO, TOKEN)
  check(out.length > 100 && !secret.some(x => out.includes(x)), `no number, email or name in the server's log (${secret.filter(x => out.includes(x)).length} found)`)
  check(!all.some(e => secret.some(x => e.x.includes(x))), 'nor in an event')
}
catch (e) {
  failures.push(String(e))
  console.error(e)
}
finally {
  for (const id of made.products) await unpublishThenClear(H, admin.cookies(), id)
  await browser?.close().catch(() => {})
  await boss.stop({ graceful: false }).catch(() => {})
  server.kill()
  await exited
  closeSync(log)
  for (const x of [meta, arkesel]) x.close()
  const undo = async (what, sql, params = []) => { await q(sql, params).catch(e => console.error(`left ${what}: ${e.message}`)) }
  await undo('pages', 'DELETE FROM guide_page WHERE entry_id = ANY($1)', [made.entries])
  await undo('merged entries', 'UPDATE atlas_entry SET merged_into = NULL, merged_how = NULL WHERE merged_into = ANY($1)', [made.entries])
  await undo('entries', 'DELETE FROM atlas_entry WHERE id = ANY($1)', [made.entries])
  await undo('prospects', 'DELETE FROM field_prospect WHERE id = ANY($1)', [made.prospects])
  await undo('areas', 'DELETE FROM field_area WHERE id = ANY($1)', [made.areas])
  await undo('products', 'DELETE FROM product WHERE id = ANY($1)', [made.products])
  await undo('people', 'DELETE FROM "user" WHERE id = ANY($1)', [made.users])
  await undo('chats', 'DELETE FROM whatsapp_chat WHERE contact = ANY($1)', [[EFUA, KWAME, STOPPER, GONE, LATE, OFFLINE]])
  await undo('notices', 'DELETE FROM whatsapp_event WHERE event_key = $1', [`wamid.guide-${s}`])
  await undo('stops', 'DELETE FROM whatsapp_stop WHERE stopped_at >= $1', [started])
  await undo('messages', `DELETE FROM message_log WHERE kind = 'guide_open' AND created_at >= $1`, [started])
  await undo('measures', `DELETE FROM rule_measure WHERE measure = 'guide_interest'`)
  await undo('settings', `DELETE FROM platform_setting WHERE key = 'rules.guide'`)
  for (const x of before) await undo('settings', 'INSERT INTO platform_setting (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [x.key, JSON.stringify(x.value)])
  await undo('settings history', 'DELETE FROM setting_change WHERE reason = $1', [`Guide check ${s}`])
  await db.end()
}
if (failures.length) { console.error(`\n${failures.length} FAILED:\n${failures.join('\n')}`); process.exit(1) }
console.log('\nAll guide checks passed')
