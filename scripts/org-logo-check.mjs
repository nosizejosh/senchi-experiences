#!/usr/bin/env node
/**
 * Organisation logos (#751), against a production build with the local file
 * store:
 *
 * - signed out, a member and a business still applying can't upload;
 * - what isn't a picture is refused by its bytes, as are 2 MB;
 * - the owner's picture is kept as WebP at a lasting address, its shape
 *   unchanged, saved on the organisation and served to anyone;
 * - a second one takes the first off the store and its address stops working;
 * - a blob: address can't be saved;
 * - Settings → Organization in a real browser: choose, see it, reload.
 *
 *   NODE_ENV=test node scripts/org-logo-check.mjs [base-url]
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
const adminEmail = adminEmails.split(',')[0].trim()
const suffix = randomUUID().slice(0, 6)
const PASSWORD = `Lg-${suffix}-Passw0rd!`
const admin = person(H)
const users = []
const orgs = []
let ip = 0
let chrome = null

/** A signed-in person with `role` in their own organisation; a host unless `applying` */
async function someone(name, role, orgId) {
  const email = `logo-${name}-${suffix}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password: PASSWORD, name: `Logo ${name}`, role: 'user' })
  const id = (await db.query('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [email])).rows[0].id
  users.push(id)
  await db.query('INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, $3, now())', [orgId, id, role])
  const r = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': H, 'x-real-ip': `10.95.0.${++ip}` }, body: JSON.stringify({ email, password: PASSWORD }) })
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  return { id, email, cookie: r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ') }
}
async function business(name, isHost) {
  const slug = `logo-${name}-${suffix}`
  const id = (await db.query('INSERT INTO organization (id, name, slug, is_host, created_at) VALUES (gen_random_uuid(), $1, $2, $3, now()) RETURNING id', [`Logo ${name} ${suffix}`, slug, isHost])).rows[0].id
  orgs.push(id)
  return { id, slug }
}
const as = (who, path, o = {}) => fetch(H + path, { redirect: 'manual', ...o, headers: { origin: H, ...(who ? { cookie: who.cookie } : {}), ...(o.headers ?? {}) } })
const send = (who, bytes, name = 'logo.png', type = 'image/png') => {
  const f = new FormData()
  f.append('file', new Blob([bytes], { type }), name)
  return as(who, '/api/org/logo', { method: 'POST', body: f })
}
const kept = id => existsSync(join(UPLOADS, 'org-logos', id)) ? readdirSync(join(UPLOADS, 'org-logos', id)) : []
const logoOf = async id => (await db.query('SELECT logo FROM organization WHERE id = $1', [id])).rows[0]?.logo ?? null

try {
  const r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const host = await business('host', true)
  const applying = await business('applying', false)
  const owner = await someone('owner', 'owner', host.id)
  const member = await someone('member', 'member', host.id)
  const stranger = await someone('stranger', 'owner', applying.id)
  const picture = await sharp({ create: { width: 900, height: 300, channels: 4, background: '#0044cc' } }).png().toBuffer()

  console.log('== who may upload')
  let s = await send(null, picture)
  check(s.status === 401, `signed out: 401 (${s.status})`)
  s = await send(member, picture)
  check(s.status === 403, `a member: 403 (${s.status})`)
  s = await send(stranger, picture)
  check(s.status === 403 && /approves your business/.test(await s.text()), `a business not yet approved: 403 (${s.status})`)

  console.log('== only pictures, told by their bytes')
  s = await send(owner, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'logo.png')
  check(s.status === 415, `an SVG named .png: 415 (${s.status})`)
  s = await send(owner, picture.subarray(0, 60))
  check(s.status === 422, `a cut-off PNG: 422 (${s.status})`)
  s = await send(owner, Buffer.concat([picture, Buffer.alloc(2 * 1024 * 1024)]))
  check(s.status === 413, `2 MB: 413 (${s.status})`)
  check(await logoOf(host.id) === null && kept(host.id).length === 0, 'nothing was saved by any of them')

  console.log('== saved at a lasting address')
  s = await send(owner, picture)
  const first = (await s.json()).logo
  check(s.status === 200 && first?.startsWith(`/api/org-logo/${host.id}/`) && await logoOf(host.id) === first, `saved on the organisation (${s.status} ${first})`)
  const seen = await as(null, first)
  const bytes = Buffer.from(await seen.arrayBuffer())
  const m = await sharp(bytes).metadata()
  check(seen.status === 200 && seen.headers.get('content-type') === 'image/webp' && seen.headers.get('x-content-type-options') === 'nosniff', `served to anyone as WebP, nosniff (${seen.status})`)
  check(m.format === 'webp' && m.width === 512 && m.height === 171, `shape kept: ${m.width} × ${m.height}`)
  const gif = await sharp(picture).gif().toBuffer()
  s = await send(owner, gif, 'logo.gif', 'image/gif')
  const second = (await s.json()).logo
  check(s.status === 200 && second !== first && kept(host.id).length === 1, `a GIF replaces it, one copy kept (${s.status})`)
  check((await as(null, first)).status === 404 && (await as(null, second)).status === 200, 'the old address stops working, the new one works')
  check((await as(null, `/api/org-logo/${applying.id}/${second.split('/').at(-1)}`)).status === 404, 'a logo\'s id under another organisation: 404')

  console.log('== a blob: address is never saved')
  const patch = body => as(owner, '/api/org/update', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  s = await patch({ logo: `blob:${H}/1234` })
  check(s.status === 400 && await logoOf(host.id) === second, `refused (${s.status})`)
  s = await patch({ name: `Logo host renamed ${suffix}` })
  check(s.status === 200 && await logoOf(host.id) === second, `renaming leaves the logo (${s.status})`)

  console.log('== an uploaded logo is replaced only by another upload, so no copy is left behind')
  for (const logo of ['https://example.com/a.png', null]) {
    s = await patch({ logo })
    check(s.status === 400 && await logoOf(host.id) === second && kept(host.id).length === 1, `update with ${logo} refused (${s.status})`)
  }

  console.log('== an invitation shows it before sign-in')
  const invite = (await db.query(`INSERT INTO invitation (id, organization_id, email, role, status, expires_at, inviter_id) VALUES (gen_random_uuid(), $1, $2, 'member', 'pending', now() + interval '1 day', $3) RETURNING id`, [host.id, `logo-invitee-${suffix}@example.com`, owner.id])).rows[0].id

  console.log('== Settings → Organization in a browser')
  chrome = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
  for (const [size, viewport] of [['laptop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
    const ctx = await chrome.newContext({ viewport })
    await ctx.addCookies(owner.cookie.split('; ').map(kv => ({ name: kv.slice(0, kv.indexOf('=')), value: kv.slice(kv.indexOf('=') + 1), url: H })))
    const page = await ctx.newPage()
    await page.goto(`${H}/admin/${host.slug}/settings/organization`, { waitUntil: 'networkidle' })
    const before = await logoOf(host.id)
    const picker = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose' }).click()
    await (await picker).setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: picture })
    await page.getByText('Logo saved').first().waitFor({ timeout: 10_000 })
    await page.reload({ waitUntil: 'networkidle' })
    const now = await logoOf(host.id)
    const shown = await page.locator(`form#org-settings img[src="${now}"]`).evaluate(async (i) => { await i.decode(); return i.naturalWidth })
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/settings-logo-${size}.png` })
    check(now !== before && shown === 512, `${size}: chosen, saved and there after a reload`)
    // A text file named .png: refused in words, and the logo stays
    const again = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose' }).click()
    await (await again).setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
    await page.getByText('Choose a JPG, PNG, GIF or WebP picture').first().waitFor({ timeout: 10_000 })
    const big = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose' }).click()
    await (await big).setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.alloc(2 * 1024 * 1024) })
    await page.getByText('That logo is over 1 MB. Choose a smaller one.').first().waitFor({ timeout: 10_000 })
    check(await logoOf(host.id) === now, `${size}: a wrong or big file is refused in words`)
    await ctx.close()
  }
  const outside = await chrome.newPage()
  await outside.goto(`${H}/accept-invitation/${invite}`, { waitUntil: 'networkidle' })
  const onInvitation = await outside.locator(`img[src="${await logoOf(host.id)}"]`).evaluate(async (i) => { await i.decode(); return i.naturalWidth })
  check(onInvitation === 512, 'the invitation shows it, signed out')
}
catch (e) {
  console.error(e)
  failures.push(String(e?.message ?? e))
}
finally {
  await chrome?.close()
  if (users.length) {
    await db.query('DELETE FROM invitation WHERE inviter_id = ANY($1)', [users])
    for (const table of ['member', 'session', 'account']) await db.query(`DELETE FROM ${table} WHERE user_id = ANY($1)`, [users])
    await db.query('DELETE FROM "user" WHERE id = ANY($1)', [users])
  }
  if (orgs.length) await db.query('DELETE FROM organization WHERE id = ANY($1)', [orgs])
  await db.end()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll organisation logo checks passed')
process.exit(failures.length ? 1 : 0)
