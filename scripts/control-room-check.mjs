#!/usr/bin/env node
/**
 * System → Control room (#1088, D446), against a running server and its
 * database:
 *
 * - signed out is 401, a signed-in user and a host's own admin 403 on every
 *   route, and the page is 404 to that admin;
 * - a red rule shows its response, a missing number its reason and never a
 *   colour, an old one that it is out of date, and AI work that waits for a
 *   person is a button on its rule;
 * - each figure's rows add up to it: a small April 2018 is written as the app
 *   leaves one, the server works the measures out, and what is listed behind
 *   each is held to the measure's own top and bottom; an area is opened with
 *   some of the atlas in it, or R23 has no figure to hold (#1246);
 * - no guest's name, phone or email is in any answer;
 * - the week: each rule as it stood, by the limits of that day, and what
 *   changed since the week before.
 *
 * Usage: NODE_ENV=test node scripts/control-room-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Puts the series,
 * the entries and the settings back and removes what it made, but for lines
 * in the event log.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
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
const [admin, plain, hostAdmin, anon] = [person(H), person(H), person(H), person(H)]
const API = '/api/admin/control-room'
const PAGE = '/admin/82brands/system/control-room'
const s = randomUUID().slice(0, 4).toUpperCase().replace(/[01IOL]/g, 'X')
const people = { plain: { email: `control-plain-${s.toLowerCase()}@example.com`, password: `Control-${randomUUID()}` }, host: { email: `control-host-${s.toLowerCase()}@example.com`, password: `Control-${randomUUID()}` } }
const PHONE = '+233200007777'
const GUEST = 'Control Guest'
// Who to ask for at an experience in the atlas: never behind a figure either (D455)
const OWNER = 'Control Owner'
const OWNER_PHONE = '+233200008888'
const made = { bookings: [], payouts: [], company: null, users: [], task: null, area: null, entries: [] }

const orgs = Object.fromEntries((await q('SELECT slug, id FROM organization')).map(o => [o.slug, o.id]))
const [host, p1, p2, platform] = [orgs.senchi, orgs['dodi-world'], orgs['afrikiko-riverfront'], orgs['82brands']]
const product = (await one(`SELECT id FROM product WHERE organization_id = $1 AND supplier_organization_id = $2 LIMIT 1`, [host, p1]))?.id
if (!host || !p1 || !p2 || !platform || !product) throw new Error('Seed the catalogue first')

const day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const same = (got, want, label) => check(got === want, `${label}: ${got}${got === want ? '' : ` (wanted ${want})`}`)
const put = (measure, on, part, unit, value, more = {}) => q('INSERT INTO rule_measure (id, organization_id, measure, day, part, unit, value, top, bottom, why, worked_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [platform, measure, on, part, unit, value, more.top ?? null, more.bottom ?? null, more.why ?? null, more.at ?? new Date()])

/** Puts the sys-admin's own place in the host's team back, if this took it */
let putBack = null
let nth = 0
async function booking(o) {
  const id = randomUUID()
  const code = `CTL${s[0]}-${s.slice(1)}${'ABCDEFGHJKMN'[nth++]}XX`.slice(0, 11)
  await q(`INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, total_pesewas, contact_name, contact_phone, contact_email, terms_accepted_at, corporate_account_id, source, created_at)
    VALUES ($1, $2, $3, gen_random_uuid(), 'x', 'lake-day-out', 'completed', $4, 2, $5, $6, $7, 'control-guest@example.com', $8, $9, $10, $8)`, [id, host, code, o.onDate, o.total, GUEST, PHONE, o.at, o.company ?? null, o.source ?? null])
  const payer = randomUUID()
  await q('INSERT INTO booking_payer (id, organization_id, booking_id, number, is_organiser) VALUES ($1, $2, $3, 1, true)', [payer, host, id])
  const b = { id, code, lines: [] }
  made.bookings.push(b)
  for (const [i, l] of o.lines.entries()) {
    const line = randomUUID()
    b.lines.push(line)
    await q(`INSERT INTO booking_line (id, organization_id, booking_id, product_id, supplier_organization_id, product_slug, label, booking_mode, sort_order, on_date, status, units, unit_price_pesewas, amount_pesewas, unit_net_pesewas, asked, partner_due_at, answered_at)
      VALUES ($1, $2, $3, $4, $5, 'x', 'x', 'on_request', $6, $7, 'accepted', 1, $8, $8, $9, true, $10, $10)`, [line, host, id, l.product ?? null, l.partner, i, o.onDate, l.amount, l.net, o.at])
  }
  const payment = randomUUID()
  await q(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paid_at, method) VALUES ($1, $2, $3, $4, 'full', 1, $5, $6, 'success', $7, 'paystack')`, [payment, host, id, payer, `${code}-1`, o.total, o.at])
  if (o.back) await q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, processed_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, 'admin', 'processed', '2018-04-20T10:00:00Z')`, [host, id, payment, o.back])
  return b
}

// The server's own runs, at 7 past each hour and at 06:37, write the rows this one does: keep clear of them
const ownRun = d => (d.getUTCMinutes() >= 5 && d.getUTCMinutes() <= 8) || (d.getUTCHours() === 6 && d.getUTCMinutes() >= 35 && d.getUTCMinutes() <= 40)
await waitFor(async () => new Date(), d => !ownRun(d), { ceilingMs: 480_000 })
await q('CREATE TEMP TABLE control_measures AS SELECT * FROM rule_measure')
await q('CREATE TEMP TABLE control_entries AS SELECT * FROM rule_entry')
await q(`CREATE TEMP TABLE control_settings AS SELECT * FROM platform_setting WHERE key IN ('rules.r16', 'rules.r31', 'rules.control-room')`)
await q(`CREATE TEMP TABLE control_changes AS SELECT * FROM setting_change WHERE key IN ('rules.r16', 'rules.r31', 'rules.control-room')`)
try {
  await q(`DELETE FROM platform_setting WHERE key IN ('rules.r16', 'rules.r31', 'rules.control-room')`)
  await q(`DELETE FROM setting_change WHERE key IN ('rules.r16', 'rules.r31', 'rules.control-room')`)
  await q('DELETE FROM rule_measure')
  await q('DELETE FROM rule_entry')
  // The stop dates as far off as they go, so the day this runs on doesn't matter
  await q(`INSERT INTO platform_setting (key, value) VALUES ('rules.r31', '{"firstDay": "2029-03-31", "secondDay": "2029-06-30", "firstBookings": 40, "firstCompanyDays": 4, "keptPercent": 18, "reserveMonths": 1, "level": 1}')`)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  for (const k of ['plain', 'host']) {
    r = await admin('POST', '/api/auth/admin/create-user', { ...people[k], name: `Control ${k}`, role: 'user' })
    made.users.push(r.json?.user?.id)
    await q('UPDATE "user" SET email_verified = true WHERE id = $1', [made.users.at(-1)])
  }
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'admin', now())`, [randomUUID(), host, made.users[1]])
  for (const [who, k] of [[plain, 'plain'], [hostAdmin, 'host']]) if ((r = await who('POST', '/api/auth/sign-in/email', people[k])).status !== 200) throw new Error(`${k} sign-in returned ${r.status}`)

  console.log('== who may open it')
  const routes = [API, `${API}/week`, `${API}/behind?measure=gates&part=g1_bookings`, '/api/admin/rules/control-room']
  const codes = async who => (await Promise.all(routes.map(p => who('GET', p)))).map(x => x.status).join(' ')
  same(await codes(anon), '401 401 401 401', 'signed out')
  same(await codes(plain), '403 403 403 403', 'signed in, no sys-admin')
  same(await codes(hostAdmin), '403 403 403 403', 'a host\'s own admin')
  same((await hostAdmin('GET', PAGE)).status, 404, 'the page, to a host\'s own admin')
  same((await hostAdmin('GET', '/admin/senchi/system/control-room')).status, 404, 'and under their own address')
  r = await admin('GET', PAGE)
  check(r.status === 200 && r.text.includes('Whether the business is inside its limits'), `the page, to a sys-admin: ${r.status}`)
  const wrong = (await Promise.all([`${API}/behind?measure=profit`, `${API}/behind?measure=constructor`, `${API}/behind`, `${API}/behind?measure=gates&part=${encodeURIComponent('g1\' or 1=1')}`, `${API}/week?day=2027-02-30`].map(p => admin('GET', p)))).map(x => x.status).join(' ')
  same(wrong, '404 404 400 400 400', 'no such measure (twice), none given, a part with a quote in it, 30 February')

  console.log('== nothing worked out yet')
  let room = (await admin('GET', API)).json
  const rule = id => room.rules.find(x => x.id === id)
  same(room.rules.length, 39, 'rules')
  same([...new Set(room.rules.map(x => x.state))].join(), 'none', 'their colours')
  check(room.rules.every(x => x.lines[0]?.why), 'each says why')
  same(room.gates.filter(g => g.met).length, 0, 'gates met')

  console.log('== colours, and what to do')
  const y = day(-1)
  await put('partner_concentration_90d', y, '', 'bp', 4500)
  await put('partner_concentration_90d', y, `partner:${p1}`, 'bp', 4500)
  await put('partner_concentration_90d', day(-2), '', 'bp', 3000)
  await put('partner_concentration_90d', day(-2), `partner:${p1}`, 'bp', 3000)
  await put('refund_share_60d', y, '', 'bp', 100)
  await put('refund_share_60d', y, `partner:${p1}`, 'bp', 480)
  await put('cash_reserve', y, '', 'hundredths', null, { why: 'needs_cash' })
  await put('bookings_per_partner', day(-9), '', 'count', 0)
  await put('ai_spend', day(0), 'concierge', 'pesewas', 60_000)
  await put('stops_confirmed_by', day(0), '', 'count', 0, { top: 0, bottom: 2, at: new Date(Date.now() - 4 * 3_600_000) })
  await put('gates', y, 'g1_bookings', 'count', 10)
  await put('gates', y, 'break_even_sales', 'pesewas', 9_000_000)
  await put('stop_rules', y, 'bookings', 'count', 10)
  await put('stop_rules', y, 'company_days', 'count', 0)
  made.task = randomUUID()
  await q(`INSERT INTO ai_desk_task (id, desk, work_key, why, title) VALUES ($1, 'sales', $2, 'over_cap', 'Control room check')`, [made.task, made.task])
  room = (await admin('GET', API)).json
  same(`${rule('R16').state} ${rule('R16').lines[0].label} ${rule('R16').lines[0].value} ${rule('R16').lines[0].limit}`, 'red The largest partner, Dodi World 45.0% At most 40.0%', 'R16')
  check(rule('R16').response.startsWith('Put the next best partner first'), 'R16 says what to do')
  same(rule('R16').trend.days.map(d => d.value).join(), '3000,4500', 'its trend, oldest first')
  same(rule('R16').trend.limitAt, 4000, 'and its limit')
  same(`${rule('R5').state} ${rule('R5').lines[0].label}`, 'amber Refunds, Dodi World', 'R5 names who is close')
  same(`${rule('R3').state} ${rule('R3').lines[0].value}`, 'none Waits for a cash balance to be entered', 'R3')
  check(rule('R21').state === 'none' && rule('R21').stale && /out of date/.test(rule('R21').lines[0].why), `nine days old: ${rule('R21').state}, ${rule('R21').lines[0].why}`)
  check(rule('R26').state === 'none' && rule('R26').stale, `read each hour, four hours old: ${rule('R26').state}, ${rule('R26').lines[0].why}`)
  same(rule('R32').state, 'red', 'the concierge past its cap')
  check(rule('R32').tasks.some(t => t.to === 'ai-desks' && /waits? for a person/.test(t.label)), `its button: ${rule('R32').tasks[0]?.label}`)
  same(room.gates[0].needs[0].have, '10', 'Gate 1, paid bookings')
  same(room.stops[0].state, 'watch', 'the first stop date, not near yet')
  same(room.sales.breakEvenPesewas, 9_000_000, 'break-even')
  await q(`UPDATE rule_measure SET day = $1 WHERE measure IN ('gates', 'stop_rules')`, [day(-9)])
  room = (await admin('GET', API)).json
  check(room.gates.every(g => g.needs.every(n => !n.done && n.have === 'Not known')) && room.sales.breakEvenPesewas === null && room.stops.every(x => x.state === 'none'), `gates, break-even and stop rules nine days old have no numbers: ${room.sales.why}`)
  same((await admin('GET', '/admin/82brands/system/control-room')).text.includes('Put the next best partner first'), true, 'the page says what to do about a red one')

  console.log('== the week, by the limits of its day')
  await q('DELETE FROM rule_measure')
  const w = (await admin('GET', `${API}/week`)).json
  same(new Date(`${w.to}T00:00:00Z`).getUTCDay(), 6, 'it ends on a Saturday')
  const before = new Date(Date.parse(`${w.from}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
  await put('partner_concentration_90d', w.to, '', 'bp', 4500)
  await put('partner_concentration_90d', before, '', 'bp', 3000)
  // The limit went to 60% today: the week that is over was still held to 40%
  await q(`INSERT INTO platform_setting (key, value) VALUES ('rules.r16', '{"maxPercent": 60, "level": 1}')`)
  await q(`INSERT INTO setting_change (id, key, before, after, reason) VALUES (gen_random_uuid(), 'rules.r16', '{"maxPercent": 40, "level": 1}', '{"maxPercent": 60, "level": 1}', 'control-room-check')`)
  const week = (await admin('GET', `${API}/week`)).json
  const r16 = week.rules.find(x => x.id === 'R16')
  same(`${r16.was} ${r16.state} ${r16.changed} ${r16.says.limit}`, 'green red true At most 40.0%', 'R16: the week before, this one, changed, its limit then')
  check(!!r16.response && !week.rules.find(x => x.id === 'R17').response, 'only a red one brings what to do')
  same(`${week.counts.red} ${week.before.green}`, '1 1', 'counts')
  same(week.rules.length, 39, 'every rule is in it')

  console.log('== what is behind each figure adds up to it')
  made.company = randomUUID()
  await q(`INSERT INTO corporate_account (id, organization_id, name, credit_days, credit_limit_pesewas, created_at) VALUES ($1, $2, 'Control Company', 2, 100000, '2018-04-01')`, [made.company, host])
  const b1 = await booking({ at: '2018-04-05T10:00:00Z', onDate: '2018-04-10', total: 60_000, source: 'instagram', lines: [{ partner: p1, product, amount: 60_000, net: 50_000 }] })
  const b2 = await booking({ at: '2018-04-12T10:00:00Z', onDate: '2018-04-25', total: 50_000, back: 20_000, lines: [{ partner: p1, amount: 30_000, net: 25_000 }, { partner: p2, amount: 20_000, net: 16_000 }] })
  const b3 = await booking({ at: '2018-04-18T10:00:00Z', onDate: '2018-04-28', total: 200_000, company: made.company, lines: [{ partner: p2, amount: 200_000, net: 150_000 }] })
  for (const [partner, b, line, on, amount] of [[p1, b1, 0, '2018-04-10', 50_000], [p2, b3, 0, '2018-04-28', 150_000]]) {
    const id = randomUUID()
    made.payouts.push(id)
    await q(`INSERT INTO payout (id, organization_id, partner_organization_id, code, week_of, status, amount_pesewas) VALUES ($1, $2, $3, $4, '2018-04-09', 'owed', 0)`, [id, host, partner, `PO-CT-${s}-${made.payouts.length}`])
    await q(`INSERT INTO payout_item (id, organization_id, payout_id, booking_line_id, kind, booking_code, label, on_date, units, unit_net_pesewas, amount_pesewas) VALUES (gen_random_uuid(), $1, $2, $3, 'delivered', $4, 'x', $5, 1, $6, $6)`, [host, id, b.lines[line], b.code, on, amount])
  }
  await q(`INSERT INTO trip_rating (id, organization_id, booking_id, product_id, stars, created_at) VALUES (gen_random_uuid(), $1, $2, $3, 4, '2018-04-11')`, [host, b1.id, product])
  for (const m of ['2018-02', '2018-03', '2018-04']) for (const [i, line] of ['people', 'scouts', 'marketing', 'tools', 'legal', 'one_offs'].entries()) await q(`INSERT INTO rule_entry (id, organization_id, kind, day, line, amount_pesewas, how) VALUES (gen_random_uuid(), $1, 'cost', $2, $3, $4, 'typed')`, [platform, `${m}-01`, line, 1000 * (i + 1)])
  // R23 has a figure only once an area is open, and CI opens none (#1246). Water: three found, one of them bookable. Craft: three found,
  // none bookable, beside one only heard of and one nobody may sell
  made.area = randomUUID()
  await q('INSERT INTO field_area (id, organization_id, name, lat, lng, radius_metres) VALUES ($1, $2, $3, 6.2, 0.09, 5000)', [made.area, platform, `Control area ${s}`])
  const onSale = (await one(`SELECT p.id FROM product p WHERE p.status = 'published' AND p.in_stay <> 'only' AND p.kind IN ('experience', 'meal', 'day_pass') AND NOT EXISTS (SELECT 1 FROM atlas_entry e WHERE e.product_id = p.id) LIMIT 1`))?.id
  if (!onSale) throw new Error('No published experience is free to tie to an atlas entry')
  const inAtlas = async (name, category, o = {}) => {
    const id = randomUUID()
    made.entries.push(id)
    await q(`INSERT INTO atlas_entry (id, organization_id, source, name, category, area_id, lat, lng, contact_name, contact_phone, not_for_sale, product_id) VALUES ($1, $2, 'office', $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [id, platform, `${name} ${s}`, category, made.area, o.heard ? null : 6.2, o.heard ? null : 0.09, OWNER, OWNER_PHONE, !!o.off, o.product ?? null])
  }
  await inAtlas('Control canoe', 'water', { product: onSale })
  for (const n of ['Control raft', 'Control pier']) await inAtlas(n, 'water')
  for (const n of ['Control loom', 'Control kiln', 'Control forge']) await inAtlas(n, 'craft')
  await inAtlas('Control rumour', 'craft', { heard: true })
  await inAtlas('Control shrine', 'craft', { off: true })
  const D = '2018-04-30'
  r = await admin('POST', '/api/admin/measures', { from: D, to: D })
  if (r.status !== 202) throw new Error(`asking for the measures returned ${r.status}`)
  const state = await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [r.json.job]))?.state, x => ['completed', 'failed', 'cancelled'].includes(x), { ceilingMs: 120_000 })
  if (state !== 'completed') throw new Error(`the measures' job: ${state}`)
  const answers = []
  const behind = async (measure, part = '') => { const x = await admin('GET', `${API}/behind?measure=${measure}&part=${encodeURIComponent(part)}&day=${D}`); answers.push(x.text); if (x.status !== 200) throw new Error(`behind ${measure} ${part}: ${x.status}`); return x.json }
  const row = async (measure, part = '') => { const x = await one('SELECT value::bigint AS value, top::bigint AS top, bottom::bigint AS bottom FROM rule_measure WHERE organization_id = $1 AND measure = $2 AND part = $3 AND day = $4', [platform, measure, part, D]); if (!x) throw new Error(`no ${measure} ${part}`); return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v == null ? null : Number(v)])) }
  const sum = (b, label, i = 0) => b.sections[i].sums.find(x => x.label === label)?.pesewas

  let [m, b] = [await row('refund_share_60d'), await behind('refund_share_60d')]
  same(`${sum(b, 'Went back')} of ${sum(b, 'Came in')}`, '20000 of 310000', 'refunds, by hand')
  same(`${sum(b, 'Went back')} of ${sum(b, 'Came in')}`, `${m.top} of ${m.bottom}`, 'refunds, as the measure has them')
  b = await behind('refund_share_60d', `partner:${p1}`)
  same(b.sections[0].rows.map(x => x.label).sort().join(), [b1.code, b2.code].sort().join(), 'one partner\'s are the bookings it is in');
  [m, b] = [await row('kept_share_30d', 'once_listed'), await behind('kept_share_30d', 'once_listed')]
  same(sum(b, 'Came in') - sum(b, 'Went back'), m.bottom, 'what guests spent (R1)');
  [m, b] = [await row('vat_turnover_12m', 'guest_price'), await behind('vat_turnover_12m', 'guest_price')]
  same(sum(b, 'Came in') - sum(b, 'Went back'), m.value, 'a year of sales (R4)');
  [m, b] = [await row('fixed_cost_share_quarter'), await behind('fixed_cost_share_quarter')]
  same(sum(b, 'Entered'), m.top, 'three months of costs, as entered (R2)')
  check(b.sections[0].rows[0].to.endsWith('/system/costs'), 'and they lead to Costs and cash');
  [m, b] = [await row('company_concentration_12m', `company:${made.company}`), await behind('company_concentration_12m', `company:${made.company}`)]
  same(sum(b, 'Kept'), m.top, 'kept on the company\'s bookings (R7)');
  [m, b] = [await row('partner_concentration_90d', `partner:${p2}`), await behind('partner_concentration_90d', `partner:${p2}`)]
  same(sum(b, 'Owed to partners'), m.top, 'one partner\'s stops (R16)')
  same(sum(await behind('partner_concentration_90d'), 'Owed to partners'), m.bottom, 'and every partner\'s');
  [m, b] = [await row('partner_answers'), await behind('partner_answers')]
  same(`${b.sections[0].rows.filter(x => x.note.endsWith('yes')).length} of ${b.sections[0].all}`, `${m.top} of ${m.bottom}`, 'partners\' answers (R18)');
  [m, b] = [await row('channel_dependency', 'channel:instagram'), await behind('channel_dependency', 'channel:instagram')]
  same(`${b.sections[0].all} ${b.sections[0].rows[0].label}`, `${m.top} ${b1.code}`, 'bookings by instagram (R36)')
  same((await behind('channel_dependency', 'direct')).sections[0].all, (await row('channel_dependency', 'direct')).top, 'and direct')
  same((await behind('gates', 'g1_bookings')).sections[0].all, (await row('gates', 'g1_bookings')).value, 'paid bookings (Gate 1)')
  same((await behind('gates', 'g1_company_days')).sections[0].all, (await row('gates', 'g1_company_days')).value, 'company days (Gate 1)')
  same((await behind('gates', 'g1_ratings')).sections[0].all, (await row('gates', 'g1_ratings')).value, 'ratings (Gate 1)')
  same((await behind('gates', 'g2_companies')).sections[0].all, (await row('gates', 'g2_companies')).value, 'company accounts (Gate 2)')
  b = await behind('gates', 'g3_sales')
  same(sum(b, 'Came in') - sum(b, 'Went back'), (await row('gates', 'g3_sales')).value, 'last month\'s sales (Gate 3)')
  b = await behind('sales')
  same(sum(b, 'Came in') - sum(b, 'Went back'), 290_000, 'the month\'s sales')
  // A host's pages open only for its team: for a sys-admin who isn't in it, a booking opens its story in Activity
  const mine = (await one(`SELECT u.id FROM "user" u WHERE u.email = $1`, [adminEmails.split(',')[0].trim()])).id
  const held = await one('SELECT * FROM member WHERE user_id = $1 AND organization_id = $2', [mine, host])
  if (held) await q('DELETE FROM member WHERE id = $1', [held.id])
  putBack = async () => { await q('INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, $5)', [held.id, host, mine, held.role, held.created_at]); putBack = null }
  if (!held) putBack = null
  b = await behind('sales')
  const code = b.sections[0].rows[0].label
  let opened = await admin('GET', b.sections[0].rows[0].to)
  check(opened.status === 200 && b.sections[0].rows[0].to === `/admin/82brands/system/activity?q=${code}`, `not in the host's team, a row opens the booking's story: ${b.sections[0].rows[0].to} ${opened.status}`)
  check(b.more.length === 0 && /isn't|aren't/.test(b.note), `and the host's Reports aren't offered: ${b.note}`)
  made.member = randomUUID()
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'owner', now())`, [made.member, host, mine])
  b = await behind('sales')
  opened = await admin('GET', b.sections[0].rows[0].to)
  check(opened.status === 200 && b.sections[0].rows[0].to === `/admin/senchi/bookings/${code}`, `in it, the booking itself: ${b.sections[0].rows[0].to} ${opened.status}`)
  check(b.more.some(x => x.to === '/admin/senchi/reports'), 'and Reports')
  await q('DELETE FROM member WHERE id = $1', [made.member])
  if (held) await putBack()
  // Counts, where the measure is one: a booking with two stops is one, a settled one isn't owed
  const p2Bookings = await row('bookings_per_partner', `partner:${p2}`).catch(() => null)
  if (p2Bookings) same((await behind('bookings_per_partner', `partner:${p2}`)).sections[0].all, p2Bookings.value, 'a partner\'s bookings in the month (R21)')
  await q(`UPDATE booking SET on_credit_at = created_at, credit_due_on = '2018-04-20' WHERE id = ANY($1)`, [[b2.id, b3.id]])
  await q('UPDATE booking SET corporate_account_id = $1 WHERE id = $2', [made.company, b2.id])
  b = await behind('company_overdue', `company:${made.company}`)
  same(`${b.sections[1].all} ${b.sections[1].rows[0]?.label} ${sum(b, 'Owed', 1)}`, `1 ${b2.code} 20000`, 'on credit, only what is still owed (R6)')
  await q('UPDATE booking SET corporate_account_id = NULL, on_credit_at = NULL, credit_due_on = NULL WHERE id = $1', [b2.id])
  // Ads first entered on the 10th: the booking of the 5th was won before anyone said what they cost
  await q(`INSERT INTO rule_entry (id, organization_id, kind, day, line, amount_pesewas, how) VALUES (gen_random_uuid(), $1, 'spend', '2018-04-10', 'instagram', 5000, 'typed')`, [platform])
  same((await behind('cost_to_win', 'channel:instagram')).sections[1].all, 0, 'bookings before a channel\'s first spend aren\'t behind its cost (R8)')
  await q(`UPDATE rule_entry SET day = '2018-04-01' WHERE kind = 'spend' AND day = '2018-04-10'`)
  same(`${(await behind('cost_to_win', 'day_out:instagram')).sections[1].all} ${(await behind('cost_to_win', 'weekend:instagram')).sections[1].all}`, '1 0', 'and of one kind of trip, only its own')
  // R23: its share is of the open areas and kinds, and each count is of experiences
  ;[m, b] = [await row('atlas_coverage'), await behind('atlas_coverage')]
  same(`${b.sections[1].all} of ${b.sections[0].all + b.sections[1].all}`, `${m.top} of ${m.bottom}`, 'open areas and kinds with enough to do (R23)')
  check(b.sections[1].rows.some(x => x.label === `Control area ${s} · On the water`), `the water is one with enough: ${b.sections[1].rows.map(x => x.label)}`)
  for (const kind of ['water', 'craft']) {
    for (const what of ['located', 'bookable']) {
      const part = `${what}:${made.area}:${kind}`
      same((await behind('atlas_coverage', part)).sections[0].all, (await row('atlas_coverage', part)).value, `${what} in ${kind}`)
    }
  }
  b = await behind('atlas_coverage', `located:${made.area}:craft`)
  same(b.sections[0].rows.map(x => x.label.replace(` ${s}`, '')).sort().join(), 'Control forge,Control kiln,Control loom', 'neither one only heard of nor one nobody may sell')
  opened = await admin('GET', b.sections[0].rows[0].to)
  check(opened.status === 200 && /\/system\/atlas\/[0-9a-f-]{36}$/.test(b.sections[0].rows[0].to), `and each opens its page in the atlas: ${b.sections[0].rows[0].to} ${opened.status}`)
  // R23's tile: judged, red on a gap, each gap by its area and kind (#1298). The measures' day here is years old, so bring it to yesterday's
  await q(`UPDATE rule_measure SET day = $1 WHERE measure = 'atlas_coverage'`, [day(-1)])
  const tile = (await admin('GET', API)).json.rules.find(x => x.id === 'R23')
  const kindOf = async key => (await one('SELECT name FROM atlas_category WHERE key = $1', [key])).name
  const [water, craft] = [await kindOf('water'), await kindOf('craft')]
  const gap = tile.lines.find(l => l.part === `bookable:${made.area}:craft`)
  same(`${tile.state} ${gap?.label} ${gap?.value} ${gap?.limit}`, `red Control area ${s} · ${craft} 0 bookable At least 1`, 'R23 names a gap')
  check(!tile.lines.some(l => l.label === `Control area ${s} · ${water}`), 'and no line for a kind with enough')
  same(`${tile.lines[0].label} ${tile.lines[0].value} ${tile.lines[0].limit}`, `Open areas and kinds with enough to do ${m.top} of ${m.bottom} All of them`, 'its share first')
  await q(`UPDATE rule_measure SET day = $1 WHERE measure = 'atlas_coverage'`, [D])
  // Every other figure answers too, for its whole
  const every = (await q('SELECT DISTINCT measure, part FROM rule_measure WHERE day = $1 AND organization_id = $2 AND value IS NOT NULL', [D, platform]))
  for (const e of every) await behind(e.measure, e.part)
  check(every.length > 20, `${every.length} figures with a number each say what is behind them`)

  console.log('== no guest in it')
  answers.push((await admin('GET', API)).text, (await admin('GET', `${API}/week`)).text)
  const leaks = answers.filter(t => t.includes(GUEST) || t.includes('200007777') || t.includes('control-guest@'))
  same(leaks.length, 0, `answers of ${answers.length} with a guest's name, phone or email`)
  same(answers.filter(t => t.includes(OWNER) || t.includes('200008888')).length, 0, `answers of ${answers.length} with a contact from the atlas`)

  console.log('== its settings')
  r = (await admin('GET', '/api/admin/rules/control-room')).json
  same(`${r.settings.nearPercent} ${r.settings.trendDays} ${r.settings.staleDays} ${r.settings.staleHours} ${r.settings.stopSoonDays} ${r.settings.weekEnds}`, '10 90 2 3 60 6', 'the defaults')
  r = await admin('PUT', '/api/admin/rules/control-room', { settings: { ...r.settings, nearPercent: 20 }, reason: 'control-room-check', basedOn: null })
  same(r.status, 403, 'a change without two-step sign-in')
}
finally {
  // Each on its own, so one that fails doesn't keep the rest from being put back; what was here before goes first
  const undo = async (what, f) => { try { await f() } catch (e) { failures.push(what); console.error(`FAIL not put back: ${what}: ${e.message}`) } }
  for (const [t, kept] of [['rule_measure', 'control_measures'], ['rule_entry', 'control_entries']]) await undo(t, async () => { await q(`DELETE FROM ${t}`); await q(`INSERT INTO ${t} SELECT * FROM ${kept}`) })
  for (const [t, kept] of [['platform_setting', 'control_settings'], ['setting_change', 'control_changes']]) await undo(t, async () => { await q(`DELETE FROM ${t} WHERE key IN ('rules.r16', 'rules.r31', 'rules.control-room')`); await q(`INSERT INTO ${t} SELECT * FROM ${kept}`) })
  if (made.member) await undo('the check\'s membership', () => q('DELETE FROM member WHERE id = $1', [made.member]))
  if (putBack) await undo('the sys-admin\'s membership', putBack)
  const ids = made.bookings.map(b => b.id)
  for (const t of ['trip_rating', 'message_log', 'payment_refund']) await undo(t, () => q(`DELETE FROM ${t} WHERE booking_id = ANY($1)`, [ids]))
  await undo('payouts', async () => { await q('DELETE FROM payout_item WHERE payout_id = ANY($1)', [made.payouts]); await q('DELETE FROM payout WHERE id = ANY($1)', [made.payouts]) })
  await undo('bookings', async () => { await q('DELETE FROM payment WHERE booking_id = ANY($1)', [ids]); await q('DELETE FROM booking WHERE id = ANY($1)', [ids]) })
  if (made.company) await undo('the company', () => q('DELETE FROM corporate_account WHERE id = $1', [made.company]))
  if (made.entries.length) await undo('the atlas entries', () => q('DELETE FROM atlas_entry WHERE id = ANY($1)', [made.entries]))
  if (made.area) await undo('the area', () => q('DELETE FROM field_area WHERE id = $1', [made.area]))
  if (made.task) await undo('the task', () => q('DELETE FROM ai_desk_task WHERE id = $1', [made.task]))
  await undo('people', () => q('DELETE FROM "user" WHERE id = ANY($1)', [made.users.filter(Boolean)]))
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} control room check(s) failed`)
  process.exit(1)
}
console.log('\nAll control room checks passed')
