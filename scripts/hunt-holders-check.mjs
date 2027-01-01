#!/usr/bin/env node
/**
 * Ticket holders into a public hunt (#1336, D524) against a running server,
 * its database and a stand-in Paystack, on products of its own; it takes away
 * what it made.
 *
 * - its page says the day, the least number and what happens, and no sponsor
 *   but where one was put; nothing while the switch is off
 * - the card on a booking: waiting, on, moved, off; told once that it is on
 * - opened only once it goes ahead, for the people who paid; no more can buy
 *   than its marshals and teams take
 * - friends of one booking are on one team, nobody is alone; a link is a
 *   booking's own and opens no booking; no more in than it has tickets
 * - nobody gets in without the yes to 18 or over, and its day and wording stay
 * - strangers' names, and a card's word, a spot or a name not found yet, are
 *   in no answer; a changed phone takes its place along, and the old one stops
 * - a booking cancelled before the start gives its places up; a late one gets one
 * - asked for in time after a move, the money goes back whenever staff cancel
 * - called off, its lobby says why; long over, its people are forgotten
 *
 *   NODE_ENV=test node scripts/hunt-holders-check.mjs http://localhost:3000
 * SERVER_LOG=server.log also searches the log. KEEP_HUNT_TICKET=1 leaves one on
 * sale and one open for the browser checks (.hunt-ticket-pages: the page to
 * buy from, the way in and a booking). Refuses NODE_ENV=production.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, fakePaystack, handled, inDays, notify, person, runJob, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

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
const q = async (sql, params) => (await db.query(sql, params)).rows
const boss = new PgBoss({ connectionString: url, schedule: false, supervise: false, migrate: false })
boss.on('error', () => {})
await boss.start()
const job = () => runJob(db, boss, 'hunts.tickets')

const admin = person(H)
const RUN = randomBytes(3).toString('hex')
const MAIL = `hunt-holder-${RUN}@example.com`
const SPONSOR = `Holdermark Mall ${RUN}`
const codes = []
const products = []
const eventKeys = []
const made = { sponsors: [] }
let settingsWere = null
let twoStepWas = null
let ip = 0
const adminEmail = adminEmails.split(',')[0].trim()
const twoStep = on => q('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, on])
const setRules = (key, value) => q(`INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()`, [key, value])

/** The server keeps its settings for 15 seconds: waits until both pages say so */
const switched = to => waitFor(async () => [(await admin('GET', '/api/admin/hunts/tickets')).json?.rules?.open, (await admin('GET', '/api/admin/hunts/sponsors')).json?.open ? 'on' : 'off'].join(), x => x === `${to},${to}`)

const spot = (id, name, lat, lng) => ({ id, kind: 'story', name, hint: `Hint for ${id}`, story: `The story of ${id}, long enough to be one.`, lat, lng, byWater: false, opens: null, closes: null, photo: null, audio: null })
const doc = { mode: 'walk', title: 'Holder check', intro: 'A short walk for a check.', treasures: [spot('ticaaa', 'The holdermark well', 6.2183, 0.0872), spot('ticbbb', 'The holdermark gate', 6.2185, 0.0874), spot('ticccc', 'The holdermark mango', 6.2187, 0.0871)] }
let org = null
async function product(name, { rule = false } = {}) {
  const id = randomUUID()
  const slug = `hunt-holder-${RUN}-${products.length}`
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, lat, lng)
    VALUES ($1, $2, $2, $3, 'experience', $4, 'per_person', 20000, 'instant', $5, true, true, current_date, 6.2183, 0.0872)`, [id, org, slug, name, rule ? 'published' : 'draft'])
  if (rule) await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{15:00}', 20, current_date)`, [org, id])
  else await q('INSERT INTO trail (id, organization_id, product_id, draft) VALUES ($1, $2, $3, $4)', [randomUUID(), org, id, doc])
  products.push(id)
  return { id, slug }
}
const ask = (p, date, more = {}) => ({ product: p.id, date, from: '10:00', to: '12:00', least: 4, most: 6, ifShort: 'refund', moveTo: '', agreed: false, ...more })
/** Its day first, then its product, as the manual says: on sale with no day it could be asked for on any */
const sell = async (body) => {
  const r = await admin('POST', '/api/admin/hunts/tickets', body)
  if (r.status === 200) await q(`UPDATE product SET status = 'published' WHERE id = $1`, [body.product])
  return r
}
const ticket = async id => (await admin('GET', '/api/admin/hunts/tickets')).json?.tickets?.find(t => t.id === id)
const cutoff = id => q(`UPDATE hunt_ticket SET decide_at = now() - interval '1 second' WHERE id = $1`, [id])
async function book(p, date, guests, more = []) {
  const n = ++ip
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact: { name: `Holdercheck Guest${n}`, email: `${n}-${MAIL}` }, acceptTerms: true, theme: 'lake-day-out', date, guests, stops: [p.slug, ...more] }, `10.93.0.${n}`)
  if (r.json?.code) codes.push(r.json.code)
  return { ...r.json, http: r.status }
}
const checkout = async (b) => {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.94.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout for ${b.code}: ${c.status} ${c.text.slice(0, 200)}`)
  return { reference: c.json.reference, amount: c.json.amountPesewas, id: paystack.state.nextId++ }
}
/** Paystack's notice of a payment, which may come long after it was paid */
async function lands(c, paidAt) {
  paystack.state.charges.set(c.reference, { amount: c.amount, status: 'success', id: c.id, paidAt })
  await notify(H, sk, 'charge.success', { id: c.id, reference: c.reference, amount: c.amount, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${c.id}`)
  await handled(db, `charge.success:${c.id}`)
}
async function pay(b) {
  const c = await checkout(b)
  await lands(c)
  return { id: c.id, amount: c.amount }
}
const row = async b => (await q('SELECT status, cancel_reason, on_date::text AS day, total_pesewas AS total FROM booking WHERE code = $1', [b.code]))[0]
const told = async b => (await q(`SELECT m.status FROM message_log m JOIN booking b ON b.id = m.booking_id WHERE b.code = $1 AND m.kind = 'hunt_ticket'`, [b.code])).length


/** Every answer a player or a phone with the link was given, to search at the end */
const seen = []
const KEEP = process.env.KEEP_HUNT_TICKET === '1'
async function call(method, path, { token, body, ip: from } = {}) {
  const r = await fetch(`${H}${path}`, { method, headers: { ...(token ? { 'x-group-member': token } : {}), ...(from ? { 'x-forwarded-for': from } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const text = await r.text()
  seen.push(text)
  let json = null
  try { json = JSON.parse(text) }
  catch { /* not json */ }
  return { status: r.status, json, text }
}
const ADULT = 'hunt-adult-2027-01-01'
let phone = 0
/** A phone with a booking's link */
const onPhone = (link) => {
  const at = `/api/hunts/${link.split('/hunt/')[1]}`
  const from = `10.95.0.${++phone}`
  const me = { token: null, look: () => call('GET', at, { token: me.token, ip: from }), act: b => call('POST', `${at}/act`, { token: me.token, body: b, ip: from }), join: async (name, more = {}) => {
    const r = await call('POST', `${at}/join`, { body: { name, adult: ADULT, ...more }, ip: from })
    if (r.json?.token) me.token = r.json.token
    return r
  } }
  return me
}
const card = async b => (await call('GET', `/api/hunt-tickets/${b.code}?token=${encodeURIComponent(b.token)}`)).json?.card
const sale = async p => (await call('GET', `/api/hunt-tickets?product=${p.slug}`)).json?.hunt
const seats = async id => await q(`SELECT p.id, p.first_name, p.token_hash, p.adult_at, p.adult_version, p.ready_at, t.idx AS team, b.code FROM hunt_player p JOIN hunt_team t ON t.id = p.team_id JOIN booking b ON b.id = p.booking_id WHERE p.hunt_id = $1 ORDER BY b.code`, [id])
const openAsk = (t, more = {}) => ({ trail: products[0], plan: '', ticket: t, uses: ['ticaaa', 'ticbbb', 'ticccc'], title: 'Holder check hunt', date: '', from: '', to: '', teams: 3, marshals: [{ name: 'Kofi Marshal', phone: '024 777 0001' }, { name: 'Abena Marshal', phone: '024 777 0002' }], crossing: { none: true }, keepAway: 'The main road', prize: 'Lunch', checks: ['walked', 'hazards', 'cards'], ...more })
const open = (t, more) => admin('POST', '/api/admin/hunts', openAsk(t, more))

try {
  const s = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (s.status !== 200) throw new Error(`admin sign-in returned ${s.status}`)
  org = (await q(`SELECT id FROM organization WHERE slug = 'senchi'`))[0].id
  twoStepWas = (await q('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail]))[0].was
  settingsWere = await q(`SELECT key, value, updated_at FROM platform_setting WHERE key IN ('rules.hunt-tickets', 'rules.hunt-sponsors')`)
  await twoStep(true)
  await setRules('rules.hunt-tickets', { open: 'on', least: 4, most: 12, cutoffHours: 72, graceMinutes: 30, ifShort: 'refund' })
  await setRules('rules.hunt-sponsors', { open: 'on', finishPercent: 100, reportFrom: 3 })
  await switched('on')

  console.log('== its page, before anyone buys')
  const A = await product('Holder hunt one')
  const day = inDays(20)
  check(await sale(A) === null, 'a product with no hunt on sale says nothing')
  let r = await sell(ask(A, day, { least: 6, most: 14, prize: 'Lunch for the winning team' }))
  const a = r.json?.id
  const sp = await admin('POST', '/api/admin/hunts/sponsors', { kind: 'mall', name: SPONSOR, line: 'Open every day', logoUrl: 'https://example.com/logo.png' })
  made.sponsors.push(sp.json?.id)
  await admin('POST', `/api/admin/hunts/sponsors/${sp.json?.id}/switch`, { on: true, reason: 'Read and seen' })
  r = await admin('POST', '/api/admin/hunts/sponsored', { sponsor: sp.json?.id, hunt: null, ticket: a, places: ['page', 'result'], fundsPesewas: 0 })
  check(r.status === 200, `a sponsor goes on its page and its result (${r.status})`)
  let x = await sale(A)
  check(x?.sold === 0 && x.least === 6 && x.left === 14 && x.on === false && x.treasures === 3 && x.prize === 'Lunch for the winning team' && x.ifShort === 'refund', `the least, the places left, the prize and the promise (${x?.sold} of ${x?.least}, ${x?.left} left)`)
  check(x?.sponsor?.name === SPONSOR && x.sponsor.logo === null, 'its sponsor by name; a logo on another site is never loaded by a guest')

  console.log('== the card on a booking')
  const trio = await book(A, day, 3)
  check(await card(trio) === null, 'not paid for, there is no card')
  await pay(trio)
  let c = await card(trio)
  check(c?.state === 'waiting' && c.sold === 3 && c.least === 6 && c.lobby === null && c.page === `/experiences/${A.slug}`, `waiting: ${c?.sold} of ${c?.least}, a page to bring a friend to, no lobby yet`)
  check((await call('GET', `/api/hunt-tickets/${trio.code}?token=wrong.token`)).status === 404, 'without the booking\'s token there is nothing')
  const ama = await book(A, day, 1)
  await pay(ama)
  const joe = await book(A, day, 1)
  await pay(joe)
  r = await admin('POST', '/api/admin/hunts/check', openAsk(a))
  check(r.json?.blockers?.some(b => b.startsWith('Whether it goes ahead is decided on')), 'it can\'t be opened before it is decided')
  const sena = await book(A, day, 1)
  await pay(sena)
  // The text company refuses this one, so it can't be told; it is between two who can
  const refusing = createServer((_, res) => { res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'error', message: 'No credit' })) })
  await new Promise(ok => refusing.listen(Number(new URL(process.env.NUXT_SMS_API_BASE).port), ok))
  await q(`UPDATE booking SET contact_phone = '+233240000099', contact_email = NULL WHERE code = $1`, [joe.code])
  await cutoff(a)
  await job()
  c = await card(trio)
  check(c?.state === 'on' && c.sold === 6 && c.opened === false && /^\/hunt\/[A-Z]+-[A-Z0-9]{6}\.[\w-]{22}$/.test(c.lobby), `on, with its link (${c?.state}, ${c?.sold})`)
  check(await told(trio) === 1 && await told(ama) === 1, 'each ticket holder is told once that it is on')
  await job()
  check(await told(trio) === 1, 'and not again at the next run')
  const ring = async like => await q('SELECT booking_code, status, detail FROM money_attention WHERE dedupe_key LIKE $1', [like])
  check(await told(sena) === 1 && !(await ring(`untold:hunt_on:${a}:%`)).length && !(await ring(`hunt_ticket_unopened:${a}`)).length, 'one who can\'t be told stops nobody after them, and is tried again')
  await q(`UPDATE booking SET created_at = created_at - interval '2 days' WHERE code = $1`, [joe.code])
  await q(`UPDATE hunt_ticket SET decided_at = now() - interval '25 hours' WHERE id = $1`, [a])
  await job()
  let rings = await ring(`untold:hunt_on:${a}:%`)
  check(rings.length === 1 && rings[0].booking_code === joe.code && rings[0].detail.includes('Ring them'), `after a day a person rings them (${rings.map(y => y.booking_code)})`)
  refusing.close()
  await q(`UPDATE booking SET contact_phone = NULL, contact_email = $2 WHERE code = $1`, [joe.code, `joe-${MAIL}`])
  await q(`UPDATE hunt_ticket SET rules = rules || '{"openHours": 9999}' WHERE id = $1`, [a])
  await job()
  await job()
  rings = await ring(`hunt_ticket_unopened:${a}`)
  check(rings.length === 1 && rings[0].detail.includes('6 players') && rings[0].detail.includes('nobody has opened it'), `close to its start and not open: a person is told, once (${rings.length})`)
  check((await sale(A))?.on === true && (await ticket(a)).hunt === null, 'its page says it is on, and nobody has opened it yet')
  const early = onPhone(c.lobby)
  r = await early.look()
  check(r.json?.entry === 'early' && !JSON.stringify(r.json).includes('Holdercheck'), `the link works before the lobby does, and names nobody (${r.json?.entry})`)
  check((await early.join('Efuamark')).status === 409, 'nobody can take a place yet')

  console.log('== opened for the people who paid')
  r = await admin('GET', '/api/admin/hunts')
  check(r.json?.tickets?.some(t => t.id === a && t.sold === 6), 'offered where hunts are opened')
  r = await admin('POST', '/api/admin/hunts/check', openAsk(a, { marshals: [], teams: 1 }))
  check(r.json?.people === 6 && r.json.blockers.some(b => b.startsWith('6 people need')), `marshals and teams are counted on the tickets (${r.json?.people} people)`)
  // A group priced by hand may have paid without taking the day's places (before #1355)
  await q(`UPDATE slot s SET booked = booked - h.quantity FROM hold h JOIN booking b ON b.id = h.booking_id WHERE h.slot_id = s.id AND b.code = $1`, [sena.code])
  await q('DELETE FROM hold WHERE booking_id = (SELECT id FROM booking WHERE code = $1)', [sena.code])
  const both = await Promise.all([open(a), open(a)])
  const hunt = both.find(y => y.status === 200)?.json?.id
  check(both.filter(y => y.status === 200).length === 1, `opened twice at once: one hunt (${both.map(y => y.status).join(' ')})`)
  let rows = await seats(hunt)
  const teamOf = b => [...new Set(rows.filter(y => y.code === b.code).map(y => y.team))]
  const sizes = () => [0, 1, 2].map(i => rows.filter(y => y.team === i).length)
  check(rows.length === 6 && rows.every(y => !y.first_name && !y.token_hash && !y.adult_at), `a place for every ticket, and nobody in one yet (${rows.length})`)
  check(teamOf(trio).length === 1 && !sizes().includes(1), `friends are on one team, and nobody is alone (${sizes()})`)
  check((await sale(A))?.left === 6, `two marshals for six people each: twelve at most (${(await sale(A))?.left} left)`)
  check((await admin('POST', `/api/admin/hunts/${hunt}/stop`, { reason: 'Rain is coming' })).status === 409, 'before its start it is called off where the money goes back, not here')

  console.log('== the way in, and 18 and over')
  const [efua, kwame, yaa, extra] = [1, 2, 3, 4].map(() => onPhone(c.lobby))
  r = await efua.look()
  check(r.json?.entry === 'join' && r.json.tickets === 3 && r.json.people.length === 0, 'three tickets, nobody in')
  check((await efua.join('Efuamark', { adult: 'yes' })).status === 409 && (await efua.join('www.example.com')).status === 422 && (await call('POST', `/api/hunts/${c.lobby.slice(6)}/join`, { body: { name: 'Efuamark' } })).status === 400, 'without the yes, or with no name, nobody gets in')
  check((await seats(hunt)).every(y => !y.adult_at), 'and nothing is kept of a refusal')
  check((await efua.join('Efuamark')).status === 200 && !!efua.token, 'with it, a place and a key')
  const [mine] = (await seats(hunt)).filter(y => y.first_name === 'Efuamark')
  check(mine?.adult_version === ADULT && Math.abs(Date.now() - mine.adult_at.getTime()) < 60_000 && mine.token_hash.length === 64, 'the day and the wording they agreed to are kept, and the key only as its hash')
  await kwame.join('Kwamemark')
  const last = await Promise.all([yaa.join('Yaamark'), extra.join('Kojomark')])
  check(last.map(y => y.status).sort().join() === '200,409', `two phones for the last ticket: one gets it (${last.map(y => y.status).join(' ')})`)
  const solo = onPhone((await card(ama)).lobby)
  await solo.join('Amamark')
  r = await efua.look()
  const team = r.json?.teams?.find(t => t.id === r.json.me.team)
  check(r.json?.state === 'soon' && team.people.length === 3 && r.json.open === true && r.json.me.alone === false && r.json.me.together === true && r.json.treasures.length === 0, `the lobby, with their friends (${team?.people?.length})`)
  check(!r.text.includes('Amamark') && r.json.teams.some(t => t.id !== team.id && t.here + t.coming > 0), 'another team is a number, never a name')
  check(r.json.safety.length === 3 && !r.json.safety.join().includes('18'), 'three safety lines: nobody under 18 is in it')
  r = await solo.look()
  check(r.json?.me?.alone === true && r.json.teams.find(t => t.id === r.json.me.team).here + r.json.teams.find(t => t.id === r.json.me.team).coming > 1, 'somebody on their own has a team with others in it')
  check((await call('GET', `/api/hunts/${(await card(joe)).lobby.slice(6)}`, { token: efua.token })).json?.entry === 'join', 'a key is for its own booking: on another\'s link it is nobody')
  const forged = `${trio.code}.${'A'.repeat(22)}`
  check((await call('GET', `/api/hunts/${forged}`)).status === 404 && (await call('GET', `/api/bookings/${trio.code}?token=${encodeURIComponent(c.lobby.split('.')[1])}`)).status === 404, 'a made-up link opens nothing, and a real one opens no booking')

  console.log('== a changed phone')
  const fresh = onPhone(c.lobby)
  r = await fresh.look()
  const old = r.json?.people?.find(p => p.firstName === 'Efuamark')
  check(r.json?.entry === 'in' && r.json.people.length === 3, 'every ticket in: the names on this booking, to tap one\'s own')
  await efua.act({ do: 'ready', yes: 3 })
  check((await fresh.join('', { as: old.id })).status === 200 && (await fresh.look()).json?.me?.firstName === 'Efuamark' && (await fresh.look()).json.me.ready === false, 'their place goes with them, and they say the safety lines again')
  check((await efua.look()).json?.entry === 'in', 'the old phone is out')
  const theirs = (await seats(hunt)).find(y => y.code === joe.code)
  check((await onPhone(c.lobby).join('', { as: theirs.id })).status === 404, 'a place on another booking can\'t be taken over')

  console.log('== teams, late tickets, and one that is cancelled')
  const view = (await solo.look()).json
  const efuaTeam = (await kwame.look()).json.me.team
  const free = view.teams.find(t => t.id !== view.me.team && t.here + t.coming < 4)
  check((await solo.act({ do: 'team', team: free.id })).status === 200 && (await solo.look()).json.me.team === free.id, 'they can change team before the start')
  check((await solo.act({ do: 'move', member: theirs.id, team: free.id })).status === 403, 'and move nobody else')
  check((await solo.act({ do: 'ready', yes: 4 })).status === 422, 'yes is to the lines this hunt has')
  check((await kwame.act({ do: 'team', team: view.teams.find(t => t.id !== efuaTeam && t.here + t.coming < 4).id })).status === 200 && (await kwame.look()).json.me.together === false, 'on another team than their friends, the lobby doesn\'t say they are together')
  await kwame.act({ do: 'team', team: efuaTeam })
  const pair = await book(A, day, 2)
  await pay(pair)
  await job()
  rows = await seats(hunt)
  check(rows.filter(y => y.code === pair.code).length === 2 && teamOf(pair).length === 1, 'two more tickets, two more places, together')
  await admin('POST', `/api/host/senchi/bookings/${joe.code}/cancel`, { why: 'full_refund', reason: 'A check', expectRefundPesewas: 20000, expectChargePesewas: 0 }).then(y => check(y.status === 200, `staff cancel one (${y.status} ${y.status === 200 ? '' : y.text?.slice(0, 120)})`))
  await job()
  check(!(await seats(hunt)).some(y => y.code === joe.code), 'its place is free again')
  check((await book(A, day, 6)).http === 409, 'no more can buy than its marshals look after')

  console.log('== played')
  await q(`UPDATE hunt SET starts_at = now() - interval '1 minute', version = version + 1 WHERE id = $1`, [hunt])
  const cards = Object.fromEntries((await admin('GET', `/api/admin/hunts/${hunt}/cards`)).json.cards.map(y => [y.name, y.word]))
  const word = cards['The holdermark well']
  await q(`UPDATE hunt_ticket SET on_date = current_date, starts = '00:00', ends = '23:59' WHERE id = $1`, [a])
  check((await card(ama)) === null || (await card(ama)).started === true, 'begun, the booking doesn\'t say "before the start"')
  await q(`UPDATE hunt_ticket SET on_date = $2, starts = '10:00', ends = '12:00' WHERE id = $1`, [a, day])
  check((await fresh.act({ do: 'word', word })).status === 409, 'no find before the safety lines')
  await fresh.act({ do: 'ready', yes: 3 })
  r = await fresh.act({ do: 'word', word })
  check(r.status === 200 && r.json?.found === 'ticaaa', `a card's word counts for a ticket holder's team (${r.status})`)
  check((await q('SELECT member_id FROM hunt_find WHERE hunt_id = $1', [hunt]))[0]?.member_id === null, 'the find is the team\'s')
  for (const y of [kwame, yaa.token ? yaa : extra]) await y.act({ do: 'ready', yes: 3 })
  check((await solo.look()).json.sponsor === null, 'no sponsor on the map or the leaderboard')
  const before = (await seats(hunt)).length
  await admin('POST', `/api/host/senchi/bookings/${sena.code}/cancel`, { why: 'full_refund', reason: 'A check', expectRefundPesewas: 20000, expectChargePesewas: 0 })
  await job()
  check((await seats(hunt)).length === before, 'once it has started nobody is taken out')
  const shown = seen.join('\n')
  const unfound = ['The holdermark gate', 'The holdermark mango', cards['The holdermark gate'], cards['The holdermark mango'], word]
  check(!unfound.some(w => shown.includes(w)) && !/6\.218|0\.087/.test(shown), 'no answer held a word, a spot or a treasure not found yet')
  check(!shown.includes(MAIL) && !shown.includes('Holdercheck Guest'), 'nor who bought a ticket')
  // A clip shared (#1337): one more, with nothing of whose, and no other phone is told that something happened
  const clip = (token, body) => call('POST', `/api/hunts/${c.lobby.split('/hunt/')[1]}/clip`, { token, body, ip: '10.95.1.1' })
  const [v0] = await q('SELECT version, updated_at, clips_shared FROM hunt WHERE id = $1', [hunt])
  const went = await Promise.all([clip(fresh.token), clip(fresh.token), clip(kwame.token, { clip: 'x'.repeat(2000) })])
  const [v1] = await q('SELECT version, updated_at, clips_shared FROM hunt WHERE id = $1', [hunt])
  check(v0.clips_shared === 0 && went.every(y => y.status === 204 && !y.text) && v1.clips_shared === 3 && v1.version === v0.version && v1.updated_at.getTime() === v0.updated_at.getTime(), `three clips shared: a number, and nothing else changes (${went.map(y => y.status).join(' ')}; ${v1.clips_shared})`)
  check((await clip(null)).status === 401 && (await clip('x'.repeat(43))).status === 401 && (await q('SELECT clips_shared FROM hunt WHERE id = $1', [hunt]))[0].clips_shared === 3, 'a stranger with the link adds nothing')
  await q(`UPDATE hunt SET ends_at = now() - interval '1 second', version = version + 1 WHERE id = $1`, [hunt])
  r = await fresh.look()
  check(await card(trio) === null, 'over, the booking no longer says it\'s on')
  check(r.json?.state === 'over' && r.json.sponsor?.name === SPONSOR && r.json.teams.find(t => t.id === r.json.me.team).finds.length === 1, 'over: who won, and the sponsor under it')
  await job()
  const report = (await admin('GET', '/api/admin/hunts/sponsors')).json?.sponsored?.find(y => y.sponsor === SPONSOR)?.report
  check(report?.held === true && report.players === 3 && report.finishers === 0, `the sponsor's counts come from the hunt that was played (${JSON.stringify(report)})`)

  console.log('== moved, and it doesn\'t suit')
  const B = await product('Holder hunt two')
  const [m1, m2] = [inDays(21), inDays(28)]
  const m = (await sell(ask(B, m1, { least: 5, ifShort: 'move', moveTo: m2, agreed: true, prize: '' }))).json?.id
  const [stays, goes] = [await book(B, m1, 2), await book(B, m1, 1)]
  await pay(stays)
  await pay(goes)
  // A partner still to answer, so the site can't move it: a person does
  const hand = await book(B, m1, 1)
  await pay(hand)
  await q(`UPDATE booking SET status = 'awaiting_partner' WHERE code = $1`, [hand.code])
  const back = b => call('POST', `/api/hunt-tickets/${b.code}/back`, { body: { token: b.token } })
  check((await back(goes)).status === 409, 'nothing to ask for before it moves')
  await q(`UPDATE hunt_ticket SET decide_at = now() - interval '31 minutes' WHERE id = $1`, [m])
  for (let i = 0; i < 5; i++) await job()
  await q(`UPDATE booking SET status = 'paid' WHERE code = $1`, [hand.code])
  r = await admin('POST', `/api/host/senchi/bookings/${hand.code}/move`, { date: m2, reason: 'Too few players', keepPrice: true, partnersAgreed: true })
  const byHand = (await admin('GET', `/api/host/senchi/bookings/${hand.code}/cancel?why=guest`)).json
  check(r.status === 200 && (await card(hand))?.state === 'moved' && byHand?.refundPesewas === 20000 && byHand.termsApply === false, `moved by a person, the promise is the same (${r.status} ${r.json?.message ?? ''}, ${(await card(hand))?.state}, ${byHand?.refundPesewas})`)
  c = await card(goes)
  check(c?.state === 'moved' && c.onDate === m2 && c.movedFrom === m1 && c.asked === false, `the card says where it went (${c?.state}, ${c?.onDate})`)
  const asks = await Promise.all([back(goes), back(goes)])
  check(asks.every(y => y.status === 200) && (await card(goes)).asked === true, 'asked twice at once, asked')
  const wanted = await q(`SELECT detail FROM money_attention WHERE booking_code = $1 AND dedupe_key LIKE 'hunt_ticket_back:%'`, [goes.code])
  check(wanted.length === 1 && wanted[0].detail.includes('cancel the booking') && !['cancelled', 'refunded'].includes((await row(goes)).status), 'one item for a person, and no money has moved by itself')
  check((await ticket(m)).sold === 3, 'whoever asked isn\'t counted for the second day')
  const keep = (b, who = admin) => who('POST', `/api/admin/hunts/tickets/${m}/keep`, { code: b.code, confirm: true })
  check((await keep(goes, person(H))).status === 401 && (await keep(hand)).status === 409, 'only a sys-admin gives a ticket back, and only to somebody who asked')
  check((await back(hand)).status === 200 && (await ticket(m)).askedBack.sort().join() === [goes.code, hand.code].sort().join(), 'the list names those waiting')
  check((await keep(hand)).status === 200 && (await ticket(m)).sold === 3 && (await card(hand)).asked === false && (await ring(`hunt_ticket_back:%`)).filter(y => y.booking_code === hand.code).every(y => y.status === 'resolved'), 'a changed mind: their ticket counts again, and nobody cancels it')
  check((await back(hand)).status === 200 && (await ring(`hunt_ticket_back:%`)).filter(y => y.booking_code === hand.code && y.status === 'open').length === 1, 'and asked again, a person is told again')
  await q(`UPDATE hunt_ticket SET least = 2 WHERE id = $1`, [m])
  await cutoff(m)
  await job()
  const terms = (await admin('GET', `/api/host/senchi/bookings/${goes.code}/cancel?why=guest`)).json
  check((await ticket(m)).status === 'going' && terms?.refundPesewas === 20000 && terms.termsApply === false, `staff get to it after the second count: all of it still goes back (${terms?.refundPesewas})`)
  check((await back(stays)).status === 409, 'too late to ask once it is counted again')
  c = await card(stays)
  check(c?.state === 'on' && c.sold === 2, 'whoever stayed is on')

  console.log('== called off')
  const o = (await open(m, { trail: B.id, teams: 2, title: 'Holder check two', marshals: [{ name: 'Kofi Marshal', phone: '024 777 0001' }] })).json?.id
  const stayer = onPhone(c.lobby)
  await stayer.join('Abenamark')
  const link = c.lobby
  r = await admin('POST', `/api/admin/hunts/tickets/${m}/off`, { reason: 'The river is too high', players: 2, confirm: true })
  check(r.status === 200 && (await stayer.look()).json?.stoppedReason === 'The river is too high', `its lobby says why (${r.status})`)
  await job()
  c = await card(stays)
  check(c?.state === 'off' && c.backPesewas === 40000 && c.calledOff === 'The river is too high', `off, and what is on its way back (${c?.state}, ${c?.backPesewas})`)
  const late = onPhone(link)
  r = await late.look()
  check(r.status === 200 && r.json.entry === 'gone' && (await late.join('Esimark')).status === 409 && (await stayer.look()).status === 200, `nobody new gets in on its real link (${r.status} ${r.json?.entry})`)

  console.log('== forgotten')
  await q(`UPDATE hunt SET created_at = now() - interval '300 days', starts_at = now() - interval '201 days', ends_at = now() - interval '200 days' WHERE id = $1`, [hunt])
  await q('UPDATE booking SET forgotten_at = now() WHERE code = $1', [stays.code])
  await job()
  rows = await seats(hunt)
  const [h] = await q('SELECT marshals, keep_away, prize FROM hunt WHERE id = $1', [hunt])
  check(rows.every(y => !y.first_name && !y.token_hash) && rows.filter(y => y.adult_at && y.adult_version === ADULT).length === 4 && h.marshals.length === 0 && !h.keep_away, `long over: no name, key or number, and the days they said 18 or over stay (${rows.filter(y => y.adult_at).length})`)
  check((await seats(o)).every(y => !y.first_name && !y.token_hash), 'a guest who asked to be forgotten: theirs go at once')

  await setRules('rules.hunt-tickets', { open: 'off', least: 4, most: 12, cutoffHours: 72, graceMinutes: 30, ifShort: 'refund' })
  const C = await product('Holder hunt three')
  await q(`UPDATE product SET status = 'published' WHERE id = $1`, [C.id])
  await waitFor(async () => (await admin('GET', '/api/admin/hunts/tickets')).json?.rules?.open, v => v === 'off')
  check(await sale(C) === null, 'with the switch off a product\'s page is any experience\'s')
  const events = (await q(`SELECT DISTINCT action FROM activity_event WHERE subject_id = ANY($1)`, [[goes.code, hunt, m]])).map(y => y.action)
  check(['hunt_ticket.asked_back', 'hunt.opened', 'hunt_ticket.called_off'].every(y => events.includes(y)), `each step has its event (${events.join(' ')})`)
  const logs = process.env.SERVER_LOG
  if (logs) {
    const log = readFileSync(logs, 'utf8')
    check(!new RegExp(`${MAIL}|Holdercheck Guest|Efuamark|Amamark|Abenamark`).test(log) && !log.includes(trio.code + '.') && !/POST \/api\/hunts\/\S+\/clip 204/.test(log), 'no guest, player, link or shared clip in the server\'s log')
  }

  if (KEEP) {
    // For the browser checks: one on sale with a ticket sold, and one open with a player in
    await setRules('rules.hunt-tickets', { open: 'on', least: 4, most: 12, cutoffHours: 72, graceMinutes: 30, ifShort: 'refund' })
    await waitFor(async () => (await admin('GET', '/api/admin/hunts/tickets')).json?.rules?.open, v => v === 'on')
    const [on, played] = [await product('Hill Town Hunt'), await product('Garden Hunt')]
    await sell(ask(on, inDays(25), { least: 8, most: 24, ifShort: 'move', moveTo: inDays(32), agreed: true, prize: 'Lunch for the winning team' }))
    const waiting = await book(on, inDays(25), 2)
    await pay(waiting)
    const k = (await sell(ask(played, inDays(26), { least: 2, prize: '' }))).json.id
    const holder = await book(played, inDays(26), 3)
    await pay(holder)
    await pay(await book(played, inDays(26), 1))
    await cutoff(k)
    await job()
    await open(k, { trail: played.id, title: 'Garden Hunt', teams: 2 })
    const link = (await card(holder)).lobby
    await onPhone(link).join('Efua')
    const page = b => `/booking/${b.code}?token=${encodeURIComponent(b.token)}`
    writeFileSync('.hunt-ticket-pages', [`/experiences/${on.slug}`, link, page(waiting), page(holder)].join(' '))
    products.length = 0
    codes.length = 0
    made.sponsors.length = 0
    settingsWere = await q(`SELECT key, value, updated_at FROM platform_setting WHERE key IN ('rules.hunt-tickets', 'rules.hunt-sponsors')`)
  }
}
catch (err) {
  check(false, `it ran to the end: ${err.stack}`)
}
finally {
  const quiet = (sql, params) => q(sql, params).catch(e => console.error(`  not cleared: ${e.message}`))
  await quiet('DELETE FROM hunt_sponsor WHERE sponsor_id = ANY($1)', [made.sponsors])
  await quiet('DELETE FROM sponsor WHERE id = ANY($1)', [made.sponsors])
  await quiet('DELETE FROM hunt WHERE ticket_id IN (SELECT id FROM hunt_ticket WHERE product_id = ANY($1))', [products])
  await quiet('DELETE FROM hunt_ticket_booking WHERE ticket_id IN (SELECT id FROM hunt_ticket WHERE product_id = ANY($1))', [products])
  await quiet('DELETE FROM hunt_ticket WHERE product_id = ANY($1)', [products])
  await quiet('DELETE FROM money_attention WHERE booking_code = ANY($1)', [codes])
  await quiet('DELETE FROM payment_event WHERE event_key = ANY($1)', [eventKeys])
  const mine = 'booking_id IN (SELECT id FROM booking WHERE code = ANY($1))'
  for (const t of ['payment_refund WHERE payment_id IN (SELECT id FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1)))', `receipt WHERE ${mine}`, `message_log WHERE ${mine}`, `payment WHERE ${mine}`, `hold WHERE ${mine}`, `booking_line WHERE ${mine}`, `booking_payer WHERE ${mine}`, 'booking WHERE code = ANY($1)']) await quiet(`DELETE FROM ${t}`, [codes])
  await quiet('DELETE FROM product WHERE id = ANY($1)', [products])
  await quiet(`DELETE FROM platform_setting WHERE key IN ('rules.hunt-tickets', 'rules.hunt-sponsors')`)
  for (const s of settingsWere ?? []) await quiet('INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, $3)', [s.key, s.value, s.updated_at])
  if (twoStepWas != null) await twoStep(twoStepWas)
  await boss.stop({ graceful: false }).catch(() => {})
  await db.end()
  paystack.close()
}
console.log(failures.length ? `\n${failures.length} FAILED:\n- ${failures.join('\n- ')}` : '\nAll hunt holder checks passed')
process.exit(failures.length ? 1 : 0)
