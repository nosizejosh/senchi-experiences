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
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { AxeBuilder } from '@axe-core/playwright'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { siteBrand } from '../layers/themes/shared/utils/siteBrand.ts'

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
  const dialog = () => page.locator('[role="dialog"][aria-label^="Choose the date"]')
  const axeOn = async (on, what) => {
    // WCAG 2.1 A and AA, as scripts/axe-check.mjs, with the sheet open
    const { violations } = await new AxeBuilder({ page: on }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(violations.length === 0, `${what}: no axe problems${violations.length ? `: ${violations.map(v => `${v.id} ${v.nodes[0]?.target?.join(' ')}`).join('; ')}` : ''}`)
  }
  const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

  // Near you says where you are (#889, D382): named, put right in one tap, and never sent
  {
    const spot = { latitude: 5.6712, longitude: -0.0213 }
    const near = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, geolocation: spot, permissions: ['geolocation'], serviceWorkers: 'block' })
    await near.route(/images\.unsplash\.com/, r => r.abort())
    const nn = await near.newPage()
    nn.on('pageerror', e => errors.push(e.message))
    const asked = []
    nn.on('request', r => asked.push({ url: r.url(), sent: `${r.url()} ${r.postData() ?? ''} ${JSON.stringify(r.headers())}` }))
    const scriptsWith = async what => (await Promise.all([...new Set(asked.map(a => a.url).filter(u => u.startsWith(base) && /\.js(\?|$)/.test(u)))].map(async u => (await (await fetch(u)).text()).includes(what)))).filter(Boolean).length
    const chip = nn.locator('.near-chip')
    const chipSays = async () => (await chip.innerText()).trim()
    const sheet = nn.locator('dialog.near-sheet')
    const open = async () => { await chip.tap(); await sheet.waitFor({ timeout: 8000 }); await nn.waitForTimeout(450) }
    const gone = () => sheet.waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false)
    const kept = () => nn.evaluate(() => JSON.parse(localStorage.getItem('senchi:near-from') ?? 'null'))

    await nn.goto(`${base}/`, { waitUntil: 'networkidle' })
    if (await chip.count() === 0) expect(false, 'Near you: Home shows it (is the seeded test-gorge-walk published?)')
    else {
      expect(await scriptsWith('Bolgatanga') === 0, 'Near you: Home loads neither the towns nor the map')
      await open()
      expect(await sheet.locator('[data-town]').count() === 6 && await sheet.locator('ol').count() === 0, 'Near you: with no place yet, the six starting places and no road')
      expect(await scriptsWith('Bolgatanga') > 0, 'Near you: the towns come with the sheet')
      await axeOn(nn, 'Near you, no place yet')
      asked.length = 0
      await sheet.getByRole('button', { name: 'Near me' }).tap()
      await sheet.getByRole('heading', { name: 'Your road from Tema' }).waitFor({ timeout: 8000 }).catch(() => {})
      await nn.waitForTimeout(100)
      expect(await nn.evaluate(() => document.activeElement?.id) === 'n-h', 'Near you: after Near me, focus is on the sheet\'s heading')
      const k = await kept()
      expect(await chipSays() === 'Near Tema' && k?.lat === 5.67 && k?.lng === -0.02 && k?.found === true, `Near you: Near me names the place, keeps it to a kilometre and stays open to be checked (${await chipSays()}, ${JSON.stringify(k)})`)
      // Every stop but the guest's own: its thing's card says the same time, whatever is published
      const road = (await sheet.locator('ol li').allInnerTexts()).slice(0, -1).map(t => t.split('\n').filter(Boolean))
      const cards = await nn.locator('section[aria-labelledby="exp-heading"] li', { hasText: 'by road' }).allInnerTexts()
      // A stop with only stays has no card here: its time is the Stays door's, checked in Where to below
      const doing = road.filter(([, , what]) => !/^\d+ stays?$/.test(what))
      expect(doing.length > 0 && doing.every(([, time, what]) => cards.some(c => c.includes(what.replace(/(, \d+ stays?| and \d+ more)+$/, '')) && c.includes(time))), `Near you: each town on the road has its card's own time (${road.map(r => r.join(', ')).join(' | ')})`)
      await axeOn(nn, 'Near you, the road')
      const names = await sheet.locator('[data-town]').allInnerTexts()
      await sheet.locator('[data-town]', { hasText: 'Ashaiman' }).tap()
      expect(names.length === 4 && !names.includes('Tema') && await gone() && await chipSays() === 'From Ashaiman', `Near you: one tap on a town nearby changes it and closes (${names.join(', ')}; ${await chipSays()})`)

      await open()
      await nn.locator('#n-type').fill('dodo')
      const hits = await sheet.locator('[data-found]').allInnerTexts()
      await nn.keyboard.press('Enter')
      expect(hits.length === 1 && await gone() && await chipSays() === 'From Dodowa', `Near you: typing finds a town (${hits.join()}; ${await chipSays()})`)
      await nn.reload({ waitUntil: 'networkidle' })
      expect(await chipSays() === 'From Dodowa', 'Near you: the place is kept after a reload')
      await open()
      await nn.locator('#n-type').fill('zzz')
      expect(/don't know that place/.test(await sheet.innerText()) && await sheet.locator('[data-found]').count() === 0, 'Near you: a town it doesn\'t have says so')

      // The map: loaded when asked for; a tap, a drag of the map, a drag of the pin
      const before = await scriptsWith('nm-zoom')
      await sheet.getByRole('button', { name: 'Set it on the map' }).tap()
      const map = sheet.locator('.nm')
      await map.waitFor({ timeout: 8000 })
      await nn.waitForTimeout(300)
      expect(before === 0 && await scriptsWith('nm-zoom') > 0 && await nn.evaluate(() => document.activeElement?.id) === 'n-h', 'Near you: the map loads when it\'s asked for, and focus goes to its heading')
      await axeOn(nn, 'Near you, the map')
      const at = await map.boundingBox()
      const says = async () => (await sheet.locator('[role=status]').innerText()).trim()
      const pinAt = () => sheet.locator('.nm-pin').boundingBox()
      const first = await pinAt()
      expect(await says() === 'From Dodowa' && Math.abs(first.x + 22 - at.x - at.width / 2) < 4, `Near you: the map opens with the pin on the place, in the middle (${await says()})`)
      const drag = async (x, y, dx, dy) => { await nn.mouse.move(x, y); await nn.mouse.down(); await nn.mouse.move(x + dx / 2, y + dy / 2); await nn.mouse.move(x + dx, y + dy); await nn.mouse.up(); await nn.waitForTimeout(60) }
      await drag(at.x + 60, at.y + 280, 0, -90)
      const panned = await pinAt()
      expect(await says() === 'From Dodowa' && Math.abs(panned.y - first.y + 90) < 4, 'Near you: dragging the map moves the map, not the place')
      const tema = await sheet.locator('.nm-town', { hasText: /^Tema$/ }).boundingBox()
      await nn.touchscreen.tap(tema.x, tema.y + 10)
      await nn.waitForTimeout(60)
      expect(await says() === 'Near Tema', `Near you: a tap puts the pin there and says the name (${await says()})`)
      const p = await pinAt()
      // Taken by its head, it moves as far as the finger did; a tap on it, or the right button, moves nothing
      await nn.touchscreen.tap(p.x + 22, p.y + 20)
      await nn.mouse.click(at.x + 60, at.y + 60, { button: 'right' })
      await nn.waitForTimeout(60)
      const still = await pinAt()
      expect(await says() === 'Near Tema' && still.y === p.y, `Near you: a tap on the pin leaves it where it is (${still.y - p.y}px, ${await says()})`)
      await drag(p.x + 22, p.y + 20, -60, -40)
      const moved = await says()
      const now = await pinAt()
      expect(moved !== 'Near Tema' && /^Near /.test(moved) && Math.abs(now.x - p.x + 60) < 4 && Math.abs(now.y - p.y + 40) < 4, `Near you: dragging the pin moves it as far as the finger (${now.x - p.x}, ${now.y - p.y}; ${moved})`)
      await sheet.getByRole('button', { name: 'Use this place' }).tap()
      expect(await gone() && await chipSays() === moved, `Near you: Use this place keeps it (${await chipSays()})`)

      // Nothing about where they are went anywhere, from the tap on Near me on
      const out = asked.filter(a => /5\.67|-0\.02|5\.88|-0\.09|-0\.1\b/.test(a.sent) || /(tema|dodowa|ashaiman)/i.test(a.sent) || !(a.url.startsWith(base) || /^(data|blob):/.test(a.url) || /unsplash|exchangerate/.test(a.url)))
      expect(asked.length > 0 && out.length === 0, `Near you: no request had the place or its name, and none went to a map company (${asked.length} requests${out.length ? `: ${out.map(o => o.url).join(' ')}` : ''})`)

      await open()
      await sheet.getByRole('button', { name: 'Forget my place' }).tap()
      expect(await gone() && await chipSays() === 'Where are you starting from?' && await kept() === null, 'Near you: Forget my place clears it from the page and the phone')
      // A place kept before they had names gets its name when the sheet opens
      await nn.evaluate(() => localStorage.setItem('senchi:near-from', JSON.stringify({ slug: null, name: 'where you are', lat: 5.7, lng: -0.03 })))
      await nn.reload({ waitUntil: 'networkidle' })
      const was = await chipSays()
      await open()
      expect(was === 'From your area' && await chipSays() === 'Near Ashaiman', `Near you: a place kept by the older page gets its name (${was}; ${await chipSays()})`)
      // The planner says it beside the car that leaves from Accra
      await nn.goto(`${base}/plan/lake-day-out`, { waitUntil: 'networkidle' })
      const line = await nn.locator('[data-starts-from]').first().innerText({ timeout: 8000 }).catch(() => '')
      expect(line.startsWith('You start near Ashaiman. This car leaves from Accra'), `Near you: the planner says where they start, beside the car from Accra (${line})`)
      // In Accra, by any name: the car already leaves from there; Kotoka is offered, never guessed
      await nn.goto(`${base}/`, { waitUntil: 'networkidle' })
      await near.setGeolocation({ latitude: 5.572, longitude: -0.211 })
      await open()
      await sheet.getByRole('button', { name: 'Near me' }).tap()
      await sheet.getByRole('heading', { name: 'Your road from Osu' }).waitFor({ timeout: 8000 }).catch(() => {})
      const offered = await sheet.locator('[data-town]').allInnerTexts()
      expect(await chipSays() === 'Near Osu' && offered.includes('Kotoka airport'), `Near you: asked again, the phone is asked afresh; near the airport, Kotoka is one tap (${await chipSays()}; ${offered.join(', ')})`)
      await nn.goto(`${base}/plan/lake-day-out`, { waitUntil: 'networkidle' })
      expect(await nn.locator('[data-starts-from]').count() === 0, 'Near you: nobody in Accra is told the car leaves from Accra')
      // From abroad there is no road: nothing is kept, and Planning from abroad opens
      await nn.goto(`${base}/`, { waitUntil: 'networkidle' })
      await near.setGeolocation({ latitude: 51.5, longitude: -0.12 })
      await open()
      await sheet.getByRole('button', { name: 'Near me' }).tap()
      const far = await sheet.locator('[role=alert]').innerText({ timeout: 8000 }).catch(() => '')
      expect(/^You look too far away/.test(far) && await chipSays() === 'Near Osu' && await sheet.getByRole('button', { name: 'Pounds (£)' }).isVisible(), `Near you: from London it says so, keeps nothing new and opens Planning from abroad (${far})`)
      // A phone that says no
      const no = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: [], serviceWorkers: 'block' })
      const np = await no.newPage()
      await np.goto(`${base}/`, { waitUntil: 'networkidle' })
      await np.locator('.near-chip').click()
      // The browser answers whether it is blocked a moment after the sheet opens (#994)
      await np.locator('dialog.near-sheet .n-hint', { hasText: 'Location is blocked' }).waitFor({ timeout: 5000 }).catch(() => {})
      const hintBefore = (await np.locator('dialog.near-sheet .n-hint').innerText().catch(() => '')).trim()
      await np.locator('dialog.near-sheet').getByRole('button', { name: 'Near me' }).click()
      const alert = await np.locator('dialog.near-sheet [role=alert]').innerText({ timeout: 12_000 }).catch(() => '')
      // #987: a blocked phone is told so before the tap, and the tap says which setting to look at
      expect(/^Location is blocked/.test(hintBefore) && /^Location is blocked for this site\. Allow it/.test(alert) && (await np.locator('.near-chip').innerText()).trim() === 'Where are you starting from?', `Near you: a blocked phone is told why, before and after the tap, and nothing changes (${alert})`)
      await no.close()
    }
    await near.close()
  }

  // Where to (#1270, D470): one place in both doors and the planner, never sent, and one time by road wherever it is said
  {
    const trip = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
    await trip.route(/images\.unsplash\.com/, r => r.abort())
    const pp = await trip.newPage()
    pp.on('pageerror', e => errors.push(e.message))
    const asked = []
    pp.on('request', r => asked.push({ url: r.url(), sent: `${r.url()} ${r.postData() ?? ''} ${JSON.stringify(r.headers())}` }))
    const scripts = async what => (await Promise.all([...new Set(asked.map(a => a.url).filter(u => u.startsWith(base) && /\.js(\?|$)/.test(u)))].map(async u => (await (await fetch(u)).text()).includes(what)))).filter(Boolean).length
    const slide = pp.locator('dialog.slide-sheet')
    // Still: nothing on its way from the server, nothing sliding, and the same words and place on five looks in a row
    let going = 0
    pp.on('request', () => going++)
    for (const e of ['requestfinished', 'requestfailed']) pp.on(e, () => going--)
    const settled = async () => {
      await pp.evaluate(() => { window.__still = { at: '', n: 0 } })
      for (let k = 0; k < 3; k++) {
        await pp.waitForFunction(() => {
          const at = `${scrollY} ${document.getAnimations().filter(x => x.playState === 'running' && x.effect?.getComputedTiming().iterations !== Infinity).length} ${document.body.innerText}`
          window.__still = { at, n: at === window.__still.at && / 0 /.test(at) ? window.__still.n + 1 : 0 }
          return window.__still.n >= 5
        }, null, { polling: 60, timeout: 8000 }).catch(() => {})
        if (going <= 0) return
        await pp.waitForLoadState('networkidle').catch(() => {})
      }
    }
    const box = async () => (await pp.locator('[data-to-line]').innerText()).trim()
    const kept = key => pp.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null'), key)
    // The yardstick: what the public API answers, asked from here and not from the page
    const v1 = async near => (await (await fetch(`${base}/api/v1/stays?near=${near}`)).json()).stays
    const words = (m) => { const h = Math.floor(m / 60); return m < 60 ? `about ${m} min` : `about ${h} h${m % 60 ? ` ${m % 60}` : ''}` }

    await pp.goto(`${base}/?start=stays`, { waitUntil: 'networkidle' })
    expect(new URL(pp.url()).pathname === '/stays' && await box() === 'Senchi and the Volta', `Where to: the door's first address goes on to /stays, on the usual place (${pp.url().replace(base, '')}, ${await box()})`)
    expect(await scripts('Bolgatanga') === 0 && await scripts('data-stays-map') === 0, 'Where to: the Stays door loads neither the towns nor the map')
    const before = await pp.locator('[data-travel]').allInnerTexts()
    expect(before.length > 0 && before.every(t => !/from/.test(t)), `Where to: with no start known, a card says just its town (${[...new Set(before)].join(', ')})`)
    await pp.locator('[data-when-who]').tap()
    await slide.waitFor({ timeout: 8000 })
    await pp.locator('[data-to="Akosombo"]').waitFor({ timeout: 8000 }).catch(() => {})
    await settled()
    const chips = await slide.locator('[data-where] .place').allInnerTexts()
    const near = await v1('akosombo')
    const inTown = (await (await fetch(`${base}/api/stays/nights?guests=2&by=town&ranges=${days(9)}:1`)).json())
    expect(chips.some(c => c.trim().startsWith(`Anywhere on the Volta, ${inTown.stays}`)) && inTown.towns.every(t => chips.some(c => c.includes(`${t.name}, ${t.stays}`))) && near.length === inTown.stays, `Where to: each town with its number of stays (${chips.map(c => c.replace(/\s+/g, ' ').trim()).join(' | ')})`)
    await axeOn(pp, 'Where and when, on the Stays door')
    const priceOf = async () => (await slide.locator('.answer').first().innerText()).replace(/\s+/g, ' ')
    const anywhere = await priceOf()
    await slide.locator('[data-to="Akosombo"]').tap()
    await settled()
    const there = await priceOf()
    const range = await slide.locator('.answer').first().getAttribute('data-range')
    const own = (await (await fetch(`${base}/api/stays/nights?guests=2&by=town&ranges=${range}`)).json()).towns.find(t => t.name === 'Akosombo').ranges[0]
    expect(there !== anywhere && there.includes(`GH₵${(own.pricePesewas / 100).toLocaleString('en-GB')}`), `Where to: the prices follow the place (${anywhere} → ${there})`)
    expect(/^Akosombo, /.test(await slide.locator('[data-summary]').innerText()), 'Where to: and the summary says it')
    await slide.locator('.use').tap()
    await settled()
    const towns = await pp.locator('[data-town] h2').allInnerTexts()
    expect(await box() === 'Akosombo' && towns[0] === 'In Akosombo' && towns.slice(1).every(t => /down the road|by road/.test(t)) && !/akosombo/i.test(pp.url()), `Where to: stays gather by town, that one first, and the address doesn't say it (${towns.join(' | ')}; ${new URL(pp.url()).search})`)
    const more = pp.locator('.more-in').first()
    if (await more.count()) await more.tap()
    await settled()
    const cards = await pp.locator('.stay-card').evaluateAll(els => els.map(e => ({ slug: new URL(e.querySelector('.card-link').href).pathname.split('/').at(-1), line: e.querySelector('[data-travel]')?.innerText.trim() })))
    const wrong = cards.filter((c) => { const s = near.find(x => x.slug === c.slug); return !(c.line === 'in Akosombo' && s.travel.minutes < 30) && c.line !== `${words(s.travel.minutes)} from Akosombo` })
    expect(cards.length > 2 && wrong.length === 0, `Where to: every card has the time the public API gives (${cards.length} cards${wrong.length ? `: ${JSON.stringify(wrong)}` : ''})`)
    await axeOn(pp, 'Stays door, by town')
    await pp.getByRole('button', { name: 'Map' }).tap()
    await pp.locator('.sm-pin').first().waitFor({ timeout: 8000 }).catch(() => {})
    const pins = (await pp.locator('.sm-pin .sm-dot').allInnerTexts()).reduce((n, t) => n + Number(t), 0)
    await pp.locator('.sm-pin').first().tap()
    expect(pins === cards.length && await pp.locator('.sm-row').count() > 0, `Where to: the map loads on its tap, with a place on a pin for every stay near (${pins} of ${cards.length})`)
    await axeOn(pp, 'Stays door, the map')
    const spend = pp.getByLabel('Spend')
    const least = await pp.locator('.stay-card').count()
    await spend.selectOption('treat')
    await settled()
    expect(await pp.locator('.stay-card').count() !== least || await pp.locator('[data-nowhere]').count() === 1, 'Where to: a filter narrows the list, or says nothing is like that')
    await spend.selectOption('')
    await pp.reload({ waitUntil: 'networkidle' })
    await settled()
    expect(await box() === 'Akosombo' && (await kept('senchi:near-to'))?.name === 'Akosombo', 'Where to: kept on the phone after a reload')

    // Nowhere near: said, with the nearest offered
    await pp.locator('[data-when-who]').tap()
    await slide.waitFor({ timeout: 8000 })
    await settled()
    await slide.locator('[data-elsewhere]').tap()
    await slide.locator('#ww-place').fill('kuma')
    await slide.locator('[data-found]').first().tap()
    await slide.locator('.use').tap()
    await settled()
    const nowhere = (await pp.locator('[data-nowhere]').innerText().catch(() => '')).replace(/\s+/g, ' ')
    const far = (await v1('kumasi'))[0]
    expect(/^I have nowhere within 2 h of Kumasi yet\./.test(nowhere) && nowhere.includes(`${words(far.travel.minutes)} by road`), `Where to: nothing near Kumasi, and where the nearest is (${nowhere})`)
    await axeOn(pp, 'Stays door, nothing near')
    await pp.goto(`${base}/`, { waitUntil: 'networkidle' })
    await settled()
    expect((await pp.locator('#exp-heading').innerText()).trim() === 'Closest to Kumasi', `Where to: what is hours away isn't called near (${await pp.locator('#exp-heading').innerText()})`)
    await pp.goto(`${base}/plan/romantic-weekend`, { waitUntil: 'networkidle' })
    await settled()
    const away = (await pp.locator('[data-away]').innerText().catch(() => '')).replace(/\s+/g, ' ')
    expect(/^This day is about \d h.* from Kumasi\. See stays near Kumasi$/.test(away), `Planner: a day that isn't near where they are going says so (${away})`)
    await pp.goto(`${base}/stays`, { waitUntil: 'networkidle' })
    await settled()
    await pp.locator('[data-nowhere] .big').tap()
    await settled()
    expect(await box() !== 'Kumasi' && await pp.locator('.stay-card').count() > 0, `Where to: its button shows that town (${await box()})`)

    // The other door is about the same place; said in words, it is read back, and no link has it
    await pp.goto(`${base}/`, { waitUntil: 'networkidle' })
    await settled()
    expect((await pp.locator('#exp-heading').innerText()).trim() === `Near ${(await kept('senchi:near-to')).name}`, `Where to: Experiences is near it too (${await pp.locator('#exp-heading').innerText()})`)
    await pp.locator('#tell-me').fill('A quiet weekend near sen')
    await pp.locator('[data-tell-places] button').first().waitFor({ timeout: 8000 }).catch(() => {})
    await axeOn(pp, 'Tell me, places offered')
    await pp.locator('[data-tell-places] button', { hasText: 'Senchi' }).first().tap()
    await pp.keyboard.press('Enter')
    await slide.waitFor({ timeout: 8000 })
    await pp.locator('[data-tile="stays"]', { hasText: 'free' }).waitFor({ timeout: 8000 }).catch(() => {})
    await settled()
    const heard = (await pp.locator('[data-chip]').allInnerTexts()).map(t => t.trim())
    const links = await pp.locator('[data-tile]').evaluateAll(els => els.map(e => decodeURIComponent(e.getAttribute('href'))))
    expect(heard.join() === 'Near Senchi,This weekend,Quiet,Starting from?' && /near Senchi\. Pick one and I'll plan it\.$/.test(await pp.locator('#tell-reply').innerText()), `Tell me: says back what it understood (${heard.join(' | ')})`)
    expect(links.filter(l => /^\/(plan|stays)/.test(l)).length >= 2 && links.every(l => !/said=[^&]*senchi/i.test(l) && !/near=|to=/.test(l)), `Tell me: no way on carries the place (${links.join(' ')})`)
    await axeOn(pp, 'Tell me, the chips')
    // The day goes with Make it yours too, through /plan's own redirect
    const ownDay = await (await fetch(`${base}${links.find(l => l.startsWith('/plan?')).replaceAll(' ', '%20')}`, { redirect: 'manual' })).headers.get('location')
    expect(/[?&]on=\d{4}-\d\d-\d\d/.test(ownDay ?? ''), `Tell me: Make it yours keeps the day (${ownDay})`)
    await pp.locator('[data-chip="when"]').tap()
    await pp.getByRole('button', { name: 'Next weekend' }).tap()
    await settled()
    expect(await pp.evaluate(() => document.activeElement?.getAttribute('data-chip')) === 'when', 'Tell me: after a choice, focus is back on its chip')
    expect(/, next weekend$/.test(await pp.locator('#tell-again').inputValue()) && (await pp.locator('[data-chip="when"]').innerText()).trim() === 'Next weekend', `Tell me: a chip changes the words (${await pp.locator('#tell-again').inputValue()})`)
    await pp.locator('[data-chip="from"]').tap()
    await pp.locator('#heard-from').fill('tema')
    await pp.locator('[data-found]').first().tap()
    await settled()
    expect((await pp.locator('[data-chip="from"]').innerText()).trim() === 'From Tema' && (await kept('senchi:near-from'))?.name === 'Tema' && !/tema/i.test(await pp.locator('#tell-again').inputValue()), 'Tell me: Starting from? is kept, and isn\'t put in the words')
    await slide.getByRole('button', { name: 'Close' }).tap()
    await settled()

    // The road's stops are places to go
    const chip = pp.locator('.near-chip').first()
    expect(/^From Tema, about /.test((await chip.innerText()).trim()), `Near you: the journey is beside it (${await chip.innerText()})`)
    await chip.tap()
    const road = pp.locator('dialog.near-sheet')
    await road.waitFor({ timeout: 8000 })
    await settled()
    const stops = await road.locator('[data-stop]').allInnerTexts()
    const go = await road.locator('[data-stop]').first().getAttribute('data-stop')
    expect(stops.length > 1 && stops.some(s => /\d stays?/.test(s)) && (await road.locator('[data-stop]').evaluateAll(els => els.every(e => e.getBoundingClientRect().height >= 44))), `Near you: each stop can be tapped, with its stays (${stops.map(s => s.split('\n').filter(Boolean).join(', ')).join(' | ')})`)
    await road.locator('[data-stop]').first().tap()
    await settled()
    expect((await pp.locator('#exp-heading').innerText()).trim() === `Near ${go}` && (await pp.locator('body').innerText()).includes(`${go}, Ghana`), `Near you: a tap goes there with them (${go})`)

    // The planner says the same drive, and forgetting forgets both
    await pp.goto(`${base}/plan/romantic-weekend`, { waitUntil: 'networkidle' })
    await settled()
    const drive = (await pp.locator('.travel').first().innerText()).trim()
    const accra = await v1('accra')
    expect(accra.some(s => drive.toLowerCase().startsWith(words(s.travel.minutes))) && /^about 1 h [34]0/i.test(drive), `Planner: the drive from Accra is the time said everywhere else (${drive})`)
    await pp.goto(`${base}/`, { waitUntil: 'networkidle' })
    await settled()
    await chip.tap()
    await road.waitFor({ timeout: 8000 })
    await settled()
    await road.getByRole('button', { name: 'Forget my place' }).tap()
    await settled()
    expect(await kept('senchi:near-to') === null && await kept('senchi:near-from') === null && (await pp.locator('#exp-heading').innerText()).trim() === 'Near you' && (await chip.innerText()).trim() === 'Where are you starting from?', 'Where to: Forget my place forgets both')

    // Nothing said, typed or tapped about a place left the phone. A page with a town in its own address wasn't opened
    const out = asked.filter(a => /akosombo|kumasi|tema\b|senchi:near|6\.296|-1\.62|0\.051/i.test(a.sent) || !(a.url.startsWith(base) || /^(data|blob):/.test(a.url) || /unsplash|exchangerate/.test(a.url)))
    expect(asked.length > 50 && out.length === 0, `Where to: no request had where they are going or starting (${asked.length} requests${out.length ? `: ${out.slice(0, 4).map(o => o.sent.slice(0, 160)).join(' ')}` : ''})`)
    await trip.close()
  }

  // One slide-up sheet, two uses (#827, D351, D352): on a phone, by touch
  {
    const touch = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    await touch.route(/images\.unsplash\.com/, r => r.abort())
    // A stand-in for the browser's speech-to-text, which a script can't speak to: it hears what the check says next
    await touch.addInitScript(() => {
      window.SpeechRecognition = class { start() { setTimeout(() => { this.onresult?.({ results: [[{ transcript: window.__say ?? '' }]] }); this.onend?.() }, 50) } stop() {} }
    })
    const ph = await touch.newPage()
    ph.on('pageerror', e => errors.push(e.message))
    const phoneScripts = []
    ph.on('response', (r) => { if (/\.js(\?|$)/.test(r.url()) && r.url().startsWith(base)) phoneScripts.push(r.url()) })
    const holding = async (urls, what) => (await Promise.all([...new Set(urls)].map(async u => (await (await fetch(u)).text()).includes(what) ? u : null))).filter(Boolean)
    const sheet = ph.locator('dialog.slide-sheet')
    const settled = () => ph.waitForTimeout(500)

    // Tell me
    await ph.goto(`${base}/`, { waitUntil: 'networkidle' })
    const loaded = phoneScripts.length
    expect((await holding(phoneScripts, 'slide-sheet')).length === 0, `Tell me: none of the ${loaded} scripts the home page loads holds the sheet's code`)
    await ph.locator('#tell-me').scrollIntoViewIfNeeded()
    const wasAt = await ph.evaluate(() => scrollY)
    await ph.locator('#tell-me').fill('A quiet weekend for two in March')
    await ph.keyboard.press('Enter')
    await sheet.waitFor({ timeout: 8000 }).catch(() => {})
    await settled()
    expect(await sheet.count() === 1 && await ph.locator('#tell-again').inputValue() === 'A quiet weekend for two in March', 'Tell me: Enter opens the sheet over the page, with the words in it')
    expect(await sheet.evaluate(e => e.matches(':modal') && e.getAttribute('aria-modal') === 'true' && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent.trim().length > 0), 'Tell me: a modal sheet, named by the reply')
    await axeOn(ph, 'Tell me, sheet open')
    const tiles = await sheet.locator('[data-tile]').evaluateAll(els => els.map(e => ({ tile: e.dataset.tile, href: e.getAttribute('href'), left: Math.round(e.getBoundingClientRect().left), right: Math.round(e.getBoundingClientRect().right) })))
    expect(tiles.length >= 3 && tiles.every(t => t.left >= 0 && t.right <= 390), `Tell me: every answer is on the screen, none off to the side (${tiles.map(t => t.tile).join(', ')})`)
    {
      const open = await (await fetch(`${base}/api/themes`)).json()
      const wrong = tiles.filter(t => open.some(o => o.slug === t.tile)).filter(t => open.find(o => o.slug === t.tile).status === 'bookable' ? !t.href.startsWith(`/plan/${t.tile === 'stay-by-the-volta' ? 'stay-at-senchi' : t.tile}?chat=1&said=A%20quiet`) : t.href !== `/${t.tile}`)
      expect(wrong.length === 0 && tiles.find(t => t.tile === 'own')?.href.startsWith('/plan?mood='), `Tell me: a tile goes to the planner with the words, one coming soon to its page${wrong.length ? ` (${JSON.stringify(wrong)})` : ''}`)
    }
    // Focus stays in the sheet, whichever way Tab goes
    let outside = 0
    for (let i = 0; i < 24; i++) {
      await ph.keyboard.press(i < 12 ? 'Tab' : 'Shift+Tab')
      if (await ph.evaluate(() => document.activeElement !== document.body && !document.activeElement.closest('dialog.slide-sheet'))) outside++
    }
    expect(outside === 0, `Tell me: Tab never reaches the page behind (${outside} times)`)
    await ph.locator('#tell-again').fill('Something different for my mum\'s retirement')
    await ph.keyboard.press('Enter')
    await settled()
    expect((await sheet.locator('[data-tile]').evaluateAll(els => els.map(e => e.dataset.tile))).slice(0, 2).join() === 'celebrating,escaping', 'Tell me: other words, another answer: nothing fits, so a celebration or a getaway')
    await axeOn(ph, 'Tell me, nothing fits')
    await ph.keyboard.press('Escape')
    // The sheet slides away before it closes: wait for that, not for a fixed time (#1032, #980)
    await ph.waitForFunction(y => !document.querySelector('dialog.slide-sheet') && document.activeElement?.id === 'tell-me' && scrollY === y && location.pathname === '/', wasAt, { timeout: 8000 }).catch(() => {})
    const after = await ph.evaluate(() => ({ sheets: document.querySelectorAll('dialog.slide-sheet').length, focus: document.activeElement?.id || document.activeElement?.tagName, y: scrollY, path: location.pathname }))
    expect(after.sheets === 0 && after.focus === 'tell-me' && after.y === wasAt && after.path === '/', `Tell me: Escape closes it, back in the box, the page where it was (${JSON.stringify(after)}, was at ${wasAt})`)
    // The mic: what was heard opens the sheet too
    await ph.locator('#tell-me').fill('')
    await ph.evaluate(() => { window.__say = 'a birthday for my wife' })
    await ph.getByRole('button', { name: 'Say it instead of typing' }).first().tap()
    await sheet.waitFor({ timeout: 8000 }).catch(() => {})
    await settled()
    expect(await sheet.count() === 1 && await ph.locator('#tell-again').inputValue() === 'a birthday for my wife', 'Tell me: said into the mic, the sheet opens with what was heard')
    // The handle: a short pull springs back, a long one closes
    const pull = async (by) => {
      const g = await sheet.locator('.sheet-grab').boundingBox()
      await ph.mouse.move(g.x + 20, g.y + 3)
      await ph.mouse.down()
      for (let i = 1; i <= 8; i++) { await ph.mouse.move(g.x + 20, g.y + 3 + by * i / 8); await ph.waitForTimeout(40) }
      await ph.mouse.up()
      await settled()
    }
    await pull(40)
    expect(await sheet.count() === 1 && Math.abs((await sheet.boundingBox()).y + (await sheet.boundingBox()).height - 844) < 2, 'Tell me: a short pull on the handle springs back')
    await pull(260)
    expect(await sheet.count() === 0, 'Tell me: pulling the handle down closes it')
    // A day that was understood goes with them (#1270), on a phone with no plan yet
    {
      const fresh = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
      await fresh.route(/images\.unsplash\.com/, r => r.abort())
      const q = await fresh.newPage()
      q.on('pageerror', e => errors.push(e.message))
      await q.goto(`${base}/`, { waitUntil: 'networkidle' })
      await q.locator('#tell-me').fill('A quiet weekend for two in March')
      await q.keyboard.press('Enter')
      await q.locator('[data-tile="romantic-weekend"]').click()
      const date = q.locator('[aria-label="Choose the date"]')
      await q.getByText('A quiet weekend for two in March').first().waitFor({ timeout: 8000 }).catch(() => {})
      await q.waitForFunction(() => document.querySelector('[aria-label="Choose the date"]')?.value.slice(5, 7) === '03', null, { timeout: 8000 }).catch(() => {})
      const day = await date.inputValue()
      expect(day.slice(5, 7) === '03' && new Date(day).getUTCDay() === 5 && await q.getByText('Which day?').count() === 0, `Tell me: a weekend in March goes with the words, and the day isn't asked again (${day})`)
      await fresh.close()
    }
    {
      const words = 'Something romantic for two'
      await ph.locator('#tell-me').fill(words)
      await ph.keyboard.press('Enter')
      await sheet.waitFor({ timeout: 8000 }).catch(() => {})
      await settled()
      await sheet.locator('[data-tile="romantic-weekend"]').tap()
      await ph.waitForURL(/\/plan\/romantic-weekend/, { timeout: 8000 }).catch(() => {})
      await ph.getByText(words).first().waitFor({ timeout: 8000 }).catch(() => {})
      await settled()
      expect(await ph.getByText(words).count() > 0 && await ph.getByText('Which day?').count() > 0, 'Tell me: the first tile hands over to the planner, which has the words and asks which day')
    }
    {
      // The ticket stands alone: the day so far sits clear of it, in an outline and not the ticket's own colour
      const look = await ph.evaluate(() => {
        const [t, d] = [document.querySelector('.pass'), document.querySelector('.pass-tail')]
        return t && d && { gap: Math.round(d.getBoundingClientRect().top - t.getBoundingClientRect().bottom), fill: getComputedStyle(d).backgroundColor, line: getComputedStyle(d).borderTopStyle, rows: [...d.children].map(e => getComputedStyle(e).backgroundColor) }
      })
      const clear = c => c === 'rgba(0, 0, 0, 0)'
      expect(look && look.gap >= 6 && clear(look.fill) && look.line === 'solid' && look.rows.every(clear), `Planner: the ticket stands clear of the day under it (${JSON.stringify(look)})`)
    }
    // The same sheet on an occasion's page, without that occasion among the answers
    await ph.goto(`${base}/romantic-weekend`, { waitUntil: 'networkidle' })
    await ph.getByRole('button', { name: 'Tell me in your own words' }).tap()
    await ph.locator('#tell-me-here').fill('A quiet weekend for two in March')
    await ph.keyboard.press('Enter')
    await sheet.waitFor({ timeout: 8000 }).catch(() => {})
    await settled()
    expect(await sheet.count() === 1 && await sheet.locator('[data-tile="romantic-weekend"]').count() === 0 && await sheet.locator('[data-tile]').count() > 1, 'Occasion page: the same sheet, leaving that occasion out')
    await axeOn(ph, 'Occasion page, sheet open')

    // When and who, on the Stays door. One night is made taken on its way to the page: which nights are is the server's, proven in room-inventory-check
    const gone = days(16)
    await touch.route(/\/api\/stays\/nights\?/, async (r) => {
      const res = await r.fetch()
      const body = await res.json()
      await r.fulfill({ response: res, json: { ...body, nights: body.nights.map(n => n.date === gone ? { date: n.date, free: false, pricePesewas: null, why: 'taken', minNights: 1 } : n) } })
    })
    phoneScripts.length = 0
    await ph.goto(`${base}/stays`, { waitUntil: 'networkidle' })
    expect((await holding(phoneScripts, 'data-pick-dates')).length === 0, `Stays door: none of the ${phoneScripts.length} scripts the page loads holds the sheet's code`)
    const line = ph.locator('[data-when-who]')
    expect(await line.count() === 1 && await ph.locator('input[type="date"]').count() === 0, 'Stays door: one line says when and who, and no date field or stepper is on the page')
    await line.tap()
    await sheet.waitFor({ timeout: 8000 }).catch(() => {})
    await settled()
    const summary = async () => (await sheet.locator('[data-summary]').innerText()).replace(/\s+/g, ' ').trim()
    const priced = () => ph.waitForFunction(() => !/checking/i.test(document.querySelector('[data-summary]')?.textContent ?? 'checking') && !/Checking/.test(document.querySelector('.answers')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => {})
    await priced()
    const quick = await sheet.locator('.answer').evaluateAll(els => els.map(e => ({ range: e.dataset.range, words: e.innerText.replace(/\s+/g, ' ').trim(), on: e.getAttribute('aria-pressed') === 'true' })))
    expect(quick.length >= 4 && quick.filter(q => q.on).length === 1, `Stays door: quick answers, one chosen (${quick.map(q => q.words).join(' | ')})`)
    {
      // Each price is what the door lists as its lowest for those nights
      const wrong = []
      for (const q of quick) {
        const [date, nights] = q.range.split(':')
        const { stays } = await (await fetch(`${base}/api/stays?date=${date}&nights=${nights}&guests=2`)).json()
        const low = Math.min(...stays.filter(s => ['open', 'on_request'].includes(s.availability) && s.amountPesewas != null).map(s => s.amountPesewas))
        const says = Number.isFinite(low) ? `from GH₵${(low / 100).toLocaleString('en-GB')}` : null
        if (says && !q.words.includes(says)) wrong.push(`${q.range}: "${q.words}", the list says ${says}`)
      }
      expect(wrong.length === 0, `Stays door: each quick answer's price is the lowest in the list for those nights${wrong.length ? ` (${wrong.join('; ')})` : ''}`)
    }
    await axeOn(ph, 'Stays door, sheet open')
    await sheet.locator('[data-pick-dates]').tap()
    await ph.waitForFunction(() => document.querySelectorAll('.day .price:not(:empty)').length > 20, null, { timeout: 8000 }).catch(() => {})
    const day = d => sheet.locator(`[data-day="${d}"]`)
    const today = days(0)
    expect(await day(today).getAttribute('aria-disabled') === null && /GH₵/.test(await day(today).innerText()), 'Stays door: today can be picked, with its price (#858, D350)')
    await axeOn(ph, 'Stays door, calendar open')
    await day(days(9)).tap()
    expect(/leaving…/.test(await summary()) && await sheet.locator('.use').getAttribute('aria-disabled') === 'true', `Stays door: the first tap is the day you arrive ("${await summary()}")`)
    await day(days(12)).tap()
    await priced()
    expect(/3 nights · 2 guests · from GH₵/.test(await summary()), `Stays door: the second is the day you leave, and the nights follow ("${await summary()}")`)
    const kept = await summary()
    await day(gone).tap()
    expect(/is taken\. The nearest free nights are/.test(await sheet.locator('.note').innerText()) && await summary() === kept, `Stays door: a taken night says so and changes nothing ("${await sheet.locator('.note').innerText()}")`)
    await sheet.locator('#ww-say').fill('two nights from Friday for four of us, two children and a cot')
    await ph.keyboard.press('Enter')
    await priced()
    expect(/2 nights · 2 adults, 2 children and a cot/.test(await summary()) && /^Fri /.test(await summary()), `Stays door: said in words, the sheet is filled ("${await summary()}")`)
    await sheet.locator('.use').tap()
    await settled()
    expect(await sheet.count() === 0 && /2 adults, 2 children and a cot/.test(await line.innerText()) && /guests=4/.test(ph.url()) && /children=2/.test(ph.url()), `Stays door: Show stays puts it on the page and in the address (${new URL(ph.url()).search})`)
    const chosen = await line.innerText()
    await line.tap()
    await sheet.waitFor({ timeout: 8000 }).catch(() => {})
    await settled()
    // One that isn't chosen, whatever the day of the week
    const before = await summary()
    await sheet.locator('.answer[aria-pressed="false"]').last().tap()
    expect(await summary() !== before, 'Stays door: another answer changes what the sheet says')
    await sheet.getByRole('button', { name: 'Close' }).tap()
    await settled()
    expect(await sheet.count() === 0 && await line.innerText() === chosen, 'Stays door: Close changes nothing')
    await ph.reload({ waitUntil: 'networkidle' })
    expect(await line.innerText() === chosen, 'Stays door: a reload keeps it')
    // A day far off, said before the calendar was opened, is there when it opens
    await line.tap()
    await sheet.waitFor({ timeout: 8000 }).catch(() => {})
    const far = days(200)
    await sheet.locator('#ww-say').fill(`two nights from ${new Date(`${far}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`)
    await ph.keyboard.press('Enter')
    await sheet.locator('[data-pick-dates]').tap()
    await settled()
    expect(await day(far).count() === 1 && await day(far).evaluate(e => { const c = e.closest('.cal-box').getBoundingClientRect(); const r = e.getBoundingClientRect(); return r.top >= c.top && r.bottom <= c.bottom }), 'Stays door: the calendar opens on the day said, however far off')
    // More people than the sheet takes, said in words: it says so and changes nothing
    const was = await summary()
    await sheet.locator('#ww-say').fill('10 adults and 3 kids')
    await ph.keyboard.press('Enter')
    expect(/up to 10 of you/.test(await sheet.locator('.note').innerText()) && await summary() === was, 'Stays door: too many said in words is refused, not cut down')

    // Tell me on a day already started: that day opens, with the words' number on it, and says so (#827, D351)
    await ph.goto(`${base}/`, { waitUntil: 'networkidle' })
    await ph.evaluate(d => new Promise((done, fail) => {
      const r = indexedDB.open('senchi-planner', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('plans')
      r.onerror = fail
      r.onsuccess = () => {
        const t = r.result.transaction('plans', 'readwrite')
        t.objectStore('plans').put({ theme: 'lake-day-out', date: d, guests: 3, stops: [{ product: 'afrikiko-riverside-lunch', label: 'Riverside lunch' }], savedAt: new Date().toISOString() }, 'lake-day-out')
        t.oncomplete = done
      }
    }), days(40))
    await ph.locator('#tell-me').fill('a boat day for eight')
    await ph.keyboard.press('Enter')
    await sheet.locator('[data-tile="lake-day-out"]').tap()
    await ph.getByText('You told me "a boat day for eight".').first().waitFor({ timeout: 8000 }).catch(() => {})
    expect(await ph.getByText('and 8 of you').count() > 0, 'Tell me: a day already started is kept, takes the words\' number, and says so')

    // An Enter before the page woke up is answered once it has; words still being typed are left alone
    for (const [sent, words] of [[true, 'a birthday for my wife'], [false, 'a birth']]) {
      // A visitor of its own, with no app worker to hand over scripts the gate holds back
      const fresh = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
      const early = await fresh.newPage()
      let go
      const gate = new Promise((r) => { go = r })
      await early.route(/_nuxt\/.*\.js/, async (r) => {
        await gate
        await r.continue()
      })
      await early.goto(`${base}/`, { waitUntil: 'commit' })
      await early.locator('#tell-me').click()
      await early.keyboard.type(words)
      const asleep = await early.evaluate(() => !document.querySelector('#__nuxt')?.__vue_app__)
      if (sent) await early.keyboard.press('Enter')
      go()
      if (sent) await early.locator('#tell-reply').waitFor({ timeout: 8000 }).catch(() => {})
      else await early.waitForTimeout(2500)
      expect(await early.locator('#tell-reply').count() === (sent ? 1 : 0) && await asleep && await early.locator('#tell-me').inputValue() === words, sent ? 'Tell me: an Enter before the page woke up isn\'t lost' : 'Tell me: words still being typed then stay, and nothing opens')
      await fresh.close()
    }
    await touch.close()
  }

  // The sheet on a laptop, by keyboard: the arrows move through the days, and a tap on the page behind closes it
  {
    await page.goto(`${base}/stays`, { waitUntil: 'networkidle' })
    const sheet = page.locator('dialog.slide-sheet')
    await page.locator('[data-when-who]').focus()
    await page.keyboard.press('Enter')
    await sheet.waitFor({ timeout: 8000 }).catch(() => {})
    await page.locator('[data-pick-dates]').click()
    await page.waitForFunction(() => document.querySelectorAll('.day .price:not(:empty)').length > 20, null, { timeout: 8000 }).catch(() => {})
    const at = () => page.evaluate(() => document.activeElement?.dataset.day)
    await sheet.locator('.day[tabindex="0"]').focus()
    const from = await at()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowRight')
    const to = await at()
    expect(await sheet.locator('.day[tabindex="0"]').count() === 1 && (Date.parse(to) - Date.parse(from)) / 86_400_000 === 8, `Stays door, laptop: the arrows move a week and a day (${from} to ${to})`)
    await page.mouse.click(5, 5)
    await page.waitForTimeout(500)
    expect(await sheet.count() === 0 && await page.evaluate(() => document.activeElement?.hasAttribute('data-when-who')), 'Stays door, laptop: a tap on the page behind closes it, and focus goes back to the line')
  }

  // Children, and stays for adults only (#866, D375): left out and said, on the door, a stay's page and the planner. F2 and F3 are for couples in the seeds
  {
    const kids = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
    await kids.route(/images\.unsplash\.com/, r => r.abort())
    const p = await kids.newPage()
    p.on('pageerror', e => errors.push(e.message))
    const at = `date=${days(44)}&nights=1&guests=2`
    const list = (await (await fetch(`${base}/api/stays?${at}`)).json()).stays
    const adults = list.filter(s => s.adultsOnly).map(s => s.slug)
    expect(adults.includes('senchi-f2') && list.some(s => !s.adultsOnly), `Stays: the list says which are for adults only (${adults.join(', ')})`)
    const cards = async () => {
      await p.locator('ul.stay-grid:not([aria-hidden]) .card-link').first().waitFor({ timeout: 8000 }).catch(() => {})
      const all = p.getByRole('button', { name: /^Show all/ })
      await all.click({ timeout: 1500 }).catch(() => {})
      await all.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
      return p.locator('ul.stay-grid:not([aria-hidden]) .card-link').evaluateAll(els => els.map(e => new URL(e.href).pathname.split('/').at(-1)))
    }
    await p.goto(`${base}/stays?${at}`, { waitUntil: 'networkidle' })
    const two = await cards()
    await p.goto(`${base}/stays?${at}&children=1`, { waitUntil: 'networkidle' })
    const family = await cards()
    const said = await p.locator('[data-left-out]').innerText().catch(() => '')
    expect(adults.every(s => two.includes(s)) && family.length > 0 && !family.some(s => adults.includes(s)) && family.length + adults.length === two.length && said === (adults.length > 1 ? `I've left out ${adults.length} stays: they're for adults only.` : `I've left out ${list.find(s => s.adultsOnly).name}: it's for adults only.`), `Stays door: with a child coming, only the stays for adults only are left out, and it says so (${two.length} to ${family.length}: "${said}")`)
    // The calendar's price is one of the stays that are left
    await p.locator('[data-when-who]').click()
    await p.locator('dialog.slide-sheet').waitFor({ timeout: 8000 }).catch(() => {})
    await p.locator('[data-pick-dates]').click()
    await p.waitForFunction(() => document.querySelectorAll('.day .price:not(:empty)').length > 20, null, { timeout: 8000 }).catch(() => {})
    const low = Math.min(...list.filter(s => !s.adultsOnly && ['open', 'on_request'].includes(s.availability) && s.amountPesewas != null).map(s => s.amountPesewas))
    const cell = (await p.locator(`[data-day="${days(44)}"] .price`).textContent()).trim()
    expect(cell === Math.round(low / 100).toLocaleString('en-GB'), `Stays door: the calendar's price is the lowest of the stays that take children (${cell})`)
    await p.keyboard.press('Escape')
    // F2's own page
    await p.goto(`${base}/stays/senchi-f2?${at}&children=1`, { waitUntil: 'networkidle' })
    const why = await p.locator('[data-adults-only]').innerText().catch(() => '')
    const on = await p.getByRole('link', { name: 'See stays that take children' }).getAttribute('href').catch(() => '')
    expect(/is for adults only, so it can't take your child\.$/.test(why) && /children=1/.test(on ?? '') && await p.getByRole('link', { name: 'Book this stay' }).count() === 0, `Stay page (F2): says why it can't take a child, with a way on and no Book ("${why}")`)
    await axeOn(p, 'Stay page (F2), with a child')
    // Asked for in its own sheet: the way on is a tap away, not a dead end; a cot alone is a baby
    await p.goto(`${base}/stays/senchi-f2?${at.replace(/guests=\d+/, 'guests=2')}&cot=1`, { waitUntil: 'networkidle' })
    const baby = await p.locator('[data-adults-only]').innerText().catch(() => '')
    await p.locator('[data-when-who]').click()
    await p.locator('dialog.slide-sheet').waitFor({ timeout: 8000 }).catch(() => {})
    await p.waitForFunction(() => /for adults only/.test(document.querySelector('[data-summary]')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => {})
    expect(/can't take a baby\.$/.test(baby) && await p.locator('dialog.slide-sheet .use:not([aria-disabled])').count() === 1, `Stay page (F2), a cot and no children said: for adults only too, and its sheet can be used ("${baby}")`)
    await p.keyboard.press('Escape')
    // A cot: a stay that has said none, one that has some, one that hasn't said
    for (const [slug, words] of [['test-hilltop-chalet', 'There\'s no cot here, so bring your own.'], ['test-lakeside-family-room', 'It has a cot. I\'ll ask your host to put it in your room.'], ['senchi-f1', '']]) {
      let got = null
      // Any night it is open: which are is its own schedule
      for (let d = 40; d < 54; d++) {
        const s = (await (await fetch(`${base}/api/stays?date=${days(d)}&nights=1&guests=2`)).json()).stays.find(x => x.slug === slug)
        if (!['open', 'on_request'].includes(s?.availability)) continue
        await p.goto(`${base}/stays/${slug}?date=${days(d)}&nights=1&guests=2&cot=1`, { waitUntil: 'networkidle' })
        await p.getByRole('link', { name: 'Book this stay' }).waitFor({ timeout: 8000 }).catch(() => {})
        // Only a page that has drawn its booking box says anything by saying nothing
        if (await p.getByRole('link', { name: 'Book this stay' }).count()) got = await p.locator('[data-cot]').count() ? await p.locator('[data-cot]').innerText() : ''
        break
      }
      expect(got === words, `Stay page (${slug}), a cot asked for: "${got}"`)
    }
    // The planner, sent there with a child and F2: another stay, and why; the wish taken off, nothing is left out
    await p.goto(`${base}/plan/stay-at-senchi?stay=senchi-f2&${at}&children=1`, { waitUntil: 'networkidle' })
    await p.waitForFunction(() => /for adults only/.test(document.querySelector('.dock')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => {})
    const reply = (await p.locator('.dock').innerText()).split('\n').find(l => /adults only/.test(l)) ?? ''
    expect(/^F2.* is for adults only, so I picked (?!F2|F3)/.test(reply), `Planner: F2 with a child coming gives way, and it says why ("${reply}")`)
    const offered = p.waitForResponse(r => /\/api\/stays\/suggest\?/.test(r.url()) && !/children=/.test(r.url()), { timeout: 8000 }).then(r => r.json(), () => null)
    await p.getByRole('button', { name: 'Remove: Travelling with 1 child' }).click({ timeout: 4000 }).catch(() => {})
    const again = await offered
    expect(!!again?.options.some(o => o.key === 'senchi-f2'), 'Planner: with the wish for the child taken off, F2 is offered again')
    // Children said in the planner's own words are counted, and leave out the same stays (#957, D408): in the talk bar, to Tell me and in the chat
    const people = () => p.locator('.stub-value').nth(1).innerText()
    const wanted = () => p.locator('button[aria-label^="Remove: "]').evaluateAll(els => els.map(e => e.getAttribute('aria-label').slice(8)))
    await p.goto(`${base}/plan/stay-at-senchi?stay=senchi-f2&${at}`, { waitUntil: 'networkidle' })
    const asks = p.waitForResponse(r => /\/api\/stays\/suggest\?/.test(r.url()) && /children=2/.test(r.url()), { timeout: 8000 }).then(r => r.json(), () => null)
    await p.locator('#plan-talk').fill('2 adults and 2 children')
    await p.locator('#plan-talk').press('Enter')
    const heard = await asks
    await p.waitForFunction(() => /for adults only/.test(document.querySelector('.dock')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => {})
    expect(await people() === '4' && (await wanted()).join() === 'Travelling with 2 children', `Planner: "2 adults and 2 children" in the talk bar is 4 people, 2 of them children (${await people()}; ${(await wanted()).join()})`)
    expect(heard?.options.length > 0 && !heard.options.some(o => adults.includes(o.key)) && !/F2|F3/.test(await p.locator('main').innerText().then(t => t.replace(/F2[^.]*is for adults only[^.]*\./, ''))), `Planner: and F2 gives way to a stay that takes them (${heard?.options.map(o => o.key).join()})`)
    await p.locator('#plan-talk').fill('make it 6 people')
    await p.locator('#plan-talk').press('Enter')
    await p.waitForFunction(() => /4 adults, 2 children/.test(document.querySelector('.dock')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => {})
    expect(await people() === '6' && /Done: 4 adults, 2 children/.test(await p.locator('.dock').innerText()), 'Planner: a new number of people keeps the children, and says who I counted')
    const fresh = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
    const c = await fresh.newPage()
    c.on('pageerror', e => errors.push(e.message))
    await c.goto(`${base}/plan/lake-day-out?chat=1&said=${encodeURIComponent('a boat day for 2 adults and 3 kids')}`, { waitUntil: 'networkidle' })
    expect(await c.locator('.stub-value').nth(1).innerText() === '5' && await c.getByText('Got it: 2 adults, 3 children.').count() > 0 && await c.getByText('How many of you?').count() === 0, 'Tell me: children in the words are counted and said, and how many isn\'t asked again')
    await fresh.close()
    // The same words on a day already started: its two people, and the children once (the fresh review of #957)
    const begun = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
    const s2 = await begun.newPage()
    await s2.goto(`${base}/privacy`, { waitUntil: 'networkidle' })
    await s2.evaluate(d => new Promise((done, fail) => {
      const r = indexedDB.open('senchi-planner', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('plans')
      r.onerror = fail
      r.onsuccess = () => {
        const t = r.result.transaction('plans', 'readwrite')
        t.objectStore('plans').put({ theme: 'lake-day-out', date: d, guests: 2, stops: [{ product: 'afrikiko-riverside-lunch', label: 'Riverside lunch' }], savedAt: new Date().toISOString() }, 'lake-day-out')
        t.oncomplete = done
      }
    }), days(40))
    await s2.goto(`${base}/plan/lake-day-out?chat=1&said=${encodeURIComponent('a boat day with three kids')}`, { waitUntil: 'networkidle' })
    await s2.getByText('This is the day you already started').first().waitFor({ timeout: 8000 }).catch(() => {})
    expect(await s2.locator('.stub-value').nth(1).innerText() === '5' && await s2.getByText(/and 2 adults, 3 children/).count() > 0, `Tell me: children said on a day already started join its two people (${await s2.locator('.stub-value').nth(1).innerText()})`)
    await begun.close()
    const late = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
    const l = await late.newPage()
    l.on('pageerror', e => errors.push(e.message))
    await l.goto(`${base}/plan/lake-day-out?chat=1&said=${encodeURIComponent('a boat day on 13 March')}`, { waitUntil: 'networkidle' })
    const says = async (t, answer) => {
      await l.locator('#plan-talk').fill(t)
      await l.locator('#plan-talk').press('Enter')
      return await l.getByText(answer).first().waitFor({ timeout: 8000 }).then(() => 1, () => 0)
    }
    const again2 = await says('three kids', 'And how many of you in all?')
    await says('5 of us', /What should the day have\?|Anything to add\?/)
    expect(again2 === 1 && !/family room/i.test(await l.locator('main').innerText()) && await l.locator('.stub-value').nth(1).innerText() === '5' && await l.getByText('What should the day have?').or(l.getByText('Anything to add?')).count() > 0, 'Planner\'s chat: children alone don\'t answer how many; the number that follows is everyone')
    await late.close()
    // Planned together, what they asked the host for goes with the plan (#868, D377): sent as the plan is shared (answered here; group-check proves the server)
    let shared = null
    await p.route(/\/api\/groups\/codes$/, r => r.fulfill({ json: { sent: false, why: 'not_ghana' } }))
    await p.route(/\/api\/groups$/, async (r) => {
      shared = r.request().postDataJSON()
      await r.fulfill({ status: 500, json: { statusCode: 500, statusMessage: 'Not in this check' } })
    })
    await p.goto(`${base}/plan/stay-at-senchi?stay=test-weekend-cabin&${at}&children=1&cot=1`, { waitUntil: 'networkidle' })
    await p.getByRole('button', { name: 'Plan it together' }).click()
    await p.locator('dialog.g-sheet').waitFor({ timeout: 8000 }).catch(() => {})
    await p.getByLabel('First name').fill('Ama')
    await p.getByLabel('Phone number').fill('+44 7700 900300')
    await p.locator('dialog.g-sheet button[type=submit]').click()
    await p.waitForFunction(() => document.querySelector('dialog.g-sheet [role=alert]'), null, { timeout: 8000 }).catch(() => {})
    const asked = (shared?.wishes ?? []).map(w => w.text).join(', ')
    expect(/Travelling with 1 child/.test(asked) && /A cot, please/.test(asked), `Planner: a cot and the child asked for go with a plan that is shared ("${asked}")`)
    await kids.close()
  }

  // No one stay fits, but rooms of one place do together (#867, D376): the sheet names them, and the door has a way on.
  // The answers are made here (the seeds have a room that takes any number); the server's own are proven in room-inventory-check
  {
    const five = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
    await five.route(/images\.unsplash\.com/, r => r.abort())
    const pair = [{ slug: 'senchi-f5a', name: 'F5a, the garden studio', rooms: 1 }, { slug: 'senchi-f5b', name: 'F5b, the deck studio', rooms: 1 }]
    await five.route(/\/api\/stays\/nights\?/, async (r) => {
      const res = await r.fetch()
      const body = await res.json()
      await r.fulfill({ response: res, json: { ...body, ranges: body.ranges.map(x => ({ date: x.date, nights: x.nights, free: true, pricePesewas: 123400, rooms: 2, sleeps: 6, together: pair })) } })
    })
    await five.route(/\/api\/stays\?/, async (r) => {
      const res = await r.fetch()
      const body = await res.json()
      await r.fulfill({ response: res, json: { ...body, together: { rooms: pair, amountPesewas: 123400, sleeps: 6 }, stays: body.stays.map(s => ({ ...s, availability: 'full', tooSmall: true, sleepsUpTo: 2 })) } })
    })
    // The planner's suggestions are the server's, with this pair last and the other way round: it is still the guest's own
    await five.route(/\/api\/stays\/suggest\?/, async (r) => {
      const res = await r.fetch()
      const body = await res.json()
      const own = body.options.find(o => o.key === 'senchi-f5a+senchi-f5b')
      await r.fulfill({ response: res, json: { ...body, options: [...body.options.filter(o => o !== own), ...(own ? [{ ...own, key: 'senchi-f5b+senchi-f5a', picks: [...own.picks].reverse() }] : [])] } })
    })
    const p = await five.newPage()
    p.on('pageerror', e => errors.push(e.message))
    await p.goto(`${base}/stays?date=${days(43)}&nights=2&guests=5`, { waitUntil: 'networkidle' })
    const panel = p.locator('[data-together]')
    await panel.waitFor({ timeout: 8000 }).catch(() => {})
    const words = (await panel.innerText().catch(() => '')).replace(/\s+/g, ' ')
    expect(/^No one stay is free for all 5 of you, but these are together F5a, the garden studio F5b, the deck studio GH₵1,234 for 2 nights\. They sleep 6\./.test(words), `Stays door: rooms put together are named with their price ("${words}")`)
    await axeOn(p, 'Stays door, rooms put together')
    await p.locator('[data-when-who]').click()
    await p.locator('dialog.slide-sheet').waitFor({ timeout: 8000 }).catch(() => {})
    await p.waitForFunction(() => /Sleeps/.test(document.querySelector('[data-summary]')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => {})
    expect(/Sleeps 6 · F5a, the garden studio \+ F5b, the deck studio/.test(await p.locator('[data-summary]').innerText()), 'Stays door: the sheet says the rooms its price is for')
    await p.keyboard.press('Escape')
    await p.locator('dialog.slide-sheet[open]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
    await panel.getByRole('link', { name: 'Plan a stay in these' }).click()
    await p.waitForURL(/\/plan\/stay-at-senchi/, { timeout: 8000 }).catch(() => {})
    // Settled: the suggestions are in, and each room has its share of the five
    await p.waitForFunction(() => [...document.querySelectorAll('.card')].filter(c => /, for \d/.test(c.textContent)).length === 2, null, { timeout: 10_000 }).catch(() => {})
    const cards = (await p.locator('.card').allInnerTexts()).map(c => c.replace(/\s+/g, ' '))
    const share = name => Number(cards.find(c => c.includes(name))?.match(/, for (\d)/)?.[1] ?? 0)
    expect(share('F5a') + share('F5b') === 5 && share('F5a') > 0 && share('F5b') > 0 && !/can't sleep/.test(await p.locator('.dock').innerText()), `Planner: both rooms stay in the plan, sharing the five (${share('F5a')} and ${share('F5b')})`)
    await five.close()
  }

  // A tab left open past midnight (#863): the day that has gone isn't offered, and the nights the guest had move on and say so.
  // Only the browser's clock is moved; the hour same-day bookings close is the server's, proven in booking-rules-check
  {
    const late = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
    await late.route(/images\.unsplash\.com/, r => r.abort())
    const open = async (path) => {
      const p = await late.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.clock.install({ time: new Date(`${days(0)}T23:58:00Z`) })
      await p.goto(`${base}${path}`, { waitUntil: 'networkidle' })
      return p
    }
    const [today, tomorrow] = [days(0), days(1)]
    const word = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })
    const some = (await (await fetch(`${base}/api/experiences`)).json()).find(x => x.kind === 'stay_night')
    expect(!!some, 'a published stay to open past midnight (#950 is only proven there)')
    for (const [what, path] of [['Stays door', `/stays?date=${today}&nights=2&guests=2`], ...(some ? [[`Stay page (${some.slug})`, `/stays/${some.slug}?date=${today}&nights=2&guests=2`]] : [])]) {
      const p = await open(path)
      const line = p.locator('[data-when-who]')
      const before = await line.innerText()
      await p.clock.runFor(4 * 60_000)
      await p.waitForFunction(t => document.querySelector('[data-when-who]')?.innerText.split('\n').some(l => l.startsWith(t)), word(tomorrow), { timeout: 5000 }).catch(() => {})
      // The address follows a moment after the words
      await p.waitForURL(u => u.searchParams.get('date') === tomorrow, { timeout: 5000 }).catch(() => {})
      // The place, where the door has one, is a line of its own above the days (D470)
      const daysOf = t => t.split('\n').find(l => /^[A-Z][a-z]{2} \d/.test(l)) ?? ''
      const [after, said] = [await line.innerText(), await p.locator('[data-day-gone]').innerText().catch(() => '')]
      expect(daysOf(before).startsWith(word(today)) && daysOf(after).startsWith(word(tomorrow)) && /2 nights/.test(after) && said === `${word(today)} can't be booked any more, so your nights now start on ${word(tomorrow)}.` && p.url().includes(`${path.split('?')[0]}?`) && p.url().includes(`date=${tomorrow}`), `${what}, open past midnight: the nights move on and it says so ("${daysOf(before)}" to "${daysOf(after)}"; "${said}")`)
      await line.click()
      await p.locator('dialog.slide-sheet').waitFor({ timeout: 8000 }).catch(() => {})
      if (!await p.locator('.day').count()) await p.locator('[data-pick-dates]').click()
      await p.locator(`[data-day="${tomorrow}"]:not([aria-disabled="true"])`).waitFor({ timeout: 8000 }).catch(() => {})
      expect(await p.locator(`[data-day="${tomorrow}"]:not([aria-disabled="true"])`).count() === 1 && await p.locator(`[data-day="${today}"][aria-disabled="true"]`).count() + (await p.locator(`[data-day="${today}"]`).count() ? 0 : 1) === 1, `${what}, open past midnight: the calendar no longer offers the day that has gone`)
      await p.close()
    }
    // A weekend nobody picked moves on without a word; a plan for the day that has gone moves to the next and says so
    const door = await open('/stays')
    await door.clock.runFor(4 * 60_000)
    expect(!(await door.locator('[data-day-gone]').innerText().catch(() => 'none')), 'Stays door, open past midnight with nothing picked: nothing to say')
    await door.close()
    const plan = await open(`/plan/lake-day-out?with=test-gorge-walk&date=${today}&guests=2`)
    await plan.clock.runFor(4 * 60_000)
    await plan.waitForFunction(d => document.querySelector('[aria-label="Choose the date"]')?.value === d, tomorrow, { timeout: 5000 }).catch(() => {})
    expect(await plan.locator('[aria-label="Choose the date"]').inputValue() === tomorrow && /can't be booked any more, so your day is now on/.test(await plan.locator('.dock').innerText()), `Planner, open past midnight: the day moves on and it says so (${await plan.locator('[aria-label="Choose the date"]').inputValue()})`)
    await late.close()
  }

  // Stays door cards (#259): the first row shows at once; the rest come on scroll or "Show all"
  {
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
    await phone.route(/images\.unsplash\.com/, r => r.abort())
    await phone.goto(`${base}/stays`, { waitUntil: 'networkidle' })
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
  const scripts = []
  page.on('response', (r) => { if (/\.js(\?|$)/.test(r.url()) && r.url().startsWith(base)) scripts.push(r.url()) })
  await page.goto(`${base}/plan/lake-day-out`, { waitUntil: 'networkidle' })
  await page.evaluate(() => { window.__pickers = [] })
  // The calendar's code (reka-ui's Calendar and the date library) is in no script the page loaded by itself (D52, D53)
  const withCalendar = async urls => (await Promise.all([...new Set(urls)].map(async u => (await (await fetch(u)).text()).includes('data-reka-calendar-cell-trigger') ? u : null))).filter(Boolean)
  const pageScripts = scripts.length
  expect((await withCalendar(scripts)).length === 0, `Planner: none of the ${pageScripts} scripts the page loads holds the calendar's code`)
  await page.locator('[aria-label="Choose the date"]').click()
  await dialog().waitFor({ timeout: 8000 }).catch(() => {})
  expect((await withCalendar(scripts.slice(pageScripts))).length === 1, 'Planner, laptop: the calendar\'s code arrives with the tap, in one script')
  await axeOn(page, 'Planner, laptop, calendar open')
  await page.keyboard.press('Escape')
  expect(await dialog().count() === 0 && await page.evaluate(() => document.activeElement?.getAttribute('aria-label')) === 'Choose the date', 'Planner, laptop: Escape closes it and returns to the field')
  await page.locator('[aria-label="Choose the date"]').click()
  await dialog().waitFor({ timeout: 8000 }).catch(() => {})
  await page.mouse.click(5, 5)
  expect(await dialog().count() === 0, 'Planner, laptop: a tap anywhere else closes it')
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

  // Scrolled to the very end, the footer's links are above the page's fixed bar and a tap lands on them (#841)
  const footerClear = async (on, what) => {
    await on.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
    // The room kept is the bar's own height, once it is measured
    await on.waitForFunction(() => Math.abs(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dock')) - document.querySelector('.dock')?.getBoundingClientRect().height) < 2, null, { timeout: 3000 }).catch(() => {})
    const m = await on.evaluate(() => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
      const links = [...document.querySelectorAll('footer nav a, footer nav button')].filter(e => e.offsetHeight)
      const under = links.filter((e) => { const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !hit || !e.contains(hit) })
      return { dock: Math.round(document.querySelector('.dock')?.getBoundingClientRect().top), last: Math.round(Math.max(...links.map(e => e.getBoundingClientRect().bottom))), links: links.length, under: under.map(e => e.textContent.trim()) }
    })
    expect(m.links >= 5 && m.under.length === 0 && m.last <= m.dock, `${what}: at the end of the page the footer's ${m.links} links (to ${m.last}) are above the bar (${m.dock})${m.under.length ? `; out of reach: ${m.under.join(', ')}` : ''}`)
  }
  // Every page with a fixed bar: the planner, keep or skip, and, when an earlier check kept one, a group's plan
  {
    const group = (existsSync('.group-page') ? readFileSync('.group-page', 'utf8').split(/\s+/) : []).filter(x => x.startsWith('/g/')).slice(0, 1)
    if (!group.length) console.log(process.env.CI ? 'FAIL no group page kept by the group check (.group-page)' : 'skip no .group-page: run scripts/group-check.mjs with KEEP_GROUP=1 to check a group\'s page')
    if (!group.length && process.env.CI) fails.push('no .group-page')
    for (const [width, height] of [[390, 844], [1280, 800]]) {
      const c = await browser.newContext({ viewport: { width, height } })
      await c.route(/images\.unsplash\.com/, r => r.abort())
      const p = await c.newPage()
      p.on('pageerror', e => errors.push(e.message))
      for (const path of ['/plan/lake-day-out', '/plan/lake-day-out/ideas', ...group]) {
        await p.goto(`${base}${path}`, { waitUntil: 'networkidle' })
        await footerClear(p, `${path.replace(/^\/g\/.*/, 'A group\'s plan')}, ${width} × ${height}`)
      }
      // A page with no bar keeps no room for one, after leaving one that has
      await p.locator('footer a[href="/help"]').click({ timeout: 5000 }).catch(() => p.goto(`${base}/help`))
      await p.waitForURL('**/help')
      const none = await p.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('footer')).paddingBottom) === 0, null, { timeout: 5000 }).then(() => true, () => false)
      expect(none, `Help, ${width} × ${height}: no room kept for a bar it hasn't got`)
      await c.close()
    }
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
    // Out of the chat, the page and the footer after it end above the dock too (#841)
    await p.locator('.chat .tile', { hasText: 'That\'s it' }).tap()
    await p.waitForTimeout(800)
    await footerClear(p, `Planner, 390 × ${height}, with a reply and a flight to add`)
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

  // A stay's page: the booking box's line opens the same sheet, on the calendar with that stay's own prices (#827)
  const list = await (await fetch(`${base}/api/experiences`)).json().catch(() => [])
  const stay = Array.isArray(list) ? list.find(p => p.kind === 'stay_night') : null
  if (stay) {
    const night = days(40)
    await page.goto(`${base}/stays/${stay.slug}?date=${night}&nights=2&guests=2`, { waitUntil: 'networkidle' })
    await page.locator('[data-when-who]').click()
    await page.waitForFunction(() => document.querySelectorAll('.day .price:not(:empty)').length > 20, null, { timeout: 8000 }).catch(() => {})
    const own = await (await fetch(`${base}/api/stays/nights?guests=2&stay=${stay.slug}&from=${night}&to=${night}`)).json()
    const cell = (await page.locator(`[data-day="${night}"] .price`).textContent()).trim()
    const n = own.nights[0]
    expect(cell === (n.free ? n.pricePesewas == null ? 'ask' : Math.round(n.pricePesewas / 100).toLocaleString('en-GB') : n.why), `Stay page (${stay.slug}): the calendar opens on the nights in the address, at that stay's own price (${cell})`)
    await axeOn(page, `Stay page (${stay.slug}), sheet open`)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(500)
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
  // The logo (#870, #917, D355, D385): with its pin, all in ink on a quiet occasion, and never read out. Its line
  // (#1117, D420) shows at every size when set: a quiet occasion has its own, or none, never the other one
  const logo = async (path) => {
    await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' })
    const link = page.locator('header [data-site-brand]')
    return { mark: await link.locator('svg.wm-mark path').evaluateAll(els => els.filter(e => e.getBoundingClientRect().width > 5).map(e => getComputedStyle(e).color)), ink: await link.locator('.wm-name').evaluate(e => getComputedStyle(e).color), name: (await link.locator('.wm-name').innerText()).replace(/\s+/g, ' ').trim(), tag: await link.locator('.wm-tag').evaluateAll(els => els.map(e => getComputedStyle(e).display === 'none' ? '' : getComputedStyle(e, '::after').content.replace(/^"|"$/g, '')).join('|')), says: (await link.ariaSnapshot()).match(/link "([^"]*)"/)?.[1] ?? '' }
  }
  const [home, funeral] = [await logo('/'), await logo('/funeral-weekend')]
  expect(home.mark.length === 2 && new Set([...home.mark, home.ink]).size === 3 && funeral.mark.length === 2 && funeral.mark.every(c => c === funeral.ink), `the logo has its pin and dot everywhere, all in ink on Funeral weekend and only there (got ${JSON.stringify({ home, funeral })})`)
  expect(home.name !== '' && home.says.startsWith(home.name) && funeral.says.startsWith(funeral.name), `the logo's link is read as the name on it: the drawing says nothing ("${home.says}")`)
  const [wantFun, wantQuiet] = [siteBrand().tagline, siteBrand().quietTagline]
  expect(home.tag === wantFun && funeral.tag === wantQuiet, `the line beside the name: "${wantFun}", and on Funeral weekend "${wantQuiet}" (got ${JSON.stringify([home.tag, funeral.tag])})`)
  const [lost, album] = [await logo('/no-such-page'), await logo('/g/abcdefghjkmn/memories')]
  expect(lost.name !== '' && album.name !== '' && lost.tag === '' && album.tag === '', `no line on a page that can't say whose trip it is: an error, an album not opened yet (got ${JSON.stringify([lost.tag, album.tag])})`)
  const read = (await (await page.request.get(`${base}/funeral-weekend`)).text()).replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ')
  expect(read.includes('Funeral weekend') && !(wantFun && read.includes(wantFun)), 'and Funeral weekend\'s text never says the other line')
  for (const width of [320, 360, 380, 390, 412, 480, 768, 1024]) {
    await page.setViewportSize({ width, height: 800 })
    const [small, smallQuiet] = [await logo('/'), await logo('/funeral-weekend')]
    const room = await page.evaluate(() => {
      const box = s => document.querySelector(`header ${s}`).getBoundingClientRect()
      const tag = box('.wm-tag'), name = box('.wm-name')
      const next = Math.min(...[...document.querySelector('header').querySelectorAll('a, button')].filter(e => !e.closest('[data-site-brand]')).map(e => e.getBoundingClientRect()).filter(r => r.width).map(r => r.left))
      return { beside: tag.left >= name.right && tag.top >= name.top && tag.bottom <= name.bottom, clear: Math.round(next - tag.right), whole: [...document.querySelectorAll('header .wm-line')].every(e => e.scrollWidth <= e.clientWidth + 1), wide: document.documentElement.scrollWidth <= innerWidth }
    })
    expect(small.tag === wantFun && smallQuiet.tag === wantQuiet && (!wantFun || (room.beside && room.clear >= 2)) && room.whole && room.wide, `at ${width}px the line is beside the whole name and clear of the next button (got ${JSON.stringify([small.tag, smallQuiet.tag, room])})`)
  }
  await page.setViewportSize({ width: 1280, height: 900 })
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

    // Midnight passes under the open Book sheet (#863): the sheet keeps its day, so trying again sends the same booking; the plan moves on as it closes
    {
      const late = await browser.newContext({ viewport: { width: 412, height: 915 }, serviceWorkers: 'block' })
      await late.addCookies(cookies)
      await late.route(/images\.unsplash\.com/, r => r.abort())
      const q = await late.newPage()
      q.on('pageerror', e => pageErrors.push(String(e.message).split('\n')[0]))
      await q.clock.install({ time: new Date(`${inDays(0)}T23:58:00Z`) })
      await q.goto(`${base}/plan/stay-at-senchi?stay=senchi-f4&date=${inDays(0)}&guests=2&nights=2`, { waitUntil: 'networkidle' })
      const book = q.getByRole('button', { name: /^Book$/ })
      for (let k = 0; k < 20 && !await book.count(); k++) { await q.clock.runFor(500); await book.waitFor({ timeout: 300 }).catch(() => {}) }
      await book.click({ timeout: 8000 })
      await q.getByRole('dialog').waitFor()
      await q.clock.runFor(1000)
      const words = async () => (await q.getByRole('dialog').textContent()).replace(/\s+/g, ' ')
      const was = await words()
      await q.clock.runFor(4 * 60_000)
      const day = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', timeZone: 'UTC' })
      expect(was.includes(day(inDays(0))) && (await words()).includes(day(inDays(0))) && await q.locator('[aria-label="Choose the date"]').inputValue() === inDays(0), `Book sheet, open past midnight: it keeps its day (${day(inDays(0))})`)
      await q.getByRole('button', { name: 'Close' }).click()
      await q.clock.runFor(2000)
      expect(await q.locator('[aria-label="Choose the date"]').inputValue() === inDays(1) && /can't be booked any more, so your trip is now on/.test(await q.locator('.dock').innerText()), `and the plan moves on as it closes, and says so (${await q.locator('[aria-label="Choose the date"]').inputValue()})`)
      await late.close()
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

/**
 * Home's "Going with friends?" (#1131): the box is one link that says the thing is here, the
 * occasions say what comes next, and the planner opens Plan it together by itself, once, when
 * the day has its stops. With JavaScript off it is still a link to the occasions.
 */
async function goingWithFriends() {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
  await c.route(/images\.unsplash\.com/, r => r.abort())
  const p = await c.newPage()
  const shot = n => process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null
  try {
    await p.goto(base, { waitUntil: 'networkidle' })
    const box = p.getByRole('link', { name: /^Going with friends\? Plan it together.*Pick an occasion to start/ })
    await box.scrollIntoViewIfNeeded()
    const size = await box.boundingBox()
    expect(await box.count() === 1 && size.height >= 44 && /Plan it together, vote on the stops, and each pay your own share\./.test(await box.innerText()) && !/Soon you'll/.test(await p.locator('body').innerText()), `Home: Going with friends? is one link, and says it is here (${Math.round(size.height)} px)`)
    await shot('friends-1-home')
    await box.press('Enter')
    await p.getByText('Then you send it to your friends, and they vote.').waitFor({ timeout: 8000 })
    await p.waitForFunction(() => document.activeElement?.id === 'occasions-heading', null, { timeout: 8000 }).catch(() => {})
    const top = await p.locator('#occasions').evaluate(el => Math.round(el.getBoundingClientRect().top))
    expect(await p.evaluate(() => document.activeElement?.id) === 'occasions-heading' && top >= 0 && top < 500, `Home: it goes to the occasions, keyboard and all (${top} px from the top)`)
    await shot('friends-2-occasions')
    await p.locator('#occasions [role=tabpanel]:visible a.postcard').first().click()
    await p.waitForURL(/[?&]together=1/, { timeout: 8000 })
    await p.getByRole('link', { name: /^Plan (this|your) (day|trip)/ }).first().click()
    await p.waitForURL(/\/plan\/.*together=1/, { timeout: 15_000 })
    await p.getByRole('button', { name: 'Show me my day' }).click({ timeout: 15_000 })
    const sheet = p.locator('dialog.g-sheet[open]')
    const opened = await sheet.waitFor({ timeout: 15_000 }).then(() => true, () => false)
    expect(opened && await sheet.getByRole('heading', { name: 'Plan it together' }).isVisible(), 'Planner: once the day is there, Plan it together opens by itself')
    await shot('friends-3-planner')
    await sheet.getByRole('button', { name: 'Not now' }).click()
    expect(!new URL(p.url()).search, `Planner: the wish and the chat leave the address (${new URL(p.url()).search})`)
    // The day is there once it asks for its price: the sheet would be open by then
    const priced = () => p.waitForResponse(r => /\/api\/plan\/quote/.test(r.url()), { timeout: 15_000 })
    await Promise.all([priced(), p.reload({ waitUntil: 'networkidle' })])
    expect(await sheet.count() === 0, 'Planner: it opens once, not again on a reload')
    // By way of the ideas, and a day built from nothing: the wish goes along
    await p.goto(`${base}/lake-day-out?together=1`, { waitUntil: 'networkidle' })
    await p.getByRole('link', { name: 'Or build your own from ideas' }).first().click()
    await p.waitForURL(/\/ideas\?together=1/, { timeout: 15_000 })
    await p.getByRole('link', { name: 'Back to my plan' }).click()
    expect(await sheet.waitFor({ timeout: 15_000 }).then(() => true, () => false), 'Planner: reached by way of the ideas, the sheet opens too')
    await sheet.getByRole('button', { name: 'Not now' }).click()
    await p.goto(`${base}/plan?mood=celebrating&together=1`, { waitUntil: 'networkidle' })
    await p.getByRole('button', { name: 'Show me my day' }).click({ timeout: 15_000 })
    await p.waitForURL(u => !u.search.includes('chat='), { timeout: 8000 })
    expect(await sheet.count() === 0 && /together=1/.test(p.url()), 'Planner: an empty day of their own waits for its stops')
    // By way of Tell me, told twice: every way on still has it, and the planner opens the sheet (#1226)
    await p.goto(`${base}/?together=1`, { waitUntil: 'networkidle' })
    await p.fill('#tell-me', 'a boat day on the lake')
    await p.press('#tell-me', 'Enter')
    const waysOn = () => p.locator('.ways a[data-tile]:not([data-tile=person]):not([data-tile=stays])').evaluateAll(all => all.map(a => a.getAttribute('href')))
    await p.locator('.ways a[data-tile=own]').waitFor({ timeout: 15_000 })
    const firstAsk = await waysOn()
    await p.fill('#tell-again', 'a day on the boat for my birthday')
    await p.press('#tell-again', 'Enter')
    await p.waitForFunction(() => [...document.querySelectorAll('.ways a')].some(a => a.href.includes('birthday')), null, { timeout: 8000 })
    const secondAsk = await waysOn()
    expect([firstAsk, secondAsk].every(l => l.length >= 2 && l.every(h => /[?&]together=1/.test(h))), `Tell me: with friends, every way on carries it, the second time too (${[...firstAsk, ...secondAsk].filter(h => !/together=1/.test(h)).join(' ') || `${firstAsk.length} and ${secondAsk.length} links`})`)
    await shot('friends-4-tell-me')
    await p.locator('.ways a[href*="/plan/"]').first().click()
    await p.waitForURL(/\/plan\/.*together=1/, { timeout: 15_000 })
    await p.getByRole('button', { name: 'Show me my day' }).click({ timeout: 15_000 })
    expect(await sheet.waitFor({ timeout: 15_000 }).then(() => true, () => false), 'Planner: reached by way of Tell me, the sheet opens too')
    await sheet.getByRole('button', { name: 'Not now' }).click()
    await p.goto(`${base}/`, { waitUntil: 'networkidle' })
    await p.fill('#tell-me', 'a boat day on the lake')
    await p.press('#tell-me', 'Enter')
    await p.locator('.ways a[data-tile=own]').waitFor({ timeout: 15_000 })
    expect((await waysOn()).every(h => !/together/.test(h)), 'Tell me: without the box nothing is said of friends')
    await Promise.all([priced(), p.goto(`${base}/plan/lake-day-out?together=1&g=abcdefghjkmn`, { waitUntil: 'networkidle' })])
    expect(await sheet.count() === 0, 'Planner: and not on a plan that is shared already')
  }
  finally {
    await c.close()
  }
  const html = await (await fetch(`${base}/`)).text()
  const after = await (await fetch(`${base}/?together=1`)).text()
  expect(html.includes('href="/?together=1#occasions"') && after.includes('Then you send it to your friends, and they vote.') && /href="\/[a-z-]+\?together=1"/.test(after), 'Home: with JavaScript off the box still leads to the occasions, which carry it along')
}
try {
  await goingWithFriends()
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
