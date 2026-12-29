#!/usr/bin/env node
/**
 * Changing a company's agreed prices (#779, D380), against a running server:
 *
 * - a new card, new prices or new days need two-step sign-in and a reason, a
 *   change the version read too, and nothing changes without; a member can't
 *   at all; another reason to refuse the card (a floor, an overlap) is said first;
 * - a new note alone saves as before;
 * - two people saving at once: one wins, the other is told, a note included;
 * - the company's price history and the audit log say what it was, what it is,
 *   who and why;
 * - the page asks for the reason only when prices or days change;
 * - a draft on a card can't be priced by something else without the same, and
 *   the company's price history says so (#920, D411);
 * - a quote starts a stop for part of the group at the card's price for those
 *   few (#915).
 *
 * Usage: node scripts/rate-card-change-check.mjs http://localhost:3000
 * Needs the smoke test's environment, the catalogue seeds and Chrome
 * (CHROME_PATH). Removes what it made. Refuses NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, inDays, person, waitFor } from './lib/money-test.mjs'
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
const q = (text, values) => db.query(text, values).then(r => r.rows)
const one = (text, values) => q(text, values).then(r => r[0])
const adminEmail = adminEmails.split(',')[0].trim()
const RUN = randomUUID().slice(0, 6)
const PASSWORD = `Rc-${RUN}-Passw0rd!`
const memberEmail = `card-member-${RUN}@example.com`
const admin = person(H)
const member = person(H)
const productIds = []
let accountId = null
let otherId = null
let fewId = null
let fewCode = null
let was = null
let browser = null
let ip = 0
const from = () => `10.98.0.${++ip}`

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword }, from())
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const me = await one('SELECT id, two_factor_enabled FROM "user" WHERE email = $1', [adminEmail])
  was = me.two_factor_enabled
  const twoStep = on => q('UPDATE "user" SET two_factor_enabled = $2 WHERE id = $1', [me.id, on])
  const host = await one(`SELECT id FROM organization WHERE slug = 'senchi'`)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), $1, $2, 'owner', now() WHERE NOT EXISTS (SELECT 1 FROM member WHERE organization_id = $1 AND user_id = $2)`, [host.id, me.id])
  await admin('POST', '/api/auth/admin/create-user', { email: memberEmail, password: PASSWORD, name: 'Card member', role: 'user' }, from())
  await q(`UPDATE "user" SET email_verified = true WHERE email = $1`, [memberEmail])
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), $1, id, 'member', now() FROM "user" WHERE email = $2`, [host.id, memberEmail])
  await member('POST', '/api/auth/sign-in/email', { email: memberEmail, password: PASSWORD }, from())
  // Turned on once signed in: there is no app behind it to answer with
  await q(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [memberEmail])
  for (const name of ['walk', 'boat']) {
    productIds.push((await one(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $1, $2, 'experience', $3, 'per_person', 30000, 'instant', 'published', true, true, current_date) RETURNING id`, [host.id, `test-card-${name}-${RUN}`, `Card check ${name}`])).id)
  }
  const [walk, boat] = productIds
  accountId = (await admin('POST', '/api/host/senchi/companies', { name: `Card Check ${RUN} Ltd` })).json?.id
  const at = `/api/host/senchi/companies/${accountId}`
  const page = async (who = admin) => (await who('GET', at)).json
  const stored = async () => (await page()).cards.map(c => ({ from: c.validFrom, to: c.validTo, note: c.note, prices: Object.fromEntries(c.prices.map(p => [p.name.split(' ').at(-1), p.unitPricePesewas])) }))
  const card = (walkP, boatP, o = {}) => ({ validFrom: inDays(0), validTo: inDays(200), note: 'Agreed with HR', prices: [{ productId: walk, priceBasis: 'per_person', unitPricePesewas: walkP }, ...(boatP ? [{ productId: boat, priceBasis: 'per_person', unitPricePesewas: boatP }] : [])], ...o })

  console.log('== a new card: its prices reach the company\'s people at once')
  await twoStep(false)
  r = await admin('POST', `${at}/cards`, card(25_000, 26_000, { reason: 'Agreed for the year' }))
  check(r.status === 403 && (await stored()).length === 0, `without two-step sign-in → 403, and no card (${r.status} ${r.json?.statusMessage})`)
  await twoStep(true)
  r = await admin('POST', `${at}/cards`, card(25_000, 26_000))
  check(r.status === 400 && /Say why/.test(r.json?.statusMessage) && (await stored()).length === 0, `without a reason → 400, and no card (${r.status} ${r.json?.statusMessage})`)
  r = await member('POST', `${at}/cards`, card(25_000, 26_000, { reason: 'Agreed for the year' }))
  check(r.status === 403 && (await stored()).length === 0, `a member can't, with both (${r.status})`)
  r = await admin('POST', `${at}/cards`, card(25_000, 26_000, { reason: 'Agreed for the year' }))
  const cardId = r.json?.id
  check(r.status === 200 && (await stored())[0]?.prices.walk === 25_000, `with both it saves (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', `${at}/cards`, card(25_000, null, { validFrom: inDays(200), validTo: inDays(260) }))
  check(r.status === 422 && /overlaps/.test(r.text), `a card that overlaps is told so first, not asked why (${r.status})`)

  console.log('== new prices or days: two-step sign-in, the version read, a reason')
  const put = body => admin('PUT', `${at}/cards/${cardId}`, body)
  const seen = async () => (await page()).cards[0].updatedAt
  const before = JSON.stringify(await stored())
  const tries = [
    [{ ...card(24_000, 26_000), reason: 'A better rate', seenAt: await seen() }, 403, 'a price, without two-step sign-in'],
    [{ ...card(24_000, 26_000), reason: 'A better rate' }, 400, 'a price, without the version read'],
    [{ ...card(24_000, 26_000), seenAt: await seen() }, 400, 'a price, without a reason'],
    [{ ...card(24_000, 26_000), seenAt: await seen(), reason: ' ab ' }, 400, 'with a reason too short to say anything'],
    [{ ...card(25_000, null), seenAt: await seen() }, 400, 'a product taken off, without a reason'],
    [{ ...card(25_000, 26_000), validTo: inDays(100), seenAt: await seen() }, 400, 'new days, without a reason'],
    [{ ...card(24_000, 26_000), seenAt: '2026-01-01T00:00:00.000Z', reason: 'A better rate' }, 409, 'from an old page'],
    [{ ...card(25_000, 26_000), note: 'From an old page', seenAt: '2026-01-01T00:00:00.000Z' }, 409, 'even a note, from an old page']
  ]
  for (const [i, [body, want, label]] of tries.entries()) {
    await twoStep(i > 0)
    r = await put(body)
    const same = JSON.stringify(await stored()) === before
    check(r.status === want && same, `${label} → ${want}, and nothing changes (${r.status} ${r.json?.statusMessage})`)
  }

  console.log('== a note saves as before')
  await twoStep(false)
  r = await put({ ...card(25_000, 26_000), note: 'Ama signed for them' })
  check(r.status === 200 && (await stored())[0].note === 'Ama signed for them', `with no two-step sign-in, reason or version (${r.status} ${r.json?.statusMessage ?? ''})`)
  check((await page()).priceHistory.length === 1, 'and isn\'t in the price history')

  console.log('== kept: what it was, who and why')
  await twoStep(true)
  const both = await seen()
  const race = await Promise.all([24_000, 23_000].map(n => put({ ...card(n, 26_000), seenAt: both, reason: `To ${n / 100}` })))
  check(race.map(x => x.status).sort().join() === '200,409', `two people at once: one saved, one told (${race.map(x => x.status).join(' ')})`)
  r = await put({ ...card(22_000, null), validTo: inDays(150), seenAt: await seen(), reason: 'The boat is out of the deal' })
  const now = (await stored())[0]
  check(r.status === 200 && now.prices.walk === 22_000 && now.prices.boat === undefined && now.to === inDays(150), `a price, a product and the days at once (${r.status} ${JSON.stringify(now)})`)
  const h = (await page()).priceHistory
  check(h.length === 3 && h[0].reason === 'The boat is out of the deal' && !!h[0].by, `three changes, the newest first (${h.length})`)
  check(JSON.stringify(h[0].changes.map(c => [c.label, c.after])) === JSON.stringify([['Days', `${inDays(0)} to ${inDays(150)}`], ['Card check boat', 'none'], ['Card check walk', 'GH₵220 a person']]) && h[0].changes[1].before === 'GH₵260 a person', `what each was and is (${JSON.stringify(h[0].changes)})`)
  check(h[2].changes[0].label === 'New card' && h[2].changes.some(c => c.before === 'none' && c.after === 'GH₵250 a person'), 'the card\'s start is the first of them')
  check((await page(member)).priceHistory.length === 3, 'a member reads it, as they do the prices')
  const audit = JSON.parse((await one(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'company.card_changed' ORDER BY created_at DESC LIMIT 1`, [accountId])).details)
  check(audit.reason === 'The boat is out of the deal' && audit.items === 1, `the event log too, with the reason (${JSON.stringify(audit)})`)

  // Next year's prices are a card of their own (D223): the history says which one changed
  r = await admin('POST', `${at}/cards`, card(21_000, null, { validFrom: inDays(151), validTo: inDays(300), reason: 'Next year' }))
  const next = r.json?.id
  const nextSeen = (await page()).cards.find(c => c.id === next)?.updatedAt
  r = await admin('PUT', `${at}/cards/${next}`, { ...card(21_500, null, { validFrom: inDays(151), validTo: inDays(300) }), seenAt: nextSeen, reason: 'Next year, again' })
  const top = (await page()).priceHistory[0]
  check(r.status === 200 && top.card.validFrom === inDays(151) && top.changes.length === 1, `with two cards, a price says whose days it is in (${JSON.stringify(top.card)})`)
  const kept = await one('SELECT after FROM setting_change WHERE key = $1 ORDER BY created_at DESC LIMIT 1', [`company.prices@${accountId}`])
  check(kept.after.cardId === next, 'and the row keeps the card\'s id')
  r = await admin('PUT', `${at}/cards/${next}`, { ...card(21_500, null, { validFrom: inDays(151), validTo: inDays(300) }), prices: [{ productId: walk.toUpperCase(), unitPricePesewas: 21_500 }], note: 'An id in capitals' })
  check(r.status === 200, `a product's id in capitals is the same product, so a note still saves (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('PUT', `${at}/cards/${next}`, { ...card(21_000, null, { validFrom: inDays(151), validTo: inDays(300) }), reason: 'x'.repeat(301) })
  check(r.status === 400 && /300 characters/.test(r.json?.statusMessage), `a reason too long says so (${r.status} ${r.json?.statusMessage})`)
  await admin('PUT', `${at}/cards/${cardId}`, { ...card(22_000, null, { validTo: inDays(150) }), note: 'This year' })

  console.log('== a quote starts at the card\'s price for those a stop is for (#915)')
  // A team day-out's stops are drafts, so the quote lays out their units from the card
  const [cruise, pass] = ['dodi-island-cruise', 'resort-day-pass-lunch']
  fewId = (await admin('POST', '/api/host/senchi/companies', { name: `Card Few ${RUN} Ltd` })).json?.id
  const priced = (await admin('GET', `/api/host/senchi/companies/${fewId}`)).json.products.filter(p => [cruise, pass].includes(p.slug))
  r = await admin('POST', `/api/host/senchi/companies/${fewId}/cards`, { validFrom: inDays(0), validTo: inDays(200), reason: 'For the few', prices: priced.map(p => ({ productId: p.id, priceBasis: p.priceBasis, unitPricePesewas: (p.floorPesewas ?? 0) + 10_000 })) })
  check(r.status === 200, `a card for two of a team day-out's stops (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', '/api/bookings', { theme: 'team-day-out', date: inDays(40), guests: 20, stops: [{ product: cruise, guests: 8 }, { product: pass }], idempotencyKey: randomUUID(), contact: { name: 'Card Few', phone: '024 000 0091' }, acceptTerms: true }, from())
  fewCode = r.json?.code
  check(r.status === 201 && r.json.status === 'requested', `20 people ask for a day, 8 of them for the first stop (${r.status} ${r.json?.status ?? r.text.slice(0, 160)})`)
  await admin('POST', `/api/host/senchi/bookings/${fewCode}/company`, { accountId: fewId })
  const starts = (await admin('GET', `/api/host/senchi/bookings/${fewCode}`)).json?.cardPrices ?? {}
  check(starts[cruise]?.units === 8 && starts[cruise].unitLabel === '8 people' && starts[pass]?.units === 20, `the quote starts at 8 people and 20 (${starts[cruise]?.unitLabel}, ${starts[pass]?.unitLabel})`)

  console.log('== the page')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  for (const [size, viewport] of [['laptop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    // Signed in by a new session: the admin's own two-step sign-in is only marked on, with no app behind it
    await twoStep(false)
    const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' })
    const p = await ctx.newPage()
    await p.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { 'origin': H, 'x-forwarded-for': from() } })
    await twoStep(true)
    await p.goto(`${H}/admin/senchi/companies/${accountId}`, { waitUntil: 'networkidle' })
    await p.getByRole('button', { name: 'Change', exact: true }).nth(1).click()
    const rate = p.getByRole('spinbutton', { name: 'Card check walk' })
    await rate.waitFor()
    const why = p.locator('#card-reason')
    check(await why.count() === 0, `${size}: no reason is asked until a price or a day changes`)
    const price = (await stored()).at(-1).prices.walk
    await rate.fill(String(price / 100 - 10))
    await why.waitFor({ timeout: 5000 })
    await p.getByRole('button', { name: 'Save the card' }).click()
    await p.getByText('Say why these prices change').first().waitFor({ timeout: 5000 })
    check((await stored()).at(-1).prices.walk === price, `${size}: Save without a reason says so and saves nothing`)
    await why.fill(`Asked for on the ${size}`)
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/card-reason-${size}.png` })
    await p.getByRole('button', { name: 'Save the card' }).click()
    await why.waitFor({ state: 'detached', timeout: 10_000 })
    check((await stored()).at(-1).prices.walk === price - 1000, `${size}: with one it saves (${(await stored()).at(-1).prices.walk})`)
    const history = p.getByText(/Price history \(/)
    await history.click()
    check(await p.getByText(`“Asked for on the ${size}”`).isVisible(), `${size}: and the company's price history shows it`)
    if (process.env.SHOTS) {
      await history.scrollIntoViewIfNeeded()
      await p.waitForTimeout(6000) // the "Rate card saved" notice is gone
      await p.screenshot({ path: `${process.env.SHOTS}/card-history-${size}.png` })
    }
    await p.getByRole('button', { name: 'Add a card' }).click()
    const picker = p.getByRole('dialog').getByText('Add a product')
    await picker.click()
    await p.getByRole('option', { name: 'Card check boat' }).click()
    await p.getByRole('spinbutton', { name: 'Card check boat' }).waitFor()
    check(await picker.waitFor({ timeout: 3000 }).then(() => true, () => false), `${size}: after a product is picked the picker says Add a product again (#919)`)
    await ctx.close()
  }

  console.log('== a draft on a card, priced by something else (#920, D411)')
  await twoStep(true)
  r = await admin('POST', '/api/host/senchi/products', { partnershipId: null, name: 'Card check bus', slug: `test-card-bus-${RUN}`, kind: 'transfer', priceBasis: 'group', bookingMode: 'quote' })
  const bus = r.json?.id
  productIds.push(bus)
  const busAt = `/api/host/senchi/products/${bus}`
  const busCardOf = basis => ({ validFrom: inDays(301), validTo: inDays(330), reason: 'The bus too', prices: [{ productId: bus, ...(basis ? { priceBasis: basis } : {}), unitPricePesewas: 250_000 }] })
  const onCards = async () => (await stored()).length
  const cardsWere = await onCards()
  r = await admin('POST', `${at}/cards`, busCardOf('per_person'))
  check(r.status === 409 && /Card check bus is now priced for a group, not a person\./.test(r.json?.statusMessage) && await onCards() === cardsWere, `added from a page that still says a person → 409, and no card (#1003) (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', `${at}/cards`, busCardOf(null))
  check(r.status === 400 && /Reload the page/.test(r.json?.statusMessage) && await onCards() === cardsWere, `with no unit, from a page opened before it was asked for → 400 (${r.status} ${r.json?.statusMessage ?? ''})`)
  // The unit is being changed at that moment: the save waits for it, then refuses
  const other = new pg.Client({ connectionString: url })
  await other.connect()
  await other.query('BEGIN')
  await other.query(`UPDATE product SET price_basis = 'per_person' WHERE id = $1`, [bus])
  const waiting = admin('POST', `${at}/cards`, busCardOf('group'))
  const waits = await waitFor(async () => (await one(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%"product"%for share%'`)).n > 0, Boolean, { ceilingMs: 5000 })
  await other.query('COMMIT')
  await other.end()
  r = await waiting
  check(waits && r.status === 409 && /now priced for a person, not a group/.test(r.json?.statusMessage) && await onCards() === cardsWere, `added while the unit is being changed: it waits, then 409 (${waits}, ${r.status} ${r.json?.statusMessage ?? ''})`)
  await q(`UPDATE product SET price_basis = 'group' WHERE id = $1`, [bus])
  for (const [size, viewport] of [['laptop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' })
    const p = await ctx.newPage()
    await twoStep(false)
    await p.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { 'origin': H, 'x-forwarded-for': from() } })
    await twoStep(true)
    await p.goto(`${H}/admin/senchi/companies/${accountId}`, { waitUntil: 'networkidle' })
    // Someone else changes what the draft is priced by, once the page is open: it is on no card, so nothing asks
    r = await admin('PATCH', busAt, { priceBasis: 'per_person' })
    await p.getByRole('button', { name: 'Add a card' }).click()
    await p.getByLabel('First day').fill(inDays(301))
    await p.getByLabel('Last day').fill(inDays(330))
    await p.getByRole('dialog').getByText('Add a product').click()
    await p.getByRole('option', { name: 'Card check bus' }).click()
    await p.getByRole('spinbutton', { name: 'Card check bus' }).fill('2500')
    const saysGroup = await p.getByRole('dialog').getByText(/^GH₵ a group/).count()
    await p.locator('#card-reason').fill('The bus too')
    await p.getByRole('button', { name: 'Save the card' }).click()
    const told = await p.getByText('Card check bus is now priced for a person, not a group.').first().waitFor({ timeout: 8000 }).then(() => true, () => false)
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/unit-moved-${size}.png` })
    check(r.status === 200 && saysGroup === 1 && told && await onCards() === cardsWere, `${size}: the page still says a group; Save says what changed, and nothing is saved (${saysGroup}, ${told}, ${await onCards() - cardsWere} cards)`)
    await q(`UPDATE product SET price_basis = 'group' WHERE id = $1`, [bus])
    await ctx.close()
  }
  r = await admin('POST', `${at}/cards`, busCardOf('group'))
  const busCard = r.json?.id
  check(r.status === 200, `GH₵2,500 a group agreed for a draft with no price (${r.status} ${r.json?.statusMessage ?? ''})`)
  const busNow = async () => (await admin('GET', busAt)).json
  const cardSeen = (await page()).cards.find(c => c.id === busCard).updatedAt
  const lines = (await page()).priceHistory.length
  const version = (await busNow()).product.updatedAt
  await twoStep(false)
  for (const [body, want, label, on] of [
    [{ priceBasis: 'per_person', seenAt: version, reason: 'By the seat now' }, 403, 'without two-step sign-in', false],
    [{ priceBasis: 'per_person', reason: 'By the seat now' }, 400, 'without the version read', true],
    [{ priceBasis: 'per_person', seenAt: version }, 400, 'without a reason', true]
  ]) {
    await twoStep(on)
    r = await admin('PATCH', busAt, { agreedSeen: [busCard], ...body })
    check(r.status === want && (await busNow()).product.priceBasis === 'group' && (await page()).priceHistory.length === lines, `a person instead of a group, ${label} → ${want}, and nothing changes (${r.status} ${r.json?.statusMessage ?? ''})`)
  }
  await twoStep(false)
  r = await admin('PATCH', busAt, { description: 'Accra and back.', priceBasis: 'group' })
  check(r.status === 200, `its words save as before (${r.status} ${r.json?.statusMessage ?? ''})`)
  const version2 = (await busNow()).product.updatedAt
  await twoStep(true)
  r = await admin('PATCH', busAt, { priceBasis: 'per_person', seenAt: version2 })
  check(r.status === 409 && /rate card that the page/.test(r.json?.statusMessage) && (await busNow()).product.priceBasis === 'group', `from a page that never showed the card → 409 (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('PATCH', busAt, { priceBasis: 'per_person', seenAt: version2, reason: 'By the seat now', agreedSeen: [busCard] })
  const said = (await page()).priceHistory[0]
  check(r.status === 200 && said.reason === 'By the seat now' && said.card.validFrom === inDays(301) && JSON.stringify(said.changes) === JSON.stringify([{ label: 'Card check bus', before: 'GH₵2,500 a group', after: 'GH₵2,500 a person' }]), `with all three it saves, and the company's price history says so (${r.status} ${JSON.stringify(said)})`)
  check((await busNow()).priceHistory[0]?.changes.some(c => c.label === 'Priced' && c.after === 'per person'), 'and the product\'s own')
  r = await admin('PUT', `${at}/cards/${busCard}`, { validFrom: inDays(301), validTo: inDays(330), note: 'From an old page', seenAt: cardSeen, prices: [{ productId: bus, unitPricePesewas: 250_000 }] })
  check(r.status === 409, `the card, from a page opened when it was a group → 409 (${r.status} ${r.json?.statusMessage ?? ''})`)
  for (const [size, viewport] of [['laptop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    await twoStep(false)
    const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' })
    const p = await ctx.newPage()
    await p.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { 'origin': H, 'x-forwarded-for': from() } })
    await p.goto(`${H}/admin/senchi/catalogue/products/${bus}`, { waitUntil: 'networkidle' })
    const why = p.locator('#price-reason')
    const none = await why.count() === 0
    await p.getByLabel('Priced', { exact: true }).click()
    await p.getByRole('option', { name: 'car' }).click()
    await why.waitFor({ timeout: 5000 })
    check(none && await p.getByText(`Card Check ${RUN} Ltd: GH₵2,500 a person becomes GH₵2,500 a car`).isVisible(), `${size}: the page asks why once the unit changes, and says whose agreed price it is`)
    if (process.env.SHOTS) {
      await why.scrollIntoViewIfNeeded()
      await p.screenshot({ path: `${process.env.SHOTS}/unit-on-a-card-${size}.png` })
    }
    await ctx.close()
  }
  // On sale, and on two companies' cards, one of them inactive: each company's history gets its line
  await twoStep(true)
  otherId = (await admin('POST', '/api/host/senchi/companies', { name: `Card Asleep ${RUN} Ltd` })).json?.id
  const otherAt = `/api/host/senchi/companies/${otherId}`
  const otherCard = (await admin('POST', `${otherAt}/cards`, { validFrom: inDays(0), validTo: inDays(100), reason: 'Agreed too', prices: [{ productId: bus, priceBasis: (await busNow()).product.priceBasis, unitPricePesewas: 240_000 }] })).json?.id
  await q('UPDATE corporate_account SET active = false WHERE id = $1', [otherId])
  await q(`UPDATE product SET guest_price_pesewas = 30000, net_rate_pesewas = 25000, status = 'published', rate_is_estimate = false, rate_in_writing = true, terms_on_file = true, tested_on = current_date WHERE id = $1`, [bus])
  const onBoth = await busNow()
  check(onBoth.agreedPrices.length === 2, `the page is told both agreed prices (${onBoth.agreedPrices.map(x => x.company)})`)
  r = await admin('PATCH', busAt, { priceBasis: 'group', markupPercent: onBoth.product.markupPercent, seenAt: onBoth.product.updatedAt, reason: 'The whole bus again', agreedSeen: [busCard, otherCard] })
  const both2 = [(await page()).priceHistory[0], (await admin('GET', otherAt)).json.priceHistory[0]]
  check(r.status === 200 && both2.every(x => x.reason === 'The whole bus again') && both2.map(x => x.changes[0].after).join() === 'GH₵2,500 a group,GH₵2,400 a group', `a product on sale: both companies' histories say so, an inactive one's too (${r.status} ${r.json?.statusMessage ?? ''} ${both2.map(x => x.changes[0]?.after)})`)

  // Once the cards are over they price nothing, and the unit asks for nothing on a draft. A card brought back says what changed meanwhile
  await twoStep(false)
  await q(`UPDATE product SET guest_price_pesewas = NULL, net_rate_pesewas = NULL, status = 'draft' WHERE id = $1`, [bus])
  await q('UPDATE rate_card SET valid_from = current_date - 30, valid_to = current_date - 1 WHERE id = ANY($1)', [[busCard, otherCard]])
  r = await admin('PATCH', busAt, { priceBasis: 'per_person' })
  check(r.status === 200 && (await busNow()).product.priceBasis === 'per_person', `under a card that is over, a draft's unit asks for nothing (${r.status} ${r.json?.statusMessage ?? ''})`)
  await twoStep(true)
  const over = (await admin('GET', otherAt)).json.cards[0]
  const back = extra => admin('PUT', `${otherAt}/cards/${otherCard}`, { validFrom: over.validFrom, validTo: inDays(50), seenAt: over.updatedAt, reason: 'Back for another month', prices: [{ productId: bus, unitPricePesewas: 240_000, ...extra }] })
  const [unsaid, stale] = [await back({}), await back({ priceBasis: 'group' })]
  check(unsaid.status === 400 && stale.status === 409 && /now priced for a person/.test(stale.json?.statusMessage), `a card that is over, brought back from a page opened before the unit changed: refused, whether the page names it or not (${unsaid.status}, ${stale.status} ${stale.json?.statusMessage})`)
  r = await back({ priceBasis: 'per_person' })
  const backAgain = (await admin('GET', otherAt)).json.priceHistory[0]
  check(r.status === 200 && backAgain.changes.some(x => x.before === 'GH₵2,400 a group' && x.after === 'GH₵2,400 a person'), `a card brought back says its price is now for a person (${r.status} ${JSON.stringify(backAgain.changes)})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await browser?.close()
  const clean = (sql, v) => q(sql, v).catch(e => console.error(`clean-up: ${e.message}`))
  if (was !== null) await clean('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, was])
  if (fewCode) {
    for (const table of ['booking_payer', 'hold', 'booking_line']) await clean(`DELETE FROM ${table} WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [fewCode])
    await clean('DELETE FROM booking WHERE code = $1', [fewCode])
  }
  for (const id of [fewId, otherId, accountId].filter(Boolean)) {
    await clean('DELETE FROM rate_card_price WHERE rate_card_id IN (SELECT id FROM rate_card WHERE account_id = $1)', [id])
    await clean('DELETE FROM rate_card WHERE account_id = $1', [id])
    await clean('DELETE FROM setting_change WHERE key = $1', [`company.prices@${id}`])
    await clean('DELETE FROM corporate_account WHERE id = $1', [id])
  }
  await clean('DELETE FROM setting_change WHERE key = ANY($1)', [productIds.map(id => `product.price@${id}`)])
  await clean('DELETE FROM product WHERE id = ANY($1)', [productIds])
  for (const table of ['member', 'session', 'account']) await clean(`DELETE FROM ${table} WHERE user_id IN (SELECT id FROM "user" WHERE email = $1)`, [memberEmail])
  await clean('DELETE FROM "user" WHERE email = $1', [memberEmail])
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} rate card change checks failed`)
  process.exit(1)
}
console.log('\nAll rate card change checks passed')
