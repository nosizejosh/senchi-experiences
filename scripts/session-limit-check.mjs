#!/usr/bin/env node
/**
 * A rate-limited session check is "try again", not "signed out" (#126, D94),
 * against a running production build.
 *
 * - one address may make 300 session checks in 10 seconds; past that they
 *   are refused (429);
 * - while they are refused, a signed-in person's back-office page answers
 *   429 (the "try again" page), never a redirect to /signin;
 * - once the window has passed the page loads again; signed out it still
 *   goes to /signin.
 *
 * Usage: node scripts/session-limit-check.mjs http://localhost:3000
 * Needs NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD.
 */
import { checker, sleep } from './lib/money-test.mjs'

const H = process.argv[2] ?? 'http://localhost:3000'
const { NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!adminEmails || !adminPassword) {
  console.error('NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const { check, failures } = checker()
const octets = () => `${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200) + 1}`
const IP = `10.90.${octets()}`
const OTHER = `10.91.${octets()}`

const get = (path, { cookie, ip = IP } = {}) => fetch(H + path, { redirect: 'manual', headers: { 'x-real-ip': ip, ...(cookie ? { cookie } : {}) } })
async function burst(n, cookie) {
  const codes = []
  for (let i = 0; i < n; i += 25) {
    const batch = await Promise.all(Array.from({ length: Math.min(25, n - i) }, () => get('/api/auth/get-session', { cookie }).then(r => r.status)))
    codes.push(...batch)
  }
  return codes
}

try {
  const res = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: H, 'x-real-ip': OTHER }, body: JSON.stringify({ email: adminEmails.split(',')[0].trim(), password: adminPassword }) })
  if (res.status !== 200) throw new Error(`sign-in returned ${res.status}`)
  const cookie = (res.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ')
  const org = '82brands'

  console.log('== 300 session checks in 10 seconds from one address are answered')
  await sleep(11_000)
  const t0 = Date.now()
  const first = await burst(290, cookie)
  check(first.every(c => c === 200) && Date.now() - t0 < 9000, `290 checks, all 200 (${[...new Set(first)].join(', ')}) in ${Date.now() - t0} ms`)
  const more = await burst(40, cookie)
  check(more.includes(429), `past 300 they are refused (${more.filter(c => c === 429).length} of 40 got 429)`)

  console.log('== while refused, a signed-in page says try again, not sign in')
  let r = await get(`/admin/${org}`, { cookie })
  const where = r.headers.get('location') ?? ''
  check(!/signin/.test(where) && r.status === 429, `the back office answers ${r.status}${where ? ` → ${where}` : ''} (429, no redirect to /signin)`)
  const body = await r.text()
  check(/try again/i.test(body), 'the page offers Try again')

  console.log('== after the window it loads; signed out still goes to sign in')
  await sleep(11_000)
  r = await get(`/admin/${org}`, { cookie })
  check(r.status === 200, `signed in, a moment later: ${r.status}`)
  r = await get(`/admin/${org}`, { ip: OTHER })
  check(r.status === 302 && /signin/.test(r.headers.get('location') ?? ''), `signed out: ${r.status} → ${r.headers.get('location')}`)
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
