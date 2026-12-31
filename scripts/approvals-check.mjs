#!/usr/bin/env node
/**
 * The approvals inbox (#1090, D451), against a running server, its database
 * and a stand-in Paystack:
 *
 * - who may read, ask, approve, change and decline; a yes needs two-step
 *   sign-in;
 * - a rule's action at level 3 waits here, does nothing until a yes, then does
 *   exactly what was shown; a stale page, or something changed since, is
 *   refused and shown again; two yeses at once do it once; undone in Rules;
 * - it runs out by its setting and nothing is done after, at the minute or
 *   later; it goes by itself when the number comes back; a no is kept with why;
 * - money: nobody approves what they asked for; an approver can make it less,
 *   not more, and what was asked is kept; one refund at Paystack however many
 *   approve; one whose answer is lost is never sent again; a payment refunded
 *   by hand meanwhile is shown again; a stop half way repeats nothing;
 * - a rule never waits for a yes nobody was asked for, and one more of its
 *   lines crossed is in the inbox too;
 * - what nobody can take back and has nothing left to do is closed by the
 *   inbox's job, with no email;
 * - the team is told once, no guest is in the log, and forgetting a guest
 *   takes why a refund was asked for.
 *
 * Usage: NODE_ENV=test node scripts/approvals-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made and puts the settings back.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person, refundNotice, waitFor, wakeWorker } from './lib/money-test.mjs'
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
/** Paystack's list of refunds by reference (https://paystack.com/docs/api/refund/#list), once `knows` lets it answer */
let knows = false
paystack.state.route = ({ method, url, send }) => {
  if (url.pathname !== '/refund' || method !== 'GET' || !knows) return false
  const found = paystack.state.refunds.filter(x => x.reference?.toLowerCase() === url.searchParams.get('reference')?.toLowerCase())
  send(200, { status: true, message: 'Refunds retrieved', data: found.map(x => ({ id: x.id, domain: 'test', transaction: x.transaction, amount: x.amount, currency: 'GHS', channel: 'mobile_money', status: 'pending' })), meta: { total: found.length, skipped: 0, perPage: 50, page: 1, pageCount: 1 } })
  return true
}
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (text, args = []) => (await db.query(text, args)).rows
const one = async (text, args = []) => (await q(text, args))[0]
const [admin, second, plain, anon] = [person(H), person(H), person(H), person(H)]
const adminEmail = adminEmails.split(',')[0].trim()
const s = randomUUID().slice(0, 6)
const people = [{ email: `approvals-two-${s}@example.com`, name: 'Approvals Check Two', who: second, role: 'sys-admin' }, { email: `approvals-plain-${s}@example.com`, name: 'Approvals Check Plain', who: plain, role: 'user' }].map(p => ({ ...p, password: `Approvals-${randomUUID()}`, id: null }))
const API = '/api/admin/approvals'
const PB = '/api/admin/playbooks'
const today = new Date().toISOString().slice(0, 10)
const said = r => r.json?.statusMessage ?? r.status
const startedAt = (await one('SELECT now() AS t')).t
const MINE = `key IN ('rules.r5', 'rules.r6', 'rules.r31', 'rules.playbooks', 'rules.approvals')`
const MEASURED = `measure IN ('refund_share_60d', 'company_overdue', 'stop_rules')`
const before = { settings: await q(`SELECT key, value, updated_by, updated_at FROM platform_setting WHERE ${MINE}`), measures: await q(`SELECT * FROM rule_measure WHERE ${MEASURED}`) }
const made = { products: [], codes: [], events: [] }
let ip = 0

const org = (await one('SELECT id FROM organization WHERE is_platform'))?.id
const deal = await one(`SELECT s.id, s.host_organization_id AS host, s.partner_organization_id AS partner, o.name FROM partnership s JOIN organization o ON o.id = s.partner_organization_id JOIN organization h ON h.id = s.host_organization_id WHERE o.slug = 'dodi-world' AND h.slug = 'senchi'`)
if (!org || !deal) throw new Error('Seed the catalogue first')
const SLUGS = [`ap-check-cruise-${s}`, `ap-check-walk-${s}`]

const setting = (key, value) => q('INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()', [key, JSON.stringify(value)])
async function measured(measure, rows) {
  await q('DELETE FROM rule_measure WHERE measure = $1', [measure])
  for (const x of rows) await q('INSERT INTO rule_measure (id, organization_id, measure, day, part, value, unit) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6)', [org, measure, today, x.part ?? '', x.value, x.unit])
}
async function refunds(value) {
  await q(`DELETE FROM rule_measure WHERE measure = 'refund_share_60d'`)
  await q(`INSERT INTO rule_measure (id, organization_id, measure, day, part, value, unit) VALUES (gen_random_uuid(), $1, 'refund_share_60d', $2, $3, $4, 'bp')`, [org, today, `partner:${deal.partner}`, value])
}
async function job(queue, start) {
  const id = start ? (await start()).json.job : (await one(`INSERT INTO pgboss.job (name, data) VALUES ($1, '{}') RETURNING id`, [queue])).id
  if (!start) await wakeWorker(db, queue)
  const state = await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [id]))?.state, x => ['completed', 'failed', 'cancelled'].includes(x), { ceilingMs: 90_000 })
  if (state !== 'completed') throw new Error(`${queue}: ${state}`)
}
const look = () => job('rules.playbooks', () => admin('POST', `${PB}/look`))
const sweep = () => job('rules.approvals')
/** The booking layer's own look at refunds with no answer, made as old as it waits for */
async function payments(b) {
  await q(`UPDATE payment_refund SET created_at = now() - interval '11 minutes' WHERE status = 'pending' AND payment_id = (SELECT id FROM payment WHERE reference = $1)`, [b.reference])
  knows = true
  try { await job('payments.event-sweep') }
  finally { knows = false }
}
/** Over the limit, back inside first, so it is a new breach */
async function breach(value) { await refunds(100); await look(); await refunds(value); await look() }
const row = id => one('SELECT * FROM approval WHERE id = $1', [id])
const newest = () => one('SELECT * FROM approval WHERE created_at >= $1 ORDER BY created_at DESC LIMIT 1', [startedAt])
const runOf = a => one('SELECT * FROM rule_run WHERE id = $1', [a.run_id])
const yes = (who, a, seal = a.seal) => who('POST', `${API}/${a.id}/approve`, { seal })
const twoStep = (email, on) => q('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [email, on])
const paused = async () => (await one('SELECT instant_paused_at AS at FROM partnership WHERE id = $1', [deal.id])).at !== null
const sent = c => paystack.state.refunds.filter(x => x.transaction === c.charge)

/** A guest's booking, paid through checkout and Paystack's own notice, as the site makes one */
async function paidBooking() {
  const b = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: inDays(45), guests: 2, stops: [SLUGS[1]], idempotencyKey: randomUUID(), contact: { name: 'Approvals check guest', phone: '024 000 0000' }, acceptTerms: true }, `10.95.0.${++ip}`)
  if (b.status !== 201) throw new Error(`booking returned ${b.status}: ${b.text.slice(0, 200)}`)
  made.codes.push(b.json.code)
  const c = await admin('POST', `/api/bookings/${b.json.code}/pay`, { token: b.json.token }, `10.95.1.${ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const charge = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id: charge })
  await notify(H, sk, 'charge.success', { id: charge, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  made.events.push(`charge.success:${charge}`)
  await handled(db, `charge.success:${charge}`)
  return { code: b.json.code, reference: c.json.reference, amount: c.json.amountPesewas, charge }
}
const askRefund = async (who, b, amountPesewas, why = 'The boat broke down half way') => who('POST', API, { kind: 'refund', input: { reference: b.reference, amountPesewas }, why })

async function work() {
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  for (const [i, supplier] of [deal.partner, deal.host].entries()) {
    const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, guest_price_pesewas, net_rate_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', 20000, $6, 'instant', 'published', true, true, current_date) RETURNING id`, [deal.host, supplier, i ? null : deal.id, SLUGS[i], ['Approvals cruise', 'Approvals walk'][i], i ? null : 15000])
    made.products.push(id)
    await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 50, current_date)`, [deal.host, id])
  }
  await setting('rules.playbooks', { 'refunds-pause': 'on' })
  await setting('rules.r5', { maxBp: 150, partnerPercent: 5, level: 3 })

  console.log('== who may')
  const none = randomUUID()
  const routes = [['GET', API], ['POST', API], ['POST', `${API}/${none}/approve`], ['POST', `${API}/${none}/edit`], ['POST', `${API}/${none}/decline`], ['GET', `${API}/${none}/words`]]
  const codes = async who => (await Promise.all(routes.map(([m, p]) => who(m, p, m === 'POST' ? {} : undefined)))).map(x => x.status).join(' ')
  const [out, wrong] = [await codes(anon), await codes(plain)]
  check(out === '401 401 401 401 401 401', `signed out: ${out}`)
  check(wrong === '403 403 403 403 403 403', `signed in, no sys-admin: ${wrong}`)

  console.log('== a rule at level 3 waits for a yes')
  await breach(725)
  let a = await newest()
  let r = await admin('GET', API)
  const shown = r.json.waiting.find(x => x.id === a?.id)
  check(a?.source === 'playbook' && shown?.title === `Pause ${deal.name}'s instant booking` && shown.from === 'R5\'s playbook' && /7\.3%/.test(shown.why.join()) && /on request/.test(shown.will), `in the inbox: ${shown?.title}, ${shown?.from}, ${shown?.why}`)
  check(!await paused() && (await runOf(a)).status === 'waiting', 'nothing is done')
  await waitFor(async () => (await row(a.id)).told_at, Boolean)
  const told = (await row(a.id)).told_at
  await sweep()
  check(told !== null && String((await row(a.id)).told_at) === String(told), 'the team was told, once')
  await twoStep(adminEmail, false)
  r = await yes(admin, a)
  check(r.status === 403 && !await paused(), `a yes needs two-step sign-in: ${r.status}`)
  await twoStep(adminEmail, true)
  r = await yes(admin, a, '0'.repeat(64))
  check(r.status === 409 && !await paused() && (await row(a.id)).status === 'waiting', `a page that showed something else: ${said(r)}`)
  await q(`UPDATE product SET name = 'Approvals sunset cruise' WHERE id = $1`, [made.products[0]])
  r = await yes(admin, a)
  let now = await row(a.id)
  check(r.status === 409 && !await paused() && now.version === 2 && /sunset/.test(now.will) && now.seal !== a.seal, `changed since it was shown: ${said(r)} It now says: ${now.will.slice(0, 60)}…`)
  r = await yes(admin, a)
  check(r.status === 409 && !await paused(), 'the old page is still refused')
  const both = await Promise.all([yes(admin, now), yes(second, now)])
  now = await row(a.id)
  check(both.map(x => x.status).sort().join() === '200,409' && await paused() && now.status === 'approved', `two yeses at once do it once (${both.map(x => x.status)}): ${now.result}`)
  let run = await runOf(a)
  check(run.told_at !== null, 'and nobody is told a rule acted by itself')
  check(run.status === 'done' && run.accepted && (await admin('GET', '/api/admin/rulebook/R5')).json.accepted === 1, 'the rule\'s task is done, and counts as accepted as it was written')
  r = await admin('POST', `${PB}/runs/${run.id}/undo`, {})
  check(r.status === 200 && !await paused(), `undone in Rules: ${r.json?.result}`)

  console.log('== it runs out')
  await breach(810)
  a = await newest()
  check(Math.round((a.expires_at - a.created_at) / 3_600_000) === 72, `72 hours by default (${Math.round((a.expires_at - a.created_at) / 3_600_000)})`)
  await q(`UPDATE approval SET expires_at = now() - interval '1 second' WHERE id = $1`, [a.id])
  r = await yes(admin, a)
  now = await row(a.id)
  check(r.status === 409 && !await paused() && now.status === 'expired' && (await runOf(a)).status === 'expired', `a yes a second late: ${said(r)}`)
  r = await yes(admin, a)
  check(r.status === 409 && !await paused(), `and later: ${said(r)}`)
  await look()
  check((await newest()).id === a.id, 'the same breach doesn\'t ask again')
  // Through its own page, so the server reads it at once
  r = await admin('PUT', '/api/admin/rules/approvals', { settings: { hours: 5, moneyHours: 2 }, reason: 'Approvals check', basedOn: null })
  check(r.status === 200 && (await admin('PUT', '/api/admin/rules/approvals', { settings: { hours: 721, moneyHours: 2 }, reason: 'Approvals check', basedOn: r.json.updatedAt })).status === 422, `how long is a setting, inside its bounds (${r.status})`)
  await breach(820)
  a = await newest()
  check(Math.round((a.expires_at - a.created_at) / 3_600_000) === 5, 'and the next one follows it')
  await q(`UPDATE approval SET expires_at = now() - interval '1 second', told_at = now() - interval '1 hour' WHERE id = $1`, [a.id])
  await sweep()
  now = await row(a.id)
  check(now.status === 'expired' && now.told_at > new Date(Date.now() - 600_000), `with nobody looking, it says so: ${now.result}`)

  console.log('== it goes by itself, or somebody says no')
  await breach(830)
  a = await newest()
  await refunds(100); await look()
  now = await row(a.id)
  check(now.status === 'withdrawn' && (await runOf(a)).status === 'passed' && (await runOf(a)).ended_at !== null, `the number came back: ${now.result}`)
  r = await yes(admin, a)
  check(r.status === 409 && !await paused(), `nothing left to approve: ${said(r)}`)
  await breach(840)
  a = await newest()
  r = await admin('POST', `${API}/${a.id}/decline`, { reason: 'no' })
  check(r.status === 400, `a no needs its reason: ${r.status}`)
  r = await admin('POST', `${API}/${a.id}/decline`, { reason: 'One storm, not the partner' })
  now = await row(a.id)
  run = await runOf(a)
  check(r.status === 200 && now.reason === 'One storm, not the partner' && run.status === 'declined' && run.reason === now.reason && !run.accepted, 'kept with why, here and on the rule\'s task')
  r = await yes(admin, a)
  check(r.status === 409 && !await paused(), `a yes after a no: ${said(r)}`)

  console.log('== money: asked by one, approved by another')
  const b = await paidBooking()
  r = await askRefund(admin, b, b.amount + 1)
  check(r.status === 409, `more than was paid can't be asked: ${said(r)}`)
  r = await askRefund(admin, b, 5000, '')
  check(r.status === 400, `nor without why: ${said(r)}`)
  r = await admin('POST', API, { kind: 'pause_instant_booking', input: { run: run.id }, why: 'By hand' })
  check(r.status === 400, `nor a playbook's action by hand: ${said(r)}`)
  r = await askRefund(admin, b, 5000)
  a = await row(r.json?.id)
  check(r.status === 201 && sent(b).length === 0 && /GH₵50 of the GH₵400/.test(a.will) && Math.round((a.expires_at - a.created_at) / 3_600_000) === 2, `asked, nothing sent, with money's own time: ${a.will}`)
  r = await yes(admin, a)
  check(r.status === 403 && sent(b).length === 0 && (await row(a.id)).status === 'waiting', `the one who asked: ${said(r)}`)
  await twoStep(people[0].email, false)
  r = await yes(second, a)
  check(r.status === 403 && sent(b).length === 0, `another without two-step sign-in: ${r.status}`)
  await twoStep(people[0].email, true)
  const change = (who, x, amountPesewas) => who('POST', `${API}/${x.id}/edit`, { seal: x.seal, change: { amountPesewas } })
  r = await change(second, a, 6000)
  check(r.status === 422 && (await row(a.id)).input.amountPesewas === 5000, `more than was asked: ${said(r)}`)
  r = await change(second, a, 3000)
  now = await row(a.id)
  check(r.status === 200 && now.input.amountPesewas === 3000 && now.first_input.amountPesewas === 5000 && now.edited_by === people[0].id && sent(b).length === 0, 'made less, with what was asked kept beside it, and still waiting')
  r = await yes(second, a)
  check(r.status === 409 && sent(b).length === 0, `a yes to the amount before the change: ${said(r)}`)
  r = await yes(admin, now)
  check(r.status === 403 && sent(b).length === 0, 'the one who asked can\'t approve it changed either')
  const many = await Promise.all([1, 2, 3].map(() => yes(second, now)))
  now = await row(a.id)
  const rows = await q('SELECT r.amount_pesewas AS amount, r.requested_by AS by FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1', [b.reference])
  check(many.filter(x => x.status === 200).length === 1 && sent(b).length === 1 && sent(b)[0].amount === 3000 && rows.length === 1 && rows[0].amount === 3000 && rows[0].by === people[0].id, `three yeses, one refund of GH₵30 at Paystack (${many.map(x => x.status)}; ${sent(b).map(x => x.amount)}): ${now.result}`)

  console.log('== money that moved meanwhile')
  r = await askRefund(admin, b, 10_000)
  a = await row(r.json.id)
  r = await admin('POST', '/api/payments/refunds', { reference: b.reference, amountPesewas: 2000 })
  check(r.status === 200 && sent(b).length === 2, `somebody refunds part of it by hand (${r.status})`)
  r = await yes(second, a)
  now = await row(a.id)
  check(r.status === 409 && sent(b).length === 2 && now.version === 2 && /GH₵250 is left/.test(now.will), `shown again with what is left now: ${now.will}`)
  await admin('POST', '/api/payments/refunds', { reference: b.reference, amountPesewas: 30_000 })
  r = await yes(second, now)
  now = await row(a.id)
  check(r.status === 409 && sent(b).length === 3 && now.status === 'waiting' && now.version === 3 && /Only GH₵50 is left/.test(now.will), `more than is left is shown again: ${now.will}`)
  r = await yes(second, now)
  check(r.status === 409 && sent(b).length === 3, `and can't go as it is: ${said(r)}`)
  r = await change(second, now, 2000)
  now = await row(a.id)
  check(r.status === 200 && /^GH₵20 of/.test(now.will), 'made less, it can')
  // Two requests on one payment, each shown while GH₵50 was left, both approved at once
  r = await askRefund(admin, b, 2000, 'Asked for twice')
  const twin = await row(r.json.id)
  const race = await Promise.all([yes(second, now), yes(second, twin)])
  const pair = [await row(a.id), await row(twin.id)]
  check(race.map(x => x.status).sort().join() === '200,409' && sent(b).length === 4 && pair.map(x => x.status).sort().join() === 'approved,waiting', `two on one payment at once: one goes, the other is shown again (${race.map(x => x.status)}; ${sent(b).length} sent)`)

  console.log('== an answer that never comes, and a stop half way')
  const c = await paidBooking()
  r = await askRefund(admin, c, 4000)
  a = await row(r.json.id)
  paystack.state.refundLost = true
  r = await yes(second, a)
  paystack.state.refundLost = false
  now = await row(a.id)
  check(r.status === 200 && r.json.status === 'unsure' && now.status === 'unsure' && sent(c).length === 1, `it may have gone: ${now.result}`)
  r = await yes(second, now)
  await sweep()
  check(r.status === 409 && sent(c).length === 1, `never sent again from here: ${said(r)}`)
  await waitFor(async () => (await row(a.id)).told_at, Boolean)
  await payments(c); await sweep()
  now = await row(a.id)
  check(now.status === 'approved' && sent(c).length === 1, `found at Paystack since, it says so: ${now.result}`)
  const d = await paidBooking()
  r = await askRefund(admin, d, 4000)
  a = await row(r.json.id)
  // As a yes leaves it when the server stops before Paystack is asked: the refund reserved and the approval claimed, in one transaction
  const reserved = await one(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, requested_by) SELECT gen_random_uuid(), organization_id, booking_id, id, 4000, 'admin', $2 FROM payment WHERE reference = $1 RETURNING id`, [d.reference, people[0].id])
  await q(`UPDATE approval SET status = 'doing', refund_id = $3, decided_by = $2, decided_at = now() - interval '11 minutes' WHERE id = $1`, [a.id, people[0].id, reserved.id])
  await sweep()
  now = await row(a.id)
  check(now.status === 'unsure' && sent(d).length === 0, `stopped while it was being done, the inbox sends nothing: ${now.result}`)
  r = await askRefund(admin, d, 4000)
  check(r.status === 409, `nor can it be asked for again meanwhile: ${said(r)}`)
  await payments(d); await payments(d); await sweep()
  now = await row(a.id)
  check(now.status === 'approved' && sent(d).length === 1, `the payment checks finish it, once, and it says so (${sent(d).length} sent): ${now.result}`)
  r = await askRefund(admin, d, 4000)
  r = await admin('POST', `${API}/${r.json.id}/decline`, { reason: 'Asked by mistake' })
  check(r.status === 200 && sent(d).length === 1, 'whoever asked can take it back')
  // Refused by Paystack, clearly
  r = await askRefund(admin, d, 4000)
  a = await row(r.json.id)
  paystack.state.refundRefused = true
  r = await yes(second, a)
  paystack.state.refundRefused = false
  check(r.json?.status === 'failed' && (await row(a.id)).status === 'failed', `Paystack says no: ${r.json?.result}`)
  // What it counts as is the booking layer's to say: money paid late that Paystack refused is still that, typed again
  await q(`UPDATE payment_refund SET reason = 'late_payment' WHERE id = $1`, [(await row(a.id)).refund_id])
  r = await askRefund(admin, d, 4000)
  a = await row(r.json.id)
  r = await yes(second, a)
  check(/as money paid late or twice/.test(a.will) && r.json?.status === 'approved' && (await one('SELECT reason FROM payment_refund WHERE id = $1', [(await row(a.id)).refund_id])).reason === 'late_payment', `shown as what it is recorded as: ${a.will}`)

  console.log('== a rule\'s action cut off half way')
  await breach(850)
  a = await newest()
  await q(`UPDATE approval SET status = 'doing', decided_by = $2, decided_at = now() - interval '11 minutes' WHERE id = $1`, [a.id, people[0].id])
  await q(`UPDATE rule_run SET status = 'acting', decided_by = $2, decided_at = now() - interval '11 minutes' WHERE id = $1`, [a.run_id, people[0].id])
  await look(); await sweep()
  now = await row(a.id)
  check(now.status === 'approved' && await paused() && (await runOf(a)).status === 'done', `finished by the next look, as it was approved: ${now.result}`)
  await admin('POST', `${PB}/runs/${a.run_id}/undo`, {})
  await breach(860)
  a = await newest()
  await q(`UPDATE approval SET status = 'doing', decided_by = $2, decided_at = now() - interval '11 minutes' WHERE id = $1`, [a.id, people[0].id])
  await sweep(); await look()
  const again = await newest()
  check((await row(a.id)).status === 'failed' && again.id !== a.id && again.run_id === a.run_id && again.status === 'waiting' && !await paused(), 'stopped before it began: it is asked for again')

  await refunds(100); await look()

  console.log('== a rule never waits for a yes nobody was asked for')
  await setting('rules.playbooks', { 'overdue-credit': 'on', 'stop-rule': 'on' })
  for (const id of ['R6', 'R31']) await setting(`rules.${id.toLowerCase()}`, { ...(await admin('GET', `/api/admin/rulebook/${id}`)).json.settings, level: 3 })
  made.company = (await one(`INSERT INTO corporate_account (id, organization_id, name, credit_days, credit_limit_pesewas) VALUES (gen_random_uuid(), $1, $2, 21, 1234500) RETURNING id`, [deal.host, `Approvals Check ${s} Ltd`])).id
  const owes = days => measured('company_overdue', [{ value: days, unit: 'days' }, { part: `company:${made.company}`, value: days, unit: 'days' }, { part: `used:${made.company}`, value: 100, unit: 'pesewas' }])
  const credit = days => q('UPDATE corporate_account SET credit_days = $2, credit_limit_pesewas = $3 WHERE id = $1', [made.company, days, days && 1234500])
  await owes(40); await look()
  a = await newest()
  check(a.kind === 'block_credit' && a.status === 'waiting', `asked: ${a.title}`)
  // It didn't work, its terms came off by hand, and somebody tries it again
  await q(`UPDATE approval SET status = 'failed', decided_at = now() WHERE id = $1`, [a.id])
  await q(`UPDATE rule_run SET status = 'failed' WHERE id = $1`, [a.run_id])
  await credit(null)
  r = await admin('POST', `${PB}/runs/${a.run_id}/accept`, {})
  check(r.json?.status === 'nothing' && (await runOf(a)).status === 'nothing', `nothing to do by then, and it says so: ${r.json?.result}`)
  await credit(21); await look()
  check((await newest()).run_id !== a.run_id && (await newest()).status === 'waiting', 'given credit again in the same breach: asked again')
  a = await newest()
  await q('DELETE FROM approval WHERE id = $1', [a.id])
  await owes(0); await look()
  check((await runOf(a)).status === 'passed', 'one a stop left without its approval still ends with its breach')
  const lines = (kept, reserve) => measured('stop_rules', [{ part: 'quarter_kept', value: kept, unit: 'bp' }, { part: 'bookings', value: 3, unit: 'count' }, { part: 'reserve', value: reserve, unit: 'hundredths' }])
  await lines(1500, 900); await look()
  a = await newest()
  await waitFor(async () => (await row(a.id)).told_at, Boolean)
  await lines(1500, 1); await look()
  now = await row(a.id)
  check(a.kind === 'raise_flag' && a.why.length === 1 && now.why.length === 2 && now.seal !== a.seal, `another line of its rule crossed meanwhile is in the inbox too (${now.why.length} reasons)`)
  check((await waitFor(async () => (await row(a.id)).told_at, t => t && String(t) !== String(a.told_at))) !== null, 'and the team is told')
  // Done and over before the inbox got to it
  await q(`UPDATE approval SET status = 'doing', decided_by = $2, decided_at = now() - interval '11 minutes' WHERE id = $1`, [a.id, people[0].id])
  await q(`UPDATE rule_run SET status = 'passed', done_at = now(), ended_at = now(), result = 'The number is back inside its limit, so it came down.' WHERE id = $1`, [a.run_id])
  await sweep()
  check((await row(a.id)).status === 'approved', `one over before the inbox looked isn't left as being done: ${(await row(a.id)).result}`)

  console.log('== nothing left to do, and nobody looking (#1276)')
  const e = await paidBooking()
  r = await askRefund(admin, e, 4000)
  a = await row(r.json.id)
  check(await waitFor(async () => (await row(a.id)).told_at, Boolean) !== null, 'the team is told of a request')
  const heard = String((await row(a.id)).told_at)
  await sweep()
  check((await row(a.id)).status === 'waiting', 'one that can still be done is left waiting')
  const back = () => admin('POST', '/api/payments/refunds', { reference: e.reference, amountPesewas: e.amount })
  await back()
  await sweep()
  r = await yes(second, await row(a.id))
  check((await row(a.id)).status === 'waiting' && r.status === 409 && sent(e).length === 1, `all of it is on its way back by hand, which Paystack can still refuse, so the request waits and a yes sends nothing: ${(await row(a.id)).status}, ${r.status}`)
  await refundNotice(H, sk, db, 'refund.failed', { reference: e.reference, amount: e.amount })
  await sweep()
  check((await row(a.id)).status === 'waiting', `refused: the money is free again and the request is still there (${(await row(a.id)).status})`)
  await back()
  await refundNotice(H, sk, db, 'refund.processed', { reference: e.reference, amount: e.amount })
  await sweep()
  now = await row(a.id)
  check(now.status === 'withdrawn' && /nothing to refund|Nothing is left/.test(now.result) && sent(e).length === 2, `all of it has gone back, so the request is closed with no tap: ${now.status}, ${now.result}`)
  check(String(now.told_at) === heard, 'and nobody is emailed about it')

  console.log('== a guest forgotten')
  const phone = `+23324${String(Date.now()).slice(-7)}`
  await q(`UPDATE booking SET contact_phone = $2, on_date = current_date - 3 WHERE code = $1`, [b.code, phone])
  await q(`UPDATE booking_line SET on_date = current_date - 3 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])
  await q(`UPDATE payment_refund SET status = 'processed' WHERE status = 'pending' AND payment_id = (SELECT id FROM payment WHERE reference = $1)`, [b.reference])
  const typed = async () => Number((await one(`SELECT count(*) AS n FROM activity_words w JOIN activity_event e ON e.id = w.event_id JOIN approval a ON a.id::text = e.subject_id WHERE e.subject_type = 'approval' AND a.input->>'reference' = $1`, [b.reference])).n)
  const had = await typed()
  r = await admin('POST', '/api/admin/guests/forget', { q: phone, expect: { bookings: 1, signups: 0 } })
  const left = await q(`SELECT why, reason FROM approval WHERE input->>'reference' = $1`, [b.reference])
  check(r.status === 200 && had > 0 && await typed() === 0 && left.length > 1 && left.every(x => x.reason === null && x.why.join() === 'Forgotten with the guest.'), `why somebody asked goes with them (${r.status} ${had ? '' : 'nothing was typed '}${left.length} requests): ${r.status === 200 ? '' : said(r)}`)

  console.log('== what is kept')
  const log = JSON.stringify(await q(`SELECT * FROM activity_event WHERE action LIKE 'rules.approval_%' AND at >= $1`, [startedAt]))
  const edited = await one(`SELECT change FROM activity_event WHERE action = 'rules.approval_edited' AND at >= $1 ORDER BY at LIMIT 1`, [startedAt])
  check(edited?.change?.[0]?.field === 'amountPesewas' && edited.change[0].before === 5000 && edited.change[0].after === 3000, `a change is in the event log (${JSON.stringify(edited?.change)})`)
  check(!log.includes(deal.name) && !log.includes('boat broke') && !log.includes('storm'), 'with no name and none of the words typed')
  if (process.env.SERVER_LOG) check(!/Approvals check guest|24 ?000 ?0000/.test(readFileSync(process.env.SERVER_LOG, 'utf8')), 'and no guest in the server\'s log')
  r = await admin('GET', '/admin/82brands/system/approvals')
  check(r.status === 200 && r.text.includes('What waits for a yes'), `the page renders (${r.status})`)
}

const twoStepWas = (await one('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail])).was
try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  for (const p of people) {
    r = await admin('POST', '/api/auth/admin/create-user', { email: p.email, password: p.password, name: p.name, role: 'user' })
    p.id = r.json?.user?.id
    await q('UPDATE "user" SET email_verified = true, role = $2 WHERE id = $1', [p.id, p.role])
    r = await p.who('POST', '/api/auth/sign-in/email', { email: p.email, password: p.password }, `10.95.9.${++ip}`)
    if (r.status !== 200) throw new Error(`${p.name} sign-in returned ${r.status}`)
  }
  await twoStep(adminEmail, true)
  await twoStep(people[0].email, true)
  await work()
}
catch (e) { check(false, `stopped: ${e.message}`) }
finally {
  await twoStep(adminEmail, twoStepWas)
  await q('DELETE FROM approval WHERE created_at >= $1', [startedAt])
  await q('DELETE FROM rule_run WHERE created_at >= $1', [startedAt])
  await q('UPDATE partnership SET instant_paused_at = NULL WHERE id = $1', [deal.id])
  for (const code of made.codes) {
    const { id } = await one('SELECT id FROM booking WHERE code = $1', [code])
    await q('DELETE FROM money_attention WHERE booking_code = $1', [code])
    for (const t of ['receipt', 'payment_refund', 'payment', 'hold', 'booking_line', 'booking_payer', 'booking_note', 'message_log']) await q(`DELETE FROM ${t} WHERE booking_id = $1`, [id])
    await q('DELETE FROM booking WHERE id = $1', [id])
  }
  await q('DELETE FROM payment_event WHERE event_key = ANY($1)', [made.events])
  for (const id of made.products) {
    for (const t of ['slot', 'schedule_rule']) await q(`DELETE FROM ${t} WHERE product_id = $1`, [id])
    await q('DELETE FROM product WHERE id = $1', [id])
  }
  await q(`DELETE FROM rule_measure WHERE ${MEASURED}`)
  if (made.company) await q('DELETE FROM corporate_account WHERE id = $1', [made.company])
  for (const m of before.measures) await q('INSERT INTO rule_measure (id, organization_id, measure, day, part, value, unit, top, bottom, why, worked_at) VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10, $11)', [m.id, m.organization_id, m.measure, m.day, m.part, m.value, m.unit, m.top, m.bottom, m.why, m.worked_at])
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  for (const x of before.settings) await q('INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, $4)', [x.key, JSON.stringify(x.value), x.updated_by, x.updated_at])
  await q(`DELETE FROM setting_change WHERE key = 'rules.approvals' AND created_at >= $1`, [startedAt])
  for (const p of people) if (p.id) await q('DELETE FROM "user" WHERE id = $1', [p.id])
  await db.end()
  paystack.close()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll approval checks passed')
process.exit(failures.length ? 1 : 0)
