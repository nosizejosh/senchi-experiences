#!/usr/bin/env node
/**
 * The measures the rules test (#1087, D431), against a running server and its
 * database. It writes a small April 2019, a month nothing else is in, as the
 * code would have left it, asks the server to work the measures out, and
 * holds them to figures added up by hand and to Reports itself:
 *
 * - what is kept and spent equals Reports' for the same month, for the host
 *   and for the platform, and still does after a refund that came in late;
 *   a day before that refund doesn't change;
 * - a part of a month, refunds by partner, companies, guests who came back,
 *   groups, channels, partners' answers and pay, ratings and the gates;
 * - no value says why, never 0; working out again changes nothing; no guest
 *   is in the series;
 * - how things stand now moves with a booking for tomorrow;
 * - who may read and run it, what it refuses, and both jobs on their clocks.
 *
 * Usage: NODE_ENV=test node scripts/measures-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, person, sleep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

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
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (text, args = []) => (await db.query(text, args)).rows
const one = async (text, args = []) => (await q(text, args))[0]
const admin = person(H)
const plain = person(H)
const anon = person(H)
const s = randomUUID().slice(0, 4).toUpperCase().replace(/[01IOL]/g, 'X')
const API = '/api/admin/measures'
const other = { email: `measures-check-${s.toLowerCase()}@example.com`, password: `Measures-${randomUUID()}` }
const PHONE = '+233200001111'
const made = { bookings: [], payouts: [], plans: [], companies: [], cards: [], affiliates: [], user: null, since: null }

const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`))?.id
const p1 = (await one(`SELECT id FROM organization WHERE slug = 'dodi-world'`))?.id
const p2 = (await one(`SELECT id FROM organization WHERE slug = 'afrikiko-riverfront'`))?.id
const platform = (await one(`SELECT id FROM organization WHERE is_platform`))?.id
const boat = (await one(`SELECT id FROM product WHERE slug = 'dodi-island-cruise'`))?.id
if (!host || !p1 || !p2 || !platform || !boat) throw new Error('Seed the catalogue first')

let nth = 0
/** A booking as the app leaves one, with its first payer */
async function booking(o) {
  const id = randomUUID()
  const code = `MSR${s[0]}-${s.slice(1)}${'23456789'[nth]}${'ABCDEFGH'[nth++]}X`.slice(0, 11)
  await q(`INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, total_pesewas, contact_name, contact_phone, contact_email, terms_accepted_at, corporate_account_id, source, promo_code, discount_pesewas, tax_breakdown, group_plan_id, quoted_at, created_at)
    VALUES ($1, $2, $3, gen_random_uuid(), 'x', 'lake-day-out', $4, $5, 2, $6, 'Measures guest', $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $9)`,
  [id, host, code, o.status ?? 'paid', o.onDate, o.total, o.phone ?? null, o.email ?? null, o.at, o.company ?? null, o.source ?? null, o.promo ?? null, o.discount ?? 0, o.tax ? JSON.stringify({ taxes: [{ key: 'vat', label: 'VAT', amountPesewas: o.tax }] }) : null, o.plan ?? null, o.quotedAt ?? null])
  const payer = randomUUID()
  await q('INSERT INTO booking_payer (id, organization_id, booking_id, number, is_organiser) VALUES ($1, $2, $3, 1, true)', [payer, host, id])
  const b = { id, code, payer, lines: [], n: 0 }
  made.bookings.push(b)
  for (const [i, l] of (o.lines ?? []).entries()) {
    const line = randomUUID()
    b.lines.push(line)
    await q(`INSERT INTO booking_line (id, organization_id, booking_id, product_id, supplier_organization_id, product_slug, label, booking_mode, sort_order, on_date, status, units, unit_price_pesewas, amount_pesewas, unit_net_pesewas, asked, partner_due_at, answered_at, decline_reason)
      VALUES ($1, $2, $3, $4, $5, 'x', 'x', 'on_request', $6, $7, $8, 1, $9, $9, $10, $11, $12, $13, $14)`, [line, host, id, l.product ?? null, l.partner ?? null, i, l.onDate ?? o.onDate, l.status ?? 'accepted', l.amount, l.net ?? null, !!l.due, l.due ?? null, l.answered ?? null, l.declined ?? null])
  }
  return b
}
const pay = async (b, amount, at, card = null) => {
  const id = randomUUID()
  await q(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paid_at, method, gift_card_id) VALUES ($1, $2, $3, $4, 'full', $5, $6, $7, 'success', $8, $9, $10)`, [id, host, b.id, b.payer, ++b.n, `${b.code}-${b.n}${card ? '-GC' : ''}`, amount, at, card ? 'gift_card' : 'paystack', card])
  return id
}
const refund = (b, payment, amount, at) => q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, processed_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, 'admin', 'processed', $5)`, [host, b.id, payment, amount, at])
const bank = (b, direction, amount, on) => q(`INSERT INTO bank_transfer (id, organization_id, booking_id, amount_pesewas, direction, received_on, bank_reference) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 'MEASURES')`, [host, b.id, amount, direction, on])
async function payout(partner, paidAt) {
  const id = randomUUID()
  made.payouts.push(id)
  await q(`INSERT INTO payout (id, organization_id, partner_organization_id, code, week_of, status, amount_pesewas, method, reference, paid_at) VALUES ($1, $2, $3, $4, '2019-04-08', $5, 0, $6, $7, $8)`, [id, host, partner, `PO-MS-${s}-${made.payouts.length}`, paidAt ? 'paid' : 'owed', paidAt ? 'manual' : null, paidAt ? 'x' : null, paidAt])
  return id
}
const item = (po, b, line, on, amount, own = null) => q(`INSERT INTO payout_item (id, organization_id, payout_id, booking_line_id, kind, booking_code, label, on_date, units, unit_net_pesewas, amount_pesewas, gross_pesewas, taxes_pesewas, charge_percent, charge_pesewas)
  VALUES (gen_random_uuid(), $1, $2, $3, 'delivered', $4, 'x', $5, 1, $6, $6, $7, $8, $9, $10)`, [host, po, line, b.code, on, amount, own?.gross ?? null, own?.taxes ?? null, own?.percent ?? null, own?.charge ?? null])
const work = (from, to) => admin('POST', API, { from, to })
const at = async (measure, day, more = '') => Object.fromEntries(((await admin('GET', `${API}/${measure}?from=${day}&to=${day}${more}`)).json.days[0]?.parts ?? []).map(p => [p.part, p]))
const reports = async (month) => (await admin('GET', `/api/host/senchi/reports/monthly?from=${month}&to=${month}`)).json.rows.find(r => r.theme === 'all')
const same = (got, want, label) => check(got === want, `${label}: ${got}${got === want ? '' : ` (by hand: ${want})`}`)

const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
boss.on('error', () => {})
try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  r = await admin('POST', '/api/auth/admin/create-user', { ...other, name: 'Measures Check', role: 'user' })
  made.user = r.json?.user?.id
  await q('UPDATE "user" SET email_verified = true WHERE id = $1', [made.user])
  await plain('POST', '/api/auth/sign-in/email', other)

  console.log('== who may read and run the measures')
  const tries = [['GET', API], ['GET', `${API}/kept_share_30d`], ['POST', API]]
  const codes = async who => (await Promise.all(tries.map(([m, p]) => who(m, p, m === 'POST' ? { from: '2019-04-01', to: '2019-04-01' } : undefined)))).map(x => x.status).join(' ')
  const [out, wrong] = [await codes(anon), await codes(plain)]
  check(out === '401 401 401', `signed out: ${out}`)
  check(wrong === '403 403 403', `signed in, no sys-admin: ${wrong}`)
  const today = new Date().toISOString().slice(0, 10)
  const refused = [await admin('GET', `${API}/profit`), await admin('GET', `${API}/constructor`), await admin('GET', `${API}/gates?from=yesterday`), await work('2019-04-02', '2019-04-01'), await work(today, today), await work('2019-01-01', '2019-06-30')].map(x => x.status).join(' ')
  check(refused === '404 404 400 400 400 400', `no such measure, a word for a day, dates the wrong way round, today, too many days: ${refused}`)

  // April 2019, in pesewas
  const company = randomUUID()
  made.companies.push(company)
  await q(`INSERT INTO corporate_account (id, organization_id, name, created_at) VALUES ($1, $2, 'Measures Company', '2019-04-01')`, [company, host])
  for (const [n, d, created, members] of [[1, '2019-04-10', '2019-04-02', [['organiser', '+233200002222'], ['member', PHONE], ['member', '+233200003333']]], [2, '2019-06-01', '2019-04-20', [['organiser', PHONE]]]]) {
    const plan = randomUUID()
    made.plans.push(plan)
    await q(`INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on, created_at) VALUES ($1, $2, 'lake-day-out', '{"theme":"lake-day-out","stops":[],"guests":2,"date":"2019-04-10"}', $3, $3, $4)`, [plan, `MSR${s}${n}`, d, created])
    for (const [role, phone] of members) await q(`INSERT INTO group_member (id, group_id, first_name, phone, role) VALUES (gen_random_uuid(), $1, 'Measures', $2, $3)`, [plan, phone, role])
  }
  const b1 = await booking({ at: '2019-04-04', onDate: '2019-04-10', total: 100_000, tax: 5_000, phone: PHONE, plan: made.plans[0], lines: [{ partner: p1, product: boat, amount: 60_000, net: 50_000 }, { amount: 40_000, status: 'held' }] })
  const b1Paid = await pay(b1, 100_000, '2019-04-05T10:00:00Z')
  const b2 = await booking({ at: '2019-04-11', onDate: '2019-04-25', total: 50_000, phone: PHONE, promo: 'MEASURES', discount: 1_000, lines: [
    { partner: p1, product: boat, amount: 30_000, net: 25_000, due: '2019-04-13T12:00:00Z', answered: '2019-04-13T09:00:00Z' }, { partner: p2, amount: 20_000, net: 16_000, status: 'declined', due: '2019-04-13T12:00:00Z', declined: 'timeout' }] })
  await refund(b2, await pay(b2, 50_000, '2019-04-12T10:00:00Z'), 20_000, '2019-04-20T10:00:00Z')
  const b3 = await booking({ at: '2019-04-14', onDate: '2019-05-10', total: 200_000, email: 'measures-company@example.com', company, quotedAt: '2019-04-16T09:00:00Z', lines: [{ partner: p1, product: boat, amount: 120_000, net: 100_000 }, { amount: 80_000, status: 'held' }] })
  await bank(b3, 'in', 200_000, '2019-04-18')
  await bank(b3, 'out', 5_000, '2019-04-28')
  const card = randomUUID()
  made.cards.push(card)
  await q(`INSERT INTO gift_card (id, status, source, amount_pesewas, balance_pesewas, valid_until, extend_days) VALUES ($1, 'pending', 'sale', 10000, 0, '2020-04-01', 30)`, [card])
  // Late on the last day: April's, by Accra's clock
  const b4 = await booking({ at: '2019-04-30', onDate: '2019-04-30', total: 40_000, email: 'Measures-Guest@example.com', source: 'instagram', lines: [{ partner: p2, amount: 40_000, net: 30_000 }] })
  await pay(b4, 10_000, '2019-04-30T23:30:00Z', card)
  await pay(b4, 30_000, '2019-04-30T23:30:00Z')
  const b5 = await booking({ at: '2019-05-01', onDate: '2019-05-20', total: 99_000, phone: '+233200004444', lines: [{ partner: p2, amount: 99_000, net: 80_000 }] })
  await pay(b5, 99_000, '2019-05-01T00:10:00Z')
  const b6 = await booking({ at: '2019-04-21', onDate: '2019-04-29', total: 10_000, email: 'measures-guest@example.com', status: 'cancelled', lines: [{ partner: p2, amount: 10_000, net: 8_000, status: 'cancelled' }] })
  await refund(b6, await pay(b6, 10_000, '2019-04-21T10:00:00Z'), 10_000, '2019-04-22T10:00:00Z')
  await item(await payout(p1, '2019-04-15T10:00:00Z'), b1, b1.lines[0], '2019-04-10', 50_000)
  await item(await payout(p1, null), b2, b2.lines[0], '2019-04-25', 25_000)
  await item(await payout(host, '2019-04-15T10:00:00Z'), b1, b1.lines[1], '2019-04-10', 34_000, { gross: 40_000, taxes: 2_000, percent: 10, charge: 4_000 })
  const affiliate = randomUUID()
  made.affiliates.push(affiliate)
  await q(`INSERT INTO affiliate (id, slug, name) VALUES ($1, $2, 'Measures affiliate')`, [affiliate, `measures-${s.toLowerCase()}`])
  await q(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas) VALUES (gen_random_uuid(), $1, $2, $3, '2019-04-30', 10000, 2000)`, [affiliate, b4.id, b4.code])
  await q(`INSERT INTO host_charge (id, organization_id, month, amount_pesewas) VALUES (gen_random_uuid(), $1, '2019-04-01', 3000)`, [host])
  for (const [b, stars] of [[b1, 5], [b2, 3]]) await q(`INSERT INTO trip_rating (id, organization_id, booking_id, product_id, stars, created_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, '2019-04-27')`, [host, b.id, boat, stars])
  await q(`INSERT INTO message_log (id, organization_id, booking_id, audience, kind, subject, channel, status) VALUES (gen_random_uuid(), $1, $2, 'guest', 'review_request', $3, 'whatsapp', 'read')`, [host, b1.id, b1.id])
  made.since = (await one('SELECT created_at FROM partnership WHERE host_organization_id = $1 AND partner_organization_id = $2', [host, p1])).created_at
  await q(`UPDATE partnership SET created_at = '2019-01-01' WHERE host_organization_id = $1 AND partner_organization_id = $2`, [host, p1])

  r = await work('2019-04-01', '2019-05-15')
  check(r.status === 200 && r.json.ok && r.json.days === 45, `worked out 45 days, none failed (${r.status} ${JSON.stringify(r.json)})`)

  console.log('== what is kept equals Reports for the same month (D370)')
  const compare = async (why) => {
    const april = await reports('2019-04')
    const [all, mine] = [(await at('kept_share_30d', '2019-04-30'))[''], (await at('kept_share_30d', '2019-04-30', '&host=senchi'))['']]
    check(all.top === april.keptPesewas && all.bottom === april.takingsPesewas - april.refundsPesewas, `${why}: kept ${all.top} of ${all.bottom}; Reports ${april.keptPesewas} of ${april.takingsPesewas - april.refundsPesewas}`)
    check(mine.top === all.top && mine.bottom === all.bottom, `${why}: the host's own series too (${mine.top} of ${mine.bottom})`)
    const refunds = (await at('refund_share_60d', '2019-04-30'))['']
    check(refunds.top === april.refundsPesewas && refunds.bottom === april.takingsPesewas, `${why}: refunds ${refunds.top} of ${refunds.bottom}; Reports ${april.refundsPesewas} of ${april.takingsPesewas}`)
    return all
  }
  const april = await compare('April')
  // 400,000 in, 35,000 back; fee 1.95% of 190,000; taxes 5,000; partners 75,000; affiliate 2,000; host 34,000; subscription 3,000
  same(april.top, 248_295, 'kept in April')
  same(april.value, 6803, 'its share')
  const mid = (await at('kept_share_30d', '2019-04-15'))['']
  same(mid.top, 58_075, 'kept in the 30 days to 15 April, before the month is over')
  same(mid.value, 3872, 'its share')

  console.log('== the others, by hand')
  const read = async (measure, day) => Object.fromEntries(Object.entries(await at(measure, day)).map(([k, p]) => [k, p.value]))
  const vat = await read('vat_turnover_12m', '2019-04-30')
  same(`${vat.guest_price} ${vat.margin}`, '360000 251000', 'sales for VAT, on guest price and on margin')
  const back = await read('refund_share_60d', '2019-04-30')
  same(`${back['']} ${back[`partner:${p1}`]} ${back[`partner:${p2}`]}`, '875 143 4286', 'refunds: all, and each partner\'s')
  const comp = await read('company_concentration_12m', '2019-04-30')
  same(comp[`company:${company}`], 4545, 'one company\'s share of our margin')
  const again = await read('repeat_rate_12m', '2019-04-30')
  same(`${again.guests} ${again.companies}`, '5000 0', 'guests and companies who came back')
  same((await read('group_loop_6m', '2019-04-30'))[''], 100, 'one trip, one person who then planned their own')
  same((await read('group_loop_6m', '2019-04-19'))[''], 0, 'and none before they did')
  const channels = await read('channel_dependency', '2019-04-30')
  same(`${channels['']} ${channels['channel:instagram']} ${channels.direct}`, '2500 2500 7500', 'channels: the largest, Instagram, direct')
  const asks = await read('partner_answers', '2019-04-30')
  same(`${asks['']} ${asks.in_time} ${asks[`partner:${p1}`]} ${asks[`partner:${p2}`]}`, '5000 5000 10000 0', 'asks: a yes, in time, each partner')
  same((await read('partner_concentration_90d', '2019-04-30'))[`partner:${p1}`], 10_000, 'one partner\'s share of what partners are owed')
  same(`${(await read('partner_paid_days', '2019-04-20'))['']} ${(await read('partner_paid_days', '2019-05-04'))['']}`, '5 9', 'days to pay a partner: paid in 5, then one still waiting after 9')
  same((await read('bookings_per_partner', '2019-05-15'))[`partner:${p1}`], 2, 'a partner\'s bookings in April')
  same((await read('stop_rating_last10', '2019-04-30'))[`product:${boat}`], 400, 'a stop\'s average stars, in hundredths')
  same((await read('codes_budget', '2019-04-30'))[''], 1_000, 'what codes gave away')
  same((await read('quote_coverage', '2019-04-30'))[''], 1, 'a company\'s quote sent')
  same((await read('review_asked', '2019-04-30'))[''], 5_000, 'trips asked how it was')
  const gate = await read('gates', '2019-04-30')
  same(`${gate.g1_bookings} ${gate.g1_company_days} ${gate.g1_ratings} ${gate.g1_kept} ${gate.g3_sales}`, '4 0 2 6803 365000', 'the first gate and the month\'s sales')
  same((await read('gates', '2019-05-10')).g1_company_days, 1, 'the company day counts once it is over')

  console.log('== no value says why, never 0')
  const none = await admin('GET', `${API}/kept_share_30d?from=2019-04-04&to=2019-04-04`)
  check(none.json.days[0].parts[0].value === null && none.json.days[0].parts[0].why === 'no_sales' && none.json.days[0].parts[0].words === 'Nothing was sold in these dates', `a day before anything was sold: ${none.json.days[0].parts[0].words}`)
  const quarter = (await at('stop_rules', '2019-04-30')).quarter_kept
  check(quarter.value === null && quarter.why === 'no_sales', `the quarter before: ${quarter.words}`)
  const costs = (await at('cash_reserve', '2019-04-30'))['']
  check(costs.value === null && costs.words.startsWith('Waits for'), `the cash reserve: ${costs.words}`)
  const latest = (await admin('GET', API)).json.measures
  check(latest.length === 39 && latest.every(m => /^R\d+$/.test(m.rule) && m.parts.length > 0 && m.parts.every(p => (p.value === null) === !!p.why)), `all 39 measures have an answer, each a value or why not (${latest.length})`)
  check(latest.find(m => m.measure === 'partner_concentration_90d') && (await at('partner_concentration_90d', '2019-04-30'))[`partner:${p1}`].name === 'Dodi World', 'a partner is shown by name')

  console.log('== working out again changes nothing')
  const series = () => q(`SELECT organization_id, measure, day::text, part, value, unit, top, bottom, why FROM rule_measure WHERE day BETWEEN '2019-04-01' AND '2019-05-15' ORDER BY 1, 2, 3, 4`)
  const first = JSON.stringify(await series())
  await work('2019-04-01', '2019-05-15')
  check(JSON.stringify(await series()) === first, `${JSON.parse(first).length} answers, the same twice`)
  check(!/MSR|Measures|measures-|\+?23320000/i.test(first), 'and no guest, code or number in any of them')

  console.log('== a refund that comes in late puts earlier days right')
  const [before21, before22] = [(await at('kept_share_30d', '2019-04-21'))[''], (await at('kept_share_30d', '2019-04-22'))['']]
  await refund(b1, b1Paid, 15_000, '2019-04-22T09:00:00Z')
  await work('2019-04-15', '2019-05-15')
  const [after21, after22] = [(await at('kept_share_30d', '2019-04-21'))[''], (await at('kept_share_30d', '2019-04-22'))['']]
  same(after21.value, before21.value, 'the day before it is as it was')
  same(after22.bottom, before22.bottom - 15_000, 'its own day has it')
  await compare('April with the late refund')

  console.log('== how things stand now')
  const now = async () => ({ waits: (await at('stops_confirmed_by', today))[''], quotes: (await at('quote_turnaround', today)).waiting })
  const was = await now()
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  await booking({ at: new Date(), onDate: tomorrow, total: 1_000, phone: '+233200005555', status: 'awaiting_partner', lines: [{ partner: p1, amount: 600, net: 500, status: 'requested' }, { partner: p2, amount: 400, net: 300 }] })
  await work('2019-04-01', '2019-04-01')
  const is = await now()
  check(is.waits.top === was.waits.top + 1 && is.waits.bottom === was.waits.bottom + 2, `tomorrow's stops waiting for a yes: ${was.waits.top} of ${was.waits.bottom}, then ${is.waits.top} of ${is.waits.bottom}`)

  console.log('== the jobs')
  const clocks = Object.fromEntries((await q(`SELECT name, cron, timezone FROM pgboss.schedule WHERE name LIKE 'rules.%'`)).map(x => [x.name, `${x.cron} ${x.timezone}`]))
  check(clocks['rules.measures'] === '17 4 * * * Africa/Accra' && clocks['rules.measures-now'] === '7 * * * * Africa/Accra', `each night and each hour (${JSON.stringify(clocks)})`)
  await q(`DELETE FROM rule_measure WHERE day > current_date - 40`)
  await boss.start()
  for (const name of ['rules.measures', 'rules.measures-now']) await boss.send(name, {})
  const days = async () => (await q(`SELECT measure, count(DISTINCT day)::int AS n, min(day)::text AS from, max(day)::text AS to FROM rule_measure WHERE organization_id = $1 AND day > current_date - 40 AND measure IN ('kept_share_30d', 'product_on_sale') GROUP BY 1 ORDER BY 1`, [platform])).map(x => `${x.measure} ${x.n} to ${x.to}`).join('; ')
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
  const want = `kept_share_30d 36 to ${yesterday}; product_on_sale 1 to ${today}`
  let got = ''
  for (let i = 0; i < 90 && got !== want; i++) { await sleep(1000); got = await days() }
  check(got === want, `the night's run is yesterday and the 35 days before it; the hour's is today (${got})`)
  let ran = null
  for (let i = 0; i < 20 && !ran; i++) { ran = await one(`SELECT facts, level FROM activity_event WHERE action = 'rules.measured' AND actor_kind = 'job' ORDER BY at DESC LIMIT 1`); if (!ran) await sleep(1000) }
  check(ran?.level === 'platform' && ran.facts.days === 36 && ran.facts.skipped === 0, `the event log has the run, for 82Brands alone (${JSON.stringify(ran?.facts)})`)
}
finally {
  await boss.stop({ graceful: false }).catch(() => {})
  const ids = made.bookings.map(b => b.id)
  for (const t of ['trip_rating', 'affiliate_earning', 'message_log', 'payment_refund', 'bank_transfer']) await q(`DELETE FROM ${t} WHERE booking_id = ANY($1)`, [ids])
  await q('DELETE FROM payout_item WHERE payout_id = ANY($1)', [made.payouts])
  await q('DELETE FROM payout WHERE id = ANY($1)', [made.payouts])
  await q('DELETE FROM payment WHERE booking_id = ANY($1)', [ids])
  await q('DELETE FROM booking WHERE id = ANY($1)', [ids])
  await q('DELETE FROM group_plan WHERE id = ANY($1)', [made.plans])
  await q('DELETE FROM corporate_account WHERE id = ANY($1)', [made.companies])
  await q('DELETE FROM gift_card WHERE id = ANY($1)', [made.cards])
  await q('DELETE FROM affiliate WHERE id = ANY($1)', [made.affiliates])
  await q(`DELETE FROM host_charge WHERE organization_id = $1 AND month = '2019-04-01'`, [host])
  if (made.since) await q('UPDATE partnership SET created_at = $3 WHERE host_organization_id = $1 AND partner_organization_id = $2', [host, p1, made.since])
  if (made.user) await q('DELETE FROM "user" WHERE id = $1', [made.user])
  await q(`DELETE FROM rule_measure WHERE day < '2020-01-01'`)
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} measures check(s) failed`)
  process.exit(1)
}
console.log('\nAll measures checks passed')
