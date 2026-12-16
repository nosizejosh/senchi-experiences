#!/usr/bin/env node
/**
 * A bookable theme that loses a bundle product in Catalogue is flagged, never
 * changed (#428, D135): System → Themes lists the product as not on sale,
 * the product page names the bookable occasions before it is unpublished,
 * and the unpublish answer names them again. The theme stays bookable.
 *
 *   NODE_ENV=test node scripts/theme-bundle-check.mjs [base-url]
 *
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD (the smoke test's) and the catalogue
 * seeds (lake-day-out names dodi-island-cruise). Puts the product back.
 */
import pg from 'pg'
import { checker, person } from './lib/money-test.mjs'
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
const SLUG = 'dodi-island-cruise'
let before = null
let twinId = null

try {
  const p = (await db.query(`SELECT p.id, p.status, p.rate_in_writing, p.terms_on_file, p.tested_on, p.guest_price_pesewas, p.licence_on_file, o.slug AS host FROM product p JOIN organization o ON o.id = p.organization_id WHERE p.slug = $1 LIMIT 1`, [SLUG])).rows[0]
  const t = (await db.query(`SELECT status FROM theme WHERE slug = 'lake-day-out'`)).rows[0]
  if (!p || t?.status !== 'bookable') throw new Error('Seed the catalogue first (lake-day-out bookable, naming dodi-island-cruise)')
  before = p
  // The product on sale, as it would be once its partner's rate and test are in
  const onSale = () => db.query(`UPDATE product SET status = 'published', rate_in_writing = true, terms_on_file = true, tested_on = coalesce(tested_on, current_date), guest_price_pesewas = coalesce(guest_price_pesewas, 10000), licence_on_file = true WHERE id = $1`, [p.id])
  await onSale()

  const anon = person(H)
  const admin = person(H)
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const flagged = async () => {
    const res = await admin('GET', '/api/admin/themes')
    const t = res.json?.find?.(x => x.slug === 'lake-day-out')
    if (res.status !== 200 || !Array.isArray(t?.unpublishedBundle)) throw new Error(`System → Themes answered ${res.status} without unpublishedBundle`)
    return t.unpublishedBundle.map(b => b.product)
  }

  check((await anon('GET', '/api/admin/themes')).status === 401, 'signed out: System → Themes is 401')
  check(!(await flagged()).includes(SLUG), 'on sale: Lake day-out is not flagged for it')
  r = await admin('GET', `/api/host/${p.host}/products/${p.id}`)
  check(r.status === 200 && r.json?.bookableThemes?.some(x => x.slug === 'lake-day-out'), `the product page names the bookable occasions it is in (${r.json?.bookableThemes?.map(x => x.slug)})`)

  r = await admin('PATCH', `/api/host/${p.host}/products/${p.id}`, { status: 'unpublished' })
  check(r.status === 200 && r.json?.status === 'unpublished' && r.json?.bookableThemes?.some(x => x.name && x.slug === 'lake-day-out'), `unpublishing it answers with those occasions (${r.status})`)
  const now = await flagged()
  check(now.includes(SLUG), `System → Themes now flags Lake day-out: that bundle item is not on sale (${now})`)
  const after = (await db.query(`SELECT status FROM theme WHERE slug = 'lake-day-out'`)).rows[0]?.status
  check(after === 'bookable', 'the theme stays bookable: flagged, never changed (D135)')

  r = await admin('PATCH', `/api/host/${p.host}/products/${p.id}`, {})
  check(r.status === 200 && (r.json?.bookableThemes ?? []).length === 0, 'a save that doesn\'t take it off sale says nothing about occasions')
  // Another organisation's product at the same address, on sale: guests' stop keeps that price, so nothing is named
  const twin = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    SELECT gen_random_uuid(), o.id, o.id, $1, 'experience', 'Twin check', 'per_person', 10000, 'instant', 'published', true, true, current_date FROM organization o WHERE o.slug = '82brands' RETURNING id`, [SLUG])).rows[0]?.id
  twinId = twin
  r = await admin('GET', `/api/host/${p.host}/products/${p.id}`)
  check(r.status === 200 && Array.isArray(r.json?.bookableThemes) && r.json.bookableThemes.length === 0 && !(await flagged()).includes(SLUG), 'another organisation has it on sale at the same address: nothing named, nothing flagged')
  await db.query(`DELETE FROM product WHERE id = $1`, [twin])
  twinId = null
  await onSale()
  check(!(await flagged()).includes(SLUG), 'published again: the flag goes')
}
catch (err) {
  check(false, `the check itself failed: ${err.message}`)
}
finally {
  if (twinId) await db.query(`DELETE FROM product WHERE id = $1`, [twinId])
  if (before) {
    await db.query(`UPDATE product SET status = $1, rate_in_writing = $2, terms_on_file = $3, tested_on = $4, guest_price_pesewas = $5, licence_on_file = $6 WHERE id = $7`,
      [before.status, before.rate_in_writing, before.terms_on_file, before.tested_on, before.guest_price_pesewas, before.licence_on_file, before.id])
  }
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} theme bundle check(s) FAILED`)
  process.exit(1)
}
console.log('\nAll theme bundle checks passed')
