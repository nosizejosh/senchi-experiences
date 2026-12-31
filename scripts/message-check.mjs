#!/usr/bin/env node
/**
 * Sending a booking's messages again (#378, D146), against a running server,
 * its database, a stand-in Paystack and a stand-in Arkesel:
 *
 * - the quote goes by email through the outbox: a guest's address is held
 *   while sending isn't live; the history has the kind, channel and result,
 *   never the address; again within two minutes is refused (429);
 * - the booking goes by SMS to a phone-only guest: sent for an allowlisted
 *   number, in plain characters with the code and link;
 * - the wrong kind for the status is refused; members and the signed-out
 *   can't send.
 *
 * Usage: SERVER_LOG=server.log NODE_ENV=test node scripts/message-check.mjs http://localhost:3000
 * Needs the same environment as receipt-check.mjs. Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person, sleep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_SMS_API_BASE: smsBase, NUXT_SMS_API_KEY: smsKey, NUXT_MESSAGES_ALLOWLIST: allowlist } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword || !smsBase?.startsWith('http://localhost:') || !smsKey || !allowlist?.includes('+233240000099')) {
  console.error('Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, the super admin, NUXT_SMS_API_BASE=http://localhost:4011, NUXT_SMS_API_KEY and +233240000099 on NUXT_MESSAGES_ALLOWLIST')
  process.exit(2)
}

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const sms = []
const arkesel = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', () => {
    res.writeHead(req.headers['api-key'] === smsKey ? 200 : 401, { 'content-type': 'application/json' })
    if (req.headers['api-key'] !== smsKey) return res.end(JSON.stringify({ status: 'error', message: 'Invalid API key' }))
    sms.push({ path: req.url, ...JSON.parse(body) })
    res.end(JSON.stringify({ status: 'success', data: [{ recipient: '233240000099', id: `ark-${sms.length}` }] }))
  })
})
await new Promise(r => arkesel.listen(Number(new URL(smsBase).port), r))
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const admin = person(H)
const RUN = randomUUID().slice(0, 6)
const GUEST_EMAIL = `message-check-${RUN}@example.test`
const MEMBER_EMAIL = `msg-member-${RUN}@example.com`
const MEMBER_PASSWORD = `Msg-Check-${RUN}-Passw0rd!`
const codes = new Set()
const eventKeys = []
let memberId = null
let productId = null
const SLUG = `test-message-check-${RUN}`
let ip = 0

async function book(body, contact) {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact, acceptTerms: true, ...body }, `10.75.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r
}
const send = (b, kind, who = admin) => who('POST', `/api/host/senchi/bookings/${b.code}/messages`, { kind })
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.76.0.${++ip}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  return handled(db, `charge.success:${id}`)
}

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Message check outing', 'per_person', 20000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, SLUG])).rows[0].id

  console.log('== the quote, by email, held by the outbox')
  r = await book({ theme: 'team-day-out', date: inDays(40), guests: 15 }, { name: 'Message Check', email: GUEST_EMAIL })
  const q = r.json
  r = await send(q, 'quote')
  check(r.status === 409 && /Only a quote/.test(r.text), `a request has no quote to send (got ${r.status})`)
  await admin('POST', `/api/host/senchi/bookings/${q.code}/quote`, { lines: q.lines.map(l => ({ product: l.product, amountPesewas: 100000 })), validUntil: inDays(10) })
  r = await send(q, 'booking')
  check(r.status === 409 && /booked day/.test(r.text), `a quote isn't a booking yet (got ${r.status})`)
  // Two taps at once: one goes, the other waits for it and is refused
  const both = await Promise.all([send(q, 'quote'), send(q, 'quote')])
  r = both.find(x => x.status === 200) ?? both[0]
  check(r.status === 200 && r.json?.result === 'held' && r.json?.channel === 'email', `sent through the outbox: held, by email (${r.status} ${r.json?.result})`)
  check(both.map(x => x.status).sort().join() === '200,429', `two taps at once: one sent, one refused (${both.map(x => x.status).join(', ')})`)
  r = await send(q, 'quote')
  check(r.status === 429, `again straight away → 429 (got ${r.status})`)
  const hist = (await db.query(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'booking.message_sent'`, [q.code])).rows
  check(hist.length === 1 && JSON.parse(hist[0].details).kind === 'quote' && JSON.parse(hist[0].details).result === 'held' && !hist[0].details.includes('@'), `one history line: kind, channel, result, no address (${hist[0]?.details})`)
  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(!log.includes(GUEST_EMAIL), 'the guest\'s address is not in the server log')
  }

  await db.query(`UPDATE booking SET quote_valid_until = current_date - 1 WHERE code = $1`, [q.code])
  await db.query(`UPDATE booking SET messages_sent = NULL WHERE code = $1`, [q.code])
  r = await send(q, 'quote')
  check(r.status === 409 && /ran out/.test(r.text), `a quote that ran out isn't sent (got ${r.status})`)

  console.log('== the booking, by SMS to an allowlisted phone-only guest')
  r = await book({ theme: 'anniversary-or-birthday', date: inDays(35), guests: 2, stops: [SLUG] }, { name: 'Message Check', phone: '+233240000099' })
  const s = r.json
  await payNow(s)
  const before = sms.length
  r = await send(s, 'booking')
  const text = sms.slice(before).map(x => x.message).join('\n')
  check(r.status === 200 && r.json?.result === 'sent' && r.json?.channel === 'sms', `sent by SMS (${r.status} ${r.json?.result} ${r.json?.channel})`)
  check(text.includes(s.code) && text.includes(`/booking/${s.code}?token=`) && /GHS/.test(text) && !text.includes('₵'), `the text has the code, the link, plain GHS (${text.slice(0, 90)})`)
  check(sms.slice(before).every(x => String(x.recipients ?? x.to ?? '').includes('233240000099')), 'to the booking\'s own phone')
  const sHist = (await db.query(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'booking.message_sent'`, [s.code])).rows
  check(sHist.length === 1 && !/\d{9}/.test(sHist[0].details), `in the history with no number (${sHist[0]?.details})`)
  if (process.env.SERVER_LOG) check(!/24 ?000 ?0099/.test(readFileSync(process.env.SERVER_LOG, 'utf8')), 'the guest\'s phone is not in the server log')

  // A company's, on credit (#844): what came by bank is paid, and money on its way back is asked for again, as the link does
  const paidIn = (await db.query(`SELECT p.id, p.organization_id, p.booking_id, p.amount_pesewas AS n FROM payment p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 AND p.status = 'success'`, [s.code])).rows[0]
  await db.query(`UPDATE booking SET on_credit_at = now(), status = 'confirmed', total_pesewas = $2 WHERE code = $1`, [s.code, paidIn.n + 30000])
  await db.query(`INSERT INTO bank_transfer (id, organization_id, booking_id, amount_pesewas, received_on, bank_reference) VALUES (gen_random_uuid(), $1, $2, 10000, current_date, 'GCB CHECK')`, [paidIn.organization_id, paidIn.booking_id])
  await db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status) VALUES (gen_random_uuid(), $1, $2, $3, 5000, 'admin', 'pending')`, [paidIn.organization_id, paidIn.booking_id, paidIn.id])
  await db.query(`UPDATE booking SET messages_sent = NULL WHERE code = $1`, [s.code])
  const had = sms.length
  r = await send(s, 'booking')
  const owes = sms.slice(had).map(x => x.message).join('\n')
  const asks = (await admin('POST', `/api/bookings/${s.code}/pay`, { token: s.token }, `10.76.0.${++ip}`)).json?.amountPesewas
  check(r.status === 200 && /GHS 250(\.00)? to pay/.test(owes) && asks === 25000, `on credit: GHS 300 more, 100 by bank, 50 on its way back: 250 to pay, as the link asks (${owes.slice(0, 110)}; ${asks})`)

  console.log('== who may send')
  const signedOut = person(H)
  r = await send(s, 'booking', signedOut)
  check(r.status === 401 || r.status === 403, `signed out → refused (got ${r.status})`)
  r = await admin('POST', '/api/auth/admin/create-user', { email: MEMBER_EMAIL, password: MEMBER_PASSWORD, name: 'Message check member', role: 'user' })
  memberId = r.json?.user?.id
  await db.query(`UPDATE "user" SET email_verified = true WHERE id = $1`, [memberId])
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'member', now())`, [host, memberId])
  await sleep(11_000) // the sign-in rate-limit window (#126)
  const member = person(H)
  await member('POST', '/api/auth/sign-in/email', { email: MEMBER_EMAIL, password: MEMBER_PASSWORD })
  r = await send(s, 'booking', member)
  check(r.status === 403, `a member → 403 (got ${r.status})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM bank_transfer WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (productId) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  if (memberId) {
    for (const t of ['member', 'session', 'account']) await db.query(`DELETE FROM ${t} WHERE user_id = $1`, [memberId])
    await db.query(`DELETE FROM "user" WHERE id = $1`, [memberId])
  }
  await db.end()
  paystack.close()
  arkesel.close()
}

if (failures.length) {
  console.error(`\n${failures.length} message check(s) failed`)
  process.exit(1)
}
console.log('\nAll message checks passed')
