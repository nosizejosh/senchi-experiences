#!/usr/bin/env node
/**
 * Offline exit test (#31, #255): a plan changed with no signal survives a
 * reload, never shows a price for the plan as it was, and is priced again
 * the moment the signal comes back. Runs in a real browser against the
 * production build, with the service worker on. Used by the smoke test;
 * runs locally against any base URL.
 *
 *   node scripts/offline-check.mjs [base-url]   (default http://localhost:3000)
 *
 * Uses the system Chrome, like scripts/axe-check.mjs (CHROME_PATH elsewhere).
 */
import { chromium } from 'playwright-core'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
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
}
catch (e) {
  fails.push(String(e?.message ?? e).split('\n')[0])
  console.log('FAIL', fails.at(-1))
}
finally {
  await browser.close()
}

if (fails.length) {
  console.log(`\n${fails.length} offline check(s) failed`)
  process.exit(1)
}
console.log('\nThe plan survives no signal and a reload, and is priced again when the signal is back')
