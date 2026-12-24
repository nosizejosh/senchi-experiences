#!/usr/bin/env node
/**
 * Founding guests' invitations (#65, D315), against a running server, its
 * database and a stand-in Paystack (scripts/lib):
 *
 * - only a sys-admin with two-step sign-in makes one or turns it off;
 * - the offer can't be on without a first night, or ask for a review;
 * - the percent comes off the host's own rooms, never a partner's stop;
 * - only for arrivals in its weeks, for one booking each, and for no more
 *   stays in all than the settings say, two guests at once included;
 * - a booking keeps its terms when the settings change, and says what we ask;
 * - a payment after the hold ran out, with the stays gone, is refunded.
 *
 * Usage: node scripts/founding-check.mjs http://localhost:3000
 * Needs the same variables and seeds as scripts/quote-check.mjs. Removes
 * what it made. Refuses to run when NODE_ENV=production.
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
const same = (got, want, label) => check(JSON.stringify(got) === JSON.stringify(want), `${label} (${JSON.stringify(got)}${JSON.stringify(got) === JSON.stringify(want) ? '' : `, want ${JSON.stringify(want)}`})`)
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
const one = async (q, v) => (await db.query(q, v)).rows[0]
const admin = person(H)
const guest = person(H)
const RUN = randomUUID().slice(0, 6)
const ROOM = `test-founding-room-${RUN}`
const LODGE = `test-founding-lodge-${RUN}`
const BOAT = `test-founding-boat-${RUN}`
const THEME = 'stay-by-the-volta'
const REASON = `founding check ${RUN}`
const codes = new Set()
const eventKeys = []
const productIds = []
const invited = []
let saved
let adminId = null
let ip = 0
const from = () => `10.77.${Math.floor(++ip / 250)}.${ip % 250 + 1}`

const quote = (code, date, stops = [ROOM], nights = 2, guests = 2) => guest('POST', '/api/plan/quote', { theme: THEME, date, guests, nights, stops, code }, from())
async function book(code, date, stops = [ROOM], nights = 2) {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact: { name: 'Founding check guest', email: `founding-check-${++ip}@example.com` }, acceptTerms: true, theme: THEME, date, nights, guests: 2, stops, code }, from())
  if (r.json?.code) codes.add(r.json.code)
  return r
}
const view = async b => (await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`, undefined, from())).json
async function settings(change) {
  const s = (await admin('GET', '/api/admin/codes/settings')).json
  const next = structuredClone(s.settings)
  Object.assign(next.founding, change)
  return admin('PUT', '/api/admin/codes/settings', { settings: next, reason: REASON, basedOn: s.updatedAt })
}
const KEPT = 16_000 // the settings are kept 15 seconds in each server process

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  adminId = r.json?.user?.id ?? (await one(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).id
  const host = await one(`SELECT id FROM organization WHERE slug = 'senchi'`)
  const deal = await one(`SELECT id, partner_organization_id AS partner FROM partnership WHERE host_organization_id = $1 ORDER BY created_at LIMIT 1`, [host.id])
  saved = await one(`SELECT value FROM platform_setting WHERE key = 'codes'`)
  const make = async (slug, name, price, supplier, partnershipId, kind, basis) => {
    const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on, rate_is_estimate)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, 5000, $8, 6, 'instant', 'published', true, true, current_date, false) RETURNING id`, [host.id, supplier, partnershipId, slug, kind, name, basis, price])
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, 9, current_date)`, [host.id, id, kind === 'stay_night' ? '{14:00}' : '{10:00}'])
    productIds.push(id)
  }
  await make(ROOM, 'Founding check room', 70401, host.id, null, 'stay_night', 'night')
  await make(LODGE, 'Founding check lodge', 60000, deal.partner, deal.id, 'stay_night', 'night')
  await make(BOAT, 'Founding check boat', 25000, deal.partner, deal.id, 'experience', 'per_person')

  console.log('== who may invite')
  const anon = person(H)
  same([(await anon('GET', '/api/admin/founding-codes')).status, (await anon('POST', '/api/admin/founding-codes', { count: 1, reason: REASON })).status, (await anon('PATCH', '/api/admin/founding-codes/FOUNDABCDEF', { active: false, reason: REASON })).status], [401, 401, 401], 'signed out: refused')
  r = await admin('POST', '/api/admin/founding-codes', { count: 1, reason: REASON })
  check(r.status === 403 && /Two-step/i.test(r.text), `without two-step sign-in a sys-admin can't (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  r = await admin('POST', '/api/admin/founding-codes', { count: 1, reason: '' })
  check(r.status === 400, `not without a reason (${r.status})`)
  r = await admin('POST', '/api/admin/founding-codes', { count: 51, reason: REASON })
  check(r.status === 400, `not 51 at once (${r.status})`)
  r = await admin('POST', '/api/admin/founding-codes', { count: 6, reason: REASON })
  invited.push(...(r.json?.codes ?? []))
  check(r.status === 200 && invited.length === 6 && new Set(invited).size === 6 && invited.every(c => /^FOUND[0-9A-Z]{6}$/.test(c)), `six invitations made (${invited.join(' ')})`)
  const [first, second, third, fourth, off, late] = invited
  r = await admin('GET', '/api/admin/offer-codes')
  check(r.status === 200 && !r.text.includes(first), 'they are not in the offer codes list')
  r = await admin('PUT', `/api/admin/offer-codes/${first}`, { label: 'x', amounts: { [THEME]: 100000 }, minSpend: {}, maxUses: 99, startsOn: null, endsOn: null, active: true, reason: REASON })
  check(r.status >= 400 && (await one(`SELECT max_uses FROM promo_code WHERE code = $1`, [first])).max_uses === 1, `nor can the offer codes page change one (${r.status})`)
  r = await admin('PATCH', `/api/admin/founding-codes/${off}`, { active: false, reason: REASON })
  check(r.status === 200, `one turned off (${r.status})`)
  r = await admin('PATCH', '/api/admin/founding-codes/LAUNCH', { active: false, reason: REASON })
  check(r.status === 404, `only an invitation can be turned off here (${r.status})`)

  console.log('== the offer')
  const D = inDays(80)
  await settings({ enabled: false })
  await sleep(KEPT)
  r = await quote(first, D)
  same([r.json?.totalPesewas, r.json?.promo?.reason], [140802, 'unknown'], 'while it is off, a code does nothing')
  r = await settings({ enabled: true, startsOn: null })
  check(r.status === 422 && /founding\.startsOn/.test(r.text), `it can't be on without a first night (${r.status})`)
  r = await settings({ enabled: true, startsOn: inDays(75), asks: 'A five-star review on Google, please.' })
  check(r.status === 422 && /founding\.asks/.test(r.text), `nor ask for a review in return (${r.status})`)
  r = await settings({ enabled: true, startsOn: inDays(75), weeks: 2, percentOff: 25, maxStays: 2, hostIds: null, asks: 'A 10-minute call after your stay.' })
  check(r.status === 200, `on: 25% for two weeks, two stays (${r.status} ${r.json?.statusMessage ?? ''})`)
  await sleep(KEPT)

  console.log('== what it takes off')
  r = await quote(first, D)
  // 2 nights at 704.01 = 1,408.02; a quarter is 352.005, rounded down
  same([r.json?.discountPesewas, r.json?.totalPesewas, r.json?.promo?.applied, r.json?.promo?.asks], [35200, 105602, true, 'A 10-minute call after your stay.'], 'a quarter of the room, to the pesewa, and what we ask is said')
  r = await quote(first, D, [ROOM, BOAT])
  same([r.json?.discountPesewas, r.json?.totalPesewas], [35200, 155602], 'nothing off the boat trip beside it')
  r = await quote(first, D, [LODGE])
  same([r.json?.discountPesewas, r.json?.promo?.reason], [0, 'no_room'], 'nothing on a partner\'s room, and it says why')
  r = await quote(first, inDays(74))
  same([r.json?.discountPesewas, r.json?.promo?.reason], [0, 'other_dates'], `not before its first night (${r.json?.promo?.message})`)
  same([(await quote(first, inDays(75))).json?.promo?.applied, (await quote(first, inDays(88))).json?.promo?.applied, (await quote(first, inDays(89))).json?.promo?.applied], [true, true, false], 'from the first night to the last day of its weeks')
  r = await quote(off, D)
  same(r.json?.promo?.reason, 'unknown', 'one turned off does nothing')

  console.log('== one booking each, and the stays in all')
  r = await book(first, D)
  const a = r.json
  same([r.status, (await view(a)).totalPesewas], [201, 105602], `booked at the founding price (${r.text.slice(0, 80)})`)
  same((await view(a)).foundingAsks, 'A 10-minute call after your stay.', 'the booking says what we ask')
  r = await quote(first, inDays(82))
  same(r.json?.promo?.reason, 'used_up', 'the same invitation again: used')
  r = await admin('GET', '/api/admin/founding-codes')
  same([r.json?.codes.find(c => c.code === first)?.booking, r.json?.codes.find(c => c.code === second)?.booking], [a.code, null], 'the list says which booking used it')
  const both = await Promise.all([book(second, inDays(82)), book(third, inDays(84))])
  same(both.map(x => x.status).sort(), [201, 409], 'the last stay, two guests at once: one gets it')
  const won = both.find(x => x.status === 201).json
  r = await quote(fourth, D)
  same(r.json?.promo?.reason, 'used_up', 'and the offer is used up for everyone')

  console.log('== money')
  const pay = async (b, how) => {
    const c = (await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, from())).json
    if (how) await how()
    const id = paystack.state.nextId++
    paystack.state.charges.set(c.reference, { amount: c.amountPesewas, status: 'success', id })
    await notify(H, sk, 'charge.success', { id, reference: c.reference, amount: c.amountPesewas, currency: 'GHS', status: 'success' })
    eventKeys.push(`charge.success:${id}`)
    return handled(db, `charge.success:${id}`)
  }
  /** `swept`: the minute job has marked it; without, a payment can land first (#65) */
  const runOut = async (b, swept = true) => {
    await db.query(`UPDATE hold SET expires_at = now() - interval '1 minute' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])
    await db.query(`UPDATE booking SET hold_expires_at = now() - interval '1 minute', status = CASE WHEN $2 THEN 'expired' ELSE status END WHERE code = $1`, [b.code, swept])
  }
  let ev = await pay(a)
  check(/confirmed|paid/.test(ev?.note ?? ''), `the first is paid (${ev?.note})`)
  // The other lets its hold run out; the stay goes back, someone else takes it, and then the first payment lands
  ev = await pay(won, async () => {
    await runOut(won)
    const b = await book(late, inDays(86))
    check(b.status === 201, `its hold ran out, so another guest takes the last stay (${b.status} ${b.text.slice(0, 90)})`)
  })
  same([ev?.note?.includes('late_payment'), (await view(won)).status], [true, 'expired'], 'its late payment is refunded, not a third founding stay')
  r = await settings({ maxStays: 3 })
  await sleep(KEPT)
  const [again] = (await admin('POST', '/api/admin/founding-codes', { count: 1, reason: REASON })).json.codes
  invited.push(again)
  const slow = (await book(again, inDays(84))).json
  ev = await pay(slow, async () => {
    await runOut(slow, false)
    const b = await book(fourth, inDays(87))
    check(b.status === 201, `another hold just ran out: its stay is taken before the sweep (${b.status} ${b.text.slice(0, 90)})`)
  })
  check(ev?.note?.includes('late_payment'), `and its payment a moment later is refunded too (${ev?.note})`)
  r = await admin('GET', '/api/admin/founding-codes')
  same([r.json?.stays, r.json?.codes.find(c => c.code === again)?.booking], [3, null], 'three stays, and the invitation it gave back can be used or turned off')
  r = await settings({ percentOff: 10, asks: 'Nothing at all, thank you.' })
  check(r.status === 200, `the settings change (${r.status})`)
  await sleep(KEPT)
  const kept = await view(a)
  same([kept.totalPesewas, kept.foundingAsks], [105602, 'A 10-minute call after your stay.'], 'a booking keeps its price and what we asked')
  const log = await one(`SELECT count(*)::int AS n FROM setting_change WHERE reason = $1 AND key LIKE 'founding:%'`, [REASON])
  same(log.n, 3, 'making them, twice, and turning one off are in the history')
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
  await db.query(`DELETE FROM slot WHERE product_id = ANY($1)`, [productIds])
  await db.query(`DELETE FROM product WHERE id = ANY($1)`, [productIds])
  await db.query(`DELETE FROM promo_code WHERE code = ANY($1)`, [invited])
  await db.query(`DELETE FROM setting_change WHERE reason = $1`, [REASON])
  if (saved) await db.query(`UPDATE platform_setting SET value = $1 WHERE key = 'codes'`, [JSON.stringify(saved.value)])
  else await db.query(`DELETE FROM platform_setting WHERE key = 'codes'`)
  if (adminId) await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  await db.end()
  paystack.close()
}
if (failures.length) {
  console.error(`\n${failures.length} founding guest check(s) failed`)
  process.exit(1)
}
console.log('\nAll founding guest checks passed')
