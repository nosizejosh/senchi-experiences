#!/usr/bin/env node
/**
 * Company booking links end to end (#585, D256), against a running server
 * and its database:
 *
 * - making one: owners and admins only (signed out 401, a member 403); shown
 *   once, only its hash kept; a new one ends the old; ended at once; audited
 *   without the token;
 * - the public look-up gives the company's name and last day, nothing else,
 *   and 404 for an ended, unknown or inactive company's link;
 * - quotes through the link price the company's card stops at the card,
 *   others at the catalogue, and take no offer code on top; an ended link
 *   is refused (410) so the phone forgets it;
 * - a booking through the link is named for the company at the card's price,
 *   from the server, whatever the request says;
 * - the planner's lists (#641): the card's unit prices by slug on the day, only
 *   for the link's host's published products, never the token in an address;
 *   the stays that fit are ranked and priced at the card.
 *
 * Usage: node scripts/company-link-check.mjs http://localhost:3000. Removes
 * what it made. Refuses to run when NODE_ENV=production.
 */
import { createHash, randomUUID } from 'node:crypto'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, inDays, person, withTwoStep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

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
await readTheLog(db)
const admin = person(H)
const member = person(H)
const anon = person(H)
const suffix = randomUUID().slice(0, 6)
const SLUG = `test-company-link-${suffix}`
const OTHER = `test-company-link-other-${suffix}`
const STAY = `test-company-link-stay-${suffix}`
const DRAFT = `test-company-link-draft-${suffix}`
const CODE = `LINK${suffix.toUpperCase()}`
const PRICE = 41_100
const CARD = 30_000
const codes = new Set()
const userIds = []
let accountId = null
let browser = null
const productIds = []
let ip = 0
const B = '/api/host/senchi'
const quote = (body, who = anon) => who('POST', '/api/plan/quote', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [SLUG, OTHER], ...body }, `10.93.0.${++ip}`)

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  for (const slug of [SLUG, OTHER]) {
    const id = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $1, $2, 'experience', $3, 'per_person', $4, 'instant', 'published', true, true, current_date) RETURNING id`, [host, slug, slug === SLUG ? 'Company link cruise' : 'Company link walk', PRICE])).rows[0].id
    productIds.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 20, current_date)`, [host, id])
  }
  // The host's own stay at GH₵411 a night, and a draft cruise, both to go on the card (#641)
  for (const [slug, kind, basis, status] of [[STAY, 'stay_night', 'night', 'published'], [DRAFT, 'experience', 'per_person', 'draft']]) {
    const id = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, max_guests, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $1, $2, $3, $4, $5, $6, 2, 'instant', $7, true, true, current_date) RETURNING id`, [host, slug, kind, `Company link ${kind}`, basis, PRICE, status])).rows[0].id
    productIds.push(id)
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', $3, 2, current_date)`, [host, id, kind === 'stay_night' ? [] : ['10:00']])
  }
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const email = `link-member-${suffix}@example.com`
  const password = `Li-${suffix}-Passw0rd!`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: 'Company link member', role: 'user' })
  const memberId = (await db.query('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [email])).rows[0].id
  userIds.push(memberId)
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'member', now())`, [randomUUID(), host, memberId])
  r = await member('POST', '/api/auth/sign-in/email', { email, password }, '10.93.1.1')
  if (r.status !== 200) throw new Error(`member sign-in returned ${r.status}`)
  const name = `Link Company ${suffix} Ltd`
  r = await admin('POST', `${B}/companies`, { name })
  accountId = r.json?.id
  const basisOf = new Map((await db.query('SELECT id, price_basis FROM product WHERE id = ANY($1)', [productIds])).rows.map(p => [p.id, p.price_basis]))
  r = await withTwoStep(db, adminEmails.split(',')[0].trim(), () => admin('POST', `${B}/companies/${accountId}/cards`, { validFrom: inDays(0), validTo: inDays(200), reason: 'Company link check', prices: [0, 2, 3].map(i => ({ productId: productIds[i], priceBasis: basisOf.get(productIds[i]), unitPricePesewas: CARD })) }))
  check(r.status === 200, `a card prices the cruise at GH₵300 a person (${r.status} ${r.json?.statusMessage ?? ''})`)

  console.log('== making a link')
  r = await anon('POST', `${B}/companies/${accountId}/link`)
  check(r.status === 401, `signed out can't make one (${r.status})`)
  r = await member('POST', `${B}/companies/${accountId}/link`)
  check(r.status === 403, `a member can't (${r.status})`)
  r = await admin('POST', `${B}/companies/${accountId}/link`)
  const first = r.json?.url?.split('/c/')[1]
  check(r.status === 200 && /^[A-Za-z0-9_-]{32}$/.test(first ?? '') && r.json.expiresOn === inDays(200), `made: /c/<32 characters>, until the card's last day (${r.json?.expiresOn})`)
  const kept = (await db.query('SELECT token_hash FROM company_link WHERE account_id = $1', [accountId])).rows
  check(kept.length === 1 && kept[0].token_hash === createHash('sha256').update(first).digest('hex') && kept[0].token_hash !== first, 'only the token\'s hash is kept')
  const audit = (await db.query(`SELECT details FROM audit_log WHERE action = 'company.link_made' AND target_id = $1`, [accountId])).rows[0]
  check(!!audit && !audit.details.includes(first), 'audited without the token')
  let co = await admin('GET', `${B}/companies/${accountId}`)
  check(co.json?.link?.expiresOn === inDays(200) && !JSON.stringify(co.json).includes(first), 'the company\'s page shows its last day, never the token again')
  r = await anon('GET', `/api/company-links/${first}`)
  check(r.status === 200 && r.json?.company === name && r.json.expiresOn === inDays(200) && Object.keys(r.json).length === 2, `the link says the company and its last day, nothing else (${JSON.stringify(r.json)})`)
  r = await anon('GET', `/api/company-links/${'x'.repeat(32)}`)
  check(r.status === 404, `an unknown link is 404 (${r.status})`)

  console.log('== prices through the link')
  r = await quote({})
  check(r.status === 200 && r.json.totalPesewas === 4 * PRICE && r.json.company === null, `without the link: the catalogue's prices (${r.json?.totalPesewas})`)
  r = await quote({ company: first })
  const cruise = r.json?.lines?.find(l => l.product === SLUG)
  const walk = r.json?.lines?.find(l => l.product === OTHER)
  check(r.status === 200 && cruise?.amountPesewas === 2 * CARD && walk?.amountPesewas === 2 * PRICE && r.json.company?.name === name, `with it: the cruise at the card's GH₵300 a person, the walk at the catalogue's (${cruise?.amountPesewas}, ${walk?.amountPesewas})`)
  await db.query(`INSERT INTO promo_code (id, code, label, amounts, max_uses) VALUES (gen_random_uuid(), $1, 'Company link check', $2, 5)`, [CODE, JSON.stringify({ 'anniversary-or-birthday': 5000 })])
  r = await quote({ code: CODE })
  check(r.status === 200 && r.json.discountPesewas === 5000, `the offer code takes GH₵50 off without the link (${r.json?.discountPesewas})`)
  r = await quote({ company: first, code: CODE })
  check(r.status === 200 && r.json.totalPesewas === 2 * CARD + 2 * PRICE && !r.json.discountPesewas && !r.json.promo, `but not on top of the company's prices (${r.json?.totalPesewas}, ${r.json?.discountPesewas})`)
  r = await quote({ company: 'y'.repeat(32) })
  check(r.status === 410 && r.json?.data?.companyLink === 'ended', `an unknown or ended link is refused, so the phone forgets it (${r.status})`)

  // A day outside the card's dates: the link still names the company, at the usual prices
  r = await anon('POST', '/api/plan/quote', { theme: 'anniversary-or-birthday', date: inDays(250), guests: 2, stops: [SLUG], company: first }, `10.93.0.${++ip}`)
  check(r.status === 200 && r.json.totalPesewas === 2 * PRICE && r.json.company?.carded === false, `a day outside the card: the usual prices, the company still named (${r.json?.totalPesewas}, ${r.json?.company?.carded})`)
  console.log('== the lists beside the total (#641)')
  const listed = body => anon('POST', '/api/plan/company-prices', body, `10.93.3.${++ip}`)
  r = await listed({ company: first, date: inDays(30) })
  check(r.status === 200 && r.json.prices?.[SLUG] === CARD && r.json.prices[STAY] === CARD && !(OTHER in r.json.prices) && !(DRAFT in r.json.prices) && Object.keys(r.json).join() === 'prices', `the card's prices by slug: the cruise and the stay, not the walk, the draft or the company's details (${JSON.stringify(r.json)})`)
  r = await listed({ company: first, date: inDays(250) })
  check(r.status === 200 && !Object.keys(r.json.prices ?? { x: 1 }).length, `none on a day outside the card (${JSON.stringify(r.json)})`)
  r = await listed({ company: 'y'.repeat(32), date: inDays(30) })
  check(r.status === 410 && r.json?.data?.companyLink === 'ended', `an ended link is refused (${r.status})`)
  r = await listed({ date: inDays(30) })
  check(r.status === 400, `no link: nothing to say (${r.status})`)
  const trip = { date: inDays(30), nights: 2, guests: 2 }
  const stayIn = x => x.json?.options?.find(o => o.key === STAY)
  r = await anon('GET', `/api/stays/suggest?date=${trip.date}&nights=2&guests=2`, undefined, `10.93.3.${++ip}`)
  check(r.status === 200 && stayIn(r)?.totalPesewas === 2 * PRICE && stayIn(r).agreed === false, `stays that fit, for anyone: the usual price (${stayIn(r)?.totalPesewas})`)
  r = await anon('POST', '/api/stays/suggest', { ...trip, company: first }, `10.93.3.${++ip}`)
  check(r.status === 200 && stayIn(r)?.totalPesewas === 2 * CARD && stayIn(r).agreed === true && r.json.options.some(o => o.agreed === false), `through the link: the card's price for its stay, others as usual (${stayIn(r)?.totalPesewas})`)
  const line = (await anon('POST', '/api/plan/quote', { theme: 'anniversary-or-birthday', ...trip, stops: [STAY], company: first }, `10.93.3.${++ip}`)).json?.totalPesewas
  check(line === stayIn(r)?.totalPesewas, `the same as the total the quote gives (${line})`)
  r = await anon('POST', '/api/stays/suggest', { ...trip, company: 'y'.repeat(32) }, `10.93.3.${++ip}`)
  check(r.status === 410, `an ended link is refused there too (${r.status})`)

  // An AI agent's quote doesn't take a company's link (#585: guest site only)
  r = await anon('POST', '/api/v1/quotes', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [SLUG], company: first }, `10.93.0.${++ip}`)
  check(r.status < 300 && JSON.stringify(r.json).includes(String(2 * PRICE)) && !JSON.stringify(r.json).includes(name), `the agent API ignores it: the usual price, no company (${r.status})`)
  // The access log never holds the token
  if (process.env.SERVER_LOG) check(!(await import('node:fs')).readFileSync(process.env.SERVER_LOG, 'utf8').includes(first), 'the server log never holds the token')

  console.log('== booking through the link')
  r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [SLUG, OTHER], company: first, idempotencyKey: randomUUID(), contact: { name: 'Company link booker', email: 'link-booker@example.com' }, acceptTerms: true, expectedTotalPesewas: 1 }, `10.93.2.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  const row = r.json?.code ? (await db.query('SELECT corporate_account_id, total_pesewas FROM booking WHERE code = $1', [r.json.code])).rows[0] : null
  check(r.status === 201 && row?.corporate_account_id === accountId && row.total_pesewas === 2 * CARD + 2 * PRICE, `booked: in the company's name at the card's price, whatever the request said (${r.status} ${row?.total_pesewas})`)
  co = await admin('GET', `${B}/companies/${accountId}`)
  check(co.json?.trips?.some(t => t.code === r.json?.code), 'the booking is on the company\'s page')

  console.log('== a new link, ending, an inactive company')
  r = await admin('POST', `${B}/companies/${accountId}/link`)
  const second = r.json?.url?.split('/c/')[1]
  check((await anon('GET', `/api/company-links/${first}`)).status === 404 && (await anon('GET', `/api/company-links/${second}`)).status === 200, 'a new link ends the old one')

  console.log('== what the person planning sees (#641)')
  // A phone that opened the link: the planner's swap list, its night offer and the Keep or skip list carry the card's prices, marked; once the link has ended they don't
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { 'x-forwarded-for': '10.93.4.1' } })).newPage()
  const MARK = /GH₵300 a person \(your company's price\)/
  const swaps = async () => {
    await phone.getByRole('button', { name: /Company link walk/ }).first().click()
    const text = await phone.locator('dialog[open]').innerText()
    await phone.keyboard.press('Escape')
    return text.split('\n').filter(l => /GH₵/.test(l)).join(' | ')
  }
  const seen = async (read, want) => {
    let text = ''
    for (let i = 0; i < 20 && !want(text = await read()); i++) await phone.waitForTimeout(500)
    return text
  }
  await phone.goto(`${H}/c/${second}`, { waitUntil: 'networkidle' })
  await phone.goto(`${H}/plan/anniversary-or-birthday/ideas`, { waitUntil: 'networkidle' })
  await phone.getByRole('button', { name: /as a list/i }).first().click()
  let text = await seen(() => phone.locator('main').innerText(), t => MARK.test(t))
  check(MARK.test(text), 'the ideas list marks the cruise at the card\'s price')
  await phone.goto(`${H}/plan/anniversary-or-birthday?with=${OTHER}&guests=2&date=${inDays(30)}`, { waitUntil: 'networkidle' })
  text = await seen(swaps, t => MARK.test(t))
  check(MARK.test(text), `the planner's swap list too (${text.slice(0, 160)})`)
  await admin('DELETE', `${B}/companies/${accountId}/link`)
  await phone.getByRole('button', { name: 'One more person' }).first().click()
  text = await seen(swaps, t => t && !/your company/.test(t))
  check(/GH₵411 a person/.test(text) && !/your company/.test(text), `the link ended while planning: the next price check says so and the list goes back to the usual price (${text.slice(0, 160)})`)
  check(await phone.evaluate(() => !JSON.stringify(localStorage).includes('Link Company')), 'and the phone has forgotten the link')
  await browser.close()
  browser = null
  r = await admin('POST', `${B}/companies/${accountId}/link`)
  const live = r.json?.url?.split('/c/')[1]

  r = await member('DELETE', `${B}/companies/${accountId}/link`)
  check(r.status === 403, `a member can't end it (${r.status})`)
  r = await admin('DELETE', `${B}/companies/${accountId}/link`)
  check(r.status === 200 && (await anon('GET', `/api/company-links/${live}`)).status === 404 && (await quote({ company: live })).status === 410, 'ended: the look-up and quotes refuse it at once')
  r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [SLUG, OTHER], company: live, idempotencyKey: randomUUID(), contact: { name: 'Company link booker', email: 'link-booker@example.com' }, acceptTerms: true }, `10.93.2.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  check(r.status === 410 && r.json?.data?.companyLink === 'ended', `booking with an ended link is refused, so the sheet can price it again (${r.status})`)
  r = await admin('DELETE', `${B}/companies/${accountId}/link`)
  check(r.status === 409, `nothing live to end (${r.status})`)
  // A link past its last day
  r = await admin('POST', `${B}/companies/${accountId}/link`)
  const old = r.json?.url?.split('/c/')[1]
  await db.query(`UPDATE company_link SET expires_on = current_date - 1 WHERE account_id = $1 AND ended_at IS NULL`, [accountId])
  check((await anon('GET', `/api/company-links/${old}`)).status === 404 && (await quote({ company: old })).status === 410, 'a link past its last day is refused')
  r = await admin('POST', `${B}/companies/${accountId}/link`)
  const third = r.json?.url?.split('/c/')[1]
  await admin('PUT', `${B}/companies/${accountId}`, { name, active: false })
  check((await anon('GET', `/api/company-links/${third}`)).status === 404, 'an inactive company\'s link stops working')
  r = await admin('POST', `${B}/companies/${accountId}/link`)
  check(r.status === 409, `and no new one is made for it (${r.status})`)
}
catch (err) {
  check(false, `crashed: ${err.stack ?? err}`)
}
finally {
  await browser?.close()
  const ids = [...codes]
  if (ids.length) {
    for (const t of ['hold', 'payment', 'booking_line', 'booking_payer']) await db.query(`DELETE FROM ${t} WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids]).catch(() => {})
    await db.query('DELETE FROM booking WHERE code = ANY($1)', [ids])
  }
  if (accountId) {
    await db.query('DELETE FROM company_link WHERE account_id = $1', [accountId])
    await db.query('DELETE FROM rate_card_price WHERE rate_card_id IN (SELECT id FROM rate_card WHERE account_id = $1)', [accountId])
    await db.query('DELETE FROM rate_card WHERE account_id = $1', [accountId])
    await db.query('DELETE FROM setting_change WHERE key = $1', [`company.prices@${accountId}`])
    await db.query('DELETE FROM corporate_account WHERE id = $1', [accountId])
  }
  await db.query('DELETE FROM promo_code WHERE code = $1', [CODE]).catch(() => {})
  for (const id of productIds) {
    await db.query('DELETE FROM slot WHERE product_id = $1', [id])
    await db.query('DELETE FROM schedule_rule WHERE product_id = $1', [id])
    await db.query('DELETE FROM product WHERE id = $1', [id])
  }
  for (const id of userIds) {
    await db.query('DELETE FROM member WHERE user_id = $1', [id])
    await db.query('DELETE FROM session WHERE user_id = $1', [id]).catch(() => {})
    await db.query('DELETE FROM "user" WHERE id = $1', [id]).catch(() => {})
  }
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} company link check(s) failed`)
  process.exit(1)
}
console.log('\nAll company link checks passed')
