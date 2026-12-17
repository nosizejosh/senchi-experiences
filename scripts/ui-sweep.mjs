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
const H = 'http://localhost:3000'
const [email, password] = process.argv.slice(2)
const allPages = ['/admin/82brands', '/admin/82brands/system', '/admin/82brands/system/users', '/admin/82brands/system/organizations', '/admin/82brands/system/payments', '/admin/82brands/system/split-payment', '/admin/82brands/system/themes', '/admin/82brands/system/suggestions', '/admin/82brands/system/test-lab', '/admin/82brands/system/db-stats', '/admin/82brands/system/ai-traffic', '/admin/82brands/system/access-control',
  '/admin/senchi', '/admin/senchi/inbox', '/admin/senchi/guests', '/admin/senchi/catalogue', '/admin/senchi/files', '/admin/senchi/profile',
  '/admin/senchi/settings', '/admin/senchi/settings/members', '/admin/senchi/settings/organizations', '/admin/senchi/settings/roles', '/admin/senchi/settings/security', '/admin/senchi/settings/audit-log',
  '/admin/82brands/help', '/admin/82brands/help/payments-console', '/admin/senchi/help/catalogue', '/admin/82brands/whats-new', '/admin/senchi/whats-new']
const pages = process.env.PAGES ? process.env.PAGES.split(',').map(p => p.trim()).filter(Boolean) : allPages
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' })
const vp = process.env.VP === 'phone' ? { width: 390, height: 800 } : { width: 1280, height: 700 }
const page = await browser.newPage({ viewport: vp })
if (email && password) await page.request.post(`${H}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin: H } })
const bad = []
const flat = []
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
    // #437: squeezed to nothing, or clipped. Only the outermost element of each is reported.
    const hiddenAway = el => !!el.closest('[aria-hidden=true],[hidden],[inert],[role=dialog],details:not([open])')
    const label = el => `<${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''}> "${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`
    const found = { squeezed: [], clipped: [] }
    for (const el of main.querySelectorAll('*')) {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.display === 'contents' || cs.visibility === 'hidden' || hiddenAway(el)) continue
      if (!(el.textContent || '').trim()) continue
      const h = el.getBoundingClientRect().height
      if (h < 4 && el.scrollHeight >= 12) found.squeezed.push(el)
      else if (/^(hidden|clip)$/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2 && el.clientHeight >= 4 && cs.webkitLineClamp === 'none') found.clipped.push(el)
    }
    const outer = list => list.filter(el => !list.some(o => o !== el && o.contains(el))).map(label)
    return { maxBottom: Math.round(maxBottom), vh: innerHeight, title: document.title, squeezed: outer(found.squeezed), clipped: outer(found.clipped) }
  })
  const ok = r.maxBottom <= r.vh + 2
  if (!ok) bad.push(p)
  for (const [kind, list] of [['SQUEEZED', r.squeezed], ['CLIPPED', r.clipped]]) {
    for (const l of list) { console.log(`${kind.padEnd(8)} ${p} ${l}`); flat.push(`${p} ${kind.toLowerCase()}`) }
  }
  console.log(`${ok ? 'ok ' : 'CUT'} ${p.padEnd(34)} bottom ${String(r.maxBottom).padStart(5)} / ${r.vh} | tab: ${r.title}`)
}
console.log('unreachable content on:', bad.length ? bad.join(' ') : 'none')
console.log('squeezed or clipped sections:', flat.length ? flat.join(', ') : 'none')
process.exitCode = bad.length || flat.length ? 1 : 0
await browser.close()
