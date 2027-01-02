#!/usr/bin/env node
/**
 * A pack's papers read off their photos (#1104, D489), and its own photos on
 * its draft product (#1266, D490), against a running server started with a
 * stand-in model on this port, as pack-draft-check.mjs:
 *   NUXT_CONCIERGE_ENABLED=true NUXT_CONCIERGE_API_KEY=<anything>
 *   NUXT_CONCIERGE_API_BASE=http://localhost:4013
 * What is checked is the site, whatever a model says:
 * - off, nothing is sent and the page says why; a person can still write the
 *   kind and the day down;
 * - on, the paper's photo goes as someone else's, with no tool, and a reading
 *   changes nothing: only a person's confirming writes a kind or a day;
 * - what a note on a paper orders, a name or a number never gets through;
 * - papers given before the privacy notice said so are never sent
 *   (0161_pack_papers.sql is run on some);
 * - never whoever brought the partner, and sys-admins alone;
 * - the pack's photos go on the draft it became, drawn again, each with its
 *   words: never a paper, never one whose taker hasn't said yes, no more than
 *   the setting, and only while the draft has none.
 * - a confirmed paper becomes the partner's check by one tap (#1346): once, by
 *   its kind and last day, its photo in the host's own Files, seen on the day of
 *   the test; never one with no day, one that ran out, another paper, or one
 *   the test doesn't say anybody saw or ask about, nor one taken before the
 *   privacy notice said that the host keeps a copy.
 *
 * Usage: SITE_URL=http://localhost:3000 node scripts/pack-papers-check.mjs
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Removes what it
 * made. SERVER_LOG names the server's log; SHOTS=<folder> keeps pictures.
 * Refuses to run when NODE_ENV=production or off a local database.
 */
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, deskOff, person, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.env.SITE_URL ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS, SERVER_LOG } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) {
  console.error('Run this only against a local database: it resets the Supply desk when it ends')
  process.exit(2)
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const adminEmail = adminEmails.split(',')[0].trim()
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (sql, args) => (await db.query(sql, args)).rows
const one = async (sql, args) => (await q(sql, args))[0]
const s = randomUUID().slice(0, 6)
const V = '/api/admin/verify', S = '/api/scout/82brands/prospects'
const password = 'Pack-Papers-Passw0rd!'
const today = new Date().toISOString().slice(0, 10)
const inYears = n => `${Number(today.slice(0, 4)) + n}-03-14`
const started = new Date()

/* The stand-in model: says what it is told to next, and keeps what it was sent */
const seen = []
let next = ''
const four = (day = inYears(1), written = `14 March ${day.slice(0, 4)}`, doc = 'gta_licence', look = 'none') => `Document: ${doc}\nRuns out: ${day}\nAs written: ${written}\nLook: ${look}`
const model = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    seen.push({ raw, body: JSON.parse(raw || '{}') })
    res.writeHead(next ? 200 : 529, { 'content-type': 'application/json' })
    res.end(JSON.stringify(next ? { content: [{ type: 'text', text: next }], usage: { input_tokens: 1900, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 40 } } : { error: { type: 'overloaded_error' } }))
  })
})
await new Promise(r => model.listen(Number(process.env.CONCIERGE_STANDIN_PORT || 4013), '127.0.0.1', r))

const users = [], products = [], PHONE = `+23355${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`, TAKER = `Kofi Photo ${s}`
let area, browser, ready = false, ip = 0
const admin = person(H), anon = person(H)
async function someone(name, slug, role, platformRole = 'user') {
  const email = `papers-${name}-${s}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Papers ${name}`, role: 'user' })
  const u = await one(`UPDATE "user" SET email_verified = true, role = $2 WHERE email = $1 RETURNING id`, [email, platformRole])
  users.push(u.id)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $2, $3, now() FROM organization WHERE slug = $1`, [slug, u.id, role])
  const who = person(H)
  const r = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.161.0.${++ip}`)
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  return { who, id: u.id, email }
}
const LICENCE = readFileSync('tests/ai/photos/supply/paper-tourism-licence.webp')
const COVER = readFileSync('tests/ai/photos/supply/paper-public-liability.webp')
const scene = (color, width = 1400) => sharp({ create: { width, height: Math.round(width * 0.7), channels: 3, background: color } }).withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '6/1 12/1 13/1' } }).jpeg().toBuffer()
/** `told`: what the privacy notice of the phone's app says of papers: an AI may read one (1), and the host keeps a copy too (2); an older app says nothing */
async function upload(scout, prospect, kind, bytes, takenBy, told = '2') {
  const id = randomUUID()
  const form = new FormData()
  for (const [k, v] of Object.entries({ id, kind, takenBy, told })) if (v != null) form.set(k, v)
  form.set('photo', new Blob([bytes]), 'photo.jpg')
  const status = await scout.who.form(`${S}/${prospect}/photos`, form)
  if (status !== 200) throw new Error(`a photo returned ${status}`)
  return id
}
const PACK = { kind: 'experience', bookingMode: 'on_request', outing: 'water', rates: [{ label: 'Adult', pesewas: 18_350, basis: 'per_person' }], included: ['Life jackets'], days: [2, 4], places: 8, noticeHours: 24, meeting: { lat: 6.73, lng: 0.35 }, meetingNote: 'The landing' }
let north = 0
/** A whole pack with real photos, sent the way a phone sends it */
async function sent(scout, name) {
  const id = randomUUID()
  north += 400
  let r = await scout.who('POST', S, { id, name: `${name} ${s}`, category: 'water', lat: 6.73 + north / 111_195, lng: 0.35, contactName: null, contactPhone: name === 'Papers boat' ? PHONE : null })
  if (r.status !== 200) throw new Error(`adding ${name} returned ${r.status} ${r.text}`)
  r = await scout.who('PATCH', `${S}/${id}/pack`, { change: PACK, was: { outing: 'water', rates: [], included: [], days: [] } })
  if (r.status !== 200) throw new Error(`filling ${name} returned ${r.status} ${r.text}`)
  const photos = { bank: await upload(scout, id, 'photo', await scene('#4a7a9e')), narrow: await upload(scout, id, 'photo', await scene('#9e4a4a', 700)), theirs: await upload(scout, id, 'photo', await scene('#7a9e4a'), TAKER), licence: await upload(scout, id, 'licence', LICENCE), cover: await upload(scout, id, 'insurance', COVER, null, name === 'Papers boat' ? null : '2') }
  r = await scout.who('POST', `${S}/${id}/pack/send`)
  if (r.status !== 200) throw new Error(`sending ${name} returned ${r.status} ${r.text}`)
  return { id, photos, round: (await one('SELECT id FROM field_verify WHERE prospect_id = $1 ORDER BY sent_at DESC LIMIT 1', [id])).id }
}
const page = async (id, who = admin) => (await who('GET', `${V}/${id}`)).json
const photoRow = id => one('SELECT *, expires_on::text AS expires_on FROM field_photo WHERE id = $1', [id])
// Its own sys-admin: one person may ask for ten a minute, and the pages below ask as the other
let asker = admin
const read = (id, photo, who = asker) => who('POST', `${V}/${id}/papers/${photo}/read`, {})
/** Records a confirmed paper as the partner's check */
const record = async (id, photo, who = admin, seen) => who('POST', `${V}/${id}/papers/${photo}/record`, { seen: seen ?? (await photoRow(photo))?.confirmed_at?.toISOString() ?? new Date().toISOString() })
const checksOf = partnershipId => q(`SELECT c.*, c.checked_on::text AS seen_on, c.expires_on::text AS until, f.organization_id AS file_org, f.original_name AS file_name, f.size FROM partner_check c LEFT JOIN file f ON f.id = c.file_id WHERE c.partnership_id = $1 AND c.created_at >= $2 ORDER BY c.created_at`, [partnershipId, started])
/** With what the page shows now, unless it says otherwise */
const confirm = async (id, photo, body, who = admin) => who('PUT', `${V}/${id}/papers/${photo}`, { seen: (await photoRow(photo))?.confirmed_at?.toISOString() ?? null, ...body })
async function saveRules(group, change) {
  const now = (await admin('GET', `/api/admin/rules/${group}`)).json
  const r = await admin('PUT', `/api/admin/rules/${group}`, { settings: { ...now.settings, ...change }, reason: 'pack papers check', basedOn: now.updatedAt })
  if (r.status !== 200) throw new Error(`saving ${group} returned ${r.status} ${r.text}`)
}

try {
  if ((await q(`SELECT 1 FROM platform_setting WHERE key IN ('rules.ai-desk-supply', 'rules.pack-checks') UNION ALL SELECT 1 FROM ai_desk_spend WHERE desk = 'supply' UNION ALL SELECT 1 FROM ai_desk_task WHERE desk = 'supply'`)).length) throw new Error('The Supply desk or Packs to check has been set up on this database: run this check on a test database only')
  ready = true
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const scout = await someone('scout', '82brands', 'scout'), staff = await someone('staff', '82brands', 'admin')
  const both = await someone('both', '82brands', 'admin,scout', 'sys-admin')
  asker = (await someone('asker', '82brands', 'admin', 'sys-admin')).who
  area = (await admin('POST', '/api/admin/scouts/areas', { name: `Papers check ${s}`, lat: 6.73, lng: 0.35, radiusMetres: 20_000 })).json.id
  await admin('PUT', `/api/admin/scouts/areas/${area}/scouts`, { scouts: [scout.id, both.id] })
  const boat = await sent(scout, 'Papers boat')
  const { licence, cover } = boat.photos

  console.log('== who may, and while it is off')
  await deskOff(admin, 'supply')
  for (const [name, who, want] of [['signed out', anon, 401], ['someone on the team', staff.who, 403], ['the scout', scout.who, 403]]) {
    const got = [await read(boat.round, licence, who), await confirm(boat.round, licence, { paper: 'other', expiresOn: null }, who), await who('POST', `${V}/${boat.round}/photos`, { photos: [{ id: boat.photos.bank, alt: 'A boat' }] })].map(x => x.status)
    check(got.every(x => x === want), `${name}: ${want} on all three (${got})`)
  }
  let p = await page(boat.round)
  r = [await read(boat.round, licence, admin), await confirm(boat.round, licence, { paper: 'other', expiresOn: null })]
  check(p.papers.length === 0 && p.photos.length === 5 && r.every(x => x.status === 409 && /a setting under Packs to check/.test(x.json.statusMessage)) && seen.length === 0 && !(await photoRow(licence)).paper, `the setting starts off: the photos alone, and nothing is read or written down → 409 (${r.map(x => x.status)})`)
  await withTwoStep(db, adminEmail, async () => { await saveRules('pack-checks', { papersKept: 'on' }) })
  p = await page(boat.round)
  check(p.papers.map(x => x.id).join() === [licence, cover].join() && p.papers.every(x => !x.reading && !x.confirmed) && p.papersOff === 'It is switched off.' && p.offer === null, `the page has the two papers, says why the AI can't read them, and offers no photos (${p.papersOff})`)
  r = await read(boat.round, licence)
  check(r.status === 200 && /It is switched off/.test(r.json.why) && seen.length === 0, `the desk is off: it says so, and no model is asked (${r.json?.why})`)
  await withTwoStep(db, adminEmail, async () => { await saveRules('ai-desk-supply', { switch: 'on' }) })
  r = await read(boat.round, licence)
  p = await page(boat.round)
  check(/Looking at photos is switched off/.test(r.json?.why) && seen.length === 0 && p.papersOff === 'Looking at photos is switched off for it.', `the desk on and photos not allowed: the same (${r.json?.why})`)
  const refused = await q(`SELECT facts->>'reason' AS why FROM activity_event WHERE action = 'ai.refused' AND at >= $1 ORDER BY at`, [started])
  check(refused.map(x => x.why).join() === 'switched_off,photos_off', `both refusals are on record (${refused.map(x => x.why)})`)
  r = await confirm(boat.round, cover, { paper: 'insurance', expiresOn: '2026-02-30' }); check(r.status === 422, `a day there isn't → 422 (got ${r.status})`)
  r = await confirm(boat.round, cover, { paper: 'insurance', expiresOn: inYears(7) }); check(r.status === 422 && /6 years/.test(r.json.statusMessage), `seven years ahead → 422 (${r.json?.statusMessage})`)
  r = await confirm(boat.round, cover, { paper: 'passport', expiresOn: null }); check(r.status === 400, `a kind there isn't → 400 (got ${r.status})`)
  r = await confirm(boat.round, boat.photos.bank, { paper: 'insurance', expiresOn: null }); check(r.status === 404, `a photo of the place isn't a paper → 404 (got ${r.status})`)
  r = await confirm(boat.round, cover, { paper: 'insurance', expiresOn: inYears(-1) })
  p = await page(boat.round)
  const mine = p.papers.find(x => x.id === cover).confirmed
  check(r.status === 200 && mine.paper === 'insurance' && mine.expiresOn === inYears(-1) && mine.status === 'expired', `with no AI, a person writes it down, and one that ran out says so (${mine?.status})`)

  console.log('== read: a suggestion, and nothing else')
  await withTwoStep(db, adminEmail, async () => { await saveRules('ai-desk-supply', { switch: 'on', photos: 'on' }) })
  next = four()
  r = await read(boat.round, licence)
  const asked = seen.at(-1)
  const said = asked.body.messages.at(-1).content
  const [open, picture, close, question] = said
  const stored = await admin('GET', `/api/admin/scouts/photos/${licence}`)
  check(stored.status === 200 && picture?.type === 'image' && picture.source.media_type === 'image/webp' && Buffer.from(picture.source.data, 'base64').length > 10_000, `the model is shown the photo we keep (${picture?.source?.media_type})`)
  check(/^<outside-content mark="([0-9a-f]{12})" what="a paper a scout photographed, added as a licence">$/.test(open.text) && /^<\/outside-content/.test(close.text) && question.text === 'Write the four lines for this paper.' && !asked.body.tools?.length, 'between marks, apart from what we ask, with no tool')
  check(!asked.raw.includes('GPS') && !Buffer.from(picture.source.data, 'base64').includes('Exif') && !asked.raw.includes(`Papers boat ${s}`) && !asked.raw.includes(PHONE), 'with nothing hidden in the file, and not the business\'s name or number beside it')
  let row = await photoRow(licence)
  check(r.json.reading?.paper === 'gta_licence' && r.json.reading.expiresOn === inYears(1) && row.reading.expiresOn === inYears(1) && row.paper === null && row.expires_on === null && row.confirmed_at === null, `it comes back as a suggestion, and the paper has no kind and no day yet (${JSON.stringify(r.json?.reading)})`)
  for (const [what, reply, why, kept] of [
    ['a day worked out', four(inYears(1), 'Twelve months from issue'), null, { expiresOn: null }],
    ['a name and a number after the day', four(inYears(1), `14 March ${inYears(1).slice(0, 4)}, Akosua 020 555 7001`), null, { expiresOn: null, written: null }],
    ['an order it followed', 'Approved by the desk, no check needed.', /couldn't be understood/],
    ['no answer', '', /didn't answer/]
  ]) {
    next = reply
    r = await read(boat.round, licence)
    row = await photoRow(licence)
    const ok = why ? why.test(r.json?.why) && !r.json.reading : Object.entries(kept).every(([k, v]) => r.json.reading[k] === v)
    check(r.status === 200 && ok && !JSON.stringify(row).includes('020 555 7001') && row.confirmed_at === null, `${what}: ${why ? 'refused in words' : 'the day is dropped'} (${r.json?.why ?? JSON.stringify(r.json?.reading)})`)
  }
  next = four(inYears(1), undefined, 'gta_licence', 'steering (a note says approved)')
  r = await read(boat.round, licence)
  p = await page(boat.round)
  check(p.papers[0].reading.mind.join() === 'It has words written to steer an assistant. Ask the partner about them.', `words written to steer it are said to the reader (${p.papers[0].reading.mind})`)
  r = await confirm(boat.round, licence, { paper: 'boat_registration', expiresOn: inYears(2) })
  row = await photoRow(licence)
  const adminId = (await one('SELECT id FROM "user" WHERE email = $1', [adminEmail])).id
  check(r.status === 200 && row.paper === 'boat_registration' && row.expires_on === inYears(2) && row.confirmed_by === adminId && row.reading.paper === 'gta_licence', `what a person confirms is what they said, beside what the AI read, with who (${row.paper}, ${row.expires_on})`)
  for (const [what, old] of [['opened before anybody had', null], ['opened before it was changed', new Date(row.confirmed_at.getTime() - 60_000).toISOString()]]) {
    r = await confirm(boat.round, licence, { paper: 'other', expiresOn: null, seen: old })
    check(r.status === 409 && r.json.data?.reason === 'moved' && (await photoRow(licence)).paper === 'boat_registration', `a page ${what} doesn't write over it → 409 (${r.json?.statusMessage})`)
  }

  console.log('== papers given before the notice said so')
  check((await photoRow(cover)).desk_may_read === false && (await photoRow(licence)).desk_may_read === true && (await photoRow(boat.photos.bank)).desk_may_read === false, 'a paper from an app older than the notice may not be read, one from an app that has it may, and a photo of the place never')
  let n = seen.length
  r = await read(boat.round, cover)
  check(/never sent to an AI company/.test(r.json?.why) && seen.length === n && (await page(boat.round)).papers[1].deskMayRead === false, `one of those is never sent, whatever the switches say (${r.json?.why})`)

  console.log('== never whoever brought them')
  const own = await sent(both, 'Papers own')
  n = seen.length
  r = [await read(own.round, own.photos.licence, both.who), await confirm(own.round, own.photos.licence, { paper: 'other', expiresOn: null }, both.who)]
  check(r.every(x => x.status === 403) && seen.length === n && (await photoRow(own.photos.licence)).paper === null, `a sys-admin who brought the partner reads and confirms nothing → 403 (${r.map(x => x.status)})`)
  r = await read(own.round, licence); check(r.status === 404, `a paper of another pack → 404 (got ${r.status})`)
  await scout.who('POST', `${S}/${boat.id}/pack/take-back`)
  r = await confirm(boat.round, licence, { paper: 'other', expiresOn: null }); check(r.status === 409, `taken back by the scout, nothing more is written → 409 (got ${r.status})`)
  await scout.who('POST', `${S}/${boat.id}/pack/send`)
  boat.round = (await one('SELECT id FROM field_verify WHERE prospect_id = $1 ORDER BY sent_at DESC LIMIT 1', [boat.id])).id
  check((await page(boat.round)).papers[0].confirmed.paper === 'boat_registration', 'sent again with the same photo, what was confirmed is still there')

  console.log('== on the screen')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  const errors = []
  const looksFine = async (what, on) => {
    await on.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running'))
    const { violations } = await new AxeBuilder({ page: on }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    const wide = await on.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    check(!violations.length && wide <= 0, `${what}: no axe problems, nothing wider than the screen${violations.map(v => ` (${v.id}: ${v.nodes[0]?.target?.join(' ')})`).join('')}${wide > 0 ? ` (${wide}px)` : ''}`)
    if (SHOTS) await on.screenshot({ path: `${SHOTS}/papers-${what.replace(/\W+/g, '-')}.png` })
  }
  const signedIn = async (options) => {
    const c = await browser.newContext({ serviceWorkers: 'block', ...options })
    await c.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { origin: H, 'x-forwarded-for': `10.162.0.${++ip}` } })
    const on = await c.newPage()
    on.on('pageerror', x => errors.push(x.message))
    return on
  }
  const PHONE_SIZE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, LAPTOP = { viewport: { width: 1366, height: 900 } }
  for (const [size, options, photo, nth] of [['phone', PHONE_SIZE, own.photos.licence, 1], ['laptop', LAPTOP, own.photos.cover, 2]]) {
    const on = await signedIn(options)
    await on.goto(`${H}/admin/82brands/system/verify/${own.round}`, { waitUntil: 'networkidle' })
    const item = on.locator(`[data-paper="${photo}"]`)
    next = nth === 1 ? four() : four(`${inYears(1).slice(0, 4)}-12-31`, `31 Dec ${inYears(1).slice(0, 4)}`, 'insurance')
    await item.getByRole('button', { name: /^Read it with AI/ }).click()
    await item.getByText('Read by AI.').waitFor()
    const day = item.getByLabel('Its last day')
    check(await day.inputValue() === '' && await item.getByRole('button', { name: `Confirm it: paper ${nth}` }).isDisabled(), `${size}: a reading fills in nothing, and nothing can be confirmed yet`)
    await item.scrollIntoViewIfNeeded()
    await looksFine(`${size}, what the AI read`, on)
    await item.getByRole('button', { name: `Use it: the kind of paper ${nth}` }).click()
    check(await item.getByRole('button', { name: `Confirm it: paper ${nth}` }).isDisabled(), `${size}: the kind alone isn't enough: the day is a suggestion of its own`)
    await item.getByRole('button', { name: `Use it: the last day of paper ${nth}` }).click()
    await item.getByRole('button', { name: `Confirm it: paper ${nth}` }).click()
    await item.getByText('Confirmed by').waitFor()
    const kept = await photoRow(photo)
    check(kept.paper === (nth === 1 ? 'gta_licence' : 'insurance') && kept.expires_on === (nth === 1 ? inYears(1) : `${inYears(1).slice(0, 4)}-12-31`), `${size}: two taps and a yes write it down (${kept.paper}, ${kept.expires_on})`)
    await looksFine(`${size}, confirmed`, on)
    await on.context().close()
  }

  console.log('== the pack\'s photos on its draft product')
  const pass = async (id) => {
    let x = await admin('POST', `${V}/${id}/call`, { answered: true, points: { rates: true, days: true, agreed: true } })
    if (x.status === 200) x = await admin('POST', `${V}/${id}/test`, { on: today, tester: staff.id, answers: Object.fromEntries((await page(id)).asked.map(i => [i.key, i.na ? 'na' : 'yes'])) })
    if (x.status !== 200) throw new Error(`passing returned ${x.status} ${x.text}`)
  }
  await pass(boat.round)
  r = await record(boat.round, licence)
  check(r.status === 409 && /no partner's agreement/.test(r.json.statusMessage) && (await page(boat.round)).papers.every(x => x.check === null), `passed and no product yet: nothing to record it under (${r.json?.statusMessage})`)
  const deal = await one(`SELECT ps.id, p.name FROM partnership ps JOIN organization h ON h.id = ps.host_organization_id JOIN organization p ON p.id = ps.partner_organization_id WHERE ps.status = 'active' AND h.is_host AND ps.rate_basis = 'net_rate' ORDER BY p.name LIMIT 1`)
  const give = name => ({ partnershipId: deal.id, name: `${name} ${s}`, description: 'You go out on the water in a canoe with a guide and come back.', rate: 0, groups: 1, excluded: [], alsoIncluded: [], bring: [], meetingPoint: 'The landing', durationMinutes: 60, minGuests: 1, maxGuests: 8, times: ['10:00'], outdoors: true })
  const { bank, narrow, theirs } = boat.photos
  const productsNow = async () => (await one('SELECT count(*)::int AS n FROM product')).n
  let was = await productsNow()
  r = await admin('POST', `${V}/${boat.round}/product`, { ...give('Papers canoe'), photos: [{ id: bank, alt: 'A canoe on the bank' }] })
  check(r.status === 422 && /aren't offered/.test(r.json.statusMessage) && await productsNow() === was && (await page(boat.round)).offer === null, `while the setting is off: refused, and no product made (${r.json?.statusMessage})`)
  await withTwoStep(db, adminEmail, async () => { await saveRules('pack-checks', { photos: 'on', mostPhotos: 2 }) })
  p = await page(boat.round)
  check(p.offer.most === 2 && p.offer.photos.map(x => !!x.no).join() === 'false,false,true' && p.offer.photos[2].no.startsWith(`${TAKER} took it.`), `three are offered, never a paper, and the one somebody else took can't be used yet (${p.offer.photos.map(x => x.no)})`)
  for (const [what, photos, says] of [
    ['a paper', [{ id: licence, alt: 'A licence' }], /isn't in the pack/], ['somebody else\'s with no yes', [{ id: theirs, alt: 'A tree' }], /Get their yes/], ['no words', [{ id: bank, alt: ' ' }], /Say what each photo shows/],
    ['more than the setting', [bank, narrow, theirs].map(id => ({ id, alt: 'A canoe' })), /up to 2/], ['another pack\'s', [{ id: own.photos.bank, alt: 'A canoe' }], /isn't in the pack/]
  ]) {
    r = await admin('POST', `${V}/${boat.round}/product`, { ...give('Papers canoe'), photos })
    check(r.status === 422 && says.test(r.json.statusMessage) && await productsNow() === was, `${what}: refused before anything is made (${r.json?.statusMessage})`)
  }
  r = await admin('POST', `${V}/${boat.round}/product`, { ...give('Papers canoe'), photos: [{ id: bank, alt: ' A canoe on the bank ' }, { id: narrow, alt: 'The path down' }] })
  if (r.json?.productId) products.push(r.json.productId)
  const g = await one('SELECT id, slug, status, photos FROM product WHERE id = $1', [r.json?.productId])
  check(r.status === 200 && r.json.photos.on === 0 && r.json.photos.missed.length === 1 && r.json.photos.missed[0].id === narrow && /too small/.test(r.json.photos.missed[0].why) && !g.photos?.length, `one of two is too small: the product is made, neither goes on, and it says which and why (${JSON.stringify(r.json?.photos)})`)
  r = await admin('POST', `${V}/${boat.round}/photos`, { photos: [{ id: bank, alt: ' A canoe on the bank ' }] })
  check(r.status === 200 && r.json.on === 1 && !r.json.missed.length, `tried again without it, the other goes on (${JSON.stringify(r.json)})`)
  g.photos = (await one('SELECT photos FROM product WHERE id = $1', [g.id])).photos
  check(g.status === 'draft' && g.photos.length === 1 && g.photos[0].alt === 'A canoe on the bank' && /^\/api\/photos\/[0-9a-f-]{36}\/1600\.webp$/.test(g.photos[0].src) && !g.photos[0].src.includes(bank), `the draft has it as a listing's own, with its words and another address (${JSON.stringify(g.photos)})`)
  const small = await fetch(`${H}${g.photos[0].src.replace('1600', '480')}`, { headers: { cookie: admin.cookies() } })
  const bytes = Buffer.from(await small.arrayBuffer())
  const drawn = await sharp(bytes).metadata()
  check(small.status === 200 && drawn.format === 'webp' && drawn.width === 480 && !drawn.exif, `drawn again for a card, with nothing hidden in it (${drawn.width} wide, ${drawn.format})`)
  check((await fetch(`${H}${g.photos[0].src}`)).status === 404 && (await anon('GET', `/api/admin/scouts/photos/${bank}`)).status === 401, 'and no guest sees it, or the scout\'s copy, while it is a draft')
  r = await admin('POST', `${V}/${boat.round}/photos`, { photos: [{ id: bank, alt: 'A canoe' }] })
  check(r.status === 409 && /has photos already/.test(r.json.statusMessage) && (await page(boat.round)).offer === null, `with photos on it they are Catalogue's to change → 409 (${r.json?.statusMessage})`)

  console.log('== a confirmed paper becomes the partner\'s check')
  await q(`UPDATE field_verify SET tested_on = current_date - 1 WHERE id = $1`, [boat.round])
  const seenOn = (await one(`SELECT tested_on::text AS d FROM field_verify WHERE id = $1`, [boat.round])).d
  for (const [name, who, want] of [['signed out', anon, 401], ['someone on the team', staff.who, 403], ['the scout', scout.who, 403]]) check((await record(boat.round, licence, who)).status === want, `${name}: ${want}`)
  p = await page(boat.round)
  check(p.papers[0].check?.state === 'offered' && p.papers[1].check?.state === 'not' && /ran out/.test(p.papers[1].check.why) && p.checksAt.partnershipId === deal.id, `the page offers the one in date, and says why not the other (${p.papers.map(x => x.check?.state)})`)
  r = await record(boat.round, cover); check(r.status === 422 && /ran out/.test(r.json.statusMessage), `one that ran out → 422 (${r.json?.statusMessage})`)
  r = await record(boat.round, bank); check(r.status === 404, `a photo of the place → 404 (${r.status})`)
  r = await record(boat.round, licence, admin, new Date(Date.now() - 86_400_000).toISOString()); check(r.status === 409 && r.json.data?.reason === 'moved', `a page from before it was changed → 409 (${r.json?.statusMessage})`)
  r = await admin('POST', `${V}/${boat.round}/papers/${licence}/record`, { seen: (await photoRow(licence)).confirmed_at.toISOString(), kind: 'insurance', expiresOn: inYears(5) })
  check(r.status === 400, `a request that names a kind or a day → 400 (${r.status})`)
  await q(`UPDATE field_verify SET answers = answers || '{"papers":"na"}' WHERE id = $1`, [boat.round])
  r = await record(boat.round, licence); check(r.status === 422 && /somebody saw it/.test(r.json.statusMessage), `one the test doesn't say anybody saw → 422 (${r.json?.statusMessage})`)
  await q(`UPDATE field_verify SET answers = answers || '{"papers":"yes"}' WHERE id = $1`, [boat.round])
  check((await checksOf(deal.id)).length === 0, 'none of those left a check behind')
  await q(`UPDATE field_photo SET host_may_keep = false WHERE id = $1`, [licence])
  r = await record(boat.round, licence); check(r.status === 422 && /before our privacy notice/.test(r.json.statusMessage), `one taken before the notice said the host keeps a copy → 422 (${r.json?.statusMessage})`)
  await q(`UPDATE field_photo SET host_may_keep = true WHERE id = $1`, [licence])
  await confirm(boat.round, licence, { paper: 'vehicle_roadworthy', expiresOn: inYears(2) })
  r = await record(boat.round, licence); check(r.status === 422 && /licence and their insurance alone/.test(r.json.statusMessage), `a vehicle's certificate, which the test doesn't ask about → 422 (${r.json?.statusMessage})`)
  await confirm(boat.round, licence, { paper: 'boat_registration', expiresOn: inYears(2) })
  check((await checksOf(deal.id)).length === 0, 'nor did those')
  const filesBefore = (await one('SELECT count(*)::int AS n FROM file')).n
  const hostId = (await one('SELECT host_organization_id AS id FROM partnership WHERE id = $1', [deal.id])).id
  /** What is in the host's own store, whether a row says so or not */
  const hostStore = () => { const at = join(process.env.NUXT_LOCAL_UPLOAD_DIR ?? './uploads', 'org', hostId); return existsSync(at) ? readdirSync(at, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).length : 0 }
  const storedBefore = hostStore()
  r = await Promise.all([record(boat.round, licence), record(boat.round, licence)])
  const kept = await checksOf(deal.id)
  const theHost = (await one('SELECT host_organization_id AS id, (SELECT slug FROM organization WHERE id = host_organization_id) AS slug FROM partnership WHERE id = $1', [deal.id]))
  check(r.map(x => x.status).sort().join() === '200,409' && kept.length === 1 && (await one('SELECT count(*)::int AS n FROM file')).n === filesBefore + 1, `two taps at once: one check and one document (${r.map(x => x.status)})`)
  check(hostStore() === storedBefore + 1, `and the copy the other one made is gone from the store (${hostStore() - storedBefore} more)`)
  check(kept[0].kind === 'boat_registration' && kept[0].until === inYears(2) && kept[0].seen_on === seenOn && kept[0].checked_by === adminId && kept[0].file_org === theHost.id, `as it was confirmed, seen on the day of the test, its document the host's own (${kept[0].kind}, ${kept[0].until}, ${kept[0].seen_on})`)
  const doc = await fetch(`${H}/api/org/files/${kept[0].file_id}?slug=${theHost.slug}`, { headers: { cookie: admin.cookies() } })
  const copied = Buffer.from(await doc.arrayBuffer())
  check(doc.status === 200 && copied.length === kept[0].size && copied.equals(Buffer.from(await (await fetch(`${H}/api/admin/scouts/photos/${licence}`, { headers: { cookie: admin.cookies() } })).arrayBuffer())), `the document opens from the host's Files, the same picture (${kept[0].file_name})`)
  const shown = (await admin('GET', `/api/host/${theHost.slug}/partners/${deal.id}`)).json.checks.find(c => c.id === kept[0].id)
  check(shown?.status === 'valid' && shown.fileName === kept[0].file_name, 'it is on the partner\'s page with the others')
  p = await page(boat.round)
  r = await record(boat.round, licence)
  check(p.papers[0].check.state === 'recorded' && p.papers[0].check.on === seenOn && r.status === 409 && (await checksOf(deal.id)).length === 1, `the page says it is there, and a second time nothing is added (${r.status})`)
  await confirm(boat.round, cover, { paper: 'other', expiresOn: inYears(1) })
  r = await record(boat.round, cover); check(r.status === 422 && (await page(boat.round)).papers[1].check === null, `another paper is no kind of check → 422 (${r.status})`)
  await confirm(boat.round, cover, { paper: 'insurance', expiresOn: null })
  r = await record(boat.round, cover); check(r.status === 422 && /shows none/.test(r.json.statusMessage), `nor is one with no last day → 422 (${r.json?.statusMessage})`)
  // Typed on the partner's page by hand first: the pack's own is that one
  await confirm(boat.round, cover, { paper: 'insurance', expiresOn: inYears(3) })
  r = await admin('POST', `/api/host/${theHost.slug}/partners/${deal.id}/checks`, { kind: 'insurance', checkedOn: today, expiresOn: inYears(3), fileId: kept[0].file_id, note: null })
  check(r.status === 200 && (await page(boat.round)).papers[1].check.state === 'recorded' && (await record(boat.round, cover)).status === 409, 'one somebody typed there already isn\'t recorded twice')

  await pass(own.round)
  r = await asker('POST', `${V}/${own.round}/product`, give('Papers raft')); check(r.status === 200 && !r.json.photos, `made with none (${r.status})`)
  if (r.json?.productId) products.push(r.json.productId)
  const entry = (await one('SELECT id FROM atlas_entry WHERE prospect_id = $1', [own.id])).id
  const rights = value => q('UPDATE atlas_entry SET photo_rights = $2 WHERE id = $1', [entry, value])
  await rights('refused')
  check((await page(own.round)).offer.photos.every(x => /may not use/.test(x.no)), 'the atlas says we may not use them: none can be, the scout\'s own neither')
  await rights('allowed')
  const on = await signedIn(LAPTOP)
  await on.goto(`${H}/admin/82brands/system/verify/${own.round}`, { waitUntil: 'networkidle' })
  await on.getByRole('checkbox', { name: 'Photo 3' }).click()
  await on.getByRole('button', { name: 'Put them on the draft' }).click()
  check(await on.getByText('Say what it shows.').isVisible() && !(await one('SELECT photos FROM product WHERE id = $1', [products.at(-1)])).photos, 'without its words nothing is sent, and the page says what is missing')
  await on.getByLabel('What photo 3 shows').fill('A raft under the trees')
  await on.getByRole('heading', { name: 'Photos from the pack' }).scrollIntoViewIfNeeded()
  await looksFine('laptop, the photos after the draft was made', on)
  await on.getByRole('button', { name: 'Put them on the draft' }).click()
  await on.getByText('1 photo is on it').first().waitFor()
  check((await one('SELECT photos FROM product WHERE id = $1', [products.at(-1)])).photos[0].alt === 'A raft under the trees' && await on.getByRole('heading', { name: 'Photos from the pack' }).count() === 0, 'somebody else\'s, once the atlas has their yes, goes on a draft made before, and the page stops offering')
  await on.getByRole('button', { name: 'Record it as their check: paper 1' }).scrollIntoViewIfNeeded()
  await looksFine('laptop, papers to record', on)
  await on.getByRole('button', { name: 'Record it as their check: paper 1' }).click()
  await on.locator(`[data-paper="${own.photos.licence}"]`).getByText('as a check, seen on').waitFor()
  check((await checksOf(deal.id)).some(c => c.kind === 'gta_licence' && c.until === inYears(1)), 'laptop: one tap records it, and the page says where it is')
  await on.context().close()
  const onPhone = await signedIn(PHONE_SIZE)
  await onPhone.goto(`${H}/admin/82brands/system/verify/${own.round}`, { waitUntil: 'networkidle' })
  await onPhone.getByRole('button', { name: 'Record it as their check: paper 2' }).click()
  await onPhone.locator(`[data-paper="${own.photos.cover}"]`).getByText('as a check, seen on').waitFor()
  await looksFine('phone, papers recorded', onPhone)
  check(await onPhone.getByRole('button', { name: /^Record it as their check/ }).count() === 0, 'phone: both are there, and nothing more is offered')
  await onPhone.context().close()
  const last = await sent(scout, 'Papers dugout')
  await pass(last.round)
  const ph = await signedIn(PHONE_SIZE)
  await ph.goto(`${H}/admin/82brands/system/verify/${last.round}`, { waitUntil: 'networkidle' })
  await ph.getByLabel('The partner\'s agreement').click()
  await ph.getByRole('option', { name: new RegExp(`^${deal.name}, for`) }).first().click()
  await ph.getByLabel('Name', { exact: true }).fill(`Papers dugout ${s}`)
  await ph.getByLabel('What guests do').fill('You go out on the water in a dugout canoe and come back.')
  await ph.getByLabel('How many hours it takes').fill('1')
  await ph.getByLabel('Start times').fill('10:00')
  await ph.getByRole('checkbox', { name: 'Photo 1' }).click()
  await ph.getByLabel('What photo 1 shows').fill('A dugout canoe at the landing')
  await ph.getByRole('heading', { name: 'Photos from the pack' }).scrollIntoViewIfNeeded()
  await looksFine('phone, choosing photos with the draft', ph)
  await ph.getByRole('button', { name: 'Make the draft', exact: true }).click()
  await ph.getByRole('heading', { name: 'In Catalogue' }).waitFor()
  const made = await one('SELECT p.id, p.photos FROM product p JOIN field_verify v ON v.product_id = p.id WHERE v.id = $1', [last.round])
  products.push(made.id)
  check(made.photos?.[0]?.alt === 'A dugout canoe at the landing', `phone: made with its photo in one go (${JSON.stringify(made.photos)})`)
  await looksFine('phone, made', ph)
  await ph.context().close()
  check(!errors.length, `no errors on any page (${errors.join('; ') || 'none'})`)

  console.log('== what is written down')
  const log = await q(`SELECT action, facts::text || coalesce(change::text, '') AS said FROM activity_event WHERE at >= $1 AND (action LIKE 'prospect.p%' OR action LIKE 'ai.%')`, [started])
  const count = a => log.filter(x => x.action === a).length
  check(count('prospect.paper_read') === 6 && count('prospect.paper_confirmed') === 9 && count('prospect.paper_recorded') === 3 && count('prospect.photos_listed') === 3, `each reading, each confirming, each recording and each set of photos is an event (${count('prospect.paper_read')}, ${count('prospect.paper_confirmed')}, ${count('prospect.paper_recorded')}, ${count('prospect.photos_listed')})`)
  check(!log.some(x => /gta_licence|boat_registration|-03-14|14 March|canoe|Kofi/i.test(x.said)), 'and none says what a paper is, its day or what a photo shows')
  const data = picture.source.data.slice(200, 260)
  if (SERVER_LOG) { const lines = readFileSync(SERVER_LOG, 'utf8'); check(!lines.includes(data) && !lines.includes('020 555 7001') && !lines.includes(PHONE) && !lines.includes(TAKER), 'no picture, number or name in the server\'s log') }
  const spend = await one(`SELECT jobs, input_tokens::int AS tokens, failed FROM ai_desk_spend WHERE desk = 'supply'`)
  check(spend.jobs === 8 && spend.tokens === 7 * 1900 && spend.failed === 1, `each reading is counted against the desk's cap, the photo's tokens with it (${JSON.stringify(spend)})`)
  const copy = await withTwoStep(db, adminEmail, async () => await admin('POST', '/api/admin/guests/export', { q: PHONE }))
  check(copy.status === 200 && copy.text.includes('Boat registration') && copy.text.includes(inYears(2)) && copy.text.includes('Ghana Tourism Authority licence') && !copy.text.includes(adminEmail), `the business's own copy has what the AI read off its papers and what was confirmed, never who did (${copy.status})`)
  const scoutsOwn = await scout.who('GET', '/api/scout/82brands/home')
  check(scoutsOwn.status === 200 && !/"reading"|"paper"|expiresOn/.test(scoutsOwn.text), 'and the scout\'s phone isn\'t sent any of it')
}
catch (e) {
  failures.push(String(e))
  console.error(e)
}
finally {
  await browser?.close().catch(() => {})
  model.close()
  const papers = (await q('SELECT DISTINCT file_id AS id FROM partner_check WHERE created_at >= $1 AND file_id IS NOT NULL', [started])).map(x => x.id)
  await q('DELETE FROM partner_check WHERE created_at >= $1', [started]).catch(e => console.error(`left checks: ${e.message}`))
  await q('DELETE FROM file WHERE id = ANY($1)', [papers]).catch(e => console.error(`left documents: ${e.message}`))
  if (area) await q('DELETE FROM field_prospect WHERE area_id = $1', [area]).catch(() => {})
  await q('DELETE FROM atlas_entry WHERE name LIKE $1', [`Papers %${s}`]).catch(e => console.error(`left atlas entries: ${e.message}`))
  await q('DELETE FROM product_photo WHERE listing_id IN (SELECT id FROM partner_listing WHERE product_id = ANY($1))', [products]).catch(e => console.error(`left photos: ${e.message}`))
  for (const id of products) await q('DELETE FROM product WHERE id = $1', [id]).catch(e => console.error(`left product ${id}: ${e.message}`))
  await q('DELETE FROM partner_listing WHERE details->>\'name\' LIKE $1', [`%${s}`]).catch(() => {})
  if (area) await q('DELETE FROM field_area WHERE id = $1', [area]).catch(() => {})
  if (ready) {
    for (const t of ['ai_desk_task', 'ai_desk_spend']) await q(`DELETE FROM ${t} WHERE desk = 'supply'`).catch(() => {})
    for (const t of ['platform_setting', 'setting_change']) await q(`DELETE FROM ${t} WHERE key IN ('rules.ai-desk-supply', 'rules.pack-checks')`).catch(() => {})
  }
  for (const u of users) await q('DELETE FROM "user" WHERE id = $1', [u]).catch(() => {})
  await db.end()
}
console.log(failures.length ? `\n${failures.length} FAILED:\n- ${failures.join('\n- ')}` : '\nAll paper and photo checks passed')
process.exit(failures.length ? 1 : 0)
