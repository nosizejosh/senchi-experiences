#!/usr/bin/env node
/**
 * Weekday, weekend and peak rates for stays, end to end against a running
 * server and its database (#209, D313).
 *
 * - the back office saves a stay's rates; the server works out each guest
 *   price; rates that don't fit are refused, and staff without the role too;
 * - every way of asking a price agrees night by night: the Stays door, the
 *   planner's quote, the suggestions and the public API;
 * - a booking keeps its nights and what its partner is paid, and a later
 *   change of rates touches neither;
 * - moving the booking prices the new nights; the payout pays the exact sum;
 * - no net rate reaches a guest.
 *
 * Usage: node scripts/stay-rates-check.mjs http://localhost:3000
 * Needs the same variables and seeds as scripts/booking-check.mjs. Removes
 * what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { savePrice } from './lib/money-test.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}

const failures = []
const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) failures.push(label)
}
const same = (got, want, label) => check(JSON.stringify(got) === JSON.stringify(want), `${label} (got ${JSON.stringify(got)}${JSON.stringify(got) === JSON.stringify(want) ? '' : `, want ${JSON.stringify(want)}`})`)
let ip = 0
function person() {
  const jar = new Map()
  return async (method, path, body) => {
    const headers = { 'origin': H, 'x-forwarded-for': `10.44.0.${++ip}` }
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';')
      const i = pair.indexOf('=')
      if (pair.slice(i + 1)) jar.set(pair.slice(0, i), pair.slice(i + 1))
      else jar.delete(pair.slice(0, i))
    }
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* empty */ }
    return { status: res.status, text, json, message: json?.statusMessage ?? '' }
  }
}

const iso = d => d.toISOString().slice(0, 10)
const plus = (d, n) => iso(new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000))
// A Thursday about two months out, so the nights are known whatever day this runs
let THU = plus(iso(new Date()), 60)
while (new Date(`${THU}T00:00:00Z`).getUTCDay() !== 4) THU = plus(THU, 1)
const PEAK = plus(THU, 28) // a later Thursday: peak from Friday to Sunday
const tag = randomUUID().slice(0, 6)
const OWN = `test-rates-own-${tag}`
const LODGE = `test-rates-lodge-${tag}`
const contact = { name: 'Rates check guest', phone: '024 000 0044' }

const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const one = async (q, v) => (await db.query(q, v)).rows[0]
const ids = []
let twoStepWas = null
const adminEmail = adminEmails.split(',')[0].trim()
const twoStep = on => db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmail, on])
try {
  const host = await one(`SELECT o.id, o.slug FROM organization o JOIN product p ON p.organization_id = o.id WHERE p.slug = 'senchi-f2' LIMIT 1`)
  const deal = await one(`SELECT id, partner_organization_id AS partner FROM partnership WHERE host_organization_id = $1 AND rate_basis = 'net_rate' ORDER BY created_at LIMIT 1`, [host.id])
  if (!host || !deal) throw new Error('Seed the catalogue first')
  const make = async (slug, supplier, partnershipId, mode) => {
    const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, markup_percent, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on, rate_is_estimate, stay_fit)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'stay_night', $5, 'night', 60000, 15, 70400, 2, $6, 'published', true, true, current_date, false, '{"suits":["stay-by-the-volta"]}') RETURNING id`, [host.id, supplier, partnershipId, slug, `Rates check ${slug.includes('own') ? 'flat' : 'lodge'}`, mode])
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{14:00}', 1, current_date)`, [host.id, id])
    ids.push(id)
    return id
  }
  const ownId = await make(OWN, host.id, null, 'instant')
  const lodgeId = await make(LODGE, deal.partner, deal.id, 'instant')

  const guest = person()
  const admin = person()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await one(`SELECT two_factor_enabled AS on FROM "user" WHERE email = $1`, [adminEmail])).on
  await twoStep(true)
  const path = id => `/api/host/${host.slug}/products/${id}`
  const rates = { weekendRatePesewas: 75000, peakRatePesewas: 95000, weekendNights: [6, 5], peakDates: [{ from: plus(PEAK, 1), to: plus(PEAK, 3), name: 'Check weekend' }], peakMinNights: null }

  console.log('== the back office sets the rates; the server works out the prices')
  r = await guest('PATCH', path(ownId), rates)
  check(r.status === 401, `signed out: refused (got ${r.status})`)
  r = await savePrice(admin, path(ownId), { ...rates, weekendGuestPricePesewas: 1, peakGuestPricePesewas: 1 })
  same([r.status, r.json?.guestPricePesewas, r.json?.weekendGuestPricePesewas, r.json?.peakGuestPricePesewas], [200, 70400, 88000, 111500], 'saved: 704, 880 and 1,115, never a price from the request')
  r = await savePrice(admin, path(lodgeId), rates)
  check(r.status === 200, `the partner's stay too (got ${r.status} ${r.message})`)
  const audit = await one(`SELECT details FROM audit_log WHERE action = 'product.update' AND target_id = $1 ORDER BY created_at DESC LIMIT 1`, [ownId])
  check(JSON.parse(audit.details).change?.some(c => c.field === 'weekendRatePesewas' && c.before === null && c.after === 75000), 'the audit log has the rate before and after')
  for (const [body, words, label] of [
    [{ weekendRatePesewas: 50000 }, /below the weekday/, 'a weekend rate below the weekday rate'],
    [{ netRatePesewas: 90000 }, /below the weekday/, 'a weekday rate raised above the weekend rate'],
    [{ peakDates: [] }, /dates/, 'a peak rate with no dates'],
    [{ peakDates: [{ from: PEAK, to: PEAK, name: 'A' }] }, /[Nn]ame/, 'peak dates with no real name'],
    [{ weekendNights: [0, 1, 2, 3, 4, 5, 6] }, /weekend nights/, 'every night a weekend night'],
    [{ priceBasis: 'group', weekendRatePesewas: 75000 }, /priced by the night/, 'weekend rates on something not sold by the night']
  ]) {
    r = await admin('PATCH', path(ownId), body)
    check([400, 422].includes(r.status) && words.test(r.message), `refused: ${label} (got ${r.status} ${r.message})`)
  }

  console.log('== every price agrees, night by night')
  const nights = [{ rate: 'weekday', nights: 1, unitPricePesewas: 70400 }, { rate: 'weekend', nights: 2, unitPricePesewas: 88000 }]
  r = await guest('GET', `/api/stays?date=${THU}&nights=3&guests=2`)
  const door = r.json?.stays.find(s => s.slug === OWN)
  same([door?.amountPesewas, door?.nightRates, door?.priceFrom, door?.guestPricePesewas], [246400, nights, true, 70400], 'the Stays door: Thursday to Sunday GH₵2,464, "from" GH₵704')
  const ask = (date, n, slug = OWN) => ({ theme: 'stay-by-the-volta', date, guests: 2, nights: n, stops: [slug] })
  r = await guest('POST', '/api/plan/quote', ask(THU, 3))
  same([r.json?.lines[0].unitPricePesewas, r.json?.lines[0].nightRates, r.json?.totalPesewas], [null, nights, 246400], 'the planner\'s quote')
  r = await guest('GET', `/api/v1/availability?product=${OWN}&date=${THU}&guests=2&nights=3`)
  same([r.json?.days[0].amountPesewas, r.json?.days[0].nightRates], [246400, nights], 'the public API')
  r = await guest('POST', '/api/plan/quote', ask(PEAK, 4))
  same([r.json?.totalPesewas, r.json?.lines[0].nightRates.map(g => [g.rate, g.nights])], [70400 + 3 * 111500, [['weekday', 1], ['peak', 3]]], 'peak wins over the weekend, first and last night included')
  r = await guest('GET', `/api/stays/suggest?date=${THU}&nights=3&guests=2&occasion=stay-by-the-volta`)
  const pick = r.json?.options.find(o => o.key === OWN)
  const listed = r.json?.options.map(o => o.key).join(', ')
  check(!!pick, `this stay is suggested (${listed})`)
  same(pick?.totalPesewas, 246400, 'the suggestion')
  await admin('PATCH', path(ownId), { peakMinNights: 2 })
  r = await guest('POST', '/api/plan/quote', ask(plus(PEAK, 1), 1))
  same([r.json?.bookable, r.json?.lines[0].availability, r.json?.lines[0].note], [false, 'too_short', 'At least 2 nights for Check weekend'], 'fewest nights at peak')

  console.log('== what a guest can read')
  r = await guest('GET', `/api/experiences/${LODGE}`)
  same([r.json?.priceFrom, r.json?.rates?.weekendPricePesewas, r.json?.rates?.peakPricePesewas], [true, 88000, 111500], 'the stay\'s page has each guest price')
  check(!/60000|75000|95000|RatePesewas|netRate|markup/.test(r.text), 'and no partner rate')
  r = await guest('GET', `/stays/${LODGE}`)
  check(r.status === 200 && /What a night costs/.test(r.text) && /GH₵880/.test(r.text) && /GH₵1,115/.test(r.text) && /from GH₵704 a night/.test(r.text) && !/75000|95000/.test(r.text), `the page lists the rates (got ${r.status})`)
  check(/"AggregateOffer"/.test(r.text) && /"lowPrice":"704.00","highPrice":"1115.00"/.test(r.text), 'search engines get the lowest and highest price')

  console.log('== a booking keeps its nights and its partner\'s pay')
  r = await admin('POST', '/api/bookings', { ...ask(THU, 3, LODGE), idempotencyKey: randomUUID(), contact, acceptTerms: true })
  check(r.status === 201 && r.json?.totalPesewas === 246400, `booked at GH₵2,464 (got ${r.status} ${r.json?.totalPesewas} ${r.message})`)
  const code = r.json?.code
  same(r.json?.lines[0].nightRates, nights, 'the booking page has the nights')
  const line = () => one(`SELECT l.id, l.units, l.unit_price_pesewas AS price, l.amount_pesewas AS amount, l.night_rates AS nights, l.unit_net_pesewas AS unit_net, l.net_pesewas AS net FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [code])
  let l = await line()
  same([l.units, l.price, l.amount, l.unit_net, l.net], [3, null, 246400, 70000, 210000], 'the partner is owed 600 + 750 + 750 = GH₵2,100, copied at booking')
  await savePrice(admin, path(lodgeId), { weekendRatePesewas: 80000 })
  l = await line()
  same([l.amount, l.net], [246400, 210000], 'a later change of rates leaves the booking alone')
  await savePrice(admin, path(lodgeId), { weekendRatePesewas: 75000 })

  console.log('== moved to other nights, then paid out')
  await db.query(`UPDATE hold SET status = 'converted' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [code])
  await db.query(`UPDATE slot s SET held = 0, booked = 1 WHERE id IN (SELECT slot_id FROM hold WHERE booking_id = (SELECT id FROM booking WHERE code = $1))`, [code])
  await db.query(`UPDATE booking SET status = 'confirmed' WHERE code = $1`, [code])
  r = await admin('POST', `/api/host/${host.slug}/bookings/${code}/move`, { date: plus(THU, 3), reason: 'Rates check: Sunday to Wednesday', partnersAgreed: true })
  l = await line()
  same([r.status, l.amount, l.price, l.nights], [200, 211200, 70400, null], 'Sunday to Wednesday is three weekday nights: GH₵2,112')
  same([l.unit_net, l.net], [60000, null], 'the partner is paid for those nights too: three at GH₵600 (#835, D364)')
  const list = await one(`SELECT payout.id FROM payout WHERE organization_id = $1 AND partner_organization_id = $2 AND status = 'owed' LIMIT 1`, [host.id, deal.partner])
  await db.query(`UPDATE booking SET on_date = current_date - 5, status = 'completed' WHERE code = $1`, [code])
  await db.query(`UPDATE booking_line SET on_date = current_date - 14 WHERE id = $1`, [l.id])
  r = await admin('POST', `/api/host/${host.slug}/payouts/build`, {})
  const item = await one(`SELECT i.amount_pesewas AS amount, i.units, i.payout_id FROM payout_item i WHERE i.booking_line_id = $1`, [l.id])
  same([r.status, item?.amount], [200, 180000], 'the payout pays GH₵1,800 exactly')
  if (item) {
    await db.query(`DELETE FROM payout_item WHERE booking_line_id = $1`, [l.id])
    if (!list) await db.query(`DELETE FROM payout WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM payout_item WHERE payout_id = $1)`, [item.payout_id])
    else await db.query(`UPDATE payout SET amount_pesewas = (SELECT coalesce(sum(amount_pesewas), 0) FROM payout_item WHERE payout_id = $1) WHERE id = $1`, [list.id])
  }
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  if (twoStepWas !== null) await twoStep(twoStepWas)
  await db.query(`DELETE FROM booking WHERE contact_name = $1`, [contact.name])
  for (const id of ids) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [id])
    await db.query(`DELETE FROM setting_change WHERE key = $1`, [`product.price@${id}`])
    await db.query(`DELETE FROM product WHERE id = $1`, [id])
  }
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} stay rates check(s) failed`)
  process.exit(1)
}
console.log('\nAll stay rates checks passed')
