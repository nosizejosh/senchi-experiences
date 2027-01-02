/**
 * UI sweep (#78): signs in, opens every dashboard page, scrolls with the mouse
 * wheel over the left, middle and right of the window, and reports any page
 * whose content can't be reached. Also prints each page's tab title.
 *
 *   node scripts/ui-sweep.mjs <email> <password>            # laptop 1280x700
 *   VP=phone node scripts/ui-sweep.mjs <email> <password>   # phone 390x800
 *
 * It also reports sections that are squeezed or clipped (#437, D137): an element
 * with text whose rendered height is under 4px though its content is taller
 * (a flex child that shrank to nothing), or one with overflow hidden whose
 * content is taller than the box. Both fail the sweep.
 *
 * On the pages in SHEETS it also opens a sheet, gives it a long title, and fails when the title and the close
 * button overlap (#1284): one slideover and one modal, since the app gives both their room in one place.
 *
 * For Proof (D86, D89, the verify skill): PAGES=/a,/b sweeps only those pages
 * (guest pages too), SHOTS=<dir> saves a screenshot of each as it first
 * appears, and leaving out the email and password sweeps signed out.
 *
 * Needs a running production build on localhost:3000 with the platform
 * organisation `82brands` and a host `senchi`, and Playwright with Chrome
 * (playwright-core, installed with the project; set CHROME to the browser path if not /usr/bin/google-chrome).
 * The pages are the back office's own list, scripts/lib/backoffice-pages.mjs,
 * which a unit test keeps complete: a new page needs no edit here (#1378).
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { BACKOFFICE_PAGES } from './lib/backoffice-pages.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { scanBottom, scanSheetTitle, scanSqueezedClipped } from './lib/sweep-scan.mjs'
const H = 'http://localhost:3000'
requireFreshBuild(H)
const [email, password] = process.argv.slice(2)
const allPages = BACKOFFICE_PAGES
/** The button that opens a sheet on a page: a slideover, then a modal */
const SHEETS = { '/admin/82brands/system/approvals': 'Ask for a refund', '/admin/senchi/companies': 'Add a company' }
const pages = process.env.PAGES ? process.env.PAGES.split(',').map(p => p.trim()).filter(Boolean) : allPages
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' })
const vp = process.env.VP === 'phone' ? { width: 390, height: 800 } : { width: 1280, height: 700 }
const page = await browser.newPage({ viewport: vp })
if (email && password) await page.request.post(`${H}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin: H } })
const bad = []
const flat = []
const covered = []
for (const p of pages) {
  await page.goto(H + p, { waitUntil: 'networkidle' }); await page.waitForTimeout(700)
  if (shots) await page.screenshot({ path: `${shots}/${process.env.VP === 'phone' ? 'phone' : 'laptop'}${p.replace(/[^a-z0-9]+/gi, '-').replace(/-$/, '') || '-home'}.png` })
  for (const x of [0.25, 0.55, 0.85]) {
    await page.mouse.move(Math.round(vp.width * x), Math.round(vp.height * 0.6))
    for (let i = 0; i < 25; i++) await page.mouse.wheel(0, 600)
  }
  await page.waitForTimeout(400)
  const r = await page.evaluate(scanBottom)
  Object.assign(r, await page.evaluate(scanSqueezedClipped))
  const ok = r.maxBottom <= r.vh + 2
  if (!ok) bad.push(p)
  for (const [kind, list] of [['SQUEEZED', r.squeezed], ['CLIPPED', r.clipped]]) {
    for (const l of list) { console.log(`${kind.padEnd(8)} ${p} ${l}`); flat.push(`${p} ${kind.toLowerCase()}`) }
  }
  console.log(`${ok ? 'ok ' : 'CUT'} ${p.padEnd(34)} bottom ${String(r.maxBottom).padStart(5)} / ${r.vh} | tab: ${r.title}`)
  if (SHEETS[p]) await sheet(p)
}
/** Opens the page's sheet and measures its title against its close button; one that doesn't open fails too */
async function sheet(p) {
  const opener = page.getByRole('button', { name: SHEETS[p], exact: true }).first()
  const dialog = page.locator('[role=dialog]').last()
  const opened = await opener.click({ timeout: 10_000 }).then(() => dialog.waitFor({ timeout: 10_000 })).then(() => true, () => false)
  // Measured once it has stopped sliding in
  if (opened) await dialog.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {}))))
  const why = opened ? await page.evaluate(scanSheetTitle) : `no sheet opened from "${SHEETS[p]}"`
  if (shots && opened) await page.screenshot({ path: `${shots}/${process.env.VP === 'phone' ? 'phone' : 'laptop'}${p.replace(/[^a-z0-9]+/gi, '-')}-sheet.png` })
  if (why) covered.push(p)
  console.log(`${why ? 'UNDER   ' : 'ok      '} ${p} sheet "${SHEETS[p]}"${why ? `: ${why}` : ''}`)
}
console.log('unreachable content on:', bad.length ? bad.join(' ') : 'none')
console.log('squeezed or clipped sections:', flat.length ? flat.join(', ') : 'none')
console.log('sheet titles under their close button:', covered.length ? covered.join(' ') : 'none')
process.exitCode = bad.length || flat.length || covered.length ? 1 : 0
await browser.close()
