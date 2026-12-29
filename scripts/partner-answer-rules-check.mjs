#!/usr/bin/env node
/**
 * Partner answer windows as a host rule (#658, D8, D267, D271), against a
 * running server, its database and a stand-in Paystack:
 *
 * - System → Bookings has the platform's window (D8's by default); the terms
 *   quote it, and a change there is a new terms version;
 * - a host reads its own at /api/host/:slug/rules/partner-answers: its members
 *   read, its owner changes it with two-step sign-in and a reason; an admin
 *   or a member can't; a partner-only organisation, another group or signed
 *   out can't;
 * - an ask paid after the host's change gets the host's window; one paid
 *   before keeps the deadline it was given; another host's change never
 *   reaches the terms;
 * - "Use the platform's" takes the host back, audited;
 * - a partner's own hours (#677, D280) replace the host's for that partner's
 *   asks alone, still inside the host's opening hours; the owner changes them
 *   with two-step sign-in, a reason and the value read; migration 0083 keeps
 *   a number someone had typed and drops the default nobody chose.
 *
 * Usage: NODE_ENV=test node scripts/partner-answer-rules-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Puts every rule back and removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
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
const owner = person(H)
const helper = person(H)
const plain = person(H)
/** Audit rows from this run only: a database used before holds older ones with the same key and reason */
const START = new Date()
const anon = person(H)
const suffix = randomUUID().slice(0, 6)
const ASK = `test-answer-ask-${suffix}`
const adminEmail = adminEmails.split(',')[0].trim()
const codes = new Set()
const eventKeys = []
const userIds = []
const PARTNER_ASK = `test-answer-partner-${suffix}`
let productId = null
let partnerProductId = null
let deal = null
let hostId = null
let twoStepWas = null
let platformWas = null
let ip = 0
const HOUR = 3_600_000
const HOST = '/api/host/senchi/rules/partner-answers'
/** The rules are kept 15 seconds in each process (D268): wait it out after a save */
const settle = () => sleep(15_500)

async function book(stops = [ASK]) {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(31), guests: 2, stops, idempotencyKey: randomUUID(), contact: { name: 'Answer check guest', phone: '024 000 0071' }, acceptTerms: true }, `10.87.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r.json
}
/** Checkout through the guest route, then Paystack says it's paid; returns the stop's deadline and when it was paid */
async function payAndDue(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.87.1.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  const at = Date.now()
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`)
  const rows = (await db.query(`SELECT l.product_slug, l.partner_due_at FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [b.code])).rows
  const dueOf = slug => { const d = rows.find(x => x.product_slug === slug)?.partner_due_at; return d ? new Date(d).getTime() : null }
  return { at, due: dueOf(ASK), partnerDue: dueOf(PARTNER_ASK) }
}
/** A user who is a member of Senchi with this role, signed in, two-step sign-in on */
async function member(who, role) {
  const email = `answer-${role}-${suffix}@example.com`
  const password = `An-${suffix}-Passw0rd!`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Answer check ${role}`, role: 'user' })
  const id = (await db.query('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [email])).rows[0].id
  userIds.push(id)
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), hostId, id, role])
  const r = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.87.2.${++ip}`)
  if (r.status !== 200) throw new Error(`${role} sign-in returned ${r.status}`)
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE id = $1', [id])
  return id
}

try {
  hostId = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!hostId) throw new Error('Seed the catalogue first (no senchi organisation)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Answer check boat', 'per_person', 20000, 'on_request', 'published', true, true, current_date) RETURNING id`, [hostId, ASK])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 20, current_date)`, [hostId, productId])
  // Dodi World's stop, for a partner's own hours (#677)
  deal = (await db.query(`SELECT p.id, p.partner_organization_id AS partner, p.answer_hours AS hours FROM partnership p JOIN organization o ON o.id = p.partner_organization_id WHERE p.host_organization_id = $1 AND o.slug = 'dodi-world'`, [hostId])).rows[0]
  if (!deal) throw new Error('Seed the catalogue first (no dodi-world partnership)')
  await db.query('UPDATE partnership SET answer_hours = NULL WHERE id = $1', [deal.id])
  partnerProductId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Answer check partner walk', 'per_person', 10000, 20000, 'on_request', 'published', true, true, current_date) RETURNING id`, [hostId, deal.partner, deal.id, PARTNER_ASK])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{14:00}', 20, current_date)`, [hostId, partnerProductId])
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await db.query(`SELECT two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])).rows[0].two_factor_enabled
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  await member(owner, 'owner')
  await member(helper, 'admin')
  await member(plain, 'member')

  console.log('== the platform\'s window and the terms (#658)')
  r = await admin('GET', '/api/admin/rules/partner-answers')
  const P0 = r.json
  platformWas = P0?.settings ?? null
  check(r.status === 200 && JSON.stringify(P0.defaults) === JSON.stringify({ openHour: 7, closeHour: 20, answerHours: 4, nextMorningHour: 10 }), `the default is D8's (${r.status} ${JSON.stringify(P0?.defaults)})`)
  const W0 = (await anon('GET', '/api/booking-rules')).json
  check(JSON.stringify(W0?.partnerAnswer) === JSON.stringify(P0.settings), `GET /api/booking-rules gives the platform's window (${JSON.stringify(W0?.partnerAnswer)})`)
  r = await anon('GET', '/terms')
  check(/answers by the time your booking page shows: usually within 4 hours between 7am and 8pm, otherwise by 10am the next day/.test(r.text), 'the terms quote it')
  r = await admin('PUT', '/api/admin/rules/partner-answers', { settings: { ...P0.settings, openHour: 10, nextMorningHour: 10 }, reason: 'Answer check', basedOn: P0.updatedAt })
  check(r.status === 422 && /after partners start answering/.test(r.text), `a next morning before opening → 422 (${r.status})`)
  r = await admin('PUT', '/api/admin/rules/partner-answers', { settings: { ...P0.settings, answerHours: 3 }, reason: 'Answer check', basedOn: P0.updatedAt })
  check(r.status === 200, `the platform's: 3 hours (${r.status})`)
  await settle()
  const W1 = (await anon('GET', '/api/booking-rules')).json
  r = await anon('GET', '/terms')
  check(W1?.partnerAnswer?.answerHours === 3 && W1.termsVersion !== W0.termsVersion && /usually within 3 hours between 7am and 8pm/.test(r.text), `a new window is new terms words and a new version (${W1?.termsVersion})`)

  console.log('== who can read and change a host\'s own')
  check((await anon('GET', HOST)).status === 401 && (await anon('PUT', HOST, { settings: { openHour: 7, closeHour: 20, answerHours: 2, nextMorningHour: 10 }, reason: 'x', basedOn: null })).status === 401 && (await anon('DELETE', HOST, { reason: 'x', basedOn: '2026-01-01T00:00:00.000Z' })).status === 401, 'signed out: 401 to read, change or clear')
  check((await admin('GET', '/api/host/dodi-world/rules/partner-answers')).status === 404, 'a partner-only organisation: 404')
  check((await admin('GET', '/api/host/senchi/rules/booking')).status === 404, 'a platform-only group through a host: 404')
  r = await helper('GET', HOST)
  const H0 = r.json
  check(r.status === 200 && H0.own === false && H0.canEdit === false && H0.settings.answerHours === 3 && H0.defaults.answerHours === 3 && H0.updatedAt === null, `the host's admin reads the platform's, and may not change it (${r.status} own ${H0?.own} canEdit ${H0?.canEdit})`)
  const want = { openHour: 5, closeHour: 23, answerHours: 1, nextMorningHour: 7 }
  r = await helper('PUT', HOST, { settings: want, reason: 'Answer check', basedOn: null }, `10.87.3.${++ip}`)
  check(r.status === 403 && /Only the owner/.test(r.text), `the host's admin: 403 (${r.status})`)
  r = await plain('GET', HOST)
  check(r.status === 200 && r.json.canEdit === false, 'a member reads them')
  r = await plain('PUT', HOST, { settings: want, reason: 'Answer check', basedOn: null }, `10.87.3.${++ip}`)
  const r2 = await plain('DELETE', HOST, { reason: 'Answer check', basedOn: '2026-01-01T00:00:00.000Z' }, `10.87.3.${++ip}`)
  check(r.status === 403 && r2.status === 403, `a member can't change or clear them: 403 (${r.status} ${r2.status})`)
  r = await owner('GET', HOST)
  check(r.status === 200 && r.json.canEdit === true, 'the owner may change it')

  console.log('== an ask paid before the change keeps its deadline')
  const before = await book()
  const paidBefore = await payAndDue(before)

  const ownerId = userIds[0]
  await db.query('UPDATE "user" SET two_factor_enabled = false WHERE id = $1', [ownerId])
  r = await owner('PUT', HOST, { settings: want, reason: 'Answer check', basedOn: null }, `10.87.3.${++ip}`)
  check(r.status === 403 && /Two-step/.test(r.text), `the owner without two-step sign-in: 403 (${r.status})`)
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE id = $1', [ownerId])
  r = await owner('PUT', HOST, { settings: { ...want, closeHour: 24 }, reason: 'Answer check', basedOn: null }, `10.87.3.${++ip}`)
  check(r.status === 422, `closing at 24:00 → 422 (${r.status})`)
  r = await owner('PUT', HOST, { settings: want, reason: '', basedOn: null }, `10.87.3.${++ip}`)
  check(r.status === 400, `no reason → 400 (${r.status})`)
  r = await owner('PUT', HOST, { settings: want, reason: 'Answer check: our own', basedOn: null }, `10.87.3.${++ip}`)
  const audit = (await db.query(`SELECT details FROM audit_log WHERE action = 'rules.settings_changed' AND target_id = $1 AND created_at >= $2 ORDER BY created_at DESC LIMIT 1`, [`rules.partner-answers@${hostId}`, START])).rows[0]?.details ?? ''
  check(r.status === 200 && JSON.parse(audit || '{}').change?.some(c => c.field === 'answerHours' && c.before === 3 && c.after === 1) && audit.includes('Answer check: our own'), `the owner saves 1 hour from 05:00 to 23:00, else by 07:00; audited as the host's (${r.status} ${audit.slice(0, 120)})`)
  r = await owner('PUT', HOST, { settings: { ...want, answerHours: 2 }, reason: 'Answer check', basedOn: null }, `10.87.3.${++ip}`)
  check(r.status === 409, `an old version → 409 (${r.status})`)
  await settle()
  r = await owner('GET', HOST)
  check(r.json?.own === true && r.json.settings.answerHours === 1 && r.json.defaults.answerHours === 3 && r.json.history?.[0]?.reason === 'Answer check: our own', 'the host\'s own, the platform\'s beside it, and the history')
  r = await admin('GET', '/api/admin/rules/partner-answers')
  const W2 = (await anon('GET', '/api/booking-rules')).json
  check(r.json?.settings?.answerHours === 3 && W2?.termsVersion === W1.termsVersion, 'the platform\'s and the terms stay as they were')

  console.log('== an ask paid after the change gets the host\'s window')
  const after = await book()
  const paidAfter = await payAndDue(after)
  const day = t => Math.floor(t / (24 * HOUR)) * 24 * HOUR
  // 1 hour from 05:00 to 23:00, else by 07:00: an hour on (ending by 23:00), or 07:00 the morning after.
  // The server's clock starts when the notice job runs, after the payment: any moment from then to now may be it
  const hostDue = t => t < day(t) + 5 * HOUR ? day(t) + 7 * HOUR : t + HOUR <= day(t) + 23 * HOUR ? t + HOUR : day(t) + 31 * HOUR
  const fits = []
  for (let t = paidAfter.at; t <= Date.now(); t += 500) fits.push(hostDue(t))
  check(paidAfter.due != null && fits.some(d => Math.abs(d - paidAfter.due) < 1_000), `due ${new Date(paidAfter.due ?? 0).toISOString()}, the host's window (from ${new Date(fits[0]).toISOString()})`)
  const keptBefore = (await db.query(`SELECT l.partner_due_at FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [before.code])).rows[0]?.partner_due_at
  check(paidBefore.due != null && new Date(keptBefore).getTime() === paidBefore.due && Math.abs(paidBefore.due - paidAfter.due) > 30 * 60_000, `the ask paid before keeps ${new Date(paidBefore.due ?? 0).toISOString()}`)
  const page = (await admin('GET', `/api/bookings/${after.code}?token=${encodeURIComponent(after.token)}`)).json
  check(page?.lines?.[0]?.partnerDueAt && Math.abs(Date.parse(page.lines[0].partnerDueAt) - paidAfter.due) < 1000, 'the booking page has the stop\'s own time to show')

  console.log('== one partner\'s own hours, on its agreement (#677, D280)')
  const HOURS = `/api/host/senchi/partners/${deal.id}/answer-hours`
  const set = (who, b) => who('PUT', HOURS, { reason: 'Answer check: agreed', was: null, ...b }, `10.87.4.${++ip}`)
  r = await owner('GET', `/api/host/senchi/partners/${deal.id}`)
  check(r.json?.answer?.own === null && r.json.answer.host === 1 && r.json.answer.canEdit === true, `with none of its own, the partner follows the host's 1 hour (${JSON.stringify({ own: r.json?.answer?.own, host: r.json?.answer?.host })})`)
  const refused = [(await anon('PUT', HOURS, { hours: 2, was: null, reason: 'xxx' })).status, (await plain('PUT', HOURS, { hours: 2, was: null, reason: 'xxx' })).status, (await helper('PUT', HOURS, { hours: 2, was: null, reason: 'xxx' })).status]
  check(refused.join() === '401,403,403', `signed out 401; a member and the host's admin 403 (${refused})`)
  await db.query('UPDATE "user" SET two_factor_enabled = false WHERE id = $1', [ownerId])
  r = await set(owner, { hours: 2 })
  check(r.status === 403 && /Two-step/.test(r.text), `the owner without two-step sign-in: 403 (${r.status})`)
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE id = $1', [ownerId])
  const bad = [(await set(owner, { hours: 0 })).status, (await set(owner, { hours: 13 })).status, (await set(owner, { hours: 2, reason: '' })).status, (await set(owner, { hours: 2, was: 5 })).status]
  check(bad.join() === '422,422,400,409', `0 and 13 hours 422, no reason 400, another value read 409 (${bad})`)
  r = await set(owner, { hours: 2 })
  const hoursAudit = (await db.query(`SELECT details FROM audit_log WHERE action = 'partner.answer_hours_changed' AND target_id = $1 AND created_at >= $2`, [deal.id, START])).rows
  check(r.status === 200 && hoursAudit.length === 1 && JSON.parse(hoursAudit[0].details).change?.[0]?.after === 2 && JSON.parse(hoursAudit[0].details).change[0].before === null, `the owner saves 2 hours, audited (${r.status} ${hoursAudit[0]?.details ?? 'no row'})`)
  const both = await payAndDue(await book([ASK, PARTNER_ASK]))
  // The host's 05:00 to 23:00, else 07:00, with 2 hours in place of 1
  const ownDue = t => t < day(t) + 5 * HOUR ? day(t) + 7 * HOUR : t + 2 * HOUR <= day(t) + 23 * HOUR ? t + 2 * HOUR : day(t) + 31 * HOUR
  const near = (due, f) => { for (let t = both.at; t <= Date.now(); t += 500) if (due != null && Math.abs(f(t) - due) < 1_000) return true; return false }
  // From 22:00 to 05:00 GMT both windows end at 07:00, so then this can't tell them apart
  const apart = near(both.partnerDue, ownDue) && ![22, 23, 0, 1, 2, 3, 4].includes(new Date(both.at).getUTCHours())
  console.log(apart ? '     (the two windows differ at this hour)' : '     NOTE: at this hour both windows end at 07:00: run it between 05:00 and 22:00 GMT to prove the partner\'s hours')
  check(near(both.partnerDue, ownDue), `on one booking, the partner's stop is due by its own 2 hours (${new Date(both.partnerDue ?? 0).toISOString()})`)
  check(near(both.due, hostDue), `…and the host's own stop by the host's 1 hour (${new Date(both.due ?? 0).toISOString()})`)
  r = await owner('GET', `/api/host/senchi/partners/${deal.id}`)
  check(r.json?.answer?.own === 2 && r.json.answer.history?.[0]?.reason === 'Answer check: agreed', 'the partner\'s page shows its own hours and why')
  r = await set(owner, { hours: null, was: 2 })
  check(r.status === 200 && (await db.query('SELECT answer_hours FROM partnership WHERE id = $1', [deal.id])).rows[0].answer_hours === null, `back to the host's window (${r.status})`)
  await db.query('BEGIN')
  try {
    const moved = {}
    const [, backfill, history] = readFileSync(new URL('../supabase/migrations/0083_partner_answer_hours.sql', import.meta.url), 'utf8').split('--> statement-breakpoint')
    for (const h of [4, 8, 72]) {
      await db.query('UPDATE partnership SET confirmation_window_hours = $2, answer_hours = NULL WHERE id = $1', [deal.id, h])
      await db.query(backfill)
      moved[h] = (await db.query('SELECT answer_hours FROM partnership WHERE id = $1', [deal.id])).rows[0].answer_hours
    }
    await db.query(history)
    const carried = (await db.query(`SELECT after, reason FROM setting_change WHERE key = $1 ORDER BY created_at DESC LIMIT 1`, [`partnership.answer_hours@${deal.id}`])).rows[0]
    check(carried?.after?.hours === 12 && /^Carried over/.test(carried.reason), 'migration 0083 puts a carried-over number in the partner\'s history')
    check(moved[4] === null && moved[8] === 8 && moved[72] === 12, `migration 0083: the default 4 → the host's window, 8 → 8, 72 → 12 (${JSON.stringify(moved)})`)
  }
  finally {
    await db.query('ROLLBACK')
  }

  console.log('== back to the platform\'s')
  r = await owner('GET', HOST)
  r = await owner('DELETE', HOST, { reason: 'Answer check: the platform\'s again', basedOn: r.json.updatedAt }, `10.87.3.${++ip}`)
  const cleared = (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'rules.host_settings_cleared' AND target_id = $1 AND created_at >= $2`, [`rules.partner-answers@${hostId}`, START])).rows[0].n
  check(r.status === 200 && cleared === 1, `"Use the platform's": 200, audited (${r.status})`)
  r = await owner('GET', HOST)
  check(r.json?.own === false && r.json.settings.answerHours === 3, 'the host follows the platform\'s again')
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await db.query(`DELETE FROM platform_setting WHERE key = $1`, [`rules.partner-answers@${hostId}`]).catch(() => {})
  if (platformWas) {
    const now = await admin('GET', '/api/admin/rules/partner-answers').catch(() => null)
    if (now?.json && JSON.stringify(now.json.settings) !== JSON.stringify(platformWas)) {
      await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
      await admin('PUT', '/api/admin/rules/partner-answers', { settings: platformWas, reason: 'Answer check: put back', basedOn: now.json.updatedAt }).catch(() => {})
    }
  }
  if (twoStepWas !== null) await db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmail, twoStepWas])
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (deal) await db.query('UPDATE partnership SET answer_hours = $2 WHERE id = $1', [deal.id, deal.hours])
  for (const pid of [productId, partnerProductId].filter(Boolean)) {
    await db.query(`DELETE FROM hold WHERE slot_id IN (SELECT id FROM slot WHERE product_id = $1)`, [pid])
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [pid])
    await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [pid])
    await db.query(`DELETE FROM product WHERE id = $1`, [pid])
  }
  if (userIds.length) {
    await db.query(`DELETE FROM member WHERE user_id = ANY($1)`, [userIds])
    await db.query(`DELETE FROM session WHERE user_id = ANY($1)`, [userIds])
    await db.query(`DELETE FROM "user" WHERE id = ANY($1)`, [userIds])
  }
  await db.end()
  paystack.close?.()
  // The next check reads the defaults: let every process's 15-second copy of these rules run out
  await settle()
}

console.log(failures.length ? `\n${failures.length} failed` : '\nall partner-answer-rules checks passed')
process.exit(failures.length ? 1 : 0)
