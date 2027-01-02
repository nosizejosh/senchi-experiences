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
 * - a pack: what is missing refuses it, each photo kept once and as a picture
 *   drawn again, nothing changed once sent, no answer for payout details, and
 *   what it needs is a setting;
 * - prospects: the same phone within the setting is one business, also when
 *   two are sent at once; farther apart is two; outside every area and in a
 *   closed one are refused with why; one sent twice is one; an answer changed meanwhile
 *   is never written over; a visit moves the status and is counted once;
 * - cleared for good, copies included: by a sys-admin with two-step sign-in
 *   when the business asks, and by the nightly job when its months are up,
 *   the ones in force when we first had it (#1139);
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
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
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
const TAKER = `Efua Photographs ${s}`
const GATE = `The blue door ${s}`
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
  return { method: method.toUpperCase(), path: `/api/${path.replace(/^host\/\[slug\]/, 'host/senchi').replace(/^partner\/\[slug\]/, 'partner/dodi-world').replace(/\[code\]/g, 'SNCH-222222').replace(/\[number\]/g, 'INV-2026-0001').replace(/\[group\]/g, 'host-bookings').replace(/\[[^\]]+\]/g, randomUUID())}${file === 'org/profile.get.ts' || /^org\/(files|activity|application|vehicles)/.test(file) ? '?slug=senchi' : ''}` }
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

  r = await kojo('GET', '/api/scout/82brands/home'); check(r.json?.help?.includes('In the field') && !/Open an area|two-step|href=/i.test(r.json.help), 'and his own part of the manual, with nothing written for anyone else and no link into it')
  r = await kojo('GET', '/api/manual/scouts'); check(r.status === 404, `the manual itself stays closed to him (got ${r.status})`)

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
  r = await kojo('PATCH', `/api/scout/82brands/prospects/${first}`, { change: { name: 'His now' }, was: { name: NAME } }); check(r.status === 404, `changing it → 404 (got ${r.status})`)
  r = await kojo('POST', `/api/scout/82brands/prospects/${first}/visits`, { id: randomUUID(), outcome: 'met' }); check(r.status === 404, `visiting it → 404 (got ${r.status})`)
  r = await add(kojo, { id: first }); check(r.status === 409 && !r.text.includes(CONTACT), `sending its id as his own gives nothing away (${r.status})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${first}`, { change: { name: `${NAME} weavers` }, was: { name: NAME } }); check(r.status === 200 && r.json?.name === `${NAME} weavers`, `Ama changes the name (${r.status})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${first}`, { change: { name: 'From an old copy' }, was: { name: NAME } }); check(r.status === 409 && r.json?.data?.reason === 'changed' && r.json.data.now?.name === `${NAME} weavers`, `a name changed from an old copy is refused with what it is now (${r.status})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${first}`, { change: { contactName: `${CONTACT} Osei` }, was: { contactName: CONTACT } }); check(r.status === 200, `another answer changed from that same old copy is no clash (${r.status})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${first}`, { change: north(HERE, 60), was: HERE }); check(r.status === 409 && r.json?.data?.reason === 'duplicate', `moving it onto her second stall → 409 (got ${r.status})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${first}`, { change: { status: 'agreed' }, was: { status: 'found' } }); check(r.status === 400, `the status isn't hers to type (got ${r.status})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${first}`, { change: { name: `${NAME} weavers` }, was: { name: NAME } }); check(r.status === 200, `the same change sent again, its answer lost, isn't a clash (${r.status})`)
  const next = (await ama('GET', '/api/scout/82brands/home')).json.prospects.find(p => p.name === 'Next door')
  r = await ama('PATCH', `/api/scout/82brands/prospects/${next.id}`, { change: { contactPhone: PHONE }, was: { contactPhone: next.contactPhone } }); check(r.status === 409 && r.json?.data?.prospect === first, `giving a neighbour her first one's phone → 409 (got ${r.status})`)
  await admin('PATCH', `/api/admin/scouts/areas/${senchi}`, { open: false })
  r = await ama('PATCH', `/api/scout/82brands/prospects/${next.id}`, { change: north(HERE, 1500), was: { lat: next.lat, lng: next.lng } }); check(r.status === 200 && r.json?.areaId === senchi, `a pin is put right in an area closed since (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await ama('PATCH', `/api/scout/82brands/prospects/${next.id}`, { change: north(HERE, 9000), was: north(HERE, 1500) }); check(r.status === 409, `but not taken out of it (${r.status})`)
  await admin('PATCH', `/api/admin/scouts/areas/${senchi}`, { open: true })
  const visit = randomUUID()
  const hour = h => new Date(Date.now() - h * 3_600_000).toISOString()
  r = await ama('POST', `/api/scout/82brands/prospects/${first}/visits`, { id: visit, outcome: 'agreed', note: NOTE, visitedAt: hour(1) }); check(r.json?.status === 'agreed' && r.json.visits.length === 1, `a visit: they want to join (${r.json?.status})`)
  r = await ama('POST', `/api/scout/82brands/prospects/${first}/visits`, { id: visit, outcome: 'agreed', visitedAt: hour(1) }); check(r.status === 200 && r.json?.visits.length === 1, `sent twice, it counts once (${r.json?.visits?.length})`)
  r = await ama('POST', `/api/scout/82brands/prospects/${first}/visits`, { id: randomUUID(), outcome: 'declined', visitedAt: hour(30) }); check(r.json?.status === 'agreed' && r.json.visits.length === 2 && r.json.visits[1].outcome === 'declined', 'one made before it and sent late is kept in its place, and the newer answer stands')
  await ama('POST', `/api/scout/82brands/prospects/${next.id}/visits`, { id: randomUUID(), outcome: 'away', visitedAt: hour(1) })
  r = await ama('POST', `/api/scout/82brands/prospects/${next.id}/visits`, { id: randomUUID(), outcome: 'agreed', visitedAt: hour(40) }); check(r.json?.status === 'agreed', `a yes sent late isn't lost to a newer "nobody there" (${r.json?.status})`)
  r = await kojo('GET', '/api/scout/82brands/home'); check(!r.text.includes(NAME) && !r.text.includes(CONTACT) && r.json.prospects.every(p => /^(At once|Many \d)$/.test(p.name)), 'Kojo\'s list holds nothing of Ama\'s')
  r = await admin('GET', '/api/admin/scouts'); check(r.json?.prospects?.some(p => p.id === first && p.visits.length === 2 && p.visits[0].note === NOTE && p.note === NOTE && p.hasContact && p.scout === 'Scout ama'), 'System → Scouts shows it, with its visits and whose it is')
  check(!r.text.includes(PHONE) && !r.text.includes(CONTACT), 'and that there is a contact, not who: that is a tap of its own, written down (#1109, scripts/atlas-check.mjs)')

  console.log('== the pack')
  const PACK = `/api/scout/82brands/prospects/${first}/pack`
  const PHOTOS = `/api/scout/82brands/prospects/${first}/photos`
  /** A picture with the place it was taken hidden in it, as a phone's has */
  const picture = await sharp({ create: { width: 2600, height: 1950, channels: 3, background: '#7a9e4a' } }).withExif({ IFD0: { Copyright: TAKER }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '6/1 12/1 13/1' } }).jpeg().toBuffer()
  const upload = async (who, about, bytes = picture) => {
    const form = new FormData()
    for (const [k, v] of Object.entries({ id: randomUUID(), kind: 'photo', ...about })) if (v != null) form.set(k, v)
    form.set('photo', new Blob([bytes], { type: 'image/jpeg' }), 'gate.jpg')
    const res = await fetch(H + PHOTOS, { method: 'POST', headers: { origin: H, cookie: who.cookies() }, body: form })
    return { status: res.status, json: await res.json().catch(() => null) }
  }
  const fill = { kind: 'experience', bookingMode: 'on_request', outing: 'neither', rates: [{ label: 'Adult', pesewas: 15050, basis: 'per_person' }], included: ['A loom each', 'A strip to take home'], days: [5, 1, 5], places: 8, noticeHours: 24, meeting: HERE, meetingNote: GATE }
  const none = { kind: null, bookingMode: null, outing: null, rates: [], included: [], days: [], places: null, noticeHours: null, meeting: null, meetingNote: null }
  r = await ama('POST', `${PACK}/send`); check(r.status === 422 && r.json?.data?.missing?.length === 7, `an empty pack isn't sent, and says what is missing (${r.status} ${r.json?.data?.missing})`)
  r = await kojo('PATCH', PACK, { change: { places: 1 }, was: {} }); check(r.status === 404, `Kojo filling Ama's → 404 (got ${r.status})`)
  r = await ama('PATCH', PACK, { change: { payout: 'MoMo 0244' }, was: {} }); check(r.status === 400, `there is no answer for how to pay them (got ${r.status})`)
  r = await ama('PATCH', PACK, { change: { kind: 'boat' }, was: { kind: null } }); check(r.status === 422, `a kind the catalogue doesn't have → 422 (got ${r.status})`)
  r = await ama('PATCH', PACK, { change: { rates: [{ label: 'Adult', pesewas: 150.5, basis: 'per_person' }] }, was: { rates: [] } }); check(r.status === 422, `a price that isn't whole pesewas → 422 (got ${r.status})`)
  const { rates, ...rest } = fill
  r = await ama('PATCH', PACK, { change: rest, was: none }); check(r.status === 200 && r.json?.pack?.places === 8 && String(r.json.pack.days) === '1,5', `Ama fills it in (${r.status}, days ${r.json?.pack?.days})`)
  r = await ama('POST', `${PACK}/send`); check(r.status === 422 && String(r.json?.data?.missing) === 'rates,photos', `still missing: rates and photos (${r.json?.data?.missing})`)
  r = await ama('PATCH', PACK, { change: { rates }, was: { rates: [] } }); check(r.status === 200 && r.json?.pack?.places === 8, `the rate alone, and the rest stays (${r.status})`)
  r = await ama('PATCH', PACK, { change: { rates: [] , places: 9 }, was: { rates: [], places: 8 } }); check(r.status === 409 && r.json?.data?.now?.rates?.[0]?.pesewas === 15050 && !('places' in r.json.data.now), `an answer changed meanwhile: refused, with that one alone as it is now (${r.status} ${Object.keys(r.json?.data?.now ?? {})})`)

  r = await upload(ama, {}, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')); check(r.status === 415, `not a photo → 415 (got ${r.status})`)
  r = await upload(ama, { kind: 'passport' }); check(r.status === 400, `a photo of nothing we ask for → 400 (got ${r.status})`)
  r = await upload(kojo, {}); check(r.status === 404, `Kojo adding to Ama's → 404 (got ${r.status})`)
  const photoId = randomUUID()
  r = await upload(ama, { id: photoId, takenBy: TAKER }); check(r.status === 200 && r.json?.photos?.[0]?.takenBy === TAKER, `a photo, and who took it (${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await upload(ama, { id: photoId, takenBy: TAKER }); check(r.status === 200 && r.json?.photos?.length === 1, `sent twice, it is one photo (${r.json?.photos?.length})`)
  await upload(ama, {})
  r = await ama('POST', `${PACK}/send`); check(r.status === 422 && String(r.json?.data?.missing) === 'photos', `two photos are one short (${r.json?.data?.missing})`)
  for (let i = 0; i < 4; i++) r = await upload(ama, {})
  check(r.status === 200 && r.json?.photos?.length === 6, `six photos (${r.json?.photos?.length})`)
  r = await upload(ama, {}); check(r.status === 409 && r.json?.data?.reason === 'many', `a seventh is refused (${r.status} ${r.json?.data?.reason})`)
  const papers3 = await Promise.all([0, 1, 2].map(() => upload(ama, { kind: 'licence' })))
  check(papers3.filter(x => x.status === 200).length === 2, `three licence photos at once: two are kept (${papers3.map(x => x.status)})`)
  const copy = await fetch(`${H}${PHOTOS}/${photoId}`, { headers: { cookie: ama.cookies() } })
  const kept = await sharp(Buffer.from(await copy.arrayBuffer())).metadata()
  check(copy.status === 200 && copy.headers.get('content-type') === 'image/webp' && kept.width === 2048 && !kept.exif, `the copy is ours, no wider than 2048 and with nothing hidden in it (${kept.format} ${kept.width}, ${kept.exif ? 'exif' : 'no exif'})`)
  check(/private/.test(copy.headers.get('cache-control') ?? ''), `and nobody between keeps it (${copy.headers.get('cache-control')})`)
  for (const [who, name] of [[kojo, 'Kojo'], [admin, 'a sys-admin, by the scout\'s address']]) { r = await who('GET', `${PHOTOS}/${photoId}`); check([403, 404].includes(r.status), `${name} → refused (got ${r.status})`) }
  const routes = [['GET', '/api/scout/82brands/home'], ['PATCH', PACK, { change: { places: 1 }, was: {} }], ['POST', `${PACK}/send`], ['POST', `${PACK}/take-back`], ['POST', PHOTOS], ['GET', `${PHOTOS}/${photoId}`], ['DELETE', `${PHOTOS}/${photoId}`]]
  const out = []
  for (const [m, path, body] of routes) out.push((await nobody(m, path, body)).status)
  out.push((await nobody('GET', `/api/admin/scouts/photos/${photoId}`)).status)
  check(out.every(x => x === 401), `signed out, every one of them → 401 (${out})`)
  const his = []
  for (const [m, path, body] of routes.slice(1).filter(([m, path]) => m !== 'POST' || path !== PHOTOS)) his.push((await kojo(m, path, body)).status)
  check(his.every(x => x === 404), `Kojo, by the ids of hers → 404 (${his})`)
  r = await admin('GET', `/api/admin/scouts/photos/${photoId}`); check(r.status === 200, `a sys-admin sees it from System → Scouts (got ${r.status})`)
  r = await ama('GET', `/api/admin/scouts/photos/${photoId}`); check(r.status === 403, `a scout doesn't (got ${r.status})`)

  const asHer = who => ama('POST', `${PACK}/send`, undefined, undefined, { 'x-scout': who })
  r = await asHer(users.kojo); check(r.status === 403 && r.json?.data?.reason === 'person', `something Kojo left waiting on her phone isn't sent as hers (${r.status} ${r.json?.data?.reason})`)
  r = await asHer(users.ama); check(r.status === 200 && r.json?.pack?.status === 'submitted', `everything is there: the pack is sent (${r.status} ${r.json?.statusMessage ?? ''})`)
  const sentAt = r.json?.pack?.submittedAt
  r = await ama('POST', `${PACK}/send`); check(r.status === 200 && r.json?.pack?.submittedAt === sentAt, 'sent twice is sent once')
  r = await ama('PATCH', PACK, { change: { places: 20 }, was: { places: 8 } }); check(r.status === 409 && r.json?.data?.reason === 'sent', `once sent, nothing changes (${r.status} ${r.json?.data?.reason})`)
  r = await ama('DELETE', `${PHOTOS}/${photoId}`); check(r.status === 409, `nor is a photo taken off (${r.status})`)
  r = await admin('GET', '/api/admin/scouts'); check(r.json?.prospects?.some(p => p.id === first && p.pack?.status === 'submitted' && p.photos.length === 8 && p.pack.rates[0].pesewas === 15050), 'System → Scouts has the pack and its photos')
  r = await ama('POST', `${PACK}/take-back`); check(r.status === 200 && r.json?.pack?.status === 'draft', `taken back, it can be changed (${r.status})`)
  const key = `org/${orgs['82brands']}/scout/${first}/${photoId}.webp`
  const copyAt = join(process.env.NUXT_LOCAL_UPLOAD_DIR ?? './uploads', key)
  check(existsSync(copyAt), 'its copy is in the private store, under the organisation')
  r = await ama('DELETE', `${PHOTOS}/${photoId}`); check(r.status === 200 && r.json?.photos?.length === 7, `a photo is taken off (${r.status}, ${r.json?.photos?.length} left)`)
  check(await waitFor(() => existsSync(copyAt), x => !x) === false, 'and its copy goes from the store')
  r = await ama('DELETE', `${PHOTOS}/${photoId}`); check(r.status === 200, `taken off twice is taken off once (${r.status})`)
  r = await ama('GET', `${PHOTOS}/${photoId}`); check(r.status === 404, `and nobody can open it (${r.status})`)

  r = await ama('PATCH', PACK, { change: { outing: 'water' }, was: { outing: 'neither' } })
  r = await ama('POST', `${PACK}/send`); check(r.status === 422 && String(r.json?.data?.missing) === 'insurance', `on the water, the insurance is needed too (${r.json?.data?.missing})`)
  const packRules = (await admin('GET', '/api/admin/rules/scout-packs')).json
  await withTwoStep(db, adminEmail, async () => {
    const put = (settings, basedOn) => admin('PUT', '/api/admin/rules/scout-packs', { settings, reason: 'scout-check', basedOn })
    r = await put({ ...packRules.settings, fewestPhotos: 7 }, packRules.updatedAt); check(r.status === 422, `more photos needed than allowed → 422 (got ${r.status})`)
    r = await put({ ...packRules.settings, papers: 'never' }, packRules.updatedAt); check(r.status === 200, `papers are a setting (got ${r.status})`)
    const saved = r.json?.updatedAt
    r = await ama('POST', `${PACK}/send`); check(r.status === 200, `without them needed, it is sent (${r.status})`)
    r = await put(packRules.settings, saved); check(r.status === 200, 'and it is put back')
  })
  r = await ama('GET', '/api/scout/82brands/home'); check(r.json?.prospects?.find(p => p.id === first)?.pack?.status === 'submitted', 'a pack already sent stays sent')
  r = await fetch(`${H}/scout/82brands/manifest.webmanifest`); check(r.status === 200 && (await r.json()).scope === '/scout/', `scout mode's own manifest (${r.status})`)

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

  console.log('== cleared when the business asks')
  r = await admin('POST', '/api/admin/scouts/find', { q: '024 777 8899' }); check(r.status === 200 && r.json?.length === 1 && r.json[0].id === next.id, `found by its number, however it is typed (${r.json?.length})`)
  r = await admin('POST', '/api/admin/scouts/find', { q: 'zongo ken' }); check(r.json?.some(p => p.id === first), `and by part of its name (${r.json?.length})`)
  r = await admin('POST', '/api/admin/scouts/find', { q: '%%' }); check(r.json?.length === 0, `a % is a %, not everything (${r.json?.length})`)
  r = await ama('POST', '/api/admin/scouts/find', { q: 'Zongo' }); check(r.status === 403, `a scout can't search everyone's (got ${r.status})`)
  r = await nobody('POST', '/api/admin/scouts/find', { q: 'Zongo' }); check(r.status === 401, `nor can anyone signed out (got ${r.status})`)
  const held = await one('SELECT name, contact_phone FROM field_prospect WHERE id = $1', [first])
  r = await admin('POST', '/api/admin/guests/find', { q: held.contact_phone }); check(r.json?.prospects?.some(p => p.name === held.name), `Guests and data says a scout wrote the number down (${r.json?.prospects?.length})`)
  const CLEAR = `/api/admin/scouts/prospects/${first}/clear`
  r = await nobody('POST', CLEAR, { expectName: held.name }); check(r.status === 401, `signed out → 401 (got ${r.status})`)
  r = await ama('POST', CLEAR, { expectName: held.name }); check(r.status === 403, `its own scout → 403 (got ${r.status})`)
  r = await admin('POST', CLEAR, { expectName: held.name }); check(r.status === 403, `a sys-admin without two-step sign-in → 403 (got ${r.status})`)
  const photosOf = async id => (await q('SELECT id FROM field_photo WHERE prospect_id = $1', [id])).map(x => x.id)
  const papers = await photosOf(first)
  const stored = photo => existsSync(join(dirname(copyAt), `${photo}.webp`))
  check(papers.length > 0 && papers.every(stored), `it has ${papers.length} photos in the store`)
  await withTwoStep(db, adminEmail, async () => {
    r = await admin('POST', '/api/admin/guests/export', { q: held.contact_phone }); check(r.json?.businessWeVisited?.some(p => p.name === held.name && p.visits.length) && !r.text.includes('Scout ama'), 'the person\'s copy has it, and not who the scout was')
    r = await admin('POST', CLEAR, { expectName: 'Another name' }); check(r.status === 409 && (await photosOf(first)).length === papers.length, `a name that isn't its own → 409, and nothing goes (got ${r.status})`)
    // A store that refuses one: a folder where the copy was can't be deleted as a file
    const [stubborn] = papers
    const at = join(dirname(copyAt), `${stubborn}.webp`)
    renameSync(at, `${at}.away`); mkdirSync(join(at, 'x'), { recursive: true })
    r = await admin('POST', CLEAR, { expectName: held.name }); check(r.status === 200, `cleared (got ${r.status} ${r.json?.statusMessage ?? ''})`)
    const others = await waitFor(() => papers.filter(x => x !== stubborn && stored(x)).length, n => n === 0)
    check(others === 0 && stored(stubborn), `its photos go from the store, all but the one it won't let go (${others} others left)`)
    rmSync(at, { recursive: true }); renameSync(`${at}.away`, at)
    check(await waitFor(() => stored(stubborn), x => !x, { ceilingMs: 90_000 }) === false, 'and that one when it is asked again')
    r = await admin('POST', CLEAR, { expectName: held.name }); check(r.status === 404, `twice → 404 (got ${r.status})`)
  })
  const rows = await one(`SELECT (SELECT count(*) FROM field_prospect WHERE id = $1)::int + (SELECT count(*) FROM field_visit WHERE prospect_id = $1)::int + (SELECT count(*) FROM field_pack WHERE prospect_id = $1)::int + (SELECT count(*) FROM field_photo WHERE prospect_id = $1)::int AS n`, [first])
  check(rows.n === 0 && !papers.some(stored), `nothing of it is left: no record, visit, pack or photo, nor a copy in the store (${rows.n} rows, ${papers.filter(stored).length} copies)`)
  r = await add(ama, { id: first }); check(r.status === 404 && r.json?.data?.reason === 'cleared' && !await one('SELECT 1 FROM field_prospect WHERE id = $1', [first]), `her phone sending it again, its answer lost, doesn't bring it back (${r.status})`)
  r = await ama('POST', `/api/scout/82brands/prospects/${first}/visits`, { id: randomUUID(), outcome: 'met' }); check(r.status === 404 && r.json?.data?.reason === 'cleared', `a visit her phone still held is refused, and says it was cleared (${r.status} ${r.json?.data?.reason})`)

  console.log('== cleared by itself when its time is up')
  const boss = new PgBoss({ connectionString: url })
  boss.on('error', () => {})
  await boss.start()
  const night = async () => {
    const id = await boss.send('field.retention', {})
    return (await waitFor(() => boss.getJobById('field.retention', id), j => ['completed', 'failed'].includes(j?.state), { ceilingMs: 60_000 }))?.state
  }
  // Quiet for so many months, and a few days more or less; `made` is when we first had it, which says whose periods it keeps
  const old = async (name, status, months, days, made = '3 years') => (await one(`INSERT INTO field_prospect (id, organization_id, area_id, scout_id, name, category, lat, lng, status, found_at, created_at, updated_at)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'craft', 6.2, 0.09, $5, now() - $7::interval, now() - $7::interval, now() - make_interval(months => $6, days => $8)) RETURNING id`, [orgs['82brands'], senchi, users.kojo, name, status, months, made, days])).id
  const there = async id => !!(await one('SELECT 1 FROM field_prospect WHERE id = $1', [id]))
  const [quiet, recent, no, noRecent, visited, papered] = [await old('Quiet', 'agreed', 12, 3), await old('Recent', 'found', 12, -3), await old('No', 'declined', 6, 3), await old('No, recent', 'declined', 6, -3), await old('Visited since', 'talking', 14, 0), await old('A photo since', 'talking', 14, 0)]
  await q(`INSERT INTO field_visit (id, organization_id, prospect_id, scout_id, outcome, visited_at) VALUES (gen_random_uuid(), $1, $2, $3, 'met', now())`, [orgs['82brands'], visited, users.kojo])
  await q(`INSERT INTO field_photo (id, organization_id, prospect_id, kind) VALUES (gen_random_uuid(), $1, $2, 'photo')`, [orgs['82brands'], papered])
  const offId = (await one('SELECT id FROM field_photo WHERE prospect_id = $1', [papered])).id
  r = await kojo('DELETE', `/api/scout/82brands/prospects/${papered}/photos/${offId}`); check(r.status === 200, `the photo is taken off again (got ${r.status})`)
  r = await admin('GET', '/api/admin/scouts')
  const until = id => r.json.prospects.find(p => p.id === id)?.keptUntil
  const inAYear = (await one(`SELECT ((now() at time zone 'UTC')::date + interval '12 months')::date::text AS d`)).d
  check(until(visited) === inAYear && until(papered) === inAYear, `the page says until when: ${until(visited)}, 12 months after today's visit`)
  check(await night() === 'completed', 'the nightly job runs')
  const left = [await there(quiet), await there(recent), await there(no), await there(noRecent), await there(visited), await there(papered)]
  check(left.join() === 'false,true,false,true,true,true', `quiet for 12 months and 3 days: gone, 3 days less: kept; said no 6 months and 3 days ago: gone, 3 days less: kept; an old one visited since, or with a photo put on and taken off since: kept (${left})`)
  check(await there(next.id), 'and one found today stays')

  console.log('== how long is a setting, and what came before a change keeps its time')
  const KEPT = 'rules.retention'
  const periods = (await admin('GET', '/api/admin/rules/retention')).json
  const was = { setting: (await one('SELECT to_jsonb(p) AS row FROM platform_setting p WHERE key = $1', [KEPT]))?.row, changes: (await q('SELECT id FROM setting_change WHERE key = $1', [KEPT])).map(x => x.id) }
  try {
    const put = settings => admin('PUT', '/api/admin/rules/retention', { settings: { ...periods.settings, ...settings }, basedOn: periods.updatedAt, reason: 'scout-check' })
    r = await put({ prospectMonths: 3 }); check(r.status === 403, `without two-step sign-in → 403 (got ${r.status})`)
    await withTwoStep(db, adminEmail, async () => {
      r = await put({ prospectMonths: 25 }); check(r.status === 422, `past its bounds → 422 (got ${r.status})`)
      r = await put({ prospectMonths: 3, prospectNoMonths: 1 }); check(r.status === 200, `3 months, and 1 after a no, are saved (got ${r.status} ${r.json?.statusMessage ?? ''})`)
    })
    // As if it was changed five months ago
    await q(`UPDATE setting_change SET created_at = now() - interval '5 months' WHERE key = $1 AND NOT (id = ANY($2))`, [KEPT, was.changes])
    const [before, after, afterNo] = [await old('Before', 'found', 4, 0, '6 months'), await old('After', 'found', 4, 0, '4 months'), await old('After, no', 'declined', 2, 0, '4 months')]
    const notice = async () => (await nobody('GET', '/privacy')).text.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    const says = await waitFor(notice, t => t.includes('We delete all of it from our systems 3 months after the last visit or change, or 1 month after it if you said no.'), { everyMs: 2000 })
    check(says.includes('We delete all of it from our systems 3 months after'), 'the privacy notice says the new ones')
    check(await night() === 'completed', 'the job runs again')
    const now = [await there(before), await there(after), await there(afterNo)]
    check(now.join() === 'true,false,false', `quiet for 4 months: kept when found before the change, gone when after; a no 2 months ago, after it: gone (${now})`)
  }
  finally {
    await q('DELETE FROM setting_change WHERE key = $1 AND NOT (id = ANY($2))', [KEPT, was.changes])
    await q('DELETE FROM platform_setting WHERE key = $1', [KEPT])
    if (was.setting) await q('INSERT INTO platform_setting SELECT * FROM jsonb_populate_record(NULL::platform_setting, $1::jsonb)', [JSON.stringify(was.setting)])
    await boss.stop({ graceful: false }).catch(() => {})
  }
  const cleared = await q(`SELECT subject_id, actor_kind, actor_user_id, facts FROM activity_event WHERE action = 'prospect.cleared' AND subject_id = ANY($1)`, [[first, quiet, no]])
  const [asked, byItself] = [cleared.find(x => x.subject_id === first), cleared.find(x => x.subject_id === quiet)]
  check(cleared.length === 3 && asked?.actor_user_id === ownerId && asked.facts.why === 'request' && asked.facts.photos === papers.length && byItself?.actor_kind === 'job' && byItself.facts.why === 'retention', `the event log keeps that each was there, who cleared it and why, by id (${JSON.stringify(cleared.map(x => [x.actor_kind, x.facts]))})`)

  console.log('== nothing about anyone in the logs')
  const said = JSON.stringify([await q(`SELECT * FROM activity_event WHERE action LIKE 'prospect.%' OR action LIKE 'field_area.%'`), await q(`SELECT * FROM audit_log WHERE created_at > now() - interval '1 hour'`)])
  check(said.includes('prospect.added') && said.includes('prospect.visited') && said.includes('field_area.closed') && ['pack_changed', 'pack_sent', 'pack_taken_back', 'photo_added', 'photo_removed'].every(x => said.includes(`prospect.${x}`)), 'what happened is in the event log')
  const words = [NAME, CONTACT, NOTE, TAKER, GATE, PHONE, PHONE.slice(4), '0555010203', String(HERE.lat)]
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
