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
 * - shares that changed since the preview aren't saved (409);
 * - someone who can't pay drops out, and someone leaving the plan does too:
 *   the shares of those who still owe go up (never someone paid in full) and
 *   the page shows it; a payer whose share rose pays twice and gets the
 *   extra back, even part of a payment; the organiser covers a share; the
 *   last share after the deadline never confirms it; at the deadline the
 *   places go and everyone who paid is refunded in full, and a refund
 *   Paystack refused is never sent again by the sweep;
 * - cancelling a split booking 10 days out refunds each payer their own part;
 * - System → Groups and split payment (#548): signed out refused, two-step
 *   sign-in to save, bounds checked, audited; a group booking held for the
 *   minutes set and the deadline the hours set; an occasion that pays a split
 *   by deposit asks each for their deposit part, confirms on the last one,
 *   then asks for the rest of each share;
 * - the tracker (#102): members see who has paid, amounts only when an
 *   organiser shows them; reminders by text to each payer after the split,
 *   once; an organiser's Remind, once every six hours per payer;
 * - a team budget (#103): organisers only, one amount; the company pays up
 *   to the allowance for each person and each person the rest; one
 *   payment and receipt for the company; nobody over it, nothing to split;
 * - a team trip linked to a company record (#614, D253): only staff link it,
 *   never to another host's company; the plan, split and receipt use the
 *   record's name and the organisers' own stays; no split under an invoice
 *   for the whole trip; the company's invoice bills its share only and is
 *   paid only by its own payments; its page lists the trip with what it
 *   paid; a plan with no budget takes the company's default allowance;
 * - a day the host prices (#534): not split before its quote; once quoted it
 *   splits with a deadline no later than the quote's last day, stays a quote
 *   until every share is in, can't be priced again or moved, and at the
 *   deadline it ends and everyone who paid is refunded;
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
import { checker, fakePaystack, handled, inDays, notify, paidOrder, runJob, sleep, waitFor } from './lib/money-test.mjs'
import { readTheLog } from './lib/the-log.mjs'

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
await readTheLog(db)
const SLUG = `test-split-check-${randomUUID().slice(0, 6)}`
const PRICE = 41_100
const PHONES = ['447700900401', '447700900402', '447700900403', '447700900404', '447700900405', '447700900406', '447700900407', '447700900408', '447700900409']
const codes = new Set()
const groups = new Set()
const cardIds = new Set()
const companies = new Set()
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
async function group(names, phoneFrom, theme = 'anniversary-or-birthday') {
  const plan = { theme, name: 'Split check', date: inDays(30), guests: names.length, stops: [{ product: SLUG, label: 'Split check cruise' }] }
  const r = await call('POST', '/api/groups', { plan, firstName: names[0], phone: `+${PHONES[phoneFrom]}` })
  if (r.status !== 201) throw new Error(`sharing returned ${r.status}: ${r.text.slice(0, 200)}`)
  groups.add(r.json.code)
  const tokens = [r.json.token]
  for (let i = 1; i < names.length; i++) tokens.push((await call('POST', `/api/groups/${r.json.code}/join`, { firstName: names[i], phone: `+${PHONES[phoneFrom + i]}` })).json.token)
  for (const t of tokens) await call('POST', `/api/groups/${r.json.code}/act`, { do: 'coming' }, t)
  return { code: r.json.code, tokens }
}
async function book(g, token) {
  return call('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 1, stops: ['not-what-is-booked'], wishes: ['Something taken off the plan since'], group: g.code, idempotencyKey: randomUUID(), contact: { name: 'Split check organiser', phone: '+447700900401' }, acceptTerms: true }, token)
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
/** The booking page as its booker sees it (#600): Next up's title and line, and the Pay button's words */
async function bookingPage(code, token) {
  const html = (await call('GET', `/booking/${code}?token=${encodeURIComponent(token)}`)).text
  return {
    title: html.match(/id="next-h"[^>]*>([^<]*)</)?.[1]?.replace(/&#39;/g, "'") ?? 'no Next up',
    line: html.match(/id="next-h"[^>]*>[^<]*<\/h2><p[^>]*>([^<]*)</)?.[1]?.replace(/&#39;/g, "'") ?? '',
    label: html.match(/<button[^>]*>\s*(Pay[^<]*GH₵[\d,.]+)\s*</)?.[1] ?? 'no Pay button'
  }
}
const ghs = p => `GH₵${(p / 100).toLocaleString('en-GH', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: p % 100 ? 2 : 0 })}`
/** Which refunds Paystack was asked for from the `from`th on, and whose: printed when a count of them is off (#927) */
async function printAskedSince(from) {
  const more = fake.state.refunds.slice(from)
  const rows = (await db.query('SELECT r.id::text AS id, r.status, r.reason, b.code, p.reference FROM payment_refund r JOIN payment p ON p.id = r.payment_id JOIN booking b ON b.id = r.booking_id WHERE r.id::text = ANY($1)', [more.map(x => x.reference)])).rows
  for (const x of more) {
    const r = rows.find(r => r.id === x.reference)
    console.log(`     asked: transaction ${x.transaction}, ${x.amount}, ref ${x.reference}: ${r ? `${r.code}, ${r.reference}, ${r.reason}, ${r.status}` : 'no refund row'}`)
  }
}
const slot = () => db.query('SELECT held, booked FROM slot WHERE product_id = $1 AND on_date = $2', [productId, inDays(30)]).then(r => r.rows[0])

try {
  const host = (await db.query("SELECT organization_id FROM product WHERE slug = 'senchi-f2' LIMIT 1")).rows[0]?.organization_id
  if (!host) throw new Error('Seed the catalogue first (senchi-f2 missing)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Split check cruise', 'per_person', $3, 'instant', 'published', true, true, current_date)
    RETURNING id`, [host, SLUG, PRICE])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 60, current_date)`, [host, productId]) // room for every group here: a sold-out day takes no booking or request (#734)
  let r = await call('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)

  console.log('== booking a shared plan (D177)')
  const A = await group(['Ama', 'Kwame', 'Esi'], 0)
  await call('POST', `/api/groups/${A.code}/act`, { do: 'wishes', wishes: { add: [{ at: '', text: 'A cot, please' }, { at: '15:00', text: 'A nap' }] } }, A.tokens[0])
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
  const askedOf = async code => (await db.query(`SELECT n.body FROM booking_note n JOIN booking b ON b.id = n.booking_id WHERE b.code = $1`, [code])).rows.map(x => x.body)
  check((await askedOf(codeA)).join() === 'From the guest\'s plan: A cot, please; 15:00 A nap', `the plan's wishes reach the host on the booking, and never the request's own, which an older page may still hold (#868) (${await askedOf(codeA)})`)
  check((await call('POST', `/api/groups/${A.code}/act`, { do: 'wishes', wishes: { remove: [{ at: '', text: 'A cot, please' }] } }, A.tokens[0])).status === 409, 'from then on they can\'t be changed on the plan, before it is paid too')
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
  r = await split(A.code, A.tokens[0], { do: 'start', method: 'equal', members: [kwame, esi], expect: [PRICE, PRICE, PRICE + 1] })
  check(r.status === 409 && !(await bookingRow(codeA)).split, `shares that differ from what the organiser saw: 409, nothing saved (${r.status})`)
  r = await split(A.code, A.tokens[0], { do: 'start', method: 'equal', members: [kwame, esi], expect: [PRICE, PRICE, PRICE] })
  check(r.status === 200, `the organiser splits it equally, as previewed (${r.status})`)
  r = await split(A.code, A.tokens[0], { do: 'start', method: 'equal', members: [kwame] })
  check(r.status === 409, `it can't be split twice (${r.status})`)
  let b = await bookingRow(codeA)
  const holds = (await db.query("SELECT expires_at FROM hold h JOIN booking b ON b.id = h.booking_id WHERE b.code = $1 AND h.status = 'active'", [codeA])).rows
  check(b.split === 'equal' && holds.length === 1 && Math.abs(new Date(holds[0].expires_at) - new Date(b.hold_expires_at)) < 1000 && new Date(b.hold_expires_at) - Date.now() > 23 * 3_600_000, 'the places stay held until the deadline')
  v = await view(A.code, A.tokens[0])
  check(v.booking.payers.map(p => `${p.number}:${p.firstName}:${p.sharePesewas}`).join() === `1:Ama:${PRICE},2:Kwame:${PRICE},3:Esi:${PRICE}`, 'the organiser sees each payer\'s share by first name')
  v = await view(A.code, A.tokens[1])
  check(v.booking.payers.map(p => `${p.number}:${p.firstName}:${p.sharePesewas}:${p.state}`).join() === `1:Ama:null:owes,2:Kwame:${PRICE}:owes,3:Esi:null:owes` && v.booking.payers.find(p => p.me)?.number === 2 && v.booking.paidPesewas === null && v.booking.paidCount.of === 3, 'a member sees who has paid and their own share, not the others\' amounts (#102, D217)')
  check(!JSON.stringify(v).includes('447700900'), 'no payer\'s number on the group page')

  console.log('== the tracker and reminders (#102, D217, D218)')
  r = await split(A.code, A.tokens[1], { do: 'amounts', show: true })
  check(r.status === 403, `a member can't show the amounts (${r.status})`)
  r = await split(A.code, A.tokens[0], { do: 'amounts', show: true })
  v = await view(A.code, A.tokens[1])
  check(r.status === 200 && v.booking.payers.every(p => p.sharePesewas === PRICE) && v.booking.paidPesewas === 0, 'an organiser shows everyone\'s amounts to the group')
  await split(A.code, A.tokens[0], { do: 'amounts', show: false })
  v = await view(A.code, A.tokens[2])
  check(v.booking.payers.filter(p => p.sharePesewas !== null).length === 1, 'and hides them again')
  // Kwame's number is a Ghana mobile, so his texts are held by the outbox (D88); Esi's isn't, and there's no text route outside Ghana yet
  await db.query("UPDATE booking_payer SET phone = '+233240000098' WHERE number = 2 AND booking_id = (SELECT id FROM booking WHERE code = $1)", [codeA])
  {
    const rb = new PgBoss({ connectionString: url })
    rb.on('error', () => {})
    await rb.start()
    await runJob(db, rb, 'booking.split_reminders')
    const rows = (await db.query("SELECT bp.number, pr.round, pr.channel, pr.status FROM payer_reminder pr JOIN booking_payer bp ON bp.id = pr.payer_id JOIN booking b ON b.id = pr.booking_id WHERE b.code = $1 ORDER BY bp.number", [codeA])).rows
    check(rows.map(x => `${x.number}:${x.round}:${x.channel}`).join() === '2:start:sms,3:start:sms', `the first reminder goes by text to Kwame and Esi, not to Ama who split it (${rows.map(x => `${x.number}:${x.round}:${x.channel}:${x.status}`).join()})`)
    await runJob(db, rb, 'booking.split_reminders')
    const again = (await db.query('SELECT count(*)::int AS n FROM payer_reminder pr JOIN booking b ON b.id = pr.booking_id WHERE b.code = $1', [codeA])).rows[0].n
    check(again === 2, `the next run sends nothing more (${again} rows)`)
    const seen = (await view(A.code, A.tokens[0])).booking.payers
    check(seen.find(p => p.number === 3)?.unreachable === true && seen.find(p => p.number === 2)?.unreachable === false, 'organisers see that Esi\'s number can\'t be texted yet')
    await rb.stop({ graceful: false })
  }
  r = await split(A.code, A.tokens[1], { do: 'remind', payer: 3 })
  check(r.status === 403, `a member can't remind others (${r.status})`)
  r = await split(A.code, A.tokens[0], { do: 'remind', payer: 2 })
  check(r.status === 200 && r.json.sent === 1, `an organiser reminds Kwame (${r.status}, ${r.json?.sent})`)
  r = await split(A.code, A.tokens[0], { do: 'remind', payer: 2 })
  check(r.status === 409 && /6 hours/.test(r.json?.statusMessage ?? ''), `not again within 6 hours (${r.status})`)
  r = await split(A.code, A.tokens[0], { do: 'remind', payer: 3 })
  check(r.status === 409 && /Esi couldn't be reached/.test(r.json?.statusMessage ?? ''), `a number nothing can reach yet is said, not counted as sent (${r.json?.statusMessage})`)
  r = await split(A.code, A.tokens[0], { do: 'remind', payer: 'all' })
  check(r.status === 200 && r.json.sent === 0 && r.json.skipped === 1 && r.json.unreachable?.join() === 'Esi', `everyone who hasn't paid: Kwame skipped (6 hours), Esi tried again and said unreachable (${r.json?.sent}, ${r.json?.skipped}, ${r.json?.unreachable})`)
  v = await view(A.code, A.tokens[0])
  check(v.booking.payers.find(p => p.number === 2)?.remindedAt && !v.booking.payers.find(p => p.number === 3)?.remindedAt && !v.booking.payers.find(p => p.number === 1)?.remindedAt, 'organisers see when each payer was last reminded, only when it went (or was held)')
  v = await view(A.code, A.tokens[1])
  check(v.booking.payers.every(p => p.remindedAt === null), 'members don\'t')
  check(!(await db.query("SELECT details FROM audit_log WHERE action = 'booking.payers_reminded' AND target_id = $1", [codeA])).rows.some(x => /447700900|Kwame|Esi/.test(x.details)), 'the audit row names no payer')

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
  // Kwame's and Esi's checkouts are open (#624): Ama's page must not wait for them, so her view marks only her own attempts
  const openViews = (await call('GET', `/api/bookings/${codeA}?token=${encodeURIComponent(tokenA)}`)).json?.payments?.filter(x => x.status === 'initialized') ?? []
  check(openViews.length >= 2 && openViews.every(x => x.byBooker === false), `Ama's view marks Kwame's and Esi's open checkouts as not hers, so her Pay stays (${openViews.map(x => `${x.reference}:${x.byBooker}`).join(' ')})`)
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
  await sleep(1500) // nothing should happen, so there is nothing to wait for
  check((await db.query('SELECT count(*)::int AS n FROM payment_event WHERE event_key = $1', [`charge.success:${p.id}`])).rows[0].n === 1 && (await db.query("SELECT count(*)::int AS n FROM payment WHERE reference = $1 AND status = 'success'", [`${codeA}-P2-1`])).rows[0].n === 1, 'the same notice twice is stored and applied once')
  r = await payShare(A.code, A.tokens[1])
  check(r.status === 409, `Kwame has nothing more to pay (${r.status})`)
  // He pays for an in-stay order too (#66): Paystack naming his share again must not take the order for a share paid twice (#771, D310)
  const order = (await db.query(`INSERT INTO stay_order (id, organization_id, booking_id, unit_id, idempotency_key, request_hash, status, ended_reason, total_pesewas, hold_until)
    SELECT gen_random_uuid(), b.organization_id, b.id, (SELECT id FROM stay_unit u WHERE u.organization_id = b.organization_id LIMIT 1), gen_random_uuid(), 'split-check', 'ended', 'unpaid', 5000, now() FROM booking b WHERE b.code = $1 RETURNING id`, [codeA])).rows[0].id
  await db.query(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paid_at, stay_order_id)
    SELECT gen_random_uuid(), organization_id, booking_id, payer_id, 'full', 99, $1 || '-order', 5000, 'success', now(), $2 FROM payment WHERE reference = $1`, [`${codeA}-P2-1`, order])
  const sentBefore = fake.state.refunds.length
  p = await paid(`${codeA}-P2-1`)
  await sleep(1500) // time for a refund that should not be sent
  check(p.row?.state === 'processed' && fake.state.refunds.length === sentBefore, `his in-stay order isn't an extra share: nothing goes back (${p.row?.note}, ${fake.state.refunds.length - sentBefore} sent)`)
  await db.query('DELETE FROM payment WHERE stay_order_id = $1', [order])
  await db.query('DELETE FROM stay_order WHERE id = $1', [order])

  // Esi leaves Paystack's page; half an hour later she pays with a new attempt
  await db.query("UPDATE payment SET created_at = now() - interval '31 minutes' WHERE reference = $1", [`${codeA}-P3-1`])
  r = await payShare(A.code, A.tokens[2])
  check(r.json?.reference === `${codeA}-P3-2` && r.json.reused === false, `after 30 minutes she gets a new attempt: ${r.json?.reference}`)
  p = await paid(`${codeA}-P3-2`)
  check((await bookingRow(codeA)).status === 'awaiting_payment', 'two of three shares: still waiting')
  // Her first attempt goes through as well (both checkouts were open): it's extra, and goes back to her
  const refundsBefore = fake.state.refunds.length
  p = await paid(`${codeA}-P3-1`)
  await waitFor(() => fake.state.refunds.length, n => n > refundsBefore)
  b = await bookingRow(codeA)
  check(b.status === 'awaiting_payment' && fake.state.refunds.length === refundsBefore + 1 && fake.state.refunds.at(-1).transaction === p.id, `her second payment never stands in for Ama's share: refunded in full, the booking still waits (${b.status}, ${p.row?.note})`)

  // Kwame's late payment went back in full, then his share rose by the same (#690, D283): he is asked for it, not told he has paid.
  // This one stands in for a weather change (#642, not built for splits yet); Ama paying twice, below, is the case that happens today
  const owes = async () => (await view(A.code, A.tokens[1])).booking.payers.find(x => x.number === 2)
  await db.query(`WITH b AS (SELECT id, organization_id FROM booking WHERE code = $1),
    pay AS (INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paid_at)
      SELECT gen_random_uuid(), b.organization_id, b.id, y.id, 'share', 90, $1 || '-P2-90', 20000, 'success', now() FROM b JOIN booking_payer y ON y.booking_id = b.id AND y.number = 2 RETURNING id, organization_id, booking_id)
    INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status) SELECT gen_random_uuid(), organization_id, booking_id, id, 20000, 'late_payment', 'processed' FROM pay`, [codeA])
  await db.query('UPDATE booking SET total_pesewas = total_pesewas + 20000 WHERE code = $1', [codeA])
  await db.query('UPDATE booking_payer SET share_pesewas = share_pesewas + 20000 WHERE number = 2 AND booking_id = (SELECT id FROM booking WHERE code = $1)', [codeA])
  const rose = await owes()
  r = await payShare(A.code, A.tokens[1])
  check(r.status === 200 && r.json?.amountPesewas === 20000 && rose?.leftPesewas === 20000 && rose.nowPesewas === 20000, `a payment refunded as late lowers nothing: his share rose by GH₵200 and that is asked (${r.status} ${r.json?.amountPesewas}, left ${rose?.leftPesewas})`)
  await db.query(`DELETE FROM payment_refund WHERE payment_id = (SELECT id FROM payment WHERE reference = $1 || '-P2-90')`, [codeA])
  await db.query(`DELETE FROM payment WHERE reference IN ($1 || '-P2-90', $2)`, [codeA, r.json?.reference ?? ''])
  await db.query('UPDATE booking SET total_pesewas = total_pesewas - 20000 WHERE code = $1', [codeA])
  await db.query('UPDATE booking_payer SET share_pesewas = share_pesewas - 20000 WHERE number = 2 AND booking_id = (SELECT id FROM booking WHERE code = $1)', [codeA])

  p = await paid(`${codeA}-1`)
  b = await bookingRow(codeA)
  s = await slot()
  check(b.status === 'paid' && s.held === 0 && s.booked === 3, `Ama's share is the last: the booking is confirmed and paid, its places booked (${b.status}, held ${s.held}, booked ${s.booked})`)
  v = await view(A.code, A.tokens[0])
  check(v.booking.status === 'paid' && v.booking.payers.every(x => x.leftPesewas === 0) && v.booking.paidPesewas === 3 * PRICE, `the group page shows everyone paid, the refunded extra not counted (${v.booking.paidPesewas})`)
  v = await view(A.code, A.tokens[2])
  check(v.booking.payers.every(x => x.state === 'paid') && v.booking.paidCount.paid === 3, 'a member sees everyone has paid')
  const receipts = await waitFor(async () => (await db.query("SELECT count(distinct r.subject_id)::int AS n FROM receipt r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.kind = 'payment'", [codeA])).rows[0].n, n => n >= 3)
  check(receipts >= 3, `a receipt for each payer's payment (${receipts})`)
  const stored = (await db.query('SELECT data::text AS d FROM payment_event WHERE event_key = ANY($1)', [eventKeys])).rows.map(x => x.d).join()
  check(!/447700900|payer@|Kwame/.test(stored), 'no payer\'s number, email or name in a stored notice')

  console.log('== the booker\'s Pay on the booking page is her own share (#600)')
  // Three equal shares; Kwame pays his while nobody else has a checkout open (#624). Ama's page must ask for her
  // share, as her checkout charges (before the fix: "Pay GH₵0 to keep your places" and no Pay button)
  const P = await group(['Ama', 'Kwame', 'Esi'], 0)
  r = await book(P, P.tokens[0])
  const codeP = r.json?.code
  const tokenP = r.json?.token
  codes.add(codeP)
  v = await view(P.code, P.tokens[0])
  const pIds = ['Kwame', 'Esi'].map(n => v.members.find(m => m.firstName === n).id)
  const pPreview = (await split(P.code, P.tokens[0], { do: 'preview', method: 'equal', members: pIds })).json
  r = await split(P.code, P.tokens[0], { do: 'start', method: 'equal', members: pIds, expect: pPreview.shares.map(x => x.sharePesewas) })
  check(r.status === 200, `split three ways (${r.status})`)
  r = await payShare(P.code, P.tokens[1])
  await paid(r.json?.reference)
  const seen = (await call('GET', `/api/bookings/${codeP}?token=${encodeURIComponent(tokenP)}`)).json
  let pg = await bookingPage(codeP, tokenP)
  r = await call('POST', `/api/bookings/${codeP}/pay`, { token: tokenP })
  check(seen?.netPesewas === PRICE && seen.splitDuePesewas === PRICE && r.json?.amountPesewas === PRICE, `with Kwame's share in, Ama's booking page has her own share due, as her checkout charges (${seen?.splitDuePesewas}, ${r.json?.amountPesewas})`)
  check(pg.title === 'Pay GH₵411 to keep your places' && pg.label === 'Pay GH₵411', `and her page says Pay GH₵411, with a button for it (${pg.title}; ${pg.label})`)
  // Her share in while Esi still owes: no "Pay GH₵0" and no Pay (#600, fresh review). Two of her checkouts are open
  const ama1 = r.json.reference
  await db.query("UPDATE payment SET created_at = now() - interval '31 minutes' WHERE reference = $1", [ama1])
  const ama2 = (await call('POST', `/api/bookings/${codeP}/pay`, { token: tokenP })).json?.reference
  await paid(ama1)
  // An open checkout reads "Checking your payment…": set aside for this one look
  await db.query("UPDATE payment SET status = 'abandoned' WHERE reference = $1", [ama2])
  pg = await bookingPage(codeP, tokenP)
  check((await bookingRow(codeP)).status === 'awaiting_payment' && pg.title === 'You\'ve paid your part' && pg.label === 'no Pay button', `once Ama has paid her share, her page says so while Esi still owes, with no Pay (${pg.title}; ${pg.label})`)

  // Her second checkout goes through too and is refunded in full; then she takes on Esi's share: that is asked for,
  // and the booking never confirms on money that went back (#690, D283)
  await db.query("UPDATE payment SET status = 'initialized' WHERE reference = $1", [ama2])
  const amaTwice = await paid(ama2)
  await waitFor(() => fake.state.refunds.some(x => x.transaction === amaTwice.id), Boolean)
  r = await split(P.code, P.tokens[0], { do: 'cover', payer: 3 })
  const took = (await call('GET', `/api/bookings/${codeP}?token=${encodeURIComponent(tokenP)}`)).json
  const more = await call('POST', `/api/bookings/${codeP}/pay`, { token: tokenP })
  check(ama2 !== ama1 && fake.state.refunds.some(x => x.transaction === amaTwice.id) && r.status === 200 && took?.splitDuePesewas === PRICE && more.json?.amountPesewas === PRICE && (await bookingRow(codeP)).status === 'awaiting_payment', `paid twice, one refunded, then covering Esi: Ama is asked for Esi's share and the booking waits for it (${took?.splitDuePesewas}, ${more.status} ${more.json?.amountPesewas})`)

  console.log('== dropping out, a share that rose, covering, and the deadline (D178)')
  const B = await group(['Yaa', 'Kojo', 'Efua', 'Kofi', 'Adjoa', 'Ekow'], 2)
  r = await book(B, B.tokens[0])
  const codeB = r.json?.code
  codes.add(codeB)
  v = await view(B.code, B.tokens[0])
  const ids = ['Kojo', 'Efua', 'Kofi', 'Adjoa', 'Ekow'].map(n => v.members.find(m => m.firstName === n).id)
  const pv = (await split(B.code, B.tokens[0], { do: 'preview', method: 'equal', members: ids })).json
  r = await split(B.code, B.tokens[0], { do: 'start', method: 'equal', members: ids, expect: pv.shares.map(x => x.sharePesewas) })
  check(r.status === 200, `a second group splits six ways (${r.status})`)
  r = await payShare(B.code, B.tokens[1])
  const kojoPaid = (await paid(r.json.reference)).id
  const adjoa1 = (await payShare(B.code, B.tokens[4])).json?.reference
  r = await split(B.code, B.tokens[1], { do: 'drop', payer: 3 })
  check(r.status === 403, `Kojo can't take Efua out (${r.status})`)
  r = await split(B.code, B.tokens[2], { do: 'drop', payer: 3 })
  v = await view(B.code, B.tokens[0])
  const share = n => v.booking.payers.find(x => x.number === n)
  const shares = () => v.booking.payers.reduce((n, x) => n + x.sharePesewas, 0)
  check(r.status === 200 && share(3).status === 'dropped' && share(2).sharePesewas === PRICE && share(2).leftPesewas === 0 && share(5).sharePesewas === PRICE + 10_275 && shares() === 6 * PRICE, `Efua can't pay: her share goes to the four who still owe; Kojo, who paid in full, isn't asked again (Adjoa now ${share(5)?.sharePesewas})`)
  // Adjoa's first checkout was for her old share; her new one is for the new share; both go through
  const adjoa2 = (await payShare(B.code, B.tokens[4])).json?.reference
  check(adjoa2 !== adjoa1, `her share rose, so a new checkout (${adjoa1} then ${adjoa2})`)
  await paid(adjoa1, PRICE)
  const a2 = await paid(adjoa2, PRICE + 10_275)
  const partial = await waitFor(() => fake.state.refunds.find(x => x.transaction === a2.id), Boolean)
  check(partial?.amount === PRICE, `what she paid beyond her share goes back, though it's only part of the second payment (${partial?.amount})`)
  await call('POST', `/api/groups/${B.code}/act`, { do: 'leave' }, B.tokens[3])
  v = await view(B.code, B.tokens[0])
  check(share(4).status === 'dropped' && share(5).leftPesewas === 0 && share(2).leftPesewas === 0 && shares() === 6 * PRICE, `Kofi leaves the plan before paying: he drops out, only those still owing take it on, and the shares add up (${shares()})`)
  r = await split(B.code, B.tokens[0], { do: 'cover', payer: 6 })
  v = await view(B.code, B.tokens[0])
  check(r.status === 200 && share(6).status === 'covered' && share(6).sharePesewas === 0 && share(1).sharePesewas === 6 * PRICE - share(2).sharePesewas - share(5).sharePesewas, `the organiser covers Ekow's share (Yaa now ${share(1).sharePesewas})`)
  const linkB = v.booking.link
  r = await call('POST', `/api/bookings/${codeB}/pay`, { token: decodeURIComponent(linkB.split('token=')[1]) })
  check(r.json?.amountPesewas === share(1).sharePesewas, `Yaa's checkout is for her share with what she took on (${r.json?.amountPesewas})`)
  const yaaRef = r.json?.reference
  const yaaShare = r.json?.amountPesewas
  // The deadline passes; Yaa's share lands after it, before the minute's sweep has marked the booking
  await db.query("UPDATE booking SET hold_expires_at = now() - interval '1 second' WHERE code = $1", [codeB])
  const booked = (await slot()).booked
  let p2 = await paid(yaaRef, yaaShare)
  await waitFor(() => fake.state.refunds.some(x => x.transaction === p2.id), Boolean)
  b = await bookingRow(codeB)
  check(b.status === 'expired' && (await slot()).booked === booked && fake.state.refunds.some(x => x.transaction === p2.id), `the last share after the deadline never confirms it: the booking ends and that share goes back (${b.status}, ${p2.row?.note})`)
  await db.query("UPDATE hold SET expires_at = now() - interval '1 second' WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'active'", [codeB])
  const boss = new PgBoss({ connectionString: url })
  boss.on('error', () => {})
  await boss.start()
  await runJob(db, boss, 'bookings.holds')
  const refunded = await waitFor(() => fake.state.refunds.some(x => x.transaction === kojoPaid) && fake.state.refunds.filter(x => x.transaction === a2.id).length === 2, Boolean)
  b = await bookingRow(codeB)
  const back = (await db.query("SELECT coalesce(sum(r.amount_pesewas), 0)::int AS n FROM payment_refund r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.status <> 'failed'", [codeB])).rows[0].n
  const inB = (await db.query("SELECT coalesce(sum(p.amount_pesewas), 0)::int AS n FROM payment p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 AND p.status = 'success'", [codeB])).rows[0].n
  check(b.status === 'expired' && refunded && back === inB, `at the deadline everyone who paid gets it all back, the rest of Adjoa's second payment too (${back} of ${inB})`)
  check((await db.query("SELECT count(*)::int AS n FROM money_attention WHERE booking_code = $1 AND kind = 'payment_refunded'", [codeB])).rows[0].n >= 1, 'and it\'s listed for Josh in System → Payments')
  // A refund Paystack refused is never sent again by the sweep
  const asked = fake.state.refunds.length
  await db.query("UPDATE payment_refund SET status = 'failed' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)", [codeB])
  await runJob(db, boss, 'bookings.holds')
  check(fake.state.refunds.length === asked, `a refused refund isn't sent again by the minute's sweep (${fake.state.refunds.length - asked} sent)`)
  if (fake.state.refunds.length !== asked) await printAskedSince(asked)
  // The same refunds as if new, with Paystack's answers lost (#752): each asked once over two sweeps, pending and raised
  const paidB = (await db.query("SELECT count(*)::int AS n FROM payment p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 AND p.status = 'success'", [codeB])).rows[0].n
  await db.query('DELETE FROM payment_refund WHERE booking_id = (SELECT id FROM booking WHERE code = $1)', [codeB])
  await db.query("UPDATE booking SET status = 'expired' WHERE code = $1", [codeB])
  fake.state.refundLost = true
  await runJob(db, boss, 'bookings.holds')
  fake.state.refundLost = false
  await runJob(db, boss, 'bookings.holds')
  await boss.stop({ graceful: false })
  const lost = (await db.query('SELECT id, status FROM payment_refund WHERE booking_id = (SELECT id FROM booking WHERE code = $1)', [codeB])).rows
  const raisedB = (await db.query('SELECT dedupe_key AS key, detail FROM money_attention WHERE booking_code = $1', [codeB])).rows
  check(lost.length === paidB && lost.every(x => x.status === 'pending') && fake.state.refunds.length - asked === paidB, `no clear answer at the deadline: each share's refund stays pending, asked once (${lost.map(x => x.status)}; ${fake.state.refunds.length - asked} asked for ${paidB} payments)`)
  if (fake.state.refunds.length - asked !== paidB) await printAskedSince(asked)
  check(lost.every(x => raisedB.some(a => a.key === `refund_unsent:${x.id}`)) && !raisedB.some(a => /refused/.test(a.detail)), `each raised for a person, none as refused (${raisedB.map(x => x.key.split(':')[0])})`)

  console.log('== a late share whose refund another run reserves first (#1255)')
  // What the minute's sweep does to a split that just ended, held to the one moment that matters: after the notice has
  // seen no refund of the payment, and before it reserves one. The booking's lock is what both wait for.
  // Cancelled while this runs: the server's own sweep takes only expired splits, so it can't join the queue
  await db.query("UPDATE booking SET status = 'cancelled' WHERE code = $1", [codeB])
  const extraRef = `${codeB}-99`
  await db.query(`INSERT INTO payment SELECT * FROM json_populate_record(null::payment, (SELECT to_jsonb(p)::jsonb || jsonb_build_object('id', gen_random_uuid(), 'reference', $1::text, 'attempt', 99, 'status', 'initialized', 'paystack_transaction_id', null, 'paid_at', null) FROM payment p WHERE p.reference = $2)::json)`, [extraRef, yaaRef])
  const [holdsPayment, other] = [new db.constructor({ connectionString: url }), new db.constructor({ connectionString: url })]
  await Promise.all([holdsPayment.connect(), other.connect()])
  // How many wait for a lock after each step: anything but 1, 2, 1 means the order under test never happened
  const queued = []
  const queue = async (n) => queued.push(await waitFor(waiting, x => x === n))
  const waiting = () => db.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'").then(r => r.rows[0].n)
  const bookingLock = 'SELECT b.id FROM booking b WHERE b.code = $1 FOR UPDATE'
  let lateNotice, askedLate
  try {
    await holdsPayment.query('BEGIN')
    await holdsPayment.query('SELECT 1 FROM payment WHERE reference = $1 FOR UPDATE', [extraRef])
    const notice = paid(extraRef, yaaShare)
    await queue(1) // the notice holds the booking and wants the payment
    await other.query('BEGIN')
    const mine = other.query(bookingLock, [codeB])
    mine.catch(() => {}) // awaited below; a throw before that ends the client under it
    await queue(2) // next in line for the booking
    await holdsPayment.query('COMMIT')
    await mine
    await queue(1) // the notice has read no refund and wants the booking back to reserve one
    await other.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason, status) SELECT gen_random_uuid(), organization_id, booking_id, id, amount_pesewas, 'cancelled', 'pending' FROM payment WHERE reference = $1`, [extraRef])
    askedLate = fake.state.refunds.length
    await other.query('COMMIT')
    lateNotice = await notice
  }
  finally {
    // Ending a client lets go of its locks, so the cleanup below never waits on one
    await holdsPayment.end()
    await other.end()
  }
  const lateRefunds = (await db.query('SELECT r.reason, r.status FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1', [extraRef])).rows
  check(queued.join() === '1,2,1' && lateNotice.row?.state === 'processed' && fake.state.refunds.length === askedLate && lateRefunds.length === 1, `the notice is taken at once and asks for nothing: one refund, the other run's (${lateNotice.row?.state}: ${lateNotice.row?.note}; ${fake.state.refunds.length - askedLate} sent, ${lateRefunds.length} kept; waiting ${queued})`)
  await db.query("UPDATE booking SET status = 'expired' WHERE code = $1", [codeB])

  console.log('== cancelling a split booking: each payer gets their own part (D179)')
  const C = await group(['Abla', 'Kweku', 'Akos'], 0)
  await db.query('UPDATE group_plan SET plan = jsonb_set(plan, \'{date}\', to_jsonb($2::text)), on_date = $2::date, ends_on = $2::date WHERE code = $1', [C.code, inDays(10)])
  r = await book(C, C.tokens[0])
  const codeC = r.json?.code
  codes.add(codeC)
  v = await view(C.code, C.tokens[0])
  const cids = ['Kweku', 'Akos'].map(n => v.members.find(m => m.firstName === n).id)
  const pc = (await split(C.code, C.tokens[0], { do: 'preview', method: 'custom', members: cids, amounts: [41_100, 61_650, 20_550] })).json
  await split(C.code, C.tokens[0], { do: 'start', method: 'custom', members: cids, amounts: [41_100, 61_650, 20_550], expect: pc.shares.map(x => x.sharePesewas) })
  for (const t of C.tokens.slice(1)) {
    const co = (await payShare(C.code, t)).json
    await paid(co.reference, co.amountPesewas)
  }
  await paid((await call('POST', `/api/bookings/${codeC}/pay`, { token: decodeURIComponent(v.booking.link.split('token=')[1]) })).json.reference, 41_100)
  check((await bookingRow(codeC)).status === 'paid', 'a third group, 10 days out, paid in custom shares of 411, 616.50 and 205.50')
  const adminId = (await db.query('SELECT id FROM "user" WHERE email = $1', [adminEmails.split(',')[0].trim()])).rows[0].id
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE id = $1', [adminId])
  try {
    const pre = await call('GET', `/api/host/senchi/bookings/${codeC}/cancel?why=guest`)
    r = await call('POST', `/api/host/senchi/bookings/${codeC}/cancel`, { why: 'guest', expectRefundPesewas: pre.json?.refundPesewas })
    const rf = (await db.query('SELECT p.reference, r.amount_pesewas, p.amount_pesewas AS paid FROM payment_refund r JOIN payment p ON p.id = r.payment_id JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 ORDER BY p.reference', [codeC])).rows
    const total = rf.reduce((n, x) => n + x.amount_pesewas, 0)
    check(r.status === 200 && pre.json.refundPesewas > 0 && pre.json.refundPesewas < 3 * PRICE && total === pre.json.refundPesewas && rf.length === 3 && rf.every(x => Math.abs(x.amount_pesewas - Math.round(x.paid * pre.json.refundPesewas / (3 * PRICE))) <= 1), `cancelled 10 days out: part of it back by the terms (${pre.json?.refundPesewas}), each payer in proportion to what they paid (${rf.map(x => `${x.reference.slice(-5)} ${x.amount_pesewas}`).join(', ')})`)
  }
  finally {
    await db.query('UPDATE "user" SET two_factor_enabled = false WHERE id = $1', [adminId])
  }

  console.log('== a group that paid in shares is moved to a dearer day (#965, D393)')
  {
    const adminEmail = adminEmails.split(',')[0].trim()
    const twoStepWas = (await db.query('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail])).rows[0].was
    const priceNow = p => db.query('UPDATE product SET guest_price_pesewas = $2 WHERE id = $1', [productId, p])
    const preview = (code, days) => call('GET', `/api/host/senchi/bookings/${code}/move?date=${inDays(days)}`)
    /** As the box does: it sends back the shares it showed */
    const move = async (code, days, shares) => {
      const read = (await preview(code, days)).json?.shares
      return call('POST', `/api/host/senchi/bookings/${code}/move`, { date: inDays(days), reason: 'Split check', shares: shares ?? Object.fromEntries((read ?? []).map(s => [s.number, s.changePesewas])) })
    }
    const rulesNow = () => call('GET', '/api/admin/rules/host-bookings').then(r => r.json)
    const setRule = async (settings, reason) => call('PUT', '/api/admin/rules/host-bookings', { settings, reason, basedOn: (await rulesNow()).updatedAt })
    const M = await group(['Efua', 'Kojo', 'Abla'], 6)
    r = await book(M, M.tokens[0])
    const codeM = r.json.code
    codes.add(codeM)
    const tokenM = r.json.token
    const ids = (await view(M.code, M.tokens[0])).members.filter(m => m.firstName !== 'Efua').map(m => m.id)
    await split(M.code, M.tokens[0], { do: 'start', method: 'equal', members: ids, expect: [PRICE, PRICE, PRICE] })
    for (const t of M.tokens) await paid((await payShare(M.code, t)).json.reference)
    const shares = async () => (await view(M.code, M.tokens[0])).booking.payers.map(p => p.sharePesewas).join()
    const nows = async () => (await view(M.code, M.tokens[0])).booking.payers.map(p => p.nowPesewas).join()
    check((await bookingRow(codeM)).status === 'paid', 'three shares of GH₵411 paid: the booking is paid')
    const was = (await rulesNow()).settings
    const stored = (await db.query(`SELECT value FROM platform_setting WHERE key = 'rules.host-bookings'`)).rows[0]
    try {
      await priceNow(PRICE + 2_000)
      r = await preview(codeM, 31)
      check(was.groupMoves === 'organiser' && r.status === 200 && r.json.leftPesewas === 6_000 && JSON.stringify(r.json.shares) === JSON.stringify([{ number: 1, name: 'Split', organiser: true, changePesewas: 6_000 }]), `GH₵60 dearer: by default the box says the organiser pays it (${r.status}, ${JSON.stringify(r.json?.shares)})`)
      r = await move(codeM, 31, { 1: 5_000 })
      check(r.status === 409 && r.json?.data?.shares === true && await shares() === `${PRICE},${PRICE},${PRICE}`, `a box that showed something else moves nothing (${r.status})`)
      r = await move(codeM, 31)
      check(r.status === 200 && (await bookingRow(codeM)).status === 'confirmed' && await shares() === `${PRICE + 6_000},${PRICE},${PRICE}` && await nows() === '6000,0,0', `moved: her share grows by it, and only she is asked (${r.status}, ${await shares()}; ${await nows()})`)
      const page = await bookingPage(codeM, tokenM)
      check(page.label === `Pay the balance, ${ghs(6_000)}`, `her booking page asks for it (${page.label})`)
      r = await payShare(M.code, M.tokens[1])
      check(r.status === 409, `someone who has paid their share isn't asked again (${r.status})`)
      r = await payShare(M.code, M.tokens[0])
      await paid(r.json.reference, r.json.amountPesewas)
      check(r.json.amountPesewas === 6_000 && (await bookingRow(codeM)).status === 'paid', `she pays GH₵60, and the booking is paid (${r.json.amountPesewas}, ${(await bookingRow(codeM)).status})`)

      await db.query('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
      r = await setRule({ ...was, groupMoves: 'everyone' }, 'Split check')
      check(r.status === 200, `the rule: everyone pays (${r.status} ${r.text.slice(0, 120)})`)
      await priceNow(PRICE + 3_000)
      await waitFor(async () => (await preview(codeM, 32)).json?.shares?.length, n => n === 3)
      r = await move(codeM, 32)
      const each = (await shares()).split(',').map(Number)
      check(r.status === 200 && each.reduce((n, x) => n + x, 0) === 3 * (PRICE + 3_000) && Math.abs(each[1] - each[2]) <= 1 && each[2] > PRICE && (await nows()).split(',').every(n => Number(n) > 0), `GH₵30 dearer: everyone is asked for their part, adding up to the new total (${await shares()}; ${await nows()})`)
      const kojo = Number((await nows()).split(',')[1])
      r = await payShare(M.code, M.tokens[1])
      await paid(r.json.reference, r.json.amountPesewas)
      check(r.json.amountPesewas === kojo && (await bookingRow(codeM)).status === 'confirmed', `one pays their part: still waiting for the others (${r.json.amountPesewas}, ${(await bookingRow(codeM)).status})`)
      r = await split(M.code, M.tokens[0], { do: 'remind', payer: 3 })
      check(/couldn't be reached/.test(r.json?.statusMessage ?? ''), `the organiser can remind who is left: taken up, though this check's numbers can't be texted (${r.status} ${r.json?.statusMessage ?? ''})`)

      // The balance date within the week: the app reminds who still owes, on a split paid all at once too
      await db.query('UPDATE booking SET balance_due_date = $2 WHERE code = $1', [codeM, inDays(5)])
      const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
      boss.on('error', () => {})
      await boss.start()
      const remindedFor = async day => (await db.query(`SELECT y.number FROM payer_reminder r JOIN booking_payer y ON y.id = r.payer_id JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.round = $2 GROUP BY 1 ORDER BY 1`, [codeM, `balance7:${inDays(day)}`])).rows.map(x => x.number).join()
      const reminders = async () => (await db.query(`SELECT count(*)::int AS n FROM payer_reminder r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.round LIKE 'balance%'`, [codeM])).rows[0].n
      await runJob(db, boss, 'booking.split_reminders')
      check(await remindedFor(5) === '1,3', `the week before the balance date, whoever still owes is reminded, not who has paid (${await remindedFor(5)})`)
      // As a move leaves it: another balance date, for which nobody has been reminded (#1000)
      await db.query('UPDATE booking SET balance_due_date = $2 WHERE code = $1', [codeM, inDays(4)])
      await runJob(db, boss, 'booking.split_reminders')
      const twice = await reminders()
      check(await remindedFor(4) === '1,3', `the balance date moves: they are reminded again, for the new one (${await remindedFor(4) || 'nobody'})`)
      await runJob(db, boss, 'booking.split_reminders')
      check(await reminders() === twice, `and once for each date (${twice}, then ${await reminders()})`)
      // One kept before the date was, about this date: it still counts
      await db.query(`DELETE FROM payer_reminder r USING booking b, booking_payer y WHERE b.id = r.booking_id AND y.id = r.payer_id AND b.code = $1 AND r.round = $2 AND y.number = 3`, [codeM, `balance7:${inDays(5)}`])
      await db.query(`UPDATE payer_reminder r SET round = 'balance7' FROM booking b, booking_payer y WHERE b.id = r.booking_id AND y.id = r.payer_id AND b.code = $1 AND r.round = $2 AND y.number = 3`, [codeM, `balance7:${inDays(4)}`])
      await runJob(db, boss, 'booking.split_reminders')
      check(await remindedFor(4) === '1', `a reminder kept with no date, from before, isn't sent again (${await remindedFor(4)})`)
      // One from before whose text was refused and whose email went: tried again by text alone, under the name it has
      const third = (await db.query(`SELECT r.id, r.channel, r.organization_id, r.booking_id, r.payer_id FROM payer_reminder r JOIN booking b ON b.id = r.booking_id JOIN booking_payer y ON y.id = r.payer_id WHERE b.code = $1 AND r.round = 'balance7' AND y.number = 3`, [codeM])).rows
      const other = third[0].channel === 'sms' ? 'email' : 'sms'
      await db.query(`UPDATE payer_reminder SET status = 'failed', created_at = now() WHERE id = $1`, [third[0].id])
      await db.query(`INSERT INTO payer_reminder (id, organization_id, booking_id, payer_id, round, channel, status, sent_at) VALUES (gen_random_uuid(), $1, $2, $3, 'balance7', $4, 'sent', now()) ON CONFLICT DO NOTHING`, [third[0].organization_id, third[0].booking_id, third[0].payer_id, other])
      await runJob(db, boss, 'booking.split_reminders')
      const after = (await db.query(`SELECT round, channel, status FROM payer_reminder WHERE payer_id = $1 AND round LIKE 'balance%' ORDER BY round, channel`, [third[0].payer_id])).rows
      check(after.every(x => x.round === 'balance7') && after.length === 2 && after.find(x => x.channel === third[0].channel).status !== 'failed', `one from before that a channel refused: tried again there alone (${JSON.stringify(after)})`)
      await boss.stop({ graceful: false })

      await priceNow(PRICE + 2_500)
      r = await move(codeM, 33)
      const less = (await shares()).split(',').map(Number)
      check(r.status === 200 && less.reduce((n, x) => n + x, 0) === 3 * (PRICE + 2_500) && less[1] === each[1] && less[0] < each[0] && less[2] < each[2], `GH₵15 cheaper: off what is still to pay, and who has paid keeps their share (${less})`)
      await priceNow(PRICE)
      r = await move(codeM, 34)
      check(r.status === 409 && (await shares()) === less.join(), `a day that costs less than the group has paid is refused, and nothing changes (${r.status} ${r.json?.statusMessage})`)
      for (const t of [M.tokens[0], M.tokens[2]]) {
        r = await payShare(M.code, t)
        await paid(r.json.reference, r.json.amountPesewas)
      }
      const back = (await db.query('SELECT count(*)::int AS n FROM payment_refund f JOIN booking b ON b.id = f.booking_id WHERE b.code = $1', [codeM])).rows[0].n
      check((await bookingRow(codeM)).status === 'paid' && back === 0, `the last parts in: paid, and nothing sent back (${(await bookingRow(codeM)).status}, ${back})`)

      // The organiser ordered something for GH₵50 in the flat: it is hers, and pays no part of what the group owes
      await setRule(was, 'Split check: the organiser again')
      await waitFor(async () => (await preview(codeM, 35)).json?.shares?.length ?? 0, n => n <= 1)
      await paidOrder(db, codeM, 5_000, fake.state.nextId++)
      await priceNow(PRICE + 4_500)
      r = await move(codeM, 35)
      check(r.status === 200 && r.json.leftPesewas === 6_000 && (await nows()) === '6000,0,0' && (await bookingPage(codeM, tokenM)).label === `Pay the balance, ${ghs(6_000)}`, `with an order from the flat on it, GH₵60 dearer asks for GH₵60 everywhere (${r.status} ${r.json?.statusMessage ?? ''}, ${r.json?.leftPesewas}, ${await nows()})`)
      r = await payShare(M.code, M.tokens[0])
      await paid(r.json.reference, r.json.amountPesewas)
      check(r.json.amountPesewas === 6_000 && (await bookingRow(codeM)).status === 'paid', `checkout charges it, and the booking is paid (${r.json?.amountPesewas}, ${(await bookingRow(codeM)).status})`)
      // The order comes off, its refund still to go: its money covers nothing of a new share
      await db.query('UPDATE booking SET total_pesewas = total_pesewas - 5000, in_stay_pesewas = 0 WHERE code = $1', [codeM])
      await priceNow(PRICE + 6_500)
      r = await move(codeM, 36)
      const asked = (await payShare(M.code, M.tokens[0])).json
      await paid(asked.reference, asked.amountPesewas)
      check(r.status === 200 && asked.amountPesewas === 6_000 && (await bookingRow(codeM)).status === 'paid', `an order that came off pays for nothing either (${r.status}, ${asked.amountPesewas}, ${(await bookingRow(codeM)).status})`)

      console.log('== refunded to one of them for a cheaper day (#1062)')
      const theirs = (await db.query(`SELECT p.reference FROM payment p JOIN booking_payer y ON y.id = p.payer_id JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 AND y.number = 2 AND p.status = 'success' AND p.amount_pesewas >= 3000 ORDER BY p.amount_pesewas DESC LIMIT 1`, [codeM])).rows[0].reference
      const shareOf = async n => (await db.query('SELECT share_pesewas AS s FROM booking_payer y JOIN booking b ON b.id = y.booking_id WHERE b.code = $1 AND y.number = $2', [codeM, n])).rows[0].s
      const shareWas = await shareOf(2)
      const givenBack = await call('POST', '/api/payments/refunds', { reference: theirs, amountPesewas: 3_000, madeFor: 'cheaper_day' })
      await priceNow(PRICE + 5_500)
      r = await move(codeM, 37)
      check(givenBack.status === 200 && r.status === 200 && r.json.priceOffPesewas === 3_000 && r.json.leftPesewas === 0 && shareWas - await shareOf(2) === 3_000 && (await nows()) === '0,0,0' && (await bookingRow(codeM)).status === 'paid', `GH₵30 cheaper: it comes off the share it was refunded to, and nobody is asked for anything (${givenBack.status}, ${r.status} ${r.json?.statusMessage ?? ''}, ${await nows()})`)
      await priceNow(PRICE + 6_500)
      r = await move(codeM, 38)
      check(r.status === 200 && r.json.leftPesewas === 3_000 && (await nows()) === '3000,0,0', `back at the first price: GH₵30 is asked for, of the organiser (${r.status}, ${await nows()})`)
      r = await payShare(M.code, M.tokens[0])
      await paid(r.json.reference, r.json.amountPesewas)
      // The same for the organiser's own share: the group's page asks what checkout does
      const hers = (await db.query(`SELECT p.reference FROM payment p JOIN booking_payer y ON y.id = p.payer_id JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 AND y.number = 1 AND p.status = 'success' AND p.stay_order_id IS NULL AND p.amount_pesewas >= 3000 ORDER BY p.amount_pesewas DESC LIMIT 1`, [codeM])).rows[0].reference
      await call('POST', '/api/payments/refunds', { reference: hers, amountPesewas: 3_000, madeFor: 'cheaper_day' })
      await priceNow(PRICE + 5_500)
      const cheaper = await move(codeM, 39)
      await priceNow(PRICE + 6_500)
      r = await move(codeM, 40)
      const herPage = (await view(M.code, M.tokens[0])).booking
      const charge = (await payShare(M.code, M.tokens[0])).json
      check(cheaper.json?.leftPesewas === 0 && r.json?.leftPesewas === 3_000 && (await nows()) === '3000,0,0' && charge.amountPesewas === 3_000 && herPage.paidPesewas === herPage.totalPesewas - 3_000, `refunded to the organiser: her page, checkout and the back office all ask GH₵30 (${await nows()}, ${charge.amountPesewas}, ${r.json?.leftPesewas}; ${herPage.paidPesewas} of ${herPage.totalPesewas} in)`)
    }
    finally {
      await setRule(was, 'Split check: put back')
      check((await rulesNow()).settings.groupMoves === was.groupMoves, 'the rule is put back')
      // As it was: nothing saved, so the checks after this one find the defaults
      if (!stored) await db.query(`DELETE FROM platform_setting WHERE key = 'rules.host-bookings'`)
      await priceNow(PRICE)
      await db.query('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, twoStepWas])
    }
  }

  console.log('== a share paid twice after part of it was given back (#997)')
  {
    const N = await group(['Yaa', 'Kofi'], 4)
    r = await book(N, N.tokens[0])
    const codeN = r.json.code
    codes.add(codeN)
    const kofi = (await view(N.code, N.tokens[0])).members.find(m => m.firstName === 'Kofi').id
    await split(N.code, N.tokens[0], { do: 'start', method: 'equal', members: [kofi], expect: [PRICE, PRICE] })
    const first = (await payShare(N.code, N.tokens[1])).json.reference
    await db.query(`UPDATE payment SET created_at = created_at - interval '1 hour' WHERE reference = $1`, [first])
    const second = (await payShare(N.code, N.tokens[1])).json.reference
    await paid(first)
    const adminEmail = adminEmails.split(',')[0].trim()
    const twoStepWas = (await db.query('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [adminEmail])).rows[0].was
    await db.query('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
    r = await call('POST', '/api/payments/refunds', { reference: first, amountPesewas: 5_000 })
    await db.query('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, twoStepWas])
    const extra = await paid(second)
    const went = (await db.query('SELECT coalesce(sum(f.amount_pesewas), 0)::int AS n FROM payment_refund f JOIN payment p ON p.id = f.payment_id WHERE p.reference = $1', [second])).rows[0].n
    check(first !== second && r.status === 200 && went === PRICE, `GH₵50 of his share given back, then it is paid again: the second goes back whole (${r.status}, ${went}; ${extra.row?.note})`)
  }

  console.log('== System → Groups and split payment, and a split paid by deposit (#548, D191, D192)')
  const signedOut = await fetch(`${H}/api/admin/split-settings`).then(x => x.status)
  check(signedOut === 401 || signedOut === 403, `signed out, the settings are refused (${signedOut})`)
  r = await call('GET', '/api/admin/split-settings')
  check(r.status === 200 && r.json.settings.payHours === 24 && r.json.defaults.chooseMinutes === 15, `a sys-admin reads them: the defaults (${r.status})`)
  const sysAdmin = (await db.query('SELECT id FROM "user" WHERE email = $1', [adminEmails.split(',')[0].trim()])).rows[0].id
  r = await call('PUT', '/api/admin/split-settings', { ...r.json.defaults, payHours: 48 })
  check(r.status === 403 && /Two-step/.test(r.text), `saving needs two-step sign-in (${r.status})`)
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE id = $1', [sysAdmin])
  try {
    r = await call('PUT', '/api/admin/split-settings', { payHours: 48 })
    check(r.status === 400 && /missing/.test(r.json?.statusMessage ?? ''), `a save with numbers left out is refused, not filled with defaults (${r.json?.statusMessage})`)
    r = await call('PUT', '/api/admin/split-settings', { payHours: 48, leadHours: 12, minMinutes: 60, minSharePesewas: 99, chooseMinutes: 30 })
    check(r.status === 400 && /Smallest share/.test(r.json?.statusMessage ?? ''), `a number outside its bounds is refused (${r.json?.statusMessage})`)
    r = await call('PUT', '/api/admin/split-settings', { payHours: 48, leadHours: 12, minMinutes: 60, minSharePesewas: 100, chooseMinutes: 30 })
    check(r.status === 200 && r.json.changed.join() === 'payHours: 24 → 48,chooseMinutes: 15 → 30', `saved: ${r.json?.changed?.join(', ')}`)
    check((await db.query("SELECT count(*)::int AS n FROM audit_log WHERE action = 'split.settings.update' AND created_at > now() - interval '1 minute'")).rows[0].n >= 1, 'and audited')
    // The occasion's setting is edited in System → Themes and kept with its draft (published in J6 of the groups test plan)
    const live = (await call('GET', '/api/admin/themes/anniversary-or-birthday')).json?.live
    r = await call('PUT', '/api/admin/themes/anniversary-or-birthday/draft', { record: { ...live, splitPays: 'deposit' } })
    const drafted = (await call('GET', '/api/admin/themes/anniversary-or-birthday')).json
    check(r.status === 200 && JSON.stringify(drafted?.draft ?? {}).includes('"splitPays":"deposit"') && !('splitPays' in (drafted?.live ?? {})), `the theme editor keeps "deposit" in the occasion's draft; live it's all at once (${r.status})`)
    r = await call('PUT', '/api/admin/themes/anniversary-or-birthday/draft', { record: { ...live, splitPays: 'weekly' } })
    check(r.status === 400, `anything else is refused (${r.status})`)
    await call('DELETE', '/api/admin/themes/anniversary-or-birthday/draft')
    // Published, it's the theme row's split_pays; set directly here so the check doesn't depend on the occasion's bundle being publishable
    await db.query("UPDATE theme SET split_pays = 'deposit' WHERE slug = 'anniversary-or-birthday'")
    const D = await group(['Afua', 'Kobby', 'Mansa'], 0)
    r = await book(D, D.tokens[0])
    const codeD = r.json?.code
    codes.add(codeD)
    b = await bookingRow(codeD)
    const held = (new Date(b.hold_expires_at) - Date.now()) / 60_000
    check(held > 28 && held <= 30, `a group booking is held for the minutes set, 30 (${held.toFixed(1)})`)
    r = await call('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 1, stops: [SLUG], idempotencyKey: randomUUID(), contact: { name: 'Split check guest', phone: '+447700900409' }, acceptTerms: true })
    codes.add(r.json?.code)
    const plainHeld = (new Date((await bookingRow(r.json?.code)).hold_expires_at) - Date.now()) / 60_000
    check(plainHeld > 13 && plainHeld <= 15, `any other booking is still held for 15 minutes, as the terms say (${plainHeld.toFixed(1)})`)
    v = await view(D.code, D.tokens[0])
    const did = ['Kobby', 'Mansa'].map(n => v.members.find(m => m.firstName === n).id)
    const pd = (await split(D.code, D.tokens[0], { do: 'preview', method: 'equal', members: did })).json
    check(Math.abs(Date.parse(pd.deadline) - (Date.now() + 48 * 3_600_000)) < 120_000, `the deadline is now 48 hours away (${pd.deadline})`)
    check(pd.pays === 'deposit', `with the balance date after the deadline, the split is paid by deposit (${pd.pays})`)
    // A balance date on the deadline's day: the deposit couldn't come first, so all at once (D192)
    const { balance_due_date: balanceD } = (await db.query('SELECT balance_due_date::text FROM booking WHERE code = $1', [codeD])).rows[0]
    await db.query('UPDATE booking SET balance_due_date = $2::date WHERE code = $1', [codeD, pd.deadline.slice(0, 10)])
    const early = (await split(D.code, D.tokens[0], { do: 'preview', method: 'equal', members: did })).json
    await db.query('UPDATE booking SET balance_due_date = $2::date WHERE code = $1', [codeD, balanceD])
    check(early?.pays === 'full', `with the balance due on the deadline's day, each share is paid all at once (${early?.pays})`)
    await split(D.code, D.tokens[0], { do: 'start', method: 'equal', members: did, expect: pd.shares.map(x => x.sharePesewas) })
    v = await view(D.code, D.tokens[0])
    // The deposit is the booking's own (its policy), not a number assumed here; each part is its share scaled to it, to the pesewa
    const { deposit_pesewas: deposit, total_pesewas: totalD } = (await db.query('SELECT deposit_pesewas, total_pesewas FROM booking WHERE code = $1', [codeD])).rows[0]
    const sharesD = pd.shares.map(x => x.sharePesewas)
    const partOf = v.booking.payers.map(x => x.nowPesewas)
    check(v.booking.pays === 'deposit' && v.booking.phase === 'deposit' && v.booking.depositPesewas === deposit && deposit < totalD && v.booking.balanceDueDate
      && partOf.reduce((n, x) => n + x, 0) === deposit && partOf.every((x, i) => Math.abs(x - sharesD[i] * deposit / totalD) < 1),
    `the occasion pays by deposit: the parts ${partOf} add up to the deposit ${deposit} of ${totalD}, each its share scaled; the rest by ${v.booking.balanceDueDate}`)
    for (const [i, t] of D.tokens.slice(1).entries()) {
      const co = (await payShare(D.code, t)).json
      check(co?.amountPesewas === partOf[i + 1], `a deposit part's checkout is for that payer's part (${co?.amountPesewas})`)
      await paid(co.reference, co.amountPesewas)
    }
    check((await bookingRow(codeD)).status === 'awaiting_payment', 'two deposit parts in: still waiting')
    const linkD = v.booking.link ?? (await view(D.code, D.tokens[0])).booking.link
    // Afua pays her deposit part with a gift card (#600): it spends what checkout would charge, her part, not her whole share
    const cardCode = `SNX-${[0, 1, 2].map(() => Array.from({ length: 4 }, () => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[Math.floor(Math.random() * 32)]).join('')).join('-')}`
    cardIds.add((await db.query(`INSERT INTO gift_card (id, code, code_last4, status, source, amount_pesewas, balance_pesewas, valid_until, extend_days, issued_at)
      VALUES (gen_random_uuid(), $1, $2, 'active', 'sale', 500000, 500000, current_date + 365, 30, now()) RETURNING id`, [cardCode, cardCode.slice(-4)])).rows[0].id)
    const gc = await call('POST', `/api/bookings/${codeD}/gift-card`, { token: decodeURIComponent(linkD.split('token=')[1]), code: cardCode })
    check(gc.status === 200 && gc.json?.paidPesewas === partOf[0] && gc.json.stillDuePesewas === 0, `a gift card pays Afua's deposit part, ${partOf[0]}, as her checkout would, not her whole share (${gc.status}, ${gc.json?.paidPesewas ?? gc.json?.statusMessage})`)
    let co
    b = await waitFor(() => bookingRow(codeD), x => x.status === 'confirmed')
    v = await view(D.code, D.tokens[0])
    check(b.status === 'confirmed' && v.booking.phase === 'share' && v.booking.payers.every((x, i) => x.nowPesewas === sharesD[i] - partOf[i]), `the last deposit part confirms it; each now owes the rest of their share (${b.status}, ${v.booking.payers.map(x => x.nowPesewas)})`)
    // The booker's page asks for the rest of her own share, in the words and on the button (#600), not the group's balance
    const restD = sharesD[0] - partOf[0]
    const pgD = await bookingPage(codeD, decodeURIComponent(linkD.split('token=')[1]))
    check(pgD.title.startsWith('Pay the rest') && pgD.line === `${ghs(restD)} left.` && pgD.label === `Pay the balance, ${ghs(restD)}`, `after the deposit, Afua's page asks for the rest of her share, ${ghs(restD)} (${pgD.title}; ${pgD.line}; ${pgD.label})`)
    for (const t of D.tokens.slice(1)) {
      co = (await payShare(D.code, t)).json
      await paid(co.reference, co.amountPesewas)
    }
    co = (await call('POST', `/api/bookings/${codeD}/pay`, { token: decodeURIComponent(linkD.split('token=')[1]) })).json
    await paid(co.reference, co.amountPesewas)
    check((await bookingRow(codeD)).status === 'paid', 'the rest of every share in: paid')
  }
  finally {
    await call('PUT', '/api/admin/split-settings', { payHours: 24, leadHours: 12, minMinutes: 60, minSharePesewas: 100, chooseMinutes: 15 })
    await db.query("UPDATE theme SET split_pays = NULL WHERE slug = 'anniversary-or-birthday'")
    await db.query('UPDATE "user" SET two_factor_enabled = false WHERE id = $1', [sysAdmin])
  }

  console.log('== a team budget: the company pays up to an allowance, each person the rest (#103, D219, D220)')
  {
    const E = await group(['Serwa', 'Nana', 'Kakra'], 0)
    r = await split(E.code, E.tokens[1], { do: 'budget', company: 'Axmed Ghana', perPersonPesewas: 30_000 })
    check(r.status === 403, `a member can't set the team's budget (${r.status})`)
    r = await split(E.code, E.tokens[0], { do: 'budget', company: 'Axmed Ghana', perPersonPesewas: 30_000, totalPesewas: 90_000 })
    check(r.status === 400, `one amount, per person or for the team (${r.status})`)
    r = await split(E.code, E.tokens[0], { do: 'budget', company: 'Axmed Ghana', totalPesewas: 90_000 })
    v = await view(E.code, E.tokens[1])
    check(r.status === 200 && v.budget?.company === 'Axmed Ghana' && v.budget.allowancePesewas === 30_000 && v.roster.every(x => x.overPesewas === PRICE - 30_000), `GH₵900 for a team of 3 is GH₵300 a person; each is shown GH₵111 over it (${v.budget?.allowancePesewas}, ${v.roster.map(x => x.overPesewas)})`)
    r = await book(E, E.tokens[0])
    const codeE = r.json?.code
    codes.add(codeE)
    r = await split(E.code, E.tokens[0], { do: 'preview', method: 'allowance', members: [] })
    const over = PRICE - 30_000
    check(r.status === 200 && r.json.shares.map(x => x.sharePesewas).join() === `${3 * PRICE - 2 * over},${over},${over}` && r.json.teamBudget?.company === 'Axmed Ghana' && r.json.pays === 'full', `the company pays GH₵300 for each of 3 and Nana's and Kakra's GH₵111 over it is theirs (${r.json?.shares?.map(x => x.sharePesewas)})`)
    r = await split(E.code, E.tokens[0], { do: 'start', method: 'allowance', members: [], expect: r.json.shares.map(x => x.sharePesewas) })
    const rowE = (await db.query('SELECT split, team_budget FROM booking WHERE code = $1', [codeE])).rows[0]
    v = await view(E.code, E.tokens[0])
    check(r.status === 200 && rowE.split === 'custom' && rowE.team_budget?.allowancePesewas === 30_000 && rowE.team_budget?.allowancesPesewas === 90_000 && v.booking.split === 'allowance' && v.booking.teamBudget?.company === 'Axmed Ghana', `split by the team budget, kept as custom shares with the budget and the allowances beside them (${rowE.split}, ${rowE.team_budget?.allowancesPesewas})`)
    r = await split(E.code, E.tokens[1], { do: 'drop', payer: 2 })
    check(r.status === 409 && /yours to pay/.test(r.json?.statusMessage ?? ''), `a team member can't drop their extra onto the company (${r.status})`)
    for (const t of E.tokens.slice(1)) {
      const co = (await payShare(E.code, t)).json
      check(co?.amountPesewas === over, `a team member's checkout is for their GH₵111 over the allowance (${co?.amountPesewas})`)
      await paid(co.reference, co.amountPesewas)
    }
    const co = (await call('POST', `/api/bookings/${codeE}/pay`, { token: decodeURIComponent(v.booking.link.split('token=')[1]) })).json
    check(co?.amountPesewas === 3 * PRICE - 2 * over, `the company pays its share in one payment (${co?.amountPesewas})`)
    await paid(co.reference, co.amountPesewas)
    // Receipts are a queued job: wait up to 20 s for the third, not a fixed 2 s (#631's CI run counted 2 with the queue busier)
    const n = await waitFor(async () => (await db.query("SELECT count(distinct r.subject_id)::int AS n FROM receipt r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1 AND r.kind = 'payment'", [codeE])).rows[0].n, x => x >= 3)
    check((await bookingRow(codeE)).status === 'paid' && n === 3, `paid; one receipt for the company and one for each person who paid over it (${n})`)
    // Everyone within the allowance: nothing to split
    const F = await group(['Akua', 'Yaw'], 0)
    await split(F.code, F.tokens[0], { do: 'budget', company: 'Axmed Ghana', perPersonPesewas: 50_000 })
    codes.add((await book(F, F.tokens[0])).json?.code)
    r = await split(F.code, F.tokens[0], { do: 'preview', method: 'allowance', members: [] })
    check(r.status === 400 && /Everyone is within Axmed Ghana's allowance/.test(r.json?.statusMessage ?? ''), `everyone within the allowance: the company pays it all (${r.json?.statusMessage})`)
    r = await split(F.code, F.tokens[0], { do: 'budget', clear: true })
    check(r.status === 200 && (await view(F.code, F.tokens[1])).budget === null, 'an organiser takes the budget off')
  }

  console.log('== a team trip linked to a company record (#614, D253)')
  {
    const hostSlug = (await db.query('SELECT o.slug FROM organization o JOIN product p ON p.organization_id = o.id WHERE p.slug = $1 LIMIT 1', [SLUG])).rows[0].slug
    const hostId = (await db.query('SELECT id FROM organization WHERE slug = $1', [hostSlug])).rows[0].id
    const otherId = (await db.query('SELECT id FROM organization WHERE id <> $1 ORDER BY created_at LIMIT 1', [hostId])).rows[0].id
    const mk = async (org, name, allowance) => {
      const id = (await db.query('INSERT INTO corporate_account (id, organization_id, name, tin, default_allowance_pesewas) VALUES (gen_random_uuid(), $1, $2, $3, $4) RETURNING id', [org, name, 'C0012345678', allowance])).rows[0].id
      companies.add(id)
      return id
    }
    const coId = await mk(hostId, `Linked Company ${randomUUID().slice(0, 4)} Ltd`, 25_000)
    const coName = (await db.query('SELECT name FROM corporate_account WHERE id = $1', [coId])).rows[0].name
    const theirs = await mk(otherId, `Another Host's Company ${randomUUID().slice(0, 4)}`, null)
    const link = (code, accountId) => call('POST', `/api/host/${hostSlug}/bookings/${code}/company`, { accountId })
    const staff = code => call('GET', `/api/host/${hostSlug}/bookings/${code}`)

    const L = await group(['Serwa', 'Nana', 'Kakra'], 0)
    await split(L.code, L.tokens[0], { do: 'budget', company: 'Typed Name Co', perPersonPesewas: 30_000 })
    r = await book(L, L.tokens[0])
    const codeL = r.json?.code
    codes.add(codeL)
    r = await link(codeL, theirs)
    check(r.status === 404, `another host's company can't be linked (${r.status})`)
    r = await link(codeL, coId)
    v = await view(L.code, L.tokens[1])
    const planBudget = (await db.query('SELECT budget FROM group_plan WHERE code = $1', [L.code])).rows[0].budget
    check(r.status === 200 && r.json.teamBudgetSet === false && v.budget?.company === coName && v.budget.linked === true && v.budget.allowancePesewas === 30_000 && planBudget.company === 'Typed Name Co', `linked: the plan shows the record's name and keeps its own allowance; the typed name stays on the plan (${v.budget?.company}, ${v.budget?.allowancePesewas}, ${planBudget.company})`)
    r = await split(L.code, L.tokens[0], { do: 'budget', company: 'Renamed By Organiser', perPersonPesewas: 30_000 })
    v = await view(L.code, L.tokens[1])
    check(r.status === 200 && v.budget?.company === coName && (await db.query('SELECT budget FROM group_plan WHERE code = $1', [L.code])).rows[0].budget.company === 'Typed Name Co', `an organiser changes the allowance but not the linked name (${v.budget?.company})`)
    r = await call('POST', `/api/host/${hostSlug}/bookings/${codeL}/invoices`, { po: null })
    const whole = r.json?.number
    check(r.status === 200 && !!whole, `an invoice for the whole trip before the split (${r.status} ${whole})`)
    r = await split(L.code, L.tokens[0], { do: 'preview', method: 'allowance', members: [] })
    check(r.status === 409 && r.json?.statusMessage?.includes(whole), `no split while an invoice bills the whole trip (${r.status} ${r.json?.statusMessage})`)
    r = await call('POST', `/api/host/${hostSlug}/invoices/${whole}/void`, { reason: 'The team splits it' })
    r = await split(L.code, L.tokens[0], { do: 'preview', method: 'allowance', members: [] })
    const over = PRICE - 30_000
    const companyShare = 3 * PRICE - 2 * over
    check(r.status === 200 && r.json.teamBudget?.company === coName && r.json.shares[0].sharePesewas === companyShare, `the split names the record (${r.json?.teamBudget?.company}, ${r.json?.shares?.[0]?.sharePesewas})`)
    r = await split(L.code, L.tokens[0], { do: 'start', method: 'allowance', members: [], expect: r.json.shares.map(x => x.sharePesewas) })
    r = await call('POST', `/api/host/${hostSlug}/bookings/${codeL}/invoices`, { po: null })
    const shareNo = r.json?.number
    const content = (await db.query('SELECT content, total_pesewas FROM invoice WHERE number = $1', [shareNo])).rows[0]
    check(r.status === 200 && content?.total_pesewas === companyShare && content.content.share?.payer === 1 && content.content.lines.map(l => l.amountPesewas).join() === `${90_000},${companyShare - 90_000}` && content.content.buyer.name === coName, `the company's invoice bills its share only: GH₵900 of allowances and GH₵${(companyShare - 90_000) / 100} beyond (${content?.total_pesewas}, ${content?.content?.lines?.map(l => l.amountPesewas)})`)
    v = await view(L.code, L.tokens[0])
    // Kakra (payer 3) is covered by the organiser: the company's share grows, so its invoice is out of date until issued again
    r = await split(L.code, L.tokens[0], { do: 'cover', payer: 3 })
    let s = await staff(codeL)
    let stale = s.json?.invoices?.find(i => i.number === shareNo)
    check(r.status === 200 && stale?.outOfDate === true && stale.sharePesewas === companyShare + over && stale.paid.state === 'unpaid', `a covered share makes the company's invoice out of date, never paid on the old amount (${stale?.outOfDate}, ${stale?.sharePesewas})`)
    const stalePdf = (await call('GET', `/api/host/${hostSlug}/invoices/${shareNo}`)).text
    check(stalePdf.includes('Out of date: the company') && !stalePdf.includes('Paid in full'), 'its PDF says it is out of date')
    r = await call('POST', `/api/host/${hostSlug}/bookings/${codeL}/invoices`, { po: null })
    const newShareNo = r.json?.number
    check(r.status === 200 && r.json.replaced === shareNo && (await db.query('SELECT total_pesewas FROM invoice WHERE number = $1', [newShareNo])).rows[0]?.total_pesewas === companyShare + over, `issued again, it bills the new share and voids the old (${r.json?.replaced})`)
    const coShare = companyShare + over
    for (const t of L.tokens.slice(1, 2)) {
      const co = (await payShare(L.code, t)).json
      await paid(co.reference, co.amountPesewas)
    }
    await sleep(1500) // the invoice should not change
    s = await staff(codeL)
    const inForce = () => s.json?.invoices?.find(i => i.number === newShareNo)
    check(inForce()?.paid?.state === 'unpaid' && inForce()?.share === true, `the team members' payments don't count on the company's invoice (${inForce()?.paid?.state})`)
    const co = (await call('POST', `/api/bookings/${codeL}/pay`, { token: decodeURIComponent(v.booking.link.split('token=')[1]) })).json
    check(co?.amountPesewas === coShare, `the invoice's link pays the company's share (${co?.amountPesewas})`)
    await paid(co.reference, co.amountPesewas)
    s = await waitFor(() => staff(codeL), x => x.json?.invoices?.find(i => i.number === newShareNo)?.paid?.state === 'paid')
    check(inForce()?.paid?.state === 'paid', `the company's payment pays its invoice (${inForce()?.paid?.state})`)
    const pdf = (await call('GET', `/api/host/${hostSlug}/invoices/${newShareNo}`)).text.replace(/\\\(/g, '(').replace(/\\\)/g, ')')
    check(pdf.includes('share of the team') && pdf.includes('Team allowances, GHS 300.00 each') && pdf.includes('Paid in full'), 'the PDF says whose share it is, its allowances, and paid in full')
    const team = (await db.query('SELECT team_budget FROM booking WHERE code = $1', [codeL])).rows[0].team_budget
    check(team?.company === coName, `the company's receipt names the record (${team?.company})`)
    r = await call('GET', `/api/host/${hostSlug}/companies/${coId}`)
    const trip = r.json?.trips?.find(t => t.code === codeL)
    check(r.status === 200 && trip?.team === true && trip.paidPesewas === coShare && trip.totalPesewas === 3 * PRICE, `the company's page lists the trip and what it paid: its share, not the team's extras (${trip?.paidPesewas})`)
    // A plan with no budget takes the company's default allowance when the host links it
    const N = await group(['Akua', 'Yaw'], 0)
    r = await book(N, N.tokens[0])
    const codeN = r.json?.code
    codes.add(codeN)
    r = await link(codeN, coId)
    v = await view(N.code, N.tokens[1])
    check(r.status === 200 && r.json.teamBudgetSet === true && v.budget?.allowancePesewas === 25_000 && v.budget.company === coName && v.budget.linked, `a plan with no budget takes the company's GH₵250 a person (${v.budget?.allowancePesewas})`)
    r = await split(N.code, N.tokens[0], { do: 'budget', perPersonPesewas: 20_000 })
    v = await view(N.code, N.tokens[1])
    check(r.status === 200 && v.budget?.allowancePesewas === 20_000, `the organisers change it for this trip (${r.status} ${v.budget?.allowancePesewas})`)
    // Split per person, not by the budget: each pays their own share, so there's no company invoice
    r = await split(N.code, N.tokens[0], { do: 'preview', method: 'equal', members: [(await view(N.code, N.tokens[0])).members.find(m => m.firstName === 'Yaw').id] })
    r = await split(N.code, N.tokens[0], { do: 'start', method: 'equal', members: [(await view(N.code, N.tokens[0])).members.find(m => m.firstName === 'Yaw').id], expect: r.json.shares.map(x => x.sharePesewas) })
    r = await call('POST', `/api/host/${hostSlug}/bookings/${codeN}/invoices`, { po: null })
    check(r.status === 409 && /each pays their own share/.test(r.json?.statusMessage ?? ''), `a booking split per person gets no company invoice (${r.status})`)
    r = await link(codeN, null)
    v = await view(N.code, N.tokens[1])
    check(r.status === 200 && v.budget?.linked === false && v.budget.allowancePesewas === 20_000, `the link taken off: the trip is no longer linked and keeps its budget (${v.budget?.linked})`)
  }

  console.log('== splitting a day the host prices, once it is quoted (#534, D221, D222)')
  {
    const hostSlug = (await db.query("SELECT o.slug FROM organization o JOIN product p ON p.organization_id = o.id WHERE p.slug = 'senchi-f2' LIMIT 1")).rows[0].slug
    const quote = (code, body) => call('POST', `/api/host/${hostSlug}/bookings/${code}/quote`, body)
    const Q = await group(['Adwoa', 'Kojo', 'Aba'], 0, 'team-day-out')
    r = await book(Q, Q.tokens[0])
    const codeQ = r.json?.code
    codes.add(codeQ)
    check(r.status === 201 && r.json.status === 'requested', `a team day-out books as a request (${r.json?.status})`)
    v = await view(Q.code, Q.tokens[0])
    const others = v.members.filter(m => m.firstName !== 'Adwoa').map(m => m.id)
    r = await split(Q.code, Q.tokens[0], { do: 'preview', method: 'equal', members: others })
    check(r.status === 409 && /Once the quote comes/.test(r.json?.statusMessage ?? ''), `a request can't be split before its quote (${r.json?.statusMessage})`)
    r = await quote(codeQ, { lines: [{ product: SLUG, amountPesewas: 3 * PRICE }], validUntil: inDays(5) })
    check(r.status === 200, `the host quotes it (${r.status})`)
    v = await view(Q.code, Q.tokens[0])
    check(v.booking.status === 'quoted' && v.booking.quoteValidUntil === inDays(5) && v.booking.deadline === null, `the group page shows the quote and its last day (${v.booking.status}, ${v.booking.quoteValidUntil})`)
    r = await split(Q.code, Q.tokens[0], { do: 'preview', method: 'equal', members: others })
    check(r.status === 200 && r.json.shares.map(x => x.sharePesewas).join() === `${PRICE},${PRICE},${PRICE}` && Math.abs(Date.parse(r.json.deadline) - (Date.now() + 24 * 3_600_000)) < 120_000, `once quoted it splits: three shares, 24 hours to pay, sooner than the quote's last day (${r.json?.deadline})`)
    r = await split(Q.code, Q.tokens[0], { do: 'start', method: 'equal', members: others, expect: r.json.shares.map(x => x.sharePesewas) })
    b = await bookingRow(codeQ)
    check(r.status === 200 && b.status === 'quoted' && b.split === 'equal', `split; the booking stays a quote while the shares come in (${b.status})`)
    r = await quote(codeQ, { lines: [{ product: SLUG, amountPesewas: 3 * PRICE + 100, reason: 'fuel went up' }], validUntil: inDays(5) })
    check(r.status === 409 && /split this quote/.test(r.json?.statusMessage ?? ''), `a split quote can't be priced again (${r.status})`)
    r = await call('GET', `/api/host/${hostSlug}/bookings/${codeQ}/move?date=${inDays(31)}`)
    check(r.status === 409 && /paying this quote in shares/.test(r.json?.statusMessage ?? ''), `nor moved to another day (${r.status})`)
    for (const t of Q.tokens.slice(1)) {
      const co = (await payShare(Q.code, t)).json
      await paid(co.reference, co.amountPesewas)
    }
    check((await bookingRow(codeQ)).status === 'quoted', 'two shares in: still a quote, waiting')
    const linkQ = (await view(Q.code, Q.tokens[0])).booking.link
    const coQ = (await call('POST', `/api/bookings/${codeQ}/pay`, { token: decodeURIComponent(linkQ.split('token=')[1]) })).json
    await paid(coQ.reference, coQ.amountPesewas)
    b = await bookingRow(codeQ)
    check(b.status === 'paid', `the last share pays the quote in full (${b.status})`)

    // A quote whose last day is today: the split's deadline is the end of today
    const leftToday = Date.parse(`${inDays(1)}T00:00:00Z`) - Date.now()
    const R = await group(['Esi', 'Kwesi'], 0, 'team-day-out')
    r = await book(R, R.tokens[0])
    const codeR = r.json?.code
    codes.add(codeR)
    await quote(codeR, { lines: [{ product: SLUG, amountPesewas: 2 * PRICE }], validUntil: inDays(0) })
    v = await view(R.code, R.tokens[0])
    const kwesi = v.members.filter(m => m.firstName === 'Kwesi').map(m => m.id)
    r = await split(R.code, R.tokens[0], { do: 'preview', method: 'equal', members: kwesi })
    if (leftToday > 61 * 60_000) check(r.status === 200 && r.json.deadline === `${inDays(1)}T00:00:00.000Z`, `a quote ending today: everyone pays by midnight (${r.json?.deadline})`)
    else check(r.status === 409, `a quote ending within the hour isn't split (${r.status})`)

    // The deadline passes on a split quote (its own quote, whatever the time of day): a late share never confirms it, and everyone is refunded
    const S = await group(['Abena', 'Kwesi'], 0, 'team-day-out')
    const codeS = (await book(S, S.tokens[0])).json?.code
    codes.add(codeS)
    await quote(codeS, { lines: [{ product: SLUG, amountPesewas: 2 * PRICE }], validUntil: inDays(5) })
    v = await view(S.code, S.tokens[0])
    const kwesiS = v.members.filter(m => m.firstName === 'Kwesi').map(m => m.id)
    r = await split(S.code, S.tokens[0], { do: 'preview', method: 'equal', members: kwesiS })
    await split(S.code, S.tokens[0], { do: 'start', method: 'equal', members: kwesiS, expect: r.json.shares.map(x => x.sharePesewas) })
    const coK = (await payShare(S.code, S.tokens[1])).json
    const kwesiPaid = (await paid(coK.reference, coK.amountPesewas)).id
    const linkS = v.booking.link ?? (await view(S.code, S.tokens[0])).booking.link
    const coA = (await call('POST', `/api/bookings/${codeS}/pay`, { token: decodeURIComponent(linkS.split('token=')[1]) })).json
    await db.query("UPDATE booking SET hold_expires_at = now() - interval '1 second' WHERE code = $1", [codeS])
    r = await call('POST', `/api/bookings/${codeS}/pay`, { token: decodeURIComponent(linkS.split('token=')[1]) })
    check(r.status === 409 && /quote has ended/.test(r.json?.statusMessage ?? ''), `after the split's deadline the quote can't be paid (${r.json?.statusMessage})`)
    // Abena's checkout, opened before the deadline, goes through after it and before the minute's sweep: it never confirms the quote
    const lateShare = await paid(coA.reference, coA.amountPesewas)
    await waitFor(() => fake.state.refunds.some(x => x.transaction === lateShare.id), Boolean)
    check((await bookingRow(codeS)).status === 'expired' && fake.state.refunds.some(x => x.transaction === lateShare.id), `the last share after the deadline never confirms a split quote: it ends and that share goes back (${(await bookingRow(codeS)).status})`)
    const sb = new PgBoss({ connectionString: url })
    sb.on('error', () => {})
    await sb.start()
    await runJob(db, sb, 'bookings.holds')
    const back = await waitFor(() => fake.state.refunds.some(x => x.transaction === kwesiPaid), Boolean)
    await sb.stop({ graceful: false })
    check((await bookingRow(codeS)).status === 'expired' && back, 'at the deadline the split quote ends and everyone who paid is refunded')
  }

  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(![...PHONES, '233240000098'].some(n => log.includes(n)) && !/\b(Kwame|Efua|Kojo|Esi|Ama|Serwa|Nana|Kakra|Akua|Yaw|Adwoa|Aba|Kwesi|Abena)\b/.test(log), 'the server log has no payer\'s number or name')
  }
}
finally {
  const ids = [...codes].filter(Boolean)
  if (ids.length) {
    await db.query('DELETE FROM money_attention WHERE booking_code = ANY($1)', [ids])
    await db.query('DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [ids]).catch(() => {})
    await db.query('DELETE FROM payer_reminder WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [ids]).catch(() => {})
    await db.query('DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [ids])
    await db.query('DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [ids])
    await db.query('DELETE FROM invoice WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [ids])
    await db.query('DELETE FROM stay_order WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))', [ids])
    await db.query('DELETE FROM booking WHERE code = ANY($1)', [ids])
  }
  if (cardIds.size) {
    await db.query('DELETE FROM gift_card_entry WHERE gift_card_id = ANY($1)', [[...cardIds]])
    await db.query('DELETE FROM gift_card WHERE id = ANY($1)', [[...cardIds]])
  }
  if (groups.size) await db.query('DELETE FROM group_plan WHERE code = ANY($1)', [[...groups]])
  if (companies.size) await db.query('DELETE FROM corporate_account WHERE id = ANY($1)', [[...companies]])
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
