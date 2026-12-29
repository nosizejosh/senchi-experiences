#!/usr/bin/env node
/**
 * Tour organisers (#892, D415 to D418). Starts its own copy of the built
 * server with sign-up open, on the same database, and:
 *
 * - off by default: no page, no applying, no opening a trip;
 * - someone signs up, fills in their page and sends it; a name that passes for
 *   the site, a link in the line, an unfinished page and an old agreement are
 *   refused; their photo is nobody else's until approval;
 * - 82Brands approves with two-step sign-in: neither host nor partner, every
 *   back-office route still refuses them, name and photo are locked;
 * - they open a shared plan with places and a last day; nobody else can;
 * - someone with the link is given the day, never a name, a comment, a vote, a
 *   number or where to meet;
 * - search engines and assistants (#1066): the sitemap, llms.txt and
 *   /api/v1/trips have them only while their page is open, the trips they
 *   list, and nothing about who is going;
 * - places: eight people after the last two get two yeses; full, closed,
 *   booked and paused each refuse with why; one person's most; leaving opens
 *   every place they took; nobody who joins becomes the organiser;
 * - numbers: only those ticked, only to that trip's organiser, put away after
 *   the trip, counted and never written in the audit log;
 * - a pause closes the page, the photo and joining at once, and people in keep
 *   their plan;
 * - their share (#992, D429): on a booking of their trip whatever link it came
 *   by, and by their page's link inside its window; the setting's part of the
 *   margin, kept as it was booked, once, less for a refund, nothing while
 *   paused; paid on the Monday list; their page reads their own alone and no
 *   guest, rate or margin;
 * - one who asks is removed (#1071, D459): paused first, nobody still going on
 *   a trip of theirs, their address typed; page, photo, number and account go,
 *   and past plans keep their travellers and lose the organiser;
 * - on a phone: the organiser page, a ticket, taking two places and the way
 *   back out, and the planner's larger groups; pages with no axe problems
 *   (SHOTS=<folder> keeps pictures).
 *
 * Usage: node scripts/organiser-check.mjs http://localhost:3000
 * Needs a production build, NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, Chrome (CHROME_PATH), the catalogue seeds
 * and, for the SMS code, group-check's stand-in settings. SERVER_LOG adds its
 * server's log to a file and looks through it. Removes what it made;
 * KEEP_ORGANISER=1 leaves an organiser with an open trip and writes their
 * pages to .organiser-page for Lighthouse. Refuses NODE_ENV=production.
 */
import { createHmac, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { checker, inDays, person as call0, runJob, waitFor, withTwoStep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { signupServer } from './lib/signup-server.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const MAIN = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(MAIN)
const { NUXT_PUBLIC_BRAND_NAME: brand, NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_SMS_API_BASE: smsBase } = process.env
if (!brand || !url || !adminEmails || !adminPassword || !smsBase?.startsWith('http://localhost:')) {
  console.error('NUXT_PUBLIC_BRAND_NAME, NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD and NUXT_SMS_API_BASE (localhost) must be set')
  process.exit(2)
}
const { check, failures } = checker()
const KEEP = process.env.KEEP_ORGANISER === '1'
const server = await signupServer({ main: MAIN, port: process.env.ORGANISER_CHECK_PORT ?? '3021' })
const { H } = server
/** Better-Auth trusts the app's own address; a plan's key goes in a header */
const person = () => {
  const p = call0(H)
  return (m, path, body, ip, more) => p(m, path, body, ip, { origin: MAIN, ...more })
}
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const q = (text, values) => db.query(text, values).then(r => r.rows)
const one = (text, values) => q(text, values).then(r => r[0])
const suffix = randomUUID().slice(0, 6).replace(/\d/g, 'x')
const NAME = `Zz Kofi Check ${suffix}`
const email = k => `organiser-${k}-${suffix}@example.com`
const password = `Or-${suffix}-Passw0rd!`
const MARK = 'secretgate'
const PHONE = '0240000099'
const PHONES = [PHONE, '233240000099', '447700900', '0240000892', '233240000892']
let ip = 0
const from = () => `10.${120 + (ip >> 8)}.0.${(ip++ & 255) || 1}`
const made = { products: [], groups: [], orgs: [], bookings: [] }
let was = null
let adminId

const sms = []
const arkesel = createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', () => {
    res.writeHead(200, { 'content-type': 'application/json' })
    sms.push(JSON.parse(body))
    res.end(JSON.stringify({ status: 'success', data: [{ id: `ark-${sms.length}` }] }))
  })
})
await new Promise((resolve, no) => arkesel.once('error', no).listen(Number(new URL(smsBase).port), resolve))
const lastCode = () => (sms.at(-1)?.message.match(/^(\d{6}) /) ?? [])[1]
/** Numbers outside Ghana join without a code (D161), so many people can join here */
let foreign = 100000
const guestPhone = () => `+447700${900000 + (foreign++ % 100000)}`

const anon = person()
const call = (m, path, body, token) => anon(m, path, body, from(), token ? { 'x-group-member': token } : {})
/** What search engines and assistants are given (#1066): is the organiser in the sitemap and both llms files, and their trips in the API */
const text = async (p) => {
  const res = await fetch(`${H}${p}`, { headers: { 'x-forwarded-for': from() } })
  if (!res.ok) throw new Error(`${p} returned ${res.status}`)
  return res.text()
}
async function found(slug) {
  const [map, llms, full, api] = await Promise.all(['/sitemap.xml', '/llms.txt', '/llms-full.txt', '/api/v1/trips'].map(text))
  const trips = (JSON.parse(api).trips ?? []).filter(t => t.organiser.slug === slug)
  return { map: map.includes(`/o/${slug}</loc>`), llms: llms.includes(`/o/${slug})`) && full.includes(`/o/${slug})`), trips, seen: `${+map.includes(`/o/${slug}</loc>`)}${+llms.includes(`/o/${slug})`)}${+full.includes(`/o/${slug})`)} ${trips.length}`, raw: api }
}
const joinTrip = (code, body) => call('POST', `/api/groups/${code}/join`, { firstName: 'Efua', phone: guestPhone(), ...body })
const act = (code, token, body) => call('POST', `/api/groups/${code}/act`, body, token)
const signUp = (who, k) => who('POST', '/api/auth/sign-up/email', { name: `Organiser ${k} person`, email: email(k), password, companyName: `Check ${k} ${suffix}`, companySlug: `test-org-${k}-${suffix}` }, from())
const signIn = (who, k) => who('POST', '/api/auth/sign-in/email', { email: email(k), password }, from())
const answers = { name: NAME, line: 'Days out for old students and families visiting home.', takes: ['alumni', 'diaspora'], phone: '024 000 0892', licence: 'applied' }

async function upload(jar, bytes, type = 'image/jpeg') {
  const form = new FormData()
  form.append('photo', new Blob([bytes], { type }), 'me.jpg')
  // person() sends JSON only: the session cookie is read back from a sign-in of its own
  const res = await fetch(`${H}/api/organiser/photo`, { method: 'POST', body: form, headers: { origin: MAIN, cookie: jar } })
  return { status: res.status, json: await res.json().catch(() => null) }
}
async function cookieOf(k) {
  const res = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': MAIN, 'x-forwarded-for': from() }, body: JSON.stringify({ email: email(k), password }) })
  return res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
}

try {
  await server.up()
  const admin = person()
  const adminEmail = adminEmails.split(',')[0].trim()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword }, from())
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}: ${r.text.slice(0, 200)}`)
  adminId = (await one(`SELECT id FROM "user" WHERE email = $1`, [adminEmail])).id
  const RULES = '/api/admin/rules/organisers'
  const save = patch => withTwoStep(db, adminEmail, async () => {
    const now = (await admin('GET', RULES)).json
    const x = await admin('PUT', RULES, { settings: { ...now.settings, ...patch }, reason: 'Organiser check', basedOn: now.updatedAt })
    if (x.status !== 200) throw new Error(`${RULES} returned ${x.status} ${x.text.slice(0, 200)}`)
  })
  was = (await one(`SELECT value FROM platform_setting WHERE key = 'rules.organisers'`))?.value ?? null
  // Something on sale to put in a day, with a meeting point nobody outside may read
  const base = await one(`SELECT organization_id, supplier_organization_id, partnership_id FROM product WHERE slug = 'test-gorge-walk'`)
  if (!base) throw new Error('test-gorge-walk is missing: run scripts/seed-catalogue.mjs first')
  const WALK = `test-organiser-walk-${suffix}`
  made.products.push((await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, notice_hours, lat, lng, meeting_point)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Zz check organiser walk', 'per_person', 1000, 23500, 'instant', 'published', true, true, current_date, 24, 6.24, 0.095, $5) RETURNING id`, [base.organization_id, base.supplier_organization_id, base.partnership_id, WALK, `${MARK} by the bridge`])).id)
  const DAY = inDays(30)
  const newPlan = async (name, phone = guestPhone(), extra = {}) => {
    const x = await call('POST', '/api/groups', { plan: { theme: 'lake-day-out', name, date: DAY, guests: 4, stops: [{ product: WALK, label: 'Organiser walk' }] }, firstName: 'Kofi', phone, ...extra })
    if (x.status !== 201) throw new Error(`a plan returned ${x.status} ${x.text.slice(0, 200)}`)
    made.groups.push(x.json.code)
    return x.json
  }

  console.log('== off by default')
  if (was) await save({ open: 'off' })
  const owner = person()
  r = await signUp(owner, 'a')
  if (r.status !== 200) throw new Error(`sign-up returned ${r.status} ${r.text.slice(0, 200)}`)
  await q(`UPDATE "user" SET email_verified = true WHERE email = $1`, [email('a')])
  await signIn(owner, 'a')
  // A setting an earlier check took away is still in the server's memory for some seconds
  r = await waitFor(() => owner('GET', '/api/organiser/me'), x => x.json?.on === false, { ceilingMs: 20_000 })
  check(r.json?.on === false && r.json.signedIn === true && r.json.page === null, `off: /organise says so (${r.text.slice(0, 120)})`)
  check((await owner('PUT', '/api/organiser/me', answers)).status === 403, 'off: nobody can apply (403)')
  check((await call('GET', RULES)).status === 401, 'the switch is 82Brands\' (401)')
  await save({ open: 'on', closeDaysBefore: 7, placesEach: 3, groupMax: 40, tripsOpen: 2, numbersDays: 1 })

  console.log('== applying')
  r = await call('GET', '/api/organiser/me')
  check(r.json?.on === true && r.json.signedIn === false && r.json.page === null, 'a stranger is told only that it is open')
  for (const [m, p, b] of [['PUT', '/api/organiser/me', answers], ['POST', '/api/organiser/send', {}], ['GET', '/api/organiser/trips/abcdefghjkmn'], ['PUT', '/api/organiser/trips/abcdefghjkmn', {}], ['GET', '/api/organiser/trips/abcdefghjkmn/numbers'], ['GET', '/api/admin/organisers'], ['POST', `/api/admin/organisers/${randomUUID()}/pause`, { paused: true, reason: 'because of a check' }]]) {
    r = await call(m, p, b)
    check(r.status === 401, `signed out: ${m} ${p.replace(/[0-9a-f-]{36}/, ':id')} is 401 (${r.status})`)
  }
  for (const [patch, why] of [[{ name: `${brand} Tours` }, 'the site\'s own name'], [{ name: '82 Brands' }, 'the seller\'s name'], [{ name: 'Call 0244555019' }, 'a number in the name'], [{ line: 'Book on www.evil.example now please' }, 'a link in the line'], [{ line: 'Ring me on 024 455 5019 to pay less' }, 'a number in the line'], [{ phone: 'ring me' }, 'no phone number']]) {
    r = await owner('PUT', '/api/organiser/me', { ...answers, ...patch })
    check(r.status === 400, `${why} is refused (${r.status})`)
  }
  r = await owner('PUT', '/api/organiser/me', { ...answers, line: null, licence: null })
  const slug = r.json?.slug
  const org = await one(`SELECT o.*, a.kind, a.status FROM organization o JOIN org_application a ON a.organization_id = o.id WHERE o.slug = $1`, [slug])
  made.orgs.push(org?.id)
  check(r.status === 200 && r.json.missing.map(m => m.field).join() === 'photo,line,licence' && org?.kind === 'organiser' && org.joined_as === 'organiser' && !org.is_host && !org.is_partner, `the empty business becomes an organiser's page, saved as it goes (${r.text.slice(0, 160)})`)
  check((await owner('POST', '/api/organiser/send', { agreed: r.json?.x })).status === 400, 'sent without the agreement: refused')
  const AGREED = readFileSync('layers/organisers/shared/utils/organisers.ts', 'utf8').match(/ORGANISER_AGREEMENT = '([^']+)'/)[1]
  r = await owner('POST', '/api/organiser/send', { agreed: AGREED })
  check(r.status === 422 && r.json?.data?.missing?.[0]?.field === 'photo', `unfinished: refused with what is missing (${r.status})`)
  r = await owner('PUT', '/api/org/application', { slug, kind: 'host', businessType: 'person', registrationNumber: null, about: 'x'.repeat(60), area: 'Accra', contactName: 'A', contactPhone: '0240000892', licence: 'none', licenceFileId: null })
  check(r.status === 409, `the form for businesses can't turn it into a host's (${r.status})`)
  r = await owner('POST', '/api/org/application/submit', { slug, declare: true })
  check(r.status === 409 && (await one(`SELECT status FROM org_application WHERE organization_id = $1`, [org.id])).status === 'draft', `nor send it round the agreement (${r.status})`)
  const jar = await cookieOf('a')
  const face = await sharp({ create: { width: 900, height: 700, channels: 3, background: '#a86b3c' } }).jpeg().withExif({ IFD0: { Artist: 'secretexif' } }).toBuffer()
  check((await upload(jar, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).status === 415, 'a file that isn\'t a photo is refused')
  check((await upload('', face)).status === 401, 'signed out: no upload')
  r = await upload(jar, face)
  const photo = r.json?.photo
  check(r.status === 200 && /^\/api\/organiser-photo\//.test(photo ?? ''), `the photo is taken (${r.status})`)
  const pic = await fetch(H + photo, { headers: { cookie: jar } })
  const bytes = Buffer.from(await pic.arrayBuffer())
  const meta = await sharp(bytes).metadata()
  check(pic.status === 200 && meta.format === 'webp' && meta.width === 480 && meta.height === 480 && !bytes.includes('secretexif'), `kept as a square we drew, without its hidden data (${meta.format} ${meta.width})`)
  check((await fetch(H + photo)).status === 404, 'nobody else can see it before approval (404)')
  await owner('PUT', '/api/organiser/me', answers)
  check((await owner('POST', '/api/organiser/send', { agreed: 'organiser-2020-01-01' })).status === 400, 'an old agreement is refused')
  r = await owner('POST', '/api/organiser/send', { agreed: AGREED })
  check(r.status === 200 && r.json.status === 'submitted' && (await one(`SELECT agreed_version FROM organiser_profile WHERE organization_id = $1`, [org.id])).agreed_version === AGREED, `sent, with the agreement kept (${r.status})`)
  check((await owner('POST', '/api/organiser/send', { agreed: AGREED })).status === 409 && (await owner('PUT', '/api/organiser/me', answers)).status === 409 && (await upload(jar, face)).status === 409, 'while it is read nothing changes (409)')
  check((await call('GET', `/api/organisers/${slug}`)).status === 404, 'not approved: no public page (404)')
  check((await found(slug)).seen === '000 0', 'nor in the sitemap, llms.txt or the API (#1066)')

  console.log('== 82Brands approves')
  const row = (await admin('GET', '/api/admin/organizations/applications')).json?.applications.find(a => a.id === org.id)
  check(row?.kind === 'organiser' && row.photo === photo && row.takes.join() === 'alumni,diaspora', 'System shows the photo and who they take out')
  check((await fetch(H + photo, { headers: { cookie: '' } })).status === 404, 'and still nobody else does')
  const decide = body => withTwoStep(db, adminEmail, () => admin('POST', `/api/admin/organizations/${org.id}/application`, { readAt: row.submittedAt, ...body }))
  check((await owner('POST', `/api/admin/organizations/${org.id}/application`, { action: 'approve', readAt: row.submittedAt, checks: { identity: true, licence: true, agreement: true } })).status === 403, 'they can\'t approve themselves (403)')
  await owner('GET', '/api/organiser/me')
  r = await decide({ action: 'approve', checks: { identity: true, licence: true, agreement: true } })
  const now = await one(`SELECT is_host, is_partner, joined_as FROM organization WHERE id = $1`, [org.id])
  check(r.status === 200 && !now.is_host && !now.is_partner && now.joined_as === 'organiser', `approved: neither host nor partner (${r.status} ${r.text.slice(0, 120)})`)
  const codes = []
  for (const [m, path, b] of [['GET', 'products'], ['POST', 'products', { partnershipId: null, name: 'Too soon', slug: 'too-soon', kind: 'experience', priceBasis: 'per_person' }], ['GET', 'bookings'], ['GET', 'partners'], ['GET', 'payouts'], ['GET', 'guests'], ['GET', 'home']]) codes.push((await owner(m, `/api/host/${slug}/${path}`, b)).status)
  codes.push((await owner('GET', `/api/partner/${slug}/home`)).status, (await owner('GET', '/api/admin/organisers')).status)
  check(codes.every(c => c === 404 || c === 403), `no back office: every host, partner and admin route refuses them (${codes.join(' ')})`)
  await owner('POST', '/api/auth/organization/set-active', { organizationId: org.id })
  r = await owner('POST', '/api/auth/organization/update', { organizationId: org.id, data: { name: 'Somebody Else' } })
  check(r.status === 400 && (await one(`SELECT name FROM organization WHERE id = $1`, [org.id])).name === NAME, `their checked name is locked (${r.status})`)
  check((await upload(jar, face)).status === 409, 'and so is the photo')
  r = await owner('PUT', '/api/organiser/me', { ...answers, name: 'Somebody Else', phone: '0550000000', line: 'Lake days for old students, twice a month.' })
  check(r.status === 200 && r.json.name === NAME && r.json.line.startsWith('Lake days') && (await one(`SELECT contact_phone p FROM org_application WHERE organization_id = $1`, [org.id])).p !== '+233550000000', 'their line can change, nothing else with it')
  r = await call('GET', `/api/organisers/${slug}`)
  check(r.status === 200 && r.json.name === NAME && r.json.trips.length === 0 && !PHONES.some(p => r.text.includes(p)) && !r.text.includes('@'), 'the page is public, with no number or email')
  check((await fetch(H + photo)).status === 200, 'and the photo with it')

  console.log('== opening a trip')
  const plan = await newPlan('Old students\' lake day')
  const trip = `/api/organiser/trips/${plan.code}`
  const run = (m, path, body, token) => owner(m, path, body, undefined, token ? { 'x-group-member': token } : {})
  r = await call('GET', `/api/groups/${plan.code}`)
  check(r.json?.open === null && r.json.members.length === 1, 'an ordinary shared plan is as it was')
  check(/content="The plan for [A-Z][a-z]+,? \d+ [A-Z][a-z]+ in Atimpoku\. Vote on/.test(await (await fetch(`${H}/g/${plan.code}`)).text()), 'and its link names the town the walk is in (#1198)')
  check((await run('GET', trip)).status === 404, 'without the plan\'s own key, they can\'t open someone\'s plan (404)')
  r = await run('GET', trip, undefined, plan.token)
  const until = (() => { const d = new Date(`${DAY}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 7); return d.toISOString().slice(0, 10) })()
  check(r.json?.places === 4 && r.json.until === until && r.json.max === 40 && r.json.listed === false && r.json.now === false, `it starts from the plan's size, seven days before, off their page (${r.text})`)
  const set = (body, token = plan.token) => run('PUT', trip, { open: true, places: 6, until, listed: true, ...body }, token)
  for (const [b, why] of [[{ places: 41 }, 'more than the setting allows'], [{ until: inDays(-1) }, 'a last day gone by'], [{ until: inDays(31) }, 'a last day after the trip'], [{ places: 0 }, 'no places']]) check((await set(b, plan.token)).status === 400, `${why}: refused`)
  r = await act(plan.code, plan.token, { do: 'comment', target: `stop:${WALK}`, body: 'secretcomment' })
  r = await set({}, plan.token)
  check(r.status === 200 && r.json.now === true && r.json.places === 6, `opened with 6 places (${r.status} ${r.text.slice(0, 160)})`)
  check((await act(plan.code, plan.token, { do: 'surprise', on: true, forName: 'Ama', tease: 'x' })).status === 409, 'an open trip can\'t be a surprise')

  const size = async () => (await one(`SELECT plan->>'guests' n, open_places p, open_until::text u, plan_rev r FROM group_plan WHERE code = $1`, [plan.code]))
  check((await size()).n === '6', 'the plan is now for the six places, so the price is the one that group would book at')
  console.log('== what someone with the link is given')
  await act(plan.code, plan.token, { do: 'coming' })
  r = await call('GET', `/api/groups/${plan.code}`)
  const seen = r.json
  check(r.status === 200 && seen.open.state === 'open' && seen.open.places === 6 && seen.open.left === 5 && seen.open.organiser.name === NAME && seen.open.price.perPersonPesewas === 23500, `the day, the places and the price (${JSON.stringify(seen?.open)})`)
  check(!seen.members.length && !seen.roster.length && !seen.comments.length && !seen.questions.length && !seen.suggestions.length && seen.guests === 0 && seen.me === null && seen.booking === null, 'nobody\'s name, vote or comment')
  check(!/secretcomment|"Kofi"/.test(r.text) && !r.text.includes(MARK), 'and not where to meet')
  const pageHtml = await (await fetch(`${H}/g/${plan.code}`)).text()
  check(/content="[A-Z][a-z]+,? \d+ [A-Z][a-z]+ in Atimpoku, with /.test(pageHtml), 'the link names the town (#1198)')
  check(!/secretcomment/.test(pageHtml) && !pageHtml.includes(MARK) && !pageHtml.includes('&quot;Kofi') && !pageHtml.includes('"Kofi"'), 'nor in the page itself')
  r = await call('GET', `/api/organisers/${slug}`)
  check(r.json?.trips.length === 1 && r.json.trips[0].left === 5 && r.json.trips[0].price.perPersonPesewas === 23500 && !/listed|Kofi"/.test(r.text) && !r.text.includes(MARK), 'their page lists it')
  let f = await found(slug)
  const [t] = f.trips
  check(f.seen === '111 1' && t.url.endsWith(`/g/${plan.code}`) && t.organiser.name === NAME && t.date === DAY && t.places === 6 && t.placesLeft === 5 && t.joinBy === until && t.perPersonPesewas === 23500 && t.priceComplete === true && t.status === 'open', `search engines and assistants find them and the trip (${f.seen}, ${JSON.stringify(t).slice(0, 200)})`)
  check(!f.raw.includes(MARK) && !/secretcomment|roster|members|"Kofi"/.test(f.raw) && !PHONES.some(p => f.raw.includes(p)) && Object.keys(t).sort().join() === 'currency,date,hostConfirms,joinBy,nights,occasion,organiser,perPersonPesewas,places,placesLeft,priceComplete,status,stops,stopsToPrice,title,url' && t.title === 'Old students\' lake day' && t.stops.join() === 'Zz check organiser walk', 'and nothing about who is going or where to meet')
  // What an organiser types stays on their page: a number in a trip's name doesn't go on, and nor does a stop they renamed
  await q(`UPDATE group_plan SET version = version + 1, plan = jsonb_set(jsonb_set(plan, '{name}', '"Pay 024 455 5019"'), '{stops,0,label}', '"see www.evil.example"') WHERE code = $1`, [plan.code])
  f = await found(slug)
  check(f.trips[0]?.title === 'Lake day-out' && f.trips[0].stops.join() === 'Zz check organiser walk' && !/024 455|evil/.test(f.raw), `a link or a number an organiser typed isn't passed on (${f.trips[0]?.title}, ${f.trips[0]?.stops})`)
  await q(`UPDATE group_plan SET version = version + 1, plan = jsonb_set(jsonb_set(plan, '{name}', '"Old students'' lake day"'), '{stops,0,label}', '"Organiser walk"') WHERE code = $1`, [plan.code])
  await q(`UPDATE group_plan SET open_until = current_date - 1 WHERE code = $1`, [plan.code])
  const past = await found(slug)
  await q(`UPDATE group_plan SET open_until = $2 WHERE code = $1`, [plan.code, until])
  check(past.trips.length === 0 && (await found(slug)).trips.length === 1, 'past its last day it isn\'t given, and is again with a later one')
  await set({ listed: false })
  check((await call('GET', `/api/organisers/${slug}`)).json?.trips.length === 0, 'and doesn\'t once they take it off')
  f = await found(slug)
  check(f.seen === '111 0', `nor does the API, while their page stays findable (${f.seen})`)
  await set({ listed: true })

  console.log('== joining')
  check((await joinTrip(plan.code, { with: ['A', 'B', 'C'] })).status === 400, 'more than one person\'s most: refused')
  check((await joinTrip(plan.code, { with: [''] })).status === 400, 'someone with no name: refused')
  await call('POST', '/api/groups/codes', { phone: PHONE, group: plan.code })
  check((await joinTrip(plan.code, { firstName: 'Efua', phone: PHONE, with: ['Kwame'], sharePhone: true, code: '000000' })).status === 403, 'a wrong code: refused')
  r = await joinTrip(plan.code, { firstName: 'Efua', phone: PHONE, with: ['Kwame'], sharePhone: true, code: lastCode() })
  const efua = r.json?.token
  check(r.status === 200 && !!efua, `Efua takes two places with her code (${r.status} ${r.text.slice(0, 120)})`)
  let v = (await call('GET', `/api/groups/${plan.code}`, undefined, efua)).json
  check(v.me?.firstName === 'Efua' && !v.me.organiser && v.open.left === 3 && v.open.sharing === true && v.roster.map(x => x.firstName).join() === 'Kofi,Efua,Kwame' && v.stops[0].place.includes(MARK), 'she is in, sees the names now and where to meet, and organises nothing')
  check((await act(plan.code, efua, { do: 'add', firstName: 'Third' })).status === 200 && (await act(plan.code, efua, { do: 'add', firstName: 'Fourth' })).status === 409, 'she can bring one more, then her most is reached')
  // Two left: eight people at once
  const rush = await Promise.all(Array.from({ length: 8 }, (_, i) => joinTrip(plan.code, { firstName: `Rush${'abcdefgh'[i]}` })))
  const yes = rush.filter(x => x.status === 200)
  const named = Number((await one(`SELECT count(*) n FROM group_traveller t JOIN group_plan g ON g.id = t.group_id WHERE g.code = $1 AND t.removed_at IS NULL`, [plan.code])).n)
  check(yes.length === 2 && rush.filter(x => x.status === 409).length === 6 && named === 6, `eight people after the last two places: two get in (${yes.length} yes, ${named} of 6 named)`)
  r = await joinTrip(plan.code, {})
  check(r.status === 409 && r.json?.data?.open === 'full', `full says so (${r.json?.statusMessage})`)
  check((await set({ places: 5 })).status === 400, 'places can\'t go below the people in')
  check((await act(plan.code, plan.token, { do: 'add', firstName: 'Late' })).status === 409, 'nor the organiser past them')
  // Efua on a new phone, while it is full
  r = await joinTrip(plan.code, { firstName: 'Efua', phone: guestPhone(), back: true })
  check(r.status === 409, `"I'm already in" from someone who isn't: refused (${r.json?.statusMessage})`)
  await call('POST', '/api/groups/codes', { phone: PHONE, group: plan.code })
  r = await joinTrip(plan.code, { firstName: 'Efua', phone: PHONE, back: true, code: lastCode() })
  const efua2 = r.json?.token
  check(r.status === 200 && (await call('GET', `/api/groups/${plan.code}`, undefined, efua)).json?.me === null && (await call('GET', `/api/groups/${plan.code}`, undefined, efua2)).json?.me?.firstName === 'Efua', 'Efua gets back in on another phone, and the old one stops working')
  await act(plan.code, efua2, { do: 'leave' })
  v = (await call('GET', `/api/groups/${plan.code}`)).json
  check(v.open.state === 'open' && v.open.left === 3, `she leaves with the two she brought, and all three places open again (${v.open.left})`)
  check((await size()).n === '6', 'and the trip doesn\'t shrink')
  check((await one(`SELECT count(*) n FROM group_member m JOIN group_plan g ON g.id = m.group_id WHERE g.code = $1 AND (m.first_name = 'Efua' OR m.phone LIKE '%240000099%')`, [plan.code])).n === '0', 'her name and number are forgotten')
  r = await act(plan.code, plan.token, { do: 'leave' })
  check(r.status === 409, `the organiser can't walk away from people who joined (${r.json?.statusMessage})`)

  console.log('== numbers')
  const ticked = await joinTrip(plan.code, { firstName: 'Yaw', phone: '+447700900555', sharePhone: true })
  await joinTrip(plan.code, { firstName: 'Esi', phone: '+447700900556' })
  r = await run('GET', `${trip}/numbers`, undefined, plan.token)
  check(r.status === 200 && r.json.people.length === 1 && r.json.people[0].firstName === 'Yaw' && r.json.people[0].phone === '+447700900555', `the organiser reads only the ticked one (${r.json?.people?.length})`)
  await act(plan.code, ticked.json.token, { do: 'share', on: false })
  check((await run('GET', `${trip}/numbers`, undefined, plan.token)).json?.people.length === 0, 'unticked: gone at once')
  await act(plan.code, ticked.json.token, { do: 'share', on: true })
  for (const m of [ticked.json.token, plan.token]) {
    const seenBy = (await call('GET', `/api/groups/${plan.code}`, undefined, m)).text
    check(seenBy.includes('Yaw') && !PHONES.some(p => seenBy.includes(p)) && !/447700/.test(seenBy), 'the plan\'s own page never shows a number')
  }
  check((await owner('GET', `${trip}/numbers`)).status === 404, 'signed in alone, without the plan\'s own key: nothing (404)')
  // A second organiser
  const other = person()
  await signUp(other, 'b')
  await q(`UPDATE "user" SET email_verified = true WHERE email = $1`, [email('b')])
  await signIn(other, 'b')
  r = await other('PUT', '/api/organiser/me', { ...answers, name: `${NAME} two` })
  const orgB = await one(`SELECT id FROM organization WHERE slug = $1`, [r.json?.slug])
  made.orgs.push(orgB.id)
  check((await other('GET', trip)).status === 403, 'someone still applying can\'t open or read a trip (403)')
  await upload(await cookieOf('b'), face)
  await q(`UPDATE org_application SET status = 'approved' WHERE organization_id = $1`, [orgB.id])
  const as = (m, path, b) => other(m, path, b, undefined, { 'x-group-member': ticked.json.token })
  const theirs = [await as('GET', trip), await as('GET', `${trip}/numbers`), await as('PUT', trip, { open: false, places: 6, until, listed: true })].map(x => x.status)
  check(theirs.every(s => s === 404), `another organiser can't see, read numbers of or change this trip (${theirs.join(' ')})`)
  await q(`UPDATE group_plan SET ends_on = current_date - 2 WHERE code = $1`, [plan.code])
  check((await run('GET', `${trip}/numbers`, undefined, plan.token)).status === 410, 'two days after the trip the numbers are put away (410)')
  await q(`UPDATE group_plan SET ends_on = $2 WHERE code = $1`, [plan.code, DAY])

  console.log('== someone already in who joins again')
  await call('POST', '/api/groups/codes', { phone: '0240000099', group: plan.code })
  await set({ places: 12 })
  r = await joinTrip(plan.code, { firstName: 'Adjoa', phone: PHONE, sharePhone: true, code: lastCode() })
  await q(`DELETE FROM group_join_code`)
  const again = async (body) => {
    // Three codes an hour a number: the one just used, made fresh
    const phoneHash = createHmac('sha256', process.env.NUXT_BETTER_AUTH_SECRET).update('group-phone:+233240000099').digest('hex')
    const codeHash = createHmac('sha256', process.env.NUXT_BETTER_AUTH_SECRET).update('group-code:+233240000099:123456').digest('hex')
    await q(`INSERT INTO group_join_code (id, phone_hash, code_hash, expires_at) VALUES (gen_random_uuid(), $1, $2, now() + interval '5 minutes')`, [phoneHash, codeHash])
    return joinTrip(plan.code, { firstName: 'Adjoa', phone: PHONE, code: '123456', ...body })
  }
  const hers = async () => (await q(`SELECT t.first_name FROM group_traveller t JOIN group_member m ON m.id = t.added_by JOIN group_plan g ON g.id = t.group_id WHERE g.code = $1 AND m.first_name = 'Adjoa' AND t.removed_at IS NULL ORDER BY t.created_at, 1`, [plan.code])).map(x => x.first_name).join()
  r = await again({ with: ['Kwame'] })
  check(r.status === 200 && await hers() === 'Adjoa,Kwame' && !(await one(`SELECT share_phone s FROM group_member WHERE first_name = 'Adjoa' AND left_at IS NULL AND phone = '+233240000099'`)).s, `her friend is added and the empty tick is kept (${r.status} ${await hers()})`)
  r = await again({ with: ['Kwame'] })
  check(r.status === 200 && await hers() === 'Adjoa,Kwame', 'sent twice, he is added once')
  check((await again({ with: ['Ama', 'Abena'] })).status === 409 && await hers() === 'Adjoa,Kwame', 'and never past one person\'s most')

  console.log('== the day moves')
  const v0 = (await call('GET', `/api/groups/${plan.code}`, undefined, plan.token)).json
  r = await act(plan.code, plan.token, { do: 'plan', version: v0.planRev, plan: { ...v0.plannerPlan, date: inDays(40), guests: 12 } })
  check(r.status === 200 && (await size()).u === inDays(33), `the last day to join keeps its seven days (${r.status} ${(await size()).u})`)
  await act(plan.code, plan.token, { do: 'plan', version: (await call('GET', `/api/groups/${plan.code}`, undefined, plan.token)).json.planRev, plan: { ...v0.plannerPlan, guests: 12 } })

  console.log('== closing')
  await q(`UPDATE group_plan SET open_until = current_date - 1 WHERE code = $1`, [plan.code])
  r = await joinTrip(plan.code, {})
  check(r.status === 409 && r.json?.data?.open === 'closed', `past its last day: refused (${r.json?.statusMessage})`)
  check((await call('GET', `/api/groups/${plan.code}?since=${(await call('GET', `/api/groups/${plan.code}`)).json.version}&o=open`)).json?.same !== true, 'an open page hears of it, though nothing in the plan changed')
  await set({ places: 12 })
  await set({ open: false, places: 12 })
  const inNow = (await one(`SELECT count(*) n FROM group_traveller t JOIN group_plan g ON g.id = t.group_id WHERE g.code = $1 AND t.removed_at IS NULL`, [plan.code])).n
  check((await size()).n === inNow, `closed: the group is the ${inNow} who are in`)
  await set({ places: 12 })
  const planId = (await one(`SELECT id FROM group_plan WHERE code = $1`, [plan.code])).id
  const hold = (await one(`INSERT INTO booking (id, organization_id, code, theme_slug, on_date, guests, status, contact_name, contact_phone, group_plan_id, idempotency_key, request_hash, terms_accepted_at, terms_version)
    SELECT gen_random_uuid(), $2, 'ZZORG' || upper(substr(md5(random()::text), 1, 4)), 'lake-day-out', $3, 4, 'requested', 'Zz check', '+233240000001', $1, gen_random_uuid(), 'x', now(), 'x' RETURNING id`, [planId, base.organization_id, DAY]).catch(e => ({ error: e.message })))
  if (hold.error) check(false, `could not make a held booking: ${hold.error}`)
  else {
    r = await joinTrip(plan.code, {})
    check(r.status === 409 && r.json?.data?.open === 'booked', `once it is booked or asked for: refused (${r.json?.statusMessage})`)
    await q('DELETE FROM booking WHERE id = $1', [hold.id])
  }
  const second = await newPlan('Second trip')
  const third = await newPlan('Third trip')
  await run('PUT', `/api/organiser/trips/${second.code}`, { open: true, places: 4, until, listed: true }, second.token)
  check((await run('PUT', `/api/organiser/trips/${third.code}`, { open: true, places: 4, until, listed: true }, third.token)).status === 409, 'no more trips open at once than the setting allows')

  console.log('== a pause')
  await q(`UPDATE group_plan SET open_listed = true, open_now = true, open_until = on_date - 1, version = version + 1 WHERE code = $1`, [plan.code])
  const shown = (await found(slug)).trips.length
  const pause = (paused, who = admin) => who('POST', `/api/admin/organisers/${org.id}/pause`, { paused, reason: 'A check pauses this page' })
  await q(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  check((await pause(true, owner)).status === 403 && (await pause(true)).status === 403, 'needs a sys-admin with two-step sign-in (403)')
  r = await withTwoStep(db, adminEmail, () => pause(true))
  check(r.status === 200, `paused (${r.status} ${r.text.slice(0, 120)})`)
  r = await call('GET', `/api/organisers/${slug}`)
  check(r.text === '{"paused":true}', `their page names nobody (${r.text.slice(0, 80)})`)
  check((await fetch(H + photo)).status === 404, 'and the photo is closed')
  check(shown > 0 && (await found(slug)).seen === '000 0', 'the sitemap, llms.txt and the API have let them go at once')
  r = await joinTrip(plan.code, {})
  check(r.status === 409 && r.json?.data?.open === 'paused' && (await call('GET', `/api/groups/${plan.code}`)).json.open.state === 'paused', 'nobody new joins')
  check((await run('GET', `${trip}/numbers`, undefined, plan.token)).status === 403 && (await set({ places: 12 })).status === 403 && (await act(plan.code, plan.token, { do: 'add', firstName: 'Late' })).status === 409, 'they can\'t add anyone, read numbers or change the trip')
  check((await call('GET', `/api/groups/${plan.code}`, undefined, ticked.json.token)).json?.me?.firstName === 'Yaw', 'people already in keep their plan')
  await withTwoStep(db, adminEmail, () => pause(false))
  check((await call('GET', `/api/organisers/${slug}`)).json?.paused === false, 'opened again')
  check((await found(slug)).seen === `111 ${shown}`, `and found again, trips and all (${shown})`)

  console.log('== handing over')
  const gone = await newPlan('Handed over')
  await save({ tripsOpen: 10 })
  const set2 = b => run('PUT', `/api/organiser/trips/${gone.code}`, { open: true, places: 8, until, listed: true, ...b }, gone.token)
  await set2({})
  await act(gone.code, gone.token, { do: 'add', firstName: 'Written' })
  const heir = await joinTrip(gone.code, { firstName: 'Heir', sharePhone: true })
  await act(gone.code, gone.token, { do: 'organiser', member: heir.json.memberId })
  await act(gone.code, gone.token, { do: 'leave' })
  const left = (await call('GET', `/api/groups/${gone.code}`, undefined, heir.json.token)).json
  check(left.roster.map(x => x.firstName).join() === 'Written,Heir' && left.open.state === 'closed' && left.open.runs === false, `whoever opened it leaves: the people they wrote down stay, and it takes nobody new (${left.roster.map(x => x.firstName).join()} ${left.open.state})`)
  check((await set2({})).status === 404 && (await run('GET', `/api/organiser/trips/${gone.code}/numbers`, undefined, gone.token)).status === 404, 'and they can\'t open it again or read a number')

  console.log('== their share (#992)')
  {
    // One approved before there were shares has no row: their page makes it
    const atApproval = await one(`DELETE FROM affiliate WHERE organiser_id = $1 RETURNING slug`, [org.id])
    const page = (await call('GET', `/api/organisers/${slug}`)).json
    const row = await one(`SELECT id, slug FROM affiliate WHERE organiser_id = $1`, [org.id])
    check(!!row && atApproval?.slug === row.slug && row.slug.startsWith('o-') && page.ref === row.slug, `approved, they have a row to earn on, and their page leaves its link (${row?.slug})`)
    const boss = new PgBoss({ connectionString: url })
    boss.on('error', () => {})
    await boss.start()
    const job = () => runJob(db, boss, 'codes.hourly')
    const GUEST = 'Zz Share Guest'
    const book = async (more, token) => {
      const x = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: DAY, guests: 4, stops: [WALK], idempotencyKey: randomUUID(), contact: { name: GUEST, email: `organiser-share-${suffix}@example.com` }, acceptTerms: true, ...more }, from(), token ? { 'x-group-member': token } : {})
      if (x.status !== 201) throw new Error(`a booking returned ${x.status} ${x.text.slice(0, 200)}`)
      made.bookings.push(x.json.code)
      return { ...x.json, ...await one(`SELECT id, affiliate_id, code_terms, medium, total_pesewas AS total FROM booking WHERE code = $1`, [x.json.code]) }
    }
    const openOne = async (name) => {
      const t = await newPlan(name)
      const x = await run('PUT', `/api/organiser/trips/${t.code}`, { open: true, places: 4, until, listed: false }, t.token)
      if (x.status !== 200) throw new Error(`a trip returned ${x.status} ${x.text.slice(0, 200)}`)
      return t
    }
    /** Paid in full and over, 40 days ago: last month's or the one before's */
    const over = async (b, back = 0) => {
      await q(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paid_at)
        SELECT gen_random_uuid(), b.organization_id, b.id, y.id, 'full', 1, b.code || '-1', b.total_pesewas, 'success', now() FROM booking b JOIN booking_payer y ON y.booking_id = b.id AND y.number = 1 WHERE b.id = $1`, [b.id])
      if (back) await q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, processed_at) SELECT gen_random_uuid(), organization_id, booking_id, id, $2, 'admin', 'processed', now() FROM payment WHERE booking_id = $1`, [b.id, back])
      await q(`UPDATE booking SET status = 'paid', hold_expires_at = NULL, on_date = current_date - 40 WHERE id = $1`, [b.id])
      await q(`UPDATE booking_line SET on_date = current_date - 40, status = 'accepted' WHERE booking_id = $1`, [b.id])
    }
    const earned = b => one(`SELECT margin_pesewas AS margin, amount_pesewas AS amount, status FROM affiliate_earning WHERE booking_id = $1`, [b.id])
    const mine = async () => (await owner('GET', '/api/organiser/earnings')).json
    const line = async b => (await mine()).trips.find(t => t.code === b.code)

    const t1 = await openOne('Old students\' second trip')
    const b1 = await book({ group: t1.code, ref: { slug: 'someone-else', days: 1 }, attribution: { source: 'someone-else', medium: 'partner', days: 1 } }, t1.token)
    check(b1.affiliate_id === row.id && b1.code_terms?.shareKind === 'margin_percent' && b1.code_terms.shareValue === 1000 && b1.medium !== 'affiliate', `a booking of their trip carries it, whatever link it came by, with the setting's 10% (${JSON.stringify(b1.code_terms)})`)
    const view = (await call('GET', `/api/bookings/${b1.code}?token=${encodeURIComponent(b1.token)}`)).text
    check(JSON.parse(view).organisedBy?.name === NAME && JSON.parse(view).organisedBy.slug === slug && !/affiliate|shareValue|code_terms/i.test(view), 'its page says who organised it, and nothing of a share')
    await save({ shareBp: 2000 })
    const byLink = days => ({ ref: { slug: page.ref, days }, attribution: { source: page.ref, medium: 'partner', days } })
    const b2 = await book(byLink(3))
    const b3 = await book(byLink(30))
    check(b2.affiliate_id === row.id && b2.code_terms?.shareValue === 2000 && b2.organisedBy === null && b3.affiliate_id === null, `so does one by their page's link inside its 30 days, not after, and at the new setting (${b2.code_terms?.shareValue}, ${b3.affiliate_id})`)
    let e = await mine()
    check(e.trips.length === 0, 'held and not paid yet isn\'t a trip of theirs')
    await q(`UPDATE booking SET status = 'confirmed', hold_expires_at = NULL WHERE id = ANY($1)`, [[b1.id, b2.id, b3.id]])
    e = await mine()
    check(e.toCome === 2 && e.next === null && e.trips.every(t => t.amountPesewas === null), `booked and still to come: nothing earned yet (${e.toCome})`)
    await over(b1)
    await over(b2, Math.round(b2.total / 2))
    await job()
    await job()
    const [e1, e2] = [await earned(b1), await earned(b2)]
    check(e1?.amount === Math.floor(e1.margin * 0.1) && e1.amount > 5000, `over: 10% of the margin, as it was booked and not the setting's now (${e1?.amount} of ${e1?.margin})`)
    check(e2?.amount === Math.floor(e2.margin * 0.2) && e2.margin < e1.margin * 0.6, `half refunded: a share of what was kept (${e2?.amount} of ${e2?.margin})`)
    check((await one(`SELECT count(*) n FROM affiliate_earning WHERE booking_id = ANY($1)`, [[b1.id, b2.id]])).n === '2', 'each booking earns once, however often the job runs')

    r = await owner('GET', '/api/organiser/earnings')
    e = r.json
    const l1 = await line(b1), l2 = await line(b2)
    check(e.next?.amountPesewas === e1.amount + e2.amount && !e.next.waits && /^\d{4}-\d\d-\d\d$/.test(e.next.on) && new Date(e.next.on).getUTCDay() === 1, `they read the next payment and its Monday (${JSON.stringify(e.next)})`)
    check(l1?.title === 'Old students\' second trip' && !l1.byPage && l1.state === 'due' && l2?.title === 'Lake day-out' && l2.byPage && l2.partRefunded && !l1.partRefunded, 'and each booking: their trip by its title, one by their page by its occasion, one part refunded')
    check(![GUEST, 'example.com', 'margin', 'shareValue', 'whtRate', String(e1.margin), String(b1.total), b3.code].some(x => r.text.includes(x)), 'no guest, rate, margin or price, and no booking that isn\'t theirs')
    const others = [(await call('GET', '/api/organiser/earnings')).status, (await admin('GET', '/api/organiser/earnings')).status, (await call('GET', '/api/organiser/statement?month=2027-01')).status]
    const bSees = (await other('GET', '/api/organiser/earnings')).json
    check(others.join() === '401,403,401' && bSees?.trips.length === 0, `signed out 401, someone who isn't one 403, and another organiser sees none of it (${others})`)

    // Paused: booked before still pays, booked meanwhile doesn't
    const t2 = await openOne('Before the pause')
    const t3 = await openOne('During the pause')
    const before = await book({ group: t2.code }, t2.token)
    await withTwoStep(db, adminEmail, () => pause(true))
    const during = await book({ group: t3.code }, t3.token)
    const linkPaused = await book(byLink(1))
    await over(before)
    await q(`UPDATE booking SET status = 'confirmed', hold_expires_at = NULL WHERE id = $1`, [during.id])
    await job()
    e = await mine()
    check(before.affiliate_id === row.id && during.affiliate_id === null && linkPaused.affiliate_id === null && (await earned(before))?.amount > 0 && /^\d{4}/.test(e.pausedOn) && !e.trips.some(t => t.code === during.code), 'paused: a trip booked before still earns, one booked meanwhile doesn\'t')
    check((await call('GET', `/api/bookings/${b1.code}?token=${encodeURIComponent(b1.token)}`)).json?.organisedBy?.slug === null, 'and the booking page names them with no way to a closed page')
    await withTwoStep(db, adminEmail, () => pause(false))
    await save({ shareBp: 0 })
    const t4 = await openOne('Nothing to share')
    check((await book({ group: t4.code }, t4.token)).affiliate_id === null && (await call('GET', `/api/organisers/${slug}`)).json.ref === null, 'a share of 0 carries nothing')
    await save({ shareBp: 1000 })

    // The Monday list pays it, as an affiliate's
    r = await admin('POST', '/api/host/senchi/payouts/build')
    const po = await one(`SELECT id, code, amount_pesewas AS amount, withheld_pesewas AS tax FROM payout WHERE affiliate_id = $1`, [row.id])
    e = await mine()
    const owed = e1.amount + e2.amount + (await earned(before)).amount
    check(r.status === 200 && po?.amount === owed && e.next?.on === null && e.next.amountPesewas === owed && e.trips.filter(t => t.state === 'on_list').length === 3, `on the payment list, one payment for the three (${po?.amount} of ${owed})`)
    r = await admin('GET', `/api/host/senchi/payouts/${po.id}`)
    check(r.status === 200 && r.json.items.length === 3 && r.json.items.every(i => i.label === 'Share of a group trip'), 'whoever pays it reads what each is for')
    const asHost = (m, p, b) => withTwoStep(db, adminEmail, () => admin(m, p, b))
    r = await asHost('PUT', `/api/admin/affiliates/${row.id}`, { slug: 'renamed', name: 'Somebody Else', shareKind: null, shareValue: null, active: true, reason: 'organiser check' })
    const other2 = await asHost('POST', '/api/admin/affiliates', { slug: `o-${suffix}`, name: 'Not one', reason: 'organiser check' })
    check(r.status === 409 && other2.status === 422, `their name and link can't be changed there, nor one made that looks like theirs (${r.status}, ${other2.status})`)
    r = await asHost('POST', `/api/host/senchi/payouts/${po.id}/paid`, { method: 'manual', reference: `oc-${suffix}`, confirm: true, expectPesewas: owed - po.tax })
    e = await mine()
    check(r.status === 200 && e.next === null && e.paidPesewas === owed && e.trips.filter(t => t.state === 'paid' && t.paidOn).length === 3, `paid, and their page says so (${r.status} ${e.paidPesewas})`)
    const paidMonth = e.months[0]
    const st = await owner('GET', `/api/organiser/statement?month=${paidMonth}`)
    check(st.status === 200 && st.text.startsWith('%PDF-1.4') && st.text.includes('Tour organiser') && st.text.includes(b1.code) && !st.text.includes(GUEST), `a statement for the month, by booking code (${st.status})`)
    check((await other('GET', `/api/organiser/statement?month=${paidMonth}`)).status === 404 && (await owner('GET', '/api/organiser/statement?month=2020-01')).status === 404 && (await owner('GET', '/api/organiser/statement?month=x')).status === 400, 'another organiser\'s, or a month with nothing: 404')
    await boss.stop({ graceful: false })
  }

  console.log('== removed because they ask (#1071)')
  {
    const b = await one(`SELECT o.slug, o.name, p.photo_id, a.contact_phone FROM organization o JOIN organiser_profile p ON p.organization_id = o.id JOIN org_application a ON a.organization_id = o.id WHERE o.id = $1`, [orgB.id])
    const face2 = join(process.env.NUXT_LOCAL_UPLOAD_DIR ?? './uploads', `organisers/${orgB.id}/${b.photo_id}.webp`)
    const removal = (who, confirmSlug = b.slug) => who('POST', `/api/admin/organizations/${orgB.id}/remove-application`, { confirmSlug })
    const why = x => `${x.status} ${x.json?.data?.reason ?? ''}`
    const hers = '+447700901777'
    const trips = [await newPlan(`${b.name.split(' ')[1]} goes`, hers), await newPlan('Nobody came', hers)]
    for (const t of trips) r = await other('PUT', `/api/organiser/trips/${t.code}`, { open: true, places: 6, until, listed: true }, undefined, { 'x-group-member': t.token })
    await act(trips[0].code, trips[0].token, { do: 'coming' })
    await act(trips[0].code, trips[0].token, { do: 'comment', target: `stop:${WALK}`, body: 'beewashere' })
    const [first, second] = await Promise.all(trips.map(t => one(`SELECT id, opened_by FROM group_plan WHERE code = $1`, [t.code])))
    // The rest of what they leave behind: a wish for the host, and a photo in the trip's album with the key that opens it
    await q(`UPDATE group_plan SET wishes = $2 WHERE id = $1`, [first.id, JSON.stringify([{ at: '', text: 'beewish', by: first.opened_by }])])
    const album = (await one(`INSERT INTO memory_member (id, group_id, group_member_id, role) VALUES (gen_random_uuid(), $1, $2, 'organiser') RETURNING id`, [first.id, first.opened_by])).id
    await q(`INSERT INTO memory_item (id, group_id, member_id, kind, taken_at, size, type, object_key, client_id) VALUES (gen_random_uuid(), $1, $2, 'photo', now(), 18, 'image/jpeg', $3, $4)`, [first.id, album, `memories/${first.id}/zz-check.jpg`, `oc-${suffix}`])
    await q(`INSERT INTO memory_key (id, member_id, key_hash) VALUES (gen_random_uuid(), $1, $2)`, [album, `oc-key-${suffix}`])
    const friend = await joinTrip(trips[0].code, { firstName: 'Zfriend', sharePhone: true })
    check(r.status === 200 && friend.status === 200 && existsSync(face2) && (await call('GET', `/api/organisers/${b.slug}`)).json?.trips.length === 2, `a second organiser, with a photo, a trip someone joined and one nobody did (${r.status} ${friend.status})`)
    await q(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
    const doors = [await removal(person()), await removal(other), await removal(admin)].map(x => x.status)
    check(doors.join() === '401,403,403', `only 82Brands, with two-step sign-in (${doors})`)
    const asAdmin = (...a) => withTwoStep(db, adminEmail, () => removal(admin, ...a))
    r = await asAdmin()
    check(r.status === 409 && r.json?.data?.reason === 'not_paused', `an open page is paused first (${why(r)})`)
    await withTwoStep(db, adminEmail, () => admin('POST', `/api/admin/organisers/${orgB.id}/pause`, { paused: true, reason: 'They asked us to remove them' }))
    r = await asAdmin()
    check(r.status === 409 && r.json?.data?.reason === 'trips_to_come' && existsSync(face2) && (await one(`SELECT count(*) n FROM group_plan WHERE organiser_id = $1`, [orgB.id])).n === '2', `while someone is still going on a trip of theirs it is refused, and nothing is touched (${why(r)})`)
    await q(`UPDATE group_plan SET on_date = current_date - 3, ends_on = current_date - 3, open_until = current_date - 9 WHERE code = $1`, [trips[0].code])
    // The one nobody joined: a name written down, or a booking, is somebody still going
    const written = (await one(`INSERT INTO group_traveller (id, group_id, added_by, first_name) VALUES (gen_random_uuid(), $1, $2, 'Written') RETURNING id`, [second.id, second.opened_by])).id
    const byName = why(await asAdmin())
    await q(`DELETE FROM group_traveller WHERE id = $1`, [written])
    const held = (await one(`INSERT INTO booking (id, organization_id, code, theme_slug, on_date, guests, status, contact_name, contact_phone, group_plan_id, idempotency_key, request_hash, terms_accepted_at, terms_version)
      SELECT gen_random_uuid(), $2, 'ZZORH' || upper(substr(md5(random()::text), 1, 4)), 'lake-day-out', $3, 4, 'requested', 'Zz check', '+233240000001', $1, gen_random_uuid(), 'x', now(), 'x' RETURNING id`, [second.id, base.organization_id, DAY])).id
    const byBooking = why(await asAdmin())
    await q(`DELETE FROM booking WHERE id = $1`, [held])
    check(byName === '409 trips_to_come' && byBooking === '409 trips_to_come', `so do a name written down and a booking (${byName}, ${byBooking})`)
    r = await asAdmin('somebody-else')
    check(r.status === 400 && existsSync(face2), `another address typed: refused (${why(r)})`)
    // A share still owed is paid first (#992), and what was paid keeps its name for the tax records
    const hersRow = (await one(`SELECT id FROM affiliate WHERE organiser_id = $1`, [orgB.id])).id
    await q(`UPDATE affiliate SET payout_recipient_ref = 'RCP_checkcheck', tax_id = 'GHA-000000000-0' WHERE id = $1`, [hersRow])
    await q(`INSERT INTO setting_change (id, key, before, after, reason) VALUES (gen_random_uuid(), $1, '{}', '{"payoutRecipientRef":"RCP_checkcheck"}', 'organiser check')`, [`affiliate:${hersRow}`])
    // By their page: a trip to come, then one long over that its company still owes for, then one a small share came of
    const code = `ZZS${suffix.toUpperCase().slice(0, 6)}`
    made.bookings.push(code)
    const byPage = (await one(`INSERT INTO booking (id, organization_id, code, theme_slug, on_date, guests, status, contact_name, contact_phone, idempotency_key, request_hash, terms_accepted_at, terms_version, affiliate_id)
      VALUES (gen_random_uuid(), $1, $3, 'lake-day-out', $2, 4, 'confirmed', 'Zz check', '+233240000001', gen_random_uuid(), 'x', now(), 'x', $4) RETURNING id`, [base.organization_id, DAY, code, hersRow])).id
    const still = [why(await asAdmin())]
    await q(`UPDATE booking SET on_date = current_date - 40, on_credit_at = now() - interval '50 days' WHERE id = $1`, [byPage])
    still.push(why(await asAdmin()))
    await q(`UPDATE booking SET status = 'paid' WHERE id = $1`, [byPage])
    await q(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas) VALUES (gen_random_uuid(), $1, $2, $3, current_date - 40, 10000, 1000)`, [hersRow, byPage, code])
    still.push(why(await asAdmin()))
    check(still.every(x => x === '409 share_to_come') && existsSync(face2), `a share to come, on credit or not paid yet: refused (${still})`)
    // Under the smallest payment, but they are paused: it goes on the list, or they could never leave
    await admin('POST', '/api/host/senchi/payouts/build')
    const small = await one(`SELECT id, amount_pesewas AS amount FROM payout WHERE affiliate_id = $1`, [hersRow])
    r = small ? await withTwoStep(db, adminEmail, () => admin('POST', `/api/host/senchi/payouts/${small.id}/paid`, { reference: `oc-b-${suffix}`, expectPesewas: small.amount })) : { status: 0 }
    check(small?.amount === 1000 && r.status === 200, `someone paused is paid however small it is (${small?.amount}, ${r.status})`)
    const typed = await q(`INSERT INTO activity_words (event_id, reason) SELECT id, 'Zz Bee asked' FROM activity_event WHERE subject_id = $1 AND action = 'organiser.paused' LIMIT 1 RETURNING event_id`, [orgB.id])
    r = await asAdmin()
    const gone = await one(`SELECT (SELECT count(*) FROM organization WHERE id = $1) + (SELECT count(*) FROM organiser_profile WHERE organization_id = $1) + (SELECT count(*) FROM org_application WHERE organization_id = $1) + (SELECT count(*) FROM "user" WHERE email = $2) n`, [orgB.id, email('b')])
    check(r.status === 200 && r.json.accounts === 1 && r.json.plans === 2 && gone.n === '0' && !existsSync(face2), `removed: page, application, account and photo (${r.text})`)
    check((await call('GET', `/api/organisers/${b.slug}`)).status === 404 && (await signIn(person(), 'b')).status === 401 && (await other('GET', '/api/organiser/me')).json?.signedIn === false, 'their page is not found, and they are signed out')
    const plans = await q(`SELECT organiser_id, opened_by, open_now, wishes, plan->>'name' name FROM group_plan WHERE code = ANY($1)`, [trips.map(t => t.code)])
    const them = await q(`SELECT first_name, phone, token_hash, role, left_at FROM group_member WHERE id = ANY($1)`, [[first.opened_by, second.opened_by]])
    const memories = (await one(`SELECT (SELECT count(*) FROM memory_member WHERE id = $1) + (SELECT count(*) FROM memory_item WHERE member_id = $1) + (SELECT count(*) FROM memory_key WHERE member_id = $1) n`, [album])).n
    check(memories === '0' && !JSON.stringify(plans).includes('beewish'), `their album photos, its key and their wishes are gone with them (${memories})`)
    check(plans.map(p => p.name).sort().join() === 'Nobody came,', `a title with their name in it goes, another stays (${plans.map(p => p.name)})`)
    const after = (await call('GET', `/api/groups/${trips[0].code}`, undefined, friend.json.token)).json
    check(plans.length === 2 && plans.every(p => !p.organiser_id && !p.opened_by && !p.open_now) && them.length === 2 && them.every(m => m.first_name === 'Guest' && !m.phone && !m.token_hash && m.role === 'member' && m.left_at), 'their plans stay, without them: no link, name, number or key')
    check(after.me?.firstName === 'Zfriend' && after.roster.map(x => x.firstName).join() === 'Guest,Zfriend' && !/beewashere/.test(JSON.stringify(after)) && after.open?.organiser === null && after.open.sharing === false, `the friend still has the trip (${after.roster?.map(x => x.firstName)})`)
    const log = JSON.stringify([await q(`SELECT * FROM activity_event WHERE subject_id = $1`, [orgB.id]), await q(`SELECT w.* FROM activity_words w JOIN activity_event e ON e.id = w.event_id WHERE e.subject_id = $1`, [orgB.id])])
    check(/application\.removed/.test(log) && /"plans":2/.test(log) && !log.includes(b.name) && !log.includes(b.slug) && typed.length === 1 && !log.includes('Bee asked') && !log.includes(b.contact_phone), 'the log says it was done, by an id, and holds nothing of theirs')
    const books = await one(`SELECT name, tax_id, organiser_id, active, payout_recipient_ref AS ref, slug, (SELECT count(*) FROM setting_change WHERE key = 'affiliate:' || affiliate.id) AS history FROM affiliate WHERE id = $1`, [hersRow])
    check(r.json.paidOnce === true && books.name === b.name && books.tax_id === 'GHA-000000000-0' && books.history === '0' && !books.organiser_id && !books.active && !books.ref && !books.slug.includes('zz'), `what they were paid stays under their name and tax number, with no account, history, link or page (${books.slug})`)
    const reopen = await withTwoStep(db, adminEmail, () => admin('PUT', `/api/admin/affiliates/${hersRow}`, { slug: 'back-again', name: 'Back Again', shareKind: null, shareValue: null, active: true, reason: 'organiser check' }))
    check(reopen.status === 409, `and nobody can switch that row on again or rename it (${reopen.status})`)
    check((await asAdmin()).status === 404, 'asked again: nothing there (404)')
    // Never paid: no row of theirs is left at all
    const third = person()
    await signUp(third, 'c')
    await q(`UPDATE "user" SET email_verified = true WHERE email = $1`, [email('c')])
    await signIn(third, 'c')
    const c = await one(`SELECT id, slug FROM organization WHERE slug = $1`, [(await third('PUT', '/api/organiser/me', { ...answers, name: `${NAME} three` })).json?.slug])
    made.orgs.push(c.id)
    await q(`UPDATE org_application SET status = 'approved' WHERE organization_id = $1`, [c.id])
    await q(`UPDATE organiser_profile SET paused_at = now() WHERE organization_id = $1`, [c.id])
    const cRow = (await one(`INSERT INTO affiliate (id, slug, name, organiser_id) VALUES (gen_random_uuid(), $1, $2, $3) RETURNING id`, [`o-c-${suffix}`, `${NAME} three`, c.id])).id
    r = await withTwoStep(db, adminEmail, () => admin('POST', `/api/admin/organizations/${c.id}/remove-application`, { confirmSlug: c.slug }))
    check(r.status === 200 && r.json.paidOnce === false && !(await one(`SELECT 1 FROM affiliate WHERE id = $1`, [cRow])), `never paid: nothing is kept (${r.status})`)
  }

  console.log('== on a phone')
  await set({ places: 24 })
  r = await call('GET', `/api/groups/${plan.code}`)
  check(r.json.open.price.people === 24 && r.json.open.price.hostPrices === true, 'over the host\'s own quote size, the trip says the host confirms the price')
  const shots = process.env.SHOTS
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome' })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', extraHTTPHeaders: { 'x-forwarded-for': from() } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  /** Pages and sheets slide in: a picture is taken once nothing moves */
  const still = () => page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'))
  const shot = n => shots ? page.screenshot({ path: `${shots}/${n}.png`, fullPage: true }) : null
  await page.goto(`${H}/o/${slug}`, { waitUntil: 'networkidle' })
  await shot('flow-1-page')
  await page.locator('[data-trip]').first().click()
  await page.getByRole('button', { name: 'Join', exact: true }).waitFor()
  await page.waitForLoadState('networkidle')
  await still()
  await shot('flow-2-trip')
  const opened = new URL(page.url()).pathname.split('/').pop()
  await page.getByRole('button', { name: 'Join', exact: true }).click()
  await page.getByRole('heading', { name: 'Are you coming?' }).waitFor()
  await page.getByRole('button', { name: 'One more' }).click()
  await shot('flow-3-coming')
  await page.getByRole('button', { name: 'Take 2 places' }).click()
  await page.getByRole('textbox', { name: 'Your first name' }).fill('Adwoa')
  await page.getByRole('textbox', { name: 'Your phone number' }).fill('+447700900777')
  await page.getByPlaceholder('Person 2').fill('Kojo')
  check(!(await page.getByRole('checkbox').isChecked()), 'the tick for their number starts empty')
  await shot('flow-4-who')
  await page.getByRole('button', { name: 'Send me a code' }).click()
  await page.getByRole('heading', { name: 'You\'re in, Adwoa' }).waitFor({ timeout: 15_000 }).catch(() => {})
  await shot('flow-5-in')
  const mine = await q(`SELECT t.first_name, m.share_phone FROM group_traveller t JOIN group_plan g ON g.id = t.group_id LEFT JOIN group_member m ON m.id = t.added_by WHERE g.code = $1 AND t.removed_at IS NULL AND m.first_name = 'Adwoa' ORDER BY 1`, [opened])
  check(await page.getByRole('heading', { name: 'You\'re in, Adwoa' }).isVisible() && mine.map(x => x.first_name).join() === 'Adwoa,Kojo' && !mine[0].share_phone, `a page, a ticket, two places taken by tapping (${mine.map(x => x.first_name).join()})`)
  await page.getByRole('button', { name: 'We can\'t make it' }).click()
  await page.getByRole('button', { name: 'Yes, give them up' }).click()
  await page.getByRole('button', { name: 'Join', exact: true }).waitFor({ timeout: 10_000 }).catch(() => {})
  check(await page.getByRole('button', { name: 'Join', exact: true }).isVisible() && Number((await one(`SELECT count(*) n FROM group_traveller t JOIN group_plan g ON g.id = t.group_id WHERE g.code = $1 AND t.first_name IN ('Adwoa', 'Kojo') AND t.removed_at IS NULL`, [opened])).n) === 0, 'and given up again')
  // The planner: the occasion's own largest group, then an approved organiser's
  const largest = async () => {
    await page.goto(`${H}/plan/lake-day-out`, { waitUntil: 'networkidle' })
    return page.evaluate(() => localStorage.getItem('senchi:organiser'))
  }
  check(await largest() === null, 'a guest\'s phone holds nothing of it')
  await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: email('a'), password }, headers: { origin: MAIN } })
  await page.goto(`${H}/organise`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Your trips' }).waitFor({ timeout: 10_000 }).catch(() => {})
  await shot('flow-6-organise')
  check(await page.getByText('Old students\' lake day').isVisible() && await page.evaluate(() => localStorage.getItem('senchi:organiser')) === '40', 'their own page lists their trips, and their phone may plan for 40')
  // A plan bigger than the occasion's largest group, on a phone that never opened /organise (#1064), then the organiser's own (D418)
  const big = await newPlan('A bus of 24', guestPhone(), { plan: { theme: 'lake-day-out', name: 'A bus of 24', date: DAY, guests: 24, stops: [{ product: WALK, label: 'Organiser walk' }] } })
  const planned = async () => {
    await page.evaluate(([c, t]) => { localStorage.setItem(`senchi:group:${c}`, t); localStorage.removeItem('senchi:organiser') }, [big.code, big.token])
    await page.goto(`${H}/plan/lake-day-out?g=${big.code}`, { waitUntil: 'networkidle' })
    return page.getByText(/\b24 (people|of you)\b|for 24\b/).first().waitFor({ timeout: 10_000 }).then(() => true, () => false)
  }
  check(await planned(), 'a shared plan of 24 opens as 24 in the planner, where a lake day stops at 10')
  await shot('flow-9-planner')
  await page.evaluate(() => localStorage.setItem('senchi:organiser', '40'))
  await page.goto(`${H}/plan/lake-day-out?guests=24&with=${WALK}`, { waitUntil: 'networkidle' })
  check(await page.getByText('24', { exact: true }).first().waitFor({ timeout: 10_000 }).then(() => true, () => false), 'and a link for 24 opens as 24 on an organiser\'s phone (D418)')
  // The organiser's sheet, on the phone the plan was made on
  await page.evaluate(([c, t]) => localStorage.setItem(`senchi:group:${c}`, t), [third.code, third.token])
  await page.goto(`${H}/g/${third.code}`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Let people join' }).click()
  await page.getByRole('button', { name: 'Open it and send the link' }).waitFor()
  await still()
  await shot('flow-7-sheet')
  await page.getByRole('button', { name: 'Open it and send the link' }).click()
  await page.getByRole('button', { name: 'Places, last day and numbers' }).waitFor({ timeout: 15_000 }).catch(() => {})
  await shot('flow-8-open')
  check((await one(`SELECT open_now, open_listed FROM group_plan WHERE code = $1`, [third.code])).open_now === true && (await one(`SELECT open_listed FROM group_plan WHERE code = $1`, [third.code])).open_listed === false, 'and opens a trip from the plan, off their page unless they say')
  check(!errors.length, `no errors in the page${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`)
  await browser.close()

  await server.look([[`/o/${slug}`, 'Come along', 'organiser'], [`/g/${plan.code}`, 'Where to meet shows once you join', 'trip'], ['/organise', 'Make an account', 'organise-out'], ['/organiser-agreement', 'What you do', 'agreement']], { check, hide: suffix, ip: from })
  await server.look([['/organise', 'Your trips', 'organise-in'], ['/organise/earnings', 'Statements', 'earnings']], { check, hide: suffix, ip: from, as: { email: email('a'), password } })
  await server.look([['/admin/82brands/system/organizations', 'Tour organisers', 'system']], { check, hide: suffix, ip: from, as: { email: adminEmail, password: adminPassword } })

  console.log('== kept out of the records')
  const events = await q(`SELECT action, kind, facts, subject_id, actor_user_id FROM activity_event WHERE organization_id = $1 OR subject_id = $1::text`, [org.id])
  const audit = await q(`SELECT action, details FROM audit_log WHERE target_id = $1`, [org.id])
  check(events.some(e => e.action === 'organiser.numbers_read' && e.kind === 'access' && e.facts.phones === 1 && e.actor_user_id) && ['application.submitted', 'organiser.trip_opened', 'organiser.paused', 'organiser.unpaused', 'application.approved'].every(x => events.some(e => e.action === x)), `opening, pausing and every look at the numbers are in the event log (${[...new Set(events.map(e => e.action))].join(' ')})`)
  check(!PHONES.some(p => JSON.stringify([events, audit]).includes(p)) && !/447700/.test(JSON.stringify([events, audit])), 'with no number in it')
  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(!log.includes('447700900555') && !log.includes('240000892') && !log.split('\n').some(l => /\[(groups|organisers|org-email)\]/.test(l) && l.includes(plan.code)), 'nor in the server\'s log')
  }
  if (KEEP) writeFileSync('.organiser-page', `/o/${slug} /g/${plan.code}`)
}
catch (e) {
  check(false, `stopped: ${e.stack?.split('\n').slice(0, 3).join(' ')}`)
}
finally {
  // Bookings and money first, kept organiser or not: the rest points at them, and another check's payment list counts what is left
  {
    const theirs = (await q(`SELECT id FROM booking WHERE code = ANY($1)`, [made.bookings])).map(x => x.id)
    const rows = (await q(`SELECT id FROM affiliate WHERE organiser_id = ANY($1) OR name LIKE $2`, [made.orgs.filter(Boolean), `${NAME}%`])).map(x => x.id)
    const lists = (await q(`SELECT DISTINCT i.payout_id id FROM payout_item i JOIN booking_line l ON l.id = i.booking_line_id WHERE l.booking_id = ANY($1)`, [theirs])).map(x => x.id)
    for (const [text, v] of [
      [`DELETE FROM payout_item WHERE booking_line_id IN (SELECT id FROM booking_line WHERE booking_id = ANY($1))`, theirs],
      [`DELETE FROM payout p WHERE id = ANY($1) AND NOT EXISTS (SELECT 1 FROM payout_item i WHERE i.payout_id = p.id)`, lists],
      [`UPDATE payout p SET amount_pesewas = (SELECT coalesce(sum(i.amount_pesewas), 0) FROM payout_item i WHERE i.payout_id = p.id) WHERE id = ANY($1)`, lists],
      [`DELETE FROM affiliate_earning WHERE affiliate_id = ANY($1)`, rows], [`DELETE FROM payout WHERE affiliate_id = ANY($1)`, rows],
      ...['payment_refund', 'payment', 'hold', 'booking_line', 'booking_payer'].map(t => [`DELETE FROM ${t} WHERE booking_id = ANY($1)`, theirs]),
      [`DELETE FROM booking WHERE id = ANY($1)`, theirs], ...(KEEP ? [] : [[`DELETE FROM affiliate WHERE id = ANY($1)`, rows]])
    ]) await q(text, [v]).catch(e => console.log(`left something: ${e.message}`))
  }
  if (!KEEP) {
    if (made.groups.length) await q('DELETE FROM group_plan WHERE code = ANY($1)', [made.groups]).catch(e => console.log(`left a plan: ${e.message}`))
    if (made.products.length) await q('DELETE FROM product WHERE id = ANY($1)', [made.products]).catch(e => console.log(`left a product: ${e.message}`))
    await q(`DELETE FROM session WHERE user_id IN (SELECT id FROM "user" WHERE email LIKE $1)`, [`organiser-%-${suffix}@example.com`]).catch(() => {})
    await q('DELETE FROM organization WHERE id = ANY($1)', [made.orgs.filter(Boolean)]).catch(e => console.log(`left an organisation: ${e.message}`))
    await q(`DELETE FROM "user" WHERE email LIKE $1`, [`organiser-%-${suffix}@example.com`]).catch(e => console.log(`left a user: ${e.message}`))
    if (was) await q(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.organisers'`, [was])
    else await q(`DELETE FROM platform_setting WHERE key = 'rules.organisers'`)
  }
  arkesel.close()
  await server.stop()
  await db.end()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nTour organisers behave')
process.exit(failures.length ? 1 : 0)
