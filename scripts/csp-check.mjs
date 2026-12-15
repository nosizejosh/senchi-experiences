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

// Each page and the status it should answer with; a page that redirects elsewhere fails
const GUEST = [['/', 200], ['/lake-day-out', 200], ['/plan/lake-day-out', 200], ['/stays/senchi-f2', 200], ['/experiences/senchi-f2', 200], ['/saved', 200],
  ['/signin', 200], ['/forgot-password', 200]]
// Error pages, asked for uncompressed until #396 (compressed error pages can't be decoded)
const ERRORS = [['/no-such-page', 404], ['/booking/SNCH-0000?t=not-a-real-link', 404]]
const BACK_OFFICE = ['/admin/senchi', '/admin/senchi/bookings', '/admin/senchi/catalogue', '/admin/82brands/settings', '/admin/82brands/settings/security', '/admin/82brands/system/payments', '/admin/82brands/system/test-lab', '/admin/82brands/help', '/admin/82brands/whats-new', '/admin/82brands/profile'].map(p => [p, 200])

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })

async function newContext (viewport, extraHTTPHeaders) {
  const ctx = await browser.newContext({ viewport, extraHTTPHeaders })
  await ctx.route(/images\.unsplash\.com/, r => r.abort()) // outside photos aren't the policy's business here
  return ctx
}

async function visit (ctx, [path, status]) {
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
  const landed = new URL(page.url())
  const where = landed.pathname + landed.search === path ? '' : `, but landed on ${landed.pathname}`
  // Let lazy pieces load: scroll to the end and back, as a reader would
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {})
  await page.waitForTimeout(600)
  const seen = await page.evaluate(() => window.__csp).catch(() => [])
  const all = [...new Set([...seen, ...refused])]
  expect(res?.status() === status && !where && !!header && /script-src 'self' 'sha256-/.test(header) && all.length === 0,
    `${path}: ${res?.status()}${where}, ${header ? 'policy sent' : 'NO POLICY'}${all.length ? `, refused: ${all.join(' | ')}` : ', nothing refused'}`)
  return page
}

try {
  const guest = await newContext({ width: 390, height: 844 })
  let last
  for (const p of GUEST) last = await visit(guest, p)

  const errors = await newContext({ width: 390, height: 844 }, { 'accept-encoding': 'identity' })
  for (const p of ERRORS) await visit(errors, p)

  // A form whose checks run in the browser (Zod, with its eval probe off): submit it
  await last.evaluate(() => { window.__csp = [] })
  await last.getByRole('textbox').first().fill('nobody@example.com')
  await last.getByRole('button', { name: /reset|send/i }).first().click()
  await last.waitForTimeout(800)
  const afterForm = await last.evaluate(() => window.__csp)
  expect(afterForm.length === 0, `/forgot-password: the form checks and sends, nothing refused${afterForm.length ? ` (refused: ${afterForm.join(' | ')})` : ''}`)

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
