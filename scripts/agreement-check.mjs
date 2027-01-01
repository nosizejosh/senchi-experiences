#!/usr/bin/env node
/**
 * The partner agreement signed on a phone (#1105, D505, D506), against a
 * running server and its database, with a stand-in for the SMS company:
 *
 * - off, no link, no code, no signature; the switch needs two-step sign-in;
 * - a link only for a scout's own partner, with a whole pack, a number of
 *   their own, and the scout's number known; one of our numbers is refused;
 * - the code goes to the partner's number alone, one a minute, so many a
 *   link, five tries each; every line ticked and a name typed; signed once;
 * - what changed since, a tampered link and one that ran out sign nothing;
 * - we sign after them: a sys-admin with two-step sign-in who didn't bring
 *   them, on the words shown; the PDF to both; the database refuses any
 *   change of it; only for a partner we rang on that number, with every
 *   scout's number known, and a pack nobody is changing at that moment;
 * - nothing is published before that, and paper still counts;
 * - a paper one's photo or scan (#1436): asked of a kind of partner or of one,
 *   by a sys-admin alone; the day isn't taken without it where it is, and
 *   nothing new goes on sale; the host's own file, and it stays while the day does;
 * - a cleared business takes its unsigned agreement with it, never a contract;
 * - no number, name or code in an event or the log; the three pages on a
 *   phone and a laptop, with axe, and a signature given in a browser.
 *
 * Usage: node scripts/agreement-check.mjs http://localhost:3000. The server
 * and this need NUXT_SMS_API_BASE=http://localhost:4011, NUXT_SMS_API_KEY and
 * +233240000099 on NUXT_MESSAGES_ALLOWLIST. SERVER_LOG names the server's
 * log; KEEP_SIGN=1 leaves one agreement open and signing on, its address in
 * .sign-page, for Lighthouse; SHOTS a folder for screenshots. Removes what it made. Refuses to run
 * when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, person, waitFor, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_SMS_API_BASE: smsBase, RESEND_BASE_URL: mailBase, SHOTS, SERVER_LOG } = process.env
if (!url || !adminEmails || !adminPassword || !smsBase?.startsWith('http://localhost:')) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD and NUXT_SMS_API_BASE=http://localhost:4011 must be set')
  process.exit(2)
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const { check, failures } = checker()
const sms = [], tokens = []
let smsDown = false
const texts = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    if (smsDown) { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ status: 'error', message: 'Invalid API key' })); return }
    sms.push(JSON.parse(raw)); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ status: 'success', data: [{ id: `ark-${sms.length}` }] })) })
})
// Resend's own library reads RESEND_BASE_URL: with it, and a key, on the server too, our copy by email is looked at as well
const mails = []
const mail = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => { mails.push(JSON.parse(raw)); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id: randomUUID() })) })
})
if (mailBase) await new Promise(r => mail.listen(Number(new URL(mailBase).port), r))
await new Promise(r => texts.listen(Number(new URL(smsBase).port), r))
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const adminEmail = adminEmails.split(',')[0].trim()
const API = '/api/admin/agreements'
const s = randomUUID().slice(0, 6)
const password = `Ag-${s}-Passw0rd!`
const started = new Date()
const NAME = `Agreement ${s}`
const PARTNER = '+233240000099'
const PAPER = `agreement-check ${s}.jpg`
const users = [], partners = [], productIds = [], prospects = []
let ip = 0, area, platform, browser, leftOpen, leftScout, north = 0
const admin = person(H), anon = person(H)
/** A new address each time, so the hour's limits of one address don't stop the check itself */
const from = () => `10.160.${Math.floor(++ip / 250)}.${ip % 250 + 1}`

async function someone(name, slug, role) {
  const email = `agreement-${name}-${s}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: `${NAME} ${name}`, role: 'user' })
  const u = await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])
  users.push(u.id)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $2, $3, now() FROM organization WHERE slug = $1`, [slug, u.id, role])
  const who = person(H)
  const r = await who('POST', '/api/auth/sign-in/email', { email, password }, from())
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  return { who, id: u.id, email }
}
/** A prospect with a whole pack, photos and papers with it */
async function prospect(scout, name, phone = PARTNER) {
  const id = randomUUID()
  north += 0.02
  await q(`INSERT INTO field_prospect (id, organization_id, area_id, scout_id, name, category, lat, lng, status, found_at, contact_name, contact_phone) VALUES ($1, $2, $3, $4, $5, 'water', $6, 0.4, 'agreed', now(), 'Kofi', $7)`, [id, platform, area, scout.id, `${NAME} ${name}`, 6.5 + north, phone])
  await q(`INSERT INTO field_pack (id, organization_id, prospect_id, kind, booking_mode, outing, rates, included, days, places, notice_hours, meeting_lat, meeting_lng, meeting_note, words, status, submitted_at)
    VALUES (gen_random_uuid(), $1, $2, 'experience', 'on_request', 'water', '[{"label":"Adult","pesewas":15000,"basis":"per_person"}]', '["Life jacket"]', '[0,6]', 12, 24, 6.5, 0.4, 'The blue gate', 'We go out', 'submitted', now())`, [platform, id])
  for (const kind of ['photo', 'photo', 'photo', 'photo', 'photo', 'photo', 'licence', 'insurance']) await q(`INSERT INTO field_photo (id, organization_id, prospect_id, kind) VALUES (gen_random_uuid(), $1, $2, $3)`, [platform, id, kind])
  prospects.push(id)
  return id
}
async function partnerDeal(name, basis = 'net_rate') {
  const org = randomUUID(), deal = randomUUID()
  await q(`INSERT INTO organization (id, name, slug, is_partner) VALUES ($1, $2, $3, true)`, [org, `${NAME} ${name} Ltd`, `agreement-${name}-${s}`])
  partners.push(org)
  await q(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis, commission_percent) SELECT $1, id, $2, $3, $4 FROM organization WHERE slug = 'senchi'`, [deal, org, basis, basis === 'commission' ? 20 : null])
  await q(`INSERT INTO partner_profile (id, organization_id, partner_type) VALUES (gen_random_uuid(), $1, 'cruise')`, [org])
  return { org, deal }
}
/** A draft ready for sale but for its agreement; from a pack, when there is one */
async function draft(d, name, pack) {
  const id = randomUUID()
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, rate_is_estimate, tested_on)
    SELECT $1, id, $2, $3, $4, 'experience', $5, 'per_person', 15000, 20000, 'on_request', 'draft', true, true, false, current_date FROM organization WHERE slug = 'senchi'`, [id, d.org, d.deal, `agreement-${name}-${s}`, `${NAME} ${name}`])
  productIds.push(id)
  if (pack) await q(`UPDATE field_verify SET product_id = $2, listed_at = now() WHERE id = (SELECT id FROM field_verify WHERE prospect_id = $1 ORDER BY sent_at DESC LIMIT 1)`, [pack, id])
  return id
}
const publish = async (id) => { const r = await admin('PATCH', `/api/host/senchi/products/${id}`, { status: 'published', reason: 'agreement-check', seenAt: (await admin('GET', `/api/host/senchi/products/${id}`)).json.product.updatedAt }); return { status: r.status, why: (r.json?.data?.blockers ?? []).join(' | ') || (r.json?.statusMessage ?? '') } }
const scoutApi = id => `/api/scout/82brands/prospects/${id}/agreement`
const rules = async () => (await admin('GET', '/api/admin/rules/agreements')).json
const put = async (settings) => { const now = await rules(); return admin('PUT', '/api/admin/rules/agreements', { settings: { ...now.settings, ...settings }, reason: 'agreement-check', basedOn: now.updatedAt }) }
const make = async (scout, id) => { const r = await scout.who('POST', scoutApi(id)); return { ...r, token: tokens[tokens.push(r.json?.link?.replace('/sign/', '')) - 1] } }
const rung = (id, phone = PARTNER) => q('UPDATE field_verify SET called_at = now(), called_phone = $2 WHERE prospect_id = $1', [id, phone])
const row = id => one('SELECT * FROM partner_agreement WHERE prospect_id = $1 ORDER BY created_at DESC LIMIT 1', [id])
const code = async (token) => { const r = await anon('POST', `/api/agreement/${token}/code`, undefined, from()); return { ...r, code: r.status === 200 ? sms.at(-1).message.match(/^(\d{6}) /)?.[1] : null } }
const aMinuteOn = id => q(`UPDATE partner_agreement SET code_sent_at = code_sent_at - interval '61 seconds' WHERE prospect_id = $1`, [id])
const keysOf = async token => (await anon('GET', `/api/agreement/${token}`)).json.schedule.map(l => l.key)
const sign = (token, body) => anon('POST', `/api/agreement/${token}/sign`, { name: 'Kofi Mensah', on: 'own', ...body }, from())
try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  platform = (await one(`SELECT id FROM organization WHERE slug = '82brands'`)).id
  const me = (await one('SELECT id FROM "user" WHERE email = $1', [adminEmail])).id
  const host = await someone('host-admin', 'senchi', 'admin')
  const staff = await someone('staff', '82brands', 'admin')
  const ama = await someone('ama', '82brands', 'scout')
  const kojo = await someone('kojo', '82brands', 'scout')
  area = randomUUID()
  await q(`INSERT INTO field_area (id, organization_id, name, lat, lng, radius_metres) VALUES ($1, $2, $3, 6.5, 0.4, 50000)`, [area, platform, NAME])
  await q(`INSERT INTO field_area_scout (organization_id, area_id, user_id) VALUES ($1, $2, $3)`, [platform, area, ama.id]).catch(() => {})

  console.log('== who may')
  const some = randomUUID()
  const doors = [['GET', API], ['GET', `${API}/${some}`], ['GET', `${API}/${some}/pdf`], ['POST', `${API}/${some}/countersign`, { name: 'A B', partnershipId: some, expectHash: 'a'.repeat(64), confirm: true }], ['POST', `${API}/${some}/end`, { note: 'why not', confirm: true }], ['POST', `${API}/${some}/copy`], ['PUT', `${API}/scouts/${some}`, { phone: null }]]
  for (const [who, name, want] of [[anon, 'signed out', 401], [host.who, 'a host\'s admin', 403], [staff.who, '82Brands\' own admin', 403], [ama.who, 'a scout', 403]]) {
    const got = []
    for (const [m, p, b] of doors) got.push((await who(m, p, b)).status)
    check(got.every(x => x === want), `${name} is refused every route (${[...new Set(got)]})`)
  }
  const got = []
  for (const [m, p, b] of doors.slice(3)) got.push((await admin(m, p, b)).status)
  check(got.every(x => x === 403), `without two-step sign-in a sys-admin changes nothing (${got})`)
  check((await put({ signing: 'on' })).status === 403, 'nor switches it on')

  // Signed in before two-step sign-in is marked on: there is no app behind it to answer with
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  const screens = []
  for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1366, height: 768 }]]) {
    const as = async (email, pw) => {
      const ctx = await browser.newContext({ viewport, hasTouch: size === 'phone', isMobile: size === 'phone', serviceWorkers: 'block' })
      if (email) await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email, password: pw }, headers: { origin: H, 'x-forwarded-for': from() } })
      return ctx
    }
    screens.push({ size, office: await as(adminEmail, adminPassword), scout: await as(ama.email, password), partner: await as() })
  }

  await withTwoStep(db, adminEmail, async () => {
    console.log('== off')
    const boat = await prospect(ama, 'boat')
    r = await ama.who('GET', scoutApi(boat))
    check(r.status === 200 && r.json.open === false && !r.json.status, `the scout is offered nothing (${r.status})`)
    check((await make(ama, boat)).status === 409 && !await row(boat), 'and a link is refused')
    const paperless = await partnerDeal('paperless')
    const p0 = await draft(paperless, 'before')
    r = await publish(p0)
    check(r.status === 200, `a product goes on sale as it did before (${r.status} ${r.status === 200 ? '' : r.why})`)

    console.log('== a link')
    check((await put({ linkHours: 0 })).status === 422, 'a setting outside its bounds is refused')
    r = await put({ signing: 'on' })
    check(r.status === 200, `switched on (${r.status} ${r.text.slice(0, 80)})`)
    r = await make(ama, boat)
    check(r.status === 409 && /your own number/.test(r.text), `without the scout's own number there is none (${r.status})`)
    check((await admin('PUT', `${API}/scouts/${ama.id}`, { phone: '12' })).status === 400, 'a number that isn\'t one is refused')
    check((await admin('PUT', `${API}/scouts/${ama.id}`, { phone: '024 000 0099' })).status === 200, 'the scout\'s number is the partner\'s')
    r = await make(ama, boat)
    check(r.status === 409 && /one of our own/.test(r.text), `then there is none either (${r.status})`)
    await admin('PUT', `${API}/scouts/${ama.id}`, { phone: '024 000 0055' })
    check((await make(ama, boat)).status === 409, 'a number they had before is still theirs')
    await q('DELETE FROM scout_phone WHERE user_id = $1 AND NOT current', [ama.id])
    await admin('PUT', `${API}/scouts/${kojo.id}`, { phone: '024 000 0056' })
    check((await make(kojo, boat)).status === 404, 'another scout\'s partner isn\'t found')
    const bare = await prospect(ama, 'bare')
    await q('UPDATE field_pack SET rates = \'[]\' WHERE prospect_id = $1', [bare])
    r = await make(ama, bare)
    check(r.status === 409 && /what they charge/.test(r.text), `a pack with no price makes none (${r.status})`)
    const landline = await prospect(ama, 'landline', '+233302000001')
    check((await make(ama, landline)).status === 409, 'nor does a number no text reaches')
    let l = await make(ama, boat)
    check(l.status === 200 && /^\/sign\/[\w-]{22}\.[\w-]{43}$/.test(l.json.link), `a whole one does (${l.status})`)
    const firstLink = l.token
    l = await make(ama, boat)
    check((await anon('GET', `/api/agreement/${firstLink}`)).json.state === 'ended' && (await anon('GET', `/api/agreement/${l.token}`)).json.state === 'open', 'a new link ends the one before')

    console.log('== what the partner reads')
    r = await anon('GET', `/api/agreement/${l.token}`)
    check(r.json.party === `${NAME} boat` && r.json.schedule.some(x => x.text === 'We pay you GH₵150 a person') && r.json.body.includes('82Brands (CI)'), 'their name, our name and their price are in it')
    check(!r.text.includes('0000099') && r.json.ending === '099', 'of their number only the last three digits')
    const flipped = l.token.slice(0, -2) + (l.token.at(-2) === 'A' ? 'B' : 'A') + l.token.at(-1)
    check((await anon('GET', `/api/agreement/${flipped}`)).status === 404 && (await anon('GET', `/api/agreement/${firstLink.split('.')[0]}.${l.token.split('.')[1]}`)).status === 404, 'a link somebody changed opens nothing')
    const page = await fetch(`${H}/sign/${l.token}`).then(async x => ({ status: x.status, text: await x.text(), robots: x.headers.get('x-robots-tag') }))
    check(page.status === 200 && page.text.includes('noindex') && page.text.includes('If the guest cancels') && page.text.includes('A lawyer is reading these words'), `the page is drawn with the words, says it is a draft, and isn't indexed (${page.status})`)
    check((await fetch(`${H}/sign/copy/${l.token}`)).status === 404, 'the link to sign with opens no PDF')

    console.log('== signing')
    const ticked = await keysOf(l.token)
    check((await sign(l.token, { ticked, code: '123456' })).status === 409, 'before a code was sent nothing signs')
    smsDown = true
    r = await code(l.token)
    const none = await row(boat)
    check(r.status === 503 && none.codes_sent === 0 && !none.code_hash && (await anon('GET', `/api/agreement/${l.token}`)).json.codeSent === false, `a text that didn't go isn't one of the link's codes (${r.status})`)
    smsDown = false
    await aMinuteOn(boat)
    let n = sms.length
    let c = await code(l.token)
    check(c.status === 200 && sms.length === n + 1 && sms.at(-1).recipients.join() === '233240000099' && /^\d{6} signs your agreement with 82Brands \(CI\)\./.test(sms.at(-1).message) && sms.at(-1).message.length <= 160, `one text, to their number (${sms.at(-1)?.message.length} characters)`)
    check((await one('SELECT code_hash FROM partner_agreement WHERE prospect_id = $1 AND status = \'open\'', [boat])).code_hash !== c.code, 'the code is kept only as a hash')
    n = sms.length
    check((await code(l.token)).status === 429 && sms.length === n, 'another inside a minute is refused')
    check((await sign(l.token, { ticked: ticked.slice(1), code: c.code })).status === 422, 'a line without a tick signs nothing')
    check((await sign(l.token, { ticked, name: 'K9', code: c.code })).status === 422, 'nor does what isn\'t a name')
    const bad = c.code === '000000' ? '111111' : '000000'
    const wrong = []
    for (let i = 0; i < 6; i++) wrong.push((await sign(l.token, { ticked, code: bad })).status)
    check(wrong.join() === '422,422,422,422,422,409' && (await sign(l.token, { ticked, code: c.code })).status === 409, `five wrong tries end the code, and then the right one doesn't sign either (${wrong})`)
    await aMinuteOn(boat)
    c = await code(l.token)
    await q(`UPDATE scout_phone SET phone = $2 WHERE user_id = $1`, [kojo.id, PARTNER])
    r = await sign(l.token, { ticked, code: c.code })
    check(r.status === 409 && /one of ours/.test(r.text), `while the number is any scout's, nothing signs (${r.status})`)
    await q(`UPDATE scout_phone SET phone = '+233240000056' WHERE user_id = $1`, [kojo.id])
    await q('UPDATE scout_phone SET current = false WHERE user_id = $1', [ama.id])
    check((await sign(l.token, { ticked, code: c.code })).status === 409, 'nor while we have no number of the scout who brought them')
    await q('UPDATE scout_phone SET current = true WHERE user_id = $1', [ama.id])
    r = await Promise.all([sign(l.token, { ticked, code: c.code }), sign(l.token, { ticked, code: c.code })])
    check(r.map(x => x.status).sort().join() === '200,409', `the code signs, and two at once sign once (${r.map(x => x.status)})`)
    let a = await row(boat)
    check(a.status === 'signed' && a.signed_name === 'Kofi Mensah' && a.ticked.length === ticked.length && a.signed_on === 'own' && !a.code_hash, 'with the name, each tick and when')
    r = await anon('GET', `/api/agreement/${l.token}`)
    check(r.json.state === 'signed' && !r.json.body && !r.json.party && !r.text.includes('Kofi'), 'the link then says that it was signed, and no more')
    check((await make(ama, boat)).status === 409, 'the scout can\'t put another in its place')

    console.log('== what changed, and what ran out')
    const moved = await prospect(ama, 'moved')
    l = await make(ama, moved)
    await q(`UPDATE field_pack SET rates = '[{"label":"Adult","pesewas":16000,"basis":"per_person"}]' WHERE prospect_id = $1`, [moved])
    check((await anon('GET', `/api/agreement/${l.token}`)).json.state === 'ended' && (await code(l.token)).status === 409 && (await row(moved)).void_why === 'changed', 'a price that moved ends the link, and no code goes')
    l = await make(ama, moved)
    await q(`UPDATE partner_agreement SET opens_until = now() - interval '1 minute' WHERE prospect_id = $1 AND status = 'open'`, [moved])
    check((await anon('GET', `/api/agreement/${l.token}`)).json.state === 'late' && (await code(l.token)).status === 409, 'nor does one that ran out send any')
    l = await make(ama, moved)
    const sent = []
    for (let i = 0; i < 6; i++) { sent.push((await code(l.token)).status); await aMinuteOn(moved) }
    check(sent.join() === '200,200,200,200,200,429', `five codes a link, and no more (${sent})`)

    console.log('== nothing on sale before we have signed')
    const deal = await partnerDeal('boat')
    const product = await draft(deal, 'boat', boat)
    r = await publish(product)
    check(r.status === 422 && /we haven't/.test(r.why), `signed by them alone, it stays a draft (${r.status}: ${r.why})`)
    check((await admin('GET', `/api/host/senchi/products/${product}`)).json.blockers.some(b => /we haven't/.test(b)) && (await admin('GET', '/api/host/senchi/products')).json.products.find(x => x.id === product).blockers.some(b => /we haven't/.test(b)), 'the product\'s page and the list say why')
    const other = await draft(paperless, 'other')
    r = await publish(other)
    check(r.status === 422 && /No agreement signed by both/.test(r.why), `one with no agreement at all does too (${r.status})`)
    r = await admin('PATCH', `/api/host/senchi/products/${p0}`, { description: 'Still on sale, and saved again.' })
    check(r.status === 200, `one already on sale is left alone (${r.status})`)
    // Its day, as the partner's page writes it (#1381)
    const paperDay = signedOn => admin('PATCH', `/api/host/senchi/partners/${paperless.deal}`, { agreement: { signedOn } })
    const onFile = async () => (await one('SELECT signed_on::text AS d FROM partnership WHERE id = $1', [paperless.deal])).d
    const dayOf = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
    r = [await paperDay(dayOf(1)), await paperDay('2026-02-31')]
    check(r.map(x => x.status).join() === '422,400' && await onFile() === null, `a day still to come, or none there is, isn't taken (${r.map(x => x.status)})`)
    await q('UPDATE "user" SET two_factor_enabled = false WHERE email = $1', [adminEmail])
    r = await paperDay(dayOf(0))
    check(r.status === 403 && await onFile() === null, `nor any without two-step sign-in (${r.status})`)
    check((await admin('PATCH', `/api/host/senchi/partners/${paperless.deal}`, { agreement: { signedOn: null, guestDataDays: 30 } })).status === 200, 'the rest of the page saves without it, its day as it was')
    await q('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
    await q('UPDATE partnership SET signed_on = current_date + 1 WHERE id = $1', [paperless.deal])
    check((await publish(other)).status === 422, 'one still to come that was there before lets nothing on sale')
    r = await paperDay(dayOf(0))
    check(r.status === 200 && await onFile() === dayOf(0), `today's is taken (${r.status})`)
    r = await publish(other)
    check(r.status === 200, `the day of a paper one lets it on (${r.status} ${r.status === 200 ? '' : r.why})`)

    console.log('== a paper one that needs a photo or scan')
    const boss = await someone('boss', 'senchi', 'owner')
    const partnerPage = async (d, who = admin) => (await who('GET', `/api/host/senchi/partners/${d.deal}`)).json
    const save = (d, agreement, who = admin) => who('PATCH', `/api/host/senchi/partners/${d.deal}`, { agreement })
    const paperRules = (who, settings, reason = 'agreement-check') => admin('GET', '/api/admin/rules/paper-agreements').then(r => who('PUT', '/api/admin/rules/paper-agreements', { settings: { ...r.json.settings, ...settings }, reason, basedOn: r.json.updatedAt }))
    const setOwn = (d, answer, { was = null, who = admin, reason = 'agreement-check' } = {}) => who('PUT', `/api/host/senchi/partners/${d.deal}/paper-copy`, { own: answer, was, reason })
    const twoStep = on => q('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, on])
    const twoStepFor = (x, on) => q('UPDATE "user" SET two_factor_enabled = $2 WHERE id = $1', [x.id, on])
    const missing = async () => (await admin('GET', API)).json.copies.map(c => c.id)
    const fresh = await partnerDeal('paper')
    const newer = await draft(paperless, 'newer')
    r = await admin('GET', '/api/admin/rules/paper-agreements')
    check(r.status === 200 && Object.values(r.json.settings).every(v => v === 'no') && !(await partnerPage(fresh)).paper.needed && !(await missing()).includes(paperless.deal), 'nobody needs one to start')
    const before = await paperRules(boss.who, { copy_cruise: 'yes' })
    await twoStep(false)
    const noSecondStep = [await paperRules(admin, { copy_cruise: 'yes' }), await setOwn(fresh, 'needed')].map(x => x.status)
    await twoStep(true)
    check(before.status === 403 && noSecondStep.join() === '403,403', `a host's owner can't ask for them, nor anyone without two-step sign-in (${before.status}, ${noSecondStep})`)
    r = [await setOwn(fresh, 'needed', { who: anon }), await setOwn(fresh, 'needed', { who: boss.who }), await setOwn(fresh, 'needed', { reason: ' ' }), await setOwn(fresh, 'maybe'), await setOwn(fresh, 'needed', { was: 'not_needed' })].map(x => x.status)
    check(r.join() === '401,403,400,400,409', `one partner's answer: signed out, the host's owner, no reason, no such answer, a page from before (${r})`)
    r = await admin('PUT', `/api/host/82brands/partners/${fresh.deal}/paper-copy`, { own: 'needed', was: null, reason: 'agreement-check' })
    check(r.status === 404 && (await one('SELECT paper_copy AS c FROM partnership WHERE id = $1', [fresh.deal])).c === null, `nor is it changed from another organisation's address (${r.status})`)
    r = await paperRules(admin, { copy_cruise: 'yes' })
    check(r.status === 200 && (await partnerPage(fresh)).paper.needed && (await missing()).includes(paperless.deal), `asked of a kind, its partners need one, and who has a day and none is listed (${r.status})`)
    await put({ signing: 'off' })
    const quiet = await publish(newer)
    check(quiet.status === 200 && (await save(fresh, { signedOn: dayOf(0) })).status === 422, `with signing on a phone off nothing is held back for it, and the day is still not taken without it (${quiet.status})`)
    await q(`UPDATE product SET status = 'draft' WHERE id = $1`, [newer])
    await put({ signing: 'on' })
    r = await publish(newer)
    check(r.status === 422 && /needs a photo or scan/.test(r.why) && (await one('SELECT status FROM product WHERE id = $1', [other])).status === 'published', `a day alone lets nothing new on sale, and what is on stays (${r.status}: ${r.why})`)
    check((await save(paperless, { guestDataDays: 29 })).status === 200 && (await save(paperless, { guestDataDays: 30, signedOn: dayOf(0) })).status === 200, 'the rest of that page still saves')
    r = await save(fresh, { signedOn: dayOf(0) })
    check(r.status === 422 && /needs a photo or scan/.test(r.json.statusMessage) && !(await partnerPage(fresh)).agreement.signedOn, `the day alone isn't taken (${r.status})`)
    const photo = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.from(`JFIF agreement-check ${s}`)])
    const keep1 = async (slug) => { const form = new FormData(); form.append('file', new Blob([photo], { type: 'image/jpeg' }), PAPER); await admin.form(`/api/org/files?slug=${slug}`, form); return (await one(`SELECT f.id FROM file f JOIN organization o ON o.id = f.organization_id WHERE f.original_name = $1 AND o.slug = $2 ORDER BY f.created_at DESC LIMIT 1`, [PAPER, slug]))?.id }
    const [mine, theirs] = [await keep1('senchi'), await keep1('82brands')]
    r = [await save(fresh, { signedOn: dayOf(0), agreementFileId: theirs }), await save(fresh, { signedOn: dayOf(0), agreementFileId: randomUUID() })].map(x => x.status)
    await twoStep(false)
    r.push((await save(fresh, { agreementFileId: mine })).status)
    await twoStep(true)
    check(!!mine && !!theirs && r.join() === '400,400,403', `another organisation's file, none there is, and one without two-step sign-in aren't taken (${r})`)
    r = await save(fresh, { signedOn: dayOf(0), agreementFileId: mine })
    const now = await partnerPage(fresh, boss.who)
    check(r.status === 200 && now.agreement.signedOn === dayOf(0) && now.paper.copy?.id === mine && now.paper.exception === null, `with its photo the day is taken, and the host's owner sees it (${r.status})`)
    check((await boss.who('GET', `/api/org/files/${mine}?slug=senchi`)).status === 200, 'and opens it from Files')
    r = [await save(fresh, { agreementFileId: null }), await admin('DELETE', `/api/org/files/${mine}?slug=senchi`)]
    check(r.map(x => x.status).join() === '422,409' && (await partnerPage(fresh)).paper.copy?.id === mine, `while the day stays it can't be taken off, nor archived in Files (${r.map(x => x.status)})`)
    // Its type is the host's to put right, but not as a way out
    const typed = (d, partnerType, agreement, who = boss.who) => who('PATCH', `/api/host/senchi/partners/${d.deal}`, { ...(agreement ? { agreement } : {}), profile: { partnerType } })
    const plain = await partnerDeal('plain')
    await twoStepFor(boss, true)
    r = [await typed(plain, 'driver', { signedOn: dayOf(0) }), await typed(fresh, 'driver', { agreementFileId: null }), await typed(plain, 'driver')].map(x => x.status)
    const stands = await one('SELECT p.signed_on, f.partner_type AS kind FROM partnership p JOIN partner_profile f ON f.organization_id = p.partner_organization_id WHERE p.id = $1', [plain.deal])
    check(r.join() === '403,403,403' && !stands.signed_on && stands.kind === 'cruise' && (await partnerPage(fresh)).paper.copy?.id === mine, `a host can't step out of it by changing the type, in the same save or before it (${r})`)
    r = await typed(plain, 'driver', { signedOn: dayOf(0) }, admin)
    check(r.status === 200 && (await typed(plain, 'cook')).status === 200, `a sys-admin can, and between two that aren't asked the host can (${r.status})`)
    await q('DELETE FROM partner_profile WHERE organization_id = $1', [plain.org])
    check(!(await partnerPage(plain)).paper.needed && !(await missing()).includes(plain.deal), 'one with no type written down goes by Other, which isn\'t asked')
    check((await save(paperless, { agreementFileId: mine })).status === 200 && !(await missing()).includes(paperless.deal), 'added to a day from before, it is off the list')
    r = await publish(newer)
    check(r.status === 200, `and its new product goes on sale (${r.status} ${r.status === 200 ? '' : r.why})`)
    r = await setOwn(fresh, 'not_needed')
    check(r.status === 200 && !(await partnerPage(fresh)).paper.needed && (await partnerPage(fresh)).paper.exception.history[0]?.after === 'no copy needed' && (await save(fresh, { agreementFileId: null })).status === 200, `one partner set apart from its kind needs none (${r.status})`)
    await paperRules(admin, { copy_cruise: 'no' })
    r = await setOwn(fresh, 'needed', { was: 'not_needed' })
    check(r.status === 200 && (await missing()).includes(fresh.deal) && !(await missing()).includes(paperless.deal), 'or needs one when its kind doesn\'t')
    check((await setOwn(fresh, null, { was: 'needed' })).status === 200 && !(await missing()).includes(fresh.deal), 'and goes by its kind again')
    r = [await save(paperless, { signedOn: null, agreementFileId: null }), await admin('DELETE', `/api/org/files/${mine}?slug=senchi`)].map(x => x.status)
    check(r.join() === '200,200', `the day and its copy come off together, and then Files archives it (${r})`)
    await save(paperless, { signedOn: dayOf(0) })
    const said = (await q(`SELECT coalesce(facts::text, '') || coalesce(change::text, '') AS t FROM activity_event WHERE subject_id = $1 AND action IN ('partner.update', 'partner.paper_copy_changed')`, [fresh.deal])).map(e => e.t)
    check(said.some(t => t.includes(mine)) && said.some(t => /copyNeeded/.test(t) && /"after": ?false/.test(t)) && !said.some(t => t.includes('agreement-check')) && (await q(`SELECT change::text AS t FROM activity_event WHERE subject_id = $1 AND action = 'partner.update'`, [plain.deal])).some(e => /cruise/.test(e.t) && /driver/.test(e.t)), 'which copy, which answer and which type are in the event log, no name or reason in it')

    console.log('== we sign')
    r = await admin('GET', `${API}/${a.id}`)
    const words = r.json
    check(words.intact && !words.changed && words.mayCountersign && words.phone === PARTNER && words.alsoAt.includes(`${NAME} moved`), 'the page has the words, the number, and who else it is down for')
    const ours = (over = {}) => admin('POST', `${API}/${a.id}/countersign`, { name: 'Josh Test', partnershipId: deal.deal, expectHash: words.textHash, confirm: true, ...over })
    check((await ours({ expectHash: 'b'.repeat(64) })).status === 409, 'other words than the ones shown are refused')
    check((await ours({ name: '1' })).status === 422 && (await ours({ confirm: undefined })).status === 400, 'so is no name, and what nobody confirmed')
    const share = await partnerDeal('share', 'commission')
    r = await ours()
    check(r.status === 409 && /haven't rung them/.test(r.text), `and one nobody rang (${r.status})`)
    await rung(boat, '+233240000077')
    check((await ours()).status === 409, 'or rang on another number')
    await rung(boat)
    await q('UPDATE scout_phone SET current = false WHERE user_id = $1', [kojo.id])
    r = await ours()
    check(r.status === 409 && r.text.includes(`${NAME} kojo`), `nobody signs while any scout's number is missing (${r.status})`)
    await q('UPDATE scout_phone SET current = true WHERE user_id = $1', [kojo.id])
    check((await ours({ partnershipId: share.deal })).status === 409, 'a partner paid by commission is refused')
    check((await ours({ partnershipId: paperless.deal })).status === 409, 'so is another partner than its product\'s')
    await q(`UPDATE partnership SET guest_data_days = 60 WHERE id = $1`, [deal.deal])
    r = await ours()
    check(r.status === 409 && /guests' details/.test(r.text), `and one whose terms in Catalogue aren't these words' (${r.status})`)
    await q(`UPDATE partnership SET guest_data_days = 30 WHERE id = $1`, [deal.deal])
    await q('UPDATE field_prospect SET scout_id = $2 WHERE id = $1', [boat, me])
    check((await ours()).status === 403, 'whoever brought them can\'t sign')
    await q('UPDATE field_prospect SET scout_id = $2 WHERE id = $1', [boat, ama.id])
    await q('UPDATE field_pack SET places = 13 WHERE prospect_id = $1', [boat])
    r = await ours()
    check(r.status === 409 && /the pack/.test(r.text), `nor anyone, once the pack isn't what they signed (${r.status})`)
    await q('UPDATE field_pack SET places = 12 WHERE prospect_id = $1', [boat])
    // A price being saved this moment: we wait for it, and see it
    const held = new pg.Client({ connectionString: url })
    await held.connect()
    await held.query('BEGIN')
    await held.query('SELECT 1 FROM field_prospect WHERE id = $1 FOR UPDATE', [boat])
    await held.query('UPDATE field_pack SET places = 14 WHERE prospect_id = $1', [boat])
    const waiting = ours()
    // The database itself says that somebody waits for that row
    const stuck = await waitFor(async () => Number((await one(`SELECT count(*) AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ILIKE '%field_prospect%'`)).n), x => x > 0, { ceilingMs: 8_000 })
    await held.query('COMMIT')
    await held.end()
    r = await waiting
    check(stuck > 0 && r.status === 409 && /the pack/.test(r.text), `a pack being changed is waited for, and seen (${r.status})`)
    await q('UPDATE field_pack SET places = 12 WHERE prospect_id = $1', [boat])
    n = sms.length
    r = await Promise.all([ours(), ours()])
    check(r.map(x => x.status).sort().join() === '200,409', `signed, once (${r.map(x => x.status)})`)
    const done = r.find(x => x.status === 200).json
    // Without a key here nothing goes by email, and the page says so
    if (mailBase) check(done.us === 'sent' && mails.length === 1 && [mails[0].to].flat().join() === adminEmail && Buffer.from(mails[0].attachments[0].content, 'base64').toString('latin1').includes('Josh Test'), `ours goes by email to whoever signed, with the PDF on it (${done.us})`)
    else check(done.us === 'not_sent', `with no email set up, it says ours didn't go (${done.us})`)
    check(done.partner === 'sent' && sms.length === n + 1 && sms.at(-1).recipients.join() === '233240000099', `their copy goes to their number (${done.partner}; ours by email: ${done.us})`)
    a = await row(boat)
    check(a.status === 'countersigned' && a.partnership_id === deal.deal && a.copy_status === 'sent' && !(await one('SELECT signed_on FROM partnership WHERE id = $1', [deal.deal])).signed_on, 'and it isn\'t written down as a paper one')
    const link = sms.at(-1).message.match(/https?:\/\/\S+/)[0]
    const pdf = await fetch(link).then(async x => ({ status: x.status, type: x.headers.get('content-type'), text: await x.text() }))
    check(pdf.status === 200 && pdf.type === 'application/pdf' && pdf.text.startsWith('%PDF') && pdf.text.includes('Kofi Mensah') && pdf.text.includes('Josh Test') && pdf.text.includes(a.text_hash) && !pdf.text.includes('0000099'), `the link opens the PDF, with both names and the fingerprint (${pdf.status})`)
    check((await admin('GET', `${API}/${a.id}/pdf`)).text.startsWith('%PDF'), 'ours is on the page')
    await q('UPDATE field_pack SET places = 20 WHERE prospect_id = $1', [boat])
    r = await publish(product)
    const asked = (await ama.who('GET', scoutApi(boat))).json
    check(r.status === 422 && /changed since both signed/.test(r.why) && asked.moved === true && !asked.problem, `terms that changed since aren't sold (${r.status})`)
    l = await make(ama, boat)
    check(l.status === 200 && /hasn't signed/.test((await publish(product)).why), 'they are signed again, beside the one on record')
    const again = await row(boat)
    check((await admin('POST', `${API}/${again.id}/end`, { note: 'agreement-check', confirm: true })).status === 200 && !(await admin('GET', `${API}/${again.id}/pdf`)).text.includes('[x]') && (await admin('GET', `${API}/${again.id}/pdf`)).text.includes('never in force'), 'one nobody signed has no ticks in its PDF, and says it ended')
    await q('UPDATE field_pack SET places = 12 WHERE prospect_id = $1', [boat])
    r = await publish(await draft(deal, 'by-hand'))
    check(r.status === 422 && /No agreement signed by both/.test(r.why), `another product of the same partner isn't in that schedule, so it stays a draft (${r.status})`)
    // What the product pays them is what they signed (#1381)
    const price = async (pesewas, more = {}) => { const r = await admin('PATCH', `/api/host/senchi/products/${product}`, { netRatePesewas: pesewas, reason: 'agreement-check', seenAt: (await admin('GET', `/api/host/senchi/products/${product}`)).json.product.updatedAt, ...more }); return { status: r.status, why: (r.json?.data?.blockers ?? []).join(' | ') || (r.json?.statusMessage ?? '') } }
    check((await price(14_000)).status === 200, 'a draft\'s rate can be anything')
    r = await publish(product)
    check(r.status === 422 && /isn't what the partner signed, which is GH₵150 a person/.test(r.why), `but it doesn't go on sale at another than the signed one (${r.status}: ${r.why})`)
    check((await admin('GET', `/api/host/senchi/products/${product}`)).json.blockers.some(b => /GH₵150 a person/.test(b)) && (await admin('GET', '/api/host/senchi/products')).json.products.find(x => x.id === product).blockers.some(b => /GH₵150 a person/.test(b)), 'the product\'s page and the list say so')
    check((await price(15_000)).status === 200, 'put back')
    // Its partner moved to commission: the old net rate is still on it, and isn't what we'd pay
    await q(`UPDATE partnership SET rate_basis = 'commission', commission_percent = 20 WHERE id = $1`, [deal.deal])
    check((await price(15_000, { publicPricePesewas: 10_000 })).status === 200, 'a public price below what they signed')
    r = await publish(product)
    check(r.status === 422 && /isn't what the partner signed/.test(r.why) && (await one('SELECT status FROM product WHERE id = $1', [product])).status === 'draft', `nor while its partner is on commission, which nobody signed (${r.status}: ${r.why})`)
    await q(`UPDATE partnership SET rate_basis = 'net_rate', commission_percent = null WHERE id = $1`, [deal.deal])
    check((await price(15_000, { publicPricePesewas: null })).status === 200, 'and back to a net rate')
    r = await publish(product)
    check(r.status === 200, `now it goes on sale (${r.status} ${r.status === 200 ? '' : r.why})`)
    r = await price(14_000)
    check(r.status === 422 && /GH₵150 a person/.test(r.why), `on sale, its rate can't be moved off the signed one either (${r.status}: ${r.why})`)
    check((await admin('PATCH', `/api/host/senchi/products/${product}`, { description: 'Still on sale, and saved again.' })).status === 200, 'anything else about it can be saved')
    const basis = await admin('PATCH', `/api/host/senchi/partners/${deal.deal}`, { agreement: { rateBasis: 'commission', commissionPercent: 20 } })
    check(basis.status === 422 && /They signed the price we pay for what is on sale/.test(basis.json?.statusMessage) && (await one('SELECT rate_basis AS b FROM partnership WHERE id = $1', [deal.deal])).b === 'net_rate', `nor does how we pay them change under it (${basis.status}: ${basis.json?.statusMessage})`)
    // They sign a new price: until we have too, the old one holds; then the new one does
    await q(`UPDATE field_pack SET rates = '[{"label":"Adult","pesewas":17000,"basis":"per_person"}]' WHERE prospect_id = $1`, [boat])
    l = await make(ama, boat)
    check((await price(17_000)).status === 422, 'a new price nobody has signed isn\'t taken')
    const keys = await keysOf(l.token)
    await aMinuteOn(boat)
    c = await code(l.token)
    check((await sign(l.token, { ticked: keys, code: c.code })).status === 200 && (await price(17_000)).status === 422, 'nor one only they have signed')
    const next = (await admin('GET', `${API}/${(await row(boat)).id}`)).json
    check((await admin('POST', `${API}/${(await row(boat)).id}/countersign`, { name: 'Josh Test', partnershipId: deal.deal, expectHash: next.textHash, confirm: true })).status === 200, 'both sign it')
    r = await price(17_000)
    check(r.status === 200, `then it is (${r.status} ${r.status === 200 ? '' : r.why})`)
    await q(`UPDATE field_pack SET rates = '[{"label":"Adult","pesewas":15000,"basis":"per_person"}]' WHERE prospect_id = $1`, [boat])

    console.log('== it never changes')
    const second0 = await prospect(ama, 'nobody')
    const refused = async (sql, params) => db.query(sql, params).then(() => null, e => e.message)
    for (const [what, sql] of [['its words', 'body = body || \'x\''], ['its price', 'schedule = \'[]\''], ['their name', 'signed_name = \'Ama\''], ['our name', 'countersigned_name = \'Ama\''], ['its state', 'status = \'void\', void_why = \'office\', void_at = now(), countersigned_at = null, countersigned_name = null'], ['its fingerprint', 'text_hash = repeat(\'a\', 64)'], ['who we are in it', 'seller = \'Another\''], ['whose it is', `prospect_id = '${second0}'`]]) check(!!await refused(`UPDATE partner_agreement SET ${sql} WHERE id = $1`, [a.id]), `the database refuses a change of ${what}`)
    check(/kept/.test(await refused('DELETE FROM partner_agreement WHERE id = $1', [a.id]) ?? ''), 'and to delete it')
    check((await admin('POST', `${API}/${a.id}/end`, { note: 'a try', confirm: true })).status === 409, 'the page can\'t end it either')

    console.log('== ended, and switched off')
    const second = await prospect(ama, 'second')
    const own = await make(ama, second)
    const c2 = await code(own.token)
    r = await ama.who('POST', `/api/agreement/${own.token}/sign`, { name: 'Kofi Mensah', ticked: await keysOf(own.token), code: c2.code, on: 'own' }, from())
    let b = await row(second)
    check(r.status === 200 && b.signed_on === 'scout', `signed in as a scout, it is the scout's phone whatever the page says (${b.signed_on})`)
    const p2 = await draft(await partnerDeal('second'), 'second', second)
    check((await put({ signing: 'off' })).status === 200, 'off')
    check((await publish(p2)).status === 422, 'off, a product whose agreement waits for us still stays a draft')
    check((await admin('POST', `${API}/${b.id}/countersign`, { name: 'Josh Test', partnershipId: deal.deal, expectHash: b.text_hash, confirm: true })).status === 409, 'and nobody signs')
    l = await one('SELECT id FROM partner_agreement WHERE prospect_id = $1 AND status = \'open\'', [moved])
    check(!!l && (await ama.who('GET', scoutApi(moved))).json.link === null, 'nor is a link offered')
    r = await admin('POST', `${API}/${b.id}/end`, { note: 'agreement-check: they changed their mind, ring 024 000 0099', confirm: true })
    b = await row(second)
    check(r.status === 200 && b.void_why === 'office' && b.signed_name === 'Kofi Mensah', `one we haven't signed can be ended, and stays on record (${r.status})`)
    await put({ signing: 'on' })

    console.log('== a business that asks to be cleared')
    r = await admin('POST', `/api/admin/scouts/prospects/${moved}/clear`, { expectName: `${NAME} moved` })
    check(r.status === 200 && Number((await one('SELECT count(*) AS n FROM partner_agreement WHERE party = $1', [`${NAME} moved`])).n) === 0, `takes its unsigned agreements with it (${r.status})`)
    r = await admin('POST', `/api/admin/scouts/prospects/${boat}/clear`, { expectName: `${NAME} boat` })
    const kept = await one('SELECT prospect_id, status FROM partner_agreement WHERE id = $1', [a.id])
    check(r.status === 200 && kept.status === 'countersigned' && kept.prospect_id === null && (await fetch(link)).status === 200, `never the contract, and their copy still opens (${r.status})`)

    console.log('== the pages')
    const errors = []
    const dayNow = new Date().toISOString().slice(0, 10)
    for (const { size, office, scout, partner } of screens) {
      const looksFine = async (tab, what, whole = false) => {
        await tab.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running'))
        const { violations } = await new AxeBuilder({ page: tab }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
        const wide = await tab.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        check(!violations.length && wide <= 0, `${size}, ${what}: no axe problems, nothing wider than the screen${violations.map(v => ` (${v.id}: ${v.nodes[0]?.target?.join(' ')})`).join('')}${wide > 0 ? ` (${wide}px)` : ''}`)
        if (SHOTS) await tab.screenshot({ path: `${SHOTS}/${size}-${what.replace(/\W+/g, '-')}.png`, fullPage: whole })
      }
      const watch = async (ctx) => { const tab = await ctx.newPage(); tab.on('pageerror', x => errors.push(`${size}: ${x.message}`)); return tab }
      const name = `${size}-shop`
      const id = await prospect(ama, name)
      await rung(id)
      await partnerDeal(name)
      let tab = await watch(scout)
      await tab.goto(`${H}/scout/82brands`, { waitUntil: 'networkidle' })
      await tab.getByRole('button', { name: new RegExp(`${NAME} ${name}`) }).first().click()
      await tab.getByRole('button', { name: `Open it for ${NAME} ${name}` }).click()
      const here = tab.getByRole('link', { name: 'Sign on this phone' })
      await here.waitFor()
      await looksFine(tab, 'the scout s page', true)
      const href = await here.getAttribute('href')
      tab = await watch(partner)
      await tab.goto(`${H}${href}`, { waitUntil: 'networkidle' })
      await looksFine(tab, 'the agreement', true)
      await tab.getByRole('button', { name: 'Text me a code' }).click()
      await tab.getByText(/lines still have no tick/).waitFor()
      check(await tab.evaluate(() => document.activeElement?.type === 'checkbox'), `${size}: without the ticks it says so, and goes to the first`)
      for (const box of await tab.getByRole('checkbox').all()) await box.check()
      await tab.getByLabel('Your full name').fill('Ama Serwaa')
      await tab.getByRole('button', { name: 'Text me a code' }).click()
      await tab.getByLabel(/The six numbers/).fill('000000' === sms.at(-1).message.slice(0, 6) ? '111111' : '000000')
      await tab.getByRole('button', { name: 'Sign it' }).click()
      await tab.getByText(/That code isn't right/).waitFor()
      await looksFine(tab, 'a wrong code')
      await tab.getByLabel(/The six numbers/).fill(sms.at(-1).message.slice(0, 6))
      await tab.getByRole('button', { name: 'Sign it' }).click()
      await tab.getByRole('heading', { name: 'You have signed' }).waitFor()
      check((await row(id)).signed_on === 'scout', `${size}: signed in the browser, on the scout's phone`)
      await looksFine(tab, 'signed')
      tab = await watch(office)
      await tab.goto(`${H}/admin/82brands/system/agreements`, { waitUntil: 'networkidle' })
      await looksFine(tab, 'the office', true)
      await tab.getByRole('button', { name: `Read and sign: ${NAME} ${name}` }).click()
      const signIt = tab.getByRole('button', { name: 'Sign it', exact: true })
      await signIt.waitFor()
      check(await signIt.isDisabled(), `${size}: nothing is signed for us by one tap`)
      await looksFine(tab, 'reading and signing')
      await tab.getByText('Choose the partner').click()
      await tab.getByRole('option', { name: new RegExp(`${NAME} ${name} Ltd`) }).click()
      await tab.getByLabel('Your full name').fill('Josh Test')
      await tab.getByRole('checkbox', { name: /I have read it/ }).click()
      await signIt.click()
      await tab.getByText(/Signed by both\. Their copy/).first().waitFor()
      check((await row(id)).status === 'countersigned', `${size}: we signed it from the page`)
      // A partner whose paper agreement needs a copy: its page, the picture added there, and the list
      const paper = await partnerDeal(`${size}-paper`)
      await q(`UPDATE partnership SET paper_copy = 'needed' WHERE id = $1`, [paper.deal])
      await tab.goto(`${H}/admin/senchi/catalogue/partners/${paper.deal}`, { waitUntil: 'networkidle' })
      await tab.getByLabel('Signed on').fill(dayNow)
      await tab.getByText('This partner needs one before the day can be saved.').waitFor()
      await tab.getByText('Signed on', { exact: true }).scrollIntoViewIfNeeded()
      await looksFine(tab, 'a paper agreement with no copy')
      await tab.getByLabel('Choose a photo or scan of the agreement').setInputFiles({ name: PAPER, mimeType: 'image/jpeg', buffer: Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.from(`JFIF ${size} ${s}`)]) })
      await tab.getByRole('link', { name: 'Open it' }).waitFor()
      await tab.getByRole('button', { name: 'Save', exact: true }).click()
      const was = await waitFor(() => one('SELECT signed_on::text AS d, agreement_file_id AS f FROM partnership WHERE id = $1', [paper.deal]), x => !!x.d)
      check(was.d === dayNow && !!was.f, `${size}: the day and its photo are saved from the page`)
      await looksFine(tab, 'a paper agreement with its copy', true)
      await q('UPDATE partnership SET agreement_file_id = NULL WHERE id = $1', [paper.deal])
      await tab.goto(`${H}/admin/82brands/system/agreements`, { waitUntil: 'networkidle' })
      check(await tab.getByRole('list', { name: 'Paper agreements with no copy' }).getByRole('link', { name: new RegExp(`${NAME} ${size}-paper`) }).count() === 1, `${size}: System → Agreements lists who needs one`)
      await tab.getByRole('heading', { name: 'Paper agreements with no copy' }).scrollIntoViewIfNeeded()
      await looksFine(tab, 'who has no copy')
      await tab.getByRole('heading', { name: 'Paper agreements that need a copy' }).scrollIntoViewIfNeeded()
      await looksFine(tab, 'which ones need a copy')
      for (const ctx of [office, scout, partner]) await ctx.close()
    }
    if (process.env.KEEP_SIGN) {
      leftOpen = await prospect(ama, 'kept')
      leftScout = ama.id
      const k = await make(ama, leftOpen)
      check(k.status === 200, `one left open for Lighthouse (${k.status})`)
      writeFileSync('.sign-page', k.json.link)
    }
    check(!errors.length, `no errors on any page (${errors.join('; ') || 'none'})`)
  })

  console.log('== what is written down')
  const whys = (await q(`SELECT facts->>'why' AS why, facts->>'was' AS was FROM activity_event WHERE action = 'agreement.ended' AND at >= $1`, [started])).map(e => `${e.why ?? ''}:${e.was ?? ''}`)
  check(['replaced:open', 'changed:open', ':signed'].every(x => whys.includes(x)), `why each one ended is there (${[...new Set(whys)]})`)
  const events = await q(`SELECT action, facts::text AS facts, level FROM activity_event WHERE action LIKE 'agreement.%' AND at >= $1`, [started])
  check(['opened', 'code_sent', 'code_wrong', 'refused', 'signed', 'countersigned', 'copy_sent', 'ended', 'scout_number'].every(x => events.some(e => e.action === `agreement.${x}`)), `each thing done is an event (${[...new Set(events.map(e => e.action))].length})`)
  check(events.every(e => e.level === 'platform') && !events.some(e => /24 ?000|Kofi|Josh|Agreement /.test(e.facts ?? '')), 'for sys-admins alone, with no name or number in it')
  const typed = await q(`SELECT w.reason FROM activity_words w JOIN activity_event e ON e.id = w.event_id WHERE e.action = 'agreement.ended' AND e.at >= $1`, [started])
  check(typed.length > 0 && !typed.some(w => /0099/.test(w.reason ?? '')), 'nor in the words beside it')
  if (SERVER_LOG) {
    const log = readFileSync(SERVER_LOG, 'utf8')
    check(!log.includes(NAME) && !log.includes('240000099') && !log.includes('Kofi Mensah') && !sms.some(m => log.includes(m.message.slice(0, 6))), 'nor in the server\'s log, and no code')
    check(log.includes('/sign/…') && tokens.filter(Boolean).every(t => !log.includes(t)) && !/\/sign\/copy\/[\w-]/.test(log), 'and no link that opens one')
  }
}
catch (e) {
  failures.push(String(e))
  console.error(e)
}
finally {
  await browser?.close().catch(() => {})
  const keep = leftOpen
  const gone = async (sql, params) => q(sql, params).catch(e => console.error(`left behind: ${e.message}`))
  await gone('ALTER TABLE partner_agreement DISABLE TRIGGER partner_agreement_fixed')
  await gone('DELETE FROM partner_agreement WHERE party LIKE $1 AND ($2::uuid IS NULL OR prospect_id IS DISTINCT FROM $2)', [`${NAME}%`, keep || null])
  await gone('ALTER TABLE partner_agreement ENABLE TRIGGER partner_agreement_fixed')
  // Left for Lighthouse: its business, its area and its scout stay with it, and signing stays on
  if (keep) { prospects.splice(prospects.indexOf(keep), 1); users.splice(users.indexOf(leftScout), 1) }
  await gone('DELETE FROM scout_pay_line WHERE prospect_id = ANY($1)', [prospects])
  await gone('DELETE FROM field_prospect WHERE id = ANY($1)', [prospects])
  if (area && !keep) { await gone('DELETE FROM field_area_scout WHERE area_id = $1', [area]); await gone('DELETE FROM field_area WHERE id = $1', [area]) }
  await gone('DELETE FROM atlas_entry WHERE name LIKE $1', [`${NAME}%`])
  await gone('DELETE FROM product WHERE id = ANY($1)', [productIds])
  await gone(`DELETE FROM setting_change WHERE key IN (SELECT 'partnership.paper_copy@' || id FROM partnership WHERE partner_organization_id = ANY($1))`, [partners])
  await gone('DELETE FROM partnership WHERE partner_organization_id = ANY($1)', [partners])
  for (const f of await q('SELECT path FROM file WHERE original_name = $1', [PAPER])) rmSync(join(process.env.NUXT_LOCAL_UPLOAD_DIR ?? './uploads', f.path), { force: true })
  await gone('DELETE FROM file WHERE original_name = $1', [PAPER])
  await gone(`DELETE FROM platform_setting WHERE key = 'rules.paper-agreements'`)
  await gone(`DELETE FROM setting_change WHERE key = 'rules.paper-agreements'`)
  await gone('DELETE FROM organization WHERE id = ANY($1)', [partners])
  if (!keep) {
    await gone(`DELETE FROM platform_setting WHERE key = 'rules.agreements'`)
    await gone(`DELETE FROM setting_change WHERE key = 'rules.agreements'`)
  }
  await gone('DELETE FROM "user" WHERE id = ANY($1)', [users])
  texts.close()
  mail.close()
  await db.end()
}
console.log(failures.length ? `\n${failures.length} FAILED` : '\nAll agreement checks passed')
process.exit(failures.length ? 1 : 0)
