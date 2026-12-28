#!/usr/bin/env node
/**
 * Costs, cash and ad spend in System → Costs and cash (#1091, D432), against a
 * running server and its database:
 *
 * - signed out is 401 and a signed-in non-admin 403 on every route;
 * - amounts are read to the pesewa, a day to come or a line there isn't is
 *   refused and nothing of that save kept; a correction keeps what it was, by
 *   whom; an older page can't undo it; two saves at once leave one live amount; taking one off makes it
 *   missing, not 0;
 * - a CSV is checked without keeping anything, names each line it can't read,
 *   and saves only the ones it can;
 * - what is missing: a month, an account, a channel's days until it is
 *   entered as 0;
 * - the event log says how many were entered, never an amount; the page renders.
 *
 * Usage: NODE_ENV=test node scripts/rule-entries-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD. Puts every entry back.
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
const q = async (text, args = []) => (await db.query(text, args)).rows
const admin = person(H)
const plain = person(H)
const anon = person(H)
const API = '/api/admin/rule-entries'
const other = { email: `entries-check-${randomUUID().slice(0, 8)}@example.com`, password: `Entries-${randomUUID()}` }
let otherId = null
const day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const [y, m] = day(0).split('-').map(Number)
const month = n => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
const page = async () => (await admin('GET', API)).json
const put = (...entries) => admin('PUT', API, { entries })
const cost = (mo, line, amount) => ({ kind: 'cost', day: `${mo}-01`, line, amount })
const spend = (d, line, amount, campaign = '') => ({ kind: 'spend', day: d, line, campaign, amount })
const LINES = ['people', 'scouts', 'marketing', 'tools', 'legal', 'one_offs']
const said = r => r.json?.statusMessage ?? r.status
const live = async () => Number((await q('SELECT count(*) AS n FROM rule_entry WHERE ended_at IS NULL'))[0].n)

await q('CREATE TEMP TABLE entries_before AS SELECT * FROM rule_entry')
const startedAt = (await q('SELECT now() AS t'))[0].t
try {
  await q('DELETE FROM rule_entry')
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  r = await admin('POST', '/api/auth/admin/create-user', { ...other, name: 'Entries Check', role: 'user' })
  otherId = r.json?.user?.id
  await q('UPDATE "user" SET email_verified = true WHERE id = $1', [otherId])
  r = await plain('POST', '/api/auth/sign-in/email', other)
  if (r.status !== 200) throw new Error(`second sign-in returned ${r.status}`)

  console.log('== who may read and enter them')
  const routes = [['GET', API], ['PUT', API, { entries: [cost(month(-1), 'tools', '1')] }], ['POST', `${API}/import`, { kind: 'cost', csv: 'x', save: true }], ['DELETE', `${API}/${randomUUID()}`]]
  const codes = async who => (await Promise.all(routes.map(([me, p, b]) => who(me, p, b)))).map(x => x.status).join(' ')
  const [out, wrong] = [await codes(anon), await codes(plain)]
  check(out === '401 401 401 401', `signed out: ${out}`)
  check(wrong === '403 403 403 403' && await live() === 0, `signed in, no sys-admin: ${wrong}, nothing kept`)

  console.log('== what is typed')
  let p = await page()
  check(p.missing.costs.length === 1 && p.missing.costs[0].month === month(-1) && p.missing.costs[0].lines.length === 6 && p.missing.cash.join() === 'bank,paystack' && p.missing.spend.length === 0, `with nothing entered, last month and both balances are missing (${JSON.stringify(p.missing)})`)
  r = await put(cost(month(-2), 'people', '1,234.50'), cost(month(-2), 'tools', 'GH₵0.07'))
  p = await page()
  check(r.status === 200 && r.json.added === 2 && p.costs.map(x => `${x.line} ${x.amountPesewas}`).join() === 'people 123450,tools 7', `amounts to the pesewa (${p.costs.map(x => `${x.line} ${x.amountPesewas}`)})`)
  check(p.costs[0].by && p.costs[0].how === 'typed' && Math.abs(Date.parse(p.costs[0].enteredAt) - Date.now()) < 120_000, `by whom and when (${p.costs[0].by}, ${p.costs[0].enteredAt})`)
  const before = await live()
  const refused = []
  for (const bad of [cost(month(1), 'tools', '5'), cost(month(-1), 'rent', '5'), cost(month(-1), 'tools', '-5'), cost(month(-1), 'tools', '1.234'), { kind: 'cash', day: day(1), line: 'bank', amount: '5' }, spend(day(-1), 'pat@example.com', '5')]) refused.push((await put(cost(month(-1), 'legal', '9'), bad)).status)
  refused.push((await put(cost(month(-1), 'legal', '9'), cost(month(-1), 'legal', '8'))).status)
  check(refused.every(s => s === 422) && await live() === before, `a month to come, no such line, below 0, too many decimals, tomorrow, no such channel, twice the same: ${refused.join(' ')}, and nothing of those saves kept`)

  console.log('== corrections')
  r = await put(cost(month(-2), 'people', '1300'), cost(month(-2), 'tools', '0.07'))
  p = await page()
  check(r.json.corrected === 1 && r.json.same === 1 && p.costs.find(x => x.line === 'people').amountPesewas === 130_000 && p.ended.length === 1 && p.ended[0].amountPesewas === 123_450, `one corrected, one as it was; what it was is on record (${JSON.stringify(r.json)}, ${p.ended.map(x => x.amountPesewas)})`)
  const tools = p.costs.find(x => x.line === 'tools')
  const seen = { ...cost(month(-2), 'tools', '9'), basedOn: tools.id }
  const [first, second] = [await put(seen), await put({ ...seen, amount: '10' }, cost(month(-2), 'legal', '4'))]
  const gone = await put({ ...cost(month(-2), 'scouts', '4'), basedOn: tools.id })
  p = await page()
  check(first.status === 200 && second.status === 409 && gone.status === 409 && p.costs.find(x => x.line === 'tools').amountPesewas === 900 && !p.costs.some(x => ['legal', 'scouts'].includes(x.line)), `an older page can't undo a correction, or bring back what was taken off (${second.status}: ${said(second)})`)
  await put(cost(month(-2), 'tools', '0.07'))
  const both = await Promise.all(Array.from({ length: 6 }, (_, i) => put({ kind: 'cash', day: day(-1), line: 'bank', amount: String(100 + i) })))
  const banks = (await q(`SELECT count(*) AS n FROM rule_entry WHERE kind = 'cash' AND line = 'bank' AND ended_at IS NULL`))[0].n
  check(both.every(x => x.status === 200) && banks === '1', `six saves of one balance at once leave one (${both.map(x => x.status)}; ${banks})`)
  const bank = (await page()).cash[0]
  r = await admin('DELETE', `${API}/${bank.id}`)
  const twice = await admin('DELETE', `${API}/${bank.id}`)
  p = await page()
  check(r.status === 200 && twice.status === 409 && p.missing.cash.join() === 'bank,paystack' && p.cash.length === 0, `taken off, it is missing again (${r.status}, a second time ${twice.status}: ${said(twice)})`)

  console.log('== a CSV')
  const csv = `month,line,amount\n${month(-1)},people,"2,000.00"\n${month(-1)},rent,5\n${month(-1)},tools,300\nnonsense\n${month(-1)},tools,400\n`
  const was = await live()
  r = await admin('POST', `${API}/import`, { kind: 'cost', csv })
  check(r.status === 200 && r.json.ready === 2 && r.json.saved === null && r.json.refused.map(x => x.line).join() === '3,5,6' && await live() === was, `checked: 2 can be kept, lines 3, 5 and 6 can't, nothing kept (${r.json.refused.map(x => `${x.line}: ${x.why}`).join('; ')})`)
  r = await admin('POST', `${API}/import`, { kind: 'cost', csv, save: true })
  p = await page()
  check(r.json.saved?.added === 2 && p.costs.filter(x => x.day.startsWith(month(-1))).map(x => `${x.line} ${x.amountPesewas} ${x.how}`).join() === 'people 200000 csv,tools 30000 csv', `saved: those two (${JSON.stringify(r.json.saved)})`)

  console.log('== what is missing')
  const lines = p.missing.costs.map(c => `${c.month} ${c.lines.length}`).join()
  check(lines === `${month(-2)} 4,${month(-1)} 4`, `every month since the first, with the lines it lacks (${lines})`)
  await put(...LINES.filter(l => !['people', 'tools'].includes(l)).flatMap(l => [cost(month(-2), l, '0'), cost(month(-1), l, '0')]), { kind: 'cash', day: day(-6), line: 'paystack', amount: '40' }, { kind: 'cash', day: day(0), line: 'bank', amount: '5000' })
  p = await page()
  check(p.missing.cash.join() === 'paystack' && p.missing.cashBeside === day(0), `balances of two days aren't added up: Paystack's is asked for on the bank's day (${p.missing.cashBeside})`)
  await put({ kind: 'cash', day: day(0), line: 'paystack', amount: '0' }, spend(day(-5), 'Instagram', '20', 'Easter 2027'), spend(day(-5), 'instagram', '20', 'summer'), spend(day(-4), 'instagram', '0', 'easter-2027'))
  p = await page()
  check(!p.missing.costs.length && !p.missing.cash.length && p.missing.spend.length === 1 && p.missing.spend[0].campaign === 'summer' && p.missing.spend[0].days.join() === [day(-4), day(-3), day(-2), day(-1)].join(), `0 is an answer; the campaign that wasn't said to stop is asked for, day by day (${JSON.stringify(p.missing)})`)
  await put(spend(day(-4), 'instagram', '5', 'summer'), spend(day(-3), 'instagram', '0'))
  p = await page()
  check(!p.missing.spend.length && p.channels.includes('instagram'), 'a 0 with no campaign stops the channel, and yesterday isn\'t asked for')

  console.log('== the event log and the page')
  const events = await q(`SELECT action, level, facts, change FROM activity_event WHERE action IN ('rules.entries_saved', 'rules.entry_removed') AND at >= $1 ORDER BY at`, [startedAt])
  check(events.length >= 6 && events.every(e => e.level === 'platform' && !e.change && Object.keys(e.facts ?? {}).every(k => k === 'items')) && events.some(e => e.action === 'rules.entry_removed'), `${events.length} events, for 82Brands alone, with how many and no amount`)
  r = await admin('GET', '/admin/82brands/system/costs')
  check(r.status === 200 && r.text.includes('data-missing-none') && r.text.includes(`data-month="${month(-1)}"`), `System → Costs and cash renders (${r.status})`)
  r = await plain('GET', '/admin/82brands/system/costs')
  check(!r.text.includes('data-month='), `and not for anyone else (${r.status})`)
}
finally {
  await q('DELETE FROM rule_entry')
  await q('INSERT INTO rule_entry SELECT * FROM entries_before')
  if (otherId) await q('DELETE FROM "user" WHERE id = $1', [otherId])
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} entries check(s) failed`)
  process.exit(1)
}
console.log('\nAll entries checks passed')
