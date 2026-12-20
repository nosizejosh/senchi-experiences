#!/usr/bin/env node
/**
 * The bounds of companies and credit as settings (#663, D267, D273), against
 * a running server and its database:
 *
 * - the defaults are as built; saving needs two-step sign-in; a bound past
 *   what the database's checks hold (13 months, 61 days) is refused;
 * - after tightening, a company's allowance, a rate card's last day, a
 *   company link with no card and credit terms are each checked against the
 *   new bounds, with the new numbers in the refusal; a company already saved
 *   keeps the allowance it was given; the company page reads the months.
 *
 * Usage: NODE_ENV=test node scripts/company-rules-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Puts the rules
 * back and removes what it made.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, inDays, person, sleep } from './lib/money-test.mjs'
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
const admin = person(H)
const adminEmail = adminEmails.split(',')[0].trim()
const B = '/api/host/senchi'
const accountIds = []
let twoStepWas = null
let was = null
/** The rules are kept 15 seconds in each process (D268) */
const settle = () => sleep(15_500)
const put = (settings, reason = 'Company bounds check') => admin('GET', '/api/admin/rules/companies').then(r => admin('PUT', '/api/admin/rules/companies', { settings, reason, basedOn: r.json.updatedAt }))
/** The day before the same date `months` on: as lastCardDay() in the code, for a first day that has a twin */
const monthsOn = (from, months) => {
  const d = new Date(`${from}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + months)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await db.query(`SELECT two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])).rows[0].two_factor_enabled

  console.log('== the defaults are as built (#663)')
  const C0 = (await admin('GET', '/api/admin/rules/companies')).json
  was = C0?.settings
  check(/saved from now on follow them; those already saved keep theirs/.test(C0?.appliesTo ?? ''), `the review says what a change applies to (${C0?.appliesTo})`)
  check(JSON.stringify(C0?.defaults) === JSON.stringify({ teamMoneyMinPesewas: 100, teamMoneyMaxPesewas: 100_000_000, cardMaxMonths: 12, creditDaysMax: 60, creditLimitMinPesewas: 100, creditLimitMaxPesewas: 100_000_000 }), `GH₵1 to GH₵1,000,000, 12 months, 60 days (${JSON.stringify(C0?.defaults)})`)
  // Made under the defaults: GH₵10 a person, below the bounds about to be set
  r = await admin('POST', `${B}/companies`, { name: `Bounds Check ${randomUUID().slice(0, 6)} Ltd`, defaultAllowancePesewas: 1_000 })
  const early = r.json?.id
  if (early) accountIds.push(early)
  check(r.status === 200 && !!early, `a company with a GH₵10 allowance is saved under the defaults (${r.status})`)

  console.log('== saving needs two-step sign-in; the database\'s numbers are the most')
  const tight = { teamMoneyMinPesewas: 5_000, teamMoneyMaxPesewas: 2_000_000, cardMaxMonths: 6, creditDaysMax: 30, creditLimitMinPesewas: 10_000, creditLimitMaxPesewas: 10_000_000 }
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
  r = await put(tight)
  check(r.status === 403, `refused without two-step sign-in (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  r = await put({ ...tight, cardMaxMonths: 13 })
  check(r.status === 422 && /a whole number from 1 month to 12 months/.test(r.text), `13 months is refused: a card can't pass 365 days in the database (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await put({ ...tight, creditDaysMax: 61 })
  check(r.status === 422 && /from 7 days to 60 days/.test(r.text), `61 days is refused (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await put({ ...tight, creditLimitMinPesewas: 1_000_000, creditLimitMaxPesewas: 1_000_000 })
  check(r.status === 422 && /lowest must be below/.test(r.text), `a lowest at its highest is refused (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await put(tight)
  check(r.status === 200, `tightened (${r.status} ${r.json?.statusMessage ?? ''})`)
  await settle()

  console.log('== each record is checked against the new bounds')
  r = await admin('POST', `${B}/companies`, { name: `Bounds Check ${randomUUID().slice(0, 6)} Ltd`, defaultAllowancePesewas: 1_000 })
  if (r.json?.id) accountIds.push(r.json.id)
  check(r.status === 422 && /An allowance from GH₵50 to GH₵20,000, or nothing/.test(r.text), `a GH₵10 allowance is now refused, in the new numbers (${r.status} ${r.json?.statusMessage ?? ''})`)
  const kept = (await db.query(`SELECT default_allowance_pesewas AS a FROM corporate_account WHERE id = $1`, [early])).rows[0]?.a
  check(kept === 1_000, `the company saved before keeps its GH₵10 (${kept})`)
  r = await admin('GET', `${B}/companies/${early}`)
  check(r.status === 200 && r.json?.bounds?.cardMaxMonths === 6 && r.json.bounds.creditDaysMax === 30, `the company page reads 6 months and 30 days (${JSON.stringify(r.json?.bounds)})`)
  const products = r.json?.products ?? []
  const cruise = products.find(p => p.slug === 'dodi-island-cruise')
  r = await admin('PUT', `${B}/companies/${early}`, { name: r.json?.account?.name, defaultAllowancePesewas: 5_000 })
  check(r.status === 200, `changed to GH₵50, it saves (${r.status} ${r.json?.statusMessage ?? ''})`)

  r = await admin('POST', `${B}/companies/${early}/link`)
  const linkLast = monthsOn(inDays(0), 6)
  check(r.status === 200 && r.json?.expiresOn === linkLast, `a link with no card runs 6 months, to ${linkLast} (${r.status} ${r.json?.expiresOn})`)

  if (!cruise?.floorPesewas) throw new Error('Seed the catalogue first (no dodi-island-cruise with a floor)')
  const card = { validFrom: inDays(0), note: 'Bounds check', prices: [{ productId: cruise.id, unitPricePesewas: cruise.floorPesewas + 1000 }] }
  r = await admin('POST', `${B}/companies/${early}/cards`, { ...card, validTo: monthsOn(inDays(0), 12) })
  check(r.status === 422 && /A card runs 6 months at most/.test(r.text), `a year's card is refused (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', `${B}/companies/${early}/cards`, { ...card, validTo: monthsOn(inDays(0), 6) })
  check(r.status === 200, `a 6-month card saves (${r.status} ${r.json?.statusMessage ?? ''})`)

  r = await admin('PUT', `${B}/companies/${early}/credit`, { credit: { days: 45, limitPesewas: 5_000_000 } })
  check(r.status === 422 && /Net days from 1 to 30 after the trip/.test(r.text), `45 days' credit is refused (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('PUT', `${B}/companies/${early}/credit`, { credit: { days: 30, limitPesewas: 20_000_000 } })
  check(r.status === 422 && /A credit limit from GH₵100 to GH₵100,000/.test(r.text), `a GH₵200,000 limit is refused (${r.status})`)
  r = await admin('PUT', `${B}/companies/${early}/credit`, { credit: { days: 30, limitPesewas: 10_000_000 } })
  check(r.status === 200, `30 days and GH₵100,000 are granted (${r.status} ${r.json?.statusMessage ?? ''})`)

  console.log('== the change is audited with its reason')
  const audit = (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'rules.settings_changed' AND target_id = 'rules.companies' AND details LIKE '%"reason":"Company bounds check"%' AND details LIKE '%cardMaxMonths: 12 months → 6 months%'`)).rows[0].n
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
  for (const a of accountIds) {
    await db.query(`DELETE FROM company_link WHERE account_id = $1`, [a])
    await db.query(`DELETE FROM rate_card_price WHERE rate_card_id IN (SELECT id FROM rate_card WHERE account_id = $1)`, [a])
    await db.query(`DELETE FROM rate_card WHERE account_id = $1`, [a])
    await db.query(`DELETE FROM corporate_account WHERE id = $1`, [a])
  }
  await db.end()
  await settle()
}

console.log(failures.length ? `\n${failures.length} failed` : '\nall company-bounds checks passed')
process.exit(failures.length ? 1 : 0)
