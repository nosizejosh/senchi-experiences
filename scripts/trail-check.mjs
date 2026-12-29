#!/usr/bin/env node
/**
 * The treasure trail's routes and Look around's (#128, #137, D306, D308),
 * against a running server and its database, on the seeded test walk. Puts it
 * back as it was.
 *
 * - a partner writes and saves a draft; guests keep seeing the published one
 * - a partner can't publish, or touch another partner's product
 * - members look but don't save; a stranger and a signed-out person get nothing
 * - two people saving the same version: the second is refused, not lost
 * - what's wrong with a treasure is said; nothing half-checked is kept
 * - the host publishes only what it looked at, with nothing blocking, once someone walked it
 * - the draft shows with ?preview=1 to the host's and partner's people only
 * - taken down, or its product unpublished: the page, API and sitemap drop it
 * - settings reach the phone and bound the editor; every save and publish is audited
 *
 *   node scripts/trail-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD and the seeds. Refuses NODE_ENV=production.
 */
import { randomBytes, randomUUID } from 'node:crypto'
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
const SLUG = 'test-gorge-walk'
const PARTNER = 'test-gorge-guides'
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const q = async (sql, params) => (await db.query(sql, params)).rows
const guest = person(H)
const admin = person(H)
const made = []
let before = null
let p = null

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  ;[p] = await q(`SELECT p.id, p.status, p.scenes, p.organization_id, p.supplier_organization_id FROM product p WHERE p.slug = $1`, [SLUG])
  if (!p) throw new Error(`${SLUG} is missing: run scripts/seed-catalogue.mjs first`)
  ;[before] = await q(`SELECT * FROM trail WHERE product_id = $1`, [p.id])
  const [other] = await q(`SELECT id FROM product WHERE slug = 'dodi-island-cruise'`)

  /** Someone with a role in an organisation, made for this check and removed after */
  const someone = async (org, role) => {
    const email = `trail-${role ?? 'none'}-${randomBytes(4).toString('hex')}@example.com`
    const password = `Tr-${randomBytes(9).toString('base64url')}1!`
    const u = await admin('POST', '/api/auth/admin/create-user', { email, password, name: 'Trail Check' })
    const id = u.json?.user?.id
    if (!id) throw new Error(`could not make ${email}: ${u.status}`)
    made.push(id)
    await q(`UPDATE "user" SET email_verified = true WHERE id = $1`, [id])
    if (role) await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), org, id, role])
    const them = person(H)
    const s = await them('POST', '/api/auth/sign-in/email', { email, password })
    if (s.status !== 200) throw new Error(`sign-in returned ${s.status}`)
    return them
  }
  const guide = await someone(p.supplier_organization_id, 'owner')
  const helper = await someone(p.supplier_organization_id, 'member')
  await new Promise(done => setTimeout(done, 11_000)) // the sign-in rate limit (#126)
  const hostStaff = await someone(p.organization_id, 'member')

  const mine = `/api/partner/${PARTNER}/trails/${p.id}`
  const host = `/api/host/senchi/trails/${p.id}`

  console.log('== guests: the published trail, whole, with the phone\'s rules')
  r = await guest('GET', `/api/trails/${SLUG}`)
  const live = r.json
  check(r.status === 200 && live.treasures.length === 10 && live.draft === false && live.rules.found === 25 && live.rules.water === 30, `10 treasures, opens within 25 m (got ${r.status})`)
  check(!/organi[sz]ation|version|publishedBy|updatedBy|netRate/i.test(r.text), 'nothing about the record or who wrote it')
  // The axe and Lighthouse gates find the trail's page from this list: without it they'd skip it unseen (#386)
  r = await guest('GET', '/api/experiences'); check(r.json?.find(x => x.slug === SLUG)?.trail === true, 'the list of experiences says it has a trail')
  r = await guest('GET', '/api/trails/dodi-island-cruise'); check(r.status === 404, `a product with no trail → 404 (got ${r.status})`)
  r = await guest('GET', `/sitemap.xml`); check(r.text.includes(`/trail/${SLUG}`), 'the sitemap lists it')

  console.log('== who may write')
  for (const [m, path, body] of [['GET', mine], ['PUT', mine, {}], ['GET', host], ['PUT', host, {}], ['POST', `${host}/publish`, {}], ['GET', `/api/partner/${PARTNER}/trails`]]) {
    r = await guest(m, path, body); check(r.status === 401, `${m} ${path.replace(p.id, '…')} signed out → 401 (got ${r.status})`)
  }
  r = await guide('GET', `/api/partner/${PARTNER}/trails`); check(r.status === 200 && r.json.products.some(x => x.id === p.id && x.live && !x.changed), `the partner's list shows the walk, live (got ${r.status})`)
  r = await guide('GET', mine)
  const read = r.json
  check(r.status === 200 && read.canEdit && !read.canPublish, `the partner's owner may write, not publish (got ${r.status})`)
  r = await helper('GET', mine); check(r.status === 200 && !r.json.canEdit, `a partner's member looks (got ${r.status})`)
  r = await helper('PUT', mine, { trail: read.draft, version: read.version }); check(r.status === 403, `and can't save → 403 (got ${r.status})`)
  r = await hostStaff('PUT', host, { trail: read.draft, version: read.version }); check(r.status === 403, `nor can a host's member → 403 (got ${r.status})`)
  r = await hostStaff('POST', `${host}/publish`, { on: false, version: read.version }); check(r.status === 403, `or take it down → 403 (got ${r.status})`)
  r = await guide('GET', host); check(r.status === 403, `the partner under the host's address → 403 (got ${r.status})`)
  r = await guide('POST', `${host}/publish`, { on: true, version: read.version, walked: true }); check(r.status === 403, `the partner publishing under the host's address → 403 (got ${r.status})`)
  r = await guide('GET', `/api/partner/${PARTNER}/trails/${other.id}`); check(r.status === 404, `another partner's product → 404 (got ${r.status})`)
  r = await guide('PUT', `/api/partner/${PARTNER}/trails/${other.id}`, { trail: read.draft, version: 0 }); check(r.status === 404, `writing a trail on it → 404 (got ${r.status})`)
  r = await guide('GET', `/api/partner/${PARTNER}/trails/not-an-id`); check(r.status === 404, `not an id → 404 (got ${r.status})`)

  console.log('== a treasure that isn\'t right is refused, in words')
  const bad = async (change, words) => {
    const t = structuredClone(read.draft)
    change(t)
    const x = await guide('PUT', mine, { trail: t, version: read.version })
    check(x.status === 422 && x.text.includes(words), `"${words}" (got ${x.status})`)
  }
  await bad((t) => { t.treasures[1].story = 'Too short' }, 'Treasure 2: write 20 to 600 characters')
  await bad((t) => { t.treasures[0].photo.src = 'http://example.com/a.jpg' }, 'Treasure 1: use a full https:// link')
  await bad((t) => { t.treasures[2].audio = 'javascript:alert(1)//a.mp3' }, 'Treasure 3: the recording must be an https:// link')
  await bad((t) => { t.treasures[3].lat = '6.2' }, 'Treasure 4: put it on the map')
  await bad((t) => { t.treasures[4].closes = '10:00' }, 'Treasure 5: give both opening times')
  await bad((t) => { t.treasures[1].id = t.treasures[0].id }, 'Treasure 2 needs its own id')
  await bad((t) => { for (let i = 0; i < 3; i++) t.treasures.push({ ...t.treasures[0], id: `extra0${i}` }) }, 'Up to 12 treasures')

  console.log('== a draft stays a draft')
  const draft = structuredClone(read.draft)
  draft.treasures[0].name = 'Only in the draft'
  draft.treasures[0].evil = '<script>'
  r = await guide('PUT', mine, { trail: draft, version: read.version }); check(r.status === 200 && r.json.version === read.version + 1, `the partner saves (got ${r.status})`)
  const v = r.json.version
  r = await guide('PUT', mine, { trail: read.draft, version: read.version }); check(r.status === 409 && r.text.includes('Someone saved this trail'), `a second save of the same version → 409 (got ${r.status})`)
  check(!('evil' in (await q(`SELECT draft FROM trail WHERE product_id = $1`, [p.id]))[0].draft.treasures[0]), 'a field nobody knows is dropped')
  r = await guest('GET', `/api/trails/${SLUG}`); check(!r.text.includes('Only in the draft'), 'guests still see the published one')
  r = await guest('GET', `/api/trails/${SLUG}?preview=1`); check(r.status === 200 && !r.text.includes('Only in the draft'), 'a guest asking for the preview gets the published one')
  for (const [who, them] of [['the partner', guide], ['the host\'s staff', hostStaff], ['a sys-admin', admin]]) {
    r = await them('GET', `/api/trails/${SLUG}?preview=1`); check(r.status === 200 && r.json.draft === true && r.text.includes('Only in the draft'), `${who} previews the draft (got ${r.status})`)
  }

  console.log('== the host publishes')
  r = await admin('GET', host); check(r.json.changed && r.json.live?.count === 10 && !r.json.blockers.length, 'the host sees the draft differs from what guests see')
  r = await admin('POST', `${host}/publish`, { on: true, version: v }); check(r.status === 422 && r.text.includes('walk it with a phone'), `not until someone has walked it → 422 (got ${r.status})`)
  r = await admin('POST', `${host}/publish`, { on: true, version: v - 1, walked: true }); check(r.status === 409, `not a version it hasn't seen → 409 (got ${r.status})`)
  await q(`UPDATE product SET lat = 5.6, lng = -0.2 WHERE id = $1`, [p.id])
  r = await admin('POST', `${host}/publish`, { on: true, version: v, walked: true }); check(r.status === 422 && /km from the meeting place/.test(r.text), `not with a treasure 70 km from the meeting place → 422 (got ${r.status})`)
  await q(`UPDATE product SET lat = 6.24, lng = 0.095 WHERE id = $1`, [p.id])
  r = await admin('POST', `${host}/publish`, { on: true, version: v, walked: true }); check(r.status === 200, `published (got ${r.status})`)
  r = await guest('GET', `/api/trails/${SLUG}`); check(r.text.includes('Only in the draft'), 'guests see it at once')
  const now = (await admin('GET', host)).json.version
  r = await admin('POST', `${host}/publish`, { on: false, version: now }); check(r.status === 200, `taken down (got ${r.status})`)
  r = await guest('GET', `/api/trails/${SLUG}`); check(r.status === 404, `the API → 404 (got ${r.status})`)
  r = await guest('GET', `/trail/${SLUG}`); check(r.status === 404, `its page → 404 (got ${r.status})`)
  r = await guest('GET', `/api/experiences/${SLUG}`); check(r.status === 200 && r.json.trail === null, 'the experience page no longer links to it')
  r = await guest('GET', `/sitemap.xml`); check(!r.text.includes(`/trail/${SLUG}`), 'nor does the sitemap')
  r = await guest('GET', '/api/experiences'); check(r.json?.find(x => x.slug === SLUG)?.trail === false, 'nor the list')
  r = await admin('POST', `${host}/publish`, { on: true, version: now + 1, walked: true }); check(r.status === 200, `and back up (got ${r.status})`)
  await q(`UPDATE product SET status = 'unpublished' WHERE id = $1`, [p.id])
  r = await guest('GET', `/api/trails/${SLUG}`); check(r.status === 404, `its product off sale, the trail goes too → 404 (got ${r.status})`)
  await q(`UPDATE product SET status = 'published' WHERE id = $1`, [p.id])
  const audit = await q(`SELECT action, count(*)::int AS n FROM audit_log WHERE target_id = $1 AND action LIKE 'trail.%' GROUP BY action`, [p.id])
  const n = Object.fromEntries(audit.map(a => [a.action, a.n]))
  check(n['trail.save'] >= 1 && n['trail.publish'] >= 2 && n['trail.unpublish'] >= 1, `every save and publish is in the audit log (${JSON.stringify(n)})`)

  console.log('== settings reach the phone and bound the editor')
  const [was] = await q(`SELECT value, updated_at FROM platform_setting WHERE key = 'rules.trails'`)
  const rules = (await guest('GET', `/api/trails/${SLUG}`)).json.rules
  await q(`INSERT INTO platform_setting (key, value) VALUES ('rules.trails', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify({ foundMetres: 41, boatMetres: 333, seeMetres: 401, waterMetres: 42, walkKmh: 3, clipSeconds: 12, maxTreasures: 9 })])
  await new Promise(done => setTimeout(done, 16_000)) // each process keeps settings 15 seconds
  r = await guest('GET', `/api/trails/${SLUG}`)
  check(JSON.stringify(r.json.rules) === JSON.stringify({ ...rules, found: 41, see: 401, water: 42, walkKmh: 3, clipSeconds: 12 }), `the phone gets the saved ones (${JSON.stringify(r.json.rules)})`)
  const held = (await guide('GET', mine)).json
  r = await guide('PUT', mine, { trail: held.draft, version: held.version }); check(r.status === 422 && r.text.includes('Up to 9 treasures'), `the editor holds to them (got ${r.status})`)
  if (was) await q(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.trails'`, [JSON.stringify(was.value)])
  else await q(`DELETE FROM platform_setting WHERE key = 'rules.trails'`)

  console.log('== Look around: what the back office takes, and what guests get (#137)')
  const product = `/api/host/senchi/products/${p.id}`
  const place = { name: 'The top deck', src: 'https://images.unsplash.com/photo-1', alt: 'Chairs under a canopy', spread: 360 }
  r = await admin('PATCH', product, { scenes: [{ ...place, spread: 300 }] }); check(r.status === 400 && r.text.includes('choose what kind of photo'), `an unknown kind → 400 (got ${r.status})`)
  r = await admin('PATCH', product, { scenes: [{ ...place, src: 'http://example.com/a.jpg' }] }); check(r.status === 400, `a link that isn't https → 400 (got ${r.status})`)
  r = await admin('PATCH', product, { scenes: [place] }); check(r.status === 200, `one 360 photo saved (got ${r.status}: ${r.text.slice(0, 120)})`)
  r = await guest('GET', `/experiences/${SLUG}`); check(r.text.includes('360°') && r.text.includes('The top deck'), 'the page says 360° and names it')
  r = await admin('PATCH', product, { name: 'Guided gorge walk' }); check((await q(`SELECT scenes FROM product WHERE id = $1`, [p.id]))[0].scenes.length === 1, 'saving something else leaves it alone')
}
catch (e) {
  check(false, `stopped: ${e.message}`)
}
finally {
  if (p) await q(`UPDATE product SET scenes = $2, status = $3, lat = 6.24, lng = 0.095 WHERE id = $1`, [p.id, JSON.stringify(p.scenes), p.status])
  if (before) await q(`UPDATE trail SET draft = $2, live = $3, version = $4, published_at = $5, published_by = $6, updated_by = $7 WHERE id = $1`, [before.id, JSON.stringify(before.draft), JSON.stringify(before.live), before.version, before.published_at, before.published_by, before.updated_by])
  for (const id of made) await q(`DELETE FROM "user" WHERE id = $1`, [id]).catch(() => {})
  await db.end()
}
if (failures.length) {
  console.error(`${failures.length} trail checks failed`)
  process.exit(1)
}
console.log('All trail checks passed')
