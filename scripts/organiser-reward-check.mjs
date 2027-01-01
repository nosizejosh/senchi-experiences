#!/usr/bin/env node
/**
 * The organiser's reward end to end (#1100, D493), against a running server,
 * its database and the stand-in Paystack on port 4010 (as split-check.mjs):
 *
 * - off to begin with; only a sys-admin with two-step sign-in changes it, inside
 *   its bounds; a booking made while it was off never has it;
 * - at eight people and the whole place, the plan says so before anyone pays,
 *   to people in the plan alone and with no amount;
 * - seven paid shares change nothing; the eighth takes exactly one place off,
 *   once however often the notice comes, and what the organiser had paid goes
 *   back to them, once; nobody else's share moves;
 * - the organiser who hasn't paid is never asked: the booking is paid without them;
 * - a trip whose margin doesn't cover the place says nothing and keeps its price,
 *   and no booking ends below what its partner is owed;
 * - a share someone covered doesn't count; two last shares at once give one reward;
 * - a booking keeps the numbers it was made with; a split paid by deposit works too;
 * - money given back on the trip counts against the room for it; an organiser
 *   with a goodwill gets the rest; a refund Paystack refuses is a person's, never
 *   asked again, and holds up nobody's receipt; a gift card may be the last
 *   payment; once the booking ends the plan costs its full price again;
 * - moved to a day whose price has no room for the place, given or promised:
 *   staff are told first, nothing moves without their word for exactly that, and
 *   the plan says a promised one is off (#1334);
 * - the event log has each once, and no name or number is in the server's log.
 *
 * Usage: SERVER_LOG=server.log node scripts/organiser-reward-check.mjs http://localhost:3000
 * Needs what split-check.mjs needs. Removes what it made. Refuses NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, fakePaystack, handled, inDays, notify, sleep, waitFor, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const adminEmail = adminEmails.split(',')[0].trim()

const { check, failures } = checker()
const fake = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
const one = async (q, a) => (await db.query(q, a)).rows[0]
const TAG = randomUUID().slice(0, 6)
// A place is GH₵400 on both. Rich: the partner has GH₵200 of it, so one place fits from three people up. Thin: GH₵380, so nine people leave GH₵180 and it doesn't
const PRICE = 40_000
const RICH = { slug: `test-reward-rich-${TAG}`, net: 20_000 }
const THIN = { slug: `test-reward-thin-${TAG}`, net: 38_000 }
// Mid: GH₵320, so three people have room for half a place at GH₵400 and for none at GH₵375 (#1334)
const MID = { slug: `test-reward-mid-${TAG}`, net: 32_000 }
const NAMES = ['Zuberi', 'Ybette', 'Xolani', 'Wambui', 'Vusumuzi', 'Uzoma', 'Tendai', 'Sekai', 'Rutendo']
let phone = 0
const codes = new Set()
const groups = new Set()
const eventKeys = []
const products = []
const RULES = '/api/admin/rules/organiser_reward'
let was
let cardId = null
let ip = 0

const jar = new Map()
async function call(method, path, body, token, signedIn = true) {
  const headers = { origin: H, 'x-forwarded-for': `10.31.${Math.floor(++ip / 200)}.${ip % 200}` }
  if (signedIn && jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (token) headers['x-group-member'] = token
  const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
  if (signedIn) {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [p] = c.split(';')
      const i = p.indexOf('=')
      if (p.slice(i + 1)) jar.set(p.slice(0, i), p.slice(i + 1))
    }
  }
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* not JSON */ }
  return { status: res.status, json, text }
}
const view = (code, token) => call('GET', `/api/groups/${code}`, undefined, token).then(r => r.json)
const split = (g, body) => call('POST', `/api/groups/${g.code}/split`, body, g.tokens[0])
const save = patch => withTwoStep(db, adminEmail, async () => {
  const now = (await call('GET', RULES)).json
  const r = await call('PUT', RULES, { settings: { ...now.settings, ...patch }, reason: 'Organiser reward check', basedOn: now.updatedAt })
  if (r.status !== 200) throw new Error(`${RULES} returned ${r.status} ${r.text.slice(0, 200)}`)
})

/** A plan for `n` people, all on its list; organiser first */
async function group(n, slug) {
  const next = () => `+4477009006${String(phone++).padStart(2, '0')}`
  const r = await call('POST', '/api/groups', { plan: { theme: 'anniversary-or-birthday', name: 'Reward check', date: inDays(40), guests: n, stops: [{ product: slug, label: 'Reward check stop' }] }, firstName: NAMES[0], phone: next() })
  if (r.status !== 201) throw new Error(`sharing returned ${r.status}: ${r.text.slice(0, 200)}`)
  groups.add(r.json.code)
  const g = { code: r.json.code, tokens: [r.json.token] }
  for (let i = 1; i < n; i++) g.tokens.push((await call('POST', `/api/groups/${g.code}/join`, { firstName: NAMES[i], phone: next() })).json.token)
  for (const t of g.tokens) await call('POST', `/api/groups/${g.code}/act`, { do: 'coming' }, t)
  return g
}
async function book(g) {
  const r = await call('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(40), guests: 1, stops: ['as-the-plan'], group: g.code, idempotencyKey: randomUUID(), contact: { name: 'Reward check organiser', email: 'reward-check@example.com' }, acceptTerms: true }, g.tokens[0])
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 300)}`)
  codes.add(r.json.code)
  g.booking = r.json.code
  g.link = r.json.token
}
/** Split equally between everyone in the plan */
async function splitAll(g) {
  const v = await view(g.code, g.tokens[0])
  const members = v.members.filter(m => m.id !== v.me.id).map(m => m.id)
  const p = await split(g, { do: 'preview', method: 'equal', members })
  const r = await split(g, { do: 'start', method: 'equal', members, expect: p.json?.shares?.map(s => s.sharePesewas) })
  if (r.status !== 200) throw new Error(`split returned ${r.status}: ${r.text.slice(0, 200)}`)
}
/** Person `i` (0 the organiser) opens their checkout */
const checkout = async (g, i) => (await call('POST', `/api/groups/${g.code}/pay`, {}, g.tokens[i])).json
/** Paystack says it was paid */
async function settle(co) {
  const id = fake.state.nextId++
  fake.state.charges.set(co.reference, { amount: co.amountPesewas, status: 'success', id })
  const data = { id, reference: co.reference, amount: co.amountPesewas, currency: 'GHS', status: 'success', channel: 'mobile_money', paid_at: new Date().toISOString(), customer: { email: 'payer@example.com', phone: '+447700900600', first_name: 'Sekai' } }
  eventKeys.push(`charge.success:${id}`)
  await notify(H, sk, 'charge.success', data)
  const row = await handled(db, `charge.success:${id}`)
  return { id, row, again: () => notify(H, sk, 'charge.success', data) }
}
const pays = async (g, i) => settle(await checkout(g, i))
const row = g => one(`SELECT id, status, total_pesewas AS total, discount_pesewas AS off, organiser_reward_pesewas AS reward, deposit_pesewas AS deposit, balance_pesewas AS balance, promo_code, tax_breakdown->>'totalPesewas' AS taxed, rules->'organiser_reward' AS terms FROM booking WHERE code = $1`, [g.booking])
const shares = async g => (await db.query('SELECT share_pesewas FROM booking_payer p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 ORDER BY number', [g.booking])).rows.map(r => r.share_pesewas)
const backTo = async (g, n) => (await db.query(`SELECT r.amount_pesewas AS amount, r.reason FROM payment_refund r JOIN payment p ON p.id = r.payment_id JOIN booking_payer y ON y.id = p.payer_id JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND y.number = $2`, [g.booking, n])).rows
const events = async g => Number((await one(`SELECT count(*) AS n FROM activity_event WHERE action = 'booking.organiser_reward' AND subject_id = $1`, [g.booking])).n)
const owed = async g => Number((await one(`SELECT sum(units * unit_net_pesewas) AS n FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1`, [g.booking])).n)

try {
  const deal = await one(`SELECT p.id, p.host_organization_id AS host, p.partner_organization_id AS partner FROM partnership p JOIN organization h ON h.id = p.host_organization_id JOIN organization o ON o.id = p.partner_organization_id WHERE h.slug = 'senchi' AND o.slug = 'dodi-world'`)
  if (!deal) throw new Error('Seed the catalogue first (senchi and dodi-world)')
  for (const p of [RICH, THIN, MID]) {
    const id = randomUUID()
    await db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES ($1, $2, $3, $4, $5, 'experience', 'Reward check stop', 'per_person', $6, $7, 'instant', 'published', true, true, current_date)`, [id, deal.host, deal.partner, deal.id, p.slug, p.net, PRICE])
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 200, current_date)`, [deal.host, id])
    products.push(id)
  }
  let r = await call('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  was = (await one(`SELECT value FROM platform_setting WHERE key = 'rules.organiser_reward'`))?.value ?? null
  await db.query(`DELETE FROM platform_setting WHERE key = 'rules.organiser_reward'`)

  console.log('== off to begin with, and who may change it')
  r = await call('GET', RULES)
  check(r.status === 200 && JSON.stringify(r.json.settings) === JSON.stringify({ reward: 'off', people: 8, percent: 100 }), `off, eight people, the whole place (${JSON.stringify(r.json?.settings)})`)
  check((await call('GET', RULES, undefined, undefined, false)).status === 401, 'signed out can\'t read it')
  check([401, 403].includes((await call('PUT', RULES, { settings: { reward: 'on', people: 8, percent: 100 }, reason: 'No', basedOn: null }, undefined, false)).status), 'or change it')
  const now = (await call('GET', RULES)).json
  await withTwoStep(db, adminEmail, async () => {
    for (const bad of [{ people: 1 }, { percent: 101 }]) {
      const x = await call('PUT', RULES, { settings: { ...now.settings, reward: 'on', ...bad }, reason: 'Out of bounds', basedOn: now.updatedAt })
      check(x.status === 422 && /a whole number from/.test(x.json?.statusMessage ?? ''), `out of bounds is refused: ${JSON.stringify(bad)} (${x.status} ${x.json?.statusMessage})`)
    }
  })
  const off = await group(3, RICH.slug)
  check((await view(off.code, off.tokens[0])).reward === null, 'off: a plan says nothing about it')
  await book(off)
  check((await row(off)).terms === null, 'and a booking made now keeps no reward')

  console.log('== nine people, eight others: said before anyone pays, given on the eighth share')
  await save({ reward: 'on' })
  const g = await group(9, RICH.slug)
  let v = await view(g.code, g.tokens[0])
  check(v.reward?.state === 'ahead' && v.reward.mine && v.reward.people === 8 && v.reward.percent === 100, `the organiser is told before booking (${JSON.stringify(v.reward)})`)
  v = await view(g.code, g.tokens[1])
  check(v.reward?.state === 'ahead' && !v.reward.mine, 'so is everyone in the plan')
  check(!/pesewas/i.test(JSON.stringify(v.reward)), 'with no amount in it')
  check((await view(g.code, undefined)).reward === null, 'someone with only the link isn\'t')
  await book(g)
  const fee = await one(`SELECT coalesce((value->>'feeBp')::int, 195) AS n FROM (SELECT 1) x LEFT JOIN platform_setting ON key = 'rules.paystack'`)
  const kept = (await row(g)).terms ?? {}
  check(kept.feeBp === fee.n && kept.people === 8 && kept.percent === 100, `the booking keeps its terms (${JSON.stringify((await row(g)).terms)})`)
  await splitAll(g)
  v = await view(g.code, g.tokens[0])
  check(v.reward?.state === 'counting' && v.reward.paid === 0 && v.reward.who === NAMES[0], `split, nobody paid: counting from none (${JSON.stringify(v.reward)})`)
  await pays(g, 0)
  check((await view(g.code, g.tokens[1])).reward?.paid === 0, 'the organiser\'s own share doesn\'t count')
  for (let i = 1; i <= 7; i++) await pays(g, i)
  let b = await row(g)
  check(b.total === 9 * PRICE && b.reward === 0 && b.status === 'awaiting_payment' && (await view(g.code, g.tokens[0])).reward.paid === 7, `seven paid: still the full price (${b.total}, ${b.status})`)
  const eighth = await pays(g, 8)
  await waitFor(() => backTo(g, 1), x => x.length > 0)
  b = await row(g)
  check(b.total === 8 * PRICE && b.reward === PRICE && b.off === PRICE && b.promo_code === 'organiser-place', `the eighth takes one place off: 9 × GH₵400 is now 8 × GH₵400 (${b.total}, off ${b.reward})`)
  check(b.status === 'paid' && Number(b.taxed) === b.total && b.deposit === b.total * 0.3 && b.deposit + b.balance === b.total, `the booking is paid, its taxes and its 30% deposit on the new total (${b.status}, ${b.deposit}, ${b.taxed})`)
  check(b.total >= await owed(g), `and not below what the partner is owed (${b.total} ≥ ${await owed(g)})`)
  check((await shares(g)).join() === ['', ...Array(8).fill(PRICE)].join(), `nobody else's share moved (${await shares(g)})`)
  check(JSON.stringify(await backTo(g, 1)) === JSON.stringify([{ amount: PRICE, reason: 'overpaid' }]), `the organiser's GH₵400 goes back in full (${JSON.stringify(await backTo(g, 1))})`)
  check((await backTo(g, 9)).length === 0, 'and nothing of the eighth\'s')
  const asked = fake.state.refunds.length
  await eighth.again()
  await sleep(1500) // nothing should happen, so there is nothing to wait for
  b = await row(g)
  check(b.total === 8 * PRICE && fake.state.refunds.length === asked && await events(g) === 1, `the same notice again changes nothing, and it is in the event log once (${b.total}, ${await events(g)})`)
  v = await view(g.code, g.tokens[3])
  check(v.reward?.state === 'given' && v.reward.who === NAMES[0], `the plan says it was given (${JSON.stringify(v.reward)})`)
  const bv = (await call('GET', `/api/bookings/${g.booking}?token=${encodeURIComponent(g.link)}`)).json
  check(bv.organiserRewardPesewas === PRICE && bv.promoCode === null && bv.totalPesewas === 8 * PRICE, 'the booking page has it as the organiser\'s place, not as a code')

  console.log('== nobody asks an organiser who hasn\'t paid; a booking keeps its numbers')
  await save({ people: 2 })
  const h = await group(3, RICH.slug)
  await book(h)
  await splitAll(h)
  await save({ people: 5, percent: 50 })
  // Both last shares land at the same moment: one reward
  const [c1, c2] = [await checkout(h, 1), await checkout(h, 2)]
  await Promise.all([settle(c1), settle(c2)])
  b = await row(h)
  check(b.status === 'paid' && b.total === 2 * PRICE && b.reward === PRICE && await events(h) === 1, `made at two people and the whole place, it stays so; two shares at once give one reward (${b.status}, ${b.total}, ${await events(h)})`)
  check((await checkout(h, 0)).reference === undefined, 'the organiser has nothing to pay')
  await splitAll(off)
  await pays(off, 1)
  await pays(off, 2)
  b = await row(off)
  check(b.total === 3 * PRICE && b.reward === 0 && b.status === 'awaiting_payment', `the booking made while it was off still costs what it did (${b.total})`)

  console.log('== a trip with too little of ours in it')
  await save({ people: 8, percent: 100 })
  const t = await group(9, THIN.slug)
  check((await view(t.code, t.tokens[0])).reward === null, 'nothing is promised')
  await save({ people: 2 })
  const u = await group(3, THIN.slug)
  await book(u)
  await splitAll(u)
  check((await row(u)).terms?.people === 2 && (await view(u.code, u.tokens[0])).reward === null, 'nor once booked, though the reward was on')
  await pays(u, 1)
  await pays(u, 2)
  b = await row(u)
  check(b.total === 3 * PRICE && b.reward === 0 && b.status === 'awaiting_payment' && b.total - PRICE < await owed(u), `two have paid: the price stays, since ${b.total - PRICE} would be under the ${await owed(u)} owed`)

  console.log('== a covered share, half a place, and a split paid by deposit')
  const c = await group(4, RICH.slug)
  await book(c)
  await splitAll(c)
  await split(c, { do: 'cover', payer: 2 })
  await pays(c, 2)
  check((await row(c)).reward === 0, 'a share the organiser covered isn\'t someone who paid: one so far')
  await pays(c, 3)
  b = await row(c)
  check(b.reward === PRICE && (await shares(c))[0] === PRICE && b.status === 'awaiting_payment', `with two, their own place comes off and what they covered stays theirs (${await shares(c)}, ${b.status})`)
  await save({ percent: 50 })
  const d = await group(3, RICH.slug)
  await book(d)
  // The occasion pays a split by deposit, as split-check.mjs has it: 30% now, the rest 7 days before
  await db.query(`UPDATE booking SET policy = policy || '{"splitPays":"deposit"}'::jsonb WHERE code = $1`, [d.booking])
  await splitAll(d)
  const deposit = (await row(d)).deposit
  for (const i of [0, 1, 2]) await pays(d, i)
  b = await row(d)
  check(b.status === 'confirmed' && b.reward === 0 && deposit === 36_000, `every deposit in: confirmed, and a deposit isn't a share (${b.status}, ${b.reward}, ${deposit})`)
  await pays(d, 1)
  await pays(d, 2)
  b = await row(d)
  check(b.reward === PRICE / 2 && b.total === 3 * PRICE - PRICE / 2 && b.deposit === deposit && b.balance === b.total - deposit && b.status === 'confirmed', `both have paid the rest: half the organiser's place comes off what is left (${b.total}, ${b.deposit} + ${b.balance})`)
  const last = await checkout(d, 0)
  check(last.amountPesewas === PRICE / 2 - deposit / 3, `the organiser pays the other half, less their deposit (${last.amountPesewas})`)
  await settle(last)
  check((await row(d)).status === 'paid', 'and the booking is paid')

  console.log('== money that went back, a refund Paystack refuses, a gift card, a booking that ended')
  await save({ percent: 100 })
  const goodwill = (g, n, amount) => db.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status) SELECT gen_random_uuid(), p.organization_id, p.booking_id, p.id, $3, 'admin', 'processed' FROM payment p JOIN booking b ON b.id = p.booking_id JOIN booking_payer y ON y.id = p.payer_id WHERE b.code = $1 AND y.number = $2 AND p.status = 'success'`, [g.booking, n, amount])
  // GH₵1,200, GH₵600 owed, a fee of GH₵23.40: a place leaves GH₵176.60, which a goodwill of GH₵200 takes
  const e = await group(3, RICH.slug)
  await call('POST', `/api/groups/${e.code}/act`, { do: 'organiser', member: (await view(e.code, e.tokens[0])).members.find(m => !m.organiser).id }, e.tokens[0])
  v = await view(e.code, e.tokens[0])
  check(v.reward?.state === 'ahead' && v.reward.several && !v.reward.mine, `with two organisers neither is told it is theirs (${JSON.stringify(v.reward)})`)
  await book(e)
  await splitAll(e)
  await pays(e, 1)
  await goodwill(e, 2, 20_000)
  await pays(e, 2)
  b = await row(e)
  check(b.reward === 0 && b.total === 3 * PRICE && (await view(e.code, e.tokens[0])).reward?.state === 'gone', `after a goodwill of GH₵200 a place no longer fits: none is given, and the plan says so (${b.total})`)
  const f = await group(3, RICH.slug)
  await book(f)
  await splitAll(f)
  await pays(f, 0)
  await goodwill(f, 1, 2_000)
  await pays(f, 1)
  await pays(f, 2)
  await waitFor(() => backTo(f, 1), x => x.length > 1)
  check((await backTo(f, 1)).map(x => x.amount).sort().join() === '2000,38000', `an organiser with a goodwill already gets the rest of what they paid (${JSON.stringify(await backTo(f, 1))})`)
  const m = await group(3, RICH.slug)
  await book(m)
  await splitAll(m)
  await pays(m, 0)
  await pays(m, 1)
  fake.state.refundRefused = true
  const no = await pays(m, 2)
  const raised = await one(`SELECT kind FROM money_attention WHERE booking_code = $1 AND kind = 'refund_not_started'`, [m.booking])
  const receipts = (await waitFor(async () => (await db.query(`SELECT y.number FROM receipt r JOIN payment p ON p.id::text = r.subject_id::text JOIN booking_payer y ON y.id = p.payer_id JOIN booking b ON b.id = p.booking_id WHERE b.code = $1`, [m.booking])).rows.map(x => x.number), x => x.includes(3)))
  fake.state.refundRefused = false
  check(no.row?.state === 'processed' && receipts.includes(3) && !!raised, `Paystack refuses the organiser's refund: a person is told, and the last payer still gets a receipt (${no.row?.state}, ${receipts}, ${raised?.kind})`)
  const before = fake.state.refunds.length
  await no.again()
  await db.query(`UPDATE payment_event SET state = 'received' WHERE event_key = $1`, [`charge.success:${no.id}`])
  await no.again()
  await waitFor(() => one('SELECT state FROM payment_event WHERE event_key = $1', [`charge.success:${no.id}`]), x => x.state === 'processed', { forMs: 8000 }).catch(() => {})
  check(fake.state.refunds.length === before && (await db.query(`SELECT 1 FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1`, [m.booking])).rows.length === 1, 'and it is never asked for again from here')
  const w = await group(3, RICH.slug)
  await book(w)
  await splitAll(w)
  await pays(w, 0)
  await pays(w, 1)
  const card = `SNX-${[0, 1, 2].map(() => Array.from({ length: 4 }, () => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[Math.floor(Math.random() * 32)]).join('')).join('-')}`
  cardId = (await one(`INSERT INTO gift_card (id, code, code_last4, status, source, amount_pesewas, balance_pesewas, valid_until, extend_days, issued_at) VALUES (gen_random_uuid(), $1, $2, 'active', 'sale', 500000, 500000, current_date + 365, 30, now()) RETURNING id`, [card, card.slice(-4)])).id
  r = await call('POST', `/api/bookings/${w.booking}/gift-card`, { token: w.link, code: card, payer: 3 })
  check(r.status === 200 && (await row(w)).reward === PRICE && (await backTo(w, 1))[0]?.amount === PRICE, `a gift card as the last payment gives it too, and the organiser is refunded (${r.status} ${r.json?.statusMessage ?? ''}, ${JSON.stringify(await backTo(w, 1))})`)
  // One rewarded and then ended: planned again, it costs what it costs
  await db.query(`UPDATE booking SET status = 'expired' WHERE code = $1`, [c.booking])
  v = await view(c.code, c.tokens[0])
  check(v.total?.totalPesewas === 4 * PRICE, `once the booking ends the plan shows its full price again (${v.total?.totalPesewas})`)

  console.log('== moved to a day with less in it for us (#1334)')
  // GH₵400 each with GH₵320 the partner's: half a place fits. At GH₵375 each it doesn't: 3 × 375 - 200 is GH₵925, and GH₵960 and a fee of GH₵18.04 are owed
  const price = n => db.query('UPDATE product SET guest_price_pesewas = $2 WHERE slug = $1', [MID.slug, n])
  const box = (g, q = '') => call('GET', `/api/host/senchi/bookings/${g.booking}/move?date=${inDays(41)}${q}`)
  const moves = (g, p, more = {}) => call('POST', `/api/host/senchi/bookings/${g.booking}/move`, { date: p.to, reason: 'Reward check', partnersAgreed: true, shares: Object.fromEntries(p.shares.map(s => [s.number, s.changePesewas])), ...more })
  const byDeposit = async () => {
    const x = await group(3, MID.slug)
    await book(x)
    await db.query(`UPDATE booking SET policy = policy || '{"splitPays":"deposit"}'::jsonb WHERE code = $1`, [x.booking])
    await splitAll(x)
    for (const i of [0, 1, 2]) await pays(x, i)
    return x
  }
  await save({ people: 2, percent: 50 })
  const k = await byDeposit()
  await pays(k, 1)
  await pays(k, 2)
  b = await row(k)
  check(b.reward === PRICE / 2 && b.status === 'confirmed' && b.total === 100_000, `half a place is off, and the organiser still has some to pay (${b.total}, ${b.status})`)
  r = await box(k)
  check(r.status === 200 && r.json.reward === null, `another day at the same price: nothing to say (${r.status} ${JSON.stringify(r.json?.reward)})`)
  await price(37_500)
  r = await box(k)
  check(r.json?.reward?.kind === 'short' && r.json.reward.shortPesewas === 5_304 && r.json.reward.key === 'short:5304', `a day at GH₵375: staff are told it is GH₵53.04 under what is owed (${JSON.stringify(r.json?.reward)})`)
  check((await box(k, '&keepPrice=true')).json?.reward === null, 'not if the price is kept')
  const first = r.json
  for (const [what, more] of [['without a word about it', {}], ['ticked for another amount', { reward: 'short:1' }]]) {
    r = await moves(k, first, more)
    check(r.status === 409 && r.json?.data?.reward === true && (await row(k)).total === 100_000, `${what}, nothing moves (${r.status} ${r.json?.statusMessage ?? ''})`)
  }
  r = await moves(k, first, { reward: first.reward.key })
  b = await row(k)
  const said = await one(`SELECT facts FROM activity_event WHERE action = 'booking.date_changed' AND subject_id = $1 ORDER BY at DESC LIMIT 1`, [k.booking])
  check(r.status === 200 && b.total === 92_500 && b.reward === PRICE / 2, `ticked: it moves, and the place stays free (${r.status} ${r.json?.statusMessage ?? ''}, ${b.total}, ${b.reward})`)
  check(said?.facts?.belowOwedPesewas === 5_304 && said.facts.reward === 'no_longer_fits', `and the booking's history has it (${JSON.stringify(said?.facts)})`)
  await price(PRICE)
  const q = await byDeposit()
  check((await view(q.code, q.tokens[0])).reward?.state === 'counting', 'promised, nobody has paid a whole share: the plan counts')
  await price(37_500)
  r = await box(q)
  check(r.json?.reward?.kind === 'lost' && r.json.reward.key === 'lost', `the same day would take the promise back: staff are told (${JSON.stringify(r.json?.reward)})`)
  const second = r.json
  r = await moves(q, second)
  check(r.status === 409 && (await view(q.code, q.tokens[0])).reward?.state === 'counting', `without a person's word it stands (${r.status})`)
  r = await moves(q, second, { reward: 'lost' })
  v = await view(q.code, q.tokens[1])
  check(r.status === 200 && v.reward?.state === 'moved' && !/pesewas/i.test(JSON.stringify(v.reward)), `ticked: it moves, and the plan says there is no longer a place, with no amount (${r.status} ${r.json?.statusMessage ?? ''}, ${JSON.stringify(v.reward)})`)
  await pays(q, 1)
  await pays(q, 2)
  check((await row(q)).reward === 0, 'two have paid: no place, as the plan says')
  await price(PRICE)
  r = await call('GET', `/api/host/senchi/bookings/${q.booking}/move?date=${inDays(40)}`)
  check(r.json?.reward === null, `and back to a day with room, there is nothing to tick (${JSON.stringify(r.json?.reward)})`)

  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(!log.includes('4477009006') && !NAMES.some(n => log.includes(n)), 'the server log has nobody\'s number or name')
  }
}
finally {
  if (was) await db.query(`INSERT INTO platform_setting (key, value) VALUES ('rules.organiser_reward', $1) ON CONFLICT (key) DO UPDATE SET value = $1`, [JSON.stringify(was)]).catch(() => {})
  else await db.query(`DELETE FROM platform_setting WHERE key = 'rules.organiser_reward'`)
  const ids = [...codes]
  const mine = 'booking_id IN (SELECT id FROM booking WHERE code = ANY($1))'
  await db.query('DELETE FROM money_attention WHERE booking_code = ANY($1)', [ids])
  for (const table of ['receipt', 'payer_reminder', 'payment_refund', 'payment']) await db.query(`DELETE FROM ${table} WHERE ${mine}`, [ids]).catch(() => {})
  await db.query('DELETE FROM booking WHERE code = ANY($1)', [ids])
  if (cardId) {
    await db.query('DELETE FROM gift_card_entry WHERE gift_card_id = $1', [cardId])
    await db.query('DELETE FROM gift_card WHERE id = $1', [cardId])
  }
  await db.query('DELETE FROM group_plan WHERE code = ANY($1)', [[...groups]])
  await db.query('DELETE FROM payment_event WHERE event_key = ANY($1)', [eventKeys])
  await db.query('DELETE FROM slot WHERE product_id = ANY($1)', [products])
  await db.query('DELETE FROM product WHERE id = ANY($1)', [products])
  await db.end()
  fake.close()
}

if (failures.length) {
  console.error(`\n${failures.length} organiser reward check(s) failed`)
  process.exit(1)
}
console.log('\nAll organiser reward checks passed')
