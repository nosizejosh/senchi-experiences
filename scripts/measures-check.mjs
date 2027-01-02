#!/usr/bin/env node
/**
 * The measures the rules test (#1087, D431), against a running server and its
 * database. It writes a small April 2019, a month nothing else is in, as the
 * code would have left it, asks the server to work the measures out, and
 * holds them to figures added up by hand and to Reports itself:
 *
 * - what is kept and spent equals Reports' for the same month, for each of two
 *   hosts and, added up, for the platform, and still does after a refund that
 *   came in late; a day before that refund doesn't change;
 * - a part of a month, refunds by partner (a no is its own partner's alone),
 *   companies, guests who came back, groups, channels with Airbnb's nights,
 *   partners' answers and pay, ratings and the gates;
 * - no value says why, never 0; working out again changes nothing, nor does
 *   forgetting a group or a partner's product changing since; no guest is in
 *   the series;
 * - how things stand now: tomorrow's stops, quotes, companies, products, AI;
 * - who may read and run it, what it refuses, and both jobs on their clocks.
 *
 * Usage: NODE_ENV=test node scripts/measures-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Puts every
 * row of the series back and removes what it made, but for lines in the event log.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, person, waitFor } from './lib/money-test.mjs'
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
const made = { bookings: [], payouts: [], plans: [], companies: [], leads: [], cards: [], affiliates: [], user: null, since: null, host2: null, feed: null, spend: undefined }

const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`))?.id
const p1 = (await one(`SELECT id FROM organization WHERE slug = 'dodi-world'`))?.id
const p2 = (await one(`SELECT id FROM organization WHERE slug = 'afrikiko-riverfront'`))?.id
const platform = (await one(`SELECT id FROM organization WHERE is_platform`))?.id
const boat = randomUUID()
const canoe = randomUUID()
const flat = (await one(`SELECT id FROM product WHERE slug = 'senchi-f5b'`))?.id
if (!host || !p1 || !p2 || !platform || !flat) throw new Error('Seed the catalogue first')

let nth = 0
/** A booking as the app leaves one, with its first payer */
async function booking(o) {
  const id = randomUUID()
  const code = `MSR${s[0]}-${s.slice(1)}${'ABCDEFGHJKMNPQRSTUVW'[nth++]}XX`.slice(0, 11)
  await q(`INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, total_pesewas, contact_name, contact_phone, contact_email, terms_accepted_at, corporate_account_id, source, campaign, cancel_reason, on_credit_at, credit_due_on, promo_code, discount_pesewas, tax_breakdown, group_plan_id, quoted_at, created_at)
    VALUES ($1, $2, $3, gen_random_uuid(), 'x', 'lake-day-out', $4, $5, 2, $6, 'Measures guest', $7, $8, $9, $10, $11, $17, $18, $19, $20, $12, $13, $14, $15, $16, $9)`,
  [id, o.host ?? host, code, o.status ?? 'paid', o.onDate, o.total, o.phone ?? null, o.email ?? null, o.at, o.company ?? null, o.source ?? null, o.promo ?? null, o.discount ?? 0, o.tax ? JSON.stringify({ taxes: [{ key: 'vat', label: 'VAT', amountPesewas: o.tax }] }) : null, o.plan ?? null, o.quotedAt ?? null, o.campaign ?? null, o.why ?? null, o.credit?.at ?? null, o.credit?.due ?? null])
  const payer = randomUUID()
  await q('INSERT INTO booking_payer (id, organization_id, booking_id, number, is_organiser) VALUES ($1, $2, $3, 1, true)', [payer, o.host ?? host, id])
  const b = { id, code, host: o.host ?? host, payer, lines: [], n: 0 }
  made.bookings.push(b)
  for (const [i, l] of (o.lines ?? []).entries()) {
    const line = randomUUID()
    b.lines.push(line)
    await q(`INSERT INTO booking_line (id, organization_id, booking_id, product_id, supplier_organization_id, product_slug, label, booking_mode, sort_order, on_date, status, units, unit_price_pesewas, amount_pesewas, unit_net_pesewas, asked, partner_due_at, answered_at, decline_reason)
      VALUES ($1, $2, $3, $4, $5, 'x', 'x', 'on_request', $6, $7, $8, 1, $9, $9, $10, $11, $12, $13, $14)`, [line, b.host, id, l.product ?? null, l.partner ?? null, i, l.onDate ?? o.onDate, l.status ?? 'accepted', l.amount, l.net ?? null, !!l.due, l.due ?? null, l.answered ?? null, l.declined ?? null])
  }
  return b
}
const pay = async (b, amount, at, card = null) => {
  const id = randomUUID()
  await q(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paid_at, method, gift_card_id) VALUES ($1, $2, $3, $4, 'full', $5, $6, $7, 'success', $8, $9, $10)`, [id, b.host, b.id, b.payer, ++b.n, `${b.code}-${b.n}${card ? '-GC' : ''}`, amount, at, card ? 'gift_card' : 'paystack', card])
  return id
}
const refund = (b, payment, amount, at) => q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, processed_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, 'admin', 'processed', $5)`, [b.host, b.id, payment, amount, at])
const bank = (b, direction, amount, on) => q(`INSERT INTO bank_transfer (id, organization_id, booking_id, amount_pesewas, direction, received_on, bank_reference) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 'MEASURES')`, [b.host, b.id, amount, direction, on])
async function payout(partner, paidAt) {
  const id = randomUUID()
  made.payouts.push(id)
  await q(`INSERT INTO payout (id, organization_id, partner_organization_id, code, week_of, status, amount_pesewas, method, reference, paid_at) VALUES ($1, $2, $3, $4, '2019-04-08', $5, 0, $6, $7, $8)`, [id, host, partner, `PO-MS-${s}-${made.payouts.length}`, paidAt ? 'paid' : 'owed', paidAt ? 'manual' : null, paidAt ? 'x' : null, paidAt])
  return id
}
const item = (po, b, line, on, amount, own = null) => q(`INSERT INTO payout_item (id, organization_id, payout_id, booking_line_id, kind, booking_code, label, on_date, units, unit_net_pesewas, amount_pesewas, gross_pesewas, taxes_pesewas, charge_percent, charge_pesewas)
  VALUES (gen_random_uuid(), $1, $2, $3, 'delivered', $4, 'x', $5, 1, $6, $6, $7, $8, $9, $10)`, [host, po, line, b.code, on, amount, own?.gross ?? null, own?.taxes ?? null, own?.percent ?? null, own?.charge ?? null])
const OVER = ['completed', 'failed', 'cancelled']
const ended = id => waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [id]))?.state, x => OVER.includes(x), { ceilingMs: 120_000 })
const ask = (from, to) => admin('POST', API, { from, to })
/** Asks for the days and waits for the job to have done them */
async function work(from, to) {
  const r = await ask(from, to)
  if (r.status !== 202) throw new Error(`asking for ${from} to ${to} returned ${r.status} ${r.text.slice(0, 200)}`)
  const state = await ended(r.json.job)
  if (state !== 'completed') throw new Error(`the job for ${from} to ${to}: ${state}`)
  return r
}
const workNow = async () => ended(await boss.send('rules.measures-now', {}))
const at = async (measure, day, more = '') => Object.fromEntries(((await admin('GET', `${API}/${measure}?from=${day}&to=${day}${more}`)).json.days[0]?.parts ?? []).map(p => [p.part, p]))
const reports = async (month, slug = 'senchi') => (await admin('GET', `/api/host/${slug}/reports/monthly?from=${month}&to=${month}`)).json.rows.find(r => r.theme === 'all')
const same = (got, want, label) => check(got === want, `${label}: ${got}${got === want ? '' : ` (by hand: ${want})`}`)

const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
boss.on('error', () => {})
// What the series held is put back at the end, row for row
await q('CREATE TEMP TABLE measures_before AS SELECT * FROM rule_measure')
try {
  await boss.start()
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
  const refused = [await admin('GET', `${API}/profit`), await admin('GET', `${API}/constructor`), await admin('GET', `${API}/gates?from=yesterday`), await ask('2019-04-02', '2019-04-01'), await ask(today, today), await ask('2019-01-01', '2019-06-30'), await ask('2019-02-30', '2019-03-02')].map(x => x.status).join(' ')
  check(refused === '404 404 400 400 400 400 400', `no such measure, a word for a day, dates the wrong way round, today, too many days, 30 February: ${refused}`)

  // April 2019, in pesewas. A boat of our own to sell, tried in March, with every paper it needs
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, description, price_basis, net_rate_pesewas, markup_percent, guest_price_pesewas, booking_mode, status, rate_in_writing, rate_is_estimate, terms_on_file, tested_on)
    SELECT $1, $2, $3, id, $4, 'experience', 'Measures boat', 'A boat for the measures check.', 'per_person', 30000, 15, 35200, 'instant', 'published', true, false, true, '2019-03-01' FROM partnership WHERE host_organization_id = $2 AND partner_organization_id = $3`, [boat, host, p1, `measures-boat-${s.toLowerCase()}`])
  const company = randomUUID()
  made.companies.push(company)
  await q(`INSERT INTO corporate_account (id, organization_id, name, credit_days, credit_limit_pesewas, created_at) VALUES ($1, $2, 'Measures Company', 2, 100000, '2019-04-01')`, [company, host])
  for (const [n, d, created, members] of [[1, '2019-04-10', '2019-04-02', [['organiser', '+233200002222'], ['member', PHONE], ['member', '+233200003333']]], [2, '2019-06-01', '2019-04-20', [['organiser', PHONE]]]]) {
    const plan = randomUUID()
    made.plans.push(plan)
    await q(`INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on, created_at) VALUES ($1, $2, 'lake-day-out', '{"theme":"lake-day-out","stops":[],"guests":2,"date":"2019-04-10"}', $3, $3, $4)`, [plan, `MSR${s}${n}`, d, created])
    for (const [role, phone] of members) await q(`INSERT INTO group_member (id, group_id, first_name, phone, role) VALUES (gen_random_uuid(), $1, 'Measures', $2, $3)`, [plan, phone, role])
  }
  const b1 = await booking({ at: '2019-04-04', onDate: '2019-04-10', total: 100_000, tax: 5_000, phone: PHONE, plan: made.plans[0], lines: [{ partner: p1, product: boat, amount: 60_000, net: 50_000 }, { amount: 40_000, status: 'held' }] })
  const b1Paid = await pay(b1, 100_000, '2019-04-05T10:00:00Z')
  const code = `MEASURES${s}`
  await q(`INSERT INTO promo_code (id, code, label, amounts, max_uses) VALUES (gen_random_uuid(), $1, 'Measures', '{}', 10)`, [code])
  // A friend's invite is our own link; one stop was taken off and refunded, the booking stands
  const b2 = await booking({ at: '2019-04-11', onDate: '2019-04-25', total: 50_000, phone: PHONE, source: 'whatsapp', campaign: 'group-invite', promo: code, discount: 1_000, lines: [
    { partner: p1, product: boat, amount: 30_000, net: 25_000, due: '2019-04-13T12:00:00Z', answered: '2019-04-13T09:00:00Z' }, { partner: p2, amount: 20_000, net: 16_000, status: 'cancelled' }] })
  await refund(b2, await pay(b2, 50_000, '2019-04-12T10:00:00Z'), 20_000, '2019-04-20T10:00:00Z')
  // A partner who never answers ends the booking: its line is declined, the other partner's is let go, and all of it goes back
  const b7 = await booking({ at: '2019-04-12', onDate: '2019-04-24', total: 40_000, phone: '+233200006666', status: 'cancelled', why: 'partner_timeout', promo: code, discount: 700, lines: [
    { partner: p1, product: boat, amount: 30_000, net: 25_000, status: 'cancelled' }, { partner: p2, amount: 10_000, net: 8_000, status: 'declined', due: '2019-04-13T12:00:00Z', answered: '2019-04-13T12:01:00Z', declined: 'timeout' }] })
  await refund(b7, await pay(b7, 40_000, '2019-04-12T11:00:00Z'), 40_000, '2019-04-13T12:02:00Z')
  const b3 = await booking({ at: '2019-04-14', onDate: '2019-05-10', total: 200_000, email: 'measures-company@example.com', company, quotedAt: '2019-04-16T09:00:00Z', lines: [{ partner: p1, product: boat, amount: 120_000, net: 100_000 }, { amount: 80_000, status: 'held' }] })
  // R15 (#1275): a company still being won is no Company on its booking, so its lead in the pipeline says what it is.
  // An open company and an institution count; an organiser and a sponsor don't; b3, a Company's and linked too, counts once
  const toLead = async (kind, name, b) => {
    const [l] = await q(`INSERT INTO pipeline_lead (id, organization_id, kind, name, stage) VALUES (gen_random_uuid(), $1, $2, $3, 'talking') RETURNING id`, [platform, kind, `Measures ${name} ${s}`])
    made.leads.push(l.id)
    await q(`INSERT INTO pipeline_quote (id, organization_id, lead_id, booking_id, asked_at, quoted_at) VALUES (gen_random_uuid(), $1, $2, $3, '2019-04-15T09:00:00Z', '2019-04-16T09:00:00Z')`, [platform, l.id, b.id])
  }
  await toLead('company', 'won firm', b3)
  for (const kind of ['company', 'institution', 'organiser', 'sponsor']) {
    await toLead(kind, `open ${kind}`, await booking({ at: '2019-04-15', onDate: '2019-06-20', total: 90_000, email: 'measures-lead@example.com', status: 'expired', quotedAt: '2019-04-16T09:00:00Z' }))
  }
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
  const b6 = await booking({ at: '2019-04-21', onDate: '2019-04-29', total: 10_000, email: 'measures-guest@example.com', status: 'cancelled', why: 'guest', lines: [{ partner: p2, amount: 10_000, net: 8_000, status: 'cancelled' }] })
  await refund(b6, await pay(b6, 10_000, '2019-04-21T10:00:00Z'), 10_000, '2019-04-22T10:00:00Z')
  // A company day run on credit, still to be paid
  await booking({ at: '2019-04-20', onDate: '2019-04-22', total: 70_000, email: 'measures-company@example.com', company, status: 'confirmed', credit: { at: '2019-04-20', due: '2019-04-24' }, lines: [{ amount: 70_000, status: 'held' }] })
  // Another host's April
  made.host2 = randomUUID()
  const host2 = `measures-host-${s.toLowerCase()}`
  await q(`INSERT INTO organization (id, name, slug, is_host, host_since) VALUES ($1, 'Measures Host', $2, true, '2019-01-01')`, [made.host2, host2])
  const h2 = await booking({ host: made.host2, at: '2019-04-09', onDate: '2019-04-12', total: 50_000, phone: '+233200007777', lines: [{ amount: 50_000, status: 'held' }] })
  await refund(h2, await pay(h2, 50_000, '2019-04-10T10:00:00Z'), 5_000, '2019-04-11T10:00:00Z')
  // Two bookings on Airbnb, one of two nights, and a night closed by hand
  made.feed = randomUUID()
  await q(`INSERT INTO channel_feed (id, organization_id, product_id, channel, name, import_url) VALUES ($1, $2, $3, 'airbnb', 'Airbnb', 'https://example.com/measures.ics')`, [made.feed, host, flat])
  for (const [night, first, kind] of [['2019-05-03', '2019-05-03', 'booking'], ['2019-05-04', '2019-05-03', 'booking'], ['2019-05-09', '2019-05-09', 'booking'], ['2019-05-12', '2019-05-12', 'closed']]) await q(`INSERT INTO channel_night (feed_id, on_date, organization_id, kind, event_on, first_seen_at) VALUES ($1, $2, $3, $4, $5, '2019-04-15')`, [made.feed, night, host, kind, first])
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

  // What 82Brands typed (#1091): three months of costs, balances where 50,000 went from Paystack to the bank between two days, and ads on three channels: one stopped on the 12th, one first entered after its booking
  const enter = (kind, day, line, amount, campaign = '') => q(`INSERT INTO rule_entry (id, organization_id, kind, day, line, campaign, amount_pesewas, how) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, 'typed')`, [platform, kind, day, line, campaign, amount])
  for (const [m, people, tools] of [['02', 40_000, 10_000], ['03', 40_000, 10_000], ['04', 70_000, 30_000]]) for (const [line, amount] of Object.entries({ people, tools, scouts: 0, marketing: 0, legal: 0, one_offs: 0 })) await enter('cost', `2019-${m}-01`, line, amount)
  await enter('cash', '2019-04-20', 'bank', 999_999)
  await enter('cash', '2019-04-26', 'bank', 300_000)
  await enter('cash', '2019-04-26', 'paystack', 50_000)
  await enter('cash', '2019-04-28', 'bank', 350_000)
  await enter('spend', '2019-04-10', 'instagram', 2_000)
  await enter('spend', '2019-04-11', 'instagram', 1_000, 'easter')
  await enter('spend', '2019-04-11', 'instagram', 0)
  await enter('spend', '2019-04-12', 'instagram', 0)
  await enter('spend', '2019-04-29', 'tiktok', 500)
  await enter('spend', '2019-04-20', 'whatsapp', 100)
  await enter('spend', '2019-04-21', 'whatsapp', 0)
  // Calls the AI gateway refused (#1093): a tool that isn't the desk's, a photo to a desk that may look at none, and one in the question count for R34 (#1330); a desk that is off, its photo settings and a bad file don't. An event is never deleted (D402), so the ones from an earlier run are counted first
  const PAST_ITS_LIST = ['not_its_tool', 'no_photos', 'photo_in_question']
  const refusedBefore = Number((await one(`SELECT count(*) AS n FROM activity_event WHERE action = 'ai.refused' AND at < '2019-05-01' AND facts->>'reason' = ANY($1)`, [PAST_ITS_LIST])).n)
  for (const reason of [...PAST_ITS_LIST, 'switched_off', 'photos_off', 'photo_limits', 'not_a_photo']) await q(`INSERT INTO activity_event (id, at, level, kind, actor_kind, action, subject_type, subject_id, facts) VALUES (gen_random_uuid(), '2019-04-28T10:00:00Z', 'platform', 'system', 'system', 'ai.refused', 'ai_desk', 'sales', $1)`, [{ desk: 'sales', reason }])

  // A hunt's sponsor (#1338): agreed and invoiced, its money in April; another's came a day after the year asked about
  const sponsorId = randomUUID()
  made.sponsor = sponsorId
  await q(`INSERT INTO sponsor (id, organization_id, kind, name) SELECT $1, id, 'mall', 'Measures mall' FROM organization WHERE is_platform ORDER BY created_at LIMIT 1`, [sponsorId])
  for (const [on, funds, seq] of [['2019-04-20', 12000, 1], ['2019-05-20', 90000, 2], ['2019-04-22', 3000, null]]) {
    const id = randomUUID()
    await q(`INSERT INTO hunt_sponsor (id, organization_id, sponsor_id, title, on_date, places, funds_pesewas, received_on, received_reference) SELECT $1, organization_id, id, 'Measures hunt', $2, '["cards"]', $3, $2, 'GCB 1' FROM sponsor WHERE id = $4`, [id, on, funds, sponsorId])
    if (!seq) continue
    if (seq === 1) await q(`INSERT INTO sponsor_invoice (id, organization_id, hunt_sponsor_id, year, seq, number, content, total_pesewas, voided_at, void_reason) SELECT gen_random_uuid(), organization_id, id, 2019, 9, 'SPN-2019-0009', '{"taxes":[{"label":"VAT","rateBp":2000,"amountPesewas":6000}]}', 12000, now(), 'Wrong name' FROM hunt_sponsor WHERE id = $1`, [id])
    await q(`INSERT INTO sponsor_invoice (id, organization_id, hunt_sponsor_id, year, seq, number, content, total_pesewas) SELECT gen_random_uuid(), organization_id, id, 2019, $2::int, 'SPN-2019-000' || $2, $3, $4 FROM hunt_sponsor WHERE id = $1`, [id, seq, JSON.stringify({ taxes: [{ label: 'VAT', rateBp: 2000, amountPesewas: funds / 6 }] }), funds])
  }

  r = await work('2019-04-01', '2019-05-15')
  const ran45 = await one(`SELECT outcome, facts, actor_user_id FROM activity_event WHERE action = 'rules.measured' ORDER BY at DESC LIMIT 1`)
  check(r.json.days === 45 && ran45?.outcome === 'success' && ran45.facts.days === 45 && ran45.facts.byHand === true && ran45.facts.skipped === 0 && !!ran45.actor_user_id, `45 days asked for and worked out, none failed, and the event log says who asked (${JSON.stringify(ran45?.facts)})`)

  console.log('== what is kept equals Reports for the same month (D370)')
  const compare = async (why) => {
    const sums = { kept: 0, spent: 0, refunds: 0, takings: 0 }
    for (const [slug, name] of [['senchi', 'Senchi'], [host2, 'the other host']]) {
      const april = await reports('2019-04', slug)
      const [mine, back] = [(await at('kept_share_30d', '2019-04-30', `&host=${slug}`))[''], (await at('refund_share_60d', '2019-04-30', `&host=${slug}`))['']]
      const spent = april.takingsPesewas - april.refundsPesewas
      check(mine.top === april.keptPesewas && mine.bottom === spent, `${why}, ${name}: kept ${mine.top} of ${mine.bottom}; Reports ${april.keptPesewas} of ${spent}`)
      check(back.top === april.refundsPesewas && back.bottom === april.takingsPesewas, `${why}, ${name}: refunds ${back.top} of ${back.bottom}; Reports ${april.refundsPesewas} of ${april.takingsPesewas}`)
      sums.kept += april.keptPesewas; sums.spent += spent; sums.refunds += april.refundsPesewas; sums.takings += april.takingsPesewas
    }
    const [all, back] = [(await at('kept_share_30d', '2019-04-30'))[''], (await at('refund_share_60d', '2019-04-30'))['']]
    check(all.top === sums.kept && all.bottom === sums.spent && back.top === sums.refunds && back.bottom === sums.takings, `${why}, the platform: the two added up (kept ${all.top} of ${all.bottom}, refunds ${back.top} of ${back.bottom})`)
  }
  await compare('April')
  // Senchi: 440,000 in, 75,000 back; fee 1.95% of 230,000; taxes 5,000; partners 75,000; affiliate 2,000; host 34,000; subscription 3,000
  const senchi = await at('kept_share_30d', '2019-04-30', '&host=senchi')
  same(`${senchi[''].top} ${senchi[''].value}`, '247515 6781', 'Senchi kept in April, and its share')
  same(`${senchi.once_listed.top} ${senchi.once_listed.value}`, '217515 5959', 'less a stop that is over and on no payout yet')
  // The other: 50,000 in, 5,000 back, fee 975
  same((await at('kept_share_30d', '2019-04-30', `&host=${host2}`))[''].top, 44_025, 'the other host\'s')
  same((await at('kept_share_30d', '2019-04-30'))[''].value, 7111, 'the platform\'s share')
  const mid = (await at('kept_share_30d', '2019-04-15', '&host=senchi'))['']
  same(`${mid.top} ${mid.value}`, '58795 3920', 'Senchi in the 30 days to 15 April, with half the month\'s subscription')

  console.log('== the others, by hand')
  const read = async (measure, day) => Object.fromEntries(Object.entries(await at(measure, day)).map(([k, p]) => [k, p.value]))
  const vat = await read('vat_turnover_12m', '2019-04-30')
  // 405,000 and 296,000 from guests, and 13,000 from sponsors: 12,000 less the 2,000 of taxes its standing invoice says (a void one said 6,000), and 3,000 that came with none (#1338)
  same(`${vat.guest_price} ${vat.margin}`, '418000 309000', 'sales for VAT, on guest price and on margin, a hunt\'s sponsor in both')
  const back = await read('refund_share_60d', '2019-04-30')
  same(`${back['']} ${back[`partner:${p1}`]} ${back[`partner:${p2}`]}`, '1633 125 7500', 'refunds: all, and each partner\'s: a no is its own partner\'s, a guest\'s change of mind nobody\'s')
  const comp = await read('company_concentration_12m', '2019-04-30')
  same(comp[`company:${company}`], 5618, 'one company\'s share of what we kept')
  const again = await read('repeat_rate_12m', '2019-04-30')
  same(`${again.guests} ${again.companies}`, '3333 0', 'guests and companies who came back')
  same((await read('group_loop_6m', '2019-04-30'))[''], 100, 'one trip, one person who then planned their own')
  same((await read('group_loop_6m', '2019-04-19'))[''], 0, 'and none before they did')
  const wentOn = (await at('group_loop_6m', '2019-04-30')).people
  same(`${wentOn.top} of ${wentOn.bottom}: ${wentOn.value}`, '1 of 2: 5000', 'and of the two people on it, neither of whom had planned one, the share who then did (#1100)')
  const channels = await read('channel_dependency', '2019-04-30')
  same(`${channels['']} ${channels['channel:airbnb']} ${channels['channel:instagram']} ${channels['channel:whatsapp'] ?? 'none'} ${channels.direct}`, '2857 2857 1429 none 5714', 'channels: the largest, Airbnb\'s two, Instagram; a friend\'s invite is direct')
  const asks = await read('partner_answers', '2019-04-30')
  same(`${asks['']} ${asks.in_time} ${asks[`partner:${p1}`]} ${asks[`partner:${p2}`]}`, '5000 5000 10000 0', 'asks: a yes, in time, each partner')
  same((await read('partner_concentration_90d', '2019-04-30'))[`partner:${p1}`], 10_000, 'one partner\'s share of what partners are owed')
  same(`${(await read('partner_paid_days', '2019-04-20'))['']} ${(await read('partner_paid_days', '2019-05-04'))['']}`, '5 9', 'days to pay a partner: paid in 5, then one still waiting after 9')
  same((await read('bookings_per_partner', '2019-05-15'))[`partner:${p1}`], 2, 'a partner\'s bookings in April')
  same((await read('stop_rating_last10', '2019-04-30'))[`product:${boat}`], 400, 'a stop\'s average stars, in hundredths')
  same((await read('codes_budget', '2019-04-30'))[''], 1_000, 'what codes gave away')
  same((await read('quote_coverage', '2019-04-30'))[''], 3, 'companies\' quotes sent: a Company\'s, and those to a company and an institution still being won')
  same((await admin('GET', '/api/admin/control-room/behind?measure=quote_coverage&part=&day=2019-04-30')).json.sections[0].all, 3, 'and the list behind the figure has the same ones')
  same((await read('review_asked', '2019-04-30'))[''], 5_000, 'trips asked how it was')
  const gate = await read('gates', '2019-04-30')
  same(`${gate.g1_bookings} ${gate.g1_company_days} ${gate.g1_ratings} ${gate.g1_kept} ${gate.g2_partners} ${gate.g3_sales}`, '5 1 2 7111 1 410000', 'the gates: bookings, a company day on credit, ratings, kept, partners tried, sales')
  same((await read('gates', '2019-05-10')).g1_company_days, 2, 'a second company day counts once it is over')

  console.log('== what the typed figures give')
  const won = await at('cost_to_win', '2019-04-30')
  same(['channel', 'share', 'day_out', 'day_out_share'].map(k => won[`${k}:instagram`].value).join(' '), '3000 3000 3000 3000', 'Instagram: a booking\'s cost, its share of what the booking left, and the same for a day out')
  same(`${won['campaign:instagram:easter'].value} ${won['campaign:instagram:easter'].top}`, 'null 1000', 'its easter campaign spent and won none of its own')
  same(`${won['channel:whatsapp'].value} ${won['channel:whatsapp'].bottom}`, 'null 0', 'WhatsApp\'s booking came before anyone said what it cost, so it isn\'t counted')
  check(won['channel:tiktok'].why === 'needs_spend' && won[''].why === 'needs_spend', `TikTok's 30 April was never entered, so it waits: ${won['channel:tiktok'].words}`)
  const before30 = await at('cost_to_win', '2019-04-29')
  check(before30['channel:tiktok'].why === 'no_bookings' && before30['channel:tiktok'].top === 500 && before30[''].top === 3_600, `the day before it had spent and won nothing: ${before30['channel:tiktok'].words} (${before30['channel:tiktok'].top})`)
  const costs = async () => { const [share, cash] = [await at('fixed_cost_share_quarter', '2019-04-30'), await at('cash_reserve', '2019-04-30')]; return [share[''], cash['']].map(x => x.value ?? x.why).join(' ') }
  same(await costs(), 'needs_spend needs_spend', 'and so do the share that costs take and the reserve, as ads are a cost')
  const april = async () => { const [g, s] = [await at('gates', '2019-04-30'), await at('stop_rules', '2019-04-30')]; return [g.g2_months, g.break_even_sales, s.months_above_break_even].map(x => x.value ?? x.why).join(' ') }
  same(await april(), 'needs_spend needs_spend needs_spend', 'so April can\'t be said to be above break-even or not')
  same((await read('gates', '2019-04-29')).g2_months, 0, 'the months before it weren\'t')
  await enter('spend', '2019-04-30', 'tiktok', 0)
  await work('2019-04-30', '2019-04-30')
  same(await april(), '1 95443 1', 'entered: months above in a row, the guest spend a month needs for costs and ads, and how many were above')
  same((await read('cost_to_win', '2019-04-30'))[''], 3_600, 'all the ads over all they won')
  same(await costs(), '6984 455', 'three months\' costs and ads, of what was kept in them; and months of them in hand, a tenth of April\'s guest spend set aside')
  same((await read('stop_rules', '2019-04-30')).reserve, 455, 'the stop rules read the same reserve')
  await q(`DELETE FROM rule_entry WHERE day = '2019-03-01' AND line = 'legal'`)
  await work('2019-04-30', '2019-04-30')
  same(await april(), 'needs_costs needs_costs 1', 'with a line of March missing, how many in a row isn\'t known; that one was above is')
  await enter('cost', '2019-03-01', 'legal', 0)
  await work('2019-04-30', '2019-05-15')
  const [tried, triedBefore] = [await read('agent_actions', '2019-04-30'), await read('agent_actions', '2019-04-27')]
  check(tried[''] === refusedBefore + PAST_ITS_LIST.length && tried['desk:sales'] === refusedBefore + PAST_ITS_LIST.length && tried['desk:finance'] === 0 && triedBefore[''] === 0, `calls an AI desk's own list refused, a photo it may not see among them, not one refused because it or its photos were off, or for a bad file (${tried['']} of ${refusedBefore + PAST_ITS_LIST.length}, and ${triedBefore['']} before)`)

  console.log('== no value says why, never 0')
  await workNow()
  const none = await admin('GET', `${API}/kept_share_30d?from=2019-04-04&to=2019-04-04`)
  check(none.json.days[0].parts[0].value === null && none.json.days[0].parts[0].why === 'no_sales' && none.json.days[0].parts[0].words === 'Nothing was sold in these dates', `a day before anything was sold: ${none.json.days[0].parts[0].words}`)
  const quarter = (await at('stop_rules', '2019-04-30')).quarter_kept
  check(quarter.value === null && quarter.why === 'no_sales', `the quarter before: ${quarter.words}`)
  const [noCosts, noCash] = [(await at('cash_reserve', '2019-04-10'))[''], (await at('cash_reserve', '2019-05-10'))['']]
  check(noCosts.why === 'needs_costs' && noCash.why === 'needs_cash', `the cash reserve: ${noCosts.words} (January), ${noCash.words} (the last is over a week old)`)
  const latest = (await admin('GET', API)).json.measures
  // Every measure in the code's own table, never a number typed here; `guide_interest` is only watched, so no rule names it (D516)
  const table = readFileSync(new URL('../layers/rules/server/measures/work.ts', import.meta.url), 'utf8')
  const all = [...table.slice(table.indexOf('export const MEASURES')).matchAll(/^ {2}([a-z0-9_]+): \{ work: /gm)].map(m => m[1])
  const missing = all.filter(n => !latest.some(m => m.measure === n))
  const odd = latest.filter(m => (m.measure === 'guide_interest' ? m.rule != null : !/^R\d+$/.test(m.rule)) || !m.parts.length || m.parts.some(p => (p.value === null) !== !!p.why)).map(m => m.measure)
  check(all.length > 40 && latest.length === all.length && !missing.length && !odd.length, `all ${all.length} measures have an answer, each a value or why not (${latest.length}; missing: ${missing.join(', ') || 'none'}; odd: ${odd.join(', ') || 'none'})`)
  check(latest.find(m => m.measure === 'partner_concentration_90d') && (await at('partner_concentration_90d', '2019-04-30'))[`partner:${p1}`].name === 'Dodi World', 'a partner is shown by name')

  console.log('== working out again changes nothing')
  const series = () => q(`SELECT organization_id, measure, day::text, part, value, unit, top, bottom, why FROM rule_measure WHERE day BETWEEN '2019-04-01' AND '2019-05-15' ORDER BY 1, 2, 3, 4`)
  const first = JSON.stringify(await series())
  await work('2019-04-01', '2019-05-15')
  check(JSON.stringify(await series()) === first, `${JSON.parse(first).length} answers, the same twice`)
  await q(`UPDATE group_member SET phone = NULL WHERE group_id = ANY($1)`, [made.plans])
  await q(`UPDATE group_plan SET forgotten_at = now() WHERE id = ANY($1)`, [made.plans])
  await q(`UPDATE product SET tested_on = current_date WHERE id = $1`, [boat])
  await work('2019-04-01', '2019-05-16')
  check(JSON.stringify(await series()) === first, 'nor does forgetting the group, or the partner\'s one product being tried again')
  const gone = (await at('group_loop_6m', '2019-05-16'))['']
  check(gone.value === null && gone.why === 'forgotten', `a day first asked about after that says so: ${gone.words}`)
  check(!/MSR|Measures|measures-|\+?23320000/i.test(first), 'and no guest, code or number in any of them')

  // A lower-rated stop than the boat, on sale on one day and off it by the next (#1223)
  console.log('== a stop taken off sale leaves the ratings')
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, description, price_basis, net_rate_pesewas, markup_percent, guest_price_pesewas, booking_mode, status, rate_in_writing, rate_is_estimate, terms_on_file, tested_on)
    VALUES ($1, $2, $2, $3, 'experience', 'Measures canoe', 'A canoe for the measures check.', 'per_person', 10000, 15, 11800, 'instant', 'published', true, false, true, '2019-03-01')`, [canoe, host, `measures-canoe-${s.toLowerCase()}`])
  await q(`INSERT INTO trip_rating (id, organization_id, booking_id, product_id, stars, created_at) VALUES (gen_random_uuid(), $1, $2, $3, 2, '2019-04-27')`, [host, b1.id, canoe])
  const stars = async day => await at('stop_rating_last10', day)
  const listed = async day => (await admin('GET', `/api/admin/control-room/behind?measure=stop_rating_last10&part=&day=${day}`)).json.sections[0].rows.filter(x => x.note.startsWith('Measures canoe')).length
  await work('2019-05-17', '2019-05-17')
  const on = await stars('2019-05-17')
  same(`${on[''].value} ${on[`product:${canoe}`]?.value}`, '200 200', 'on sale, the lowest average is its own')
  same(await listed('2019-05-17'), 1, 'and its rating is listed behind the figure')
  await q(`UPDATE product SET status = 'unpublished' WHERE id = $1`, [canoe])
  await work('2019-05-17', '2019-05-18')
  const off = await stars('2019-05-18')
  same(`${off[''].value} ${off[`product:${canoe}`]?.value ?? 'no part'}`, '400 no part', 'off sale, the lowest average moves to the next one')
  same(await listed('2019-05-18'), 0, 'and it is no longer listed behind the figure')
  same((await stars('2019-05-17'))[''].value, 200, 'a day answered while it was on sale keeps its answer')

  console.log('== a refund that comes in late puts earlier days right')
  const [before21, before22] = [(await at('kept_share_30d', '2019-04-21'))[''], (await at('kept_share_30d', '2019-04-22'))['']]
  await refund(b1, b1Paid, 15_000, '2019-04-22T09:00:00Z')
  await work('2019-04-15', '2019-05-15')
  const [after21, after22] = [(await at('kept_share_30d', '2019-04-21'))[''], (await at('kept_share_30d', '2019-04-22'))['']]
  same(after21.value, before21.value, 'the day before it is as it was')
  same(after22.bottom, before22.bottom - 15_000, 'its own day has it')
  await compare('April with the late refund')

  console.log('== how things stand now')
  const now = async () => {
    await workNow()
    const [waits, quotes, late, sale, ads, ai, tests, leads] = await Promise.all(['stops_confirmed_by', 'quote_turnaround', 'company_overdue', 'product_on_sale', 'ads_need_ratings', 'ai_spend', 'ai_tests', 'lead_next_step_age'].map(m => at(m, today)))
    return { waits: waits[''], quotes: quotes.waiting, leadQuotes: quotes.leads, leads, late, sale: sale[''], ads, ai: ai.concierge, desk: ai['desk:finance'], tests }
  }
  const was = await now()
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  await booking({ at: new Date(), onDate: tomorrow, total: 1_000, phone: '+233200005555', status: 'awaiting_partner', lines: [{ partner: p1, amount: 600, net: 500, status: 'requested' }, { partner: p2, amount: 400, net: 300 }] })
  await booking({ at: new Date(Date.now() - 100.5 * 3_600_000), onDate: tomorrow, total: null, phone: '+233200005555', status: 'requested', lines: [] })
  await q(`UPDATE product SET required_checks = '{insurance}' WHERE id = $1`, [boat])
  // A lead nobody has given a next step in 4,000 days, and its quote: asked 60 hours ago, first sent 50 ago (10 hours), sent again an hour ago
  const [lead] = await q(`INSERT INTO pipeline_lead (id, organization_id, kind, name, stage, next_changed_at) VALUES (gen_random_uuid(), $1, 'company', 'Measures check', 'talking', now() - interval '4000 days') RETURNING id`, [platform])
  made.lead = lead.id
  const requoted = await booking({ at: new Date(Date.now() - 60 * 3_600_000), onDate: tomorrow, total: 1_000, phone: '+233200005555', status: 'expired', quotedAt: new Date(Date.now() - 3_600_000), lines: [] })
  await q(`INSERT INTO pipeline_quote (id, organization_id, lead_id, booking_id, asked_at, quoted_at) VALUES (gen_random_uuid(), $1, $2, $3, now() - interval '60 hours', now() - interval '50 hours')`, [platform, lead.id, requoted.id])
  const month = `${today.slice(0, 7)}-01`
  made.spend = (await one('SELECT cost_micro_usd AS n FROM concierge_spend WHERE month = $1', [month]))?.n ?? null
  await q(`INSERT INTO concierge_spend (month, cost_micro_usd) VALUES ($1, 1000000) ON CONFLICT (month) DO UPDATE SET cost_micro_usd = concierge_spend.cost_micro_usd + 1000000`, [month])
  made.desk = (await one(`SELECT cost_micro_usd AS n FROM ai_desk_spend WHERE desk = 'finance' AND month = $1`, [month]))?.n ?? null
  await q(`INSERT INTO ai_desk_spend (desk, month, cost_micro_usd) VALUES ('finance', $1, 2000000) ON CONFLICT (desk, month) DO UPDATE SET cost_micro_usd = ai_desk_spend.cost_micro_usd + 2000000`, [month])
  const rate = (await admin('GET', '/api/admin/concierge')).json?.settings?.usdToCedis ?? 12.8
  const is = await now()
  check(is.waits.top === was.waits.top + 1 && is.waits.bottom === was.waits.bottom + 2, `tomorrow's stops waiting for a yes: ${was.waits.top} of ${was.waits.bottom}, then ${is.waits.top} of ${is.waits.bottom}`)
  same(is.quotes.value, Math.max(was.quotes.value, 100), 'hours the longest quote request has waited')
  same(`${is.leads[''].value} ${is.leads.without.value - was.leads.without.value}`, '4000 1', 'days a lead has gone without a dated next step, and one more without')
  same(`${was.leadQuotes.value ?? was.leadQuotes.why} ${is.leadQuotes.value} ${is.leadQuotes.bottom}`, 'no_quotes 10 1', 'hours a lead waited for its first quote, whatever was sent again since')
  same(is.late[`company:${company}`].value, Math.round((Date.parse(today) - Date.parse('2019-04-24')) / 86_400_000), 'days a company is past its due day')
  same(is.late[`used:${company}`].value, 7_000, 'what it owes, of its credit limit')
  check(is.sale.top === was.sale.top + 1 && is.sale.bottom === was.sale.bottom, `a product on sale without a paper it needs: ${was.sale.top}, then ${is.sale.top} of ${is.sale.bottom}`)
  same(is.ads[`product:${boat}`].value, 2, 'ratings a product on sale has')
  check(Math.abs(is.ai.value - was.ai.value - rate * 100) <= 1, `a dollar of the concierge at today's rate: ${was.ai.value}, then ${is.ai.value}`)
  check(Math.abs(is.desk.value - was.desk.value - rate * 200) <= 1, `and two dollars of the Finance desk: ${was.desk.value}, then ${is.desk.value}`)
  check(Object.keys(is.tests).length === 14 && Object.values(is.tests).every(t => t.why === 'not_tested' ? t.value === null : t.value !== null), `each AI desk's tests, or that none is on file: ${is.tests['desk:finance'].words}`)

  console.log('== the jobs')
  const clocks = Object.fromEntries((await q(`SELECT name, cron, timezone FROM pgboss.schedule WHERE name LIKE 'rules.%'`)).map(x => [x.name, `${x.cron} ${x.timezone}`]))
  check(clocks['rules.measures'] === '37 6 * * * Africa/Accra' && clocks['rules.measures-now'] === '7 * * * * Africa/Accra', `each night and each hour (${JSON.stringify(clocks)})`)
  await q(`DELETE FROM rule_measure WHERE day > '2020-01-01'`)
  check(await ended(await boss.send('rules.measures', {})) === 'completed' && await workNow() === 'completed', 'both run')
  const days = async () => (await q(`SELECT measure, count(DISTINCT day)::int AS n, min(day)::text AS from, max(day)::text AS to FROM rule_measure WHERE organization_id = $1 AND day > current_date - 40 AND measure IN ('kept_share_30d', 'product_on_sale') GROUP BY 1 ORDER BY 1`, [platform])).map(x => `${x.measure} ${x.n} to ${x.to}`).join('; ')
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
  const want = `kept_share_30d 36 to ${yesterday}; product_on_sale 1 to ${today}`
  const got = await days()
  check(got === want, `the night's run is yesterday and the 35 days before it; the hour's is today (${got})`)
  const older = (await q(`SELECT DISTINCT day::text FROM rule_measure WHERE organization_id = $1 AND day <= current_date - 40 AND day > '2020-01-01' AND measure = 'kept_share_30d' ORDER BY 1`, [platform])).map(x => x.day)
  const isEnd = d => new Date(Date.parse(d) + 86_400_000).toISOString().slice(8, 10) === '01'
  check(older.length >= 10 && older.length <= 12 && older.every(isEnd), `and the ends of the year's months before that (${older.length}, from ${older[0]})`)
  const ran = await one(`SELECT facts, level FROM activity_event WHERE action = 'rules.measured' AND actor_kind = 'job' ORDER BY at DESC LIMIT 1`)
  check(ran?.level === 'platform' && ran.facts.days >= 36 + older.length && ran.facts.skipped === 0, `the event log has the run, for 82Brands alone (${JSON.stringify(ran?.facts)})`)
}
finally {
  await boss.stop({ graceful: false }).catch(() => {})
  const ids = made.bookings.map(b => b.id)
  for (const t of ['trip_rating', 'affiliate_earning', 'message_log', 'payment_refund', 'bank_transfer']) await q(`DELETE FROM ${t} WHERE booking_id = ANY($1)`, [ids])
  await q('DELETE FROM payout_item WHERE payout_id = ANY($1)', [made.payouts])
  await q('DELETE FROM payout WHERE id = ANY($1)', [made.payouts])
  if (made.spend !== undefined) {
    const month = `${new Date().toISOString().slice(0, 7)}-01`
    if (made.spend === null) await q('DELETE FROM concierge_spend WHERE month = $1', [month])
    else await q('UPDATE concierge_spend SET cost_micro_usd = $2 WHERE month = $1', [month, made.spend])
    if (made.desk === null) await q(`DELETE FROM ai_desk_spend WHERE desk = 'finance' AND month = $1`, [month])
    else if (made.desk !== undefined) await q(`UPDATE ai_desk_spend SET cost_micro_usd = $2 WHERE desk = 'finance' AND month = $1`, [month, made.desk])
  }
  if (made.sponsor) {
    await q('DELETE FROM sponsor_invoice WHERE hunt_sponsor_id IN (SELECT id FROM hunt_sponsor WHERE sponsor_id = $1)', [made.sponsor])
    await q('DELETE FROM hunt_sponsor WHERE sponsor_id = $1', [made.sponsor])
    await q('DELETE FROM sponsor WHERE id = $1', [made.sponsor])
  }
  if (made.lead) await q('DELETE FROM pipeline_lead WHERE id = $1', [made.lead])
  if (made.leads.length) await q('DELETE FROM pipeline_lead WHERE id = ANY($1)', [made.leads])
  if (made.feed) await q('DELETE FROM channel_feed WHERE id = $1', [made.feed])
  await q('DELETE FROM payment WHERE booking_id = ANY($1)', [ids])
  await q('DELETE FROM booking WHERE id = ANY($1)', [ids])
  await q('DELETE FROM promo_code WHERE code = $1', [`MEASURES${s}`])
  await q('DELETE FROM group_plan WHERE id = ANY($1)', [made.plans])
  await q('DELETE FROM corporate_account WHERE id = ANY($1)', [made.companies])
  await q('DELETE FROM gift_card WHERE id = ANY($1)', [made.cards])
  await q('DELETE FROM affiliate WHERE id = ANY($1)', [made.affiliates])
  await q('DELETE FROM product WHERE id = ANY($1)', [[boat, canoe]])
  await q(`DELETE FROM host_charge WHERE organization_id = $1 AND month = '2019-04-01'`, [host])
  if (made.since) await q('UPDATE partnership SET created_at = $3 WHERE host_organization_id = $1 AND partner_organization_id = $2', [host, p1, made.since])
  if (made.user) await q('DELETE FROM "user" WHERE id = $1', [made.user])
  await q(`DELETE FROM rule_entry WHERE day < '2020-01-01'`)
  await q('DELETE FROM rule_measure')
  await q('INSERT INTO rule_measure SELECT * FROM measures_before')
  if (made.host2) await q('DELETE FROM organization WHERE id = $1', [made.host2])
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} measures check(s) failed`)
  process.exit(1)
}
console.log('\nAll measures checks passed')
