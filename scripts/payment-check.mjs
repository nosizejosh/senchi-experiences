#!/usr/bin/env node
/**
 * Paystack notices end to end (#37, #42; TRD Payments and Testing), against
 * a running server, its database and a stand-in Paystack this script runs
 * on port 4010. The server must start with NUXT_PAYSTACK_API_BASE pointing
 * at it and a test key (sk_test_…), as smoke.yml does.
 *
 * - charge.success is stored, answered 200 at once and processed by the job:
 *   the payment is paid, holds become booked places, the booking confirmed;
 * - the same notice again is stored once and applied once;
 * - a late payment takes its places again when they're free, and is
 *   refunded in full when they're gone; refund.processed then marks the
 *   booking refunded;
 * - paying in full goes on to paid; a balance makes a confirmed booking
 *   paid; a second payment for a paid booking goes back;
 * - Paystack disagreeing with our amount applies nothing;
 * - bad signatures are refused; other events and console tests are not
 *   booking payments; no customer details are stored;
 * - guest checkout (#36) takes the amount from the booking, reopens the same
 *   checkout on a second tap, checks with Paystack when the guest is back,
 *   and refuses a hold that ran out or a booking with nothing to pay.
 *
 * Usage: node scripts/payment-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS
 * and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Removes
 * what it made. Refuses to run when NODE_ENV=production.
 */
import { createHmac, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import pg from 'pg'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}

const failures = []
const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) failures.push(label)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

// ── A stand-in Paystack: what it says about each reference is set by the checks
const charges = new Map() // reference → { amount, status, id }
const refundsAsked = []
const inits = []
let nextId = 9_000_000
const fake = createServer((req, res) => {
  let body = ''
  req.on('data', c => { body += c })
  req.on('end', () => {
    const send = (code, json) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)) }
    if (req.headers.authorization !== `Bearer ${sk}`) return send(401, { status: false, message: 'Invalid key' })
    const verify = /^\/transaction\/verify\/(.+)$/.exec(req.url)
    if (verify) {
      const ref = decodeURIComponent(verify[1])
      const c = charges.get(ref)
      if (!c) return send(400, { status: false, message: 'Transaction reference not found' })
      return send(200, { status: true, message: 'ok', data: { status: c.status, amount: c.amount, currency: 'GHS', reference: ref, id: c.id, paid_at: new Date().toISOString(), channel: 'mobile_money', metadata: {} } })
    }
    if (req.url === '/refund' && req.method === 'POST') {
      const b = JSON.parse(body)
      const id = nextId++
      refundsAsked.push({ id, transaction: b.transaction, amount: b.amount })
      return send(200, { status: true, message: 'Refund has been queued', data: { id, transaction: { id: b.transaction }, amount: b.amount ?? 0, currency: 'GHS', status: 'pending' } })
    }
    if (req.url === '/transaction/initialize' && req.method === 'POST') {
      const b = JSON.parse(body)
      inits.push(b)
      return send(200, { status: true, message: 'Authorization URL created', data: { authorization_url: `https://checkout.paystack.test/${b.reference}`, access_code: `ac_${b.reference}`, reference: b.reference } })
    }
    send(404, { status: false, message: 'Not found' })
  })
})
await new Promise(r => fake.listen(4010, '127.0.0.1', r))

/** Sends a notice signed the legacy way (no signing secret set, as in CI) */
async function notify(event, data, { sign = true } = {}) {
  const raw = JSON.stringify({ event, data })
  const headers = { 'content-type': 'application/json' }
  if (sign) headers['x-paystack-signature'] = createHmac('sha512', sk).update(raw).digest('hex')
  else headers['x-paystack-signature'] = 'f'.repeat(128)
  const res = await fetch(`${H}/api/payments/webhooks/paystack`, { method: 'POST', headers, body: raw })
  return { status: res.status, json: await res.json().catch(() => null) }
}

/** Paystack says `reference` was paid `amount`, and sends the notice */
async function pay(reference, amount, { verified = amount, customer = true } = {}) {
  const id = nextId++
  charges.set(reference, { amount: verified, status: 'success', id })
  const r = await notify('charge.success', { id, reference, amount, currency: 'GHS', status: 'success', channel: 'mobile_money', paid_at: new Date().toISOString(), ...(customer ? { customer: { email: 'payer@example.com', phone: '+233249999999' }, authorization: { last4: '4081' } } : {}) })
  return { ...r, id }
}

const db = new pg.Client({ connectionString: url })
await db.connect()

/** Waits until the job has handled the notice */
async function handled(key) {
  for (let i = 0; i < 40; i++) {
    const row = (await db.query(`SELECT state, note FROM payment_event WHERE event_key = $1`, [key])).rows[0]
    if (row && row.state !== 'received') return row
    await sleep(500)
  }
  return (await db.query(`SELECT state, note FROM payment_event WHERE event_key = $1`, [key])).rows[0] ?? null
}

const iso = d => d.toISOString().slice(0, 10)
const inDays = n => iso(new Date(Date.now() + n * 86_400_000))
const SLUG = `test-payment-check-${randomUUID().slice(0, 6)}`
const contact = { name: 'Payment check guest', phone: '024 000 0001' }
let productId = null
const codes = new Set()
const eventKeys = []

function person() {
  const jar = new Map()
  return async function call(method, path, body, ip) {
    const headers = { origin: H }
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (ip) headers['x-forwarded-for'] = ip
    const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [p] = c.split(';')
      const i = p.indexOf('=')
      if (p.slice(i + 1)) jar.set(p.slice(0, i), p.slice(i + 1))
    }
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* empty */ }
    return { status: res.status, text, json }
  }
}

let ipN = 0
const admin = person()
/** A fresh booking for `guests` on the test departure; returns its view. The occasion's policy sets the deposit: standard is 30%, balance 7 days before; a day trip is paid in full */
async function book(guests, date = inDays(30), theme = 'anniversary-or-birthday') {
  const r = await admin('POST', '/api/bookings', { theme, date, guests, stops: [SLUG], idempotencyKey: randomUUID(), contact, acceptTerms: true }, `10.20.0.${++ipN}`)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  codes.add(r.json.code)
  return r.json
}
/** The payment row checkout (#36) would make; written directly here */
async function paymentRow(code, amount, purpose, attempt = 1) {
  const b = (await db.query(`SELECT b.id, b.organization_id, p.id AS payer FROM booking b JOIN booking_payer p ON p.booking_id = b.id AND p.number = 1 WHERE b.code = $1`, [code])).rows[0]
  const reference = `${code}-${attempt}`
  await db.query(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)`, [b.organization_id, b.id, b.payer, purpose, attempt, reference, amount])
  return reference
}
const bookingRow = async code => (await db.query(`SELECT status FROM booking WHERE code = $1`, [code])).rows[0]
const slotRow = async date => (await db.query(`SELECT capacity, held, booked FROM slot WHERE product_id = $1 AND on_date = $2`, [productId, date])).rows[0]

try {
  const host = (await db.query(`SELECT organization_id FROM product WHERE slug = 'senchi-f2' LIMIT 1`)).rows[0]?.organization_id
  if (!host) throw new Error('Seed the catalogue first (senchi-f2 missing)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Payment check cruise', 'per_person', 41100, 'instant', 'published', true, true, current_date)
    RETURNING id`, [host, SLUG])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 6, current_date)`, [host, productId])
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)

  console.log('== signatures and events')
  r = await notify('charge.success', { id: 1, reference: 'X-1', amount: 100 }, { sign: false })
  check(r.status === 401, `a bad signature is refused (got ${r.status})`)
  r = await notify('customeridentification.success', { id: 2 })
  check(r.status === 200 && (await db.query(`SELECT count(*)::int AS n FROM payment_event WHERE event_key LIKE 'customeridentification%'`)).rows[0].n === 0, 'an event we don\'t handle gets 200 and isn\'t stored')

  console.log('== a deposit confirms the booking (step 3 and 4)')
  const b1 = await book(2)
  check(b1.depositPesewas === 24660 && b1.totalPesewas === 82200, `deposit 30% of GH₵822.00 is GH₵246.60 (got ${b1.depositPesewas} of ${b1.totalPesewas})`)
  const ref1 = await paymentRow(b1.code, b1.depositPesewas, 'deposit')
  const t0 = Date.now()
  const p1 = await pay(ref1, b1.depositPesewas)
  eventKeys.push(`charge.success:${p1.id}`)
  check(p1.status === 200 && p1.json?.received === true && Date.now() - t0 < 2000, `answered 200 at once (${Date.now() - t0} ms)`)
  let ev = await handled(`charge.success:${p1.id}`)
  check(ev?.state === 'processed' && /confirmed/.test(ev.note), `the job processed it: ${ev?.state} / ${ev?.note}`)
  check((await bookingRow(b1.code)).status === 'confirmed', 'the booking is confirmed')
  const pr = (await db.query(`SELECT status, paystack_transaction_id, channel FROM payment WHERE reference = $1`, [ref1])).rows[0]
  check(pr.status === 'success' && Number(pr.paystack_transaction_id) === p1.id && pr.channel === 'mobile_money', 'the payment is paid, with Paystack\'s id and channel')
  let s = await slotRow(inDays(30))
  check(s.booked === 2 && s.held === 0, `its 2 places are booked, none held (got booked ${s.booked}, held ${s.held})`)
  const lines = (await db.query(`SELECT l.status FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [b1.code])).rows
  check(lines.every(l => l.status === 'accepted'), 'its line is accepted')
  const stored = (await db.query(`SELECT data::text AS d FROM payment_event WHERE event_key = $1`, [`charge.success:${p1.id}`])).rows[0].d
  check(!/payer@|249999999|4081/.test(stored), 'the stored notice has no customer email, phone or card')
  r = await admin('GET', `/api/bookings/${b1.code}?token=${encodeURIComponent(b1.token)}`)
  check(r.json?.paidPesewas === 24660 && r.json?.payments?.[0]?.status === 'success', 'the booking page shows GH₵246.60 paid')

  console.log('== the same notice twice (#42)')
  const raw = { id: p1.id, reference: ref1, amount: b1.depositPesewas, currency: 'GHS', status: 'success' }
  const [d1, d2] = await Promise.all([notify('charge.success', raw), notify('charge.success', raw)])
  check(d1.status === 200 && d2.status === 200 && (d1.json?.duplicate || d2.json?.duplicate), 'repeats get 200 and are known as repeats')
  const n = (await db.query(`SELECT count(*)::int AS n FROM payment_event WHERE event_key = $1`, [`charge.success:${p1.id}`])).rows[0].n
  check(n === 1, `stored once (got ${n})`)
  await sleep(1500)
  s = await slotRow(inDays(30))
  check(s.booked === 2, `places booked once (got ${s.booked})`)

  console.log('== the balance makes it paid')
  const ref1b = await paymentRow(b1.code, b1.balancePesewas, 'balance', 2)
  const p1b = await pay(ref1b, b1.balancePesewas)
  eventKeys.push(`charge.success:${p1b.id}`)
  ev = await handled(`charge.success:${p1b.id}`)
  check((await bookingRow(b1.code)).status === 'paid', `paid (${ev?.note})`)

  console.log('== a second payment for a paid booking goes back')
  const ref1c = await paymentRow(b1.code, b1.balancePesewas, 'balance', 3)
  const before = refundsAsked.length
  const p1c = await pay(ref1c, b1.balancePesewas)
  eventKeys.push(`charge.success:${p1c.id}`)
  ev = await handled(`charge.success:${p1c.id}`)
  const rf = (await db.query(`SELECT r.reason, r.status, r.amount_pesewas FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1`, [ref1c])).rows
  check(rf.length === 1 && rf[0].reason === 'overpaid' && rf[0].status === 'pending' && refundsAsked.length === before + 1 && refundsAsked.at(-1).amount === undefined, `refunded in full as overpaid (${ev?.note})`)
  check((await bookingRow(b1.code)).status === 'paid', 'the booking stays paid')

  console.log('== a late payment with its places still free')
  const b2 = await book(1)
  const ref2 = await paymentRow(b2.code, b2.depositPesewas, 'deposit')
  await db.query(`UPDATE hold SET expires_at = now() - interval '1 minute' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b2.code])
  await db.query(`UPDATE booking SET hold_expires_at = now() - interval '1 minute', status = 'expired' WHERE code = $1`, [b2.code])
  const p2 = await pay(ref2, b2.depositPesewas)
  eventKeys.push(`charge.success:${p2.id}`)
  ev = await handled(`charge.success:${p2.id}`)
  check((await bookingRow(b2.code)).status === 'confirmed', `confirmed after all (${ev?.note})`)
  s = await slotRow(inDays(30))
  check(s.booked === 3, `its place is booked (got ${s.booked})`)

  console.log('== a late payment whose places went to someone else')
  const b3 = await book(2)
  const ref3 = await paymentRow(b3.code, b3.depositPesewas, 'deposit')
  await db.query(`UPDATE hold SET expires_at = now() - interval '1 minute' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b3.code])
  await db.query(`UPDATE booking SET hold_expires_at = now() - interval '1 minute' WHERE code = $1`, [b3.code])
  const b4 = await book(3) // takes the last 3 of 6 places while b3's hold has run out
  const p3 = await pay(ref3, b3.depositPesewas)
  eventKeys.push(`charge.success:${p3.id}`)
  ev = await handled(`charge.success:${p3.id}`)
  const rf3 = (await db.query(`SELECT r.reason, r.status, r.paystack_refund_id FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1`, [ref3])).rows
  check(rf3.length === 1 && rf3[0].reason === 'late_payment' && rf3[0].status === 'pending', `refunded in full as a late payment (${ev?.note})`)
  check((await bookingRow(b3.code)).status !== 'confirmed', `not confirmed (got ${(await bookingRow(b3.code)).status})`)
  s = await slotRow(inDays(30))
  check(s.booked === 3 && s.held === 3 && s.booked + s.held <= s.capacity, `never oversold: ${s.booked} booked + ${s.held} held of ${s.capacity}`)
  codes.add(b4.code)

  console.log('== refund.processed marks it refunded')
  const rp = await notify('refund.processed', { id: Number(rf3[0].paystack_refund_id), transaction_reference: ref3, amount: b3.depositPesewas, currency: 'GHS', status: 'processed' })
  eventKeys.push(`refund.processed:${rf3[0].paystack_refund_id}`)
  ev = await handled(`refund.processed:${rf3[0].paystack_refund_id}`)
  check(rp.status === 200 && (await bookingRow(b3.code)).status === 'refunded', `booking refunded (${ev?.note})`)
  r = await admin('GET', `/api/bookings/${b3.code}?token=${encodeURIComponent(b3.token)}`)
  check(r.json?.paidPesewas === b3.depositPesewas && r.json?.refundedPesewas === b3.depositPesewas && r.json?.netPesewas === 0, 'its page shows paid and refunded, nothing kept')

  console.log('== paying in full goes on to paid (D57)')
  const b5 = await book(1, inDays(3))
  check(b5.depositPesewas === b5.totalPesewas && b5.balancePesewas === 0, 'inside the balance window the deposit is the total')
  const b5b = await book(1, inDays(31), 'lake-day-out')
  check(b5b.depositPesewas === b5b.totalPesewas && b5b.totalPesewas === 41100, 'a day trip is paid in full: GH₵411.00')
  codes.add(b5b.code)
  const ref5 = await paymentRow(b5.code, b5.totalPesewas, 'full')
  const p5 = await pay(ref5, b5.totalPesewas)
  eventKeys.push(`charge.success:${p5.id}`)
  ev = await handled(`charge.success:${p5.id}`)
  check((await bookingRow(b5.code)).status === 'paid', `paid (${ev?.note})`)
  const steps = (await db.query(`SELECT action FROM audit_log WHERE target_id = $1 AND category = 'booking' ORDER BY created_at, id`, [b5.code])).rows.map(x => x.action)
  check(steps.join() === 'booking.submitted,booking.confirmed,booking.paid', `audited step by step (${steps.join(' → ')})`)

  console.log('== Paystack disagrees with our amount')
  const b6 = await book(1, inDays(31))
  const ref6 = await paymentRow(b6.code, b6.depositPesewas, 'deposit')
  const p6 = await pay(ref6, 100, { verified: 100 })
  eventKeys.push(`charge.success:${p6.id}`)
  ev = await handled(`charge.success:${p6.id}`)
  const st6 = (await db.query(`SELECT status FROM payment WHERE reference = $1`, [ref6])).rows[0].status
  check(st6 === 'mismatch' && (await bookingRow(b6.code)).status === 'awaiting_payment', `nothing applied: payment ${st6} (${ev?.note})`)

  console.log('== a console test charge is not a booking payment')
  const p7 = await pay(`TEST-${Date.now().toString(36).toUpperCase()}-1`, 100, { customer: false })
  eventKeys.push(`charge.success:${p7.id}`)
  ev = await handled(`charge.success:${p7.id}`)
  check(ev?.state === 'ignored', `ignored (${ev?.state} / ${ev?.note})`)
  r = await admin('GET', '/api/payments/events')
  check(r.status === 200 && r.json.some(e => e.state === 'processed') && r.json.some(e => e.state === 'ignored'), 'System → Payments lists the notices with how each was handled')

  console.log('== guest checkout: the amount comes from the booking (#36)')
  const g = person() // signed out: the token is the key
  const c1 = await book(2, inDays(32))
  r = await g('POST', `/api/bookings/${c1.code}/pay`, { token: 'x'.repeat(40) })
  check(r.status === 404, `a wrong token: 404 (got ${r.status})`)
  const before36 = inits.length
  r = await g('POST', `/api/bookings/${c1.code}/pay`, { token: c1.token, amountPesewas: 100, returnTo: '//evil.example.com/x' })
  const init = inits.at(-1)
  check(r.status === 200 && r.json?.amountPesewas === c1.depositPesewas && r.json?.reference === `${c1.code}-1` && r.json?.purpose === 'deposit' && r.json?.reused === false, `the deposit, GH₵${(c1.depositPesewas / 100).toFixed(2)}, with reference ${c1.code}-1 (got ${r.status} ${r.json?.amountPesewas} ${r.json?.reference})`)
  check(inits.length === before36 + 1 && init.amount === c1.depositPesewas && init.currency === 'GHS' && init.channels.join() === 'mobile_money,card', 'Paystack was asked for that amount in cedis, mobile money and card')
  check(init.callback_url === `${H}/booking/${c1.code}?token=${encodeURIComponent(c1.token)}`, `an outside return address is ignored (back to ${init.callback_url})`)
  check(init.email === 'ci+' + c1.code.toLowerCase() + '@example.com' || /\+snch-/.test(init.email), `a guest with only a phone gets the contact address tagged with the code (${init.email})`)
  r = await g('POST', `/api/bookings/${c1.code}/pay`, { token: c1.token })
  check(r.json?.reused === true && r.json?.reference === `${c1.code}-1` && inits.length === before36 + 1, 'a second tap reopens the same checkout')
  const [t1, t2] = await Promise.all([g('POST', `/api/bookings/${c1.code}/pay`, { token: c1.token }), g('POST', `/api/bookings/${c1.code}/pay`, { token: c1.token })])
  check(t1.json?.reference === `${c1.code}-1` && t2.json?.reference === `${c1.code}-1`, 'two taps at once: still one checkout')

  console.log('== back from Paystack: the page asks the server to check (#36)')
  charges.set(`${c1.code}-1`, { amount: c1.depositPesewas, status: 'success', id: nextId++ })
  let st = null
  for (let i = 0; i < 20 && st !== 'confirmed'; i++) {
    r = await g('GET', `/api/bookings/${c1.code}?token=${encodeURIComponent(c1.token)}&check=1`)
    st = r.json?.status
    if (st !== 'confirmed') await sleep(1000)
  }
  check(st === 'confirmed' && r.json?.paidPesewas === c1.depositPesewas, `confirmed by the server's own check, before any notice (got ${st})`)
  r = await g('POST', `/api/bookings/${c1.code}/pay`, { token: c1.token })
  check(r.status === 200 && r.json?.amountPesewas === c1.balancePesewas && r.json?.purpose === 'balance' && r.json?.reference === `${c1.code}-2`, `then the balance, GH₵${(c1.balancePesewas / 100).toFixed(2)}, as ${c1.code}-2 (got ${r.json?.amountPesewas} ${r.json?.reference})`)
  const late = await notify('charge.success', { id: charges.get(`${c1.code}-1`).id, reference: `${c1.code}-1`, amount: c1.depositPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${charges.get(`${c1.code}-1`).id}`)
  ev = await handled(`charge.success:${charges.get(`${c1.code}-1`).id}`)
  check(late.status === 200 && /already applied/.test(ev?.note ?? ''), `the notice arriving afterwards changes nothing (${ev?.note})`)

  console.log('== nothing to pay, or too late (#36)')
  const c2 = await book(1, inDays(33))
  await db.query(`UPDATE booking SET hold_expires_at = now() - interval '1 second' WHERE code = $1`, [c2.code])
  r = await g('POST', `/api/bookings/${c2.code}/pay`, { token: c2.token })
  check(r.status === 409 && /ran out/.test(r.text), `the hold ran out: 409 (got ${r.status})`)
  r = await g('POST', `/api/bookings/${b1.code}/pay`, { token: b1.token })
  check(r.status === 409 && /nothing to pay/i.test(r.text), `a paid booking: nothing to pay (got ${r.status})`)
  const q = await admin('POST', '/api/bookings', { theme: 'team-day-out', date: inDays(40), guests: 25, idempotencyKey: randomUUID(), contact, acceptTerms: true }, '10.21.0.1')
  codes.add(q.json?.code)
  r = await g('POST', `/api/bookings/${q.json?.code}/pay`, { token: q.json?.token })
  check(r.status === 409 && /quote/.test(r.text), `a request waiting for a quote can't be paid (got ${r.status})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (productId) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.end()
  fake.close()
}

if (failures.length) {
  console.error(`\n${failures.length} payment check(s) failed`)
  process.exit(1)
}
console.log('\nAll payment checks passed')
