#!/usr/bin/env node
/**
 * Spotters' tips by WhatsApp (#1110, D507 to D509), end to end, with stand-ins
 * for Meta (and the photos it keeps) and Arkesel. Starts its own copy of the
 * production build with WhatsApp on, as whatsapp-check.mjs does: no other
 * server may run on this database.
 *
 * - off, as it ships: a message that says TIP is an ordinary chat, no tip is
 *   written, and nothing is given;
 * - a name, what it is, a pin, a photo, a phone: each asked once, a notice that
 *   comes twice is one tip, and nothing else anybody wrote about the business
 *   is kept anywhere;
 * - "heard of" in the atlas until a sys-admin answers, whatever came with it;
 * - only sys-admins, an answer only with two-step sign-in; the phone on no
 *   list, shown by a tap that is written down, with what to say first;
 * - the rewards: new, on sale, its first trip done, once each, at the settings
 *   of the day; never for a product older than the tip, one we knew, one that
 *   isn't there or their own; held over R25's share; waiting past the month's
 *   most and past one person's; an answer stands once something was given;
 * - a partner earns the scout's fee instead, from scouts' pay's own setting, when
 *   the other one passes our call;
 * - cash refused while it is off; on, on 82Brands' payout list, with tax, paid
 *   by a sys-admin at the amount shown, and refused again once it is off; on the
 *   payee's statement for the month (#1374);
 * - the news, once each, and none after a STOP; MY TIPS and FOUND BY;
 * - that our answer is late: nothing while it is off; on, once for the tips of
 *   one day, never of an old one, one answered or after a STOP, and no text in
 *   its place once they are answered (#1375);
 * - R24 and R25's measures; forgetting a number; the night's clear-out;
 * - both pages with axe at two sizes; no number, name or word in the log.
 *
 * Usage: SERVER_LOG=server.log NODE_ENV=test node scripts/tips-check.mjs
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
import sharp from 'sharp'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, inDays, person, runJob, waitFor, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') { console.error('Refusing to run with NODE_ENV=production'); process.exit(2) }
const H = 'http://localhost:3000'
if (!process.env.BUILD_OUTPUT) requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS } = process.env
if (!url || !adminEmails || !adminPassword) { console.error('Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD'); process.exit(2) }
if (await fetch(`${H}/api/health`).catch(() => null)) { console.error('Stop the server on port 3000 first: its jobs would take these messages'); process.exit(2) }
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

const { check, failures } = checker()
const LOG = process.env.SERVER_LOG ?? '/tmp/tips-check.log'
const logFrom = (() => { try { return readFileSync(LOG, 'utf8').length } catch { return 0 } })()
const s = randomUUID().slice(0, 6).replace(/\d/g, d => 'ghjkmnpqrs'[d])
const started = new Date().toISOString()
const adminEmail = adminEmails.split(',')[0].trim()
const [TOKEN, SECRET, PHONE_ID] = ['ci-tips-token', 'ci-tips-secret', '100200300400502']
const n = i => `+2332400006${String(i).padStart(2, '0')}`
const [AMA, KOFI, ESI, STOPPER, PARTNER, CASHER, BUSINESS, OTHER] = [10, 11, 12, 13, 14, 15, 16, 17].map(n)
const PEOPLE = [AMA, KOFI, ESI, STOPPER, PARTNER, CASHER]
/** Words about somebody that must be kept nowhere */
const PRIVATE = `widow${s}`

/* Meta: what was sent, and two photos, one of which isn't one (https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media: an address by id, then the bytes, both with the token) */
const wa = []
/** What Meta says of our templates */
let templates = { tip_news: 'APPROVED', tip_late: 'PENDING' }
const jpeg = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#4a7' } }).jpeg().toBuffer()
const meta = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(401, { error: { code: 190, message: 'Bad token' } })
    if (req.method === 'GET') {
      if (req.url.includes('/message_templates')) return templates ? json(200, { data: Object.entries(templates).map(([name, status]) => ({ name, status })) }) : json(500, { error: { message: 'Not now' } })
      if (req.url.startsWith('/bytes/')) { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(req.url.endsWith('good') ? jpeg : Buffer.from('not a picture')) }
      const id = req.url.split('/').at(-1)
      return json(200, { messaging_product: 'whatsapp', id, url: `http://localhost:4014/bytes/${id}`, mime_type: 'image/jpeg', file_size: jpeg.length })
    }
    const body = JSON.parse(raw)
    wa.push({ to: `+${body.to}`, body, text: body.text?.body ?? body.interactive?.body?.text ?? JSON.stringify(body.template ?? '') })
    json(200, { messages: [{ id: `wamid.${s}${wa.length}` }] })
  })
})
await new Promise(ok => meta.listen(4014, '127.0.0.1', ok))
const texts = []
const arkesel = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => { const b = JSON.parse(raw); texts.push({ to: `+${b.recipients[0].replace('+', '')}`, words: b.message }); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ status: 'success', data: [{ id: `ark-${texts.length}` }] })) })
})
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
    ...process.env, NODE_ENV: 'production', PORT: '3000', NUXT_APP_URL: H, NUXT_MESSAGES_LIVE: 'false', NUXT_MESSAGES_ALLOWLIST: PEOPLE.join(','), NUXT_CONCIERGE_WHATSAPP_ENABLED: 'false', NUXT_PAYOUTS_ENABLED: 'true',
    NUXT_SMS_PROVIDER: 'arkesel', NUXT_SMS_API_KEY: 'ci-sms-dummy', NUXT_SMS_SENDER_ID: 'SenchiCI', NUXT_SMS_API_BASE: 'http://localhost:4011',
    NUXT_WHATSAPP_ENABLED: 'true', NUXT_WHATSAPP_ACCESS_TOKEN: TOKEN, NUXT_WHATSAPP_PHONE_NUMBER_ID: PHONE_ID, NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID: '900800700601', NUXT_WHATSAPP_APP_SECRET: SECRET, NUXT_WHATSAPP_VERIFY_TOKEN: 'ci-tips-verify-token-0123', NUXT_WHATSAPP_API_BASE: 'http://localhost:4014'
  },
  stdio: ['ignore', log, log]
})
const exited = new Promise(resolve => server.once('exit', resolve))

const admin = person(H), anon = person(H)
const made = { products: [], bookings: [], users: [], affiliates: [], orgs: [], prospects: [], areas: [] }
const T = '/api/admin/tips'
let ip = 0
let msg = 0
/** One message from somebody, as Meta sends it; `again` sends the same one twice */
async function write(from, m, { again = false, key = `wamid.in-${s}-${++msg}` } = {}) {
  const value = { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, messages: [{ from: from.slice(1), id: key, timestamp: String(Math.floor(Date.now() / 1000)), ...m }] }
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value }] }] })
  const send = () => fetch(`${H}/api/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}` }, body: raw })
  const r = await send()
  if (again) await send()
  if (r.status !== 200) throw new Error(`the webhook answered ${r.status}`)
  const done = await waitFor(() => one('SELECT state, note FROM whatsapp_event WHERE event_key = $1', [key]), e => e && e.state !== 'received', { ceilingMs: 60_000 })
  return done?.note
}
const text = (from, body, o) => write(from, { type: 'text', text: { body } }, o)
const said = (to, from = 0) => wa.slice(from).filter(x => x.to === to).map(x => x.text)
const tipOf = name => one('SELECT t.*, t.received_at::text AS received, s.contact, s.credit_name FROM tip t JOIN tip_spotter s ON s.id = t.spotter_id WHERE t.name = $1 ORDER BY t.received_at DESC LIMIT 1', [name])
const tap = (from, id, kind) => write(from, { type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: `tip-kind:${id}:${kind}`, title: kind } } })
/** A whole tip, as somebody with a pin and a phone sends it */
let north = 0
async function tipFrom(from, name, { kind = 'craft', pin = true, phone = null } = {}) {
  await text(from, `TIP ${name}${phone ? `, ${phone}` : ''}`)
  const t = await tipOf(name)
  if (!t) throw new Error(`no tip for ${name}`)
  await tap(from, t.id, kind)
  if (pin) await write(from, { type: 'location', location: { latitude: 7.41 + ++north / 100, longitude: 0.41 } })
  await text(from, 'done')
  return await tipOf(name)
}
const rewards = async (id) => (await q('SELECT what, amount_pesewas AS n, state, waits, gift_card_id AS card FROM tip_reward WHERE tip_id = $1 ORDER BY what', [id]))
const brief = async id => (await rewards(id)).map(r => `${r.what} ${r.n} ${r.state}${r.waits ? ` ${r.waits}` : ''}`).join(', ')
const look = () => runJob(db, boss, 'tips.outcomes')
const answer = async (id, body, who = admin) => { const r = await withTwoStep(db, adminEmail, () => who('POST', `${T}/${id}/answer`, body)); await look(); return r }
const setRules = async (group, path, change) => withTwoStep(db, adminEmail, async () => {
  const now = (await admin('GET', path)).json
  const r = await admin('PUT', path, { settings: { ...now.settings, ...change }, reason: `Tips check ${s}`, basedOn: now.updatedAt })
  if (r.status !== 200) throw new Error(`${group} settings returned ${r.status} ${r.text.slice(0, 200)}`)
})
const setTips = change => setRules('tips', '/api/admin/rules/tips', change)
const events = (action, id) => q('SELECT facts, actor_user_id AS who FROM activity_event WHERE action = $1 AND at >= $2 AND ($3::text IS NULL OR subject_id = $3) ORDER BY at', [action, started, id ?? null])
/** Something guests can book, on sale since `at` */
async function onSale(name, at = null) {
  const id = randomUUID()
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, created_at)
    SELECT $1, id, id, $2, 'experience', $3, 'per_person', 10000, 'instant', 'published', true, true, current_date, coalesce($4::timestamptz, now()) FROM organization WHERE slug = 'senchi'`, [id, `tips-${name.toLowerCase().replace(/\W+/g, '-')}`, name, at])
  made.products.push(id)
  return id
}
const inAtlas = async id => (await admin('GET', `/api/admin/atlas/${id}`)).json
let browser
const before = await q(`SELECT key, value FROM platform_setting WHERE key IN ('rules.tips', 'rules.r24', 'rules.r25', 'rules.scout-pay')`)

try {
  await waitFor(() => fetch(`${H}/api/health`).catch(() => null), r => r?.ok, { ceilingMs: 90_000 })
  await boss.start()
  // A notice that comes before the server's workers do waits for the minute's sweep
  await waitFor(async () => (await q(`SELECT 1 FROM pgboss.queue WHERE name IN ('whatsapp.chat', 'tips.outcomes', 'tips.retention')`)).length, x => x === 3, { ceilingMs: 60_000 })
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const platform = await one('SELECT id FROM organization WHERE is_platform')

  console.log('== off, as it ships')
  await q(`DELETE FROM platform_setting WHERE key IN ('rules.tips', 'rules.r25')`)
  const note = await text(AMA, `TIP Off beads ${s}`)
  check(/person/.test(note) && !(await tipOf(`Off beads ${s}`)) && (await q('SELECT 1 FROM tip_spotter WHERE contact = $1', [AMA])).length === 0, `while tips are off, TIP is an ordinary chat and nothing is written (${note})`)
  r = await admin('GET', T)
  check(r.status === 200 && r.json.on === false && r.json.cash === false, 'the page says that they are off, and cash with them')
  check((await runJob(db, boss, 'tips.outcomes')) === 'completed' && (await q('SELECT 1 FROM tip_reward')).length === 0, 'and the job gives nothing')

  console.log('== who may')
  const mail = `tips-staff-${s}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email: mail, password: 'Check-Password-123', name: 'Tips staff', role: 'user' })
  const staffId = (await one('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [mail])).id
  made.users.push(staffId)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $1, 'admin', now() FROM organization WHERE is_platform`, [staffId])
  const staff = person(H)
  await staff('POST', '/api/auth/sign-in/email', { email: mail, password: 'Check-Password-123' }, `10.150.0.${++ip}`)
  const x = randomUUID()
  const routes = [['GET', T], ['GET', `${T}/${x}`], ['GET', `${T}/${x}/photo`], ['POST', `${T}/${x}/contact`], ['POST', `${T}/${x}/told`], ['POST', `${T}/${x}/answer`, { verdict: 'new' }], ['PUT', `${T}/spotters/${x}`, { payeeId: null }], ['POST', `${T}/payouts/${x}/paid`, { reference: 'ABC123', expectPesewas: 1 }]]
  const got = []
  for (const [method, path, body] of routes) got.push(`${(await anon(method, path, body)).status} ${(await staff(method, path, body)).status}`)
  check(got.every(g => g === '401 403'), `every route is a sys-admin's alone: signed out 401, 82Brands' own admin 403 (${got})`)

  console.log('== a tip comes in')
  await setTips({ tips: 'on', keepMonths: 24 })
  let from = wa.length
  await text(AMA, 'tip')
  check(said(AMA, from).length === 1 && said(AMA, from)[0].includes('GHS 20 if it is new to us, GHS 50 when guests can book it, GHS 100 after its first booking') && (await q('SELECT 1 FROM tip_spotter WHERE contact = $1', [AMA])).length === 0, 'TIP alone says how it works and what it earns, and keeps nobody\'s number')
  const KENTE = `Adukrom kente ${s}`
  from = wa.length
  await text(AMA, `TIP: ${KENTE}, she is a ${PRIVATE} at house 12. ${BUSINESS.replace('+233', '0')}`, { again: true })
  let t = await tipOf(KENTE)
  check(t && (await q('SELECT 1 FROM tip WHERE name = $1', [KENTE])).length === 1 && t.contact_phone === BUSINESS && t.contact === AMA, 'a name and a number are written down, once, though the notice came twice')
  const list = wa.slice(from).find(m => m.to === AMA)?.body.interactive
  check(list?.type === 'list' && list.action.sections[0].rows.length === 9 && said(AMA, from)[0].startsWith(`Thank you. We've written down "${KENTE}". What is it?`), 'the answer asks what it is, from the atlas\'s own kinds')
  await tap(KOFI, t.id, 'food')
  check((await tipOf(KENTE)).category === null, 'somebody else\'s tap changes nothing')
  from = wa.length
  await tap(AMA, t.id, 'craft')
  t = await tipOf(KENTE)
  check(t.category === 'craft' && t.asking === 'place' && said(AMA, from)[0].includes('Share its location'), 'a tap says what it is, and the next question is where')
  await write(AMA, { type: 'image', image: { id: 'bad', mime_type: 'image/jpeg' } })
  check((await tipOf(KENTE)).photo_id === null && said(AMA).at(-1).includes('didn\'t come through'), 'a photo that isn\'t one is asked for again')
  await write(AMA, { type: 'image', image: { id: 'good', mime_type: 'image/jpeg' } })
  await write(AMA, { type: 'location', location: { latitude: 7.4001, longitude: 0.4001, name: PRIVATE, address: PRIVATE } })
  t = await tipOf(KENTE)
  check(t.photo_id && t.lat === 7.4001 && t.asking === null, `a photo and a pin are kept, and nothing more is asked (${t.asking})`)
  const kept = [await q('SELECT t::text AS x FROM tip t'), await q('SELECT e::text AS x FROM whatsapp_event e'), await q('SELECT c::text AS x FROM whatsapp_chat c'), await q('SELECT a::text AS x FROM atlas_entry a'), await q('SELECT a::text AS x FROM activity_event a WHERE at >= $1', [started])].flat().map(y => y.x)
  check(kept.length > 5 && kept.some(y => y.includes(KENTE)) && !kept.some(y => y.includes(PRIVATE)), 'what else they wrote about her is in no table')
  const entry = await inAtlas(t.atlas_entry_id)
  check(entry.stage === 'heard' && entry.source === 'tip' && !entry.pin && !entry.hasContact, `it is in the atlas, heard of and no more: its pin and phone wait for us (${entry.stage})`)
  from = wa.length
  await text(AMA, 'my tips')
  check(said(AMA, from)[0]?.includes(`• ${KENTE}: we're checking it`), 'MY TIPS says where it stands')
  await text(AMA, 'found by Ama K.')
  check((await tipOf(KENTE)).credit_name === 'Ama K', 'FOUND BY keeps the name they chose')
  const chatNote = await text(ESI, 'found by the river, is there a hotel?')
  check(/person/.test(chatNote) && !(await one('SELECT 1 FROM tip_spotter WHERE contact = $1', [ESI])), 'the same words from a guest with no tip are an ordinary chat')
  check(/person/.test(await text(ESI, 'Tip the driver, how much?')) && !(await one('SELECT 1 FROM tip_spotter WHERE contact = $1', [ESI])), 'and so is a question about tipping')

  check(/person/.test(await text(ESI, 'Tip please confirm my booking')) && /person/.test(await text(ESI, 'Tip-top, thank you!')) && !(await one('SELECT 1 FROM tip_spotter WHERE contact = $1', [ESI])), 'so are words that only begin with tip')
  await write(AMA, { type: 'location', location: { latitude: 5.55, longitude: -0.2 } })
  check((await tipOf(KENTE)).lat === 7.4001, 'a pin sent after the last question, for something else, doesn\'t move the tip\'s own')
  const talk = await tipFrom(KOFI, `Kofi chat ${s}`, { pin: false })
  await text(KOFI, 'done')
  await text(KOFI, 'Where do I send the pin for our pick-up?')
  await write(KOFI, { type: 'location', location: { latitude: 5.55, longitude: -0.2 } })
  check((await tipOf(`Kofi chat ${s}`)).lat === null, 'and one sent once they talk of something else is that chat\'s')
  await q('DELETE FROM tip WHERE id = $1', [talk.id])

  console.log('== System → Tips')
  const [office, onPage] = [await admin('GET', T), await admin('GET', `${T}/${t.id}`)]
  const htmls = [office.text, onPage.text, (await admin('GET', '/admin/82brands/system/tips')).text, (await admin('GET', `/admin/82brands/system/tips/${t.id}`)).text]
  check(htmls.every(h => h.includes(KENTE)) && !htmls.some(h => h.includes(BUSINESS.slice(4)) || h.includes(AMA.slice(4))), 'neither the business\'s number nor the spotter\'s is on a list, a page or an answer')
  r = await admin('POST', `${T}/${t.id}/contact`)
  check(r.json?.contactPhone === BUSINESS && (await events('tip.contact_opened', t.id)).length === 1, 'the business\'s number is shown by a tap, written down with who looked')
  const photo = await fetch(`${H}${T}/${t.id}/photo`, { headers: { cookie: admin.cookies() } })
  check(photo.status === 200 && photo.headers.get('content-type') === 'image/webp', 'the photo is one we drew again')
  await q('UPDATE "user" SET two_factor_enabled = false WHERE email = $1', [adminEmail])
  check((await admin('POST', `${T}/${t.id}/answer`, { verdict: 'new' })).status === 403, 'an answer needs two-step sign-in')
  check((await answer(t.id, { verdict: 'new', amountPesewas: 900_000 })).status === 400, 'and names no amount')

  console.log('== new to us')
  from = wa.length
  const t0 = texts.length
  r = await answer(t.id, { verdict: 'new', spoke: true })
  t = await tipOf(KENTE)
  const located = await inAtlas(t.atlas_entry_id)
  check(r.status === 200 && t.verdict === 'new' && t.contact_phone === null && t.told_on && located.stage === 'verified' && located.pin && located.hasContact, `the entry has the pin and the phone, and the tip has the phone no more (${r.status}, ${located.stage})`)
  let card = await one('SELECT g.* FROM gift_card g JOIN tip_reward r ON r.gift_card_id = g.id WHERE r.tip_id = $1', [t.id])
  check(await brief(t.id) === 'new 2000 card' && card.status === 'active' && card.balance_pesewas === 2000 && card.send_to === AMA && (await q('SELECT 1 FROM gift_card_entry WHERE gift_card_id = $1', [card.id])).length === 1, `GH₵20 of trip credit, on the ledger once (${await brief(t.id)})`)
  check(texts.slice(t0).filter(m => m.to === AMA && m.words.includes(card.code)).length === 1, 'its code goes to the number the tip came from')
  const news = wa.slice(from).filter(m => m.to === AMA && m.body.template?.name === 'tip_news')
  check(news.length === 1 && news[0].text.includes('it is new to us') && news[0].text.includes('GHS 20'), 'and one message says so')
  await look(); await look()
  check(await brief(t.id) === 'new 2000 card' && wa.slice(from).filter(m => m.body.template?.name === 'tip_news').length === 1, 'the job again gives nothing and says nothing more')
  check((await answer(t.id, { verdict: 'wrong' })).status === 409, 'an answer something was given for stands')
  from = wa.length
  await text(AMA, 'MY TIPS')
  check(said(AMA, from)[0].includes('new to us, and we\'re working on it. GHS 20 earned') && said(AMA, from)[0].includes('/gift/') && said(AMA, from)[0].includes('Found by Ama K'), 'MY TIPS has what it earned and the credit\'s own page')

  console.log('== guests can book it, and then somebody has')
  const product = await onSale(`Tips kente ${s}`)
  r = await admin('PATCH', `/api/admin/atlas/${t.atlas_entry_id}`, { productId: product })
  if (r.status !== 200) throw new Error(`tying the product returned ${r.status} ${r.text}`)
  await setTips({ livePesewas: 6000 })
  await look()
  await setTips({ livePesewas: 5000 })
  await look()
  check(await brief(t.id) === 'live 6000 card, new 2000 card', `on sale, it earns the amount set that day, once (${await brief(t.id)})`)
  const booking = randomUUID()
  made.bookings.push(booking)
  const code = `SNCH-${s.toUpperCase().replace(/[IO01]/g, 'X')}`
  const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`)).id
  await q(`INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, total_pesewas, contact_name, contact_phone, terms_accepted_at) VALUES ($1, $2, $3, gen_random_uuid(), 'x', 'lake-day-out', 'paid', $4, 2, 20000, 'Tips guest', '+233240000699', now())`, [booking, host, code, inDays(1)])
  const payer = randomUUID()
  await q('INSERT INTO booking_payer (id, organization_id, booking_id, number, is_organiser) VALUES ($1, $2, $3, 1, true)', [payer, host, booking])
  await q(`INSERT INTO booking_line (id, organization_id, booking_id, product_id, product_slug, supplier_organization_id, label, on_date, units, unit_label, unit_price_pesewas, amount_pesewas, status, booking_mode, sort_order) VALUES (gen_random_uuid(), $1, $2, $3, 'tips-kente', $1, 'Tips kente', $4, 2, 'person', 10000, 20000, 'accepted', 'instant', 1)`, [host, booking, product, inDays(1)])
  await q(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paid_at) VALUES (gen_random_uuid(), $1, $2, $3, 'full', 1, $4, 20000, 'success', now())`, [host, booking, payer, `${code}-1`])
  await look()
  check(!(await brief(t.id)).includes('booked'), 'a trip still to come earns nothing yet')
  await q('UPDATE booking SET on_date = $2 WHERE id = $1', [booking, inDays(-1)])
  await q('UPDATE booking_line SET on_date = $2 WHERE booking_id = $1', [booking, inDays(-1)])
  // Earned, and waiting for the month's most, when the guest is refunded after all
  await setTips({ monthPesewas: 17_000 })
  await look()
  check((await brief(t.id)).startsWith('booked 10000 waiting month'), `a trip that was done earns the last, and may wait (${await brief(t.id)})`)
  const refund = randomUUID()
  // Part of it first: the reward keeps its place and its amount, and isn't given
  await q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, status, reason) SELECT $1, organization_id, booking_id, id, 500, 'pending', 'admin' FROM payment WHERE booking_id = $2`, [refund, booking])
  await setTips({ monthPesewas: 60_000 })
  await look()
  check((await brief(t.id)).startsWith('booked 10000 waiting'), `with part of it on its way back, it waits (${await brief(t.id)})`)
  await q('DELETE FROM payment_refund WHERE id = $1', [refund])
  await q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, status, reason) SELECT $1, organization_id, booking_id, id, 20000, 'pending', 'admin' FROM payment WHERE booking_id = $2`, [refund, booking])
  await look()
  check(!(await brief(t.id)).includes('booked'), 'nor one whose money is on its way back, though its reward was waiting')
  await q('DELETE FROM payment_refund WHERE id = $1', [refund])
  await look()
  check(await brief(t.id) === 'booked 10000 card, live 6000 card, new 2000 card', `the first trip done earns the last, GH₵100 (${await brief(t.id)})`)

  // Another tip, sent before it and answered new too, turns out to be the same place
  const twin = await tipFrom(ESI, `Twin loom ${s}`)
  await answer(twin.id, { verdict: 'new' })
  await q(`UPDATE tip SET received_at = $2::timestamptz - interval '1 minute' WHERE id = $1`, [twin.id, t.received])
  r = await admin('POST', `/api/admin/atlas/${twin.atlas_entry_id}/merge`, { into: t.atlas_entry_id })
  await look()
  check(r.status === 200 && await brief(twin.id) === 'new 2000 card', `one place pays once, though two tips turn out to be about it (${r.status}, ${await brief(twin.id)})`)
  // Kept apart again, and the product moved over to the other one
  r = await admin('POST', `/api/admin/atlas/${twin.atlas_entry_id}/apart`, { from: t.atlas_entry_id })
  const moved = [r.status, (await admin('PATCH', `/api/admin/atlas/${t.atlas_entry_id}`, { productId: null })).status, (await admin('PATCH', `/api/admin/atlas/${twin.atlas_entry_id}`, { productId: product })).status]
  await look()
  check(String(moved) === '200,200,200' && await brief(twin.id) === 'new 2000 card', `nor does its product, moved to the other (${moved}, ${await brief(twin.id)})`)
  await admin('PATCH', `/api/admin/atlas/${twin.atlas_entry_id}`, { productId: null })
  await admin('PATCH', `/api/admin/atlas/${t.atlas_entry_id}`, { productId: product })

  console.log('== bad ones, and what they hold')
  const again = await tipFrom(AMA, `Adukrom kentey ${s}`, { pin: false })
  r = await admin('GET', `${T}/${again.id}`)
  check(r.json.like.some(e => e.name === KENTE), 'one much like an entry we have is shown beside it')
  check((await answer(again.id, { verdict: 'duplicate' })).status === 422, 'one we knew needs which one it is')
  r = await answer(again.id, { verdict: 'duplicate', into: t.atlas_entry_id, name: `Adukrom kente two ${s}` })
  check(r.status === 200 && (await inAtlas(t.atlas_entry_id)).reports.length === 2 && await brief(again.id) === '', 'put with the one we knew, it earns nothing')
  check((await one('SELECT name FROM atlas_entry WHERE id = $1', [again.atlas_entry_id])).name === `Adukrom kente two ${s}`, 'and its own report in the atlas has the name as it was cut')
  let ama = (await admin('GET', T)).json.spotters.find(p => p.name === 'Ama K')
  check(ama.shareBp === 5000 && ama.held, `one bad of two is over 15%, so what comes next is held (${ama?.shareBp})`)
  const loom = await tipFrom(AMA, `Kpetoe loom ${s}`)
  await answer(loom.id, { verdict: 'new' })
  check(await brief(loom.id) === 'new 2000 waiting share', `a good one waits, with why (${await brief(loom.id)})`)
  await setRules('R25', '/api/admin/rulebook/R25', { maxPercent: 60 }).catch(e => failures.push(String(e)))
  await look()
  check(await brief(loom.id) === 'new 2000 card', `under the share again, it is given (${await brief(loom.id)})`)
  const ghost = await tipFrom(KOFI, `Ghost falls ${s}`, { kind: 'nature' })
  await answer(ghost.id, { verdict: 'wrong' })
  check((await tipOf(`Ghost falls ${s}`)).atlas_entry_id === null && !(await one('SELECT 1 FROM atlas_entry WHERE name = $1', [`Ghost falls ${s}`])), 'one that isn\'t there leaves the atlas')
  r = await answer(ghost.id, { verdict: 'new', category: 'nature' })
  check(r.status === 200 && await brief(ghost.id) === 'new 2000 card' && (await one('SELECT 1 FROM atlas_entry WHERE name = $1', [`Ghost falls ${s}`])), `an answer can be put right until something is given (${r.status}, ${await brief(ghost.id)})`)
  const mine = await tipFrom(KOFI, `Kofi canoes ${s}`, { kind: 'water', phone: KOFI.replace('+233', '0') })
  check((await admin('GET', `${T}/${mine.id}`)).json.own === true, 'a tip with their own number on it is pointed out')
  r = await answer(mine.id, { verdict: 'new' })
  check(r.status === 422 && r.json?.data?.reason === 'own', `and can't be answered as new (${r.status})`)
  await answer(mine.id, { verdict: 'own' })
  check(await brief(mine.id) === '' && (await inAtlas((await tipOf(`Kofi canoes ${s}`)).atlas_entry_id)).stage === 'located', 'their own business stays in the atlas and earns nothing')
  r = await answer(mine.id, { verdict: 'new' })
  check(r.status === 422 && await brief(mine.id) === '', `nor afterwards, once the number has gone from the tip (${r.status})`)
  const long = await tipFrom(ESI, `Esi soap ${s} she is a nurse`)
  await answer(long.id, { verdict: 'new', name: `Esi soap ${s}` })
  const cut = await one('SELECT t.name, e.name AS entry FROM tip t JOIN atlas_entry e ON e.id = t.atlas_entry_id WHERE t.id = $1', [long.id])
  check(cut?.name === `Esi soap ${s}` && cut.entry === cut.name, `whoever answers cuts what isn't its name, on the tip and in the atlas (${cut?.name}, ${cut?.entry})`)
  // She sells with us now, by the number she wrote from
  r = await admin('PATCH', `/api/admin/atlas/${long.atlas_entry_id}`, { productId: await onSale(`Tips soap ${s}`), contactPhone: ESI })
  await look()
  check(r.status === 200 && await brief(long.id) === 'new 2000 card', 'one that turns out to be their own, by the number on it later, earns no more')
  const csv = await withTwoStep(db, adminEmail, () => admin('POST', '/api/admin/atlas/export', { reason: `Tips check ${s}`, ids: [long.atlas_entry_id] }))
  check(csv.text.includes('Say first') && csv.text.includes('We heard of you from somebody who knows'), 'the atlas\'s download has what to say first beside a number too')
  const heldFor = await q(`SELECT id FROM organization WHERE is_platform`)
  const other = new pg.Client({ connectionString: url })
  await other.connect()
  await other.query('SELECT pg_advisory_lock(hashtext($1))', [`tip-rewards:${heldFor[0].id}`])
  const raced = await tipFrom(KOFI, `Raced drums ${s}`)
  const queued = () => waitFor(() => one(`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`), x => x.n > 0, { ceilingMs: 20_000 })
  const going = withTwoStep(db, adminEmail, () => admin('POST', `${T}/${raced.id}/answer`, { verdict: 'new' }))
  // It is seen waiting for the lock, not guessed at
  await queued()
  const during = await brief(raced.id)
  await other.query('SELECT pg_advisory_unlock(hashtext($1))', [`tip-rewards:${heldFor[0].id}`])
  await going
  await look()
  check(during === '' && await brief(raced.id) === 'new 2000 card', `nothing is answered while another run has the lock (${during || 'nothing'}, then ${await brief(raced.id)})`)
  // The same for giving: one that waits for the month, which then has room
  await setTips({ monthPesewas: 1000 })
  const second = await tipFrom(KOFI, `Second drums ${s}`)
  await answer(second.id, { verdict: 'new' })
  await other.query('SELECT pg_advisory_lock(hashtext($1))', [`tip-rewards:${heldFor[0].id}`])
  await setTips({ monthPesewas: 60_000 })
  const giving = look()
  await queued()
  const meanwhile = await brief(second.id)
  await other.query('SELECT pg_advisory_unlock(hashtext($1))', [`tip-rewards:${heldFor[0].id}`])
  await other.end()
  await giving
  check(meanwhile === 'new 2000 waiting size' && await brief(second.id) === 'new 2000 card', `nor given (${meanwhile}, then ${await brief(second.id)})`)
  const old = await onSale(`Tips old ${s}`, '2026-01-01')
  const known = await tipFrom(ESI, `Old pottery ${s}`)
  await answer(known.id, { verdict: 'new' })
  await admin('PATCH', `/api/admin/atlas/${known.atlas_entry_id}`, { productId: old })
  await look()
  check(await brief(known.id) === 'new 2000 card', 'one that turns out to be on sale since before the tip earns no more')

  console.log('== the most in a month')
  const given = (await admin('GET', T)).json.givenPesewas
  check(given === 2000 * 8 + 6000 + 10_000, `the month's sum is everything given (${given})`)
  await setTips({ monthPesewas: given + 1000 })
  const late = await tipFrom(ESI, `Late batik ${s}`)
  await answer(late.id, { verdict: 'new' })
  check(await brief(late.id) === 'new 2000 waiting month', `one that would pass the month's most waits, whole (${await brief(late.id)})`)
  await setTips({ monthPesewas: 1000 })
  await look()
  check(await brief(late.id) === 'new 2000 waiting size', `one larger than the month's most says that it never fits (${await brief(late.id)})`)
  await setTips({ monthPesewas: 60_000 })
  await setRules('R25', '/api/admin/rulebook/R25', { rewardCapCedis: 30 })
  await look()
  check(await brief(late.id) === 'new 2000 waiting person', `and past one person's most in R25 (${await brief(late.id)})`)
  await setRules('R25', '/api/admin/rulebook/R25', { rewardCapCedis: 0 })
  await look()
  check(await brief(late.id) === 'new 2000 card', 'with no most set for one person, it goes')

  console.log('== a partner who brings another')
  const partnerOrg = randomUUID()
  made.orgs.push(partnerOrg)
  await q(`INSERT INTO organization (id, name, slug, is_partner, created_at) VALUES ($1, $2, $3, true, now())`, [partnerOrg, `Tips partner ${s}`, `tips-partner-${s}`])
  await q(`INSERT INTO partner_profile (id, organization_id, partner_type, whatsapp_contact) VALUES (gen_random_uuid(), $1, 'other', $2)`, [partnerOrg, PARTNER])
  const brought = await tipFrom(PARTNER, `Brought beads ${s}`, { phone: OTHER.replace('+233', '0') })
  check(brought.partner_id === partnerOrg, 'a tip from a partner\'s number is the partner\'s')
  await answer(brought.id, { verdict: 'new' })
  check(await brief(brought.id) === '', 'which earns nothing by being new')
  const area = randomUUID(), prospect = randomUUID()
  made.areas.push(area); made.prospects.push(prospect)
  await q(`INSERT INTO field_area (id, organization_id, name, lat, lng, radius_metres) VALUES ($1, $2, $3, 7.45, 0.41, 20000)`, [area, platform.id, `Tips check ${s}`])
  const where = await one('SELECT lat, lng FROM tip WHERE id = $1', [brought.id])
  await q(`INSERT INTO field_prospect (id, organization_id, area_id, scout_id, name, category, lat, lng, contact_phone, status, found_at) VALUES ($1, $2, $3, $4, $5, 'craft', $6, $7, $8, 'agreed', now())`, [prospect, platform.id, area, staffId, `Brought beads ${s}`, where.lat, where.lng, OTHER])
  await q(`INSERT INTO field_pack (id, organization_id, prospect_id) VALUES (gen_random_uuid(), $1, $2)`, [platform.id, prospect])
  await q(`UPDATE field_pack SET status = 'submitted', submitted_at = now() WHERE prospect_id = $1`, [prospect])
  const theirs = (await one('SELECT id FROM atlas_entry WHERE prospect_id = $1', [prospect])).id
  await admin('POST', `/api/admin/atlas/${theirs}/merge`, { into: brought.atlas_entry_id })
  const pack = (await one('SELECT id FROM field_verify WHERE prospect_id = $1', [prospect])).id
  const hello = (await admin('GET', `/api/admin/verify/${pack}`)).json.script[0].say
  check(hello.includes('We heard of you from somebody who knows'), 'the call to them begins with how we heard of them')
  check((await admin('POST', `/api/admin/atlas/${brought.atlas_entry_id}/contact`)).json.heard?.say.includes('We heard of you') && (await admin('POST', `/api/admin/scouts/prospects/${prospect}/contact`)).json.heard?.tipId === brought.id, 'and so does their number, wherever it is opened')
  const tipSettings = (await admin('GET', '/api/admin/rules/tips')).json.settings
  check(!('partnerPesewas' in tipSettings), 'tips have no fee of their own to set')
  // Scouts' pay stays off: the fee is its setting all the same, and is read on the day it is earned
  await setRules('scout pay', '/api/admin/rules/scout-pay', { partnerPesewas: 9000 })
  r = await admin('POST', `/api/admin/verify/${pack}/call`, { answered: true, points: { rates: true, days: true, agreed: true } })
  await look()
  check(r.status === 200 && await brief(brought.id) === 'partner 9000 card' && (await tipOf(`Brought beads ${s}`)).told_on, `passing our call earns the scout's fee as System → Scouts' pay has it, GH₵90 that day, and they have been told (${r.status}, ${await brief(brought.id)})`)
  await setRules('scout pay', '/api/admin/rules/scout-pay', { partnerPesewas: 8000 })
  await look()
  check(await brief(brought.id) === 'partner 9000 card', `and keeps its amount when the fee changes (${await brief(brought.id)})`)
  check(!(await admin('GET', `/api/admin/verify/${pack}`)).json.script[0].say.includes('We heard of you') && (await admin('POST', `/api/admin/atlas/${brought.atlas_entry_id}/contact`)).json.heard === null, 'and nobody tells them twice')

  console.log('== cash')
  await tipFrom(CASHER, `Cash one ${s}`)
  const casher = (await tipOf(`Cash one ${s}`)).spotter_id
  const aff = randomUUID()
  made.affiliates.push(aff)
  await q(`INSERT INTO affiliate (id, slug, name, active) VALUES ($1, $2, $3, false)`, [aff, `tips-${s}`, `Tips payee ${s}`])
  r = await withTwoStep(db, adminEmail, () => admin('PUT', `${T}/spotters/${casher}`, { payeeId: aff }))
  check(r.status === 409 && (await one('SELECT payee_id FROM tip_spotter WHERE id = $1', [casher])).payee_id === null, `while cash is off, nobody can be set to it (${r.status})`)
  await setTips({ cash: 'on' })
  r = await withTwoStep(db, adminEmail, () => admin('PUT', `${T}/spotters/${casher}`, { payeeId: aff }))
  check(r.status === 200, `on, a sys-admin sets who is paid (${r.status})`)
  const scoutRow = randomUUID()
  made.affiliates.push(scoutRow)
  await q(`INSERT INTO affiliate (id, slug, name, active, scout_id) VALUES ($1, $2, $3, false, $4)`, [scoutRow, `s-tips-${s}`, `Tips scout ${s}`, (await one('SELECT id FROM "user" WHERE email = $1', [adminEmail])).id])
  const offered = (await admin('GET', T)).json.payees.map(p => p.id)
  r = await withTwoStep(db, adminEmail, () => admin('PUT', `${T}/spotters/${casher}`, { payeeId: scoutRow }))
  check(r.status === 422 && offered.includes(aff) && !offered.includes(scoutRow) && (await one('SELECT payee_id FROM tip_spotter WHERE id = $1', [casher])).payee_id === aff, `but never as a scout, whose own payouts leave tips out (${r.status})`)
  const cash1 = await tipOf(`Cash one ${s}`)
  await answer(cash1.id, { verdict: 'new' })
  check(await brief(cash1.id) === 'new 2000 cash' && !texts.some(m => m.to === CASHER), 'then a reward waits for the payout list, with no card')
  await setTips({ cash: 'off' })
  await look()
  check(await brief(cash1.id) === 'new 2000 card', 'cash off before the list took it: it is trip credit after all')
  await setTips({ cash: 'on' })
  const cash2 = await tipFrom(CASHER, `Cash two ${s}`)
  await answer(cash2.id, { verdict: 'new' })
  await runJob(db, boss, 'payouts.build')
  const list1 = (await admin('GET', T)).json.payouts.find(p => p.payee === `Tips payee ${s}`)
  check(list1?.duePesewas === 2000 && list1.status === 'owed' && list1.lines.length === 1 && list1.lines[0].label.includes(`Cash two ${s}`), `the list has it on 82Brands' own payout, a line for the tip (${list1?.code}, ${list1?.duePesewas})`)
  await runJob(db, boss, 'payouts.build')
  check((await admin('GET', T)).json.payouts.find(p => p.payee === `Tips payee ${s}`)?.duePesewas === 2000, 'and a second build adds nothing')
  await setTips({ cash: 'off' })
  await runJob(db, boss, 'payouts.build')
  await look()
  check(await brief(cash2.id) === 'new 2000 card' && !(await one('SELECT 1 FROM payout WHERE id = $1', [list1.id])), `cash off before it was paid: it comes off the list, and is trip credit (${await brief(cash2.id)})`)
  await setTips({ cash: 'on' })
  const cash3 = await tipFrom(CASHER, `Cash three ${s}`)
  await answer(cash3.id, { verdict: 'new' })
  await runJob(db, boss, 'payouts.build')
  const list2 = (await admin('GET', T)).json.payouts.find(p => p.payee === `Tips payee ${s}`)
  check(list2?.duePesewas === 2000 && list2.lines.length === 1, `the next one goes on the list again (${list2?.duePesewas})`)
  const pay = body => withTwoStep(db, adminEmail, () => admin('POST', `${T}/payouts/${list2.id}/paid`, body))
  const wrong = [(await pay({ reference: 'MOMO12345', expectPesewas: 9999 })).status]
  await setTips({ cash: 'off' })
  wrong.push((await pay({ reference: 'MOMO12345', expectPesewas: list2.toPayPesewas })).status)
  await setTips({ cash: 'on' })
  await q('UPDATE "user" SET two_factor_enabled = false WHERE email = $1', [adminEmail])
  wrong.push((await admin('POST', `${T}/payouts/${list2.id}/paid`, { reference: 'MOMO12345', expectPesewas: list2.toPayPesewas })).status)
  check(String(wrong) === '409,409,403', `not at another amount, not while cash is off, not without two-step sign-in (${wrong})`)
  r = await pay({ reference: 'MOMO12345', expectPesewas: list2.toPayPesewas })
  check(r.status === 200 && (await one('SELECT status, reference FROM payout WHERE id = $1', [list2.id])).status === 'paid' && (await pay({ reference: 'MOMO99999', expectPesewas: list2.toPayPesewas })).status === 409, `paid by hand, once (${r.status})`)
  // Their statement for the month has the reward: what was paid and what it says are one sum (#1374)
  const LIST = '/api/host/82brands/payouts'
  const month = new Date().toISOString().slice(0, 7)
  const statement = (format, who = admin, aff2 = aff, m = month) => who('GET', `${LIST}/statement?affiliate=${aff2}&month=${m}&format=${format}`)
  r = await statement('csv')
  const row = r.text.split('\r\n').find(l => l.includes(`Cash three ${s}`)) ?? ''
  check(r.status === 200 && row.includes(`Tip: Cash three ${s}. New to us,Tip reward,1,20.00,100,20.00,${list2.code},paid,`) && row.endsWith(',mobile money,MOMO12345') && r.text.includes('total paid,,,,,,,20.00') && !r.text.includes(`Cash two ${s}`), `the payee's statement has the reward, its payout and the reference, and adds up to what was paid (${r.status} ${row})`)
  check((await statement('pdf')).text.startsWith('%PDF') && (await admin('GET', LIST)).json.affiliates?.some(a => a.id === aff), 'as a PDF too, and they are on the list to choose from')
  check((await statement('csv', admin, aff, '2026-01')).text.split('\r\n')[1].startsWith('total owed') && (await statement('csv', admin, randomUUID())).status === 404, 'another month has none of it, and somebody never paid has no statement')
  check([403, 404].includes((await statement('csv', staff)).status) && (await admin('GET', `/api/host/senchi/payouts/statement?affiliate=${aff}&month=${month}&format=csv`)).status === 404, 'nobody else on 82Brands\' team reads it, and it is no host\'s')
  // The same payee as a partner that is an affiliate too: their own page lists the month and opens the same file
  await q('UPDATE affiliate SET partner_organization_id = $2 WHERE id = $1', [aff, partnerOrg])
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'owner', now())`, [partnerOrg, staffId])
  const own = (await staff('GET', `/api/partner/tips-partner-${s}/money`)).json?.affiliate
  const theirFile = await staff('GET', `/api/partner/tips-partner-${s}/statement?host=${platform.id}&affiliate=${aff}&month=${month}&format=csv`)
  check(own?.statements.some(x => x.affiliateId === aff && x.month === month) && own.payouts.find(p => p.code === list2.code)?.tips === 1 && theirFile.status === 200 && theirFile.text.includes(`Cash three ${s}`), `a partner paid for a tip finds the same statement on their own page (${theirFile.status})`)
  await setTips({ cash: 'off' })

  console.log('== STOP, and how long we take')
  const quiet = await tipFrom(STOPPER, `Quiet cove ${s}`, { kind: 'nature' })
  await text(STOPPER, 'STOP')
  from = wa.length
  const t1 = texts.length
  await answer(quiet.id, { verdict: 'wrong' })
  const sold = await tipFrom(STOPPER, `Sold cove ${s}`, { kind: 'nature' })
  await answer(sold.id, { verdict: 'new', category: 'nature' })
  await setRules('R25', '/api/admin/rulebook/R25', { maxPercent: 100 })
  await look()
  check((await brief(sold.id)) === 'new 2000 card' && !texts.slice(t1).some(m => m.to === STOPPER), `nor the card a later tip earns: MY TIPS has it (${await brief(sold.id)})`)
  await setRules('R25', '/api/admin/rulebook/R25', { maxPercent: 60 })
  check(!wa.slice(from).some(m => m.to === STOPPER && m.body.template) && !texts.slice(t1).some(m => m.to === STOPPER), 'after a STOP, no news goes, by WhatsApp or by text')
  const slow = await tipFrom(ESI, `Slow stew ${s}`, { kind: 'food' })
  await q(`UPDATE tip SET received_at = now() - interval '9 days' WHERE id = $1`, [slow.id])
  const top = (await admin('GET', T)).json.waiting[0]
  check(top.id === slow.id && top.late && top.waited === 9, `one that waits past R24's seven days is first, and late (${top.waited})`)
  await q(`UPDATE tip SET received_at = received_at - interval '3 days', judged_at = judged_at - interval '3 days' WHERE verdict IS NOT NULL AND received_at >= $1`, [started])
  const yesterday = inDays(-1)
  await admin('POST', '/api/admin/measures', { from: yesterday, to: yesterday })
  const measure = async (m, part) => (await one('SELECT value, why, top, bottom FROM rule_measure r JOIN organization o ON o.id = r.organization_id AND o.is_platform WHERE measure = $1 AND part = $2 AND day = $3', [m, part, yesterday]))
  const r24 = await waitFor(() => measure('tip_verdict_days', ''), v => Number(v?.value) === 8, { ceilingMs: 120_000 })
  check(Number(r24?.value) === 8, `R24: the longest wait at the end of yesterday (${r24?.value ?? r24?.why})`)
  const r25 = await waitFor(() => measure('tip_bad_share', `spotter:${t.spotter_id}`), Boolean, { ceilingMs: 30_000 })
  check(Number(r25?.value) === 3333 && Number(r25.top) === 1 && Number(r25.bottom) === 3, `R25: one bad of three answered (${r25?.value})`)
  const behind = await admin('GET', `/api/admin/control-room/behind?measure=tip_verdict_days&part=&day=${yesterday}`)
  check(behind.status === 200 && behind.text.includes(`Slow stew ${s}`), `the control room lists the tips that wait (${behind.status})`)

  console.log('== our answer is late')
  const lateTo = to => wa.filter(m => m.to === to && m.body.template?.name === 'tip_late')
  const lateTexts = to => texts.filter(m => m.to === to && /taking longer than we said/.test(m.words))
  const since = async (ids, days) => q(`UPDATE tip SET received_at = now() - make_interval(days => $2) WHERE id = ANY($1)`, [ids, days])
  // Two of one day, one from long ago, one by somebody who said STOP, one answered
  const [drum, mat] = [await tipFrom(KOFI, `Late drum ${s}`, { kind: 'craft' }), await tipFrom(KOFI, `Late mat ${s}`, { kind: 'craft' })]
  await since([drum.id], 8); await since([mat.id], 8)
  await q(`UPDATE tip SET received_at = date_trunc('day', received_at) + interval '9 hours' WHERE id = $1`, [drum.id])
  await q(`UPDATE tip SET received_at = date_trunc('day', received_at) + interval '10 hours' WHERE id = $1`, [mat.id])
  const ancient = await tipFrom(CASHER, `Ancient pot ${s}`, { kind: 'craft' })
  await since([ancient.id], 30)
  const stopped = await tipFrom(STOPPER, `Stopped pot ${s}`, { kind: 'craft' })
  await since([stopped.id], 8)
  const inTime = await tipFrom(CASHER, `In time ${s}`, { kind: 'craft' })
  await since([inTime.id], 7)
  // Told seven days, and the rule is lowered to three since: five days is within what they were told
  const told7 = await tipFrom(CASHER, `Told seven ${s}`, { kind: 'craft' })
  await since([told7.id], 5)
  await setRules('R24', '/api/admin/rulebook/R24', { days: 3 })
  const done = await tipFrom(CASHER, `Done pot ${s}`, { kind: 'craft' })
  await since([done.id], 9)
  // Never told any days: we are still asking what it is (last, as another tip would end that)
  await text(CASHER, `TIP Half told ${s}`)
  const half = await tipOf(`Half told ${s}`)
  await since([half.id], 8)
  await look()
  check((await admin('GET', '/api/admin/rules/tips')).json.settings.late === 'off' && !wa.some(m => m.body.template?.name === 'tip_late'), 'off, as it ships: late ones are on the page and nobody is written to')
  await setTips({ late: 'on' })
  await look()
  const lateSent = () => wa.filter(m => m.body.template?.name === 'tip_late').length + texts.filter(m => /taking longer than we said/.test(m.words)).length
  const unasked = lateSent()
  templates = null
  await look()
  check(unasked === 0 && lateSent() === 0, 'on, and nothing goes, by text either, while Meta hasn\'t approved the words or doesn\'t say')
  templates = { tip_news: 'APPROVED', tip_late: 'APPROVED' }
  await look()
  const got2 = lateTo(KOFI)
  check(got2.length === 1 && got2[0].text.includes(`Late drum ${s} and 1 more you told us of that day`) && lateTexts(KOFI).length === 0, `approved, one message for both of that day (${got2.length}: ${got2[0]?.text.slice(0, 160)})`)
  check(lateTo(ESI).length === 1 && lateTo(ESI)[0].text.includes(`Slow stew ${s}`), 'and one to whoever has waited nine days')
  check((await tipOf(`Half told ${s}`)).asking === 'kind' && lateTo(CASHER).length === 1 && lateTo(CASHER)[0].text.includes(`Done pot ${s}`) && !lateTexts(CASHER).length, `none about one a month old, on its seventh day, within the days they were told before the rule was lowered, or that we still ask about (${lateTo(CASHER).map(m => m.text.slice(0, 90))})`)
  check(!lateTo(STOPPER).length && !lateTexts(STOPPER).length, 'none after a STOP, by WhatsApp or by text')
  await look(); await look()
  check(lateTo(KOFI).length === 1 && lateTo(ESI).length === 1 && lateTo(CASHER).length === 1, 'the job again says nothing more')
  await answer(drum.id, { verdict: 'wrong' })
  check(lateTo(KOFI).length === 1, 'nor when the one it named is answered and the other still waits')
  // Meta says afterwards that none could be delivered: a text stands in while one waits, naming none, and not once all are answered
  const undelivered = async (to) => {
    const row = await one(`SELECT m.id, m.provider_id AS wamid FROM message_log m WHERE m.kind = 'tip_late' AND m.channel = 'whatsapp' AND m.subject LIKE ANY($1)`, [(await q('SELECT t.id FROM tip t JOIN tip_spotter s ON s.id = t.spotter_id WHERE s.contact = $1', [to])).map(x => `${x.id}%`)])
    const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, statuses: [{ id: row.wamid, status: 'failed', timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: to.slice(1), biz_opaque_callback_data: row.id, errors: [{ code: 131026, title: 'Message undeliverable' }] }] } }] }] })
    await fetch(`${H}/api/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}` }, body: raw })
    return (await waitFor(() => one('SELECT cover FROM message_log WHERE id = $1', [row.id]), x => x?.cover && x.cover !== 'sending', { ceilingMs: 60_000 }))?.cover
  }
  await answer(done.id, { verdict: 'wrong' })
  const covers = [await undelivered(ESI), await undelivered(KOFI), await undelivered(CASHER)]
  check(lateTexts(ESI).length === 1 && lateTexts(KOFI).length === 1 && ![...lateTexts(ESI), ...lateTexts(KOFI)].some(m => m.words.includes(s)) && !lateTexts(CASHER).length, `one not delivered is covered by a text while any still waits, which names none of them, and not once all are answered (${covers}: ${lateTexts(KOFI)[0]?.words})`)
  await answer(mat.id, { verdict: 'wrong' })
  await setRules('R24', '/api/admin/rulebook/R24', { days: 7 })
  await setTips({ late: 'off' })

  console.log('== the pages')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  const errors = []
  for (const [size, viewport] of [['laptop', { width: 1366, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' })
    const pg1 = await ctx.newPage()
    pg1.on('pageerror', e => errors.push(`${size}: ${e.message}`))
    await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { 'origin': H, 'x-forwarded-for': `10.151.0.${++ip}` } })
    const fine = async (what) => {
      await pg1.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'))
      const { violations } = await new AxeBuilder({ page: pg1 }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      const wide = await pg1.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      check(!violations.length && wide <= 0, `${size}, ${what}: no axe problems, nothing wider than the screen${violations.map(v => ` (${v.id}: ${v.nodes[0]?.target?.join(' ')})`).join('')}${wide > 0 ? ` (${wide}px)` : ''}`)
      if (SHOTS) await pg1.screenshot({ path: `${SHOTS}/${size}-${what.replace(/\W+/g, '-')}.png`, fullPage: what === 'the list' })
    }
    await pg1.goto(`${H}/admin/82brands/system/tips`, { waitUntil: 'networkidle' })
    await pg1.getByRole('link', { name: new RegExp(`Slow stew ${s}`) }).waitFor()
    await fine('the list')
    const seen = await tipFrom(ESI, `Seen ${size} ${s}`, { kind: 'food', phone: BUSINESS.replace('+233', '0').replace(/16$/, size === 'phone' ? '18' : '19') })
    await pg1.goto(`${H}/admin/82brands/system/tips/${seen.id}`, { waitUntil: 'networkidle' })
    await pg1.getByRole('button', { name: `Show contact: Seen ${size} ${s}` }).click()
    await pg1.getByRole('link', { name: /^\+233/ }).waitFor()
    const give = pg1.getByRole('button', { name: 'Give this answer' })
    check(await give.isDisabled(), `${size}: no answer goes before one is chosen`)
    await pg1.getByRole('radio', { name: 'New to us' }).click()
    await pg1.getByRole('checkbox', { name: /I spoke to them/ }).click()
    await fine('a tip')
    await give.click()
    await pg1.getByRole('dialog').waitFor()
    await fine('the answer')
    await q('UPDATE "user" SET two_factor_enabled = false WHERE email = $1', [adminEmail])
    await pg1.getByRole('dialog').getByRole('button', { name: 'Give this answer' }).click()
    await pg1.getByRole('dialog').getByText(/Two-step/i).first().waitFor()
    await withTwoStep(db, adminEmail, async () => {
      await pg1.getByRole('dialog').getByRole('button', { name: 'Give this answer' }).click()
      await pg1.getByText('What it earned').waitFor()
    })
    check((await tipOf(`Seen ${size} ${s}`)).verdict === 'new', `${size}: refused without two-step sign-in and said so, then answered from the page`)
    await fine('a tip answered')
    await pg1.goto(`${H}/admin/82brands/system/atlas/${t.atlas_entry_id}`, { waitUntil: 'networkidle' })
    await ctx.close()
  }
  check(!errors.length, `no errors on any page (${errors.join('; ') || 'none'})`)

  console.log('== keeping and forgetting')
  await tipFrom(KOFI, `Kofi last ${s}`)
  r = await admin('POST', '/api/admin/guests/find', { q: KOFI })
  const kofis = (await one('SELECT count(*)::int AS n FROM tip t JOIN tip_spotter p ON p.id = t.spotter_id WHERE p.contact = $1', [KOFI])).n
  check(kofis > 1 && r.json?.tips === kofis, `System → Guests and data finds a spotter by their number (${r.json?.tips})`)
  r = await withTwoStep(db, adminEmail, () => admin('POST', '/api/admin/guests/export', { q: KOFI }))
  check(r.text.includes(`Kofi canoes ${s}`), `and their copy has their tips (${r.status})`)
  r = await withTwoStep(db, adminEmail, () => admin('POST', '/api/admin/guests/forget', { q: KOFI, expect: { bookings: 0, signups: 0 } }))
  const gone = await one('SELECT s.* FROM tip_spotter s JOIN tip t ON t.spotter_id = s.id WHERE t.id = $1', [mine.id])
  check(r.status === 200 && gone.contact === null && gone.contact_hash === null && gone.forgotten_at && !(await one('SELECT 1 FROM tip t JOIN tip_spotter x ON x.id = t.spotter_id WHERE x.contact = $1', [KOFI])), `forgotten, the number is gone and the tips stay (${r.status} ${r.status === 200 ? '' : r.text.slice(0, 160)})`)
  check((await one('SELECT count(*)::int AS n FROM atlas_entry WHERE contact_phone = $1', [KOFI])).n === 0 && (await tipOf(`Kofi canoes ${s}`)).atlas_entry_id, 'nor is it in the atlas, where his own business stays')
  const lastOne = await tipOf(`Kofi last ${s}`).catch(() => null) ?? await one('SELECT * FROM tip WHERE name = $1', [`Kofi last ${s}`])
  await answer(lastOne.id, { verdict: 'new' })
  check(await brief(lastOne.id) === '', `a tip answered after that earns nobody anything (${await brief(lastOne.id) || 'nothing'})`)
  const pic = (await tipOf(KENTE)).photo_id
  await q(`UPDATE tip SET judged_at = now() - interval '31 days' WHERE id = $1`, [t.id])
  await runJob(db, boss, 'tips.retention')
  check(pic && (await tipOf(KENTE)).photo_id === null, 'a photo goes 30 days after its answer')
  const copy = await waitFor(async () => (await q(`SELECT state FROM pgboss.job WHERE name = 'field.photo-copies' AND data->'ids' ? $1 AND state = 'completed'`, [pic])).length, Boolean, { ceilingMs: 60_000 })
  check(copy, 'and its stored copy with it')
  check((await one('SELECT contact FROM tip_spotter WHERE id = $1', [t.spotter_id])).contact === AMA, 'a spotter we heard from lately is kept')
  await setTips({ monthPesewas: 0 })
  const never = await tipFrom(AMA, `Never fits ${s}`)
  await answer(never.id, { verdict: 'new' })
  const stuck = await brief(never.id)
  await q(`UPDATE tip SET received_at = now() - interval '26 months', judged_at = now() - interval '25 months' WHERE spotter_id = $1`, [t.spotter_id])
  await q(`UPDATE tip_reward SET earned_at = now() - interval '25 months', given_on = CASE WHEN given_on IS NULL THEN NULL ELSE current_date - 760 END WHERE spotter_id = $1`, [t.spotter_id])
  await q(`UPDATE tip_spotter SET created_at = now() - interval '26 months' WHERE id = $1`, [t.spotter_id])
  await runJob(db, boss, 'tips.retention')
  check((await one('SELECT contact FROM tip_spotter WHERE id = $1', [t.spotter_id])).contact === null, 'and one quiet for two years isn\'t')
  check(stuck === 'new 2000 waiting size' && await brief(never.id) === 'new 2000 lapsed', `nor is a number kept for a reward that waits for ever (${stuck}, then ${await brief(never.id)})`)

  // The partner's own pages have its address in theirs, which this run's letters are part of
  const out = readFileSync(LOG, 'utf8').slice(logFrom).replaceAll(`/api/partner/tips-partner-${s}/`, '/api/partner/…/')
  const all = await q('SELECT a::text AS x FROM activity_event a WHERE at >= $1', [started])
  const secret = [...PEOPLE, BUSINESS, OTHER].flatMap(p => [p, p.slice(4)]).concat(s, TOKEN, card.code)
  check(out.length > 100 && !secret.some(w => out.includes(w)), `no number, name, word or code in the server's log (${secret.filter(w => out.includes(w)).length} found)`)
  check(all.length > 20 && !all.some(e => secret.some(w => e.x.includes(w))), 'nor in an event')
}
catch (e) {
  failures.push(String(e))
  console.error(e)
}
finally {
  await browser?.close().catch(() => {})
  await boss.stop({ graceful: false }).catch(() => {})
  server.kill()
  await exited
  closeSync(log)
  for (const x of [meta, arkesel]) x.close()
  const undo = async (what, sql, params = []) => { await q(sql, params).catch(e => console.error(`left ${what}: ${e.message}`)) }
  const spotters = (await q('SELECT DISTINCT spotter_id AS id FROM tip WHERE name LIKE $1', [`%${s}`])).map(x => x.id)
  const cards = (await q('SELECT gift_card_id AS id FROM tip_reward WHERE spotter_id = ANY($1) AND gift_card_id IS NOT NULL', [spotters])).map(x => x.id)
  const payouts = (await q('SELECT DISTINCT payout_id AS id FROM tip_reward WHERE spotter_id = ANY($1) AND payout_id IS NOT NULL', [spotters])).map(x => x.id)
  await undo('rewards', 'DELETE FROM tip_reward WHERE spotter_id = ANY($1)', [spotters])
  await undo('payouts', 'DELETE FROM payout WHERE id = ANY($1)', [payouts])
  await undo('card entries', 'DELETE FROM gift_card_entry WHERE gift_card_id = ANY($1)', [cards])
  await undo('cards', 'DELETE FROM gift_card WHERE id = ANY($1)', [cards])
  await undo('tips', 'DELETE FROM tip WHERE spotter_id = ANY($1)', [spotters])
  await undo('spotters', 'DELETE FROM tip_spotter WHERE id = ANY($1)', [spotters])
  await undo('affiliates', 'DELETE FROM affiliate WHERE id = ANY($1)', [made.affiliates])
  await undo('prospects', 'DELETE FROM field_prospect WHERE id = ANY($1)', [made.prospects])
  await undo('areas', 'DELETE FROM field_area WHERE id = ANY($1)', [made.areas])
  await undo('atlas entries', 'UPDATE atlas_entry SET merged_into = NULL, merged_how = NULL WHERE name LIKE $1', [`%${s}`])
  await undo('atlas entries', 'DELETE FROM atlas_entry WHERE name LIKE $1', [`%${s}`])
  await undo('bookings', 'DELETE FROM payment WHERE booking_id = ANY($1)', [made.bookings])
  await undo('booking lines', 'DELETE FROM booking_line WHERE booking_id = ANY($1)', [made.bookings])
  await undo('payers', 'DELETE FROM booking_payer WHERE booking_id = ANY($1)', [made.bookings])
  await undo('bookings', 'DELETE FROM booking WHERE id = ANY($1)', [made.bookings])
  await undo('products', 'DELETE FROM product WHERE id = ANY($1)', [made.products])
  await undo('the partner', 'DELETE FROM organization WHERE id = ANY($1)', [made.orgs])
  await undo('people', 'DELETE FROM "user" WHERE id = ANY($1)', [made.users])
  await undo('chats', 'DELETE FROM whatsapp_chat WHERE contact = ANY($1)', [PEOPLE])
  await undo('notices', 'DELETE FROM whatsapp_event WHERE event_key LIKE $1', [`wamid.in-${s}-%`])
  await undo('stops', `DELETE FROM whatsapp_stop WHERE stopped_at >= $1`, [started])
  await undo('messages', `DELETE FROM message_log WHERE kind IN ('tip_news', 'tip_late') AND created_at >= $1`, [started])
  await undo('measures', `DELETE FROM rule_measure WHERE measure IN ('tip_verdict_days', 'tip_bad_share')`)
  await undo('settings', `DELETE FROM platform_setting WHERE key IN ('rules.tips', 'rules.r25', 'rules.scout-pay')`)
  for (const x of before) await undo('settings', 'INSERT INTO platform_setting (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [x.key, JSON.stringify(x.value)])
  await undo('settings history', 'DELETE FROM setting_change WHERE reason = $1', [`Tips check ${s}`])
  await db.end()
}
if (failures.length) { console.error(`\n${failures.length} FAILED:\n${failures.join('\n')}`); process.exit(1) }
console.log('\nAll tip checks passed')
