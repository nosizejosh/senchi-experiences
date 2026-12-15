#!/usr/bin/env node
/**
 * Content security policy in a real browser (D109, #51). Opens guest pages
 * signed out and back-office pages as a sys-admin, and fails when a page
 * comes without the policy, or the browser refuses anything the page needs
 * (an inline script whose hash is missing, a blocked request, an eval).
 * Then proves the policy is enforced: a script injected into the page must
 * not run. Used by the smoke test; runs locally against any base URL.
 *
 *   NUXT_SUPER_ADMIN_EMAILS=… NUXT_SUPER_ADMIN_INITIAL_PASSWORD=… node scripts/csp-check.mjs [base-url]
 *
 * Uses the system Chrome, like scripts/axe-check.mjs (CHROME_PATH elsewhere).
 */
import { chromium } from 'playwright-core'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const email = (process.env.NUXT_SUPER_ADMIN_EMAILS ?? '').split(',')[0]?.trim()
const password = process.env.NUXT_SUPER_ADMIN_INITIAL_PASSWORD
const fails = []
const expect = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what) }

const GUEST = ['/', '/lake-day-out', '/plan/lake-day-out', '/stays/senchi-f2', '/saved', '/signin', '/forgot-password']
const BACK_OFFICE = ['/admin/senchi', '/admin/senchi/catalogue', '/admin/82brands/settings/security', '/admin/82brands/system/payments', '/admin/82brands/help', '/admin/82brands/whats-new', '/admin/82brands/profile']

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })

async function newContext (viewport) {
  const ctx = await browser.newContext({ viewport })
  await ctx.route(/images\.unsplash\.com/, r => r.abort()) // outside photos aren't the policy's business here
  return ctx
}

async function visit (ctx, path) {
  const page = await ctx.newPage()
  const refused = []
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) refused.push(m.text().slice(0, 160)) })
  await page.addInitScript(() => {
    window.__csp = []
    document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.effectiveDirective} ${e.blockedURI || 'inline'}`))
  })
  const res = await page.goto(base + path, { waitUntil: 'networkidle' }).catch((e) => { expect(false, `${path}: ${e.message.split('\n')[0]}`) })
  if (!res) return page
  const header = res?.headers()['content-security-policy']
  // Let lazy pieces load: scroll to the end and back, as a reader would
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {})
  await page.waitForTimeout(600)
  const seen = await page.evaluate(() => window.__csp).catch(() => [])
  const all = [...new Set([...seen, ...refused])]
  expect(res?.status() === 200 && !!header && /script-src 'self' 'sha256-/.test(header) && all.length === 0,
    `${path}: ${res?.status()}, ${header ? 'policy sent' : 'NO POLICY'}${all.length ? `, refused: ${all.join(' | ')}` : ', nothing refused'}`)
  return page
}

try {
  const guest = await newContext({ width: 390, height: 844 })
  let last
  for (const p of GUEST) last = await visit(guest, p)

  // Enforced, not just sent: an injected inline script must not run
  await last.addScriptTag({ content: 'window.__injected = true' }).catch(() => {})
  expect(await last.evaluate(() => window.__injected !== true), 'an injected inline script is refused')

  if (!email || !password) {
    expect(false, 'back office: set NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD')
  } else {
    const admin = await newContext({ width: 1280, height: 800 })
    const signIn = await admin.request.post(`${base}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin: base } })
    expect(signIn.ok(), `back office: signed in as a sys-admin (${signIn.status()})`)
    for (const p of BACK_OFFICE) await visit(admin, p)
  }
} finally {
  await browser.close()
}

if (fails.length) {
  console.error(`\n${fails.length} content security policy problem(s)`)
  process.exit(1)
}
console.log('\nEvery page sends its policy and the browser refused nothing it needs.')
