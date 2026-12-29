#!/usr/bin/env node
/**
 * How long data is kept, as settings (#664, D267, D282), against a running
 * server and its database:
 *
 * - System → Guests and data has the periods (as built by default); saving
 *   needs a sys-admin with two-step sign-in, bounds and a reason;
 * - the privacy notice says them, and a change is a new version of it, which
 *   a sign-up then keeps;
 * - forward only, both ways: with shorter periods, what was given before the
 *   change is kept its old time and what was given after goes sooner, for
 *   guests, albums, shared plans, the AI helper's conversations and trip
 *   cards; a longer one never keeps old data longer.
 *
 * Usage: NODE_ENV=test node scripts/retention-rules-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. It changes the
 * clock of the settings' history to stand in for time passing, puts the
 * periods and their history back, and removes what it made.
 */
import { createHmac, randomUUID } from 'node:crypto'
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
const boss = new PgBoss({ connectionString: url })
boss.on('error', () => {})
const admin = person(H)
const anon = person(H)
const KEY = 'rules.retention'
const RULES = '/api/admin/rules/retention'
const DEFAULTS = { guestMonths: 24, albumMonths: 13, planDays: 60, linkDays: 60, linkMinDays: 14, conciergeDays: 30, evidenceUnusedDays: 2, evidenceReviewedDays: 60, prospectMonths: 12, prospectNoMonths: 6 }
/** The settings are kept 15 seconds in each process (D268) */
const settle = () => sleep(15_500)
const adminEmail = adminEmails.split(',')[0].trim()
const codes = []
const groups = []
const talks = []
const signups = []
const cards = []
let adminId = null
let twoStepWas = null
let signupId = null
const rowsWere = {
  setting: (await db.query('SELECT * FROM platform_setting WHERE key = $1', [KEY])).rows[0] ?? null,
  history: (await db.query('SELECT id FROM setting_change WHERE key = $1', [KEY])).rows.map(r => r.id)
}

/** A booking, `madeAgo` and `tripAgo` as SQL intervals before now */
async function booking(phone, madeAgo, tripAgo, status = 'completed') {
  // A real code's shape, so its trip card opens
  const code = `RRC-${Array.from(randomUUID().replaceAll('-', '').slice(0, 6), c => 'ABCDEFGHJKMNPQRS'[parseInt(c, 16)]).join('')}`
  codes.push(code)
  const [row] = (await db.query(
    `INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, contact_name, contact_phone, terms_accepted_at, created_at)
     VALUES (gen_random_uuid(), (SELECT id FROM organization WHERE slug = 'senchi'), $1, $2, 'x', 'lake-day-out', $3, current_date - $4::interval, 2, 'Rules Guest', $5, now(), now() - $6::interval) RETURNING id`,
    [code, randomUUID(), status, tripAgo, phone, madeAgo])).rows
  return { code, id: row.id }
}
const phoneOf = async code => (await db.query('SELECT contact_phone FROM booking WHERE code = $1', [code])).rows[0]?.contact_phone
/** A shared plan with one member and one album key, as an album has */
async function plan(madeAgo, tripAgo) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  const code = Array.from(randomUUID().replaceAll('-', '').slice(0, 12), c => alphabet[parseInt(c, 16)]).join('')
  const [g] = (await db.query(
    `INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on, created_at)
     VALUES (gen_random_uuid(), $1, 'lake-day-out', '{"theme":"lake-day-out","guests":2,"stops":[]}'::jsonb, current_date - $2::interval, current_date - $2::interval, now() - $3::interval) RETURNING id`, [code, tripAgo, madeAgo])).rows
  groups.push(g.id)
  await db.query(`INSERT INTO group_member (id, group_id, first_name, phone, role) VALUES (gen_random_uuid(), $1, 'Rules', '+233240000088', 'organiser')`, [g.id])
  await db.query(`INSERT INTO memory_member (id, group_id, role) VALUES (gen_random_uuid(), $1, 'member')`, [g.id])
  return g.id
}
const forgotten = async id => (await db.query('SELECT forgotten_at FROM group_plan WHERE id = $1', [id])).rows[0]?.forgotten_at != null
const albumLeft = async id => (await db.query('SELECT count(*)::int AS n FROM memory_member WHERE group_id = $1', [id])).rows[0].n === 1
async function talk(startedAgo, lastAgo) {
  const [t] = (await db.query(`INSERT INTO concierge_conversation (id, token_hash, device_hash, theme, model, started_at, last_at)
    VALUES (gen_random_uuid(), $1, 'rules-check', 'lake-day-out', 'check:none', now() - $2::interval, now() - $3::interval) RETURNING id`, [`rules-check-${randomUUID()}`, startedAgo, lastAgo])).rows
  talks.push(t.id)
  return t.id
}
const talkLeft = async id => (await db.query('SELECT count(*)::int AS n FROM concierge_conversation WHERE id = $1', [id])).rows[0].n === 1
async function runJob(queue) {
  const id = await boss.send(queue, {})
  if (!id) return false
  for (let i = 0; i < 40; i++) {
    await sleep(750)
    const job = await boss.getJobById(queue, id)
    if (job?.state === 'completed') return true
    if (job?.state === 'failed') return false
  }
  return false
}
const save = async (settings, reason) => {
  const now = (await admin('GET', RULES)).json
  return admin('PUT', RULES, { settings: { ...now.settings, ...settings }, reason, basedOn: now.updatedAt })
}
/** The change just saved happened this long ago */
const backdate = ago => db.query(`UPDATE setting_change SET created_at = now() - $2::interval WHERE id = (SELECT id FROM setting_change WHERE key = $1 ORDER BY created_at DESC LIMIT 1)`, [KEY, ago])

try {
  await boss.start()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  ;({ id: adminId, two_factor_enabled: twoStepWas } = (await db.query('SELECT id, two_factor_enabled FROM "user" WHERE email = $1', [adminEmail])).rows[0])
  await db.query('UPDATE "user" SET two_factor_enabled = false WHERE id = $1', [adminId])
  // From the defaults, with no history: put back at the end
  await db.query('DELETE FROM platform_setting WHERE key = $1', [KEY])
  await db.query(`UPDATE setting_change SET key = 'kept.' || key WHERE key = $1`, [KEY])
  await settle()

  console.log('== the periods, who changes them, and their bounds')
  r = await admin('GET', RULES)
  check(r.status === 200 && JSON.stringify(r.json.settings) === JSON.stringify(DEFAULTS) && r.json.updatedAt === null, `as built by default (${r.status} ${JSON.stringify(r.json?.settings)})`)
  check((await anon('GET', RULES)).status === 401 && (await anon('PUT', RULES, { settings: DEFAULTS, reason: 'xxx', basedOn: null })).status === 401, 'signed out: 401')
  r = await save({ guestMonths: 12 }, 'Rules check')
  check(r.status === 403 && /Two-step/.test(r.text), `without two-step sign-in: 403 (${r.status})`)
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE id = $1', [adminId])
  const bad = [(await save({ guestMonths: 11 }, 'Rules check')).status, (await save({ albumMonths: 12 }, 'Rules check')).status, (await save({ conciergeDays: 61 }, 'Rules check')).status, (await save({ guestMonths: 12 }, '')).status]
  check(bad.join() === '422,422,422,400', `11 months for guests, 12 for albums, 61 days for conversations 422; no reason 400 (${bad})`)

  console.log('== the privacy notice says them, by version')
  const P0 = (await anon('GET', '/api/privacy-periods')).json
  r = await anon('GET', '/privacy')
  const says = (html, ...words) => { const text = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); return words.every(w => text.includes(w)) }
  check(/^privacy-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}$/.test(P0?.version) && !('evidenceUnusedDays' in P0) && says(r.text, 'for 24 months after your last trip', 'album for 13 months after', 'for 30 days after your last message', '60 days after the trip', `version ${P0.version}`), `at the defaults (${P0?.version})`)

  // Made two months ago, before the change the next lines date to last month
  const oldGuest = await booking('+233240000081', '2 months', '13 months')
  const oldPlan = await plan('2 months', '45 days')
  const oldAlbum = await plan('2 months', '13 months 5 days')
  const oldTalk = await talk('40 days', '20 days')
  r = await save({ guestMonths: 12, albumMonths: 14, planDays: 30, linkDays: 30, conciergeDays: 10 }, 'Rules check: shorter')
  check(r.status === 200, `saved: 12 months, albums 14, plans and links 30 days, conversations 10 (${r.status})`)
  await backdate('1 month')
  await settle()
  const newGuest = await booking('+233240000082', '1 day', '13 months')
  const newPlan = await plan('1 day', '45 days')
  const newAlbum = await plan('1 day', '13 months 5 days')
  const newTalk = await talk('15 days', '12 days')
  const P1 = (await anon('GET', '/api/privacy-periods')).json
  r = await anon('GET', '/privacy')
  check(P1?.version.startsWith(`${P0.version}-`) && says(r.text, 'for 12 months after your last trip', 'album for 14 months after', 'for 10 days after your last message', '30 days after the trip', `version ${P1.version}`), `the notice says the new ones, as a new version (${P1?.version})`)
  const page = (await anon('GET', '/api/themes/lake-day-out')).json
  r = await anon('POST', '/api/interest', { theme: 'lake-day-out', phone: '+233240000083', consent: true }, '10.93.0.1')
  const row = (await db.query(`SELECT id, consent_version FROM interest_signup WHERE phone = '+233240000083'`)).rows[0]
  signupId = row?.id ?? null
  check(r.status === 200 && row?.consent_version === P1.version && page?.consentToken?.split('.')[1] === P1.version, `a sign-up now keeps that version, and the page's signature carries it (${row?.consent_version})`)
  check((await anon('GET', '/api/concierge/status')).json?.keepDays === 10, 'the planner\'s first line says 10 days')

  console.log('== guests: 12 months since the change, 24 before it')
  r = await admin('GET', '/api/admin/guests/retention')
  check(r.json?.months === 12, `the page counts by the period now (${r.json?.months} months)`)
  r = await admin('POST', '/api/admin/guests/retention', { confirm: true })
  check(r.status === 200 && await phoneOf(newGuest.code) === null, 'a trip 13 months ago, booked after the change: forgotten')
  check(await phoneOf(oldGuest.code) === '+233240000081', 'the same, booked before the change: kept its 24 months')

  // Sign-ups 13 months old by the notice they agreed to: one page opened before the change, one after (D174); cards by when they were bought
  const signUp = async (phone, version) => signups.push((await db.query(`INSERT INTO interest_signup (id, theme_id, phone, consent_at, consent_version) VALUES (gen_random_uuid(), (SELECT id FROM theme WHERE slug = 'lake-day-out'), $1, now() - interval '13 months', $2) RETURNING id`, [phone, version])).rows[0].id)
  await signUp('+233240000087', P0.version)
  await signUp('+233240000089', P1.version)
  const giftCard = async (bought) => {
    const [c] = (await db.query(`INSERT INTO gift_card (id, amount_pesewas, valid_until, extend_days, send_to, created_at) VALUES (gen_random_uuid(), 30000, current_date - interval '13 months', 30, '+233240000080', now() - $1::interval) RETURNING id`, [bought])).rows
    cards.push(c.id)
    return c.id
  }
  const oldCard = await giftCard('2 months')
  const newCard = await giftCard('1 day')
  r = await admin('POST', '/api/admin/guests/retention', { confirm: true })
  const phones = (await db.query('SELECT phone FROM interest_signup WHERE id = ANY($1) ORDER BY array_position($1, id)', [signups])).rows.map(x => x.phone)
  check(phones[0] === '+233240000087' && phones[1] === null, `sign-ups 13 months old: kept under the notice that said 24, forgotten under the one that said 12 (${JSON.stringify(phones)})`)
  const to = async id => (await db.query('SELECT send_to FROM gift_card WHERE id = $1', [id])).rows[0].send_to
  check(await to(oldCard) !== null && await to(newCard) === null, 'gift cards 13 months past their use-by date: the contact kept when bought before the change, cleared when after')

  console.log('== shared plans, albums and conversations')
  check(await runJob('groups.forget') && await forgotten(newPlan) && !await forgotten(oldPlan), 'a plan 45 days after its trip: forgotten when shared after the change, kept when before')
  check(await runJob('memories.retention') && await albumLeft(newAlbum) && !await albumLeft(oldAlbum), 'an album 13 months and 5 days on: ended at its 13 months, though now they last 14; one shared since is kept')
  check(await runJob('concierge.retention') && !await talkLeft(newTalk) && await talkLeft(oldTalk), 'a conversation quiet for 12 days: deleted when begun after the change; one before it, quiet for 20, kept')

  console.log('== the trip card: 30 days after the trip since the change, 60 before it')
  // Signed as tripLink.ts signs it
  const cardKey = createHmac('sha256', process.env.NUXT_BETTER_AUTH_SECRET).update('senchi-trip-card-v1').digest()
  const card = async b => (await anon('GET', `/api/trips/${b.code}.${createHmac('sha256', cardKey).update(`trip:${b.id}`).digest('base64url').slice(0, 22)}`)).status
  const oldTrip = await booking('+233240000086', '2 months', '45 days')
  const newTrip = await booking('+233240000086', '1 day', '45 days')
  const nearTrip = await booking('+233240000086', '1 day', '20 days')
  const opened = [await card(oldTrip), await card(newTrip), await card(nearTrip)]
  check(opened.join() === '200,404,200', `45 days on: open when booked before the change, closed when after; 20 days on: open (${opened})`)

  console.log('== longer periods never keep what was given before them')
  r = await save({ guestMonths: 36, conciergeDays: 60 }, 'Rules check: longer')
  check(r.status === 200, `saved: 36 months, conversations 60 days (${r.status})`)
  await settle()
  const lapsed = await booking('+233240000084', '2 months', '25 months')
  const kept = await booking('+233240000085', '0 days', '25 months')
  const lapsedTalk = await talk('15 days', '12 days')
  r = await admin('POST', '/api/admin/guests/retention', { confirm: true })
  check(await phoneOf(lapsed.code) === null && await phoneOf(kept.code) === '+233240000085', 'a trip 25 months ago: forgotten when booked under 24, kept when booked under 36')
  check(await runJob('concierge.retention') && !await talkLeft(lapsedTalk), 'a conversation begun under 10 days still goes after 10')
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await boss.stop({ graceful: false }).catch(() => {})
  await db.query('DELETE FROM platform_setting WHERE key = $1', [KEY])
  await db.query('DELETE FROM setting_change WHERE key = $1', [KEY])
  await db.query(`UPDATE setting_change SET key = $1 WHERE key = 'kept.' || $1`, [KEY])
  if (rowsWere.setting) await db.query('INSERT INTO platform_setting SELECT * FROM jsonb_populate_record(NULL::platform_setting, $1::jsonb)', [JSON.stringify(rowsWere.setting)])
  if (twoStepWas !== null) await db.query('UPDATE "user" SET two_factor_enabled = $2 WHERE id = $1', [adminId, twoStepWas])
  if (codes.length) await db.query('DELETE FROM booking WHERE code = ANY($1)', [codes])
  if (groups.length) {
    await db.query('DELETE FROM memory_member WHERE group_id = ANY($1)', [groups])
    await db.query('DELETE FROM group_member WHERE group_id = ANY($1)', [groups])
    await db.query('DELETE FROM group_plan WHERE id = ANY($1)', [groups])
  }
  if (signups.length) await db.query('DELETE FROM interest_signup WHERE id = ANY($1)', [signups])
  if (cards.length) await db.query('DELETE FROM gift_card WHERE id = ANY($1)', [cards])
  if (talks.length) await db.query('DELETE FROM concierge_conversation WHERE id = ANY($1)', [talks])
  if (signupId) await db.query('DELETE FROM interest_signup WHERE id = $1', [signupId])
  await db.end()
  // The next check reads the defaults: let every process's copy run out
  await settle()
}

console.log(failures.length ? `\n${failures.length} failed` : '\nall retention-rules checks passed')
process.exit(failures.length ? 1 : 0)
