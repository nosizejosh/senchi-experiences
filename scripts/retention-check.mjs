#!/usr/bin/env node
/**
 * The monthly retention job (#433, D134), end to end against a running
 * server: guests whose last trip and last sign-up are more than 24 months
 * old are forgotten (anonymised, never deleted), unless they booked or signed
 * up again (under that contact or another on their own bookings) or have a
 * trip still to come. The dry run changes nothing; running it now needs a
 * sys-admin with two-step sign-in and confirm; each guest is audited with the
 * reason "retention" and no contact.
 *
 *   NODE_ENV=test node scripts/retention-check.mjs [base-url]
 *
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD (the smoke test's). Test data only.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, person } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}

const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const s = randomUUID().slice(0, 6)
const codes = []
let adminId = null
let themeId = null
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
  const A = { old: `RET-A-${s}`, phone: '+233240000061', email: `ret-a-${s}@example.test` }
  const B = { old: `RET-B-${s}`, back: `RET-B2-${s}`, phone: '+233240000062', email: `ret-b-${s}@example.test` }
  const F = { old: `RET-F-${s}`, soon: `RET-F2-${s}`, phone: '+233240000066' }
  await bookingRow({ code: A.old, phone: A.phone, email: A.email, on: months(26) })
  await signup(A.phone, months(27))
  // B came back under their email only, two months ago
  await bookingRow({ code: B.old, phone: B.phone, email: B.email, on: months(30) })
  await bookingRow({ code: B.back, phone: null, email: B.email, on: months(2) })
  // C signed up long ago and never booked; D signed up last month
  await signup('+233240000063', months(30))
  await signup('+233240000064', months(1))
  // F has an old trip and one still to come
  await bookingRow({ code: F.old, phone: F.phone, email: null, on: months(28) })
  await bookingRow({ code: F.soon, phone: F.phone, email: null, on: 'current_date + 10', status: 'confirmed' })

  const anon = person(H)
  const admin = person(H)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)

  console.log('== the dry run: counts only, changes nothing')
  check((await anon('GET', '/api/admin/guests/retention')).status === 401, 'signed out: 401')
  r = await admin('GET', '/api/admin/guests/retention')
  check(r.status === 200 && r.json?.dryRun === true && r.json?.months === 24 && /^\d{4}-\d{2}-\d{2}$/.test(r.json?.cutoff), `a sys-admin sees the period and the cutoff (${JSON.stringify(r.json)})`)
  const dry = r.json
  check(dry?.forgotten >= 2 && dry?.keptBookedAgain >= 1 && dry?.keptLive >= 1, `would forget A and C, keeps B (came back) and F (a trip to come) (${dry?.forgotten}, ${dry?.keptBookedAgain}, ${dry?.keptLive})`)
  check((await contactOf(A.old)).contact_phone === A.phone && await signupOf('+233240000063') === 1, 'the dry run changed nothing')
  check(!JSON.stringify(r.json).includes('24000006'), 'its answer carries no contact')

  console.log('== running it now: a sys-admin with two-step sign-in, confirmed')
  r = await admin('POST', '/api/admin/guests/retention', { confirm: true })
  check(r.status === 403 && /Two-step/.test(r.text), `without two-step sign-in: refused (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  check((await admin('POST', '/api/admin/guests/retention', {})).status === 400, 'without confirm: 400')
  r = await admin('POST', '/api/admin/guests/retention', { confirm: true })
  check(r.status === 200 && r.json?.dryRun === false && r.json?.forgotten >= 2, `ran (${JSON.stringify(r.json)})`)
  check(r.json?.forgotten === dry?.forgotten && r.json?.bookings === dry?.bookings && r.json?.signups === dry?.signups, `it did what the dry run said, each guest counted once (${dry?.forgotten}/${r.json?.forgotten} guests)`)

  const a = await contactOf(A.old)
  check(a.contact_name === 'Forgotten guest' && a.contact_phone === null && a.contact_email === null && a.forgotten_at, 'A: their old booking is anonymised, kept')
  const cleared = (await db.query(`SELECT count(*)::int AS n FROM interest_signup WHERE id = ANY($1) AND name IS NULL AND phone IS NULL AND forgotten_at IS NOT NULL`, [signupIds.slice(0, 2)])).rows[0].n
  check(cleared === 2, `A's and C's old sign-ups are cleared, still counted (${cleared} of 2)`)
  check((await contactOf(B.old)).contact_phone === B.phone && (await contactOf(B.back)).contact_email === B.email, 'B booked again under their email: both bookings keep their details')
  check((await contactOf(F.old)).contact_phone === F.phone, 'F has a trip still to come: kept')
  check(await signupOf('+233240000064') === 1, 'D signed up last month: kept')
  const audit = (await db.query(`SELECT user_id, details FROM audit_log WHERE action = 'guest.forgotten' AND target_id = $1`, [A.old])).rows
  check(audit.length === 1 && audit[0].user_id === null && JSON.parse(audit[0].details).reason === 'retention' && !audit[0].details.includes('24000006') && !audit[0].details.includes('example.test'), `audited once, no user, reason retention, no contact (${audit.length})`)

  r = await admin('POST', '/api/admin/guests/retention', { confirm: true })
  check(r.status === 200 && (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'guest.forgotten' AND target_id = $1`, [A.old])).rows[0].n === 1, 'a second run finds A forgotten already and does nothing more')
}
catch (err) {
  check(false, `the check itself failed: ${err.message}`)
}
finally {
  if (adminId) await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  if (codes.length) await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [codes])
  if (signupIds.length) await db.query(`DELETE FROM interest_signup WHERE id = ANY($1)`, [signupIds])
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} retention check(s) FAILED`)
  process.exit(1)
}
console.log('\nAll retention checks passed')
