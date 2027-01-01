#!/usr/bin/env node
/**
 * Public hunts by the ticket and their sponsors (#1114, D517, D518) against a
 * running server, its database and a stand-in Paystack, on products of its
 * own; it takes away what it made.
 *
 * - only a sys-admin sees or sells; selling, calling off, switching a sponsor
 *   on and writing down its money need two-step sign-in; off by default
 * - sold twice at once makes one; no more players than its most
 * - too few at the cutoff: the day closes, everyone who paid gets all of it
 *   back, whoever was still paying is let go, a booking with other stops is
 *   handed to a person, and a second run sends nothing again
 * - exactly the least number goes ahead; somebody paying at the cutoff is
 *   waited for; called off, everyone is refunded, for the number that was read
 * - moved: the booking, its places and its price go to the second day; short
 *   again, refunded; one that can't move goes to a person after five tries
 * - a group's paid quote takes its places; one that would pass the most is
 *   refunded (#1355)
 * - a server that stopped between the refund and writing it down goes on
 * - each ticket holder is told once, and no guest is in the server's log
 * - a sponsor's invoice: one at a time, for what was agreed, voided with a
 *   reason while unpaid, and its money in the month's totals (#1338)
 * - a sponsor's words and logo are held to a host's brand's checks, show on the
 *   cards alone, never on a booking or an invoice, and its report is counts
 *
 *   NODE_ENV=test node scripts/hunt-ticket-check.mjs http://localhost:3000
 * SERVER_LOG=server.log also searches the log. Refuses NODE_ENV=production.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, fakePaystack, handled, inDays, notify, person, runJob, waitFor } from './lib/money-test.mjs'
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
const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (sql, params) => (await db.query(sql, params)).rows
const boss = new PgBoss({ connectionString: url, schedule: false, supervise: false, migrate: false })
boss.on('error', () => {})
await boss.start()
const job = () => runJob(db, boss, 'hunts.tickets')

const admin = person(H)
const guest = person(H)
const RUN = randomBytes(3).toString('hex')
const MAIL = `hunt-ticket-${RUN}@example.com`
const SPONSOR = `Secretmark Mall ${RUN}`
const codes = []
const products = []
const eventKeys = []
const made = { sponsors: [], plan: null }
let settingsWere = null
let twoStepWas = null
let ip = 0
const adminEmail = adminEmails.split(',')[0].trim()
const twoStep = on => q('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, on])
const setRules = (key, value) => q(`INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()`, [key, value])

/** The server keeps its settings for 15 seconds: waits until both pages say so */
const switched = to => waitFor(async () => [(await admin('GET', '/api/admin/hunts/tickets')).json?.rules?.open, (await admin('GET', '/api/admin/hunts/sponsors')).json?.open ? 'on' : 'off'].join(), x => x === `${to},${to}`)

const spot = (id, name, lat, lng) => ({ id, kind: 'story', name, hint: `Hint for ${id}`, story: `The story of ${id}, long enough to be one.`, lat, lng, byWater: false, opens: null, closes: null, photo: null, audio: null })
const doc = { mode: 'walk', title: 'Ticket check', intro: 'A short walk for a check.', treasures: [spot('ticaaa', 'The well', 6.2183, 0.0872), spot('ticbbb', 'The gate', 6.2185, 0.0874), spot('ticccc', 'The mango', 6.2187, 0.0871)] }
let org = null
async function product(name, { rule = false } = {}) {
  const id = randomUUID()
  const slug = `hunt-ticket-${RUN}-${products.length}`
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, lat, lng)
    VALUES ($1, $2, $2, $3, 'experience', $4, 'per_person', 20000, 'instant', $5, true, true, current_date, 6.2183, 0.0872)`, [id, org, slug, name, rule ? 'published' : 'draft'])
  if (rule) await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{15:00}', 20, current_date)`, [org, id])
  else await q('INSERT INTO trail (id, organization_id, product_id, draft) VALUES ($1, $2, $3, $4)', [randomUUID(), org, id, doc])
  products.push(id)
  return { id, slug }
}
const ask = (p, date, more = {}) => ({ product: p.id, date, from: '10:00', to: '12:00', least: 4, most: 6, ifShort: 'refund', moveTo: '', agreed: false, ...more })
/** Its day first, then its product, as the manual says: on sale with no day it could be asked for on any */
const sell = async (body) => {
  const r = await admin('POST', '/api/admin/hunts/tickets', body)
  if (r.status === 200) await q(`UPDATE product SET status = 'published' WHERE id = $1`, [body.product])
  return r
}
const ticket = async id => (await admin('GET', '/api/admin/hunts/tickets')).json?.tickets?.find(t => t.id === id)
const cutoff = id => q(`UPDATE hunt_ticket SET decide_at = now() - interval '1 second' WHERE id = $1`, [id])
async function book(p, date, guests, more = []) {
  const n = ++ip
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact: { name: `Huntcheck Guest${n}`, email: `${n}-${MAIL}` }, acceptTerms: true, theme: 'lake-day-out', date, guests, stops: [p.slug, ...more] }, `10.91.0.${n}`)
  if (r.json?.code) codes.push(r.json.code)
  return { ...r.json, http: r.status }
}
const checkout = async (b) => {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.92.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout for ${b.code}: ${c.status} ${c.text.slice(0, 200)}`)
  return { reference: c.json.reference, amount: c.json.amountPesewas, id: paystack.state.nextId++ }
}
/** Paystack's notice of a payment, which may come long after it was paid */
async function lands(c, paidAt) {
  paystack.state.charges.set(c.reference, { amount: c.amount, status: 'success', id: c.id, paidAt })
  await notify(H, sk, 'charge.success', { id: c.id, reference: c.reference, amount: c.amount, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${c.id}`)
  await handled(db, `charge.success:${c.id}`)
}
async function pay(b) {
  const c = await checkout(b)
  await lands(c)
  return { id: c.id, amount: c.amount }
}
const row = async b => (await q('SELECT status, cancel_reason, on_date::text AS day, total_pesewas AS total FROM booking WHERE code = $1', [b.code]))[0]
const sentBack = pays => paystack.state.refunds.filter(r => pays.some(p => String(r.transaction) === String(p.id))).length
const told = async b => (await q(`SELECT m.status FROM message_log m JOIN booking b ON b.id = m.booking_id WHERE b.code = $1 AND m.kind = 'hunt_ticket'`, [b.code])).length
const places = async (p, day) => (await q('SELECT coalesce(sum(booked), 0)::int AS n, bool_or(closed) AS closed FROM slot WHERE product_id = $1 AND on_date = $2', [p.id, day]))[0]

try {
  const s = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (s.status !== 200) throw new Error(`admin sign-in returned ${s.status}`)
  org = (await q(`SELECT id FROM organization WHERE slug = 'senchi'`))[0].id
  twoStepWas = (await q('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail]))[0].was
  settingsWere = await q(`SELECT key, value, updated_at FROM platform_setting WHERE key IN ('rules.hunt-tickets', 'rules.hunt-sponsors')`)
  await q(`DELETE FROM platform_setting WHERE key IN ('rules.hunt-tickets', 'rules.hunt-sponsors')`)
  await twoStep(false)
  await switched('off')

  console.log('== who may, and the switch')
  const id0 = randomUUID()
  const routes = [['GET', '/api/admin/hunts/tickets'], ['POST', '/api/admin/hunts/tickets'], ['POST', '/api/admin/hunts/tickets/check'], ['POST', `/api/admin/hunts/tickets/${id0}/off`], ['GET', '/api/admin/hunts/sponsors'], ['POST', '/api/admin/hunts/sponsors'], ['PUT', `/api/admin/hunts/sponsors/${id0}`], ['POST', `/api/admin/hunts/sponsors/${id0}/switch`], ['POST', '/api/admin/hunts/sponsored'], ['DELETE', `/api/admin/hunts/sponsored/${id0}`], ['POST', `/api/admin/hunts/sponsored/${id0}/paid`]]
  const out = []
  for (const [m, p] of routes) out.push((await guest(m, p, m === 'GET' || m === 'DELETE' ? undefined : {})).status)
  check(out.every(x => x === 401), `signed out, none of it answers (${out.join(' ')})`)
  const A = await product('Check hunt one')
  const [d1, d2] = [inDays(20), inDays(27)]
  let r = await admin('POST', '/api/admin/hunts/tickets/check', ask(A, d1))
  check(r.json?.blockers?.length === 1 && r.json.blockers[0].includes('is off'), `off until it is switched on, and nothing else in the way (${JSON.stringify(r.json?.blockers)})`)
  r = await sell(ask(A, d1))
  check(r.status === 403, `selling needs two-step sign-in (${r.status})`)
  await twoStep(true)
  r = await sell(ask(A, d1))
  check(r.status === 422, `with it, the switch still stops it (${r.status})`)
  await setRules('rules.hunt-tickets', { open: 'on', least: 4, most: 6, cutoffHours: 72, graceMinutes: 30, ifShort: 'refund' })
  await setRules('rules.hunt-sponsors', { open: 'on', finishPercent: 100, reportFrom: 5 })
  await switched('on')
  const busy = await product('Check outing', { rule: true })
  r = await admin('POST', '/api/admin/hunts/tickets/check', ask(busy, d1))
  check(r.json?.blockers?.some(b => b.includes('runs on other days')) && r.json.blockers.some(b => b.startsWith('Write its trail')), 'a product that runs on other days, with no trail, is refused in words')
  await q(`UPDATE product SET status = 'published' WHERE id = $1`, [A.id])
  r = await admin('POST', '/api/admin/hunts/tickets/check', ask(A, d1))
  check(r.json?.blockers?.length === 1 && r.json.blockers[0].includes('people can ask for any day'), 'nor one on sale already with no day of its own')
  await q(`UPDATE product SET status = 'draft' WHERE id = $1`, [A.id])
  r = await sell({ ...ask(A, d1), pricePesewas: 100 })
  check(r.status === 400, `a price in the form is refused (${r.status})`)

  console.log('== on sale, and too few at the cutoff')
  const two = await Promise.all([sell(ask(A, d1)), sell(ask(A, d1))])
  check(two.filter(x => x.status === 200).length === 1, `sold twice at once: one hunt (${two.map(x => x.status).join(' ')})`)
  const a = two.find(x => x.status === 200).json.id
  check((await places(A, d1)).closed === false, 'its day has places')
  const [b1, b2] = [await book(A, d1, 2), await book(A, d1, 1)]
  const p1 = await pay(b1)
  const mixed = await book(A, d1, 1, [busy.slug])
  const pm = await pay(mixed)
  const full = await book(A, d1, 3)
  check(b1.http === 201 && full.http === 409, `six places: two, one and one leave no room for three (${b1.http} ${full.http})`)
  check((await book(A, d2, 1)).http === 409, 'a day it isn\'t on can\'t be booked')
  let t = await ticket(a)
  check(t.sold === 3 && t.held === 1 && t.status === 'on_sale', `three have paid and one is paying (${t.sold}, ${t.held})`)
  await job()
  check((await ticket(a)).status === 'on_sale', 'before the cutoff the job leaves it alone')
  await cutoff(a)
  await job()
  check((await ticket(a)).status === 'on_sale', 'at the cutoff, one short and one paying: it waits for them')
  // They pay, and the notice is on its way as the hunt is refunded
  const crossing = await checkout(b2)
  const paidAt = new Date().toISOString()
  await q(`UPDATE hunt_ticket SET decide_at = now() - interval '31 minutes' WHERE id = $1`, [a])
  await job()
  t = await ticket(a)
  const [r1, r2, rm] = [await row(b1), await row(b2), await row(mixed)]
  check(t.status === 'refunded' && t.soldThen === 3, `the wait over: too few, and refunded (${t.status}, ${t.soldThen} then)`)
  check(r1.status === 'cancelled' && r1.cancel_reason === 'full_refund' && sentBack([p1]) === 1, `whoever paid gets it back (${r1.status}, ${sentBack([p1])} refund)`)
  const [owed] = await q(`SELECT coalesce(sum(r.amount_pesewas), 0)::int AS n FROM payment_refund r JOIN payment p ON p.id = r.payment_id JOIN booking b ON b.id = p.booking_id WHERE b.code = $1`, [b1.code])
  check(owed.n === p1.amount, `all of it: ${owed.n} of ${p1.amount} pesewas`)
  check(r2.status === 'cancelled' && !(await q('SELECT 1 FROM payment_refund r JOIN payment p ON p.id = r.payment_id JOIN booking b ON b.id = p.booking_id WHERE b.code = $1', [b2.code])).length, `whoever hadn't paid is let go, with nothing to refund (${r2.status})`)
  await lands(crossing, paidAt)
  check((await row(b2)).status === 'cancelled' && sentBack([crossing]) === 1, `paid just before it was let go, heard of after: all of it goes back (${sentBack([crossing])} refund)`)
  await lands(crossing, paidAt)
  check(sentBack([crossing]) === 1, 'and the same notice again sends nothing more')
  const [att] = await q(`SELECT kind, detail, amount_pesewas AS n FROM money_attention WHERE booking_code = $1 AND dedupe_key LIKE 'hunt_ticket:%'`, [mixed.code])
  check(!['cancelled', 'refunded'].includes(rm.status) && sentBack([pm]) === 0 && att?.n === 20000 && t.byHand.join() === mixed.code, `a booking with another stop stands, and a person is asked (${rm.status}, ${att?.n})`)
  const late = [(await book(A, d1, 1)).http, (await book(A, d2, 1)).http]
  check((await places(A, d1)).closed === true && late.join() === '409,409', `nobody can book that day any more, nor any other (${late})`)
  check((await admin('POST', '/api/admin/hunts/tickets/check', ask(A, d1))).json?.blockers?.join().includes('is closed for this product'), 'nor can it be put on sale again for a day that closed')
  check(await told(b1) === 1 && await told(b2) === 1 && await told(mixed) === 0, 'each is told once; the one a person sees to isn\'t')
  const before = [paystack.state.refunds.length, (await q(`SELECT count(*)::int AS n FROM message_log WHERE kind = 'hunt_ticket'`))[0].n]
  await job()
  check(paystack.state.refunds.length === before[0] && (await q(`SELECT count(*)::int AS n FROM message_log WHERE kind = 'hunt_ticket'`))[0].n === before[1], 'run again: nothing is refunded or said twice')

  console.log('== what the rest of the app may not change')
  const at = (m, path, body, product = A) => admin(m, `/api/host/senchi/products/${product.id}${path}`, body)
  const [shut] = await q('SELECT id FROM schedule_exception WHERE product_id = $1 AND on_date = $2', [A.id, d1])
  check((await at('DELETE', `/exceptions/${shut.id}`)).status === 409, 'a day a hunt left can\'t be opened again')
  console.log('== enough, then called off')
  r = await sell(ask(A, d2, { least: 2 }))
  check(r.status === 200, `the same product can have another hunt afterwards (${r.status} ${JSON.stringify(r.json?.data?.blockers ?? '')})`)
  const g = r.json.id
  const [rule] = await q('SELECT id FROM schedule_rule WHERE product_id = $1 AND valid_from = $2', [A.id, d2])
  const kept = [await at('DELETE', `/rules/${rule.id}`), await at('POST', '/rules', { daysOfWeek: [1], startTimes: ['09:00'], capacityPerSlot: 5, validFrom: d1, validTo: null }), await at('PATCH', '', { status: 'unpublished' }), await at('PATCH', '', { priceBasis: 'group' }), await at('POST', '/exceptions', { onDate: d2, closed: false, capacity: 50, note: null })].map(x => x.status)
  check(kept.every(x => x === 409), `on sale, its times, its places and how it is sold stay (${kept.join(' ')})`)
  check((await at('PATCH', '', { description: 'A walk in the garden' })).status === 200, 'its other words can change')
  const b3 = await book(A, d2, 2)
  const p3 = await pay(b3)
  // As a group priced by hand is: booked, with no places taken
  await q('DELETE FROM hold WHERE booking_id = (SELECT id FROM booking WHERE code = $1)', [b3.code])
  await cutoff(g)
  await job()
  t = await ticket(g)
  check(t.status === 'going' && (await row(b3)).status !== 'cancelled' && (await sell(ask(A, inDays(34)))).status === 422, `exactly the least number goes ahead, and holds the product (${t.status})`)
  const off = (players, more = {}) => admin('POST', `/api/admin/hunts/tickets/${g}/off`, { reason: 'Heavy rain all day', players, confirm: true, ...more })
  check((await off(1)).status === 409 && (await off(2, { confirm: false })).status === 400, 'called off for another number than have paid, or with no yes: refused')
  // On a company's credit: nothing of theirs is Paystack's to send back
  const b9 = await book(A, d2, 1)
  await pay(b9)
  await q('UPDATE booking SET on_credit_at = now() WHERE code = $1', [b9.code])
  check((await off(3)).status === 200, 'called off for the number that was read')
  await job()
  check((await ticket(g)).status === 'refunded' && (await row(b3)).status === 'cancelled' && sentBack([p3]) === 1, 'everyone is refunded')
  t = await ticket(g)
  check((await row(b9)).status !== 'cancelled' && t.byHand.join() === b9.code && await told(b9) === 0, `but a company on credit: Finance settles it, and nobody is told money is coming (${t.byHand})`)

  console.log('== moved to its second day')
  const M = await product('Check hunt two')
  const [m1, m2] = [inDays(21), inDays(28)]
  r = await sell(ask(M, m1, { ifShort: 'move', moveTo: m2 }))
  check(r.status === 422 && r.json?.data?.blockers?.join().includes('agreed to both days'), 'moving needs a yes from whoever runs it')
  r = await sell(ask(M, m1, { ifShort: 'move', moveTo: m2, agreed: true }))
  const m = r.json.id
  const [b4, b5, b6] = [await book(M, m1, 1), await book(M, m1, 1), await book(M, m1, 1)]
  const p4 = await pay(b4)
  await pay(b5)
  await q(`UPDATE product SET guest_price_pesewas = 30000 WHERE id = $1`, [M.id])
  // A partner still to answer: this one can't be moved by itself
  await q(`UPDATE booking SET status = 'awaiting_partner' WHERE code = $1`, [b5.code])
  await q(`UPDATE hunt_ticket SET decide_at = now() - interval '31 minutes' WHERE id = $1`, [m])
  await job()
  const r4 = await row(b4)
  check(r4.day === m2 && !['cancelled', 'refunded'].includes(r4.status) && r4.total === 20000 && sentBack([p4]) === 0, `moved with its price and its money (${r4.day}, ${r4.total})`)
  check((await places(M, m2)).n === 1 && (await places(M, m1)).closed === true, 'its place is on the second day, and the first is closed')
  check((await row(b6)).status === 'cancelled', 'one that hadn\'t paid is let go')
  check((await ticket(m)).status === 'moving' && await told(b4) === 1, 'while one is left it is still moving, and those moved know')
  for (let i = 0; i < 4; i++) await job()
  t = await ticket(m)
  check(t.status === 'on_sale' && t.onDate === m2 && t.movedFrom === m1 && t.ifShort === 'refund' && t.byHand.join() === b5.code, `after five tries a person has the other, and it is on sale for the second day (${t.status}, ${t.byHand})`)
  check(t.sold === 2, `the one a person still has to move has paid, so it counts (${t.sold})`)
  const terms = (await admin('GET', `/api/host/senchi/bookings/${b4.code}/cancel?why=guest`)).json
  check(terms?.termsApply === false && terms.refundPesewas === 20000 && terms.promisedUntil === t.decideAt, `if the new day doesn't suit, all of it goes back, whatever the terms (${terms?.refundPesewas}, until ${terms?.promisedUntil})`)
  check(Date.parse(`${m2}T10:00:00Z`) - Date.parse(t.decideAt) === 72 * 3_600_000, 'counted again three days before it')
  await cutoff(m)
  await job()
  check((await ticket(m)).status === 'refunded' && (await row(b4)).status === 'cancelled' && sentBack([p4]) === 1 && await told(b4) === 2, 'short again: refunded, not moved twice, and told so')
  check((await q(`SELECT 1 FROM money_attention WHERE booking_code = $1 AND dedupe_key LIKE 'hunt_ticket_off:%'`, [b5.code])).length === 1, 'and a person is told not to move the other one any more')

  console.log('== a group\'s quote takes its places on the day, and never more than the most (#1355, D525)')
  const G = await product('Check hunt groups')
  const [dg, dg2] = [inDays(33), inDays(40)]
  r = await sell(ask(G, dg, { least: 4, most: 20, ifShort: 'move', moveTo: dg2, agreed: true }))
  const gid = r.json.id
  const priced = async (guests) => {
    const b = await book(G, dg, guests)
    const sent = await admin('POST', `/api/host/senchi/bookings/${b.code}/quote`, { lines: [{ product: G.slug, amountPesewas: guests * 15000, reason: 'Group price' }], validUntil: inDays(9) })
    if (sent.status !== 200) throw new Error(`quote for ${b.code}: ${sent.status} ${sent.text.slice(0, 200)}`)
    return b
  }
  // Two groups with a quote each, and room for one
  const [b20, b21] = [await priced(12), await priced(11)]
  const p20 = await pay(b20)
  check((await places(G, dg)).n === 12, `a group of 12 paid its quote: 12 places taken (${(await places(G, dg)).n})`)
  const p21 = await pay(b21)
  check((await row(b21)).status === 'expired' && (await places(G, dg)).n === 12 && sentBack([p21]) === 1 && sentBack([p20]) === 0, `the next group of 11 would make 23 of 20: refunded in full, and the day stays at 12 (${(await row(b21)).status}, ${(await places(G, dg)).n})`)
  const b22 = await book(G, dg, 9)
  const b23 = await book(G, dg, 8)
  check(b22.http === 409 && b23.http === 201, `9 more can't be bought, 8 can (${b22.http}, ${b23.http})`)
  await pay(b23)
  t = await ticket(gid)
  check(t.sold === 20, `each group is counted once (${t.sold})`)
  const back = (await admin('GET', `/api/host/senchi/bookings/${b20.code}/cancel?why=guest`)).json
  r = await admin('POST', `/api/host/senchi/bookings/${b20.code}/cancel`, { why: 'guest', expectRefundPesewas: back?.refundPesewas })
  check(r.status === 200 && (await places(G, dg)).n === 8, `a group that cancels gives its places back (${r.status}, ${(await places(G, dg)).n})`)
  // A trip with another stop isn't cancelled when its hunt is called off: its quote still stands, and is paid afterwards
  const other = await product('Check other outing', { rule: true })
  const mix = await book(G, dg, 11, [other.slug])
  const sent = await admin('POST', `/api/host/senchi/bookings/${mix.code}/quote`, { lines: [G.slug, other.slug].map(p => ({ product: p, amountPesewas: 110000, reason: 'Group price' })), validUntil: inDays(9) })
  await admin('POST', `/api/admin/hunts/tickets/${gid}/off`, { reason: 'Heavy rain all day', players: (await ticket(gid)).sold, confirm: true })
  await job()
  const [c, was] = [await checkout(mix), (await places(G, dg)).n]
  await lands(c)
  check(sent.status === 200 && (await ticket(gid)).status === 'refunded' && (await row(mix)).status === 'expired' && sentBack([c]) === 1 && (await places(G, dg)).n === was, `paid once its hunt was called off: all of it goes back (${sent.status}, ${(await ticket(gid)).status}, ${(await row(mix)).status})`)

  console.log('== a server that stopped half way')
  const S = await product('Check hunt three')
  r = await sell(ask(S, d1))
  const b7 = await book(S, d1, 1)
  const p7 = await pay(b7)
  await cutoff(r.json.id)
  // The refund went and the server stopped before writing it down
  await job()
  await q(`UPDATE hunt_ticket SET status = 'refunding' WHERE id = $1`, [r.json.id])
  await q(`UPDATE hunt_ticket_booking SET state = 'due', done_at = NULL, told_at = NULL WHERE ticket_id = $1`, [r.json.id])
  await q(`DELETE FROM message_log WHERE kind = 'hunt_ticket' AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [b7.code])
  await job()
  check((await ticket(r.json.id)).status === 'refunded' && sentBack([p7]) === 1 && await told(b7) === 1, 'it goes on: one refund, and the guest is told')

  console.log('== a sponsor')
  const sponsor = (body, id) => admin(id ? 'PUT' : 'POST', `/api/admin/hunts/sponsors${id ? `/${id}` : ''}`, body)
  r = await sponsor({ kind: 'mall', name: 'Call 024 777 0001', line: 'www.example.com', logoUrl: 'http://example.com/a.png' })
  check(r.status === 422 && r.json?.data?.problems?.map(p => p.field).join() === 'name,line,logoUrl', `a number, an address and a logo that isn't https are refused (${r.json?.data?.problems?.map(p => p.field)})`)
  r = await sponsor({ kind: 'mall', name: SPONSOR, line: 'Open every day', logoUrl: 'https://example.com/logo.png' })
  const sid = r.json?.id
  made.sponsors.push(sid)
  const [plan] = await q(`INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on) VALUES (gen_random_uuid(), $1, 'lake-day-out', '{"theme":"lake-day-out","guests":6,"stops":[]}', $2, $2) RETURNING id`, [[...randomBytes(12)].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''), d1])
  made.plan = plan.id
  const [h] = await q(`INSERT INTO hunt (id, group_id, title, treasures, starts_at, ends_at, rules, marshals, checks) VALUES (gen_random_uuid(), $1, 'Sponsored check', $2, now() - interval '2 hours', now() + interval '1 hour', '{}', '[]', '[]') RETURNING id`, [plan.id, JSON.stringify(doc.treasures.map(x => ({ ...x, word: `WORD ${x.id}` })))])
  const putOn = more => admin('POST', '/api/admin/hunts/sponsored', { sponsor: sid, hunt: h.id, ticket: null, places: ['cards'], fundsPesewas: 500000, ...more })
  check((await putOn()).status === 409, 'not on a hunt until somebody has read it and switched it on')
  const flip = (on, reason = 'Read and seen') => admin('POST', `/api/admin/hunts/sponsors/${sid}/switch`, { on, reason })
  await twoStep(false)
  check((await flip(true)).status === 403, 'switching it on needs two-step sign-in')
  await twoStep(true)
  check((await flip(true)).status === 200, 'switched on, with a reason')
  check((await putOn({ places: ['receipt'] })).status === 422 && (await putOn({ places: [] })).status === 422, 'a place that isn\'t one is refused, and so is none')
  r = await putOn()
  const on = r.json?.id
  check(r.status === 200 && (await putOn()).status === 409, `one sponsor a hunt (${r.status})`)
  const cards = async () => (await admin('GET', `/api/admin/hunts/${h.id}/cards`)).json?.sponsor
  check((await cards())?.name === SPONSOR, 'its name is on the cards')
  r = await sponsor({ kind: 'mall', name: SPONSOR, line: 'New words', logoUrl: null }, sid)
  check(r.json?.enabled === false && await cards() === null, 'changed words go off until they are read again')
  await flip(true)
  // A hunt on sale: its product is what a booking and an invoice name
  const N = await product(`The ${SPONSOR} hunt`)
  const n1 = (await sell(ask(N, d1))).json?.id
  r = await putOn({ hunt: null, ticket: n1 })
  check(r.status === 422 && /on bookings and invoices/.test(r.text), `not on a hunt whose product has its name (${r.status})`)
  await q('UPDATE product SET name = $2 WHERE id = $1', [N.id, 'Check hunt four'])
  check((await putOn({ hunt: null, ticket: n1 })).status === 200, 'renamed, it can be')
  r = await at('PATCH', '', { name: `${SPONSOR} walk` }, N)
  check(r.status === 409, `and its product can't be given the name afterwards (${r.status})`)
  r = await admin('POST', `/api/admin/hunts/tickets/${n1}/off`, { reason: `${SPONSOR} pulled out`, players: 0, confirm: true })
  check(r.status === 422, `nor do ticket holders read it as the reason (${r.status})`)
  const b8 = await book(N, d1, 1)
  await pay(b8)
  const seen = await Promise.all([`/api/bookings/${b8.code}?token=${encodeURIComponent(b8.token)}`, `/api/bookings/${b8.code}/trip?token=${encodeURIComponent(b8.token)}`, `/api/host/senchi/bookings/${b8.code}`].map(p => admin('GET', p)))
  check(seen.every(x => x.status === 200) && [seen[0], seen[2]].every(x => x.text.includes('Check hunt four')) && !seen.some(x => x.text.includes('Secretmark')), `a booking of it names the hunt and never the sponsor (${seen.map(x => x.status).join(' ')})`)
  const money = more => admin('POST', `/api/admin/hunts/sponsored/${on}/paid`, { on: inDays(0), reference: 'GCB 1234', amountPesewas: 500000, seen: true, ...more })
  // Its invoice (#1338, D526)
  const monthNow = async () => (await admin('GET', '/api/admin/hunts/sponsors')).json.months.find(x => x.month === inDays(0).slice(0, 7)) ?? { invoicedPesewas: 0, arrivedPesewas: 0 }
  const none = await monthNow()
  const invoice = (body, at = '') => admin('POST', `/api/admin/hunts/sponsored/${on}/invoices${at}`, body)
  const bill = { amountPesewas: 500000, po: 'PO 12', confirm: true }
  const page = async () => (await admin('GET', '/api/admin/hunts/sponsors')).json
  const mineOn = async () => (await page()).sponsored.find(x => x.id === on)
  check((await invoice(bill)).status === 409 && (await mineOn()).billable === false, 'no invoice until somebody says who to bill')
  const who = more => admin('PUT', `/api/admin/hunts/sponsors/${sid}/billing`, { name: 'Secretmark Holdings Ltd', address: 'Ring Road\nAccra', tin: 'C0012345678', ...more })
  check((await who({ name: '' })).status === 422 && (await who({ tin: '!' })).status === 422 && (await who()).status === 200, 'a registered name and a TIN, by the companies\' rules')
  check((await invoice({ ...bill, amountPesewas: 400000 })).status === 409 && (await invoice({ ...bill, confirm: undefined })).status === 400 && (await invoice({ ...bill, po: 'ring 024 777 0001 2' })).status === 422, 'another amount, no yes, or a number for a purchase order: refused')
  const raised = await Promise.all([invoice(bill), invoice(bill)])
  const number = raised.find(x => x.status === 200)?.json?.number
  check(raised.map(x => x.status).sort().join() === '200,409' && /^SPN-20\d\d-\d{4,}$/.test(number), `raised twice at once: one (${raised.map(x => x.status).join(' ')}, ${number})`)
  const pdf = async n => { const x = await admin('GET', `/api/admin/hunts/sponsored/${on}/invoices/${n}`); return { status: x.status, text: x.text ?? '' } }
  const doc1 = await pdf(number)
  check(doc1.status === 200 && doc1.text.startsWith('%PDF') && doc1.text.includes('Secretmark Holdings Ltd') && doc1.text.includes('5,000.00') && !doc1.text.includes('Sponsored check'), 'it downloads, made out to them, for what was agreed, and without the hunt\'s title')
  check((await pdf('SPN-1999-0001')).status === 404 && (await person(H)('GET', `/api/admin/hunts/sponsored/${on}/invoices/${number}`)).status === 401, 'another number is not found, and a stranger reads none')
  check((await admin('DELETE', `/api/admin/hunts/sponsored/${on}`)).status === 409, 'with an invoice, the sponsor stays on')
  check((await invoice({ number, reason: 'x' }, '/void')).status === 400 && (await invoice({ number, reason: 'Wrong address' }, '/void')).status === 200 && (await invoice({ number, reason: 'Wrong address' }, '/void')).status === 409 && (await pdf(number)).text.includes('VOID'), 'voided once, with why; it still downloads, marked void')
  const again = (await invoice(bill)).json?.number
  check(again && again !== number && (await mineOn()).invoices.map(x => `${x.number} ${x.void}`).join() === `${again} false,${number} true`, `then another, with the next number (${again})`)
  const early = await monthNow()
  check((await money({ amountPesewas: 400000 })).status === 409 && (await money({ on: inDays(1) })).status === 400 && (await money({ seen: false })).status === 400, 'its money: another amount, a day to come or unseen, refused')
  check((await money()).status === 200 && (await money()).status === 409, 'written down once')
  const month2 = await monthNow()
  check(early.invoicedPesewas - none.invoicedPesewas === 500000 && month2.arrivedPesewas - early.arrivedPesewas === 500000 && (await pdf(again)).text.includes('Thank you'), `in this month's totals: invoiced once, and arrived; its invoice says paid (${JSON.stringify(month2)})`)
  check((await invoice({ number: again, reason: 'Wrong TIN' }, '/void')).status === 200 && (await monthNow()).uninvoicedPesewas === 500000, 'a paid one with a mistake is voided too, and its money says it has no invoice')
  const third = (await invoice(bill)).json?.number
  check((await pdf(third)).text.includes('Thank you') && (await monthNow()).uninvoicedPesewas === 0, `and another says paid at once (${third})`)
  await q(`UPDATE hunt SET stopped_at = now(), stopped_reason = 'Rain' WHERE id = $1`, [h.id])
  check((await mineOn()).off === true && (await invoice({ number: third, reason: 'Called off' }, '/void')).status === 200 && (await invoice(bill)).status === 409, 'called off: nothing to bill for')
  await q(`UPDATE hunt SET stopped_at = NULL, stopped_reason = NULL WHERE id = $1`, [h.id])
  check((await admin('DELETE', `/api/admin/hunts/sponsored/${on}`)).status === 409, 'once its money is in, it can\'t be taken off')
  // Six played in two teams, one more never said yes; one team found all three
  const people = []
  for (const [i, name] of ['Efuamark', 'Kwamemark', 'Yaamark', 'Kojomark', 'Amamark', 'Esimark', 'Kofimark'].entries()) {
    const [p] = await q(`INSERT INTO group_member (id, group_id, first_name, phone, phone_checked, role, token_hash) VALUES (gen_random_uuid(), $1, $2, $3, true, 'member', $4) RETURNING id`, [plan.id, name, `+2332498${RUN.replace(/\D/g, '1').slice(0, 4).padEnd(4, '0')}${i}`, randomUUID()])
    people.push(p.id)
  }
  for (const [idx, who] of [[0, people.slice(0, 3)], [1, people.slice(3)]]) {
    const [team] = await q('INSERT INTO hunt_team (id, hunt_id, idx, name) VALUES (gen_random_uuid(), $1, $2, $3) RETURNING id', [h.id, idx, `Teammark ${idx}`])
    for (const p of who) await q(`INSERT INTO hunt_player (id, hunt_id, team_id, member_id, ready_at, safety_version) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5)`, [h.id, team.id, p, p === people[6] ? null : new Date(), p === people[6] ? null : 'hunt-check'])
    for (const x of doc.treasures.slice(0, idx ? 2 : 3)) await q('INSERT INTO hunt_find (id, hunt_id, team_id, treasure, member_id, found_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, now())', [h.id, team.id, x.id, who[0]])
  }
  const report = async () => (await admin('GET', '/api/admin/hunts/sponsors')).json?.sponsored?.find(x => x.id === on)?.report
  await job()
  check(await report() === null, 'no report while it is on')
  await q(`UPDATE hunt SET ends_at = now() - interval '1 second' WHERE id = $1`, [h.id])
  await job()
  check(JSON.stringify(await report()) === JSON.stringify({ few: false, held: true, clips: null, players: 6, finishers: 3 }) || (r = await report(), r?.players === 6 && r.finishers === 3 && r.clips === null), `counts: six played, three finished, clips not counted (${JSON.stringify(await report())})`)
  await q('UPDATE hunt SET clips_shared = 4 WHERE id = $1', [h.id])
  check((await report())?.clips === 4, 'and its clips, as they stand now (#1337)')
  await q('UPDATE hunt SET clips_shared = NULL WHERE id = $1', [h.id])
  const all = (await admin('GET', '/api/admin/hunts/sponsors')).text
  check(!/Efuamark|Teammark|\+23324|WORD /.test(all) && all.includes(SPONSOR), 'and nobody who played is in anything the page is given')
  await q('DELETE FROM hunt_player WHERE hunt_id = $1', [h.id])
  await job()
  check((await report())?.players === 6, 'the counts stay when the players are forgotten')

  console.log('== what is written down')
  const mine = [...(await q('SELECT id FROM hunt_ticket WHERE product_id = ANY($1)', [products])), ...(await q('SELECT id FROM hunt_sponsor WHERE sponsor_id = ANY($1)', [made.sponsors]))].map(x => x.id).concat(made.sponsors)
  const events = (await q('SELECT DISTINCT action FROM activity_event WHERE subject_id = ANY($1)', [mine])).map(x => x.action)
  const want = ['hunt_ticket.opened', 'hunt_ticket.short', 'hunt_ticket.going', 'hunt_ticket.called_off', 'hunt_ticket.moved', 'hunt_ticket.refunded', 'sponsor.added', 'sponsor.changed', 'sponsor.switched_on', 'sponsor.put_on', 'sponsor.paid', 'sponsor.report_made']
  check(want.every(x => events.includes(x)), `each step has its event (${want.filter(x => !events.includes(x)).join(' ') || 'all'})`)
  const logs = process.env.SERVER_LOG
  if (logs) check(existsSync(logs) && !new RegExp(`${MAIL}|Huntcheck Guest|Efuamark`).test(readFileSync(logs, 'utf8')), 'no guest in the server\'s log')
}
catch (err) {
  check(false, `it ran to the end: ${err.stack}`)
}
finally {
  const quiet = (sql, params) => q(sql, params).catch(e => console.error(`  not cleared: ${e.message}`))
  await quiet('DELETE FROM sponsor_invoice WHERE hunt_sponsor_id IN (SELECT id FROM hunt_sponsor WHERE sponsor_id = ANY($1))', [made.sponsors])
  await quiet('DELETE FROM hunt_sponsor WHERE sponsor_id = ANY($1)', [made.sponsors])
  await quiet('DELETE FROM sponsor WHERE id = ANY($1)', [made.sponsors])
  if (made.plan) await quiet('DELETE FROM group_plan WHERE id = $1', [made.plan])
  await quiet('DELETE FROM hunt_ticket_booking WHERE ticket_id IN (SELECT id FROM hunt_ticket WHERE product_id = ANY($1))', [products])
  await quiet('DELETE FROM hunt_ticket WHERE product_id = ANY($1)', [products])
  await quiet('DELETE FROM money_attention WHERE booking_code = ANY($1)', [codes])
  await quiet('DELETE FROM payment_event WHERE event_key = ANY($1)', [eventKeys])
  const mine = 'booking_id IN (SELECT id FROM booking WHERE code = ANY($1))'
  for (const t of ['payment_refund WHERE payment_id IN (SELECT id FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1)))', `receipt WHERE ${mine}`, `message_log WHERE ${mine}`, `payment WHERE ${mine}`, `hold WHERE ${mine}`, `booking_line WHERE ${mine}`, `booking_payer WHERE ${mine}`, 'booking WHERE code = ANY($1)']) await quiet(`DELETE FROM ${t}`, [codes])
  await quiet('DELETE FROM product WHERE id = ANY($1)', [products])
  await quiet(`DELETE FROM platform_setting WHERE key IN ('rules.hunt-tickets', 'rules.hunt-sponsors')`)
  for (const s of settingsWere ?? []) await quiet('INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, $3)', [s.key, s.value, s.updated_at])
  if (twoStepWas != null) await twoStep(twoStepWas)
  await boss.stop({ graceful: false }).catch(() => {})
  await db.end()
  paystack.close()
}
console.log(failures.length ? `\n${failures.length} FAILED:\n- ${failures.join('\n- ')}` : '\nAll hunt ticket and sponsor checks passed')
process.exit(failures.length ? 1 : 0)
