#!/usr/bin/env node
/**
 * Destroying an archived organisation file for good (#494, D190), against a
 * running server and its database. A one-way door (D88), so this proves each
 * block, then the deed:
 *
 * - signed out: 401 on both routes; a sys-admin without two-step sign-in: 403;
 * - refused while the file is still on the list (archive first), when the
 *   name shown isn't the file's name, and while a current partner check
 *   points at it (the list says why);
 * - once the check is archived it is destroyed: the stored copy is gone from
 *   the store, the row's name, link and path are blank, it can't be opened,
 *   the check's page says the document was destroyed, and the audit entry
 *   carries no file name;
 * - destroying it again is refused.
 *
 * Usage: node scripts/destroy-file-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD and the catalogue seeds; the file store
 * is the local folder (NUXT_LOCAL_UPLOAD_DIR, default ./uploads). Removes what
 * it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { checker } from './lib/money-test.mjs'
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
const q = async (sql, params) => (await db.query(sql, params)).rows
const jar = new Map()
async function call(method, path, { json, form } = {}) {
  const headers = { origin: H }
  if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  if (json) headers['content-type'] = 'application/json'
  const res = await fetch(H + path, { method, headers, body: json ? JSON.stringify(json) : form, redirect: 'manual' })
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [p] = c.split(';')
    const i = p.indexOf('=')
    if (p.slice(i + 1)) jar.set(p.slice(0, i), p.slice(i + 1))
    else jar.delete(p.slice(0, i))
  }
  const text = await res.text()
  let body = null
  try { body = JSON.parse(text) } catch { /* empty */ }
  return { status: res.status, text, json: body }
}
const NAME = `Destroy Me ${randomUUID().slice(0, 6)}.pdf`
const store = process.env.NUXT_LOCAL_UPLOAD_DIR || './uploads'
let adminId = null
let fileId = null
let checkId = null
try {
  let r = await call('GET', '/api/admin/files/archived?slug=dodi-world')
  check(r.status === 401, `signed out can't list archived files (got ${r.status})`)
  r = await call('POST', '/api/admin/files/destroy', { json: { slug: 'dodi-world', id: randomUUID(), expectName: 'x' } })
  check(r.status === 401, `signed out can't destroy (got ${r.status})`)

  r = await call('POST', '/api/auth/sign-in/email', { json: { email: adminEmails.split(',')[0].trim(), password: adminPassword } })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  adminId = r.json?.user?.id
  const [deal] = await q(`SELECT p.id, p.host_organization_id AS host, p.partner_organization_id AS partner FROM partnership p JOIN organization h ON h.id = p.host_organization_id WHERE h.slug = 'senchi' LIMIT 1`)
  const slug = 'senchi' // a check keeps a file of the host that keeps it (#136)

  const pdf = new Blob([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')], { type: 'application/pdf' })
  const form = new FormData()
  form.append('file', pdf, NAME)
  r = await call('POST', `/api/org/files?slug=${slug}`, { form })
  fileId = r.json?.file?.id
  check(r.status === 200 && !!fileId, `a file is stored for the host (got ${r.status})`)
  const [row0] = await q(`SELECT path FROM file WHERE id = $1`, [fileId])
  const onDisk = existsSync(join(store, row0.path))
  check(onDisk, 'its stored copy is in the store')

  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  r = await call('POST', '/api/admin/files/destroy', { json: { slug, id: fileId, expectName: NAME } })
  check(r.status === 403, `a sys-admin without two-step sign-in is refused (got ${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])

  r = await call('POST', '/api/admin/files/destroy', { json: { slug, id: fileId, expectName: NAME } })
  check(r.status === 409 && /Archive the file first/.test(r.text), `a file still on the list is refused (got ${r.status})`)
  check(existsSync(join(store, row0.path)), '… and its copy is untouched')

  // A current partner check points at it
  checkId = randomUUID()
  await db.query(`INSERT INTO partner_check (id, organization_id, partnership_id, partner_organization_id, kind, checked_on, expires_on, file_id) VALUES ($1, $2, $3, $4, 'insurance', current_date, current_date + 400, $5)`, [checkId, deal.host, deal.id, deal.partner, fileId])
  r = await call('DELETE', `/api/org/files/${fileId}?slug=${slug}`)
  check(r.status === 200, `the file is archived (got ${r.status})`)
  r = await call('GET', `/api/admin/files/archived?slug=${slug}`)
  const listed = r.json?.files?.find(f => f.id === fileId)
  check(r.status === 200 && !!listed && listed.uses.some(u => /current partner check/.test(u)), `the archived list names the check that still points at it (${JSON.stringify(listed?.uses)})`)
  check(!r.text.includes('"path"'), 'the list shows no storage path')
  r = await call('POST', '/api/admin/files/destroy', { json: { slug, id: fileId, expectName: NAME } })
  check(r.status === 409 && /Still in use/.test(r.text), `refused while a current check points at it (got ${r.status})`)
  check(existsSync(join(store, row0.path)), '… and its copy is untouched')

  await db.query(`UPDATE partner_check SET archived_at = now() WHERE id = $1`, [checkId])
  r = await call('POST', '/api/admin/files/destroy', { json: { slug, id: fileId, expectName: 'Another name.pdf' } })
  check(r.status === 409 && /not what you were shown/.test(r.text), `refused when the name shown isn't its name (got ${r.status})`)
  check(existsSync(join(store, row0.path)), '… and its copy is untouched')

  r = await call('POST', '/api/admin/files/destroy', { json: { slug, id: fileId, expectName: NAME } })
  check(r.status === 200 && r.json?.ok === true, `destroyed once nothing points at it (got ${r.status} ${r.text.slice(0, 120)})`)
  const [row1] = await q(`SELECT original_name, file_name, path, url, is_active FROM file WHERE id = $1`, [fileId])
  check(row1.original_name === '' && row1.file_name === '' && row1.path === '' && row1.url === null && row1.is_active === false, 'its name, link and path are blank')
  check(!existsSync(join(store, row0.path)), 'its stored copy is gone from the store')
  r = await call('GET', `/api/org/files/${fileId}?slug=${slug}`)
  check(r.status === 404, `it can't be opened, even by a sys-admin (got ${r.status})`)
  r = await call('GET', `/api/host/senchi/partners/${deal.id}`)
  const c = r.json?.checks?.find(x => x.id === checkId)
  check(r.status === 200 && c?.fileDestroyed === true && c?.fileName === null && !r.text.includes(NAME), 'the check says its document was destroyed, with no name')
  const [audit] = await q(`SELECT details FROM audit_log WHERE action = 'org_destroy' AND target_id = $1`, [fileId])
  check(!!audit && !audit.details.includes('Destroy Me'), 'the audit entry is there and carries no file name')
  r = await call('POST', '/api/admin/files/destroy', { json: { slug, id: fileId, expectName: NAME } })
  check(r.status === 409, `destroying it again is refused (got ${r.status})`)
  r = await call('GET', `/api/admin/files/archived?slug=${slug}`)
  check(!r.json?.files?.some(f => f.id === fileId) && r.json?.destroyed >= 1, 'the archived list counts it as destroyed and no longer lists it')
}
finally {
  if (adminId) await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  if (checkId) await db.query(`DELETE FROM partner_check WHERE id = $1`, [checkId])
  if (fileId) await db.query(`DELETE FROM file WHERE id = $1`, [fileId])
  await db.query(`DELETE FROM audit_log WHERE action = 'org_destroy' AND target_id = $1`, [fileId])
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} failed`)
  process.exit(1)
}
console.log('Destroying a file is blocked until it is safe, and complete when it happens')
