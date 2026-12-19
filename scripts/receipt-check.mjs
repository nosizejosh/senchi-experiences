#!/usr/bin/env node
/**
 * Receipts after each payment and refund (#41, D101), against a running
 * server, its database and a stand-in Paystack (scripts/lib).
 *
 * - a verified payment sends one receipt to its payer, through the outbox
 *   (D88): a guest's address is held while sending isn't live, an allowlisted
 *   one isn't; a phone-only payer gets it by SMS (#44, D102) through a
 *   stand-in Arkesel on NUXT_SMS_API_BASE: held for a guest's number, sent
 *   for an allowlisted one, in plain characters with the code and link;
 * - a payer who gave both an email and a phone gets one receipt per channel
 *   (#463, D148): both sent for allowlisted addresses (one SMS, none more on a
 *   repeated notice), both held for a guest's, and an audit row per channel
 *   with neither the address nor the number;
 * - Paystack's notice twice still means one receipt;
 * - a processed refund sends its own receipt;
 * - the guest's address is never stored with the receipt.
 *
 * Usage: node scripts/receipt-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds; the server needs NUXT_PUBLIC_SELLER_NAME, NUXT_APP_NAME,
 * NUXT_APP_NOTIFY_EMAIL and NUXT_APP_URL, and for SMS NUXT_SMS_PROVIDER=arkesel,
 * NUXT_SMS_API_KEY, NUXT_SMS_SENDER_ID, NUXT_SMS_API_BASE=http://localhost:4011
 * and +233240000099 on NUXT_MESSAGES_ALLOWLIST. Removes what it made. Refuses to
 * run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, fakePaystack, handled, inDays, notify, person, sleep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_MESSAGES_LIVE: live } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const { NUXT_SMS_API_BASE: smsBase, NUXT_SMS_API_KEY: smsKey, NUXT_MESSAGES_ALLOWLIST: allowlist } = process.env
if (!smsBase?.startsWith('http://localhost:') || !smsKey || !allowlist?.includes('+233240000099')) {
  console.error('Set NUXT_SMS_API_BASE=http://localhost:4011, NUXT_SMS_API_KEY and +233240000099 on NUXT_MESSAGES_ALLOWLIST (here and on the server)')
  process.exit(2)
}
if (live === 'true') {
  console.error('Refusing to run with NUXT_MESSAGES_LIVE=true: it would email the test guests')
  process.exit(2)
}

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
// Charge ids of our own, so a notice can't collide with one another check left stored
paystack.state.nextId = 30_000_000 + Math.floor(Math.random() * 1_000_000) * 10
// A stand-in Arkesel: records what it is asked to send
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
const admin = person(H)
const suffix = randomUUID().slice(0, 6)
const STOP = `test-receipt-boat-${suffix}`
const GUEST = 'receipt-check@example.test'
const ADMIN = adminEmails.split(',')[0].trim()
const codes = new Set()
const eventKeys = []
let productId = null
let twoFactorUser = null
let ip = 0

async function book(contact) {
  const r = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: inDays(30), guests: 2, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Receipt check guest', ...contact }, acceptTerms: true }, `10.71.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  return r.json
}
/** Opens the checkout, then Paystack says it's paid; returns the payment's id */
async function pay(b, again = false) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.71.1.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  // The second notice is a new event for the same charge, as Paystack's retries are; 'together' sends both at once
  const ids = again ? [id, id + 100000] : [id]
  const one = async (n) => {
    await notify(H, sk, 'charge.success', { id: n, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
    eventKeys.push(`charge.success:${n}`)
    await handled(db, `charge.success:${n}`, 80)
  }
  if (again === 'together') await Promise.all(ids.map(one))
  else for (const n of ids) await one(n)
  return (await db.query(`SELECT id FROM payment WHERE reference = $1`, [c.json.reference])).rows[0].id
}
/** Waits for the receipt job on one channel */
async function receiptForChannel(kind, subjectId, channel) {
  for (let i = 0; i < 60; i++) {
    const rows = (await db.query(`SELECT status, error, provider_id FROM receipt WHERE kind = $1 AND subject_id = $2 AND channel = $3`, [kind, subjectId, channel])).rows
    if (rows.length && rows[0].status !== 'sending') return rows
    await sleep(500)
  }
  return (await db.query(`SELECT status, error, provider_id FROM receipt WHERE kind = $1 AND subject_id = $2 AND channel = $3`, [kind, subjectId, channel])).rows
}
/** Waits for the receipt job */
async function receiptFor(kind, subjectId) {
  for (let i = 0; i < 60; i++) {
    const rows = (await db.query(`SELECT status, error, provider_id FROM receipt WHERE kind = $1 AND subject_id = $2`, [kind, subjectId])).rows
    if (rows.length && rows[0].status !== 'sending') return rows
    await sleep(500)
  }
  return (await db.query(`SELECT status, error, provider_id FROM receipt WHERE kind = $1 AND subject_id = $2`, [kind, subjectId])).rows
}

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Receipt check boat', 'per_person', 20000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, STOP])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 30, current_date)`, [host, productId])
  const r0 = await admin('POST', '/api/auth/sign-in/email', { email: ADMIN, password: adminPassword })
  if (r0.status !== 200) throw new Error(`admin sign-in returned ${r0.status}`)

  console.log('== a guest\'s receipt is held by the outbox while sending isn\'t live, once however often Paystack tells us')
  const b1 = await book({ email: GUEST })
  const p1 = await pay(b1, true)
  let rows = await receiptFor('payment', p1)
  check(rows.length === 1 && rows[0].status === 'held', `one receipt, held (${rows.map(x => x.status).join(', ')}: ${rows[0]?.error})`)
  console.log('== two notices at the same moment still send one receipt')
  const b1b = await book({ email: GUEST })
  const p1b = await pay(b1b, 'together')
  rows = await receiptFor('payment', p1b)
  check(rows.length === 1 && rows[0].status === 'held', `one receipt row, held (${rows.map(x => x.status).join(', ')})`)
  if (process.env.SERVER_LOG) {
    await sleep(500)
    const n = readFileSync(process.env.SERVER_LOG, 'utf8').split('\n').filter(l => l.includes('[outbox] email held') && l.includes(`paid for ${b1b.code}`)).length
    check(n === 1, `the outbox saw it once (${n})`)
  }
  if (process.env.SERVER_LOG) {
    console.log('== a job finding the receipt being sent by another stays out; one left sending by a crash is sent again')
    const outboxed = () => readFileSync(process.env.SERVER_LOG, 'utf8').split('\n').filter(l => l.includes('[outbox] email held') && l.includes(`paid for ${b1.code}`)).length
    const boss = new PgBoss({ connectionString: url, schema: 'pgboss', max: 1, supervise: false, schedule: false, migrate: false })
    await boss.start()
    const before = outboxed()
    await db.query(`UPDATE receipt SET status = 'sending', updated_at = now() WHERE kind = 'payment' AND subject_id = $1`, [p1])
    await boss.send('receipts.send', { kind: 'payment', id: p1 })
    await sleep(4000)
    rows = (await db.query(`SELECT status FROM receipt WHERE kind = 'payment' AND subject_id = $1`, [p1])).rows
    check(rows[0]?.status === 'sending' && outboxed() === before, `left alone while another job is sending (${rows[0]?.status}, outbox ${before} -> ${outboxed()})`)
    await db.query(`UPDATE receipt SET updated_at = now() - interval '11 minutes' WHERE kind = 'payment' AND subject_id = $1`, [p1])
    await boss.send('receipts.send', { kind: 'payment', id: p1 })
    rows = await receiptFor('payment', p1)
    check(rows[0]?.status === 'held' && outboxed() === before + 1, `sent once more after 10 minutes stuck (${rows[0]?.status}, outbox ${before} -> ${outboxed()})`)
    await boss.stop({ graceful: false })
  }
  const stored = JSON.stringify((await db.query(`SELECT * FROM receipt WHERE subject_id = $1`, [p1])).rows)
  check(!stored.includes(GUEST) && !stored.includes('Receipt check guest'), 'the address and name are not stored with it')

  console.log('== an allowlisted address isn\'t held')
  const b2 = await book({ email: ADMIN })
  const p2 = await pay(b2)
  rows = await receiptFor('payment', p2)
  check(rows.length === 1 && (rows[0].status === 'sent' || (rows[0].status === 'not_configured' && rows[0].error === 'NUXT_RESEND_API_KEY not set')), `sent, or not configured only for the missing email key: every other setting is there (${rows[0]?.status}: ${rows[0]?.error ?? 'ok'})`)

  console.log('== a phone-only payer gets it by SMS: held for a guest\'s number, sent for an allowlisted one')
  const b3 = await book({ phone: '024 000 0009' })
  const p3 = await pay(b3)
  rows = (await receiptForChannel('payment', p3, 'sms'))
  check(rows.length === 1 && rows[0].status === 'held', `the guest's SMS is held (${rows[0]?.status}: ${rows[0]?.error})`)
  check(!sms.some(m => m.message.includes(b3.code)), 'nothing reached Arkesel for it')
  check(!JSON.stringify((await db.query(`SELECT * FROM receipt WHERE subject_id = $1`, [p3])).rows).includes('240000009'), 'the number is not stored with it')
  const b4 = await book({ phone: '024 000 0099' })
  const p4 = await pay(b4)
  rows = (await receiptForChannel('payment', p4, 'sms'))
  const m4 = sms.find(m => m.message.includes(b4.code))
  check(rows.length === 1 && rows[0].status === 'sent' && rows[0].provider_id === `ark-${sms.indexOf(m4) + 1}`, `the allowlisted SMS is sent, with Arkesel's id (${rows[0]?.status}: ${rows[0]?.error ?? rows[0]?.provider_id})`)
  check(m4?.path === '/api/v2/sms/send' && JSON.stringify(m4?.recipients) === '["233240000099"]' && /^[A-Za-z0-9]{3,11}$/.test(m4?.sender ?? ''), `to the allowlisted number from the sender ID (${m4?.path} ${m4?.sender})`)
  check(/GHS [\d,]+\.\d\d paid for /.test(m4?.message ?? '') && m4.message.includes(`/booking/${b4.code}?token=`) && /^[\x20-\x7E]+$/.test(m4.message) && m4.message.length <= 306, `plain characters, the amount, the link, two parts at most (${m4?.message.length} characters)`)
  const n4 = sms.length
  const pay4 = (await db.query(`SELECT reference, amount_pesewas FROM payment WHERE id = $1`, [p4])).rows[0]
  const again4 = paystack.state.nextId++
  await notify(H, sk, 'charge.success', { id: again4, reference: pay4.reference, amount: pay4.amount_pesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${again4}`)
  await handled(db, `charge.success:${again4}`, 80)
  await sleep(1500)
  check(sms.length === n4, `a repeated notice sends no second SMS (${n4} -> ${sms.length})`)

  console.log('== a payer who gave both an email and a phone: one receipt per channel, audited without the address (#463, D148)')
  const b5 = await book({ email: ADMIN, phone: '024 000 0099' })
  const p5 = await pay(b5)
  const sms5 = (await receiptForChannel('payment', p5, 'sms'))
  const email5 = (await receiptForChannel('payment', p5, 'email'))
  check(sms5.length === 1 && sms5[0].status === 'sent', `allowlisted: the SMS is sent (${sms5.map(x => x.status).join(', ')}: ${sms5[0]?.error ?? 'ok'})`)
  check(email5.length === 1 && (email5[0].status === 'sent' || (email5[0].status === 'not_configured' && email5[0].error === 'NUXT_RESEND_API_KEY not set')), `and the email is sent, or not configured only for the missing key (${email5.map(x => x.status).join(', ')}: ${email5[0]?.error ?? 'ok'})`)
  check(sms.filter(m => m.message.includes(b5.code)).length === 1, 'one SMS at Arkesel for it')
  const n5 = sms.length
  const pay5 = (await db.query(`SELECT reference, amount_pesewas FROM payment WHERE id = $1`, [p5])).rows[0]
  const again5 = paystack.state.nextId++
  await notify(H, sk, 'charge.success', { id: again5, reference: pay5.reference, amount: pay5.amount_pesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${again5}`)
  await handled(db, `charge.success:${again5}`, 80)
  await sleep(1500)
  const rows5 = (await db.query(`SELECT channel FROM receipt WHERE kind = 'payment' AND subject_id = $1`, [p5])).rows
  check(sms.length === n5 && rows5.length === 2, `a repeated notice sends nothing more and adds no row (${n5} -> ${sms.length} SMS, ${rows5.length} rows)`)
  const b6 = await book({ email: GUEST, phone: '024 000 0009' })
  const p6 = await pay(b6)
  const sms6 = (await receiptForChannel('payment', p6, 'sms'))
  const email6 = (await receiptForChannel('payment', p6, 'email'))
  check(sms6[0]?.status === 'held' && email6[0]?.status === 'held' && sms6.length === 1 && email6.length === 1, `a guest's: both held (sms ${sms6[0]?.status}, email ${email6[0]?.status})`)
  check(!sms.some(m => m.message.includes(b6.code)), 'nothing reached Arkesel for it')
  for (const [b, label] of [[b5, 'allowlisted'], [b6, 'guest']]) {
    const audits = (await db.query(`SELECT a.status, a.details FROM audit_log a JOIN booking bk ON bk.id::text = a.target_id WHERE a.category = 'messages' AND bk.code = $1`, [b.code])).rows
    // A row per attempt: a channel that failed or wasn't configured is tried again on a repeated notice (D148), one sent or held isn't
    const channels = audits.map(x => JSON.parse(x.details).channel)
    const text = JSON.stringify(audits)
    check([...new Set(channels)].sort().join() === 'email,sms' && channels.filter(c => c === 'sms').length === 1, `${label}: audited on both channels, the SMS once (${channels.sort().join()})`)
    check(!text.includes(ADMIN) && !text.includes(GUEST) && !/24 ?000 ?00(09|99)/.test(text), `${label}: neither the address nor the number in them`)
  }

  console.log('== a processed refund sends its own receipt')
  twoFactorUser = (await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1 RETURNING id`, [ADMIN])).rows[0]?.id
  const ref = (await db.query(`SELECT reference FROM payment WHERE id = $1`, [p1])).rows[0].reference
  const rf = await admin('POST', '/api/payments/refunds', { reference: ref, amountPesewas: 5000 })
  check(rf.status === 200, `a partial refund of 50.00 started (got ${rf.status})`)
  const pending = (await db.query(`SELECT id, paystack_refund_id FROM payment_refund WHERE payment_id = $1`, [p1])).rows[0]
  rows = await receiptFor('refund', pending.id)
  check(rows.length === 0, 'nothing before Paystack processes it')
  await notify(H, sk, 'refund.processed', { id: Number(pending.paystack_refund_id), transaction_reference: ref, amount: 5000, currency: 'GHS', status: 'processed' })
  eventKeys.push(`refund.processed:${pending.paystack_refund_id}`)
  await handled(db, `refund.processed:${pending.paystack_refund_id}`, 80)
  rows = await receiptFor('refund', pending.id)
  check(rows.length === 1 && rows[0].status === 'held', `the refund's receipt, held for the guest (${rows[0]?.status})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (twoFactorUser) await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [twoFactorUser])
  if (productId) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.end()
  paystack.close()
  arkesel.close()
}

if (failures.length) {
  console.error(`\n${failures.length} receipt check(s) failed`)
  process.exit(1)
}
console.log('\nAll receipt checks passed')
