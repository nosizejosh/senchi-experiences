#!/usr/bin/env node
/**
 * Scouts (#1102, D441, D442), against a running server:
 *
 * - invited by a sys-admin with the site's own invitation, and only by one;
 * - what a scout is refused: every /api/host, /api/partner and /api/org route
 *   file there is (the lists api-cross-tenant.mjs keeps, so a new route is
 *   tried here too), Better-Auth's own team routes, System and the back
 *   office's pages. The same person as a member gets through, so a refusal
 *   here is the role's doing and not a wrong address;
 * - what they are given: their own areas and prospects, never another scout's,
 *   by list or by id; an owner or a sys-admin isn't a scout;
 * - prospects: the same phone within the setting is one business, also when
 *   two are sent at once; farther apart is two; outside every area and in a
 *   closed one are refused with why; one sent twice is one; an old copy never
 *   writes over a newer one; a visit moves the status and is counted once;
 * - removed, a scout reads nothing at once, and their prospects stay;
 * - no name, number or note in the event log or the server's log.
 *
 * Usage: node scripts/scout-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS,
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD and the catalogue seeds. SERVER_LOG: the
 * server's log to look through. Removes what it made. Refuses
 * NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import pg from 'pg'
import sharp from 'sharp'
import { COVERED, EXEMPT } from './api-cross-tenant-routes.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, person as jar, sleep, waitFor, withTwoStep } from './lib/money-test.mjs'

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
const adminEmail = adminEmails.split(',')[0].trim()
const db = new pg.Client({ connectionString: url })
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const { check, failures } = checker()

const s = randomUUID().slice(0, 8)
const password = `Sc-${s}-Passw0rd!`
// Words nobody else's data has, to look for in the logs
const NAME = `Zongo Kente ${s}`
const PHONE = '+233555010203'
const CONTACT = `Maame Serwaa ${s}`
const NOTE = `Ask for the red gate ${s}`
const people = { ama: `scout-a-${s}@example.com`, kojo: `scout-b-${s}@example.com` }
const users = {}
let areas = []
// Senchi, and a place 60 km away
const HERE = { lat: 6.2036, lng: 0.0893 }
const north = (p, metres) => ({ ...p, lat: p.lat + metres / 111_195 })

async function signIn(who, email, pass) {
  for (let i = 0; i < 4; i++) {
    const r = await who('POST', '/api/auth/sign-in/email', { email, password: pass })
    if (r.status === 200) return
    if (r.status !== 429) throw new Error(`sign-in for ${email} returned ${r.status}`)
    await sleep(11_000)
  }
  throw new Error(`sign-in for ${email} kept returning 429`)
}
/** A route file as a request: its method, and ids that are the right shape */
const asRequest = (file) => {
  const [, path, method] = /^(.*?)(?:\/index)?\.(get|post|put|patch|delete)\.ts$/.exec(file)
  return { method: method.toUpperCase(), path: `/api/${path.replace(/^host\/\[slug\]/, 'host/senchi').replace(/^partner\/\[slug\]/, 'partner/dodi-world').replace(/\[code\]/g, 'SNCH-222222').replace(/\[number\]/g, 'INV-2026-0001').replace(/\[group\]/g, 'host-bookings').replace(/\[[^\]]+\]/g, randomUUID())}${file === 'org/profile.get.ts' || /^org\/(files|activity|application)/.test(file) ? '?slug=senchi' : ''}` }
}
/** No organisation's data behind them, or for anyone holding an id: a scout may ask (EXEMPT says why each is) */
const OPEN = new Set(['org/check-slug.get.ts', 'org/check-email.get.ts', 'org/roles.get.ts', 'org/invitations/[id].get.ts', 'org/invitations/[id]/decline.post.ts', 'org/invitations/[id]/accept.post.ts'])

/** Bodies good enough to get past a route that reads them before it looks at who is asking */
const BODIES = { 'org/host-request.post.ts': { slug: 'senchi' }, 'org/application/index.put.ts': { slug: 'senchi', kind: 'host', businessType: null, registrationNumber: null, about: null, area: null, contactName: null, contactPhone: null, licence: null, licenceFileId: null }, 'org/application/submit.post.ts': { slug: 'senchi', declare: true }, 'org/members/[memberId].patch.ts': { role: 'owner' }, 'org/update.patch.ts': { name: 'Scouted' }, 'org/transfer.post.ts': { newOwnerId: randomUUID() } }

await db.connect()
try {
  const orgs = Object.fromEntries((await q(`SELECT slug, id FROM organization WHERE slug IN ('82brands', 'senchi', 'dodi-world')`)).map(o => [o.slug, o.id]))
  const admin = jar(H)
  await signIn(admin, adminEmail, adminPassword)
  for (const [who, email] of Object.entries(people)) {
    const r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Scout ${who}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    users[who] = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).id
  }
  const [ama, kojo, nobody] = [jar(H), jar(H), jar(H)]
  await signIn(ama, people.ama, password)
  await signIn(kojo, people.kojo, password)

  console.log('== an invitation, by a sys-admin alone')
  let r = await nobody('GET', '/api/admin/scouts'); check(r.status === 401, `signed out: System's scouts → 401 (got ${r.status})`)
  r = await ama('GET', '/api/admin/scouts'); check(r.status === 403, `not a sys-admin → 403 (got ${r.status})`)
  r = await ama('POST', '/api/admin/scouts/people', { email: 'x@example.com' }); check(r.status === 403, `inviting without being one → 403 (got ${r.status})`)
  for (const [who, email] of Object.entries(people)) {
    r = await admin('POST', '/api/admin/scouts/people', { email })
    check(r.status === 200, `${who} is invited (got ${r.status} ${r.json?.statusMessage ?? ''})`)
    const inv = await one(`SELECT id, role FROM invitation WHERE email = $1 AND status = 'pending'`, [email])
    const days = (new Date((await one('SELECT expires_at FROM invitation WHERE id = $1', [inv?.id]))?.expires_at) - Date.now()) / 86_400_000
    check(days > 6 && days < 8, `${who}'s is good for a week (${days.toFixed(1)} days)`)
    check(inv?.role === 'scout', `${who}'s invitation says scout (${inv?.role})`)
    r = await (who === 'ama' ? ama : kojo)('POST', '/api/auth/organization/accept-invitation', { invitationId: inv?.id })
    check(r.status === 200, `${who} accepts it (got ${r.status})`)
  }
  r = await admin('POST', '/api/admin/scouts/people', { email: people.ama }); check(r.status === 409, `inviting a scout again → 409 (got ${r.status})`)
  r = await ama('GET', '/api/scout/me'); check(r.json?.slug === '82brands', `Ama scouts for 82brands (${r.json?.slug})`)
  r = await admin('GET', '/api/scout/me'); check(r.json?.slug === null, 'the owner isn\'t a scout')

  console.log('== what a scout is refused')
  // The role in a host and a partner as well: it opens nothing there either
  for (const org of ['senchi', 'dodi-world']) await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'scout', now())`, [randomUUID(), orgs[org], users.ama])
  const scoutThere = jar(H)
  await signIn(scoutThere, people.ama, password)
  const files = [...COVERED, ...Object.keys(EXEMPT)].filter(f => !OPEN.has(f))
  const wrong = []
  for (const f of files) {
    const { method, path } = asRequest(f)
    // Organisation routes act on the active one, which is 82brands since Ama accepted; some read the body first
    r = await (f.startsWith('org/') ? ama : scoutThere)(method, path, method === 'GET' ? undefined : BODIES[f] ?? {})
    if (r.status !== 403 && r.status !== 401) wrong.push(`${method} ${path} → ${r.status}`)
  }
  check(files.length > 130 && !wrong.length, `every host, partner and organisation route refuses a scout (${files.length} tried${wrong.length ? `; not refused: ${wrong.join(', ')}` : ''})`)
  const auth = [
    ['POST', '/api/auth/organization/set-active', { organizationSlug: '82brands' }], ['GET', '/api/auth/organization/get-full-organization?organizationSlug=82brands'], ['GET', `/api/auth/organization/get-full-organization?organizationId=${orgs.senchi}`],
    ['GET', `/api/auth/organization/list-members?organizationId=${orgs['82brands']}`], ['GET', '/api/auth/organization/list-members?organizationSlug=senchi'],
    // Postgres reads these as the same id (the review of #1102)
    ['GET', `/api/auth/organization/list-members?organizationId=${orgs['82brands'].toUpperCase()}`], ['GET', `/api/auth/organization/get-full-organization?organizationId=${encodeURIComponent(`{${orgs['82brands']}}`)}`], ['POST', '/api/auth/organization/set-active', { organizationId: orgs['82brands'].replaceAll('-', '') }], ['GET', `/api/auth/organization/list-invitations?organizationId=${orgs['82brands']}`],
    ['POST', '/api/auth/organization/invite-member', { email: 'x@example.com', role: 'member', organizationId: orgs['82brands'] }], ['POST', '/api/auth/organization/update-member-role', { memberId: randomUUID(), role: 'owner', organizationId: orgs['82brands'] }]
  ]
  for (const [method, path, body] of auth) {
    r = await scoutThere(method, path, body)
    check(r.status === 403 && !r.text.includes(adminEmail), `${path.split('?')[0].replace('/api/auth', '')} → 403 (got ${r.status})`)
  }
  r = await scoutThere('GET', '/api/auth/organization/list'); check(r.status === 200 && !r.text.includes(adminEmail), 'they may see which organisations they are in, with nobody named')
  r = await scoutThere('GET', '/admin/82brands'); check(r.status === 302 && r.location === '/scout/82brands', `the back office sends them to their screens (${r.status} ${r.location})`)
  for (const p of ['/admin/82brands/settings/members', '/admin/82brands/system/scouts']) { r = await scoutThere('GET', p); check(r.status === 302 || r.status === 404, `${p} isn't drawn for them (${r.status})`) }
  r = await scoutThere('GET', '/admin/senchi'); check(r.status === 404, `a host's back office → 404 (got ${r.status})`)
  r = await scoutThere('GET', '/api/scout/senchi/home'); check(r.status === 403, `scouting for a host → 403 (got ${r.status})`)

  // Routes that read the team themselves: Help for hosts, and a teammate's photo
  await admin('POST', '/api/auth/organization/set-active', { organizationSlug: '82brands' })
  const shot = new FormData()
  shot.append('file', new Blob([await sharp({ create: { width: 300, height: 300, channels: 3, background: '#ad3d14' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'me.jpg')
  const photoOf = async () => (await one(`SELECT image FROM "user" WHERE email = $1`, [adminEmail])).image
  const hadPhoto = await photoOf()
  if (!hadPhoto) await admin.form('/api/profile/photo', shot)
  const own = [['Help for hosts', '/api/manual/catalogue'], ['a teammate\'s photo', await photoOf()]]
  for (const [what, path] of own) { r = await scoutThere('GET', path); check(r.status === 404 || r.status === 403, `${what} is refused (${r.status} ${path?.slice(0, 20)})`) }

  // The control: the same person, the same addresses, as a member
  await q(`UPDATE member SET role = 'member' WHERE user_id = $1 AND organization_id = ANY($2)`, [users.ama, [orgs.senchi, orgs['dodi-world']]])
  const gets = COVERED.filter(f => /^(host|partner)\//.test(f) && f.endsWith('.get.ts') && !/\/\[(?!slug)/.test(f))
  let passed = 0
  for (const f of gets) { const { path } = asRequest(f); if ((await scoutThere('GET', path)).status === 200) passed++ }
  for (const [what, path] of own) { r = await scoutThere('GET', path); check(r.status === 200, `${what} opens for them as a member (${r.status})`) }
  if (!hadPhoto) await admin('DELETE', '/api/profile/photo')
  check(passed >= 15, `as a member the same person reads ${passed} of ${gets.length} of them`)
  await q(`DELETE FROM member WHERE user_id = $1 AND organization_id = ANY($2)`, [users.ama, [orgs.senchi, orgs['dodi-world']]])

  console.log('== who may make a scout, or make one something else')
  const owns = await admin('POST', '/api/auth/organization/invite-member', { email: `x-${s}@example.com`, role: 'scout', organizationId: orgs.senchi })
  check(owns.status === 403, `a scout for a host can't be invited (got ${owns.status})`)
  const kojosRow = (await one('SELECT id FROM member WHERE user_id = $1', [users.kojo])).id
  r = await admin('POST', '/api/auth/organization/update-member-role', { memberId: kojosRow, role: 'member', organizationId: orgs['82brands'] }); check(r.status === 403, `a scout made a member by Better-Auth's route → 403 (got ${r.status})`)
  r = await admin('POST', '/api/org/transfer', { email: people.kojo }); check(r.status === 400 && (await one('SELECT role FROM member WHERE id = $1', [kojosRow])).role === 'scout', `the organisation can't be handed to a scout (got ${r.status})`)

  console.log('== areas are data')
  const area = async (name, pin, radiusMetres) => {
    const res = await admin('POST', '/api/admin/scouts/areas', { name, ...pin, radiusMetres })
    if (res.json?.id) areas.push(res.json.id)
    return res
  }
  r = await ama('POST', '/api/admin/scouts/areas', { name: 'Mine', ...HERE, radiusMetres: 1000 }); check(r.status === 403, `a scout opening an area → 403 (got ${r.status})`)
  r = await area(`Senchi ${s}`, HERE, 3000); check(r.status === 200, `an area is opened (got ${r.status})`)
  const senchi = r.json?.id
  r = await area(`senchi ${s}`, HERE, 3000); check(r.status === 409, `the same name again → 409 (got ${r.status})`)
  r = await area(`Too big ${s}`, HERE, 200_000); check(r.status === 422, `a radius past 100 km → 422 (got ${r.status})`)
  r = await area(`Ada ${s}`, { lat: 5.7833, lng: 0.6333 }, 2000)
  const ada = r.json?.id
  r = await ama('POST', '/api/scout/82brands/prospects', { id: randomUUID(), name: 'Early', category: 'craft', ...HERE }); check(r.status === 409 && r.json?.data?.reason === 'outside', `on no area yet, nothing can be added (${r.status} ${r.json?.data?.reason})`)
  r = await admin('PUT', `/api/admin/scouts/areas/${senchi}/scouts`, { scouts: [users.ama, users.kojo] }); check(r.status === 200, `both are put on Senchi (got ${r.status})`)
  const ownerId = (await one('SELECT id FROM "user" WHERE email = $1', [adminEmail])).id
  r = await admin('PUT', `/api/admin/scouts/areas/${ada}/scouts`, { scouts: [ownerId] }); check(r.status === 422, `someone who isn't a scout can't be put on an area (got ${r.status})`)
  r = await admin('PUT', `/api/admin/scouts/areas/${ada}/scouts`, { scouts: [users.ama] })
  r = await kojo('GET', '/api/scout/82brands/home'); check(r.json?.areas?.length === 1 && r.json.areas[0].id === senchi, `Kojo sees his one area, not Ada (${r.json?.areas?.map(a => a.name)})`)

  console.log('== prospects')
  const add = (who, more = {}) => who('POST', '/api/scout/82brands/prospects', { id: randomUUID(), name: NAME, category: 'craft', ...HERE, contactName: CONTACT, contactPhone: '055 501 0203', note: NOTE, ...more })
  const first = randomUUID()
  r = await nobody('POST', '/api/scout/82brands/prospects', { id: first, name: NAME, category: 'craft', ...HERE }); check(r.status === 401, `signed out → 401 (got ${r.status})`)
  r = await admin('GET', '/api/scout/82brands/home'); check(r.status === 403, `a sys-admin isn't a scout → 403 (got ${r.status})`)
  r = await add(ama, { id: first }); check(r.status === 200 && r.json?.contactPhone === PHONE && r.json.areaId === senchi && r.json.status === 'found', `Ama adds one: ${r.json?.contactPhone}, ${r.json?.status} (${r.status})`)
  r = await add(ama, { id: first }); check(r.status === 200 && r.json?.id === first, `sent twice, it is the same one (${r.status})`)
  check((await one('SELECT count(*)::int AS n FROM field_prospect WHERE scout_id = $1', [users.ama])).n === 1, 'and there is one')
  r = await add(ama, { id: randomUUID(), ...north(HERE, 49) }); check(r.status === 409 && r.json?.data?.prospect === first, `the same phone 49 m away is the one she has (${r.status})`)
  r = await add(kojo, north(HERE, 49)); check(r.status === 409 && r.json?.data?.reason === 'duplicate' && !r.json.data.prospect && !r.text.includes('Zongo') && !r.text.includes('Ama'), `for Kojo too, without saying whose or what (${r.status} ${r.json?.statusMessage})`)
  r = await add(ama, { ...north(HERE, 60), name: 'Second stall' }); check(r.status === 200, `the same phone 60 m away is another place (${r.status})`)
  r = await add(ama, { contactPhone: '024 777 8899', name: 'Next door' }); check(r.status === 200, `another phone at the same pin is another business (${r.status})`)
  const both = await Promise.all([ama, kojo].map(w => add(w, { ...north(HERE, 400), contactPhone: '020 333 4455', contactName: null, note: null, name: 'At once' })))
  check(both.filter(x => x.status === 200).length === 1 && both.some(x => x.status === 409), `two scouts at one gate at once: one gets it (${both.map(x => x.status)})`)
  r = await add(ama, { contactPhone: '12345' }); check(r.status === 422, `a number that isn't one → 422 (got ${r.status})`)
  r = await add(ama, { ...north(HERE, 20_000), contactPhone: null }); check(r.status === 409 && r.json?.data?.reason === 'outside', `outside every area (${r.status} ${r.json?.data?.reason})`)
  r = await admin('PATCH', `/api/admin/scouts/areas/${ada}`, { open: false })
  r = await add(ama, { lat: 5.7833, lng: 0.6333, contactPhone: null }); check(r.status === 409 && r.json?.data?.reason === 'area_closed', `in a closed area (${r.status} ${r.json?.data?.reason})`)

  console.log('== the distance is a setting')
  const rules = (await admin('GET', '/api/admin/rules/scouts')).json
  const save = (settings, basedOn) => admin('PUT', '/api/admin/rules/scouts', { settings, reason: 'scout-check', basedOn })
  r = await save({ ...rules.settings, duplicateMetres: 100 }, rules.updatedAt); check(r.status === 403, `without two-step sign-in → 403 (got ${r.status})`)
  await withTwoStep(db, adminEmail, async () => {
    r = await save({ ...rules.settings, duplicateMetres: 5000 }, rules.updatedAt); check(r.status === 422, `past its bounds → 422 (got ${r.status})`)
    r = await save({ ...rules.settings, duplicateMetres: 100 }, rules.updatedAt); check(r.status === 200, `100 m is saved (got ${r.status})`)
    const saved = r.json?.updatedAt
    r = await add(ama, { ...north(HERE, -80), name: 'Third stall' }); check(r.status === 409, `now 80 m away is the same business (${r.status})`)
    r = await save(rules.settings, saved); check(r.status === 200, 'and it is put back')
    // The save emptied the settings' cache: a phone sending ten at once, the first of them slow, must not wait for connections it is itself holding
    const slow = new pg.Client({ connectionString: url })
    await slow.connect()
    await slow.query('BEGIN')
    await slow.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`field_scout:${users.kojo}`])
    const from = Date.now()
    const many = Promise.all(Array.from({ length: 10 }, (_, i) => add(kojo, { name: `Many ${i}`, contactPhone: null, contactName: null, note: null, ...north(HERE, 700 + i) })))
    await waitFor(async () => (await one(`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`)).n, n => n >= 4, { ceilingMs: 3000, everyMs: 50 })
    await slow.query('COMMIT')
    await slow.end()
    const went = await many
    check(went.every(x => x.status === 200) && Date.now() - from < 5000, `ten at once behind a slow one go through in ${Date.now() - from} ms (${went.map(x => x.status)})`)
  })

  console.log('== changes and visits')
  r = await kojo('GET', `/api/scout/82brands/prospects/${first}`); check(r.status === 404, `Kojo opening Ama's by its id → 404 (got ${r.status})`)
  r = await kojo('PATCH', `/api/scout/82brands/prospects/${first}`, { version: 1, name: 'His now' }); check(r.status === 404, `changing it → 404 (got ${r.status})`)
  r = await kojo('POST', `/api/scout/82brands/prospects/${first}/visits`, { id: randomUUID(), outcome: 'met' }); check(r.status === 404, `visiting it → 404 (got ${r.status})`)
  r = await add(kojo, { id: first }); check(r.status === 409 && !r.text.includes(CONTACT), `sending its id as his own gives nothing away (${r.status})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${first}`, { version: 1, name: `${NAME} weavers` }); check(r.status === 200 && r.json?.version === 2, `Ama changes the name (version ${r.json?.version})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${first}`, { version: 1, note: 'From an old copy' }); check(r.status === 409 && r.json?.data?.reason === 'changed' && r.json.data.now?.name === `${NAME} weavers`, `an old copy is refused with what it is now (${r.status})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${first}`, { version: 2, ...north(HERE, 60) }); check(r.status === 409 && r.json?.data?.reason === 'duplicate', `moving it onto her second stall → 409 (got ${r.status})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${first}`, { version: 2, status: 'agreed' }); check(r.status === 400, `the status isn't hers to type (got ${r.status})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${first}`, { version: 1, name: `${NAME} weavers` }); check(r.status === 200 && r.json?.version === 2, `the same change sent again, its answer lost, isn't a conflict (${r.status}, version ${r.json?.version})`)
  const next = (await ama('GET', '/api/scout/82brands/home')).json.prospects.find(p => p.name === 'Next door')
  r = await ama('PATCH', `/api/scout/82brands/prospects/${next.id}`, { version: next.version, contactPhone: PHONE }); check(r.status === 409 && r.json?.data?.prospect === first, `giving a neighbour her first one's phone → 409 (got ${r.status})`)
  await admin('PATCH', `/api/admin/scouts/areas/${senchi}`, { open: false })
  r = await ama('PATCH', `/api/scout/82brands/prospects/${next.id}`, { version: next.version, ...north(HERE, 1500) }); check(r.status === 200 && r.json?.areaId === senchi, `a pin is put right in an area closed since (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${next.id}`, { version: next.version + 1, ...north(HERE, 9000) }); check(r.status === 409, `but not taken out of it (${r.status})`)
  await admin('PATCH', `/api/admin/scouts/areas/${senchi}`, { open: true })
  const visit = randomUUID()
  const hour = h => new Date(Date.now() - h * 3_600_000).toISOString()
  r = await ama('POST', `/api/scout/82brands/prospects/${first}/visits`, { id: visit, outcome: 'agreed', note: NOTE, visitedAt: hour(1) }); check(r.json?.status === 'agreed' && r.json.visits.length === 1, `a visit: they want to join (${r.json?.status})`)
  r = await ama('POST', `/api/scout/82brands/prospects/${first}/visits`, { id: visit, outcome: 'agreed', visitedAt: hour(1) }); check(r.status === 200 && r.json?.visits.length === 1, `sent twice, it counts once (${r.json?.visits?.length})`)
  r = await ama('POST', `/api/scout/82brands/prospects/${first}/visits`, { id: randomUUID(), outcome: 'declined', visitedAt: hour(30) }); check(r.json?.status === 'agreed' && r.json.visits.length === 2 && r.json.visits[1].outcome === 'declined', 'one made before it and sent late is kept in its place, and the newer answer stands')
  await ama('POST', `/api/scout/82brands/prospects/${next.id}/visits`, { id: randomUUID(), outcome: 'away', visitedAt: hour(1) })
  r = await ama('POST', `/api/scout/82brands/prospects/${next.id}/visits`, { id: randomUUID(), outcome: 'agreed', visitedAt: hour(40) }); check(r.json?.status === 'agreed', `a yes sent late isn't lost to a newer "nobody there" (${r.json?.status})`)
  r = await kojo('GET', '/api/scout/82brands/home'); check(!r.text.includes(NAME) && !r.text.includes(CONTACT) && r.json.prospects.every(p => /^(At once|Many \d)$/.test(p.name)), 'Kojo\'s list holds nothing of Ama\'s')
  r = await admin('GET', '/api/admin/scouts'); check(r.json?.prospects?.some(p => p.id === first && p.visits.length === 2 && p.visits[0].note === NOTE && p.note === NOTE && p.contactPhone === PHONE && p.scout === 'Scout ama'), 'System → Scouts shows it, with its visits and whose it is')

  console.log('== the team\'s own pages')
  await admin('POST', '/api/auth/organization/set-active', { organizationSlug: '82brands' })
  r = await admin('GET', '/api/org/members'); check(r.status === 200 && r.text.includes(adminEmail) && !r.text.includes(people.ama), `Settings → Members lists the team, not its scouts (${r.status})`)
  const amasRow = (await one('SELECT id FROM member WHERE user_id = $1 AND organization_id = $2', [users.ama, orgs['82brands']])).id
  r = await admin('PATCH', `/api/org/members/${amasRow}`, { role: 'member' }); check(r.status === 409, `and a scout can't be made a member there by a slip (got ${r.status})`)

  console.log('== taken off')
  r = await admin('DELETE', `/api/admin/scouts/people/${ownerId}`); check(r.status === 404, `an owner can't be removed from here (got ${r.status})`)
  r = await admin('DELETE', `/api/admin/scouts/people/${users.ama}`); check(r.status === 200, `Ama is taken off (got ${r.status})`)
  r = await ama('GET', '/api/scout/82brands/home'); check(r.status === 403, `she reads nothing from that moment (got ${r.status})`)
  r = await admin('GET', '/api/admin/scouts'); check(r.json?.prospects?.some(p => p.id === first) && !r.json.scouts.some(x => x.id === users.ama), 'her prospects stay')

  await admin('POST', '/api/admin/scouts/people', { email: people.kojo }) // 409: he is one already
  await q('INSERT INTO field_area_scout (area_id, organization_id, user_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [senchi, orgs['82brands'], users.ama])
  await admin('POST', '/api/admin/scouts/people', { email: people.ama })
  await ama('POST', '/api/auth/organization/accept-invitation', { invitationId: (await one(`SELECT id FROM invitation WHERE email = $1 AND status = 'pending'`, [people.ama]))?.id })
  r = await ama('GET', '/api/scout/82brands/home'); check(r.status === 200 && r.json.areas.length === 0 && r.json.prospects.length > 0, `invited again, she starts on no area, with what she found (${r.json?.areas?.length} areas, ${r.json?.prospects?.length} prospects)`)

  console.log('== nothing about anyone in the logs')
  const said = JSON.stringify([await q(`SELECT * FROM activity_event WHERE action LIKE 'prospect.%' OR action LIKE 'field_area.%'`), await q(`SELECT * FROM audit_log WHERE created_at > now() - interval '1 hour'`)])
  check(said.includes('prospect.added') && said.includes('prospect.visited') && said.includes('field_area.closed'), 'what happened is in the event log')
  const words = [NAME, CONTACT, NOTE, PHONE, PHONE.slice(4), '0555010203', String(HERE.lat)]
  check(!words.some(w => said.includes(w)), `without a name, number, note or pin (${words.filter(w => said.includes(w))})`)
  if (process.env.SERVER_LOG) {
    if (!existsSync(process.env.SERVER_LOG)) throw new Error(`no server log at ${process.env.SERVER_LOG}`)
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(log.length > 0 && !words.some(w => log.includes(w)) && !log.includes(people.ama), 'nor in the server\'s')
  }
}
finally {
  const ids = Object.values(users)
  await q(`DELETE FROM field_prospect WHERE area_id = ANY($1)`, [areas]).catch(() => {})
  await q(`DELETE FROM field_area WHERE id = ANY($1)`, [areas]).catch(() => {})
  await q(`DELETE FROM invitation WHERE email = ANY($1)`, [Object.values(people)]).catch(() => {})
  await q(`DELETE FROM "user" WHERE id = ANY($1)`, [ids]).catch(e => console.error(e.message))
  await db.end()
}
console.log(failures.length ? `\n${failures.length} scout checks FAILED:\n- ${failures.join('\n- ')}` : '\nAll scout checks passed')
process.exit(failures.length ? 1 : 0)
