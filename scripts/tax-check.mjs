#!/usr/bin/env node
/**
 * Taxes as settings (#549, D215, D216), against a running server, its
 * database and a stand-in Paystack (scripts/lib):
 *
 * - System → Taxes: signed out 401, a host owner 403; saving needs two-step
 *   sign-in, a reason, values in bounds (VAT needs the TIN) and the version
 *   read; the history keeps the change;
 * - all off at first: a quote carries no tax and its total doesn't move;
 * - on: the same GH₵500 day is still GH₵500, split into VAT, NHIL, GETFund,
 *   the tourism levy and the amount before taxes, the parts adding up; an
 *   agent's /api/v1 quote carries the same lines;
 * - a booking copies the terms and the breakdown; the booking page and the
 *   staff view itemise it; a later rate change leaves it alone; a move at a
 *   new price works them out again;
 * - what guests see follows the settings: a hidden tax becomes "includes
 *   taxes and levies", a hidden breakdown shows no lines;
 * - the Kept figures take each payment's share of taxes out;
 * - withholding: a payout shows what's due, what's withheld and what to pay,
 *   and Mark paid checks against what's left to pay; one threshold counts a
 *   partner's payouts and its affiliate earnings together (#568, D225);
 * - a gift card taxed at the sale: the buy page gets the rates, not the settings;
 * - withheld for GRA (#555): by month and payee, sys-admins only, a CSV with no guest or booking;
 * - a host's pricing page: the margin after taxes, with the taxes listed.
 *
 * Expected amounts were worked out by running layers/catalogue/shared/utils/tax.ts.
 * Usage: node scripts/tax-check.mjs http://localhost:3000. Puts the settings
 * back and removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person } from './lib/money-test.mjs'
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
const owner = person(H)
const anon = person(H)
const suffix = randomUUID().slice(0, 6)
const STOP = `test-tax-stop-${suffix}`
const codes = new Set()
const eventKeys = []
const userIds = []
let productId = null
let affiliateId = null
let personAffId = null
let partnerId = null
let linkAffId = null
let handAffId = null
let partnershipId = null
let twoFactorUser = null
let saved
let ip = 0
const started = new Date()
const sleep = ms => new Promise(r => setTimeout(r, ms))
const day = d => new Date(d).toISOString().slice(0, 10)
const plus = (date, n) => day(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000)
const today = day(Date.now())
const monday = plus(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
const delivered = plus(monday, -3)

const quote = () => anon('POST', '/api/plan/quote', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [STOP] }, `10.90.0.${++ip}`)
async function book() {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Kwame Tax-check', phone: '024 555 0301' }, acceptTerms: true }, `10.91.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r
}
async function pay(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.92.0.${++ip}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  return c.json
}
async function settings() {
  return (await admin('GET', '/api/admin/taxes')).json
}
async function save(change, reason = 'tax check') {
  const s = await settings()
  const next = structuredClone(s.settings)
  change(next)
  const r = await admin('PUT', '/api/admin/taxes', { settings: next, reason, basedOn: s.updatedAt })
  await sleep(16_000) // each server process keeps the settings 15 seconds
  return r
}
const sum = xs => xs.reduce((n, x) => n + x, 0)

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  saved = (await db.query(`SELECT value FROM platform_setting WHERE key = 'taxes'`)).rows[0]?.value ?? null
  if (saved) {
    await db.query(`DELETE FROM platform_setting WHERE key = 'taxes'`)
    await sleep(16_000)
  }
  partnerId = randomUUID()
  partnershipId = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_partner) VALUES ($1, $2, $3, true)`, [partnerId, `Tax check partner ${suffix}`, `test-tax-partner-${suffix}`])
  await db.query(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES ($1, $2, $3, 'net_rate')`, [partnershipId, host, partnerId])
  // An experience at 250.00 a person, the partner paid 200.00
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Tax check boat', 'per_person', 20000, 25000, 'instant', 'published', true, true, current_date) RETURNING id`,
  [host, partnerId, partnershipId, STOP])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 60, current_date)`, [host, productId])

  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const adminId = (await db.query(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).rows[0].id
  const email = `tax-owner-${suffix}@example.com`
  const password = `Tx-${suffix}-Passw0rd!`
  r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: 'Tax check owner', role: 'user' })
  const ownerId = (await db.query(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).rows[0].id
  userIds.push(ownerId)
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'owner', now())`, [randomUUID(), host, ownerId])
  r = await owner('POST', '/api/auth/sign-in/email', { email, password }, '10.93.0.1')
  if (r.status !== 200) throw new Error(`owner sign-in returned ${r.status}`)

  console.log('== who may see and change System → Taxes')
  for (const [m, body] of [['GET'], ['PUT', { settings: {}, reason: 'nope', basedOn: null }]]) {
    const a = await anon(m, '/api/admin/taxes', body)
    const o = await owner(m, '/api/admin/taxes', body)
    check(a.status === 401 && o.status === 403, `${m} /api/admin/taxes: signed out 401, a host owner 403 (got ${a.status}, ${o.status})`)
  }
  let s = await settings()
  check(Object.values(s.settings.lines).every(l => !l.on) && !s.settings.withholding.on && s.settings.lines.vat.rateBp === 1500, 'a sys-admin reads them: all off, VAT at 15%')
  r = await admin('PUT', '/api/admin/taxes', { settings: { ...s.settings, lines: { ...s.settings.lines, vat: { ...s.settings.lines.vat, on: true } } }, reason: 'tax check', basedOn: s.updatedAt })
  check(r.status === 403, `without two-step sign-in a sys-admin can't save (got ${r.status})`)
  twoFactorUser = adminId
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])

  console.log('== all off: the quote carries no tax')
  r = await quote()
  check(r.status === 200 && r.json.totalPesewas === 50000 && r.json.taxes === null, `2 people at 250.00: 500.00, no tax lines (${r.json?.totalPesewas}, ${JSON.stringify(r.json?.taxes)})`)
  r = await owner('GET', `/api/host/senchi/products/${productId}`)
  const marginOff = r.json?.margin
  check(r.status === 200 && Array.isArray(r.json.taxes) && r.json.taxes.length === 0, `the pricing page: no taxes on an experience (${JSON.stringify(r.json?.taxes)})`)

  console.log('== switching them on: refused without the TIN, then saved with a reason')
  r = await admin('PUT', '/api/admin/taxes', { settings: { ...s.settings, lines: { ...s.settings.lines, vat: { ...s.settings.lines.vat, on: true } } }, reason: 'tax check', basedOn: s.updatedAt })
  check(r.status === 422 && r.text.includes('vatNumber'), `VAT on without a TIN is refused (got ${r.status})`)
  r = await admin('PUT', '/api/admin/taxes', { settings: s.settings, reason: '', basedOn: s.updatedAt })
  check(r.status === 400, `a save needs a reason (got ${r.status})`)
  r = await save((x) => {
    for (const k of ['vat', 'nhil', 'getfund', 'tourism']) x.lines[k].on = true
    x.vatNumber = 'C0012345678'
    x.withholding.on = true
    x.withholding.thresholdPesewas = 0
  })
  check(r.status === 200 && r.json.changes.length >= 6, `saved (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('PUT', '/api/admin/taxes', { settings: s.settings, reason: 'stale', basedOn: s.updatedAt })
  check(r.status === 409, `a save based on an older version is refused (got ${r.status})`)
  s = await settings()
  check(s.history[0]?.reason === 'tax check' && s.history[0].changes.some(c => c.field === 'lines.vat.on'), 'the history keeps the change and why')

  console.log('== on: the same price, split')
  r = await quote()
  const lines = r.json?.taxes?.lines ?? []
  check(r.json?.totalPesewas === 50000, `still 500.00 (${r.json?.totalPesewas})`)
  check(JSON.stringify(lines.map(l => [l.label, l.rateBp, l.amountPesewas])) === JSON.stringify([['VAT', 1500, 6198], ['NHIL', 250, 1033], ['GETFund levy', 250, 1033], ['Tourism levy', 100, 413]]) && r.json.taxes.more === false, `includes VAT 61.98, NHIL 10.33, GETFund 10.33, tourism levy 4.13 (${JSON.stringify(lines)})`)
  r = await anon('POST', '/api/v1/quotes', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [STOP] }, `10.90.1.${++ip}`)
  check(r.status === 200 && r.json?.totalPesewas === 50000 && JSON.stringify(r.json.taxes?.lines?.map(l => l.amountPesewas)) === '[6198,1033,1033,413]', `an agent's quote (/api/v1) carries the same lines (${r.status} ${JSON.stringify(r.json?.taxes)})`)
  r = await owner('GET', `/api/host/senchi/products/${productId}`)
  check(r.json?.taxes?.length === 4 && r.json.margin < marginOff, `the pricing page: four taxes on it, and the margin after them is lower (${marginOff} → ${r.json?.margin})`)

  console.log('== a booking copies the terms and the breakdown; bills itemise it')
  r = await book()
  const b = r.json
  let row = (await db.query(`SELECT tax_terms, tax_breakdown FROM booking WHERE code = $1`, [b.code])).rows[0]
  const bd = row.tax_breakdown
  check(r.status === 201 && bd.totalPesewas === 50000 && bd.netPesewas === 41323 && bd.netPesewas + sum(bd.taxes.map(t => t.amountPesewas)) === 50000 && row.tax_terms.lines.vat.on === true, `kept: 500.00 = 413.23 before taxes + 86.77 of taxes (${bd.netPesewas})`)
  let view = await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)
  check(view.json?.taxes?.lines?.length === 4 && view.json.taxes.lines[0].amountPesewas === 6198, 'the booking page itemises them')
  const staff = await owner('GET', `/api/host/senchi/bookings/${b.code}`)
  check(staff.json?.staffTaxes?.netPesewas === 41323 && staff.json.staffTaxes.taxes.length === 4, 'the staff booking shows every tax and the amount before them')
  await save((x) => { x.lines.vat.rateBp = 1000 })
  row = (await db.query(`SELECT tax_breakdown FROM booking WHERE code = $1`, [b.code])).rows[0]
  r = await quote()
  check(row.tax_breakdown.taxes[0].amountPesewas === 6198 && r.json.taxes.lines[0].amountPesewas === 4310, `VAT to 10%: the booking keeps 61.98, a new quote has 43.10 (${r.json?.taxes?.lines?.[0]?.amountPesewas})`)
  await save((x) => { x.lines.vat.rateBp = 1500 })

  console.log('== what guests see is a setting')
  await save((x) => { x.show.lines.tourism = false })
  r = await quote()
  check(r.json.taxes.more === true && !r.json.taxes.lines.some(l => l.label === 'Tourism levy') && r.json.taxes.lines.length === 3, 'the tourism levy hidden: three lines and "other taxes and levies"')
  view = await admin('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)
  check(view.json.taxes.more === true && view.json.taxes.lines.length === 3, 'the booking page too')
  await save((x) => { x.show.breakdown = false })
  r = await quote()
  check(JSON.stringify(r.json.taxes) === JSON.stringify({ lines: [], more: true }), `the breakdown hidden: no lines, "includes taxes and levies" (${JSON.stringify(r.json.taxes)})`)
  check((await db.query(`SELECT tax_breakdown FROM booking WHERE code = $1`, [b.code])).rows[0].tax_breakdown.taxes.length === 4, 'hiding changes nothing the booking owes')
  await save((x) => { x.show.breakdown = true; x.show.lines.tourism = true })

  console.log('== a booking whose total changes gets its taxes worked out again')
  const month = today.slice(0, 7)
  const taxesInMonth = async () => ((await owner('GET', `/api/host/senchi/reports/monthly?from=${month}&to=${month}`)).json?.rows ?? []).find?.(x => x.theme === 'anniversary-or-birthday')?.taxesPesewas ?? 0
  const before = await taxesInMonth()
  const b2 = (await book()).json
  await pay(b2)
  await db.query(`UPDATE product SET guest_price_pesewas = 30000 WHERE id = $1`, [productId])
  r = await owner('POST', `/api/host/senchi/bookings/${b2.code}/move`, { date: inDays(31), reason: 'tax check move', keepPrice: false, partnersAgreed: true })
  row = (await db.query(`SELECT tax_breakdown FROM booking WHERE code = $1`, [b2.code])).rows[0]
  check(r.status === 200 && row.tax_breakdown.totalPesewas === 60000 && JSON.stringify(row.tax_breakdown.taxes.map(t => t.amountPesewas)) === '[7438,1240,1240,496]', `moved at today's 300.00 a person: 600.00, VAT 74.38, NHIL 12.40, GETFund 12.40, tourism levy 4.96 (${r.status} ${r.json?.statusMessage ?? ''} ${JSON.stringify(row.tax_breakdown.taxes.map(t => t.amountPesewas))})`)
  await db.query(`UPDATE product SET guest_price_pesewas = 25000 WHERE id = $1`, [productId])

  console.log('== the Kept figures take out each payment\'s share of taxes')
  const deposit = await pay(b)
  const added = (await taxesInMonth()) - before
  // b's 150.00 of 500.00 carries 150 × 86.77 / 500 = 26.03; the moved b2's 150.00 of 600.00 carries 150 × 104.14 / 600 = 26.04 (rounded half up)
  check(deposit.amountPesewas === 15000 && added === 5207, `the month's taxes grow by exactly 26.03 + 26.04 = 52.07 (${added})`)
  r = await owner('GET', `/api/host/senchi/reports/monthly?from=${month}&to=${month}&format=csv`)
  check(r.text.split('\r\n')[0].endsWith(',taxes_ghs,affiliates_owed_ghs,affiliates_paid_ghs,by_bank_transfer_ghs,host_owed_ghs,host_paid_ghs,commission_ghs,subscription_ghs,by_gift_card_ghs'), 'the CSV has a taxes column, then the affiliates\' two (D264), bank transfers (D319), the host\'s two and what it was charged last (D328, D329)')

  console.log('== withholding on a payout: due, withheld, to pay')
  await pay(b)
  await db.query(`UPDATE booking SET on_date = $2 WHERE code = $1`, [b.code, delivered])
  await db.query(`UPDATE booking_line SET on_date = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code, delivered])
  r = await admin('POST', '/api/host/senchi/payouts/build')
  const po = (await db.query(`SELECT * FROM payout WHERE partner_organization_id = $1 AND status = 'owed'`, [partnerId])).rows[0]
  check(r.status === 200 && po?.amount_pesewas === 40000 && po.withheld_pesewas === 3000 && po.wht_rate_bp === 750, `2 × 200.00 due, 7.5% withheld: 30.00 (${po?.amount_pesewas}, ${po?.withheld_pesewas})`)
  r = await admin('GET', '/api/host/senchi/payouts')
  const listed = r.json?.payouts?.find(p => p.id === po?.id)
  check(listed?.withheldPesewas === 3000 && listed.whtRateBp === 750, 'the list shows it')
  // A change of settings reaches an owed payout at the next build, even with no new stops on it
  await save((x) => { x.withholding.partners[partnerId] = 'exempt' })
  await admin('POST', '/api/host/senchi/payouts/build')
  let again = (await db.query(`SELECT withheld_pesewas, wht_kind FROM payout WHERE id = $1`, [po.id])).rows[0]
  check(again?.withheld_pesewas === 0 && again.wht_kind === 'exempt', `the partner marked exempt: rebuilt, nothing withheld (${JSON.stringify(again)})`)
  await save((x) => { delete x.withholding.partners[partnerId] })
  await admin('POST', '/api/host/senchi/payouts/build')
  again = (await db.query(`SELECT withheld_pesewas FROM payout WHERE id = $1`, [po.id])).rows[0]
  check(again?.withheld_pesewas === 3000, `back to services: 30.00 withheld again (${again?.withheld_pesewas})`)
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'momo-tax-check', expectPesewas: 40000 })
  check(r.status === 409, `Mark paid for the full 400.00 is refused: 370.00 is what's sent (got ${r.status})`)
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'momo-tax-check', expectPesewas: 37000 })
  check(r.status === 200, `Mark paid for 370.00 (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  const st = await admin('GET', `/api/host/senchi/payouts/statement?partner=${partnerId}&month=${delivered.slice(0, 7)}&format=csv`)
  check(st.status === 200 && /,withholding tax,7\.5%,due 400\.00,,,,'-30\.00,,paid,,,sent 370\.00/.test(st.text), `the statement itemises it: due 400.00, 7.5% withheld 30.00, sent 370.00 (${st.text.split('\n').find(l => l.includes('withholding')) ?? st.status})`)

  console.log('== one threshold for a partner that is also an affiliate (#568, D225)')
  // The partner has 400.00 paid this year; at a GH₵1,000 threshold another 400.00 is under it (800.00)...
  await save((x) => { x.withholding.thresholdPesewas = 100000 })
  const b3 = (await book()).json
  await pay(b3)
  await db.query(`UPDATE booking SET on_date = $2 WHERE code = $1`, [b3.code, delivered])
  await db.query(`UPDATE booking_line SET on_date = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b3.code, delivered])
  await admin('POST', '/api/host/senchi/payouts/build')
  const po2 = (await db.query(`SELECT * FROM payout WHERE partner_organization_id = $1 AND status = 'owed'`, [partnerId])).rows[0]
  check(po2?.amount_pesewas === 40000 && po2.withheld_pesewas === 0, `400.00 paid + 400.00 due is under GH₵1,000: nothing withheld (${po2?.withheld_pesewas})`)
  // ...until its affiliate earnings this year count too: paying the affiliate 500.00 (900.00 in the year, under it)
  // takes the partner's year past GH₵1,000 with the 400.00 owed, and the owed payout follows at once, before any build
  affiliateId = (await db.query(`INSERT INTO affiliate (id, slug, name, partner_organization_id) VALUES (gen_random_uuid(), $1, 'Tax check affiliate', $2) RETURNING id`, [`tax-aff-${suffix}`, partnerId])).rows[0].id
  const b3id = (await db.query(`SELECT id FROM booking WHERE code = $1`, [b3.code])).rows[0].id
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, status) VALUES (gen_random_uuid(), $1, $2, $3, $4, 50000, 50000, 'owed')`, [affiliateId, b3id, b3.code, today])
  r = await admin('POST', `/api/admin/affiliates/${affiliateId}/paid`, { reference: 'momo-aff', confirm: true, expectPesewas: 50000 })
  check(r.status === 200 && r.json?.withheld === 0, `the affiliate's 500.00: with the partner's 400.00 paid it's 900.00, under GH₵1,000, nothing withheld (got ${r.status} ${r.json?.withheld ?? r.json?.statusMessage})`)
  again = (await db.query(`SELECT withheld_pesewas FROM payout WHERE id = $1`, [po2.id])).rows[0]
  check(again?.withheld_pesewas === 3000, `the partner's owed 400.00 passes it now (900.00 + 400.00): 30.00 withheld at once, no build needed (${again?.withheld_pesewas})`)
  r = await admin('POST', `/api/host/senchi/payouts/${po2.id}/paid`, { reference: 'momo-tax-check-2', expectPesewas: 40000 })
  check(r.status === 409, `so paying the old 400.00 is refused: 370.00 is what's sent now (got ${r.status})`)
  // And the other way: the affiliate's next earnings count the partner's paid payouts
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, status) VALUES (gen_random_uuid(), $1, (SELECT id FROM booking WHERE code = $2), $2, $3, 20000, 20000, 'owed')`, [affiliateId, b.code, today])
  r = await admin('GET', '/api/admin/affiliates')
  const aff = (r.json?.affiliates ?? r.json)?.find?.(a => a.id === affiliateId)
  check(aff?.whtRateBp === 750 && aff.toSendPesewas === 18500, `its owed 200.00 counts the partner's 400.00 of payouts too (900.00 + 200.00 passes GH₵1,000): 7.5% withheld, 185.00 to send (${aff?.whtRateBp}, ${aff?.toSendPesewas})`)
  r = await admin('POST', `/api/admin/affiliates/${affiliateId}/paid`, { reference: 'momo-aff-2', confirm: true, expectPesewas: 18500 })
  check(r.status === 200 && r.json?.withheld === 1500 && r.json.sent === 18500, `Mark paid withholds the same: 15.00 withheld, 185.00 sent (got ${r.status} ${JSON.stringify(r.json)})`)

  console.log('== withheld for GRA, by month and payee (#555)')
  const wm = today.slice(0, 7)
  const [wy, wmo] = wm.split('-').map(Number)
  const remit = wmo === 12 ? `${wy + 1}-01-15` : `${wy}-${String(wmo + 1).padStart(2, '0')}-15`
  r = await anon('GET', `/api/admin/withheld?from=${wm}&to=${wm}`)
  const o = await owner('GET', `/api/admin/withheld?from=${wm}&to=${wm}`)
  check(r.status === 401 && o.status === 403, `signed out 401, a host owner 403 (got ${r.status}, ${o.status})`)
  r = await admin('GET', `/api/admin/withheld?from=${wm}&to=${wm}`)
  const mine = r.json?.months?.[0]?.payees?.find(p => p.payee === `Tax check partner ${suffix}`)
  check(r.status === 200 && r.json.months[0].remitBy === remit, `this month is remitted by the 15th of the next, ${remit} (${r.json?.months?.[0]?.remitBy})`)
  check(mine?.payeeKind === 'partner' && mine.payments === 2 && mine.duePesewas === 60000 && mine.withheldPesewas === 4500 && JSON.stringify(mine.ratesBp) === '[750]', `the partner is one payee: its 400.00 payout and its 200.00 affiliate payment (the 500.00 one had nothing withheld), 600.00 withheld on, 45.00 at 7.5% (${JSON.stringify(mine)})`)
  check(!r.json.months[0].payees.some(p => p.payeeId === affiliateId), 'its affiliate earnings are not a second payee')
  r = await admin('GET', `/api/admin/withheld?from=${wm}&to=${wm}&format=csv`)
  check(r.status === 200 && r.text.includes(`Tax check partner ${suffix},,partner,2,600.00,7.5%,45.00`) && !r.text.includes('Kwame') && ![...codes].some(c => r.text.includes(c)), `the CSV has the payee and amounts, never the guest or a booking (${r.text.split('\n').find(l => l.includes(suffix))?.trim()})`)
  r = await admin('GET', '/api/admin/withheld?from=2027-01&to=2025-01')
  check(r.status === 400, `a range backwards is refused (got ${r.status})`)

  console.log('== each payee\'s TIN for the return (#606, D257)')
  check(mine?.tin === null, 'no TIN yet: the list says so')
  r = await anon('PUT', '/api/admin/payees/tin', { kind: 'partner', id: mine.payeeId, tin: 'C0012345678' })
  check(r.status === 401, `signed out, refused (got ${r.status})`)
  r = await owner('PUT', '/api/admin/payees/tin', { kind: 'partner', id: mine.payeeId, tin: 'C0012345678' })
  check(r.status === 403, `a host's owner can't set it (got ${r.status})`)
  r = await admin('PUT', '/api/admin/payees/tin', { kind: 'partner', id: mine.payeeId, tin: 'TIN 123' })
  check(r.status === 422, `something that isn't a TIN or a Ghana Card PIN is refused (got ${r.status})`)
  r = await admin('PUT', '/api/admin/payees/tin', { kind: 'affiliate', id: affiliateId, tin: 'GHA-123456789-0' })
  check(r.status === 409, `an affiliate that is a partner organisation uses the organisation's (got ${r.status})`)
  r = await admin('PUT', '/api/admin/payees/tin', { kind: 'partner', id: mine.payeeId, tin: 'c001 234 5678' })
  check(r.status === 200 && r.json?.tin === 'C0012345678', `set, tidied to C0012345678 (got ${r.status} ${r.json?.tin})`)
  r = await admin('GET', `/api/admin/withheld?from=${wm}&to=${wm}`)
  check(r.json?.months?.[0]?.payees?.find(p => p.payeeId === mine.payeeId)?.tin === 'C0012345678', 'the list shows it')
  r = await admin('GET', `/api/admin/withheld?from=${wm}&to=${wm}&format=csv`)
  check(r.text.includes(`Tax check partner ${suffix},C0012345678,partner,2,600.00,7.5%,45.00`), `the CSV carries it after the payee (${r.text.split('\n').find(l => l.includes(suffix))?.trim()})`)
  const tinAudit = (await db.query(`SELECT details FROM audit_log WHERE action = 'payee.tin_set' AND target_id = $1`, [mine.payeeId])).rows
  check(tinAudit.length === 1 && !tinAudit[0].details.includes('0012345678'), 'audited without the number')
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  r = await admin('PUT', '/api/admin/payees/tin', { kind: 'partner', id: mine.payeeId, tin: null })
  check(r.status === 403, `not without two-step sign-in (got ${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])

  console.log('== an affiliate who is a person, paid on the payout list: the individuals\' rate, counted once (#533, D228)')
  const prevEnd2 = new Date(Date.parse(`${today.slice(0, 7)}-01T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
  personAffId = (await db.query(`INSERT INTO affiliate (id, slug, name) VALUES (gen_random_uuid(), $1, $2) RETURNING id`, [`tax-person-${suffix}`, `Tax check person ${suffix}`])).rows[0].id
  r = await admin('PUT', '/api/admin/payees/tin', { kind: 'affiliate', id: personAffId, tin: 'GHA-123456789-0' })
  check(r.status === 200 && r.json?.tin === 'GHA-123456789-0', `an affiliate who is a person keeps a Ghana Card PIN (got ${r.status})`)
  const pb1 = (await book()).json
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, status) VALUES (gen_random_uuid(), $1, (SELECT id FROM booking WHERE code = $2), $2, $3, 150000, 150000, 'owed')`, [personAffId, pb1.code, prevEnd2])
  await admin('POST', '/api/host/senchi/payouts/build')
  const pp = (await db.query(`SELECT * FROM payout WHERE affiliate_id = $1`, [personAffId])).rows[0]
  check(pp?.amount_pesewas === 150000 && pp.wht_kind === 'individual' && pp.wht_rate_bp === 750 && pp.withheld_pesewas === 11250, `last month's 1,500.00 on the list; over GH₵1,000 a person is withheld at the individuals' 7.5%: 112.50 (${JSON.stringify(pp && { due: pp.amount_pesewas, rate: pp.wht_rate_bp, withheld: pp.withheld_pesewas })})`)
  r = await admin('POST', `/api/host/senchi/payouts/${pp.id}/paid`, { reference: 'momo-person', expectPesewas: 138750 })
  const pe = (await db.query(`SELECT status, withheld_pesewas FROM affiliate_earning WHERE affiliate_id = $1`, [personAffId])).rows
  check(r.status === 200 && pe.every(e => e.status === 'paid' && e.withheld_pesewas === 0), `Mark paid for 1,387.50; its earning paid, the withholding kept on the payout (${r.status})`)
  r = await admin('GET', `/api/admin/withheld?from=${wm}&to=${wm}`)
  const person = r.json?.months?.[0]?.payees?.find(p => p.payeeId === personAffId)
  check(person?.payeeKind === 'affiliate' && person.payments === 1 && person.duePesewas === 150000 && person.withheldPesewas === 11250, `withheld for GRA: the person once, one payment, 112.50 on 1,500.00 (${JSON.stringify(person)})`)
  check(person?.tin === 'GHA-123456789-0', `the person's Ghana Card PIN is on the list (${person?.tin})`)
  r = await admin('GET', `/api/admin/withheld?from=${wm}&to=${wm}&format=csv`)
  check(r.text.includes(`Tax check person ${suffix},GHA-123456789-0,affiliate,1,1500.00`), `and in the CSV (${r.text.split('\n').find(l => l.includes(`person ${suffix}`))?.trim()})`)
  r = await admin('PUT', `/api/admin/affiliates/${personAffId}`, { slug: `tax-person-${suffix}`, name: `Tax check person ${suffix}`, reason: 'tax check: an edit after the PIN' })
  const hist = (await db.query(`SELECT count(*)::int AS n FROM setting_change WHERE key = $1 AND (before::text LIKE '%123456789%' OR after::text LIKE '%123456789%')`, [`affiliate:${personAffId}`])).rows[0].n
  check(r.status === 200 && hist === 0, `editing the affiliate keeps the PIN out of the setting history (got ${r.status}, ${hist} with it)`)
  // The year counts the payout, not its earnings again: at a GH₵2,500 threshold, 1,500.00 paid + 500.00 owed stays under it
  await save((x) => { x.withholding.thresholdPesewas = 250000 })
  const pb2 = (await book()).json
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, status) VALUES (gen_random_uuid(), $1, (SELECT id FROM booking WHERE code = $2), $2, $3, 50000, 50000, 'owed')`, [personAffId, pb2.code, today])
  r = await admin('GET', '/api/admin/affiliates')
  const pa = (r.json?.affiliates ?? r.json)?.find?.(a => a.id === personAffId)
  check(pa?.owedPesewas === 50000 && pa.whtRateBp === 0 && pa.paidPesewas === 150000, `its year is 1,500.00, not 3,000.00: 500.00 more is under GH₵2,500, nothing withheld (${pa?.whtRateBp}, paid ${pa?.paidPesewas})`)

  console.log('== an affiliate that is the partner organisation, on the payout list: the partner\'s rate and year (#533, D228)')
  await save((x) => { x.withholding.thresholdPesewas = 100000 })
  const pb3 = (await book()).json
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, status) VALUES (gen_random_uuid(), $1, (SELECT id FROM booking WHERE code = $2), $2, $3, 40000, 40000, 'owed')`, [affiliateId, pb3.code, prevEnd2])
  await admin('POST', '/api/host/senchi/payouts/build')
  const op = (await db.query(`SELECT * FROM payout WHERE affiliate_id = $1`, [affiliateId])).rows[0]
  check(op?.partner_organization_id === null && op.amount_pesewas === 40000 && op.wht_kind === 'services' && op.wht_rate_bp === 750 && op.withheld_pesewas === 3000, `its own affiliate payout of 400.00, withheld as the partner (services 7.5%, past GH₵1,000 with the partner's year): 30.00 (${JSON.stringify(op && { kind: op.wht_kind, rate: op.wht_rate_bp, withheld: op.withheld_pesewas })})`)
  r = await admin('POST', `/api/host/senchi/payouts/${op.id}/paid`, { reference: 'momo-aff-list', expectPesewas: 37000 })
  check(r.status === 200, `Mark paid for 370.00 (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('GET', `/api/admin/withheld?from=${wm}&to=${wm}`)
  const asPartner = r.json?.months?.[0]?.payees?.find(p => p.payee === `Tax check partner ${suffix}`)
  check(asPartner?.payeeKind === 'partner' && asPartner.payments === 3 && asPartner.duePesewas === 100000 && asPartner.withheldPesewas === 7500 && !r.json.months[0].payees.some(p => p.payeeId === affiliateId), `withheld for GRA: still one payee, the partner, now 3 payments, 75.00 on 1,000.00 (${JSON.stringify(asPartner)})`)

  console.log('== who an affiliate is can change until it is paid, and never after (#747)')
  linkAffId = (await db.query(`INSERT INTO affiliate (id, slug, name, payout_recipient_ref, tax_id) VALUES (gen_random_uuid(), $1, 'Tax check link', 'RCP_oldpayee1', 'GHA-111111111-1') RETURNING id`, [`tax-link-${suffix}`])).rows[0].id
  const relink = (partnerOrganizationId, more = {}) => admin('PUT', `/api/admin/affiliates/${linkAffId}`, { slug: `tax-link-${suffix}`, name: 'Tax check link', partnerOrganizationId, reason: 'tax check: who they are', ...more })
  const linkedTo = async () => (await db.query(`SELECT partner_organization_id AS org FROM affiliate WHERE id = $1`, [linkAffId])).rows[0].org
  const elsewhere = (await db.query(`SELECT id FROM organization WHERE slug = 'dodi-world'`)).rows[0].id
  const pb4 = (await book()).json
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, status) VALUES (gen_random_uuid(), $1, (SELECT id FROM booking WHERE code = $2), $2, $3, 40000, 40000, 'owed')`, [linkAffId, pb4.code, prevEnd2])
  await admin('POST', '/api/host/senchi/payouts/build')
  const lp = async () => (await db.query(`SELECT id, status, wht_kind, withheld_pesewas AS withheld FROM payout WHERE affiliate_id = $1`, [linkAffId])).rows[0]
  const asPerson = await lp()
  const account = async () => (await db.query(`SELECT payout_recipient_ref AS ref, tax_id AS tin FROM affiliate WHERE id = $1`, [linkAffId])).rows[0]
  check((await admin('GET', '/api/admin/affiliates')).json?.find(x => x.id === linkAffId)?.fixed === false, 'nothing paid yet: the form lets it change')
  r = await relink(partnerId)
  const asOrg = await lp()
  check(asPerson?.withheld === 0 && r.status === 200 && await linkedTo() === partnerId && asOrg.wht_kind === 'services' && asOrg.withheld === 3000, `not paid yet: a mistake can be put right, and the 400.00 it is owed is withheld as the partner's at once: 0 → 30.00 (${r.status} ${asOrg?.wht_kind} ${asOrg?.withheld})`)
  let acc = await account()
  check(acc.ref === null && acc.tin === null, `and the old one's payout account and Ghana Card number go, so Pay now can't send them this money (${JSON.stringify(acc)})`)
  // A transfer that failed is owed again: it follows whoever they are too
  await db.query(`UPDATE payout SET status = 'failed' WHERE id = $1`, [asOrg.id])
  r = await relink(null, { payoutRecipientRef: 'RCP_newpayee1' })
  const failedOne = await lp()
  acc = await account()
  check(r.status === 200 && failedOne.withheld === 0 && failedOne.wht_kind === 'individual' && acc.ref === 'RCP_newpayee1', `a failed transfer's tax is worked out again too, and a new account given with the change is kept (${r.status} ${failedOne.wht_kind} ${failedOne.withheld} ${acc.ref})`)
  await relink(partnerId)
  for (const status of ['sending', 'awaiting_otp']) {
    await db.query(`UPDATE payout SET status = $2 WHERE id = $1`, [asOrg.id, status])
    r = await relink(elsewhere)
    check(r.status === 409 && await linkedTo() === partnerId, `a transfer on its way (${status}): refused (${r.status})`)
  }
  await db.query(`UPDATE payout SET status = 'owed' WHERE id = $1`, [asOrg.id])
  r = await admin('POST', `/api/host/senchi/payouts/${asOrg.id}/paid`, { reference: 'momo-link', expectPesewas: 37000 })
  check(r.status === 200, `paid, 370.00 (${r.status} ${r.json?.statusMessage ?? ''})`)
  const filed = async () => (await admin('GET', `/api/admin/withheld?from=${wm}&to=${wm}`)).json?.months?.[0]?.payees?.filter(p => [partnerId, elsewhere].includes(p.payeeId)).map(p => `${p.payeeId === partnerId ? 'first' : 'other'}:${p.duePesewas}:${p.withheldPesewas}`).join()
  const before747 = await filed()
  r = await relink(elsewhere)
  const after747 = await filed()
  check(r.status === 409 && /has been paid/.test(r.json?.statusMessage ?? '') && await linkedTo() === partnerId, `once paid, another partner is refused, so it never sees what was paid before (${r.status} ${r.json?.statusMessage})`)
  check(before747?.startsWith('first:') && after747 === before747, `and what was withheld for GRA stays with who was paid (${before747} → ${after747})`)
  r = await relink(null)
  check(r.status === 409 && await linkedTo() === partnerId, `nor can it become a person (${r.status})`)
  r = await relink(partnerId, { active: false })
  const off = (await db.query(`SELECT active FROM affiliate WHERE id = $1`, [linkAffId])).rows[0].active
  r = await admin('PUT', `/api/admin/affiliates/${linkAffId}`, { slug: `tax-link-${suffix}`, name: 'Tax check link 2', reason: 'tax check: the rest' })
  check(off === false && r.status === 200 && await linkedTo() === partnerId, `everything else about it still changes, and it can be turned off (${r.status})`)
  // Its organisation stops being a partner: it can still be turned off
  await db.query(`UPDATE organization SET is_partner = false WHERE id = $1`, [partnerId])
  r = await relink(partnerId, { active: false })
  await db.query(`UPDATE organization SET is_partner = true WHERE id = $1`, [partnerId])
  check(r.status === 200, `even when its organisation is a partner no more (${r.status} ${r.json?.statusMessage ?? ''})`)
  // Paid by hand only, on no payout
  handAffId = (await db.query(`INSERT INTO affiliate (id, slug, name) VALUES (gen_random_uuid(), $1, 'Tax check by hand') RETURNING id`, [`tax-hand-${suffix}`])).rows[0].id
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, status) VALUES (gen_random_uuid(), $1, (SELECT id FROM booking WHERE code = $2), $2, $3, 20000, 20000, 'owed')`, [handAffId, b2.code, today])
  const byHand = await admin('POST', `/api/admin/affiliates/${handAffId}/paid`, { reference: 'momo-hand', confirm: true, expectPesewas: 20000 })
  r = await admin('PUT', `/api/admin/affiliates/${handAffId}`, { slug: `tax-hand-${suffix}`, name: 'Tax check by hand', partnerOrganizationId: elsewhere, reason: 'tax check: who they are' })
  check(byHand.status === 200 && r.status === 409, `one paid by hand, on no payout, is fixed too (${byHand.status}, ${r.status})`)
  r = await admin('GET', '/api/admin/affiliates')
  const fixedOf = id => r.json?.find(x => x.id === id)?.fixed
  check(fixedOf(linkAffId) === true && fixedOf(affiliateId) === true && fixedOf(handAffId) === true, 'the list says who is fixed, for the form')

  console.log('== a gift card taxed at the sale shows its taxes before paying (#568)')
  r = await anon('GET', '/api/gift/buy')
  check(r.status === 200 && r.json?.saleTax === null, `cards taxed when spent: no rates for the page (${JSON.stringify(r.json?.saleTax)})`)
  await save((x) => { x.giftCards.taxAt = 'sale' })
  r = await anon('GET', '/api/gift/buy')
  check(JSON.stringify(r.json?.saleTax?.shown?.map(t => t.rateBp)) === '[1500,250,250,100]' && r.json.saleTax.otherRateBp === 0, `cards taxed at the sale: the four rates on an experience (${JSON.stringify(r.json?.saleTax)})`)
  await save((x) => { x.show.lines.tourism = false })
  r = await anon('GET', '/api/gift/buy')
  check(!JSON.stringify(r.json?.saleTax).includes('Tourism') && r.json?.saleTax?.shown?.length === 3 && r.json.saleTax.otherRateBp === 100, `a tax hidden from guests is not named to the page, only counted in the rest (${JSON.stringify(r.json?.saleTax)})`)
  await save((x) => { x.show.lines.tourism = true })
  await save((x) => { x.giftCards.taxAt = 'spend' })
}
catch (err) {
  console.error(err)
  failures.push(String(err))
}
finally {
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM payout_item WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM hold WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking_line WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking_payer WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  for (const id of [linkAffId, handAffId].filter(Boolean)) {
    await db.query(`DELETE FROM affiliate_earning WHERE affiliate_id = $1`, [id])
    await db.query(`DELETE FROM payout WHERE affiliate_id = $1`, [id])
    await db.query(`DELETE FROM affiliate WHERE id = $1`, [id])
    await db.query(`DELETE FROM setting_change WHERE key = $1`, [`affiliate:${id}`])
  }
  if (personAffId) {
    await db.query(`DELETE FROM affiliate_earning WHERE affiliate_id = $1`, [personAffId])
    await db.query(`DELETE FROM payout WHERE affiliate_id = $1`, [personAffId])
    await db.query(`DELETE FROM affiliate WHERE id = $1`, [personAffId])
  }
  if (affiliateId) {
    await db.query(`DELETE FROM affiliate_earning WHERE affiliate_id = $1`, [affiliateId])
    await db.query(`DELETE FROM payout WHERE affiliate_id = $1`, [affiliateId])
    await db.query(`DELETE FROM affiliate WHERE id = $1`, [affiliateId])
  }
  if (partnerId) await db.query(`DELETE FROM payout WHERE partner_organization_id = $1`, [partnerId])
  await db.query(`DELETE FROM setting_change WHERE (key = 'taxes' OR key = $2) AND created_at >= $1`, [started, `affiliate:${personAffId}`])
  if (saved) await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('taxes', $1, now()) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`, [JSON.stringify(saved)])
  else await db.query(`DELETE FROM platform_setting WHERE key = 'taxes'`)
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (twoFactorUser) await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [twoFactorUser])
  for (const id of userIds) {
    await db.query(`DELETE FROM member WHERE user_id = $1`, [id])
    await db.query(`DELETE FROM session WHERE user_id = $1`, [id]).catch(() => {})
    await db.query(`DELETE FROM "user" WHERE id = $1`, [id]).catch(() => {})
  }
  if (productId) {
    await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  if (partnerId) {
    await db.query(`DELETE FROM partnership WHERE id = $1`, [partnershipId])
    await db.query(`DELETE FROM organization WHERE id = $1`, [partnerId]).catch(() => {})
  }
  await db.end()
  paystack.close()
}
if (failures.length) {
  console.error(`${failures.length} tax check(s) failed`)
  process.exit(1)
}
console.log('All tax checks passed')
