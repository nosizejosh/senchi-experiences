#!/usr/bin/env node
/**
 * In-stay ordering and the host app in a real browser (#66, D310 to D313):
 * what the API check can't see.
 * - A guest's phone types the code and digits once, picks, changes the time,
 *   and Pay sends what, when and how many, never an amount to charge; with no
 *   signal nothing is ordered and the choices stay; the phone that booked
 *   goes straight in from its booking's page.
 * - The host's phone: Today opens with no signal after a reload, from its own
 *   worker, which leaves the guest app's alone; a tap shows at once, waits,
 *   and goes when the signal returns with the time it was made; "I can't do
 *   this" needs signal; a tap that came too late says so; with the app closed
 *   the browser's sync sends it; signing out clears the phone.
 * - axe finds no WCAG 2.1 A or AA problem in any of these states, which the page gates can't reach.
 *
 * Usage: node scripts/in-stay-flow-check.mjs http://localhost:3000, after
 * KEEP_IN_STAY=1 in-stay-check.mjs, whose stay it uses. Needs Chrome (CHROME_PATH),
 * NUXT_DATABASE_URL and a test NUXT_PAYSTACK_SECRET_KEY. SHOTS=<dir> saves screenshots.
 */
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { AxeBuilder } from '@axe-core/playwright'
import { chromium } from 'playwright-core'
import { checker, fakePaystack, sleep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(H)
const S = JSON.parse(readFileSync('.in-stay-stay', 'utf8'))
const sk = process.env.NUXT_PAYSTACK_SECRET_KEY
const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: process.env.NUXT_DATABASE_URL })
await db.connect()
const one = async (q, v = []) => (await db.query(q, v)).rows[0]
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const phone = async (o = {}) => {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...o })
  c.setDefaultTimeout(15_000)
  await c.route(/checkout\.paystack|localhost:4010/, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>Paystack</title>' }))
  return c
}
const shot = async (p, name, full = true) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: full }) }
const errors = []
/** The page gates see only the first screen: the rest opens with a pass or a sign-in */
async function axe(page, state) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  check(!violations.length, `axe: ${state} (got ${violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(', ')}`).join(' | ') || 'no problems'})`)
}
const watchErrors = (p, who) => p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|images\.unsplash|navigator\.vibrate/.test(m.text())) errors.push(`${who}: ${m.text().slice(0, 200)}`) })

try {
  console.log('== a guest\'s phone')
  const c1 = await phone()
  const p = await c1.newPage()
  watchErrors(p, 'guest')
  await p.goto(`${H}/in/${S.card}`, { waitUntil: 'networkidle' })
  await shot(p, 'guest-1-open')
  await axe(p, 'the guest\'s first screen')
  await p.fill('input[name=booking]', S.code)
  await p.fill('input[name=last4]', '9999')
  await p.click('button[type=submit]')
  await p.waitForSelector('.problem')
  check(/can't match that/.test(await p.textContent('.problem')), 'wrong digits: says so and stays')
  await p.fill('input[name=last4]', S.last4)
  await p.click('button[type=submit]')
  await p.waitForSelector('h1:has-text("What would you like, Abena?")')
  await shot(p, 'guest-2-menu')
  await axe(p, 'the menu')
  await p.click('button[aria-label="Add Check cake"]')
  await p.click('button[aria-label="Add Check dinner"]')
  await p.click('button[aria-label="Add Check eggs"]')
  check(/Check eggs for 2/.test(await p.textContent('.bar')), 'the bar adds it up for the 2 staying')
  await shot(p, 'guest-3-picked', false)
  await axe(p, 'the menu with things picked')
  await p.click('.bar button')
  await p.waitForSelector('h1:has-text("Your order for")')
  await p.click('label.chip:has-text("09:30")')
  await p.fill('input[name=note]', 'No fish, please')
  await shot(p, 'guest-4-order')
  await axe(p, 'the order')
  await c1.setOffline(true)
  await p.click('button[type=submit]')
  await p.waitForSelector('.problem')
  check(/nothing was ordered or paid/.test(await p.textContent('.problem')), 'no signal: nothing ordered, and it says so')
  await c1.setOffline(false)
  await p.reload({ waitUntil: 'networkidle' })
  check(/Check eggs for 2/.test(await p.textContent('.bar')), 'after a reload the choices are still there, and no code is asked again')
  await p.click('.bar button')
  const [req] = await Promise.all([p.waitForRequest(r => r.url().endsWith('/orders') && r.method() === 'POST'), p.click('button[type=submit]')])
  const body = req.postDataJSON()
  const bf = body.items.find(i => i.product === S.eggs)
  check(bf.time === '09:30' && bf.people === 2 && !JSON.stringify(body.items).includes('esewas'), `Pay sends what, when and how many, with no amount on any item (got ${JSON.stringify(bf)})`)
  await p.waitForURL(/paystack|4010/, { timeout: 15_000 }).catch(() => {})
  const o = await one(`SELECT o.id, p.reference, p.amount_pesewas FROM stay_order o JOIN payment p ON p.stay_order_id = o.id JOIN booking b ON b.id = o.booking_id WHERE b.code = $1 AND o.status = 'awaiting_payment' ORDER BY o.created_at DESC LIMIT 1`, [S.code])
  await p.goto(`${H}/in/${S.card}`, { waitUntil: 'networkidle' })
  check(await p.isVisible('text=Not paid yet'), 'back without paying: it can still be paid')
  await shot(p, 'guest-5-unpaid', false)
  const id = paystack.state.nextId++
  paystack.state.charges.set(o.reference, { amount: o.amount_pesewas, status: 'success', id })
  await p.goto(`${H}/in/${S.card}?paid=1`, { waitUntil: 'domcontentloaded' })
  // The dinner is in this order only: an earlier paid one is already on the page
  await p.waitForSelector('section[aria-label="Your orders"]:has-text("Check dinner for 2")', { timeout: 40_000 })
  await p.waitForSelector('text=Checking your payment', { state: 'detached' })
  check(/letting your host know/.test(await p.textContent('.now-title')), 'back from Paystack with no notice yet: the server\'s own check finds it, and the page says so')
  check(!await p.$('.bar'), 'what was ordered isn\'t still picked')
  await shot(p, 'guest-6-paid')
  await axe(p, 'after paying')

  console.log('== the phone that booked')
  const c2 = await phone()
  const q = await c2.newPage()
  watchErrors(q, 'booker')
  await q.goto(`${H}/booking/${S.code}?token=${encodeURIComponent(S.token)}`, { waitUntil: 'networkidle' })
  await shot(q, 'guest-7-booking')
  await q.click('a:has-text("Order something else")')
  await q.waitForSelector('h1:has-text("What would you like, Abena?")')
  check(true, 'its booking\'s page leads straight to the menu')
  await c2.close()

  console.log('== the host\'s phone')
  const c3 = await phone()
  /** This run's flat only: an earlier run's stay may still be on Today */
  const cardOf = o => h.locator('li.card', { hasText: S.unit }).filter(o)
  const h = await c3.newPage()
  watchErrors(h, 'host')
  await h.goto(`${H}/host/senchi`, { waitUntil: 'networkidle' })
  check(await h.isVisible('text=Sign in to see Today'), 'signed out: asks to sign in, shows nothing')
  const r = await c3.request.post(`${H}/api/auth/sign-in/email`, { data: S.member, headers: { origin: H } })
  check(r.ok(), `the member signs in (got ${r.status()})`)
  await h.goto(`${H}/host/senchi`, { waitUntil: 'networkidle' })
  await h.waitForSelector('text=Up to date')
  await sleep(3500) // the worker keeps the page's files after it settles
  await shot(h, 'host-1-today')
  await axe(h, 'the host app')
  const kept = await h.evaluate(async () => ({ scopes: (await navigator.serviceWorker.getRegistrations()).map(x => new URL(x.scope).pathname).sort(), page: !!await (await caches.open('senchi-host-v1')).match(location.origin + location.pathname), guest: await caches.has('senchi-pages') && !!await (await caches.open('senchi-pages')).match(location.href) }))
  check(kept.scopes.includes('/host/') && kept.page && !kept.guest, `its own worker keeps the page; the guest app's doesn't (got ${JSON.stringify(kept)})`)
  const html = await (await c3.request.get(`${H}/host/senchi`)).text()
  check(!html.includes('Abena') && !html.includes(S.member.email) && !html.includes('Ama member'), 'the page the server sends, and the phone keeps, names nobody: no guest, nor who is signed in')
  // A newer page that arrived while the old one shows is not kept until it runs itself: its files aren't here
  const survives = await h.evaluate(async () => {
    const key = location.origin + location.pathname
    await (await caches.open('senchi-host-next-v1')).put(key, new Response('<script type="module" src="/_nuxt/newer.js"></script>'))
    const files = (await (await caches.open('senchi-host-v1')).keys()).map(r => r.url).filter(u => u.includes('/_nuxt/'))
    ;(await navigator.serviceWorker.getRegistration('/host/')).active.postMessage({ type: 'keep', page: location.href, files })
    await new Promise(r => setTimeout(r, 1500))
    return !(await (await (await caches.open('senchi-host-v1')).match(key)).text()).includes('newer.js')
  })
  check(survives, 'a new version on a weak signal never replaces the page that works')

  await c3.setOffline(true)
  await h.reload({ waitUntil: 'domcontentloaded' })
  await h.waitForSelector('text=No signal.')
  const breakfastCard = cardOf({ hasText: 'Check eggs for 2' }).first()
  check(await breakfastCard.isVisible(), 'no signal, reloaded: Today is still there')
  await breakfastCard.locator('button', { hasText: 'I\'ve seen it' }).click()
  await h.waitForSelector('text=/Seen \\d\\d:\\d\\d, waiting to send/')
  check(await breakfastCard.locator('button.quiet').isDisabled(), 'the tap shows at once and waits; "I can\'t do this" needs signal')
  await shot(h, 'host-2-offline')
  await axe(h, 'the host app with no signal')
  const item = async slug => one(`SELECT i.id, i.status, i.status_at FROM stay_order_item i JOIN booking b ON b.id = i.booking_id WHERE b.code = $1 AND i.product_slug = $2 ORDER BY i.created_at DESC LIMIT 1`, [S.code, slug])
  check((await item(S.eggs)).status === 'new', 'nothing has reached the server')
  const tapped = Date.now()
  await sleep(3000)
  await c3.setOffline(false)
  await h.waitForSelector('text=Up to date')
  await h.waitForFunction(() => !document.body.textContent.includes('waiting to send'))
  const seen = await item(S.eggs)
  check(seen.status === 'seen' && Math.abs(seen.status_at.getTime() - tapped) < 2500, 'the signal is back: sent, with the time it was made')

  console.log('== something changed meanwhile')
  await c3.setOffline(true)
  const card = cardOf({ hasText: 'Check cake' }).filter({ has: h.locator('button', { hasText: 'I\'ve seen it' }) }).first()
  await card.locator('button', { hasText: 'I\'ve seen it' }).click()
  await h.waitForSelector('text=waiting to send')
  // The owner says no from another phone while this one has no signal
  const no = await db.query(`UPDATE stay_order_item i SET status = 'cant', cant_reason = 'stock', status_at = now() FROM booking b WHERE b.id = i.booking_id AND b.code = $1 AND i.product_slug LIKE 'check-cake-%' AND i.status = 'new'`, [S.code])
  check(no.rowCount === 1, `the cake is still new on the server when the owner says no (got ${no.rowCount})`)
  await c3.setOffline(false)
  await h.waitForSelector('text=While you had no signal')
  check(await h.isVisible('text=/came too late, so the guest wasn\'t shown it/'), 'a tap that came too late says so')
  await shot(h, 'host-3-changed')
  await axe(h, 'the host app after no signal')
  await h.click('button:has-text("OK")')
  await cardOf({ hasText: 'Check dinner' }).first().locator('button.quiet').click()
  await h.waitForSelector('dialog[open]')
  await shot(h, 'host-4-cant', false)
  await axe(h, 'the "I can\'t do this" sheet')
  await h.keyboard.press('Escape')

  console.log('== with the app closed')
  const cdp = await c3.newCDPSession(h)
  const regs = []
  cdp.on('ServiceWorker.workerRegistrationUpdated', e => regs.push(...e.registrations))
  await cdp.send('ServiceWorker.enable')
  await sleep(500)
  const reg = regs.findLast(x => x.scopeURL.endsWith('/host/'))
  await c3.setOffline(true)
  check(await breakfastCard.locator('button', { hasText: 'On its way' }).count() === 0, 'tomorrow\'s breakfast can\'t be on its way today')
  await cardOf({ hasText: 'Check dinner for 2' }).first().locator('button', { hasText: 'I\'ve seen it' }).click()
  await h.waitForSelector('text=waiting to send')
  const asked = await h.evaluate(async () => (await (await navigator.serviceWorker.getRegistration('/host/')).sync.getTags()).includes('senchi-host-taps'))
  check(asked, 'the page asks the browser to send it when the signal is back')
  const other = await c3.newPage()
  await h.close()
  await c3.setOffline(false)
  const cdp2 = await c3.newCDPSession(other)
  await cdp2.send('ServiceWorker.enable')
  await cdp2.send('ServiceWorker.dispatchSyncEvent', { origin: H, registrationId: reg.registrationId, tag: 'senchi-host-taps', lastChance: false })
  let done = null
  for (let i = 0; i < 20 && done !== 'seen'; i++) { await sleep(500); done = (await item(S.dinner)).status }
  check(done === 'seen', `the browser's sync sends it (got ${done})`)

  console.log('== someone else signs in on this phone')
  await other.goto(`${H}/host/senchi`, { waitUntil: 'networkidle' })
  await other.waitForSelector('text=Up to date')
  await c3.setOffline(true)
  const eggs = other.locator('li.card', { hasText: S.unit }).filter({ hasText: 'Check breakfast' }).filter({ has: other.locator('button', { hasText: 'I\'ve seen it' }) }).first()
  await eggs.locator('button', { hasText: 'I\'ve seen it' }).click()
  await other.waitForSelector('text=waiting to send')
  // Their session ended and a second member signed in, without the first person signing out
  // Ended while there is still no signal: with signal first, the tap would rightly go as the first person's own
  await c3.clearCookies()
  await c3.setOffline(false)
  await sleep(2000)
  const second = await c3.request.post(`${H}/api/auth/sign-in/email`, { data: S.second, headers: { origin: H } })
  check(second.ok(), `a second member signs in (got ${second.status()})`)
  await other.reload({ waitUntil: 'domcontentloaded' })
  await other.waitForSelector('text=Up to date', { timeout: 20_000 }).catch(async (e) => { console.log((await other.textContent('body')).slice(0, 300)); throw e })
  await other.waitForFunction(() => !document.body.textContent.includes('waiting to send'))
  check((await one(`SELECT count(*)::int AS n FROM stay_tap t JOIN booking b ON b.id = t.booking_id JOIN stay_order_item i ON i.id = t.item_id WHERE b.code = $1 AND i.product_slug LIKE 'check-breakfast-%' AND t.kind = 'seen' AND t.created_at > now() - interval '30 seconds'`, [S.code])).n === 0, 'they see Today, and the first member\'s tap isn\'t sent as theirs')

  console.log('== signing out')
  await other.goto(`${H}/host/senchi`, { waitUntil: 'networkidle' })
  other.on('dialog', d => d.accept())
  await other.click('button:has-text("Sign out")')
  await other.waitForURL(/signin/)
  const left = await other.evaluate(async () => (await indexedDB.databases()).map(d => d.name))
  const keptAfter = await other.evaluate(async () => (await caches.keys()).filter(k => k.startsWith('senchi-host')))
  check(!keptAfter.length, `nor the kept page (got ${keptAfter.join()})`)
  check(!left.includes('senchi-host'), `nothing of Today is left on the phone (got ${left.join()})`)
  await c3.close()
  await c1.close()
  check(!errors.length, `no errors in the console (got ${errors.join(' | ')})`)
}
catch (e) {
  failures.push(String(e.stack ?? e))
  console.error(`FAIL ${e.stack ?? e}`)
}
finally {
  await browser.close()
  await db.end()
  paystack.server?.close?.()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nIn-stay ordering works in a browser')
process.exit(failures.length ? 1 : 0)
