/**
 * Scout mode on a phone (#1103, D443, D444), in a real browser; part of
 * scripts/offline-check.mjs. With no signal a scout adds a prospect with its
 * photo, logs a visit, changes it, fills the whole pack and sends it: all of it shows
 * at once and survives a reload, nothing has reached the server, and all of
 * it goes when the signal is back. What clashes with a change made
 * elsewhere is shown side by side and settled by the scout; a business
 * another scout has is refused, put right and sent, and the visit made to it
 * follows. With the app closed the browser sends it. Another scout on the same
 * phone never sends the first one's work as their own, nor loses it by signing
 * out elsewhere, and scout mode's own Sign out leaves nothing. A place nobody
 * has checked is opened, sorted by how near it is and started from with no signal (#1306). A business
 * cleared for good leaves the phone, with whatever waited for it (#1139). Every screen is checked with axe, for buttons too small to tap,
 * and for words cut off or a page wider than the phone.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import sharp from 'sharp'
import { waitFor, withTwoStep } from './money-test.mjs'

const HERE = { lat: 6.2036, lng: 0.0893 }
const sleep = ms => new Promise(r => setTimeout(r, ms))

export async function scoutPhoneChecks({ browser, base, expect }) {
  const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: admins, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
  if (!url || !admins || !adminPassword) { expect(false, 'scout mode needs NUXT_DATABASE_URL and the sys-admin\'s email and password'); return }
  const adminEmail = admins.split(',')[0].trim()
  const db = new pg.Client({ connectionString: url })
  await db.connect()
  const q = async (sql, params) => (await db.query(sql, params)).rows
  const one = async (sql, params) => (await q(sql, params))[0]
  const s = randomUUID().slice(0, 8)
  const password = `Sp-${s}-Passw0rd!`
  const people = { ama: `phone-a-${s}@example.com`, kojo: `phone-b-${s}@example.com` }
  const users = {}
  const area = randomUUID()
  const NAME = `Volta Canoes ${s}`
  const bases = [1, 2].map(n => `gh_pl_ck${s}0${n}`)
  const shotsDir = process.env.SCOUT_SHOTS
  if (shotsDir) mkdirSync(shotsDir, { recursive: true })
  const picture = (colour, width = 1200) => sharp({ create: { width, height: Math.round(width * 0.75), channels: 3, background: colour } }).jpeg().toBuffer()
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['geolocation', 'background-sync'], geolocation: { latitude: HERE.lat, longitude: HERE.lng, accuracy: 9 }, hasTouch: true })
  try {
    /* ---- two scouts on one area */
    const adminCtx = await browser.newContext()
    const signIn = async (c, email, pass) => {
      for (let i = 0; i < 4; i++) {
        const r = await c.request.post(`${base}/api/auth/sign-in/email`, { data: { email, password: pass }, headers: { origin: base } })
        if (r.ok()) return true
        await sleep(11_000)
      }
      return false
    }
    await signIn(adminCtx, adminEmail, adminPassword)
    const org = (await one(`SELECT id FROM organization WHERE slug = '82brands'`)).id
    await q(`INSERT INTO field_area (id, organization_id, name, lat, lng, radius_metres) VALUES ($1, $2, $3, $4, $5, 5000)`, [area, org, `Senchi ${s}`, HERE.lat, HERE.lng])
    for (const [who, email] of Object.entries(people)) {
      const r = await adminCtx.request.post(`${base}/api/auth/admin/create-user`, { data: { email, password, name: `Phone ${who}`, role: 'user' }, headers: { origin: base } })
      if (!r.ok()) throw new Error(`create-user returned ${r.status()}`)
      users[who] = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).id
      await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'scout', now())`, [randomUUID(), org, users[who]])
      await q(`INSERT INTO field_area_scout (area_id, organization_id, user_id) VALUES ($1, $2, $3)`, [area, org, users[who]])
    }
    await adminCtx.close()

    const page = await ctx.newPage()
    const errors = []
    const watch = (p) => { p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept().catch(() => {})) }
    watch(page)
    const APP = `${base}/scout/82brands`
    /** One screen looked at: axe, nothing wider than the phone, nothing too small to tap or cut off */
    const seen = async (p, name) => {
      const bad = (await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations
      expect(bad.length === 0, `scout mode, ${name}: no axe problems${bad.length ? `: ${bad.map(v => `${v.id} ${v.nodes[0]?.target}`).join(', ')}` : ''}`)
      const odd = await p.evaluate(() => {
        const out = []
        if (document.documentElement.scrollWidth > window.innerWidth) out.push(`the page is ${document.documentElement.scrollWidth} wide`)
        for (const el of document.querySelectorAll('.scout button, .scout a, .scout label.wide, .scout label.choice, .scout .kinds label')) {
          const r = el.getBoundingClientRect()
          if (r.width && (r.height < 44 || r.width < 44)) out.push(`${el.textContent.trim().slice(0, 20) || el.ariaLabel} is ${Math.round(r.width)} by ${Math.round(r.height)}`)
          if (el.scrollWidth > el.clientWidth + 1) out.push(`"${el.textContent.trim().slice(0, 20)}" is cut off`)
        }
        return out
      })
      expect(odd.length === 0, `scout mode, ${name}: everything fits and can be tapped${odd.length ? `: ${odd.join('; ')}` : ''}`)
      if (shotsDir) await p.screenshot({ path: `${shotsDir}/${name.replace(/\W+/g, '-')}.png`, fullPage: true })
    }
    const tap = (p, name) => p.getByRole('button', { name, exact: true }).click()
    const settled = p => p.waitForFunction(() => document.body.textContent.includes('Up to date') && !document.body.textContent.includes('waiting to send'), null, { timeout: 20_000 })

    /* ---- opening it */
    await page.goto(APP, { waitUntil: 'networkidle' })
    expect(await page.getByRole('heading', { name: 'Sign in to scout' }).isVisible(), 'scout mode signed out: asks to sign in, shows nothing')
    expect(await signIn(ctx, people.ama, password), 'Ama signs in')
    await page.goto(APP, { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Up to date')
    await seen(page, 'empty list')
    const keptNow = () => page.evaluate(async () => ({ scopes: (await navigator.serviceWorker.getRegistrations()).map(x => new URL(x.scope).pathname), page: !!await (await caches.open('senchi-scout-v1')).match(location.origin + location.pathname) }))
    let kept = await keptNow()
    // The page keeps itself a moment after it is up to date
    for (let i = 0; i < 40 && !kept.page; i++) { await sleep(250); kept = await keptNow() }
    expect(kept.scopes.includes('/scout/') && kept.page, `its own worker keeps the page (${JSON.stringify(kept)})`)
    const html = await (await ctx.request.get(APP)).text()
    expect(!html.includes(people.ama) && !html.includes('Phone ama'), 'the page the phone keeps names nobody')

    /* ---- a day with no signal */
    await ctx.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('text=No signal.')
    await tap(page, 'Help')
    await page.getByRole('heading', { name: 'In the field' }).waitFor()
    const help = await page.locator('.help').innerText()
    expect(help.includes('Fill the pack.') && help.includes('It was changed somewhere else') && !/Invite a scout|two-step|sys-admin/i.test(help), `Help opens with no signal, and has their own part of the manual and nothing else (${help.length} letters)`)
    await seen(page, 'help')
    await tap(page, 'Back')
    await page.getByRole('heading', { name: 'Your prospects' }).waitFor()
    await tap(page, 'Add a prospect')
    await page.getByRole('button', { name: 'Save' }).click()
    expect(await page.getByRole('alert').innerText() === 'Give it a name.', 'an empty form says what it needs first')
    await page.getByText('On the water', { exact: true }).click()
    await page.getByLabel('Name', { exact: true }).fill(NAME)
    await tap(page, 'I\'m standing here')
    await page.waitForSelector('text=Your phone is sure to within 9 m')
    await page.locator('input[type=file]').setInputFiles({ name: 'gate.jpg', mimeType: 'image/jpeg', buffer: await picture('#2f6f8f', 3000) })
    await page.waitForSelector('img[alt="The photo you took"]')
    await page.getByLabel('Their name').fill('Efo Kwame')
    await page.getByLabel('Their phone').fill('024 555 1100')
    await seen(page, 'add a prospect')
    await tap(page, 'Save')
    await page.getByRole('button', { name: NAME }).click()
    await tap(page, 'Log a visit')
    await page.getByText('They want to join', { exact: true }).click()
    await page.getByLabel('Note').fill('Two canoes and a motor boat')
    await seen(page, 'log a visit')
    await tap(page, 'Save the visit')
    await page.waitForSelector('text=Two canoes and a motor boat')
    await tap(page, 'Change it')
    await page.getByLabel('Note to yourself').fill('Ask at the jetty')
    await tap(page, 'Save')
    await page.waitForSelector('text=Ask at the jetty')
    await seen(page, 'one prospect')
    await page.getByRole('button', { name: /of 9 there/ }).click()
    expect(await page.getByRole('progressbar').getAttribute('aria-valuenow') === '0', 'the meter starts at nothing')
    await seen(page, 'the pack, empty')

    await tap(page, 'Next: what we\'d sell')
    await page.getByText('Something to do', { exact: true }).click()
    expect(await page.getByRole('radio', { name: 'On the water' }).isChecked(), 'a prospect on the water is on the water already')
    await page.getByText('They say yes first').click()
    await seen(page, 'what we would sell')
    await tap(page, 'Save')
    await tap(page, 'Next: what they charge')
    await page.getByLabel('What for').fill('An hour on the lake')
    await page.getByLabel('GH₵').fill('150.5O')
    await tap(page, 'Save')
    expect((await page.getByRole('alert').innerText()).includes('as a number'), 'a price that isn\'t a number says so')
    await page.getByLabel('GH₵').fill('150.50')
    await tap(page, 'Another price')
    await page.getByLabel('What for').nth(1).fill('The whole canoe')
    await page.getByLabel('GH₵').nth(1).fill('1,200')
    await page.locator('select').nth(1).selectOption('group')
    await seen(page, 'what they charge')
    await tap(page, 'Save')
    await tap(page, 'Next: what\'s included')
    await page.locator('textarea').fill('Life jackets\n\nA guide')
    await seen(page, 'what is included')
    await tap(page, 'Save')
    await tap(page, 'Next: days and places')
    for (const d of ['Fri', 'Sat', 'Sun']) await page.getByText(d, { exact: true }).click()
    await page.locator('input[type=number]').fill('8')
    await seen(page, 'days and places')
    await tap(page, 'Save')
    await tap(page, 'Next: notice they need')
    await page.getByText('2 days', { exact: true }).click()
    await seen(page, 'notice')
    await tap(page, 'Save')
    await tap(page, 'Next: where guests meet them')
    await tap(page, 'Same place as their gate')
    await page.locator('textarea').fill('The blue canoe on the bank')
    await seen(page, 'where guests meet')
    await tap(page, 'Save')
    await tap(page, 'Next: photos')
    const choose = async (colour) => { const n = await page.locator('.shots li').count(); await page.locator('input[type=file]').last().setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: await picture(colour) }); await page.waitForFunction(want => document.querySelectorAll('.shots li').length === want, n + 1) }
    expect(await page.locator('.shots li').count() === 1, 'the photo taken at the gate is in the pack')
    await choose('#c98a2b')
    await page.getByText('Someone else', { exact: true }).click()
    await page.locator('input[type=file]').last().setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: await picture('#444444') })
    await page.waitForSelector('[role=alert]')
    expect(await page.getByRole('alert').innerText() === 'Say who took it first.', 'someone else\'s photo needs their name')
    await page.getByLabel('Their name').fill('Esi Photos')
    await choose('#8a3b5c')
    await seen(page, 'photos')
    await tap(page, 'Done')
    for (const paper of ['licence', 'insurance']) {
      await tap(page, `Next: ${paper}`)
      await choose('#eeeeee')
      if (paper === 'licence') await seen(page, 'the licence')
      await tap(page, 'Done')
    }
    await seen(page, 'the pack, full')
    await tap(page, 'Send the pack')
    await page.waitForSelector('text=Sent to us today.')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('text=No signal.')
    await page.waitForSelector(`text=${NAME}`)
    const waiting = Number(/(\d+) waiting to send/.exec(await page.locator('body').innerText())?.[1])
    expect(waiting === 15, `opened again with no signal: all of it is there, waiting (${waiting} things)`)
    await seen(page, 'the list with no signal')
    expect(!await one('SELECT id FROM field_prospect WHERE area_id = $1', [area]), 'nothing has reached the server')

    /* ---- the signal is back */
    await ctx.setOffline(false)
    await settled(page).catch(() => {})
    const p = await one(`SELECT p.id, p.status, p.note, p.contact_phone, k.status AS pack, k.rates, k.included, k.days, k.places, k.notice_hours, k.meeting_note, (SELECT count(*)::int FROM field_photo f WHERE f.prospect_id = p.id) AS photos, (SELECT string_agg(taken_by, ',') FROM field_photo f WHERE f.prospect_id = p.id) AS takers, (SELECT count(*)::int FROM field_visit v WHERE v.prospect_id = p.id) AS visits FROM field_prospect p LEFT JOIN field_pack k ON k.prospect_id = p.id WHERE p.area_id = $1`, [area])
    expect(p?.status === 'agreed' && p.note === 'Ask at the jetty' && p.contact_phone === '+233245551100' && p.visits === 1, `the signal is back: the prospect, its visit and its change arrive (${p?.status}, ${p?.visits} visit)`)
    expect(p?.pack === 'submitted' && p.rates[0].pesewas === 15050 && p.rates[1].pesewas === 120000 && p.rates[1].basis === 'group' && String(p.included) === 'Life jackets,A guide' && String(p.days) === '0,5,6' && p.places === 8 && p.notice_hours === 48, `and the pack, sent, as it was written (${JSON.stringify(p?.rates)})`)
    expect(p?.photos === 5 && p.takers === 'Esi Photos', `with its five photos and who took them (${p?.photos}, ${p?.takers})`)
    expect(await page.evaluate(() => new Promise((r) => { const o = indexedDB.open('senchi-scout'); o.onsuccess = () => { const g = o.result.transaction('photos').objectStore('photos').count(); g.onsuccess = () => { o.result.close(); r(g.result) } } })) === 0, 'the phone keeps no copy of what it sent')
    await seen(page, 'the list')
    await page.getByRole('button', { name: NAME }).click()
    await page.waitForFunction(() => document.querySelector('.about img')?.naturalWidth > 0, null, { timeout: 10_000 }).catch(() => {})
    const wide = await page.evaluate(() => document.querySelector('.about img')?.naturalWidth)
    expect(wide === 2048, `its photo is shown from the server now, as wide as a licence needs (${wide})`)
    await page.goBack()
    expect(await page.getByRole('heading', { name: 'Your prospects' }).isVisible(), 'the phone\'s Back goes to the list, not out of the app')

    /* ---- places nobody has checked (#1306, D482): kept with the rest, so all of it works with no signal */
    const [LODGE, FAR] = [`Mavline Lodge and Conference Centre ${s}`, `Bead Market ${s}`]
    await q(`INSERT INTO base_place (id, name, kind, lat, lng, town, confidence, verification, read_at) VALUES ($1, $2, 'tourism.hotel', $3, $5, 'Atimpoku', 0.55, 'unverified', now()), ($4, $6, 'shopping.market', $7, $5, NULL, 0.55, 'unverified', now())`, [bases[0], LODGE, HERE.lat + 0.004, bases[1], HERE.lng, FAR, HERE.lat + 0.002])
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await page.getByRole('button', { name: /Nobody has checked these/ }).waitFor()
    await ctx.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('text=No signal.')
    await page.getByRole('button', { name: /Nobody has checked these/ }).click()
    await seen(page, 'places nobody has checked')
    await ctx.setGeolocation({ latitude: HERE.lat + 0.0042, longitude: HERE.lng, accuracy: 9 })
    await tap(page, 'Nearest to me first')
    await page.waitForSelector('text=20 m')
    const starters = await page.locator('.list button').allInnerTexts()
    expect(starters[0]?.includes(LODGE) && starters[0].includes('Hotel, Atimpoku') && starters.findIndex(x => x.includes(FAR)) > 0, `the nearest to the phone comes first, with what it is and how far (${JSON.stringify(starters.slice(0, 2))})`)
    expect((await page.locator('.scout').innerText()).includes('OpenStreetMap contributors'), 'and the list says whose it is')
    await page.getByRole('button', { name: LODGE }).click()
    const form = await page.locator('.scout').innerText()
    expect(form.includes(LODGE) && form.includes('Nobody has checked this') && await page.getByLabel(/^Name/).inputValue() === '' && await page.getByRole('radio', { name: 'Places to stay' }).isChecked(), 'the form shows what the list says, guesses the kind and leaves the name to the scout')
    await page.getByLabel(/^Name/).fill(`Mavis's Rooms ${s}`)
    await tap(page, 'I\'m standing here')
    await page.waitForSelector('text=Your phone is sure to within 9 m')
    await seen(page, 'add one from the list')
    await tap(page, 'Save')
    await page.getByRole('heading', { name: 'Nobody has checked these' }).waitFor()
    expect(!(await page.locator('.scout').innerText()).includes(LODGE), 'saved with no signal, it is off the list at once')
    await page.goBack()
    await ctx.setOffline(false)
    await settled(page).catch(() => {})
    const mavis = await one('SELECT base_place_id, category, contact_phone FROM field_prospect WHERE area_id = $1 AND name = $2', [area, `Mavis's Rooms ${s}`])
    expect(mavis?.base_place_id === bases[0] && mavis.category === 'stay' && mavis.contact_phone === null, `the signal is back: it arrives, and says which place it was started from (${JSON.stringify(mavis ?? null)})`)
    await ctx.setGeolocation({ latitude: HERE.lat, longitude: HERE.lng, accuracy: 9 })
    // Sent, and the signal lost before the list came back: it isn't offered again
    await ctx.setOffline(true)
    await page.getByRole('button', { name: /Nobody has checked these/ }).click()
    await page.getByRole('button', { name: FAR }).click()
    await page.getByText('Craft', { exact: true }).click()
    await page.getByLabel(/^Name/).fill(`Auntie Beads ${s}`)
    await tap(page, 'I\'m standing here')
    await page.waitForSelector('text=Your phone is sure to within 9 m')
    await tap(page, 'Save')
    await page.goBack()
    await page.route('**/api/scout/82brands/home', r => r.abort())
    await ctx.setOffline(false)
    const beads = () => one('SELECT base_place_id FROM field_prospect WHERE area_id = $1 AND name = $2', [area, `Auntie Beads ${s}`])
    await waitFor(beads, x => !!x, { ceilingMs: 10_000 })
    await ctx.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector(`text=Auntie Beads ${s}`)
    expect((await beads())?.base_place_id === bases[1] && !await page.getByRole('button', { name: /Nobody has checked these/ }).isVisible(), 'sent on one bar and opened again with none: the place isn\'t offered again')
    await page.unroute('**/api/scout/82brands/home')
    await ctx.setOffline(false)
    await settled(page).catch(() => {})

    /* ---- changed somewhere else meanwhile */
    await page.getByRole('button', { name: NAME }).click()
    await page.getByRole('button', { name: /Sent to us/ }).click()
    await tap(page, 'Take it back')
    await page.getByRole('button', { name: /^What they charge/ }).waitFor()
    await page.waitForFunction(() => document.querySelector('.dock')?.textContent.includes('Send the pack'))
    const packNow = () => one('SELECT status, places, days, notice_hours, meeting_note, included FROM field_pack WHERE prospect_id = $1', [p.id])
    for (let i = 0; i < 40 && (await packNow()).status !== 'draft'; i++) await sleep(250)
    await ctx.setOffline(true)
    await page.getByRole('button', { name: /^Days and places/ }).click()
    await page.locator('input[type=number]').fill('10')
    await page.getByText('Mon', { exact: true }).click()
    await tap(page, 'Save')
    await page.getByRole('button', { name: /^Notice they need/ }).click()
    await page.getByText('3 days', { exact: true }).click()
    await tap(page, 'Save')
    await page.waitForSelector('text=3 days')
    // The same answer from another phone, and one this phone didn't touch
    await q(`UPDATE field_pack SET places = 6, meeting_note = 'By the new jetty' WHERE prospect_id = $1`, [p.id])
    await ctx.setOffline(false)
    await page.goBack()
    await page.goBack()
    await page.waitForSelector('text=changed somewhere else')
    const card = await page.locator('.stuck').innerText()
    expect(/Places/.test(card) && /You wrote\s*10/.test(card) && /It says now\s*6/.test(card), `both answers are shown side by side (${card.replace(/\s+/g, ' ').slice(0, 160)})`)
    await seen(page, 'a clash')
    let k = await packNow()
    expect(k.places === 6, 'and the one there isn\'t written over')
    await tap(page, 'Use mine')
    await settled(page).catch(() => {})
    k = await packNow()
    expect(k.places === 10 && k.notice_hours === 72 && k.meeting_note === 'By the new jetty', `Use mine saves it, and the rest stays (${JSON.stringify(k)})`)

    // Kept as it is there: only that answer. The days saved with it still go. Sent and taken back behind it, it isn't sent
    await ctx.setOffline(true)
    await page.getByRole('button', { name: NAME }).click()
    await page.getByRole('button', { name: /of 9 there/ }).click()
    await page.getByRole('button', { name: /^Days and places/ }).click()
    await page.locator('input[type=number]').fill('12')
    await page.getByText('Tue', { exact: true }).click()
    await tap(page, 'Save')
    await tap(page, 'Send the pack')
    await tap(page, 'Take it back')
    await page.waitForFunction(() => document.querySelector('.dock')?.textContent.includes('Send the pack'))
    await q(`UPDATE field_pack SET places = 7 WHERE prospect_id = $1`, [p.id])
    await page.goBack()
    await page.goBack()
    await ctx.setOffline(false)
    await page.waitForSelector('text=changed somewhere else')
    await tap(page, 'Keep what\'s there')
    await settled(page).catch(() => {})
    k = await packNow()
    expect(k.places === 7 && String(k.days) === '0,1,2,5,6' && k.status === 'draft', `Keep what's there keeps that answer, loses none beside it, and a pack taken back stays back (${JSON.stringify(k)})`)

    // A form open while the same thing changes: what it was filled from is what it names
    await page.getByRole('button', { name: NAME }).click()
    await tap(page, 'Change it')
    await page.getByLabel('Note to yourself').fill('Ask for Efo')
    await q(`UPDATE field_prospect SET contact_name = 'Efo Yao' WHERE id = $1`, [p.id])
    await Promise.all([page.waitForResponse(x => x.url().endsWith('/home')), page.evaluate(() => window.dispatchEvent(new Event('online')))])
    await tap(page, 'Save')
    await page.waitForSelector('text=Ask for Efo Yao')
    await page.goBack()
    await settled(page).catch(() => {})
    const after = await one('SELECT note, contact_name FROM field_prospect WHERE id = $1', [p.id])
    expect(after.note === 'Ask for Efo' && after.contact_name === 'Efo Yao', `a form left open doesn't write over what changed behind it (${JSON.stringify(after)})`)

    /* ---- the signal goes again right after something was sent */
    await ctx.setOffline(true)
    await page.getByRole('button', { name: NAME }).click()
    await tap(page, 'Log a visit')
    await page.getByText('Talked to them', { exact: true }).click()
    await page.getByLabel('Note').fill('Sent on one bar')
    await tap(page, 'Save the visit')
    await page.route('**/api/scout/82brands/home', r => r.abort())
    await ctx.setOffline(false)
    for (let i = 0; i < 40 && !(await one(`SELECT id FROM field_visit WHERE note = 'Sent on one bar' AND prospect_id = $1`, [p.id])); i++) await sleep(250)
    await page.waitForFunction(() => !document.body.textContent.includes('Something here is waiting')).catch(() => {})
    expect(await page.getByText('Sent on one bar').isVisible(), 'sent, and the signal lost before the list came back: it is still there')
    await page.unroute('**/api/scout/82brands/home')
    await page.goBack()

    /* ---- a business another scout has */
    await q(`INSERT INTO field_prospect (id, organization_id, area_id, scout_id, name, category, lat, lng, contact_phone, found_at) VALUES ($1, $2, $3, $4, 'Kojo has it', 'food', $5, $6, '+233245552200', now())`, [randomUUID(), org, area, users.kojo, HERE.lat, HERE.lng])
    await ctx.setOffline(true)
    await tap(page, 'Add a prospect')
    await page.getByText('Food', { exact: true }).click()
    await page.getByLabel('Name', { exact: true }).fill(`Chop Bar ${s}`)
    await tap(page, 'I\'m standing here')
    await page.waitForSelector('text=Your phone is sure to within 9 m')
    await page.getByLabel('Their phone').fill('0245552200')
    await tap(page, 'Save')
    await page.getByRole('button', { name: `Chop Bar ${s}` }).click()
    await tap(page, 'Log a visit')
    await page.getByText('Talked to them', { exact: true }).click()
    await tap(page, 'Save the visit')
    await page.goBack()
    await ctx.setOffline(false)
    await page.waitForSelector(`text=Chop Bar ${s} wasn't added`)
    expect((await page.locator('.stuck').innerText()).includes('We already have this business, from another scout.'), 'a business another scout has is refused, with why, and stays on the phone')
    await seen(page, 'a refusal')
    await tap(page, 'Change it')
    await page.getByLabel('Their phone').fill('0245553300')
    await tap(page, 'Save')
    await settled(page).catch(() => {})
    const chop = await one(`SELECT p.status, (SELECT count(*)::int FROM field_visit v WHERE v.prospect_id = p.id) AS visits FROM field_prospect p WHERE p.area_id = $1 AND p.name = $2`, [area, `Chop Bar ${s}`])
    expect(chop?.visits === 1 && chop.status === 'talking', `put right it is added, and the visit that waited behind it follows (${JSON.stringify(chop ?? null)})`)

    /* ---- with the app closed */
    const cdp = await ctx.newCDPSession(page)
    const regs = []
    cdp.on('ServiceWorker.workerRegistrationUpdated', e => regs.push(...e.registrations))
    await cdp.send('ServiceWorker.enable')
    await sleep(500)
    const reg = regs.findLast(x => x.scopeURL.endsWith('/scout/'))
    await ctx.setOffline(true)
    await page.getByRole('button', { name: `Chop Bar ${s}` }).click()
    await page.getByRole('button', { name: /of 7 there/ }).click()
    await page.getByRole('button', { name: /^Photos/ }).click()
    await choose('#227722')
    await tap(page, 'Done')
    await page.getByRole('button', { name: /^What's included/ }).click()
    await page.locator('textarea').fill('Banku and tilapia')
    await tap(page, 'Save')
    await page.waitForSelector('text=Banku and tilapia')
    const tags = () => page.evaluate(async () => (await (await navigator.serviceWorker.getRegistration('/scout/')).sync.getTags()).includes('senchi-scout-send'))
    for (let i = 0; i < 20 && !await tags(); i++) await sleep(100)
    expect(await tags(), 'the browser is asked to send it when the signal is back')
    const other = await ctx.newPage()
    watch(other)
    await page.close()
    await ctx.setOffline(false)
    const cdp2 = await ctx.newCDPSession(other)
    await cdp2.send('ServiceWorker.enable')
    await cdp2.send('ServiceWorker.dispatchSyncEvent', { origin: base, registrationId: reg.registrationId, tag: 'senchi-scout-send', lastChance: false })
    let closed = null
    for (let i = 0; i < 20 && !(closed?.n === 1 && closed.included); i++) {
      await sleep(500)
      closed = await one(`SELECT k.included->>0 AS included, (SELECT count(*)::int FROM field_photo f WHERE f.prospect_id = p.id) AS n FROM field_prospect p LEFT JOIN field_pack k ON k.prospect_id = p.id WHERE p.area_id = $1 AND p.name = $2`, [area, `Chop Bar ${s}`])
    }
    expect(closed?.included === 'Banku and tilapia' && closed.n === 1, `with the app closed the browser sends it, the photo too (${JSON.stringify(closed)})`)

    /* ---- someone else signs in on this phone */
    await other.goto(APP, { waitUntil: 'networkidle' })
    await other.waitForSelector('text=Up to date')
    await ctx.setOffline(true)
    await other.getByRole('button', { name: `Chop Bar ${s}` }).click()
    await tap(other, 'Log a visit')
    await other.getByText('Nobody there', { exact: true }).click()
    await tap(other, 'Save the visit')
    await other.waitForSelector('text=Nobody there')
    // Signed out while there is still no signal: with signal first it would rightly go as Ama's own
    await ctx.clearCookies()
    await ctx.setOffline(false)
    // Time for it to be sent as nobody's, if it would be: there is nothing to see when it rightly isn't
    await sleep(1500)
    expect(await signIn(ctx, people.kojo, password), 'Kojo signs in on Ama\'s phone')
    await other.goto(APP, { waitUntil: 'domcontentloaded' })
    await other.waitForSelector('text=Up to date', { timeout: 20_000 })
    await other.waitForSelector('text=waiting from someone else')
    const his = await other.locator('body').innerText()
    expect(his.includes('Kojo has it') && !his.includes(NAME) && !his.includes('Chop Bar'), 'he sees his own list and nothing of hers but that it waits')
    await seen(other, 'another scout on the phone')
    expect((await one(`SELECT count(*)::int AS n FROM field_visit WHERE outcome = 'away' AND organization_id = $1 AND created_at > now() - interval '1 minute' AND scout_id = ANY($2)`, [org, Object.values(users)])).n === 0, 'her visit isn\'t sent as his')
    // Kojo signs out of the back office, not here: hers must not go with it
    // In a tab of its own: one tab doesn't leave the sign-out page twice in ten seconds (Nuxt's reload guard)
    const office = await ctx.newPage()
    await office.goto(`${base}/logout`)
    await office.waitForURL(/signin/)
    await office.close()
    const stays = await other.evaluate(() => new Promise((r) => { const o = indexedDB.open('senchi-scout'); o.onsuccess = () => { const tx = o.result.transaction(['home', 'queue']); const n = [tx.objectStore('home').count(), tx.objectStore('queue').count()]; tx.oncomplete = () => { o.result.close(); r(n.map(x => x.result)) } } }))
    expect(String(stays) === '0,1', `signing out elsewhere clears his list and leaves what she hasn't sent (${stays})`)
    expect(await signIn(ctx, people.ama, password), 'Ama signs in on it again')
    await other.goto(APP, { waitUntil: 'domcontentloaded' })
    await settled(other).catch(() => {})
    const late = await one(`SELECT count(*)::int AS n FROM field_visit v JOIN field_prospect p ON p.id = v.prospect_id WHERE v.outcome = 'away' AND p.name = $1 AND v.scout_id = $2`, [`Chop Bar ${s}`, users.ama])
    expect(late.n === 1, `and it is sent, as hers (${late.n})`)

    /* ---- a business cleared for good while the phone still holds things about it (#1139): nothing of it stays on the phone, sent by the page or by its worker */
    const clearIt = async (name) => {
      const { id } = await one('SELECT id FROM field_prospect WHERE area_id = $1 AND name = $2', [area, name])
      const office = await browser.newContext()
      await signIn(office, adminEmail, adminPassword)
      const status = await withTwoStep(db, adminEmail, async () => (await office.request.post(`${base}/api/admin/scouts/prospects/${id}/clear`, { data: { expectName: name }, headers: { origin: base } })).status())
      await office.close()
      if (status !== 200) throw new Error(`clearing ${name} returned ${status}`)
      return id
    }
    const holds = id => other.evaluate(id => new Promise((r) => { const o = indexedDB.open('senchi-scout'); o.onsuccess = () => { const tx = o.result.transaction(['home', 'queue', 'stuck', 'photos']); const all = ['home', 'queue', 'stuck', 'photos'].map(n => tx.objectStore(n).getAll()); tx.oncomplete = () => { o.result.close(); r(all.map(x => x.result.filter(v => JSON.stringify(v).includes(id)).length)) } } }), id)
    const visitAndPhoto = async (name) => {
      await ctx.setOffline(true)
      await other.getByRole('button', { name }).first().click()
      await tap(other, 'Log a visit')
      await other.getByText('Nobody there', { exact: true }).click()
      await tap(other, 'Save the visit')
      await other.getByRole('button', { name: /of \d there/ }).click()
      await other.getByRole('button', { name: /^Photos/ }).click()
      await other.locator('input[type=file]').last().setInputFiles({ name: 'x.jpg', mimeType: 'image/jpeg', buffer: await picture('#884422') })
      await other.waitForSelector('text=The photo is kept.', { state: 'attached' })
    }
    const goneFrom = async (id) => { let n; for (let i = 0; i < 60; i++) { n = await holds(id); if (String(n) === '0,0,0,0') break; await sleep(250) } return String(n) }
    const CHOP = `Chop Bar ${s}`
    await visitAndPhoto(CHOP)
    const chopId = await clearIt(CHOP)
    expect(String(await holds(chopId)) === '1,2,0,1', `her phone, with no signal, still holds the business, a visit and a photo (${await holds(chopId)})`)
    await ctx.setOffline(false)
    expect(await goneFrom(chopId) === '0,0,0,0', `the signal is back: nothing about it is on the phone (${await holds(chopId)})`)
    await other.goto(APP, { waitUntil: 'domcontentloaded' })
    await other.waitForSelector('text=Up to date')
    expect(!(await other.locator('body').innerText()).includes(CHOP), 'nor on the screen')
    const [second] = await q('SELECT name FROM field_prospect p WHERE area_id = $1 AND scout_id = $2 AND NOT EXISTS (SELECT 1 FROM field_pack k WHERE k.prospect_id = p.id AND k.status = \'submitted\') ORDER BY created_at LIMIT 1', [area, users.ama])
    await visitAndPhoto(second.name)
    const secondId = await clearIt(second.name)
    // Another page of the site, so only the worker can send
    await other.goto('about:blank')
    await ctx.setOffline(false)
    await other.goto(`${base}/privacy`, { waitUntil: 'domcontentloaded' })
    const cdp3 = await ctx.newCDPSession(other)
    await cdp3.send('ServiceWorker.enable')
    await cdp3.send('ServiceWorker.dispatchSyncEvent', { origin: base, registrationId: reg.registrationId, tag: 'senchi-scout-send', lastChance: false })
    expect(await goneFrom(secondId) === '0,0,0,0', `with the app closed, the browser takes a cleared one off the phone as well (${await holds(secondId)})`)

    await other.goto(APP, { waitUntil: 'domcontentloaded' })
    await other.waitForSelector('text=Up to date')
    await other.getByRole('button', { name: 'Sign out' }).click()
    await other.waitForURL(/signin/)
    const left = await other.evaluate(async () => ({ dbs: (await indexedDB.databases()).map(d => d.name).filter(n => n.startsWith('senchi-scout')), caches: (await caches.keys()).filter(n => n.startsWith('senchi-scout')) }))
    expect(!left.dbs.length && !left.caches.length, `signing out leaves nothing on the phone (${JSON.stringify(left)})`)
    expect(errors.length === 0, `scout mode has no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)
  }
  catch (e) {
    expect(false, `scout mode: ${String(e?.message ?? e).split('\n').slice(0, 3).join(' ')}`)
  }
  finally {
    await ctx.close().catch(() => {})
    await q('DELETE FROM field_prospect WHERE area_id = $1', [area]).catch(() => {})
    await q('DELETE FROM field_area WHERE id = $1', [area]).catch(() => {})
    await q('DELETE FROM base_place WHERE id = ANY($1)', [bases]).catch(() => {})
    await q('DELETE FROM "user" WHERE id = ANY($1)', [Object.values(users)]).catch(e => console.error(e.message))
    await db.end()
  }
}
