#!/usr/bin/env node
/**
 * Partners' own photos, days and closed dates (#744, #745, D324, D325),
 * against a production build with the local file store:
 *
 * photos
 * - only photos, told by their bytes; small, cut-off and huge ones refused;
 *   signed out, a member, a sys-admin and another partner can't upload;
 * - what is kept is drawn again at four widths, upright, with nothing hidden;
 * - a pasted link, another listing's photo and a made-up address are refused;
 * - before it is on sale only the partner, the host it was sent to and
 *   sys-admins see it; guests once the product is on sale, and not after;
 * - the host reads what changed, keeps, reorders and removes them, and can't
 *   put one on another product; the public API gives a whole address;
 * - the nightly job destroys what nothing names, and nothing else.
 * days
 * - the partner's days and times are live at once, its host is told, and what
 *   is booked keeps its day, time and price;
 * - an old page, no day, no time, a day twice, another partner and a member are refused;
 * - closed dates close at once; one the host closed stays the host's; a day
 *   given other places gets them back;
 * - a host that keeps days to itself (Booking rules) still lets partners close dates;
 * - the pages in a real browser at phone and laptop width, no axe problems.
 *
 * Usage: NODE_ENV=test node scripts/partner-photos-days-check.mjs http://localhost:3000
 * Needs the smoke test's environment, run where the server's uploads folder
 * is, the catalogue seeds and Chrome (CHROME_PATH). SHOTS=<folder> keeps
 * pictures. Removes what it made. Refuses NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import pg from 'pg'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { checker, inDays, person, sleep, waitFor, wakeWorker } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const UPLOADS = process.env.UPLOADS_DIR ?? 'uploads'
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const q = (text, values) => db.query(text, values).then(r => r.rows)
const one = (text, values) => q(text, values).then(r => r[0])
const adminEmail = adminEmails.split(',')[0].trim()
const RUN = randomUUID().slice(0, 6)
const PASSWORD = `Pd-${RUN}-Passw0rd!`
const THEME = 'lake-day-out'
const admin = person(H)
const guest = person(H)
const orgs = []
const users = []
const codes = []
let adminId = null
let was = null
let hostId = null
let browser = null
let ip = 0
const from = () => `10.98.0.${++ip}`
/** A signed-in person, also for uploads: `call` for JSON, `cookie` for the browser and the bytes */
async function someone(name, orgId, role) {
  const email = `pdays-${name}-${RUN}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password: PASSWORD, name: `Days ${name}`, role: 'user' }, from())
  const { id } = await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])
  users.push(id)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, $3, now())`, [orgId, id, role])
  const r = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': H, 'x-forwarded-for': from() }, body: JSON.stringify({ email, password: PASSWORD }) })
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  const cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
  const raw = (path, o = {}) => fetch(H + path, { redirect: 'manual', ...o, headers: { origin: H, cookie, ...(o.headers ?? {}) } })
  const call = async (method, path, body) => {
    const res = await raw(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* empty */ }
    return { status: res.status, text, json }
  }
  return { id, email, cookie, raw, call }
}
const send = (who, path, bytes, name = 'me.jpg', type = 'image/jpeg') => {
  const f = new FormData()
  f.append('file', new Blob([bytes], { type }), name)
  return who ? who.raw(path, { method: 'POST', body: f }) : fetch(H + path, { method: 'POST', body: f, headers: { origin: H } })
}
const kept = src => existsSync(join(UPLOADS, 'photos', src.split('/')[3])) ? readdirSync(join(UPLOADS, 'photos', src.split('/')[3])).sort() : []
/** Photos as [address, words], whatever order the database gives the keys in */
const pairs = list => JSON.stringify((list ?? []).map(x => [x.src, x.alt]))
const seen = async (who, src) => (await (who ? who.raw(src) : fetch(H + src))).status
const job = async (name, data = {}) => {
  const id = randomUUID()
  await q(`INSERT INTO pgboss.job (id, name, data) VALUES ($1, $2, $3)`, [id, name, data])
  await wakeWorker(db, name)
  const over = s => s === 'completed' || s === 'failed'
  const state = await waitFor(async () => (await one(`SELECT state FROM pgboss.job WHERE id = $1`, [id]))?.state, over)
  return over(state) ? state : 'waited'
}

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword }, from())
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  ;({ id: adminId, two_factor_enabled: was } = await one(`SELECT id, two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail]))
  await q(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  hostId = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`)).id
  const partner = async (k) => {
    const slug = `test-pdays-${k}-${RUN}`
    const { id } = await one(`INSERT INTO organization (id, name, slug, is_partner, partner_since, created_at) VALUES (gen_random_uuid(), $1, $2, true, now(), now()) RETURNING id`, [`Days check ${k} ${RUN}`, slug])
    orgs.push(id)
    const deal = await one(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, status, rate_basis) VALUES (gen_random_uuid(), $1, $2, 'active', 'net_rate') RETURNING id`, [hostId, id])
    await q(`INSERT INTO partner_profile (id, organization_id, partner_type, status) VALUES (gen_random_uuid(), $1, 'other', 'active')`, [id])
    return { id, slug, deal: deal.id, base: `/api/partner/${slug}` }
  }
  const [walks, other] = [await partner('walks'), await partner('other')]
  const ama = await someone('ama', walks.id, 'owner')
  const kofi = await someone('kofi', walks.id, 'member')
  const esi = await someone('esi', other.id, 'owner')
  const yaw = await someone('yaw', hostId, 'member')

  // A phone's photo as stored: 1500 × 2400 turned by its tag, so 2400 × 1500 as seen, red on the left, with a name and a place hidden in it
  const scene = await sharp({ create: { width: 2400, height: 1500, channels: 3, background: '#0044cc' } })
    .composite([{ input: { create: { width: 1200, height: 1500, channels: 3, background: '#cc0000' } }, left: 0, top: 0 }]).png().toBuffer()
  const phone = await sharp(await sharp(scene).rotate(270).png().toBuffer()).jpeg()
    .withExif({ IFD0: { Copyright: 'HIDDEN-NAME' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '6/1 18/1 0/1' } }).withMetadata({ orientation: 6 }).toBuffer()
  if ((await sharp(phone).metadata()).orientation !== 6) throw new Error('the test photo has no turn to lose')
  const plain = (w, h, background) => sharp({ create: { width: w, height: h, channels: 3, background } }).jpeg().toBuffer()

  console.log('== who can upload, and what')
  const listing = { name: `Days check ridge ${RUN}`, description: 'Up to the ridge with me for the sunrise, then breakfast my aunt cooks.', kind: 'experience', priceBasis: 'per_person', pricePesewas: 20_000, included: ['Breakfast'], excluded: [], meetingPoint: 'The lorry park at Atimpoku', durationMinutes: 150, minGuests: 1, maxGuests: 8, noticeHours: 0, outdoors: true, days: [0, 1, 2, 3, 4, 5, 6], times: ['06:00'], places: 8 }
  const id = (await ama.call('POST', `${walks.base}/listings`, { partnershipId: walks.deal })).json.id
  const at = `${walks.base}/listings/${id}`
  const up = `${at}/photos`
  const refused = [await send(null, up, phone), await send(kofi, up, phone), await send(esi, up, phone), await send(esi, `${other.base}/listings/${id}/photos`, phone), await send(yaw, up, phone)].map(x => x.status)
  check(refused.join() === '401,403,403,404,403', `signed out 401, a member 403, another partner 403 and 404, the host 403 (${refused})`)
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  const huge = await sharp({ create: { width: 12_000, height: 12_000, channels: 3, background: '#fff' } }).png({ compressionLevel: 9 }).toBuffer()
  const bad = []
  for (const [bytes, name, type] of [[svg, 'a.svg', 'image/svg+xml'], [svg, 'a.png', 'image/png'], [Buffer.from('%PDF-1.4 no'), 'a.jpg'], [phone.subarray(0, 600), 'a.jpg'], [huge, 'a.png'], [await plain(700, 500, '#fff'), 'a.jpg'], [Buffer.concat([phone, Buffer.alloc(11 * 1024 * 1024)]), 'a.jpg']]) bad.push((await send(ama, up, bytes, name, type)).status)
  check(bad.join() === '415,415,415,422,422,422,413', `an SVG by either name, a PDF, a cut-off photo, 144 megapixels, 700 pixels wide, 11 MB: all refused (${bad})`)
  check(!(await q(`SELECT 1 FROM product_photo WHERE listing_id = $1`, [id])).length, 'and none of them kept')

  console.log('== drawn again: upright, four widths, nothing hidden')
  const add = async bytes => (await (await send(ama, up, bytes, '../../x.svg', 'image/svg+xml')).json()).src
  const first = await add(phone)
  const second = await add(await plain(1000, 700, '#228822'))
  const spare = await add(await plain(1000, 700, '#882288'))
  check(/^\/api\/photos\/[0-9a-f-]{36}\/1600\.webp$/.test(first) && kept(first).join() === '1080.webp,1600.webp,480.webp,750.webp', `kept at four widths, whatever its name says (${first} ${kept(first)})`)
  const got = await ama.raw(first)
  const bytes = Buffer.from(await got.arrayBuffer())
  const m = await sharp(bytes).metadata()
  const px = async x => [...await sharp(bytes).extract({ left: x, top: 500, width: 1, height: 1 }).removeAlpha().raw().toBuffer()]
  const [left, right] = [await px(100), await px(1500)]
  check(m.format === 'webp' && m.width === 1600 && m.height === 1000 && left[0] > 150 && right[2] > 150, `1600 × 1000, red on the left and blue on the right as it was seen (${m.width} × ${m.height}, ${left} | ${right})`)
  check(!m.exif && !m.orientation && !bytes.includes('HIDDEN-NAME') && !bytes.equals(phone), 'no name, no place, no turn left in it')
  check(got.headers.get('content-type') === 'image/webp' && got.headers.get('x-content-type-options') === 'nosniff' && got.headers.get('cache-control') === 'private, no-cache', `private while it is a draft (${got.headers.get('cache-control')})`)
  const small = await sharp(Buffer.from(await (await ama.raw(second.replace('1600', '480'))).arrayBuffer())).metadata()
  const same = await sharp(Buffer.from(await (await ama.raw(second)).arrayBuffer())).metadata()
  check(small.width === 480 && same.width === 1000, `the small one is 480 wide, and a 1000 pixel photo is never made larger (${small.width}, ${same.width})`)

  console.log('== only its own photos go on it')
  const photos = [{ src: first, alt: 'Guests on the ridge at sunrise' }, { src: second, alt: 'The path through the trees' }]
  const others = (await esi.call('POST', `${other.base}/listings`, { partnershipId: other.deal })).json.id
  const put = p => ama.call('PUT', at, { ...listing, photos: p })
  const theirs = (await (await send(esi, `${other.base}/listings/${others}/photos`, phone)).json()).src
  const no = []
  for (const src of ['https://tracker.example/x.jpg', theirs, `/api/photos/${randomUUID()}/1600.webp`, first.replace('1600', '480'), '/api/people/x/photo/y']) no.push((await put([{ src, alt: 'Not mine to use' }])).status)
  check(no.join() === '400,400,400,400,400', `a link, another partner's, a made-up one, another width, another address: refused (${no})`)
  check((await put([photos[0], photos[0]])).status === 400, 'nor the same one twice')
  r = await put([{ ...photos[0], alt: '' }])
  const undescribed = await ama.call('POST', `${at}/submit`, { declare: true })
  check(r.status === 200 && undescribed.status === 422 && undescribed.json?.data?.problems?.map(p => p.field).join() === 'photos', `saved without words, but not sent (${r.status} ${undescribed.status})`)
  r = await put(photos)
  check(r.status === 200 && pairs(r.json.details.photos) === pairs(photos), `saved in order (${r.status})`)
  r = await ama.call('PUT', at, listing)
  check(r.json.details.photos?.length === 2, 'a save that says nothing of photos leaves them')

  console.log('== who sees one before it is on sale')
  const who = async src => [await seen(null, src), await seen(kofi, src), await seen(esi, src), await seen(yaw, src), (await admin('GET', src)).status].join()
  check(await who(first) === '404,200,404,404,200', `a draft: its members and sys-admins; not the host yet (${await who(first)})`)
  await ama.call('POST', `${at}/submit`, { declare: true })
  check(await who(first) === '404,200,404,200,200', `sent: the host's members too (${await who(first)})`)
  check((await send(ama, up, phone)).status === 409, 'nothing is added while the host reads it (409)')
  const host = '/api/host/senchi/listings'
  const mine = async () => (await admin('GET', host)).json?.listings.find(l => l.name === listing.name)
  let l = await mine()
  check(pairs(l.photos) === pairs(photos) && l.rows.some(x => x.key === 'photos' && x.value.includes('1. Guests on the ridge')), 'the host gets the pictures and the words')
  r = await admin('POST', `${host}/${id}`, { action: 'accept', readAt: l.submittedAt, needsLicence: false })
  const productId = r.json?.productId
  const p = await one(`SELECT slug, photos, status FROM product WHERE id = $1`, [productId])
  check(r.status === 200 && pairs(p.photos) === pairs(photos) && p.status === 'draft' && await seen(null, first) === 404, `taken on: on the draft product, and guests still can't see them (${r.status} ${await seen(null, first)})`)

  console.log('== on sale: guests see it')
  const product = `/api/host/senchi/products/${productId}`
  r = await admin('PATCH', product, { tested: true, termsOnFile: true, status: 'published' })
  const shown = await fetch(H + first.replace('1600', '750'))
  check(r.status === 200 && shown.status === 200 && shown.headers.get('cache-control') === 'public, max-age=3600' && await seen(null, spare) === 404, `published: anyone gets it, kept an hour, and one not on it stays private (${r.status} ${shown.status} ${shown.headers.get('cache-control')})`)
  const again = await fetch(H + first, { headers: { 'if-none-match': (await fetch(H + first)).headers.get('etag') } })
  check(again.status === 304 && await seen(null, first.replace('1600', '1601')) === 404 && await seen(null, first.replace('.webp', '.jpg')) === 404, `not sent twice, and only the widths we keep (${again.status})`)
  const v1 = await guest('GET', `/api/v1/experiences/${p.slug}`)
  check(v1.json?.photos?.[0]?.src === `${process.env.NUXT_APP_URL ?? H}${first}`, `the public API gives the whole address (${v1.json?.photos?.[0]?.src})`)
  const page = await guest('GET', `/experiences/${p.slug}`)
  check(page.text.includes(`${first.replace('1600', '480')} 480w`) && page.text.includes('Guests on the ridge at sunrise'), 'its page offers phones the small one, with the words')
  // The host's page: keep, reorder, remove; never on another product
  const flat = await one(`SELECT id, photos FROM product WHERE organization_id = $1 AND slug = 'senchi-f2'`, [hostId])
  check((await admin('PATCH', `/api/host/senchi/products/${flat.id}`, { photos: [photos[0]] })).status === 400, 'the host can\'t put it on another product (400)')
  r = await admin('PATCH', product, { photos: [photos[1], photos[0]] })
  check(r.status === 200 && (await one(`SELECT photos->0->>'src' AS cover FROM product WHERE id = $1`, [productId])).cover === second, `the host can choose the cover (${r.status})`)

  console.log('== a change of photos waits for the host')
  const change = (await ama.call('POST', `${walks.base}/listings`, { productId })).json.id
  const c = `${walks.base}/listings/${change}`
  let d = (await ama.call('GET', c)).json.details
  check(JSON.stringify(d.photos.map(x => x.src)) === JSON.stringify([second, first]), 'it starts from the photos guests see')
  const third = (await (await send(ama, `${c}/photos`, await plain(1200, 800, '#ddaa22'))).json()).src
  await ama.call('PUT', c, { ...d, photos: [{ src: third, alt: 'The path through the trees' }, d.photos[1]] })
  await ama.call('POST', `${c}/submit`, { declare: true })
  l = await mine()
  check(l.changes.map(x => x.key).join() === 'photos' && l.photos[0].src === third && l.photosNow[0].src === second, `a new picture in the same words is still a change, shown beside the old (${l.changes.map(x => x.key)})`)
  check(await seen(null, third) === 404, 'guests can\'t see it yet')
  await q(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  r = await admin('POST', `${host}/${change}`, { action: 'accept', readAt: l.submittedAt })
  await q(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  check(r.status === 200 && await seen(null, third) === 200 && await seen(null, second) === 404, `taken on with no two-step sign-in or reason, as no price moved: the new one shows and the old one stops (${r.status} ${await seen(null, third)} ${await seen(null, second)})`)
  // A change begun before photos were part of one (#744) leaves them alone
  const old = (await ama.call('POST', `${walks.base}/listings`, { productId })).json.id
  await q(`UPDATE partner_listing SET details = details - 'photos', base = base - 'photos' WHERE id = $1`, [old])
  d = (await ama.call('GET', `${walks.base}/listings/${old}`)).json.details
  check(d.photos.length === 2 && (await ama.call('POST', `${walks.base}/listings/${old}/submit`, { declare: true })).status === 422, 'a change begun before photos has the product\'s, and nothing changed')
  await ama.call('DELETE', `${walks.base}/listings/${old}`)

  console.log('== the nightly job: what nothing names goes, and only that')
  const all = [first, second, spare, third, theirs]
  check(await job('catalogue.photo-sweep') === 'completed' && all.every(x => kept(x).length === 4), 'nothing goes on the day it was uploaded')
  await q(`UPDATE product_photo SET created_at = now() - interval '2 days' WHERE partner_organization_id = ANY($1)`, [orgs])
  await esi.call('PUT', `${other.base}/listings/${others}`, { ...listing, name: 'Days check other', photos: [{ src: theirs, alt: 'Still being written' }] })
  await job('catalogue.photo-sweep')
  check(all.map(x => kept(x).length).join() === '4,0,0,4,4', `on sale and in a draft: kept; replaced and never saved: destroyed (${all.map(x => kept(x).length)})`)
  check((await q(`SELECT 1 FROM product_photo WHERE partner_organization_id = ANY($1)`, [orgs])).length === 3, 'and their records with them')
  check((await ama.call('PUT', c, { ...d, photos: [{ src: second, alt: 'Gone now' }] })).status !== 200, 'a destroyed one can\'t be put back')
  await esi.call('DELETE', `${other.base}/listings/${others}`)
  await job('catalogue.photo-sweep')
  check(kept(theirs).length === 0 && await seen(esi, theirs) === 404, 'a deleted draft\'s photos go too')

  console.log('== days and times: live at once, the host told, bookings kept')
  const days = `${walks.base}/products/${productId}/schedule`
  const shut = `${walks.base}/products/${productId}/closed`
  let v = (await ama.call('GET', days)).json
  check(v?.canEdit && v.daysAreMine && v.rules.length === 1 && v.rules[0].places === 8, 'the partner sees its days')
  const code = [(await ama.call('GET', days.replace(walks.base, other.base))).status, (await esi.call('GET', `${other.base}/products/${productId}/schedule`)).status, (await esi.call('POST', `${other.base}/products/${productId}/closed`, { from: inDays(5), to: inDays(5) })).status, (await kofi.call('GET', days)).status, (await kofi.call('PUT', days, { version: v.version, rules: [] })).status, (await kofi.call('POST', shut, { from: inDays(5), to: inDays(5) })).status, (await fetch(H + days)).status, (await admin('POST', shut, { from: inDays(5), to: inDays(5) })).status]
  check(code.join() === '403,404,404,200,403,403,401,403', `another partner 403 and 404, a member reads and can't change, signed out 401, a sys-admin only reads (${code})`)
  await waitFor(() => one(`SELECT 1 FROM slot WHERE product_id = $1 LIMIT 1`, [productId]), Boolean, { ceilingMs: 90_000 })
  // A Saturday and the Sunday after, about a month out
  let SAT = inDays(28)
  while (new Date(`${SAT}T00:00:00Z`).getUTCDay() !== 6) SAT = new Date(Date.parse(`${SAT}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  const plus = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const SUN = plus(SAT, 1)
  const book = async (date) => {
    const b = await admin('POST', '/api/bookings', { theme: THEME, date, guests: 2, stops: [p.slug], idempotencyKey: randomUUID(), contact: { name: 'Days check guest', email: `pdays-guest-${++ip}-${RUN}@example.com` }, acceptTerms: true }, from())
    if (b.json?.code) codes.push(b.json.code)
    if (b.status !== 201) throw new Error(`booking returned ${b.status}: ${b.text.slice(0, 200)}`)
    // Paid and confirmed, as the payment job leaves it
    await q(`UPDATE slot s SET held = held - h.quantity, booked = booked + h.quantity FROM hold h JOIN booking k ON k.id = h.booking_id WHERE h.slot_id = s.id AND k.code = $1`, [b.json.code])
    await q(`UPDATE hold SET status = 'converted' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.json.code])
    await q(`UPDATE booking SET status = 'confirmed' WHERE code = $1`, [b.json.code])
    return b.json.code
  }
  const booked = await book(SUN)
  const line = () => one(`SELECT l.*, k.status AS booking_status, k.total_pesewas FROM booking_line l JOIN booking k ON k.id = l.booking_id WHERE k.code = $1`, [booked])
  const before = JSON.stringify(await line())
  const quote = async (date) => (await guest('POST', '/api/plan/quote', { theme: THEME, date, guests: 2, stops: [p.slug] }, from())).json?.lines?.[0]
  check((await quote(SUN))?.availability !== 'closed', 'Sunday can be planned')
  v = (await ama.call('GET', days)).json
  const [set] = v.rules
  const tries = []
  for (const [version, rules] of [['old', [{ id: set.id, days: [6], times: ['07:00'] }]], [v.version, []], [v.version, [{ id: set.id, days: [], times: ['07:00'] }]], [v.version, [{ id: set.id, days: [6], times: [] }]], [v.version, [{ id: set.id, days: [6], times: ['07:00'] }, { id: null, days: [6, 3], times: ['09:00'] }]], [v.version, [{ id: set.id, days: [6], times: ['25:00'] }]], [v.version, [{ id: set.id, days: set.days, times: set.times }]], [v.version, [{ id: randomUUID(), days: [6], times: ['07:00'] }]]]) tries.push((await ama.call('PUT', days, { version, rules })).status)
  check(tries.join() === '409,422,422,422,422,400,400,422', `an old page, no days at all, an empty set, no time, a day twice, a time that isn't, nothing changed, another product's set (${tries})`)
  const told = async () => (await q(`SELECT 1 FROM audit_log WHERE action = 'schedule.host_told' AND target_id = $1`, [hostId])).length
  const t0 = await told()
  r = await ama.call('PUT', days, { version: v.version, rules: [{ id: set.id, days: [5, 6], times: ['07:00', '06:30'] }, { id: null, days: [3], times: ['16:00'] }] })
  const slots = date => q(`SELECT start_time, capacity, closed, booked FROM slot WHERE product_id = $1 AND on_date = $2 ORDER BY start_time`, [productId, date])
  check(r.status === 200 && r.json.rules.length === 2 && r.json.rules[1].places === 8 && r.json.kept === 1, `saved; the new set takes as many as the first, and one booked departure is kept (${r.status} ${r.json?.kept})`)
  check((await slots(SAT)).map(s => `${s.start_time} ${s.capacity} ${s.closed}`).join() === '06:30 8 false,07:00 8 false', `Saturday's departures are the new ones already (${JSON.stringify(await slots(SAT))})`)
  check(JSON.stringify(await slots(SUN)) === JSON.stringify([{ start_time: '06:00', capacity: 8, closed: true, booked: 2 }]), `Sunday's booked departure is kept, and closed to anyone new (${JSON.stringify(await slots(SUN))})`)
  check((await quote(SUN))?.availability === 'closed' && (await quote(SAT))?.availability !== 'closed', 'guests are told the same at once')
  check(JSON.stringify(await line()) === before, 'the booking\'s line hasn\'t changed at all: its day, time, price and status')
  check(r.json.booked.some(b => b.date === SUN && b.time === '06:00' && b.places === 2 && b.closed) && !r.text.includes('Days check guest') && !r.text.includes(booked), 'the partner sees it listed, in numbers, with no guest')
  check(await told() === t0 + 1, 'the host\'s owners and admins are told once')

  console.log('== further ahead than departures are made, and a group\'s paid quote (which takes no places)')
  // 28 weeks on: past the 120 days slots are made for, so the booking makes its own
  const FAR = plus(SAT, 196)
  const farCode = await book(FAR)
  const farSlots = async () => (await slots(FAR)).map(s => `${s.start_time} ${s.closed ? 'closed' : 'open'} ${s.booked}`).join()
  check(await farSlots() === '06:30 open 2,07:00 open 0', `a Saturday far ahead booked at 06:30 (${await farSlots()})`)
  v = (await ama.call('GET', days)).json
  r = await ama.call('PUT', days, { version: v.version, rules: v.rules.map(x => ({ id: x.id, days: x.days, times: x.times.includes('06:30') ? ['09:00'] : x.times })) })
  check(r.status === 200 && r.json.kept === 2 && /^06:30 closed 2/.test(await farSlots()) && !/07:00/.test(await farSlots()), `its times change: that departure is kept and closed to anyone new, the empty one goes (${r.json?.kept}, ${await farSlots()})`)
  const quoted = await admin('POST', '/api/bookings', { theme: THEME, date: FAR, guests: 2, stops: [p.slug], idempotencyKey: randomUUID(), contact: { name: 'Days check guest', email: `pdays-group-${RUN}@example.com` }, acceptTerms: true }, from())
  codes.push(quoted.json?.code)
  // As a paid group quote leaves it: booked, with no hold and no places taken
  await q(`UPDATE slot s SET held = held - h.quantity FROM hold h JOIN booking k ON k.id = h.booking_id WHERE h.slot_id = s.id AND k.code = $1`, [quoted.json.code])
  await q(`DELETE FROM hold WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [quoted.json.code])
  const GROUP = plus(SAT, 14)
  await q(`UPDATE booking SET on_date = $2, guests = 25, status = 'confirmed' WHERE code = $1`, [quoted.json.code, GROUP])
  await q(`UPDATE booking_line SET on_date = $2, units = 25, start_time = '' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [quoted.json.code, GROUP])
  r = await ama.call('POST', shut, { from: GROUP, to: GROUP })
  check(r.status === 200 && r.json.kept === 1 && r.json.booked.some(b => b.date === GROUP && b.places === 25), `closing a day a group of 25 paid a quote for says so (${r.status} ${r.json?.kept})`)
  await q(`UPDATE booking SET status = 'cancelled' WHERE code = $1`, [quoted.json.code])
  check(!(await ama.call('GET', days)).json.booked.some(b => b.date === GROUP), 'and one since cancelled is no longer listed')
  await ama.call('DELETE', `${shut}/${r.json.closed.find(x => x.date === GROUP).id}`)
  await q(`UPDATE booking SET status = 'cancelled' WHERE code = $1`, [farCode])
  v = (await ama.call('GET', days)).json
  await ama.call('PUT', days, { version: v.version, rules: v.rules.map(x => ({ id: x.id, days: x.days, times: x.times.includes('09:00') ? ['06:30', '07:00'] : x.times })) })

  console.log('== closed dates')
  const second2 = plus(SAT, 7)
  await admin('POST', `${product}/exceptions`, { onDate: second2, closed: true, capacity: null, note: 'Staff only: repairs' })
  await admin('POST', `${product}/exceptions`, { onDate: plus(SAT, 6), closed: false, capacity: 3, note: null })
  const wrong = []
  for (const x of [{ from: inDays(-1), to: inDays(1) }, { from: SAT, to: inDays(1) }, { from: inDays(1), to: inDays(90) }, { from: inDays(700), to: inDays(700) }, { from: '2027-02-30', to: '2027-02-30' }, { from: second2, to: second2 }]) wrong.push((await ama.call('POST', shut, x)).status)
  check(wrong.join() === '422,400,422,422,400,409', `yesterday, backwards, 90 days, too far ahead, no such day, closed already: refused (${wrong})`)
  r = await ama.call('POST', shut, { from: plus(SAT, 6), to: plus(SAT, 8) })
  const list = r.json?.closed ?? []
  check(r.status === 200 && list.length === 3 && list.filter(x => x.byYou).length === 2 && !list.find(x => x.date === second2).byYou && !r.text.includes('repairs'), `three days closed, the host's own still the host's, and its note isn't shown (${r.status} ${JSON.stringify(list)})`)
  check((await quote(plus(SAT, 6)))?.availability === 'closed' && (await slots(plus(SAT, 6))).every(s => s.closed), 'closed to guests at once')
  r = await ama.call('POST', shut, { from: SUN, to: SUN })
  check(r.status === 200 && r.json.kept === 1 && JSON.stringify(await line()) === before, 'closing a day somebody booked keeps the booking and says so')
  const theirsX = list.find(x => x.date === second2).id
  check((await ama.call('DELETE', `${shut}/${theirsX}`)).status === 404 && (await esi.call('DELETE', `${other.base}/products/${productId}/closed/${list[0].id}`)).status === 404 && (await kofi.call('DELETE', `${shut}/${list[0].id}`)).status === 403, 'it can\'t open the date its host closed; nor can another partner or a member open its own')
  r = await ama.call('DELETE', `${shut}/${list.find(x => x.date === plus(SAT, 6)).id}`)
  check(r.status === 200 && (await slots(plus(SAT, 6))).every(s => !s.closed && s.capacity === 3), `opened again with the 3 places the host had given it (${JSON.stringify(await slots(plus(SAT, 6)))})`)
  const hostView = (await admin('GET', product)).json.exceptions.find(x => x.onDate === SUN)
  check(hostView?.closed && hostView.closedByOrganizationId === walks.id, 'the host sees who closed a date')

  console.log('== a host that keeps days to itself')
  const rules = '/api/host/senchi/rules/partner-schedule'
  const now = (await admin('GET', rules)).json
  r = await admin('PUT', rules, { settings: { changedBy: 'host' }, reason: 'Days check', basedOn: now.own ? now.updatedAt : null })
  v = (await ama.call('GET', days)).json
  const saved = (await ama.call('PUT', days, { version: v.version, rules: [{ id: v.rules[0].id, days: [6], times: ['08:00'] }] })).status
  const closing = (await ama.call('POST', shut, { from: inDays(12), to: inDays(12) })).status
  check(r.status === 200 && v.daysAreMine === false && saved === 403 && closing === 200, `its partners can't change days (403) and can still close a date (${r.status} ${saved} ${closing})`)
  await q(`DELETE FROM platform_setting WHERE key = $1`, [`rules.partner-schedule@${hostId}`])
  await q(`DELETE FROM setting_change WHERE key = $1`, [`rules.partner-schedule@${hostId}`])
  await sleep(500)

  console.log('== with the agreement over')
  await q(`UPDATE partnership SET status = 'paused' WHERE id = $1`, [walks.deal])
  check((await ama.call('GET', days)).status === 404 && (await ama.call('POST', shut, { from: inDays(13), to: inDays(13) })).status === 404, 'its days are closed to it (404)')
  await q(`UPDATE partnership SET status = 'active' WHERE id = $1`, [walks.deal])
  const audit = JSON.stringify(await q(`SELECT action, details FROM audit_log WHERE target_id = ANY($1)`, [[productId, id, change]]))
  check(/schedule\.partner_days/.test(audit) && /schedule\.partner_closed/.test(audit) && /schedule\.partner_opened/.test(audit) && /listing\.photo_added/.test(audit) && !audit.includes('@example.com') && !audit.includes('Days check guest'), 'every change is in the audit log, with no contact in it')

  console.log('== the pages, on a phone and a laptop')
  // The setting is kept 15 seconds
  await sleep(15_000)
  const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1280, height: 900 }]]) {
    const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', bypassCSP: true })
    await ctx.addCookies(ama.cookie.split('; ').map(kv => ({ name: kv.slice(0, kv.indexOf('=')), value: kv.slice(kv.indexOf('=') + 1), url: H })))
    const tab = await ctx.newPage()
    const look = async (name) => {
      if (process.env.SHOTS) await tab.screenshot({ path: `${process.env.SHOTS}/${name}-${size}.png`, fullPage: true })
      const wide = await tab.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      await tab.addScriptTag({ path: axe })
      const found = await tab.evaluate(async () => (await window.axe.run(document.querySelector('main') ?? document.body, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })).violations.map(x => `${x.id}: ${x.nodes[0].target}`))
      check(!wide && !found.length, `${size}: ${name} fits, with no axe problems ${found.join('; ')}`)
    }
    const next = (await ama.call('POST', `${walks.base}/listings`, { partnershipId: walks.deal })).json.id
    await tab.goto(`${H}/admin/${walks.slug}/partner/experiences/${next}`, { waitUntil: 'networkidle' })
    for (const [i, words] of ['Guests on the ridge at sunrise', 'Breakfast on the rocks'].entries()) {
      const picker = tab.waitForEvent('filechooser')
      await tab.getByRole('button', { name: 'Add a photo' }).click()
      await (await picker).setFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: i ? await plain(1200, 800, '#ddaa22') : phone })
      const box = tab.getByLabel(i ? 'Photo 2: what does it show?' : 'Cover: what does it show?')
      await box.waitFor({ timeout: 15_000 })
      check(await box.evaluate(e => e === document.activeElement), `${size}: photo ${i + 1} added, and its words asked for`)
      await box.fill(words)
    }
    await tab.getByRole('button', { name: 'Make it the cover: photo 2' }).click()
    check(await tab.getByLabel('Cover: what does it show?').inputValue() === 'Breakfast on the rocks', `${size}: the second is the cover, with its words`)
    check(await tab.locator('section[aria-labelledby="listing-photos"] img').first().evaluate(async (i) => { await i.decode(); return i.naturalWidth }) === 480, `${size}: the picture shows`)
    await look('photos')
    await tab.getByRole('button', { name: 'Save for later' }).click()
    await tab.getByText('Saved', { exact: true }).first().waitFor({ timeout: 10_000 })
    check((await ama.call('GET', `${walks.base}/listings/${next}`)).json.details.photos.map(x => x.alt).join() === 'Breakfast on the rocks,Guests on the ridge at sunrise', `${size}: saved in that order`)

    await tab.goto(`${H}/admin/${walks.slug}/partner/experiences`, { waitUntil: 'networkidle' })
    await tab.getByRole('link', { name: `Days and times: ${listing.name}` }).click()
    await tab.getByRole('heading', { name: 'When you run it' }).waitFor({ timeout: 10_000 })
    const saveDays = tab.getByRole('button', { name: 'Save days and times' })
    check(await saveDays.isDisabled(), `${size}: nothing to save yet`)
    // Tapping the second set's Thursday ticks that one only
    const setTwo = tab.getByRole('group', { name: 'Days, set 2' })
    await setTwo.getByText(size === 'phone' ? 'Thursday' : 'Tuesday', { exact: true }).click()
    const ticks = await tab.getByRole('checkbox', { name: /day$/, checked: true }).count()
    check(ticks === (size === 'phone' ? 4 : 5), `${size}: one more day ticked (${ticks})`)
    await saveDays.click()
    await tab.getByText('Saved. Guests see it now').first().waitFor({ timeout: 10_000 })
    // Counted from the same Saturday as the dates above, so it is never one of them: from today, it was the host's own closed day on some weekdays (#1050)
    const date = plus(SAT, size === 'phone' ? 9 : 10)
    await tab.getByLabel('First day closed').fill(date)
    await tab.locator('form', { hasText: 'First day closed' }).getByRole('button', { name: 'Close', exact: true }).click()
    // Wait for this date's own row: the button we counted could already be there from another date (#864)
    let closed = false
    for (let tries = 0; tries < 40 && !closed; tries++) {
      closed = !!(await one(`SELECT 1 FROM schedule_exception WHERE product_id = $1 AND on_date = $2 AND closed AND closed_by_organization_id IS NOT NULL`, [productId, date])) // by the partner, not its host
      if (!closed) await tab.waitForTimeout(250)
    }
    await tab.getByRole('button', { name: /^Open again: / }).nth(size === 'phone' ? 2 : 3).waitFor({ timeout: 10_000 })
    check(closed, `${size}: days saved and a date closed from the page`)
    await look('days')
    await ctx.close()
  }
  // The guest's page on a phone: the cover first, the rest once the page has loaded, and one file for the cover
  const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true, serviceWorkers: 'block' })
  const guestTab = await phoneCtx.newPage()
  const asked = []
  let loaded = false
  guestTab.on('request', x => { if (x.url().includes('/api/photos/')) asked.push([loaded, x.url().split('/').slice(-2).join('/')]) })
  guestTab.once('load', () => { loaded = true })
  await guestTab.goto(`${H}/experiences/${p.slug}`, { waitUntil: 'networkidle' })
  const early = [...new Set(asked.filter(([late]) => !late).map(([, x]) => x))]
  check(early.length === 1 && early[0] === `${third.split('/')[3]}/750.webp`, `guest's phone: only the cover before the page has loaded, at 750 wide (${early})`)
  check(await guestTab.locator('.strip img').count() === 2, 'guest\'s phone: the other photo is there to swipe to')
  await phoneCtx.close()
  // The host's review shows the pictures
  const sentId = (await ama.call('GET', `${walks.base}/listings`)).json.listings.find(x => x.kind === 'new').id
  const cur = (await ama.call('GET', `${walks.base}/listings/${sentId}`)).json.details
  await ama.call('PUT', `${walks.base}/listings/${sentId}`, { ...listing, name: `Days check rocks ${RUN}`, photos: cur.photos })
  await ama.call('POST', `${walks.base}/listings/${sentId}/submit`, { declare: true })
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await ctx.addCookies(yaw.cookie.split('; ').map(kv => ({ name: kv.slice(0, kv.indexOf('=')), value: kv.slice(kv.indexOf('=') + 1), url: H })))
  const tab = await ctx.newPage()
  await tab.goto(`${H}/admin/senchi/catalogue?tab=listings`, { waitUntil: 'networkidle' })
  const pics = tab.getByRole('link', { name: /^Open the photo/ })
  await pics.first().waitFor({ timeout: 10_000 })
  await pics.first().scrollIntoViewIfNeeded()
  await pics.nth(1).waitFor({ timeout: 10_000 }).catch(() => {})
  check(await pics.count() === 2 && await pics.first().locator('img').evaluate(async (i) => { await i.decode(); return i.naturalWidth }) === 480, 'the host\'s From partners shows the pictures')
  if (process.env.SHOTS) await tab.screenshot({ path: `${process.env.SHOTS}/from-partners-laptop.png`, fullPage: true })
  await ctx.close()
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await browser?.close()
  const clean = (sql, v) => q(sql, v).catch(e => console.error(`clean-up: ${e.message}`))
  if (hostId) await clean(`DELETE FROM platform_setting WHERE key = $1`, [`rules.partner-schedule@${hostId}`])
  if (adminId) await clean(`UPDATE "user" SET two_factor_enabled = $2 WHERE id = $1`, [adminId, was])
  await clean(`DELETE FROM booking WHERE code = ANY($1)`, [codes])
  await clean(`DELETE FROM partner_listing WHERE partner_organization_id = ANY($1)`, [orgs])
  await clean(`DELETE FROM slot WHERE product_id IN (SELECT id FROM product WHERE supplier_organization_id = ANY($1))`, [orgs])
  await clean(`DELETE FROM product WHERE supplier_organization_id = ANY($1)`, [orgs])
  // The job clears the stored copies, now that nothing names them
  await clean(`UPDATE product_photo SET created_at = now() - interval '2 days' WHERE partner_organization_id = ANY($1)`, [orgs])
  await job('catalogue.photo-sweep').catch(() => {})
  check(!(await q(`SELECT 1 FROM product_photo WHERE partner_organization_id = ANY($1)`, [orgs])).length, 'nothing of this check is left in the photo store')
  for (const table of ['member', 'session', 'account']) await clean(`DELETE FROM ${table} WHERE user_id = ANY($1)`, [users])
  await clean(`DELETE FROM organization WHERE id = ANY($1)`, [orgs])
  await clean(`DELETE FROM "user" WHERE id = ANY($1)`, [users])
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} partner photo and day checks failed`)
  process.exit(1)
}
console.log('\nAll partner photo and day checks passed')
