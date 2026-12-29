#!/usr/bin/env node
/**
 * The host brand add-on (#142, D38, D304), against a running server and its
 * database:
 *
 * - signed out, a plain member and the host's owner are refused what is not
 *   theirs; only a sys-admin with two-step sign-in switches it or invoices;
 * - a brand whose colours fail 4.5:1 can't be saved; while off, guest pages
 *   show the site's brand;
 * - switched on, the host's experience page has its logo, colour and the
 *   Booked through mark from the server, billing details stay private, and a
 *   page that isn't the host's is unchanged; switched off, all is as before;
 * - an invoice: one per period, its PDF, marked paid only as seen, never
 *   voided once paid; another host's owner gets none of it.
 *
 * Usage: NODE_ENV=test node scripts/host-brand-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Removes what it
 * made.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, inDays, person, sleep } from './lib/money-test.mjs'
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
const adminEmail = adminEmails.split(',')[0].trim()
const admin = person(H), owner = person(H), member = person(H), other = person(H), nobody = person(H)
const suffix = randomUUID().slice(0, 6)
const hostSlug = `test-brand-${suffix}`, otherSlug = `test-brand-other-${suffix}`
const productSlug = `test-brand-stay-${suffix}`
const B = `/api/host/${hostSlug}/brand`
const LOGO = 'https://example.com/brand-check-logo.png'
const brand = { logoUrl: LOGO, accent: '#1F4E79', accentInk: '#FFFFFF', headingFont: 'Fraunces', radius: '0rem', billingName: 'Brand Check Ltd', billingEmail: `billing.${suffix}@example.com`, billingTin: 'C0012345678' }
const made = { orgs: [], users: [] }
let twoStepWas = null
// An occasion page borrowed for the check, with its own stops put back after
const OCCASION = 'lake-day-out'
let bundleWas = null
const setBundle = slugs => db.query('UPDATE theme SET default_bundle = $2::jsonb WHERE slug = $1', [OCCASION, JSON.stringify(slugs.map(product => ({ label: 'Brand check stop', booking: 'instant', partner: 'brand-check', product })))])

const setTwoStep = on => db.query('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, on])
/** A user in one organisation, signed in */
async function join(call, orgId, role, name) {
  const email = `brand.${name}.${suffix}@example.com`
  const password = 'Brand-Check-Passw0rd!'
  let r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Brand ${name}`, role: 'user' })
  if (r.status !== 200) throw new Error(`create ${name}: ${r.status}`)
  const id = (await db.query('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [email])).rows[0].id
  made.users.push(id)
  await db.query('INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, $3, now())', [orgId, id, role])
  r = await call('POST', '/api/auth/sign-in/email', { email, password }, `10.91.${made.users.length}.1`)
  if (r.status !== 200) throw new Error(`sign in ${name}: ${r.status}`)
}
const page = path => nobody('GET', path)
const branded = r => r.text.includes('data-host-brand')

try {
  for (const [slug, name] of [[hostSlug, 'Brand Check Retreat'], [otherSlug, 'Other Check Retreat']]) {
    const id = (await db.query('INSERT INTO organization (id, name, slug, is_host, created_at) VALUES (gen_random_uuid(), $1, $2, true, now()) RETURNING id', [name, slug])).rows[0].id
    made.orgs.push(id)
  }
  const [host, otherHost] = made.orgs
  await db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Brand check boat', 'per_person', 30000, 'instant', 'published', true, true, current_date)`, [host, productSlug])

  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await db.query('SELECT two_factor_enabled FROM "user" WHERE email = $1', [adminEmail])).rows[0].two_factor_enabled
  await join(owner, host, 'owner', 'owner')
  await join(member, host, 'member', 'member')
  await join(other, otherHost, 'owner', 'other')

  console.log('== who may (#142)')
  r = await nobody('GET', B); check(r.status === 401, `signed out: the brand is 401 (${r.status})`)
  r = await nobody('PUT', B, brand); check(r.status === 401, `signed out: saving is 401 (${r.status})`)
  r = await member('PUT', B, brand); check(r.status === 403, `a member can't save it (${r.status})`)
  r = await other('GET', B); check(r.status === 403, `another host's owner can't read it (${r.status})`)
  r = await other('PUT', B, brand); check(r.status === 403, `or save it (${r.status})`)

  console.log('== only readable colours are saved')
  r = await owner('PUT', B, { ...brand, accent: '#FFD400' })
  check(r.status === 422 && /4\.5:1/.test(r.text), `a pale accent is refused with its contrast (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await owner('PUT', B, { ...brand, logoUrl: 'http://example.com/a.png' })
  check(r.status === 422, `a logo not on https is refused (${r.status})`)
  r = await owner('PUT', B, brand)
  check(r.status === 200, `the owner saves the brand (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await member('GET', B)
  check(r.status === 200 && r.json.brand.accent === brand.accent && !r.text.includes(brand.billingEmail), `a member reads it, without the billing email (${r.status})`)

  console.log('== off until a sys-admin switches it on')
  r = await page(`/experiences/${productSlug}`)
  check(r.status === 200 && !branded(r) && !r.text.includes(LOGO), `off: the host's experience page has the site's brand (${r.status})`)
  r = await nobody('GET', '/api/brands')
  check(r.status === 200 && !r.text.includes(LOGO), 'off: the public list holds nothing of it')
  await setTwoStep(true)
  r = await owner('POST', `${B}/switch`, { on: true, reason: 'Brand check' })
  check(r.status === 403, `the host's owner can't switch it on (${r.status})`)
  await setTwoStep(false)
  r = await admin('POST', `${B}/switch`, { on: true, reason: 'Brand check' })
  check(r.status === 403 && /two-step/i.test(r.text), `a sys-admin without two-step sign-in can't either (${r.status})`)
  await setTwoStep(true)
  r = await admin('POST', `${B}/switch`, { on: true, reason: '' })
  check(r.status === 400, `nor without a reason (${r.status})`)
  r = await admin('POST', `${B}/switch`, { on: true, reason: 'Brand check' })
  check(r.status === 200 && r.json.enabled === true, `a sys-admin switches it on (${r.status} ${r.json?.statusMessage ?? ''})`)

  r = await page(`/experiences/${productSlug}`)
  check(r.status === 200 && branded(r) && r.text.includes(LOGO) && r.text.includes('Booked through'), 'on: the server draws the logo and the Booked through mark')
  check(/--theme-accent:\s*#1F4E79/.test(r.text) && /--theme-radius:\s*0rem/.test(r.text), 'on: the page takes the accent and the corners')
  r = await nobody('GET', '/api/brands')
  check(r.json?.brands?.[`p:${productSlug}`]?.logo === LOGO, 'on: the public list names the host\'s page')
  check(!r.text.includes(brand.billingEmail) && !r.text.includes(brand.billingTin), 'and holds nothing about billing')
  r = await page('/stays/senchi-f2')
  check(r.status === 200 && !branded(r), `another host's page is unchanged (${r.status})`)

  // What a guest sees, not only what the page holds: the Book button and the corners
  await db.query(`UPDATE product SET kind = 'stay_night', price_basis = 'night' WHERE slug = $1`, [productSlug])
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
  try {
    const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
    await tab.route(u => u.hostname !== new URL(H).hostname, x => x.abort())
    await tab.goto(`${H}/stays/${productSlug}`, { waitUntil: 'networkidle' })
    const button = await tab.locator('.book-btn').first().evaluate(el => ({ colour: getComputedStyle(el).backgroundColor, ink: getComputedStyle(el).color, radius: getComputedStyle(el).borderTopLeftRadius }))
    check(button.colour === 'rgb(31, 78, 121)' && button.ink === 'rgb(255, 255, 255)' && button.radius === '0px', `on screen: the Book button takes the accent, its text colour and square corners (${button.colour}, ${button.ink}, ${button.radius})`)
  }
  finally {
    await browser.close()
  }
  // A host that is also a partner has its own page too
  await db.query('UPDATE organization SET is_partner = true WHERE id = $1', [host])
  await db.query(`INSERT INTO partner_profile (id, organization_id, partner_type) VALUES (gen_random_uuid(), $1, 'other')`, [host])
  r = await page(`/partners/${hostSlug}`)
  check(r.status === 200 && branded(r), `the host's own partner page is branded (${r.status})`)

  console.log('== occasion pages')
  bundleWas = (await db.query('SELECT default_bundle FROM theme WHERE slug = $1', [OCCASION])).rows[0].default_bundle
  await setBundle([productSlug])
  r = await page(`/${OCCASION}`)
  check(r.status === 200 && branded(r) && r.text.includes(LOGO), `every stop on sale is the host's: its logo (${r.status})`)
  check(!/--theme-accent:\s*#1F4E79/.test(r.text), 'and the occasion keeps its own colours')
  await setBundle([productSlug, 'senchi-f2'])
  r = await page(`/${OCCASION}`)
  check(r.status === 200 && !branded(r), `stops from two hosts: the site's brand (${r.status})`)

  console.log('== the invoice')
  const period = { amountPesewas: 50_000, from: inDays(0), to: inDays(29), po: 'PO-7' }
  r = await nobody('POST', `${B}/invoices`, period); check(r.status === 401, `signed out: 401 (${r.status})`)
  r = await owner('POST', `${B}/invoices`, period); check(r.status === 403, `the owner can't raise one (${r.status})`)
  r = await admin('POST', `${B}/invoices`, { ...period, amountPesewas: 0 }); check(r.status === 422, `no amount, no invoice (${r.status})`)
  r = await admin('POST', `${B}/invoices`, period)
  const number = r.json?.number
  check(r.status === 200 && /^BRD-\d{4}-\d{4}$/.test(number ?? '') && r.json.totalPesewas === 50_000, `a sys-admin raises ${number} for GH₵500 (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', `${B}/invoices`, period); check(r.status === 409, `the same days aren't billed twice (${r.status})`)
  r = await owner('GET', `${B}/invoices/${number}`)
  check(r.status === 200 && r.disposition?.includes(`Invoice ${number}.pdf`) && r.text.includes('Brand Check Ltd') && !r.text.includes(brand.billingEmail), `the owner downloads the PDF, without the email (${r.status})`)
  r = await other('GET', `${B}/invoices/${number}`); check(r.status === 403, `another host's owner doesn't (${r.status})`)
  r = await other('GET', `/api/host/${otherSlug}/brand/invoices/${number}`); check(r.status === 404, `nor under their own address (${r.status})`)
  const paid = { paidOn: inDays(0), reference: 'BANK-REF-1', seen: true }
  r = await owner('POST', `${B}/invoices/${number}/paid`, paid); check(r.status === 403, `the owner can't mark it paid (${r.status})`)
  r = await admin('POST', `${B}/invoices/${number}/paid`, { ...paid, seen: false }); check(r.status === 400, `not without seeing the money (${r.status})`)
  r = await admin('POST', `${B}/invoices/${number}/paid`, { ...paid, paidOn: inDays(2) }); check(r.status === 400, `not for a day to come (${r.status})`)
  r = await admin('POST', `${B}/invoices/${number}/paid`, paid); check(r.status === 200, `a sys-admin marks it paid (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', `${B}/invoices/${number}/void`, { reason: 'Check' }); check(r.status === 409, `a paid invoice isn't voided (${r.status})`)
  r = await admin('POST', `${B}/invoices`, { ...period, from: inDays(30), to: inDays(59) })
  const next = r.json?.number
  r = await admin('POST', `${B}/invoices/${next}/void`, { reason: 'Raised by mistake' })
  check(r.status === 200 && r.json.status === 'void', `an unpaid one is voided with a reason (${r.status})`)
  const audit = (await db.query(`SELECT action, details FROM audit_log WHERE target_id = $1 AND action LIKE 'brand.%'`, [host])).rows
  check(['brand.saved', 'brand.switched_on', 'brand.invoice_issued', 'brand.invoice_paid', 'brand.invoice_voided'].every(a => audit.some(x => x.action === a)) && !JSON.stringify(audit).includes(brand.billingEmail), `each change is audited, without the email (${audit.length} rows)`)

  console.log('== switched off, all is as before')
  r = await admin('POST', `${B}/switch`, { on: false, reason: 'Brand check over' })
  check(r.status === 200 && r.json.enabled === false, `switched off (${r.status})`)
  await sleep(100)
  r = await page(`/experiences/${productSlug}`)
  check(r.status === 200 && !branded(r) && !r.text.includes(LOGO), 'the page has the site\'s brand again')
}
finally {
  if (bundleWas !== null) await db.query('UPDATE theme SET default_bundle = $2::jsonb WHERE slug = $1', [OCCASION, JSON.stringify(bundleWas)])
  if (twoStepWas !== null) await setTwoStep(twoStepWas)
  for (const id of made.orgs) {
    await db.query('DELETE FROM brand_invoice WHERE organization_id = $1', [id])
    await db.query('DELETE FROM host_brand WHERE organization_id = $1', [id])
    await db.query('DELETE FROM product WHERE organization_id = $1', [id])
    await db.query('DELETE FROM member WHERE organization_id = $1', [id])
    await db.query('DELETE FROM partner_profile WHERE organization_id = $1', [id])
  }
  for (const id of made.users) await db.query('DELETE FROM "user" WHERE id = $1', [id]).catch(() => {})
  for (const id of made.orgs) await db.query('DELETE FROM organization WHERE id = $1', [id]).catch(() => {})
  await db.end()
}

console.log(failures.length ? `\n${failures.length} failed` : '\nall host-brand checks passed')
process.exit(failures.length ? 1 : 0)
