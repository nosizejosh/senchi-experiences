#!/usr/bin/env node
/**
 * Guest flow checks in a real browser (#257): small things a guest does
 * that a page fetch can't see. Used by the smoke test; runs locally against
 * any base URL. Add a check here when a flow bug gets past the smoke test.
 * Also: motion moods, the postcard-to-page transition and Data and motion (#113),
 * the public pages' structured data (#50): every JSON-LD block parses, each
 * page has its types, and every FAQ question and answer is on the page itself;
 * and an assistant's booking: the terms tick on its payment link (#358, D85).
 * That last part books, so it needs NUXT_DATABASE_URL, a test
 * NUXT_PAYSTACK_SECRET_KEY (a stand-in Paystack answers on :4010) and the
 * super-admin's sign-in, and removes what it made; without them it's skipped.
 *
 *   node scripts/flow-check.mjs [base-url]   (default http://localhost:3000)
 *
 * Uses the system Chrome, like scripts/axe-check.mjs (CHROME_PATH elsewhere).
 * Laptops get the designed calendar (#297, D186) and phones the browser's own,
 * which a script can't see, so each date field's showPicker() is counted
 * instead (and whether the field had been drawn yet, #292).
 */
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { AxeBuilder } from '@axe-core/playwright'
import { requireFreshBuild } from './lib/fresh-build.mjs'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(base)
const fails = []
const expect = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what) }
/** The super-admin's session, signed in once for every check here: more sign-ins than that in a row are refused (#126) */
let staffSession = null
const staffCookies = (emails, pw) => staffSession ??= (async () => {
  const signIn = await fetch(`${base}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': base }, body: JSON.stringify({ email: emails.split(',')[0].trim(), password: pw }) })
  if (!signIn.ok) throw new Error(`the super-admin could not sign in (${signIn.status})`)
  return signIn.headers.getSetCookie().map(x => x.split(';')[0]).map(kv => ({ name: kv.slice(0, kv.indexOf('=')), value: kv.slice(kv.indexOf('=') + 1), url: base }))
})()

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await ctx.route(/images\.unsplash\.com/, r => r.abort())
await ctx.addInitScript(() => {
  window.__pickers = []
  window.__unpainted = []
  // Mark each date field once a frame has drawn it: a calendar opened on a field
  // the browser hasn't painted yet opens in the window's corner on laptops (#292)
  const mark = () => { document.querySelectorAll('input[type=date]').forEach((el) => { el.__painted = true }); requestAnimationFrame(mark) }
  requestAnimationFrame(mark)
  HTMLInputElement.prototype.showPicker = function () {
    const name = this.id || this.getAttribute('aria-label') || this.type
    window.__pickers.push(name)
    if (!this.__painted) window.__unpainted.push(name)
  }
})
const page = await ctx.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
const pickers = () => page.evaluate(() => window.__pickers.slice())

try {
  // Stays door, laptop: one tap on "Pick a date" opens the designed calendar under the field, not the browser's (#257, #297)
  const scripts = []
  page.on('response', (r) => { if (/\.js(\?|$)/.test(r.url()) && r.url().startsWith(base)) scripts.push(r.url()) })
  await page.goto(`${base}/?start=stays`, { waitUntil: 'networkidle' })
  const dialog = () => page.locator('[role="dialog"][aria-label^="Choose the date"]')
  expect(await dialog().count() === 0, 'Stays door: no calendar is loaded or open until a date field is tapped')
  // The calendar's code (reka-ui's Calendar and the date library) is in no script the page loaded by itself (D52, D53)
  const withCalendar = async urls => (await Promise.all([...new Set(urls)].map(async u => (await (await fetch(u)).text()).includes('data-reka-calendar-cell-trigger') ? u : null))).filter(Boolean)
  const pageScripts = scripts.length
  expect((await withCalendar(scripts)).length === 0, `Stays door: none of the ${pageScripts} scripts the page loads holds the calendar's code`)
  // The date field is the "Pick a date" chip itself (#824): one tap, nothing else appears
  const whenRow = page.getByRole('group', { name: 'When' })
  expect(await whenRow.locator('label.chip-date').textContent() === 'Pick a date' && (await whenRow.locator('label[for="stay-date"], .mt-3 label').count()) === 0, 'Stays door: the fourth chip reads "Pick a date" and there is no separate "Arriving on" field')
  await page.locator('#stay-date').click()
  await dialog().waitFor({ timeout: 8000 }).catch(() => {})
  expect((await withCalendar(scripts.slice(pageScripts))).length === 1, 'Stays door, laptop: the calendar\'s code arrives with the tap, in one script')
  {
    // Accessible while open (WCAG 2.1 A and AA, as scripts/axe-check.mjs)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(violations.length === 0, `Stays door, laptop: the open calendar has no axe problems${violations.length ? `: ${violations.map(v => `${v.id} ${v.nodes[0]?.target?.join(' ')}`).join('; ')}` : ''}`)
  }
  expect(await dialog().count() === 1, 'Stays door, laptop: tapping "Pick a date" opens the designed calendar on the same tap')
  expect((await pickers()).length === 0, 'Stays door, laptop: the browser\'s own calendar does not open as well')
  expect((await dialog().getAttribute('aria-label')) === 'Choose the date: Arriving on', 'Stays door, laptop: the calendar is named for its field')
  {
    const f = await page.locator('#stay-date').boundingBox()
    const d = await dialog().boundingBox()
    expect(!!f && !!d && d.y >= f.y + f.height && Math.abs(d.x - f.x) < 40, `Stays door, laptop: the calendar sits under the "Arriving on" field (field bottom ${f?.y + f?.height}, calendar top ${d?.y}, lefts ${f?.x} and ${d?.x})`)
  }
  expect(await dialog().locator('[role="button"][data-disabled], [role="button"][data-unavailable]').count() > 0, 'Stays door, laptop: days before tomorrow are greyed out')
  const free = dialog().locator('[data-reka-calendar-cell-trigger]:not([data-disabled]):not([data-unavailable]):not([data-outside-view])')
  const target = free.nth(4)
  const wanted = await target.getAttribute('data-value')
  const before = await page.locator('#stay-date').inputValue()
  await target.click()
  expect(await dialog().count() === 0 && (await page.locator('#stay-date').inputValue()) === wanted && wanted !== before, `Stays door, laptop: choosing a day sets the field (${before} to ${wanted}) and closes the calendar`)
  expect(await page.evaluate(() => document.activeElement?.id) === 'stay-date', 'Stays door, laptop: focus goes back to the date field')
  {
    // The chip is now the day picked, pressed, and "Pick a date" is gone; a preset puts it back (#824)
    const chip = whenRow.locator('label.chip-date')
    const words = (await chip.innerText()).replace(/\s+/g, ' ').trim()
    expect(/^Arriving on \w{3} \d{1,2} \w{3}$/.test(words) && (await chip.evaluate(e => e.classList.contains('chip-date-on'))), `Stays door: after choosing, the chip reads "Arriving on <day>" and shows as chosen (reads "${words}")`)
    expect((await whenRow.getByText('Pick a date').count()) === 0, 'Stays door: "Pick a date" is gone once a day is chosen')
    await whenRow.getByRole('button', { name: 'This weekend' }).click()
    expect((await chip.textContent() ?? '').trim() === 'Pick a date' && !(await chip.evaluate(e => e.classList.contains('chip-date-on'))), 'Stays door: a preset tapped again puts "Pick a date" back')
    await page.locator('#stay-date').click()
    await dialog().waitFor({ timeout: 8000 }).catch(() => {})
    await page.keyboard.press('Escape')
    expect((await chip.textContent() ?? '').trim() === 'Pick a date', 'Stays door: cancelling the calendar leaves "Pick a date" alone')
    await page.locator('#stay-date').click()
    await dialog().waitFor({ timeout: 8000 }).catch(() => {})
    await free.nth(4).click()
  }
  await page.locator('#stay-date').click()
  await dialog().waitFor({ timeout: 8000 }).catch(() => {})
  expect(await dialog().count() === 1 && await dialog().locator('[data-selected]').getAttribute('data-value') === wanted, 'Stays door, laptop: tapping the field opens the calendar again, on the chosen day')
  await page.locator('#stay-date').click()
  await page.waitForTimeout(500)
  expect(await dialog().count() === 0, 'Stays door, laptop: a second tap on the field closes it')
  await page.locator('#stay-date').click()
  await dialog().waitFor({ timeout: 8000 }).catch(() => {})
  await page.keyboard.press('Escape')
  expect(await dialog().count() === 0 && await page.evaluate(() => document.activeElement?.id) === 'stay-date', 'Stays door, laptop: Escape closes it and returns to the field')
  await page.locator('#stay-date').click()
  await dialog().waitFor({ timeout: 8000 }).catch(() => {})
  await page.mouse.click(5, 5)
  expect(await dialog().count() === 0, 'Stays door, laptop: a tap anywhere else closes it')
  expect((await pickers()).length === 0, 'Stays door, laptop: the browser\'s own calendar never opened')

  // Stays door, phone: the phone's own picker, no calendar of ours (#297)
  {
    const touch = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    await touch.route(/images\.unsplash\.com/, r => r.abort())
    await touch.addInitScript(() => {
      window.__pickers = []
      HTMLInputElement.prototype.showPicker = function () { window.__pickers.push(this.id || this.getAttribute('aria-label') || this.type) }
    })
    const ph = await touch.newPage()
    await ph.goto(`${base}/?start=stays`, { waitUntil: 'networkidle' })
    {
      // Three chips on one row on a phone: two presets and Pick a date; Midweek waits for wider screens (#824)
      const chips = ph.getByRole('group', { name: 'When' }).locator('.chip:visible')
      const boxes = await chips.evaluateAll(els => els.map(e => ({ text: e.textContent.trim(), top: Math.round(e.getBoundingClientRect().top), right: Math.round(e.getBoundingClientRect().right) })))
      expect(boxes.length === 3 && boxes.map(b => b.text).join('|') === 'This weekend|Next weekend|Pick a date' && new Set(boxes.map(b => b.top)).size === 1 && Math.max(...boxes.map(b => b.right)) <= 390, `Stays door, phone: three When chips on one row (${JSON.stringify(boxes)})`)
    }
    await ph.locator('#stay-date').tap()
    await ph.waitForTimeout(500)
    expect((await ph.evaluate(() => window.__pickers.slice())).includes('stay-date'), 'Stays door, phone: "Pick a date" opens the phone\'s own picker')
    expect(await ph.locator('[role="dialog"][aria-label^="Choose the date"]').count() === 0, 'Stays door, phone: no calendar of ours')
    await touch.close()
  }

  // Stays door cards (#259): the first row shows at once; the rest come on scroll or "Show all"
  {
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
    await phone.route(/images\.unsplash\.com/, r => r.abort())
    await phone.goto(`${base}/?start=stays`, { waitUntil: 'networkidle' })
    await phone.waitForTimeout(800)
    const cards = () => phone.locator('ul.stay-grid:not([aria-hidden]) > li').count()
    const first = await cards()
    const more = phone.getByRole('button', { name: /^Show all \d+ stays$/ })
    if (first === 0) {
      expect(await phone.getByText('still signing lodges up').count() > 0, 'Stays door: shows stay cards, or says lodges are still being signed up')
    }
    else if (await more.count()) {
      const all = Number((await more.innerText()).match(/\d+/)[0])
      expect(first === 4, `Stays door: the first 4 cards show at load (got ${first})`)
      for (let k = 0; k < 12 && await cards() < all; k++) { await phone.mouse.wheel(0, 500); await phone.waitForTimeout(250) }
      expect(await cards() === all, `Stays door: scrolling down shows all ${all} stays`)
      await phone.reload({ waitUntil: 'networkidle' })
      await phone.waitForTimeout(800)
      await phone.getByRole('button', { name: /^Show all/ }).focus()
      await phone.keyboard.press('Enter')
      await phone.waitForTimeout(500)
      expect(await cards() === all, `Stays door: "Show all ${all} stays" by keyboard shows them all`)
    }
    else {
      expect(first > 0 && first <= 4, `Stays door: ${first} cards and no "Show all" when there are 4 or fewer`)
    }
    await phone.context().close()
  }

  // Planner, laptop: the When field opens the designed calendar from anywhere on it (#171, #297)
  await page.goto(`${base}/plan/lake-day-out`, { waitUntil: 'networkidle' })
  await page.evaluate(() => { window.__pickers = [] })
  await page.locator('[aria-label="Choose the date"]').click()
  await dialog().waitFor({ timeout: 8000 }).catch(() => {})
  expect(await dialog().count() === 1 && (await pickers()).length === 0, 'Planner, laptop: tapping When opens the designed calendar, not the browser\'s')
  {
    const shown = await page.locator('.stub-value').first().innerText()
    const day = dialog().locator('[data-reka-calendar-cell-trigger]:not([data-disabled]):not([data-unavailable]):not([data-outside-view]):not([data-selected])').nth(3)
    const iso = await day.getAttribute('data-value')
    await day.click()
    await page.waitForTimeout(300)
    expect(await dialog().count() === 0 && (await page.locator('[aria-label="Choose the date"]').inputValue()) === iso && (await page.locator('.stub-value').first().innerText()) !== shown, `Planner, laptop: choosing ${iso} changes the When on the pass ("${shown}" to "${await page.locator('.stub-value').first().innerText()}")`)
  }

  // The chat start (#111): tiles answer each question, "That's it" opens the sky; a fresh context so no saved plan skips it
  {
    const chatCtx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await chatCtx.route(/images\.unsplash\.com/, r => r.abort())
    const chat = await chatCtx.newPage()
    chat.on('pageerror', e => errors.push(e.message))
    await chat.goto(`${base}/plan/lake-day-out?chat=1`, { waitUntil: 'networkidle' })
    await chat.locator('.chat .tile', { hasText: 'This Saturday' }).click()
    await chat.getByText('How many of you?').waitFor({ timeout: 5000 }).catch(() => {})
    expect(await chat.getByText('How many of you?').count() > 0, 'Chat start: a day tile asks how many next')
    await chat.locator('.chat .tile', { hasText: 'Two of us' }).click()
    await chat.locator('.chat .tile', { hasText: 'That\'s it' }).click({ timeout: 5000 })
    await chat.waitForURL(u => !u.search.includes('chat='), { timeout: 5000 }).catch(() => {})
    expect(!chat.url().includes('chat=') && await chat.locator('.card').count() > 0, 'Chat start: That\'s it opens the day on the sky')
    await chatCtx.close()
  }

  // The chat above the dock (#826): the dock grows as the day does (a flight to add, the line about the AI helper), and the newest
  // bubble stays whole between the pass and the dock, on a tall phone and with a browser's bars taking their share
  for (const height of [844, 664]) {
    const dockCtx = await browser.newContext({ viewport: { width: 390, height }, hasTouch: true, isMobile: true })
    await dockCtx.route(/images\.unsplash\.com/, r => r.abort())
    const p = await dockCtx.newPage()
    p.on('pageerror', e => errors.push(e.message))
    const seen = async (what) => {
      await p.waitForTimeout(1500) // the answer, its price and the scroll
      const m = await p.evaluate(() => {
        const box = el => el?.getBoundingClientRect()
        const line = box([...document.querySelectorAll('.chat [role="log"] .say')].at(-1))
        return { top: Math.round(line?.top), bottom: Math.round(line?.bottom), pass: Math.round(box(document.querySelector('.chat-top'))?.bottom), dock: Math.round(box(document.querySelector('.dock'))?.top), tile: Math.round(box(document.querySelector('.chat .tile'))?.bottom) }
      })
      expect(m.bottom <= m.dock && m.top >= m.pass && m.tile <= m.dock, `Chat, 390 × ${height}: ${what}, the newest bubble (${m.top} to ${m.bottom}) and its first tile (to ${m.tile}) sit between the pass (${m.pass}) and the dock (${m.dock})`)
    }
    const say = async (text) => { await p.locator('#plan-talk').fill(text); await p.locator('#plan-talk').press('Enter') }
    await p.goto(`${base}/plan/lake-day-out?chat=1`, { waitUntil: 'networkidle' })
    await seen('as it opens')
    await p.locator('.chat .tile', { hasText: 'This Saturday' }).tap()
    await seen('after a day')
    await p.locator('.chat .tile', { hasText: 'Two of us' }).tap()
    await seen('after a group')
    await say('add the kotoka pick-up')
    await p.getByText('Add each flight\'s number and time to book.').waitFor({ timeout: 5000 }).catch(() => {})
    expect(await p.locator('.dock').getByText('Add each flight\'s number and time to book.').count() === 1, `Chat, 390 × ${height}: the pick-up is in, and the dock asks for its flight (is the seeded test-kotoka-pickup published?)`)
    await seen('with a flight to add')
    await say('continuing my testing of the chat')
    await seen('after the guest\'s own words')
    // Out of the chat, the page ends above the dock too
    await p.locator('.chat .tile', { hasText: 'That\'s it' }).tap()
    await p.waitForTimeout(800)
    const end = await p.evaluate(() => ({ space: parseFloat(getComputedStyle(document.querySelector('.dock').parentElement).paddingBottom), dock: document.querySelector('.dock').offsetHeight }))
    expect(end.space >= end.dock, `Planner, 390 × ${height}: the page keeps ${end.space} px under the day for a dock of ${end.dock} px`)
    await dockCtx.close()
  }

  // A shared planner link (#808): the server draws the link's own day, never the occasion's first; Lighthouse measures the shift
  {
    const html = await (await fetch(`${base}/plan/lake-day-out?with=test-kotoka-pickup&guests=3`)).text()
    const drawn = html.replace(/<script[\s\S]*?<\/script>/g, ' ')
    expect(/Here(&#39;|')s your day: kotoka/.test(drawn) && /class="pick-wrap"/.test(drawn) && !/Island cruise on the Volta/.test(drawn), 'Shared planner link: the page arrives with the link\'s pick-up drawn, not the occasion\'s own stops')
    await page.goto(`${base}/plan/lake-day-out?with=test-kotoka-pickup&guests=3`, { waitUntil: 'networkidle' })
    expect(!page.url().includes('?') && await page.locator('.pick-wrap').count() === 1 && (await page.locator('.stub-value').nth(1).innerText()) === '3', `Shared planner link: opened, it keeps the pick-up and the group, and the address is cleared (${page.url()})`)
  }

  // A stay's page: the booking box's date opens the calendar (#257), when a stay is published
  const list = await (await fetch(`${base}/api/experiences`)).json().catch(() => [])
  const stay = Array.isArray(list) ? list.find(p => p.kind === 'stay_night') : null
  if (stay) {
    await page.goto(`${base}/stays/${stay.slug}`, { waitUntil: 'networkidle' })
    await page.evaluate(() => { window.__pickers = [] })
    await page.locator('input[type="date"]').first().click()
    await dialog().waitFor({ timeout: 8000 }).catch(() => {})
    expect(await dialog().count() === 1 && (await pickers()).length === 0, `Stay page (${stay.slug}), laptop: tapping the date opens the designed calendar`)
    await page.keyboard.press('Escape')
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

  // Motion and media (#113, D95): each occasion moves in its mood, a postcard grows into its page,
  // a broken hero photo gives way to the drawing, and Data and motion's switches reach <html>
  const first = await fetch(`${base}/`)
  expect(!(first.headers.getSetCookie?.() ?? []).some(c => c.startsWith('senchi_prefs=')), 'a first visit to a guest page sets no Data and motion cookie (D59)')
  await page.goto(`${base}/funeral-weekend`, { waitUntil: 'networkidle' })
  expect(await page.evaluate(() => document.documentElement.dataset.motion) === 'still', '/funeral-weekend moves the Still way')
  await page.goto(`${base}/`, { waitUntil: 'networkidle' })
  expect(await page.evaluate(() => [...document.body.querySelectorAll('*')].filter(el => getComputedStyle(el).viewTransitionName !== 'none').length) === 0, 'the home page names no postcard until one is tapped, so no two share a name')
  await page.evaluate(() => {
    window.__vt = []
    const start = document.startViewTransition?.bind(document)
    if (start) {
      document.startViewTransition = (...a) => {
        const t = start(...a)
        const i = window.__vt.push('pending') - 1
        t.ready.then(() => { window.__vt[i] = 'ran' }, (e) => { window.__vt[i] = `skipped: ${e?.name}` })
        return t
      }
    }
  })
  const card = page.locator('a.postcard:visible').first()
  const cardSlug = await card.getAttribute('data-theme')
  await card.click()
  await page.waitForURL(`**/${cardSlug}`)
  await page.waitForTimeout(800)
  const hero = await page.evaluate(() => {
    const el = document.querySelector('article .postcard')
    return { name: el ? getComputedStyle(el).viewTransitionName : null, settle: el ? getComputedStyle(el).animationName : null, vt: window.__vt }
  })
  expect(hero.vt.length === 1 && hero.vt[0] === 'ran' && hero.name === `oc-${cardSlug}` && hero.settle === 'none', `a postcard grows into /${cardSlug}: one page transition that ran, the same name, no second settle (got ${JSON.stringify(hero)})`)
  // Images from Unsplash are blocked in this browser (top of the file), so a stock hero photo can't load
  const lake = await (await fetch(`${base}/api/themes/lake-day-out`)).json()
  if (lake.media?.photo) {
    const html = await (await fetch(`${base}/lake-day-out`)).text()
    await page.goto(`${base}/lake-day-out`, { waitUntil: 'networkidle' })
    const after = await page.evaluate(() => ({ img: document.querySelectorAll('article .postcard img.hero-photo').length, drawn: !!document.querySelector('article .postcard > svg') }))
    expect(/<img[^>]*hero-photo/.test(html) && after.img === 0 && after.drawn, `/lake-day-out: the server draws the hero photo, and when it can't load the drawn postcard takes its place (got ${JSON.stringify(after)})`)
  }
  else {
    console.log('skip /lake-day-out has no hero photo (stock heroes end at stockUntil)')
  }
  await page.getByRole('button', { name: 'Data and motion' }).click()
  await page.waitForFunction(() => !!document.querySelector('dialog[open]'), null, { timeout: 5000 }).catch(() => {})
  const lightSwitch = page.getByRole('switch', { name: 'Light on data' })
  const lessSwitch = page.getByRole('switch', { name: 'Less motion' })
  await lightSwitch.click()
  await lessSwitch.click()
  await page.waitForTimeout(300) // the head updates on the next frame
  const html = await page.evaluate(() => ({ light: document.documentElement.hasAttribute('data-light'), less: document.documentElement.hasAttribute('data-less-motion') }))
  expect(html.light && html.less && await lightSwitch.getAttribute('aria-checked') === 'true', `Data and motion: Light on data and Less motion reach <html> (got ${JSON.stringify(html)})`)
  await page.reload({ waitUntil: 'networkidle' })
  expect(await page.evaluate(() => document.documentElement.hasAttribute('data-light') && document.documentElement.hasAttribute('data-less-motion')), 'Data and motion: the choices are still there after a reload, drawn by the server')
  await ctx.clearCookies()
  expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)
}
catch (e) {
  fails.push(String(e?.message ?? e).split('\n')[0])
  console.log('FAIL', fails.at(-1))
}

/*
 * Structured data on the public pages (#50, D96): read from the server's HTML, as search
 * engines and assistants read it. Every block parses; each page carries its types; and
 * every question and answer in a FAQPage is also on the page, as search engines require.
 */
async function structuredData() {
  const graphOf = async (path) => {
    const html = await (await fetch(`${base}${path}`)).text()
    const blocks = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1])
    let parsed
    try {
      parsed = blocks.map(b => JSON.parse(b))
    }
    catch {
      return { ok: false, nodes: [], text: '' }
    }
    const text = html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ')
    return { ok: parsed.length > 0 && parsed.every(p => p['@context'] === 'https://schema.org'), nodes: parsed.flatMap(p => p['@graph'] ?? []), text }
  }
  const types = nodes => nodes.flatMap(n => [n['@type']].flat())
  const faqOnPage = (g) => {
    const faq = g.nodes.find(n => n['@type'] === 'FAQPage')
    const missing = (faq?.mainEntity ?? []).filter(q => !g.text.includes(q.name) || !g.text.includes(q.acceptedAnswer?.text))
    return { count: faq?.mainEntity?.length ?? 0, missing: missing.map(q => q.name) }
  }

  const home = await graphOf('/')
  const agency = home.nodes.find(n => n['@type'] === 'TravelAgency')
  // No phone in structured data until the business line exists (#189): the default is Josh's own number
  expect(home.ok && /^https?:\/\/.+\/icons\/icon-512\.png$/.test(agency?.logo ?? '') && agency?.address?.addressLocality === 'Accra' && !/telephone/.test(JSON.stringify(home.nodes)), 'home: the agency has its logo and Accra address, and no phone number')

  const lake = await graphOf('/lake-day-out')
  const trip = lake.nodes.find(n => n['@type'] === 'TouristTrip')
  const lakeFaq = faqOnPage(lake)
  // An experience with a schedule says when it runs, not that its partner confirms the day and time (#780); one without says that
  const walk = await graphOf('/experiences/test-gorge-walk')
  expect(/When it runs\s+[^.]*07:30/.test(walk.text) && !walk.text.includes('confirms the day and time'), '/experiences/test-gorge-walk: When it runs has its days and times, and not "confirms the day and time when you ask"')
  const asked = await graphOf('/stays/test-riverside-room')
  expect(asked.text.includes('confirms the day and time when you ask'), '/stays/test-riverside-room: no schedule, so its partner confirms the day and time')
  expect(lake.ok && trip?.itinerary?.itemListElement?.length > 0 && types(lake.nodes).includes('BreadcrumbList'), `/lake-day-out: a trip with its ${trip?.itinerary?.itemListElement?.length ?? 0} stops as its itinerary, and breadcrumbs`)
  expect(lakeFaq.count > 0 && lakeFaq.missing.length === 0, `/lake-day-out: all ${lakeFaq.count} FAQ questions and answers are on the page${lakeFaq.missing.length ? ` (missing: ${lakeFaq.missing.join(' | ')})` : ''}`)

  const listed = await (await fetch(`${base}/api/experiences`)).json()
  const all = Array.isArray(listed) ? listed : []
  // An experience: a trip priced a person, under its partner. The seed publishes only stays,
  // so with the database at hand one is published for the check, beside a test lodge's cabin
  let outing = all.find(x => x.kind === 'experience')
  let fixture = null
  if (!outing && process.env.NUXT_DATABASE_URL) {
    const { default: pg } = await import('pg')
    fixture = new pg.Client({ connectionString: process.env.NUXT_DATABASE_URL })
    await fixture.connect()
    const { rows: [cabin] } = await fixture.query(`SELECT organization_id, supplier_organization_id, partnership_id FROM product WHERE slug = 'test-weekend-cabin'`)
    if (cabin) {
      const id = crypto.randomUUID()
      await fixture.query(
        `INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, description, price_basis, booking_mode,
           net_rate_pesewas, markup_percent, guest_price_pesewas, rate_is_estimate, min_guests, max_guests, included, excluded, meeting_point,
           duration_minutes, rate_in_writing, terms_on_file, tested_on, status)
         VALUES ($1, $2, $3, $4, 'flow-check-canoe', 'experience', 'Flow check canoe', 'A canoe on the Volta.', 'per_person', 'instant',
           10000, 20, 12000, false, 1, 6, '["Life jackets"]', '[]', 'Cabin jetty', 90, true, true, current_date, 'published')`,
        [id, cabin.organization_id, cabin.supplier_organization_id, cabin.partnership_id])
      await fixture.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
         VALUES ($1, $2, $3, '{6}', '{10:00}', 6, current_date)`, [crypto.randomUUID(), cabin.organization_id, id])
      outing = { slug: 'flow-check-canoe', kind: 'experience' }
    }
  }
  expect(!!outing, `a published experience to check (${outing?.slug ?? 'none'})`)
  try {
    if (outing) {
    const g = await graphOf(`/experiences/${outing.slug}`)
    const node = g.nodes.find(n => types([n]).includes('TouristTrip'))
    const faq = faqOnPage(g)
    const crumbs = g.nodes.find(n => n['@type'] === 'BreadcrumbList')?.itemListElement ?? []
    expect(g.ok && types([node ?? {}]).includes('Product') && !!node?.offers?.priceSpecification?.unitText && crumbs.length === 3 && /\/partners\//.test(crumbs[1]?.item ?? ''), `/experiences/${outing.slug}: a trip with its price's unit (${node?.offers?.priceSpecification?.unitText ?? 'none'}), under its partner`)
    expect(faq.count >= 5 && faq.missing.length === 0, `/experiences/${outing.slug}: all ${faq.count} questions and answers are on the page${faq.missing.length ? ` (missing: ${faq.missing.join(' | ')})` : ''}`)
    }
  }
  finally {
    if (fixture) {
      await fixture.query(`DELETE FROM schedule_rule WHERE product_id IN (SELECT id FROM product WHERE slug = 'flow-check-canoe')`)
      await fixture.query(`DELETE FROM product WHERE slug = 'flow-check-canoe'`)
      await fixture.end()
    }
  }
  // A stay; the seed publishes one, so none is a failure, not a skip
  const stay = all.find(x => x.kind === 'stay_night')
  expect(!!stay, `a published stay to check (${stay?.slug ?? 'none: the catalogue seed publishes one'})`)
  if (!stay) return
  const room = await graphOf(`/experiences/${stay.slug}`)
  const product = room.nodes.find(n => types([n]).includes('Product'))
  const roomFaq = faqOnPage(room)
  expect(room.ok && types([product ?? {}]).includes('Accommodation') && product?.offers?.priceSpecification?.unitText === 'night' && types(room.nodes).includes('BreadcrumbList'), `/experiences/${stay.slug}: a place to sleep, priced a night, with breadcrumbs`)
  expect(roomFaq.count >= 5 && roomFaq.missing.length === 0, `/experiences/${stay.slug}: all ${roomFaq.count} questions and answers are on the page${roomFaq.missing.length ? ` (missing: ${roomFaq.missing.join(' | ')})` : ''}`)
  const partnerSlug = (await (await fetch(`${base}/api/experiences/${stay.slug}`)).json()).partnerSlug
  if (partnerSlug) {
    const partner = await graphOf(`/partners/${partnerSlug}`)
    expect(partner.ok && types(partner.nodes).includes('LocalBusiness') && types(partner.nodes).includes('BreadcrumbList'), `/partners/${partnerSlug}: the partner and its breadcrumbs`)
  }
}
try {
  await structuredData()
}
catch (e) {
  fails.push(String(e?.message ?? e).split('\n')[0])
  console.log('FAIL', fails.at(-1))
}

/*
 * An assistant's booking (#358, D85): its payment link shows the terms tick above Pay;
 * Pay without the tick asks for it and sends nothing; ticked, Paystack opens and the
 * terms are agreed; and a guest's page that the server says needs the terms shows the
 * tick instead of an error.
 */
// One stand-in Paystack for the checks that pay (it holds port 4010), closed at the end
let paystackServer = null
async function sharedPaystack(fakePaystack, sk) {
  paystackServer ??= await fakePaystack(sk)
  return paystackServer
}

async function agentTerms() {
  const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: emails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: pw } = process.env
  if (!url || !sk?.startsWith('sk_test_') || !emails || !pw || process.env.NODE_ENV === 'production') {
    if (process.env.CI) expect(false, 'the assistant\'s booking check has the database, a test Paystack key and the super-admin\'s sign-in')
    else console.log('skip an assistant\'s booking: needs the database, a test Paystack key and the super-admin\'s sign-in')
    return
  }
  const { default: pg } = await import('pg')
  const { fakePaystack, inDays } = await import('./lib/money-test.mjs')
  await sharedPaystack(fakePaystack, sk)
  const db = new pg.Client({ connectionString: url })
  await db.connect()
  const STOP = `test-terms-stop-${randomUUID().slice(0, 6)}`
  const codes = []
  let productId = null
  const c = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })
  try {
    const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
    productId = (await db.query(`
      INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, partner_cancellation, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Terms check boat', 'per_person', 30000, 'instant', $3, 'published', true, true, current_date) RETURNING id`,
    [host, STOP, JSON.stringify([{ minDaysBefore: 3, partnerKeepsPercent: 50 }, { minDaysBefore: 0, partnerKeepsPercent: 100 }])])).rows[0].id
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
      VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 10, current_date)`, [host, productId])
    // Booking opens to the public in February: until then the assistant books as the signed-in sys-admin
    const signIn = await fetch(`${base}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': base }, body: JSON.stringify({ email: emails.split(',')[0].trim(), password: pw }) })
    const cookie = (signIn.headers.getSetCookie?.() ?? []).map(x => x.split(';')[0]).join('; ')
    const trip = { theme: 'lake-day-out', date: inDays(33), guests: 2, stops: [STOP], contact: { name: 'Terms check guest', phone: '024 000 0001' } }
    const made = await fetch(`${base}/api/v1/bookings`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': 'https://agent.example', 'idempotency-key': randomUUID(), cookie }, body: JSON.stringify({ ...trip, agent: { name: 'Claude' } }) })
    const b = await made.json()
    if (b?.code) codes.push(b.code)
    expect(made.status === 201 && b.termsAccepted === false && !!b.paymentUrl, `an assistant books and gets a payment link, terms not agreed (got ${made.status})`)

    // What the pay route answers before the terms are agreed: the body the page must turn into the tick
    const token = new URL(b.paymentUrl).searchParams.get('token')
    const early = await fetch(`${base}/api/bookings/${b.code}/pay`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': base }, body: JSON.stringify({ token }) })
    const earlyBody = await early.json()
    expect(early.status === 409 && earlyBody?.data?.needsTerms === true, `the pay route without the tick answers 409 with needsTerms (got ${early.status} ${JSON.stringify(earlyBody?.data)})`)

    // The person opens the link the assistant gave them
    await c.route(/checkout\.paystack\.test/, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>Paystack</title><h1>Paystack</h1>' }))
    await c.route(/images\.unsplash\.com/, r => r.abort())
    const pageErrors = []
    c.on('page', pg => pg.on('pageerror', e => pageErrors.push(String(e.message ?? e))))
    const p = await c.newPage()
    const pays = []
    p.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/pay')) pays.push(r.postDataJSON()) })
    await p.goto(b.paymentUrl, { waitUntil: 'networkidle' })
    // The hub's tabs on a phone (#382): each tab's words sit in the middle of its pill
    const offCentre = await p.evaluate(() => [...document.querySelectorAll('[role=tab]')].map((t) => {
      const r = document.createRange()
      r.selectNodeContents(t)
      const text = r.getBoundingClientRect()
      const box = t.getBoundingClientRect()
      return Math.round(Math.abs((text.top + text.bottom) / 2 - (box.top + box.bottom) / 2))
    }))
    expect(offCentre.length === 4 && offCentre.every(d => d <= 3), `the trip hub's tab words sit in the middle of their pills (off by ${offCentre.join(', ')} px)`)
    const tick = p.getByRole('checkbox', { name: /I agree to the booking terms/ })
    expect(await tick.isVisible() && await p.getByText('Terms check boat has its own terms').isVisible(), 'the payment link shows the terms tick, with the stop\'s own terms')
    // The same words the Book sheet shows for this day (#374): the policy's own wording, from the quote
    const sheetTerms = (await (await fetch(`${base}/api/plan/quote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ theme: trip.theme, date: trip.date, guests: trip.guests, stops: trip.stops }) })).json()).policy?.cancellation
    const tickWords = (await tick.evaluate(el => el.closest('label')?.textContent ?? '')).replace(/\s+/g, ' ').trim()
    expect(!!sheetTerms && tickWords === `I agree to the booking terms: ${sheetTerms}`, `the tick shows the Book sheet's own terms words (got "${tickWords}", sheet "${sheetTerms}")`)
    const payBtn = p.getByRole('button', { name: /^Pay (the balance, )?GH₵/ })
    await payBtn.click()
    await p.waitForTimeout(300)
    const asked = await tick.evaluate((el) => {
      const said = document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent?.trim()
      return { focused: el === document.activeElement, invalid: el.getAttribute('aria-invalid'), said }
    })
    expect(pays.length === 0 && asked.focused && asked.invalid === 'true' && asked.said === 'Tick the box to agree to the booking terms.', `Pay without the tick asks for it beside the box and sends nothing (got ${JSON.stringify({ pays: pays.length, ...asked })})`)
    await tick.check()
    await Promise.all([p.waitForURL(/checkout\.paystack\.test/), payBtn.click()])
    const view = await (await fetch(`${base}/api/bookings/${b.code}?token=${encodeURIComponent(token)}`)).json()
    expect(pays.length === 1 && pays[0]?.acceptTerms === true && view.termsAccepted === true, `ticked, Pay sends acceptTerms, Paystack opens and the terms are agreed (got ${JSON.stringify({ pays: pays.length, accept: pays[0]?.acceptTerms, agreed: view.termsAccepted })})`)

    // A guest's own booking (terms agreed in the Book sheet) whose server says the terms are needed: the tick, not an error
    const own = await fetch(`${base}/api/bookings`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': base, cookie }, body: JSON.stringify({ ...trip, date: inDays(34), idempotencyKey: randomUUID(), acceptTerms: true }) })
    const g = await own.json()
    if (g?.code) codes.push(g.code)
    const q = await c.newPage()
    let refused = false
    await q.route(/\/api\/bookings\/[A-Z0-9-]+\/pay$/, (r) => {
      if (refused) return r.continue()
      refused = true
      // The real pay route's 409 from above, as an older page would get it
      return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify(earlyBody) })
    })
    await q.goto(`${base}/booking/${g.code}?token=${encodeURIComponent(g.token)}`, { waitUntil: 'networkidle' })
    const before = await q.getByRole('checkbox', { name: /I agree to the booking terms/ }).count()
    await q.getByRole('button', { name: /^Pay (the balance, )?GH₵/ }).click()
    await q.waitForTimeout(400)
    const after = await q.getByRole('checkbox', { name: /I agree to the booking terms/ }).isVisible()
    const alerts = await q.getByRole('alert').allTextContents()
    expect(before === 0 && after && !alerts.some(t => t.trim()), `a guest's page shows no tick, and the server's "agree first" brings the tick, not an error (got ${JSON.stringify({ before, after, alerts })})`)
    expect(pageErrors.length === 0, `no page errors on the booking pages${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`)
  }
  finally {
    await c.close()
    if (codes.length) {
      await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])
      await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [codes])
    }
    if (productId) {
      await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
      await db.query(`DELETE FROM product WHERE id = $1`, [productId])
    }
    await db.end()
  }
}
try {
  await agentTerms()
}
catch (e) {
  fails.push(String(e?.message ?? e).split('\n')[0])
  console.log('FAIL', fails.at(-1))
}

/**
 * The offer code and where the guest came from (#384, D100, D112), in the Book sheet as a
 * guest uses it: a tagged link first, then the planner, a wrong code, the right one, the
 * booking with its code and tags, the booking page's discount line, and a code switched off
 * between Apply and Book. Uses its own code (FLOWCHECK), so LAUNCH's uses stay as they are,
 * and the seeded test cabin on a Lake day-out (the planner lists only what the cached
 * catalogue has, so a product made here wouldn't show). Expected amounts come from the
 * quote engine, not from this file.
 */
async function offerCode() {
  const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: emails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: pw } = process.env
  if (!url || !sk?.startsWith('sk_test_') || !emails || !pw || process.env.NODE_ENV === 'production') {
    // CI has all of these, so a skip there is a failure, not a pass
    if (process.env.CI) expect(false, 'the offer code check has the database, a test Paystack key and the super-admin\'s sign-in')
    else console.log('skip the offer code: needs the database, a test Paystack key and the super-admin\'s sign-in')
    return
  }
  const { default: pg } = await import('pg')
  const { fakePaystack, inDays } = await import('./lib/money-test.mjs')
  await sharedPaystack(fakePaystack, sk)
  const db = new pg.Client({ connectionString: url })
  await db.connect()
  const STAY = 'test-weekend-cabin'
  const started = new Date()
  // The bookings this check makes, deleted at the end
  const made = []
  // A Tuesday about five weeks out: one night, clear of the cabin's weekend minimum
  const tue = new Date(`${inDays(36)}T00:00:00Z`)
  tue.setUTCDate(tue.getUTCDate() + ((2 - tue.getUTCDay() + 7) % 7))
  const date = tue.toISOString().slice(0, 10)
  let c = null
  try {
    await db.query(`INSERT INTO promo_code (id, code, label, amounts, max_uses, active) VALUES (gen_random_uuid(), 'FLOWCHECK', 'Flow check offer', '{"lake-day-out": 5000}', 3, true)
      ON CONFLICT (code) DO UPDATE SET amounts = excluded.amounts, max_uses = 3, active = true`)

    // Signed in as the sys-admin: Book shows before booking opens to guests
    const cookies = await staffCookies(emails, pw)
    c = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })
    await c.addCookies(cookies)
    await c.route(/images\.unsplash\.com/, r => r.abort())
    await c.route(/checkout\.paystack\.test/, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>Paystack</title><p>Paystack test checkout</p>' }))
    const p = await c.newPage()
    const pageErrors = []
    p.on('pageerror', e => pageErrors.push(String(e.message).split('\n')[0]))

    // A tagged link first; the planner's own address has none
    await p.goto(`${base}/?utm_source=Flow-Check&utm_medium=Test&utm_campaign=Offer-Code`, { waitUntil: 'networkidle' })
    const plan = async (guests) => {
      await p.goto(`${base}/plan/lake-day-out?stay=${STAY}&date=${date}&guests=${guests}&nights=1`, { waitUntil: 'networkidle' })
      await p.getByRole('button', { name: /^Book$/ }).click({ timeout: 15000 })
      await p.getByRole('dialog').waitFor()
    }
    const sheetText = async () => (await p.getByRole('dialog').textContent()).replace(/\s+/g, ' ')
    const priced = async (guests, code) => (await (await fetch(`${base}/api/plan/quote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ theme: 'lake-day-out', date, guests, nights: 1, stops: [{ product: STAY }], ...(code ? { code } : {}) }) })).json())
    const cedis = (n) => `GH₵${(n / 100).toLocaleString('en-GB', { minimumFractionDigits: n % 100 ? 2 : 0 })}`

    await plan(2)
    const full = await priced(2)
    const off = await priced(2, 'FLOWCHECK')
    await p.getByRole('button', { name: 'Have an offer code?' }).click()
    await p.getByLabel('Offer code').fill('nope1')
    await p.getByRole('button', { name: 'Apply' }).click()
    await p.getByText('That code isn\'t one I know').waitFor({ timeout: 5000 }).catch(() => {})
    const wrong = await sheetText()
    expect(wrong.includes('That code isn\'t one I know. Check the spelling?') && wrong.includes(`Total${cedis(full.totalPesewas)}`) && !wrong.includes('Your trip'), `Book sheet: a wrong code says so and the total stays ${cedis(full.totalPesewas)}`)

    await p.getByLabel('Offer code').fill('flow check')
    await p.getByRole('button', { name: 'Apply' }).click()
    await p.locator('.code-ok').filter({ hasText: 'FLOWCHECK' }).waitFor({ timeout: 5000 }).catch(() => {})
    const right = await sheetText()
    const rows = `Your trip${cedis(off.pricedTotalPesewas)}FLOWCHECK · Flow check offer−${cedis(off.discountPesewas)}Total${cedis(off.totalPesewas)}`
    expect(off.promo?.applied && right.includes(rows) && right.includes(`FLOWCHECK takes ${cedis(off.discountPesewas)} off. ${off.promo.left} left at this price.`), `Book sheet: "flow check" applies FLOWCHECK: ${rows}`)

    // Closed and opened again on the same page, the code stays (priced again)
    await p.getByRole('button', { name: 'Close' }).click()
    await p.getByRole('button', { name: /^Book$/ }).click()
    const kept = await p.locator('.code-ok').filter({ hasText: 'FLOWCHECK' }).waitFor({ timeout: 5000 }).then(() => true, () => false)
    expect(kept && (await sheetText()).includes(`Total${cedis(off.totalPesewas)}`), 'Book sheet: closed and opened again, the code is still on')
    // A reload keeps it too (the tab's sessionStorage), so a retry after a reload is the same booking
    await p.reload({ waitUntil: 'networkidle' })
    await p.getByRole('button', { name: /^Book$/ }).click({ timeout: 15000 })
    const afterReload = await p.getByRole('dialog').getByText(`FLOWCHECK takes ${cedis(off.discountPesewas)} off.`).first().waitFor({ timeout: 5000 }).then(() => true, () => false)
    expect(afterReload, 'Book sheet: after a reload, the code is still on')

    await p.getByLabel('Your name').fill('Code check guest')
    await p.getByLabel('Phone (WhatsApp)').fill('024 000 0002')
    await p.getByRole('checkbox', { name: /I agree to the booking terms/ }).check()
    await Promise.all([p.waitForURL(/checkout\.paystack\.test/, { timeout: 15000 }).catch(() => {}), p.getByRole('button', { name: /^Hold my places and pay/ }).click()])
    const onPaystack = /paystack/.test(p.url())
    // The booking's own link, as the sheet kept it on this site's storage
    await p.goto(`${base}/privacy`, { waitUntil: 'domcontentloaded' })
    const last = JSON.parse(await p.evaluate(() => localStorage.getItem('senchi:last-booking')) ?? 'null')
    if (last?.code) made.push(last.code)
    const row = last ? (await db.query(`SELECT promo_code, discount_pesewas, total_pesewas, source, medium, campaign FROM booking WHERE code = $1`, [last.code])).rows[0] : null
    expect(onPaystack && row?.promo_code === 'FLOWCHECK' && row.discount_pesewas === off.discountPesewas && row.total_pesewas === off.totalPesewas, `booked with the code: Paystack opens, the booking keeps FLOWCHECK and ${cedis(off.discountPesewas)} off (got ${JSON.stringify(row && { code: row.promo_code, off: row.discount_pesewas, total: row.total_pesewas })})`)
    expect(row?.source === 'flow-check' && row.medium === 'test' && row.campaign === 'offer-code', `the booking keeps where the guest came from, from the first page (got ${JSON.stringify(row && { s: row.source, m: row.medium, c: row.campaign })})`)

    if (last) {
      await p.goto(`${base}/booking/${last.code}?token=${encodeURIComponent(last.token)}`, { waitUntil: 'networkidle' })
      const pay = (await p.locator('#panel-pay').textContent()).replace(/\s+/g, ' ')
      const lines = `Your trip${cedis(off.pricedTotalPesewas)}Code FLOWCHECK−${cedis(off.discountPesewas)}Total${cedis(off.totalPesewas)}`
      expect(pay.includes(lines), `booking page: the day, the code and the total add up: ${lines}`)
    }

    // Another booking took the code's last use between Apply and Book: the server's 409 (D100,
    // as submitBooking sends it) prices the day without the code, says so, and books nothing
    await plan(1)
    const full1 = await priced(1)
    const applyAgain = async () => {
      await p.getByRole('button', { name: 'Have an offer code?' }).click()
      await p.getByLabel('Offer code').fill('FLOWCHECK')
      await p.getByRole('button', { name: 'Apply' }).click()
      return p.locator('.code-ok').filter({ hasText: 'FLOWCHECK' }).waitFor({ timeout: 5000 }).then(() => true, () => false)
    }
    const on = await applyAgain()
    let stubbed = 0
    await p.route(`${base}/api/bookings`, (r) => {
      if (r.request().method() !== 'POST' || stubbed++) return r.continue()
      return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ statusCode: 409, statusMessage: 'That code has just been used up. The price is without it now.', data: { promo: 'used_up', code: 'FLOWCHECK' } }) })
    })
    await p.getByLabel('Your name').fill('Code check guest two')
    await p.getByLabel('Phone (WhatsApp)').fill('024 000 0003')
    await p.getByRole('checkbox', { name: /I agree to the booking terms/ }).check()
    await p.getByRole('button', { name: /^Hold my places and pay/ }).click()
    await p.getByRole('alert').filter({ hasText: 'used up' }).waitFor({ timeout: 8000 }).catch(() => {})
    const usedUp = await sheetText()
    const madeNow = async () => (await db.query(`SELECT count(*)::int AS n FROM booking WHERE created_at >= $1 AND on_date = $2 AND guests = 1`, [started, date])).rows[0].n
    expect(full1.totalPesewas > 0 && on && stubbed === 1 && usedUp.includes('That code has just been used up. The price is without it now.') && usedUp.includes(`Total${cedis(full1.totalPesewas)}`) && !usedUp.includes('Your trip') && await madeNow() === 0, `used up between Apply and Book: the sheet says so, shows ${cedis(full1.totalPesewas)} and books nothing (got ${JSON.stringify({ on, stubbed, made: await madeNow() })})`)

    // Switched off between Apply and Book: the server books without it at the full price, and the sheet says why it changed
    const off1 = await priced(1, 'FLOWCHECK')
    const off1Expected = () => off1.totalPesewas
    const again = await applyAgain()
    await db.query(`UPDATE promo_code SET active = false WHERE code = 'FLOWCHECK'`)
    await p.getByRole('button', { name: /^Hold my places and pay/ }).click()
    await p.getByText('The price changed').waitFor({ timeout: 8000 }).catch(() => {})
    const changed = await sheetText()
    const row1 = (await db.query(`SELECT code, promo_code, total_pesewas FROM booking WHERE created_at >= $1 AND on_date = $2 AND guests = 1`, [started, date])).rows[0]
    if (row1) made.push(row1.code)
    expect(again && changed.includes(`It's ${cedis(full1.totalPesewas)} now, not ${cedis(off1Expected(full1))}: the code FLOWCHECK can't be used now.`) && row1?.promo_code === null && row1.total_pesewas === full1.totalPesewas, `switched off between Apply and Book: booked at ${cedis(full1.totalPesewas)} without the code, and the sheet says why (got ${JSON.stringify(row1 && { code: row1.promo_code, total: row1.total_pesewas })})`)
    expect(pageErrors.length === 0, `no page errors with the offer code${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`)
  }
  finally {
    await c?.close()
    if (made.length) {
      await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [made])
      await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [made])
    }
    await db.query(`DELETE FROM promo_code WHERE code = 'FLOWCHECK'`)
    await db.end()
  }
}
/**
 * A guest sent by an AI assistant (#122, D113): arriving from chatgpt.com with no tags, the phone keeps
 * source chatgpt.com, medium ai; the visit is counted once a tab (not again on a reload); System → AI and
 * agents shows it to a sys-admin.
 */
async function aiReferral() {
  const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: emails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: pw } = process.env
  if (!url || !emails || !pw) {
    if (process.env.CI) expect(false, 'the AI referral check has the database and the super-admin\'s sign-in')
    else console.log('skip the AI referral: needs the database and the super-admin\'s sign-in')
    return
  }
  const { default: pg } = await import('pg')
  const db = new pg.Client({ connectionString: url })
  await db.connect()
  const c = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })
  try {
    const count = async () => Number((await db.query(`SELECT coalesce(sum(count), 0) AS n FROM ai_traffic WHERE kind = 'visit' AND client = 'chatgpt.com'`)).rows[0].n)
    const before = await count()
    await c.route(/images\.unsplash\.com/, r => r.abort())
    const p = await c.newPage()
    await p.goto(`${base}/lake-day-out`, { waitUntil: 'networkidle', referer: 'https://chatgpt.com/' })
    await p.waitForTimeout(500)
    const kept = JSON.parse(await p.evaluate(() => localStorage.getItem('senchi:came-from')) ?? 'null')
    const once = await count()
    await p.reload({ waitUntil: 'networkidle' })
    await p.goto(`${base}/`, { waitUntil: 'networkidle', referer: 'https://chatgpt.com/' })
    await p.waitForTimeout(500)
    const after = await count()
    expect(kept?.source === 'chatgpt.com' && kept.medium === 'ai' && kept.campaign === null, `a guest from chatgpt.com with no tags: kept as source chatgpt.com, medium ai (got ${JSON.stringify(kept)})`)
    expect(once === before + 1 && after === once, `the visit counts once a tab, not again on a reload or the next page (${before} → ${once} → ${after})`)

    // A sys-admin sees it on System → AI and agents
    const cookies = await staffCookies(emails, pw)
    await c.addCookies(cookies)
    await p.goto(`${base}/admin/82brands/system/ai-traffic`, { waitUntil: 'networkidle' })
    await p.getByText('Visits from assistants').waitFor({ timeout: 10000 }).catch(() => {})
    const text = (await p.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ')
    expect(text.includes('Visits from assistants') && /ChatGPT\s*\d/.test(text), `System → AI and agents lists ChatGPT's visits (${text.slice(0, 120)}…)`)
  }
  finally {
    await c.close()
    await db.end()
  }
}
try {
  await aiReferral()
}
catch (e) {
  fails.push(String(e?.message ?? e).split('\n')[0])
  console.log('FAIL', fails.at(-1))
}

/**
 * A departure that sells out (#734, D332): the plan and the product's page say
 * so before anyone tries to book, and a plan that was open while the last
 * places went says so once the refused booking is closed. The gorge walk goes
 * once a day at the weekend; its places are taken straight in the database.
 */
async function soldOut() {
  const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: emails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: pw } = process.env
  if (!url || !emails || !pw || process.env.NODE_ENV === 'production') {
    if (process.env.CI) expect(false, 'the sold-out check has the database and the super-admin\'s sign-in')
    else console.log('skip the sold-out check: needs the database and the super-admin\'s sign-in')
    return
  }
  const { default: pg } = await import('pg')
  const db = new pg.Client({ connectionString: url })
  await db.connect()
  const WALK = 'test-gorge-walk'
  const [walk] = (await db.query('SELECT p.id, p.organization_id, r.start_times, r.capacity_per_slot AS n FROM product p JOIN schedule_rule r ON r.product_id = p.id WHERE p.slug = $1', [WALK])).rows
  // Two weekend days seven weeks out or more that nobody has booked
  const free = (await db.query('SELECT d::date::text AS d FROM generate_series(current_date + 49, current_date + 100, \'1 day\') d WHERE extract(dow FROM d) IN (0, 6) AND NOT EXISTS (SELECT 1 FROM slot s WHERE s.product_id = $1 AND s.on_date = d::date AND (s.closed OR s.booked > 0 OR EXISTS (SELECT 1 FROM hold h WHERE h.slot_id = s.id AND h.status IN (\'active\', \'converted\')))) ORDER BY 1 LIMIT 2', [walk.id])).rows.map(r => r.d)
  const [before, during] = free
  if (!during) throw new Error(`the sold-out check needs two free weekend days of ${WALK}, found ${free.length}`)
  const fill = d => db.query('INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity, booked) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $5) ON CONFLICT (product_id, on_date, start_time) DO UPDATE SET booked = excluded.capacity', [walk.organization_id, walk.id, d, walk.start_times[0], walk.n])
  const words = d => `Sold out on ${new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '')}. I can't book it that day.`
  const c = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })
  try {
    await c.addCookies(await staffCookies(emails, pw))
    await c.route(/images\.unsplash\.com/, r => r.abort())
    const p = await c.newPage()
    const day = async () => (await p.locator('.sky-wrap').innerText()).replace(/\s+/g, ' ')
    const plan = d => p.goto(`${base}/plan/lake-day-out?with=${WALK}&date=${d}&guests=2`, { waitUntil: 'networkidle' })
    const says = d => p.getByText(words(d)).first().waitFor({ timeout: 8000 }).then(() => true, () => false)

    await fill(before)
    await plan(before)
    expect(await says(before) && await p.getByRole('button', { name: /^(Book|Ask to book)$/ }).count() === 0, `Planner: a day whose only departure is full says "${words(before)}" and offers no Book`)

    await plan(during)
    expect(!(await day()).includes('Sold out'), 'Planner: with places left it says nothing about selling out')
    await p.getByRole('button', { name: /^(Book|Ask to book)$/ }).click()
    const sheet = p.getByRole('dialog')
    await sheet.getByLabel('Your name').fill('Flow Check')
    await sheet.locator('input[type=email]').fill('flow-soldout@example.com')
    await sheet.locator('input[type=checkbox]').first().check()
    await fill(during)
    await sheet.getByRole('button', { name: /^(Hold my places|Ask|Send)/ }).click()
    const refused = await sheet.getByText('Part of your day just filled up or closed on that date.').waitFor({ timeout: 8000 }).then(() => true, () => false)
    await sheet.getByRole('button', { name: 'Close' }).click()
    expect(refused && await says(during), `Planner: filled while booking, it is refused, and the plan then says "${words(during)}"`)

    await p.goto(`${base}/experiences/${WALK}`, { waitUntil: 'networkidle' })
    const when = await p.locator('section[aria-labelledby=when-h]').innerText()
    const short = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '')
    expect(when.includes('Sold out:') && [before, during].every(d => when.includes(short(d))), `The product page lists the sold-out days (${when.match(/Sold out:.*/)?.[0]})`)
  }
  finally {
    await db.query('DELETE FROM booking WHERE contact_email = \'flow-soldout@example.com\'')
    await db.query('UPDATE slot SET booked = 0 WHERE product_id = $1 AND on_date = ANY($2::date[])', [walk.id, free])
    await c.close()
    await db.end()
  }
}
try {
  await soldOut()
}
catch (e) {
  fails.push(String(e?.message ?? e).split('\n')[0])
  console.log('FAIL', fails.at(-1))
}

try {
  await offerCode()
}
catch (e) {
  fails.push(String(e?.message ?? e).split('\n')[0])
  console.log('FAIL', fails.at(-1))
}
finally {
  await browser.close()
  paystackServer?.close()
}

if (fails.length) {
  console.log(`\n${fails.length} flow check(s) failed`)
  process.exit(1)
}
console.log('\nGuest flows behave')
