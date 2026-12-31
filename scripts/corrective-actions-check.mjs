#!/usr/bin/env node
/**
 * Corrective and preventive actions (#1126, D478, D479), against a running
 * server and its database, with a stand-in Paystack and a stand-in GitHub:
 *
 * - signed out is 401, a signed-in user and a host's own admin 403 on every route;
 * - nothing from before the app started looking opens a record; a low rating,
 *   money back past the amount, a chargeback, a failed test, a rule over its
 *   limit too long or too often, a new security finding and an answer marked
 *   wrong each open one, once, however often it looks;
 * - the steps go in order, and it can't close without something lasting that
 *   really changed since: neither through the app nor straight in the database;
 * - the same failure after it closed opens it again, one from before the fix
 *   doesn't, and it is shown to have held only where something was measured;
 * - three with one cause open one task; late ones turn R37 red;
 * - no guest's name, phone or email is in any answer, or in the server's log.
 *
 * Usage: NODE_ENV=test node scripts/corrective-actions-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD,
 * NUXT_PAYSTACK_SECRET_KEY, and a server started with NUXT_PAYSTACK_API_BASE and
 * NUXT_GITHUB_API_URL on localhost. SERVER_LOG: its log. Puts everything back,
 * but for lines in the event log.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_GITHUB_API_URL: githubBase, SERVER_LOG: log } = process.env
if (!url || !adminEmails || !adminPassword || !sk || !/^http:\/\/localhost:\d+$/.test(githubBase ?? '')) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD, NUXT_PAYSTACK_SECRET_KEY and NUXT_GITHUB_API_URL (on localhost) must be set')
  process.exit(2)
}
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (text, args = []) => (await db.query(text, args)).rows
const one = async (text, args = []) => (await q(text, args))[0]
const same = (got, want, label) => check(got === want, `${label}: ${got}${got === want ? '' : ` (wanted ${want})`}`)
const said = r => `${r.status} ${r.json?.statusMessage ?? ''}`.trim()
const adminEmail = adminEmails.split(',')[0].trim()
const [admin, second, plain, hostAdmin, anon, guest] = Array.from({ length: 6 }, () => person(H))
const s = randomUUID().slice(0, 6)
const GUEST = { name: 'Adwoa Fixcheck', phone: `+23324${String(Date.now()).slice(-7)}`, email: `adwoa-${s}@example.com` }
const people = [[second, 'Second', 'sys-admin'], [plain, 'Plain', 'user'], [hostAdmin, 'Host', 'user']].map(([who, name, role]) => ({ who, name: `Fixes ${name}`, role, email: `fixes-${name.toLowerCase()}-${s}@example.com`, password: `Fixes-${randomUUID()}`, id: null }))
const API = '/api/admin/corrective-actions'
const TABLES = ['corrective_action_event', 'corrective_action', 'corrective_review', 'corrective_rule_day', 'corrective_look']
const SETTINGS = `key IN ('rules.corrective-actions', 'rules.corrective-owners', 'rules.r37', 'rules.r12')`
const DAY = 86_400_000
const OURS = 'https://github.com/nosizejosh/senchi-experiences/pull/1224'
const day = n => new Date(Date.now() + n * DAY).toISOString().slice(0, 10)
const org = (await one('SELECT id FROM organization WHERE is_platform')).id
const deal = await one(`SELECT s.id, s.host_organization_id AS host, s.partner_organization_id AS partner FROM partnership s JOIN organization o ON o.id = s.partner_organization_id JOIN organization h ON h.id = s.host_organization_id WHERE o.slug = 'dodi-world' AND h.slug = 'senchi'`)
if (!deal) throw new Error('Seed the catalogue first')
const made = { products: [], codes: [], events: [], entries: [], chats: [], changes: [] }
let ip = 0
const from = () => `10.96.${Math.floor(++ip / 250)}.${ip % 250 + 1}`

// GitHub, as the server asks it: the scan's issues
let issues = []
let githubDown = false
let asked = ''
const github = createServer((req, res) => {
  asked = req.url
  res.writeHead(githubDown ? 503 : 200, { 'content-type': 'application/json' })
  res.end(JSON.stringify(githubDown ? {} : issues))
})
await new Promise(r => github.listen(Number(new URL(githubBase).port), r))
const paystack = await fakePaystack(sk)
const issue = (number, marks, more = {}) => ({ number, created_at: new Date().toISOString(), body: `A finding, told to ${GUEST.email}\n\n<!-- security-scan: ${marks} -->`, state_reason: null, ...more })

for (const t of TABLES) await q(`CREATE TEMP TABLE before_${t} AS SELECT * FROM ${t}`)
await q(`CREATE TEMP TABLE before_settings AS SELECT * FROM platform_setting WHERE ${SETTINGS}`)
await q('CREATE TEMP TABLE before_measures AS SELECT * FROM rule_measure WHERE measure = \'capa_clocks\'')
const startedAt = (await one('SELECT now() AS t')).t
const twoStep = (email, on) => q('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [email, on])
const twoStepWas = (await one('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail])).was

/** The hour's own job, now, at everything */
async function look() {
  const r = await admin('POST', `${API}/look`)
  if (r.status !== 202) throw new Error(`look returned ${r.status}`)
  const state = await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [r.json.job]))?.state, x => ['completed', 'failed', 'cancelled'].includes(x), { ceilingMs: 90_000 })
  if (state !== 'completed') throw new Error(`the look: ${state}`)
}
const list = async () => (await admin('GET', API)).json
const newest = async kind => one('SELECT * FROM corrective_action WHERE kind = $1 ORDER BY number DESC LIMIT 1', [kind])
const many = async kind => Number((await one('SELECT count(*) AS n FROM corrective_action WHERE kind = $1', [kind])).n)
const row = id => one('SELECT * FROM corrective_action WHERE id = $1', [id])
const step = async (id, body, who = admin) => { const a = await row(id); return who('POST', `${API}/${id}/step`, { step: a.step, basedOn: a.updated_at.toISOString(), words: 'We spoke to everyone it touched the same day.', ...body }) }
const answer = async (id, held, words = 'I asked the partner and three guests about it.') => admin('POST', `${API}/${id}/check`, { held, words, basedOn: (await row(id)).updated_at.toISOString() })
const events = async id => (await q('SELECT what FROM corrective_action_event WHERE action_id = $1 ORDER BY created_at, id', [id])).map(e => e.what).join(' ')
/** A checklist item closes one without waiting for a setting to change */
async function close(id, cause = 'something_else') {
  for (const body of [{}, { cause }, cause === 'software' ? { code: true, pullRequest: OURS } : { code: false }, { changedKind: 'checklist_item', changedRef: 'Pier checklist, line 4' }]) {
    const r = await step(id, body)
    if (r.status !== 200) throw new Error(`closing returned ${said(r)}`)
  }
}
/** As if it had closed so many days ago, and its check fell due when it would have */
const closedAgo = (id, days) => q(`UPDATE corrective_action SET opened_at = now() - make_interval(days => $2::int + 5), closed_at = now() - make_interval(days => $2::int), check_from = now() + make_interval(days => 30 - $2::int), updated_at = now() WHERE id = $1`, [id, days])

/** A guest's booking, paid through checkout and Paystack's own notice, then moved to a day that has gone */
async function trip(slug, ago = null) {
  const b = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: inDays(45), guests: 1, stops: [slug], idempotencyKey: randomUUID(), contact: GUEST, acceptTerms: true }, from())
  if (b.status !== 201) throw new Error(`booking returned ${b.status}: ${b.text.slice(0, 200)}`)
  made.codes.push(b.json.code)
  const c = await admin('POST', `/api/bookings/${b.json.code}/pay`, { token: b.json.token }, from())
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const charge = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id: charge })
  await notify(H, sk, 'charge.success', { id: charge, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  made.events.push(`charge.success:${charge}`)
  await handled(db, `charge.success:${charge}`)
  if (ago != null) await moved(b.json.code, ago)
  return { code: b.json.code, token: b.json.token, reference: c.json.reference, amount: c.json.amountPesewas, charge, slug }
}
async function moved(code, ago) {
  await q(`UPDATE booking SET on_date = $2, status = 'paid' WHERE code = $1`, [code, day(-ago)])
  await q(`UPDATE booking_line SET on_date = $2, status = 'accepted' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [code, day(-ago)])
}
const rate = async (b, stars) => { const r = await guest('POST', `/api/bookings/${b.code}/ratings`, { token: b.token, ratings: [{ product: b.slug, stars }] }, from()); if (r.status !== 200) throw new Error(`rating returned ${said(r)}`) }
const refund = async (b, cedis, madeFor = 'goodwill') => { const r = await admin('POST', '/api/payments/refunds', { reference: b.reference, amountPesewas: cedis * 100, madeFor }); if (r.status !== 200) throw new Error(`refund returned ${said(r)} ${r.text.slice(0, 200)}`) }
const redDays = (rule, first, last, state = 'red') => q(`INSERT INTO corrective_rule_day (id, organization_id, rule_id, day, state) SELECT gen_random_uuid(), $1, $2, d::date, $5 FROM generate_series($3::date, $4::date, '1 day') d ON CONFLICT (organization_id, rule_id, day) DO UPDATE SET state = $5`, [org, rule, day(first), day(last), state])

async function work() {
  for (const [i, supplier] of [deal.partner, deal.host].entries()) {
    const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, guest_price_pesewas, net_rate_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', 300000, $6, 'instant', 'published', true, true, current_date) RETURNING id`, [deal.host, supplier, i ? null : deal.id, SLUGS[i], ['Fixes cruise', 'Fixes walk'][i], i ? null : 200000])
    made.products.push(id)
    await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 50, current_date)`, [deal.host, id])
  }
  const [cruise, walk] = SLUGS

  console.log('== who may see and work them')
  const routes = [['GET', API], ['GET', `${API}/${org}`], ['POST', `${API}/${org}/step`, {}], ['POST', `${API}/${org}/check`, {}], ['POST', `${API}/reviews/${org}/done`, {}], ['POST', `${API}/look`], ['GET', `${API}/answers?conversation=${org}`], ['POST', `${API}/answers`, {}], ['GET', `${API}/owners`], ['PUT', `${API}/owners`, {}], ['GET', '/api/admin/rules/corrective-actions']]
  for (const [who, want, label] of [[anon, 401, 'signed out'], [plain, 403, 'signed in, no sys-admin'], [hostAdmin, 403, 'a host\'s own admin']]) same([...new Set((await Promise.all(routes.map(([m, p, b]) => who(m, p, b)))).map(x => x.status))].join(), String(want), `${label}, ${routes.length} routes`)
  check((await plain('GET', '/admin/82brands/system/corrective-actions')).status !== 200, 'nor open the page')

  console.log('== nothing from before it started looking')
  const old = await trip(walk, 2)
  await rate(old, 1)
  issues = [issue(900, 's-00000000000000aa', { created_at: new Date(Date.now() - DAY).toISOString() })]
  await look()
  let page = await list()
  same(page.records.length + page.over.length, 0, 'an old one-star rating and an old finding: records')
  check(asked.includes('labels=security-scan') && !!page.look.scanAt && !page.look.scanProblem, `the scan's issues were asked for: ${asked}`)

  console.log('== a low rating')
  const first = await trip(walk, 1)
  await rate(first, 2)
  const three = await trip(cruise, 1)
  await rate(three, 3)
  await look()
  await look()
  let rating = await newest('rating')
  same(`${await many('rating')} ${rating?.title} ${rating?.booking_code === first.code} ${rating?.step}`, '1 2 stars for Fixes walk true contain', 'two stars, after two looks; three stars open nothing')
  await rate(await trip(walk, 1), 1)
  await look()
  same(`${await many('rating')} ${await events(rating.id)}`, '1 opened again', 'another for the same stop while it is open is added to it')

  console.log('== money back')
  const paid = await trip(cruise)
  await refund(paid, 499)
  const cheaper = await trip(cruise)
  await refund(cheaper, 700, 'cheaper_day')
  await look()
  same(await many('refund'), 0, 'GH₵499 of goodwill, and GH₵700 for a cheaper day')
  await refund(paid, 1)
  await look()
  await look()
  const back = await newest('refund')
  same(`${await many('refund')} ${back?.title} ${back?.subjects}`, `1 GH₵500 went back as goodwill partner:${deal.partner}`, 'GH₵1 more on the same booking')
  const no = await trip(cruise)
  await q(`UPDATE booking_line SET status = 'declined' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [no.code])
  await q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason) SELECT gen_random_uuid(), organization_id, booking_id, id, 80000, 'partner_declined' FROM payment WHERE reference = $1`, [no.reference])
  const cancelled = await trip(walk)
  await q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason) SELECT gen_random_uuid(), organization_id, booking_id, id, 80000, 'cancelled' FROM payment WHERE reference = $1`, [cancelled.reference])
  await look()
  same(`${await many('refund')} ${await events(back.id)}`, '1 opened again', 'the same partner\'s no is added to it; a guest who cancelled isn\'t a failure')

  // Staff call a day off with a full refund, which is for a partner or the weather stopping it; Paystack refuses the first try and it is sent again by hand
  const off = await trip(walk)
  const gone = (status, reason, ago) => q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, created_at) SELECT gen_random_uuid(), organization_id, booking_id, id, 90000, $2, $3, now() - make_interval(secs => $4::int) FROM payment WHERE reference = $1`, [off.reference, reason, status, ago])
  await gone('failed', 'cancelled', 2)
  await q(`UPDATE booking SET status = 'cancelled', cancel_reason = 'guest' WHERE code = $1`, [off.code])
  await gone('pending', 'admin', 1)
  await look()
  same(await many('refund'), 1, 'a guest\'s own cancellation sent again by hand is still theirs')
  await q(`UPDATE booking SET cancel_reason = 'full_refund' WHERE code = $1`, [off.code])
  await look()
  const called = await newest('refund')
  same(`${await many('refund')} ${called.title} ${called.subjects.length}`, '2 GH₵900 went back when the day was called off 0', 'one staff called off, on a stop of the host\'s own')
  await q(`UPDATE payment_refund SET status = 'failed' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [off.code])
  await look()
  same((await row(called.id)).step, 'void', 'Paystack refused it a day later, so nothing had gone back')
  await q(`UPDATE payment_refund SET status = 'processed', amount_pesewas = 30000 WHERE reason = 'admin' AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [off.code])
  await gone('processed', 'cancelled', 0)
  await q(`UPDATE payment_refund SET amount_pesewas = 30000 WHERE status = 'processed' AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [off.code])
  await look()
  same(`${await many('refund')} ${(await newest('refund')).step}`, '3 contain', 'and it does go in the end: a record of its own')

  // Refused after it opened one, and sent again before the next look: the same failure, not a second
  const twiceSent = await trip(walk)
  await refund(twiceSent, 700)
  await look()
  const sent = await newest('refund')
  const n = await many('refund')
  await q(`UPDATE payment_refund SET status = 'failed' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [twiceSent.code])
  await q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, created_at) SELECT gen_random_uuid(), organization_id, booking_id, id, 70000, 'admin', 'pending', now() FROM payment WHERE reference = $1`, [twiceSent.reference])
  await look()
  same(`${await many('refund') - n} ${(await row(sent.id)).step}`, '0 contain', 'refused and sent again: still one record, and it stands')
  await q(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status, created_at) SELECT gen_random_uuid(), organization_id, booking_id, id, 70000, 'admin', 'pending', now() FROM payment WHERE reference = $1`, [twiceSent.reference])
  await look()
  same(await many('refund') - n, 1, 'the same amount given once more is a second')

  console.log('== a chargeback')
  const dispute = Math.floor(Date.now() / 1000)
  const notice = { id: dispute, refund_amount: 62000, currency: 'GHS', status: 'awaiting-merchant-feedback', resolution: null, transaction: { id: first.charge, reference: first.reference, amount: first.amount, authorization: { last4: '4081', bin: '408408' } }, customer: { first_name: 'Adwoa', last_name: 'Fixcheck', email: GUEST.email, phone: GUEST.phone }, bin: '408408', last4: '4081' }
  made.events.push(`charge.dispute.create:${dispute}`, `charge.dispute.create:${dispute + 1}`)
  same((await notify(H, sk, 'charge.dispute.create', notice)).status, 200, 'Paystack\'s notice')
  await notify(H, sk, 'charge.dispute.create', notice)
  await notify(H, sk, 'charge.dispute.create', { ...notice, id: dispute + 1, transaction: { id: 1, reference: 'TEST-1-1', amount: 100 } })
  const kept = await handled(db, `charge.dispute.create:${dispute}`)
  same(`${kept.state} ${(await q(`SELECT reference FROM payment_event WHERE event_key = $1`, [`charge.dispute.create:${dispute}`])).map(x => x.reference === first.reference)}`, 'processed true', 'kept once, by its payment')
  check(!/adwoa|4081|408408/i.test((await one('SELECT data::text AS t FROM payment_event WHERE event_key = $1', [`charge.dispute.create:${dispute}`])).t), 'with nothing about the guest or the card')
  await look()
  const charged = await newest('chargeback')
  same(`${await many('chargeback')} ${charged?.title} ${charged?.booking_code === first.code}`, '1 A payment was charged back: GH₵620 true', 'its record; one for a payment that isn\'t ours opens none')

  console.log('== a test in person that fails')
  for (const [name, result] of [['Fixes falls', 'no'], ['Fixes farm', 'good']]) {
    const e = await admin('POST', '/api/admin/atlas', { name, category: (await one('SELECT key FROM atlas_category LIMIT 1')).key, triedOn: day(0), triedResult: result, triedNote: `Ring ${GUEST.phone}` })
    if (!e.json?.id) throw new Error(`the atlas returned ${said(e)}`)
    made.entries.push(e.json.id)
  }
  await look()
  const test = await newest('test')
  same(`${await many('test')} ${test?.title}`, '1 Fixes falls didn\'t pass when it was tried: not for us', 'the one that failed, and not the one that passed')

  console.log('== a rule over its limit')
  await redDays('R12', -12, 0)
  await look()
  same(await many('rule'), 0, '13 days')
  await redDays('R12', -13, -13)
  await look()
  await look()
  const long = await newest('rule')
  same(`${await many('rule')} ${long?.title}`, '1 R12 Groups that bring the next organiser: over its limit for 14 days', '14 days')
  for (const n of [-60, -30, 0]) { await redDays('R7', n, n); if (n) await redDays('R7', n + 1, n + 1, 'clear') }
  await redDays('R37', -20, 0)
  await look()
  same((await q(`SELECT title FROM corrective_action WHERE kind = 'rule' AND id <> $1`, [long.id])).map(x => x.title).join(), 'R7 Leaning on one company: crossed 3 times in 90 days', 'a third crossing in 90 days; R37, which is about these, never opens one')

  console.log('== the security scan')
  issues = [issue(901, 's-0000000000000001 c-0000000000000002 x-code'), issue(902, 'x-dependencies'), issue(903, 'd-0000000000000003', { state_reason: 'not_planned' })]
  await look()
  const scan = await newest('security')
  same(`${await many('security')} ${scan?.title}`, '1 The security scan listed 2 findings', 'one issue with two; a scan that didn\'t run and one closed as no danger open none')
  issues.push(issue(904, 's-0000000000000001'), issue(905, 'c-0000000000000002'))
  await look()
  same(`${await many('security')} ${await events(scan.id)}`, '1 opened', 'the same two split into an issue each tell nothing new')
  githubDown = true
  await look()
  same((await list()).look.scanProblem, 'GitHub answered 503', 'when GitHub doesn\'t answer the page says so')
  githubDown = false

  console.log('== an AI answer marked wrong')
  const chat = randomUUID()
  made.chats.push(chat)
  await q(`INSERT INTO concierge_conversation (id, token_hash, device_hash, theme, turns, model, messages) VALUES ($1, $2, 'x', 'lake-day-out', 1, 'check', $3)`, [chat, `check-${s}`, JSON.stringify([{ from: 'guest', text: 'Is it open on Sunday?', at: new Date().toISOString() }, { from: 'concierge', text: 'Yes, all day.', at: new Date().toISOString() }])])
  const wrong = { conversation: chat, message: 1, words: 'It said Sunday; they are shut on Sundays.' }
  same(said(await admin('POST', `${API}/answers`, { ...wrong, message: 0 })), '404 That answer isn\'t there any more. Chats are kept only for a while.', 'a guest\'s own words can\'t be')
  same((await admin('POST', `${API}/answers`, { ...wrong, words: `Tell ${GUEST.phone} that they are shut` })).status, 422, 'nor with a phone number in the reason')
  const marked = await admin('POST', `${API}/answers`, wrong)
  const ai = await newest('answer')
  same(`${marked.status} ${marked.json?.number === ai?.number} ${ai?.title}`, '200 true The concierge gave a guest a wrong answer', 'the record opens at once')
  same(said(await admin('POST', `${API}/answers`, wrong)), '409 This answer was marked already.', 'a second mark')
  same(JSON.stringify((await admin('GET', `${API}/answers?conversation=${chat}`)).json.marks), JSON.stringify([{ message: 1, number: ai.number }]), 'the chat shows it')

  await q(`UPDATE concierge_conversation SET messages = messages || $2::jsonb WHERE id = $1`, [chat, JSON.stringify([{ from: 'concierge', text: 'It is free.', at: new Date().toISOString() }])])
  await q('BEGIN')
  await q(`SELECT pg_advisory_xact_lock(hashtext('corrective_actions'))`)
  let through = false
  const queued = admin('POST', `${API}/answers`, { ...wrong, message: 2, words: 'It said free; it is GH₵80 each.' }).then((r) => { through = true; return r })
  // Seen waiting for the lock, or through without it
  const waits = async () => Number((await one(`SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`)).n)
  await waitFor(async () => through || await waits() > 0, Boolean)
  const waited = !through
  await q('COMMIT')
  same(`${waited} ${(await queued).status}`, 'true 200', 'two records can\'t open at once: the second waits its turn')

  console.log('== the steps, in order')
  const id = rating.id
  same(said(await step(id, { step: 'prevent', changedKind: 'checklist_item', changedRef: 'Pier checklist, line 4' })), '409 It is at another step now. Close it and open it again.', 'the last step first')
  same(said(await admin('POST', `${API}/${id}/step`, { step: 'contain', basedOn: new Date(0).toISOString(), words: 'We spoke to everyone it touched.' })), '409 Something happened to this since you opened it. Close it and open it again to see it.', 'from an old page')
  same((await step(id, { words: 'Done' })).status, 422, 'one word')
  same(said(await step(id, { words: 'I rang Fixcheck and said sorry for the walk.' })), '422 Leave the guest\'s name out. The booking\'s code is enough.', 'with the guest\'s name')
  same(said(await step(id, { words: `I rang ${GUEST.phone} and said sorry.` })), '422 Leave phone numbers and email addresses out. The booking\'s code is enough.', 'with their number')
  same((await step(id, { words: `I rang the guest on ${first.code} and the guide the same day.` })).json?.step, 'cause', 'contained, with the booking\'s code')
  same(said(await step(id)), '422 Choose the cause from the list.', 'a cause with no kind')
  same((await step(id, { cause: 'no_instruction' })).json?.step, 'correct', 'the cause')
  same(said(await step(id, { code: true })), '422 A change to the app\'s code names its pull request.', 'a code fix with no pull request')
  same((await step(id, { code: true, pullRequest: 'https://github.com/someone/else/pull/1' })).status, 422, 'or somebody else\'s')
  same((await step(id, { code: true, pullRequest: OURS })).json?.step, 'prevent', 'with ours')

  console.log('== it can\'t close without something lasting that changed')
  same((await step(id)).status, 422, 'nothing named')
  same((await step(id, { changedKind: 'runbook_step', changedRef: ' - ' })).status, 422, 'no name')
  same(said(await step(id, { changedKind: 'test', changedRef: 'walk-start.test.ts' })), '422 A test names the pull request that added it.', 'a test with no pull request')
  const before = await one(`INSERT INTO setting_change (id, key, after, reason, created_at) VALUES (gen_random_uuid(), 'rules.r5', '{}', 'check', now() - interval '3 days') RETURNING id`)
  made.changes.push(before.id)
  same((await step(id, { changedKind: 'setting', changedRef: before.id })).status, 422, 'a setting changed before it opened')
  const r12 = (await admin('GET', '/api/admin/rulebook/R12')).json
  same((await admin('PUT', '/api/admin/rulebook/R12', { settings: { ...r12.settings, per10Trips: 4 }, reason: 'A check of what changed', basedOn: r12.updatedAt })).status, 200, 'then R12\'s limit does change')
  let sheet = (await admin('GET', `${API}/${id}`)).json
  const twice = async (n) => { const r = (await admin('GET', '/api/admin/rulebook/R12')).json; await admin('PUT', '/api/admin/rulebook/R12', { settings: { ...r.settings, per10Trips: n }, reason: 'A check of what lasted', basedOn: r.updatedAt }) }
  const first12 = sheet.changes.find(c => c.kind === 'rule_limit')
  await twice(3)
  same((await admin('GET', `${API}/${id}`)).json.changes.length, 0, 'put back, nothing is different: neither change is offered')
  same((await step(id, { changedKind: 'rule_limit', changedRef: first12.ref })).status, 422, 'put back since, it didn\'t last')
  await twice(4)
  sheet = (await admin('GET', `${API}/${id}`)).json
  const limit = sheet.changes.find(c => c.kind === 'rule_limit')
  same(limit?.says, 'R12 Groups that bring the next organiser: New organisers for every 10 group trips, at least 3 → 4', 'and is offered')
  same((await step(id, { changedKind: 'setting', changedRef: limit.ref })).status, 422, 'as a limit, not as some other setting')
  // A runbook on Trip days (#1113, #1267): picked from what really changed, as a limit is
  const book = async () => (await admin('GET', '/api/trip-days/runbooks/complaint')).json.versions[0]
  const began = await book()
  const write = async (content) => (await admin('PUT', '/api/trip-days/runbooks/complaint', { content, reason: 'A check of what changed', basedOn: (await book()).version })).status
  const offered = async () => (await admin('GET', `${API}/${id}`)).json.changes.find(c => c.kind === 'runbook_step')
  same((await step(id, { changedKind: 'runbook_step', changedRef: 'Complaint, step 3' })).status, 422, 'a runbook step somebody typed')
  same(`${await offered()} ${await write({ ...began.content, steps: [...began.content.steps, { id: 'again', text: 'Ring them again the next morning.', opens: null }] })}`, 'undefined 200', 'a step added to a runbook')
  const added = await offered()
  same(added?.says, `Complaint, version ${began.version + 1}: Ring them again the next morning.`, 'is offered by its words')
  same(await write(began.content), 200, 'taken out again')
  same(`${await offered()} ${(await step(id, { changedKind: 'runbook_step', changedRef: added.ref })).status}`, 'undefined 422', 'it isn\'t offered, and can\'t close it')
  const direct = await q(`UPDATE corrective_action SET step = 'check', closed_at = now(), check_from = now() WHERE id = $1`, [id]).then(() => 'done', e => e.constraint)
  same(direct, 'corrective_action_closed_check', 'straight in the database it is refused as well')
  same((await step(id, { changedKind: 'rule_limit', changedRef: limit.ref })).json?.step, 'check', 'closed with the limit')
  rating = await row(id)
  same(Math.round((rating.check_from - rating.closed_at) / DAY), 30, 'to be looked at again in days')
  same(said(await answer(id, true)), `409 Too soon to say. Look again on ${day(30)}.`, 'It held, said today')

  console.log('== did it hold?')
  await closedAgo(id, 3)
  const late = await trip(walk, 10)
  await rate(late, 1)
  await look()
  same(`${(await row(id)).step} ${(await events(id)).split(' ').at(-1)}`, 'check before', 'a trip from before the fix, rated today, says nothing about it')
  await rate(await trip(walk, 1), 1)
  await look()
  rating = await row(id)
  same(`${rating.step} ${rating.round} ${rating.cause} ${rating.changed_kind} ${rating.opened_at > startedAt} ${await many('rating')}`, 'contain 2 null null true 1', 'one from after it opens the same record again, from the start')
  await close(id)
  await closedAgo(id, 31)
  await q(`UPDATE trip_rating SET created_at = now() - interval '40 days' WHERE product_id = $1`, [made.products[1]])
  await look()
  await look()
  same(`${(await row(id)).step} ${(await events(id)).split(' ').at(-1)} ${(await list()).counts.asked}`, 'check asked 1', 'after 30 days with nobody rating it, its owner is asked, once')
  await rate(await trip(walk, 1), 5)
  await look()
  same(`${(await row(id)).step} ${(await one(`SELECT facts->>'seen' AS n FROM corrective_action_event WHERE action_id = $1 AND what = 'held'`, [id]))?.n}`, 'held 1', 'a good rating since shows that it held')
  const rated = await newest('rating')
  same(rated.id, id, 'still one record for it all')
  await close(charged.id, 'dishonesty')
  await closedAgo(charged.id, 31)
  await look()
  same(`${(await row(charged.id)).step} ${!!(await row(charged.id)).asked_at}`, 'check true', 'a chargeback is always its owner\'s to say')
  same((await answer(charged.id, true)).json?.step, 'held', 'who says so')
  await close(test.id)
  same((await answer(test.id, false, 'Nana went again and the path was still flooded.')).json?.step, 'contain', 'or that it came back, any day after')
  await close(scan.id, 'software')
  issues = [issue(906, 'd-0000000000000009')]
  await look()
  const other = await newest('security')
  await close(other.id)
  issues = [issue(910, 'c-0000000000000002 d-0000000000000009', { created_at: new Date(Date.now() + 5000).toISOString() })]
  await look()
  same(`${(await row(scan.id)).round} ${(await row(other.id)).round} ${await many('security')}`, '2 2 2', 'two findings of two records, listed again in one issue: both came back')
  await step(other.id)
  await step(other.id, { cause: 'software' })
  await step(other.id, { code: false })
  same(said(await step(other.id, { changedKind: 'checklist_item', changedRef: 'Release checklist, line 2' })), '422 The app did something wrong, so name the pull request that put it right.', 'the app\'s own fault can\'t close without its pull request')

  console.log('== a rule that stays over its limit doesn\'t pass')
  await close(long.id)
  await closedAgo(long.id, 13)
  // It opened today and closed 13 days ago only here: without this, the day after closing is the day its first run began
  await q(`UPDATE corrective_action_event SET trigger_key = trigger_key || ':then' WHERE action_id = $1`, [long.id])
  await redDays('R12', -30, 0)
  await q(`UPDATE corrective_action SET check_from = now() - interval '1 day' WHERE id = $1`, [long.id])
  await look()
  same((await row(long.id)).step, 'check', 'over it for 13 days since the fix: it waits')
  same(said(await answer(long.id, true)), '409 The app is still looking at this one. It asks you when it can\'t say.', 'and nobody can say it held meanwhile')
  await q(`UPDATE corrective_action SET asked_at = now() WHERE id = $1`, [long.id])
  same(said(await answer(long.id, true)), '409 The rule is over its limit again, so it can\'t have held yet.', 'nor when they had been asked before it crossed again')
  await closedAgo(long.id, 14)
  await look()
  same(`${(await row(long.id)).step} ${(await row(long.id)).round}`, 'contain 2', 'for 14: it came back')
  await close(long.id)
  await closedAgo(long.id, 31)
  await redDays('R12', -30, 0, 'clear')
  await q(`DELETE FROM corrective_rule_day WHERE rule_id = 'R12' AND day >= $1`, [day(-1)])
  await redDays('R12', -1, 0, 'clear')
  await look()
  same((await row(long.id)).step, 'held', 'inside its limit since: it held')

  console.log('== three with one cause')
  await q(`UPDATE corrective_action_event SET facts = facts - 'cause' WHERE what = 'cause'`)
  const [a, b] = [back.id, (await newest('rule')).id]
  for (const x of [a, b]) { await step(x); await step(x, { cause: 'partner' }) }
  same((await list()).reviews.length, 0, 'two')
  await step(ai.id)
  await step(ai.id, { cause: 'partner' })
  await look()
  page = await list()
  same(page.reviews.map(x => `${x.cause} ${x.numbers.length}`).join(), 'partner 3', 'the third opens one task')
  same(said(await admin('POST', `${API}/reviews/${page.reviews[0].id}/done`, { words: 'Fixcheck and two others had the same partner.' })), '422 Leave the guest\'s name out. The booking\'s code is enough.', 'a guest\'s name in what was found')
  same((await admin('POST', `${API}/reviews/${page.reviews[0].id}/done`, { words: 'All three are one partner; the agreement now says who rings whom.' })).status, 200, 'done')
  await look()
  same((await list()).reviews.length, 0, 'and the same three don\'t open another')

  console.log('== late ones')
  const r37 = async () => (await admin('GET', '/api/admin/control-room')).json.rules.find(x => x.id === 'R37')
  await q(`UPDATE corrective_action SET opened_at = now(), updated_at = now() WHERE step NOT IN ('check', 'held', 'void')`)
  await look()
  same((await r37()).state, 'green', 'R37 with none late')
  const waiting = await row(test.id)
  await q(`UPDATE corrective_action SET opened_at = now() - interval '25 hours' WHERE id = $1`, [waiting.id])
  await look()
  const tile = await r37()
  same(`${tile.state} ${tile.lines[0].label} ${tile.lines[0].value}`, 'red Not contained in time 1', 'one 25 hours old and not contained')
  page = await list()
  same(tile.tasks.map(t => `${t.label} > ${t.to}`).join(), `${page.counts.open} open, 1 late, ${page.counts.recurred} came back > corrective-actions`, 'the control room\'s button')
  const behind = (await admin('GET', '/api/admin/control-room/behind?measure=capa_clocks&part=late_contain')).json
  same(behind.sections[0].rows.map(x => x.to).join(), `/admin/82brands/system/corrective-actions?open=${waiting.number}`, 'and what is behind the number')
  same(page.records[0].id, waiting.id, 'it is first on the page')
  same((await row(waiting.id)).told, `${waiting.round}:contain:late`, 'its owner was told that it is late')

  console.log('== a test booking\'s rating')
  const lab = await trip(cruise, 1)
  await rate(lab, 1)
  await look()
  const fake = await newest('rating')
  await q(`UPDATE trip_rating SET left_out_at = now(), left_out_reason = 'A test booking' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [lab.code])
  await look()
  same(`${fake.id !== id} ${(await row(fake.id)).step}`, 'true void', 'left out by 82Brands, so nothing had happened')
  await q(`UPDATE trip_rating SET left_out_at = NULL, left_out_reason = NULL WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [lab.code])
  await look()
  same((await row(fake.id)).step, 'contain', 'counted again, it is open again')
  await q(`UPDATE trip_rating SET left_out_at = now(), left_out_reason = 'A test booking' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [lab.code])
  await look()
  same((await row(fake.id)).step, 'void', 'and left out once more')
  // A real one, closed; then a test booking's low rating opens it again, and is left out
  const real = await trip(cruise, 1)
  await rate(real, 1)
  await look()
  const wasReal = await newest('rating')
  await close(wasReal.id)
  await closedAgo(wasReal.id, 3)
  const closed = await row(wasReal.id)
  const pretend = await trip(cruise, 1)
  await rate(pretend, 1)
  await look()
  same(`${(await row(wasReal.id)).step} ${(await row(wasReal.id)).round}`, 'contain 2', 'a test booking\'s rating opens a closed one again')
  await q(`UPDATE trip_rating SET left_out_at = now(), left_out_reason = 'A test booking' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [pretend.code])
  await look()
  const now = await row(wasReal.id)
  same(`${now.step} ${now.round} ${now.cause} ${now.changed_ref} ${(await events(wasReal.id)).split(' ').at(-1)}`, `check 1 ${closed.cause} ${closed.changed_ref} void`, 'left out, it is closed again as it was, and its fix is still checked')

  console.log('== the settings')
  const set = (await admin('GET', '/api/admin/rules/corrective-actions')).json
  const small = await trip(walk)
  await refund(small, 300)
  same((await admin('PUT', '/api/admin/rules/corrective-actions', { settings: { ...set.settings, refundCedis: 200 }, reason: 'A check of the amount', basedOn: set.updatedAt })).status, 200, 'the amount down to GH₵200')
  await look()
  same(await many('refund'), 5, 'GH₵300 that went back before isn\'t one now')
  const owners = (await admin('GET', `${API}/owners`)).json
  same([...new Set(owners.kinds.map(k => k.owner))].join(), 'platform-owner', 'the platform\'s owner has them all')
  const mine = Object.fromEntries(owners.kinds.map(k => [k.kind, k.owner]))
  const give = (o, basedOn = owners.updatedAt) => admin('PUT', `${API}/owners`, { owners: { ...mine, ...o }, reason: 'A check of the owners', basedOn })
  same(said(await give({ test: people[1].id })), '422 Failed in-person test: choose a sys-admin from the list.', 'to somebody who isn\'t a sys-admin')
  same((await give({ test: people[0].id })).status, 200, 'to one who is')
  same((await list()).records.find(x => x.id === waiting.id).owner, people[0].name, 'the open one is theirs')
  await q(`UPDATE "user" SET role = 'user' WHERE id = $1`, [people[0].id])
  const left = (await admin('GET', `${API}/owners`)).json
  same(`${left.kinds.find(k => k.kind === 'test').owner} ${left.kinds.filter(k => k.lapsed).length}`, 'platform-owner 1', 'and the platform\'s again when they stop being one')
  await twoStep(adminEmail, false)
  same((await give({}, left.updatedAt)).status, 403, 'without two-step sign-in')
  await twoStep(adminEmail, true)

  console.log('== no guest in any of it')
  const all = [await list(), (await admin('GET', '/api/admin/control-room')).json, ...await Promise.all((await q('SELECT id FROM corrective_action')).map(async x => (await admin('GET', `${API}/${x.id}`)).json))]
  const text = JSON.stringify(all) + JSON.stringify(await q('SELECT * FROM corrective_action')) + JSON.stringify(await q('SELECT * FROM corrective_action_event')) + JSON.stringify(await q(`SELECT * FROM activity_event WHERE action LIKE 'corrective.%' AND at >= $1`, [startedAt]))
  for (const [what, x] of [['name', 'Fixcheck'], ['phone', GUEST.phone.slice(4)], ['email', GUEST.email]]) check(!text.includes(x), `their ${what} is in no answer, row or event`)
  await packTests()
  const typed = Number((await one(`SELECT count(*) AS n FROM activity_words w JOIN activity_event e ON e.id = w.event_id WHERE e.action LIKE 'corrective.%' AND e.at >= $1`, [startedAt])).n)
  same(typed, 0, 'words typed here that went to the event log')
  if (log && existsSync(log)) check(!readFileSync(log, 'utf8').includes(GUEST.phone.slice(4)) && !readFileSync(log, 'utf8').includes(GUEST.email), 'nor in the server\'s log')
  const html = await admin('GET', `/admin/82brands/system/corrective-actions?open=${waiting.number}`)
  check(html.status === 200 && html.text.includes('Corrective actions') && html.text.includes(waiting.title.replaceAll('\'', '&#39;')), 'the page shows them')
}

/** A scout's pack that fails its test in person (#1268, D490): sent, rung and tried through the same routes as people use */
async function packTests() {
  console.log('== a scout\'s pack that fails its test')
  const S = '/api/scout/82brands/prospects', V = '/api/admin/verify'
  const scout = { who: person(H), email: `fixes-scout-${s}@example.com`, password: `Fx-${s}-Passw0rd!` }
  let r = await admin('POST', '/api/auth/admin/create-user', { email: scout.email, password: scout.password, name: 'Fixes scout', role: 'user' })
  made.scout = r.json?.user?.id
  await q('UPDATE "user" SET email_verified = true WHERE id = $1', [made.scout])
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'scout', now())`, [randomUUID(), org, made.scout])
  r = await scout.who('POST', '/api/auth/sign-in/email', { email: scout.email, password: scout.password }, from())
  if (r.status !== 200) throw new Error(`the scout's sign-in returned ${r.status}`)
  const at = { lat: 6.61, lng: 0.27 }
  made.area = (await admin('POST', '/api/admin/scouts/areas', { name: `Fixes area ${s}`, ...at, radiusMetres: 20_000 })).json.id
  await admin('PUT', `/api/admin/scouts/areas/${made.area}/scouts`, { scouts: [made.scout] })
  const adminId = (await one('SELECT id FROM "user" WHERE email = $1', [adminEmail])).id
  const setting = async (failedOpens) => {
    const now = (await admin('GET', '/api/admin/rules/pack-checks')).json
    const put = await admin('PUT', '/api/admin/rules/pack-checks', { settings: { ...now.settings, failedOpens }, reason: 'corrective-actions-check', basedOn: now.updatedAt })
    if (put.status !== 200) throw new Error(`the setting returned ${said(put)}`)
  }
  const prospects = {}
  const send = async (name) => {
    let id = prospects[name]
    if (!id) {
      id = prospects[name] = randomUUID()
      const lat = at.lat + Object.keys(prospects).length * 0.004
      await scout.who('POST', S, { id, name: `${name} ${s}`, category: 'craft', lat, lng: at.lng, contactName: GUEST.name ?? null, contactPhone: null })
      await scout.who('PATCH', `${S}/${id}/pack`, { change: { kind: 'experience', bookingMode: 'on_request', outing: 'neither', rates: [{ label: 'Adult', pesewas: 5000, basis: 'per_person' }], included: ['A guide'], days: [1], places: 6, noticeHours: 24, meeting: { lat, lng: at.lng }, meetingNote: 'The gate' }, was: { outing: null, rates: [], included: [], days: [] } })
      await q(`INSERT INTO field_photo (id, organization_id, prospect_id, kind) SELECT gen_random_uuid(), organization_id, id, 'photo' FROM field_prospect, generate_series(1, 3) WHERE id = $1`, [id])
    }
    const sent = await scout.who('POST', `${S}/${id}/pack/send`)
    if (sent.status !== 200) throw new Error(`sending ${name} returned ${said(sent)}`)
    return (await one('SELECT id FROM field_verify WHERE prospect_id = $1 ORDER BY sent_at DESC LIMIT 1', [id])).id
  }
  const tried = async (name, price) => {
    const id = await send(name)
    await admin('POST', `${V}/${id}/call`, { answered: true, points: { rates: true, days: true, agreed: true } })
    const asked = (await admin('GET', `${V}/${id}`)).json.asked
    const t = await admin('POST', `${V}/${id}/test`, { on: day(0), tester: adminId, answers: { ...Object.fromEntries(asked.map(i => [i.key, i.na ? 'na' : 'yes'])), price }, note: `Ring ${GUEST.phone}`, back: 'They asked for more at the gate.' })
    if (t.status !== 200) throw new Error(`the test of ${name} returned ${said(t)}`)
    return id
  }
  const TITLE = 'What a scout\'s pack offers didn\'t pass when it was tried in person'
  const tests = async () => (await q(`SELECT * FROM corrective_action WHERE kind = 'test' AND title = $1 ORDER BY number`, [TITLE]))
  const manyBefore = await many('test')
  await tried('Fixes loom', 'no')
  await look()
  same((await tests()).length, 0, 'with the setting off, as it starts, one that fails opens none')
  await setting('on')
  await look()
  same((await tests()).length, 0, 'nor does it once the setting is on: it failed before')
  const kiln = await tried('Fixes kiln', 'no')
  await tried('Fixes oven', 'yes')
  await look()
  await look()
  const [opened, ...rest] = await tests()
  const entry = (await one('SELECT id FROM atlas_entry WHERE prospect_id = $1', [prospects['Fixes kiln']])).id
  same(`${rest.length} ${opened?.title} ${opened?.step} ${opened?.subjects.join()}`, `0 ${TITLE} contain entry:${entry}`, 'one that fails opens one record, about its atlas entry and naming no business; one that passes opens none')
  same((await one('SELECT count(*)::int AS n FROM corrective_action_event WHERE trigger_key = $1', [`pack-test:${kiln}`])).n, 1, 'counted once, however often the app looks')
  // Merged into another entry meanwhile: the record is still about it
  const into = (await one('SELECT id FROM atlas_entry WHERE prospect_id = $1', [prospects['Fixes oven']])).id
  await q('UPDATE atlas_entry SET merged_into = $2 WHERE id = $1', [entry, into])
  await tried('Fixes kiln', 'no')
  await look()
  same(`${(await tests()).length} ${await events(opened.id)}`, '1 opened again', 'failed again while it is open, and merged into another entry since: it is the same record')
  await close(opened.id)
  await closedAgo(opened.id, 31)
  await look()
  same(`${(await row(opened.id)).step} ${!!(await row(opened.id)).asked_at}`, 'check true', 'closed, and not tried since: its owner is asked')
  await tried('Fixes kiln', 'yes')
  await look()
  same(`${(await row(opened.id)).step} ${await many('test') - manyBefore}`, 'held 1', 'tried again and passed: that shows it held')
  await tried('Fixes oven 2', 'no')
  await setting('off')
  await look()
  same((await tests()).length, 2, 'switched off since, one that failed while it was on still opens its record')
}
const SLUGS = [`fixes-cruise-${s}`, `fixes-walk-${s}`]
try {
  for (const t of TABLES) await q(`DELETE FROM ${t}`)
  await q(`DELETE FROM platform_setting WHERE ${SETTINGS}`)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  for (const p of people) {
    r = await admin('POST', '/api/auth/admin/create-user', { email: p.email, password: p.password, name: p.name, role: 'user' })
    p.id = r.json?.user?.id
    await q('UPDATE "user" SET email_verified = true, role = $2 WHERE id = $1', [p.id, p.role])
    if (p.who === hostAdmin) await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT $1, id, $2, 'admin', now() FROM organization WHERE slug = 'senchi'`, [randomUUID(), p.id])
    r = await p.who('POST', '/api/auth/sign-in/email', { email: p.email, password: p.password }, from())
    if (r.status !== 200) throw new Error(`${p.name} sign-in returned ${r.status}`)
  }
  await twoStep(adminEmail, true)
  await work()
}
catch (e) { check(false, `stopped: ${e.stack}`) }
finally {
  const undo = async (what, f) => { try { await f() } catch (e) { failures.push(what); console.error(`FAIL not put back: ${what}: ${e.message}`) } }
  await undo('two-step sign-in', () => twoStep(adminEmail, twoStepWas))
  await undo('the records', async () => {
    await q('DELETE FROM runbook_version WHERE created_at >= $1', [startedAt])
    for (const t of TABLES) await q(`DELETE FROM ${t}`)
    for (const t of [...TABLES].reverse()) await q(`INSERT INTO ${t} SELECT * FROM before_${t}`)
  })
  await undo('the settings', async () => {
    await q(`DELETE FROM platform_setting WHERE ${SETTINGS}`)
    await q('INSERT INTO platform_setting SELECT * FROM before_settings')
    await q(`DELETE FROM setting_change WHERE ${SETTINGS} AND created_at >= $1`, [startedAt])
    await q('DELETE FROM setting_change WHERE id = ANY($1)', [made.changes])
  })
  await undo('R37\'s series', async () => { await q(`DELETE FROM rule_measure WHERE measure = 'capa_clocks'`); await q('INSERT INTO rule_measure SELECT * FROM before_measures') })
  await undo('the bookings', async () => {
    for (const code of made.codes) {
      const { id } = await one('SELECT id FROM booking WHERE code = $1', [code])
      await q('DELETE FROM money_attention WHERE booking_code = $1', [code])
      for (const t of ['trip_rating', 'receipt', 'payment_refund', 'payment', 'hold', 'booking_line', 'booking_payer', 'booking_note', 'message_log']) await q(`DELETE FROM ${t} WHERE booking_id = $1`, [id])
      await q('DELETE FROM booking WHERE id = $1', [id])
    }
    await q('DELETE FROM payment_event WHERE event_key = ANY($1) OR received_at >= $2', [made.events, startedAt])
  })
  await undo('the products', async () => {
    for (const id of made.products) {
      await q('DELETE FROM atlas_entry WHERE product_id = $1', [id])
      for (const t of ['slot', 'schedule_rule']) await q(`DELETE FROM ${t} WHERE product_id = $1`, [id])
      await q('DELETE FROM product WHERE id = $1', [id])
    }
  })
  await undo('the scout\'s packs', async () => {
    if (made.area) { await q('DELETE FROM field_prospect WHERE area_id = $1', [made.area]); await q('DELETE FROM field_area WHERE id = $1', [made.area]) }
    if (made.scout) await q('DELETE FROM "user" WHERE id = $1', [made.scout])
    for (const t of ['platform_setting', 'setting_change']) await q(`DELETE FROM ${t} WHERE key = 'rules.pack-checks'`)
  })
  await undo('the atlas and the chat', async () => { await q('DELETE FROM atlas_entry WHERE id = ANY($1)', [made.entries]); await q('DELETE FROM concierge_conversation WHERE id = ANY($1)', [made.chats]) })
  await undo('people', () => q('DELETE FROM "user" WHERE id = ANY($1)', [people.map(p => p.id).filter(Boolean)]))
  await db.end()
  paystack.close()
  github.close()
}
console.log(failures.length ? `\n${failures.length} corrective action check(s) failed` : '\nAll corrective action checks passed')
process.exit(failures.length ? 1 : 0)
