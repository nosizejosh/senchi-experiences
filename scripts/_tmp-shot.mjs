import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const g = JSON.parse(readFileSync('/tmp/work/group.json', 'utf8'))
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] })
for (const [n, w, h] of [['phone', 390, 844], ['laptop', 1280, 800]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, bypassCSP: true })
  const p = await c.newPage()
  await p.addInitScript(([k, t]) => { for (const x of k) localStorage.setItem(x, t) }, [[process.env.KEY.replace('CODE', g.code)], g.tokens[0]])
  await p.goto(`http://localhost:3000/g/${g.code}`, { waitUntil: 'networkidle' })
  const s = p.locator('section.money'); await s.scrollIntoViewIfNeeded()
  if (n === 'phone') { await p.getByRole('button', { name: /Remind everyone/ }).click(); await p.waitForTimeout(1500) }
  await s.screenshot({ path: `/tmp/work/929-${n}.png` })
  await p.addScriptTag({ content: axe }); const r = await p.evaluate(() => axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })); console.log(n, 'axe', r.violations.length, r.violations.map(v => v.id).join())
}
await b.close()
