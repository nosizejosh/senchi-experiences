#!/usr/bin/env node
/**
 * Each host's own quote group size and Today's windows (#674, D267, D295),
 * against a production build and its database:
 *
 * - 0093_host_booking_rules.sql copies what System → Bookings had stored, and
 *   its history, run on data shaped as production's in a transaction that is
 *   rolled back; nothing stored, nothing copied;
 * - System → Bookings has the platform's numbers; a host's owner saves its
 *   own, and other hosts and what the API's description says keep the
 *   platform's;
 * - a day's quote says its own host's number, on the site and in /api/v1, and
 *   a group above it is a request with nothing held, one at it books;
 * - the planner's button and the Book sheet ask instead of offering to hold
 *   and pay, and say the host's number (it said "Hold my places and pay" for
 *   any day with every price before);
 * - Today's late mark and coming balances follow the host's windows, not
 *   another host's; back to the platform's, all of it goes back.
 *
 * Who may read and change a host rule is partner-answer-rules-check.mjs's
 * (one route for every host rule).
 *
 *   NODE_ENV=test node scripts/host-booking-rules-check.mjs [base-url]
 *
 * Needs the smoke test's environment, the catalogue seeds and Chrome
 * (CHROME_PATH elsewhere). Puts every rule back and removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, inDays, person, sleep } from './lib/money-test.mjs'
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
const admin = person(H)
const anon = person(H)
const adminEmail = adminEmails.split(',')[0].trim()
const suffix = randomUUID().slice(0, 6)
const STOP = `test-group-boat-${suffix}`
const OTHER = `test-group-other-${suffix}`
const THEME = 'lake-day-out'
const HOST = '/api/host/senchi/rules/host-bookings'
const PLATFORM = '/api/admin/rules/host-bookings'
const D = { quoteAboveGuests: 10, quoteLateHours: 24, balanceAheadDays: 7, groupMoves: 'organiser' }
const codes = []
const orgIds = []
const productIds = []
let twoStepWas = null
let hostId = null
let chrome = null
let ip = 0
const from = () => `10.89.0.${++ip}`
/** The rules are kept 15 seconds in each process (D268): wait it out after a save */
const settle = () => sleep(15_500)

const quote = (stop, guests) => anon('POST', '/api/plan/quote', { theme: THEME, date: inDays(33), guests, stops: [stop] }, from())
const v1 = (stop, guests) => anon('POST', '/api/v1/quotes', { theme: THEME, date: inDays(33), guests, stops: [stop] }, from())
async function book(guests) {
  const r = await admin('POST', '/api/bookings', { theme: THEME, date: inDays(33), guests, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Group size check', phone: '024 000 0074' }, acceptTerms: true }, from())
  if (r.json?.code) codes.push(r.json.code)
  return r
}
async function product(orgId, slug) {
  const id = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Group size check boat', 'per_person', 30000, 'instant', 'published', true, true, current_date) RETURNING id`, [orgId, slug])).rows[0].id
  productIds.push(id)
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 60, current_date)`, [orgId, id])
}

try {
  hostId = (await db.query('SELECT id FROM organization WHERE slug = \'senchi\'')).rows[0]?.id
  if (!hostId) throw new Error('Seed the catalogue first (no senchi organisation)')
  if ((await db.query('SELECT 1 FROM platform_setting WHERE key LIKE \'rules.host-bookings%\'')).rowCount) throw new Error('These rules are already set here: this check would lose them')

  console.log('== the migration copies what System → Bookings had')
  const sql = readFileSync(new URL('../supabase/migrations/0093_host_booking_rules.sql', import.meta.url), 'utf8')
  const migrated = async (stored, history = []) => {
    await db.query('BEGIN')
    try {
      await db.query('DELETE FROM platform_setting WHERE key IN (\'rules.booking\', \'rules.host-bookings\')')
      await db.query('DELETE FROM setting_change WHERE key IN (\'rules.booking\', \'rules.host-bookings\')')
      if (stored) await db.query('INSERT INTO platform_setting (key, value) VALUES (\'rules.booking\', $1)', [JSON.stringify(stored)])
      for (const h of history) await db.query('INSERT INTO setting_change (id, key, before, after, reason) VALUES (gen_random_uuid(), \'rules.booking\', $1, $2, $3)', [h.before && JSON.stringify(h.before), JSON.stringify(h.after), h.reason])
      await db.query(sql)
      await db.query(sql) // a second run copies nothing
      return {
        value: (await db.query('SELECT value FROM platform_setting WHERE key = \'rules.host-bookings\'')).rows.map(x => x.value),
        old: (await db.query('SELECT value FROM platform_setting WHERE key = \'rules.booking\'')).rows[0]?.value,
        history: (await db.query('SELECT before, after, reason FROM setting_change WHERE key = \'rules.host-bookings\' ORDER BY reason')).rows
      }
    }
    finally {
      await db.query('ROLLBACK')
    }
  }
  const was = { holdMinutes: 20, holdsPerContact: 3, quoteAboveGuests: 16, horizonDays: 548, slotDays: 120, listDays: 90, quoteLateHours: 12, balanceAheadDays: 7 }
  let m = await migrated(was, [{ before: null, after: { ...was, quoteAboveGuests: 10, quoteLateHours: 24 }, reason: 'a hold only' }, { before: { ...was, quoteAboveGuests: 10 }, after: was, reason: 'b size' }])
  check(m.value.length === 1 && JSON.stringify(Object.entries(m.value[0]).sort()) === JSON.stringify(Object.entries({ quoteAboveGuests: 16, quoteLateHours: 12, balanceAheadDays: 7 }).sort()), `the three stored numbers are copied, once (${JSON.stringify(m.value)})`)
  check(m.old?.holdMinutes === 20 && m.old.quoteAboveGuests === 16, 'the old row is left as it was, for code from before')
  check(m.history.length === 1 && m.history[0].reason === 'b size' && m.history[0].before.quoteAboveGuests === 10 && m.history[0].after.quoteAboveGuests === 16 && !('holdMinutes' in m.history[0].after), `its history comes too, only where one of them changed (${m.history.map(h => h.reason)})`)
  m = await migrated(null)
  check(m.value.length === 0 && m.history.length === 0, 'nothing stored, nothing copied')

  await product(hostId, STOP)
  const other = (await db.query('INSERT INTO organization (id, name, slug, is_host) VALUES (gen_random_uuid(), $1, $2, true) RETURNING id', ['Group size other host', `group-size-${suffix}`])).rows[0].id
  orgIds.push(other)
  await product(other, OTHER)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await db.query('SELECT two_factor_enabled FROM "user" WHERE email = $1', [adminEmail])).rows[0].two_factor_enabled
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])

  console.log('== the platform\'s, which every host follows')
  const P0 = (await admin('GET', PLATFORM)).json
  check(JSON.stringify(P0?.defaults) === JSON.stringify(D) && JSON.stringify(P0?.settings) === JSON.stringify(D), `defaults: 10 people, 24 hours, 7 days (${JSON.stringify(P0?.settings)})`)
  const h0 = (await admin('GET', HOST)).json
  check(h0?.own === false && h0.settings.quoteAboveGuests === 10 && !!h0.appliesTo, 'Senchi follows them')
  r = await quote(STOP, 10)
  check(r.status === 200 && r.json.hostPrices === false && r.json.quoteAboveGuests === 10, `10 people book straight away (${r.status} ${r.json?.hostPrices})`)
  r = await quote(STOP, 11)
  check(r.json?.hostPrices === true && r.json.totalPesewas === 330_000, `11 ask, with every price known (${r.json?.hostPrices} ${r.json?.totalPesewas})`)

  console.log('== Senchi sets its own')
  const want = { ...D, quoteAboveGuests: 4, quoteLateHours: 2, balanceAheadDays: 20 }
  r = await admin('PUT', HOST, { settings: { ...want, quoteAboveGuests: 1 }, reason: 'Group size check', basedOn: null })
  check(r.status === 422, `below 2 → 422 (${r.status})`)
  r = await admin('PUT', HOST, { settings: want, reason: 'Group size check', basedOn: null })
  check(r.status === 200 && r.json.changes.length === 3, `saved (${r.status} ${r.json?.changes?.length})`)
  await settle()
  r = await quote(STOP, 5)
  check(r.json?.hostPrices === true && r.json.quoteAboveGuests === 4, `Senchi's day for 5: its host prices it, and the number is 4 (${r.json?.hostPrices} ${r.json?.quoteAboveGuests})`)
  r = await quote(OTHER, 5)
  check(r.json?.hostPrices === false && r.json.quoteAboveGuests === 10, `another host's day for 5 books, at 10 (${r.json?.hostPrices} ${r.json?.quoteAboveGuests})`)
  r = await v1(STOP, 5)
  const r4 = await v1(STOP, 4)
  check(r.json?.needsQuote === true && r.json.quoteAboveGuests === 4 && r4.json?.needsQuote === false, `/api/v1: 5 needs a quote, 4 doesn't, and it says 4 (${r.json?.needsQuote} ${r4.json?.needsQuote} ${r.json?.quoteAboveGuests})`)
  const spec = (await anon('GET', '/api/v1/openapi.json')).text
  check(/usually more than 10 guests/.test(spec) && /"quoteAboveGuests"/.test(spec) && (await anon('GET', '/api/booking-rules')).json?.quoteAboveGuests === 10, 'the API\'s description says the platform\'s as the usual number, and where a day\'s own is')
  r = await book(5)
  const held = r.json?.code ? (await db.query('SELECT count(*)::int AS n FROM hold h JOIN booking b ON b.id = h.booking_id WHERE b.code = $1', [r.json.code])).rows[0].n : -1
  check(r.status === 201 && r.json.status === 'requested' && held === 0, `5 people: a request, nothing held (${r.status} ${r.json?.status} ${held})`)
  const asked = r.json?.code
  r = await book(4)
  check(r.status === 201 && r.json.status === 'awaiting_payment', `4 people: held to be paid (${r.status} ${r.json?.status})`)

  console.log('== what the guest reads in the planner and the Book sheet')
  chrome = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
  const ctx = await chrome.newContext({ viewport: { width: 390, height: 844 } })
  await sleep(11_000) // sign-ins are limited per address (#126)
  // With two-step sign-in on, a password alone starts no session: off for this sign-in only
  await db.query('UPDATE "user" SET two_factor_enabled = false WHERE email = $1', [adminEmail])
  const signIn = await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { origin: H } })
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
  if (!signIn.ok()) throw new Error(`browser sign-in returned ${signIn.status()}`)
  // The stop was made with SQL: any save in Catalogue clears the guest pages' cached list, so the planner knows it (#177)
  const draft = (await admin('GET', '/api/host/senchi/products')).json?.products?.find(p => p.status === 'draft')
  r = await admin('PATCH', `/api/host/senchi/products/${draft?.id}`, {})
  if (r.status !== 200) throw new Error(`saving a draft as it is returned ${r.status}`)
  const page = await ctx.newPage()
  const sheet = async (guests, button) => {
    await page.goto(`${H}/plan/${THEME}?with=${STOP}&guests=${guests}&date=${inDays(33)}`, { waitUntil: 'networkidle' })
    const b = page.getByRole('button', { name: /^(Book|Ask to book)$/ })
    await b.waitFor({ timeout: 10_000 })
    const says = (await b.innerText()).trim()
    await b.click()
    const d = page.locator('dialog[open]')
    await d.waitFor({ timeout: 5000 })
    const text = (await d.innerText()).replace(/\s+/g, ' ')
    if (process.env.SHOTS) await page.waitForTimeout(600)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/book-sheet-${guests}.png` })
    check(says === button, `${guests} people: the planner's button says ${button} (${says})`)
    return text
  }
  let text = await sheet(5, 'Ask to book')
  check(/Groups over 4 are priced by your host first, so this is a request: nothing is held or paid until you agree\. At the usual prices it comes to GH₵1,500/.test(text) && /Send my request/.test(text) && !/Hold my places|I hold your places|offer code/.test(text), 'the sheet for 5 says why, asks, and never offers to hold or pay')
  // The price moved while the sheet was open: a request still holds nothing, so it never says it does
  await page.route('**/api/bookings', x => x.request().method() === 'POST' ? x.fulfill({ status: 201, json: { code: 'SNCH-NOPAGE', token: 'x', status: 'requested', priceChanged: true, totalPesewas: 160_000, promo: null } }) : x.continue())
  const open = page.locator('dialog[open]')
  await open.locator('input[autocomplete="name"]').fill('Rules check')
  await open.locator('input[type="tel"]').fill('024 000 0066')
  await open.locator('input[type="checkbox"]').first().check()
  await open.getByRole('button', { name: 'Send my request' }).click()
  await page.waitForURL(/\/booking\/SNCH-NOPAGE/, { timeout: 8000 }).catch(() => {})
  check(/\/booking\/SNCH-NOPAGE/.test(page.url()), `a request whose price changed goes to its page, never "Your places are held" (${page.url().slice(0, 80)})`)
  await page.unroute('**/api/bookings')
  const words = (await (await fetch(`${H}/lake-day-out`)).text()).match(/more than \d+ by quote/)?.[0]
  check(words === 'more than 4 by quote', `the occasion's page says the host's own size (${words})`)
  text = await sheet(4, 'Book')
  check(/Hold my places and pay GH₵/.test(text) && !/priced by your host/.test(text), 'the sheet for 4 offers to hold and pay')

  console.log('== Today, by the host\'s windows')
  await db.query('UPDATE booking SET created_at = now() - interval \'3 hours\' WHERE code = $1', [asked])
  const due = codes.at(-1)
  await db.query('UPDATE booking SET status = \'confirmed\', hold_expires_at = NULL, balance_pesewas = 60000, balance_due_date = $2 WHERE code = $1', [due, inDays(15)])
  const today = async () => {
    const t = (await admin('GET', '/api/host/senchi/today')).json
    return { late: t?.quoteRequests?.find(x => x.code === asked)?.late, balance: !!t?.balances?.some(x => x.code === due) }
  }
  let t = await today()
  check(t.late === true && t.balance === true, `a 3-hour-old request is late after 2, and a balance due in 15 days shows at 20 (${JSON.stringify(t)})`)

  console.log('== back to the platform\'s')
  r = await admin('GET', HOST)
  r = await admin('DELETE', HOST, { reason: 'Group size check: back', basedOn: r.json.updatedAt })
  check(r.status === 200, `"Use the platform's" (${r.status})`)
  await settle()
  t = await today()
  check(t.late === false && t.balance === false, `not late before 24 hours, no balance before 7 days (${JSON.stringify(t)})`)
  check((await quote(STOP, 5)).json?.hostPrices === false, '5 people book again')
  check((await db.query('SELECT status FROM booking WHERE code = $1', [asked])).rows[0].status === 'requested', 'the request already made stays a request')
}
catch (e) {
  console.error(e)
  failures.push(String(e?.message ?? e))
}
finally {
  await chrome?.close()
  await db.query('DELETE FROM platform_setting WHERE key = $1', [`rules.host-bookings@${hostId}`])
  await db.query('DELETE FROM setting_change WHERE key = $1', [`rules.host-bookings@${hostId}`])
  if (twoStepWas !== null) await db.query('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, twoStepWas])
  if (codes.length) await db.query('DELETE FROM booking WHERE code = ANY($1)', [codes])
  if (productIds.length) {
    await db.query('DELETE FROM hold WHERE slot_id IN (SELECT id FROM slot WHERE product_id = ANY($1))', [productIds])
    for (const table of ['slot', 'schedule_rule']) await db.query(`DELETE FROM ${table} WHERE product_id = ANY($1)`, [productIds])
    await db.query('DELETE FROM product WHERE id = ANY($1)', [productIds])
  }
  if (orgIds.length) await db.query('DELETE FROM organization WHERE id = ANY($1)', [orgIds])
  await db.end()
  await settle()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll host booking rules checks passed')
process.exit(failures.length ? 1 : 0)
