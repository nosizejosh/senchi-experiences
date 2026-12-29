#!/usr/bin/env node
/**
 * The photographer's set (#587, D208's second slice), against a running
 * server and its database:
 * - a partner whose stop's product delivers photos, on a paid booking made
 *   from a shared plan, sees that trip under Photos for the group: the code,
 *   the stop, when the album is open, never the group's photos, names or link;
 * - signed out 401; a sys-admin who isn't the partner's 403; a partner member
 *   reads but can't add (403); before the album opens, adding is 409;
 * - the owner adds a photo (a retry with the same id adds nothing twice); it
 *   is on the album's partner shelf, credited to the partner, outside the
 *   group's own counts; members can't remove it (403), can heart it;
 * - Show them in the main album is per person, on every phone;
 * - Save the set zips the set alone; Save all the group's own;
 * - the partner reads only its own items (a group photo's id is 404) and
 *   takes one back: both stored copies gone, audited with ids and who.
 *
 * Usage: SERVER_LOG=server.log node scripts/memories-partner-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, the catalogue seeds and the server's
 * NUXT_APP_STORAGE=local. Removes what it made. Refuses NODE_ENV=production.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const UPLOADS = process.env.NUXT_LOCAL_UPLOAD_DIR || './uploads'
const photos = JSON.parse(readFileSync(new URL('./lib/memories-photos.json', import.meta.url), 'utf8'))
const jpeg = n => Buffer.from(photos[`p${n}`], 'base64')

const failures = []
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}

/** Someone with a cookie jar (a signed-in person) or an album key */
function who({ key, token } = {}) {
  const jar = new Map()
  return async function call(method, path, { body, form } = {}) {
    const headers = { origin: H }
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (key) headers['x-memory-key'] = key
    if (token) headers['x-group-member'] = token
    let payload
    if (form) payload = form
    else if (body !== undefined) {
      headers['content-type'] = 'application/json'
      payload = JSON.stringify(body)
    }
    const res = await fetch(H + path, { method, headers, body: payload, redirect: 'manual' })
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [p] = c.split(';')
      const i = p.indexOf('=')
      if (p.slice(i + 1)) jar.set(p.slice(0, i), p.slice(i + 1))
      else jar.delete(p.slice(0, i))
    }
    const buf = Buffer.from(await res.arrayBuffer())
    let json = null
    try { json = JSON.parse(buf.toString('utf8')) } catch { /* not JSON */ }
    return { status: res.status, json, buf, text: buf.toString('utf8').slice(0, 2000), headers: res.headers }
  }
}
let idn = 0
function itemForm(file, { small, takenAt, clientId } = {}) {
  const f = new FormData()
  f.append('clientId', clientId ?? `pc-${Date.now()}-${++idn}`)
  f.append('file', new Blob([file], { type: 'image/jpeg' }), 'x')
  if (small) f.append('small', new Blob([small], { type: 'image/jpeg' }), 'small')
  if (takenAt) f.append('takenAt', takenAt)
  return f
}

const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const one = async (q, p) => (await db.query(q, p)).rows[0]
const sha = t => createHash('sha256').update(t).digest('hex')
const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789'
const newCode = () => Array.from(randomBytes(12), b => ALPHA[b % ALPHA.length]).join('')
const day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const suffix = randomUUID().slice(0, 6)
const made = { users: [], product: null, wasDelivers: null, bookingId: null, groupId: null }

try {
  const deal = await one(`SELECT p.id, p.host_organization_id AS host, p.partner_organization_id AS partner, o.slug, o.name FROM partnership p JOIN organization o ON o.id = p.partner_organization_id
    WHERE o.is_partner AND EXISTS (SELECT 1 FROM product x WHERE x.partnership_id = p.id) LIMIT 1`)
  const prod = await one('SELECT id, slug, name, delivers_photos FROM product WHERE partnership_id = $1 ORDER BY slug LIMIT 1', [deal.id])
  made.product = prod.id
  made.wasDelivers = prod.delivers_photos
  await db.query('UPDATE product SET delivers_photos = true WHERE id = $1', [prod.id])

  // A shared plan whose trip was yesterday, with two members, and its paid booking with the photographer's stop
  const date = day(-1)
  const code = newCode()
  const g = await one('INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on) VALUES (gen_random_uuid(), $1, $2, $3, $4, $4) RETURNING id', [code, 'lake-day-out', { theme: 'lake-day-out', name: 'Photo day', date, guests: 2, stops: [{ product: prod.slug, label: prod.name, at: '10:00' }] }, date])
  made.groupId = g.id
  const tokens = {}
  for (const [i, [name, role]] of [['Ama', 'organiser'], ['Kofi', 'member']].entries()) {
    tokens[name] = randomBytes(32).toString('base64url')
    await db.query('INSERT INTO group_member (id, group_id, first_name, phone, role, token_hash, created_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, now() - interval \'7 days\' + $6 * interval \'1 second\')', [g.id, name, `+23324000008${i}`, role, sha(tokens[name]), i])
  }
  made.bookingId = randomUUID()
  const bcode = `PH-${suffix.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, 'A').padEnd(6, 'A').slice(0, 6)}`
  await db.query(`INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, contact_name, contact_phone, terms_accepted_at, group_plan_id)
    VALUES ($1, $2, $3, $4, 'x', 'lake-day-out', 'confirmed', $5, 2, 'Photo guest', '+233240000081', now(), $6)`, [made.bookingId, deal.host, bcode, randomUUID(), date, g.id])
  const lineId = randomUUID()
  await db.query(`INSERT INTO booking_line (id, organization_id, booking_id, product_id, product_slug, label, booking_mode, sort_order, on_date, status, asked, supplier_organization_id)
    VALUES ($1, $2, $3, $4, $5, 'Photographer', 'on_request', 0, $6, 'accepted', true, $7)`, [lineId, deal.host, made.bookingId, prod.id, prod.slug, date, deal.partner])

  // The partner's owner and member, and the sys-admin
  const admin = who()
  let r = await admin('POST', '/api/auth/sign-in/email', { body: { email: adminEmails.split(',')[0].trim(), password: adminPassword } })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const staff = {}
  for (const role of ['owner', 'member']) {
    const email = `photo-${role}-${suffix}@example.com`
    const password = `Ph-${suffix}-Passw0rd!`
    r = await admin('POST', '/api/auth/admin/create-user', { body: { email, password, name: `Photo ${role}`, role: 'user' } })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}`)
    const id = (await one('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [email])).id
    made.users.push(id)
    await db.query('INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())', [randomUUID(), deal.partner, id, role])
    staff[role] = who()
    r = await staff[role]('POST', '/api/auth/sign-in/email', { body: { email, password } })
    if (r.status !== 200) throw new Error(`sign-in as ${role} returned ${r.status}`)
  }
  const P = `/api/partner/${deal.slug}/photo-sets`
  const ama = (await who({ token: tokens.Ama })('POST', `/api/memories/${code}/key`)).json?.key
  const kofi = (await who({ token: tokens.Kofi })('POST', `/api/memories/${code}/key`)).json?.key
  const asAma = who({ key: ama })
  const asKofi = who({ key: kofi })

  console.log('== who sees the photographer\'s trips (E, #587)')
  r = await who()('GET', P)
  check(r.status === 401, `signed out: 401 (${r.status})`)
  r = await admin('GET', P)
  check(r.status === 403, `a sys-admin who isn't one of the partner's people: 403 (${r.status})`)
  r = await staff.owner('GET', P)
  const set = r.json?.sets?.find(s => s.lineId === lineId)
  check(r.status === 200 && set?.code === bcode && set.state === 'open' && set.count === 0 && r.json.canChange === true, `the owner sees the trip: its code, open, nothing yet (${r.status} ${JSON.stringify(set)})`)
  check(![code, 'Ama', 'Kofi', '24000008'].some(x => r.text.includes(x)), 'no group link, names or numbers')
  r = await staff.member('GET', `${P}/${lineId}`)
  const memberAdd = await staff.member('POST', `${P}/${lineId}/items`, { form: itemForm(jpeg(1), { small: jpeg(1) }) })
  check(r.status === 200 && r.json?.canChange === false && memberAdd.status === 403, `a partner member reads, can't add (${r.status} ${memberAdd.status})`)

  console.log('== adding (E1)')
  await db.query('UPDATE group_plan SET on_date = $2, ends_on = $2 WHERE id = $1', [g.id, day(5)])
  r = await staff.owner('POST', `${P}/${lineId}/items`, { form: itemForm(jpeg(1), { small: jpeg(1) }) })
  check(r.status === 409, `before the album opens: 409 (${r.status})`)
  await db.query('UPDATE group_plan SET on_date = $2, ends_on = $2 WHERE id = $1', [g.id, date])
  const cid = `pc-same-${suffix}`
  r = await staff.owner('POST', `${P}/${lineId}/items`, { form: itemForm(jpeg(1), { small: jpeg(1), takenAt: `${date}T10:30:00Z`, clientId: cid }) })
  const pItem = r.json?.id
  const again = await staff.owner('POST', `${P}/${lineId}/items`, { form: itemForm(jpeg(1), { small: jpeg(1), clientId: cid }) })
  check(r.status === 201 && again.status === 200 && again.json?.id === pItem, `the owner adds a photo; the same id again adds nothing twice (${r.status} ${again.status})`)
  const row = await one('SELECT shelf, supplier_organization_id, object_key, small_key FROM memory_item WHERE id = $1', [pItem])
  check(row?.shelf === 'partner' && row.supplier_organization_id === deal.partner, 'it is on the partner shelf, with the partner as its supplier')
  r = await asAma('POST', `/api/memories/${code}/items`, { form: itemForm(jpeg(2), { small: jpeg(2), takenAt: `${date}T11:00:00Z` }) })
  const gItem = r.json?.id
  let v = (await asAma('GET', `/api/memories/${code}`)).json
  const pv = v?.items?.find(i => i.id === pItem)
  check(v?.partner?.name === deal.name && v.partner.count === 1 && pv?.shelf === 'partner' && pv.canRemove === false && pv.byName === deal.name && !v.faces.some(f => f.name === deal.name) && v.me.added === 1, `the album: From your photographer, 1 by ${deal.name}, not removable, not a face (${JSON.stringify(v?.partner)})`)
  r = await asAma('POST', `/api/memories/${code}/act`, { body: { do: 'remove', item: pItem } })
  check(r.status === 403 && /photographer/.test(r.text), `an organiser can't remove the photographer's photo (${r.status})`)
  r = await asKofi('POST', `/api/memories/${code}/act`, { body: { do: 'heart', item: pItem } })
  check(r.status === 200, `a member hearts it (${r.status})`)

  console.log('== Show them in the main album (E2)')
  r = await asAma('POST', `/api/memories/${code}/settings`, { body: { showPartner: true } })
  const cookieOnly = await who()('POST', `/api/memories/${code}/settings`, { body: { showPartner: false } })
  const amaPhone2 = (await who({ token: tokens.Ama })('POST', `/api/memories/${code}/key`)).json?.key
  check(r.status === 200 && (await who({ key: amaPhone2 })('GET', `/api/memories/${code}`)).json?.me?.showPartner === true && (await asKofi('GET', `/api/memories/${code}`)).json?.me?.showPartner === false && cookieOnly.status === 401, `on for Ama on her other phone too, off for Kofi (${r.status} ${cookieOnly.status})`)

  console.log('== saving (E1, E3)')
  r = await asAma('GET', `/api/memories/${code}/all?shelf=partner&count=1`)
  const all = await asAma('GET', `/api/memories/${code}/all?count=1`)
  const zip = await asAma('GET', `/api/memories/${code}/all?shelf=partner`)
  check(r.json?.items === 1 && all.json?.items === 1 && zip.status === 200 && zip.headers.get('content-type') === 'application/zip' && /photographer-/.test(zip.headers.get('content-disposition') ?? ''), `Save the set: the photographer's 1; Save all: the group's own 1 (${r.json?.items} ${all.json?.items})`)

  console.log('== the partner\'s own items, and taking one back (E3)')
  r = await staff.owner('GET', `${P}/${lineId}`)
  check(r.json?.items?.length === 1 && r.json.items[0].id === pItem, 'the set lists only the partner\'s own photo')
  r = await staff.owner('GET', `${P}/${lineId}/items/${pItem}?small=1`)
  const theirs = await staff.owner('GET', `${P}/${lineId}/items/${gItem}`)
  const theirsGone = await staff.owner('DELETE', `${P}/${lineId}/items/${gItem}`)
  check(r.status === 200 && r.headers.get('cache-control')?.includes('no-store') && theirs.status === 404 && theirsGone.status === 404, `the partner reads its own (no-store); a group photo is 404 to read and to take back (${r.status} ${theirs.status} ${theirsGone.status})`)
  await db.query("UPDATE booking SET status = 'cancelled' WHERE id = $1", [made.bookingId])
  r = await staff.owner('GET', P)
  const cancelled = r.json?.sets?.find(s => s.lineId === lineId)
  const addAfter = await staff.owner('POST', `${P}/${lineId}/items`, { form: itemForm(jpeg(3), { small: jpeg(3) }) })
  check(cancelled?.booked === false && cancelled.count === 1 && addAfter.status === 409, `a cancelled booking: the set still listed so the photographer can take theirs back, but no adding (${addAfter.status})`)
  r = await staff.member('DELETE', `${P}/${lineId}/items/${pItem}`)
  check(r.status === 403, `a partner member can't take back (${r.status})`)
  r = await staff.owner('DELETE', `${P}/${lineId}/items/${pItem}`)
  v = (await asAma('GET', `/api/memories/${code}`)).json
  const audit = await one("SELECT user_id, details FROM audit_log WHERE action = 'memory_taken_back_by_photographer' AND target_id = $1", [pItem])
  check(r.status === 200 && !existsSync(join(UPLOADS, row.object_key)) && !existsSync(join(UPLOADS, row.small_key)) && v?.partner === null && !v.items.some(i => i.id === pItem) && audit?.user_id === made.users[0], `the owner takes it back: both copies gone, off the album, audited with who (${r.status})`)
  check((await asAma('GET', `/api/memories/${code}/items/${gItem}?small=1`)).status === 200, 'the group\'s own photo stays')

  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(!['240000080', '240000081'].some(p => log.includes(p)) && ![ama, kofi].some(k => log.includes(k)), 'the server log has no phone or album key')
  }
}
finally {
  if (made.groupId) {
    for (const k of (await db.query('SELECT object_key, small_key FROM memory_item WHERE group_id = $1', [made.groupId])).rows) {
      for (const p of [k.object_key, k.small_key].filter(Boolean)) rmSync(join(UPLOADS, p), { force: true })
    }
    await db.query('DELETE FROM memory_item WHERE group_id = $1', [made.groupId])
  }
  if (made.bookingId) {
    await db.query('DELETE FROM booking_line WHERE booking_id = $1', [made.bookingId])
    await db.query('DELETE FROM booking WHERE id = $1', [made.bookingId])
  }
  if (made.groupId) {
    await db.query('DELETE FROM memory_member WHERE group_id = $1', [made.groupId])
    await db.query('DELETE FROM group_plan WHERE id = $1', [made.groupId])
  }
  if (made.product) await db.query('UPDATE product SET delivers_photos = $2 WHERE id = $1', [made.product, made.wasDelivers])
  for (const id of made.users) {
    await db.query('DELETE FROM member WHERE user_id = $1', [id]).catch(() => {})
    await db.query('DELETE FROM session WHERE user_id = $1', [id]).catch(() => {})
    await db.query('DELETE FROM account WHERE user_id = $1', [id]).catch(() => {})
    await db.query('DELETE FROM "user" WHERE id = $1', [id]).catch(() => {})
  }
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} photographer check(s) failed`)
  process.exit(1)
}
console.log('\nAll photographer checks passed')
