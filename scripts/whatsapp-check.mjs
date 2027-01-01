#!/usr/bin/env node
/**
 * WhatsApp end to end (#43, #507, #61, D299 to D302), with stand-ins for
 * Meta's Cloud API, Paystack, Arkesel and the model. Starts its own copy of
 * the production build with WhatsApp on: no other server may run on this
 * database, since its jobs would take messages and send them by SMS.
 *
 * - the webhook: Meta's set-up call, and nothing without its signature;
 * - a payment: the receipt, "we have your booking" and the partner's ask go
 *   by WhatsApp as templates, with no text beside them;
 * - the partner's Yes from their own number confirms; from another number it
 *   does nothing; a repeat is handled once; a No asks why, asks again, then
 *   cancels and refunds in full;
 * - a message Meta says wasn't delivered, or refuses, goes as one text;
 * - weather news (a warning, a move's answer, a change's step) goes once and is
 *   then left alone, not looked at again every minute (#817);
 * - STOP, START, and a number that isn't on the allowlist (held); a STOP from
 *   somebody who hides their number, kept for the number we wrote to (#1350);
 *   their chat under Meta's id, in their copy and gone when they're forgotten (#1393);
 * - the reminders, the balance, the partner's day-before and How was it?, whose
 *   button opens the stars; never after a funeral (#885) or with nothing to rate;
 * - a guest's chat: the concierge without contact details, the engine's
 *   price, a voice note, a person after two misses, Today, Inbox, the reply;
 * - partners' Yes and No to a move and a change for the weather, only to the
 *   ask they were sent, and no late text once answered (#715);
 * - a shared plan's code: the second by text, and in no table or log;
 * - a split bill: a payer reached by WhatsApp alone gets the first reminder once
 *   and the last one, and an organiser's Remind keeps its gap; one abroad who
 *   isn't on WhatsApp is said to be out of reach, never "sent" (#830);
 * - an occasion that opens: only after the wait, only those who asked before,
 *   not after a STOP or being forgotten, once, and never while something in
 *   it is off sale;
 * - alerts to the team's own phone, once each;
 * - System: the templates, and two-step sign-in to send them to Meta;
 * - no number, word or token in the log, the audit rows or the notices kept.
 *
 * Usage: SERVER_LOG=server.log NODE_ENV=test node scripts/whatsapp-check.mjs
 * Needs the smoke test's environment and the catalogue seeds. Removes what it made.
 */
import { spawn } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, fakePaystack, handled, inDays, notify, person, sleep, wakeWorker, withTwoStep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { sameDayFor } from './lib/new-day.mjs'
import { TEMPLATE_NAMES } from '../layers/messaging/shared/utils/templates.ts'
import { siteBrand } from '../layers/themes/shared/utils/siteBrand.ts'
import { clearEvents, readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
// The smoke test's own address: its server must be stopped first (see above)
const H = 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD')
  process.exit(2)
}

if (await fetch(`${H}/api/health`).catch(() => null)) {
  console.error('Stop the server on port 3000 first: its jobs would send these messages by SMS')
  process.exit(2)
}

const { check, failures } = checker()
const LOG = process.env.SERVER_LOG ?? '/tmp/whatsapp-check.log'
const logFrom = (() => { try { return readFileSync(LOG, 'utf8').length } catch { return 0 } })()
const PHONE_ID = '100200300400500'
const TOKEN = 'ci-whatsapp-access-token'
const SECRET = 'ci-whatsapp-app-secret'
const VERIFY = 'ci-whatsapp-verify-token-0123'
const GUEST = '+233240000091'
const GUEST_REFUSED = '+233240000092'
const GUEST_STOP = '+233240000093'
const GUEST_CHAT = '+233240000094'
const PARTNER = '+233205550191'
const STRANGER = '+233205550192'
const HELD = '+233240000095'
const TEAM = '+233240000096'
const WAITING = '+233240000097'
const CODE_PHONE = '+233240000098'
/* Abroad, so no text can reach it */
const ABROAD = '+447700900195'
/* Somebody with a username (#1350): the number we write to, and the ids Meta may know them by, as long as Meta's own */
const HIDDEN = '+233240000099'
const ID_ONE = 'GH.13491208655302741918'
const ID_TWO = 'GH.13491208655302741919'
const ID_GONE = 'GH.13491208655302741920'
const GONE = '+233240000090'
const suffix = randomUUID().slice(0, 6)

/* Meta: every call kept; a number can be made to refuse */
const wa = []
const listed = {}
const refuse = new Map([[GUEST_REFUSED.slice(1), { code: 131026, message: 'Message undeliverable' }]])
/* Templates Meta says to slow down on */
const busy = new Map()
/* Run while Meta is still answering the next message of this template: something changes under a send */
const during = new Map()
const meta = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', async () => {
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)) }
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: { code: 190, message: 'Bad token' } })
    if (req.url.includes('/message_templates')) {
      if (req.method === 'GET') return send(200, { data: Object.entries(listed).map(([name, status]) => ({ name, status })) })
      listed[JSON.parse(raw).name] = 'PENDING'
      return send(200, { id: '1', status: 'PENDING' })
    }
    const body = JSON.parse(raw)
    const no = refuse.get(body.to) ?? busy.get(body.template?.name)
    if (no) return send(400, { error: no })
    const id = `wamid.${suffix}${wa.length}`
    wa.push({ id, path: req.url, ...body })
    const about = body.template?.name ?? (body.text?.body.startsWith('Hello, I\'m an AI') ? 'hello' : undefined)
    const change = during.get(about)
    during.delete(about)
    await change?.()
    send(200, { messages: [{ id }] })
  })
})
await new Promise(r => meta.listen(4014, '127.0.0.1', r))
/* Arkesel */
const sms = []
/* Numbers Arkesel refuses, with a 400 and its reason */
const noText = new Set()
const arkesel = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => { if (noText.has(JSON.parse(raw).recipients[0])) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ status: 'error', message: 'Refused' })) } sms.push(JSON.parse(raw)); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ status: 'success', data: [{ id: `ark-${sms.length}` }] })) })
})
await new Promise(r => arkesel.listen(4011, '127.0.0.1', r))
/* The model: scripted on the guest's last words */
const ASK = `test-wa-ask-${suffix}`
const INSTANT = `test-wa-now-${suffix}`
const INDOORS = `test-wa-in-${suffix}`
const OCCASION = `wa-occasion-${suffix}`
const asked = []
const model = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    asked.push(raw)
    const body = JSON.parse(raw)
    const send = content => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ content, usage: { input_tokens: 100, output_tokens: 20 } })) }
    const last = body.messages.at(-1)
    if (Array.isArray(last?.content) && last.content[0]?.type === 'tool_result') {
      const out = JSON.parse(last.content[0].content)
      if (out.noted) return send([{ type: 'text', text: 'Which day did you mean?' }])
      if (out.linkShown) return send([{ type: 'text', text: `That day is ${out.plan.total}. The link is here:` }])
      return send([{ type: 'text', text: 'Something else.' }])
    }
    const said = typeof last?.content === 'string' ? last.content : ''
    if (said.includes('how much')) return send([{ type: 'tool_use', id: 't1', name: 'plan_link', input: { occasion: 'lake-day-out', date: inDays(33), guests: 3, stops: [INSTANT] } }])
    if (said.includes('blurgh')) return send([{ type: 'tool_use', id: 't2', name: 'not_understood', input: {} }])
    return send([{ type: 'text', text: 'Happy to help.' }])
  })
})
await new Promise(r => model.listen(4013, '127.0.0.1', r))
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)

const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
boss.on('error', () => {})
let ticking
const log = openSync(LOG, 'a')
const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: {
    ...process.env, NODE_ENV: 'production', PORT: '3000', NUXT_APP_URL: H, NUXT_MESSAGES_LIVE: 'false',
    NUXT_MESSAGES_ALLOWLIST: [GUEST, GUEST_REFUSED, GUEST_STOP, GUEST_CHAT, PARTNER, STRANGER, TEAM, WAITING, CODE_PHONE, ABROAD, HIDDEN, GONE].join(','),
    NUXT_ATTENTION_PHONES: TEAM, NUXT_PUBLIC_BOOKING_OPEN: 'true', NUXT_GROUP_JOIN_CODE: 'true',
    NUXT_SMS_PROVIDER: 'arkesel', NUXT_SMS_API_KEY: 'ci-sms-dummy', NUXT_SMS_SENDER_ID: 'SenchiCI', NUXT_SMS_API_BASE: 'http://localhost:4011',
    NUXT_CONCIERGE_ENABLED: 'true', NUXT_CONCIERGE_API_KEY: 'ci-concierge-dummy', NUXT_CONCIERGE_API_BASE: 'http://localhost:4013', NUXT_CONCIERGE_WHATSAPP_ENABLED: 'true',
    NUXT_WHATSAPP_ENABLED: 'true', NUXT_WHATSAPP_ACCESS_TOKEN: TOKEN, NUXT_WHATSAPP_PHONE_NUMBER_ID: PHONE_ID, NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID: '900800700600', NUXT_WHATSAPP_APP_SECRET: SECRET,
    NUXT_WHATSAPP_VERIFY_TOKEN: VERIFY, NUXT_WHATSAPP_API_BASE: 'http://localhost:4014'
  },
  stdio: ['ignore', log, log]
})
const exited = new Promise(resolve => server.once('exit', resolve))

const admin = person(H)
let ip = 0
const codes = new Set()
const eventKeys = []
const made = { orgs: [], products: [], users: [], groups: [], talks: [] }
const waitFor = async (what, ms = 90_000) => {
  const until = Date.now() + ms
  for (;;) {
    const v = await what()
    if (v || Date.now() > until) return v
    await sleep(500)
  }
}
/*
 * The stand-ins keep a message before they answer it, and the server writes down how
 * it went only after the answer (#976). So a line that reads the ledger or the booking
 * waits for what it reads, not for the message.
 */
const logged1 = (code, kind, ready) => waitFor(async () => ready((await logs(code, kind))[0] ?? {}), 30_000)
async function hook(value, secret = SECRET) {
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, ...value } }] }] })
  const r = await fetch(`${H}/api/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}` }, body: raw })
  return r.status
}
const now = () => String(Math.floor(Date.now() / 1000))
const message = (from, m, id = `wamid.in.${randomUUID()}`) => ({ messages: [{ from: from.slice(1), from_user_id: `GH.${from.slice(-9)}`, id, timestamp: now(), ...m }] })
const says = (from, body) => hook(message(from, { type: 'text', text: { body } }))
const taps = (from, payload, id) => hook(message(from, { type: 'button', button: { payload, text: 'x' } }, id))
const picks = (from, id) => hook(message(from, { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: 'x' } } }))
const status = (m, s, errors) => hook({ statuses: [{ id: m.id, status: s, timestamp: now(), recipient_id: m.to, biz_opaque_callback_data: m.biz_opaque_callback_data, ...(errors ? { errors } : {}) }] })
const sent = (to, name) => wa.filter(m => m.to === to.slice(1) && (!name || m.template?.name === name))
const allValues = m => m.template.components.find(c => c.type === 'body')?.parameters.map(p => p.text) ?? []
/** A message's own values: the platform's name is one of them in every template but the code (D355) */
const BRAND = siteBrand().name
const values = m => allValues(m).filter(v => v !== BRAND)
const button = (m, i) => m.template.components.filter(c => c.type === 'button')[i]?.parameters[0]
const texts = to => sms.filter(m => m.recipients[0] === to.slice(1))
const lastText = to => sent(to).filter(m => m.type === 'text').at(-1)?.text.body ?? ''

async function book(phone, stops, date = inDays(30), theme = 'anniversary-or-birthday') {
  const r = await admin('POST', '/api/bookings', { theme, date, guests: 3, stops, idempotencyKey: randomUUID(), contact: { name: `Wa Guest ${suffix}`, phone }, acceptTerms: true }, `10.90.0.${++ip}`)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  codes.add(r.json.code)
  return r.json
}
async function pay(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.91.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
}
const row = async code => (await db.query(`SELECT * FROM booking WHERE code = $1`, [code])).rows[0]
const lineOf = async code => (await db.query(`SELECT l.* FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY l.sort_order`, [code])).rows[0]
const logs = async (code, kind) => (await db.query(`SELECT m.* FROM message_log m JOIN booking b ON b.id = m.booking_id WHERE b.code = $1 AND m.kind = $2 ORDER BY m.channel`, [code, kind])).rows

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${H}/api/health`)).ok) break } catch { /* starting */ }
    await sleep(500)
  }
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  const partnerId = randomUUID()
  const otherId = randomUUID()
  made.orgs.push(partnerId, otherId)
  const pship = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_partner, joined_as) VALUES ($1, $2, $3, true, 'partner'), ($4, $5, $6, true, 'partner')`, [partnerId, `Wa partner ${suffix}`, `wa-partner-${suffix}`, otherId, `Wa other ${suffix}`, `wa-other-${suffix}`])
  await db.query(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES ($1, $2, $3, 'net_rate')`, [pship, host, partnerId])
  await db.query(`INSERT INTO partner_profile (id, organization_id, partner_type, whatsapp_contact) VALUES (gen_random_uuid(), $1, 'restaurant', $2), (gen_random_uuid(), $3, 'restaurant', $4)`, [partnerId, PARTNER, otherId, STRANGER])
  for (const [slug, mode, name] of [[ASK, 'on_request', 'Wa check lunch'], [INSTANT, 'instant', 'Wa check boat'], [INDOORS, 'instant', 'Wa check class']]) {
    const id = (await db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, meeting_point)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', 20000, 26300, $6, 'published', true, true, current_date, 'the jetty') RETURNING id`, [host, partnerId, pship, slug, name, mode])).rows[0].id
    made.products.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{12:30}', 40, current_date)`, [host, id])
  }
  // The partner has a login, so weather asks go to it and not to the host's staff
  const partnerUser = randomUUID()
  made.users.push(partnerUser)
  await db.query(`INSERT INTO "user" (id, name, email, email_verified) VALUES ($1, 'Wa partner owner', $2, true)`, [partnerUser, `wa-partner-${suffix}@example.com`])
  await db.query(`INSERT INTO member (id, organization_id, user_id, role) VALUES (gen_random_uuid(), $1, $2, 'owner')`, [partnerId, partnerUser])
  await db.query(`UPDATE product SET outdoors = (slug = $1), weather_rain_mm = 2, weather_wind_kmh = 30, duration_minutes = 60 WHERE slug = ANY($2)`, [INSTANT, [INSTANT, INDOORS]])
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)

  // The minute's jobs, asked for every few seconds so the check doesn't wait for the clock (CI minutes, D68)
  await boss.start()
  ticking = setInterval(() => {
    for (const q of ['whatsapp.sweep', 'bookings.partner-timeouts', 'occasions.opened']) boss.send(q, {}).catch(() => {})
  }, 3000)

  // A busy two hours: more bookings' events than one run sends. Those already dealt with must never hide a new one
  await db.query(`INSERT INTO activity_event (id, level, kind, actor_kind, action, booking_id, booking_code, at) SELECT gen_random_uuid(), 'platform', 'booking', 'system', 'booking.confirmed', gen_random_uuid(), 'AAWA-' || n, now() - interval '5 minutes' FROM generate_series(1, 210) n`)

  console.log('== the webhook answers Meta only')
  let g = await fetch(`${H}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=12345`)
  check(g.status === 200 && await g.text() === '12345', `Meta's set-up call gets its challenge back (got ${g.status})`)
  g = await fetch(`${H}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345`)
  check(g.status === 403, `a wrong verify token → 403 (got ${g.status})`)
  check(await hook(message(PARTNER, { type: 'text', text: { body: 'x' } }), 'not-the-secret') === 401, 'a notice signed with another secret → 401')
  g = await fetch(`${H}/api/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  check(g.status === 401, `an unsigned notice → 401 (got ${g.status})`)

  console.log('== a paid booking: the receipt, the wait and the partner\'s ask, by WhatsApp')
  const b1 = await book(GUEST, [ASK])
  await pay(b1)
  const receipt = await waitFor(() => sent(GUEST, 'payment_receipt')[0])
  check(!!receipt && values(receipt)[1] === b1.code && /^GH₵/.test(values(receipt)[0]) && button(receipt, 0)?.text.startsWith(`${b1.code}?token=`), `the receipt is the approved template with the amount, code and link (${receipt ? values(receipt).slice(0, 2) : 'none'})`)
  const ask = await waitFor(() => sent(PARTNER, 'partner_ask')[0])
  const line1 = await lineOf(b1.code)
  check(!!ask && button(ask, 0)?.payload === `ask:yes:${line1.id}` && button(ask, 1)?.payload === `ask:no:${line1.id}` && button(ask, 2)?.text === `wa-partner-${suffix}/partner`, 'the partner is asked, with Yes, No and their page')
  check(!!ask && values(ask).some(v => v.includes('GH₵600.00')) && !JSON.stringify(ask).includes(`Wa Guest ${suffix}`) && !JSON.stringify(ask).includes('240000091'), 'what they\'re paid, and nothing about the guest')
  const waitMsg = await waitFor(() => sent(GUEST, 'booking_received')[0])
  check(!!waitMsg && values(waitMsg)[4].includes('a partner is confirming your day'), 'the guest hears a partner is confirming')
  check(texts(GUEST).length === 0 && texts(PARTNER).length === 0, `no text beside them (got ${texts(GUEST).length}, ${texts(PARTNER).length})`)
  await logged1(b1.code, 'payment_receipt', m => m.status === 'sent')
  let l = await logs(b1.code, 'payment_receipt')
  check(l.length === 1 && l[0].status === 'sent' && l[0].provider_id === receipt?.id && !!l[0].cover_text, 'the log has it once, with the text kept until it is delivered')
  await status(receipt, 'delivered')
  await waitFor(async () => (await logs(b1.code, 'payment_receipt'))[0].status === 'delivered', 15_000)
  await status(receipt, 'sent')
  await sleep(2500)
  l = await logs(b1.code, 'payment_receipt')
  check(l[0].status === 'delivered' && l[0].cover_text === null && !!l[0].delivered_at, `delivered: the kept words are gone, and a late "sent" doesn't put it back (${l[0].status})`)

  console.log('== Yes: only from the partner\'s own number, once')
  await taps(STRANGER, `ask:yes:${line1.id}`)
  await waitFor(() => lastText(STRANGER), 15_000)
  check((await row(b1.code)).status === 'awaiting_partner' && lastText(STRANGER).includes('Please answer on your bookings page'), 'another partner\'s Yes changes nothing')
  await taps(GUEST, `ask:yes:${line1.id}`)
  await sleep(3000)
  check((await row(b1.code)).status === 'awaiting_partner', 'the guest\'s own tap changes nothing')
  const yesId = `wamid.in.yes.${suffix}`
  await taps(PARTNER, `ask:yes:${line1.id}`, yesId)
  await waitFor(async () => (await row(b1.code)).status === 'confirmed', 20_000)
  await waitFor(() => lastText(PARTNER).startsWith('Thank you.'), 10_000)
  const answered = await lineOf(b1.code)
  check((await row(b1.code)).status === 'confirmed' && answered.status === 'accepted' && answered.answered_by === null, 'the partner\'s Yes confirms the booking')
  check(lastText(PARTNER).startsWith('Thank you. Wa check lunch'), 'and is thanked')
  const audit = (await db.query(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'booking.line_accepted'`, [b1.code])).rows
  check(audit.length === 1 && JSON.parse(audit[0].details).through === 'whatsapp', `the history says it came through WhatsApp (${audit[0]?.details})`)
  const before = sent(PARTNER).length
  await taps(PARTNER, `ask:yes:${line1.id}`, yesId)
  await sleep(3000)
  check(sent(PARTNER).length === before, 'the same notice again from Meta is handled once')
  await taps(PARTNER, `ask:yes:${line1.id}`)
  await waitFor(() => lastText(PARTNER).includes('already answered'), 15_000)
  check(lastText(PARTNER).includes('already answered'), 'a second tap says it was already answered')
  const confirmed = await waitFor(() => sent(GUEST, 'booking_confirmed')[0])
  check(!!confirmed && values(confirmed)[3] === 'Meet at 12:15 at the jetty.' && values(confirmed)[4] === b1.code, `the guest hears they're booked, and where to meet (${confirmed ? values(confirmed)[3] : 'none'})`)

  console.log('== No: a reason, a second tap, then the full refund')
  const b2 = await book(GUEST, [ASK], inDays(31))
  await pay(b2)
  const line2 = await lineOf(b2.code)
  await waitFor(() => sent(PARTNER, 'partner_ask').length === 2)
  await taps(PARTNER, `ask:no:${line2.id}`)
  const why = await waitFor(() => sent(PARTNER).find(m => m.interactive?.type === 'list'), 15_000)
  check(why?.interactive.action.sections[0].rows.length === 4 && (await row(b2.code)).status === 'awaiting_partner', 'No asks why; nothing is cancelled yet')
  await picks(PARTNER, `ask:reason:${line2.id}:full`)
  const sure = await waitFor(() => sent(PARTNER).find(m => m.interactive?.type === 'button'), 15_000)
  check(!!sure && sure.interactive.body.text.includes('refunded in full') && (await row(b2.code)).status === 'awaiting_partner', 'the reason asks again, saying what a no does')
  await picks(PARTNER, `ask:keep:${line2.id}`)
  await waitFor(() => sent(PARTNER).at(-1).interactive?.body.text.startsWith('Nothing changed.'), 15_000)
  check((await row(b2.code)).status === 'awaiting_partner', 'Go back changes nothing')
  await picks(PARTNER, `ask:confirm:${line2.id}:full`)
  await waitFor(async () => (await row(b2.code)).status === 'cancelled', 20_000)
  const no = await lineOf(b2.code)
  const refunds = (await db.query(`SELECT r.amount_pesewas, p.amount_pesewas AS paid FROM payment_refund r JOIN payment p ON p.id = r.payment_id JOIN booking b ON b.id = r.booking_id WHERE b.code = $1`, [b2.code])).rows
  const sorry = await waitFor(() => sent(GUEST, 'booking_cancelled')[0])
  check(!!sorry && values(sorry)[0] === b2.code, 'and the guest is told it can\'t go ahead')
  check((await row(b2.code)).cancel_reason === 'partner_declined' && no.partner_reason === 'full' && refunds.length === 1 && refunds[0].amount_pesewas === refunds[0].paid, `Say no cancels and refunds in full, with the reason kept (${no.partner_reason}, ${refunds[0]?.amount_pesewas} of ${refunds[0]?.paid})`)

  console.log('== not delivered, or refused: one text instead')
  const second = sent(GUEST, 'payment_receipt')[1]
  await status(second, 'failed', [{ code: 131026, title: 'Message undeliverable' }])
  await waitFor(() => texts(GUEST).length, 15_000)
  await status(second, 'failed', [{ code: 131026, title: 'Message undeliverable' }])
  await sleep(2500)
  check(texts(GUEST).length === 1 && texts(GUEST)[0].message.includes(b2.code) && !texts(GUEST)[0].message.includes('₵'), `Meta says it wasn't delivered: one text, in plain characters (got ${texts(GUEST).length})`)
  await logged1(b2.code, 'payment_receipt', m => m.cover === 'sent')
  l = await logs(b2.code, 'payment_receipt')
  check(l[0].status === 'failed' && l[0].error_code === 131026 && l[0].cover === 'sent' && l[0].cover_text === null, `the log says why and that a text covered it (${l[0].status}, ${l[0].cover})`)
  const b3 = await book(GUEST_REFUSED, [INSTANT], inDays(32))
  await pay(b3)
  await waitFor(() => texts(GUEST_REFUSED).length >= 2)
  await logged1(b3.code, 'payment_receipt', m => m.cover === 'sent')
  l = await logs(b3.code, 'payment_receipt')
  check(sent(GUEST_REFUSED).length === 0 && l[0]?.status === 'failed' && l[0].cover === 'sent' && texts(GUEST_REFUSED).filter(t => t.message.includes('paid for')).length === 1, `a number that isn't on WhatsApp gets the receipt by text (${l[0]?.cover})`)
  check(texts(GUEST_REFUSED).some(t => t.message.includes('you\'re booked')), 'and "you\'re booked" by text')
  const fresh = await waitFor(() => sent(PARTNER, 'partner_booking').find(m => values(m)[4] === b3.code))
  check(!!fresh, 'the partner hears of an instant booking')

  console.log('== accepted by Meta but never delivered: the ask is texted before its time runs out')
  const b6 = await book(GUEST, [ASK], inDays(36))
  await pay(b6)
  await waitFor(() => sent(PARTNER, 'partner_ask').length === 3)
  // The email has a row of its own since #1007
  const askOnWhatsApp = async () => (await logs(b6.code, 'partner_ask')).find(x => x.template)
  const texted = () => texts(PARTNER).filter(t => t.message.includes('waiting') || t.message.includes('answer by') || t.message.includes('Answer by'))
  await waitFor(async () => (await askOnWhatsApp())?.status === 'sent', 10_000)
  const beforeText = texts(PARTNER).length
  await db.query(`UPDATE message_log SET sent_at = now() - interval '31 minutes' WHERE kind = 'partner_ask' AND channel = 'whatsapp' AND subject = $1`, [(await lineOf(b6.code)).id])
  await waitFor(() => texts(PARTNER).length > beforeText)
  await waitFor(async () => (await askOnWhatsApp())?.cover === 'sent', 30_000)
  const covered = await askOnWhatsApp()
  check(texts(PARTNER).length === beforeText + 1 && covered.cover === 'sent' && covered.cover_text === null, `one text to the partner (${texts(PARTNER).length - beforeText}, ${covered.cover})`)
  check(texted().length <= 1 && !(await logs(b6.code, 'payment_receipt'))[0].cover, 'and none yet for a receipt, which can wait')

  console.log('== weather news by WhatsApp is handled once, not looked at again every minute (#817)')
  {
    const WX = `test-wa-wx-${suffix}`
    const id = (await db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, duration_minutes, lat, lng, outdoors, weather_rain_mm)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Wa check cruise', 'per_person', 20000, 26300, 'instant', 'published', true, true, current_date, 60, 6.2546, 0.0839, true, 2) RETURNING id`, [host, partnerId, pship, WX])).rows[0].id
    made.products.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{12:30,15:00}', 40, current_date)`, [host, id])
    const day = inDays(3)
    const met = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ properties: { timeseries: Array.from({ length: 24 }, (_, h) => ({ time: `${day}T${String(h).padStart(2, '0')}:00:00Z`, data: { instant: { details: { wind_speed: 3, air_temperature: 30 } }, next_1_hours: { details: { precipitation_amount: 4.2 } } } })) } }))
    })
    await new Promise(r => met.listen(Number(new URL(process.env.NUXT_WEATHER_API_BASE).port), '127.0.0.1', r))
    try {
      const w = await book(GUEST_CHAT, [WX], day)
      await pay(w)
      const news = () => sent(GUEST_CHAT, 'weather_update')
      const logged = words => readFileSync(LOG, 'utf8').slice(logFrom).split('\n').filter(x => x.includes(words)).length
      const checked = async () => (await lineOf(w.code)).weather?.checkedAt
      await waitFor(async () => (await row(w.code)).status === 'confirmed', 15_000)
      await boss.send('booking.weather', {})
      await waitFor(() => news().length === 1, 30_000)
      // Noted on the stop once Meta has answered: asked to look again before that, the job takes it up again
      await waitFor(async () => (await lineOf(w.code)).weather_told?.whatsapp === 'sent', 30_000)
      const line = await lineOf(w.code)
      check(news().length === 1 && values(news()[0])[0] === w.code, `the warning goes by WhatsApp (${news().length})`)
      // A day later the forecast is looked at again: they have had the warning
      const first = await checked()
      await db.query(`UPDATE booking_line SET weather = weather || '{"checkedAt":"2020-01-01T00:00:00.000Z"}' WHERE id = $1`, [line.id])
      await boss.send('booking.weather', {})
      await waitFor(async () => !['2020-01-01T00:00:00.000Z', first].includes(await checked()), 30_000)
      await sleep(1000)
      check(news().length === 1 && logged(`weather_alert for ${w.code}`) === 1, `looked at again, the warning isn't handled a second time (handled ${logged(`weather_alert for ${w.code}`)} times)`)

      // The date changes while Meta is still answering: the late word belongs to the old day, and must not stop the new day's warning
      await db.query(`UPDATE booking_line SET start_time = '15:00', weather_told = NULL, weather = weather || '{"checkedAt":"2020-01-01T00:00:00.000Z"}' WHERE id = $1`, [line.id])
      // With an email too, which goes after WhatsApp: it mustn't be noted either
      await db.query(`UPDATE booking SET contact_email = 'wa-check@example.com' WHERE code = $1`, [w.code])
      let movedMeanwhile = false
      during.set('weather_update', async () => {
        await db.query(`UPDATE booking_line SET start_time = '12:30', weather_told = NULL WHERE id = $1`, [line.id])
        movedMeanwhile = true
      })
      await boss.send('booking.weather', {})
      await waitFor(() => logged(`weather_alert for ${w.code}`) === 2, 30_000)
      const late = (await lineOf(w.code)).weather_told
      check(movedMeanwhile && late === null, `a warning still on its way when the stop moves isn't noted on its new time (${JSON.stringify(late)})`)
      await db.query(`UPDATE booking SET contact_email = NULL WHERE code = $1`, [w.code])
      await db.query(`UPDATE booking_line SET weather_told = '{"whatsapp":"sent"}' WHERE id = $1`, [line.id])

      r = await admin('POST', `/api/bookings/${w.code}/weather`, { token: w.token, product: WX, day: 0, to: '15:00' }, `10.92.1.${++ip}`)
      if (r.status !== 200) throw new Error(`asking for the move returned ${r.status}: ${r.text.slice(0, 160)}`)
      r = await admin('POST', `/api/host/senchi/bookings/${w.code}/lines/${WX}/move`, { answer: 'no', day: 0 })
      check(r.status === 200, `the partner's no to a move is recorded (got ${r.status})`)
      // A text the provider refused on an earlier run: once WhatsApp has it there is nothing left to try
      await db.query(`UPDATE booking_line SET move_answer_told = '{"sms":"failed"}' WHERE id = $1 AND move_answer_told IS NULL`, [line.id])
      await db.query(`INSERT INTO weather_change (id, organization_id, booking_id, line_id, kind, status, from_date, from_time, to_date, to_time, to_day, quantity, added_pesewas, difference_pesewas, total_before_pesewas, total_after_pesewas, priced, suppliers, events, told, notified_at)
        SELECT gen_random_uuid(), l.organization_id, l.booking_id, l.id, 'next_day', 'ended', l.on_date, '12:30', l.on_date + 1, '12:30', 1, 3, 78900, 0, 78900, 78900, '{}', '[]', $2, '{"asked":{"sms":"failed"}}', now() FROM booking_line l WHERE l.id = $1`, [line.id, JSON.stringify([{ key: 'asked', kind: 'asked', at: new Date().toISOString() }])])
      await waitFor(() => news().length === 4, 30_000)
      // Several of the minute's runs later
      await sleep(12_000)
      const answers = logged(`guest told a move's answer ${w.code}`)
      const steps = logged(`weather change ${w.code} asked`)
      check(news().length === 4, `the answer and the change's step go by WhatsApp, once each (${news().length - 2})`)
      check(answers === 1, `the partner's answer is handled once, not every minute (handled ${answers} times)`)
      check(steps === 1, `the change's step is handled once, not every minute (handled ${steps} times)`)
      const after = await lineOf(w.code)
      const told = (await db.query(`SELECT told FROM weather_change WHERE line_id = $1`, [line.id])).rows[0]?.told
      check([after.weather_told, after.move_answer_told, told?.asked].every(x => JSON.stringify(x) === '{"whatsapp":"sent"}'), `each keeps that WhatsApp has it (${JSON.stringify([after.weather_told, after.move_answer_told, told?.asked])})`)
      // The guest has the outcome, but the server stopped before its suppliers were told: they still are, once
      await db.query(`UPDATE weather_change SET events = events || $2::jsonb, told = told || '{"ended":{"whatsapp":"sent"}}' WHERE line_id = $1`, [line.id, JSON.stringify([{ key: 'ended', kind: 'ended', at: new Date().toISOString() }])])
      const suppliersTold = async () => (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'partner.change_told' AND target_id = $1`, [w.code])).rows[0].n
      await waitFor(suppliersTold, 15_000)
      await sleep(4000)
      check(await suppliersTold() === 1 && news().length === 4, `the suppliers of a change that ended are told once, though the guest already was (${await suppliersTold()})`)
      check(texts(GUEST_CHAT).length === 0, `and no text beside them (${texts(GUEST_CHAT).length})`)

      // The stop is a public hunt that goes ahead (#1338): told once by WhatsApp, and by text only while that is still true
      const [hunt] = (await db.query(`INSERT INTO hunt_ticket (id, organization_id, product_id, on_date, starts, ends, least, most, decide_at, if_short, rules, status, sold_then, decided_at)
        SELECT gen_random_uuid(), l.organization_id, l.product_id, l.on_date, '12:30', '14:00', 2, 10, now() - interval '1 minute', 'refund', '{"openHours":1}', 'going', 2, now() FROM booking_line l WHERE l.id = $1 RETURNING id`, [line.id])).rows
      await db.query(`UPDATE booking SET created_at = created_at - interval '1 hour' WHERE code = $1`, [w.code])
      const huntNews = () => sent(GUEST_CHAT, 'hunt_news')
      await boss.send('hunts.tickets', {})
      await waitFor(() => huntNews().length === 1, 30_000)
      check(huntNews().length === 1 && values(huntNews()[0])[0] === w.code && values(huntNews()[0])[1].includes(' is on: ') && texts(GUEST_CHAT).length === 0, `it's on, by WhatsApp and not by text (${huntNews().length})`)
      const covered = async () => (await db.query(`SELECT cover FROM message_log WHERE kind = 'hunt_ticket' AND subject LIKE 'on:' || $1 || ':%' AND channel = 'whatsapp'`, [hunt.id])).rows[0]?.cover
      const undelivered = () => db.query(`UPDATE message_log SET sent_at = now() - interval '31 minutes' WHERE kind = 'hunt_ticket' AND channel = 'whatsapp'`)
      await db.query(`UPDATE hunt_ticket SET status = 'refunded' WHERE id = $1`, [hunt.id])
      await undelivered()
      // Two of the minute's runs: nothing can be seen of a text that isn't sent
      await sleep(12_000)
      check(!await covered() && texts(GUEST_CHAT).length === 0, 'not delivered, and called off since: no text says it is on')
      await db.query(`UPDATE hunt_ticket SET status = 'going' WHERE id = $1`, [hunt.id])
      await waitFor(async () => (await covered()) === 'sent', 30_000)
      check(texts(GUEST_CHAT).length === 1 && texts(GUEST_CHAT)[0].message.includes('is on'), `still true: one text half an hour later (${texts(GUEST_CHAT).length})`)
      await db.query(`DELETE FROM hunt_ticket WHERE id = $1`, [hunt.id])
    }
    finally {
      met.close()
      await db.query(`DELETE FROM weather_change WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [[...codes]])
    }
  }

  console.log('== a booking they had heard of is cancelled')
  const c = await admin('GET', `/api/host/senchi/bookings/${b3.code}/cancel?why=full_refund`)
  await db.query(`UPDATE booking SET status = 'cancelled', cancel_reason = 'full_refund', cancelled_at = now() WHERE code = $1`, [b3.code])
  await db.query(`UPDATE booking_line SET status = 'cancelled' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b3.code])
  await db.query(`INSERT INTO activity_event (id, level, kind, organization_id, actor_kind, action, booking_id, booking_code, subject_type, subject_id) SELECT gen_random_uuid(), 'tenant', 'money', organization_id, 'system', 'booking.cancelled', id, code, 'booking', code FROM booking WHERE code = $1`, [b3.code])
  check(c.status === 200, `the cancel preview still answers (got ${c.status})`)
  const gone = await waitFor(() => sent(PARTNER, 'partner_cancelled')[0])
  check(!!gone && values(gone)[2] === b3.code && sent(PARTNER, 'partner_cancelled').length === 1, 'the partner is told not to expect them; the partner who said no isn\'t')

  console.log('== STOP and START, and a number not on the allowlist')
  await says(GUEST_STOP, 'Stop')
  await waitFor(() => lastText(GUEST_STOP).startsWith('Done: no more WhatsApp'), 15_000)
  check(lastText(GUEST_STOP).startsWith('Done: no more WhatsApp'), 'STOP is confirmed')
  // Meta says to slow down on this one: the partner's text covers it, and it isn't sent again when Meta is free
  busy.set('partner_booking', { code: 130429, message: 'Rate limit hit' })
  const partnerTexts = texts(PARTNER).length
  const b4 = await book(GUEST_STOP, [INSTANT], inDays(34))
  await pay(b4)
  const receiptText = () => texts(GUEST_STOP).some(t => t.message.includes('paid for'))
  await waitFor(receiptText)
  check(sent(GUEST_STOP).filter(m => m.template).length === 0 && receiptText(), 'after STOP the receipt comes by text, not WhatsApp')
  await says(GUEST_STOP, 'START')
  await waitFor(async () => !(await db.query(`SELECT 1 FROM whatsapp_stop`)).rows.length, 10_000)
  check(!(await db.query(`SELECT 1 FROM whatsapp_stop`)).rows.length, 'START turns it back on')
  await waitFor(() => texts(PARTNER).length > partnerTexts)
  const held = async () => (await logs(b4.code, 'partner_booking')).find(x => x.template)
  await waitFor(async () => (await held())?.cover === 'sent', 10_000)
  check(texts(PARTNER).length === partnerTexts + 1 && (await held())?.cover === 'sent', 'the partner\'s notice Meta held up went by text')
  busy.clear()
  await db.query(`UPDATE message_log SET updated_at = now() - interval '11 minutes' WHERE kind = 'partner_booking' AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [b4.code])
  const b5 = await book(HELD, [INSTANT], inDays(35))
  await pay(b5)
  await waitFor(async () => (await logs(b5.code, 'payment_receipt'))[0]?.status === 'held')
  check((await logs(b5.code, 'payment_receipt'))[0]?.status === 'held' && sent(HELD).length === 0 && texts(HELD).length === 0, 'a number not on the allowlist: held, and no text in its place')

  console.log('== STOP from somebody who hides their number (#1350)')
  // Meta's documented delivered notice for a message sent to a number: the number and their id together, in contacts
  const delivered = (m, userId) => hook({ contacts: [{ profile: { name: 'Pablo M.' }, wa_id: m.to, user_id: userId }], statuses: [{ id: m.id, status: 'delivered', timestamp: now(), recipient_id: m.to, recipient_user_id: userId, biz_opaque_callback_data: m.biz_opaque_callback_data }] })
  // What arrives when they write and Meta leaves the number out: their id alone
  const unseen = (userId, body) => hook({ contacts: [{ profile: { name: 'Pablo M.' }, user_id: userId }], messages: [{ from_user_id: userId, id: `wamid.in.${randomUUID()}`, timestamp: now(), type: 'text', text: { body } }] })
  const stopRows = async () => (await db.query(`SELECT count(*)::int AS n FROM whatsapp_stop`)).rows[0].n
  const templates = () => sent(HIDDEN).filter(m => m.template).length
  const paidByText = () => texts(HIDDEN).filter(t => t.message.includes('paid for')).length
  const h1 = await book(HIDDEN, [INSTANT], inDays(41))
  await pay(h1)
  const wrote = await waitFor(() => sent(HIDDEN, 'payment_receipt')[0])
  check(!!wrote, 'we write to their number')
  await delivered(wrote, ID_ONE)
  await unseen(ID_ONE, 'STOP')
  await waitFor(async () => await stopRows() === 2, 10_000)
  check(await stopRows() === 2, `a STOP with no number in it is kept for the number we wrote to as well (${await stopRows()} kept)`)
  const [wroteBefore, textedBefore] = [templates(), paidByText()]
  const h2 = await book(HIDDEN, [INSTANT], inDays(42))
  await pay(h2)
  await waitFor(() => paidByText() > textedBefore || templates() > wroteBefore, 30_000)
  check(templates() === wroteBefore && paidByText() === textedBefore + 1, `the next notice to that number isn't sent by WhatsApp: it goes by text (${templates() - wroteBefore} templates, ${paidByText() - textedBefore} texts)`)
  await unseen(ID_ONE, 'START')
  await waitFor(async () => await stopRows() === 0, 10_000)
  check(await stopRows() === 0, 'and START, with no number either, brings it back')
  // The other order: the STOP comes before we know whose number that id is, and counts once a notice says
  await unseen(ID_TWO, 'STOP')
  await waitFor(async () => await stopRows() === 1, 10_000)
  await delivered(wrote, ID_TWO)
  check(await stopRows() === 2, `a STOP under an id we then learn the number of counts for the number too (${await stopRows()} kept)`)
  // From the number itself, Meta sends their id with it: both are cleared, and both are stopped
  await hook({ messages: [{ from: HIDDEN.slice(1), from_user_id: ID_TWO, id: `wamid.in.${randomUUID()}`, timestamp: now(), type: 'text', text: { body: 'START' } }] })
  await waitFor(async () => await stopRows() === 0, 10_000)
  check(await stopRows() === 0, 'START from the number clears their id too')
  await hook({ messages: [{ from: HIDDEN.slice(1), from_user_id: ID_TWO, id: `wamid.in.${randomUUID()}`, timestamp: now(), type: 'text', text: { body: 'STOP' } }] })
  await waitFor(async () => await stopRows() === 3, 10_000)
  check(await stopRows() === 3, `STOP from the number stops both ids we know them by too (${await stopRows()} kept)`)
  await hook({ messages: [{ from: HIDDEN.slice(1), from_user_id: ID_TWO, id: `wamid.in.${randomUUID()}`, timestamp: now(), type: 'text', text: { body: 'START' } }] })
  await waitFor(async () => await stopRows() === 0, 10_000)
  const pairs = JSON.stringify((await db.query(`SELECT * FROM platform_setting WHERE key LIKE 'whatsapp.id:%'`)).rows)
  check(pairs.includes('whatsapp.id:') && !pairs.includes('240000099') && !pairs.includes('1349120865530274191'), 'what is kept to join them is two keyed hashes, no number or id')

  // What joins them goes with the rest of what is kept of a person: when they're forgotten, and with age
  const joined = async () => (await db.query(`SELECT count(*)::int AS n FROM platform_setting WHERE key LIKE 'whatsapp.id:%'`)).rows[0].n
  await hook({ messages: [{ from: GONE.slice(1), from_user_id: ID_GONE, id: `wamid.in.${randomUUID()}`, timestamp: now(), type: 'text', text: { body: 'Hello' } }] })
  const [had, admins] = [await joined(), adminEmails.split(',')[0].trim()]
  const forgot = await withTwoStep(db, admins, () => admin('POST', '/api/admin/guests/forget', { q: GONE, expect: { bookings: 0, signups: 0 } }))
  check(forgot.status === 200 && await joined() === had - 1, `forgotten, what joined their number to Meta's id goes too (${forgot.status}, ${had} then ${await joined()})`)
  // A STOP is kept for good, so what joins the two must be too: their START comes under Meta's id alone
  const goneSays = async (body) => hook({ messages: [{ from: GONE.slice(1), from_user_id: ID_GONE, id: `wamid.in.${randomUUID()}`, timestamp: now(), type: 'text', text: { body } }] })
  await goneSays('STOP')
  await waitFor(async () => await stopRows() === 2, 10_000)
  const stillJoined = await joined()
  const forgotStopped = await withTwoStep(db, admins, () => admin('POST', '/api/admin/guests/forget', { q: GONE, expect: { bookings: 0, signups: 0 } }))
  check(forgotStopped.status === 200 && await joined() === stillJoined && await stopRows() === 2, `forgotten after a STOP, the STOP and what joins them stay (${forgotStopped.status}, ${stillJoined} then ${await joined()})`)
  await unseen(ID_GONE, 'START')
  await waitFor(async () => await stopRows() === 0, 10_000)
  check(await stopRows() === 0, `so their START, with no number in it, still clears both (${await stopRows()} kept)`)
  // With age: GONE's pair is refreshed below, the hidden guest's ones are behind a STOP, the rest are old
  await unseen(ID_ONE, 'STOP')
  await waitFor(async () => await stopRows() === 3, 10_000)
  await db.query(`UPDATE platform_setting SET updated_at = now() - interval '25 months' WHERE key LIKE 'whatsapp.id:%'`)
  await goneSays('Hello again')
  await boss.send('whatsapp.retention', {})
  await wakeWorker(db, 'whatsapp.retention')
  await waitFor(async () => await joined() === 3, 45_000)
  check(await joined() === 3, `the daily clear-out drops a pair not seen for longer than a guest's details are kept, keeping one seen since and those behind a STOP (${await joined()} left)`)
  await unseen(ID_ONE, 'START')
  await waitFor(async () => await stopRows() === 0, 10_000)
  const templatesAtStart = templates()
  const h3 = await book(HIDDEN, [INSTANT], inDays(43))
  await pay(h3)
  await waitFor(() => templates() > templatesAtStart, 30_000)
  check(await stopRows() === 0 && templates() > templatesAtStart, `and after a START months later, notices go to their number by WhatsApp again (${await stopRows()} kept, ${templates() - templatesAtStart} sent)`)

  console.log('== the calendar\'s messages')
  // Each date below counts from today, and the server's jobs read them by their own today (#1053)
  await sameDayFor(3)
  await db.query(`UPDATE booking SET on_date = current_date + 2, created_at = now() - interval '20 days', balance_due_date = current_date, balance_pesewas = 40000, total_pesewas = deposit_pesewas + 40000 WHERE code = $1`, [b1.code])
  // A day less 20 minutes from now, its date and time from the one moment: taken apart, the time wrapped to 23:45 just after midnight and the stop was two days off (#1053)
  await db.query(`UPDATE booking_line SET (on_date, start_time) = (SELECT at::date, to_char(at, 'HH24:MI') FROM (SELECT (now() at time zone 'UTC') + interval '23 hours 40 minutes' AS at) x) WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b1.code])
  // Two more trips that ended the same day: a funeral, and one with no stop anybody sells, so nothing to rate
  const quiet = await book(GUEST, [INSTANT], inDays(37), 'funeral-weekend')
  const nothing = await book(GUEST, [INSTANT], inDays(38))
  await db.query(`UPDATE booking_line SET on_date = current_date - 1, status = 'accepted', product_id = CASE WHEN booking_id = (SELECT id FROM booking WHERE code = $2) THEN NULL ELSE product_id END WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [[quiet.code, nothing.code], nothing.code])
  await db.query(`UPDATE booking SET status = 'paid', on_date = current_date - 1, nights = null, created_at = now() - interval '20 days' WHERE code = ANY($1)`, [[quiet.code, nothing.code]])
  await db.query(`UPDATE booking SET on_date = current_date - 1, nights = null, created_at = now() - interval '20 days' WHERE code = $1`, [b4.code])
  await db.query(`UPDATE booking_line SET on_date = current_date - 1 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b4.code])
  // The stand-in keeps the day's hours open, so these run at any hour; the hours themselves are unit-tested
  {
    const trip = await waitFor(() => sent(GUEST, 'trip_reminder')[0])
    check(!!trip && values(trip)[3] === b1.code, 'two days before: the trip reminder')
    const due = await waitFor(() => sent(GUEST, 'balance_due')[0], 15_000)
    check(!!due && values(due)[2] === 'today', `the balance's own day: due today (${due ? values(due) : 'none'})`)
    const eve = await waitFor(() => sent(PARTNER, 'partner_reconfirm')[0], 15_000)
    check(!!eve && values(eve)[4] === b1.code, 'a day before: the partner')
    const how = await waitFor(() => sent(GUEST_STOP, 'review_request')[0], 15_000)
    const page = async suffix => (await fetch(`${H}/booking/${suffix}`)).text()
    check(!!how && button(how, 0)?.text.startsWith(`${b4.code}?token=`) && (await page(button(how, 0).text)).includes('Rate each stop, good or bad'), 'the day after: How was it?, and its button opens the stars (#773)')
    await sleep(12_000)
    check(sent(GUEST, 'review_request').length === 0, `nobody is asked after a funeral, or with no stop to rate (${sent(GUEST, 'review_request').map(m => button(m, 0)?.text.split('?')[0] ?? 'no button')}; #885)`)
    const theirs = await page(`${quiet.code}?token=${encodeURIComponent(quiet.token)}`)
    check(theirs.includes(quiet.code) && !theirs.includes('How was it?'), 'and the funeral\'s own page doesn\'t ask either')
    check(!sent(PARTNER, 'partner_booking').some(m => values(m)[4] === b4.code), 'and the one Meta held up didn\'t follow its text')
    check(['trip_reminder', 'balance_due'].every(k => sent(GUEST, k).length === 1) && sent(PARTNER, 'partner_reconfirm').length === 1 && sent(GUEST_STOP, 'review_request').length === 1, 'each once, several runs later too')
    await says(GUEST_STOP, 'It was lovely, thank you')
    await waitFor(() => lastText(GUEST_STOP).startsWith('Thank you for telling us'), 15_000)
    const chat = (await db.query(`SELECT state, reason FROM whatsapp_chat WHERE contact = $1`, [GUEST_STOP])).rows[0]
    check(chat?.state === 'person' && chat.reason === 'review', `their answer goes to a person (${chat?.reason})`)
  }

  console.log('== a partner answers a weather move in WhatsApp (#715)')
  const b7 = await book(GUEST, [INSTANT], inDays(37))
  await pay(b7)
  const l7 = await lineOf(b7.code)
  await db.query(`INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity) VALUES (gen_random_uuid(), $1, $2, $3, '16:00', 40) ON CONFLICT DO NOTHING`, [host, l7.product_id, inDays(37)])
  const askMove = async (code, to) => db.query(`UPDATE booking_line SET move_to = $2, move_asked_at = date_trunc('second', now()) + interval '700 milliseconds', move_notified_at = NULL, move_answer = NULL WHERE id = $1`, [(await lineOf(code)).id, to])
  await askMove(b7.code, '16:00')
  const mv = await waitFor(() => sent(PARTNER, 'partner_move')[0])
  check(!!mv && values(mv).join('|').includes('|12:30|16:00|') && button(mv, 0)?.payload.startsWith(`move:yes:${l7.id}:`) && button(mv, 1)?.payload.startsWith(`move:no:${l7.id}:`), `asked by WhatsApp with Yes and No (${mv ? values(mv) : 'none'})`)
  check(!JSON.stringify(mv ?? '').includes(`Wa Guest ${suffix}`) && !JSON.stringify(mv ?? '').includes('240000091') && !texts(PARTNER).some(t => t.message.includes('weather') && t.message.includes(b7.code)), 'nothing about the guest, and no text beside it')
  const yesMove = button(mv, 0).payload
  await taps(STRANGER, yesMove)
  await taps(PARTNER, yesMove.replace(/\d+$/, n => String(Number(n) - 60)))
  await waitFor(() => lastText(PARTNER).startsWith('That was an earlier ask'), 15_000)
  check((await lineOf(b7.code)).move_answer === null && lastText(PARTNER).startsWith('That was an earlier ask'), 'another business\'s Yes, and a Yes to an earlier ask, change nothing')
  await taps(PARTNER, yesMove)
  await waitFor(async () => (await lineOf(b7.code)).move_answer === 'yes', 15_000)
  await waitFor(() => lastText(PARTNER).includes('is now at 16:00'), 10_000)
  const moved7 = await lineOf(b7.code)
  check(moved7.start_time.startsWith('16:00') && lastText(PARTNER).includes('is now at 16:00'), `their Yes moves the stop and says so (${moved7.start_time})`)
  const movedAudit = (await db.query(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'booking.move_accepted'`, [b7.code])).rows
  check(movedAudit.length === 1 && JSON.parse(movedAudit[0].details).through === 'whatsapp', 'the history says it came through WhatsApp')
  await taps(PARTNER, button(mv, 1).payload)
  await waitFor(() => lastText(PARTNER).startsWith('There is no move'), 15_000)
  check((await lineOf(b7.code)).move_answer === 'yes', 'a No afterwards changes nothing')
  // Not delivered in half an hour: a text, but not for one they have answered
  const moveTexts = code => texts(PARTNER).filter(t => t.message.includes(code) && t.message.includes('12:30 to 16:00')).length
  await db.query(`UPDATE message_log SET sent_at = now() - interval '31 minutes' WHERE kind = 'partner_move'`)
  const b8 = await book(GUEST, [INSTANT], inDays(38))
  await pay(b8)
  await db.query(`INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity) VALUES (gen_random_uuid(), $1, $2, $3, '16:00', 40) ON CONFLICT DO NOTHING`, [host, l7.product_id, inDays(38)])
  await askMove(b8.code, '16:00')
  await waitFor(async () => (await logs(b8.code, 'partner_move'))[0]?.status === 'sent')
  await db.query(`UPDATE message_log SET sent_at = now() - interval '31 minutes' WHERE kind = 'partner_move'`)
  await waitFor(() => moveTexts(b8.code))
  await sleep(4000)
  check(moveTexts(b8.code) === 1 && moveTexts(b7.code) === 0, `one that isn't delivered is texted; one already answered isn't (${moveTexts(b8.code)}, ${moveTexts(b7.code)})`)
  const was8 = (await row(b8.code)).status
  await taps(PARTNER, button(sent(PARTNER, 'partner_move')[1], 1).payload)
  await waitFor(async () => (await lineOf(b8.code)).move_answer === 'no', 15_000)
  check((await lineOf(b8.code)).start_time.startsWith('12:30') && (await row(b8.code)).status === was8, `their No leaves the stop and the booking as they were (${(await lineOf(b8.code)).start_time}, ${was8}, ${(await row(b8.code)).status})`)

  console.log('== and a change for the weather')
  await db.query(`UPDATE booking_line l SET weather = jsonb_build_object('checkedAt', now(), 'rainMm', 4.2, 'windKmh', 36, 'tempC', 29, 'over', true, 'better', null, 'options', '[]'::jsonb, 'askable', true) FROM booking b WHERE b.id = l.booking_id AND b.code = $1`, [b8.code])
  r = await admin('POST', `/api/bookings/${b8.code}/weather-change`, { token: b8.token, product: INSTANT, day: 0, kind: 'swap', swap: INDOORS }, `10.92.0.${++ip}`)
  check(r.status === 200, `the guest asks to swap it for something indoors (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  const ch = await waitFor(() => sent(PARTNER, 'partner_change')[0])
  const changeRow = async () => (await db.query(`SELECT c.* FROM weather_change c JOIN booking b ON b.id = c.booking_id WHERE b.code = $1`, [b8.code])).rows[0]
  check(!!ch && values(ch)[0].includes('Wa check class') && button(ch, 0)?.payload === `change:yes:${(await changeRow()).id}:${partnerId}`, `the partner is asked by WhatsApp (${ch ? values(ch)[0] : 'none'})`)
  await taps(STRANGER, `change:yes:${(await changeRow()).id}:${partnerId}`)
  await sleep(2500)
  check((await changeRow()).status === 'asked', 'another business\'s Yes changes nothing')
  const heard = sent(PARTNER).filter(m => m.type === 'text').length
  await taps(PARTNER, `change:yes:${(await changeRow()).id}:${partnerId}`)
  await waitFor(async () => (await changeRow()).status !== 'asked', 15_000)
  const c8 = await changeRow()
  check(['held', 'applied'].includes(c8.status) && c8.suppliers.every(s => s.answer === 'yes' && s.by === 'partner'), `their Yes is taken (${c8.status})`)
  // The answer to this Yes: the last text before it names the booking too
  await waitFor(() => sent(PARTNER).filter(m => m.type === 'text').length > heard, 10_000)
  check(c8.status === 'applied' ? lastText(PARTNER).includes('is made') : lastText(PARTNER).includes('isn\'t final yet'), 'and the answer says whether it is final')

  // A partner with no login: Yes and No need none, and no text goes in its place, since its link would
  await db.query(`DELETE FROM member WHERE organization_id = $1`, [partnerId])
  const textsWere = texts(PARTNER).length
  await askMove(b7.code, '12:30')
  await waitFor(() => sent(PARTNER, 'partner_move').length === 3)
  check(sent(PARTNER, 'partner_move').length === 3 && texts(PARTNER).length === textsWere, `one with no login is asked in WhatsApp too (${sent(PARTNER, 'partner_move').length})`)

  console.log('== a shared plan\'s code')
  const askCode = phone => person(H)('POST', '/api/groups/codes', { phone, theme: 'lake-day-out' }, `10.93.0.${++ip}`)
  r = await askCode(CODE_PHONE)
  const codeMsg = sent(CODE_PHONE, 'plan_code')[0]
  const code1 = codeMsg ? values(codeMsg)[0] : ''
  check(r.json?.sent === true && r.json.whatsapp === true && /^\d{6}$/.test(code1) && button(codeMsg, 0)?.text === code1 && texts(CODE_PHONE).length === 0, `the code goes by WhatsApp, with a button that copies it (got ${r.status} ${r.text.slice(0, 80)})`)
  await status(codeMsg, 'failed', [{ code: 131026, title: 'Message undeliverable' }])
  await waitFor(() => texts(CODE_PHONE).length, 15_000)
  check(texts(CODE_PHONE).length === 1 && texts(CODE_PHONE)[0].message.startsWith(code1), 'Meta says it wasn\'t delivered: the same code by text')
  r = await askCode(CODE_PHONE)
  const code2 = texts(CODE_PHONE)[1]?.message.match(/^\d{6}/)?.[0]
  check(r.json?.sent === true && !!code2 && sent(CODE_PHONE, 'plan_code').length === 1, 'asked again, the new one comes by text: the first may be on a phone with no data')
  const stops = [{ product: INSTANT, label: 'Boat' }]
  const start = code => person(H)('POST', '/api/groups', { plan: { theme: 'anniversary-or-birthday', name: 'Wa check', date: inDays(39), guests: 3, stops }, firstName: 'Ama', phone: CODE_PHONE, code }, `10.94.0.${++ip}`)
  r = await start(code2 === '000000' ? '111111' : '000000')
  check(r.status === 403, `a wrong code → 403 (got ${r.status})`)
  r = await start(code2)
  const amaToken = r.json?.token
  if (r.json?.code) made.groups.push(r.json.code)
  check(r.status === 201 && !!r.json?.code, `the right one starts the plan (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await askCode(GUEST_REFUSED)
  check(r.json?.sent === true && texts(GUEST_REFUSED).some(t => /^\d{6} is your code/.test(t.message)), 'a number that isn\'t on WhatsApp gets the code by text at once')
  check(!JSON.stringify((await db.query(`SELECT * FROM message_log WHERE created_at > now() - interval '1 hour'`)).rows).includes(code1) && !(await db.query(`SELECT 1 FROM message_log WHERE kind = 'plan_code'`)).rows.length, 'and no code is in the message log')

  console.log('== a split bill: reminders by WhatsApp alone (#830)')
  {
    // The plan above, with Kwame, who has WhatsApp and no email. The admin books as its organiser
    const plan = made.groups.at(-1)
    const ama = amaToken
    await askCode(WAITING)
    const kwame = (await person(H)('POST', `/api/groups/${plan}/join`, { firstName: 'Kwame', phone: WAITING, code: values(sent(WAITING, 'plan_code')[0])[0] }, `10.95.0.${++ip}`)).json?.token
    const as = (token, method, path, body) => admin(method, path, body, `10.95.0.${++ip}`, { 'x-group-member': token })
    for (const t of [ama, kwame]) await as(t, 'POST', `/api/groups/${plan}/act`, { do: 'coming' })
    r = await as(ama, 'POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(39), guests: 3, stops: [INSTANT], group: plan, idempotencyKey: randomUUID(), contact: { name: `Wa Guest ${suffix}`, phone: CODE_PHONE }, acceptTerms: true })
    if (r.status !== 201) throw new Error(`booking the plan returned ${r.status}: ${r.text.slice(0, 200)}`)
    const code = r.json.code
    codes.add(code)
    const view = async () => (await as(ama, 'GET', `/api/groups/${plan}`)).json
    const friend = (await view()).members.find(m => m.firstName === 'Kwame').id
    const split = body => as(ama, 'POST', `/api/groups/${plan}/split`, body)
    const shares = (await split({ do: 'preview', method: 'equal', members: [friend] })).json?.shares?.map(s => s.sharePesewas)
    r = await split({ do: 'start', method: 'equal', members: [friend], expect: shares })
    if (r.status !== 200) throw new Error(`splitting returned ${r.status}: ${r.text.slice(0, 200)}`)
    const payer = (await db.query(`SELECT p.id FROM booking_payer p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 AND p.number = 2`, [code])).rows[0].id
    const reminders = () => sent(WAITING, 'split_reminder')
    const rows = async () => (await db.query(`SELECT round, channel, status FROM payer_reminder WHERE payer_id = $1 ORDER BY created_at`, [payer])).rows.map(x => `${x.round}:${x.channel}:${x.status}`).join()
    const handled = round => readFileSync(LOG, 'utf8').slice(logFrom).split('\n').filter(x => x.includes(`[split-reminders] ${code} P2 ${round}`)).length
    // One run of the five-minute job, waited for to its end
    const run = async () => {
      const id = await boss.send('booking.split_reminders', {})
      await waitFor(async () => (await boss.getJobById('booking.split_reminders', id))?.state === 'completed', 30_000)
    }
    const ago = hours => db.query(`UPDATE payer_reminder SET created_at = created_at - make_interval(hours => $2) WHERE payer_id = $1`, [payer, hours])

    await run()
    await run()
    check(reminders().length === 1 && button(reminders()[0], 0)?.text === plan, `the first reminder goes by WhatsApp, once, with the group's page (${reminders().length})`)
    check(await rows() === 'start:whatsapp:sent' && handled('start') === 1, `it is noted, and the next run leaves it alone (${await rows()}; handled ${handled('start')} times)`)
    check(!!(await view()).booking.payers.find(p => p.number === 2)?.remindedAt, 'the organisers see that he was reminded')

    // Two hours before the deadline, with Meta too busy and the text refused: neither has it, so the job tries again
    await db.query(`UPDATE booking SET hold_expires_at = now() + interval '2 hours' WHERE code = $1`, [code])
    await db.query(`UPDATE hold SET expires_at = now() + interval '2 hours' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [code])
    await ago(2)
    busy.set('split_reminder', { code: 130429, message: 'Rate limit hit' })
    noText.add(WAITING.slice(1))
    await run()
    const tried = await rows()
    const refused = handled('last')
    busy.clear()
    noText.clear()
    await run()
    await run()
    check(tried === 'start:whatsapp:sent,last:sms:failed' && reminders().length === 2 && values(reminders()[1])[3].startsWith('3 hours left.'), `the last one goes too, once WhatsApp takes it (${tried}; ${reminders().length} sent)`)
    check(await rows() === 'start:whatsapp:sent,last:whatsapp:sent' && handled('last') === refused + 1 && texts(WAITING).length === 0, `and the refused text isn't tried again (${await rows()}; handled ${handled('last') - refused} times since; ${texts(WAITING).length} texts)`)

    r = await split({ do: 'remind', payer: 2 })
    check(r.status === 200 && r.json.sent === 1 && reminders().length === 3, `an organiser's Remind goes (${r.status}, ${reminders().length})`)
    r = await split({ do: 'remind', payer: 2 })
    check(r.status === 409 && reminders().length === 3, `not again within the gap (${r.status}, ${r.json?.statusMessage ?? r.json?.sent})`)
    await ago(7)
    r = await split({ do: 'remind', payer: 2 })
    check(r.status === 200 && r.json.sent === 1 && reminders().length === 4 && (await rows()).endsWith('nudge:1:whatsapp:sent,nudge:2:whatsapp:sent'), `after the gap a second one really goes (${r.status}, ${reminders().length}; ${await rows()})`)

    // A number abroad: Meta takes it, then says it isn't on WhatsApp, and no text can stand in for it
    const him = async () => (await view()).booking.payers.find(p => p.number === 2)
    await db.query(`DELETE FROM payer_reminder WHERE payer_id = $1`, [payer])
    await db.query(`DELETE FROM message_log WHERE kind = 'split_reminder' AND subject LIKE $1`, [`${payer}:%`])
    await db.query(`UPDATE booking_payer SET phone = $2 WHERE id = $1`, [payer, ABROAD])
    await run()
    const abroad = sent(ABROAD, 'split_reminder')
    const told = await him()
    await status(abroad[0], 'failed', [{ code: 131026, title: 'Message undeliverable' }])
    await waitFor(async () => (await db.query(`SELECT cover FROM message_log WHERE subject = $1`, [`${payer}:start`])).rows[0]?.cover === 'not_configured', 15_000)
    const after = await him()
    check(abroad.length === 1 && !!told.remindedAt && !told.unreachable && !after.remindedAt && after.unreachable, `WhatsApp didn't deliver it and no text can go: the organisers see that nothing reached him (${JSON.stringify([told.remindedAt && 'reminded', after.remindedAt, after.unreachable])})`)
    refuse.set(ABROAD.slice(1), { code: 131026, message: 'Message undeliverable' })
    r = await split({ do: 'remind', payer: 2 })
    check(r.status === 409 && /couldn't be reached/.test(r.json?.statusMessage ?? ''), `and Remind says so when WhatsApp refuses the number, not "sent" (${r.status}, ${r.json?.statusMessage ?? r.json?.sent})`)
  }

  console.log('== an occasion opens')
  await says(GUEST_STOP, 'STOP')
  await waitFor(async () => (await db.query(`SELECT 1 FROM whatsapp_stop`)).rows.length, 10_000)
  const themeId = randomUUID()
  await db.query(`INSERT INTO theme (id, slug, name, status, default_bundle) VALUES ($1, $2, 'Wa check occasion', 'interest', $3)`, [themeId, OCCASION, JSON.stringify([{ product: `not-there-${suffix}`, label: 'Gone' }])])
  const signUp = (o, when) => db.query(`INSERT INTO interest_signup (id, theme_id, name, phone, email, consent_at, forgotten_at, consent_wording) VALUES (gen_random_uuid(), $1, 'Wa', $2, $3, (now() at time zone 'UTC') + $4::interval, $5, $6)`, [themeId, o.phone ?? null, o.email ?? null, when, o.forgotten ? new Date() : null, o.words ?? 'Message me on WhatsApp, by text or by email when it can be booked.'])
  await signUp({ phone: WAITING }, '-3 days')
  await signUp({ phone: CODE_PHONE }, '-3 days')
  await signUp({ phone: GUEST_REFUSED, words: 'Email or WhatsApp me when it opens.' }, '-3 days')
  await signUp({ phone: GUEST_STOP }, '-3 days')
  await signUp({ phone: GUEST_CHAT, forgotten: true }, '-3 days')
  await signUp({ email: `wa-waiting-${suffix}@example.com` }, '-3 days')
  await signUp({ phone: STRANGER }, '1 hour')
  const opened = async () => (await db.query(`SELECT opened_at FROM theme WHERE id = $1`, [themeId])).rows[0].opened_at
  const status2 = s => db.query(`UPDATE theme SET status = $2 WHERE id = $1`, [themeId, s])
  const toldOf = to => sent(to, 'occasion_open').length + texts(to).filter(t => t.message.includes(OCCASION)).length
  const runs = () => sleep(7000)
  const back = () => db.query(`UPDATE theme SET opened_at = now() - interval '61 minutes' WHERE id = $1`, [themeId])
  await runs()
  check(await opened() === null && toldOf(WAITING) === 0, 'while it collects names nobody is told')
  await status2('bookable')
  await runs()
  check(await opened() === null && toldOf(WAITING) === 0, 'bookable, but something in it isn\'t on sale: not open yet')
  await db.query(`UPDATE theme SET default_bundle = '[]' WHERE id = $1`, [themeId])
  await waitFor(opened, 15_000)
  await runs()
  check(!!await opened() && toldOf(WAITING) === 0, 'opened just now: not yet, so a mistake can be closed')
  await status2('interest')
  await waitFor(async () => !await opened(), 15_000)
  check(!await opened() && toldOf(WAITING) === 0, 'closed again before the hour: nobody was told')
  await status2('bookable')
  await waitFor(opened, 15_000)
  await back()
  await waitFor(() => toldOf(WAITING))
  const word = sent(WAITING, 'occasion_open')[0]
  check(!!word && values(word)[0] === 'Wa check occasion' && button(word, 0)?.text === OCCASION, 'an hour on, whoever asked is told, with its page')
  await runs()
  const byMail = (await db.query(`SELECT m.status FROM message_log m JOIN interest_signup i ON m.subject LIKE i.id::text || ':%' WHERE i.theme_id = $1 AND m.channel = 'email'`, [themeId])).rows
  check(byMail.length === 1 && ['held', 'sent', 'not_configured'].includes(byMail[0].status), `the one who gave an email is written to there (${byMail.map(m => m.status)})`)
  check([GUEST_STOP, GUEST_CHAT, STRANGER].every(p => toldOf(p) === 0), `not after STOP, not the one who asked to be forgotten, not one who joined after it opened (${[GUEST_STOP, GUEST_CHAT, STRANGER].map(toldOf)})`)
  check(texts(GUEST_REFUSED).filter(t => t.message.includes(OCCASION)).length === 0, 'one who agreed only to WhatsApp, on a phone without it, gets no text')
  // Meta's word comes later: someone who turned our marketing off gets nothing more; one it didn't reach gets the text
  await status(word, 'failed', [{ code: 131050, title: 'Unable to deliver the message. This recipient has chosen to stop receiving marketing messages.' }])
  await status(sent(CODE_PHONE, 'occasion_open')[0], 'failed', [{ code: 131026, title: 'Message undeliverable' }])
  await waitFor(() => texts(CODE_PHONE).some(t => t.message.includes(OCCASION)))
  await runs()
  check(texts(CODE_PHONE).filter(t => t.message.includes(OCCASION)).length === 1 && texts(WAITING).length === 0, 'not delivered: one text; turned off in WhatsApp: none')
  await status2('interest')
  await waitFor(async () => !await opened(), 15_000)
  await status2('bookable')
  await waitFor(opened, 15_000)
  await back()
  await runs()
  check(toldOf(WAITING) === 1, `closed and opened again: told once all the same (${toldOf(WAITING)})`)
  await says(GUEST_STOP, 'START')
  await waitFor(async () => !(await db.query(`SELECT 1 FROM whatsapp_stop`)).rows.length, 10_000)

  console.log('== alerts to the team\'s own phone')
  const alerts = () => sent(TEAM, 'team_alert')
  await waitFor(() => alerts().some(m => values(m)[1].includes(b2.code)))
  check(alerts().filter(m => values(m)[1].includes(b2.code) && values(m)[0].startsWith('A partner said no')).length === 1 && button(alerts()[0], 0)?.text.startsWith('82brands/system/'), `a partner's no and its refund: one alert, with the page to open (${alerts().map(m => values(m)[1]).join(' · ').slice(0, 120)})`)
  check(new Set(alerts().map(m => values(m).join())).size === alerts().length && !JSON.stringify(alerts()).includes(`Wa Guest ${suffix}`) && texts(TEAM).length === 0, 'each once, no guest in any, and no text beside them')

  console.log('== forgetting somebody who hides their number, and their copy (#1393)')
  const chatsOf = async (...who) => (await db.query(`SELECT contact, conversation_id AS helper, messages::text AS words FROM whatsapp_chat WHERE contact = ANY($1)`, [who])).rows
  const answeredTo = id => waitFor(async () => (await chatsOf(id))[0]?.helper, 25_000)
  await goneSays('Written with my number showing')
  await answeredTo(GONE)
  await unseen(ID_GONE, 'Written with my number hidden')
  // Somebody else who hides theirs: nothing of theirs is given out or forgotten
  await unseen(ID_ONE, 'Written by somebody else')
  const [withId, others] = [await answeredTo(ID_GONE), await answeredTo(ID_ONE)]
  const helperKeeps = async id => (await db.query(`SELECT count(*)::int AS n FROM concierge_conversation WHERE id = $1`, [id])).rows[0].n
  check((await chatsOf(GONE, ID_GONE)).length === 2 && await helperKeeps(withId) === 1 && await helperKeeps(others) === 1, 'they have two chats, one under Meta\'s id alone, and the AI helper keeps its own record')
  const copy = await withTwoStep(db, admins, () => admin('POST', '/api/admin/guests/export', { q: GONE }))
  const inCopy = copy.json?.whatsAppChat?.messages?.filter(m => m.from === 'guest').map(m => m.text) ?? []
  check(copy.status === 200 && inCopy.includes('Written with my number hidden'), `their copy has the chat under Meta's id (${copy.status}, ${inCopy.length} of their messages)`)
  check(inCopy.at(-2) === 'Written with my number showing' && inCopy.at(-1) === 'Written with my number hidden' && !copy.text.includes('somebody else') && !copy.text.includes(ID_GONE.slice(3)), 'both chats in the order they were written, nobody else\'s, and not the id')
  // Stopped at its last step, as a lost connection would: nothing is half forgotten, or the page couldn't find them to finish
  await db.query(`CREATE OR REPLACE FUNCTION wa_check_stop() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'whatsapp-check stops it here'; END $$`)
  await db.query(`CREATE TRIGGER wa_check_stop BEFORE DELETE ON platform_setting FOR EACH ROW WHEN (old.key LIKE 'whatsapp.id:%') EXECUTE FUNCTION wa_check_stop()`)
  const stopped = await withTwoStep(db, admins, () => admin('POST', '/api/admin/guests/forget', { q: GONE, expect: { bookings: 0, signups: 0 } }))
  await db.query(`DROP FUNCTION wa_check_stop() CASCADE`)
  check(stopped.status === 500 && (await chatsOf(GONE, ID_GONE)).length === 2 && await helperKeeps(withId) === 1, `a forgetting that fails half way forgets nothing, so it can be done again (${stopped.status}, ${(await chatsOf(GONE, ID_GONE)).length} chats left)`)
  const forgotHidden = await withTwoStep(db, admins, () => admin('POST', '/api/admin/guests/forget', { q: GONE, expect: { bookings: 0, signups: 0 } }))
  const left = (await chatsOf(GONE, ID_GONE)).length
  check(forgotHidden.status === 200 && left === 0 && await helperKeeps(withId) === 0, `forgotten: nothing is left under the number or the id, nor in the AI helper's record (${forgotHidden.status}, ${left} chats, ${await helperKeeps(withId)} records)`)
  check((await chatsOf(ID_ONE)).length === 1 && await helperKeeps(others) === 1, 'somebody else\'s chat stays')
  const nothingHeld = await withTwoStep(db, admins, () => admin('POST', '/api/admin/guests/forget', { q: GONE, expect: { bookings: 0, signups: 0 } }))
  check(nothingHeld.status === 404, `asked again, there is nothing to forget (got ${nothingHeld.status})`)
  // Forgotten while the concierge is answering them: between its first line and what it then writes down
  let midway
  const wentMidway = async () => (await db.query(`SELECT count(*)::int AS n FROM whatsapp_event WHERE note = 'chat gone'`)).rows[0].n
  const wentBefore = await wentMidway()
  during.set('hello', async () => { midway = await withTwoStep(db, admins, () => admin('POST', '/api/admin/guests/forget', { q: GONE, expect: { bookings: 0, signups: 0 } })) })
  await goneSays('Forget me while you answer this')
  const ended = await waitFor(async () => await wentMidway() > wentBefore, 20_000)
  const wordsLeft = (await db.query(`SELECT count(*)::int AS n FROM concierge_conversation WHERE messages::text LIKE '%Forget me while%'`)).rows[0].n
  check(midway?.status === 200 && !!ended && wordsLeft === 0 && (await chatsOf(GONE)).length === 0, `forgotten while it was being answered: no record of it is left behind (${midway?.status}, ${wordsLeft} left)`)

  console.log('== a guest writes: the concierge, then a person')
  await says(GUEST_CHAT, `hi, this is Xanthe Darkwah. how much for 3 of us? call me on 024 555 0177, booking SNCH-AB12CD`)
  await waitFor(() => lastText(GUEST_CHAT).startsWith('That day'), 25_000)
  const lines = sent(GUEST_CHAT).filter(m => m.text).map(m => m.text.body)
  check(lines.length === 2 && lines[0].startsWith('Hello, I\'m an AI helper. What you write here goes to Anthropic') && lines[0].includes('talk to a person'), 'first, that an AI answers, whose, and how to get a person')
  check(lastText(GUEST_CHAT).startsWith('That day is GH₵789.') && lastText(GUEST_CHAT).includes(`${H}/plan/lake-day-out`), `the engine's price and a link to the plan (${lastText(GUEST_CHAT).slice(0, 80)})`)
  const seen = asked.join('\n')
  check(!seen.includes('555 0177') && !seen.includes('AB12CD') && !seen.includes('240000094') && seen.includes('[number removed]') && !seen.includes('change_plan'), 'the model got no number or code, and not the planner\'s screen tool')
  const inbox = (await db.query(`SELECT messages::text AS words FROM whatsapp_chat ORDER BY created_at DESC LIMIT 20`)).rows.map(x => x.words).join()
  check(!/Xanthe|Darkwah/.test(seen) && seen.includes('this is [name removed]. how much') && inbox.includes('this is Xanthe Darkwah'), 'nor their name, which the host\'s Inbox keeps for whoever answers (#1201)')
  await hook(message(GUEST_CHAT, { type: 'audio', audio: { id: '1' } }))
  await waitFor(() => lastText(GUEST_CHAT).startsWith('I can\'t listen'), 15_000)
  check(lastText(GUEST_CHAT).startsWith('I can\'t listen to voice notes'), 'a voice note is asked to be typed')
  await says(GUEST_CHAT, 'blurgh')
  await waitFor(() => lastText(GUEST_CHAT).startsWith('Which day'), 15_000)
  await says(GUEST_CHAT, 'blurgh again')
  await waitFor(() => lastText(GUEST_CHAT).startsWith('I\'ve passed this'), 15_000)
  const chat = (await db.query(`SELECT * FROM whatsapp_chat WHERE contact = $1`, [GUEST_CHAT])).rows[0]
  check(chat.state === 'person' && chat.reason === 'not_understood' && !!chat.waiting_since, `two in a row it couldn't make out: a person (${chat.reason})`)
  check(sent(GUEST_CHAT).filter(m => m.text?.body.startsWith('Hello, I\'m an AI')).length === 1, 'the AI line comes once')
  const calls = asked.length
  await says(GUEST_CHAT, 'are you there?')
  await sleep(4000)
  check(asked.length === calls, 'the concierge says nothing more')
  r = await admin('GET', '/api/host/senchi/today')
  check(r.json?.chats?.some(x => x.code === chat.id) && !r.text.includes('240000094'), 'it waits on the host\'s Today')
  r = await admin('GET', '/api/host/senchi/chats')
  check(r.status === 200 && r.json.chats.some(x => x.id === chat.id && x.waiting) && !r.text.includes('240000094') && !r.text.includes('are you there'), 'and in Inbox, without the number or the words in the list')
  // The same notice's job again, as after a crash: nothing is said twice
  const said = sent(GUEST_CHAT).length
  const [again] = (await db.query(`SELECT m->>'ref' AS ref FROM whatsapp_chat, jsonb_array_elements(messages) m WHERE id = $1 AND m->>'from' = 'concierge' LIMIT 1`, [chat.id])).rows
  await db.query(`UPDATE whatsapp_event SET state = 'received', data = $2, received_at = now() - interval '5 minutes' WHERE id = $1`, [again.ref, JSON.stringify({ type: 'guest', chatId: chat.id, text: 'how much', media: null, contextId: null, partnerIds: [], stop: null })])
  await waitFor(async () => (await db.query(`SELECT note FROM whatsapp_event WHERE id = $1 AND state = 'processed'`, [again.ref])).rows[0]?.note === 'answered before')
  check(sent(GUEST_CHAT).length === said && asked.length === calls, 'a job run again after a crash says nothing twice')
  r = await admin('GET', `/api/host/senchi/chats/${chat.id}`)
  check(r.json?.phone === GUEST_CHAT && r.json.messages.at(-1).text === 'are you there?' && !r.text.includes('555 0177'), 'opened: who it is and the words, their typed number taken out')
  r = await admin('POST', `/api/host/senchi/chats/${chat.id}/reply`, { text: 'Yes, Josh here.' })
  check(r.status === 200 && lastText(GUEST_CHAT) === 'Yes, Josh here.', `a person's reply goes out (got ${r.status})`)
  await db.query(`UPDATE whatsapp_chat SET last_guest_at = now() - interval '25 hours' WHERE id = $1`, [chat.id])
  r = await admin('POST', `/api/host/senchi/chats/${chat.id}/reply`, { text: 'Late.' })
  check(r.status === 409, `after 24 hours it is refused (got ${r.status})`)
  r = await admin('POST', `/api/host/senchi/chats/${chat.id}/done`, {})
  check(r.status === 200 && (await db.query(`SELECT state FROM whatsapp_chat WHERE id = $1`, [chat.id])).rows[0].state === 'concierge', 'Done hands it back to the concierge')
  // At the month's cap a person answers at once, though the site last looked a moment ago and had room (#1200)
  await says(GUEST_CHAT, 'how much for 3 of us?')
  await waitFor(() => lastText(GUEST_CHAT).startsWith('That day'), 25_000)
  const spent = (await db.query(`UPDATE concierge_spend SET cost_micro_usd = cost_micro_usd + 1000000000 WHERE month = date_trunc('month', now() at time zone 'utc')::date RETURNING cost_micro_usd`)).rowCount
  const [askedBefore, sentBefore] = [asked.length, sent(GUEST_CHAT).length]
  await says(GUEST_CHAT, 'and for 4 of us?')
  await waitFor(() => sent(GUEST_CHAT).length > sentBefore, 15_000)
  const full = (await db.query(`SELECT state, reason FROM whatsapp_chat WHERE id = $1`, [chat.id])).rows[0]
  check(spent === 1 && full.state === 'person' && full.reason === 'limit' && asked.length === askedBefore && !lastText(GUEST_CHAT).startsWith('That day'), `at the cap a person answers, and no model is asked (${full.state}, ${full.reason}: ${lastText(GUEST_CHAT).slice(0, 60)})`)
  await db.query(`UPDATE concierge_spend SET cost_micro_usd = cost_micro_usd - 1000000000 WHERE month = date_trunc('month', now() at time zone 'utc')::date`)
  await admin('POST', `/api/host/senchi/chats/${chat.id}/done`, {})
  await says(GUEST_CHAT, 'STOP')
  await waitFor(() => lastText(GUEST_CHAT).startsWith('Done: no more'), 15_000)
  r = await admin('POST', `/api/host/senchi/chats/${chat.id}/reply`, { text: 'One more thing' })
  check(r.status === 409 && lastText(GUEST_CHAT).startsWith('Done: no more'), `after STOP nobody can write to them (got ${r.status})`)
  const deal = (await db.query(`SELECT id FROM partnership WHERE partner_organization_id = ANY($1) LIMIT 1`, [made.orgs])).rows[0].id
  r = await admin('PATCH', `/api/host/senchi/partners/${deal}`, { profile: { whatsappContact: '+233205550199' } })
  check(r.status === 403, `changing the number a partner answers from needs two-step sign-in (got ${r.status})`)
  r = await person(H)('GET', '/api/host/senchi/chats')
  check(r.status === 401, `signed out → 401 (got ${r.status})`)
  await says(PARTNER, 'I will be late tomorrow')
  await waitFor(() => lastText(PARTNER).startsWith('Only a tap'), 15_000)
  check(lastText(PARTNER).startsWith('Only a tap on Yes or No'), 'a partner\'s typed words go to a person, never to the concierge')

  console.log('== System: the templates')
  const named = wa.filter(m => m.template && m.template.name !== 'plan_code')
  const kinds = new Set(named.map(m => m.template.name))
  check(!!BRAND && kinds.size >= 12 && named.every(m => allValues(m).filter(v => v === BRAND).length === 1), `every template sent says the platform's name once (${named.length} messages, ${kinds.size} kinds)`)
  r = await admin('GET', '/api/admin/whatsapp')
  // The list in templates.ts, never a number: a new template needs no edit here (#1378)
  const shown = r.json?.templates?.map(t => t.name) ?? []
  const missing = TEMPLATE_NAMES.filter(n => !shown.includes(n))
  check(r.status === 200 && r.json.on && !missing.length && shown.length === TEMPLATE_NAMES.length && r.json.templates.every(t => t.status === 'NOT_SENT') && !r.text.includes(TOKEN) && !r.text.includes(SECRET), `on, the ${TEMPLATE_NAMES.length} templates in templates.ts not sent yet, no secret (got ${r.status}, ${shown.length}${missing.length ? `, without ${missing.join(' ')}` : ''})`)
  r = await admin('POST', '/api/admin/whatsapp/templates', { confirm: true })
  check(r.status === 403 && !Object.keys(listed).length, `sending them to Meta needs two-step sign-in (got ${r.status})`)

  console.log('== the daily clear-out: chats and notices go 30 days after the last message (#1392)')
  // Two chats by the webhook: one aged with its notice past the 30 days the privacy notice says, the other to just inside them
  const [oldId, freshId] = [`wamid.in.${randomUUID()}`, `wamid.in.${randomUUID()}`]
  await hook(message(GUEST_CHAT, { type: 'text', text: { body: 'What can I do on Saturday?' } }, oldId))
  await hook(message(ABROAD, { type: 'text', text: { body: 'Hello' } }, freshId))
  await waitFor(async () => (await db.query(`SELECT 1 FROM whatsapp_event WHERE state <> 'processed'`)).rows.length === 0, 30_000)
  const chatOf = async n => (await db.query(`SELECT count(*)::int AS n FROM whatsapp_chat WHERE contact = $1`, [n])).rows[0].n
  const noticeOf = async id => (await db.query(`SELECT count(*)::int AS n FROM whatsapp_event WHERE event_key = $1`, [id])).rows[0].n
  check(await chatOf(GUEST_CHAT) === 1 && await chatOf(ABROAD) === 1 && await noticeOf(oldId) === 1 && await noticeOf(freshId) === 1, 'two chats and their notices are kept')
  await db.query(`UPDATE whatsapp_chat SET last_guest_at = now() - interval '31 days' WHERE contact = $1`, [GUEST_CHAT])
  await db.query(`UPDATE whatsapp_chat SET last_guest_at = now() - interval '29 days' WHERE contact = $1`, [ABROAD])
  await db.query(`UPDATE whatsapp_event SET received_at = now() - interval '31 days' WHERE event_key = $1`, [oldId])
  await db.query(`UPDATE whatsapp_event SET received_at = now() - interval '29 days' WHERE event_key = $1`, [freshId])
  // The AI helper's own record of them (#1398): it goes with its chat or 30 days after its own last word, whatever System → Guests and data says of the planner's
  const helperOf = async n => (await waitFor(async () => (await chatsOf(n))[0]?.helper, 25_000))
  const [withOld, withFresh] = [await helperOf(GUEST_CHAT), await helperOf(ABROAD)]
  const lastWord = (id, when) => db.query(`UPDATE concierge_conversation SET last_at = now() + $2::interval WHERE id = $1`, [id, when])
  const another = async (like, when, theme = 'whatsapp') => (await db.query(`INSERT INTO concierge_conversation (id, token_hash, device_hash, theme, turns, model, last_at) SELECT gen_random_uuid(), token_hash, device_hash, $3, 1, model, now() + $2::interval FROM concierge_conversation WHERE id = $1 RETURNING id`, [like, when, theme])).rows[0].id
  // Answered a little after they wrote, so by its own day it isn't quite 30 yet
  await lastWord(withOld, '-29 days -23 hours')
  await lastWord(withFresh, '-29 days')
  const earlier = await another(withFresh, '-31 days')
  // One whose chat is gone already, as when a run stopped half way
  const noChat = await another(withFresh, '-2 days')
  await db.query(`UPDATE concierge_conversation SET device_hash = repeat('0', 64) WHERE id = $1`, [noChat])
  const planners = await another(withFresh, '-31 days', 'lake-day-out')
  made.talks.push(planners)
  const job = await boss.send('whatsapp.retention', {})
  await wakeWorker(db, 'whatsapp.retention')
  const ran = await waitFor(async () => (await db.query(`SELECT state, output FROM pgboss.job WHERE id = $1 AND state IN ('completed', 'failed', 'retry')`, [job])).rows[0], 60_000)
  check(ran?.state === 'completed', `the clear-out runs through (${ran?.state}${ran?.state === 'completed' ? '' : `: ${ran?.output?.message}`})`)
  check(await chatOf(GUEST_CHAT) === 0 && await noticeOf(oldId) === 0, 'a chat 31 days quiet is deleted, and its notice')
  check(await chatOf(ABROAD) === 1 && await noticeOf(freshId) === 1, 'one 29 days quiet is kept, and its notice')
  check(await helperKeeps(withOld) === 0, 'the AI helper\'s record of the deleted chat goes with it')
  check(await helperKeeps(earlier) === 0 && await helperKeeps(withFresh) === 1, 'of the kept chat, what it has from 31 days ago goes and what is 29 days old stays')
  check(await helperKeeps(noChat) === 0 && await helperKeeps(planners) === 1, 'one with no chat left goes, and one in the planner, which has its own days, stays')

  console.log('== nothing about anyone in the log, the audit rows or the notices')
  const out = readFileSync(LOG, 'utf8').slice(logFrom)
  const people = /24 ?000 ?009[0-9]|20 ?555 ?019[12]|555 0177|134912086553027419/
  check(!people.test(out) && !out.includes(TOKEN) && !out.includes('blurgh') && !out.includes(`Wa Guest ${suffix}`), 'server log')
  const trail = JSON.stringify((await db.query(`SELECT details, target_id FROM audit_log WHERE category = 'messages' AND created_at > now() - interval '15 minutes'`)).rows)
  check(!people.test(trail) && !trail.includes('blurgh'), 'audit rows')
  // A notice is marked handled after its reply is answered, which the lines above don't wait for
  await waitFor(async () => (await db.query(`SELECT 1 FROM whatsapp_event WHERE state <> 'processed'`)).rows.length === 0, 30_000)
  const kept = JSON.stringify((await db.query(`SELECT * FROM whatsapp_event`)).rows)
  check(!people.test(kept) && !kept.includes('blurgh') && (await db.query(`SELECT count(*)::int AS n FROM whatsapp_event WHERE state <> 'processed'`)).rows[0].n === 0, 'Meta\'s notices: all handled, no number or words left')
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  clearInterval(ticking)
  await boss.stop({ graceful: false }).catch(() => {})
  server.kill('SIGTERM')
  await Promise.race([exited, sleep(15_000)])
  if (server.exitCode === null) server.kill('SIGKILL')
  closeSync(log)
  const list = [...codes]
  const people = [GUEST, GUEST_REFUSED, GUEST_STOP, GUEST_CHAT, PARTNER, HELD, STRANGER, TEAM, WAITING, CODE_PHONE, HIDDEN, ID_ONE, ID_TWO, GONE, ID_GONE]
  await db.query(`DROP FUNCTION IF EXISTS wa_check_stop() CASCADE`)
  await db.query(`DELETE FROM message_log WHERE booking_id IS NULL`)
  await db.query(`DELETE FROM group_join_code WHERE created_at > now() - interval '1 hour'`)
  await db.query(`DELETE FROM interest_signup WHERE theme_id IN (SELECT id FROM theme WHERE slug = $1)`, [OCCASION])
  await db.query(`DELETE FROM theme WHERE slug = $1`, [OCCASION])
  // This server had booking open; the next one works out for itself what is
  await db.query(`UPDATE theme SET opened_at = NULL`)
  await db.query(`DELETE FROM concierge_conversation WHERE theme = 'whatsapp' OR id = ANY($1)`, [made.talks])
  await db.query(`DELETE FROM whatsapp_chat WHERE contact = ANY($1)`, [people])
  await db.query(`DELETE FROM whatsapp_event`)
  await clearEvents(db, `booking_code LIKE 'AAWA-%'`)
  await db.query(`DELETE FROM whatsapp_stop`)
  await db.query(`DELETE FROM platform_setting WHERE key LIKE 'whatsapp.id:%'`)
  if (list.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [list])
    for (const t of ['payment_refund', 'hold', 'weather_change', 'payment']) await db.query(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [list])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [list])
  }
  await db.query(`DELETE FROM group_plan WHERE code = ANY($1)`, [made.groups])
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (made.products.length) {
    await db.query(`DELETE FROM slot WHERE product_id = ANY($1)`, [made.products])
    await db.query(`DELETE FROM product WHERE id = ANY($1)`, [made.products])
  }
  if (made.users.length) await db.query(`DELETE FROM "user" WHERE id = ANY($1)`, [made.users])
  if (made.orgs.length) {
    await db.query(`DELETE FROM partnership WHERE partner_organization_id = ANY($1)`, [made.orgs])
    await db.query(`DELETE FROM organization WHERE id = ANY($1)`, [made.orgs])
  }
  await db.end()
  paystack.close()
  for (const s of [meta, arkesel, model]) s.close()
}
if (failures.length) {
  console.error(`\n${failures.length} WhatsApp check(s) failed`)
  process.exit(1)
}
console.log('\nAll WhatsApp checks passed')
