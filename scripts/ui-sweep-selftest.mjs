#!/usr/bin/env node
/**
 * The sweep's squeezed-or-clipped scan on a fixture (#505, D137): screen-reader-only text
 * sized to nothing (Nuxt's route announcer) is not reported; a real section squeezed to
 * nothing is. And what counts as cut off (#1378). Needs only Chrome, no server.   node scripts/ui-sweep-selftest.mjs
 */
import { chromium } from 'playwright-core'
import { scanBottom, scanSqueezedClipped } from './lib/sweep-scan.mjs'

const announcer = '<span id="nuxt-route-announcer"><p aria-live="assertive" style="position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0,0,0,0)">Settings · 82Brands · Senchi Retreat</p></span><span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden">Skip to content, a long enough line</span>'
const squeezed = '<div style="display:flex;height:100px;flex-direction:column"><div class="card" style="height:0;flex-shrink:1">A real section squeezed to nothing</div><div style="height:200px;flex-shrink:0"></div></div>'

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
const page = await browser.newPage()
const failures = []
for (const [name, html, want] of [
  ['the route announcer and sr-only text are not squeezed sections', announcer, 0],
  ['a real squeezed section is still reported next to them', announcer + squeezed, 1]
]) {
  await page.setContent(`<body><main>${html}</main></body>`)
  const r = await page.evaluate(scanSqueezedClipped)
  const ok = r.squeezed.length === want
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (got ${JSON.stringify(r.squeezed)})`}`)
  if (!ok) failures.push(name)
}
// What can't be scrolled to (#1378): a closed section's content has a box in Chrome, and is nowhere on screen
const below = open => `<details${open ? ' open' : ''}><summary>Import a CSV</summary><div style="height:2000px">Columns: month, line, amount</div></details>`
for (const [name, html, cut] of [
  ['what a closed section holds is not cut off', below(false), false],
  ['the same section opened, on a page that cannot scroll, is', below(true), true]
]) {
  await page.setContent(`<body style="margin:0;overflow:hidden"><main>${html}</main></body>`)
  const r = await page.evaluate(scanBottom)
  const ok = (r.maxBottom > r.vh + 2) === cut
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (bottom ${r.maxBottom} / ${r.vh})`}`)
  if (!ok) failures.push(name)
}
await browser.close()
if (failures.length) process.exit(1)
console.log('ui-sweep self-test passed')
