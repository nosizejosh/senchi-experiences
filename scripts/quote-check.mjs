#!/usr/bin/env node
/**
 * The quote path end to end (#39, D5, D81), against a running server, its
 * database and a stand-in Paystack (scripts/lib).
 *
 * - a team day-out is a request; the host quotes every stop; the deposit is
 *   the Team quote policy's 50% with the balance 7 days before; a quote can
 *   be sent again; bad quotes are refused;
 * - paying the deposit confirms it, the balance makes it paid;
 * - a group above 10 on any occasion asks for a quote, with nothing held;
 * - a quote not paid by its last day expires (the minute job), and can't be
 *   paid after it ran out; inside the balance window a quote is paid in full;
 * - only a request or a quote can be quoted;
 * - paid, it takes its places on a departure: all of them while it stands, as
 *   many as are left once it ran out, none that nobody else could buy (#1355).
 *
 * Usage: node scripts/quote-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. The first super admin must own the senchi organisation
 * (the seeds make it so). Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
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
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const admin = person(H)
const SLUG = `test-quote-check-${randomUUID().slice(0, 6)}`
const codes = new Set()
const eventKeys = []
let productId = null
const extraIds = []
let ip = 0

async function book(body) {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact: { name: 'Quote check guest', email: 'quote-check@example.com' }, acceptTerms: true, ...body }, `10.70.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r
}
const quote = (b, body) => admin('POST', `/api/host/senchi/bookings/${b.code}/quote`, body)
const view = async b => (await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)).json
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.71.0.${++ip}`)
  if (c.status !== 200) return { checkout: c }
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  return { checkout: c, event: await handled(db, `charge.success:${id}`) }
}

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Quote check outing', 'per_person', 15000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, SLUG])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{09:00}', 40, current_date)`, [host, productId])

  console.log('== a team day-out is a request, then a quote')
  const date = inDays(40)
  r = await book({ theme: 'team-day-out', date, guests: 25 })
  const t = r.json
  check(r.status === 201 && t.status === 'requested' && t.totalPesewas === null, `requested, no total (got ${r.status} ${t?.status})`)
  const stops = t.lines.map(l => l.product)
  check(stops.join() === 'group-transfer-accra-return,resort-day-pass-lunch,dodi-island-cruise', `its three stops (${stops.join(', ')})`)
  const prices = [300000, 450000, 600000]
  const validUntil = inDays(7)
  r = await quote(t, { lines: stops.slice(0, 2).map((p, i) => ({ product: p, amountPesewas: prices[i] })), validUntil })
  check(r.status === 400 && r.json?.data?.missing?.[0] === 'dodi-island-cruise', `a stop left unpriced is refused (got ${r.status})`)
  r = await quote(t, { lines: stops.map((p, i) => ({ product: p, amountPesewas: prices[i] })), validUntil: inDays(-1) })
  check(r.status === 400 && /before today/.test(r.text), `a quote that ran out already is refused (got ${r.status})`)
  r = await quote(t, { lines: stops.map((p, i) => ({ product: p, amountPesewas: prices[i] })), validUntil: inDays(41) })
  check(r.status === 400 && /day of the trip/.test(r.text), `valid after the trip is refused (got ${r.status})`)
  r = await quote(t, { lines: stops.map((p, i) => ({ product: p, amountPesewas: prices[i] })), validUntil, note: 'Bus from Accra Mall 07:00; lunch at the resort.' })
  let v = await view(t)
  check(r.status === 200 && r.json?.result === 'quote sent' && v.status === 'quoted', `quoted (${r.json?.result})`)
  check(v.totalPesewas === 1_350_000 && v.depositPesewas === 675_000 && v.balancePesewas === 675_000 && v.balanceDueDate === inDays(33), `GH₵13,500.00: 50% now (6,750.00), the rest by ${v.balanceDueDate}`)
  check(v.quoteValidUntil === validUntil && v.quoteNote?.startsWith('Bus from') && v.lines.every(l => l.status === 'quoted'), 'its last day, its note, every stop quoted')
  r = await quote(t, { lines: stops.map((p, i) => ({ product: p, amountPesewas: prices[i] + (i === 2 ? 50000 : 0), ...(i === 2 ? { reason: 'Boat operator raised the group rate' } : {}) })), validUntil })
  v = await view(t)
  check(r.json?.result === 'quote updated' && v.totalPesewas === 1_400_000 && v.depositPesewas === 700_000, `sent again: GH₵14,000.00, deposit 7,000.00 (${r.json?.result})`)

  console.log('== paying the quote')
  let p = await payNow(t)
  check(p.checkout.json?.amountPesewas === 700_000 && p.checkout.json?.purpose === 'deposit', `checkout asks for the deposit, 7,000.00 (${p.checkout.json?.amountPesewas})`)
  v = await view(t)
  check(v.status === 'confirmed' && v.lines.every(l => l.status === 'accepted'), `the deposit confirms it, every stop accepted (${p.event?.note})`)
  p = await payNow(t)
  check(p.checkout.json?.amountPesewas === 700_000 && p.checkout.json?.purpose === 'balance' && (await view(t)).status === 'paid', 'the balance makes it paid')
  r = await quote(t, { lines: stops.map(p => ({ product: p, amountPesewas: 1 })), validUntil })
  check(r.status === 409 && /Only a request/.test(r.text), `a paid booking can't be quoted again (got ${r.status})`)

  console.log('== groups above 10 ask for a quote, with nothing held (D5)')
  r = await book({ theme: 'anniversary-or-birthday', date: inDays(42), guests: 11, stops: [SLUG] })
  const g = r.json
  const holds = (await db.query(`SELECT count(*)::int AS n FROM hold h JOIN booking b ON b.id = h.booking_id WHERE b.code = $1`, [g.code])).rows[0].n
  check(r.status === 201 && g.status === 'requested' && g.totalPesewas === 165_000 && holds === 0, `11 guests: requested, the engine's GH₵1,650.00 shown, nothing held (got ${g?.status}, ${holds} holds)`)
  r = await book({ theme: 'anniversary-or-birthday', date: inDays(42), guests: 10, stops: [SLUG] })
  check(r.json?.status === 'awaiting_payment', `10 guests: books straight away (${r.json?.status})`)
  r = await admin('POST', `/api/bookings/${g.code}/pay`, { token: g.token }, `10.72.0.${++ip}`)
  check(r.status === 409 && /quote/.test(r.text), `a request can't be paid before it's quoted (got ${r.status})`)

  console.log('== inside the balance window a quote is paid in full')
  r = await book({ theme: 'team-day-out', date: inDays(5), guests: 15 })
  const w = r.json
  r = await quote(w, { lines: w.lines.map(l => ({ product: l.product, amountPesewas: 100000 })), validUntil: inDays(2) })
  v = await view(w)
  check(v.depositPesewas === 300_000 && v.balancePesewas === 0 && v.balanceDueDate === null, `GH₵3,000.00 due now in full (deposit ${v.depositPesewas})`)

  console.log('== stops added and taken off when quoting (#376, D144)')
  r = await book({ theme: 'team-day-out', date: inDays(45), guests: 12 })
  const s = r.json
  const sStops = s.lines.map(l => l.product)
  const base = { validUntil: inDays(7) }
  r = await quote(s, { ...base, lines: sStops.map(p => ({ product: p, amountPesewas: 100000 })), remove: sStops })
  check(r.status === 400 && /at least one stop/.test(r.text), `taking off every stop is refused (got ${r.status})`)
  r = await quote(s, { ...base, lines: [...sStops, 'not-a-real-stop'].map(p => ({ product: p, amountPesewas: 100000 })), add: [{ product: 'not-a-real-stop' }] })
  check(r.status === 400 && r.json?.data?.unavailable?.[0] === 'not-a-real-stop', `a stop that isn't published is refused (got ${r.status})`)
  const other = (await db.query(`SELECT id FROM organization WHERE slug = 'dodi-world'`)).rows[0]?.id
  for (const [slug, org, status] of [[`${SLUG}-draft`, host, 'draft'], [`${SLUG}-other`, other, 'published']]) {
    extraIds.push((await db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Quote check extra', 'per_person', 10000, 'instant', $3, true, true, current_date) RETURNING id`, [org, slug, status])).rows[0].id)
  }
  r = await quote(s, { ...base, lines: [...sStops, `${SLUG}-draft`].map(p => ({ product: p, amountPesewas: 100000 })), add: [{ product: `${SLUG}-draft` }] })
  check(r.status === 400 && r.json?.data?.unavailable?.[0] === `${SLUG}-draft`, `a draft stop of this host is refused (got ${r.status})`)
  r = await quote(s, { ...base, lines: [...sStops, `${SLUG}-other`].map(p => ({ product: p, amountPesewas: 100000 })), add: [{ product: `${SLUG}-other` }] })
  check(r.status === 400 && /published catalogue/.test(r.text), `another organisation's published stop is refused (got ${r.status})`)
  r = await quote(s, { ...base, lines: [...sStops, SLUG].map(p => ({ product: p, amountPesewas: 100000 })), add: [{ product: SLUG }, { product: SLUG }] })
  check(r.status === 400, `the same stop added twice in one save is refused (got ${r.status})`)
  r = await quote(s, { ...base, lines: [...sStops.slice(1), SLUG].map(p => ({ product: p, amountPesewas: 100000 })), add: [{ product: SLUG }] })
  check(r.status === 400 && r.json?.data?.missing?.[0] === sStops[0], `a stop neither priced nor taken off is still refused (got ${r.status})`)
  r = await quote(s, { ...base, lines: [...sStops.slice(1), SLUG].map(p => ({ product: p, amountPesewas: p === SLUG ? 180000 : 100000 })), add: [{ product: SLUG }], remove: [sStops[0]] })
  v = await view(s)
  const added = v.lines.find(l => l.product === SLUG)
  check(r.status === 200 && v.status === 'quoted' && v.lines.length === sStops.length && !v.lines.some(l => l.product === sStops[0]), `one stop off, one on, quoted (${r.status} ${v.lines.map(l => l.product).join(', ')})`)
  check(added?.units === 12 && added?.amountPesewas === 180000 && added?.status === 'quoted', `the new stop: 12 people, priced GH₵1,800 with no reason asked (${added?.units}, ${added?.amountPesewas})`)
  check(v.totalPesewas === 100000 * (sStops.length - 1) + 180000, `the total is the stops' sum (${v.totalPesewas})`)
  const kept = (await db.query(`SELECT l.status, l.amount_pesewas FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.product_slug = $2`, [s.code, sStops[0]])).rows[0]
  check(kept?.status === 'cancelled' && kept?.amount_pesewas === null, `the stop taken off is kept on record, cancelled with no price, never deleted (D88) (${kept?.status})`)
  r = await quote(s, { ...base, lines: v.lines.map(l => ({ product: l.product, amountPesewas: l.amountPesewas })), add: [{ product: SLUG }] })
  check(r.status === 400 && /already on this booking/.test(r.text), `a stop already on the booking is refused (got ${r.status})`)
  r = await quote(s, { ...base, lines: v.lines.map(l => ({ product: l.product, amountPesewas: l.amountPesewas })), remove: [SLUG], add: [{ product: SLUG, day: 3 }] })
  check(r.status === 400 && /one day/.test(r.text), `a day outside the trip is refused (got ${r.status})`)
  const sHist = (await db.query(`SELECT action, details FROM audit_log WHERE target_id = $1 AND action LIKE 'booking.stop_%' ORDER BY created_at, id`, [s.code])).rows
  check(sHist.map(x => x.action).join() === 'booking.stop_added,booking.stop_removed' && sHist.every(x => !/@|quote-check/.test(x.details)), `both changes in the history, no guest details (${sHist.map(x => x.action).join(', ')})`)
  r = await quote(s, { ...base, lines: v.lines.filter(l => l.product !== SLUG).map(l => ({ product: l.product, amountPesewas: l.amountPesewas })), remove: [SLUG] })
  r = await quote(s, { ...base, lines: [...v.lines.filter(l => l.product !== SLUG).map(l => ({ product: l.product, amountPesewas: l.amountPesewas })), { product: SLUG, amountPesewas: 170000 }], add: [{ product: SLUG }] })
  const rows = (await db.query(`SELECT count(*)::int AS n FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.product_slug = $2`, [s.code, SLUG])).rows[0].n
  check(r.status === 200 && rows === 1, `taken off and added back: one line for the stop, not two (${r.status}, ${rows} rows)`)
  r = await quote(s, { ...base, lines: (await view(s)).lines.map(l => ({ product: l.product, amountPesewas: l.product === SLUG ? 160000 : l.amountPesewas })) })
  check(r.status === 400 && r.json?.data?.needReason?.[0] === SLUG, `then changing its price still needs a reason (got ${r.status})`)
  const signedOut = person(H)
  r = await signedOut('POST', `/api/host/senchi/bookings/${s.code}/quote`, { ...base, lines: v.lines.map(l => ({ product: l.product, amountPesewas: l.amountPesewas })), remove: [SLUG] })
  check(r.status === 401 || r.status === 403, `signed out can't change stops (got ${r.status})`)

  console.log('== a paid quote takes its places on its departure (#1355, D525)')
  const day = inDays(47)
  const places = async date => (await db.query(`SELECT coalesce(sum(booked), 0)::int AS n FROM slot WHERE product_id = $1 AND on_date = $2`, [productId, date])).rows[0].n
  const quoted = async (guests, date = day) => {
    const b = (await book({ theme: 'anniversary-or-birthday', date, guests, stops: [SLUG] })).json
    await quote(b, { lines: [{ product: SLUG, amountPesewas: guests * 14000, reason: 'Group price' }], validUntil: inDays(7) })
    return b
  }
  const [big, late, tooLate, over] = [await quoted(25), await quoted(12), await quoted(11), await quoted(20)]
  check(await places(day) === 0, `sent, a quote holds nothing (${await places(day)})`)
  await payNow(big)
  check((await view(big)).status !== 'quoted' && await places(day) === 25, `paid, its 25 people are on the 09:00 (${await places(day)} booked)`)
  // 40 places, 25 taken: one that has run out needs the room. 12 fit in the 15 left; the next 11 don't fit in the 3 after them
  const ranOut = async (b) => {
    const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.71.0.${++ip}`)
    await db.query(`UPDATE booking SET status = 'expired', quote_valid_until = current_date - 1 WHERE code = $1`, [b.code])
    const id = paystack.state.nextId++
    paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
    await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
    eventKeys.push(`charge.success:${id}`)
    await handled(db, `charge.success:${id}`)
    return id
  }
  await ranOut(late)
  check((await view(late)).status !== 'expired' && await places(day) === 37, `paid after it ran out, 12 still fit (${(await view(late)).status}, ${await places(day)} booked)`)
  const lateId = await ranOut(tooLate)
  check((await view(tooLate)).status === 'expired' && await places(day) === 37 && paystack.state.refunds.some(y => String(y.transaction) === String(lateId)), `paid after it ran out, 11 don't: refunded, and nothing taken (${(await view(tooLate)).status}, ${await places(day)} booked)`)
  await payNow(over)
  check((await view(over)).status !== 'quoted' && await places(day) === 57, `a quote that stands is the host's yes: 20 more are counted, over the 40 (${await places(day)} booked)`)
  r = await book({ theme: 'anniversary-or-birthday', date: day, guests: 2, stops: [SLUG] })
  check(r.status === 409, `and nobody can buy a place on it any more (${r.status})`)
  // A time the product had before keeps its slot, closed, while a booking names it
  const other2 = inDays(48)
  await db.query(`INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity, closed) VALUES (gen_random_uuid(), $1, $2, $3, '07:00', 40, true)`, [host, productId, other2])
  const moved = await quoted(15, other2)
  await payNow(moved)
  const on = (await db.query(`SELECT start_time, booked FROM slot WHERE product_id = $1 AND on_date = $2 ORDER BY 1`, [productId, other2])).rows.map(y => `${y.start_time} ${y.booked}`).join()
  check(on === '07:00 0,09:00 15', `a time no longer run is left alone: they are on the one that is (${on})`)

  console.log('== a quote not paid by its last day expires (up to 75 s)')
  await db.query(`UPDATE booking SET quote_valid_until = current_date - 1 WHERE code = $1`, [w.code])
  r = await admin('POST', `/api/bookings/${w.code}/pay`, { token: w.token }, `10.72.0.${++ip}`)
  check(r.status === 409 && /ran out/.test(r.text), `after its last day it can't be paid (got ${r.status})`)
  for (let i = 0; i < 25 && (await view(w)).status !== 'expired'; i++) await sleep(3000)
  check((await view(w)).status === 'expired', 'and the sweep marks it expired')
  const audit = (await db.query(`SELECT action FROM audit_log WHERE target_id = $1 ORDER BY created_at, id`, [t.code])).rows.map(x => x.action)
  check(audit.join() === 'booking.submitted,booking.quoted,booking.requoted,booking.price_adjusted,payment.checkout_started,booking.confirmed,payment.checkout_started,booking.paid', `audited (${audit.join(' → ')})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  if (ids.length) {
    // The seeded stops' places go back too: a paid quote took them (#1355)
    await db.query(`UPDATE slot s SET booked = greatest(0, s.booked - x.n) FROM (SELECT h.slot_id, sum(h.quantity)::int AS n FROM hold h JOIN booking b ON b.id = h.booking_id WHERE b.code = ANY($1) AND h.status = 'converted' GROUP BY 1) x WHERE s.id = x.slot_id`, [ids])
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (extraIds.length) await db.query(`DELETE FROM product WHERE id = ANY($1)`, [extraIds])
  if (productId) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} quote check(s) failed`)
  process.exit(1)
}
console.log('\nAll quote checks passed')
