#!/usr/bin/env node
/**
 * Paystack takes a refund and its answer is lost (#752, D318), on each way
 * the site sends one, against a running server, its database and a stand-in
 * Paystack that drops the connection after taking the request (`refundLost`
 * in scripts/lib/money-test.mjs):
 *
 * - staff cancel a booking; a late payment whose places went (sent by
 *   itself, in a job that retries); a partner's no; System → Payments, for a
 *   booking's payment and for a console test charge;
 * - each time: Paystack is asked once, the refund stays pending, one item is
 *   raised for a person saying to look in Paystack first, nobody is told
 *   Paystack refused it, and it can't be sent again;
 * - a refund still waiting for Paystack, or cut off by a restart, stops the
 *   same part being sent again by hand;
 * - a refund that Paystack later says failed, on that payment, is raised;
 * - a clear no is still a failed refund that can be tried again.
 *
 * A partner's no puts every refund it owes on record before the first is
 * sent, so a server that stops there loses none (#792, D343).
 *
 * And Paystack's news of a refund as its docs show it, with no id and the
 * amount as text (#777, D341): it finds the refund by our own reference, or
 * by the payment and amount; one that could be about either of two is raised
 * and settles neither; it closes a refund whose answer was lost.
 *
 * A lost answer is looked for by our own reference and closed by itself when
 * Paystack has it (#778, D368); clearly not there, the refund is sent once
 * more with the same reference; still unclear, it is raised, and then only
 * looked for. The five-minute sweep does the same for one a stop cut off, and
 * raises what a stop kept from Josh: a refused refund, a company's transfer to
 * pay back, an item never sent (#847).
 *
 * A refund made by hand for a cheaper day (#1062, D395): nothing is asked for
 * until the booking moves, then the rise if it later costs more; a goodwill
 * never, and the setting says which one it is when nobody does.
 *
 * And money given back as a goodwill (#918, D391): the booking page, the back
 * office, Today, "Email their booking", the receipt and checkout ask for the same
 * amount; paid and completed owe nothing; a second payment still goes back; a
 * paid booking an earlier change had put back to booked is paid again by its
 * migration; a refund for a cheaper weather change is off the price instead.
 *
 * Weather changes are in weather-change-check.mjs and weather-shares-check.mjs,
 * the split's deadline in split-check.mjs, in-stay orders in in-stay-check.mjs.
 *
 * Usage: node scripts/refund-lost-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SMS_API_BASE
 * (localhost), NUXT_SMS_API_KEY, +233240000099 on NUXT_MESSAGES_ALLOWLIST,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, fakePaystack, handled, inDays, notify, person, refundNotice, sleep, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_SMS_API_BASE: smsBase, NUXT_MESSAGES_ALLOWLIST: allowlist } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword || !smsBase?.startsWith('http://localhost:') || !allowlist?.includes('+233240000099')) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD, NUXT_SMS_API_BASE (localhost) and +233240000099 on NUXT_MESSAGES_ALLOWLIST must be set')
  process.exit(2)
}

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
boss.on('error', () => {})
await boss.start()
const admin = person(H)
const suffix = randomUUID().slice(0, 6)
const SLUG = `test-lost-${suffix}`
const ASK = `test-lost-ask-${suffix}`
const TEST_REF = `TEST-LOST${suffix.toUpperCase()}-1`
const adminEmail = adminEmails.split(',')[0].trim()
const codes = new Set()
const eventKeys = []
const productIds = []
let twoStepWas = null
let ip = 0

/** The stand-in Arkesel, for what a guest on the allowlist is texted */
const texts = []
const arkesel = createServer((req, res) => {
  let body = ''
  req.on('data', d => (body += d))
  req.on('end', () => {
    texts.push(JSON.parse(body || '{}'))
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ status: 'success', data: [{ recipient: '233240000099', id: `ark-${texts.length}` }] }))
  })
})
await new Promise(ok => arkesel.listen(Number(new URL(smsBase).port), ok))

async function book(stops, guests = 2, date = inDays(30), phone = '024 000 0005') {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date, guests, stops, idempotencyKey: randomUUID(), contact: { name: 'Lost refund guest', phone }, acceptTerms: true }, `10.97.0.${++ip}`)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  codes.add(r.json.code)
  return r.json
}
async function checkout(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.98.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  return c.json
}
/** Paystack says it's paid; returns the charge's id and how the notice was handled */
async function paid(c) {
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.reference, { amount: c.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.reference, amount: c.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  return { id, row: await handled(db, `charge.success:${id}`) }
}
const rows = async reference => (await db.query(`SELECT r.id, r.status, r.amount_pesewas AS amount, r.paystack_refund_id AS paystack FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1 ORDER BY r.created_at`, [reference])).rows
const items = async reference => (await db.query(`SELECT id, kind, status, dedupe_key AS key, detail FROM money_attention WHERE reference = $1 ORDER BY created_at`, [reference])).rows
const asked = id => paystack.state.refunds.filter(x => x.transaction === id).length
const refund = (reference, amountPesewas) => admin('POST', '/api/payments/refunds', { reference, ...(amountPesewas ? { amountPesewas } : {}) })
async function lost(send) {
  paystack.state.refundLost = true
  try { return await send() }
  finally { paystack.state.refundLost = false }
}
/**
 * Paystack's list of refunds by reference (#778), as its docs show it
 * (https://paystack.com/docs/api/refund/#list): `knows` answers it. `drops`
 * loses the next refund before Paystack has it, so it isn't in the list.
 */
let knows = false
let drops = 0
const looked = []
const statusOf = new Map()
paystack.state.route = ({ method, url, body, send, req }) => {
  if (url.pathname !== '/refund') return false
  if (method === 'POST' && drops > 0) {
    drops--
    looked.push(`dropped:${JSON.parse(body).reference}`)
    req.socket.destroy()
    return true
  }
  if (method !== 'GET' || !knows) return false
  const ours = url.searchParams.get('reference')
  looked.push(ours)
  const found = paystack.state.refunds.filter(x => x.reference?.toLowerCase() === ours?.toLowerCase())
  const paid = x => [...paystack.state.charges.values()].find(c => c.id === x.transaction)?.amount
  send(200, { status: true, message: 'Refunds retrieved', data: found.map(x => ({ id: x.id, integration: 412829, domain: 'test', transaction: x.transaction, dispute: null, amount: x.amount ?? paid(x), deducted_amount: 0, currency: 'GHS', channel: 'mobile_money', fully_deducted: false, refunded_by: 'x@example.com', refunded_at: null, expected_at: null, settlement: null, customer_note: null, merchant_note: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), status: statusOf.get(x.id) ?? 'pending' })), meta: { total: found.length, skipped: 0, perPage: 50, page: 1, pageCount: 1 } })
  return true
}
/** Runs the five-minute payment sweep now and waits for it */
async function sweep() {
  const id = await boss.send('payments.event-sweep', {})
  for (let i = 0; i < 60; i++) {
    const j = (await db.query('SELECT state FROM pgboss.job WHERE id = $1', [id])).rows[0]
    if (j && ['completed', 'failed'].includes(j.state)) return j.state
    await sleep(500)
  }
  return 'timeout'
}
/** What must hold after any lost answer, then a person tries to send it again from System → Payments */
async function heldFor(what, reference, id, amount) {
  const r = await rows(reference)
  check(r.length === 1 && r[0].status === 'pending' && r[0].amount === amount, `${what}: the refund stays pending (${JSON.stringify(r.map(x => [x.status, x.amount]))})`)
  const a = await items(reference)
  const unclear = a.filter(x => /no clear answer/.test(x.detail) && /before/.test(x.detail))
  check(unclear.length === 1 && unclear[0].status === 'open' && unclear[0].key === `refund_unsent:${r[0]?.id}`, `${what}: raised once for a person to look in Paystack (${a.map(x => x.key.split(':')[0]).join(', ') || 'nothing'})`)
  check(!a.some(x => /refused/.test(x.detail)), `${what}: nobody is told Paystack refused it`)
  const again = await refund(reference)
  check(again.status === 409 && asked(id) === 1, `${what}: it can't be sent again: ${again.status}, Paystack asked ${asked(id)} time(s)`)
}

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await db.query(`SELECT two_factor_enabled AS was FROM "user" WHERE email = $1`, [adminEmail])).rows[0].was
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  for (const [slug, mode] of [[SLUG, 'instant'], [ASK, 'on_request']]) {
    const id = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Lost refund outing', 'per_person', 10000, $3, 'published', true, true, current_date) RETURNING id`, [host, slug, mode])).rows[0].id
    productIds.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
      VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{09:00}', 2, current_date)`, [host, id])
  }

  console.log('== staff cancel a booking')
  const a = await book([SLUG])
  const ac = await checkout(a)
  const ap = await paid(ac)
  r = await lost(() => admin('POST', `/api/host/senchi/bookings/${a.code}/cancel`, { why: 'full_refund', expectRefundPesewas: ac.amountPesewas, reason: 'Lost answer check' }))
  check(r.status === 200 && r.json?.status === 'cancelled' && r.json.refundsUnclear?.join() === ac.reference && !r.json.refundsNotStarted?.length && !r.json.refundsStarted?.length, `cancelled; the refund is reported as unclear, not as refused (${r.status} ${JSON.stringify({ started: r.json?.refundsStarted, not: r.json?.refundsNotStarted, unclear: r.json?.refundsUnclear })})`)
  await heldFor('cancelling', ac.reference, ap.id, ac.amountPesewas)
  const seen = (await admin('GET', `/api/bookings/${a.code}?token=${encodeURIComponent(a.token)}`)).json
  check(seen?.refundPendingPesewas === ac.amountPesewas, `the guest's page counts it as on its way (${seen?.refundPendingPesewas})`)

  console.log('== a late payment whose places went, sent back by itself')
  const b = await book([SLUG], 2, inDays(31))
  const bc = await checkout(b)
  await db.query(`UPDATE hold SET expires_at = now() - interval '1 minute' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])
  await db.query(`UPDATE booking SET hold_expires_at = now() - interval '1 minute' WHERE code = $1`, [b.code])
  await book([SLUG], 2, inDays(31)) // takes both places
  // The job waits 20 seconds before it tries a failed notice again: long enough here for a second refund to show
  const bp = await lost(async () => {
    const p = await paid(bc)
    await sleep(8000)
    return p
  })
  check(bp.row?.state === 'processed' && /no clear answer/.test(bp.row.note ?? ''), `the notice is handled, and says so (${bp.row?.state}: ${bp.row?.note})`)
  await heldFor('late payment', bc.reference, bp.id, bc.amountPesewas)

  console.log('== a partner says no')
  const c = await book([ASK], 1, inDays(32))
  const cc = await checkout(c)
  const cp = await paid(cc)
  r = await lost(() => admin('POST', `/api/host/senchi/bookings/${c.code}/lines/${ASK}/answer`, { answer: 'decline' }))
  const no = (await db.query(`SELECT detail FROM money_attention WHERE dedupe_key = $1`, [`partner_declined:${c.code}`])).rows[0]?.detail ?? ''
  const refused = (await db.query(`SELECT detail FROM money_attention WHERE booking_code = $1 AND detail LIKE '%refused%'`, [c.code])).rows
  check(r.status === 200 && /no clear answer/.test(no) && !/Nothing had been paid/.test(no) && !refused.length, `the partner's no says the refund got no clear answer (${r.status}: ${no.slice(-120)}; ${refused.length} said refused)`)
  await heldFor('partner\'s no', cc.reference, cp.id, cc.amountPesewas)

  console.log('== a partner\'s no on a booking with two payments: both refunds are on record before either is sent (#792)')
  const h = await book([ASK], 1, inDays(37))
  const h1 = await checkout(h)
  await paid(h1)
  // A second payment on it, as a group paying in shares or a gift card with the rest by Paystack leaves
  const h2 = { reference: `${h.code}-2`, amountPesewas: 2500 }
  const h2id = paystack.state.nextId++
  await db.query(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paystack_transaction_id, paid_at) SELECT gen_random_uuid(), organization_id, booking_id, payer_id, 'balance', 2, $2, $3, 'success', $4, now() FROM payment WHERE reference = $1`, [h1.reference, h2.reference, h2.amountPesewas, h2id])
  let answerNow
  paystack.state.refundWait = new Promise((done) => { answerNow = done })
  const before = paystack.state.refunds.length
  const declining = admin('POST', `/api/host/senchi/bookings/${h.code}/lines/${ASK}/answer`, { answer: 'decline' })
  try {
    for (let i = 0; i < 60 && paystack.state.refunds.length === before; i++) await sleep(250)
    // As a server that stops now would leave it: Paystack asked about the first, nothing about the second
    const left = [...await rows(h1.reference), ...await rows(h2.reference)]
    const ended = (await db.query('SELECT status FROM booking WHERE code = $1', [h.code])).rows[0].status
    check(ended === 'cancelled' && paystack.state.refunds.length === before + 1 && left.length === 2 && left.every(x => x.status === 'pending' && x.paystack === null), `cancelled, Paystack asked about one, and both are owed on record (${ended}, ${paystack.state.refunds.length - before} asked, ${JSON.stringify(left.map(x => [x.status, x.amount]))})`)
  }
  finally {
    paystack.state.refundWait = null
    answerNow()
  }
  r = await declining
  const both = [...await rows(h1.reference), ...await rows(h2.reference)]
  check(r.status === 200 && both.length === 2 && both.every(x => x.paystack !== null && x.status === 'pending') && paystack.state.refunds.length === before + 2 && both.reduce((n, x) => n + x.amount, 0) === h1.amountPesewas + h2.amountPesewas, `then both are sent, each once (${r.status}, ${JSON.stringify(both.map(x => x.amount))})`)
  // A refund by hand waits for the booking before it takes the payment, as the no does: the other way round, the two would deadlock
  const z = await book([SLUG], 2, inDays(38))
  const zc = await checkout(z)
  await paid(zc)
  const rival = new pg.Client({ connectionString: url })
  await rival.connect()
  await rival.query('BEGIN')
  await rival.query('SELECT id FROM booking WHERE code = $1 FOR UPDATE', [z.code])
  const byHand = refund(zc.reference, 100)
  for (let i = 0; i < 40 && !(await db.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND state = 'active' LIMIT 1`)).rows.length; i++) await sleep(100)
  const free = await rival.query('SELECT id FROM payment WHERE reference = $1 FOR UPDATE NOWAIT', [zc.reference]).then(() => true, () => false)
  await rival.query('ROLLBACK')
  await rival.end()
  const sentByHand = await byHand
  check(free && sentByHand.status === 200, 'a refund by hand at the same moment waits its turn, holding nothing the partner\'s no needs')
  // The second as a stop before it was sent leaves it: the payment sweep raises it once and sends nothing
  await db.query(`UPDATE payment_refund SET paystack_refund_id = NULL, created_at = now() - interval '11 minutes' WHERE id = $1`, [both[1].id])
  const askedSoFar = paystack.state.refunds.length
  for (let i = 0; i < 2; i++) await sweep()
  const waiting = (await items(h2.reference)).filter(x => x.key === `refund_unsent:${both[1].id}`)
  check(waiting.length === 1 && paystack.state.refunds.length === askedSoFar, `one never sent is raised once by the sweep, and nothing is sent again (${waiting.length} raised)`)

  console.log('== System → Payments, card 3')
  const d = await book([SLUG], 2, inDays(33))
  const dc = await checkout(d)
  const dp = await paid(dc)
  r = await lost(() => refund(dc.reference, 1000))
  check(r.status === 502 && /may have gone/.test(r.text), `part of a payment: told it may have gone (${r.status} ${r.json?.message ?? r.text.slice(0, 120)})`)
  // The same part again would still fit in what's left of the payment, so only the open item stops it
  r = await refund(dc.reference, 1000)
  check(r.status === 409 && /card 8/.test(r.text) && asked(dp.id) === 1, `the same part can't be sent again until a person has looked (${r.status}, Paystack asked ${asked(dp.id)} time(s))`)
  await heldFor('part of a payment', dc.reference, dp.id, 1000)
  const item = (await items(dc.reference))[0]
  r = await admin('POST', `/api/payments/attention/${item?.id}/resolve`)
  r = await refund(dc.reference, 2000)
  let part = await rows(dc.reference)
  check(r.status === 200 && part.length === 2 && part[0].status === 'pending', `once it's marked resolved the rest can be refunded, and the first stays counted (${r.status} ${JSON.stringify(part.map(x => [x.status, x.amount]))})`)

  console.log('== a console test charge, which has no booking')
  const tid = paystack.state.nextId++
  paystack.state.charges.set(TEST_REF, { amount: 5000, status: 'success', id: tid })
  r = await lost(() => refund(TEST_REF, 1000))
  const t = await items(TEST_REF)
  check(r.status === 502 && /may have gone/.test(r.text) && t.length === 1 && t[0].status === 'open' && /no clear answer/.test(t[0].detail), `told it may have gone, and raised (${r.status}, ${t.length} item)`)
  r = await refund(TEST_REF, 1000)
  check(r.status === 409 && asked(tid) === 1, `it can't be sent again until a person has looked (${r.status}, Paystack asked ${asked(tid)} time(s))`)
  if (t[0]) await admin('POST', `/api/payments/attention/${t[0].id}/resolve`)
  r = await refund(TEST_REF, 1000)
  check(r.status === 200 && asked(tid) === 2, `once it's marked resolved it can (${r.status})`)

  console.log('== a refund on its way with no answer yet, before anything is raised')
  const f = await book([SLUG], 2, inDays(35))
  const fc = await checkout(f)
  const fp = await paid(fc)
  await db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status) SELECT gen_random_uuid(), organization_id, booking_id, id, 1000, 'admin', 'pending' FROM payment WHERE reference = $1`, [fc.reference])
  r = await refund(fc.reference, 1000)
  check(r.status === 409 && /may have gone/.test(r.text) && asked(fp.id) === 0, `the same part can't be sent while the first has no answer (${r.status}, Paystack asked ${asked(fp.id)} time(s))`)
  const later = paystack.state.nextId++
  await notify(H, sk, 'refund.failed', { id: later, transaction_reference: fc.reference, amount: 1000, currency: 'GHS', status: 'failed' })
  eventKeys.push(`refund.failed:${later}`)
  const said = await handled(db, `refund.failed:${later}`)
  part = await rows(fc.reference)
  const told = (await items(fc.reference)).filter(x => x.key === `refund_failed_unclear:${later}`)
  check(said?.state === 'processed' && told.length === 1 && part.map(x => x.status).join() === 'pending', `Paystack says a refund there failed: raised, and still not owed again (${said?.note}; ${told.length} raised; ${part.map(x => x.status)})`)

  console.log('== a clear no is still a failed refund that can be tried again')
  const e = await book([SLUG], 2, inDays(34))
  const ec = await checkout(e)
  await paid(ec)
  paystack.state.refundRefused = true
  r = await refund(ec.reference)
  paystack.state.refundRefused = false
  part = await rows(ec.reference)
  check(r.status === 502 && /not enough/.test(r.text) && part.length === 1 && part[0].status === 'failed' && !(await items(ec.reference)).length, `Paystack said no: failed, with its reason (${r.status} ${part.map(x => x.status)})`)
  r = await refund(ec.reference)
  part = await rows(ec.reference)
  check(r.status === 200 && part.map(x => x.status).join() === 'failed,pending', `and it can be sent again (${r.status} ${part.map(x => x.status)})`)

  console.log('== a lost answer is looked for by our own reference (#778)')
  knows = true
  const k = await book([SLUG], 2, inDays(39))
  const kc = await checkout(k)
  const kp = await paid(kc)
  r = await lost(() => refund(kc.reference, 1000))
  part = await rows(kc.reference)
  check(r.status === 200 && asked(kp.id) === 1 && part[0]?.status === 'pending' && part[0].paystack !== null && !(await items(kc.reference)).length, `Paystack has it: its id is kept, asked once, nobody bothered (${r.status}, asked ${asked(kp.id)}, ${(await items(kc.reference)).length} raised)`)
  drops = 1
  r = await refund(kc.reference, 1500)
  part = await rows(kc.reference)
  check(r.status === 200 && looked.at(-2) === `dropped:${part[1].id}` && looked.at(-1) === part[1].id && asked(kp.id) === 2 && paystack.state.refunds.at(-1).reference === part[1].id && part[1].paystack !== null && !(await items(kc.reference)).length, `Paystack never had it: sent once more with the same reference (${r.status}, ${asked(kp.id)} there)`)
  drops = 2
  r = await refund(kc.reference, 700)
  part = await rows(kc.reference)
  let one = (await items(kc.reference)).filter(x => x.key === `refund_unsent:${part[2].id}`)
  check(r.status === 502 && one.length === 1 && one[0].status === 'open' && part[2].status === 'pending' && asked(kp.id) === 2, `lost twice: still unclear, so it is raised and not sent a third time (${r.status}, ${one.length} raised, ${asked(kp.id)} there)`)
  // It is a person's now: they may refund it in Paystack, so the sweep looks for it and never sends it
  const back11 = id => db.query(`UPDATE payment_refund SET created_at = now() - interval '11 minutes', updated_at = now() - interval '11 minutes' WHERE id = $1`, [id])
  await back11(part[2].id)
  const lookedBefore = looked.length
  // At most 8 are asked about in one sweep, and others may have waited longer
  for (let i = 0; i < 6 && !looked.slice(lookedBefore).includes(part[2].id); i++) await sweep()
  check(looked.slice(lookedBefore).includes(part[2].id) && asked(kp.id) === 2 && (await rows(kc.reference)).find(x => x.id === part[2].id).paystack === null, `the sweep looks for one already raised, and doesn't send it (${asked(kp.id)} there)`)

  console.log('== the sweep closes what a stop cut off')
  const m = await book([SLUG], 2, inDays(40))
  const mc = await checkout(m)
  const mp = await paid(mc)
  const owe = (amount, reason = 'cancelled', status = 'pending') => db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, created_at, updated_at) SELECT gen_random_uuid(), organization_id, booking_id, id, $2, $3, $4, now() - interval '11 minutes', now() - interval '11 minutes' FROM payment WHERE reference = $1 RETURNING id`, [mc.reference, amount, reason, status]).then(x => x.rows[0].id)
  // Stopped before Paystack was asked: it goes now
  const never = await owe(800)
  await sweep()
  part = await rows(mc.reference)
  check(part[0].id === never && part[0].paystack !== null && asked(mp.id) === 1 && paystack.state.refunds.at(-1).reference === never && !(await items(mc.reference)).length, `never sent: sent, with its own reference, and nobody bothered (${asked(mp.id)} there)`)
  // Stopped before the answer was kept, and Paystack has paid it back since: found, and settled without its notice
  await db.query('UPDATE payment_refund SET paystack_refund_id = NULL WHERE id = $1', [never])
  statusOf.set(Number(part[0].paystack), 'processed')
  await sweep()
  part = await rows(mc.reference)
  check(asked(mp.id) === 1 && part[0].status === 'processed' && part[0].paystack !== null, `sent before the stop: found, not sent again, and paid back as Paystack says (${asked(mp.id)} there, ${part[0].status})`)
  // Paystack says no when it goes: failed, and raised
  const said4xx = await owe(900)
  paystack.state.refundRefused = true
  await sweep()
  paystack.state.refundRefused = false
  part = await rows(mc.reference)
  one = (await items(mc.reference)).filter(x => x.key === `refund_failed:${said4xx}`)
  check(part.find(x => x.id === said4xx).status === 'failed' && one.length === 1 && /refused it/.test(one[0].detail), `refused when it goes: failed, and raised (${one.length} raised)`)
  // Another payment's refund under our reference would mean the list wasn't filtered: never taken for ours
  await db.query(`UPDATE money_attention SET status = 'resolved', resolved_at = now() WHERE reference = $1`, [mc.reference])
  const odd = await owe(600)
  paystack.state.refunds.push({ id: paystack.state.nextId++, transaction: kp.id, amount: 600, reference: odd })
  await sweep()
  part = await rows(mc.reference)
  one = (await items(mc.reference)).filter(x => x.key === `refund_unsent:${odd}`)
  check(part.find(x => x.id === odd).paystack === null && one.length === 1 && asked(mp.id) === 1, `one under our reference on another payment isn't taken for it: raised (${one.length} raised, ${asked(mp.id)} there)`)
  paystack.state.refunds.pop()
  // Raised, then Paystack has it after all (a slow one): found within the hour, and the item closed. The server asks about one it asked about just now only after an hour, so this one is new to it
  const slow = await owe(500)
  await db.query(`INSERT INTO money_attention (id, kind, dedupe_key, booking_code, reference, detail) VALUES (gen_random_uuid(), 'refund_not_started', $1, $2, $3, 'no clear answer; look before')`, [`refund_unsent:${slow}`, m.code, mc.reference])
  paystack.state.refunds.push({ id: paystack.state.nextId++, transaction: mp.id, amount: 500, reference: slow })
  await sweep()
  part = await rows(mc.reference)
  one = (await items(mc.reference)).filter(x => x.key === `refund_unsent:${slow}`)
  check(part.find(x => x.id === slow).paystack !== null && one[0]?.status === 'resolved', `raised, then found: its id kept and the item closed (${one[0]?.status})`)
  // A small one that was rounded up (#981, D390): what goes, and what is looked for, is both parts
  const rounded = await owe(40)
  await db.query('UPDATE payment_refund SET rounded_up_pesewas = 60 WHERE id = $1', [rounded])
  await sweep()
  const roundedSent = paystack.state.refunds.find(x => x.reference === rounded)
  await db.query('UPDATE payment_refund SET paystack_refund_id = NULL WHERE id = $1', [rounded])
  await sweep()
  part = await rows(mc.reference)
  check(roundedSent?.amount === 100 && Number(part.find(x => x.id === rounded).paystack) === roundedSent?.id && paystack.state.refunds.filter(x => x.reference === rounded).length === 1, `0.40 rounded up: 1.00 is sent, and found again by its reference (${roundedSent?.amount})`)

  console.log('== what a stop kept from Josh (#847)')
  await db.query(`UPDATE money_attention SET status = 'resolved', resolved_at = now() WHERE reference = $1`, [mc.reference])
  // Paystack said no and the server stopped before raising it
  const quiet = await owe(300, 'cancelled', 'failed')
  await db.query('UPDATE payment_refund SET created_at = now() - interval \'10 minutes 30 seconds\' WHERE id = $1', [quiet])
  await sweep()
  for (let i = 0; i < 2; i++) await sweep()
  one = (await items(mc.reference)).filter(x => x.key === `refund_failed:${quiet}`)
  check(one.length === 1 && /stopped before saying so/.test(one[0].detail), `a refused refund nobody was told about: raised once (${one.length})`)
  // One a person sent from System → Payments and saw refused isn't raised
  const zc2 = await owe(200, 'admin', 'failed')
  await db.query(`UPDATE payment_refund SET requested_by = (SELECT id FROM "user" WHERE email = $2), created_at = now() - interval '10 minutes 10 seconds' WHERE id = $1`, [zc2, adminEmail])
  await db.query(`UPDATE money_attention SET status = 'resolved', resolved_at = now() WHERE reference = $1`, [mc.reference])
  await sweep()
  check(!(await items(mc.reference)).some(x => x.key === `refund_failed:${zc2}`), 'one a person sent by hand and read the refusal of isn\'t')
  // A refund with no booking that a person was told about: found by its item's id, and the item closed (#778)
  const lostOne = (await db.query(`INSERT INTO money_attention (id, kind, dedupe_key, reference, amount_pesewas, detail, notified_at, created_at) VALUES (gen_random_uuid(), 'refund_not_started', $1, $2, 700, 'A check: no clear answer', now(), now() - interval '11 minutes') RETURNING id`, [`console_refund_unclear:${TEST_REF}:lost`, TEST_REF])).rows[0].id
  const wasAsked = asked(tid)
  paystack.state.refunds.push({ id: paystack.state.nextId++, transaction: tid, amount: 700, reference: lostOne })
  await sweep()
  check((await db.query('SELECT status FROM money_attention WHERE id = $1', [lostOne])).rows[0].status === 'resolved' && asked(tid) === wasAsked + 1, `one with no booking is found and its item closed, nothing sent (${asked(tid) - wasAsked} there)`)
  // An item written and never sent (the server stopped before queueing it)
  const mute = (await db.query(`INSERT INTO money_attention (id, kind, dedupe_key, reference, detail, created_at) VALUES (gen_random_uuid(), 'refund_not_started', $1, $2, 'A check: never sent', now() - interval '11 minutes') RETURNING id`, [`console_refund_unclear:${TEST_REF}:mute`, TEST_REF])).rows[0].id
  await sweep()
  let told2 = null
  for (let i = 0; i < 40 && !told2; i++) {
    told2 = (await db.query('SELECT notified_at FROM money_attention WHERE id = $1', [mute])).rows[0].notified_at
    if (!told2) await sleep(500)
  }
  check(!!told2, 'an item nobody was sent goes out')
  // A refund with no booking is on record while Paystack is being asked, and gone again once it answers
  let letGo
  await db.query(`UPDATE money_attention SET status = 'resolved', resolved_at = now() WHERE reference = $1`, [TEST_REF])
  const openOn = async () => (await items(TEST_REF)).filter(x => x.status === 'open')
  paystack.state.refundWait = new Promise((done) => { letGo = done })
  const there = paystack.state.refunds.length
  const asking = refund(TEST_REF, 500)
  let during = []
  try {
    for (let i = 0; i < 60 && paystack.state.refunds.length === there; i++) await sleep(250)
    during = await openOn()
  }
  finally {
    paystack.state.refundWait = null
    letGo()
  }
  r = await asking
  check(during.length === 1 && paystack.state.refunds.at(-1).reference === during[0].id && r.status === 200 && !(await openOn()).length, `a console refund: on record while Paystack is asked, with its own reference, and off it once answered (${during.length}, ${r.status}, ${(await openOn()).length})`)
  knows = false

  console.log('== Paystack\'s news of a refund, as its docs show it: no id, the amount as text (#777)')
  const news = async (event, about) => {
    const n = await refundNotice(H, sk, db, event, about)
    if (n.key) eventKeys.push(n.key)
    return n
  }
  const states = async reference => (await rows(reference)).map(x => x.status).join()
  const g = await book([SLUG], 2, inDays(36))
  const gc = await checkout(g)
  const gp = await paid(gc)
  for (let i = 0; i < 2; i++) await refund(gc.reference, 1000)
  part = await rows(gc.reference)
  const sentRefs = paystack.state.refunds.filter(x => x.transaction === gp.id).map(x => x.reference)
  check(part.length === 2 && sentRefs.join() === part.map(x => x.id).join(), `each refund goes to Paystack with its own reference (${sentRefs.length} sent)`)
  let n = await news('refund.processed', { reference: gc.reference, amount: 1000 })
  check(n.status === 200 && n.row?.state === 'processed' && await states(gc.reference) === 'processed,pending', `taken with no id: the first of two GH₵10 refunds is paid back (${n.status}, ${n.row?.note}; ${await states(gc.reference)})`)
  const stored = (await db.query('SELECT data::text AS d, amount_pesewas AS amount FROM payment_event WHERE event_key = $1', [n.key])).rows[0]
  check(stored?.amount === 1000 && !/refunded\.payer|Refunded|Payer/.test(stored.d), `the text amount is read as GH₵10.00, and the customer isn't kept (${stored?.amount})`)
  // The job stopped after settling it and before the receipt: tried again, it finds the same one, never the other
  const receiptsOf = async () => (await db.query(`SELECT DISTINCT subject_id AS id FROM receipt WHERE kind = 'refund' AND subject_id = ANY($1)`, [part.map(x => x.id)])).rows
  for (let i = 0; i < 40 && !(await receiptsOf()).length; i++) await sleep(500)
  await db.query(`DELETE FROM receipt WHERE kind = 'refund' AND subject_id = $1`, [part[0].id])
  await db.query(`UPDATE payment_event SET state = 'received', processed_at = NULL, received_at = now() - interval '5 minutes' WHERE event_key = $1`, [n.key])
  await sweep()
  const again = await handled(db, n.key, 80)
  for (let i = 0; i < 40 && !(await receiptsOf()).length; i++) await sleep(500)
  const receipts = await receiptsOf()
  check(again?.state === 'processed' && await states(gc.reference) === 'processed,pending' && receipts.length === 1 && receipts[0].id === part[0].id, `a job that stopped halfway finishes the same refund, its receipt included (${again?.note}; ${receipts.length} receipt)`)
  n = await news('refund.processed', { reference: gc.reference, amount: 1000 })
  const unsure = (await items(gc.reference)).filter(x => x.key === `refund_unmatched:${part[1].id}:processed:repeat`)
  check(await states(gc.reference) === 'processed,pending' && unsure.length === 1, `the same words again could be a repeat: raised, and the second isn't marked paid back on a guess (${await states(gc.reference)}; ${unsure.length} raised)`)
  n = await news('refund.processed', { reference: gc.reference, amount: 1000, refundReference: part[1].id })
  check(await states(gc.reference) === 'processed,processed', `with our own reference on it, it is (${n.row?.note}; ${await states(gc.reference)})`)
  const repeat = await notify(H, sk, 'refund.processed', { status: 'processed', transaction_reference: gc.reference, refund_reference: part[1].id, amount: '1000', currency: 'GHS' })
  check(repeat.status === 200 && repeat.json?.duplicate === true, `that notice again is known as a repeat (${repeat.status} ${JSON.stringify(repeat.json)})`)
  await refund(gc.reference, 2000)
  n = await news('refund.processed', { reference: gc.reference, amount: 1500 })
  const other = (await items(gc.reference)).filter(x => /but the one on its way is for 20\.00/.test(x.detail))
  check(await states(gc.reference) === 'processed,processed,pending' && other.length === 1, `an amount that isn't the one on its way: raised, nothing settled (${await states(gc.reference)}; ${other.length} raised)`)
  const nothing = await notify(H, sk, 'refund.processed', { status: 'processed', transaction_reference: null, refund_reference: null, amount: '1000', currency: 'GHS' })
  check(nothing.status === 400, `one that names neither the refund nor the payment is refused (${nothing.status})`)

  console.log('== …and it closes a refund whose answer was lost (D318)')
  n = await news('refund.processed', { reference: bc.reference, amount: bc.amountPesewas })
  const after = (await db.query('SELECT status FROM booking WHERE code = $1', [b.code])).rows[0].status
  check(await states(bc.reference) === 'processed' && after === 'refunded', `paid back, and the booking is refunded (${n.row?.note}; ${after})`)
  n = await news('refund.failed', { reference: cc.reference, amount: cc.amountPesewas })
  check(await states(cc.reference) === 'pending' && (await items(cc.reference)).some(x => x.key.startsWith('refund_failed_unclear:')), `failed, but not saying which: raised, never owed again on a guess (${n.row?.note})`)
  n = await news('refund.failed', { reference: ac.reference, amount: ac.amountPesewas, refundReference: (await rows(ac.reference))[0].id })
  const failedItem = (await db.query(`SELECT count(*)::int AS n FROM money_attention WHERE booking_code = $1 AND kind = 'refund_failed'`, [a.code])).rows[0].n
  check(await states(ac.reference) === 'failed' && failedItem === 1, `failed, with our own reference: failed, and raised (${n.row?.note}, ${failedItem} raised)`)
  r = await refund(ac.reference)
  check(r.status === 200 && await states(ac.reference) === 'failed,pending', `so it can be sent again (${r.status} ${await states(ac.reference)})`)

  console.log('== money given back as a goodwill is not asked for again, anywhere (#918, D391)')
  {
    const viewOf = async x => (await admin('GET', `/api/bookings/${x.code}?token=${encodeURIComponent(x.token)}`)).json
    const pageOf = async x => (await admin('GET', `/booking/${x.code}?token=${encodeURIComponent(x.token)}`)).text
    const staffLeft = async x => (await admin('GET', `/api/host/senchi/bookings/${x.code}`)).json?.leftPesewas
    const asksFor = async x => admin('POST', `/api/bookings/${x.code}/pay`, { token: x.token }, `10.98.0.${++ip}`)
    const back = async (reference, amount) => {
      const sent = await refund(reference, amount)
      await news('refund.processed', { reference, amount })
      return sent.status
    }
    /** The next text about this booking: a receipt is sent by a job */
    const textFor = async (x, from, words) => (await waitFor(() => texts.slice(from).find(m => m.message?.includes(x.code) && m.message.includes(words)), t => !!t, { ceilingMs: 15_000 }))?.message ?? ''
    const gh = n => (n / 100).toFixed(2)
    const g = await book([SLUG], 2, inDays(44), '024 000 0099')
    const gDeposit = await checkout(g)
    await paid(gDeposit)
    let v = await viewOf(g)
    const balance = v.totalPesewas - gDeposit.amountPesewas
    check(v.status === 'confirmed' && balance > 0, `GH₵${gh(v.totalPesewas)}, its deposit of GH₵${gh(gDeposit.amountPesewas)} paid (${v.status})`)
    let gave = await back(gDeposit.reference, 5000)
    v = await viewOf(g)
    let asks = await asksFor(g)
    check(gave === 200 && asks.json?.amountPesewas === balance, `GH₵50 given back: checkout still asks for GH₵${gh(balance)} (${gave}, ${asks.json?.amountPesewas})`)
    check(v.leftPesewas === balance && await staffLeft(g) === balance, `the booking page and the back office say the same is left (${v.leftPesewas}, ${await staffLeft(g)})`)
    const html = await pageOf(g)
    check(html.includes('Left to pay') && html.includes(`GH₵${(balance / 100).toLocaleString('en-GB')}`), 'in the page\'s own words')
    await db.query(`UPDATE booking SET balance_due_date = $2 WHERE code = $1`, [g.code, inDays(3)])
    const onToday = (await admin('GET', '/api/host/senchi/today')).json?.balances?.find(i => i.code === g.code)?.title
    check(onToday === `GH₵${gh(balance)} left`, `Today too (${onToday})`)
    let from = texts.length
    r = await admin('POST', `/api/host/senchi/bookings/${g.code}/messages`, { kind: 'booking' })
    let said = await textFor(g, from, 'to pay')
    check(r.status === 200 && said.includes(`GHS ${gh(balance)} to pay`), `and the text with their booking (${r.status}, ${said.slice(0, 110)})`)
    // Moved to another day at the same price: the box says what checkout will ask for
    const box = (await admin('GET', `/api/host/senchi/bookings/${g.code}/move?date=${inDays(47)}`)).json
    check(box?.leftPesewas === balance, `and the box that changes the date (${box?.leftPesewas})`)

    from = texts.length
    const twice = asks.json
    await paid(twice)
    v = await viewOf(g)
    said = await textFor(g, from, 'paid for')
    check(v.status === 'paid' && v.leftPesewas === 0, `the rest paid: paid, nothing left (${v.status}, ${v.leftPesewas})`)
    check(said.includes(`Paid GHS ${gh(v.totalPesewas)} of GHS ${gh(v.totalPesewas)}.`) && !said.includes('due by'), `its receipt asks for nothing (${said.slice(0, 160)})`)
    await db.query(`UPDATE booking SET messages_sent = NULL WHERE code = $1`, [g.code])
    from = texts.length
    await admin('POST', `/api/host/senchi/bookings/${g.code}/messages`, { kind: 'booking' })
    said = await textFor(g, from, 'booking')
    check(said.includes('Paid in full.'), `nor does the text with their booking (${said.slice(0, 90)})`)
    const samePrice = (await admin('GET', `/api/host/senchi/bookings/${g.code}/move?date=${inDays(47)}`)).json
    check(samePrice?.status === 'paid' && samePrice?.leftPesewas === 0, `a new date at the same price leaves it paid (${samePrice?.status}, ${samePrice?.leftPesewas})`)
    await db.query(`UPDATE booking SET status = 'completed' WHERE code = $1`, [g.code])
    v = await viewOf(g)
    check(v.leftPesewas === 0 && !(await pageOf(g)).includes('Left to pay'), `once it's over the page asks for nothing (${v.leftPesewas})`)

    // Two checkouts were open, and both went through: the second still goes back, though GH₵50 was given back before
    const h = await book([SLUG], 2, inDays(45))
    await paid(await checkout(h))
    const first = await checkout(h)
    await db.query(`UPDATE payment SET created_at = created_at - interval '1 hour' WHERE reference = $1`, [first.reference])
    const second = await checkout(h)
    await paid(first)
    await back(first.reference, 5000)
    const extra = await paid(second)
    check(first.reference !== second.reference && (await rows(second.reference)).map(x => x.amount).join() === String(second.amountPesewas), `paid twice after a goodwill: the second payment goes back in full (${extra.row?.note}; ${(await rows(second.reference)).map(x => x.amount)})`)

    // One a change put back to booked before D360: the migration finds it, once, and nothing else
    const again = readFileSync(new URL('../supabase/migrations/0123_paid_again_after_a_goodwill.sql', import.meta.url), 'utf8')
    // A migration writes the old log's own table, not this check's view of the new one (#1037)
    const migrate = async () => { await db.query('SET search_path = public, pg_temp'); try { return await db.query(again) } finally { await db.query('RESET search_path') } }
    const k = await book([SLUG], 2, inDays(46))
    await paid(await checkout(k))
    await db.query(`UPDATE booking SET status = 'confirmed' WHERE code = $1`, [h.code])
    // …nor one that is short for another reason: each made from the paid one, then put back
    const only = async (what, change, undo) => {
      await db.query(change, [h.code])
      await migrate()
      const s = (await db.query('SELECT status FROM booking WHERE code = $1', [h.code])).rows[0].status
      await db.query(undo, [h.code])
      check(s === 'confirmed', `not one ${what} (${s})`)
    }
    const mine = '(SELECT id FROM booking WHERE code = $1)'
    await only('on a company\'s credit', 'UPDATE booking SET on_credit_at = now() WHERE code = $1', 'UPDATE booking SET on_credit_at = NULL WHERE code = $1')
    await only('paid in shares', `UPDATE booking SET split = 'equal' WHERE code = $1`, 'UPDATE booking SET split = NULL WHERE code = $1')
    await only('with a payment held to go back', `UPDATE payment SET refund_held_at = now() WHERE purpose = 'balance' AND booking_id = ${mine}`, `UPDATE payment SET refund_held_at = NULL WHERE booking_id = ${mine}`)
    await only('whose total rose', 'UPDATE booking SET total_pesewas = total_pesewas + 100 WHERE code = $1', 'UPDATE booking SET total_pesewas = total_pesewas - 100 WHERE code = $1')
    await migrate()
    const now = async x => (await db.query('SELECT status FROM booking WHERE code = $1', [x.code])).rows[0].status
    check(await now(h) === 'paid' && await now(k) === 'confirmed', `a paid one put back to booked is paid again; one with its balance to come isn't (${await now(h)}, ${await now(k)})`)
    await migrate()
    const told = (await db.query(`SELECT count(*)::int AS n FROM public.audit_log WHERE target_id = $1 AND details LIKE '%#918%'`, [h.code])).rows[0].n
    check(told === 1, `in its history once, however often it runs (${told})`)

    // A cheaper weather change came off the price: a dearer date later is owed in full. The change's row as applyChange() leaves it
    const cheaperBy4000 = async (y) => {
      await db.query(`UPDATE booking SET total_pesewas = total_pesewas - 4000 WHERE code = $1`, [y.code])
      await db.query(`INSERT INTO weather_change (id, organization_id, booking_id, line_id, kind, status, from_date, from_time, to_date, to_time, to_day, quantity, added_pesewas, refund_pesewas, difference_pesewas, total_before_pesewas, total_after_pesewas, back_pesewas, priced, suppliers, applied_at)
        SELECT gen_random_uuid(), b.organization_id, b.id, l.id, 'next_day', 'applied', b.on_date, '10:00', b.on_date, '14:00', 0, 1, 0, 4000, -4000, b.total_pesewas + 4000, b.total_pesewas, 4000, '{}', '[]', now()
        FROM booking b JOIN booking_line l ON l.booking_id = b.id WHERE b.code = $1 LIMIT 1`, [y.code])
    }
    await cheaperBy4000(h)
    check((await viewOf(h)).leftPesewas === 0, 'GH₵40 cheaper, still to be sent back: nothing left to pay')
    // Staff move it to a day that costs GH₵30 more, by the box
    await db.query('UPDATE product SET guest_price_pesewas = guest_price_pesewas - 500 WHERE slug = $1', [SLUG])
    const dearer = await admin('POST', `/api/host/senchi/bookings/${h.code}/move`, { date: inDays(48), reason: 'Lost refund check' })
    await db.query('UPDATE product SET guest_price_pesewas = guest_price_pesewas + 500 WHERE slug = $1', [SLUG])
    check(dearer.status === 200 && dearer.json?.leftPesewas === 3000 && dearer.json?.status === 'confirmed', `moved to a dearer day, the box says GH₵30 is left (${dearer.status}, ${dearer.json?.leftPesewas ?? dearer.json?.message})`)
    asks = await asksFor(h)
    check(asks.json?.amountPesewas === 3000 && (await viewOf(h)).leftPesewas === 3000, `then GH₵30 dearer: GH₵30 is asked for, not taken from the GH₵40 going back (${asks.json?.amountPesewas ?? asks.status})`)

    // Paid in full, GH₵40 cheaper and not sent back yet: a new date at the same price isn't refused as costing less than was paid (#999)
    const x = await book([SLUG], 2, inDays(50))
    await paid(await checkout(x))
    await paid(await checkout(x))
    await cheaperBy4000(x)
    const same = await admin('GET', `/api/host/senchi/bookings/${x.code}/move?date=${inDays(51)}&keepPrice=true`)
    check(same.status === 200 && same.json?.leftPesewas === 0 && same.json?.status === 'paid', `a change's refund not sent yet doesn't stop a new date (${same.status} ${same.json?.message ?? ''}, ${same.json?.leftPesewas})`)

    // All of the deposit given back: the page still says what is left, not that everything is paid
    const w = await book([SLUG], 2, inDays(49))
    const wDeposit = await checkout(w)
    await paid(wDeposit)
    await back(wDeposit.reference, wDeposit.amountPesewas)
    const wPage = await pageOf(w)
    check((await viewOf(w)).leftPesewas === balance && wPage.includes('Left to pay') && !/everything is paid/i.test(wPage), 'a deposit given back whole: the page still says the balance is left')

    console.log('== a refund made by hand for a cheaper day (#1062, D395)')
    const priceBy = n => db.query('UPDATE product SET guest_price_pesewas = guest_price_pesewas + $2 WHERE slug = $1', [SLUG, n])
    const moveTo = (y, day) => admin('POST', `/api/host/senchi/bookings/${y.code}/move`, { date: inDays(day), reason: 'Lost refund check' })
    const made = async code => (await db.query('SELECT r.amount_pesewas AS n, r.price_off_pesewas AS off, r.status FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 ORDER BY r.created_at, r.id', [code])).rows
    const paidUp = async (day) => {
      const y = await book([SLUG], 2, inDays(day))
      const one = await checkout(y)
      await paid(one)
      await paid(await checkout(y))
      return { ...y, ref: one.reference }
    }
    const day = await paidUp(52)
    const good = await paidUp(62)
    const r1 = await admin('POST', '/api/payments/refunds', { reference: day.ref, amountPesewas: 4000, madeFor: 'cheaper_day' })
    const r2 = await admin('POST', '/api/payments/refunds', { reference: good.ref, amountPesewas: 4000, madeFor: 'goodwill' })
    let before = [(await viewOf(day)).leftPesewas, (await viewOf(good)).leftPesewas]
    check(r1.status === 200 && r2.status === 200 && before.join() === '0,0' && (await made(day.code))[0].off === 0 && (await made(good.code))[0].off === null, `GH₵40 back on each: nothing is asked for before the day changes (${before}; ${r1.status}, ${r2.status})`)
    await priceBy(-1500)
    const dayBox = await admin('GET', `/api/host/senchi/bookings/${day.code}/move?date=${inDays(53)}`)
    let moved = [await moveTo(day, 53), await moveTo(good, 63)]
    check(dayBox.json?.priceOffPesewas === 3000 && dayBox.json.leftPesewas === 0 && moved.every(m => m.status === 200 && m.json.leftPesewas === 0 && m.json.status === 'paid') && (await made(day.code))[0].off === 3000, `moved to a day GH₵30 cheaper: the box says GH₵30 of it comes off the price, and both are paid (${moved.map(m => `${m.status} ${m.json?.leftPesewas}`)}; ${dayBox.json?.priceOffPesewas})`)
    await priceBy(-1500)
    moved = [await moveTo(day, 54), await moveTo(good, 64)]
    check(moved.every(m => m.status === 409 && /costs less than the guest has paid/.test(m.text)) && (await made(day.code))[0].off === 3000, `cheaper than what is in: both are refused, and nothing more comes off (${moved.map(m => m.status)})`)
    await priceBy(1000)
    moved = [await moveTo(day, 54), await moveTo(good, 64)]
    check(moved.every(m => m.status === 200 && m.json.leftPesewas === 0) && (await made(day.code))[0].off === 4000, `GH₵10 cheaper again: the rest of it comes off (${moved.map(m => m.status)}, ${(await made(day.code))[0].off})`)
    await priceBy(2000)
    moved = [await moveTo(day, 55), await moveTo(good, 65)]
    before = [(await viewOf(day)).leftPesewas, (await viewOf(good)).leftPesewas]
    asks = await asksFor(day)
    check(moved[0].json?.leftPesewas === 4000 && moved[0].json.status === 'confirmed' && moved[1].json?.leftPesewas === 0 && before.join() === '4000,0' && asks.json?.amountPesewas === 4000, `back at the first price: GH₵40 is asked for on the one, nothing on the goodwill (${before}; checkout ${asks.json?.amountPesewas ?? asks.status})`)
    // Paystack refuses it after all: that money never went, so the booking is paid; sent again, whatever is picked, it is that refund, and the money is owed
    const statusOf = async y => (await db.query('SELECT status FROM booking WHERE code = $1', [y.code])).rows[0].status
    const no = await refundNotice(H, sk, db, 'refund.failed', { reference: day.ref, amount: 4000 })
    eventKeys.push(no.key)
    const refused = [(await viewOf(day)).leftPesewas, await statusOf(day)].join()
    const resent = await admin('POST', '/api/payments/refunds', { reference: day.ref, amountPesewas: 4000, madeFor: 'goodwill' })
    const rowsNow = await made(day.code)
    check(refused === '0,paid' && resent.status === 200 && rowsNow.map(x => x.off).join() === '0,4000' && (await viewOf(day)).leftPesewas === 4000 && await statusOf(day) === 'confirmed', `refused by Paystack: paid, and nothing asked for; sent again: GH₵40 once more (${refused}; ${rowsNow.map(x => `${x.status} ${x.off}`)}; ${(await viewOf(day)).leftPesewas}, ${await statusOf(day)})`)
    // Moved to a dearer day by mistake and back: nothing comes off, so nothing is owed
    const oops = await paidUp(72)
    await admin('POST', '/api/payments/refunds', { reference: oops.ref, amountPesewas: 4000, madeFor: 'cheaper_day' })
    await priceBy(1000)
    const up = await moveTo(oops, 73)
    await priceBy(-1000)
    const down = await moveTo(oops, 72)
    check(up.json?.leftPesewas === 2000 && down.json?.leftPesewas === 0 && down.json.priceOffPesewas === 0 && (await made(oops.code))[0].off === 0, `a wrong, dearer date put right leaves nothing to pay (${up.json?.leftPesewas}, ${down.json?.leftPesewas})`)
    const setting = (await admin('GET', '/api/admin/rules/refunds')).json
    const saved = await admin('PUT', '/api/admin/rules/refunds', { settings: { ...setting.settings, byHand: 'cheaper_day' }, reason: 'Lost refund check', basedOn: setting.updatedAt })
    try {
      await refund(good.ref, 1000)
      check(setting.settings.byHand === 'goodwill' && saved.status === 200 && (await made(good.code)).at(-1).off === 0, `the setting says what one is when nobody does: a goodwill by default, now for a cheaper day (${setting.settings.byHand}, ${saved.status})`)
    }
    finally { await db.query(`DELETE FROM platform_setting WHERE key = 'rules.refunds'`) }
    const wrong = await admin('POST', '/api/payments/refunds', { reference: good.ref, amountPesewas: 1000, madeFor: 'other' })
    check(wrong.status === 400, `anything else is refused (${wrong.status})`)
  }
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1) OR reference = $2`, [ids, TEST_REF])
  if (ids.length) {
    await db.query(`DELETE FROM weather_change WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (twoStepWas !== null) await db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmail, twoStepWas])
  for (const id of productIds) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [id])
    await db.query(`DELETE FROM product WHERE id = $1`, [id])
  }
  arkesel.close()
  await boss.stop({ graceful: false })
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} lost refund check(s) failed`)
  process.exit(1)
}
console.log('\nAll lost refund checks passed')
