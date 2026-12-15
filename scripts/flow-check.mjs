#!/usr/bin/env node
/**
 * Guest flow checks in a real browser (#257): small things a guest does
 * that a page fetch can't see. Used by the smoke test; runs locally against
 * any base URL. Add a check here when a flow bug gets past the smoke test.
 * Also: motion moods, the postcard-to-page transition and Data and motion (#113),
 * and the public pages' structured data (#50): every JSON-LD block parses, each
 * page has its types, and every FAQ question and answer is on the page itself.
 *
 *   node scripts/flow-check.mjs [base-url]   (default http://localhost:3000)
 *
 * Uses the system Chrome, like scripts/axe-check.mjs (CHROME_PATH elsewhere).
 * The browser's calendar can't be seen by a script, so each date field's
 * showPicker() is counted instead, and whether the field had been drawn yet.
 */
import { chromium } from 'playwright-core'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const fails = []
const expect = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what) }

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
  // Stays door: one tap on "Pick a date" opens the calendar (#257)
  await page.goto(`${base}/?start=stays`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Pick a date' }).click()
  await page.waitForTimeout(300)
  expect((await pickers()).includes('stay-date'), 'Stays door: tapping "Pick a date" opens the calendar on the same tap')
  expect((await page.evaluate(() => window.__unpainted.slice())).length === 0, 'Stays door: the calendar opens only once the date field is drawn, so it sits under the field (#292)')
  await page.evaluate(() => { window.__pickers = [] })
  await page.locator('#stay-date').click()
  expect((await pickers()).includes('stay-date'), 'Stays door: tapping the date field opens the calendar again')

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

  // Planner: the When field opens the calendar from anywhere on it (#171)
  await page.goto(`${base}/plan/lake-day-out`, { waitUntil: 'networkidle' })
  await page.evaluate(() => { window.__pickers = [] })
  await page.locator('[aria-label="Choose the date"]').click()
  expect((await pickers()).includes('Choose the date'), 'Planner: tapping When opens the calendar')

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

  // A stay's page: the booking box's date opens the calendar (#257), when a stay is published
  const list = await (await fetch(`${base}/api/experiences`)).json().catch(() => [])
  const stay = Array.isArray(list) ? list.find(p => p.kind === 'stay_night') : null
  if (stay) {
    await page.goto(`${base}/stays/${stay.slug}`, { waitUntil: 'networkidle' })
    await page.evaluate(() => { window.__pickers = [] })
    await page.locator('input[type="date"]').first().click()
    expect((await pickers()).length > 0, `Stay page (${stay.slug}): tapping the date opens the calendar`)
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
finally {
  await browser.close()
}

if (fails.length) {
  console.log(`\n${fails.length} flow check(s) failed`)
  process.exit(1)
}
console.log('\nGuest flows behave')
