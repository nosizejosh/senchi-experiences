#!/usr/bin/env node
/**
 * Guest flow checks in a real browser (#257): small things a guest does
 * that a page fetch can't see. Used by the smoke test; runs locally against
 * any base URL. Add a check here when a flow bug gets past the smoke test.
 *
 *   node scripts/flow-check.mjs [base-url]   (default http://localhost:3000)
 *
 * Uses the system Chrome, like scripts/axe-check.mjs (CHROME_PATH elsewhere).
 * The browser's calendar can't be seen by a script, so each date field's
 * showPicker() is counted instead.
 */
import { chromium } from 'playwright-core'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const fails = []
const expect = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what) }

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await ctx.route(/images\.unsplash\.com/, r => r.abort())
await ctx.addInitScript(() => {
  window.__pickers = []
  HTMLInputElement.prototype.showPicker = function () { window.__pickers.push(this.id || this.getAttribute('aria-label') || this.type) }
})
const page = await ctx.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
const pickers = () => page.evaluate(() => window.__pickers.slice())

try {
  // Stays door: one tap on "Pick a date" opens the calendar (#257)
  await page.goto(`${base}/?start=stays`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Pick a date' }).click()
  await page.waitForTimeout(300)
  expect((await pickers()).includes('stay-date'), 'Stays door: tapping "Pick a date" opens the calendar on the same tap')
  await page.evaluate(() => { window.__pickers = [] })
  await page.locator('#stay-date').click()
  expect((await pickers()).includes('stay-date'), 'Stays door: tapping the date field opens the calendar again')

  // Planner: the When field opens the calendar from anywhere on it (#171)
  await page.goto(`${base}/plan/lake-day-out`, { waitUntil: 'networkidle' })
  await page.evaluate(() => { window.__pickers = [] })
  await page.locator('[aria-label="Choose the date"]').click()
  expect((await pickers()).includes('Choose the date'), 'Planner: tapping When opens the calendar')

  // A stay's page: the booking box's date opens the calendar (#257), when a stay is published
  const list = await (await fetch(`${base}/api/experiences`)).json().catch(() => [])
  const stay = Array.isArray(list) ? list.find(p => p.kind === 'stay_night') : null
  if (stay) {
    await page.goto(`${base}/stays/${stay.slug}`, { waitUntil: 'networkidle' })
    await page.evaluate(() => { window.__pickers = [] })
    await page.locator('input[type="date"]').first().click()
    expect((await pickers()).length > 0, `Stay page (${stay.slug}): tapping the date opens the calendar`)
  }
  else {
    console.log('skip no published stay, so no stay page to check')
  }
  // Save to a list (#229): the heart's toast and the sheet still come, now loaded when wanted (#259)
  const heartPage = stay ? `/stays/${stay.slug}` : null
  if (heartPage) {
    await page.goto(`${base}${heartPage}`, { waitUntil: 'networkidle' })
    const heart = page.getByRole('button', { name: /^Save / }).first()
    await heart.click()
    const toast = page.locator('.toast').first()
    await toast.waitFor({ timeout: 5000 }).catch(() => {})
    expect(await toast.isVisible() && /Saved to/.test(await toast.innerText()), `${heartPage}: tapping Save shows "Saved to …"`)
    await page.getByRole('button', { name: 'Change list' }).click().catch(() => {})
    await page.waitForFunction(() => !!document.querySelector('dialog[open]'), null, { timeout: 5000 }).catch(() => {})
    expect(await page.evaluate(() => !!document.querySelector('dialog[open]')), `${heartPage}: Change list opens the save sheet`)
  }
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
  console.log(`\n${fails.length} flow check(s) failed`)
  process.exit(1)
}
console.log('\nGuest flows behave')
