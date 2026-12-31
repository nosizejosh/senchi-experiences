#!/usr/bin/env node
/**
 * Channel cost (#1097, D501, D502), against a running server, its database and
 * a stand-in Meta on port 4022:
 *
 * - signed out is 401 and a signed-in non-admin 403 on every route;
 * - off, no campaign is logged, Meta is asked nothing, and no rule is tested;
 * - R9: a product with four ratings can't be logged, a left-out one doesn't
 *   count, the refusal is in the event log; with five it can;
 * - the limit is a quarter of what the product's own bookings leave us, and
 *   moves when they do; a day nobody entered is never 0;
 * - over for seven days with no ad set: a task whatever the rule's level, and
 *   nothing is asked of Meta;
 * - Meta's spend: dollars at our own rate, a day it leaves out is 0 only for an
 *   ad set it shows us, what a person typed stands, a refusal keeps what was
 *   read and says why in our words;
 * - level 2 pauses that ad set and no other, by itself, once, and tells; the
 *   undo needs two-step sign-in and turns it on; one Meta didn't pause is said
 *   to have failed; with Meta refusing it is a task;
 * - the token is in no answer, page, log or table.
 *
 * Usage: NODE_ENV=test node scripts/channel-cost-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD,
 * the catalogue seeds, and the server started with NUXT_META_ADS_API_BASE=http://localhost:4022
 * and made-up NUXT_META_ADS_TOKEN and NUXT_META_ADS_ACCOUNT_ID, as smoke.yml does. A server
 * without the token is checked on typed spend alone. Puts everything back.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { checker, person, waitFor, withTwoStep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_META_ADS_TOKEN: TOKEN = '', NUXT_META_ADS_ACCOUNT_ID: ACCOUNT_SET = '' } = process.env
const ACCOUNT = ACCOUNT_SET.replace(/^act_/, '')
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (text, args = []) => (await db.query(text, args)).rows
const one = async (text, args = []) => (await q(text, args))[0]
const [admin, plain, anon] = [person(H), person(H), person(H)]
const adminEmail = adminEmails.split(',')[0].trim()
const s = randomUUID().slice(0, 6)
const other = { email: `channel-cost-check-${s}@example.com`, password: `ChannelCost-${randomUUID()}` }
const API = '/api/admin/channel-cost'
const day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const said = r => r.json?.statusMessage ?? r.status
const startedAt = (await one('SELECT now() AS t')).t
const MINE = `key ~ '^rules\\.(r8|r9|rulebook|playbooks|channel-cost)$'`
const org = (await one('SELECT id FROM organization WHERE is_platform'))?.id
const deal = await one(`SELECT s.id, s.host_organization_id AS host, s.partner_organization_id AS partner FROM partnership s JOIN organization o ON o.id = s.partner_organization_id JOIN organization h ON h.id = s.host_organization_id WHERE o.slug = 'dodi-world' AND h.slug = 'senchi'`)
if (!org || !deal) throw new Error('Seed the catalogue first')
const made = { user: null, products: [], bookings: [] }
const before = { settings: await q(`SELECT key, value, updated_by, updated_at FROM platform_setting WHERE ${MINE}`) }
for (const t of ['rule_measure', 'rule_entry', 'ad_campaign', 'ad_spend']) await q(`CREATE TEMP TABLE before_${t} AS SELECT * FROM ${t}`)

/**
 * Meta as its reference has it: an ad set's fields, a list by pages, insights
 * by day with none for a day without spend, and `{ success: true }` for a change.
 * https://developers.facebook.com/docs/marketing-api/reference/ad-campaign
 * https://developers.facebook.com/docs/marketing-api/insights
 */
const [RUNS, QUIET, THEIRS] = ['23850000000000001', '23850000000000002', '23850000000000003']
const meta = { asked: [], refuse: null, deaf: false, hidden: false, currency: 'USD', sets: new Map([[RUNS, { name: 'Check cruise, Accra couples', status: 'ACTIVE', account_id: ACCOUNT, spend: {} }], [QUIET, { name: 'Check other', status: 'ACTIVE', account_id: ACCOUNT, spend: {} }], [THEIRS, { name: 'Somebody else', status: 'ACTIVE', account_id: '999999999', spend: {} }]]) }
const standIn = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', () => {
    const u = new URL(req.url, 'http://localhost')
    meta.asked.push({ method: req.method, path: u.pathname, url: req.url, body })
    const send = (code, json) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)) }
    const error = (code, message) => send(400, { error: { message, type: 'OAuthException', code, fbtrace_id: 'x' } })
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return error(190, 'Invalid OAuth access token.')
    if (meta.refuse) return error(meta.refuse, `Refused, and the token was ${TOKEN}`)
    const [, , id, edge] = u.pathname.split('/')
    const shown = ([k, x]) => ({ id: k, name: x.name, status: x.status, effective_status: x.effective ?? x.status, account_id: x.account_id })
    if (id === `act_${ACCOUNT}` && !edge) return send(200, { currency: meta.currency, id })
    if (id === `act_${ACCOUNT}` && edge === 'adsets') {
      const all = [...meta.sets].filter(([, x]) => x.account_id === ACCOUNT)
      const at = Number(u.searchParams.get('after') ?? 0)
      // One to a page, so the second is only found by its cursor
      return send(200, { data: all.slice(at, at + 1).map(shown), paging: { cursors: { before: String(at), after: String(at + 1) }, ...(at + 1 < all.length ? { next: `http://localhost:4022${u.pathname}?access_token=${TOKEN}` } : {}) } })
    }
    const x = meta.sets.get(id)
    if (!x || (meta.hidden && !edge)) return error(100, 'Unsupported get request.')
    if (edge === 'insights') {
      const { since, until } = JSON.parse(u.searchParams.get('time_range'))
      if (u.searchParams.get('time_increment') !== '1') return error(100, 'Invalid parameter')
      return send(200, { data: meta.hidden ? [] : Object.entries(x.spend).filter(([d]) => d >= since && d <= until).map(([d, spend]) => ({ adset_id: id, spend, date_start: d, date_stop: d })), paging: { cursors: { before: 'a', after: 'b' } } })
    }
    if (req.method === 'POST') {
      if (!meta.deaf) x.status = new URLSearchParams(body).get('status')
      return send(200, { success: true })
    }
    return send(200, shown([id, x]))
  })
})
const posts = () => meta.asked.filter(a => a.method === 'POST')

/** A booking a guest paid for, as the app leaves one: what it leaves us is its price less the partner's */
let nth = 0
async function booking({ product, on, net = 60_000, source = null, campaign = null }) {
  const [id, payer] = [randomUUID(), randomUUID()]
  const code = `CCK-${s.toUpperCase().replace(/[01IOL]/g, 'X').slice(0, 4)}${'ABCDEFGHJK'[Math.floor(nth / 10)]}${'ABCDEFGHJK'[nth++ % 10]}`
  made.bookings.push(id)
  await q(`INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, total_pesewas, contact_name, contact_phone, terms_accepted_at, source, campaign, created_at) VALUES ($1, $2, $3, gen_random_uuid(), 'x', 'lake-day-out', 'paid', $4, 2, 100000, 'Channel cost guest', '+233200002222', now(), $5, $6, now())`, [id, deal.host, code, day(30), source, campaign])
  await q('INSERT INTO booking_payer (id, organization_id, booking_id, number, is_organiser) VALUES ($1, $2, $3, 1, true)', [payer, deal.host, id])
  await q(`INSERT INTO booking_line (id, organization_id, booking_id, product_id, supplier_organization_id, product_slug, label, booking_mode, sort_order, on_date, status, units, unit_price_pesewas, amount_pesewas, unit_net_pesewas) VALUES (gen_random_uuid(), $1, $2, $3, $4, 'x', 'x', 'on_request', 0, $5, 'accepted', 1, 100000, 100000, $6)`, [deal.host, id, product, deal.partner, day(30), net])
  await q(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paid_at, method) VALUES (gen_random_uuid(), $1, $2, $3, 'full', 1, $4, 100000, 'success', $5, 'paystack')`, [deal.host, id, payer, `${code}-1`, `${on}T10:00:00Z`])
  return id
}
const rate = (b, product, off = false) => q(`INSERT INTO trip_rating (id, organization_id, booking_id, product_id, stars, left_out_at, left_out_reason) VALUES (gen_random_uuid(), $1, $2, $3, 5, $4, $5)`, [deal.host, b, product, off ? new Date() : null, off ? 'A test booking' : null])
const setting = (key, value) => q('INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()', [key, JSON.stringify(value)])
const jobDone = async (id) => {
  const state = await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [id]))?.state, x => ['completed', 'failed', 'cancelled'].includes(x), { ceilingMs: 120_000 })
  if (state !== 'completed') throw new Error(`a job ended as ${state}`)
}
const ask = async (path, body = {}) => {
  const r = await admin('POST', path, body)
  if (r.status !== 202) throw new Error(`${path} returned ${r.status} ${r.text.slice(0, 200)}`)
  await jobDone(r.json.job)
}
const measure = () => ask('/api/admin/measures', { from: day(-1), to: day(-1) })
const look = () => ask('/api/admin/playbooks/look')
const read = () => ask(`${API}/read`)
const over = async id => one(`SELECT value, why FROM rule_measure WHERE measure = 'cost_to_win' AND day = $1 AND part = $2`, [day(-1), `over:${id}`])
const runs = id => q(`SELECT * FROM rule_run WHERE playbook = 'cost-pause' AND subject = $1 ORDER BY created_at`, [`campaign:${id}`])
const run = async id => (await runs(id)).at(-1)
/** As if the breach had never been seen */
const forget = async (id) => { await q('DELETE FROM approval WHERE run_id IN (SELECT id FROM rule_run WHERE subject = $1)', [`campaign:${id}`]); await q('DELETE FROM rule_run WHERE subject = $1', [`campaign:${id}`]) }
const answer = (r, what, body = {}) => admin('POST', `/api/admin/playbooks/runs/${r.id}/${what}`, body)
const page = async () => (await admin('GET', API)).json
const of = async campaign => (await page()).running.find(c => c.campaign === campaign)
const log = o => admin('POST', `${API}/campaigns`, { channel: 'tiktok', campaign: 'easter', productId: made.products[0], startedOn: day(-9), adSetId: null, ...o })
const spend = (campaign, channel, days, amount) => admin('PUT', '/api/admin/rule-entries', { entries: days.map(d => ({ kind: 'spend', day: day(d), line: channel, campaign, amount })) })
const twoStep = on => q('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, on])
const level = async n => setting('rules.r8', { ...(await admin('GET', '/api/admin/rulebook/R8')).json.settings, level: n })
const NINE = [-9, -8, -7, -6, -5, -4, -3, -2, -1]

async function work() {
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  for (const t of ['ad_spend', 'ad_campaign', 'rule_entry']) await q(`DELETE FROM ${t}`)
  for (const [i, name] of ['Check cruise', 'Check canoe'].entries()) made.products.push((await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, guest_price_pesewas, net_rate_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', 50000, 30000, 'on_request', 'published', true, true, current_date) RETURNING id`, [deal.host, deal.partner, deal.id, `cc-check-${i}-${s}`, name])).id)
  const [cruise, canoe] = made.products
  for (let i = 0; i < 5; i++) await booking({ product: cruise, on: day(-25) })
  for (const b of made.bookings) await rate(b, cruise)
  for (const [i, b] of made.bookings.entries()) await rate(b, canoe, i === 4)

  console.log('== who may')
  const nobody = randomUUID()
  const routes = [['GET', API], ['GET', `${API}/ad-sets`], ['POST', `${API}/read`], ['POST', `${API}/campaigns`], ['PATCH', `${API}/campaigns/${nobody}`], ['POST', `${API}/campaigns/${nobody}/end`]]
  const codes = async who => (await Promise.all(routes.map(([m, p]) => who(m, p, m === 'GET' ? undefined : {})))).map(x => x.status).join(' ')
  const [out, wrong] = [await codes(anon), await codes(plain)]
  check(out === '401 401 401 401 401 401', `signed out: ${out}`)
  check(wrong === '403 403 403 403 403 403', `signed in, no sys-admin: ${wrong}`)

  console.log('== off until somebody switches it on')
  let p = await page()
  const connected = p.meta.connected
  let r = await log()
  const [sets, now] = [await admin('GET', `${API}/ad-sets`), await admin('POST', `${API}/read`, {})]
  check(p.on === false && [r, sets, now].every(x => x.status === 409) && (await q('SELECT 1 FROM ad_campaign')).length === 0, `nothing is logged, listed or read (${[r, sets, now].map(x => x.status)}): ${said(r)}`)
  check(meta.asked.length === 0, 'and Meta is asked nothing')
  let rules = (await admin('GET', '/api/admin/rules/channel-cost')).json
  const turn = on => admin('PUT', '/api/admin/rules/channel-cost', { settings: { ...rules.settings, on }, reason: 'Channel cost check', basedOn: rules.updatedAt })
  await twoStep(false)
  r = await turn('on')
  await twoStep(true)
  check(r.status === 403, `switching it on needs two-step sign-in: ${r.status}`)
  r = await turn('on')
  rules = (await admin('GET', '/api/admin/rules/channel-cost')).json
  p = await page()
  check(r.status === 200 && p.on === true, `on: ${r.status}`)

  console.log('== no ads before ratings (R9)')
  r = await log({ productId: canoe })
  const [refusal] = await q(`SELECT facts, outcome, level FROM activity_event WHERE action = 'rules.ad_campaign_refused' AND at >= $1`, [startedAt])
  check(r.status === 409 && /Check canoe has 4 ratings.*once it has 5/.test(said(r)) && (await q('SELECT 1 FROM ad_campaign')).length === 0, `four ratings, and a fifth left out: ${said(r)}`)
  check(refusal?.facts?.rule === 'r9' && refusal.facts.value === 4 && refusal.facts.limit === 5 && refusal.level === 'platform', `the refusal is in the event log (${JSON.stringify(refusal?.facts)})`)
  const bad = { tomorrow: { startedOn: day(1) }, 'no campaign': { campaign: ' ' }, 'an email': { campaign: 'pat@example.com' }, 'our own link': { campaign: 'group-invite' }, 'no such product': { productId: nobody } }
  const tried = {}
  for (const [k, o] of Object.entries(bad)) tried[k] = (await log(o)).status
  check(Object.values(tried).every(x => x === 422), `refused: ${JSON.stringify(tried)}`)
  const both = await Promise.all([log({ campaign: 'Easter 2027' }), log({ campaign: 'easter-2027' })])
  check(both.map(x => x.status).sort().join() === '201,409', `five ratings: logged once, under the name its links have (${both.map(x => x.status)})`)
  const T = both.find(x => x.status === 201).json.id

  console.log('== what it costs against what the product leaves us')
  let c = await of('easter-2027')
  check(c.state === 'unknown' && c.why === 'needs_spend' && c.spentPesewas === null, `nothing entered is not 0 (${c.state}, ${c.why})`)
  await spend('easter-2027', 'tiktok', NINE, '60')
  c = await of('easter-2027')
  check(c.eachPesewas === 40_000 && c.limitPesewas === 10_000 && c.spentPesewas === 54_000 && c.costPesewas === null && c.state === 'over' && c.over === 8, `GH₵400 left on each of ${c.eachOf}, so at most GH₵100; GH₵540 spent and none won: over for ${c.over} days`)
  check((await over(T))?.value === '8', `yesterday's spend typed after the morning's run counts at once (${JSON.stringify(await over(T))})`)
  await booking({ product: cruise, on: day(-3), source: 'tiktok', campaign: 'easter-2027' })
  await booking({ product: cruise, on: day(-3), source: 'instagram', campaign: 'easter-2027' })
  c = await of('easter-2027')
  check(c.won === 1 && c.costPesewas === 54_000, `one won on that channel and campaign: ${c.costPesewas}`)
  await q('UPDATE booking_line SET unit_net_pesewas = 20000 WHERE product_id = $1', [cruise])
  c = await of('easter-2027')
  check(c.eachPesewas === 80_000 && c.limitPesewas === 20_000, `the product leaves us twice as much, and the limit is twice as much (${c.limitPesewas})`)
  await q('UPDATE booking_line SET unit_net_pesewas = 60000 WHERE product_id = $1', [cruise])
  await spend('summer', 'tiktok', [-2], '15')
  await spend('summer', 'tiktok', [-1], '0')
  p = await page()
  check(p.products.length === 1 && p.products[0].channel === 'tiktok' && p.products[0].product === 'Check cruise' && p.products[0].state === 'over' && p.notLogged.length === 1 && p.notLogged[0].campaign === 'summer' && p.notLogged[0].spentPesewas === 1_500, `by channel and product, with what nobody logged beside it (${JSON.stringify(p.notLogged)})`)

  console.log('== over for seven days, with nothing the app can pause')
  await setting('rules.playbooks', { 'cost-pause': 'on' })
  await measure()
  check((await over(T))?.value === '8', `the morning's run says so too (${JSON.stringify(await over(T))})`)
  for (const n of [1, 2, 3]) {
    await forget(T)
    await level(n)
    await look()
    const t = await run(T)
    check(t?.status === 'open' && t.level === 1 && /no ad set at Meta is named/.test(t.will) && /easter-2027 on tiktok, for Check cruise/.test(t.title) && /8 days in a row.*a breach at 7 days/.test(t.crossed[0].says), `level ${n}: a task (${t?.status}): ${t?.title}. ${t?.will}`)
  }
  await look()
  check((await runs(T)).length === 1, 'looked at again: still one')
  r = await answer(await run(T), 'accept')
  check(r.json?.status === 'done' && /Paused by hand/.test(r.json.result) && !(await run(T)).accepted, `done, as a person says, and not counted towards level 2: ${r.json?.result}`)
  r = await answer(await run(T), 'undo')
  check(/The app paused nothing here/.test(r.json?.result), `its undo claims nothing: ${r.json?.result}`)
  check(posts().length === 0, 'nothing was changed at Meta')
  await admin('POST', `${API}/campaigns/${T}/end`, { endedOn: day(-1) })
  r = await admin('POST', `${API}/campaigns/${T}/end`, { endedOn: day(-1) })
  const again = await log({ campaign: 'easter-2027', startedOn: day(-1) })
  check(r.status === 409 && again.status === 409 && !(await of('easter-2027')), `ended once, and its name isn't shared with its own days: ${said(again)}`)

  if (!connected) {
    check(p.meta.missing.includes('NUXT_META_ADS_TOKEN') && meta.asked.length === 0, `no token here (${p.meta.missing}): Meta was never asked, and the rest is typed spend's`)
    return
  }

  console.log('== Meta\'s ad sets')
  const list = (await admin('GET', `${API}/ad-sets`)).json
  check(list.length === 2 && list.every(x => x.running) && !list.some(x => x.id === THEIRS), `our own account's, over two pages (${list.map(x => x.name)})`)
  r = await log({ channel: 'instagram', campaign: 'lake', adSetId: THEIRS })
  check(r.status === 409 && /isn't in our ad account/.test(said(r)), `another account's is refused: ${said(r)}`)
  r = await log({ channel: 'instagram', campaign: 'lake' })
  const M = r.json.id
  r = await admin('PATCH', `${API}/campaigns/${M}`, { adSetId: RUNS })
  const twice = await log({ channel: 'instagram', campaign: 'lake-two', adSetId: RUNS })
  check(r.status === 200 && twice.status === 409, `named once: ${said(twice)}`)

  console.log('== Meta\'s spend')
  const usd = Number((await admin('GET', '/api/admin/concierge')).json.settings.usdToCedis)
  const five = Math.round(5 * usd * 100)
  meta.sets.get(RUNS).spend = Object.fromEntries(NINE.filter(d => d !== -5).map(d => [day(d), '5.00']))
  await read()
  const rows = await q('SELECT day::text, amount_pesewas::int AS n, currency FROM ad_spend WHERE campaign_id = $1 ORDER BY day', [M])
  check(rows.length === 9 && rows.every(x => x.n === (x.day === day(-5) ? 0 : five) && x.currency === 'USD'), `nine days, US$5 at ${usd} is ${five} pesewas, and 0 on the day Meta leaves out (${rows.map(x => x.n)})`)
  c = await of('lake')
  check(c.spentPesewas === 8 * five && c.state === 'over' && c.readProblem === null, `held against the limit with nothing typed (${c.spentPesewas})`)
  check(!(await admin('GET', '/api/admin/rule-entries')).json.missing.spend.some(x => x.campaign === 'lake'), 'and Costs and cash asks for none of its days')
  await spend('lake', 'instagram', [-2], '1')
  check((await of('lake')).spentPesewas === 7 * five + 100, 'what a person typed for a day stands')
  meta.hidden = true
  await read()
  c = await of('lake')
  check(c.spentPesewas === 7 * five + 100 && /doesn't know this ad set/.test(c.readProblem), `one Meta won't show us isn't read as nothing spent: ${c.readProblem}`)
  meta.hidden = false
  meta.refuse = 190
  await read()
  c = await of('lake')
  check(c.spentPesewas === 7 * five + 100 && /doesn't take our token/.test(c.readProblem), `a refusal keeps what was read, and says why: ${c.readProblem}`)
  // Told on the second morning without an answer, not on the first nor again on the fourth. The server has no email key here, and says so for each email it would send
  if (process.env.SERVER_LOG) {
    const emails = () => (readFileSync(process.env.SERVER_LOG, 'utf8').match(/^\[email\] |^\[outbox\] email/gm) ?? []).length
    const told = []
    for (const back of [2, 3, 5]) {
      const had = emails()
      await q('UPDATE ad_campaign SET read_to = $2 WHERE id = $1', [M, day(-back)])
      await read()
      told.push(emails() - had)
    }
    await q('UPDATE ad_campaign SET read_to = $2 WHERE id = $1', [M, day(-1)])
    check(told.join() === '0,1,0', `the team is told on the second morning Meta doesn't answer, once (${told})`)
  }
  meta.refuse = null
  meta.currency = 'EUR'
  await read()
  check(/in EUR/.test((await of('lake')).readProblem), `money we have no rate for isn't guessed: ${(await of('lake')).readProblem}`)
  meta.currency = 'USD'
  meta.sets.get(RUNS).spend[day(-1)] = '6.00'
  await read()
  c = await of('lake')
  check(c.spentPesewas === 6 * five + Math.round(6 * usd * 100) + 100 && c.readProblem === null, 'a day Meta puts right is read again')
  r = await admin('PATCH', `${API}/campaigns/${M}`, { adSetId: QUIET })
  check(r.status === 409, `its ad set can't change once read: ${said(r)}`)

  console.log('== level 1, connected: a task that says what doing it does')
  await level(1)
  await measure()
  await look()
  let t = await run(M)
  check(t.status === 'open' && /Meta stops showing its ad set, “Check cruise, Accra couples”/.test(t.will) && posts().length === 0, `${t.title}. ${t.will}`)
  await twoStep(false)
  r = await answer(t, 'accept')
  await twoStep(true)
  check(r.status === 403 && meta.sets.get(RUNS).status === 'ACTIVE', `doing it needs two-step sign-in: ${r.status}`)

  console.log('== level 2, connected: paused by itself')
  await forget(M)
  await level(2)
  await look()
  t = await run(M)
  const [did] = await q(`SELECT actor_kind, facts FROM activity_event WHERE action = 'rules.playbook_done' AND subject_id = $1`, [t.id])
  check(did?.facts?.campaign === M, 'the event log says which campaign, by its id')
  check(t.status === 'done' && t.level === 2 && t.decided_by === null && t.told_at !== null && meta.sets.get(RUNS).status === 'PAUSED' && did?.actor_kind === 'job', `${t.result} (by a ${did?.actor_kind}, and told)`)
  check(meta.sets.get(QUIET).status === 'ACTIVE' && posts().length === 1 && posts()[0].path.endsWith(`/${RUNS}`) && posts()[0].body === 'status=PAUSED', `that ad set and no other, with one word (${posts().map(x => `${x.path} ${x.body}`)})`)
  await look()
  check((await runs(M)).length === 1 && posts().length === 1, 'looked at again: nothing more')
  await twoStep(false)
  r = await answer(t, 'undo')
  await twoStep(true)
  check(r.status === 403 && meta.sets.get(RUNS).status === 'PAUSED', `its undo spends again, so it needs two-step sign-in: ${r.status}`)
  r = await answer(t, 'undo')
  check(r.status === 200 && meta.sets.get(RUNS).status === 'ACTIVE', `undone: ${r.json?.result}`)
  await look()
  check((await runs(M)).length === 1 && meta.sets.get(RUNS).status === 'ACTIVE', 'and the same breach doesn\'t pause it again')

  console.log('== a stop half way, a pause that didn\'t take, and Meta refusing')
  await forget(M); await look()
  t = await run(M)
  await q(`UPDATE rule_run SET status = 'acting', done_at = NULL, created_at = now() - interval '10 minutes' WHERE id = $1`, [t.id])
  const sent = posts().length
  await look()
  t = await run(M)
  check(t.status === 'done' && /^Paused at Meta/.test(t.result) && t.before?.adSet === RUNS && posts().length === sent, `taken up again, it finds it paused (${t.result})`)
  meta.sets.get(RUNS).status = 'ACTIVE'
  r = await answer(t, 'undo')
  check(/on at Meta already/.test(r.json?.result) && posts().length === sent, `somebody turned it on since: ${r.json?.result}`)
  await forget(M)
  meta.deaf = true
  await look()
  t = await run(M)
  check(t.status === 'failed' && /Meta still has it on/.test(t.result) && t.before === null, `Meta says yes and does nothing: ${t.result}`)
  meta.deaf = false
  r = await answer(t, 'accept')
  check(r.json?.status === 'done' && meta.sets.get(RUNS).status === 'PAUSED', `tried again by a person: ${r.json?.result}`)
  meta.sets.get(RUNS).status = 'ACTIVE'
  await forget(M)
  meta.refuse = 190
  await look()
  t = await run(M)
  check(t.status === 'open' && t.level === 1 && /doesn't take our token/.test(t.will), `with Meta refusing, a task at level 2 too: ${t.will}`)
  r = await answer(t, 'accept')
  check(r.json?.status === 'done' && /Paused by hand/.test(r.json.result), `and a person who paused it by hand is believed: ${r.json?.result}`)
  await forget(M); await look()
  t = await run(M)
  meta.refuse = null
  r = await answer(t, 'accept')
  check(r.status === 409 && meta.sets.get(RUNS).status === 'ACTIVE', `Meta back, it is written again before anything is done: ${said(r)}`)
  await forget(M)
  meta.sets.get(RUNS).effective = 'CAMPAIGN_PAUSED'
  await look()
  t = await run(M)
  check(t.status === 'nothing', `off already above it: ${t.result}`)
  delete meta.sets.get(RUNS).effective

  console.log('== two breaches, one ad set')
  await forget(M); await look()
  const first = await run(M)
  await q('UPDATE rule_run SET ended_at = now() WHERE id = $1', [first.id])
  meta.sets.get(RUNS).status = 'ACTIVE'
  await look()
  const second = await run(M)
  r = await answer(first, 'undo')
  check(second.id !== first.id && /another task holds it too/.test(r.json?.result) && meta.sets.get(RUNS).status === 'PAUSED', `undoing the older one doesn't lift the newer: ${r.json?.result}`)
  r = await answer(second, 'undo')
  check(meta.sets.get(RUNS).status === 'ACTIVE', `undoing the newer turns it on: ${r.json?.result}`)

  console.log('== level 3 waits for a yes')
  await forget(M)
  await level(3)
  await look()
  t = await run(M)
  check(t.status === 'waiting' && meta.sets.get(RUNS).status === 'ACTIVE', `asked for in Approvals (${t.status})`)

  console.log('== ended, and switched off')
  await forget(M)
  await level(2)
  await look()
  t = await run(M)
  await admin('POST', `${API}/campaigns/${M}/end`, { endedOn: day(0) })
  r = await answer(t, 'undo')
  check(r.status === 409 && meta.sets.get(RUNS).status === 'PAUSED', `an ended campaign isn't turned on from here: ${said(r)}`)
  // Its ad set logged again from the day before: each day is one campaign's, whichever read it
  await q('UPDATE ad_campaign SET ended_on = $2 WHERE id = $1', [M, day(-3)])
  const N = (await log({ channel: 'instagram', campaign: 'lake', startedOn: day(-2), adSetId: RUNS })).json.id
  await q(`DELETE FROM rule_entry WHERE campaign = 'lake'`)
  await read()
  const parts = (await page()).products.find(x => x.channel === 'instagram')
  const truth = 7 * five + Math.round(6 * usd * 100)
  check(parts.spentPesewas === truth, `ended and logged again, its days are counted once (${parts.spentPesewas}, Meta's ${truth})`)
  await q('DELETE FROM ad_campaign WHERE id = $1', [N])
  const L2 = (await log({ channel: 'facebook', campaign: 'lake-two', startedOn: day(-2), adSetId: RUNS })).json.id
  await read()
  const gaps = (await admin('GET', '/api/admin/rule-entries')).json.missing.spend.filter(x => x.campaign.startsWith('lake'))
  p = await page()
  check(!gaps.length && p.products.find(x => x.channel === 'instagram').spentPesewas + p.products.find(x => x.channel === 'facebook').spentPesewas === truth, `under another name too, and the old one is asked for no more (${JSON.stringify(gaps)})`)
  await q('DELETE FROM ad_campaign WHERE id = $1', [L2])
  await q('UPDATE ad_campaign SET ended_on = NULL WHERE id = $1', [M])
  await forget(M)
  meta.sets.get(RUNS).status = 'ACTIVE'
  await level(1)
  await look()
  t = await run(M)
  await turn('off')
  const askedBefore = meta.asked.length
  await measure()
  await look()
  const off = await over(M)
  check(off?.value === null && off.why === 'switched_off' && (await run(M)).ended_at === null && (await run(M)).id === t.id && meta.asked.length === askedBefore, `switched off, nobody can say: no task starts or ends, and Meta is asked nothing (${off?.why})`)
  check((await one('SELECT count(*)::int AS n FROM ad_spend WHERE campaign_id = $1', [M])).n === 9, 'what was spent stays counted')

  console.log('== the token is nowhere')
  rules = (await admin('GET', '/api/admin/rules/channel-cost')).json
  await turn('on')
  const answers = await Promise.all([admin('GET', API), admin('GET', `${API}/ad-sets`), admin('GET', '/admin/82brands/system/channel-cost'), admin('GET', '/api/admin/playbooks'), admin('GET', '/api/admin/rules/channel-cost')])
  check(answers.every(x => x.status === 200 && !x.text.includes(TOKEN)), 'not in an answer or a page')
  check(meta.asked.every(a => !a.url.includes(TOKEN) && !a.body.includes(TOKEN)), 'not in an address or a body sent to Meta')
  const kept = JSON.stringify([await q('SELECT * FROM ad_campaign'), await q('SELECT * FROM ad_spend'), await q('SELECT * FROM rule_run'), await q('SELECT * FROM activity_event WHERE at >= $1', [startedAt]), await q('SELECT * FROM activity_words WHERE event_id IN (SELECT id FROM activity_event WHERE at >= $1)', [startedAt])])
  check(!kept.includes(TOKEN) && kept.includes(RUNS), 'not in a table, where the ad set\'s number is')
  if (process.env.SERVER_LOG) check(!readFileSync(process.env.SERVER_LOG, 'utf8').includes(TOKEN), 'nor in the server\'s log')
  check(!JSON.stringify(await q('SELECT * FROM activity_event WHERE at >= $1', [startedAt])).includes('Check cruise'), 'and the event log names no product or campaign, only ids')
  const html = answers[2].text
  check(html.includes('data-campaign="lake"') && html.includes('Meta is connected'), 'the page renders')
  r = await plain('GET', '/admin/82brands/system/channel-cost')
  check(!r.text.includes('data-campaign'), `and not for anyone else (${r.status})`)
}

try {
  await new Promise((ok, no) => standIn.once('error', no).listen(4022, ok))
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  r = await admin('POST', '/api/auth/admin/create-user', { ...other, name: 'Channel Cost Check', role: 'user' })
  made.user = r.json?.user?.id
  await q('UPDATE "user" SET email_verified = true WHERE id = $1', [made.user])
  r = await plain('POST', '/api/auth/sign-in/email', other)
  if (r.status !== 200) throw new Error(`second sign-in returned ${r.status}`)
  await withTwoStep(db, adminEmail, work)
}
catch (e) {
  check(false, `stopped: ${e.message}`)
}
finally {
  standIn.close()
  standIn.closeAllConnections()
  await q('DELETE FROM approval WHERE created_at >= $1', [startedAt])
  await q(`DELETE FROM rule_run WHERE created_at >= $1 OR (playbook = 'cost-pause' AND created_at >= $1::timestamptz - interval '1 hour')`, [startedAt])
  for (const t of ['ad_spend', 'ad_campaign', 'rule_entry', 'rule_measure']) await q(`DELETE FROM ${t}`)
  for (const t of ['rule_measure', 'rule_entry', 'ad_campaign', 'ad_spend']) await q(`INSERT INTO ${t} SELECT * FROM before_${t}`)
  for (const t of ['trip_rating', 'payment', 'booking_line', 'booking_payer']) await q(`DELETE FROM ${t} WHERE booking_id = ANY($1)`, [made.bookings])
  await q('DELETE FROM booking WHERE id = ANY($1)', [made.bookings])
  await q('DELETE FROM product WHERE id = ANY($1)', [made.products])
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  for (const x of before.settings) await q('INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, $4)', [x.key, JSON.stringify(x.value), x.updated_by, x.updated_at])
  await q(`DELETE FROM setting_change WHERE ${MINE} AND created_at >= $1`, [startedAt])
  if (made.user) await admin('POST', '/api/auth/admin/remove-user', { userId: made.user }).then(() => q('DELETE FROM "user" WHERE id = $1', [made.user]))
  await db.end()
}
console.log(failures.length ? `\n${failures.length} channel cost check(s) failed` : '\nAll channel cost checks passed')
process.exit(failures.length ? 1 : 0)
