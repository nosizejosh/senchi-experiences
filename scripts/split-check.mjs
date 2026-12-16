#!/usr/bin/env node
/**
 * Split payment end to end (#101, D177, D178, D179), against a running
 * server, its database and the stand-in Paystack on port 4010
 * (scripts/lib/money-test.mjs; the server has NUXT_PAYSTACK_API_BASE and a
 * test key, as smoke.yml does):
 *
 * - only an organiser of the plan books it, from the plan the server keeps,
 *   once at a time; members see the booking, readers don't;
 * - equal, by-choices and custom shares are worked out on the server and add
 *   up to the total; a member can't split; nothing a person sends sets an
 *   amount;
 * - three payers, each with their own reference (<code>-1, -P2-1, -P3-…) and
 *   receipt; the booking waits, its places held to the deadline, and
 *   confirms only when the last share is in, by the notice and Paystack's
 *   verify; a notice twice changes nothing;
 * - a payer abandons checkout and pays later with a new attempt; the old
 *   attempt going through too is refunded, never counted for someone else;
 * - someone who can't pay drops out, and someone leaving the plan does too:
 *   the others' shares go up and the page shows it; the organiser covers a
 *   share; the deadline passes with a share unpaid: the places go and
 *   everyone who paid is refunded in full; a share after that is refunded;
 * - no payer's name or number in a stored notice or the server log.
 *
 * Usage: SERVER_LOG=server.log node scripts/split-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, the super-admin
 * env (booking is open to sys-admins before NUXT_PUBLIC_BOOKING_OPEN) and the
 * catalogue seeds. Removes what it made. Refuses NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, fakePaystack, handled, inDays, notify, sleep } from './lib/money-test.mjs'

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

const { check, failures } = checker()
const fake = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
const SLUG = `test-split-check-${randomUUID().slice(0, 6)}`
const PRICE = 41_100
const PHONES = ['447700900401', '447700900402', '447700900403', '447700900404', '447700900405', '447700900406', '447700900407', '447700900408']
const codes = new Set()
const groups = new Set()
const eventKeys = []
let productId = null
let ip = 0

// One cookie jar (the sys-admin, who may book before booking opens) and, per call, a member's token
const jar = new Map()
async function call(method, path, body, token) {
  const headers = { origin: H, 'x-forwarded-for': `10.30.${Math.floor(++ip / 200)}.${ip % 200}` }
  if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (token) headers['x-group-member'] = token
  const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [p] = c.split(';')
    const i = p.indexOf('=')
    if (p.slice(i + 1)) jar.set(p.slice(0, i), p.slice(i + 1))
  }
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* not JSON */ }
  return { status: res.status, json, text }
}
const view = (code, token) => call('GET', `/api/groups/${code}`, undefined, token).then(r => r.json)
const split = (code, token, body) => call('POST', `/api/groups/${code}/split`, body, token)
const payShare = (code, token, body = {}) => call('POST', `/api/groups/${code}/pay`, body, token)

/** A plan for `n` people, each a member on the list; returns its code and tokens, organiser first */
async function group(names, phoneFrom) {
  const plan = { theme: 'anniversary-or-birthday', name: 'Split check', date: inDays(30), guests: names.length, stops: [{ product: SLUG, label: 'Split check cruise' }] }
  const r = await call('POST', '/api/groups', { plan, firstName: names[0], phone: `+${PHONES[phoneFrom]}` })
  if (r.status !== 201) throw new Error(`sharing returned ${r.status}: ${r.text.slice(0, 200)}`)
  groups.add(r.json.code)
  const tokens = [r.json.token]
  for (let i = 1; i < names.length; i++) tokens.push((await call('POST', `/api/groups/${r.json.code}/join`, { firstName: names[i], phone: `+${PHONES[phoneFrom + i]}` })).json.token)
  for (const t of tokens) await call('POST', `/api/groups/${r.json.code}/act`, { do: 'coming' }, t)
  return { code: r.json.code, tokens }
}
async function book(g, token) {
  return call('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 1, stops: ['not-what-is-booked'], group: g.code, idempotencyKey: randomUUID(), contact: { name: 'Split check organiser', phone: '+447700900401' }, acceptTerms: true }, token)
}
/** Paystack says `reference` was paid, and sends the notice; waits for the job */
async function paid(reference, amount = PRICE) {
  const id = fake.state.nextId++
  fake.state.charges.set(reference, { amount, status: 'success', id })
  const data = { id, reference, amount, currency: 'GHS', status: 'success', channel: 'mobile_money', paid_at: new Date().toISOString(), customer: { email: 'payer@example.com', phone: '+447700900402', first_name: 'Kwame' } }
  await notify(H, sk, 'charge.success', data)
  eventKeys.push(`charge.success:${id}`)
  return { id, row: await handled(db, `charge.success:${id}`), again: () => notify(H, sk, 'charge.success', data) }
}
const bookingRow = code => db.query('SELECT status, split, hold_expires_at, total_pesewas FROM booking WHERE code = $1', [code]).then(r => r.rows[0])
const slot = () => db.query('SELECT held, booked FROM slot WHERE product_id = $1 AND on_date = $2', [productId, inDays(30)]).then(r => r.rows[0])

try {
  const host = (await db.query("SELECT organization_id FROM product WHERE slug = 'senchi-f2' LIMIT 1")).rows[0]?.organization_id
  if (!host) throw new Error('Seed the catalogue first (senchi-f2 missing)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Split check cruise', 'per_person', $3, 'instant', 'published', true, true, current_date)
    RETURNING id`, [host, SLUG, PRICE])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 20, current_date)`, [host, productId])
  let r = await call('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)

  console.log('== booking a shared plan (D177)')
  const A = await group(['Ama', 'Kwame', 'Esi'], 0)
  r = await book(A, A.tokens[1])
  check(r.status === 403, `a member who isn't an organiser can't book it (${r.status})`)
  r = await book(A, undefined)
  check(r.status === 403, `nor can anyone without the group's token (${r.status})`)
  r = await book(A, A.tokens[0])
  check(r.status === 201 && r.json?.status === 'awaiting_payment' && r.json.totalPesewas === 3 * PRICE, `the organiser books the plan the server keeps, not the request's: 3 × GH₵411 (${r.status}, ${r.json?.totalPesewas})`)
  const codeA = r.json.code
  codes.add(codeA)
  const tokenA = r.json.token
  r = await book(A, A.tokens[0])
  check(r.status === 409 && r.json?.statusMessage?.includes(codeA), `a group books one plan at a time (${r.status})`)
  let v = await view(A.code)
  check(v.booking === null, 'a reader sees no booking or money')
  v = await view(A.code, A.tokens[1])
  check(v.booking?.code === codeA && v.booking.split === null && v.booking.link === null, 'a member sees the booking, not its private link')
  v = await view(A.code, A.tokens[0])
  check(v.booking?.link?.startsWith(`/booking/${codeA}?token=`) && v.booking.bookedBy === v.me.id, 'an organiser gets the booking page\'s link; the booker is payer 1')
  const [kwame, esi] = ['Kwame', 'Esi'].map(n => v.members.find(m => m.firstName === n).id)

  console.log('== working out the shares on the server')
  r = await split(A.code, A.tokens[1], { do: 'preview', method: 'equal', members: [esi] })
  check(r.status === 403, `a member can't split (${r.status})`)
  r = await split(A.code, A.tokens[0], { do: 'preview', method: 'equal', members: [kwame, esi] })
  const sum = s => s.reduce((n, x) => n + x.sharePesewas, 0)
  check(r.status === 200 && r.json.shares.map(s => s.sharePesewas).join() === `${PRICE},${PRICE},${PRICE}` && sum(r.json.shares) === 3 * PRICE, `equal: three shares of GH₵411 (${r.json?.shares?.map(s => s.sharePesewas)})`)
  check(Math.abs(Date.parse(r.json.deadline) - (Date.now() + 24 * 3_600_000)) < 120_000, `the deadline is 24 hours away (${r.json.deadline})`)
  r = await split(A.code, A.tokens[0], { do: 'preview', method: 'choices', members: [kwame, esi] })
  check(r.status === 200 && sum(r.json.shares) === 3 * PRICE, `by choices adds up to the total (${r.json?.shares?.map(s => s.sharePesewas)})`)
  r = await split(A.code, A.tokens[0], { do: 'preview', method: 'custom', members: [kwame, esi], amounts: [60_000, 40_000, 20_000] })
  check(r.status === 400 && /have to come to 1233\.00/.test(r.json?.statusMessage ?? ''), `custom shares that don't add up are refused (${r.json?.statusMessage})`)
  r = await split(A.code, A.tokens[0], { do: 'preview', method: 'custom', members: [kwame, esi], amounts: [60_000, 40_000, 23_300] })
  check(r.status === 200 && sum(r.json.shares) === 3 * PRICE, 'custom shares that add up are taken')
  r = await split(A.code, A.tokens[0], { do: 'preview', method: 'equal', members: [kwame, kwame] })
  check(r.status === 400, `the same person twice is refused (${r.status})`)
  r = await split(A.code, A.tokens[0], { do: 'start', method: 'equal', members: [kwame, esi] })
  check(r.status === 200, `the organiser splits it equally (${r.status})`)
  r = await split(A.code, A.tokens[0], { do: 'start', method: 'equal', members: [kwame] })
  check(r.status === 409, `it can't be split twice (${r.status})`)
  let b = await bookingRow(codeA)
  const holds = (await db.query("SELECT expires_at FROM hold h JOIN booking b ON b.id = h.booking_id WHERE b.code = $1 AND h.status = 'active'", [codeA])).rows
  check(b.split === 'equal' && holds.length === 1 && Math.abs(new Date(holds[0].expires_at) - new Date(b.hold_expires_at)) < 1000 && new Date(b.hold_expires_at) - Date.now() > 23 * 3_600_000, 'the places stay held until the deadline')
  v = await view(A.code, A.tokens[1])
  check(v.booking.payers.map(p => `${p.number}:${p.firstName}:${p.sharePesewas}`).join() === `1:Ama:${PRICE},2:Kwame:${PRICE},3:Esi:${PRICE}` && v.booking.payers.find(p => p.me)?.number === 2, 'the group page lists each payer\'s share by first name, and marks mine')
  check(!JSON.stringify(v).includes('447700900'), 'no payer\'s number on the group page')

  console.log('== each pays their own share, by their own reference')
  r = await payShare(A.code, undefined)
  check(r.status === 401, `paying needs the member's token (${r.status})`)
  r = await payShare(A.code, A.tokens[1], { amountPesewas: 100, payer: 3 })
  check(r.status === 200 && r.json.reference === `${codeA}-P2-1` && r.json.amountPesewas === PRICE && fake.state.inits.at(-1)?.amount === PRICE, `Kwame's checkout: ${r.json?.reference} for his share; the amount sent is ignored (${r.json?.amountPesewas})`)
  check(fake.state.inits.at(-1)?.callback_url?.endsWith(`/g/${A.code}?paid=1`), 'Paystack sends him back to the group page')
  r = await payShare(A.code, A.tokens[1])
  check(r.json?.reused === true && r.json.reference === `${codeA}-P2-1`, 'a second tap opens the same checkout')
  r = await payShare(A.code, A.tokens[2])
  check(r.json?.reference === `${codeA}-P3-1`, `Esi's checkout: ${r.json?.reference}`)
  r = await call('POST', `/api/bookings/${codeA}/pay`, { token: tokenA })
  check(r.json?.reference === `${codeA}-1` && r.json.amountPesewas === PRICE, `Ama pays from the booking page: ${r.json?.reference}, her share (${r.json?.amountPesewas})`)
  const late = await call('POST', `/api/groups/${A.code}/join`, { firstName: 'Abena', phone: `+${PHONES[7]}` })
  r = await payShare(A.code, late.json?.token)
  check(r.status === 404, `someone with no share has nothing to pay (${r.status})`)

  let p = await paid(`${codeA}-P2-1`)
  b = await bookingRow(codeA)
  let s = await slot()
  check(p.row?.state === 'processed' && b.status === 'awaiting_payment' && s.held === 3 && s.booked === 0, `Kwame's share is in; the booking waits for the rest, places still held (${b.status}, held ${s.held}, booked ${s.booked})`)
  await p.again()
  await sleep(1500)
  check((await db.query('SELECT count(*)::int AS n FROM payment_event WHERE event_key = $1', [`charge.success:${p.id}`])).rows[0].n === 1 && (await db.query("SELECT count(*)::int AS n FROM payment WHERE reference = $1 AND status = 'success'", [`${codeA}-P2-1`])).rows[0].n === 1, 'the same notice twice is stored and applied once')
  r = await payShare(A.code, A.tokens[1])
  check(r.status === 409, `Kwame has nothing more to pay (${r.status})`)

  // Esi leaves Paystack's page; half an hour later she pays with a new attempt
  await db.query("UPDATE payment SET created_at = now() - interval '31 minutes' WHERE reference = $1", [`${codeA}-P3-1`])
  r = await payShare(A.code, A.tokens[2])
  check(r.json?.reference === `${codeA}-P3-2` && r.json.reused === false, `after 30 minutes she gets a new attempt: ${r.json?.reference}`)
  p = await paid(`${codeA}-P3-2`)
  check((await bookingRow(codeA)).status === 'awaiting_payment', 'two of three shares: still waiting')
  // Her first attempt goes through as well (both checkouts were open): it's extra, and goes back to her
  const refundsBefore = fake.state.refunds.length
  p = await paid(`${codeA}-P3-1`)
  await sleep(1500)
  b = await bookingRow(codeA)
  check(b.status === 'awaiting_payment' && fake.state.refunds.length === refundsBefore + 1 && fake.state.refunds.at(-1).transaction === p.id, `her second payment never stands in for Ama's share: refunded in full, the booking still waits (${b.status}, ${p.row?.note})`)

  p = await paid(`${codeA}-1`)
  b = await bookingRow(codeA)
  s = await slot()
  check(b.status === 'paid' && s.held === 0 && s.booked === 3, `Ama's share is the last: the booking is confirmed and paid, its places booked (${b.status}, held ${s.held}, booked ${s.booked})`)
  v = await view(A.code, A.tokens[2])
  check(v.booking.status === 'paid' && v.booking.payers.every(x => x.leftPesewas === 0) && v.booking.paidPesewas >= 3 * PRICE, 'the group page shows everyone paid')
  await sleep(2000)
  const receipts = (await db.query("SELECT count(distinct r.subject_id)::int AS n FROM receipt r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.kind = 'payment'", [codeA]).catch(() => ({ rows: [{ n: -1 }] }))).rows[0].n
  check(receipts >= 3, `a receipt for each payer's payment (${receipts})`)
  const stored = (await db.query('SELECT data::text AS d FROM payment_event WHERE event_key = ANY($1)', [eventKeys])).rows.map(x => x.d).join()
  check(!/447700900|payer@|Kwame/.test(stored), 'no payer\'s number, email or name in a stored notice')

  console.log('== dropping out, covering, and the deadline (D178)')
  const B = await group(['Yaa', 'Kojo', 'Efua', 'Kofi'], 2)
  r = await book(B, B.tokens[0])
  const codeB = r.json?.code
  codes.add(codeB)
  v = await view(B.code, B.tokens[0])
  const ids = ['Kojo', 'Efua', 'Kofi'].map(n => v.members.find(m => m.firstName === n).id)
  r = await split(B.code, B.tokens[0], { do: 'start', method: 'equal', members: ids })
  check(r.status === 201 || r.status === 200, `a second group splits four ways (${r.status})`)
  r = await payShare(B.code, B.tokens[1])
  p = await paid(r.json.reference)
  r = await split(B.code, B.tokens[1], { do: 'drop', payer: 3 })
  check(r.status === 403, `Kojo can't take Efua out (${r.status})`)
  r = await split(B.code, B.tokens[2], { do: 'drop', payer: 3 })
  v = await view(B.code, B.tokens[0])
  const share = n => v.booking.payers.find(x => x.number === n)
  check(r.status === 200 && share(3).status === 'dropped' && share(1).sharePesewas + share(2).sharePesewas + share(4).sharePesewas === 4 * PRICE && share(2).leftPesewas > 0, `Efua can't pay: her share is spread over the other three, Kojo now owes ${share(2)?.leftPesewas} more`)
  await call('POST', `/api/groups/${B.code}/act`, { do: 'leave' }, B.tokens[3])
  v = await view(B.code, B.tokens[0])
  check(share(4).status === 'dropped' && share(1).sharePesewas + share(2).sharePesewas === 4 * PRICE, `Kofi leaves the plan before paying: he drops out too, and the shares still add up (${share(1).sharePesewas} + ${share(2).sharePesewas})`)
  r = await split(B.code, B.tokens[0], { do: 'cover', payer: 2 })
  v = await view(B.code, B.tokens[0])
  check(r.status === 200 && share(2).status === 'covered' && share(2).sharePesewas === PRICE && share(1).sharePesewas === 3 * PRICE, `the organiser covers the rest of Kojo's share (${share(1).sharePesewas} for Yaa)`)
  const linkB = (await view(B.code, B.tokens[0])).booking.link
  r = await call('POST', `/api/bookings/${codeB}/pay`, { token: decodeURIComponent(linkB.split('token=')[1]) })
  check(r.json?.amountPesewas === 3 * PRICE, `Yaa's checkout is for her share with Kojo's rest (${r.json?.amountPesewas})`)
  const yaaRef = r.json?.reference
  // The deadline passes before Yaa pays
  await db.query("UPDATE booking SET hold_expires_at = now() - interval '1 second' WHERE code = $1", [codeB])
  await db.query("UPDATE hold SET expires_at = now() - interval '1 second' WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'active'", [codeB])
  const kojoPaid = p.id
  const boss = new PgBoss({ connectionString: url })
  boss.on('error', () => {})
  await boss.start()
  await boss.send('bookings.holds', {})
  let refunded = false
  for (let i = 0; i < 30 && !refunded; i++) {
    await sleep(1000)
    refunded = fake.state.refunds.some(x => x.transaction === kojoPaid)
  }
  await boss.stop({ graceful: false })
  b = await bookingRow(codeB)
  check(b.status === 'expired' && refunded && fake.state.refunds.find(x => x.transaction === kojoPaid)?.amount === undefined, `the deadline passed with a share unpaid: the booking expired and Kojo got his whole share back (${b.status}, refund ${refunded})`)
  check((await db.query("SELECT count(*)::int AS n FROM money_attention WHERE booking_code = $1 AND kind = 'payment_refunded'", [codeB])).rows[0].n >= 1, 'and it\'s listed for Josh in System → Payments')
  p = await paid(yaaRef, 3 * PRICE)
  await sleep(1500)
  check(fake.state.refunds.some(x => x.transaction === p.id) && (await bookingRow(codeB)).status === 'expired', `a share paid after the deadline goes back; the booking stays expired (${p.row?.note})`)

  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(!PHONES.some(n => log.includes(n)) && !/Kwame|Efua|Kojo/.test(log), 'the server log has no payer\'s number or name')
  }
}
finally {
  const ids = [...codes].filter(Boolean)
  if (ids.length) {
    await db.query('DELETE FROM money_attention WHERE booking_code = ANY($1)', [ids])
    await db.query('DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [ids]).catch(() => {})
    await db.query('DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [ids])
    await db.query('DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [ids])
    await db.query('DELETE FROM booking WHERE code = ANY($1)', [ids])
  }
  if (groups.size) await db.query('DELETE FROM group_plan WHERE code = ANY($1)', [[...groups]])
  if (eventKeys.length) await db.query('DELETE FROM payment_event WHERE event_key = ANY($1)', [eventKeys])
  if (productId) {
    await db.query('DELETE FROM slot WHERE product_id = $1', [productId])
    await db.query('DELETE FROM product WHERE id = $1', [productId])
  }
  await db.end()
  fake.close()
}

if (failures.length) {
  console.error(`\n${failures.length} split check(s) failed`)
  process.exit(1)
}
console.log('\nAll split checks passed')
