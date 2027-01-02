#!/usr/bin/env node
/**
 * Linking Google on Your profile (#367, #49, D27).
 *
 * The smoke test's server runs without Google, so this starts a second copy
 * of the production build with made-up Google keys on its own port, and a
 * stand-in for Google's token address loaded into that process alone
 * (nothing ever reaches Google; its sign-in page is answered in the browser):
 *
 * - without the keys (the server given), the page offers no Google card;
 * - signed out, linking is refused;
 * - with them, someone signed in with a password presses Link Google in a real
 *   browser and goes to Google, for our client, coming back to our callback;
 * - coming back with another email links nothing (they could sign in as
 *   someone else otherwise), and their profile says which address to choose;
 * - coming back with the same email links it: one account row, and the
 *   profile says Linked with Google.
 *
 * Usage: SERVER_LOG=server.log node scripts/google-link-check.mjs http://localhost:3000
 * (after npm run build; the same environment as the smoke test's server)
 */
import { spawn } from 'node:child_process'
import { openSync } from 'node:fs'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, sleep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

const PLAIN = process.argv[2] ?? 'http://localhost:3000'
const PORT = process.env.GOOGLE_CHECK_PORT ?? '3018'
const H = `http://localhost:${PORT}`
requireFreshBuild(PLAIN)
// A server left on this port would answer in the new one's place (#1362)
requireFreshBuild(H)
const { NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: password, NUXT_DATABASE_URL: dbUrl } = process.env
if (!adminEmails || !password || !dbUrl) {
  console.error('NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD and NUXT_DATABASE_URL must be set')
  process.exit(2)
}
const email = adminEmails.split(',')[0].trim()
const { check, failures } = checker()
const CLIENT = 'google-link-check.apps.googleusercontent.com'
const GOOGLE_ID = 'google-link-check-1'

// Google's token address, answered inside the second server: the code is "<google id>|<email>"
const standIn = `
const real = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input)
  if (!/^https:\\/\\/([a-z0-9-]+\\.)*google(apis)?\\.com\\//.test(url)) return real(input, init)
  if (!url.startsWith('https://oauth2.googleapis.com/token')) throw new Error('google-link-check: unexpected call to Google')
  const [sub, email] = new URLSearchParams(String(init?.body ?? '')).get('code').split('|')
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const id_token = [b64({ alg: 'none', typ: 'JWT' }), b64({ iss: 'https://accounts.google.com', aud: '${CLIENT}', sub, email, email_verified: true, name: 'Link Check', iat: now, exp: now + 3600 }), 'x'].join('.')
  return new Response(JSON.stringify({ access_token: 'stand-in', token_type: 'Bearer', expires_in: 3600, scope: 'openid email profile', id_token }), { headers: { 'content-type': 'application/json' } })
}`

const log = process.env.SERVER_LOG ? openSync(process.env.SERVER_LOG, 'a') : 'ignore'
const server = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(standIn)}`, '.output/server/index.mjs'], {
  env: { ...process.env, NODE_ENV: 'production', PORT, NUXT_APP_URL: H, NUXT_PUBLIC_BASE_URL: H, NUXT_GOOGLE_CLIENT_ID: CLIENT, NUXT_GOOGLE_CLIENT_SECRET: 'google-link-check-secret' },
  stdio: ['ignore', log, log === 'ignore' ? 'inherit' : log]
})
const exited = new Promise(resolve => server.once('exit', resolve))
const stop = async () => {
  if (server.exitCode !== null) return
  server.kill('SIGTERM')
  await Promise.race([exited, sleep(15_000)])
  if (server.exitCode === null) server.kill('SIGKILL')
}

/** Cookies kept as a browser would, for one address */
function browser(base) {
  const jar = new Map()
  return async (path, body) => {
    const r = await fetch(path.startsWith('http') ? path : base + path, {
      method: body ? 'POST' : 'GET', redirect: 'manual',
      headers: { origin: base, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    })
    for (const c of r.headers.getSetCookie()) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(c)
      if (/max-age=0/i.test(c)) jar.delete(k)
      else jar.set(k, v)
    }
    const text = await r.text()
    return { status: r.status, text, location: r.headers.get('location') ?? '', json: () => JSON.parse(text) }
  }
}
const PAGE = '/admin/82brands/profile'
let chrome = null
const db = new pg.Client({ connectionString: dbUrl })
await db.connect()
const linked = async () => (await db.query('select a.account_id from account a join "user" u on u.id = a.user_id where a.provider_id = \'google\' and u.email = $1', [email])).rows.map(r => r.account_id)
const clean = () => db.query('delete from account where provider_id = \'google\' and account_id like \'google-link-check-%\'')

try {
  await clean()
  for (let i = 0; i < 60; i++) {
    if (await fetch(`${H}/api/health`).then(r => r.ok, () => false)) break
    await sleep(500)
  }

  console.log('== without Google\'s keys')
  const plain = browser(PLAIN)
  let r = await plain('/api/auth/sign-in/email', { email, password })
  check(r.status === 200, `signed in on the usual server: ${r.status}`)
  r = await plain(PAGE)
  check(r.status === 200 && r.text.includes('This session') && !r.text.includes('Link Google'), `the profile page offers no Google: ${r.status}`)

  console.log('== with them')
  r = await browser(H)('/api/auth/link-social', { provider: 'google', callbackURL: PAGE })
  check(r.status === 401, `signed out, linking is refused: ${r.status}`)
  // The button itself, in Chrome, with Google's own page answered here: it sends them straight back as `googleEmail`
  chrome = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
  const ctx = await chrome.newContext({ viewport: { width: 1280, height: 800 } })
  const signIn = await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin: H } })
  check(signIn.ok(), `signed in with a password: ${signIn.status()}`)
  const page = await ctx.newPage()
  let asked = null
  let as = null
  await page.route('https://accounts.google.com/**', (route) => {
    asked = new URL(route.request().url())
    const back = `${asked.searchParams.get('redirect_uri')}?${new URLSearchParams({ code: `${as.id}|${as.email}`, state: asked.searchParams.get('state') })}`
    return route.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` })
  })
  const press = async (id, googleEmail) => {
    as = { id, email: googleEmail }
    await page.goto(H + PAGE, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Link Google', exact: true }).click()
    await page.waitForURL(u => u.origin === H && (u.pathname !== PAGE || asked), { timeout: 15_000 })
    await page.waitForLoadState('networkidle')
  }

  await press('google-link-check-2', 'someone-else@example.com')
  check(asked?.searchParams.get('client_id') === CLIENT && asked.searchParams.get('redirect_uri') === `${H}/api/auth/callback/google`, `Link Google goes to Google, for our client, and back to our callback: ${asked?.origin}, ${asked?.searchParams.get('redirect_uri')}`)
  check((await linked()).length === 0, 'another address\'s Google links nothing')
  const said = await page.getByText(`Choose the one for ${email}.`).first().isVisible().catch(() => false)
  check(new URL(page.url()).pathname === PAGE && said, `and they are back on their profile, told which address to choose: ${page.url().replace(H, '')}`)

  asked = null
  await press(GOOGLE_ID, email)
  const rows = await linked()
  check(rows.length === 1 && rows[0] === GOOGLE_ID, `the same address's Google is linked: ${rows.length} row`)
  check(new URL(page.url()).pathname === PAGE && await page.getByRole('button', { name: 'Linked with Google' }).isVisible().catch(() => false), `back on the profile page, which says Linked with Google: ${page.url().replace(H, '')}`)
}
catch (e) {
  check(false, `stopped: ${e?.stack ?? e}`)
}
finally {
  await chrome?.close()
  await clean()
  await db.end()
  await stop()
}
if (failures.length) {
  console.error(`${failures.length} Google link checks failed`)
  process.exit(1)
}
console.log('All Google link checks passed')
