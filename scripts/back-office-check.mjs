#!/usr/bin/env node
/**
 * The back office's bookings (#45, D104), against a running server, its
 * database and a stand-in Paystack (scripts/lib).
 *
 * - signed out, the three routes answer 401; a partner's member 404 (not a host);
 * - Home's cards, chart and latest bookings count a booking made today and
 *   its payment exactly, with names but no phone or email;
 * - Today lists a quote request, a quote out (red on its last day), a hold
 *   at checkout, a balance due this week, a stop waiting on its partner with
 *   the time left and tomorrow's trip, each in its own list;
 * - the list finds a booking by code, name, phone and email, filters by
 *   status and upcoming or past, and pages;
 * - one booking shows the contact, the stops with their partner, payments,
 *   money and the history; owners get the guest's link and a WhatsApp
 *   message with it; a member reads it without either, and can't quote;
 *   the page's tab title names the booking, never the guest (browser history);
 * - a host admin without two-step sign-in can't answer no (it refunds, D104);
 * - nothing personal reaches the server log (checked by the smoke test).
 *
 * Usage: node scripts/back-office-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person, sleep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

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
await readTheLog(db)
const admin = person(H)
const member = person(H)
const nobody = person(H)
const RUN = randomUUID().slice(0, 6)
const SLUG = `test-bo-check-${RUN}`
const MEMBER_EMAIL = `bo-member-${RUN}@example.com`
const MEMBER_PASSWORD = `Bo-Check-${RUN}-Passw0rd!`
const codes = new Set()
const eventKeys = []
let productId = null
let memberId = null
let ip = 0

async function book(body, contact) {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact, acceptTerms: true, ...body }, `10.80.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r
}
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.81.0.${++ip}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  return handled(db, `charge.success:${id}`)
}
const today = () => admin('GET', '/api/host/senchi/today')
const inList = (list, code) => list?.find(i => i.code === code)

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Back office check outing', 'per_person', 20000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, SLUG])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{09:00}', 40, current_date)`, [host, productId])

  console.log('== signed out and a partner can\'t read bookings')
  for (const path of ['/api/host/senchi/today', '/api/host/senchi/home?from=2027-01-01&to=2027-01-31', '/api/host/senchi/bookings', '/api/host/senchi/bookings/SNCH-AAAAAA']) {
    r = await nobody('GET', path)
    check(r.status === 401, `signed out ${path} → 401 (got ${r.status})`)
  }
  r = await admin('GET', '/api/host/dodi-world/today')
  check(r.status === 404, `a partner organisation has no Today (got ${r.status})`)
  r = await admin('GET', `/api/host/dodi-world/home?from=${inDays(0)}&to=${inDays(0)}`)
  check(r.status === 404, `nor Home's figures (got ${r.status})`)

  console.log('== the bookings Today lists')
  const request = (await book({ theme: 'team-day-out', date: inDays(30), guests: 20 }, { name: `Abena Request ${RUN}`, phone: '0241112233' })).json
  const quoted = (await book({ theme: 'team-day-out', date: inDays(31), guests: 14 }, { name: `Kofi Quoted ${RUN}`, email: `kofi-${RUN}@example.com` })).json
  r = await admin('POST', `/api/host/senchi/bookings/${quoted.code}/quote`, { lines: quoted.lines.map(l => ({ product: l.product, amountPesewas: 100_000 })), validUntil: inDays(0), note: 'Bus at 07:00' })
  check(r.status === 200, `quoted with today as its last day (got ${r.status})`)
  // A changed price needs a reason, audited with the old and new price (D104)
  const bump = { lines: quoted.lines.map((l, i) => ({ product: l.product, amountPesewas: i === 0 ? 120_000 : 100_000 })), validUntil: inDays(0), note: 'Bus at 07:00' }
  r = await admin('POST', `/api/host/senchi/bookings/${quoted.code}/quote`, bump)
  check(r.status === 400 && /Say why the price changed/.test(r.text) && r.json?.data?.needReason?.length === 1, `a changed price without a reason is refused (got ${r.status})`)
  bump.lines[0].reason = 'Coach hire went up'
  r = await admin('POST', `/api/host/senchi/bookings/${quoted.code}/quote`, bump)
  check(r.status === 200 && r.json?.result === 'quote updated', `with a reason it's sent (got ${r.status})`)
  const adj = (await db.query(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'booking.price_adjusted'`, [quoted.code])).rows.map(x => JSON.parse(x.details))
  check(adj.length === 1 && adj[0].fromPesewas === 100_000 && adj[0].toPesewas === 120_000 && adj[0].reason === 'Coach hire went up', `the change is audited (${JSON.stringify(adj)})`)
  const holding = (await book({ theme: 'anniversary-or-birthday', date: inDays(20), guests: 2, stops: [SLUG] }, { name: `Esi Holding ${RUN}`, phone: '+233205556677' })).json
  check(holding?.status === 'awaiting_payment', `a booking at checkout (${holding?.status})`)
  const balance = (await book({ theme: 'anniversary-or-birthday', date: inDays(10), guests: 2, stops: [SLUG] }, { name: `Yaw Balance ${RUN}`, email: `yaw-${RUN}@example.com` })).json
  const paidDeposit = await payNow(balance)
  const tomorrow = (await book({ theme: 'anniversary-or-birthday', date: inDays(1), guests: 2, stops: [SLUG] }, { name: `Akua Tomorrow ${RUN}`, phone: '0207778899' })).json
  await payNow(tomorrow)
  const partner = (await book({ theme: 'anniversary-or-birthday', date: inDays(25), guests: 2, stops: [SLUG] }, { name: `Kwame Partner ${RUN}`, phone: '0201234567' })).json
  await payNow(partner)
  // Make its stop one the partner is asked about, with 90 minutes to answer (an overdue one
  // would be cancelled by the minute sweep; red past the deadline is in the unit test)
  await db.query(`UPDATE booking SET status = 'awaiting_partner' WHERE code = $1`, [partner.code])
  await db.query(`UPDATE booking_line SET asked = true, status = 'requested', partner_due_at = now() + interval '90 minutes' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [partner.code])

  r = await today()
  const t = r.json
  check(r.status === 200 && !!inList(t?.quoteRequests, request.code), `a quote request (got ${r.status})`)
  check(inList(t?.quotesOut, quoted.code)?.late === true && /last day to pay is today/.test(inList(t.quotesOut, quoted.code).detail), 'a quote out on its last day, red')
  check(/places let go in \d+ min/.test(inList(t?.holds, holding.code)?.detail ?? ''), `a hold at checkout with its minutes (${inList(t?.holds, holding.code)?.detail})`)
  check(paidDeposit?.state === 'processed' && /left$/.test(inList(t?.balances, balance.code)?.title ?? '') && inList(t.balances, balance.code).late === false, `a balance due this week (${inList(t?.balances, balance.code)?.title})`)
  check(inList(t?.trips, tomorrow.code)?.title === 'Tomorrow · Anniversary or birthday', `tomorrow's trip, by the occasion's name (${inList(t?.trips, tomorrow.code)?.title})`)
  check(inList(t?.partners, partner.code)?.late === false && /1 h 29 min left|1 h 30 min left/.test(inList(t.partners, partner.code).detail), `a stop waiting on its partner, with the time left (${inList(t?.partners, partner.code)?.detail})`)
  check(t?.late >= 1, `the late count includes the quote's last day (${t?.late})`)
  check(!JSON.stringify(t).includes('0241112233') && !JSON.stringify(t).includes(`kofi-${RUN}@example.com`), 'Today carries names, never phones or emails')

  console.log('== Home: the cards, the chart and the latest bookings')
  const homeBefore = (await admin('GET', `/api/host/senchi/home?from=${inDays(-6)}&to=${inDays(0)}&period=daily`)).json
  // One more paid booking, so the figures can be compared exactly
  const extra = (await book({ theme: 'anniversary-or-birthday', date: inDays(12), guests: 3, stops: [SLUG] }, { name: `Ekow Home ${RUN}`, email: `ekow-${RUN}@example.com` })).json
  await payNow(extra)
  const extraPaid = (await db.query(`SELECT amount_pesewas FROM payment WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND status = 'success'`, [extra.code])).rows[0]?.amount_pesewas
  r = await admin('GET', `/api/host/senchi/home?from=${inDays(-6)}&to=${inDays(0)}&period=daily`)
  const home = r.json
  check(r.status === 200 && home.bookings.value === homeBefore.bookings.value + 1 && home.guests.value === homeBefore.guests.value + 3, `a booking made today counts, with its guests (${homeBefore.bookings.value} → ${home.bookings.value})`)
  check(extraPaid > 0 && home.collected.pesewas === homeBefore.collected.pesewas + extraPaid, `its payment counts as collected (${homeBefore.collected.pesewas} → ${home.collected.pesewas})`)
  check(home.series.length === 7 && home.series[6].date === inDays(0) && home.series[6].pesewas === homeBefore.series[6].pesewas + extraPaid && home.series.reduce((n, x) => n + x.pesewas, 0) === home.collected.pesewas, 'the chart: a day each for 7 days, adding up to the card')
  check(home.latest[0]?.code === extra.code && home.latest[0].contactName === `Ekow Home ${RUN}` && !JSON.stringify(home).includes(`ekow-${RUN}`) && !JSON.stringify(home).includes('+233'), 'the latest booking first, by name, no phone or email')
  check(typeof home.attention.count === 'number', `money that needs attention (${home.attention.count})`)
  r = await admin('GET', `/api/host/senchi/home?from=${inDays(0)}&to=${inDays(-1)}`)
  check(r.status === 400, `a range that ends before it starts is refused (got ${r.status})`)
  r = await admin('GET', '/admin/senchi')
  check(r.status === 200 && r.text.includes('Needs doing') && r.text.includes('Money collected') && r.text.includes('Latest bookings'), `Home shows Today's lists and the figures (got ${r.status})`)

  console.log('== finding bookings')
  const find = async (query, label, code, expect = true) => {
    r = await admin('GET', `/api/host/senchi/bookings?when=all&${query}`)
    const has = !!r.json?.bookings?.some(b => b.code === code)
    check(r.status === 200 && has === expect, `${label} (got ${r.status}, ${r.json?.total})`)
  }
  await find(`q=${request.code}`, 'by code', request.code)
  await find(`q=${encodeURIComponent(`abena request ${RUN}`)}`, 'by name, any case', request.code)
  await find('q=0241112233', 'by phone as typed with a 0', request.code)
  await find(`q=${encodeURIComponent(`yaw-${RUN}@`)}`, 'by part of the email', balance.code)
  await find(`q=${RUN}&status=quoted`, 'by status', quoted.code)
  await find(`q=${RUN}&status=quoted`, 'and only that status', request.code, false)
  r = await admin('GET', `/api/host/senchi/bookings?q=${RUN}&when=past`)
  check(r.status === 200 && r.json?.total === 0, `none of them is past (${r.json?.total})`)
  r = await admin('GET', `/api/host/senchi/bookings?q=${RUN}`)
  check(r.json?.total === 7 && r.json.bookings[0].date <= r.json.bookings[6].date && r.json.bookings[0].theme === 'Anniversary or birthday', `upcoming, soonest first, by occasion name (${r.json?.total}, ${r.json?.bookings?.[0]?.theme})`)
  const row = r.json?.bookings?.find(b => b.code === balance.code)
  check(row?.netPesewas > 0 && row.netPesewas < row.totalPesewas, `the list shows paid against the total (${row?.netPesewas} / ${row?.totalPesewas})`)
  r = await admin('GET', '/api/host/senchi/bookings?status=nonsense')
  check(r.status === 400, `an unknown status is refused (got ${r.status})`)
  // % and _ are characters, not wildcards: as wildcards these would match the run's own bookings
  r = await admin('GET', `/api/host/senchi/bookings?when=all&q=${RUN}%25`)
  check(r.status === 200 && r.json?.total === 0, `a % in the search is a character (got ${r.status}, ${r.json?.total})`)
  r = await admin('GET', `/api/host/senchi/bookings?when=all&q=${RUN}_`)
  check(r.status === 200 && r.json?.total === 0, `so is an _ (got ${r.status}, ${r.json?.total})`)

  console.log('== one booking, as the owner')
  r = await admin('GET', `/api/host/senchi/bookings/${balance.code.toLowerCase()}`)
  const d = r.json
  check(r.status === 200 && d.contact?.email === `yaw-${RUN}@example.com` && d.contact.name === `Yaw Balance ${RUN}` && d.themeName === 'Anniversary or birthday', `the guest's contact and the occasion (got ${r.status})`)
  check(d.lines?.[0]?.supplier === 'Senchi Retreat' && d.payments?.[0]?.status === 'success' && d.paidPesewas === d.payments[0].amountPesewas, 'its stops with who supplies them, the payment and the money')
  // Its receipts are in it too, whenever their job has run (#990)
  const story = d.history?.filter(h => h.kind !== 'message').map(h => h.action)
  check(story?.join() === 'booking.submitted,payment.checkout_started,payment.received,booking.confirmed', `its history (${story?.join(' → ')})`)
  check(d.canEdit === true && d.guestLink?.includes(`/booking/${balance.code}?token=`) && d.whatsapp === null, 'owners get the guest link; no WhatsApp without a phone')
  r = await admin('GET', d.guestLink.replace(/^https?:\/\/[^/]+/, '').replace('/booking/', '/api/bookings/'))
  check(r.status === 200 && r.json?.code === balance.code, `the link opens the guest's booking (got ${r.status})`)
  r = await admin('GET', `/api/host/senchi/bookings/${quoted.code}`)
  check(r.json?.whatsapp === null && r.json?.quoteNote === 'Bus at 07:00', 'a quote shows its note')
  r = await admin('GET', `/api/host/senchi/bookings/${holding.code}`)
  check(r.json?.whatsapp?.startsWith('https://wa.me/233205556677?text=') && decodeURIComponent(r.json.whatsapp).includes(r.json.guestLink), `WhatsApp to their number with the link (${r.json?.whatsapp?.slice(0, 40)})`)
  r = await admin('GET', `/admin/senchi/bookings/${holding.code}`)
  const title = r.text?.match(/<title>([^<]*)<\/title>/)?.[1] ?? ''
  check(r.status === 200 && title.startsWith(`Booking ${holding.code}`) && !title.includes('Esi'), `the page's tab title has the code, not the guest's name (${title})`)
  r = await admin('GET', '/api/host/senchi/bookings/SNCH-ZZZZZZ')
  check(r.status === 404, `no such booking → 404 (got ${r.status})`)

  console.log('== a member reads, without the link, and can\'t quote')
  r = await admin('POST', '/api/auth/admin/create-user', { email: MEMBER_EMAIL, password: MEMBER_PASSWORD, name: 'Back office member', role: 'user' })
  memberId = r.json?.user?.id
  await db.query(`UPDATE "user" SET email_verified = true WHERE id = $1`, [memberId])
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'member', now())`, [host, memberId])
  await sleep(11_000) // the sign-in rate-limit window (#126)
  r = await member('POST', '/api/auth/sign-in/email', { email: MEMBER_EMAIL, password: MEMBER_PASSWORD })
  check(r.status === 200, `member signs in (got ${r.status})`)
  r = await member('GET', `/api/host/senchi/bookings/${holding.code}`)
  check(r.status === 200 && r.json?.canEdit === false && r.json?.guestLink === null && r.json?.whatsapp === null && r.json?.contact?.phone === '+233205556677', `reads it, no link or WhatsApp (got ${r.status})`)
  r = await member('GET', '/api/host/senchi/today')
  check(r.status === 200 && !!inList(r.json?.quoteRequests, request.code), `reads Today (got ${r.status})`)
  r = await member('POST', `/api/host/senchi/bookings/${request.code}/quote`, { lines: request.lines.map(l => ({ product: l.product, amountPesewas: 1 })), validUntil: inDays(3) })
  check(r.status === 403, `can't quote (got ${r.status})`)
  r = await member('POST', `/api/host/senchi/bookings/${request.code}/quote`, { lines: request.lines.map(l => ({ product: l.product, amountPesewas: 1 })), validUntil: inDays(3), remove: [request.lines[0].product] })
  check(r.status === 403, `can't take a stop off or add one (#376) (got ${r.status})`)

  console.log('== staff notes: any member, in the history with who wrote it, never the guest (#379)')
  r = await member('POST', `/api/host/senchi/bookings/${request.code}/notes`, { body: 'Organiser wants a vegetarian lunch for six.' })
  check(r.status === 200, `a member adds a note (got ${r.status})`)
  r = await member('POST', `/api/host/senchi/bookings/${request.code}/notes`, { body: 'Deposit card 4111 1111 1111 1111' })
  check(r.status === 400 && /card numbers/.test(r.text), `a card number is refused (got ${r.status})`)
  r = await member('POST', `/api/host/senchi/bookings/${request.code}/notes`, { body: 'Ghana Card GHA-123456789-0' })
  check(r.status === 400 && /ID numbers/.test(r.text), `a Ghana Card number is refused (got ${r.status})`)
  r = await admin('GET', `/api/host/senchi/bookings/${request.code}`)
  const noted = r.json?.history?.find(h => h.action === 'note')
  check(noted?.note === 'Organiser wants a vegetarian lunch for six.' && noted?.by === 'Back office member', `in the history with who wrote it (${noted?.by})`)
  r = await admin('GET', `/api/bookings/${request.code}?token=${encodeURIComponent(request.token)}`)
  check(r.status === 200 && !r.text.includes('vegetarian'), `the guest's page never has it (got ${r.status})`)
  r = await person(H)('POST', `/api/host/senchi/bookings/${request.code}/notes`, { body: 'signed out' })
  check(r.status === 401 || r.status === 403, `signed out can't add a note (got ${r.status})`)

  console.log('== what a guest would like goes with the booking, as a note for the host (#865, D354)')
  const wishful = (await book({ theme: 'team-day-out', date: inDays(32), guests: 12, wishes: ['Travelling with 2 children', 'A cot, please', '15:00 my card is 4111 1111 1111 1111'] }, { name: `Kofi Wishes ${RUN}`, phone: '+233205550003' })).json
  r = await admin('GET', `/api/host/senchi/bookings/${wishful.code}`)
  const wished = r.json?.history?.filter(h => h.action === 'note') ?? []
  check(wished.length === 1 && wished[0].note === 'From the guest\'s plan: Travelling with 2 children; A cot, please', `one note, with the card number left out (${wished.map(h => h.note).join(' | ') || 'none'})`)
  // The same booking sent again with one more wish (a cot thought of later): one more note, never a second booking
  const again = { idempotencyKey: randomUUID(), theme: 'team-day-out', date: inDays(32), guests: 12, contact: { name: `Kofi Wishes ${RUN}`, phone: '+233205550003' }, acceptTerms: true }
  const one = (await admin('POST', '/api/bookings', again, `10.80.0.${++ip}`)).json
  const two = await admin('POST', '/api/bookings', { ...again, wishes: ['A cot, please'] }, `10.80.0.${++ip}`)
  await admin('POST', '/api/bookings', { ...again, wishes: ['A cot, please'] }, `10.80.0.${++ip}`)
  const later = (await admin('GET', `/api/host/senchi/bookings/${one.code}`)).json?.history?.filter(h => h.action === 'note') ?? []
  check(two.status === 200 && two.json?.code === one.code && later.length === 1 && later[0].note.endsWith('A cot, please'), `a wish added when the booking is sent again: the same booking, one note (${two.status}, ${later.map(h => h.note).join(' | ') || 'none'})`)
  r = await admin('GET', `/api/bookings/${wishful.code}?token=${encodeURIComponent(wishful.token)}`)
  check(r.status === 200 && !r.text.includes('A cot, please'), `not on the guest's own page (got ${r.status})`)
  console.log('== bookings by where they came from, as Home\'s AI assistants card counts them (#431)')
  const sent = (await book({ theme: 'team-day-out', date: inDays(33), guests: 12, attribution: { source: 'chatgpt.com', medium: 'ai' } }, { name: `Sent By Ai ${RUN}`, phone: '+233205550001' })).json
  const madeBy = (await book({ theme: 'team-day-out', date: inDays(34), guests: 12 }, { name: `Made By Ai ${RUN}`, phone: '+233205550002' })).json
  await db.query(`UPDATE booking SET created_via = 'agent', agent_name = 'Claude for Ama', source = 'claude.ai', medium = 'agent' WHERE code = $1`, [madeBy.code])
  const madeDay = new Date().toISOString().slice(0, 10)
  const span = `madeFrom=${madeDay}&madeTo=${madeDay}`
  r = await member('GET', `/api/host/senchi/bookings?came=sent&when=all&${span}`)
  const sentRow = r.json?.bookings?.find(b => b.code === sent.code)
  check(r.status === 200 && sentRow?.came?.way === 'sent' && sentRow?.came?.who === 'chatgpt.com' && !r.json.bookings.some(b => b.code === madeBy.code), `a member filters sent by assistants: the ChatGPT one, not the one an agent made (got ${r.status})`)
  r = await member('GET', `/api/host/senchi/bookings?came=made&assistant=claude.ai&when=all&${span}`)
  check(r.status === 200 && r.json?.bookings?.map(b => b.code).includes(madeBy.code) && !r.text.includes('Claude for Ama'), `made by Claude: found, and the agent's own words never shown (got ${r.status})`)
  for (const way of ['made', 'sent']) {
    const card = (await member('GET', `/api/host/senchi/assistants?from=${madeDay}&to=${madeDay}`)).json?.[way]?.bookings
    const list = (await member('GET', `/api/host/senchi/bookings?came=${way}&when=all&${span}`)).json?.total
    check(card === list && list >= 1, `${way}: Home's card and the filtered list agree (${card} and ${list})`)
  }
  r = await member('GET', `/api/host/senchi/bookings?came=sent&when=all&madeFrom=${inDays(-30)}&madeTo=${inDays(-29)}`)
  check(r.status === 200 && !r.json.bookings.some(b => b.code === sent.code), 'outside the days they were made: not listed')
  r = await person(H)('GET', `/api/host/senchi/bookings?came=sent&when=all&${span}`)
  check(r.status === 401 || r.status === 403, `signed out can't filter (got ${r.status})`)
  r = await member('GET', '/api/host/senchi/bookings?came=elsewhere')
  check(r.status === 400, `an unknown way → 400 (got ${r.status})`)
  const audited = (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE target_id = $1 AND details LIKE '%vegetarian%'`, [request.code])).rows[0].n
  check(audited === 0, 'the note is not copied into the audit log')
  r = await member('GET', '/api/host/dodi-world/today')
  check(r.status === 403 || r.status === 404, `can't read another organisation (got ${r.status})`)

  console.log('== a host admin needs two-step sign-in to answer no: it refunds')
  await db.query(`UPDATE member SET role = 'admin' WHERE user_id = $1`, [memberId])
  r = await member('POST', `/api/host/senchi/bookings/${partner.code}/lines/${SLUG}/answer`, { answer: 'decline' })
  check(r.status === 403 && /Two-step/.test(r.text), `an admin without two-step sign-in can't decline (got ${r.status})`)
  r = await admin('GET', `/api/host/senchi/bookings/${partner.code}`)
  check(r.json?.status === 'awaiting_partner' && r.json?.paidPesewas > 0 && !r.json?.refundPendingPesewas, `and nothing changed or went back (${r.json?.status})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (productId) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  if (memberId) {
    await db.query(`DELETE FROM member WHERE user_id = $1`, [memberId])
    await db.query(`DELETE FROM session WHERE user_id = $1`, [memberId])
    await db.query(`DELETE FROM account WHERE user_id = $1`, [memberId])
    await db.query(`DELETE FROM "user" WHERE id = $1`, [memberId])
  }
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} back office check(s) failed`)
  process.exit(1)
}
console.log('\nAll back office checks passed')
