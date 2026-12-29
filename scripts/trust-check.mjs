#!/usr/bin/env node
/**
 * The trust layer (#136, D166, D167), against a running server and its database.
 *
 * Uses the seeded Dodi World island cruise (a water product) and puts it back
 * as it was:
 * - a water product must require insurance and a licence; publishing is
 *   refused with each required check that isn't on file;
 * - a check that needs a document is refused without one, and with a file
 *   from another organisation's store; a note with an ID number is refused;
 * - with the checks in date it publishes; guests then read each check's own
 *   sentence on the experience page (and its JSON-LD credential), the partner
 *   page and /api/v1, the occasion's ticket shows its badges, and the
 *   on-the-water safety note shows; no record id, note or document leaves the server;
 * - a check running out soon is on the host's Home list with the product;
 * - archiving a required check takes the product off sale at once, audited.
 *
 * Usage: node scripts/trust-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD and the catalogue seeds. Refuses to run
 * when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, person } from './lib/money-test.mjs'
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
const q = async (sql, params) => (await db.query(sql, params)).rows
const admin = person(H)
const SLUG = 'dodi-island-cruise'
const day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
let before = null
const fileIds = []
let dealId = null
let otherHost = null

try {
  const r0 = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r0.status !== 200) throw new Error(`admin sign-in returned ${r0.status}`)
  const [host] = await q(`SELECT id FROM organization WHERE slug = 'senchi'`)
  const [p] = await q(`SELECT * FROM product WHERE organization_id = $1 AND slug = $2`, [host.id, SLUG])
  if (!p) throw new Error(`${SLUG} is missing: run scripts/seed-catalogue.mjs first`)
  before = p
  dealId = p.partnership_id
  const base = `/api/host/senchi/products/${p.id}`
  // Everything else ready to publish, as Build and Operations would set it
  await q(`UPDATE product SET rate_in_writing = true, terms_on_file = true, tested_on = $2, net_rate_pesewas = 30000, guest_price_pesewas = 35200, rate_is_estimate = false WHERE id = $1`, [p.id, day(-3)])
  // Documents in Senchi's own store, and one in another organisation's
  const [platform] = await q(`SELECT id FROM organization WHERE slug = '82brands'`)
  for (const org of [host.id, host.id, platform.id]) {
    const fid = randomUUID()
    fileIds.push(fid)
    await q(`INSERT INTO file (id, organization_id, original_name, file_name, mime_type, file_type, size, path, storage_provider) VALUES ($1, $2, 'trust-check.pdf', 'x', 'application/pdf', 'application', 5, 'trust-check/x.pdf', 'local')`, [fid, org])
  }
  const [boatDoc, insuranceDoc, otherOrgDoc] = fileIds
  const checks = `/api/host/senchi/partners/${dealId}/checks`

  console.log('== a water product sold before #136 with no checks chosen is on Home (D166)')
  await q(`UPDATE product SET status = 'unpublished', needs_licence = true, required_checks = '{}' WHERE id = $1`, [p.id])
  let r = await admin('GET', '/api/host/senchi/checks')
  check(r.status === 200 && r.json?.unset?.some(x => x.id === p.id), `listed as needing its checks chosen (got ${r.status})`)
  await q(`UPDATE product SET status = 'draft' WHERE id = $1`, [p.id])

  console.log('== a water product needs insurance and a licence, and each must be on file (D7, D166)')
  r = await admin('PATCH', base, { needsLicence: true, requiredChecks: [], status: 'published' })
  check(r.status === 422 && r.text.includes('must require insurance and a licence'), `publish with nothing required → 422, says what D7 asks (got ${r.status})`)
  r = await admin('PATCH', base, { needsLicence: true, requiredChecks: ['boat_registration', 'life_jackets', 'insurance'], status: 'published' })
  check(r.status === 422 && r.text.includes('Not on file for this partner: Boat registration') && r.text.includes('Public liability insurance'), `publish with the checks missing → 422 naming them (got ${r.status})`)
  check((await q(`SELECT status, required_checks FROM product WHERE id = $1`, [p.id]))[0].status === 'draft', 'still a draft')

  // Load the occasion page now, so it is cached: the ticket below must show the change at once (#177, #520)
  await person(H)('GET', '/api/themes/lake-day-out')

  console.log('== recording checks: documents from the host\'s own Files, notes without ID numbers')
  r = await admin('POST', checks, { kind: 'insurance', checkedOn: day(0), expiresOn: day(200) }); check(r.status === 400 && r.text.includes('Attach the document'), `insurance without its document → 400 (got ${r.status})`)
  r = await admin('POST', checks, { kind: 'insurance', checkedOn: day(0), expiresOn: day(200), fileId: otherOrgDoc }); check(r.status === 400 && r.text.includes('isn\'t in your Files'), `another organisation's document → 400 (got ${r.status})`)
  r = await admin('POST', checks, { kind: 'insurance', checkedOn: day(1), expiresOn: day(200), fileId: insuranceDoc }); check(r.status === 400, `checked tomorrow → 400 (got ${r.status})`)
  r = await admin('POST', checks, { kind: 'insurance', checkedOn: day(0), expiresOn: day(-1), fileId: insuranceDoc }); check(r.status === 400, `runs out before it was checked → 400 (got ${r.status})`)
  r = await admin('POST', checks, { kind: 'life_jackets', checkedOn: day(0), expiresOn: day(180), note: 'Skipper passport 123456789' }); check(r.status === 400 && r.text.includes('ID numbers'), `a note with a passport number → 400 (got ${r.status})`)
  r = await admin('POST', checks, { kind: 'fire_report', checkedOn: day(0), expiresOn: day(180) }); check(r.status === 400, `an unknown kind → 400 (got ${r.status})`)
  r = await admin('POST', checks, { kind: 'boat_registration', checkedOn: day(-10), expiresOn: day(300), fileId: boatDoc }); check(r.status === 200 && r.json?.status === 'valid', `boat registration recorded (got ${r.status})`)
  const boatCheck = r.json?.id
  r = await admin('POST', checks, { kind: 'insurance', checkedOn: day(0), expiresOn: day(12), fileId: insuranceDoc }); check(r.status === 200 && r.json?.status === 'expiring', `insurance running out in 12 days recorded (got ${r.status} ${r.json?.status})`)
  r = await admin('POST', checks, { kind: 'life_jackets', checkedOn: day(0), expiresOn: day(180), note: 'Counted 24 jackets, two child sizes' }); check(r.status === 200, `life jackets checked in person, no document needed (got ${r.status})`)

  console.log('== in date, it publishes; the partner page lists them')
  r = await admin('PATCH', base, { needsLicence: true, requiredChecks: ['boat_registration', 'life_jackets', 'insurance'], status: 'published' })
  check(r.status === 200 && r.json?.status === 'published', `publish with every check in date → 200 (got ${r.status}: ${r.text.slice(0, 160)})`)
  check((await q(`SELECT licence_on_file FROM product WHERE id = $1`, [p.id]))[0].licence_on_file === true, 'licence on file kept in step by the server')
  r = await admin('GET', `/api/host/senchi/partners/${dealId}`)
  check(r.status === 200 && r.json?.checks?.filter(c => c.status !== 'archived').length === 3, `the partner's page lists 3 checks (got ${r.json?.checks?.length})`)

  console.log('== what guests read: each kind\'s own sentence, never the record (#136)')
  const guest = person(H)
  r = await guest('GET', `/api/experiences/${SLUG}`)
  const t = r.json?.trust
  check(r.status === 200 && t?.checks?.length === 3 && t.safety === 'water', `experience trust: 3 checks and the water note (got ${r.status} ${t?.checks?.length} ${t?.safety})`)
  check(t?.checks?.[0]?.line === 'Boat registered with the Ghana Maritime Authority' && t.triedOn === day(-3) && t.licence === 'valid', 'required checks first, the day tried, v1\'s licence valid')
  check(!r.text.includes(boatDoc) && !r.text.includes('Counted 24 jackets') && !r.text.includes(boatCheck ?? 'x'), 'no document id, note or record id')
  r = await guest('GET', `/experiences/${SLUG}`)
  check(r.status === 200 && r.text.includes('Boat registered with the Ghana Maritime Authority') && r.text.includes('On the water') && r.text.includes('EducationalOccupationalCredential') && r.text.includes('"expires"'), `the page shows the checks, the safety note and the credential in JSON-LD (got ${r.status})`)
  r = await guest('GET', '/api/v1/experiences/' + SLUG)
  check(r.status === 200 && r.json?.trust?.checks?.some(c => c.kind === 'life_jackets' && c.text === 'Life jackets for everyone on board, checked in person' && !('note' in c)), `v1 gives the checks as text (got ${r.status})`)
  // Another host's record for the same partner never shows on Senchi's pages (D166: kept by the host)
  otherHost = randomUUID()
  await q(`INSERT INTO organization (id, name, slug, is_host) VALUES ($1, 'Trust check host', $2, true)`, [otherHost, `trust-host-${otherHost.slice(0, 8)}`])
  const otherDeal = randomUUID()
  await q(`INSERT INTO partnership (id, host_organization_id, partner_organization_id) VALUES ($1, $2, $3)`, [otherDeal, otherHost, p.supplier_organization_id])
  await q(`INSERT INTO partner_check (id, organization_id, partnership_id, partner_organization_id, kind, checked_on, expires_on) VALUES ($1, $2, $3, $4, 'gta_licence', current_date, current_date + 900)`, [randomUUID(), otherHost, otherDeal, p.supplier_organization_id])
  r = await guest('GET', '/api/partners/dodi-world')
  check(r.status === 200 && r.json?.checks?.length === 3 && !r.text.includes('Ghana Tourism Authority'), `the partner's public page lists Senchi's 3 checks, not another host's (got ${r.status} ${r.json?.checks?.length})`)
  r = await guest('GET', '/api/themes/lake-day-out')
  const ticket = r.json?.bundle?.find(i => i.product === SLUG)
  check(ticket && ticket.badges?.[0] === 'Registered boat' && ticket.badges.length === 3 && ticket.badges[2].startsWith('Tried ') && ticket.safety === 'water', `the occasion's ticket has its badges and setting (got ${JSON.stringify(ticket?.badges)})`)
  r = await guest('GET', '/api/v1/openapi.json')
  check(r.status === 200 && /^1\.([2-9]|\d\d)\./.test(r.json?.info?.version) && r.text.includes('triedOn'), `the API description is version 1.2 or later and has triedOn (got ${r.status} ${r.json?.info?.version})`)
  r = await guest('GET', '/lake-day-out')
  check(r.status === 200 && r.text.includes('Registered boat') && r.text.includes('On the water'), 'the occasion page shows the badges and the water note')

  console.log('== reminders on Home: a check running out within 30 days (D167)')
  r = await admin('GET', '/api/host/senchi/checks')
  const due = r.json?.items?.find(i => i.kind === 'insurance' && i.partnershipId === dealId)
  check(r.status === 200 && due?.status === 'expiring' && due.products.some(x => x.id === p.id), `insurance running out is listed with the product (got ${r.status})`)

  console.log('== archiving a required check takes the product off sale at once')
  r = await admin('DELETE', `${checks}/${boatCheck}`)
  check(r.status === 200 && r.json?.unpublished?.includes(p.name), `archive the boat registration → the cruise comes off sale (got ${r.status} ${JSON.stringify(r.json?.unpublished)})`)
  check((await q(`SELECT status FROM product WHERE id = $1`, [p.id]))[0].status === 'unpublished', 'the product is unpublished')
  const audit = await q(`SELECT details FROM audit_log WHERE action = 'product.unpublish' AND target_id = $1 ORDER BY created_at DESC LIMIT 1`, [p.id])
  check(audit[0]?.details?.includes('check archived'), 'audited with its reason')
  r = await guest('GET', `/api/experiences/${SLUG}`); check(r.status === 404, `guests no longer see it (got ${r.status})`)
  r = await admin('PATCH', base, { status: 'published' }); check(r.status === 422 && r.text.includes('Boat registration'), `republishing is refused until it is renewed (got ${r.status})`)
} finally {
  if (dealId) await q(`DELETE FROM partner_check WHERE partnership_id = $1`, [dealId])
  if (otherHost) {
    await q(`DELETE FROM partner_check WHERE organization_id = $1`, [otherHost])
    await q(`DELETE FROM partnership WHERE host_organization_id = $1`, [otherHost])
    await q(`DELETE FROM organization WHERE id = $1`, [otherHost])
  }
  for (const fid of fileIds) await q(`DELETE FROM file WHERE id = $1`, [fid])
  if (before) {
    await q(`UPDATE product SET status = $2, needs_licence = $3, licence_on_file = $4, required_checks = $5, rate_in_writing = $6, terms_on_file = $7, tested_on = $8,
             net_rate_pesewas = $9, guest_price_pesewas = $10, rate_is_estimate = $11 WHERE id = $1`,
    [before.id, before.status, before.needs_licence, before.licence_on_file, before.required_checks, before.rate_in_writing, before.terms_on_file, before.tested_on,
      before.net_rate_pesewas, before.guest_price_pesewas, before.rate_is_estimate])
  }
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} trust check(s) failed`)
  process.exit(1)
}
console.log('\nAll trust checks passed')
