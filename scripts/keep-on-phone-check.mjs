#!/usr/bin/env node
/**
 * "Keep it on your phone" (#980, D389) in a real browser: the card on a booking
 * and on a plan the guest came back to, on Android and on iPhone; Not now; what
 * the app opens on, with and without a signal; and that a booking's link is in
 * no manifest. Chrome's own install prompt can't be driven here, so a stand-in
 * is fired as Chrome fires it, a moment after the page.
 *
 * Usage: node scripts/booking-page-check.mjs … with KEEP_BOOKING=1 first (it
 * leaves .booking-page), then node scripts/keep-on-phone-check.mjs http://localhost:3000
 * Needs Chrome (CHROME_PATH, as axe-check).
 */
import { existsSync, readFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { waitFor } from './lib/money-test.mjs'

const base = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(base)
if (!existsSync('.booking-page')) {
  console.error('No .booking-page: run scripts/booking-page-check.mjs with KEEP_BOOKING=1 first')
  process.exit(1)
}
const booking = readFileSync('.booking-page', 'utf8').trim()
const token = decodeURIComponent(booking.split('token=')[1])
const fails = []
const expect = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) fails.push(what)
}
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const errors = []

/** A phone with nothing kept on it. `prompt`: Chrome offers to install; `installed`: it says the app is still there; `standalone`: this is the app */
async function phone({ ua = ANDROID, prompt = false, installed = false, standalone = false, worker = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: ua, serviceWorkers: worker ? 'allow' : 'block' })
  await ctx.route(/images\.unsplash\.com/, r => r.abort())
  await ctx.addInitScript(({ prompt, installed, standalone }) => {
    window.__asked = 0
    window.__shift = 0
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__shift += e.value }).observe({ type: 'layout-shift', buffered: true })
    navigator.getInstalledRelatedApps = async () => installed ? [{ platform: 'webapp', url: '/manifest.webmanifest' }] : []
    if (standalone) {
      const real = window.matchMedia.bind(window)
      window.matchMedia = q => /display-mode: standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : real(q)
    }
    if (prompt) window.addEventListener('load', () => setTimeout(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true })
      e.prompt = () => { window.__asked++ }
      e.userChoice = Promise.resolve({ outcome: 'accepted' })
      window.dispatchEvent(e)
      window.__offered = true
    }, 800))
  }, { prompt, installed, standalone })
  const page = await ctx.newPage()
  page.on('pageerror', e => errors.push(e.message))
  return { ctx, page, card: page.locator('[data-keep]') }
}
/** The card's own script has asked the phone everything (and Chrome's offer has come, where it does) */
const settle = (page, { offered = false } = {}) => page.waitForFunction(o => !!document.querySelector('.spot[data-known]') && (!o || window.__offered), offered, { timeout: 10_000 })
/** The planner has kept the plan on the phone: for this many people, or with stops of the guest's own */
const planKept = (page, want) => waitFor(() => page.evaluate(async ({ guests, shaped, theme = 'lake-day-out' }) => {
  const plan = await new Promise((resolve) => {
    const req = indexedDB.open('senchi-planner')
    req.onerror = () => resolve(null)
    req.onsuccess = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('plans')) { db.close(); return resolve(null) }
      const get = db.transaction('plans').objectStore('plans').get(theme)
      get.onsuccess = () => { db.close(); resolve(get.result ?? null) }
    }
  })
  return !!plan && (!guests || plan.guests === guests) && (!shaped || plan.stops?.length > 0)
}, want), ok => ok, { ceilingMs: 10_000, everyMs: 200 })
/** The wishes a kept plan has, once `add` is among them */
const wishesKept = (page, add) => page.evaluate(add => new Promise((resolve, reject) => {
  const req = indexedDB.open('senchi-planner')
  req.onerror = () => reject(req.error)
  req.onsuccess = () => {
    const db = req.result
    const plans = db.transaction('plans', 'readwrite').objectStore('plans')
    const get = plans.get('lake-day-out')
    get.onsuccess = () => {
      const plan = get.result
      if (add) plans.put({ ...plan, wishes: add.map(text => ({ at: '', text })) }, 'lake-day-out')
      plans.transaction.oncomplete = () => { db.close(); resolve(add ?? (plan.wishes ?? []).map(w => w.text)) }
    }
  }
}), add)
const axeOn = async (page, what) => {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.length === 0, `${what}: no axe problems${violations.length ? `: ${violations.map(v => `${v.id} ${v.nodes[0]?.target?.join(' ')}`).join('; ')}` : ''}`)
}
const pocketOf = page => page.evaluate(() => JSON.parse(localStorage.getItem('senchi:pocket') ?? 'null'))
const firstManifest = page => page.evaluate(() => document.querySelector('link[rel=manifest]')?.getAttribute('href'))
const at = page => page.url().replace(base, '')

try {
  console.log('== the manifests')
  const main = await (await fetch(`${base}/manifest.webmanifest`)).json()
  const own = await fetch(`${base}/page.webmanifest`).then(async r => ({ type: r.headers.get('content-type'), body: await r.json() }))
  expect(main.start_url === '/open.htm' && main.related_applications?.[0]?.platform === 'webapp', `the app starts at /open.htm and names itself (${main.start_url})`)
  expect(/manifest\+json/.test(own.type) && !('start_url' in own.body) && own.body.id === main.id && own.body.name === main.name && own.body.icons.length === main.icons.length, 'the iPhone\'s has the same name, icons and id, and no start address')

  console.log('== a booking, on Android')
  {
    const { ctx, page, card } = await phone({ prompt: true })
    await page.goto(base + booking, { waitUntil: 'networkidle' })
    await settle(page, { offered: true })
    expect((await (await fetch(base + booking, { headers: { 'user-agent': ANDROID } })).text()).includes('data-keep') && !(await (await fetch(base + booking, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' } })).text()).includes('data-keep'), 'the card comes with the page on a phone, and not on a laptop')
    expect(await card.count() === 1 && await page.evaluate(() => window.__shift) < 0.02, `and nothing moves as the page starts (${await page.evaluate(() => window.__shift.toFixed(3))})`)
    expect(await firstManifest(page) === '/manifest.webmanifest', 'Android gets the site\'s own manifest, never one made from a booking')
    expect(await page.evaluate(t => ![...document.querySelectorAll('link')].some(l => l.href.includes(t)), token), 'no link the browser reads holds the booking\'s token')
    await card.scrollIntoViewIfNeeded()
    expect(/Your trip, one tap away/.test(await card.innerText()), 'it offers the trip')
    await axeOn(page, 'the card on a booking')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/keep-booking.png` })
    await card.getByRole('button', { name: 'Add to home screen' }).tap()
    await page.getByText(/^Done\. .+ is on your home screen\.$/).waitFor({ timeout: 4000 }).catch(() => {})
    const p = await pocketOf(page)
    expect(await page.evaluate(() => window.__asked) === 1 && await card.count() === 0 && p?.to === booking, `Add asks the browser, says it's done, and the app will open on the trip (${p?.until})`)
    await page.goto(`${base}/open.htm`)
    await page.waitForURL(u => u.pathname.startsWith('/booking/'), { timeout: 8000 }).catch(() => {})
    expect(at(page) === booking, 'the app opens on the booking')
    await ctx.close()
  }
  {
    const { ctx, page, card } = await phone({ prompt: true })
    await page.goto(base + booking, { waitUntil: 'networkidle' })
    await settle(page, { offered: true })
    await card.getByRole('button', { name: 'Not now' }).tap()
    expect(await card.count() === 0 && await page.evaluate(() => document.activeElement?.classList.contains('spot')), 'Not now takes the card away, and focus stays in its place')
    await page.reload({ waitUntil: 'commit' })
    expect(!(await page.content()).includes('data-keep'), 'the server doesn\'t draw it again')
    await page.waitForLoadState('networkidle')
    await settle(page)
    expect(await card.count() === 0, 'and it isn\'t offered again on this phone')
    expect(await page.getByRole('button', { name: 'Get the app' }).count() === 1, 'Get the app is still at the bottom')
    await ctx.close()
  }

  {
    const { ctx, page, card } = await phone()
    await page.goto(base + booking, { waitUntil: 'networkidle' })
    await settle(page)
    await card.getByRole('button', { name: 'Add to home screen' }).tap()
    const steps = page.locator('dialog.steps[open]')
    await steps.waitFor({ timeout: 5000 })
    expect(/Two taps in your browser/.test(await steps.innerText()) && at(page) === booking, 'where Chrome hasn\'t offered to install yet, the two taps in its menu')
    await axeOn(page, 'the two taps')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/keep-menu.png` })
    await ctx.close()
  }

  console.log('== the icon was taken off, but the app is still there')
  {
    const { ctx, page, card } = await phone({ installed: true })
    await page.goto(base + booking, { waitUntil: 'networkidle' })
    await settle(page)
    expect(await card.count() === 0, 'no card: the app is on the phone')
    await page.getByRole('button', { name: 'Get the app' }).tap()
    const sheet = page.locator('dialog.install-sheet')
    expect(/still on this phone/.test(await sheet.innerText()) && /drag it back/.test(await sheet.innerText()) && !/Open your browser's menu/.test(await sheet.innerText()), 'Get the app says it\'s still here and how to get the icon back')
    await axeOn(page, 'Get the app, still on the phone')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/keep-still-here.png` })
    await ctx.close()
  }

  console.log('== inside the app')
  {
    const { ctx, page, card } = await phone({ standalone: true, prompt: true })
    await page.goto(base + booking, { waitUntil: 'networkidle' })
    await settle(page)
    expect(await card.count() === 0 && await page.getByRole('button', { name: 'Get the app' }).count() === 0, 'nothing offers the app inside the app')
    expect((await pocketOf(page))?.to === booking, 'a trip opened in the app is where it opens from now on')
    for (const [what, note] of [['past its day', { to: booking, until: '2020-01-01' }], ['somewhere else', { to: 'https://example.com/', until: '2099-01-01' }], ['another page of ours', { to: '/admin', until: '2099-01-01' }], ['not a note', 'x']]) {
      await page.evaluate(n => localStorage.setItem('senchi:pocket', typeof n === 'string' ? n : JSON.stringify(n)), note)
      await page.goto(`${base}/open.htm`)
      await page.waitForURL(u => u.pathname === '/', { timeout: 8000 }).catch(() => {})
      expect(at(page) === '/?source=app', `a note ${what}: the app opens on the home page (${at(page)})`)
    }
    await ctx.close()
  }

  console.log('== with no signal')
  {
    const { ctx, page } = await phone({ standalone: true, worker: true })
    await page.goto(`${base}/`, { waitUntil: 'networkidle' })
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload({ waitUntil: 'networkidle' })
    await page.goto(base + booking, { waitUntil: 'networkidle' })
    await settle(page)
    expect(await page.evaluate(async u => !!await (await caches.open('senchi-trips')).match(u), booking), 'the booking is kept in its own store, for 60 days')
    await ctx.setOffline(true)
    await page.goto(`${base}/open.htm`).catch(() => {})
    await page.waitForURL(u => u.pathname.startsWith('/booking/'), { timeout: 8000 }).catch(() => {})
    // Not the offline page, which stays at the address that was asked for
    expect(at(page) === booking && /Booking SNCH-/.test(await page.locator('.pass').first().getAttribute('aria-label', { timeout: 5000 }).catch(() => '') ?? ''), `the app opens on the booking (${at(page).split('?')[0]})`)
    await ctx.close()
  }
  {
    // Back from Paystack its page has their reference in the address, and the worker keeps pages by address
    const { ctx, page } = await phone({ prompt: true, worker: true })
    await page.goto(`${base}/`, { waitUntil: 'networkidle' })
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.goto(`${base}${booking}&trxref=x-1&reference=x-1`, { waitUntil: 'networkidle' })
    await settle(page, { offered: true })
    await page.locator('[data-keep]').getByRole('button', { name: 'Add to home screen' }).tap()
    await waitFor(() => page.evaluate(async u => !!await (await caches.open('senchi-trips')).match(u), booking), ok => ok, { ceilingMs: 10_000, everyMs: 200 })
    await ctx.setOffline(true)
    await page.goto(`${base}/open.htm`).catch(() => {})
    await page.waitForURL(u => u.pathname.startsWith('/booking/') && !u.search.includes('trxref'), { timeout: 8000 }).catch(() => {})
    expect(await page.locator('.pass').first().waitFor({ timeout: 8000 }).then(() => true, () => false), 'added straight after paying, it opens with no signal the first time')
    await ctx.close()
  }

  console.log('== a plan, on Android and iPhone')
  const shape = async (page) => {
    await page.goto(`${base}/plan/lake-day-out`, { waitUntil: 'networkidle' })
    await page.locator('#plan-talk').fill('we are 5')
    await page.keyboard.press('Enter')
    await planKept(page, { guests: 5 })
  }
  {
    const { ctx, page, card } = await phone({ prompt: true })
    await shape(page)
    // Shape it: take a stop off, so there is a plan of theirs to come back to
    await page.locator('.sky-wrap .card').first().click()
    await page.locator('dialog.sheet[open]').getByRole('button', { name: /Take it out|Remove|Not this/ }).first().click()
    await planKept(page, { shaped: true })
    expect(await card.count() === 0, 'no card on a first visit')
    await page.reload({ waitUntil: 'networkidle' })
    await settle(page)
    expect(await card.count() === 1 && /Keep this plan in your pocket/.test(await card.innerText()), 'coming back to the plan offers it')
    await card.scrollIntoViewIfNeeded()
    await axeOn(page, 'the card on a plan')
    // The sky's bar ran across it (#980): what is at the button's left edge is the button
    expect(await card.getByRole('button', { name: 'Add to home screen' }).evaluate((el) => { const r = el.getBoundingClientRect(); return [0.1, 0.2, 0.3, 0.5].every(x => el === document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2)) && !el.closest('.sky-wrap') }), 'nothing is drawn over it')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/keep-plan.png` })
    await card.getByRole('button', { name: 'Add to home screen' }).tap()
    await card.waitFor({ state: 'detached' })
    expect((await pocketOf(page))?.to === '/plan/lake-day-out', 'the app will open on the plan')
    await page.goto(base + booking, { waitUntil: 'networkidle' })
    await settle(page)
    expect((await pocketOf(page))?.to === booking, 'once a trip is booked, the app opens on that instead')
    await page.goto(`${base}/plan/funeral-weekend`, { waitUntil: 'networkidle' })
    await ctx.close()
  }
  {
    const { ctx, page } = await phone({ ua: IPHONE })
    await page.goto(`${base}/lake-day-out`, { waitUntil: 'networkidle' })
    const manifests = () => page.evaluate(() => [...document.querySelectorAll('link[rel=manifest]')].map(l => l.getAttribute('href')).join())
    const before = await manifests()
    await page.locator('a[href^="/plan/lake-day-out"]:visible').first().tap()
    await page.waitForURL(u => u.pathname === '/plan/lake-day-out')
    await planKept(page, {})
    const there = await manifests()
    await page.goBack()
    await page.waitForFunction(() => document.querySelector('link[rel=manifest]')?.getAttribute('href') === '/manifest.webmanifest', null, { timeout: 5000 }).catch(() => {})
    expect(before === '/manifest.webmanifest' && there === '/page.webmanifest' && await manifests() === '/manifest.webmanifest', `an iPhone that taps through to the planner gets its manifest and no other, and the site's again after (${before}, ${there}, ${await manifests()})`)
    await ctx.close()
  }
  {
    const { ctx, page, card } = await phone({ prompt: true })
    await page.goto(`${base}/plan/funeral-weekend`, { waitUntil: 'networkidle' })
    await page.locator('#plan-talk').fill('we are 5')
    await page.keyboard.press('Enter')
    await planKept(page, { guests: 5, theme: 'funeral-weekend' })
    await page.locator('.sky-wrap .card').first().click()
    await page.locator('dialog.sheet[open]').getByRole('button', { name: /Take it out|Remove|Not this/ }).first().click()
    await planKept(page, { shaped: true, theme: 'funeral-weekend' })
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByText('Saved on this phone').waitFor()
    expect(/Your version of/.test(await page.locator('.pass').first().innerText()) && await card.count() === 0, 'a funeral\'s plan they came back to offers nothing')
    await ctx.close()
  }
  {
    const { ctx, page, card } = await phone({ ua: IPHONE })
    await shape(page)
    await page.locator('.sky-wrap .card').first().click()
    await page.locator('dialog.sheet[open]').getByRole('button', { name: /Take it out|Remove|Not this/ }).first().click()
    await planKept(page, { shaped: true })
    const stops = p => p.locator('.sky-wrap .card').allInnerTexts().then(l => l.map(t => t.split('\n').find(x => /[a-z]{3}/i.test(x))))
    const mine = await stops(page)
    await wishesKept(page, ['Travelling with 2 children', 'A cot, please'])
    await page.reload({ waitUntil: 'networkidle' })
    await settle(page)
    expect(await firstManifest(page) === '/page.webmanifest', 'an iPhone gets the manifest with no start address on the planner')
    await card.scrollIntoViewIfNeeded()
    const before = at(page)
    await card.getByRole('button', { name: 'Add to home screen' }).tap()
    await page.locator('dialog.steps[open]').waitFor({ timeout: 5000 })
    const link = at(page)
    expect(/^\/plan\/lake-day-out\?.*with=.*source=app/.test(link), `while the steps show, the address is the plan itself (${link})`)
    await axeOn(page, 'the three steps')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/keep-steps.png` })
    await page.getByRole('button', { name: 'Got it' }).tap()
    await page.locator('dialog.steps').waitFor({ state: 'detached' })
    expect(at(page) === before, 'and it goes back after')

    // The app on an iPhone: nothing kept, opened at that address
    const app = await phone({ ua: IPHONE, standalone: true })
    await app.page.goto(base + link, { waitUntil: 'networkidle' })
    await planKept(app.page, { guests: 5 })
    expect(JSON.stringify(await stops(app.page)) === JSON.stringify(mine), `the iPhone's app opens on the same plan (${mine.join(', ')})`)
    // A stay for adults only isn't offered to them there either (#866)
    const told = await wishesKept(app.page)
    expect(told.join() === 'Travelling with 2 children,A cot, please', `and knows that children are coming (${told.join('; ') || 'no wishes'})`)
    await app.page.locator('#plan-talk').fill('we are 7')
    await app.page.keyboard.press('Enter')
    await planKept(app.page, { guests: 7 })
    await app.page.goto(base + link, { waitUntil: 'networkidle' })
    await settle(app.page)
    expect(!/Here's your day/.test(await app.page.locator('.dock').innerText()), 'it doesn\'t say again what was in the link')
    expect(/7/.test(await app.page.locator('.pass').first().innerText()), 'and what they change there is kept the next time it opens')
    await app.page.goto(base + booking, { waitUntil: 'networkidle' })
    await settle(app.page)
    expect(await firstManifest(app.page) === '/page.webmanifest', 'an iPhone gets it on a booking too')
    await app.page.goto(base + link)
    await app.page.waitForURL(u => u.pathname.startsWith('/booking/'), { timeout: 8000 }).catch(() => {})
    expect(at(app.page) === booking, 'once a trip is booked in it, the same icon opens the trip')
    await app.ctx.close()
    await ctx.close()
  }
  expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)
}
catch (e) {
  fails.push(String(e?.message ?? e).split('\n')[0])
  console.log('FAIL stopped:', String(e?.message ?? e).split('\n').slice(0, 4).join(' '))
}
finally {
  await browser.close()
}
if (fails.length) {
  console.log(`\n${fails.length} check(s) failed`)
  process.exit(1)
}
console.log('\nThe app on the phone behaves')
