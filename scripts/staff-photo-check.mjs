#!/usr/bin/env node
/**
 * Staff profile photos (#501, D296), against a production build with the
 * local file store:
 *
 * - signed out, nothing: no upload, no removal, no photo;
 * - what isn't a photo is refused by its bytes whatever its name says (SVG,
 *   text, a cut-off JPEG, 13 MB, a tiny file that unpacks to 144 megapixels);
 * - a phone's sideways photo with a place hidden in it is kept as a small
 *   upright square WebP with nothing hidden, and shows in the person's
 *   session and in the team's member list at once;
 * - a teammate and a sys-admin see it; someone in no shared organisation
 *   gets the same 404 as for a photo that isn't there;
 * - a new photo takes the old copy off the store and its address stops
 *   working; so do Remove and deleting the person;
 * - Settings → Profile in a real browser: choose, see it, remove it.
 *
 *   NODE_ENV=test node scripts/staff-photo-check.mjs [base-url]
 *
 * Needs the smoke test's environment, run where the server's uploads folder
 * is, and Chrome (CHROME_PATH elsewhere). Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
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
const UPLOADS = process.env.UPLOADS_DIR ?? 'uploads'
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const adminEmail = adminEmails.split(',')[0].trim()
const suffix = randomUUID().slice(0, 6)
const PASSWORD = `Ph-${suffix}-Passw0rd!`
const admin = person(H)
const users = []
let ip = 0
let twoStepWas = null
let chrome = null

/** Someone signed in, a member of Senchi or of nothing; `raw` keeps the bytes and headers */
async function someone(name, member) {
  const email = `photo-${name}-${suffix}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password: PASSWORD, name: `Photo ${name}`, role: 'user' })
  const id = (await db.query('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [email])).rows[0].id
  users.push(id)
  if (member) await db.query('INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $1, \'member\', now() FROM organization WHERE slug = \'senchi\'', [id])
  const r = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': H, 'x-real-ip': `10.94.0.${++ip}` }, body: JSON.stringify({ email, password: PASSWORD }) })
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  const cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
  return { id, email, cookie }
}
const as = (who, path, o = {}) => fetch(H + path, { redirect: 'manual', ...o, headers: { origin: H, ...(who ? { cookie: who.cookie } : {}), ...(o.headers ?? {}) } })
const send = (who, bytes, name = 'me.jpg', type = 'image/jpeg') => {
  const f = new FormData()
  f.append('file', new Blob([bytes], { type }), name)
  return as(who, '/api/profile/photo', { method: 'POST', body: f })
}
const kept = id => existsSync(join(UPLOADS, 'people', id)) ? readdirSync(join(UPLOADS, 'people', id)) : []
const imageOf = async id => (await db.query('SELECT image FROM "user" WHERE id = $1', [id])).rows[0]?.image ?? null

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const ama = await someone('ama', true)
  const kofi = await someone('kofi', true)
  const stranger = await someone('stranger', false)
  // For the browser: Ama has used up her ten a minute by then
  const esi = await someone('esi', true)

  // A phone's photo: 600 × 900 as stored, turned by its Orientation tag, red on the left as seen, a place and a name hidden in it
  const upright = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#0044cc' } })
    .composite([{ input: { create: { width: 450, height: 600, channels: 3, background: '#cc0000' } }, left: 0, top: 0 }]).png().toBuffer()
  const phone = await sharp(await sharp(upright).rotate(270).png().toBuffer()).jpeg()
    .withExif({ IFD0: { Copyright: 'HIDDEN-NAME' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '6/1 18/1 0/1' } }).withMetadata({ orientation: 6 }).toBuffer()
  const m0 = await sharp(phone).metadata()
  if (m0.orientation !== 6 || !m0.exif) throw new Error('the test photo has no turn or hidden data to lose')

  console.log('== signed out: nothing')
  const [p, d, g] = [await send(null, phone), await as(null, '/api/profile/photo', { method: 'DELETE' }), await as(null, `/api/people/${ama.id}/photo/${randomUUID()}`)]
  check(p.status === 401 && d.status === 401 && g.status === 401, `upload, remove and look: 401 (${p.status} ${d.status} ${g.status})`)

  console.log('== only photos, told by their bytes')
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  let s = await send(ama, svg, 'me.svg', 'image/svg+xml')
  check(s.status === 415, `an SVG → 415 (${s.status})`)
  s = await send(ama, svg, 'me.png', 'image/png')
  check(s.status === 415, `an SVG named .png → 415 (${s.status})`)
  s = await send(ama, Buffer.from('%PDF-1.4 not a photo'), 'me.jpg')
  check(s.status === 415, `a PDF named .jpg → 415 (${s.status})`)
  s = await send(ama, phone.subarray(0, 400))
  check(s.status === 422, `a cut-off JPEG → 422 (${s.status})`)
  s = await send(ama, Buffer.concat([phone, Buffer.alloc(13 * 1024 * 1024)]))
  check(s.status === 413, `13 MB → 413 (${s.status})`)
  const huge = await sharp({ create: { width: 12_000, height: 12_000, channels: 3, background: '#fff' } }).png({ compressionLevel: 9 }).toBuffer()
  s = await send(ama, huge, 'huge.png', 'image/png')
  check(huge.length < 1024 * 1024 && s.status === 422, `144 megapixels in ${Math.round(huge.length / 1024)} KB → 422 (${s.status})`)
  s = await as(ama, '/api/profile/photo', { method: 'POST', body: new FormData() })
  check(s.status === 400, `no file → 400 (${s.status})`)
  s = await as(ama, '/api/auth/update-user', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: 'https://tracker.example/x.png' }) })
  check(s.status === 400, `an address of one's own through update-user is still refused (${s.status})`)
  s = await as(null, '/api/auth/sign-up/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `photo-${randomUUID().slice(0, 6)}@example.com`, password: randomUUID(), name: 'Photo check', image: `/api/people/${ama.id}/photo/${randomUUID()}` }) })
  check(s.status === 400 && /Settings → Profile/.test(await s.text()), `nor through sign-up (${s.status})`)
  check(await imageOf(ama.id) === null && kept(ama.id).length === 0, 'nothing was saved by any of them')

  console.log('== a photo: drawn again, small, upright, nothing hidden')
  s = await send(ama, phone, '../../etc/x.svg', 'image/svg+xml')
  const first = (await s.json()).image
  check(s.status === 200 && first?.startsWith(`/api/people/${ama.id}/photo/`), `saved, whatever its name says (${s.status} ${first})`)
  const seen = await as(kofi, first)
  const bytes = Buffer.from(await seen.arrayBuffer())
  const m = await sharp(bytes).metadata()
  check(seen.status === 200 && seen.headers.get('content-type') === 'image/webp' && seen.headers.get('x-content-type-options') === 'nosniff' && /private/.test(seen.headers.get('cache-control') ?? ''), `a teammate sees it: WebP, nosniff, private (${seen.status} ${seen.headers.get('content-type')})`)
  const again = await as(kofi, first, { headers: { 'if-none-match': seen.headers.get('etag') } })
  const gone = await as(null, first, { headers: { 'if-none-match': seen.headers.get('etag') } })
  check(/no-cache/.test(seen.headers.get('cache-control')) && again.status === 304 && gone.status === 401, `the browser asks each time: not sent twice, and refused once signed out (${again.status} ${gone.status})`)
  // Somebody else's address on your record (as sign-up once allowed) never deletes their copy
  await db.query('UPDATE "user" SET image = $2 WHERE id = $1', [kofi.id, first])
  await as(kofi, '/api/profile/photo', { method: 'DELETE' })
  check((await as(kofi, first)).status === 200 && kept(ama.id).length === 1, 'removing a photo never deletes someone else\'s copy')
  check(m.format === 'webp' && m.width === 256 && m.height === 256 && bytes.length < 40_000, `256 × 256, ${bytes.length} bytes`)
  check(!m.exif && !m.orientation && !bytes.includes('HIDDEN-NAME'), 'no hidden data: no place, no name, no turn left to apply')
  const px = async (x, y) => [...await sharp(bytes).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer()]
  const [left, right] = [await px(20, 128), await px(236, 128)]
  check(left[0] > 150 && left[2] < 80 && right[2] > 150 && right[0] < 80, `upright: red on the left, blue on the right (${left} | ${right})`)
  const session = await (await as(ama, '/api/auth/get-session')).json()
  check(session?.user?.image === first, 'the person\'s own session has it at once')

  console.log('== who may look')
  const sys = await admin('GET', first)
  const no = await as(stranger, first)
  const none = await as(stranger, `/api/people/${ama.id}/photo/${randomUUID()}`)
  check(sys.status === 200 && no.status === 404 && none.status === 404 && await no.text() !== '' , `a sys-admin 200; someone in no shared organisation 404, as for no such photo (${sys.status} ${no.status} ${none.status})`)
  check((await as(kofi, `/api/people/${kofi.id}/photo/${first.split('/').at(-1)}`)).status === 404, 'a photo\'s id under another person: 404')

  console.log('== replaced, removed, deleted: the copy goes')
  await Promise.all([send(ama, phone), send(ama, phone)])
  const second = await imageOf(ama.id)
  check(second !== first && kept(ama.id).length === 1 && kept(ama.id)[0] === `${second.split('/').at(-1)}.webp`, `two at once: one photo kept, the current one (${kept(ama.id).length})`)
  check((await as(kofi, first)).status === 404 && (await as(kofi, second)).status === 200, 'the old address stops working, the new one works')
  s = await as(ama, '/api/profile/photo', { method: 'DELETE' })
  check(s.status === 200 && await imageOf(ama.id) === null && kept(ama.id).length === 0 && (await as(kofi, second)).status === 404, `Remove takes it off and deletes the copy (${s.status})`)
  await send(kofi, phone)
  check(kept(kofi.id).length === 1, 'Kofi has one')
  await db.query('DELETE FROM member WHERE user_id = $1', [kofi.id])
  twoStepWas = (await db.query('SELECT two_factor_enabled FROM "user" WHERE email = $1', [adminEmail])).rows[0].two_factor_enabled
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
  r = await admin('POST', '/api/admin/users/remove', { userId: kofi.id, confirmEmail: kofi.email })
  check(r.status === 200 && kept(kofi.id).length === 0, `deleting a person in System → Users deletes their photo (${r.status})`)
  const audit = (await db.query('SELECT action FROM audit_log WHERE target_id = $1 AND action LIKE \'profile.photo%\' ORDER BY created_at', [ama.id])).rows.map(x => x.action)
  check(audit.filter(a => a === 'profile.photo_set').length === 3 && audit.at(-1) === 'profile.photo_removed', `each change is audited, with no file name (${audit})`)

  s = await send(ama, phone)
  check(s.status === 429, `an eleventh try in a minute → 429 (${s.status})`)

  console.log('== Settings → Profile in a browser')
  chrome = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
  for (const [size, viewport] of [['laptop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
    const ctx = await chrome.newContext({ viewport })
    await ctx.addCookies(esi.cookie.split('; ').map(kv => ({ name: kv.slice(0, kv.indexOf('=')), value: kv.slice(kv.indexOf('=') + 1), url: H })))
    const page = await ctx.newPage()
    await page.goto(`${H}/admin/senchi/settings`, { waitUntil: 'networkidle' })
    const picker = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Add a photo' }).click()
    await (await picker).setFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: phone })
    await page.getByRole('button', { name: 'Change photo' }).waitFor({ timeout: 10_000 })
    const shown = await page.locator(`form#settings img[src^="/api/people/${esi.id}/photo/"]`).evaluate(async (i) => { await i.decode(); return i.naturalWidth })
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/settings-photo-${size}.png` })
    check(shown === 256, `${size}: chosen, saved and shown without a reload`)
    if (size === 'laptop') {
      await page.goto(`${H}/admin/senchi/settings/members`, { waitUntil: 'networkidle' })
      check(await page.locator(`img[src^="/api/people/${esi.id}/photo/"]`).count() > 0, 'the team\'s member list shows it')
      await page.goto(`${H}/admin/senchi/settings`, { waitUntil: 'networkidle' })
    }
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await page.getByRole('button', { name: 'Add a photo' }).waitFor({ timeout: 10_000 })
    check(await imageOf(esi.id) === null, `${size}: removed`)
    await ctx.close()
  }
}
catch (e) {
  console.error(e)
  failures.push(String(e?.message ?? e))
}
finally {
  await chrome?.close()
  if (twoStepWas !== null) await db.query('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [adminEmail, twoStepWas])
  if (users.length) {
    for (const table of ['member', 'session', 'account']) await db.query(`DELETE FROM ${table} WHERE user_id = ANY($1)`, [users])
    await db.query('DELETE FROM "user" WHERE id = ANY($1)', [users])
  }
  await db.end()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll staff photo checks passed')
process.exit(failures.length ? 1 : 0)
