#!/usr/bin/env node
/**
 * Offline exit test (#31, #255): a plan changed with no signal survives a
 * reload, never shows a price for the plan as it was, and is priced again
 * the moment the signal comes back. Runs in a real browser against the
 * production build, with the service worker on. Used by the smoke test;
 * runs locally against any base URL.
 *
 * Booking screens on a weak or no signal (#52), signed in as the sys-admin
 * (NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, as in the
 * smoke test; skipped without them): Book with no signal books nothing and
 * Try again books once; the trip hub opens from the phone with no signal and
 * says so; on slow 3G the hub's heading shows within 3 s, a tab tapped before
 * the page's script arrives still opens its panel, and Pay waits for the
 * script instead of losing the tap.
 *
 *   node scripts/offline-check.mjs [base-url]   (default http://localhost:3000)
 *
 * Uses the system Chrome, like scripts/axe-check.mjs (CHROME_PATH elsewhere).
 */
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(base)
const PLAN = '/plan/lake-day-out'
const fails = []
const expect = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what) }

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
await ctx.route(/images\.unsplash\.com/, r => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))

const who = () => page.locator('[aria-label="One more person"]').locator('xpath=..').innerText().then(t => t.replace(/\D+/g, ''))
const stopNames = () => page.locator('[aria-label*="Move, swap or remove"], [aria-label*="Swap or remove"]').evaluateAll(els => els.map(e => e.getAttribute('aria-label').split(',')[0]))
const dock = () => page.locator('.dock p.text-xl').innerText().then(t => t.replace(/\s+/g, ' ').trim())

try {
  // Online: open the plan once so the app's worker installs, then once more under its control
  await page.goto(base + PLAN, { waitUntil: 'networkidle' })
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload({ waitUntil: 'networkidle' })
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller), 'the app\'s worker controls the planner')
  const stops = await stopNames()
  expect(stops.length > 0, `the plan has stops (${stops.join(', ')})`)
  const start = Number(await who())

  // No signal: change the group
  await ctx.setOffline(true)
  await page.click('[aria-label="One more person"]')
  await page.click('[aria-label="One more person"]')
  await page.waitForFunction(() => document.querySelector('p[role="status"]')?.textContent?.includes('offline'), null, { timeout: 5000 }).catch(() => {})
  expect(Number(await who()) === start + 2, `the group goes from ${start} to ${start + 2} offline`)
  const offlineDock = await dock()
  expect(offlineDock === 'Priced when you\'re back online', `no price for the old plan while offline (dock: "${offlineDock}")`)
  expect((await page.locator('p[role="status"]').first().innerText()).includes('saved on this phone'), 'the guide says the plan is saved and will be priced when back online')

  // Reload with no signal: the page opens from the phone and the change is still there
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[aria-label="One more person"]', { timeout: 10000 })
  await page.waitForTimeout(1500)
  expect(Number(await who()) === start + 2, `after an offline reload the group is still ${start + 2}`)
  expect(JSON.stringify(await stopNames()) === JSON.stringify(stops), 'after an offline reload the stops are the same, in order')
  expect(await page.getByText('Saved on this phone', { exact: true }).first().isVisible(), '"Saved on this phone" shows')

  // Signal back: priced again with no tap
  await ctx.setOffline(false)
  await page.waitForFunction(() => /for \d+/.test(document.querySelector('.dock p.text-xl')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {})
  const back = await dock()
  expect(back.includes(`for ${start + 2}`), `back online, priced for ${start + 2} with no tap (dock: "${back}")`)
  expect(!(await page.locator('p[role="status"]').first().isVisible().catch(() => false)) || !(await page.locator('p[role="status"]').first().innerText()).includes('offline'), 'the offline note goes away')
  expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)

  await bookingChecks()
}
catch (e) {
  fails.push(String(e?.message ?? e).split('\n')[0])
  console.log('FAIL', fails.at(-1))
}
finally {
  await browser.close()
}

/** Booking screens on a weak or no signal (#52); see the header */
async function bookingChecks() {
  const email = (process.env.NUXT_SUPER_ADMIN_EMAILS ?? '').split(',')[0]?.trim()
  const password = process.env.NUXT_SUPER_ADMIN_INITIAL_PASSWORD
  if (!email || !password) {
    console.log('skip booking checks: no sys-admin sign-in in the environment')
    return
  }
  const SLOW3G = { offline: false, latency: 400, downloadThroughput: 400 * 1024 / 8, uploadThroughput: 400 * 1024 / 8 }
  const staff = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await staff.route(/images\.unsplash\.com/, r => r.abort())
  const signIn = await staff.request.post(`${base}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin: base } })
  expect(signIn.ok(), 'booking checks: staff signed in (booking is open to them before guests)')
  const p = await staff.newPage()
  p.on('pageerror', e => errors.push(e.message))
  await p.goto(base + PLAN, { waitUntil: 'networkidle' })
  await p.evaluate(() => navigator.serviceWorker.ready)
  await p.reload({ waitUntil: 'networkidle' })
  const bookBtn = p.getByRole('button', { name: /^(Book|Ask to book)$/ })
  await bookBtn.waitFor({ timeout: 15000 })
  await bookBtn.click()
  const sheet = p.locator('dialog.book')
  await sheet.waitFor()
  await sheet.getByLabel('Your name').fill('Offline Check')
  await sheet.getByLabel('Or email').fill('offline-check@example.com')
  await sheet.locator('.agree input').check()

  // No signal: nothing is booked, and the button offers Try again
  let posts = 0
  p.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/bookings')) posts++ })
  await staff.setOffline(true)
  await sheet.locator('button[type=submit]').click()
  await p.waitForTimeout(300)
  expect(await sheet.getByText('No signal, so nothing was booked or paid').count() === 1, 'Book with no signal: "No signal, so nothing was booked or paid"')
  expect(posts === 0, 'Book with no signal sends nothing')
  expect((await sheet.locator('button[type=submit]').innerText()).trim() === 'Try again', 'the button says Try again')

  // Signal back: Try again books once and opens the trip hub (a full page load, so the phone keeps it)
  await staff.setOffline(false)
  await sheet.locator('button[type=submit]').click()
  await p.waitForURL(/\/booking\/[A-Z]+-[A-Z0-9]{6}\?token=/, { timeout: 20000 }).catch(() => {})
  expect(/\/booking\//.test(p.url()) && posts === 1, `Try again books once and opens the trip hub (${posts} submit)`)
  const hub = p.url()
  const code = hub.match(/\/booking\/([A-Z]+-[A-Z0-9]{6})/)?.[1] ?? ''

  // The trip hub with no signal: from the phone, saying so
  await p.waitForTimeout(1000)
  await staff.setOffline(true)
  await p.reload({ waitUntil: 'load' }).catch(() => {})
  await p.locator('.offline').waitFor({ timeout: 8000 }).catch(() => {})
  expect((await p.locator('body').innerText().catch(() => '')).includes(code) && await p.locator('.offline').count() === 1, 'the trip hub opens with no signal and says it is the last copy')
  await staff.setOffline(false)
  await p.waitForFunction(() => !document.querySelector('.offline'), null, { timeout: 8000 }).catch(() => {})
  expect(await p.locator('.offline').count() === 0, 'the no-signal line goes when the signal is back')
  await staff.close()

  // Slow 3G on a phone that has never opened the site
  const fresh = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await fresh.route(/images\.unsplash\.com/, r => r.abort())
  const q = await fresh.newPage()
  q.on('pageerror', e => errors.push(e.message))
  const cdp = await fresh.newCDPSession(q)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', SLOW3G)
  const t0 = Date.now()
  await q.goto(hub, { waitUntil: 'commit' })
  await q.locator('h1').waitFor({ timeout: 15000 })
  const firstSight = Date.now() - t0
  expect(firstSight < 3000, `slow 3G: the trip hub's heading shows in ${firstSight} ms (under 3000)`)
  const hydrated = await q.evaluate(() => !!document.querySelector('#__nuxt')?.__vue_app__)
  if (!hydrated) {
    expect(await q.locator('.next button').evaluateAll(bs => bs.every(b => b.disabled)), 'slow 3G: Pay waits for the page\'s script instead of losing the tap')
    await q.getByRole('tab', { name: 'Help' }).click()
    expect(await q.locator('#panel-help').isVisible(), 'slow 3G: a tab tapped before the script arrives opens its panel')
  }
  else {
    console.log('skip the before-the-script taps: the page was ready at once')
  }
  await q.waitForFunction(() => !!document.querySelector('#__nuxt')?.__vue_app__, null, { timeout: 30000 })
  await q.getByRole('tab', { name: 'Pay' }).click()
  expect(await q.locator('#panel-pay').isVisible() && !(await q.locator('#panel-help').isVisible()), 'slow 3G: once ready, the tabs switch panels')
  await fresh.close()
}

if (fails.length) {
  console.log(`\n${fails.length} offline check(s) failed`)
  process.exit(1)
}
console.log('\nThe plan survives no signal and a reload, and is priced again when the signal is back; the booking screens hold up with no signal and on slow 3G')
