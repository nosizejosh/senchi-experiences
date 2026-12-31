#!/usr/bin/env node
/**
 * The rulebook in System → Rules (#1086, D430), against a running server and
 * its database:
 *
 * - all 39 rules are listed with the plan's limits, at level 1 (the gates at
 *   0), owned by the first admin address; signed out is 401 and a signed-in
 *   non-admin 403, on every route;
 * - a change needs two-step sign-in, a reason, every value inside its bounds
 *   and the version read; level 2 is refused, level 3 isn't; one rule's save
 *   leaves the others alone; the general rules route doesn't reach them;
 * - an owner who stops being a sys-admin gives the rule back and its limits
 *   stay; the history names who, why and what; the event log has it;
 * - the page renders for a sys-admin.
 *
 * Usage: NODE_ENV=test node scripts/rulebook-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD. Puts every rule back.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, person } from './lib/money-test.mjs'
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
const plain = person(H)
const anon = person(H)
const adminEmail = adminEmails.split(',')[0].trim()
const other = { email: `rules-check-${randomUUID().slice(0, 8)}@example.com`, password: `Rules-${randomUUID()}`, name: 'Rules Check Two' }
let otherId = null
let twoStepWas = null
const API = '/api/admin/rulebook'
const one = async id => (await admin('GET', `${API}/${id}`)).json
/** Saves over what is there now; `change` on top of the rule's settings */
const put = async (id, change, more = {}) => {
  const now = await one(id)
  return admin('PUT', `${API}/${id}`, { settings: { ...now.settings, ...change }, reason: 'Rulebook check', basedOn: now.updatedAt, ...more })
}
const said = r => r.json?.statusMessage ?? r.status
const stored = async key => (await db.query('SELECT value FROM platform_setting WHERE key = $1', [key])).rows[0]?.value ?? null
// What was saved before this ran is put back at the end, row for row
const mine = `key ~ '^rules\\.(r[0-9]+(-owner)?|rulebook)$'`
const before = (await db.query(`SELECT key, value, updated_by, updated_at FROM platform_setting WHERE ${mine}`)).rows
const startedAt = (await db.query('SELECT now() AS t')).rows[0].t

try {
  await db.query(`DELETE FROM platform_setting WHERE ${mine}`)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const me = (await db.query('SELECT id, name, two_factor_enabled FROM "user" WHERE email = $1', [adminEmail])).rows[0]
  twoStepWas = me.two_factor_enabled
  r = await admin('POST', '/api/auth/admin/create-user', { email: other.email, password: other.password, name: other.name, role: 'user' })
  otherId = r.json?.user?.id
  if (!otherId) throw new Error(`create-user returned ${r.status}`)
  await db.query('UPDATE "user" SET email_verified = true WHERE id = $1', [otherId])
  r = await plain('POST', '/api/auth/sign-in/email', { email: other.email, password: other.password })
  if (r.status !== 200) throw new Error(`second sign-in returned ${r.status}`)

  console.log('== who may read and change the rules')
  const routes = [['GET', API], ['GET', `${API}/R5`], ['PUT', `${API}/R5`], ['PUT', `${API}/R5/owner`]]
  const codes = async who => (await Promise.all(routes.map(([m, p]) => who(m, p, m === 'PUT' ? {} : undefined)))).map(x => x.status).join(' ')
  const [out, wrong] = [await codes(anon), await codes(plain)]
  check(out === '401 401 401 401', `signed out: ${out}`)
  check(wrong === '403 403 403 403', `signed in, no sys-admin: ${wrong}`)

  console.log('== the list is the plan\'s')
  const book = (await admin('GET', API)).json
  const at = id => book.rules.find(x => x.id === id)
  check(book.rules.length === 39 && new Set(book.rules.map(x => x.id)).size === 39, `39 rules (${book.rules.length})`)
  check(at('R1').limits.map(l => l.value).join() === '20%,18%' && at('R5').limits.map(l => l.value).join() === '1.50%,5%' && at('R4').limits[0].value === 'GH₵750,000', `R1, R4 and R5 as seeded (${at('R1').limits.map(l => l.value)}; ${at('R5').limits.map(l => l.value)})`)
  check(at('R10').limits[0].value === 'Not set', `R10 has no budget yet: ${at('R10').limits[0].value}`)
  check(book.rules.every(x => x.levels.every(l => l.now === (x.id === 'R30' ? 0 : 1))), 'every level starts at 1, the gates at 0')
  check(book.rules.every(x => x.owner === me.name), `all owned by the first admin address (${[...new Set(book.rules.map(x => x.owner))]})`)
  check(at('R17').state === 'blocked' && at('R9').state === 'unbuilt' && at('R32').state === 'built' && at('R35').state === 'part' && at('R5').state === 'part' && at('R7').state === 'measured' && at('R22').state === 'measured' && at('R24').state === 'pending', 'R17 blocked in code, R9 not enforced, R32 built, R35 and R5 part built, R7 and R22 measured, R24 pending')
  const cap = (await admin('GET', '/api/admin/concierge')).json?.settings?.capCedis ?? 500
  check(at('R14').kept[0]?.value.startsWith('24 hours') && at('R18').kept[0]?.value.startsWith('4 hours') && at('R32').kept[1]?.value === 'GH₵100' && at('R32').kept[2]?.value === 'Sales GH₵50, Supply GH₵200, Trip days GH₵200, Growth GH₵200, Finance GH₵200' && at('R33').kept[0]?.value.startsWith('95 in 100') && at('R29').kept[0]?.value === '1 day after the trip', `limits kept elsewhere are their own pages' (${['R14', 'R18', 'R32', 'R29'].map(i => at(i).kept.at(-1)?.value)})`)
  check(at('R32').kept[0]?.value === `GH₵${Number(cap).toLocaleString('en-GB')}`, `the concierge's cap is its own page's (${at('R32').kept[0]?.value})`)
  r = await admin('GET', `${API}/R${90 + 9}`)
  check(r.status === 404, `a rule that isn't there (${r.status})`)

  console.log('== a change needs two-step sign-in, a reason, bounds and the version read')
  await db.query('UPDATE "user" SET two_factor_enabled = false WHERE id = $1', [me.id])
  r = await put('R7', { maxPercent: 25 })
  check(r.status === 403 && await stored('rules.r7') === null, `without two-step sign-in: ${r.status}, nothing kept`)
  r = await admin('PUT', `${API}/R7/owner`, { owner: me.id, reason: 'Rulebook check', basedOn: null })
  check(r.status === 403, `nor an owner: ${r.status}`)
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE id = $1', [me.id])
  r = await put('R7', { maxPercent: 25 }, { reason: ' ' })
  check(r.status === 400, `no reason: ${r.status}`)
  r = await put('R7', { maxPercent: 101 })
  check(r.status === 422, `out of bounds: ${said(r)}`)
  r = await put('R1', { minPercent: 15 })
  check(r.status === 422 && /floor/.test(said(r)), `limits that don't fit together: ${said(r)}`)
  check(await stored('rules.r7') === null && await stored('rules.r1') === null, 'nothing refused was kept')
  r = await put('R7', { maxPercent: 25 })
  check(r.status === 200 && (await stored('rules.r7'))?.maxPercent === 25, `saved: ${r.status}`)
  r = await admin('PUT', `${API}/R7`, { settings: { maxPercent: 30, level: 1 }, reason: 'Rulebook check', basedOn: null })
  check(r.status === 409 && (await one('R7')).settings.maxPercent === 25, `over someone else's save: ${said(r)}`)
  const after = (await admin('GET', API)).json
  check(after.rules.filter(x => JSON.stringify(x.limits) !== JSON.stringify(at(x.id).limits)).map(x => x.id).join() === 'R7', 'only R7 changed')
  r = await admin('GET', '/api/admin/rules/R7')
  check(r.status === 404, `the general rules route doesn't reach it (${r.status})`)
  r = await put('R17', {})
  check(r.status === 409, `a block with no number: ${said(r)}`)

  console.log('== levels')
  r = await put('R5', { level: 2 })
  check(r.status === 409 && /after 20 responses accepted unchanged\. It has 0/.test(said(r)) && await stored('rules.r5') === null, `level 2: ${said(r)}`)
  r = await put('R5', { level: 3 })
  check(r.status === 200, `level 3 asks nothing first (${r.status})`)
  r = await put('rulebook', { acceptedFirst: 10 })
  check(r.status === 200, `what level 2 asks first is a setting (${r.status})`)
  r = await put('R5', { level: 2 })
  check(r.status === 409 && /after 10 responses/.test(said(r)), `and is followed at once: ${said(r)}`)

  console.log('== owners')
  const owner = async (id, who) => admin('PUT', `${API}/${id}/owner`, { owner: who, reason: 'Rulebook check owner', basedOn: (await one(id)).owner.updatedAt })
  r = await owner('R7', otherId)
  check(r.status === 422, `someone who isn't a sys-admin can't own one: ${r.status}`)
  await db.query(`UPDATE "user" SET role = 'sys-admin' WHERE id = $1`, [otherId])
  r = await owner('R7', otherId)
  let r7 = await one('R7')
  check(r.status === 200 && r7.rule.owner === other.name && r7.settings.maxPercent === 25, `another sys-admin can (${r7.rule.owner})`)
  await db.query(`UPDATE "user" SET role = 'user' WHERE id = $1`, [otherId])
  r7 = await one('R7')
  check(r7.rule.owner === me.name && r7.owner.lapsed === other.name && r7.settings.maxPercent === 25, `when they stop being one it is ${r7.rule.owner}'s, says who had it (${r7.owner.lapsed}), and its limit stays (${r7.settings.maxPercent})`)
  r = await owner('R7', otherId)
  check(r.status === 422, `and they can't be chosen again: ${r.status}`)
  r = await owner('R7', 'platform-owner')
  r7 = await one('R7')
  check(r.status === 200 && r7.owner.lapsed === null, `it can be kept with the platform's owner for good (${r.status})`)
  const mineNow = r7.history.filter(h => new Date(h.at) >= startedAt)
  const lines = mineNow.map(h => h.changes.map(c => `${c.before} → ${c.after}`)).join('; ')
  check(lines === `${other.name} → ${me.name} (the platform's owner); ${me.name} (the platform's owner) → ${other.name}; 20% → 25%` && mineNow.every(h => h.by === me.name) && mineNow[2].reason === 'Rulebook check', `the history has all three, newest first (${lines})`)

  console.log('== a limit nobody has chosen')
  await put('R10', { budgetCedis: 500 })
  r = await put('R10', { budgetCedis: 0 })
  const r10 = (await one('R10')).history.filter(h => new Date(h.at) >= startedAt).map(h => h.changes.map(c => `${c.before} → ${c.after}`)).join('; ')
  check(r10 === 'GH₵500 → Not set; Not set → GH₵500', `the history says Not set, never GH₵0 (${r10})`)
  const events = (await db.query(`SELECT subject_id, change FROM activity_event WHERE action = 'rules.settings_changed' AND at >= $1 ORDER BY at`, [startedAt])).rows
  const saves = events.map(x => x.subject_id)
  check(saves.join() === 'rules.r7,rules.r5,rules.rulebook,rules.r7-owner,rules.r7-owner,rules.r10,rules.r10', `the event log says which rule each save was (${saves.map(String).join(', ')})`)
  check(events[1].change?.[0]?.before === 1 && events[1].change?.[0]?.after === 3, `and what a level was and is (${JSON.stringify(events[1].change)})`)

  console.log('== the page')
  r = await admin('GET', '/admin/82brands/system/rules')
  check(r.status === 200 && (r.text.match(/data-rule="R\d+"/g) ?? []).length === 39 && r.text.includes('Not enforced yet'), `System → Rules renders all of them (${r.status})`)
  r = await plain('GET', '/admin/82brands/system/rules')
  check(!/data-rule="R1"/.test(r.text), `and not for anyone else (${r.status})`)
}
finally {
  await db.query(`DELETE FROM setting_change WHERE ${mine} AND created_at >= $1`, [startedAt])
  await db.query(`DELETE FROM platform_setting WHERE ${mine}`)
  for (const b of before) await db.query('INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, $4)', [b.key, JSON.stringify(b.value), b.updated_by, b.updated_at])
  if (twoStepWas !== null) await db.query('UPDATE "user" SET two_factor_enabled = $1 WHERE email = $2', [twoStepWas, adminEmail])
  if (otherId) await db.query('DELETE FROM "user" WHERE id = $1', [otherId])
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} rulebook check(s) failed`)
  process.exit(1)
}
console.log('\nAll rulebook checks passed')
