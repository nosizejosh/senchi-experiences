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
 * Add new dashboard pages to the list below.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { scanSheetTitle, scanSqueezedClipped } from './lib/sweep-scan.mjs'
const H = 'http://localhost:3000'
const [email, password] = process.argv.slice(2)
const allPages = ['/admin/82brands', '/admin/82brands/system', '/admin/82brands/system/users', '/admin/82brands/system/organizations', '/admin/82brands/system/payments', '/admin/82brands/system/split-payment', '/admin/82brands/system/host-payouts', '/admin/82brands/system/weather', '/admin/82brands/system/reminders', '/admin/82brands/system/planner', '/admin/82brands/system/bookings', '/admin/82brands/system/control-room', '/admin/82brands/system/themes', '/admin/82brands/system/suggestions', '/admin/82brands/system/test-lab', '/admin/82brands/system/activity', '/admin/82brands/system/db-stats', '/admin/82brands/system/ai-traffic', '/admin/82brands/system/access-control',
  '/admin/senchi', '/admin/senchi/inbox', '/admin/senchi/calendar', '/admin/senchi/guests', '/admin/senchi/catalogue', '/admin/senchi/in-stay', '/admin/senchi/files', '/admin/senchi/profile',
  '/admin/senchi/settings', '/admin/senchi/settings/members', '/admin/senchi/settings/organizations', '/admin/senchi/settings/roles', '/admin/senchi/settings/security', '/admin/senchi/settings/booking-rules', '/admin/senchi/settings/activity', '/admin/senchi/settings/audit-log',
  '/admin/82brands/system/approvals', '/admin/82brands/system/tips', '/admin/senchi/companies',
  '/admin/82brands/help', '/admin/82brands/help/payments-console', '/admin/senchi/help/catalogue', '/admin/82brands/whats-new', '/admin/senchi/whats-new']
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
  const r = await page.evaluate(() => {
    const main = document.querySelector('main') || document.body
    let maxBottom = 0
    const scrollableLeft = (el) => {
      for (let a = el.parentElement; a; a = a.parentElement) {
        const o = getComputedStyle(a).overflowY
        if ((o === 'auto' || o === 'scroll') && a.scrollHeight > a.clientHeight + 1 && a.scrollTop + a.clientHeight < a.scrollHeight - 1) return true
      }
      return false
    }
    for (const el of main.querySelectorAll('*')) {
      const b = el.getBoundingClientRect()
      if (b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[role=dialog]')) {
        if (b.bottom > innerHeight + 2 && scrollableLeft(el)) continue // still reachable by scrolling that container
        maxBottom = Math.max(maxBottom, b.bottom)
      }
    }
    return { maxBottom: Math.round(maxBottom), vh: innerHeight, title: document.title }
  })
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
