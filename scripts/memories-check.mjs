#!/usr/bin/env node
/**
 * Memories (#133, D208 to D211, D240 to D243), against a running server and
 * its database:
 *
 * - who sees the album: no key 401 everywhere; a stranger, another group's
 *   member and a code that doesn't exist get the same 404; before the trip's
 *   first day a key is refused with the day it opens (409); someone who
 *   joined after the trip gets no key; a member who leaves the plan loses
 *   the album and its anniversary note; each phone has its own key (D243);
 * - hidden details stripped on the server: a photo's Exif, a clip's location;
 * - the album key: issued with the group's token, set as an HttpOnly,
 *   SameSite=Strict cookie on the album's two paths only; a new key replaces
 *   the old; a change needs the key in the header, never the cookie alone;
 * - adding: photos and clips told by their bytes (a renamed text file is
 *   refused with the plan's words), a clip's length read from its own header
 *   (over 30 seconds refused), over 40 MB refused, a retry with the same id
 *   adds nothing twice, the stop worked out from the time, 60 a member and
 *   300 an album;
 * - the bytes: through the server only, nosniff, never cached, a clip in
 *   byte ranges; another album's key 404;
 * - hearts, Not in our story (only the one who set it or an organiser puts
 *   it back), removing (only the adder or an organiser; both stored copies
 *   gone; audited with ids, no name), `?since=`;
 * - Save everything: a zip of every item, read back by unzip;
 * - the album outlives D160's 60 days (credits "a friend", removing still
 *   works), and the nightly job destroys it the day after 13 months, never
 *   the day of;
 * - the anniversary note: held for a phone that wasn't allowlisted, sent
 *   (tried) for one that was, once; the sys-admin routes refuse the signed out;
 * - no phone number or album key in the server log (SERVER_LOG).
 *
 * With KEEP_ALBUM=1 it leaves one album with photos for the axe and
 * Lighthouse steps: its page in .memories-page and its key in .memories-key,
 * made a surprise with an unused invite whose page (/m/<token>) is listed too.
 *
 * Usage: SERVER_LOG=server.log node scripts/memories-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, the catalogue seeds and the server's
 * NUXT_APP_STORAGE=local (its ./uploads). Refuses to run when NODE_ENV=production.
 */
import { createECDH, createHash, randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(H)
const url = process.env.NUXT_DATABASE_URL
if (!url) {
  console.error('Set NUXT_DATABASE_URL')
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

async function call(method, path, { body, form, key, token, cookie, headers = {} } = {}) {
  const h = { ...headers }
  if (key) h['x-memory-key'] = key
  if (token) h['x-group-member'] = token
  if (cookie) h.cookie = `senchi_album=${cookie}`
  let payload
  if (form) payload = form
  else if (body !== undefined) {
    h['content-type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  const res = await fetch(H + path, { method, headers: h, body: payload, redirect: 'manual' })
  const buf = Buffer.from(await res.arrayBuffer())
  let json = null
  try {
    json = JSON.parse(buf.toString('utf8'))
  }
  catch { /* not JSON */ }
  return { status: res.status, json, buf, text: buf.toString('utf8').slice(0, 300), headers: res.headers }
}

/** An ISO media file with a movie header saying `seconds` long, padded to `size` bytes */
function clip(seconds, size = 4096) {
  const be = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255]
  const box = (type, content) => [...be(8 + content.length), ...Buffer.from(type), ...content]
  const mvhd = box('mvhd', [0, 0, 0, 0, ...be(0), ...be(0), ...be(1000), ...be(Math.round(seconds * 1000)), ...Array(80).fill(0)])
  const head = Buffer.from([...box('ftyp', [...Buffer.from('isom'), 0, 0, 2, 0]), ...box('moov', mvhd)])
  const pad = Math.max(8, size - head.length)
  return Buffer.concat([head, Buffer.from(be(pad)), Buffer.from('mdat'), Buffer.alloc(pad - 8, 7)])
}
let idn = 0
function item(file, { small, takenAt, seconds, type = 'image/jpeg', clientId } = {}) {
  const f = new FormData()
  f.append('clientId', clientId ?? `check-${Date.now()}-${++idn}`)
  f.append('file', new Blob([file], { type }), 'x')
  if (small) f.append('small', new Blob([small], { type: 'image/jpeg' }), 'small')
  if (takenAt) f.append('takenAt', takenAt)
  if (seconds != null) f.append('seconds', String(seconds))
  return f
}
const add = (code, key, file, opts) => call('POST', `/api/memories/${code}/items`, { key, form: item(file, opts) })
const act = (code, key, body) => call('POST', `/api/memories/${code}/act`, { key, body })
const view = async (code, key) => (await call('GET', `/api/memories/${code}`, { key })).json

const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const token = () => randomBytes(32).toString('base64url')
const sha = t => createHash('sha256').update(t).digest('hex')
const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789'
const newCode = () => Array.from(randomBytes(12), b => ALPHA[b % ALPHA.length]).join('')
const day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const groups = []
/** System's memory rules as they were, put back after (#662) */
let rulesWas

/** A group plan straight in the database: a trip `daysAgo` days back, with members and their group tokens */
async function makeGroup(daysAgo, people, name) {
  const stops = (await db.query("SELECT slug, name FROM product WHERE kind <> 'stay_night' ORDER BY slug LIMIT 2")).rows
  const date = day(-daysAgo)
  const plan = { theme: 'lake-day-out', name, date, guests: people.length, stops: stops.map((s, i) => ({ product: s.slug, label: s.name, at: i ? '13:30' : '10:00' })) }
  const code = newCode()
  const g = (await db.query('INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on) VALUES (gen_random_uuid(), $1, $2, $3, $4, $4) RETURNING id', [code, 'lake-day-out', plan, date])).rows[0]
  groups.push(code)
  const members = {}
  for (const [i, p] of people.entries()) {
    const t = token()
    // Joined before the trip, as the people on it did (D243: someone joining afterwards gets no key)
    const m = (await db.query('INSERT INTO group_member (id, group_id, first_name, phone, role, token_hash, created_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, LEAST(now(), $7::date - 7) + $6 * interval \'1 second\') RETURNING id', [g.id, p.name, p.phone, p.role ?? 'member', sha(t), i, date])).rows[0]
    members[p.name] = { token: t, id: m.id }
  }
  return { code, id: g.id, date, stops: plan.stops, members }
}
const keyFor = async (g, who) => (await call('POST', `/api/memories/${g.code}/key`, { token: g.members[who].token })).json?.key

const nightly = new PgBoss({ connectionString: url })
nightly.on('error', () => {})
/** Runs a nightly job now, as the night would, and waits for it to finish */
async function runJob(queue) {
  const id = await nightly.send(queue, {})
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 750))
    const job = await nightly.getJobById(queue, id)
    if (job?.state === 'completed') return true
    if (job?.state === 'failed') return false
  }
  return false
}

let keep = null
let afiaKey
try {
  await nightly.start()
  const A = await makeGroup(3, [{ name: 'Ama', phone: '+233240000099', role: 'organiser' }, { name: 'Kojo', phone: '+233240000098' }, { name: 'Esi', phone: '+233240000097' }], 'Kojo\'s 30th')
  const B = await makeGroup(3, [{ name: 'Yaw', phone: '+233240000096', role: 'organiser' }], 'Another trip')
  const Later = await makeGroup(-10, [{ name: 'Efua', phone: '+233240000095', role: 'organiser' }], 'Next month')

  console.log('== who sees the album (B1 to B3)')
  let r = await call('GET', `/api/memories/${A.code}`)
  check(r.status === 401, `no key: 401 (${r.status})`)
  r = await call('POST', `/api/memories/${A.code}/key`)
  check(r.status === 401, `a key without the group's token: 401 (${r.status})`)
  r = await call('POST', `/api/memories/${A.code}/key`, { token: B.members.Yaw.token })
  check(r.status === 401, `another group's token gets no key here: 401 (${r.status})`)
  r = await call('POST', `/api/memories/${Later.code}/key`, { token: Later.members.Efua.token })
  check(r.status === 409 && r.json?.data?.opensOn === Later.date, `before the trip's first day: 409 with the day it opens (${r.status})`)

  r = await call('POST', `/api/memories/${A.code}/key`, { token: A.members.Ama.token })
  const amaKey = r.json?.key
  const setCookie = r.headers.getSetCookie?.() ?? []
  check(r.status === 200 && /^[\w-]{40,60}$/.test(amaKey ?? '') && r.json?.keptUntil, `a member gets an album key with the group's token (${r.status})`)
  check(setCookie.length === 2 && setCookie.every(c => c.startsWith(`senchi_album=${amaKey}`) && /HttpOnly/i.test(c) && /SameSite=Strict/i.test(c)) && setCookie.some(c => c.includes(`Path=/g/${A.code}/memories`)) && setCookie.some(c => c.includes(`Path=/api/memories/${A.code}`)), `the cookie is HttpOnly, SameSite=Strict, on the album's two paths only (${setCookie.map(c => c.split(';').slice(1, 4).join(';')).join(' | ')})`)
  const kojoKey = await keyFor(A, 'Kojo')
  const esiKey = await keyFor(A, 'Esi')
  const yawKey = await keyFor(B, 'Yaw')
  check(!!kojoKey && !!esiKey && !!yawKey, 'the others get keys')
  const kojoPhone2 = await keyFor(A, 'Kojo')
  check(!!kojoPhone2 && (await call('GET', `/api/memories/${A.code}`, { key: kojoKey })).status === 200 && (await call('GET', `/api/memories/${A.code}`, { key: kojoPhone2 })).status === 200, 'a second phone gets its own key, and the first phone\'s still opens the album (D243)')
  const late = token()
  await db.query("INSERT INTO group_member (id, group_id, first_name, phone, role, token_hash, created_at) VALUES (gen_random_uuid(), $1, 'Late', '+233240000092', 'member', $2, now())", [A.id, sha(late)])
  r = await call('POST', `/api/memories/${A.code}/key`, { token: late })
  check(r.status === 404, `someone who joined from the link after the trip's last day gets no key, as a stranger (${r.status})`)
  await db.query("DELETE FROM group_member WHERE group_id = $1 AND first_name = 'Late'", [A.id])

  r = await call('GET', `/api/memories/${A.code}`, { key: amaKey })
  check(r.status === 200 && r.json?.items?.length === 0 && r.json?.people === 3 && r.json?.title === 'Kojo\'s 30th' && r.json?.me?.organiser === true, `a member reads the empty album: 3 people, organiser (${r.status})`)
  check(r.headers.get('cache-control')?.includes('no-store') && /noindex/.test(r.headers.get('x-robots-tag') ?? ''), 'never cached, not indexed')
  r = await call('GET', `/api/memories/${A.code}`, { cookie: amaKey })
  check(r.status === 200, `the cookie alone reads it (the page's own render) (${r.status})`)
  const notThere = await call('GET', `/api/memories/${newCode()}`, { key: amaKey })
  const otherGroup = await call('GET', `/api/memories/${A.code}`, { key: yawKey })
  const wrong = await call('GET', `/api/memories/${A.code}`, { key: token() })
  const said = x => JSON.stringify([x.status, x.json?.statusMessage, x.json?.message])
  check(notThere.status === 404 && said(notThere) === said(otherGroup) && said(otherGroup) === said(wrong), `a code that isn't there, another group's key and a made-up key: the same 404 (${notThere.status} ${otherGroup.status} ${wrong.status})`)
  r = await call('GET', `/g/${A.code}/memories`)
  const strangerPage = r.buf.toString('utf8')
  r = await call('GET', `/g/${newCode()}/memories`)
  check(r.status === 200 && !strangerPage.includes('Kojo') && !r.buf.toString('utf8').includes('Kojo') && !strangerPage.includes('Only the 3'), 'the page for a stranger names nothing')
  r = await call('GET', `/g/${A.code}/memories`, { cookie: amaKey })
  const page = r.buf.toString('utf8')
  check(r.status === 200 && /Kojo(&#39;|')s 30th/.test(page) && page.includes('Only the 3 of you can open this'), 'the page renders the album from the cookie, for its 3 people')

  console.log('== adding (A2 to A7, A10)')
  const at = `${A.date}T14:32:00Z`
  r = await add(A.code, amaKey, jpeg(1), { small: jpeg(1), takenAt: at, clientId: 'ama-first-photo' })
  check(r.status === 201 && r.json?.id, `a photo is added (${r.status} ${r.text})`)
  const first = r.json?.id
  r = await add(A.code, amaKey, jpeg(1), { small: jpeg(1), takenAt: at, clientId: 'ama-first-photo' })
  check(r.status === 200 && r.json?.id === first && r.json?.again === true, `the same phone's retry adds nothing twice (${r.status})`)
  r = await call('POST', `/api/memories/${A.code}/items`, { cookie: amaKey, form: item(jpeg(2)) })
  check(r.status === 401, `the cookie alone can't add: a change needs the header (${r.status})`)
  r = await add(A.code, kojoKey, Buffer.from(photos.png, 'base64'), { takenAt: `${A.date}T10:05:00Z` })
  check(r.status === 201, `a PNG is added (${r.status})`)
  r = await add(A.code, kojoKey, Buffer.from('this is not a picture, only text'), {})
  check(r.status === 415 && r.json?.statusMessage === 'Only photos (JPEG, PNG, WebP) and clips (MP4, WebM, MOV)', `a renamed text file is refused with the plan's words (${r.status} ${r.json?.statusMessage})`)
  r = await add(A.code, esiKey, clip(15), { type: 'video/mp4', seconds: 3, small: jpeg(3), takenAt: `${A.date}T13:40:00Z` })
  check(r.status === 201, `a 15-second clip is added (${r.status} ${r.text})`)
  const clipId = r.json?.id
  r = await add(A.code, esiKey, clip(31.5), { type: 'video/mp4', seconds: 20 })
  check(r.status === 413 && r.json?.statusMessage === 'That clip is over 30 seconds', `a clip over 30 seconds is refused by its own header, whatever the phone says (${r.status} ${r.json?.statusMessage})`)
  r = await add(A.code, esiKey, clip(10, 41 * 1024 * 1024), { type: 'video/mp4' })
  check(r.status === 413 && r.json?.statusMessage === 'That clip is over 40 MB', `a clip over 40 MB is refused (${r.status} ${r.json?.statusMessage})`)
  r = await add(A.code, kojoKey, jpeg(2), { small: jpeg(2), takenAt: '2019-01-01T10:00:00Z' })
  const oldPhoto = r.json?.id
  // Sent straight to the server, not redrawn by a phone: the server strips hidden details itself (D243)
  const exif = Buffer.concat([jpeg(3).subarray(0, 2), Buffer.from([0xFF, 0xE1, 0, 20]), Buffer.from('Exif\0\0GPS 5.62N\0\0'), jpeg(3).subarray(2)])
  const withExif = (await add(A.code, kojoKey, exif, {})).json?.id
  const exifKey = (await db.query('SELECT object_key FROM memory_item WHERE id = $1', [withExif])).rows[0]?.object_key
  const storedPhoto = exifKey ? readFileSync(join(UPLOADS, exifKey)) : Buffer.from('Exif')
  check(!storedPhoto.includes('Exif') && !storedPhoto.includes('GPS 5.62N') && storedPhoto.subarray(-100).equals(jpeg(3).subarray(-100)), 'a photo\'s Exif and location are stripped on the server, the picture kept')
  const where = clip(12)
  const udta = Buffer.from([0, 0, 0, 28, ...Buffer.from('udta'), 0, 0, 0, 20, 0xA9, ...Buffer.from('xyz'), ...Buffer.from('+05.6-000.2/')])
  const mov = Buffer.concat([where.subarray(0, 4), Buffer.from('ftyp'), where.subarray(8)])
  // Put the user data inside moov: grow moov's size by the box
  const moovAt = mov.indexOf('moov') - 4
  const moovSize = mov.readUInt32BE(moovAt)
  const withWhere = Buffer.concat([mov.subarray(0, moovAt + moovSize), udta, mov.subarray(moovAt + moovSize)])
  withWhere.writeUInt32BE(moovSize + udta.length, moovAt)
  const whereId = (await add(A.code, kojoKey, withWhere, { type: 'video/mp4' })).json?.id
  const whereKey = (await db.query('SELECT object_key FROM memory_item WHERE id = $1', [whereId])).rows[0]?.object_key
  const storedClip = whereKey ? readFileSync(join(UPLOADS, whereKey)) : Buffer.from('+05.6')
  check(!storedClip.includes('+05.6') && !storedClip.includes('udta') && storedClip.length === withWhere.length, 'a clip\'s location is stripped on the server, its size unchanged')
  for (const id of [withExif, whereId].filter(Boolean)) await act(A.code, kojoKey, { do: 'remove', item: id })
  let v = await view(A.code, kojoKey)
  const ama1 = v?.items?.find(i => i.id === first)
  const clipView = v?.items?.find(i => i.id === clipId)
  check(v?.items?.length === 4 && ama1?.byName === 'Ama' && ama1?.when === `14:32 · ${A.stops[1].label}` && ama1?.hasSmall === true, `4 items; Ama's credited, at its stop and time (${ama1?.when})`)
  check(clipView?.kind === 'clip' && clipView?.length === '0:15' && clipView?.seconds === 15, `the clip shows its own length, not the phone's (${clipView?.length})`)
  check(v?.items?.find(i => i.id === oldPhoto)?.takenAt.slice(0, 10) === new Date().toISOString().slice(0, 10), 'an old library photo counts as added now')
  check(v?.items?.[0]?.takenAt >= v?.items?.at(-1)?.takenAt, 'newest first')
  check(!JSON.stringify(v).includes('+2332400000'), 'no phone number in the album')

  console.log('== the bytes (B2)')
  r = await call('GET', `/api/memories/${A.code}/items/${first}`, { cookie: kojoKey })
  check(r.status === 200 && r.headers.get('content-type') === 'image/jpeg' && Buffer.compare(r.buf, jpeg(1)) === 0 && r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('cache-control')?.includes('no-store'), `a member's phone reads the photo with its cookie, nosniff, never cached (${r.status})`)
  r = await call('GET', `/api/memories/${A.code}/items/${first}?small=1`, { cookie: kojoKey })
  check(r.status === 200 && r.headers.get('content-type') === 'image/jpeg', `and its small copy (${r.status})`)
  r = await call('GET', `/api/memories/${A.code}/items/${first}`)
  check(r.status === 401, `no key: 401 (${r.status})`)
  r = await call('GET', `/api/memories/${A.code}/items/${first}`, { cookie: yawKey })
  check(r.status === 404, `another group's key: 404 (${r.status})`)
  r = await call('GET', `/api/memories/${B.code}/items/${first}`, { cookie: yawKey })
  check(r.status === 404, `this item under another album's code: 404 (${r.status})`)
  r = await call('GET', `/api/memories/${A.code}/items/${clipId}`, { cookie: amaKey, headers: { range: 'bytes=0-99' } })
  check(r.status === 206 && r.buf.length === 100 && /^bytes 0-99\/\d+$/.test(r.headers.get('content-range') ?? ''), `a clip answers byte ranges (${r.status} ${r.headers.get('content-range')})`)
  r = await call('GET', `/api/memories/${A.code}/items/${first}?save=1`, { cookie: amaKey })
  check(/^attachment; filename="memory-/.test(r.headers.get('content-disposition') ?? ''), 'Save downloads it')

  console.log('== hearts, Not in our story and removing (C1 to C5)')
  const stamp = (await view(A.code, amaKey)).stamp
  r = await call('GET', `/api/memories/${A.code}?since=${stamp}`, { key: amaKey })
  check(r.json?.same === true, '?since= answers { same } when nothing changed')
  check((await act(A.code, esiKey, { do: 'heart', item: first })).status === 200 && (await act(A.code, esiKey, { do: 'heart', item: first })).status === 200, 'a heart, twice, counts once')
  v = await view(A.code, esiKey)
  check(v.items.find(i => i.id === first)?.hearts === 1 && v.items.find(i => i.id === first)?.hearted === true && v.stamp !== stamp, 'one heart; the stamp moved')
  r = await act(A.code, kojoKey, { do: 'remove', item: first })
  check(r.status === 403 && r.json?.statusMessage?.startsWith('Only the person who added it, or an organiser'), `a member can't remove someone else's (${r.status})`)
  check(!(await view(A.code, kojoKey)).items.find(i => i.id === first)?.canRemove, 'and isn\'t offered Remove')
  r = await act(A.code, kojoKey, { do: 'hide', item: first })
  check(r.status === 200 && (await view(A.code, amaKey)).items.find(i => i.id === first)?.hidden === true, 'any member marks Not in our story; it stays in the album')
  r = await act(A.code, esiKey, { do: 'unhide', item: first })
  check(r.status === 403 && r.json?.statusMessage === 'Only the person who marked it, or an organiser, can put it back in the story.', `someone else can't put it back (${r.status})`)
  r = await act(A.code, amaKey, { do: 'unhide', item: first })
  check(r.status === 200 && (await view(A.code, amaKey)).items.find(i => i.id === first)?.hidden === false, 'an organiser can')
  check((await act(A.code, kojoKey, { do: 'hide', item: first })).status === 200 && (await act(A.code, kojoKey, { do: 'unhide', item: first })).status === 200, 'and the one who set it can')
  r = await call('POST', `/api/memories/${A.code}/act`, { cookie: amaKey, body: { do: 'heart', item: first } })
  check(r.status === 401, `the cookie alone changes nothing (${r.status})`)

  const row = (await db.query('SELECT object_key, small_key FROM memory_item WHERE id = $1', [first])).rows[0]
  check(existsSync(join(UPLOADS, row.object_key)) && existsSync(join(UPLOADS, row.small_key)), 'both copies are in the store before removing')
  r = await act(A.code, amaKey, { do: 'remove', item: first })
  check(r.status === 200, `the adder removes their own (${r.status})`)
  check(!existsSync(join(UPLOADS, row.object_key)) && !existsSync(join(UPLOADS, row.small_key)), 'both stored copies are gone, not hidden')
  r = await call('GET', `/api/memories/${A.code}/items/${first}`, { cookie: amaKey })
  check(r.status === 404 && !(await view(A.code, kojoKey)).items.some(i => i.id === first), `its address answers 404, and it's gone for everyone (${r.status})`)
  const audit = (await db.query("SELECT user_id, details FROM audit_log WHERE category = 'memories' AND target_id = $1", [first])).rows
  check(audit.length === 1 && !/Ama|Kojo|\+233|\.jpg/.test(audit[0].details), `audited once, ids only (${audit.length})`)
  r = await act(A.code, amaKey, { do: 'remove', item: oldPhoto })
  check(r.status === 200, `an organiser removes anyone's (${r.status})`)

  console.log('== the limits (A10)')
  const esi = (await db.query('SELECT m.id FROM memory_member m JOIN group_member g ON g.id = m.group_member_id WHERE g.first_name = $1 AND m.group_id = $2', ['Esi', A.id])).rows[0].id
  await db.query("INSERT INTO memory_item (id, group_id, member_id, kind, taken_at, size, type, object_key, client_id) SELECT gen_random_uuid(), $1, $2, 'photo', now(), 1, 'image/jpeg', 'memories/none/' || g, 'fill-' || g FROM generate_series(1, 58) g", [A.id, esi])
  r = await add(A.code, esiKey, jpeg(4), { small: jpeg(4) })
  check(r.status === 201, `the 60th from one member goes in (${r.status})`)
  r = await add(A.code, esiKey, jpeg(4), { small: jpeg(4) })
  check(r.status === 409 && r.json?.statusMessage?.startsWith('You\'ve added 60'), `the 61st is refused, plainly (${r.status})`)
  const ama = (await db.query('SELECT m.id FROM memory_member m JOIN group_member g ON g.id = m.group_member_id WHERE g.first_name = $1 AND m.group_id = $2', ['Ama', A.id])).rows[0].id
  const n = (await db.query('SELECT count(*)::int AS n FROM memory_item WHERE group_id = $1', [A.id])).rows[0].n
  await db.query("INSERT INTO memory_item (id, group_id, member_id, kind, taken_at, size, type, object_key, client_id) SELECT gen_random_uuid(), $1, $2, 'photo', now(), 1, 'image/jpeg', 'memories/none/a' || g, 'fill-a-' || g FROM generate_series(1, $3::int) g", [A.id, ama, 300 - n])
  r = await add(A.code, kojoKey, jpeg(4), { small: jpeg(4) })
  check(r.status === 409 && r.json?.statusMessage?.startsWith('The album has 300'), `the 301st for the album is refused (${r.status})`)
  await db.query("DELETE FROM memory_item WHERE group_id = $1 AND client_id LIKE 'fill-%'", [A.id])

  console.log('== Save everything (D3)')
  r = await call('GET', `/api/memories/${A.code}/all?count=1`, { cookie: kojoKey })
  check(r.json?.parts === 1, `one part (${r.text})`)
  r = await call('GET', `/api/memories/${A.code}/all`, { cookie: kojoKey })
  const dir = mkdtempSync(join(tmpdir(), 'album-'))
  writeFileSync(join(dir, 'all.zip'), r.buf)
  let names = []
  try {
    execFileSync('unzip', ['-tq', join(dir, 'all.zip')])
    names = execFileSync('unzip', ['-Z1', join(dir, 'all.zip')]).toString().trim().split('\n')
  }
  catch { /* checked below */ }
  const left = (await view(A.code, kojoKey)).items.length
  check(r.status === 200 && r.headers.get('content-type') === 'application/zip' && names.length === left && left === 3, `one zip of every item the member can see, none removed (${names.length} of ${left})`)

  console.log('== leaving the plan ends the album for that person')
  const kojoGm = A.members.Kojo.id
  // Kojo asked for the anniversary note before leaving: none may come (D240)
  const kojoNote = await call('POST', `/api/memories/${A.code}/remind`, { key: kojoKey, body: { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/ci-memories-left', keys: { p256dh: createECDH('prime256v1').generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') } } }, headers: { origin: H } })
  check(kojoNote.status === 200, `a member asks for the note (${kojoNote.status})`)
  await db.query('UPDATE group_member SET left_at = now() WHERE id = $1', [kojoGm])
  r = await call('GET', `/api/memories/${A.code}`, { key: kojoKey })
  check(r.status === 404, `a member who left the plan: 404 (${r.status})`)
  check((await view(A.code, amaKey)).items.some(i => i.byName === 'a friend'), 'what they added stays, credited to "a friend"')

  console.log('== Remind me on this phone (D5)')
  const phoneKey = () => createECDH('prime256v1').generateKeys().toString('base64url')
  const sub = n => ({ endpoint: `https://fcm.googleapis.com/fcm/send/ci-memories-${n}`, keys: { p256dh: phoneKey(), auth: randomBytes(16).toString('base64url') } })
  r = await call('POST', `/api/memories/${A.code}/remind`, { key: amaKey, body: { subscription: sub(1) } })
  check(r.status === 403, `not from the site's own page: 403 (${r.status})`)
  r = await call('POST', `/api/memories/${A.code}/remind`, { key: amaKey, body: { subscription: { ...sub(1), endpoint: 'https://example.com/push' } }, headers: { origin: H } })
  check(r.status === 400, `not a push service: 400 (${r.status})`)
  r = await call('POST', `/api/memories/${A.code}/remind`, { key: amaKey, body: { subscription: sub(1) }, headers: { origin: H } })
  const r2 = await call('POST', `/api/memories/${A.code}/remind`, { key: esiKey, body: { subscription: sub(2) }, headers: { origin: H } })
  check(r.status === 200 && r2.status === 200, `two phones ask for the note (${r.status} ${r2.status})`)
  const reminders = (await db.query('SELECT allowlisted FROM memory_reminder WHERE group_id = $1 ORDER BY allowlisted DESC', [A.id])).rows.map(x => x.allowlisted)
  check(JSON.stringify(reminders) === '[true,false,false]', `the allowlisted number is kept as a yes, the others as a no, no number (${reminders})`)
  await db.query("UPDATE group_plan SET ends_on = (current_date - interval '1 year')::date, on_date = (current_date - interval '1 year')::date WHERE id = $1", [A.id])
  let done = await runJob('memories.anniversary') && (await db.query('SELECT count(*)::int AS n FROM memory_reminder WHERE group_id = $1 AND sent_at IS NOT NULL', [A.id])).rows[0].n === 2
  const leftNote = (await db.query("SELECT sent_at FROM memory_reminder WHERE endpoint LIKE '%ci-memories-left'")).rows[0]
  check(leftNote && leftNote.sent_at === null, 'no note for the member who left the plan')
  await db.query('UPDATE group_member SET left_at = null WHERE id = $1', [kojoGm])
  await db.query("DELETE FROM memory_reminder WHERE endpoint LIKE '%ci-memories-left'")
  const out = (await db.query('SELECT allowlisted, outcome FROM memory_reminder WHERE group_id = $1', [A.id])).rows
  check(done && out.find(o => !o.allowlisted)?.outcome === 'held' && (!out.find(o => o.allowlisted) || out.find(o => o.allowlisted).outcome !== 'held'), `on the anniversary: held for the phone off the allowlist, tried for the one on it (${JSON.stringify(out)})`)
  const sentAt = (await db.query('SELECT max(sent_at) AS t FROM memory_reminder WHERE group_id = $1', [A.id])).rows[0].t
  check(await runJob('memories.anniversary'), 'the job runs again')
  const after = (await db.query('SELECT max(sent_at) AS t, count(*) FILTER (WHERE sent_at IS NULL)::int AS open FROM memory_reminder WHERE group_id = $1', [A.id])).rows[0]
  check(String(after.t) === String(sentAt) && after.open === 0, 'a second run sends nothing')

  console.log('== after 60 days and at 13 months (D1, D4)')
  await db.query("UPDATE group_plan SET ends_on = current_date - 61, on_date = current_date - 61 WHERE id = $1", [A.id])
  await db.query("UPDATE group_member SET first_name = 'Guest', phone = null, token_hash = null WHERE group_id = $1", [A.id])
  await db.query('UPDATE group_plan SET forgotten_at = now() WHERE id = $1', [A.id])
  v = await view(A.code, esiKey)
  check(v?.items?.length === 3 && v.items.every(i => i.byName === 'a friend'), `61 days on, after D160 forgets the names: the album opens and credits read "a friend" (${v?.items?.length})`)
  r = await call('POST', `/api/memories/${A.code}/key`, { key: esiKey })
  check(r.status === 200, `the phone's key still renews its cookie (${r.status})`)
  r = await act(A.code, esiKey, { do: 'remove', item: clipId })
  check(r.status === 200, `and the adder can still remove their own (${r.status})`)

  console.log('== the guest of honour of a surprise (H1 to H6, #588, D258)')
  const S = await makeGroup(1, [{ name: 'Abena', phone: '+233240000091', role: 'organiser' }, { name: 'Kofi', phone: '+233240000090' }], 'Afia\'s surprise')
  await db.query('UPDATE group_plan SET surprise = $2, surprise_code = $3 WHERE id = $1', [S.id, { forName: 'Afia', tease: 'Pack light', showDate: true, showPickup: true, reveal: 'each', opened: [], clues: {} }, newCode()])
  const abenaKey = await keyFor(S, 'Abena')
  const kofiKey = await keyFor(S, 'Kofi')
  let sv = await view(S.code, abenaKey)
  check(sv?.honour?.name === 'Afia' && sv.honour.inAlbum === false && sv.people === 2, `an organiser of a surprise is offered to invite Afia; 2 people so far (${JSON.stringify(sv?.honour)} ${sv?.people})`)
  check((await view(S.code, kofiKey))?.honour === null, 'a member who isn\'t an organiser is not offered it')
  const inviteFor = k => call('POST', `/api/memories/${S.code}/invite`, { key: k })
  r = await inviteFor(kofiKey)
  check(r.status === 403, `a member can't make an invite: 403 (${r.status})`)
  r = await call('POST', `/api/memories/${A.code}/invite`, { key: amaKey })
  check(r.status === 409, `a plan that isn't a surprise: 409 (${r.status})`)
  r = await call('POST', `/api/memories/${S.code}/invite`, { cookie: abenaKey })
  check(r.status === 401, `the album's cookie alone makes no invite: 401 (${r.status})`)
  const inv1 = await inviteFor(abenaKey)
  const t1 = inv1.json?.path?.slice(3)
  check(inv1.status === 200 && /^\/m\/[\w-]{22}$/.test(inv1.json?.path ?? '') && inv1.json?.forName === 'Afia', `an organiser makes a link /m/<22 characters> (${inv1.status})`)
  check(Math.abs(Date.parse(inv1.json?.expiresAt) - (Date.now() + 7 * 86_400_000)) < 120_000, 'it works for 7 days')
  const inv2 = await inviteFor(abenaKey)
  const t2 = inv2.json?.path?.slice(3)
  r = await call('GET', `/api/album-invites/${t1}`)
  check(r.status === 404, `making another ends the unused one: 404 (${r.status})`)
  r = await call('GET', `/api/album-invites/${t2}`)
  check(r.status === 200 && r.json?.forName === 'Afia' && r.json?.title === 'Afia\'s surprise' && !JSON.stringify(r.json).includes(S.code), `the invite's page reads the first name and the trip, never the group's code (${r.status})`)
  check(r.headers.get('cache-control')?.includes('no-store') && /noindex/.test(r.headers.get('x-robots-tag') ?? ''), 'the invite is never cached or indexed')
  r = await call('GET', `/api/album-invites/${t2}`)
  const invitePage = await call('GET', `/m/${t2}`)
  check(r.status === 200 && invitePage.status === 200 && invitePage.buf.toString().includes('noindex') && invitePage.buf.toString().includes('Afia'), `reading it again and opening its page (a link preview) spend nothing (${r.status} ${invitePage.status})`)
  const red = await call('POST', `/api/album-invites/${t2}`)
  afiaKey = red.json?.key
  const redCookies = red.headers.getSetCookie?.() ?? []
  check(red.status === 200 && red.json?.code === S.code && /^[\w-]{40,60}$/.test(afiaKey ?? '') && redCookies.length === 2 && redCookies.every(c => /HttpOnly/i.test(c) && /SameSite=Strict/i.test(c)), `Open the album spends it: this phone's own key and the album's cookies (${red.status})`)
  r = await call('POST', `/api/album-invites/${t2}`)
  const madeUp = await call('POST', `/api/album-invites/${token().slice(0, 22)}`)
  check(r.status === 404 && said(r) === said(madeUp), `a second tap, and a made-up invite: the same 404 (${r.status} ${madeUp.status})`)
  r = await add(S.code, afiaKey, jpeg(1), { small: jpeg(1), takenAt: `${S.date}T11:00:00Z` })
  await add(S.code, kofiKey, jpeg(2), { small: jpeg(2), takenAt: `${S.date}T12:00:00Z` })
  sv = await view(S.code, afiaKey)
  const afiaItem = sv?.items?.find(i => i.by === sv.me.id)
  const kofiItem = sv?.items?.find(i => i.by !== sv.me.id)
  check(sv?.me?.honour === true && sv.me.organiser === false && sv.people === 3 && afiaItem?.byName === 'Afia' && sv.honour === null, `Afia is in the album: adds, credited Afia, 3 people, not an organiser (${sv?.people} ${afiaItem?.byName})`)
  check((await view(S.code, abenaKey))?.honour?.inAlbum === true, 'the organiser sees that Afia has opened it')
  r = await act(S.code, afiaKey, { do: 'remove', item: kofiItem?.id })
  const afiaInvite = await inviteFor(afiaKey)
  check(r.status === 403 && afiaInvite.status === 403, `Afia can't remove Kofi's photo or make invites: 403 (${r.status} ${afiaInvite.status})`)
  r = await act(S.code, afiaKey, { do: 'heart', item: kofiItem?.id })
  check(r.status === 200, `Afia hearts Kofi's photo (${r.status})`)
  const inv3 = await inviteFor(abenaKey)
  await db.query("UPDATE memory_invite SET expires_at = now() - interval '1 minute' WHERE group_id = $1 AND used_at IS NULL", [S.id])
  r = await call('POST', `/api/album-invites/${inv3.json?.path?.slice(3)}`)
  check(r.status === 404, `an invite after its 7 days: 404 (${r.status})`)
  const inv4 = await inviteFor(abenaKey)
  const phone2 = await call('POST', `/api/album-invites/${inv4.json?.path?.slice(3)}`)
  check(phone2.status === 200 && (await call('GET', `/api/memories/${S.code}`, { key: afiaKey })).status === 200 && (await view(S.code, phone2.json?.key))?.me?.id === sv.me.id, 'a second phone gets its own key as the same Afia; the first still opens it (D243)')
  r = await call('POST', `/api/groups/${S.code}/join`, { body: { firstName: 'Late', phone: '+44 7700 900555' } })
  check(r.status === 403 && /takes no one new/.test(r.text), `from its first day a surprise takes no one new, so holding the plan's code opens nothing (${r.status})`)
  const inv5 = await inviteFor(abenaKey)
  r = await call('POST', `/api/groups/${S.code}/act`, { token: S.members.Abena.token, body: { do: 'surprise', on: false } })
  const off = await call('POST', `/api/album-invites/${inv5.json?.path?.slice(3)}`)
  sv = await view(S.code, afiaKey)
  check(r.status === 200 && off.status === 404 && sv?.items?.find(i => i.by === sv.me.id)?.byName === 'a friend' && sv.me.honour === false, `turned off by an organiser: an unused invite opens nothing; Afia keeps the album as "a friend" (${r.status} ${off.status})`)
  await db.query('UPDATE group_plan SET surprise = $2, surprise_code = $3 WHERE id = $1', [S.id, { forName: 'Ama', tease: 'Again', showDate: true, showPickup: true, reveal: 'each', opened: [], clues: {} }, newCode()])
  sv = await view(S.code, abenaKey)
  check(sv?.honour?.name === 'Ama' && sv.honour.inAlbum === false && sv.items.every(i => i.byName !== 'Ama'), `a new surprise on the plan starts with no guest of honour in the album, and Afia's photos aren't credited to Ama (${JSON.stringify(sv?.honour)})`)
  const inviteAudit = (await db.query("SELECT action, details FROM audit_log WHERE category = 'memories' AND action IN ('memory_invite_made', 'memory_invite_used') AND details LIKE $1", [`%${S.id}%`])).rows
  check(inviteAudit.filter(x => x.action === 'memory_invite_used').length === 2 && inviteAudit.length === 7 && !inviteAudit.some(x => [t1, t2].some(t => x.details.includes(t))), `audited with ids, never the link (${inviteAudit.length} rows)`)

  // The earliest last day whose 13 months aren't over: on 31 December, 13 months before is 30 November, whose 13 months ended yesterday, on the 30th (docs/code/55, Month ends)
  const keepUntil = (await db.query("SELECT min(d)::date::text AS d FROM generate_series(current_date - interval '13 months', current_date - interval '12 months', interval '1 day') d WHERE (d + interval '13 months')::date >= current_date")).rows[0].d
  await db.query('UPDATE group_plan SET ends_on = $2, on_date = $2 WHERE id = $1', [A.id, keepUntil])
  check(await runJob('memories.retention'), 'the nightly job runs')
  const still = (await db.query('SELECT count(*)::int AS n FROM memory_item WHERE group_id = $1', [A.id])).rows[0].n
  check(still === 2, `a trip that ended ${keepUntil}, its 13 months not over: nothing is destroyed (${still} items)`)
  const keys = (await db.query('SELECT object_key FROM memory_item WHERE group_id = $1', [A.id])).rows.map(x => x.object_key)
  await db.query("UPDATE group_plan SET ends_on = ends_on - 2, on_date = on_date - 2 WHERE id = $1", [A.id])
  done = await runJob('memories.retention') && (await db.query('SELECT count(*)::int AS n FROM memory_member WHERE group_id = $1', [A.id])).rows[0].n === 0
  const items = (await db.query('SELECT count(*)::int AS n FROM memory_item WHERE group_id = $1', [A.id])).rows[0].n
  check(done && items === 0 && keys.every(k => !existsSync(join(UPLOADS, k))), `two days later the nightly job destroyed every item, its stored copies and every key (${items} items)`)
  r = await call('GET', `/api/memories/${A.code}`, { key: amaKey })
  check(r.status === 404, `the album no longer opens (${r.status})`)
  check((await db.query('SELECT count(*)::int AS n FROM group_plan WHERE id = $1', [A.id])).rows[0].n === 1, 'the plan itself stays')

  console.log('== the sys-admin routes')
  r = await call('POST', '/api/admin/memories/run', { body: { job: 'retention', confirm: true } })
  const r3 = await call('POST', '/api/admin/memories/remove', { body: { address: `/api/memories/${B.code}/items/x`, confirm: true } })
  check(r.status === 401 && r3.status === 401, `signed out: 401 (${r.status} ${r3.status})`)

  if (process.env.KEEP_ALBUM === '1') {
    // An album with photos for axe and Lighthouse: Yaw's, with four photos and a clip
    for (const p of [1, 2, 3, 4]) await add(B.code, yawKey, jpeg(p), { small: jpeg(p), takenAt: `${B.date}T1${p}:00:00Z` })
    await add(B.code, yawKey, clip(12), { type: 'video/mp4', small: jpeg(3), takenAt: `${B.date}T15:00:00Z` })
    // ...a photographer's set of two on its own shelf (#587), so the gates measure it too
    const shooter = (await db.query('SELECT id FROM organization WHERE is_partner ORDER BY slug LIMIT 1')).rows[0]
    if (shooter) {
      const pm = (await db.query('INSERT INTO memory_member (id, group_id, partner_organization_id, role) VALUES (gen_random_uuid(), $1, $2, \'member\') RETURNING id', [B.id, shooter.id])).rows[0].id
      for (const p of [1, 2]) {
        const id = randomUUID()
        const full = `memories/${B.id}/${id}.jpg`
        const small = `memories/${B.id}/${id}.t.jpg`
        for (const k of [full, small]) {
          mkdirSync(dirname(join(UPLOADS, k)), { recursive: true })
          writeFileSync(join(UPLOADS, k), jpeg(p))
        }
        await db.query('INSERT INTO memory_item (id, group_id, member_id, kind, shelf, supplier_organization_id, taken_at, size, type, object_key, small_key, client_id) VALUES ($1, $2, $3, \'photo\', \'partner\', $4, $5, $6, \'image/jpeg\', $7, $8, $9)', [id, B.id, pm, shooter.id, `${B.date}T16:0${p}:00Z`, jpeg(p).length, full, small, `kept-${id.slice(0, 8)}`])
      }
    }
    const firstB = (await view(B.code, yawKey)).items[0].id
    await act(B.code, yawKey, { do: 'heart', item: firstB })
    keep = B.code
    // ...and a surprise, so the gates also measure the organiser's invite line and the guest of honour's invite page (D258)
    await db.query('UPDATE group_plan SET surprise = $2, surprise_code = $3 WHERE id = $1', [B.id, { forName: 'Akos', tease: 'Bring a hat', showDate: true, showPickup: true, reveal: 'each', opened: [], clues: {} }, newCode()])
    const kept = await call('POST', `/api/memories/${B.code}/invite`, { key: yawKey })
    check(kept.status === 200 && /^\/m\/[\w-]{22}$/.test(kept.json?.path ?? ''), `the kept album's invite page is there for the gates (${kept.status})`)
    writeFileSync('.memories-page', `/g/${B.code}/memories ${kept.json?.path ?? ''}\n`)
    writeFileSync('.memories-key', `${yawKey}\n`)
  }

  console.log('== an album\'s limits are settings, and an album keeps the ones of its first item (#662, D276)')
  {
    rulesWas = (await db.query(`SELECT value FROM platform_setting WHERE key = 'rules.memories'`)).rows[0]?.value ?? null
    // An album started under the defaults, before the change
    const O = await makeGroup(2, [{ name: 'Ofori', phone: '+233240000088', role: 'organiser' }], 'Old limits')
    const oforiKey = await keyFor(O, 'Ofori')
    await add(O.code, oforiKey, jpeg(1))
    await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('rules.memories', $1, now()) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`, [{ ...(rulesWas ?? {}), memberMaxItems: 10, clipMaxSeconds: 10, inviteDays: 2 }])
    // The server keeps a group of rules 15 seconds
    await new Promise(r => setTimeout(r, 16_000))
    const N = await makeGroup(2, [{ name: 'Nana', phone: '+233240000089', role: 'organiser' }], 'New limits')
    const nanaKey = await keyFor(N, 'Nana')
    let v = await view(N.code, nanaKey)
    check(v?.limits?.member === 10 && v.limits.clipSeconds === 10 && v.limits.inviteDays === 2 && v.me.left === 10, `a new album shows System's limits now (${JSON.stringify(v?.limits)})`)
    let r = await add(N.code, nanaKey, clip(15), { type: 'video/mp4' })
    check(r.status === 413 && r.json?.statusMessage === 'That clip is over 10 seconds', `a 15-second clip over the 10 set → 413 (${r.status} ${r.json?.statusMessage})`)
    for (let i = 0; i < 10; i++) await add(N.code, nanaKey, jpeg(i % 3 + 1))
    r = await add(N.code, nanaKey, jpeg(1))
    check(r.status === 409 && r.json?.statusMessage === 'You\'ve added 10, the most one person can add to an album. Remove one to add another.', `the 11th → 409 with the set number (${r.status} ${r.json?.statusMessage})`)
    const kept = (await db.query('SELECT memory_rules FROM group_plan WHERE id = $1', [N.id])).rows[0]?.memory_rules
    check(kept?.memberMaxItems === 10 && kept?.clipMaxSeconds === 10, `the album kept its limits with its first item (${JSON.stringify(kept)})`)
    // System changes: the album keeps its own; an album filled before (A) reads as the defaults
    await db.query(`UPDATE platform_setting SET value = $1, updated_at = now() WHERE key = 'rules.memories'`, [{ ...(rulesWas ?? {}), memberMaxItems: 100 }])
    await new Promise(r => setTimeout(r, 16_000))
    r = await add(N.code, nanaKey, jpeg(2))
    check(r.status === 409, `with 100 set since, the album still stops at its own 10 (${r.status})`)
    // An album with items from before the setting keeps none: it reads as the defaults
    await db.query('UPDATE group_plan SET memory_rules = NULL WHERE id = $1', [O.id])
    v = await view(O.code, oforiKey)
    check(v?.limits?.member === 60 && v.limits.clipSeconds === 30, `an album with items from before keeps the defaults (${JSON.stringify(v?.limits)})`)
  }

  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(!['240000099', '240000098', '240000097', '240000092', '240000091', '240000090'].some(p => log.includes(p)) && ![amaKey, kojoKey, esiKey, afiaKey].some(k => log.includes(k)) && !log.includes('fcm/send/ci-memories'), 'the server log has no phone, album key or push address')
  }
}
finally {
  if (rulesWas === null) await db.query(`DELETE FROM platform_setting WHERE key = 'rules.memories'`).catch(() => {})
  else if (rulesWas) await db.query(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.memories'`, [rulesWas]).catch(() => {})
  await nightly.stop({ graceful: false }).catch(() => {})
  for (const code of groups.filter(c => c !== keep)) {
    const g = (await db.query('SELECT id FROM group_plan WHERE code = $1', [code])).rows[0]
    if (!g) continue
    // The check's own albums: stored copies first, then the rows (memory_item keeps a plan from being deleted under it)
    for (const k of (await db.query('SELECT object_key, small_key FROM memory_item WHERE group_id = $1', [g.id])).rows) {
      for (const p of [k.object_key, k.small_key].filter(Boolean)) {
        try { execFileSync('rm', ['-f', join(UPLOADS, p)]) } catch { /* gone */ }
      }
    }
    await db.query('DELETE FROM memory_item WHERE group_id = $1', [g.id])
    await db.query('DELETE FROM group_plan WHERE id = $1', [g.id])
  }
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} memories check(s) failed`)
  process.exit(1)
}
console.log('\nAll memories checks passed')
