#!/usr/bin/env node
/**
 * The bounds of companies and credit as settings (#663, D267, D273), against
 * a running server and its database:
 *
 * - the defaults are as built; saving needs two-step sign-in; a bound past
 *   what the database's checks hold (13 months, 61 days) is refused;
 * - after tightening, a new allowance, a rate card's new dates, a company
 *   link with no card, credit terms and a team trip's new budget are each
 *   checked against the new bounds, with the new numbers in the refusal;
 * - what was granted before is kept through other changes: a company's
 *   allowance while its TIN changes, a year's card while its note changes, a
 *   team budget saved again unchanged; the company page reads the bounds.
 *
 * Usage: NODE_ENV=test node scripts/company-rules-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Puts the rules
 * back and removes what it made.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, inDays, person, sleep, withTwoStep } from './lib/money-test.mjs'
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
const admin = person(H)
const adminEmail = adminEmails.split(',')[0].trim()
const B = '/api/host/senchi'
const SLUG = `test-bounds-boat-${randomUUID().slice(0, 6)}`
let productId = null
const groups = new Set()
const accountIds = []
let twoStepWas = null
let was = null
/** The rules are kept 15 seconds in each process (D268) */
const settle = () => sleep(15_500)
const put = (settings, reason = 'Company bounds check') => admin('GET', '/api/admin/rules/companies').then(r => admin('PUT', '/api/admin/rules/companies', { settings, reason, basedOn: r.json.updatedAt }))
/** The day before the same date `months` on; a first day with no twin that month runs to the month's last day (D273) */
const monthsOn = (from, months) => {
  const [y, m, day] = from.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + months, day))
  if (d.getUTCMonth() !== ((m - 1 + months) % 12 + 12) % 12) d.setUTCDate(0)
  else d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Bounds check boat', 'per_person', 30000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, SLUG])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 20, current_date)`, [host, productId])
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await db.query(`SELECT two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])).rows[0].two_factor_enabled

  console.log('== the defaults are as built (#663)')
  const C0 = (await admin('GET', '/api/admin/rules/companies')).json
  was = C0?.settings
  check(/saved from now on follow them; those already saved keep theirs/.test(C0?.appliesTo ?? ''), `the review says what a change applies to (${C0?.appliesTo})`)
  check(JSON.stringify(C0?.defaults) === JSON.stringify({ teamMoneyMinPesewas: 100, teamMoneyMaxPesewas: 100_000_000, cardMaxMonths: 12, creditDaysMax: 60, creditLimitMinPesewas: 100, creditLimitMaxPesewas: 100_000_000, cancelCharge: 'by_hand', bankShares: 'on' }), `GH₵1 to GH₵1,000,000, 12 months, 60 days (${JSON.stringify(C0?.defaults)})`)
  // Granted under the defaults, below or beyond the bounds about to be set: a GH₵10 allowance, a year's card, a GH₵10 team budget
  const earlyName = `Bounds Check ${randomUUID().slice(0, 6)} Ltd`
  r = await admin('POST', `${B}/companies`, { name: earlyName, defaultAllowancePesewas: 1_000 })
  const early = r.json?.id
  if (early) accountIds.push(early)
  check(r.status === 200 && !!early, `a company with a GH₵10 allowance is saved under the defaults (${r.status})`)
  const cruise = ((await admin('GET', `${B}/companies/${early}`)).json?.products ?? []).find(p => p.slug === 'dodi-island-cruise')
  if (!cruise?.floorPesewas) throw new Error('Seed the catalogue first (no dodi-island-cruise with a floor)')
  const card = { validFrom: inDays(0), note: 'Bounds check', reason: 'Company bounds check', prices: [{ productId: cruise.id, priceBasis: cruise.priceBasis, unitPricePesewas: cruise.floorPesewas + 1000 }] }
  r = await withTwoStep(db, adminEmail, () => admin('POST', `${B}/companies/${early}/cards`, { ...card, validTo: monthsOn(inDays(0), 12) }))
  const yearCard = r.json?.id
  check(r.status === 200 && !!yearCard, `a year's card is saved under the defaults, to ${monthsOn(inDays(0), 12)} (${r.status} ${r.json?.statusMessage ?? ''})`)
  const plan = { theme: 'anniversary-or-birthday', name: 'Bounds check', date: inDays(30), guests: 2, stops: [{ product: SLUG, label: 'Bounds check boat' }] }
  r = await admin('POST', '/api/groups', { plan, firstName: 'Abena', phone: '+447700900481' }, '10.88.1.1')
  const team = r.json
  if (team?.code) groups.add(team.code)
  const budget = body => admin('POST', `/api/groups/${team?.code}/split`, { do: 'budget', company: 'Bounds Check Co', ...body }, '10.88.1.2', { 'x-group-member': team?.token ?? '' })
  r = await budget({ perPersonPesewas: 1_000 })
  check(team?.code && r.status === 200, `a team budget of GH₵10 a person is saved under the defaults (${r.status} ${r.json?.statusMessage ?? ''})`)

  console.log('== saving needs two-step sign-in; the database\'s numbers are the most')
  const tight = { teamMoneyMinPesewas: 5_000, teamMoneyMaxPesewas: 2_000_000, cardMaxMonths: 6, creditDaysMax: 30, creditLimitMinPesewas: 10_000, creditLimitMaxPesewas: 10_000_000, cancelCharge: 'by_hand', bankShares: 'on' }
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
  r = await put(tight)
  check(r.status === 403, `refused without two-step sign-in (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  r = await put({ ...tight, cardMaxMonths: 25 })
  check(r.status === 422 && /a whole number from 1 month to 24 months/.test(r.text), `25 months is refused: a card can't pass 730 days in the database (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await put({ ...tight, creditDaysMax: 121 })
  check(r.status === 422 && /from 7 days to 120 days/.test(r.text), `121 days is refused (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await put({ ...tight, creditLimitMinPesewas: 1_000_000, creditLimitMaxPesewas: 1_000_000 })
  check(r.status === 422 && /lowest must be below/.test(r.text), `a lowest at its highest is refused (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await put(tight)
  check(r.status === 200, `tightened (${r.status} ${r.json?.statusMessage ?? ''})`)
  await settle()

  console.log('== new amounts and dates are checked against the new bounds')
  r = await admin('POST', `${B}/companies`, { name: `Bounds Check ${randomUUID().slice(0, 6)} Ltd`, defaultAllowancePesewas: 1_000 })
  if (r.json?.id) accountIds.push(r.json.id)
  check(r.status === 422 && /An allowance from GH₵50 to GH₵20,000, or nothing/.test(r.text), `a new company's GH₵10 allowance is refused, in the new numbers (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', `${B}/companies`, { name: `Bounds Check ${randomUUID().slice(0, 6)} Ltd`, defaultAllowancePesewas: 5_000 })
  const later = r.json?.id
  if (later) accountIds.push(later)
  check(r.status === 200 && !!later, `GH₵50 saves (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('GET', `${B}/companies/${later}`)
  check(r.status === 200 && r.json?.bounds?.cardMaxMonths === 6 && r.json.bounds.creditDaysMax === 30, `the company page reads 6 months and 30 days (${JSON.stringify(r.json?.bounds)})`)
  r = await admin('POST', `${B}/companies/${later}/link`)
  const linkLast = monthsOn(inDays(0), 6)
  check(r.status === 200 && r.json?.expiresOn === linkLast, `a link with no card runs 6 months, to ${linkLast} (${r.status} ${r.json?.expiresOn})`)
  r = await admin('POST', `${B}/companies/${later}/cards`, { ...card, validTo: monthsOn(inDays(0), 12) })
  check(r.status === 422 && /A card runs 6 months at most/.test(r.text), `a new year's card is refused (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', `${B}/companies/${later}/cards`, { ...card, validTo: monthsOn(inDays(0), 6) })
  check(r.status === 200, `a 6-month card saves (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('PUT', `${B}/companies/${later}/credit`, { credit: { days: 45, limitPesewas: 5_000_000 } })
  check(r.status === 422 && /Net days from 1 to 30 after the trip/.test(r.text), `45 days' credit is refused (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('PUT', `${B}/companies/${later}/credit`, { credit: { days: 30, limitPesewas: 20_000_000 } })
  check(r.status === 422 && /A credit limit from GH₵100 to GH₵100,000/.test(r.text), `a GH₵200,000 limit is refused (${r.status})`)
  r = await admin('PUT', `${B}/companies/${later}/credit`, { credit: { days: 30, limitPesewas: 10_000_000 } })
  check(r.status === 200, `30 days and GH₵100,000 are granted (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await budget({ perPersonPesewas: 1_500 })
  check(r.status === 400 && /The amount has to be from GH₵50 to GH₵20,000\./.test(r.text), `a new team budget of GH₵15 is refused (${r.status} ${r.json?.statusMessage ?? ''})`)

  console.log('== what was granted before is kept through other changes')
  r = await admin('PUT', `${B}/companies/${early}`, { name: earlyName, tin: 'C0012345678', defaultAllowancePesewas: 1_000 })
  check(r.status === 200, `the company with GH₵10 saves a new TIN, its allowance unchanged (${r.status} ${r.json?.statusMessage ?? ''})`)
  const kept = (await db.query(`SELECT default_allowance_pesewas AS a FROM corporate_account WHERE id = $1`, [early])).rows[0]?.a
  check(kept === 1_000, `and keeps its GH₵10 (${kept})`)
  r = await admin('PUT', `${B}/companies/${early}`, { name: earlyName, tin: 'C0012345678', defaultAllowancePesewas: 2_000 })
  check(r.status === 422 && /An allowance from GH₵50 to GH₵20,000, or nothing/.test(r.text), `a new allowance of GH₵20 is refused (${r.status})`)
  r = await admin('PUT', `${B}/companies/${early}/cards/${yearCard}`, { ...card, validTo: monthsOn(inDays(0), 12), note: 'Bounds check: a new note' })
  check(r.status === 200, `the year's card takes a new note, its dates unchanged (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('PUT', `${B}/companies/${early}/cards/${yearCard}`, { ...card, validTo: monthsOn(inDays(-1), 12) })
  check(r.status === 422 && /A card runs 6 months at most/.test(r.text), `new dates for it follow the 6 months (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await budget({ perPersonPesewas: 1_000 })
  check(r.status === 200, `the team budget saved again at GH₵10 is kept (${r.status} ${r.json?.statusMessage ?? ''})`)

  console.log('== raised past the numbers as built, to the database\'s own (#687)')
  const most = { teamMoneyMinPesewas: 100, teamMoneyMaxPesewas: 1_000_000_000, cardMaxMonths: 24, creditDaysMax: 120, creditLimitMinPesewas: 100, creditLimitMaxPesewas: 1_000_000_000, cancelCharge: 'by_hand', bankShares: 'on' }
  r = await put(most, 'Company bounds check: raised')
  check(r.status === 200, `raised to GH₵10,000,000, 24 months and 120 days (${r.status} ${r.json?.statusMessage ?? ''})`)
  await settle()
  const bigName = `Bounds Check ${randomUUID().slice(0, 6)} Ltd`
  r = await admin('POST', `${B}/companies`, { name: bigName, defaultAllowancePesewas: 1_000_000_000 })
  const big = r.json?.id
  if (big) accountIds.push(big)
  check(r.status === 200 && !!big, `a GH₵10,000,000 allowance saves, so the database takes it (${r.status} ${r.json?.statusMessage ?? ''})`)
  // From 1 March 2027 over the leap day's year: the longest a 24-month card can be, 730 days
  r = await admin('POST', `${B}/companies/${big}/cards`, { ...card, validFrom: '2027-03-01', validTo: '2029-02-28' })
  const longCard = r.json?.id
  check(r.status === 200 && !!longCard, `a two-year card saves (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('PUT', `${B}/companies/${big}/credit`, { credit: { days: 120, limitPesewas: 1_000_000_000 } })
  check(r.status === 200, `120 days and GH₵10,000,000 of credit are granted (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await budget({ perPersonPesewas: 200_000_000 })
  check(r.status === 200, `a team budget of GH₵2,000,000 a person saves (${r.status} ${r.json?.statusMessage ?? ''})`)

  console.log('== lowered again: what was granted above the numbers as built is kept')
  r = await put(was, 'Company bounds check: back to the start')
  await settle()
  r = await admin('PUT', `${B}/companies/${big}`, { name: bigName, tin: 'C0012345679', defaultAllowancePesewas: 1_000_000_000 })
  check(r.status === 200, `the company saves a new TIN, its GH₵10,000,000 unchanged (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('PUT', `${B}/companies/${big}/cards/${longCard}`, { ...card, validFrom: '2027-03-01', validTo: '2029-02-28', note: 'Bounds check: two years' })
  check(r.status === 200, `the two-year card takes a new note (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await budget({ perPersonPesewas: 200_000_000 })
  check(r.status === 200, `the team budget saved again unchanged is kept (${r.status} ${r.json?.statusMessage ?? ''})`)
  const terms = (await db.query('SELECT credit_days, credit_limit_pesewas FROM corporate_account WHERE id = $1', [big])).rows[0]
  check(terms?.credit_days === 120 && terms?.credit_limit_pesewas === 1_000_000_000, `its credit stands at 120 days and GH₵10,000,000 (${JSON.stringify(terms)})`)
  r = await admin('PUT', `${B}/companies/${big}/credit`, { credit: { days: 90, limitPesewas: 1_000_000 } })
  check(r.status === 422 && /Net days from 1 to 60/.test(r.text), `new terms of 90 days are refused (${r.status})`)

  console.log('== the change is audited with its reason')
  const audit = (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'rules.settings_changed' AND target_id = 'rules.companies' AND details LIKE '%"reason":"Company bounds check"%' AND details LIKE '%"cardMaxMonths"%'`)).rows[0].n
  check(audit >= 1, `audited (${audit})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  if (was) {
    const now = await admin('GET', '/api/admin/rules/companies').catch(() => null)
    if (now?.json && JSON.stringify(now.json.settings) !== JSON.stringify(was)) {
      await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
      await put(was, 'Company bounds check: put back').catch(() => {})
    }
  }
  if (twoStepWas !== null) await db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmail, twoStepWas])
  if (groups.size) await db.query('DELETE FROM group_plan WHERE code = ANY($1)', [[...groups]])
  if (productId) {
    await db.query(`DELETE FROM hold WHERE slot_id IN (SELECT id FROM slot WHERE product_id = $1)`, [productId])
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  for (const a of accountIds) {
    await db.query(`DELETE FROM company_link WHERE account_id = $1`, [a])
    await db.query(`DELETE FROM rate_card_price WHERE rate_card_id IN (SELECT id FROM rate_card WHERE account_id = $1)`, [a])
    await db.query(`DELETE FROM rate_card WHERE account_id = $1`, [a])
    await db.query(`DELETE FROM setting_change WHERE key = $1`, [`company.prices@${a}`])
    await db.query(`DELETE FROM corporate_account WHERE id = $1`, [a])
  }
  await db.end()
  await settle()
}

console.log(failures.length ? `\n${failures.length} failed` : '\nall company-bounds checks passed')
process.exit(failures.length ? 1 : 0)
