#!/usr/bin/env node
/**
 * Booking submit, holds and idempotency, end to end against a running
 * server and its database (#35, #42; TRD Testing).
 *
 * - 50 parallel submits for one place each on a 10-place departure: exactly
 *   10 booked, 40 refused, never oversold;
 * - once a trip is over its page asks a day out whether they loved it, and a
 *   funeral's never does, the day after or later (#903);
 * - the same submission sent twice at once, and again later, makes one
 *   booking; the same key with a different trip is refused;
 * - a two-night stay on a one-room flat: two at once, one wins;
 * - an expired hold stops counting at once, and the sweep expires the booking;
 * - the booking page needs its signed token; submit is refused signed out
 *   while booking is closed;
 * - a quote-only occasion makes a request with nothing held;
 * - in the Book sheet, the same trip sent twice from one phone is one booking
 *   while its hold runs, and a new one once it has run out (#958, D396); a tab
 *   still holding the old key joins the new one, and a payment that got there
 *   as the time ran out brings its booking back instead.
 *
 * Usage: node scripts/booking-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD (as in smoke.yml), and the catalogue
 * seeds. The Book sheet part opens the system Chrome (CHROME_PATH elsewhere).
 * Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { fakePaystack, waitFor } from './lib/money-test.mjs'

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

const failures = []
const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) failures.push(label)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** A person with a cookie jar. `ip` sets the address the rate limiter sees */
function person() {
  const jar = new Map()
  async function call(method, path, body, ip) {
    const headers = { origin: H }
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (ip) headers['x-forwarded-for'] = ip
    const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';')
      const i = pair.indexOf('=')
      const v = pair.slice(i + 1)
      if (v) jar.set(pair.slice(0, i), v)
      else jar.delete(pair.slice(0, i))
    }
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* empty */ }
    return { status: res.status, text, json }
  }
  return { call }
}

const iso = d => d.toISOString().slice(0, 10)
const inDays = n => iso(new Date(Date.now() + n * 86_400_000))
const DATE = inDays(30)
const SLUG = `test-booking-check-${randomUUID().slice(0, 6)}`
const contact = { name: 'Booking check guest', phone: '024 000 0000' }
const submit = (extra = {}) => ({ theme: 'lake-day-out', date: DATE, guests: 1, stops: [SLUG], idempotencyKey: randomUUID(), contact, acceptTerms: true, ...extra })

const db = new pg.Client({ connectionString: url })
await db.connect()
let chrome = null
let paystack = null
/** A phone in the browser, signed in as the sys-admin: Book shows before booking opens to guests */
async function phone() {
  const signIn = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': H }, body: JSON.stringify({ email: adminEmails.split(',')[0].trim(), password: adminPassword }) })
  if (!signIn.ok) throw new Error(`the browser's sign-in returned ${signIn.status}`)
  chrome = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  const c = await chrome.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' })
  await c.addCookies(signIn.headers.getSetCookie().map(x => x.split(';')[0]).map(kv => ({ name: kv.slice(0, kv.indexOf('=')), value: kv.slice(kv.indexOf('=') + 1), url: H })))
  await c.route(/images\.unsplash\.com/, r => r.abort())
  // Paystack's page itself isn't part of this: back on our own site, so what the phone kept can be read
  await c.route(/checkout\.paystack\./, r => r.fulfill({ status: 302, headers: { location: `${H}/privacy` } }))
  return c.newPage()
}
let productId = null
const codes = new Set()

try {
  const host = (await db.query(`SELECT organization_id FROM product WHERE slug = 'senchi-f2' LIMIT 1`)).rows[0]?.organization_id
  if (!host) throw new Error('Seed the catalogue first (senchi-f2 missing)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Booking check cruise', 'per_person', 41100, 'instant', 'published', true, true, current_date)
    RETURNING id`, [host, SLUG])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 10, current_date)`, [host, productId])

  console.log('== closed to guests until booking opens (D32)')
  const guest = person()
  let r = await guest.call('POST', '/api/bookings', submit())
  check(r.status === 403, `signed-out submit refused while booking is closed (got ${r.status})`)

  const admin = person()
  r = await admin.call('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)

  console.log('== 50 parallel holds on a 10-place departure (#42)')
  const results = await Promise.all(Array.from({ length: 50 }, (_, i) => admin.call('POST', '/api/bookings', submit(), `10.9.${Math.floor(i / 15)}.${i}`)))
  const won = results.filter(x => x.status === 201)
  const full = results.filter(x => x.status === 409)
  won.forEach(x => codes.add(x.json.code))
  check(won.length === 10 && full.length === 40, `10 booked, 40 refused (got ${won.length} and ${full.length}; others ${results.filter(x => x.status !== 201 && x.status !== 409).map(x => x.status).join(',') || 'none'})`)
  check(full.every(x => /filled up/.test(x.text) && x.json?.data?.full?.includes(SLUG)), 'each refusal says the stop filled up')
  const s = (await db.query(`SELECT s.capacity, s.held, (SELECT coalesce(sum(quantity), 0) FROM hold h WHERE h.slot_id = s.id AND h.status = 'active')::int AS active FROM slot s WHERE product_id = $1 AND on_date = $2`, [productId, DATE])).rows
  check(s.length === 1 && s[0].held === 10 && s[0].active === 10 && s[0].capacity === 10, `one departure, 10 held, never more (got ${JSON.stringify(s)})`)
  // What a guest sees before trying (#734, D332): the same departure, from the slots booking reads
  const looks = async (from) => {
    const q = (await guest.call('POST', '/api/plan/quote', { theme: 'lake-day-out', date: DATE, guests: 1, stops: [SLUG] }, `10.9.9.${from}`)).json
    const v1 = (await guest.call('GET', `/api/v1/availability?product=${SLUG}&date=${DATE}&guests=1`, undefined, `10.9.9.${from}`)).json?.days?.[0]
    const page = (await guest.call('GET', `/api/experiences/${SLUG}`, undefined, `10.9.9.${from}`)).json?.schedule?.soldOut
    const html = (await guest.call('GET', `/experiences/${SLUG}`, undefined, `10.9.9.${from}`)).text
    return { line: q?.lines?.[0], bookable: q?.bookable, v1, page, html }
  }
  let seen = await looks(1)
  check(seen.line?.availability === 'full' && seen.line.soldOut === true && seen.bookable === false, `sold out in the planner before anyone tries (got ${JSON.stringify({ a: seen.line?.availability, s: seen.line?.soldOut, b: seen.bookable })})`)
  check(seen.v1?.availability === 'full' && seen.v1.soldOut === true && seen.v1.fullTimes?.join() === '10:00', `and in the public API (got ${JSON.stringify(seen.v1)?.slice(0, 160)})`)
  check(JSON.stringify(seen.page) === JSON.stringify([{ date: DATE, times: null }]) && /Sold out:/.test(seen.html), `and on its own page (got ${JSON.stringify(seen.page)})`)
  const first = won[0]?.json
  check(first?.status === 'awaiting_payment' && first.totalPesewas === 41100 && first.lines?.[0]?.startTime === '10:00' && !!first.holdExpiresAt && !!first.token, 'a won booking awaits payment, priced by the server, with its departure, deadline and token')
  const mins = (Date.parse(first.holdExpiresAt) - Date.now()) / 60_000
  check(mins > 13 && mins <= 15.1, `held for 15 minutes (got ${mins.toFixed(1)})`)
  check(!JSON.stringify(first).includes('240000000') && !JSON.stringify(first).includes('Booking check guest'), 'the response carries no contact details')

  const payers = (await db.query(`SELECT number, is_organiser, name, phone, email FROM booking_payer p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1`, [first.code])).rows
  check(payers.length === 1 && payers[0].number === 1 && payers[0].is_organiser && !payers[0].name && !payers[0].phone && !payers[0].email, 'one payer, the organiser, with no copied contact (#104)')
  check(first.paidPesewas === 0 && Array.isArray(first.payments) && first.payments.length === 0, 'nothing paid yet, no payments (#104)')

  console.log('== double submit (#42)')
  const again = submit({ guests: 1 })
  // Free a place first so the double submit can win one
  await db.query(`UPDATE hold SET expires_at = now() - interval '1 second' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [first.code])
  await db.query(`UPDATE booking SET hold_expires_at = now() - interval '1 second' WHERE code = $1`, [first.code])
  seen = await looks(2)
  check(seen.line?.availability !== 'full' && !seen.line?.soldOut && seen.v1?.availability !== 'full' && seen.page?.length === 0, `a hold that ran out shows its place again at once (got ${JSON.stringify({ a: seen.line?.availability, v1: seen.v1?.availability, page: seen.page })})`)
  const [d1, d2] = await Promise.all([admin.call('POST', '/api/bookings', again, '10.8.0.1'), admin.call('POST', '/api/bookings', again, '10.8.0.2')])
  const d3 = await admin.call('POST', '/api/bookings', again, '10.8.0.3')
  check([d1.status, d2.status].sort().join() === '200,201' && d3.status === 200, `the same key twice at once: one 201, one 200; later 200 (got ${d1.status}, ${d2.status}, ${d3.status})`)
  check(d1.json?.code && d1.json.code === d2.json?.code && d2.json.code === d3.json?.code, 'all three answer with the same booking')
  codes.add(d1.json?.code)
  const n = (await db.query(`SELECT count(*)::int AS n FROM booking WHERE idempotency_key = $1`, [again.idempotencyKey])).rows[0].n
  check(n === 1, `one booking row for the key (got ${n})`)
  r = await admin.call('POST', '/api/bookings', { ...again, guests: 2 }, '10.8.0.4')
  check(r.status === 409 && /different details/.test(r.text), `the same key with a different trip is refused (got ${r.status})`)

  console.log('== an expired hold stops counting at once')
  check(d1.status === 201 || d2.status === 201, 'the expired hold\'s place went to the double submit before any sweep ran')
  r = await admin.call('POST', '/api/bookings', submit(), '10.8.0.5')
  check(r.status === 409, `the departure is full again (got ${r.status})`)

  console.log('== the booking page needs its token')
  r = await guest.call('GET', `/api/bookings/${first.code}?token=${encodeURIComponent(first.token)}`)
  check(r.status === 200 && r.json?.code === first.code && r.json?.totalPesewas === 41100, `with the token: 200 (got ${r.status})`)
  r = await guest.call('GET', `/api/bookings/${first.code}?token=${encodeURIComponent(won[1].json.token)}`)
  check(r.status === 404, `another booking's token: 404 (got ${r.status})`)
  r = await guest.call('GET', `/api/bookings/${first.code}`)
  check(r.status === 404, `no token: 404 (got ${r.status})`)

  console.log('== after the trip: a day out is wished well, a funeral\'s page is quiet (#903)')
  // One of the ten above, moved into the past as a trip that went ahead
  const past = won[2].json
  const LIVELY = /Hope you loved it|Thank you for coming|Plan another trip|Plan the next one|wonderful time/g
  const pageOf = async (theme, ago, status = 'paid') => {
    await db.query(`UPDATE booking SET theme_slug = $2, on_date = $3, status = $4 WHERE code = $1`, [past.code, theme, inDays(-ago), status])
    await db.query(`UPDATE booking_line SET on_date = $2, status = 'accepted' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [past.code, inDays(-ago)])
    const p = await guest.call('GET', `/booking/${past.code}?token=${encodeURIComponent(past.token)}`, undefined, '10.4.0.1')
    // What is read on the page, not the data its script carries
    return { status: p.status, words: p.text.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') }
  }
  for (const [when, ago, status] of [['the day after', 1, 'paid'], ['three days later', 3, 'paid'], ['completed', 3, 'completed']]) {
    const out = await pageOf('lake-day-out', ago, status)
    check(out.status === 200 && /Hope you loved it/.test(out.words), `a day out, ${when}: "Hope you loved it" (got ${out.status} ${[...new Set(out.words.match(LIVELY) ?? [])]})`)
    const f = await pageOf('funeral-weekend', ago, status)
    check(f.status === 200 && /Your trip has ended/.test(f.words) && !f.words.match(LIVELY), `a funeral weekend, ${when}: "Your trip has ended", and nothing cheerful (got ${f.status} ${[...new Set(f.words.match(LIVELY) ?? [])].join(', ') || 'none'})`)
  }
  const onTheDay = await pageOf('funeral-weekend', 0)
  check(onTheDay.status === 200 && !onTheDay.words.match(LIVELY), `and nothing cheerful on its day (got ${onTheDay.words.match(LIVELY)})`)

  console.log('== a two-night stay on a one-room flat: two at once, one wins')
  const stay = () => ({ theme: 'stay-by-the-volta', date: inDays(45), guests: 2, nights: 2, stops: ['senchi-f2'], idempotencyKey: randomUUID(), contact, acceptTerms: true })
  const [s1, s2] = await Promise.all([admin.call('POST', '/api/bookings', stay(), '10.7.0.1'), admin.call('POST', '/api/bookings', stay(), '10.7.0.2')])
  for (const x of [s1, s2]) if (x.json?.code) codes.add(x.json.code)
  check([s1.status, s2.status].sort().join() === '201,409', `one 201 and one 409 (got ${s1.status}, ${s2.status})`)
  const stayCode = (s1.status === 201 ? s1 : s2).json?.code
  const nights = (await db.query(`SELECT count(*)::int AS n FROM hold h JOIN booking b ON b.id = h.booking_id WHERE b.code = $1`, [stayCode])).rows[0].n
  check(nights === 2, `the winner holds both nights (got ${nights})`)

  console.log('== quote-only occasion: a request, nothing held')
  r = await admin.call('POST', '/api/bookings', { theme: 'team-day-out', date: inDays(40), guests: 25, idempotencyKey: randomUUID(), contact, acceptTerms: true }, '10.6.0.1')
  if (r.json?.code) codes.add(r.json.code)
  const held = r.json?.code ? (await db.query(`SELECT count(*)::int AS n FROM hold h JOIN booking b ON b.id = h.booking_id WHERE b.code = $1`, [r.json.code])).rows[0].n : -1
  check(r.status === 201 && r.json?.status === 'requested' && r.json?.holdExpiresAt === null && held === 0, `requested, no deadline, no holds (got ${r.status} ${r.json?.status}, ${held} holds)`)

  console.log('== the same trip again in the Book sheet, on one phone (#958, D396)')
  {
    const tue = new Date(`${inDays(43)}T00:00:00Z`)
    tue.setUTCDate(tue.getUTCDate() + ((2 - tue.getUTCDay() + 7) % 7))
    paystack = await fakePaystack(process.env.NUXT_PAYSTACK_SECRET_KEY)
    const page = await phone()
    const since = (await db.query('SELECT now()::text AS t')).rows[0].t
    /** Opens the planner and fills the sheet in as before */
    const fill = async (tab) => {
      await tab.goto(`${H}/plan/lake-day-out?stay=test-weekend-cabin&date=${iso(tue)}&guests=2&nights=1`, { waitUntil: 'networkidle' })
      await tab.evaluate(() => localStorage.removeItem('senchi:last-booking'))
      await tab.getByRole('button', { name: /^Book$/ }).click({ timeout: 15_000 })
      await tab.getByLabel('Your name').fill(contact.name)
      await tab.getByLabel('Phone (WhatsApp)').fill('024 000 0044')
      await tab.getByRole('checkbox', { name: /I agree to the booking terms/ }).check()
    }
    /** The booking this phone says it made: its page or Paystack has opened */
    const made = async (tab) => {
      const last = await waitFor(() => tab.evaluate(() => JSON.parse(localStorage.getItem('senchi:last-booking') ?? 'null')).catch(() => null), v => !!v)
      if (last?.code) codes.add(last.code)
      return last?.code ?? null
    }
    const book = async () => {
      await fill(page)
      await page.getByRole('button', { name: /^Hold my places and pay/ }).click()
      return made(page)
    }
    /** Its time runs out, and the server's own sweep lets it go (up to a minute) */
    const runOut = async (code) => {
      await db.query(`UPDATE hold SET expires_at = now() - interval '1 second' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [code])
      await db.query(`UPDATE booking SET hold_expires_at = now() - interval '1 second' WHERE code = $1`, [code])
      return waitFor(() => statusOf(code), v => v === 'expired', { ceilingMs: 90_000 })
    }
    const statusOf = async code => (await db.query(`SELECT status FROM booking WHERE code = $1`, [code])).rows[0]?.status
    const one = await book()
    check(!!one && await statusOf(one) === 'awaiting_payment', `booked and held (got ${one}, ${await statusOf(one)})`)
    const two = await book()
    check(!!two && two === one, `while the hold runs, the same trip again is the same booking (got ${two}, not ${one})`)
    // Another tab sends the same trip and never hears back: it keeps that key in hand
    const tab = await page.context().newPage()
    await fill(tab)
    await tab.route('**/api/bookings', async (r) => { await r.fetch(); await r.abort() })
    await tab.getByRole('button', { name: /^Hold my places and pay/ }).click()
    const again = tab.getByRole('button', { name: 'Try again' })
    await again.waitFor({ timeout: 15_000 })
    await tab.unroute('**/api/bookings')
    const gone = await runOut(one)
    check(gone === 'expired', `its hold ran out (got ${gone})`)
    const three = await book()
    check(!!three && three !== one && await statusOf(three) === 'awaiting_payment' && await statusOf(one) === 'expired', `the same trip again is a new booking, held, not the one that ran out (got ${three}, ${await statusOf(three)}; the first was ${one})`)
    const four = await book()
    check(four === three, `and that one is the booking from then on (got ${four}, not ${three})`)
    await tab.evaluate(() => localStorage.removeItem('senchi:last-booking'))
    await again.click()
    const five = await made(tab)
    check(five === three, `Try again in a tab left open since before gives the new one too (got ${five}, not ${three})`)
    const made2 = async () => (await db.query(`SELECT count(*)::int AS n FROM booking WHERE contact_phone = '+233240000044' AND contact_name = $1 AND created_at >= $2::timestamptz`, [contact.name, since])).rows[0].n
    check(await made2() === 2, `two bookings in all for six taps (got ${await made2()})`)
    // The guest paid as the time ran out, and Paystack's notice hasn't come: the same trip again finds that out, and sells nothing twice
    const pay = (await db.query(`SELECT reference, amount_pesewas FROM payment WHERE booking_id = (SELECT id FROM booking WHERE code = $1) ORDER BY created_at DESC LIMIT 1`, [three])).rows[0]
    const over = await runOut(three)
    paystack.state.charges.set(pay?.reference, { status: 'success', amount: Number(pay?.amount_pesewas), id: 95_800_001 })
    const six = await book()
    check(over === 'expired' && six === three && !['expired', 'awaiting_payment'].includes(await statusOf(three)) && await made2() === 2, `one paid as its time ran out comes back, and no second is made (got ${six}, ${await statusOf(three)}, ${await made2()} bookings)`)
  }

  console.log('== bad input')
  r = await admin.call('POST', '/api/bookings', { ...submit(), acceptTerms: false }, '10.5.0.1')
  check(r.status === 400 && /terms/.test(r.text), `terms not accepted: 400 (got ${r.status})`)
  r = await admin.call('POST', '/api/bookings', { ...submit(), contact: { name: 'X', phone: '12' } }, '10.5.0.2')
  check(r.status === 400 && /phone/.test(r.text), `a bad phone number: 400 (got ${r.status})`)
  r = await admin.call('POST', '/api/bookings', { ...submit(), totalPesewas: 1, guestPricePesewas: 1 }, '10.5.0.3')
  check(r.status === 409 && !r.json?.data?.lines, `amounts in the request are ignored: still full at the server's price (got ${r.status})`)

  console.log('== the sweep expires unpaid bookings (up to 75 s)')
  let expired = false
  for (let i = 0; i < 25 && !expired; i++) {
    expired = (await db.query(`SELECT status FROM booking WHERE code = $1`, [first.code])).rows[0]?.status === 'expired'
    if (!expired) await sleep(3000)
  }
  check(expired, 'the booking whose hold ran out is expired')
  const swept = (await db.query(`SELECT status FROM hold WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [first.code])).rows
  check(swept.length === 1 && swept[0].status === 'expired', 'its hold is marked expired')
  const heldNow = (await db.query(`SELECT held FROM slot WHERE product_id = $1 AND on_date = $2`, [productId, DATE])).rows[0].held
  const holdsNow = (await db.query(`SELECT h.status, count(*)::int AS n, sum(quantity)::int AS q FROM hold h JOIN slot s ON s.id = h.slot_id WHERE s.product_id = $1 AND s.on_date = $2 GROUP BY 1`, [productId, DATE])).rows
  check(heldNow === 10, `the slot's held count went back down to the live holds (got ${heldNow}; holds ${JSON.stringify(holdsNow)})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await chrome?.close()
  paystack?.close()
  if (codes.size) {
    const list = [...codes].filter(Boolean)
    // The one that was paid: its places go back, and its money goes with it
    await db.query(`UPDATE slot s SET booked = greatest(0, s.booked - x.n) FROM (SELECT h.slot_id, sum(h.quantity)::int AS n FROM hold h JOIN booking b ON b.id = h.booking_id WHERE b.code = ANY($1) AND h.status = 'converted' GROUP BY 1) x WHERE s.id = x.slot_id`, [list])
    for (const t of ['payment_refund', 'payment']) await db.query(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [list])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [list])
  }
  await db.query(`DELETE FROM booking WHERE contact_name = 'Booking check guest'`)
  if (productId) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.query(`UPDATE slot SET held = 0 WHERE held > 0 AND NOT EXISTS (SELECT 1 FROM hold h WHERE h.slot_id = slot.id AND h.status = 'active')`)
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} booking check(s) failed`)
  process.exit(1)
}
console.log('\nAll booking checks passed')
