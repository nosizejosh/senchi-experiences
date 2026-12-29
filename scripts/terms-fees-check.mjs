#!/usr/bin/env node
/**
 * The launch terms, Paystack's fee and the largest transfer as settings
 * (#659, D267, D272), against a running server and its database:
 *
 * - the defaults are as built; saving needs two-step sign-in; launch terms
 *   that would beat partners' default terms (D9), or give more for cancelling
 *   later, are refused;
 * - after a change, the terms page, an experience page, its questions in
 *   llms-full.txt and Help say the new launch terms, with a new terms
 *   version; a booking keeps the launch terms it was made under;
 * - a new fee reaches a product's price preview and its price when saved;
 *   the payouts page and the test console read the transfer cap;
 * - the percents agreed with partners (#1084): part of a percent is refused in
 *   words, so is one outside System → Bookings' bounds, and what was agreed
 *   before them stays through other changes; typed on the pages, 12.5 is sent
 *   as typed and refused, never made 13.
 *
 * Usage: NODE_ENV=test node scripts/terms-fees-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Puts every rule
 * back and removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import pg from 'pg'
import { checker, inDays, person, sleep, savePrice } from './lib/money-test.mjs'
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
const STOP = `test-terms-boat-${randomUUID().slice(0, 6)}`
const codes = new Set()
let productId = null
let draftId = null
let deal = null
let twoStepWas = null
const was = {}
/** The rules are kept 15 seconds in each process (D268) */
const settle = () => sleep(15_500)
const put = (group, settings, reason = 'Terms check') => admin('GET', `/api/admin/rules/${group}`).then(r => admin('PUT', `/api/admin/rules/${group}`, { settings, reason, basedOn: r.json.updatedAt }))
const book = ip => admin('POST', '/api/bookings', { theme: 'lake-day-out', date: inDays(35), guests: 2, stops: [STOP], idempotencyKey: randomUUID(), contact: { name: 'Terms check guest', phone: '024 000 0081' }, acceptTerms: true }, ip)

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, description, price_basis, net_rate_pesewas, markup_percent, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Terms check boat', 'A boat for the terms check.', 'per_person', 30000, 15, 35200, 'instant', 'published', true, true, current_date) RETURNING id`, [host, STOP])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 20, current_date)`, [host, productId])
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await db.query(`SELECT two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])).rows[0].two_factor_enabled
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])

  console.log('== the defaults are as built (#659)')
  const L0 = (await admin('GET', '/api/admin/rules/launch-terms')).json
  const P0 = (await admin('GET', '/api/admin/rules/paystack')).json
  was['launch-terms'] = L0?.settings
  was.paystack = P0?.settings
  check(JSON.stringify(L0?.defaults) === JSON.stringify({ firstDays: 14, firstPercent: 100, secondDays: 7, secondPercent: 50 }) && JSON.stringify(P0?.defaults) === JSON.stringify({ feeBp: 195, transferCapPesewas: 2_000_000 }), `launch terms 14/100, 7/50, 0; fee 1.95%, cap GH₵20,000 (${JSON.stringify(L0?.defaults)} ${JSON.stringify(P0?.defaults)})`)
  const W0 = (await anon('GET', '/api/booking-rules')).json
  r = await anon('GET', '/terms')
  check(/For most: cancel 14 or more days before for a full refund, 7 to 13 days before for half, and no refund within 7 days\./.test(r.text), 'the terms say the launch terms as built')
  const before = (await book('10.88.0.1')).json
  if (before?.code) codes.add(before.code)
  const kept0 = (await db.query(`SELECT launch_terms FROM booking WHERE code = $1`, [before?.code])).rows[0]?.launch_terms
  check(JSON.stringify(kept0) === JSON.stringify([{ minDaysBefore: 14, refundPercent: 100 }, { minDaysBefore: 7, refundPercent: 50 }, { minDaysBefore: 0, refundPercent: 0 }]), `a booking keeps the launch terms it was made under (${JSON.stringify(kept0)})`)

  console.log('== the launch terms: D9 and order')
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
  r = await put('launch-terms', { ...L0.settings, firstDays: 21 })
  check(r.status === 403 && /Two-step/.test(r.text), `without two-step sign-in → 403 (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  r = await put('launch-terms', { ...L0.settings, secondDays: 5 })
  check(r.status === 422 && /more than partners' default terms let us recover/.test(r.json?.statusMessage ?? ''), `half back from 5 days beats D9 → 422 (${r.status} ${r.json?.statusMessage})`)
  r = await put('launch-terms', { ...L0.settings, firstPercent: 40 })
  check(r.status === 422 && /later can't give back more/.test(r.json?.statusMessage ?? ''), `more back for cancelling later → 422 (${r.status})`)
  const stricter = { firstDays: 21, firstPercent: 100, secondDays: 10, secondPercent: 25 }
  r = await put('launch-terms', stricter)
  check(r.status === 200, `stricter terms save (${r.status})`)
  await settle()

  console.log('== what guests read says them')
  const W1 = (await anon('GET', '/api/booking-rules')).json
  check(JSON.stringify(W1?.launchTerms) === JSON.stringify([{ minDaysBefore: 21, refundPercent: 100 }, { minDaysBefore: 10, refundPercent: 25 }, { minDaysBefore: 0, refundPercent: 0 }]) && W1.termsVersion !== W0.termsVersion, `the new terms and a new terms version (${W1?.termsVersion})`)
  const sentence = 'cancel 21 or more days before for a full refund, 10 to 20 days before for 25% back, and no refund within 10 days.'
  r = await anon('GET', '/terms')
  check(r.text.includes(`For most: ${sentence}`), 'the terms say them')
  r = await anon('GET', `/experiences/${STOP}`)
  check(r.status === 200 && r.text.includes(`Cancel ${sentence.slice(7)}`), `an experience page says them (${r.status})`)
  r = await anon('GET', '/llms-full.txt')
  check(r.text.includes(`Cancel ${sentence.slice(7)}`), 'llms-full.txt\'s answers say them')
  r = await anon('GET', '/api/help/can-i-get-my-money-back-if-i-cancel')
  check(r.status === 200 && JSON.stringify(r.json).includes(`Cancel ${sentence.slice(7)}`), `Help says them (${r.status})`)
  const after = (await book('10.88.0.2')).json
  if (after?.code) codes.add(after.code)
  const rows = (await db.query(`SELECT code, launch_terms FROM booking WHERE code = ANY($1)`, [[before.code, after.code]])).rows
  const of = c => JSON.stringify(rows.find(x => x.code === c)?.launch_terms)
  check(of(after.code).includes('"minDaysBefore":21') && of(before.code).includes('"minDaysBefore":14'), 'a booking made now keeps the new terms; one made before keeps its own')
  r = await admin('GET', `/api/bookings/${before.code}?token=${encodeURIComponent(before.token)}`)
  check(r.json?.launchTerms?.[0]?.minDaysBefore === 14, `its page has its own to show (${JSON.stringify(r.json?.launchTerms)})`)

  console.log('== Paystack\'s fee and the transfer cap')
  r = await put('paystack', { ...P0.settings, feeBp: 501 })
  check(r.status === 422, `5.01% → 422 (${r.status})`)
  r = await put('paystack', { ...P0.settings, transferCapPesewas: 5_000_001 })
  check(r.status === 422, `above Paystack's GH₵50,000 → 422 (${r.status})`)
  r = await put('paystack', { feeBp: 300, transferCapPesewas: 50_000 })
  check(r.status === 200, `3% and GH₵500 save (${r.status})`)
  await settle()
  r = await admin('GET', `/api/host/senchi/products/${productId}`)
  check(r.status === 200 && r.json?.feeRate === 0.03, `the price preview has the new fee (${r.json?.feeRate})`)
  // A draft saves without the publishing checks (photos and the like), which aren't what this proves
  await db.query(`UPDATE product SET status = 'draft' WHERE id = $1`, [productId])
  const at = `/api/host/senchi/products/${productId}`
  const priceIs = async () => (await db.query(`SELECT guest_price_pesewas FROM product WHERE id = $1`, [productId])).rows[0]?.guest_price_pesewas
  await admin('PATCH', at, { netRatePesewas: 30000, markupPercent: 15 })
  check(await priceIs() === 35_200, `a save that touches no price leaves what guests pay alone (#710) (${await priceIs()})`)
  r = await savePrice(admin, at, { reprice: true })
  const price = await priceIs()
  check(r.status === 200 && price === 35_600, `worked out again, the guest price grosses in 3%: GH₵356 (was GH₵352) (${r.status} ${price})`)
  r = await admin('GET', '/api/host/senchi/payouts')
  check(r.status === 200 && r.json?.transferCapPesewas === 50_000, `the payouts page reads the cap (${r.json?.transferCapPesewas})`)
  r = await admin('POST', '/api/payments/payouts', { partnerName: 'Terms check', phone: '0240000081', network: 'MTN', amountPesewas: 50_100, reason: 'Terms check', seed: 'terms-check' })
  check(r.status === 400 && /At most 500 cedis/.test(r.text), `the test console refuses a payout above it (${r.status})`)

  console.log('== percents agreed with partners (#1084)')
  const PC = (await admin('GET', '/api/admin/rules/partner-percents')).json
  was['partner-percents'] = PC?.settings
  check(JSON.stringify(PC?.defaults) === JSON.stringify({ commissionLeast: 0, commissionMost: 100, markupLeast: 0, markupMost: 300, markupStart: 15, keepsMost: 100 }), `the defaults are as built (${JSON.stringify(PC?.defaults)})`)
  deal = (await db.query(`SELECT p.id, p.commission_percent AS commission, p.cancellation_scale AS scale FROM partnership p JOIN organization o ON o.id = p.partner_organization_id WHERE p.host_organization_id = $1 AND o.slug = 'dodi-world'`, [host])).rows[0]
  const dealAt = `/api/host/senchi/partners/${deal.id}`
  const dealNow = async () => (await admin('GET', dealAt)).json
  const markupNow = async () => (await admin('GET', at)).json.product.markupPercent
  r = await admin('PATCH', dealAt, { agreement: { commissionPercent: 12.5 } })
  check(r.status === 422 && r.json?.statusMessage === 'A commission is a whole percent, so 12.5% can\'t be kept. Use 12% or 13%.' && (await dealNow()).agreement.commissionPercent === deal.commission, `a commission of 12.5% is refused in words, not made 13% (${r.status} ${r.json?.statusMessage})`)
  r = await admin('PATCH', at, { markupPercent: 12.5, seenAt: (await admin('GET', at)).json.product.updatedAt, reason: 'Terms check' })
  check(r.status === 422 && /A markup is a whole percent/.test(r.json?.statusMessage) && await markupNow() === 15, `a markup of 12.5% the same (${r.status} ${r.json?.statusMessage})`)
  r = await admin('PATCH', dealAt, { agreement: { cancellationScale: [{ minDaysBefore: 3, partnerKeepsPercent: 33.3 }, { minDaysBefore: 0, partnerKeepsPercent: 100 }] } })
  check(r.status === 422 && /What a partner keeps is a whole percent/.test(r.json?.statusMessage), `what a partner keeps, 33.3%, the same (${r.status} ${r.json?.statusMessage})`)
  r = await admin('PATCH', dealAt, { agreement: { commissionPercent: 20 } })
  check(r.status === 200, `20% saves (${r.status})`)
  r = await put('partner-percents', { ...PC.settings, markupLeast: 20 })
  check(r.status === 422 && /between the least and the most/.test(r.json?.statusMessage), `a least markup above what a new product starts with → 422 (${r.status} ${r.json?.statusMessage})`)
  r = await put('partner-percents', { commissionLeast: 5, commissionMost: 15, markupLeast: 20, markupMost: 60, markupStart: 25, keepsMost: 50 })
  check(r.status === 200, `new bounds save (${r.status} ${r.json?.statusMessage ?? ''})`)
  await settle()
  r = await admin('PATCH', dealAt, { agreement: { commissionPercent: 16 } })
  check(r.status === 422 && r.json?.statusMessage === 'A commission is from 5% to 15% (System → Bookings).', `a commission above them is refused with the bounds (${r.status} ${r.json?.statusMessage})`)
  r = await admin('PATCH', dealAt, { agreement: { commissionPercent: 20, cancellationScale: deal.scale, guestDataDays: 30 } })
  check(r.status === 200, `what was agreed before stays, saved again with the rest: 20%, and a partner keeping ${Math.max(...deal.scale.map(t => t.partnerKeepsPercent))}% (${r.status} ${r.json?.statusMessage ?? ''})`)
  // On any step: one kept at 100% says nothing for another that isn't
  r = await admin('PATCH', dealAt, { agreement: { cancellationScale: deal.scale.map(t => ({ ...t, partnerKeepsPercent: 100 })) } })
  check(r.status === 422 && r.json?.statusMessage === 'What a partner keeps is from 0% to 50% (System → Bookings).', `but its other steps can't be made 100% too (${r.status} ${r.json?.statusMessage})`)
  const steps = [{ minDaysBefore: 3, partnerKeepsPercent: 0 }, { minDaysBefore: 0, partnerKeepsPercent: 60 }]
  const own = async partnerCancellation => admin('PATCH', at, { partnerCancellation, seenAt: (await admin('GET', at)).json.product.updatedAt, reason: 'Terms check' })
  r = await own(steps)
  const inside = await own([steps[0], { minDaysBefore: 0, partnerKeepsPercent: 50 }])
  check(r.status === 422 && /from 0% to 50%/.test(r.json?.statusMessage) && inside.status === 200, `nor a product's own terms: 60% is refused, 50% saves (${r.status}, ${inside.status})`)
  const basis = (await dealNow()).agreement.rateBasis
  r = await admin('PATCH', dealAt, { agreement: { rateBasis: 'net_rate', commissionPercent: null } })
  const empty = await admin('PATCH', dealAt, { agreement: { rateBasis: 'commission', commissionPercent: null } })
  check(r.status === 200 && empty.status === 422 && /from 5% to 15%/.test(empty.json?.statusMessage), `a commission left empty is none at all, so it is under the least (${empty.status} ${empty.json?.statusMessage})`)
  await admin('PATCH', dealAt, { agreement: { rateBasis: 'commission', commissionPercent: 15 } })
  const slug = `test-terms-partner-${randomUUID().slice(0, 6)}`
  r = await admin('POST', '/api/host/senchi/partners', { name: 'Terms check partner', slug, partnerType: 'cruise' })
  const theirs = (await db.query(`SELECT p.cancellation_scale AS scale FROM partnership p JOIN organization o ON o.id = p.partner_organization_id WHERE o.slug = $1`, [slug])).rows[0]
  await db.query(`DELETE FROM organization WHERE slug = $1`, [slug])
  check(theirs?.scale.map(t => t.partnerKeepsPercent).join() === '0,50,50', `a new partner's terms start inside it (${r.status} ${theirs?.scale.map(t => t.partnerKeepsPercent)})`)
  await db.query(`UPDATE partnership SET cancellation_scale = $2 WHERE id = $1`, [deal.id, JSON.stringify(deal.scale)])

  // As a person types it: the box used to make 12.5 into 13 as they left it, and 13 was saved
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })).newPage()
    // Signed in as before two-step sign-in was turned on for the settings
    await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
    const into = await page.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { origin: H, 'x-forwarded-for': '10.99.8.1' } })
    await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
    if (!into.ok()) throw new Error(`the browser's sign-in returned ${into.status()}`)
    await page.goto(`${H}/admin/senchi/catalogue/partners/${deal.id}`, { waitUntil: 'networkidle' })
    const box = page.getByLabel('Commission (%)')
    await box.fill('12.5')
    await box.press('Tab')
    const typed = await box.inputValue()
    await page.getByRole('button', { name: /^Save/ }).first().click()
    await page.getByText('A commission is a whole percent, so 12.5% can\'t be kept.').first().waitFor({ timeout: 10_000 }).catch(() => {})
    check(typed === '12.5' && await page.getByText('Use 12% or 13%.').count() > 0 && (await dealNow()).agreement.commissionPercent === 15, `12.5 typed in the box stays 12.5, and saving says why not (${typed}, ${(await dealNow()).agreement.commissionPercent}%)`)
  }
  finally {
    await browser.close()
    await admin('PATCH', dealAt, { agreement: { rateBasis: basis } })
  }
  r = await savePrice(admin, at, { netRatePesewas: 31_000, markupPercent: 15 })
  check(r.status === 200 && await markupNow() === 15, `a product at 15% takes a new rate with its markup as it is (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await savePrice(admin, at, { markupPercent: 19 })
  check(r.status === 422 && /from 20% to 60%/.test(r.json?.statusMessage) && await markupNow() === 15, `but not a new one below them (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', '/api/host/senchi/products', { partnershipId: null, name: 'Terms check draft', slug: `${STOP}-new`, kind: 'experience', priceBasis: 'per_person' })
  draftId = r.json?.id
  check((await admin('GET', `/api/host/senchi/products/${draftId}`)).json?.product.markupPercent === 25, 'a new product starts at the markup set')
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  for (const [group, settings] of Object.entries(was)) {
    if (!settings) continue
    const now = await admin('GET', `/api/admin/rules/${group}`).catch(() => null)
    if (now?.json && JSON.stringify(now.json.settings) !== JSON.stringify(settings)) {
      await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
      await admin('PUT', `/api/admin/rules/${group}`, { settings, reason: 'Terms check: put back', basedOn: now.json.updatedAt }).catch(() => {})
    }
  }
  if (twoStepWas !== null) await db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmail, twoStepWas])
  const ids = [...codes]
  if (ids.length) await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  if (deal) await db.query('UPDATE partnership SET commission_percent = $2, cancellation_scale = $3 WHERE id = $1', [deal.id, deal.commission, JSON.stringify(deal.scale)])
  if (draftId) await db.query('DELETE FROM product WHERE id = $1', [draftId])
  if (productId) {
    await db.query(`DELETE FROM hold WHERE slot_id IN (SELECT id FROM slot WHERE product_id = $1)`, [productId])
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.end()
  await settle()
}

console.log(failures.length ? `\n${failures.length} failed` : '\nall terms-and-fees checks passed')
process.exit(failures.length ? 1 : 0)
