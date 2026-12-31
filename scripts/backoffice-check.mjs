#!/usr/bin/env node
/**
 * Back office in a real browser (#372, D111, D303): colours come from the
 * design system and stay light until someone picks Dark, even on a device set
 * to dark; Dark uses the design system's dark tokens, survives a reload and
 * never reaches a guest page. The user menu offers Appearance and no Theme
 * colours. Home's cards keep big figures and changes inside them (#940). Used
 * by the smoke test; add back-office checks a page fetch can't see here.
 *
 *   NUXT_SUPER_ADMIN_EMAILS=… NUXT_SUPER_ADMIN_INITIAL_PASSWORD=… node scripts/backoffice-check.mjs [base-url]
 *
 * Uses the system Chrome, like scripts/axe-check.mjs (CHROME_PATH elsewhere).
 */
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(base)
const email = (process.env.NUXT_SUPER_ADMIN_EMAILS ?? '').split(',')[0]?.trim()
const password = process.env.NUXT_SUPER_ADMIN_INITIAL_PASSWORD
const fails = []
const expect = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what) }

// The design system's back-office primary and page colours (D36), as the browser reports them
// A click before the page has hydrated is lost
const hydrated = page => page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.$nuxt?.isHydrating === false)

const tokens = JSON.parse(readFileSync(new URL('../layers/themes/design/tokens.json', import.meta.url), 'utf8'))
const hex = s => s && s.toLowerCase()
const tokenFor = name => tokens.color.tokens.find(t => t.name === name).dark.backoffice

/**
 * Home's cards with big figures and changes of three and four figures (#940): on a
 * phone and a laptop every word and badge stays inside its own card. The server's
 * answer is the real one with these figures put in, asked for by changing Daily to Weekly.
 */
async function homeCards(ctx) {
  const BIG = { bookings: { value: 1240, change: -100 }, guests: { value: 10240, change: 1033 }, collected: { pesewas: 123_456_700, change: 1250 }, margin: { pesewas: 145_000, change: 625 }, payoutsDue: { count: 12, pesewas: 98_765_400 } }
  for (const [org, width, cards] of [['82brands', 1280, 5], ['82brands', 390, 5], ['senchi', 1280, 4], ['senchi', 390, 4]]) {
    const page = await ctx.newPage()
    await page.setViewportSize({ width, height: 844 })
    await page.route(/\/api\/(admin\/platform|host\/senchi)\/home\?.*period=weekly/, async (r) => {
      const res = await r.fetch()
      const json = await res.json()
      for (const k of Object.keys(BIG)) if (json[k]) json[k] = { ...json[k], ...BIG[k] }
      await r.fulfill({ response: res, json })
    })
    await page.goto(`${base}/admin/${org}`, { waitUntil: 'networkidle' })
    await page.getByRole('combobox').filter({ hasText: 'Daily' }).click()
    await page.getByRole('option', { name: /weekly/i }).click()
    const shown = await page.getByText('GH₵1,234,567', { exact: true }).first().waitFor({ timeout: 10_000 }).then(() => true, () => false)
    const { n, spilled } = await page.evaluate(() => {
      const found = [...document.querySelectorAll('[data-slot=root][class*="first:rounded-l-lg"]')]
      const spilled = []
      for (const card of found) {
        const c = card.getBoundingClientRect()
        const inner = c.right - Number.parseFloat(getComputedStyle(card.querySelector('[data-slot=container]') ?? card).paddingRight)
        // The words themselves, not their boxes: a paragraph's box can be right while its text runs on
        const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT)
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          if (!t.textContent.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(t)
          for (const b of range.getClientRects()) if (b.width > 0 && b.right > inner + 1) spilled.push(`"${t.textContent.trim().slice(0, 24)}" by ${Math.round(b.right - inner)} px`)
        }
      }
      return { n: found.length, spilled: [...new Set(spilled)] }
    })
    expect(shown && n === cards && !spilled.length, `Home's cards for ${org} at ${width} px keep their figures and changes inside (${n} cards; ${spilled.join(', ') || 'nothing over'}${shown ? '' : '; the figures never showed'})`)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/home-${org}-${width}.png` })
    await page.close()
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
try {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme })
    const signIn = await ctx.request.post(`${base}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin: base } })
    if (!signIn.ok()) { expect(false, `signed in as a sys-admin (${signIn.status()})`); continue }
    const page = await ctx.newPage()
    await page.goto(`${base}/admin/senchi/catalogue`, { waitUntil: 'networkidle' })
    await hydrated(page)
    const look = await page.evaluate(() => {
      const cs = getComputedStyle(document.documentElement)
      return { dark: document.documentElement.classList.contains('dark'), primary: cs.getPropertyValue('--ui-primary').trim(), dsPrimary: cs.getPropertyValue('--ds-primary').trim(), bg: getComputedStyle(document.body).backgroundColor }
    })
    expect(!look.dark && !!look.dsPrimary && hex(look.primary) === hex(look.dsPrimary),
      `device set to ${scheme}: back office stays light in the design system's colours (dark class: ${look.dark}, --ui-primary ${look.primary}, --ds-primary ${look.dsPrimary}, page ${look.bg})`)

    if (scheme === 'light') {
      await page.getByRole('button', { name: /admin/ }).last().click()
      await page.locator('[role^=menuitem]').first().waitFor()
      const items = await page.locator('[role^=menuitem]').allInnerTexts()
      const labels = items.map(s => s.trim())
      const offered = labels.filter(s => /^(Theme|Primary|Neutral)$/.test(s))
      expect(labels.includes('Appearance') && offered.length === 0, `the user menu offers Appearance and no Theme colours (${labels.join(', ')})`)

      // Choose Dark in the menu (#143, D303)
      await page.getByRole('menuitem', { name: 'Appearance' }).click()
      await page.getByRole('menuitemcheckbox', { name: 'Dark' }).click()
      // A choice that never takes is said by the check below
      await page.waitForFunction(() => document.documentElement.classList.contains('dark') && document.cookie.includes('bo-appearance=dark')).catch(() => {})
      const dark = tokenFor('surface')
      const chosen = () => page.evaluate(() => {
        const cs = getComputedStyle(document.documentElement)
        return { dark: document.documentElement.classList.contains('dark'), surface: cs.getPropertyValue('--ds-surface').trim(), uiBg: cs.getPropertyValue('--ui-bg').trim(), primary: cs.getPropertyValue('--ui-primary').trim(), dsPrimary: cs.getPropertyValue('--ds-primary').trim() }
      })
      const isDark = v => v.dark && hex(v.surface) === hex(dark) && hex(v.uiBg) === hex(dark) && hex(v.primary) === hex(v.dsPrimary)
      let now = await chosen()
      expect(isDark(now), `choosing Dark turns the back office to the dark tokens (${JSON.stringify(now)})`)
      // The server draws it dark from the cookie, so a reload doesn't flash light
      const html = await (await ctx.request.get(`${base}/admin/senchi/catalogue`)).text()
      expect(/<html[^>]*class="[^"]*\bdark\b/.test(html), 'the server sends the page dark once Dark is chosen')
      await page.reload({ waitUntil: 'networkidle' })
      now = await chosen()
      expect(isDark(now), `Dark is kept after a reload (${JSON.stringify(now)})`)
      // Guest pages stay light on the same browser
      await page.goto(`${base}/`, { waitUntil: 'networkidle' })
      const guest = await page.evaluate(() => ({ dark: document.documentElement.classList.contains('dark'), surface: getComputedStyle(document.documentElement).getPropertyValue('--ds-surface').trim() }))
      expect(!guest.dark && hex(guest.surface) !== hex(dark), `a guest page stays light with Dark chosen (${JSON.stringify(guest)})`)
      // Choose Light in the menu: at once, and kept after a reload
      await page.goto(`${base}/admin/senchi/catalogue`, { waitUntil: 'networkidle' })
      await hydrated(page)
      await page.getByRole('button', { name: /admin/ }).last().click()
      await page.getByRole('menuitem', { name: 'Appearance' }).click()
      await page.getByRole('menuitemcheckbox', { name: 'Light' }).click()
      await page.waitForFunction(() => !document.documentElement.classList.contains('dark') && document.cookie.includes('bo-appearance=light')).catch(() => {})
      now = await chosen()
      expect(!now.dark && hex(now.surface) !== hex(dark), `choosing Light turns it back at once (${JSON.stringify(now)})`)
      await page.reload({ waitUntil: 'networkidle' })
      now = await chosen()
      expect(!now.dark, `Light is kept after a reload (${JSON.stringify(now)})`)
    }
    if (scheme === 'light') {
      // Every partner's page draws in the browser (#512: a select item with an empty value
      // threw while hydrating, so the server's 200 hid "Something went wrong")
      const list = await (await ctx.request.get(`${base}/api/host/senchi/partners`)).json().catch(() => ({ partners: [] }))
      for (const pt of (list.partners ?? []).slice(0, 3)) {
        await page.goto(`${base}/admin/senchi/catalogue/partners/${pt.partnershipId}`, { waitUntil: 'networkidle' })
        const title = await page.title()
        expect(!/went wrong/i.test(title) && title.includes(pt.name), `the partner page for ${pt.name} draws (tab: ${title})`)
      }
      expect((list.partners ?? []).length > 0, 'found Senchi\'s partners to open')

      // Help's search reads the whole text, and a result on another page opens at its section (#666, #667:
      // the router scrolled before the page drew, so it opened at the top)
      await page.goto(`${base}/admin/82brands/help/catalogue`, { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: /Search the manual/ }).first().click()
      await page.getByPlaceholder(/Search the manual/).fill('cancelling two-step undone')
      const first = page.locator('[role="option"]').first()
      await first.waitFor({ timeout: 5000 }).catch(() => {})
      const label = (await first.innerText().catch(() => '')).replace(/\s+/g, ' ')
      expect(label.trim().startsWith('Cancelling') && /two-step sign-in/.test(label), `Help search: the first result is Cancelling, with its sentence (${label.slice(0, 120)})`)
      await first.click().catch(() => {})
      await page.waitForFunction(() => {
        const at = document.getElementById('cancelling')?.getBoundingClientRect().top
        return location.hash === '#cancelling' && at !== undefined && at >= 0 && at < 400
      }, null, { timeout: 10_000 }).catch(() => {})
      const top = await page.evaluate(() => document.getElementById('cancelling')?.getBoundingClientRect().top ?? null)
      expect(page.url().endsWith('/help/bookings#cancelling') && top !== null && top >= 0 && top < 400, `Help search: the result opens Bookings at Cancelling (${page.url()}, section at ${top} px)`)
    }
    if (scheme === 'light') await homeCards(ctx)
    await ctx.close()
  }
  expect(tokens && typeof tokens === 'object', 'read the design tokens')
} finally {
  await browser.close()
}

if (fails.length) { console.error(`\n${fails.length} back-office problem(s)`); process.exit(1) }
console.log('\nThe back office keeps the design system\'s colours, light by default and dark only when chosen.')
