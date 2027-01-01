#!/usr/bin/env node
/**
 * The playbooks (#1089, D449, D450), against a running server and its
 * database. It sets the measures' latest day by hand, asks the server to look
 * as its hourly job does, and reads what guests get and what the log keeps:
 *
 * - who may read, do, decline and undo; all switches off, a crossed limit
 *   starts nothing;
 * - level 1: one task a breach however many looks, traced with the measure's
 *   value; doing it pauses the partner's instant booking in the quote, on the
 *   pages, in the API and in a booking, an occasion's own "instant" included,
 *   and takes its things off the menu in the flats (#1232);
 *   undoing it puts back exactly what was there; one that changed since it was
 *   written is refused and written again;
 * - back inside the limit and over it again is a new breach;
 * - level 2 acts by itself, says so and is undone; cut off half way it is
 *   taken up again, once;
 * - level 3 does nothing and can't be done from the task;
 * - a company's credit comes off and goes back as it was, and terms somebody
 *   gave it since are left alone;
 * - a banner goes up on System's pages and comes down by itself;
 * - a no is kept with its reason, and only what was done as written counts
 *   toward level 2.
 *
 * Usage: NODE_ENV=test node scripts/playbooks-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD
 * and the catalogue seeds. With SERVER_LOG, reads that nobody is named in it.
 * Puts the measures, rules, switches and occasion back and removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { checker, inDays, person, waitFor, withTwoStep } from './lib/money-test.mjs'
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
const one = async (text, args = []) => (await q(text, args))[0]
const [admin, plain, anon] = [person(H), person(H), person(H)]
const adminEmail = adminEmails.split(',')[0].trim()
const s = randomUUID().slice(0, 6)
const other = { email: `playbooks-check-${s}@example.com`, password: `Playbooks-${randomUUID()}` }
const API = '/api/admin/playbooks'
const DATE = inDays(40)
const today = new Date().toISOString().slice(0, 10)
const said = r => r.json?.statusMessage ?? r.status
const startedAt = (await one('SELECT now() AS t')).t
const MINE = `key ~ '^rules\\.(r5|r6|r18|r31|rulebook|playbooks)$'`
const MEASURED = `measure IN ('refund_share_60d', 'partner_answers', 'company_overdue', 'fixed_cost_share_quarter', 'cash_reserve', 'stop_rules')`
const before = { settings: await q(`SELECT key, value, updated_by, updated_at FROM platform_setting WHERE ${MINE}`), measures: await q(`SELECT * FROM rule_measure WHERE ${MEASURED}`), companies: await one(`SELECT * FROM platform_setting WHERE key = 'rules.companies'`), bundle: null }
const made = { user: null, company: null, booking: null, stay: null, products: [] }

const org = (await one('SELECT id FROM organization WHERE is_platform'))?.id
const deal = await one(`SELECT s.id, s.host_organization_id AS host, s.partner_organization_id AS partner, o.name FROM partnership s JOIN organization o ON o.id = s.partner_organization_id JOIN organization h ON h.id = s.host_organization_id WHERE o.slug = 'dodi-world' AND h.slug = 'senchi'`)
const quiet = await one(`SELECT id, name FROM organization WHERE slug = 'afrikiko-riverfront'`)
if (!org || !deal || !quiet) throw new Error('Seed the catalogue first')

/** Today's answer for a measure, in place of whatever is there */
async function measured(measure, parts) {
  await q('DELETE FROM rule_measure WHERE organization_id = $1 AND measure = $2', [org, measure])
  for (const p of parts) await q('INSERT INTO rule_measure (id, organization_id, measure, day, part, value, unit, why) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)', [org, measure, today, p.part ?? '', p.value ?? null, p.unit ?? 'bp', p.why ?? null])
}
const refunds = value => measured('refund_share_60d', [{ value: 100 }, { part: `partner:${deal.partner}`, value }, { part: `partner:${quiet.id}`, value: 900 }])
const refundsFine = () => measured('refund_share_60d', [{ value: 100 }, { part: `partner:${deal.partner}`, value: 200 }, { part: `partner:${quiet.id}`, value: 0 }])
async function look() {
  const r = await admin('POST', `${API}/look`)
  if (r.status !== 202) throw new Error(`asking for a look returned ${r.status}`)
  const state = await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [r.json.job]))?.state, x => ['completed', 'failed', 'cancelled'].includes(x), { ceilingMs: 60_000 })
  if (state !== 'completed') throw new Error(`the look: ${state}`)
}
const runs = (playbook, subject = '') => q('SELECT * FROM rule_run WHERE playbook = $1 AND subject = $2 AND created_at >= $3 ORDER BY created_at', [playbook, subject, startedAt])
const last = async (...a) => (await runs(...a)).at(-1)
/** Straight into the settings: what is saved there, and who may, is rulebook-check's and settings' own */
const setting = (key, value) => q('INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()', [key, JSON.stringify(value)])
const ask = (run, what, body = {}) => admin('POST', `${API}/runs/${run.id}/${what}`, body)
const events = (action, run) => q('SELECT * FROM activity_event WHERE action = $1 AND subject_id = $2 ORDER BY at', [`rules.playbook_${action}`, run.id])

const SLUGS = [`pb-check-cruise-${s}`, `pb-check-bundled-${s}`]
/** How each of the two stops is booked, everywhere a guest is told */
async function seen() {
  const quote = (await anon('POST', '/api/plan/quote', { theme: 'lake-day-out', date: DATE, guests: 2, stops: SLUGS })).json
  const line = slug => quote?.lines?.find(l => l.product === slug)?.availability
  const [page, partner, v1, theme] = await Promise.all([anon('GET', `/api/experiences/${SLUGS[0]}`), anon('GET', '/api/partners/dodi-world'), anon('GET', '/api/v1/experiences'), anon('GET', '/api/themes/lake-day-out')])
  return {
    quote: SLUGS.map(line).join(), page: page.json?.bookingMode, partner: partner.json?.products?.find(p => p.slug === SLUGS[0])?.bookingMode,
    v1: (v1.json?.experiences ?? v1.json?.data ?? v1.json)?.find?.(e => e.slug === SLUGS[0])?.bookingMode, theme: theme.json?.bundle?.find(b => b.product === SLUGS[1])?.booking
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const INSTANT = { quote: 'open,open', page: 'instant', partner: 'instant', v1: 'instant', theme: 'instant' }
const PAUSED = { quote: 'on_request,on_request', page: 'on_request', partner: 'on_request', v1: 'on_request', theme: 'on_request' }

/** A guest in a flat of this check's own today, and whether the menu there has the partner's cruise; an order for it, at its price */
async function flat() {
  const slug = `pb-check-flat-${s}`
  const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, max_guests, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'stay_night', 'Check flat', 'night', 10000, 'instant', 2, 'published', true, true, current_date) RETURNING id`, [deal.host, slug])
  made.products.push(id)
  await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{14:00}', 1, current_date)`, [deal.host, id])
  const code = Array.from(randomUUID().replaceAll('-', '').slice(0, 12), c => 'ABCDEFGHJKLMNPQR'[parseInt(c, 16)]).join('')
  await q(`INSERT INTO stay_unit (id, organization_id, product_id, label, code) VALUES (gen_random_uuid(), $1, $2, $3, $4)`, [deal.host, id, `P${s}`, code])
  const b = (await admin('POST', '/api/bookings', { theme: 'romantic-weekend', date: today, nights: 2, guests: 2, stops: [slug], idempotencyKey: randomUUID(), contact: { name: 'Playbooks check guest', phone: '024 000 0000' }, acceptTerms: true })).json
  made.stay = b?.code
  // As paid: what an order needs of it is that it stands, and that they are in the flat
  await q(`UPDATE booking SET status = 'paid' WHERE code = $1`, [b.code])
  await q(`UPDATE booking_line SET status = 'accepted' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code])
  const call = async (method, path, body, pass) => { const x = await fetch(`${H}/api/in-stay/${code}${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(pass ? { 'x-stay-pass': pass } : {}) }, body: body && JSON.stringify(body) }); return { status: x.status, json: await x.json().catch(() => null) } }
  const { pass } = (await call('POST', '/open', { booking: b.code, token: b.token })).json
  return {
    sells: async () => (await call('GET', '/menu', undefined, pass)).json?.items?.some(i => i.product === SLUGS[0]),
    order: () => call('POST', '/orders', { items: [{ product: SLUGS[0], date: inDays(2), time: '10:00', people: 2 }], idempotencyKey: randomUUID(), expectedTotalPesewas: 40000, hold: true }, pass)
  }
}

async function work() {
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  for (const m of ['refund_share_60d', 'partner_answers', 'company_overdue', 'fixed_cost_share_quarter', 'cash_reserve', 'stop_rules']) await measured(m, [])
  // Two stops of the partner's: one booked at once by itself, one only because the occasion says so
  before.bundle = (await one(`SELECT default_bundle FROM theme WHERE slug = 'lake-day-out'`)).default_bundle
  for (const [i, mode] of ['instant', 'on_request'].entries()) {
    const { id } = await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, guest_price_pesewas, net_rate_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', 20000, 15000, $6, 'published', true, true, current_date) RETURNING id`, [deal.host, deal.partner, deal.id, SLUGS[i], ['Check cruise', 'Check bundled cruise'][i], mode])
    made.products.push(id)
    await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 20, current_date)`, [deal.host, id])
  }
  await q(`UPDATE theme SET default_bundle = default_bundle || $1::jsonb WHERE slug = 'lake-day-out'`, [JSON.stringify([{ product: SLUGS[1], partner: 'dodi-world', label: 'Check bundled cruise', booking: 'instant' }])])

  await q(`UPDATE product SET in_stay = 'also' WHERE id = $1`, [made.products[0]])
  // …and one sold in the flats alone
  const wine = (await one(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, guest_price_pesewas, net_rate_pesewas, booking_mode, in_stay, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'add_on', 'Check wine', 'per_person', 5000, 4000, 'instant', 'only', 'published', true, true, current_date) RETURNING id`, [deal.host, deal.partner, deal.id, `pb-check-wine-${s}`])).id
  made.products.push(wine)
  const room = await flat()
  check(await room.sells() === true, 'a guest in a flat has the cruise on the menu')

  console.log('== who may')
  const nobody = randomUUID()
  const routes = [['GET', API], ['GET', `${API}/flags`], ['POST', `${API}/look`], ['POST', `${API}/runs/${nobody}/accept`], ['POST', `${API}/runs/${nobody}/decline`], ['POST', `${API}/runs/${nobody}/undo`]]
  const codes = async who => (await Promise.all(routes.map(([m, p]) => who(m, p, m === 'POST' ? {} : undefined)))).map(x => x.status).join(' ')
  const [out, wrong] = [await codes(anon), await codes(plain)]
  check(out === '401 401 401 401 401 401', `signed out: ${out}`)
  check(wrong === '403 403 403 403 403 403', `signed in, no sys-admin: ${wrong}`)

  console.log('== every playbook is off until somebody switches it on')
  await refunds(725)
  await look()
  const P = `partner:${deal.partner}`
  let list = (await admin('GET', API)).json
  check(list.playbooks.length === 17 && list.playbooks.every(p => !p.on && p.level === 1), `seventeen playbooks, all off, all at level 1 (${list.playbooks.map(p => `${p.rule} ${p.on ? 'on' : 'off'} ${p.level}`)})`)
  check((await q('SELECT 1 FROM rule_run WHERE created_at >= $1', [startedAt])).length === 0, 'a crossed limit starts nothing')
  let r = await admin('GET', '/api/admin/rules/playbooks')
  const switches = { ...r.json?.settings, 'refunds-pause': 'on' }
  await q('UPDATE "user" SET two_factor_enabled = false WHERE email = $1', [adminEmail])
  r = await admin('PUT', '/api/admin/rules/playbooks', { settings: switches, reason: 'Playbooks check', basedOn: null })
  check(r.status === 403, `a switch needs two-step sign-in: ${r.status}`)
  await q('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
  r = await admin('PUT', '/api/admin/rules/playbooks', { settings: switches, reason: '', basedOn: null })
  check(r.status === 400, `and a reason: ${r.status}`)
  r = await admin('PUT', '/api/admin/rules/playbooks', { settings: switches, reason: 'Playbooks check', basedOn: null })
  check(r.status === 200, `switched on: ${r.status}`)

  console.log('== level 1: one task for one breach')
  await look()
  let run = await last('refunds-pause', P)
  check(run?.status === 'open' && run.level === 1 && run.title === `Pause ${deal.name}'s instant booking`, `a task: ${run?.title}`)
  check(run.crossed[0].value === 725 && run.crossed[0].limit === 500 && /got back 7\.3% .*The most is 5\.0%/.test(run.crossed[0].says) && run.crossed[0].says.includes(deal.name), `it says why: ${run.crossed[0].says}`)
  check(/Check cruise.* sold on request/.test(run.will) && !/Check wine[^.]*on request/.test(run.will) && /Check cruise and Check wine come off the menu in the flats/.test(run.will), `and what doing it does: ${run.will}`)
  const [e] = await events('task', run)
  check((await events('task', run)).length === 1 && e?.facts?.measure === 'refund_share_60d' && e.facts.value === 725 && e.facts.limit === 500 && e.facts.rule === 'r5' && e.level === 'platform' && e.actor_kind === 'job', `traced with the measure's value (${JSON.stringify(e?.facts)}, by a ${e?.actor_kind})`)
  const nothing = await last('refunds-pause', `partner:${quiet.id}`)
  check(nothing?.status === 'nothing' && nothing.told_at === null, `a partner nothing of whose is booked at once: ${nothing?.result}`)
  await look(); await look()
  check((await runs('refunds-pause', P)).length === 1 && (await runs('refunds-pause', `partner:${quiet.id}`)).length === 1, 'two more looks: still one each')
  await Promise.all([1, 2, 3].map(() => admin('POST', `${API}/look`)))
  await look()
  check((await runs('refunds-pause', P)).length === 1, 'three at once: still one')
  check((await last('refunds-pause', P)).told_at !== null, 'the owner was told')
  let now = await seen()
  check(same(now, INSTANT), `nothing has changed for guests (${JSON.stringify(now)})`)

  console.log('== doing it')
  await q('UPDATE "user" SET two_factor_enabled = false WHERE email = $1', [adminEmail])
  r = await ask(run, 'accept')
  check(r.status === 403 && (await last('refunds-pause', P)).status === 'open', `without two-step sign-in: ${r.status}, still waiting`)
  await q('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
  // A stop taken off sale since: what the task says it would do isn't so any more
  await q(`UPDATE product SET status = 'unpublished' WHERE id = $1`, [made.products[0]])
  r = await ask(run, 'accept')
  let after = await last('refunds-pause', P)
  check(r.status === 409 && after.status === 'open' && after.will !== run.will && (await one('SELECT instant_paused_at AS at FROM partnership WHERE id = $1', [deal.id])).at === null, `changed since it was written: ${said(r)}`)
  await q(`UPDATE product SET status = 'published' WHERE id = $1`, [made.products[0]])
  await ask(run, 'accept')
  const rows = await q('SELECT id, booking_mode, updated_at FROM product WHERE id = ANY($1) ORDER BY id', [made.products])
  const both = await Promise.all([ask(run, 'accept'), ask(run, 'accept')])
  after = await last('refunds-pause', P)
  check(both.map(x => x.status).sort().join() === '200,409' && after.status === 'done' && after.accepted, `two taps do it once (${both.map(x => x.status)}): ${after.result}`)
  now = await seen()
  check(same(now, PAUSED), `on request in the quote, the page, the partner's page, the API and the occasion (${JSON.stringify(now)})`)
  r = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: DATE, guests: 2, stops: SLUGS, idempotencyKey: randomUUID(), contact: { name: 'Playbooks check guest', phone: '024 000 0000' }, acceptTerms: true })
  made.booking = r.json?.code
  const lines = await q('SELECT status, asked, booking_mode FROM booking_line WHERE booking_id = (SELECT id FROM booking WHERE code = $1)', [made.booking])
  check(r.status === 201 && lines.length === 2 && lines.every(l => l.status === 'requested' && l.asked && l.booking_mode === 'on_request'), `a booking made now asks the partner for both stops (${r.status}, ${lines.map(l => l.status)})`)
  r = await room.order()
  check(await room.sells() === false && r.status === 409, `in the flat it is off the menu, and an order for it is refused: ${said(r)}`)
  const [did] = await events('done', run)
  check(did?.actor_kind === 'user' && did.facts.value === 725, `traced, by the person (${did?.actor_kind})`)

  console.log('== undoing it')
  r = await ask(run, 'undo')
  now = await seen()
  check(r.status === 200 && same(now, INSTANT), `as it was: ${r.json?.result} (${JSON.stringify(now)})`)
  r = await room.order()
  check(await room.sells() === true && r.status === 200, `and on the menu in the flat again, where it can be ordered (${said(r)})`)
  check(same(await q('SELECT id, booking_mode, updated_at FROM product WHERE id = ANY($1) ORDER BY id', [made.products]), rows), 'and no product was ever changed')
  r = await ask(run, 'undo')
  check(r.status === 409, `once: ${said(r)}`)
  await look()
  check((await runs('refunds-pause', P)).length === 1, 'the same breach doesn\'t start again after an undo')

  console.log('== back inside its limit, then over it again')
  await refundsFine()
  await look()
  check((await last('refunds-pause', P)).ended_at !== null, 'the breach is over')
  await refunds(800)
  await look()
  run = await last('refunds-pause', P)
  check((await runs('refunds-pause', P)).length === 2 && run.status === 'open' && run.crossed[0].value === 800, 'over again is a new task')
  await measured('refund_share_60d', [{ part: `partner:${deal.partner}`, why: 'needs_costs' }])
  await look()
  check((await last('refunds-pause', P)).ended_at === null, 'a number nobody can work out ends nothing')
  r = await ask(run, 'decline', { reason: 'x' })
  check(r.status === 400, `a no needs its reason: ${r.status}`)
  r = await ask(run, 'decline', { reason: 'It was the storm in March, call 024 555 0100' })
  after = await last('refunds-pause', P)
  const [no] = await events('declined', run)
  const beside = (await one('SELECT reason FROM activity_words WHERE event_id = $1', [no?.id]))?.reason
  check(r.status === 200 && after.status === 'declined' && /storm/.test(after.reason) && !JSON.stringify(no).includes('storm') && /storm.*\[number\]/.test(beside ?? ''), `a no is kept with why, beside the event and not in it (${beside})`)
  const { accepted } = (await admin('GET', '/api/admin/rulebook/R5')).json
  check(accepted === 1, `one response accepted as it was written, of two answered (${accepted})`)

  console.log('== level 2 acts by itself')
  const r5 = (await admin('GET', '/api/admin/rulebook/R5')).json
  r = await admin('PUT', '/api/admin/rulebook/R5', { settings: { ...r5.settings, level: 2 }, reason: 'Playbooks check', basedOn: r5.updatedAt })
  check(r.status === 409, `not before enough were accepted: ${said(r)}`)
  await setting('rules.r5', { ...r5.settings, level: 2 })
  await refundsFine(); await look(); await refunds(910); await look()
  run = await last('refunds-pause', P)
  const [auto] = await events('done', run)
  check(run.status === 'done' && run.level === 2 && run.decided_by === null && !run.accepted && run.told_at !== null && auto?.actor_kind === 'job', `done by itself and said (${run.result}, by a ${auto?.actor_kind})`)
  check(same(await seen(), PAUSED), 'guests\' bookings ask first')
  r = await ask(run, 'undo')
  check(r.status === 200 && same(await seen(), INSTANT), `undone: ${r.json?.result}`)
  // A stop between the row and the act
  await refundsFine(); await look(); await refunds(920); await look()
  run = await last('refunds-pause', P)
  await q(`UPDATE rule_run SET status = 'acting', done_at = NULL, created_at = now() - interval '10 minutes' WHERE id = $1`, [run.id])
  await q('UPDATE partnership SET instant_paused_at = NULL WHERE id = $1', [deal.id])
  await look()
  after = await one('SELECT * FROM rule_run WHERE id = $1', [run.id])
  check(after.status === 'done' && same(await seen(), PAUSED), `cut off half way, it is taken up again (${after.result})`)

  console.log('== two rules, one partner')
  await setting('rules.playbooks', { ...switches, 'answers-pause': 'on' })
  await measured('partner_answers', [{ part: P, value: 5000 }])
  await look()
  let second = await last('answers-pause', P)
  check(second?.status === 'open' && /^Keep .* paused$/.test(second.title) && /when that one is undone/.test(second.will), `the second asks to hold it too: ${second?.title}`)
  await ask(second, 'accept')
  r = await ask(run, 'undo')
  check(/R18 holds it too/.test(r.json?.result) && same(await seen(), PAUSED), `one undone, the other still holds it: ${r.json?.result}`)
  r = await ask(second, 'undo')
  check(same(await seen(), INSTANT), `both undone: ${r.json?.result}`)
  // Not answered yet when the first is undone: the task that waits is still about something
  await refundsFine(); await measured('partner_answers', [{ part: P, value: 9500 }]); await look()
  await refunds(925); await look()
  await measured('partner_answers', [{ part: P, value: 4000 }]); await look()
  run = await last('refunds-pause', P)
  second = await last('answers-pause', P)
  await ask(run, 'undo')
  r = await ask(second, 'accept')
  check(r.status === 409 && same(await seen(), INSTANT), `the first undone first, the waiting task is written again: ${said(r)}`)
  r = await ask(second, 'accept')
  check(r.json?.status === 'done' && same(await seen(), PAUSED), `and still pauses the partner: ${r.json?.result}`)
  await ask(second, 'undo')

  console.log('== an old number decides nothing')
  await refundsFine(); await look(); await refunds(940)
  await q(`UPDATE rule_measure SET day = day - 3 WHERE measure = 'refund_share_60d'`)
  await look()
  check((await last('refunds-pause', P)).ended_at !== null, 'one the nights stopped working out three days ago starts nothing')
  await q(`UPDATE rule_measure SET day = day + 1 WHERE measure = 'refund_share_60d'`)
  await look()
  run = await last('refunds-pause', P)
  check(run.ended_at === null && run.status === 'done', 'two days ago still counts, before the morning\'s run')

  console.log('== cut off, and switched off since')
  await ask(run, 'undo'); await refundsFine(); await look(); await refunds(950); await look()
  run = await last('refunds-pause', P)
  await q(`UPDATE rule_run SET status = 'acting', done_at = NULL, created_at = now() - interval '10 minutes' WHERE id = $1`, [run.id])
  await q('UPDATE partnership SET instant_paused_at = NULL WHERE id = $1', [deal.id])
  await setting('rules.playbooks', { ...switches, 'refunds-pause': 'off' })
  await look()
  after = await one('SELECT * FROM rule_run WHERE id = $1', [run.id])
  check(after.status === 'failed' && same(await seen(), INSTANT), `it does nothing by itself: ${after.result}`)
  await ask(after, 'decline', { reason: 'Playbooks check' })
  await setting('rules.playbooks', switches)

  console.log('== level 3 waits for an approval')
  await setting('rules.r5', { ...r5.settings, level: 3 })
  await refundsFine(); await look(); await refunds(930); await look()
  run = await last('refunds-pause', P)
  r = await ask(run, 'accept')
  check(run.status === 'waiting' && r.status === 409 && same(await seen(), INSTANT), `nothing is done from the task: ${said(r)}`)
  await refundsFine(); await look()
  after = await one('SELECT * FROM rule_run WHERE id = $1', [run.id])
  check(after.status === 'passed', `back inside its limit first: ${after.result}`)

  console.log('== a company\'s credit')
  made.company = (await one(`INSERT INTO corporate_account (id, organization_id, name, credit_days, credit_limit_pesewas) VALUES (gen_random_uuid(), $1, $2, 21, 1234500) RETURNING id`, [deal.host, `Playbooks Check ${s} Ltd`])).id
  const C = `company:${made.company}`
  await setting('rules.playbooks', { ...switches, 'overdue-credit': 'on' })
  const owes = (days, used) => measured('company_overdue', [{ value: days, unit: 'days' }, { part: C, value: days, unit: 'days' }, { part: `used:${made.company}`, value: used }])
  await owes(15, 12_000)
  await look()
  run = await last('overdue-credit', C)
  const each = (await events('task', run)).map(x => x.facts.value).sort((a, b) => a - b)
  check(same(each, [15, 12000]), `both numbers are in the event log (${each})`)
  check((await runs('overdue-credit', C)).length === 1 && run.crossed.length === 2 && /21 days, up to GH₵12,345/.test(run.will), `one task with both reasons (${run.crossed.map(c => c.says).join(' ')}) ${run.will}`)
  const terms = () => one('SELECT credit_days AS days, credit_limit_pesewas AS "limit" FROM corporate_account WHERE id = $1', [made.company])
  r = await ask(run, 'accept')
  check(r.json?.status === 'done' && (await terms()).days === null, `its terms are off: ${r.json?.result}`)
  r = await ask(run, 'undo')
  check(same(await terms(), { days: 21, limit: 1234500 }), `and back as they were: ${r.json?.result}`)
  await owes(0, 100); await look(); await owes(16, 100); await look()
  run = await last('overdue-credit', C)
  await ask(run, 'accept')
  await q('UPDATE corporate_account SET credit_days = 7, credit_limit_pesewas = 50000 WHERE id = $1', [made.company])
  r = await ask(run, 'undo')
  check(same(await terms(), { days: 7, limit: 50000 }), `terms somebody gave it since are left: ${r.json?.result}`)
  // Taken off, back inside, given again, taken off again: each task holds its own
  await owes(0, 100); await look(); await owes(17, 100); await look()
  const older = await last('overdue-credit', C)
  await ask(older, 'accept')
  await owes(0, 100); await look()
  await q('UPDATE corporate_account SET credit_days = 30, credit_limit_pesewas = 90000 WHERE id = $1', [made.company])
  await owes(18, 100); await look()
  const newer = await last('overdue-credit', C)
  await ask(newer, 'accept')
  r = await ask(older, 'undo')
  check((await terms()).days === null && /holds it too/.test(r.json?.result), `undoing the older one gives nothing back during the newer breach: ${r.json?.result}`)
  r = await ask(newer, 'undo')
  check(same(await terms(), { days: 30, limit: 90000 }), `undoing the newer gives back what it took: ${r.json?.result}`)
  // Never given again: the second task holds the first one's terms
  await owes(0, 100); await look(); await owes(19, 100); await look()
  const first = await last('overdue-credit', C)
  await ask(first, 'accept')
  await owes(0, 100); await look(); await owes(20, 100); await look()
  const holds = await last('overdue-credit', C)
  await ask(holds, 'accept')
  await ask(first, 'undo')
  const between = (await terms()).days
  r = await ask(holds, 'undo')
  check(holds.id !== first.id && between === null && same(await terms(), { days: 30, limit: 90000 }), `held by two, the terms come back with the last one undone: ${r.json?.result}`)
  // What it had is more than the business allows by now
  await owes(0, 100); await look(); await owes(21, 100); await look()
  run = await last('overdue-credit', C)
  await ask(run, 'accept')
  const bounds = (await admin('GET', '/api/admin/rules/companies')).json
  // Through its own page, so the server reads it at once
  await admin('PUT', '/api/admin/rules/companies', { settings: { ...bounds.settings, creditDaysMax: 10 }, reason: 'Playbooks check', basedOn: bounds.updatedAt })
  r = await ask(run, 'undo')
  check(r.status === 409 && /30 days, up to GH₵900/.test(said(r)) && (await last('overdue-credit', C)).status === 'done', `refused with what it had, and still there to undo: ${said(r)}`)
  const lowered = (await admin('GET', '/api/admin/rules/companies')).json
  await admin('PUT', '/api/admin/rules/companies', { settings: bounds.settings, reason: 'Playbooks check', basedOn: lowered.updatedAt })
  await q(`DELETE FROM platform_setting WHERE key = 'rules.companies'`)
  if (before.companies) await q('INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, $4)', ['rules.companies', JSON.stringify(before.companies.value), before.companies.updated_by, before.companies.updated_at])

  console.log('== a stop rule\'s banner')
  await setting('rules.playbooks', { ...switches, 'stop-rule': 'on' })
  await measured('stop_rules', [{ part: 'quarter_kept', value: 1500 }, { part: 'bookings', value: 3, unit: 'count' }, { part: 'reserve', unit: 'hundredths', why: 'needs_cash' }])
  await look()
  run = await last('stop-rule')
  check(run?.status === 'open' && run.crossed.length === 1 && (await admin('GET', `${API}/flags`)).json.length === 0, `a task first, no banner (${run?.crossed.map(c => c.says)})`)
  await ask(run, 'accept')
  const flags = (await admin('GET', `${API}/flags`)).json
  const html = (await admin('GET', '/admin/82brands/system/taxes')).text
  check(flags.length === 1 && flags[0].rule === 'R31' && html.includes('A stop rule is met'), `up, on another System page too (${flags[0]?.title})`)
  await measured('stop_rules', [{ part: 'quarter_kept', value: 2500 }, { part: 'bookings', value: 3, unit: 'count' }, { part: 'reserve', unit: 'hundredths', why: 'needs_cash' }])
  await look()
  check((await admin('GET', `${API}/flags`)).json.length === 1, 'a line nobody can work out keeps it up')
  await measured('stop_rules', [{ part: 'quarter_kept', value: 2500 }, { part: 'bookings', value: 3, unit: 'count' }, { part: 'reserve', unit: 'hundredths', value: 300 }])
  await look()
  after = await one('SELECT * FROM rule_run WHERE id = $1', [run.id])
  check((await admin('GET', `${API}/flags`)).json.length === 0 && after.status === 'passed', `down by itself: ${after.result}`)
  // One line answered, another crossed later: the second is news of its own
  await setting('rules.r31', { ...(await admin('GET', '/api/admin/rulebook/R31')).json.settings, reserveMonths: 1 })
  const lines31 = (kept, reserve) => measured('stop_rules', [{ part: 'quarter_kept', value: kept }, { part: 'reserve', unit: 'hundredths', value: reserve }])
  await lines31(1500, 300); await look()
  run = await last('stop-rule')
  await ask(run, 'decline', { reason: 'We know, and have a plan' })
  await look()
  check((await last('stop-rule')).id === run.id, 'a no to one line isn\'t asked again')
  await lines31(1500, 50); await look()
  const newLine = await last('stop-rule')
  check(newLine.id !== run.id && newLine.status === 'open' && newLine.crossed.some(c => c.part === 'reserve'), `another line crossed since is a task (${newLine.crossed.map(c => c.part)})`)

  console.log('== nobody is named where they shouldn\'t be')
  const kept = JSON.stringify(await q(`SELECT * FROM activity_event WHERE action LIKE 'rules.playbook_%' AND at >= $1`, [startedAt]))
  check(!kept.includes(deal.name) && !kept.includes('Playbooks Check'), 'the event log has ids, never a name')
  if (process.env.SERVER_LOG) check(!readFileSync(process.env.SERVER_LOG, 'utf8').includes('Playbooks Check'), 'nor the server\'s log')
  r = await admin('GET', '/admin/82brands/system/rules')
  check(r.status === 200 && r.text.includes('What needs you'), `the page renders (${r.status})`)
}

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  r = await admin('POST', '/api/auth/admin/create-user', { email: other.email, password: other.password, name: 'Playbooks Check', role: 'user' })
  made.user = r.json?.user?.id
  await q('UPDATE "user" SET email_verified = true WHERE id = $1', [made.user])
  r = await plain('POST', '/api/auth/sign-in/email', { email: other.email, password: other.password })
  if (r.status !== 200) throw new Error(`second sign-in returned ${r.status}`)
  await withTwoStep(db, adminEmail, work)
}
catch (e) {
  check(false, `stopped: ${e.message}`)
}
finally {
  await q('DELETE FROM approval WHERE created_at >= $1', [startedAt])
  await q('DELETE FROM rule_run WHERE created_at >= $1 OR id IN (SELECT id FROM rule_run WHERE subject = ANY($2))', [startedAt, [`partner:${deal.partner}`, `company:${made.company}`]])
  await q('UPDATE partnership SET instant_paused_at = NULL WHERE id = $1', [deal.id])
  if (before.bundle) await q(`UPDATE theme SET default_bundle = $1 WHERE slug = 'lake-day-out'`, [JSON.stringify(before.bundle)])
  for (const code of [made.booking, made.stay].filter(Boolean)) {
    const b = '(SELECT id FROM booking WHERE code = $1)'
    for (const t of ['hold', 'stay_order_item', 'stay_order', 'booking_line', 'booking_payer', 'booking_note']) await q(`DELETE FROM ${t} WHERE booking_id = ${b}`, [code])
    await q('DELETE FROM booking WHERE code = $1', [code])
  }
  for (const id of made.products) {
    for (const t of ['stay_unit', 'slot', 'schedule_rule']) await q(`DELETE FROM ${t} WHERE product_id = $1`, [id])
    await q('DELETE FROM product WHERE id = $1', [id])
  }
  if (made.company) await q('DELETE FROM corporate_account WHERE id = $1', [made.company])
  await q(`DELETE FROM rule_measure WHERE ${MEASURED}`)
  for (const m of before.measures) await q('INSERT INTO rule_measure (id, organization_id, measure, day, part, value, unit, top, bottom, why, worked_at) VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10, $11)', [m.id, m.organization_id, m.measure, m.day, m.part, m.value, m.unit, m.top, m.bottom, m.why, m.worked_at])
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  for (const x of before.settings) await q('INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, $4)', [x.key, JSON.stringify(x.value), x.updated_by, x.updated_at])
  await q(`DELETE FROM setting_change WHERE key IN ('rules.playbooks', 'rules.companies') AND created_at >= $1`, [startedAt])
  if (made.user) await admin('POST', '/api/auth/admin/remove-user', { userId: made.user }).then(() => q('DELETE FROM "user" WHERE id = $1', [made.user]))
  await db.end()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll playbook checks passed')
process.exit(failures.length ? 1 : 0)
