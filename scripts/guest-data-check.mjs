#!/usr/bin/env node
/**
 * A guest's data and the monthly totals (#47, #348, D125), against a running
 * server, its database and a stand-in Paystack (scripts/lib).
 *
 * - find by phone or email: sys-admins only (signed out 401, a host owner
 *   403); bookings as organiser and as a payer on someone else's booking,
 *   and interest sign-ups with their consent;
 * - their copy: a sys-admin with two-step sign-in; it holds each booking's
 *   stops, payments and receipts, and the sign-ups; audited with codes only;
 * - forget: an airport pick-up's flight number goes with the contact (#540);
 * - what was typed about an incident (#1292, D519): off, their copy says
 *   nothing of it and it goes the night after; on, their copy has the kind,
 *   day and words, the list says so, and forgetting clears them in the same go;
 * - forget: refused without two-step sign-in, while a booking is still to
 *   come, and when what matches changed; then the name, phone, email and
 *   staff note are cleared from their bookings, their payer row on someone
 *   else's booking only, and their sign-ups; the bookings, payments and
 *   counts stay; nothing is deleted; the audit carries no contact; a second
 *   search finds nothing;
 * - shared trip plans (#515, D231): found by phone with no link code or other
 *   member; their copy holds their name, comments and place on the list;
 *   refused while the trip is to come; then they become Guest with no number
 *   or link key, their comments emptied, the other member untouched;
 * - monthly totals: bookings, guests and takings rise by what was paid, the
 *   month's `all` row adds its occasions up, the CSV matches, members read,
 *   signed out 401, another host 403.
 *
 * Usage: node scripts/guest-data-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { createHmac, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

// The wording versions the server stores (#439, D133), read from their one home
const WORDING = Object.fromEntries([...readFileSync(new URL('../layers/themes/shared/utils/wording.ts', import.meta.url), 'utf8')
  .matchAll(/export const (BOOKING_TERMS_VERSION|PRIVACY_VERSION|OFFERS_CONSENT) = '([^']+)'/g)].map(m => [m[1], m[2]]))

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
// Rows are read back from this moment, not by their age: the run before this one made the same kinds (#1238)
const started = (await db.query('SELECT now()::text AS t')).rows[0].t
const admin = person(H)
const suffix = randomUUID().slice(0, 6)
const PHONE = '024 000 0011'
const EMAIL = `forget-me-${suffix}@example.test`
const OTHER = '024 000 0012'
const STOP = `test-guest-data-${suffix}`
const productIds = []
const groupPlanIds = []
const codes = new Set()
const eventKeys = []
const userIds = []
let twoFactorUser = null
let signupTheme = null
let restoreWording = null
let tripDays = null
const incidentIds = []
let ip = 0
const month = new Date().toISOString().slice(0, 7)

async function book(contact, { date = inDays(30), guests = 2 } = {}) {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date, guests, stops: [STOP], idempotencyKey: randomUUID(), contact, acceptTerms: true }, `10.80.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  return r.json
}
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.81.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  return c.json.amountPesewas
}
/** Trip days' settings with what was typed about an incident theirs, or not (#1292) */
const incidentsTheirs = async (on) => {
  await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('rules.trip_days', $1, now()) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`, [JSON.stringify({ ...tripDays?.value, guestData: on ? 'on' : 'off' })])
  // The server keeps a rule for a moment: wait until its list says so
  await waitFor(() => admin('POST', '/api/admin/guests/find', { q: PHONE }), r => r.json?.fields?.some(f => f.startsWith('trip_incident')) === on)
}
/** An incident on a booking as the duty person leaves it: a message sent, a note, how it ended */
async function incidentOn(code, words) {
  const id = (await db.query(`INSERT INTO trip_incident (id, organization_id, booking_id, booking_code, line_id, stop, on_date, start_time, kind, told_at, outcome, runbook_version, steps, message, closed_at, fault, answered_at)
    SELECT gen_random_uuid(), b.organization_id, b.id, b.code, l.id, l.label, l.on_date, l.start_time, 'partner_no_show', now(), $2, 1, '[]', $3, now(), 'partner', now() FROM booking b JOIN booking_line l ON l.booking_id = b.id WHERE b.code = $1 LIMIT 1 RETURNING id`, [code, `${words} outcome`, `${words} draft`])).rows[0].id
  incidentIds.push(id)
  for (const [what, said, facts] of [['message', `${words} message`, { whatsapp: 'off', sms: 'sent', email: 'off' }], ['note', `${words} note`, null], ['closed', `${words} outcome`, null]]) {
    await db.query(`INSERT INTO trip_incident_event (id, organization_id, incident_id, what, words, facts) SELECT gen_random_uuid(), organization_id, id, $2, $3, $4 FROM trip_incident WHERE id = $1`, [id, what, said, facts && JSON.stringify(facts)])
  }
  return id
}
/** What is still written of an incident's words */
const incidentWords = async id => (await db.query(`SELECT i.message, i.outcome, i.kind, i.fault, (SELECT count(*)::int FROM trip_incident_event e WHERE e.incident_id = i.id AND e.words IS NOT NULL) AS typed, (SELECT count(*)::int FROM trip_incident_event e WHERE e.incident_id = i.id) AS events FROM trip_incident i WHERE i.id = $1`, [id])).rows[0]
const report = (who = admin, slug = 'senchi', format = 'json') => who('GET', `/api/host/${slug}/reports/monthly?from=${month}&to=${month}&format=${format}`)
const allRow = r => r.json?.rows?.find(x => x.month === month && x.theme === 'all')

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  // One instant stop of the host's own at 250.00 a person, so a booking can be paid at once
  const pid = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Guest data check stop', 'per_person', 25000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, STOP])).rows[0].id
  productIds.push(pid)
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 40, current_date)`, [host, pid])
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const adminId = (await db.query(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).rows[0].id

  console.log('== monthly totals rise by what was paid')
  const before = allRow(await report())
  check(before && Number.isInteger(before.takingsPesewas), `this month has an all row (${JSON.stringify(before)?.slice(0, 120)})`)
  const b1 = await book({ name: 'Forget Me', phone: PHONE, email: EMAIL })
  const paid1 = await payNow(b1)
  const b2 = await book({ name: 'Forget Me', email: EMAIL }, { date: inDays(45), guests: 3 })
  const paid2 = await payNow(b2)
  // Someone else's booking where they paid a share (#98): payer 2 carries their phone
  const b3 = await book({ name: 'Their Friend', phone: OTHER })
  await db.query(`INSERT INTO booking_payer (id, organization_id, booking_id, number, is_organiser, name, phone) SELECT gen_random_uuid(), organization_id, id, 2, false, 'Forget Me', $2 FROM booking WHERE code = $1`, [b3.code, '+233240000011'])
  // Someone who paid a share of their own booking: forgetting them leaves this person's details alone
  await db.query(`INSERT INTO booking_payer (id, organization_id, booking_id, number, is_organiser, name, phone) SELECT gen_random_uuid(), organization_id, id, 2, false, 'Co Payer', '+233240000013' FROM booking WHERE code = $1`, [b1.code])
  let after = await report()
  const row = allRow(after)
  check(after.status === 200 && row.takingsPesewas - before.takingsPesewas === paid1 + paid2 && row.bookings - before.bookings === 2 && row.guests - before.guests === 5, `takings +${paid1 + paid2}, bookings +2, guests +5 (${row.takingsPesewas - before.takingsPesewas}, ${row.bookings - before.bookings}, ${row.guests - before.guests})`)
  const themes = after.json.rows.filter(x => x.month === month && x.theme !== 'all')
  // Fees and kept are worked out on each row from its own takings, so they may differ from the sum by a pesewa of rounding
  check(['bookings', 'guests', 'takingsPesewas', 'refundsPesewas', 'partnersOwedPesewas', 'partnersPaidPesewas', 'taxesPesewas', 'affiliatesOwedPesewas', 'affiliatesPaidPesewas', 'hostOwedPesewas', 'hostPaidPesewas', 'commissionPesewas', 'transfersPesewas', 'giftCardsPesewas'].every(k => themes.reduce((n, x) => n + x[k], 0) === row[k]), 'the all row adds up its occasions')
  // Paystack's fee as System → Payments has it (#659): 1.95% unless someone changed it
  const fee = ((await admin('GET', '/api/admin/rules/paystack')).json?.settings?.feeBp ?? 195) / 10_000
  check(row.feesPesewas === Math.round((row.takingsPesewas - row.transfersPesewas - row.giftCardsPesewas) * fee) && row.keptPesewas === row.takingsPesewas - row.refundsPesewas - row.feesPesewas - row.partnersOwedPesewas - (row.taxesPesewas ?? 0) - (row.affiliatesOwedPesewas ?? 0) - row.hostOwedPesewas + row.subscriptionPesewas, `fees ${fee * 100}% of takings less bank transfers and gift cards (#802); kept = takings − refunds − fees − partners owed − affiliates owed − the host owed − taxes (#549, #609, #730) (${row.feesPesewas}, ${row.keptPesewas})`)
  r = await report(admin, 'senchi', 'csv')
  const line = r.text.split('\r\n').find(l => l.startsWith(`${month},all,`))
  check(r.status === 200 && /^month,occasion,bookings,guests,takings_ghs/.test(r.text) && line === `${month},all,${row.bookings},${row.guests},${(row.takingsPesewas / 100).toFixed(2)},${(row.refundsPesewas / 100).toFixed(2)},${(row.feesPesewas / 100).toFixed(2)},${(row.partnersOwedPesewas / 100).toFixed(2)},${(row.keptPesewas / 100).toFixed(2)},${(row.partnersPaidPesewas / 100).toFixed(2)},${((row.taxesPesewas ?? 0) / 100).toFixed(2)},${((row.affiliatesOwedPesewas ?? 0) / 100).toFixed(2)},${((row.affiliatesPaidPesewas ?? 0) / 100).toFixed(2)},${(row.transfersPesewas / 100).toFixed(2)},${(row.hostOwedPesewas / 100).toFixed(2)},${(row.hostPaidPesewas / 100).toFixed(2)},${(row.commissionPesewas / 100).toFixed(2)},${(row.subscriptionPesewas / 100).toFixed(2)},${(row.giftCardsPesewas / 100).toFixed(2)}`, `the CSV's all row matches: taxes, the affiliates' two, bank transfers, the host's four, then gift cards last (#549, #609, #726, #730, #731, #802) (${line})`)
  check(!r.text.includes('Forget Me') && !r.text.includes('0000011') && !r.text.includes(EMAIL), 'the totals carry no guest details')
  // #609, D228: an affiliate's earnings on this host's bookings — one owed on a trip day this month, one paid today — rise the totals and come off kept
  const affSlug = `gd-aff-${suffix}`
  const affId = (await db.query(`INSERT INTO affiliate (id, slug, name) VALUES (gen_random_uuid(), $1, 'GD Affiliate') RETURNING id`, [affSlug])).rows[0].id
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, status) VALUES (gen_random_uuid(), $1, (SELECT id FROM booking WHERE code = $2), $2, current_date, 7000, 7000, 'owed')`, [affId, b1.code])
  await db.query(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, status, paid_at, reference) VALUES (gen_random_uuid(), $1, (SELECT id FROM booking WHERE code = $2), $2, current_date, 3000, 3000, 'paid', now(), 'GD-REF')`, [affId, b2.code])
  const withAff = allRow(await report())
  check(withAff.affiliatesOwedPesewas - row.affiliatesOwedPesewas === 10_000 && withAff.affiliatesPaidPesewas - row.affiliatesPaidPesewas === 3_000, `affiliates owed +10000 (both earnings, by trip day) and paid +3000 (by the day paid) (${withAff.affiliatesOwedPesewas - row.affiliatesOwedPesewas}, ${withAff.affiliatesPaidPesewas - row.affiliatesPaidPesewas})`)
  check(row.keptPesewas - withAff.keptPesewas === 10_000, `kept falls by what affiliates are owed (${row.keptPesewas - withAff.keptPesewas})`)
  check(!(await report(admin, 'senchi', 'csv')).text.includes('GD Affiliate'), 'the totals name no affiliate')
  const anon = person(H)
  check((await report(anon)).status === 401, 'signed out: the totals are 401')
  check((await admin('GET', `/api/host/senchi/reports/monthly?from=${month}&to=2020-01`)).status === 400, 'a span that runs backwards is 400')

  // A member of Senchi (reads totals) and an owner of another host
  const staff = {}
  const otherHost = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_host) VALUES ($1, $2, $3, true)`, [otherHost, `Guest data host ${suffix}`, `gd-host-${suffix}`])
  for (const [role, org] of [['member', host], ['owner', otherHost]]) {
    const email = `gd-${role}-${suffix}@example.com`
    const password = `Gd-${suffix}-Passw0rd!`
    r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Guest data ${role}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const id = (await db.query(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).rows[0].id
    userIds.push(id)
    await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), org, id, role])
    staff[role] = person(H)
    r = await staff[role]('POST', '/api/auth/sign-in/email', { email, password }, `10.82.0.${role === 'member' ? 1 : 2}`)
    if (r.status !== 200) throw new Error(`sign-in as ${role} returned ${r.status}`)
  }
  check((await report(staff.member)).status === 200, 'a member reads the totals')
  check((await report(staff.owner)).status === 403, 'another host\'s owner can\'t read Senchi\'s (403)')
  r = await report(staff.owner, `gd-host-${suffix}`)
  check(r.status === 200 && allRow(r)?.takingsPesewas === 0, 'another host reads its own: nothing of Senchi\'s')

  console.log('== finding what we hold: sys-admins only')
  const theme = (await db.query(`SELECT id, slug FROM theme WHERE status <> 'hidden' ORDER BY slug LIMIT 1`)).rows[0]
  signupTheme = theme.id
  // Each sign-up from its own address: 5 a window per address, and other checks sign up from 127.0.0.1 too (#572)
  r = await anon('POST', '/api/interest', { theme: theme.slug, name: 'Forget Me', phone: PHONE, consent: true, offers: true }, '10.84.0.1')
  check(r.status === 200 || r.status === 201, `an interest sign-up with the same phone (got ${r.status})`)
  check((await anon('POST', '/api/admin/guests/find', { q: PHONE })).status === 401, 'signed out: find is 401')
  check((await staff.member('POST', '/api/admin/guests/find', { q: PHONE })).status === 403, 'a host member: find is 403')
  r = await admin('POST', '/api/admin/guests/find', { q: PHONE })
  const byPhone = r.json
  check(r.status === 200 && byPhone.bookings.map(b => b.code).sort().join() === [b1.code, b3.code].sort().join(), `by phone: their booking and the one they paid on (${byPhone?.bookings?.map(b => b.code)})`)
  check(byPhone.bookings.find(b => b.code === b3.code)?.organiser === false && byPhone.bookings.find(b => b.code === b1.code)?.organiser === true, 'organiser or payer, told apart')
  const friendRow = byPhone.bookings.find(b => b.code === b3.code)
  check(friendRow.contactName === null && friendRow.contactPhone === null && friendRow.termsAcceptedAt === null && !JSON.stringify(byPhone).includes('Their Friend') && !JSON.stringify(byPhone).includes('240000012'), 'the friend\'s booking shows none of the friend\'s details')
  check(JSON.stringify(byPhone.alsoUsed) === JSON.stringify([EMAIL]), `the email on their own booking is offered to search too (${JSON.stringify(byPhone.alsoUsed)})`)
  check(byPhone.signups.length === 1 && byPhone.signups[0].consentOffers === true && byPhone.signups[0].consentAt, `the sign-up with its consent (${JSON.stringify(byPhone.signups[0])?.slice(0, 80)})`)
  // #439, D133: the words agreed and their version
  const su0 = byPhone.signups[0]
  check(WORDING.BOOKING_TERMS_VERSION && WORDING.PRIVACY_VERSION && WORDING.OFFERS_CONSENT, `the versions read from wording.ts (${JSON.stringify(WORDING)})`)
  check(byPhone.bookings.find(b => b.code === b1.code)?.termsVersion === WORDING.BOOKING_TERMS_VERSION, `their booking keeps the version of the terms they agreed (${byPhone.bookings.find(b => b.code === b1.code)?.termsVersion})`)
  check(friendRow.termsVersion === null, 'the friend\'s booking shows no terms of theirs, version included')
  r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(33), guests: 2, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Old Page', phone: '024 000 0018' }, acceptTerms: true, termsVersion: 'terms-2000-01-01-00000000' }, `10.80.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  check(r.status === 409 && /terms changed/.test(r.text) && !r.json?.code, `a Book sheet opened before the terms changed: refused, reload (${r.status})`)
  const [said, offers] = String(su0.consentWording ?? '').split('\n')
  // The occasion page shows that very sentence: page and server work it out alike, or every real sign-up would be refused
  const page = await anon('GET', `/${theme.slug}`)
  const shown = page.text.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  check(page.status === 200 && said?.length > 20 && shown.includes(said), `the occasion page /${theme.slug} shows the sentence stored (${page.status})`)
  check(said?.length > 20 && offers === WORDING.OFFERS_CONSENT && su0.consentVersion === WORDING.PRIVACY_VERSION && !su0.consentWording.includes('240000011'), `the sign-up keeps the sentence ticked, the offers sentence and the privacy version (${JSON.stringify([su0.consentWording, su0.consentVersion])})`)
  r = await anon('POST', '/api/interest', { theme: theme.slug, phone: '+233240000019', consent: true, wording: 'Words this page never showed.' }, '10.84.0.2')
  check(r.status === 409 && /changed/.test(r.text), `a sign-up sent with other words than the page's: refused, reload (${r.status})`)
  r = await anon('POST', '/api/interest', { theme: theme.slug, phone: '+233240000019', consent: true, wording: said }, '10.84.0.3')
  const su19 = (await db.query(`SELECT consent_wording, consent_version FROM interest_signup WHERE phone = '+233240000019'`)).rows[0]
  check(r.status === 200 && su19?.consent_wording === said && su19?.consent_version === WORDING.PRIVACY_VERSION, `the page's own words: stored as sent, no offers line (${r.status}, ${JSON.stringify(su19)})`)
  // #493, D174: a sign-up kept on the phone, then the occasion's words change before it is sent
  const iTheme = (await db.query(`SELECT id, slug, content FROM theme WHERE status = 'interest' AND content->'interest' ? 'consentText' ORDER BY slug LIMIT 1`)).rows[0]
  const pageNow = (await anon('GET', `/api/themes/${iTheme.slug}`)).json
  const oldWords = pageNow?.content?.interest?.consentText
  check(typeof pageNow?.consentToken === 'string' && pageNow.consentToken.split('.')[1] === WORDING.PRIVACY_VERSION && oldWords?.length > 20, `the occasion page /${iTheme.slug} carries a signature over its sentence and privacy version (${pageNow?.consentToken ? 'yes' : 'no'})`)
  restoreWording = { id: iTheme.id, content: iTheme.content }
  await db.query(`UPDATE theme SET content = jsonb_set(content, '{interest,consentText}', to_jsonb($2::text)) WHERE id = $1`, [iTheme.id, `${oldWords.replace(/\.\s*$/, '')}, with dates and prices. Changed by guest-data-check.`])
  const kept = { theme: iTheme.slug, phone: '+233240000021', consent: true, wording: oldWords, agreedAt: new Date(Date.now() - 3 * 3600_000).toISOString() }
  r = await anon('POST', '/api/interest', kept, '10.83.0.1')
  check(r.status === 409, `kept on the phone, sent without the signature after the words changed: refused (${r.status}; passes before #493 too)`)
  await new Promise(res => setTimeout(res, 300))
  check(readFileSync(process.env.SERVER_LOG ?? '/dev/null', 'utf8').includes(`[interest] a sign-up kept on a phone was refused: 409 ${iTheme.slug}`) || !process.env.SERVER_LOG, 'the refused kept sign-up is in the log, with the occasion only')
  r = await anon('POST', '/api/interest', { ...kept, wording: `${oldWords} Plus words never shown.`, wordingToken: pageNow.consentToken }, '10.83.0.2')
  check(r.status === 409, `the signature with words it doesn't cover: refused (${r.status}; passes before #493 too)`)
  const preview = await admin('GET', `/api/admin/themes/${iTheme.slug}/page`)
  check(preview.status === 200 && !('consentToken' in (preview.json ?? {})), `the draft preview carries no signature, so unpublished words can't be agreed to (${preview.status})`)
  r = await anon('POST', '/api/interest', { ...kept, wordingToken: pageNow.consentToken }, '10.83.0.4')
  const su21 = (await db.query(`SELECT consent_wording, consent_version, consent_at FROM interest_signup WHERE phone = '+233240000021'`)).rows
  check(r.status === 200 && su21.length === 1 && su21[0].consent_wording === oldWords && su21[0].consent_version === pageNow.consentToken.split('.')[1] && su21[0].consent_version === WORDING.PRIVACY_VERSION && Math.abs(new Date(su21[0].consent_at) - new Date(kept.agreedAt)) < 2000, `with the page's signature: kept, with the words it showed and when they ticked (${r.status}, ${su21.length} row)`)
  await db.query(`UPDATE theme SET content = $2 WHERE id = $1`, [restoreWording.id, restoreWording.content])
  restoreWording = null
  await db.query(`DELETE FROM interest_signup WHERE phone = '+233240000021'`)

  r = await admin('POST', '/api/admin/guests/find', { q: EMAIL.toUpperCase() })
  check(r.status === 200 && r.json.bookings.map(b => b.code).sort().join() === [b1.code, b2.code].sort().join(), `by email, whatever its case: both their bookings (${r.json?.bookings?.map(b => b.code)})`)
  check((await admin('POST', '/api/admin/guests/find', { q: 'not a phone' })).status === 400, 'neither a phone nor an email: 400')

  console.log('== their copy: two-step sign-in, everything we hold, audited with codes only')
  r = await admin('POST', '/api/admin/guests/export', { q: EMAIL })
  check(r.status === 403 && /Two-step/.test(r.text), `without two-step sign-in, no copy (got ${r.status})`)
  twoFactorUser = adminId
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  r = await admin('POST', '/api/admin/guests/export', { q: EMAIL })
  const copy = r.json
  const c1 = copy?.bookings?.find(b => b.code === b1.code)
  check(r.status === 200 && copy.bookings.length === 2 && c1.stops.length > 0 && c1.payments.some(p => p.status === 'success' && p.amountPesewas === paid1) && c1.contactEmail === EMAIL, `two bookings with their stops and payments (${copy?.bookings?.length})`)
  check(Array.isArray(copy.interestSignups) && /Paystack keeps its own record/.test(copy.about), 'the sign-ups, and a note on what Paystack and partners keep')
  r = await admin('POST', '/api/admin/guests/export', { q: PHONE })
  const c3 = r.json?.bookings?.find(b => b.code === b3.code)
  check(c3 && c3.role !== 'organiser' && c3.contactPhone === undefined && c3.payers.length === 1 && c3.payers[0].phone === '+233240000011' && c3.payments.length === 0 && !JSON.stringify(r.json).includes('Their Friend') && !JSON.stringify(r.json).includes('240000012'), `on the friend's booking their copy holds only their own payer row (${JSON.stringify(c3)?.slice(0, 160)})`)
  check(!JSON.stringify(r.json).includes('Co Payer') || JSON.stringify(r.json.bookings.find(b => b.code === b1.code)?.payers).includes('Co Payer'), 'a co-payer on their own booking shows only as one of its payers')
  let audit = (await db.query(`SELECT action, target_id, details FROM audit_log WHERE action IN ('guest.exported', 'guest.forgotten') AND created_at >= $1::timestamptz`, [started])).rows
  check(audit.some(a => a.action === 'guest.exported' && a.target_id === b1.code) && !JSON.stringify(audit).includes(EMAIL) && !JSON.stringify(audit).includes('240000011'), 'audited with the booking codes, never the contact')

  console.log('== forgetting: not while a trip is still to come, not if what matches changed')
  r = await admin('POST', '/api/admin/guests/forget', { q: PHONE, expect: { bookings: 2, signups: 1 } })
  check(r.status === 409 && r.text.includes(b1.code), `a booking still to come: refused, named (${r.status})`)
  // The trips happened
  // A booking whose day passed but with a stop still to come counts as still to come
  await db.query(`UPDATE booking SET on_date = current_date - 3 WHERE code = $1`, [b1.code])
  r = await admin('POST', '/api/admin/guests/forget', { q: PHONE, expect: { bookings: 2, signups: 1 } })
  check(r.status === 409 && r.text.includes(b1.code), `a stop still to come keeps it live (${r.status})`)
  for (const b of [b1, b2, b3]) {
    await db.query(`UPDATE booking SET on_date = current_date - 3 WHERE code = $1`, [b.code])
    await db.query(`UPDATE booking_line SET on_date = current_date - 3 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])
  }
  // Its copy has what they ordered in the flat and when they came and went (#66)
  r = await admin('POST', '/api/admin/guests/export', { q: PHONE })
  check(r.json.bookings.every(b => b.role !== 'organiser' || (Array.isArray(b.orderedInTheFlat) && Array.isArray(b.arrivedAndLeft))), 'their copy has a place for orders in the flat, and for arriving and leaving')
  r = await admin('POST', '/api/admin/guests/forget', { q: PHONE, expect: { bookings: 1, signups: 1 } })
  check(r.status === 409 && /changed/.test(r.text), `what matches changed: refused (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  r = await admin('POST', '/api/admin/guests/forget', { q: PHONE, expect: { bookings: 2, signups: 1 } })
  check(r.status === 403 && /Two-step/.test(r.text), `without two-step sign-in: refused (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  const paymentsBefore = (await db.query(`SELECT count(*)::int AS n, sum(amount_pesewas)::int AS s FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [[b1.code, b2.code, b3.code]])).rows[0]

  // A staff note naming them on their own booking (#379, D147)
  r = await admin('POST', `/api/host/senchi/bookings/${b1.code}/notes`, { body: 'Forget Me asked for a quiet room.' })
  check(r.status === 200, `a staff note on their booking (${r.status})`)

  console.log('== incidents: in their copy and on the list only once the setting is on (#1292)')
  tripDays = (await db.query(`SELECT value, updated_by, updated_at FROM platform_setting WHERE key = 'rules.trip_days'`)).rows[0] ?? { none: true }
  const [i1, i2, i3] = [await incidentOn(b1.code, 'Mine'), await incidentOn(b2.code, 'Also mine'), await incidentOn(b3.code, 'Friends')]
  await incidentsTheirs(false)
  r = await admin('POST', '/api/admin/guests/find', { q: PHONE })
  check(r.json?.incidents === 0 && !r.json.fields.join().includes('trip_incident'), `off: the list says nothing of incidents (${r.json?.incidents})`)
  r = await admin('POST', '/api/admin/guests/export', { q: PHONE })
  check(r.status === 200 && r.json.bookings.every(b => !('incidents' in b)) && !r.text.includes('Mine note'), `off: their copy leaves them out, as before (${r.status})`)
  await incidentsTheirs(true)
  r = await admin('POST', '/api/admin/guests/find', { q: PHONE })
  check(r.json?.incidents === 1 && r.json.fields.some(f => f.startsWith('trip_incident_event.words')), `on: the list says what our team typed is cleared, and counts their 1 incident, not the friend's (${r.json?.incidents})`)
  r = await admin('POST', '/api/admin/guests/export', { q: PHONE })
  const inc = r.json?.bookings?.find(b => b.code === b1.code)?.incidents?.[0]
  check(inc?.kind === "Partner didn't come" && inc.day === new Date().toISOString().slice(0, 10) && inc.messagesToYou?.[0]?.words === 'Mine message' && inc.messagesToYou[0].sent === true && inc.notes?.[0]?.words === 'Mine note' && inc.howItEnded?.[0]?.words === 'Mine outcome', `on: their copy has the kind, the day, what we sent and what was typed (${JSON.stringify(inc)})`)
  check(!r.text.includes('Friends message') && !r.text.includes('Friends note') && (r.json.bookings.find(b => b.code === b3.code)?.incidents ?? []).length === 0, 'the friend\'s incident is not in it')

  console.log('== forgetting by phone, then by email')
  // An airport pick-up's flight on their booking and on the friend's (#540): theirs goes, the friend's stays
  const flight = (code, f) => db.query(`UPDATE booking_line SET arrival = $2::jsonb WHERE id = (SELECT id FROM booking_line WHERE booking_id = (SELECT id FROM booking WHERE code = $1) ORDER BY sort_order LIMIT 1)`, [code, JSON.stringify({ flight: f, at: '16:20', people: 2, childSeats: 0, bags: 2 })])
  await flight(b1.code, 'KL 589')
  await flight(b3.code, 'BA 81')
  // A note on an order in their flat, and on the friend's (#66): theirs goes, the order stays
  const flat = (await db.query(`SELECT id, organization_id FROM product WHERE slug = 'senchi-f2'`)).rows[0]
  await db.query(`INSERT INTO stay_unit (id, organization_id, product_id, label, code) VALUES (gen_random_uuid(), $1, $2, 'F2', 'GDCHECKGDCHE') ON CONFLICT (product_id) DO NOTHING`, [flat.organization_id, flat.id])
  for (const b of [b1, b3]) await db.query(`INSERT INTO stay_order (id, organization_id, booking_id, unit_id, idempotency_key, request_hash, status, ended_reason, total_pesewas, note, hold_until) SELECT gen_random_uuid(), b.organization_id, b.id, u.id, gen_random_uuid(), 'x', 'ended', 'unpaid', 15000, 'For Forget Me, no fish', now() FROM booking b, stay_unit u WHERE b.code = $1 AND u.product_id = $2`, [b.code, flat.id])
  r = await admin('POST', '/api/admin/guests/forget', { q: PHONE, expect: { bookings: 2, signups: 1 } })
  check(r.status === 200, `forgotten (${r.status} ${r.text.slice(0, 120)})`)
  const rows = (await db.query(`SELECT code, contact_name, contact_phone, contact_email, quote_note, forgotten_at FROM booking WHERE code = ANY($1) ORDER BY code`, [[b1.code, b2.code, b3.code]])).rows
  const f1 = rows.find(x => x.code === b1.code)
  check(f1.contact_name === 'Forgotten guest' && f1.contact_phone === null && f1.contact_email === null && f1.forgotten_at, `their booking: name, phone and email cleared, marked (${JSON.stringify(f1)})`)
  const f3 = rows.find(x => x.code === b3.code)
  check(f3.contact_name === 'Their Friend' && f3.contact_phone === '+233240000012' && f3.forgotten_at === null, 'the friend\'s booking keeps the friend\'s details')
  const notes = (await db.query(`SELECT b.code, o.note, o.total_pesewas FROM stay_order o JOIN booking b ON b.id = o.booking_id WHERE b.code = ANY($1)`, [[b1.code, b3.code]])).rows
  check(notes.find(n => n.code === b1.code)?.note === null && notes.find(n => n.code === b1.code)?.total_pesewas === 15000 && notes.find(n => n.code === b3.code)?.note !== null, `their note on an order in their flat is gone, the order kept; the friend's stays (${JSON.stringify(notes)})`)
  const payer2 = (await db.query(`SELECT name, phone, email, forgotten_at FROM booking_payer WHERE number = 2 AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [b3.code])).rows[0]
  check(payer2.name === null && payer2.phone === null && payer2.forgotten_at, 'only their payer row on it is cleared, and marked')
  const coPayer = (await db.query(`SELECT name, phone, forgotten_at FROM booking_payer WHERE number = 2 AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [b1.code])).rows[0]
  check(coPayer.name === 'Co Payer' && coPayer.phone === '+233240000013' && coPayer.forgotten_at === null, 'someone who paid a share of their booking keeps their own details')
  check((await db.query(`SELECT request_hash FROM booking WHERE code = $1`, [b1.code])).rows[0].request_hash === 'forgotten', 'the request hash made from their contact is gone too')
  const arrivals = (await db.query(`SELECT b.code, l.arrival FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = ANY($1) AND l.arrival IS NOT NULL`, [[b1.code, b3.code]])).rows
  const mineA = arrivals.find(x => x.code === b1.code)?.arrival
  check(mineA && !('flight' in mineA) && mineA.at === '16:20' && mineA.people === 2, `their pick-up's flight number is gone, its time and counts kept (#540) (${JSON.stringify(mineA)})`)
  check(arrivals.find(x => x.code === b3.code)?.arrival?.flight === 'BA 81', 'the friend\'s pick-up keeps its flight')
  const note = (await db.query(`SELECT body, author_id, created_at FROM booking_note WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b1.code])).rows
  check(note.length === 1 && note[0].body === 'Cleared when the guest asked to be forgotten.' && note[0].author_id && note[0].created_at, `the note's words cleared, who wrote it and when kept (${note[0]?.body})`)
  r = await admin('POST', `/api/host/senchi/bookings/${b1.code}/notes`, { body: 'One more note' })
  check(r.status === 409, `no new notes on a forgotten guest's booking (${r.status})`)
  const su = (await db.query(`SELECT name, phone, email, forgotten_at, consent_at FROM interest_signup WHERE theme_id = $1 AND forgotten_at >= $2::timestamptz`, [theme.id, started])).rows
  check(su.length === 1 && su[0].phone === null && su[0].name === null && su[0].consent_at, 'their sign-up: cleared, kept for the count, consent date kept')
  const paymentsAfter = (await db.query(`SELECT count(*)::int AS n, sum(amount_pesewas)::int AS s FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [[b1.code, b2.code, b3.code]])).rows[0]
  check(paymentsAfter.n === paymentsBefore.n && paymentsAfter.s === paymentsBefore.s && rows.length === 3, 'every booking and payment is still there')
  // #1292: in the same go, not the night after
  const [w1, w3] = [await incidentWords(i1), await incidentWords(i3)]
  check(w1.typed === 0 && w1.message === '' && w1.outcome === null && w1.events === 3 && w1.kind === 'partner_no_show' && w1.fault === 'partner', `what was typed about their incident is cleared at once; its kind, events and whose doing it was stay (${JSON.stringify(w1)})`)
  check(w3.typed === 3 && w3.message === 'Friends draft', `the friend's incident keeps its words (${w3.typed})`)
  const cleared = (await db.query(`SELECT facts FROM activity_event WHERE action = 'incident.words_cleared' AND at >= $1::timestamptz`, [started])).rows
  check(cleared.length === 1 && cleared[0].facts.items === 4, `one event, with the count only: 3 events and the incident's own words (${JSON.stringify(cleared)})`)
  await incidentsTheirs(false)
  r = await admin('POST', '/api/admin/guests/find', { q: PHONE })
  check(r.status === 200 && r.json.bookings.length === 0 && r.json.signups.length === 0, 'searching the phone again finds nothing')
  r = await admin('POST', '/api/admin/guests/find', { q: EMAIL })
  check(r.json?.bookings?.length === 1 && r.json.bookings[0].code === b2.code, 'the email still finds the booking that had only the email')
  r = await admin('POST', '/api/admin/guests/forget', { q: EMAIL, expect: { bookings: 1, signups: 0 } })
  const f2 = (await db.query(`SELECT contact_email, forgotten_at FROM booking WHERE code = $1`, [b2.code])).rows[0]
  check(r.status === 200 && f2.contact_email === null && f2.forgotten_at, 'forgotten by email too')
  check((await incidentWords(i2)).typed === 3, 'off: the words wait for the night\'s tidy, as before')
  after = allRow(await report())
  check(after.takingsPesewas - before.takingsPesewas === paid1 + paid2 && after.bookings - before.bookings === 2, 'the monthly totals are unchanged by forgetting')
  audit = (await db.query(`SELECT target_id, details FROM audit_log WHERE action = 'guest.forgotten' AND created_at >= $1::timestamptz`, [started])).rows.map(a => `${a.target_id} ${a.details}`).join(' ')
  check(audit.includes(b1.code) && !audit.includes(EMAIL) && !audit.includes('240000011') && !audit.includes('Forget Me'), 'the log names the codes, never the contact')

  console.log('== shared trip plans: found by phone, in their copy, forgotten after the trip (#515, D231)')
  const GPHONE = '+233240000031'
  const gpCode = `GD${suffix}`.toUpperCase().replace(/[^A-Z0-9]/g, '').padEnd(12, 'X').slice(0, 12)
  const gp = (await db.query(`INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on) VALUES (gen_random_uuid(), $1, 'lake-day-out', $2, current_date + 10, current_date + 10) RETURNING id`, [gpCode, JSON.stringify({ theme: 'lake-day-out', date: inDays(10), guests: 2, stops: [] })])).rows[0].id
  groupPlanIds.push(gp)
  const mine = (await db.query(`INSERT INTO group_member (id, group_id, first_name, phone, role, token_hash, flights) VALUES (gen_random_uuid(), $1, 'Abena', $2, 'organiser', $3, $4) RETURNING id`, [gp, GPHONE, `gd-${suffix}-a`, JSON.stringify({ in: { flight: 'KL 589', at: '08:10', date: inDays(10), people: 1, childSeats: 0, bags: 1 } })])).rows[0].id
  const other = (await db.query(`INSERT INTO group_member (id, group_id, first_name, phone, role) VALUES (gen_random_uuid(), $1, 'Kwesi', '+233240000032', 'member') RETURNING id`, [gp])).rows[0].id
  await db.query(`INSERT INTO group_comment (id, group_id, member_id, target, body) VALUES (gen_random_uuid(), $1, $2, 'stop:x', 'Abena says lunch at noon'), (gen_random_uuid(), $1, $3, 'stop:x', 'Kwesi agrees')`, [gp, mine, other])
  await db.query(`INSERT INTO group_traveller (id, group_id, member_id, added_by, first_name, skips, note) VALUES (gen_random_uuid(), $1, $2, $2, 'Abena', '["x"]', 'no fish'), (gen_random_uuid(), $1, $3, $3, 'Kwesi', '[]', null)`, [gp, mine, other])
  await db.query(`UPDATE group_plan SET wishes = $2 WHERE id = $1`, [gp, JSON.stringify([{ at: '', text: 'A cot for Abena', by: mine }, { at: '15:00', text: 'Drums', by: other }])])
  check((await anon('POST', '/api/admin/guests/find', { q: GPHONE })).status === 401, 'signed out: find is 401')
  r = await admin('POST', '/api/admin/guests/find', { q: '024 000 0031' })
  const gPlan = r.json?.plans?.[0]
  check(r.status === 200 && r.json?.plans?.length === 1 && gPlan?.firstName === 'Abena' && gPlan.role === 'organiser' && gPlan.comments === 1 && gPlan.live === true, `found by phone: the plan, as Abena, an organiser, 1 comment, still to come (${JSON.stringify(gPlan)})`)
  check(!r.text.includes(gpCode) && !r.text.includes('KL 589') && !r.text.includes('A cot for Abena') && !r.text.includes('Kwesi') && !r.text.includes('240000032'), 'no link code, flight, wish or other member in what staff see')
  r = await admin('POST', '/api/admin/guests/export', { q: GPHONE })
  const sp = r.json?.sharedPlans?.[0]
  check(r.status === 200 && sp?.firstName === 'Abena' && sp.comments?.length === 1 && sp.comments[0].body === 'Abena says lunch at noon' && sp.onTheList?.note === 'no fish' && sp.flights?.in?.flight === 'KL 589' && sp.askedTheHost?.join() === 'A cot for Abena' && !r.text.includes('Drums') && !r.text.includes(gpCode) && !r.text.includes('Kwesi') && !r.text.includes('240000032'), `their copy: their name, their comment, what they asked the host for (#868) and their place on the list, nobody else's, no link (${JSON.stringify(sp)?.slice(0, 160)})`)
  r = await admin('POST', '/api/admin/guests/forget', { q: GPHONE, expect: { bookings: 0, signups: 0, plans: 1 } })
  check(r.status === 409 && /Leave this plan/.test(r.text), `a plan still to come: refused, they can leave it themselves (${r.status})`)
  const untouched = (await db.query(`SELECT first_name, phone FROM group_member WHERE id = $1`, [mine])).rows[0]
  check(untouched?.first_name === 'Abena' && untouched.phone === GPHONE, 'the refusal changed nothing')
  await db.query(`UPDATE group_plan SET on_date = current_date - 3, ends_on = current_date - 3 WHERE id = $1`, [gp])
  // Their trip's album (#589, D259): two photos of Abena's and one of Kwesi's, Abena's heart on Kwesi's, her phone's key and reminder
  const UPLOADS = process.env.NUXT_LOCAL_UPLOAD_DIR || './uploads'
  const albumOf = async (gmId, role) => (await db.query(`INSERT INTO memory_member (id, group_id, group_member_id, role) VALUES (gen_random_uuid(), $1, $2, $3) RETURNING id`, [gp, gmId, role])).rows[0].id
  const mmA = await albumOf(mine, 'organiser')
  const mmK = await albumOf(other, 'member')
  const putItem = async (member, n) => {
    const key = `memories/${gp}/${randomUUID()}.jpg`
    mkdirSync(dirname(join(UPLOADS, key)), { recursive: true })
    writeFileSync(join(UPLOADS, key), 'not really a photo')
    return (await db.query(`INSERT INTO memory_item (id, group_id, member_id, kind, taken_at, size, type, object_key, client_id) VALUES (gen_random_uuid(), $1, $2, 'photo', now(), 18, 'image/jpeg', $3, $4) RETURNING id, object_key`, [gp, member, key, `gd-${suffix}-${n}`])).rows[0]
  }
  const albumA = [await putItem(mmA, 1), await putItem(mmA, 2)]
  const albumK = await putItem(mmK, 3)
  await db.query(`INSERT INTO memory_heart (item_id, member_id) VALUES ($1, $2)`, [albumK.id, mmA])
  await db.query(`INSERT INTO memory_key (id, member_id, key_hash) VALUES (gen_random_uuid(), $1, $2)`, [mmA, `gd-key-${suffix}`])
  await db.query(`INSERT INTO memory_reminder (id, group_id, member_id, endpoint, p256dh, auth) VALUES (gen_random_uuid(), $1, $2, $3, 'p', 'a')`, [gp, mmA, `https://push.example/gd-${suffix}`])
  r = await admin('POST', '/api/admin/guests/find', { q: GPHONE })
  check(r.json?.plans?.[0]?.albumItems === 2, `the search counts the 2 photos and clips she added to the album (${r.json?.plans?.[0]?.albumItems})`)
  r = await admin('POST', '/api/admin/guests/forget', { q: GPHONE, expect: { bookings: 0, signups: 0, plans: 1, albumItems: 1 } })
  check(r.status === 409 && /changed/.test(r.text) && (await db.query(`SELECT count(*)::int AS n FROM memory_item WHERE member_id = $1`, [mmA])).rows[0].n === 2, `a search that counted a different number of album items: refused, nothing destroyed (${r.status})`)
  r = await admin('POST', '/api/admin/guests/forget', { q: GPHONE, expect: { bookings: 0, signups: 0, plans: 1 } })
  check(r.status === 409 && (await db.query(`SELECT count(*)::int AS n FROM memory_item WHERE member_id = $1`, [mmA])).rows[0].n === 2, `a forget that doesn't say how many album items it was shown: refused, nothing destroyed (${r.status})`)
  r = await admin('POST', '/api/admin/guests/forget', { q: GPHONE, expect: { bookings: 0, signups: 0 } })
  check(r.status === 409 && /changed/.test(r.text), `a search that didn't show the plan: refused (${r.status})`)
  r = await admin('POST', '/api/admin/guests/forget', { q: GPHONE, expect: { bookings: 0, signups: 0, plans: 1, albumItems: 2 } })
  const gm = (await db.query(`SELECT id, first_name, phone, token_hash, flights FROM group_member WHERE group_id = $1 ORDER BY first_name`, [gp])).rows
  const gc = (await db.query(`SELECT member_id, body, deleted_at FROM group_comment WHERE group_id = $1`, [gp])).rows
  const gt = (await db.query(`SELECT member_id, first_name, note, skips FROM group_traveller WHERE group_id = $1`, [gp])).rows
  const me = gm.find(x => x.id === mine) ?? {}
  check(r.status === 200 && r.json?.plans === 1 && me.first_name === 'Guest' && me.phone === null && me.token_hash === null && me.flights === null, `forgotten: their name is Guest, no number, no link key, no flight (${r.status} ${JSON.stringify(me)})`)
  check(gc.find(c => c.member_id === mine)?.body === '' && gc.find(c => c.member_id === mine)?.deleted_at && gc.find(c => c.member_id === other)?.body === 'Kwesi agrees', 'their comment emptied; the other member\'s stays')
  const wl = (await db.query(`SELECT wishes FROM group_plan WHERE id = $1`, [gp])).rows[0].wishes
  check(wl?.length === 1 && wl[0].text === 'Drums', `what they asked the host for on the plan is gone; the other member's stays (#868) (${JSON.stringify(wl)})`)
  const myPlace = gt.find(t => t.member_id === mine) ?? {}
  check(myPlace.first_name === 'Guest' && myPlace.note === null && JSON.stringify(myPlace.skips) === '["x"]' && gt.find(t => t.member_id === other)?.first_name === 'Kwesi', 'their place on the list: Guest, no note, what they skip kept; the other member untouched')
  check(gm.find(x => x.id === other)?.phone === '+233240000032', 'the other member keeps their number')
  const leftA = (await db.query(`SELECT (SELECT count(*)::int FROM memory_item WHERE id = ANY($1)) AS items, (SELECT count(*)::int FROM memory_member WHERE id = $2) AS member, (SELECT count(*)::int FROM memory_key WHERE member_id = $2) AS keys, (SELECT count(*)::int FROM memory_reminder WHERE member_id = $2) AS reminders, (SELECT count(*)::int FROM memory_heart WHERE member_id = $2) AS hearts`, [albumA.map(x => x.id), mmA])).rows[0]
  check(r.json?.albumItems === 2 && leftA.items === 0 && leftA.member === 0 && leftA.keys === 0 && leftA.reminders === 0 && leftA.hearts === 0 && albumA.every(x => !existsSync(join(UPLOADS, x.object_key))), `her photos and clips are destroyed with their stored copies, and her album member, key, reminder and heart are gone (${JSON.stringify(leftA)})`)
  check((await db.query(`SELECT count(*)::int AS n FROM memory_item WHERE id = $1`, [albumK.id])).rows[0].n === 1 && existsSync(join(UPLOADS, albumK.object_key)), 'Kwesi\'s photo stays, with its stored copy')
  const ma = (await db.query(`SELECT user_id, target_id, details FROM audit_log WHERE action = 'memory_removed_guest_forgotten' AND target_id = ANY($1)`, [albumA.map(x => x.id)])).rows
  check(ma.length === 2 && ma.every(x => x.user_id && !/240000031|Abena/.test(x.details)), `each destroyed item is audited with its id and the sys-admin, no contact or name (${ma.length})`)
  r = await admin('POST', '/api/admin/guests/find', { q: GPHONE })
  check(r.status === 200 && r.json?.plans?.length === 0, 'searching the phone again finds no plan')
  const ga = (await db.query(`SELECT target_id, details FROM audit_log WHERE action = 'guest.forgotten' AND details LIKE '%"plans":1,%' AND created_at >= $1::timestamptz`, [started])).rows
  check(ga.length === 1 && ga[0].target_id === null && ga[0].details.includes('"bookings":0') && ga[0].details.includes('"photos":2') && !/240000031|Abena|GD/.test(ga[0].details + ga[0].target_id), `audited with how many plans and album items, no contact, name or link (${ga[0]?.details})`)
  await db.query(`DELETE FROM memory_item WHERE id = $1`, [albumK.id])

  console.log('== a surprise\'s guest of honour, found by their number\'s keyed hash (#604, D266)')
  const HPHONE = '+233240000033'
  const hCode = `GH${suffix}`.toUpperCase().replace(/[^A-Z0-9]/g, '').padEnd(12, 'Y').slice(0, 12)
  const sCode = `GS${suffix}`.toUpperCase().replace(/[^A-Z0-9]/g, '').padEnd(12, 'Z').slice(0, 12)
  const hKey = createHmac('sha256', process.env.NUXT_BETTER_AUTH_SECRET).update(`group-phone:${HPHONE}`).digest('hex')
  const hp = (await db.query(`INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on, surprise, surprise_code, surprise_phone_key) VALUES (gen_random_uuid(), $1, 'lake-day-out', $2, current_date + 10, current_date + 10, $3, $4, $5) RETURNING id`, [hCode, JSON.stringify({ theme: 'lake-day-out', date: inDays(10), guests: 2, stops: [] }), JSON.stringify({ forName: 'Kojo', tease: 'Keep Saturday free', wear: 'Something blue', showDate: true, showPickup: true, reveal: 'each', opened: [], clues: { x: 'Water' } }), sCode, hKey])).rows[0].id
  groupPlanIds.push(hp)
  const yaa = (await db.query(`INSERT INTO group_member (id, group_id, first_name, phone, role) VALUES (gen_random_uuid(), $1, 'Yaa', '+233240000034', 'organiser') RETURNING id`, [hp])).rows[0].id
  r = await admin('POST', '/api/admin/guests/find', { q: '024 000 0033' })
  const hs = r.json?.surprises?.[0]
  check(r.status === 200 && r.json?.surprises?.length === 1 && hs?.firstName === 'Kojo' && hs.live === true && hs.albumItems === 0 && r.json.plans.length === 0, `found by the keyed hash of their number: the surprise for Kojo, still to come (${JSON.stringify(hs)})`)
  check(![hCode, sCode, 'Yaa', '240000034', 'Keep Saturday'].some(x => r.text.includes(x)), 'what staff see has no codes, no organiser and not the teaser')
  r = await admin('POST', '/api/admin/guests/export', { q: HPHONE })
  const sf = r.json?.surprisesForThem?.[0]
  check(r.status === 200 && sf?.firstName === 'Kojo' && sf.whatTheirLinkSaid === 'Keep Saturday free' && sf.whatToWear === 'Something blue' && JSON.stringify(sf.clues) === '["Water"]' && ![hCode, sCode, 'Yaa', '240000034', hKey].some(x => r.text.includes(x)), `their copy: the name and words the organisers wrote for them, no codes, friends or hash (${JSON.stringify(sf)?.slice(0, 160)})`)
  r = await admin('POST', '/api/admin/guests/forget', { q: HPHONE, expect: { bookings: 0, signups: 0, plans: 0, surprises: 1 } })
  check(r.status === 409 && /surprise for them is still to come/.test(r.text) && (await db.query(`SELECT surprise_phone_key FROM group_plan WHERE id = $1`, [hp])).rows[0].surprise_phone_key === hKey, `a surprise still to come: refused, nothing changed (${r.status})`)
  await db.query(`UPDATE group_plan SET on_date = current_date - 3, ends_on = current_date - 3 WHERE id = $1`, [hp])
  const honourMember = (await db.query(`INSERT INTO memory_member (id, group_id, role, honour) VALUES (gen_random_uuid(), $1, 'member', true) RETURNING id`, [hp])).rows[0].id
  const honourItem = await (async () => {
    const key = `memories/${hp}/${randomUUID()}.jpg`
    mkdirSync(dirname(join(UPLOADS, key)), { recursive: true })
    writeFileSync(join(UPLOADS, key), 'not really a photo')
    return (await db.query(`INSERT INTO memory_item (id, group_id, member_id, kind, taken_at, size, type, object_key, client_id) VALUES (gen_random_uuid(), $1, $2, 'photo', now(), 18, 'image/jpeg', $3, $4) RETURNING id, object_key`, [hp, honourMember, key, `gh-${suffix}`])).rows[0]
  })()
  r = await admin('POST', '/api/admin/guests/find', { q: HPHONE })
  check(r.json?.surprises?.[0]?.albumItems === 1 && r.json.surprises[0].live === false, `after the trip: 1 photo of theirs in the album (${r.json?.surprises?.[0]?.albumItems})`)
  r = await admin('POST', '/api/admin/guests/forget', { q: HPHONE, expect: { bookings: 0, signups: 0, plans: 0 } })
  check(r.status === 409 && /changed/.test(r.text), `a search that didn't show the surprise: refused (${r.status})`)
  r = await admin('POST', '/api/admin/guests/forget', { q: HPHONE, expect: { bookings: 0, signups: 0, plans: 0, surprises: 1, albumItems: 1 } })
  const hAfter = (await db.query(`SELECT surprise, surprise_code, surprise_phone_key FROM group_plan WHERE id = $1`, [hp])).rows[0]
  check(r.status === 200 && r.json?.surprises === 1 && r.json?.albumItems === 1 && hAfter.surprise === null && hAfter.surprise_code === null && hAfter.surprise_phone_key === null, `forgotten: the surprise's name, words, link and hash are gone, as when it is turned off (${r.status})`)
  check((await db.query(`SELECT count(*)::int AS n FROM memory_member WHERE id = $1`, [honourMember])).rows[0].n === 0 && (await db.query(`SELECT count(*)::int AS n FROM memory_item WHERE id = $1`, [honourItem.id])).rows[0].n === 0 && !existsSync(join(UPLOADS, honourItem.object_key)), 'their photo in the album is destroyed with its stored copy, and their album keys with them')
  check((await db.query(`SELECT phone FROM group_member WHERE id = $1`, [yaa])).rows[0].phone === '+233240000034', 'the organiser keeps their number')
  r = await admin('POST', '/api/admin/guests/find', { q: HPHONE })
  check(r.status === 200 && r.json?.surprises?.length === 0, 'searching the number again finds no surprise')
  const ha = (await db.query(`SELECT details FROM audit_log WHERE action = 'guest.forgotten' AND details ~ '"surprises":1[,}]' AND created_at >= $1::timestamptz`, [started])).rows
  check(ha.length === 1 && !/240000033|Kojo|Keep Saturday|Water"/.test(ha[0].details), `audited, no number, name or words (${ha.length})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err))
}
finally {
  // The occasion's words first: later checks (axe, llms) read them
  if (restoreWording) await db.query(`UPDATE theme SET content = $2 WHERE id = $1`, [restoreWording.id, restoreWording.content]).catch(e => console.error(e))
  await db.query(`DELETE FROM interest_signup WHERE phone = '+233240000021'`).catch(e => console.error(e))
  // Before their bookings, which they hold
  if (incidentIds.length) {
    await db.query(`DELETE FROM trip_incident_event WHERE incident_id = ANY($1)`, [incidentIds]).catch(e => console.error(e))
    await db.query(`DELETE FROM trip_incident WHERE id = ANY($1)`, [incidentIds]).catch(e => console.error(e))
  }
  if (tripDays) {
    await db.query(`DELETE FROM platform_setting WHERE key = 'rules.trip_days'`).catch(e => console.error(e))
    if (!tripDays.none) await db.query(`INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ('rules.trip_days', $1, $2, $3)`, [JSON.stringify(tripDays.value), tripDays.updated_by, tripDays.updated_at]).catch(e => console.error(e))
  }
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM stay_order WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM affiliate_earning WHERE booking_code = ANY($1)`, [ids]).catch(e => console.error(e))
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (signupTheme) await db.query(`DELETE FROM interest_signup WHERE theme_id = $1 AND (phone IN ('+233240000011', '+233240000019') OR (forgotten_at > now() - interval '30 minutes' AND phone IS NULL AND email IS NULL))`, [signupTheme])
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (groupPlanIds.length) await db.query(`DELETE FROM group_plan WHERE id = ANY($1)`, [groupPlanIds]).catch(e => console.error(e))
  if (twoFactorUser) await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [twoFactorUser])
  for (const id of userIds) {
    await db.query(`DELETE FROM member WHERE user_id = $1`, [id])
    await db.query(`DELETE FROM session WHERE user_id = $1`, [id]).catch(() => {})
    await db.query(`DELETE FROM "user" WHERE id = $1`, [id]).catch(() => {})
  }
  await db.query(`DELETE FROM affiliate WHERE slug = $1`, [`gd-aff-${suffix}`]).catch(() => {})
  await db.query(`DELETE FROM organization WHERE slug = $1`, [`gd-host-${suffix}`]).catch(() => {})
  for (const id of productIds) {
    await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [id])
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [id])
    await db.query(`DELETE FROM product WHERE id = $1`, [id])
  }
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} guest data check(s) failed`)
  process.exit(1)
}
console.log('\nAll guest data checks passed')
