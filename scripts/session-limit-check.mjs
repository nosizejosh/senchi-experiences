#!/usr/bin/env node
/**
 * A busy office address is never signed out by the session check (#126,
 * D94), against a running production build (rate limits only run with
 * NODE_ENV=production).
 *
 * - one address makes 400 session checks and 150 organisation lists in a
 *   row, far past Better-Auth's default 100: every one is answered;
 * - the signed-in person's back-office page then loads, never a redirect to
 *   /signin (before #126 the 101st check was refused and the page sent them
 *   to sign in);
 * - signed out, the page still goes to /signin; sign-in itself is still
 *   limited.
 *
 * Usage: node scripts/session-limit-check.mjs http://localhost:3000
 * Needs NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD.
 */
import { checker } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!adminEmails || !adminPassword) {
  console.error('NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const { check, failures } = checker()
const octets = () => `${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200) + 1}`
const OFFICE = `10.90.${octets()}`
const OTHER = `10.91.${octets()}`

const get = (path, { cookie, ip = OFFICE } = {}) => fetch(H + path, { redirect: 'manual', headers: { 'x-real-ip': ip, ...(cookie ? { cookie } : {}) } })
async function burst(path, n, cookie) {
  const codes = []
  for (let i = 0; i < n; i += 25) {
    codes.push(...await Promise.all(Array.from({ length: Math.min(25, n - i) }, () => get(path, { cookie }).then(r => r.status))))
  }
  return codes
}
const tally = codes => Object.entries(codes.reduce((t, c) => ({ ...t, [c]: (t[c] ?? 0) + 1 }), {})).map(([c, n]) => `${n}×${c}`).join(', ')

try {
  const res = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: H, 'x-real-ip': OTHER }, body: JSON.stringify({ email: adminEmails.split(',')[0].trim(), password: adminPassword }) })
  if (res.status !== 200) throw new Error(`sign-in returned ${res.status}`)
  const cookie = (res.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ')

  console.log('== one busy address: session checks and organisation lists are never refused')
  const sessions = await burst('/api/auth/get-session', 400, cookie)
  check(sessions.every(c => c === 200), `400 session checks: ${tally(sessions)}`)
  const lists = await burst('/api/auth/organization/list', 150, cookie)
  check(lists.every(c => c === 200), `150 organisation lists: ${tally(lists)}`)

  console.log('== the signed-in person\'s page loads; signed out still goes to sign in')
  let r = await get('/admin/82brands', { cookie })
  check(r.status === 200, `signed in, from the busy address: ${r.status}${r.headers.get('location') ? ` → ${r.headers.get('location')}` : ''}`)
  r = await get('/admin/82brands', { ip: OTHER })
  check(r.status === 302 && /signin/.test(r.headers.get('location') ?? ''), `signed out: ${r.status} → ${r.headers.get('location')}`)

  console.log('== sign-in is still limited')
  const tries = []
  for (let i = 0; i < 4; i++) {
    const s = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: H, 'x-real-ip': OFFICE }, body: JSON.stringify({ email: 'nobody@example.com', password: 'wrong-password-1' }) })
    tries.push(s.status)
  }
  check(tries.at(-1) === 429, `four wrong sign-ins from one address: ${tries.join(', ')} (the last refused)`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}

if (failures.length) {
  console.error(`\n${failures.length} session check(s) failed`)
  process.exit(1)
}
console.log('\nAll session checks passed')
