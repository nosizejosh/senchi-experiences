#!/usr/bin/env node
/**
 * A paid booking's own page (#488), against a running server, its database and
 * a stand-in Paystack (scripts/lib): an anniversary a month out is booked (by
 * the admin while booking isn't open to guests), the guest pays the 30% deposit on the stand-in checkout, and the server's own check
 * confirms it. Then the booking page, as most guests see it between paying and
 * the day: confirmed, the deposit paid, the balance and its date, noindex, the
 * code in words, and no contact details.
 *
 * With KEEP_BOOKING=1 it leaves the booking and writes its page to
 * .booking-page for the axe and Lighthouse steps (CI is thrown away after),
 * so the D52 bars hold for /booking/[code] on every release (D522).
 *
 * Usage: node scripts/booking-page-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD (one sign-in), a test NUXT_PAYSTACK_SECRET_KEY with
 * NUXT_PAYSTACK_API_BASE=http://localhost:4010, and the catalogue seeds.
 * Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import pg from 'pg'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, fakePaystack, inDays, person, sleep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(1)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY (sk_test_…), NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD')
  process.exit(1)
}
const keep = process.env.KEEP_BOOKING === '1'
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const fake = await fakePaystack(sk)
// The smoke test's own guest: the server-log step already greps for this address
const contact = { name: 'Abena', email: 'smoke@example.com' }
let code = null
let productId = null
// An instant stop of its own (as payment-check.mjs makes): the seeds' experiences are on request
const SLUG = `test-booking-page-${randomUUID().slice(0, 6)}`

try {
  console.log('== a paid booking\'s own page (#488)')
  const host = (await db.query(`SELECT organization_id FROM product WHERE slug = 'senchi-f2' LIMIT 1`)).rows[0]?.organization_id
  if (!host) throw new Error('Seed the catalogue first (senchi-f2 missing)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Sunset boat ride', 'per_person', 41100, 'instant', 'published', true, true, current_date)
    RETURNING id`, [host, SLUG])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 6, current_date)`, [host, productId])
  const admin = person(H)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const g = person(H) // signed out: the link's token is the key
  r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [SLUG], idempotencyKey: randomUUID(), contact, acceptTerms: true }, '10.48.8.1')
  check(r.status === 201 && r.json?.depositPesewas > 0 && r.json?.balancePesewas > 0, `booked, with a deposit and a balance (got ${r.status} ${r.text.slice(0, 120)})`)
  if (r.status !== 201) throw new Error('no booking')
  const b = r.json
  code = b.code
  const page = `/booking/${b.code}?token=${encodeURIComponent(b.token)}`

  r = await g('POST', `/api/bookings/${b.code}/pay`, { token: b.token })
  check(r.status === 200 && r.json?.purpose === 'deposit' && r.json?.amountPesewas === b.depositPesewas, `checkout for the deposit (got ${r.status} ${r.json?.purpose} ${r.json?.amountPesewas})`)
  fake.state.charges.set(r.json.reference, { amount: b.depositPesewas, status: 'success', id: fake.state.nextId++ })
  let v = null
  for (let i = 0; i < 20 && v?.status !== 'confirmed'; i++) {
    v = (await g('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}&check=1`)).json
    if (v?.status !== 'confirmed') await sleep(1000)
  }
  check(v?.status === 'confirmed' && v.paidPesewas === b.depositPesewas, `confirmed by the server's own check (got ${v?.status}, paid ${v?.paidPesewas})`)

  r = await g('GET', page)
  check(r.status === 200, `the page renders (got ${r.status})`)
  check(r.text.includes(`Booking ${b.code}`) && r.text.includes('noindex'), 'names the booking, noindex')
  check(r.text.includes('Deposit') && /[Bb]alance/.test(r.text), 'shows the deposit paid and the balance to come')
  check(!r.text.includes(contact.email), 'no contact details on the page')
  // On most phones these words are the first screen's largest paint: drawn by the script they put it at 3.3 s (#853)
  const drawn = t => t.replace(/<script[\s\S]*?<\/script>/g, ' ')
  check(/A nudge [a-z0-9 ]+ before your trip/.test(drawn(r.text)), 'the words about reminders come with the page, not after its script')
  const iphone = await (await fetch(`${H}${page}`, { headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' } })).text()
  check(/On iPhone, add the app to your Home Screen first/.test(drawn(iphone)) && !/A nudge/.test(drawn(iphone)), 'on an iPhone the page arrives saying to add the app to the Home Screen first')
  check(!r.text.includes('Right now'), 'a month out: not the day itself (the live day is .live-page\'s)')

  if (keep) {
    writeFileSync('.booking-page', `${page}\n`)
    console.log('kept for axe and Lighthouse: .booking-page')
  }
}
catch (err) {
  check(false, `stopped: ${err.message}`)
}
finally {
  if (code && !keep) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = $1`, [code])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = $1)`, [code])
    await db.query(`DELETE FROM booking WHERE code = $1`, [code])
  }
  if (productId && !keep) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.end()
  fake.close()
}

if (failures.length) {
  console.error(`\n${failures.length} booking page check(s) failed`)
  process.exit(1)
}
console.log('\nAll booking page checks passed')
