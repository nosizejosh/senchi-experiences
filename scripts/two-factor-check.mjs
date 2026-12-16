#!/usr/bin/env node
/**
 * Two-step sign-in, end to end against a running server (#48, D61).
 *
 * A new sys-admin is refused money routes until they turn on an
 * authenticator app; turning it on needs their password and a correct code;
 * after that, the password alone gives no session; a code or a backup code
 * (once) finishes sign-in; the secret is stored encrypted. Codes are worked
 * out here from the otpauth secret, the way a phone app does.
 *
 * Usage: node scripts/two-factor-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD (as in smoke.yml). Removes what it made.
 * Refuses to run when NODE_ENV=production.
 */
import { createHmac, randomUUID } from 'node:crypto'
import pg from 'pg'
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

const failures = []
const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) failures.push(label)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** RFC 6238 code (SHA-1, 30 s, 6 digits) from a base32 secret */
function totp(base32, at = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const ch of base32.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const h = createHmac('sha1', key).update(counter).digest()
  const o = h[h.length - 1] & 0xf
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0')
}

/** A person with a cookie jar; waits out a rate limit (D21) once */
function person() {
  const jar = new Map()
  async function call(method, path, body, retry = true) {
    const headers = { origin: H }
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
    if (res.status === 429 && retry) {
      await sleep(11_000)
      return call(method, path, body, false)
    }
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';')
      const i = pair.indexOf('=')
      const v = pair.slice(i + 1)
      if (v) jar.set(pair.slice(0, i), v)
      else jar.delete(pair.slice(0, i))
    }
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* empty */ }
    return { status: res.status, text, json }
  }
  return { call }
}

const db = new pg.Client({ connectionString: url })
await db.connect()
const suffix = randomUUID().slice(0, 8)
const email = `tf-${suffix}@example.com`
const password = `Tf-${suffix}-Passw0rd!`
let userId = null

try {
  const admin = person()
  let r = await admin.call('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  r = await admin.call('POST', '/api/auth/admin/create-user', { email, password, name: 'Two-step check', role: 'sys-admin' })
  if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
  userId = (await db.query(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).rows[0].id

  console.log('== before: a sys-admin without two-step sign-in')
  const me = person()
  r = await me.call('POST', '/api/auth/sign-in/email', { email, password })
  check(r.status === 200 && !r.json?.twoFactorRedirect, `password alone signs in (got ${r.status})`)
  r = await me.call('POST', '/api/payments/refunds', { reference: 'TF-1' })
  check(r.status === 403 && /two-step/i.test(r.text), `refunds refused until two-step sign-in is on (got ${r.status})`)
  r = await me.call('POST', '/api/payments/initialize', { amountPesewas: 100, email: 'x@example.com', bookingCode: 'TF' })
  check(r.status === 403, `checkout refused until two-step sign-in is on (got ${r.status})`)
  r = await me.call('GET', '/api/payments/events')
  check(r.status === 200, `reading payment events still works (got ${r.status})`)

  console.log('== turning it on')
  r = await me.call('POST', '/api/auth/two-factor/enable', { password: 'wrong-password-1' })
  check(r.status >= 400, `wrong password can't start set-up (got ${r.status})`)
  r = await me.call('POST', '/api/auth/two-factor/enable', { password })
  check(r.status === 200 && r.json?.totpURI?.startsWith('otpauth://totp/') && r.json?.backupCodes?.length === 10, `set-up gives an otpauth link and 10 backup codes (got ${r.status})`)
  const secret = new URL(r.json.totpURI).searchParams.get('secret')
  const backup = r.json.backupCodes
  let on = (await db.query(`SELECT two_factor_enabled AS on FROM "user" WHERE id = $1`, [userId])).rows[0].on
  check(on !== true, 'not on until a code is confirmed')
  r = await me.call('POST', '/api/payments/refunds', { reference: 'TF-1' })
  check(r.status === 403, `still refused before the code is confirmed (got ${r.status})`)
  r = await me.call('POST', '/api/auth/two-factor/verify-totp', { code: totp(secret) })
  check(r.status === 200, `the app's code confirms it (got ${r.status})`)
  on = (await db.query(`SELECT two_factor_enabled AS on FROM "user" WHERE id = $1`, [userId])).rows[0].on
  check(on === true, 'two_factor_enabled is set')
  const stored = (await db.query(`SELECT secret, backup_codes FROM two_factor WHERE user_id = $1`, [userId])).rows[0]
  check(!!stored && !stored.secret.includes(secret) && !backup.some(c => stored.backup_codes.includes(c)), 'secret and backup codes are stored encrypted')
  r = await me.call('POST', '/api/payments/refunds', { reference: 'TF-1' })
  check(r.status !== 403 && r.status !== 401, `refunds pass the two-step check now (got ${r.status}, Paystack's answer)`)

  console.log('== signing in with it on')
  const next = person()
  r = await next.call('POST', '/api/auth/sign-in/email', { email, password })
  check(r.status === 200 && r.json?.twoFactorRedirect === true, `password asks for a code (got ${r.status}, ${JSON.stringify(r.json)?.slice(0, 80)})`)
  r = await next.call('GET', '/api/payments/events')
  check(r.status === 401, `no session before the code (got ${r.status})`)
  r = await next.call('POST', '/api/auth/two-factor/verify-totp', { code: totp(secret) === '000000' ? '111111' : '000000' })
  check(r.status >= 400, `a wrong code is refused (got ${r.status})`)
  r = await next.call('POST', '/api/auth/two-factor/verify-totp', { code: totp(secret), trustDevice: true })
  check(r.status === 200, `the right code signs in (got ${r.status} ${r.text.slice(0, 160)})`)
  r = await next.call('GET', '/api/payments/events')
  check(r.status === 200, `signed in after the code (got ${r.status})`)
  r = await next.call('POST', '/api/auth/sign-in/email', { email, password })
  check(r.status === 200 && !r.json?.twoFactorRedirect, `a trusted device signs in without a code (got ${r.status})`)

  console.log('== backup codes')
  const lost = person()
  r = await lost.call('POST', '/api/auth/sign-in/email', { email, password })
  r = await lost.call('POST', '/api/auth/two-factor/verify-backup-code', { code: backup[0] })
  check(r.status === 200, `a backup code signs in (got ${r.status})`)
  const again = person()
  r = await again.call('POST', '/api/auth/sign-in/email', { email, password })
  r = await again.call('POST', '/api/auth/two-factor/verify-backup-code', { code: backup[0] })
  check(r.status >= 400, `the same backup code doesn't work twice (got ${r.status})`)

  console.log('== secrets stay out of reach')
  for (const t of ['two_factor', 'twoFactor']) {
    r = await admin.call('GET', `/api/admin/list/${t}?limit=1`)
    check(r.status === 404, `admin list of ${t} → 404 (got ${r.status})`)
  }
} finally {
  if (userId) {
    await db.query(`DELETE FROM session WHERE user_id = $1`, [userId])
    await db.query(`DELETE FROM "user" WHERE id = $1`, [userId]).catch(() => {})
  }
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} two-step sign-in check(s) failed`)
  process.exit(1)
}
console.log('\nAll two-step sign-in checks passed')
