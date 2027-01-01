#!/usr/bin/env node
/**
 * The monthly retention job (#433, D134), end to end against a running
 * server: guests whose last trip and last sign-up are more than 24 months
 * old are forgotten (anonymised, never deleted), unless they booked or signed
 * up again (under that contact or another on their own bookings) or have a
 * trip still to come. The dry run changes nothing; running it now needs a
 * sys-admin with two-step sign-in and confirm; each guest is audited with the
 * reason "retention" and no contact. With Trip days' setting on, what was
 * typed about their incidents goes in the same go (#1292, D519).
 *
 *   NODE_ENV=test node scripts/retention-check.mjs [base-url]
 *
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD (the smoke test's). Test data only.
 */
import { randomInt, randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, person, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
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

const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
// Six of a booking code's own letters: the log keeps a code only when it is one
const s = Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('')
const codes = []
let adminId = null
let themeId = null
let incidentId = null
let tripDays = null
const months = n => `current_date - interval '${n} months'`

async function bookingRow({ code, phone, email, on, status = 'completed' }) {
  codes.push(code)
  await db.query(
    `INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, contact_name, contact_phone, contact_email, terms_accepted_at, created_at)
     VALUES (gen_random_uuid(), (SELECT id FROM organization WHERE slug = 'senchi'), $1, $2, 'x', 'lake-day-out', $3, (${on})::date, 2, 'Retention Guest', $4, $5, now(), now())`,
    [code, randomUUID(), status, phone, email])
}
const signupIds = []
const signup = async (phone, ago) => signupIds.push((await db.query(`INSERT INTO interest_signup (id, theme_id, name, phone, consent_at) VALUES (gen_random_uuid(), $1, 'Retention Signup', $2, ${ago}) RETURNING id`, [themeId, phone])).rows[0].id)
const contactOf = async code => (await db.query(`SELECT contact_name, contact_phone, contact_email, forgotten_at FROM booking WHERE code = $1`, [code])).rows[0]
const signupOf = async phone => (await db.query(`SELECT count(*)::int AS n FROM interest_signup WHERE phone = $1`, [phone])).rows[0].n

try {
  themeId = (await db.query(`SELECT id FROM theme WHERE slug = 'lake-day-out'`)).rows[0]?.id
  if (!themeId) throw new Error('Seed the catalogue first (no lake-day-out theme)')
  adminId = (await db.query(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).rows[0]?.id
  const E = x => `ret-${x}-${s}@example.test`
  // A: an old trip and an old sign-up: forgotten. Q paid a share of A's booking: forgotten with their own row
  const A = { old: `RTA-${s}`, phone: '+233240000061' }
  await bookingRow({ code: A.old, phone: A.phone, email: E('a'), on: months(26) })
  await signup(A.phone, months(27))
  await db.query(`INSERT INTO booking_payer (id, organization_id, booking_id, number, is_organiser, name, phone) SELECT gen_random_uuid(), organization_id, id, 2, false, 'Retention Share', '+233240000067' FROM booking WHERE code = $1`, [A.old])
  // B came back under their email only, two months ago
  const B = { old: `RTB-${s}`, back: `RTBB-${s}`, phone: '+233240000062' }
  await bookingRow({ code: B.old, phone: B.phone, email: E('b'), on: months(30) })
  await bookingRow({ code: B.back, phone: null, email: E('b'), on: months(2) })
  // X came back two links away: phone → email → a second phone with a recent trip
  const X = { one: `RTXA-${s}`, two: `RTXB-${s}`, now: `RTXC-${s}`, phone: '+233240000068' }
  await bookingRow({ code: X.one, phone: X.phone, email: E('x'), on: months(30) })
  await bookingRow({ code: X.two, phone: '+233240000069', email: E('x'), on: months(29) })
  await bookingRow({ code: X.now, phone: '+233240000069', email: null, on: months(1) })
  // C signed up long ago and never booked: forgotten. D's trip is old but they signed up again last month: kept
  await signup('+233240000063', months(30))
  const D = { old: `RTD-${s}`, phone: '+233240000064' }
  await bookingRow({ code: D.old, phone: D.phone, email: null, on: months(27) })
  await signup(D.phone, months(1))
  // F has an old trip and one still to come; R's old trip has a refund that failed (money still owed)
  const F = { old: `RTF-${s}`, soon: `RTFF-${s}`, phone: '+233240000066' }
  await bookingRow({ code: F.old, phone: F.phone, email: null, on: months(28) })
  await bookingRow({ code: F.soon, phone: F.phone, email: null, on: 'current_date + 10', status: 'confirmed' })
  const R = { old: `RTR-${s}`, phone: '+233240000065' }
  await bookingRow({ code: R.old, phone: R.phone, email: null, on: months(26), status: 'cancelled' })
  await db.query(`
    WITH b AS (SELECT id, organization_id FROM booking WHERE code = $1),
    payer AS (INSERT INTO booking_payer (id, organization_id, booking_id, number, is_organiser) SELECT gen_random_uuid(), organization_id, id, 1, true FROM b RETURNING id, organization_id, booking_id),
    pay AS (INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status) SELECT gen_random_uuid(), organization_id, booking_id, id, 'deposit', 1, $1 || '-1', 10000, 'success' FROM payer RETURNING id, organization_id, booking_id)
    INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status) SELECT gen_random_uuid(), organization_id, booking_id, id, 10000, 'cancelled', 'failed' FROM pay`, [R.old])

  const anon = person(H)
  const admin = person(H)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)

  // What A asked their host for in the planner (#865, D354), and a note staff wrote
  await db.query(`INSERT INTO booking_note (id, organization_id, booking_id, author_id, body) SELECT gen_random_uuid(), organization_id, id, NULL, 'From the guest''s plan: A cot, please' FROM booking WHERE code = $1`, [A.old])
  await db.query(`INSERT INTO booking_note (id, organization_id, booking_id, author_id, body) SELECT gen_random_uuid(), organization_id, id, $2, 'Driver called' FROM booking WHERE code = $1`, [A.old, adminId])
  // Something went wrong on A's old trip, and the duty person wrote about it (#1292)
  tripDays = (await db.query(`SELECT value, updated_by, updated_at FROM platform_setting WHERE key = 'rules.trip_days'`)).rows[0] ?? { none: true }
  await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('rules.trip_days', $1, now()) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`, [JSON.stringify({ ...tripDays.value, guestData: 'on' })])
  const line = (await db.query(`INSERT INTO booking_line (id, organization_id, booking_id, product_slug, label, booking_mode, sort_order, on_date, status) SELECT gen_random_uuid(), organization_id, id, 'retention-stop', 'Retention stop', 'instant', 0, on_date, 'accepted' FROM booking WHERE code = $1 RETURNING id`, [A.old])).rows[0].id
  incidentId = (await db.query(`INSERT INTO trip_incident (id, organization_id, booking_id, booking_code, line_id, stop, on_date, start_time, kind, told_at, answered_at, closed_at, fault, outcome, runbook_version, steps, message)
    SELECT gen_random_uuid(), b.organization_id, b.id, b.code, $2, 'Retention stop', b.on_date, '10:00', 'complaint', now(), now(), now(), 'us', 'Retention outcome', 1, '[]', 'Retention draft' FROM booking b WHERE b.code = $1 RETURNING id`, [A.old, line])).rows[0].id
  await db.query(`INSERT INTO trip_incident_event (id, organization_id, incident_id, what, words) SELECT gen_random_uuid(), organization_id, id, 'note', 'Retention note' FROM trip_incident WHERE id = $1`, [incidentId])
  const words = async () => (await db.query(`SELECT i.message, i.outcome, (SELECT count(*)::int FROM trip_incident_event e WHERE e.incident_id = i.id AND e.words IS NOT NULL) AS typed FROM trip_incident i WHERE i.id = $1`, [incidentId])).rows[0]
  // The server keeps a rule for a moment: wait until the guests list says so
  await waitFor(() => admin('POST', '/api/admin/guests/find', { q: A.phone }), x => x.json?.fields?.some(f => f.startsWith('trip_incident')))
  console.log('== the dry run: counts only, changes nothing')
  check((await anon('GET', '/api/admin/guests/retention')).status === 401, 'signed out: 401')
  r = await admin('GET', '/api/admin/guests/retention')
  const dry = r.json
  check(r.status === 200 && dry?.dryRun === true && dry?.months === 24 && /^\d{4}-\d{2}-\d{2}$/.test(dry?.cutoff), `a sys-admin sees the period and the cutoff (${JSON.stringify(dry)})`)
  check(dry?.forgotten >= 3 && dry?.keptCameBack >= 3 && dry?.keptLive >= 2, `would forget A, Q and C; keeps B, X and D (came back), F and R (still open) (${dry?.forgotten}, ${dry?.keptCameBack}, ${dry?.keptLive})`)
  check((await contactOf(A.old)).contact_phone === A.phone && await signupOf('+233240000063') === 1, 'the dry run changed nothing')

  console.log('== running it now: a sys-admin with two-step sign-in, confirmed')
  r = await admin('POST', '/api/admin/guests/retention', { confirm: true })
  check(r.status === 403 && /Two-step/.test(r.text), `without two-step sign-in: refused (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  check((await admin('POST', '/api/admin/guests/retention', {})).status === 400, 'without confirm: 400')
  r = await admin('POST', '/api/admin/guests/retention', { confirm: true })
  check(r.status === 200 && r.json?.dryRun === false && r.json?.forgotten === dry?.forgotten && r.json?.bookings === dry?.bookings && r.json?.payers === dry?.payers && r.json?.signups === dry?.signups, `it did what the dry run said (${JSON.stringify(r.json)})`)

  const a = await contactOf(A.old)
  check(a.contact_name === 'Forgotten guest' && a.contact_phone === null && a.contact_email === null && a.forgotten_at, 'A: their old booking is anonymised, kept')
  const notes = (await db.query(`SELECT body FROM booking_note WHERE booking_id = (SELECT id FROM booking WHERE code = $1) ORDER BY body`, [A.old])).rows.map(x => x.body)
  check(notes.join('|') === 'Cleared with the guest\'s details.|Driver called', `A: what they asked their host for is cleared, staff's own note kept (${notes.join(' | ')})`)
  const w = await words()
  check(w.typed === 0 && w.message === '' && w.outcome === null, `A: what was typed about their incident is cleared in the same go (#1292) (${JSON.stringify(w)})`)
  const q = (await db.query(`SELECT name, phone, forgotten_at FROM booking_payer WHERE phone = '+233240000067' OR (name IS NULL AND forgotten_at IS NOT NULL AND booking_id = (SELECT id FROM booking WHERE code = $1) AND number = 2)`, [A.old])).rows
  check(q.length === 1 && q[0].phone === null && q[0].name === null && q[0].forgotten_at, 'Q, who paid a share of A\'s booking: their payer row is cleared too')
  const cleared = (await db.query(`SELECT count(*)::int AS n FROM interest_signup WHERE id = ANY($1) AND name IS NULL AND phone IS NULL AND forgotten_at IS NOT NULL`, [signupIds.slice(0, 2)])).rows[0].n
  check(cleared === 2, `A's and C's old sign-ups are cleared, still counted (${cleared} of 2)`)
  check((await contactOf(B.old)).contact_phone === B.phone && (await contactOf(B.back)).contact_email === E('b'), 'B booked again under their email: both bookings keep their details')
  check((await contactOf(X.one)).contact_phone === X.phone && (await contactOf(X.two)).contact_email === E('x'), 'X came back two links away: every booking of theirs is kept')
  check((await contactOf(D.old)).contact_phone === D.phone && await signupOf(D.phone) === 1, 'D signed up again last month: their old trip is kept')
  check((await contactOf(F.old)).contact_phone === F.phone, 'F has a trip still to come: kept')
  check((await contactOf(R.old)).contact_phone === R.phone, 'R is owed a refund that failed: kept')
  const auditFor = async code => (await db.query(`SELECT user_id, details FROM audit_log WHERE action = 'guest.forgotten' AND target_id = $1 ORDER BY created_at, id`, [code])).rows
  const audit = await auditFor(A.old)
  check(audit.length === 2 && audit.every(x => x.user_id === adminId && JSON.parse(x.details).reason === 'retention') && !/24000006|example\.test/.test(JSON.stringify(audit)), `A's booking says it for A and for Q, by who ran it, because of retention, no contact (${JSON.stringify(audit)})`)
  const swept = (await db.query(`SELECT details FROM audit_log WHERE action = 'guest.forgotten' AND target_type = 'guest' AND details LIKE '%"retention"%' ORDER BY created_at DESC, id DESC LIMIT 20`)).rows
  check(swept.some(x => JSON.parse(x.details).payers >= 1) && !JSON.stringify(swept).includes('24000006'), `Q counted on their own, as a payer (${swept[0]?.details})`)

  r = await admin('POST', '/api/admin/guests/retention', { confirm: true })
  check(r.status === 200 && (await auditFor(A.old)).length === audit.length, 'a second run finds A forgotten already and does nothing more')

  console.log('== signing up again starts the 24 months again')
  await signup('+233240000070', months(30))
  r = await anon('POST', '/api/interest', { theme: 'lake-day-out', phone: '+233240000070', consent: true }, '10.92.0.1')
  const again = (await db.query(`SELECT consent_at > now() - interval '5 minutes' AS fresh, consent_version FROM interest_signup WHERE id = $1`, [signupIds.at(-1)])).rows[0]
  check(r.status === 200 && again?.fresh === true && /^privacy-/.test(again?.consent_version ?? ''), `the same sign-up again: its time and words are new (${JSON.stringify(again)})`)
}
catch (err) {
  check(false, `the check itself failed: ${err.message}`)
}
finally {
  if (adminId) await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  // Before their booking, which they hold
  if (incidentId) {
    await db.query(`DELETE FROM trip_incident_event WHERE incident_id = $1`, [incidentId]).catch(e => console.error(e))
    await db.query(`DELETE FROM trip_incident WHERE id = $1`, [incidentId]).catch(e => console.error(e))
  }
  if (tripDays) {
    await db.query(`DELETE FROM platform_setting WHERE key = 'rules.trip_days'`).catch(e => console.error(e))
    if (!tripDays.none) await db.query(`INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ('rules.trip_days', $1, $2, $3)`, [JSON.stringify(tripDays.value), tripDays.updated_by, tripDays.updated_at]).catch(e => console.error(e))
  }
  if (codes.length) {
    await db.query(`DELETE FROM booking_line WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])
    await db.query(`DELETE FROM booking_payer WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])
  }
  if (codes.length) await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [codes])
  if (signupIds.length) await db.query(`DELETE FROM interest_signup WHERE id = ANY($1)`, [signupIds])
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} retention check(s) FAILED`)
  process.exit(1)
}
console.log('\nAll retention checks passed')
