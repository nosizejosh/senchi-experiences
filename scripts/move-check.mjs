/**
 * Moving a booking to another day (#377, D145), against a running server,
 * its database and a stand-in Paystack:
 *
 * - a booked day moves with its places (old slot freed, new slot booked), its
 *   stops' dates, the catalogue's price for the new day and a new balance date;
 *   money already paid stays; the reason is in the history;
 * - keeping the price, a cheaper day than what's paid (refused), a full new day
 *   (refused, nothing changes), a booking being paid, a past day, no reason;
 * - partner stops need staff to say the partners agreed;
 * - a quote keeps its prices and its last day to pay is never after the trip;
 * - signed out and a member can't move.
 *
 * Usage: NODE_ENV=test node scripts/move-check.mjs http://localhost:3000
 * Needs the same environment as quote-check.mjs. Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person, sleep } from './lib/money-test.mjs'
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
const admin = person(H)
const RUN = randomUUID().slice(0, 6)
const SLUG = `test-move-check-${RUN}`
const PARTNER_SLUG = `${SLUG}-partner`
const MEMBER_EMAIL = `move-member-${RUN}@example.com`
const MEMBER_PASSWORD = `Move-Check-${RUN}-Passw0rd!`
const codes = new Set()
const eventKeys = []
const productIds = []
let memberId = null
let ip = 0

async function book(body) {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact: { name: 'Move check guest', email: 'move-check@example.com' }, acceptTerms: true, ...body }, `10.73.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r
}
const view = async b => (await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)).json
const move = (b, body, who = admin) => who('POST', `/api/host/senchi/bookings/${b.code}/move`, body)
const preview = (b, date, keep) => admin('GET', `/api/host/senchi/bookings/${b.code}/move?date=${date}${keep ? '&keepPrice=true' : ''}`)
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.74.0.${++ip}`)
  if (c.status !== 200) return { checkout: c }
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  return { checkout: c, event: await handled(db, `charge.success:${id}`) }
}
const slotBooked = async (productId, date) => (await db.query(`SELECT coalesce(sum(booked), 0)::int AS n FROM slot WHERE product_id = $1 AND on_date = $2`, [productId, date])).rows[0].n

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  const deal = (await db.query(`SELECT p.id, p.partner_organization_id FROM partnership p JOIN organization o ON o.id = p.partner_organization_id WHERE p.host_organization_id = $1 AND o.slug = 'dodi-world'`, [host])).rows[0]
  for (const [slug, supplier, partnership] of [[SLUG, host, null], [PARTNER_SLUG, deal.partner_organization_id, deal.id]]) {
    const id = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', 20000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, supplier, partnership, slug, slug === SLUG ? 'Move check outing' : 'Move check partner outing'])).rows[0].id
    productIds.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
      VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 8, current_date)`, [host, id])
  }
  const [pid] = productIds

  console.log('== a booked day moves with its places, dates and the new day\'s price')
  const d1 = inDays(30)
  const d2 = inDays(37)
  r = await book({ theme: 'anniversary-or-birthday', date: d1, guests: 2, stops: [SLUG] })
  const a = r.json
  check(r.status === 201 && a.status === 'awaiting_payment', `booked (${r.status} ${a?.status})`)
  r = await move(a, { date: d2, reason: 'Guest asked' })
  check(r.status === 409 && /paying now/.test(r.text), `a booking being paid can't move (got ${r.status})`)
  await payNow(a)
  let v = await view(a)
  check(v.status === 'confirmed', `deposit paid: confirmed (${v.status})`)
  const paid = v.depositPesewas
  const dueBefore = v.balanceDueDate
  check(await slotBooked(pid, d1) === 2, 'two places booked on the first day')
  r = await move(a, { date: d2 })
  check(r.status === 400 && /why it changes/.test(r.text), `no reason → 400 (got ${r.status})`)
  r = await move(a, { date: inDays(-1), reason: 'Guest asked' })
  check(r.status === 400 && /passed/.test(r.text), `a day that has passed → 400 (got ${r.status})`)
  await db.query(`UPDATE product SET guest_price_pesewas = 25000 WHERE id = $1`, [pid])
  r = await preview(a, d2)
  check(r.status === 200 && r.json?.totalPesewas === 50000 && r.json?.totalBeforePesewas === 40000 && r.json?.changePesewas === 10000 && r.json?.paidPesewas === paid, `preview: GH₵500 on the new day, was GH₵400, paid stays (${r.json?.totalPesewas}, paid ${r.json?.paidPesewas})`)
  r = await preview(a, d2, true)
  check(r.status === 200 && r.json?.totalPesewas === 40000 && r.json?.priceKept === true, `preview keeping the price: GH₵400 (${r.json?.totalPesewas})`)
  check(await slotBooked(pid, d2) === 0 && (await view(a)).date === d1, 'a preview changes nothing')
  r = await move(a, { date: d2, reason: 'Guest asked for the next weekend' })
  v = await view(a)
  check(r.status === 200 && v.date === d2 && v.lines[0].date === d2 && v.totalPesewas === 50000 && v.status === 'confirmed', `moved: ${v.date}, its stop too, GH₵500, still confirmed (${r.status})`)
  check(dueBefore && v.balanceDueDate === r.json?.balanceDueDate && v.balanceDueDate === inDays(30), `the balance date follows the new day, 7 days later (${dueBefore} → ${v.balanceDueDate})`)
  check(await slotBooked(pid, d1) === 0 && await slotBooked(pid, d2) === 2, 'the places moved: the old day freed, the new day booked')
  const holds = (await db.query(`SELECT h.status, count(*)::int AS n FROM hold h JOIN booking b ON b.id = h.booking_id WHERE b.code = $1 GROUP BY h.status ORDER BY h.status`, [a.code])).rows.map(x => `${x.status}:${x.n}`).join()
  check(holds === 'converted:1,released:1', `the old hold released, a new one converted (${holds})`)
  const hist = (await db.query(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'booking.date_changed'`, [a.code])).rows
  check(hist.length === 1 && /next weekend/.test(hist[0].details) && !/move-check@/.test(hist[0].details), 'in the history with the reason, no guest details')
  const pay2 = await payNow(a)
  check(pay2.checkout.json?.amountPesewas === 50000 - paid && (await view(a)).status === 'paid', `the balance is the new total less what was paid (${pay2.checkout.json?.amountPesewas})`)

  console.log('== cheaper than what\'s paid, a full day, keeping the price')
  await db.query(`UPDATE product SET guest_price_pesewas = 10000 WHERE id = $1`, [pid])
  r = await move(a, { date: inDays(44), reason: 'Guest asked' })
  check(r.status === 409 && /costs less than the guest has paid/.test(r.text), `a day cheaper than what's paid is refused (got ${r.status})`)
  const d3 = inDays(51)
  // Out to d3 and back makes d3's slot; then it is filled by someone else
  r = await move(a, { date: d3, reason: 'warm the slot', keepPrice: true })
  const back = await move(a, { date: d2, reason: 'back again', keepPrice: true })
  check(r.status === 200 && back.status === 200 && await slotBooked(pid, d3) === 0, `out and back: d3's slot made and empty again (${r.status}, ${back.status})`)
  await db.query(`UPDATE slot SET booked = capacity WHERE product_id = $1 AND on_date = $2`, [pid, d3])
  r = await move(a, { date: d3, reason: 'Guest asked', keepPrice: true })
  v = await view(a)
  check(r.status === 409 && /No room on the new day/.test(r.text) && v.date === d2 && await slotBooked(pid, d2) === 2, `a full new day is refused and nothing changes (got ${r.status}, still ${v.date})`)
  r = await move(a, { date: inDays(58), reason: 'Kept at the old price', keepPrice: true })
  v = await view(a)
  check(r.status === 200 && v.totalPesewas === 50000 && v.status === 'paid', `keeping the price moves it at GH₵500, still paid (${r.status} ${v.totalPesewas} ${v.status})`)

  console.log('== a stay moved by fewer days than it lasts keeps its own nights')
  const stayId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'stay_night', 'Move check room', 'night', 60000, 2, 'instant', 'published', true, true, current_date) RETURNING id`, [host, `${SLUG}-stay`])).rows[0].id
  productIds.push(stayId)
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{}', 1, current_date)`, [host, stayId])
  const s1 = inDays(60)
  r = await book({ theme: 'anniversary-or-birthday', date: s1, guests: 2, nights: 3, stops: [`${SLUG}-stay`] })
  const st = r.json
  await payNow(st)
  check((await view(st)).status === 'confirmed', `a 3-night stay in the only room, booked (${r.status} ${st?.status})`)
  r = await move(st, { date: inDays(61), reason: 'Arriving a day later', keepPrice: true })
  const nights = (await db.query(`SELECT s.on_date::text AS d, s.booked FROM slot s WHERE s.product_id = $1 AND s.booked > 0 ORDER BY s.on_date`, [stayId])).rows.map(x => `${x.d}:${x.booked}`).join()
  check(r.status === 200 && nights === [61, 62, 63].map(n => `${inDays(n)}:1`).join(), `moved a day: two of its nights are its own, so it fits (${r.status}; ${nights})`)

  console.log('== partner stops need the partners to agree')
  r = await book({ theme: 'anniversary-or-birthday', date: d1, guests: 2, stops: [PARTNER_SLUG] })
  const p = r.json
  await payNow(p)
  r = await move(p, { date: d2, reason: 'Guest asked' })
  check(r.status === 400 && r.json?.data?.needsPartners === true, `without the partners' yes → 400 (got ${r.status})`)
  r = await move(p, { date: d2, reason: 'Guest asked', partnersAgreed: true })
  check(r.status === 200 && (await view(p)).date === d2, `with it, moved (got ${r.status})`)

  console.log('== a quote keeps its prices and its last day')
  r = await book({ theme: 'team-day-out', date: inDays(40), guests: 15 })
  const q = r.json
  await admin('POST', `/api/host/senchi/bookings/${q.code}/quote`, { lines: q.lines.map(l => ({ product: l.product, amountPesewas: 100000 })), validUntil: inDays(20) })
  r = await move(q, { date: inDays(14), reason: 'Team moved the offsite' })
  v = await view(q)
  check(r.status === 200 && v.status === 'quoted' && v.totalPesewas === 100000 * q.lines.length && v.quoteValidUntil === inDays(14) && v.lines.every(l => l.date === inDays(14)), `moved earlier: same prices, pay by the new day (${v.quoteValidUntil})`)

  console.log('== who may move')
  const signedOut = person(H)
  r = await move(a, { date: d2, reason: 'nope' }, signedOut)
  check(r.status === 401 || r.status === 403, `signed out → refused (got ${r.status})`)
  r = await admin('POST', '/api/auth/admin/create-user', { email: MEMBER_EMAIL, password: MEMBER_PASSWORD, name: 'Move check member', role: 'user' })
  memberId = r.json?.user?.id
  await db.query(`UPDATE "user" SET email_verified = true WHERE id = $1`, [memberId])
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'member', now())`, [host, memberId])
  await sleep(11_000) // the sign-in rate-limit window (#126)
  const member = person(H)
  await member('POST', '/api/auth/sign-in/email', { email: MEMBER_EMAIL, password: MEMBER_PASSWORD })
  r = await move(a, { date: d2, reason: 'nope' }, member)
  check(r.status === 403, `a member → 403 (got ${r.status})`)
  r = await member('GET', `/api/host/senchi/bookings/${a.code}/move?date=${d2}`)
  check(r.status === 403, `a member can't preview either (got ${r.status})`)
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
  if (productIds.length) {
    await db.query(`DELETE FROM slot WHERE product_id = ANY($1)`, [productIds])
    await db.query(`DELETE FROM product WHERE id = ANY($1)`, [productIds])
  }
  if (memberId) {
    for (const t of ['member', 'session', 'account']) await db.query(`DELETE FROM ${t} WHERE user_id = $1`, [memberId])
    await db.query(`DELETE FROM "user" WHERE id = $1`, [memberId])
  }
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} move check(s) failed`)
  process.exit(1)
}
console.log('\nAll move checks passed')
