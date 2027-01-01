#!/usr/bin/env node
/**
 * An owner's spreadsheet into cars, in a real browser (#1119, D529):
 *
 * - twenty cars from a fleet list saved by a spreadsheet program, with its own
 *   column names, a title, formulas, links, a driver's phone and a total: the
 *   match, what is wrong beside each cell, the fifteen that are ready saved
 *   while five wait, then those; the time it took and every press and word typed;
 * - what left the page: cars alone, never the file, a phone number or a link;
 * - a second upload by number plate: what it adds, changes and leaves, said
 *   first, and no car twice; a new plate for a car they have is asked about;
 * - our own sheet, downloaded with their cars in it and sent straight back:
 *   nothing to do; open in a spreadsheet program's own reader when there is one;
 * - typing in the sheet on a laptop, pasting rows from Excel, one price for
 *   three cars; on a phone, the same file;
 * - files that aren't a sheet, and the route's own limits;
 * - what reads a spreadsheet loads on this page alone; axe at both widths.
 *
 * Usage: node scripts/fleet-sheet-check.mjs http://localhost:3000
 * SHOTS=<folder> keeps pictures. Needs the smoke test's environment and Chrome.
 * Removes what it made.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, person } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const one = async (q, v = []) => (await db.query(q, v)).rows[0]
const s = randomUUID().slice(0, 6)
const PSLUG = `sheet-partner-${s}`
const FILE = 'tests/fixtures/cars-from-an-owner.xlsx'
const admin = person(H), owner = person(H), member = person(H)
const made = { users: [] }
let browser
const tmp = join(tmpdir(), `fleet-sheet-${s}`)
mkdirSync(tmp, { recursive: true })

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword }, '10.98.0.1')
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  made.org = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_partner, joined_as) VALUES ($1, $2, $3, true, 'partner')`, [made.org, `Ridge Road Cars ${s}`, PSLUG])
  for (const [who, role, n] of [[owner, 'owner', 2], [member, 'member', 3]]) {
    const [email, password] = [`sheet-${role}-${s}@example.com`, `Sh-${s}-Passw0rd!`]
    r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Sheet ${role}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const id = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).id
    made.users.push(id)
    await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, $3, now())`, [made.org, id, role])
    r = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.98.0.${n}`)
    if (r.status !== 200) throw new Error(`sign-in as ${role} returned ${r.status}`)
  }
  const count = async () => (await one('SELECT count(*)::int AS n FROM vehicle WHERE organization_id = $1 AND retired_at IS NULL', [made.org])).n
  const car = plate => one('SELECT * FROM vehicle WHERE organization_id = $1 AND plate = $2 AND retired_at IS NULL', [made.org, plate])

  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  const as = async (size) => {
    const phone = size === 'phone'
    const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', acceptDownloads: true })
    await ctx.addCookies(owner.cookies().split('; ').map(kv => ({ name: kv.slice(0, kv.indexOf('=')), value: kv.slice(kv.indexOf('=') + 1), url: H })))
    return ctx
  }
  const shot = async (p, name, fullPage = true) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }) }
  const axe = async (p, label) => { const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze(); check(!violations.length, `axe: ${label} (${violations.map(v => `${v.id}: ${v.nodes[0]?.target}`).join(' | ') || 'no problems'})`) }
  const fits = async (p, label) => check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${label} doesn't scroll sideways`)
  const choose = async (p, button, file) => { const [c] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: button }).first().click()]); await c.setFiles(file) }
  const errors = []
  const sent = []
  const loaded = []
  const ctx = await as('laptop')
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(e.message))
  p.on('request', (q) => { if (q.method() !== 'GET') sent.push({ url: q.url(), body: q.postData() ?? '' }); else if (/\/_nuxt\/.*\.js/.test(q.url())) loaded.push(q.url()) })

  console.log('== twenty cars from an owner\'s own spreadsheet')
  const zipCode = async () => (await Promise.all([...new Set(loaded)].map(async u => /invalid zip data/.test(await (await fetch(u)).text())))).filter(Boolean).length
  for (const path of ['/', `/admin/${PSLUG}/files`]) await p.goto(H + path, { waitUntil: 'networkidle' })
  check(loaded.length > 5 && await zipCode() === 0, 'what unpacks a spreadsheet is on no other page')
  await p.goto(`${H}/admin/${PSLUG}/cars`, { waitUntil: 'networkidle' })
  sent.length = 0
  const acts = []
  const did = async (what, work) => { acts.push(what); await work() }
  let t0 = Date.now()
  await did('press Upload a spreadsheet and choose the file', () => choose(p, /^Upload a spreadsheet$/, FILE))
  await p.getByRole('heading', { name: 'Do these match?' }).waitFor()
  check(await zipCode() === 1, 'it is on this one')
  check(/There are 20 cars in your 18 rows\./.test(await p.locator('#fleet-upload').innerText()), `it says what it found (${(await p.locator('#fleet-upload p').first().innerText()).slice(0, 90)})`)
  check(/Row 24 isn't a car/.test(await p.locator('#fleet-upload').innerText()), 'and that the total isn\'t one')
  const goes = async heading => (await p.getByRole('combobox', { name: `${heading} goes to` }).innerText()).trim()
  const matched = Object.fromEntries(await Promise.all(['Vehicle', 'No. of seats', 'Brand', 'Yr', 'Color', 'Reg. No.', 'Driver', 'Accra rate', 'Outstation', 'Qty', 'A/C', 'Driver phone'].map(async h => [h, await goes(h)])))
  check(JSON.stringify(Object.values(matched)) === JSON.stringify(['Type', 'Seats for guests', 'Make', 'Year', 'Colour', 'Number plate', 'Driver', 'A day in its area', 'A day outside it', 'How many', 'Air con', 'Leave it out']), `their column names are ours (got ${JSON.stringify(matched)})`)
  check(!(await p.locator('#fleet-upload').innerText()).includes('024 000'), 'a driver\'s phone number isn\'t shown')
  await axe(p, 'do these match'); await fits(p, 'do these match'); await shot(p, 'match-laptop')
  check(sent.length === 0, `nothing has left the page (${sent.length} requests)`)
  await did('press Check the 20 cars', () => p.getByRole('button', { name: 'Check the 20 cars' }).click())
  await p.getByText('15 of 20 cars are ready.').waitFor({ timeout: 5000 })
  const row = n => p.getByRole('group', { name: new RegExp(`^Row ${n}:`) })
  const said = [await row(8).innerText(), await row(11).innerText(), await row(15).first().innerText(), await row(20).innerText()].map(t => t.replace(/\s+/g, ' '))
  check(/Guests only, not the driver/.test(said[0]) && /That year hasn't come yet/.test(said[1]) && /The file says 3 of these\. Type this one's plate/.test(said[2]) && /An amount in cedis/.test(said[3]), 'each cell that is wrong is named, beside it')
  await axe(p, 'check before you save'); await fits(p, 'check before you save'); await shot(p, 'check-laptop')
  await did('press Save the 15 ready', () => p.getByRole('button', { name: 'Save the 15 ready' }).click())
  await p.getByText('15 cars saved').first().waitFor({ timeout: 20_000 })
  check(await count() === 15, `fifteen are saved and five wait (got ${await count()})`)
  const back = Date.now()
  await p.getByRole('button', { name: 'Back', exact: true }).click(); await p.getByRole('button', { name: 'Check the 5 cars' }).click()
  check(await p.getByRole('group', { name: /^Row \d+:/ }).count() === 5 && !/A row you have saved/.test(await p.locator('#fleet-upload').innerText()), 'back to the columns and here again: the five, and nothing about those saved')
  t0 += Date.now() - back
  await did('press Use 14', () => row(8).getByRole('button', { name: 'Use 14' }).click())
  const fix = async (n, label, v, i = 0) => did(`type ${v}`, async () => { const box = row(n).nth(i).getByLabel(label); await box.fill(v); await box.press('Tab') })
  await fix(11, 'Year', '2019')
  await fix(15, 'Number plate', 'GN 4411-18', 0)
  await fix(15, 'Number plate', 'GN 4412-18', 0)
  await fix(20, 'A day outside it', '5500')
  await did('press Save the 5 ready', () => p.getByRole('button', { name: 'Save the 5 ready' }).click())
  await p.getByRole('heading', { name: 'What guests can choose' }).waitFor({ timeout: 20_000 })
  const seconds = (Date.now() - t0) / 1000
  const typed = acts.filter(a => a.startsWith('type')).length
  check(await count() === 20 && seconds < 300, `twenty cars are on the list: ${acts.length - typed} presses and ${typed} short answers typed, ${seconds.toFixed(1)} s for this script`)
  const hiace = await car('GW 2210-19'), cruiser = await car('GT 64-17'), sorento = await car('GN 908-24')
  check(hiace?.type === 'minibus' && hiace.seats === 14 && hiace.air_con && JSON.stringify(Object.entries(hiace.price).sort()) === JSON.stringify(Object.entries({ mode: 'day', area: 'Accra', driver: 'always', driverPesewas: null, insidePesewas: 220_000, outsidePesewas: 280_000 }).sort()), `a row is a car, its price by the day in Accra (got ${JSON.stringify(hiace?.price)})`)
  check(cruiser?.make === 'Land Rover' && sorento?.price.driver === 'never', 'a make of two words, and "Self drive"')
  const bodies = sent.map(q => q.body).join('\n')
  check(sent.every(q => q.url.includes('/api/org/vehicles/sheet')) && !/024 000|example\.com|ROW\(|PK/.test(bodies), `what left the page is the cars: no file, phone number or link (${sent.length} requests)`)

  console.log('== the sheet on the page')
  await p.reload({ waitUntil: 'networkidle' })
  await axe(p, 'the sheet, laptop'); await fits(p, 'the sheet, laptop'); await p.getByRole('region', { name: 'Your cars, as a sheet' }).scrollIntoViewIfNeeded(); await shot(p, 'sheet-laptop', false)
  const cell = (label, n) => p.getByLabel(`${label}, row ${n}`, { exact: true })
  const at = async plate => Number((await p.locator(`input[aria-label^="Number plate"]`).evaluateAll((all, v) => all.findIndex(x => x.value === v) + 1, plate)))
  const rio = await at('GE 2290-22')
  await cell('Colour', rio).fill('Blue'); await cell('Colour', rio).press('Enter')
  check(await p.evaluate(() => document.activeElement?.getAttribute('aria-label')) === `Colour, row ${rio + 1}`, 'Enter goes down the column')
  // Two rows copied from Excel, pasted in the empty one
  await cell('Type', 21).evaluate((el, text) => { const d = new DataTransfer(); d.setData('text/plain', text); el.focus(); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, 'Saloon\t4\tKia\tPicanto\t2020\tWhite\tGX 1-21\r\nSaloon\t4\tKia\tPicanto\t2020\tGreen\t\r\n')
  check(await cell('Make', 22).inputValue() === 'Kia' && /Row 22 needs its number plate before it saves/.test(await p.locator('[role=status]').allInnerTexts().then(t => t.join(' '))), 'two rows pasted, and the one with no plate says so')
  await p.getByRole('button', { name: 'Save 2 cars' }).click()
  await p.getByText('2 cars saved').first().waitFor({ timeout: 15_000 })
  check((await car('GE 2290-22')).colour === 'Blue' && (await car('GX 1-21'))?.price === null && await count() === 21 && await cell('Colour', 22).inputValue() === 'Green', 'the good ones are saved; the other is still there')
  await cell('Number plate', 22).fill('GX 1-21'); await cell('Number plate', 22).press('Tab')
  check(/Another of your cars has this plate/.test(await p.locator('table').innerText()), 'a plate that is on the list is said in the cell')
  await cell('Number plate', 22).fill('GX 2-21'); await cell('Number plate', 22).press('Tab')
  await p.getByRole('button', { name: 'Save 1 car' }).click()
  await p.waitForFunction(() => !document.querySelector('[role=status]') || !/row/i.test(document.querySelector('[role=status]').textContent))
  check(await count() === 22, `both are on the list (got ${await count()})`)

  console.log('== one price for several')
  await p.getByRole('tab', { name: 'Prices' }).click()
  for (const plate of ['GX 1-21', 'GX 2-21', 'GE 2290-22']) await p.getByRole('checkbox', { name: `Pick ${plate}` }).click()
  await p.getByText('3 cars picked').waitFor()
  await p.getByLabel('How do you price these 3 cars?').click(); await p.getByRole('option', { name: 'By distance' }).click(); await p.getByRole('listbox').waitFor({ state: 'hidden' })
  await p.getByLabel('A kilometre').fill('8'); await p.getByLabel('Least for a trip').fill('120')
  await axe(p, 'prices'); await shot(p, 'prices-laptop', false)
  await p.getByRole('button', { name: 'Save for 3 cars' }).click()
  await p.getByText('3 cars saved').first().waitFor({ timeout: 15_000 })
  const kms = (await db.query(`SELECT price FROM vehicle WHERE organization_id = $1 AND plate = ANY($2)`, [made.org, ['GX 1-21', 'GX 2-21', 'GE 2290-22']])).rows
  check(kms.length === 3 && kms.every(x => x.price.mode === 'km' && x.price.kmPesewas === 800 && x.price.leastPesewas === 12_000 && !('area' in x.price)), 'all three are priced by distance, and nothing of the day price is left')

  console.log('== our own sheet, and a second upload')
  const [download] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Get our sheet' }).click()])
  const ours = join(tmp, 'ours.xlsx')
  await download.saveAs(ours)
  check(download.suggestedFilename() === `${PSLUG}-cars.xlsx`, `it has their name (${download.suggestedFilename()})`)
  await choose(p, /^Upload a file$/, ours)
  await p.getByRole('button', { name: 'Check the 22 cars' }).click()
  await p.getByText('22 are the same').waitFor({ timeout: 5000 })
  check(await p.getByRole('button', { name: 'Done' }).isVisible() && !/need you|change\b/.test(await p.locator('#fleet-upload h3').allInnerTexts().then(t => t.join(' '))), 'sent straight back there is nothing to do')
  await p.getByRole('button', { name: 'Done' }).click()
  // Theirs again as a .csv: one colour and one price changed, one new, one with a new plate, two left out
  const csv = join(tmp, 'again.csv')
  writeFileSync(csv, 'Vehicle;Seats;Make & Model;Year;Colour;Reg No;Rate in Accra;Outstation\nVan;14;Toyota Hiace;2019;Grey;gt5512 20;2200;2800\nVan;14;Toyota Hiace;2019;White;GT 5513-20;2400;2800\nVan;14;Toyota Hiace;2021;White;GT 7390-23;2200;2800\nVan;14;Ford Transit;2022;White;GT 9000-23;2500;3000\nSaloon;4;Toyota Camry;2017;Black;GR 3350-AD;800;1050\n')
  await choose(p, /^Upload a file$/, csv)
  await p.getByRole('button', { name: 'Check the 5 cars' }).click()
  check(/Say whether they come with a driver/.test(await p.locator('#fleet-upload').innerText()), 'a file with day prices that never says who drives is asked about, not guessed')
  await p.getByLabel('Do they come with a driver?').click(); await p.getByRole('option', { name: 'Always' }).click(); await p.getByRole('listbox').waitFor({ state: 'hidden' })
  await p.getByRole('button', { name: 'Check the 5 cars' }).click()
  await p.getByText('3 of 4 cars are ready.').waitFor({ timeout: 5000 }).catch(() => {})
  const plan = (await p.locator('#fleet-upload').innerText()).replace(/\s+/g, ' ')
  check(/1 needs you/.test(plan) && /2 change/.test(plan) && /1 is new/.test(plan) && /1 is the same/.test(plan) && /19 aren't in your file/.test(plan) && /It looks like your GS 7012-18, which isn't in this file/.test(plan), `it says first what it will add, change and leave (${plan.slice(0, 160)})`)
  const fresh = (await p.getByRole('region', { name: '1 new' }).innerText()).replace(/\s+/g, ' ')
  check(/GT 9000-23 White Ford Transit, 2022 \S.*14 seats.*2,500 a day in Accra.*3,000 outside it, with a driver/.test(fresh), `what is new is said in full before it is added (${fresh})`)
  await p.getByRole('button', { name: 'Leave this one out: GT 9000-23' }).click()
  check(/You left out 1 car/.test(await p.locator('#fleet-upload').innerText()) && await p.getByRole('region', { name: '1 new' }).count() === 0, 'one can be left out')
  await p.getByRole('button', { name: 'Put it back' }).click()
  await axe(p, 'a second upload'); await shot(p, 'second-laptop')
  await p.getByRole('button', { name: 'Same car, new plate' }).click()
  await p.getByRole('button', { name: 'Save the 4 ready' }).click()
  await p.getByRole('heading', { name: 'What guests can choose' }).waitFor({ timeout: 20_000 })
  check(await count() === 23 && (await car('GT 5512-20')).colour === 'Grey' && (await car('GT 5513-20')).price.insidePesewas === 240_000 && !(await car('GS 7012-18')) && (await car('GR 3350-AD'))?.model === 'Camry', `one more car, none twice, and the Camry has its new plate (got ${await count()})`)

  console.log('== rows pasted with their headings go through the same match')
  await p.reload({ waitUntil: 'networkidle' })
  await cell('Colour', 1).fill('Maroon'); await cell('Colour', 1).press('Tab')
  await cell('Make', 24).fill('Kia'); await cell('Make', 24).press('Tab')
  await cell('Type', 24).evaluate((el, text) => { const d = new DataTransfer(); d.setData('text/plain', text); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, 'Reg No\tModel\tBrand\tSeats\tVehicle\tYear\tColour\nGX 5-21\tRio\tKia\t4\tSaloon\t2020\tRed')
  await p.getByRole('heading', { name: 'Do these match?' }).waitFor({ timeout: 5000 })
  check(await goes('Reg No') === 'Number plate' && await goes('Brand') === 'Make', 'in another order than ours, each goes to its own')
  p.once('dialog', d => d.accept())
  await p.getByRole('button', { name: 'Back to your cars' }).click()
  const still = async () => await cell('Colour', 1).inputValue() === 'Maroon' && await cell('Make', 24).inputValue() === 'Kia'
  check(await still(), 'what was typed in the sheet is still there after')
  await p.route('**/api/org/vehicles/sheet**', route => route.abort())
  await p.getByRole('button', { name: 'Save 1 car' }).click()
  await p.getByText('Not saved').first().waitFor({ timeout: 5000 })
  check(await still(), 'and after a save that never arrived')
  await p.unroute('**/api/org/vehicles/sheet**')
  await p.route('**/api/org/vehicles?**', route => route.fulfill({ status: 500, body: '{}' }))
  await p.getByRole('button', { name: 'Save 1 car' }).click()
  await p.getByText('Could not load your cars').waitFor({ timeout: 8000 })
  check(await cell('Make', 24).inputValue() === 'Kia', 'and when the list can\'t be read again')
  await p.unroute('**/api/org/vehicles?**')
  await p.getByRole('button', { name: 'Try again' }).click()
  await p.getByText('Could not load your cars').waitFor({ state: 'hidden', timeout: 8000 })
  check(await cell('Colour', 1).inputValue() === 'Maroon', 'once it can, the car that was saved shows so')

  console.log('== files that aren\'t one')
  const bad = [['photo.png', Buffer.from([0x89, 0x50, 0x4E, 0x47, 0, 1, 2]), /Choose an \.xlsx or \.csv file/], ['old.xls', Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1]), /Choose an \.xlsx or \.csv file/], ['big.csv', Buffer.alloc(3 * 1024 * 1024, 'a,b\n'), /over 2 MB/], ['broken.xlsx', readFileSync(FILE).subarray(0, 4000), /couldn't read that file/]]
  for (const [name, bytes, words] of bad) {
    writeFileSync(join(tmp, name), bytes)
    await choose(p, /^Upload a file$/, join(tmp, name))
    const alert = p.getByRole('alert').filter({ hasText: words })
    await alert.waitFor({ timeout: 5000 }).catch(() => {})
    check(await alert.count() === 1, `${name}: refused in words`)
  }
  // One more with a file open: said there too
  await choose(p, /^Upload a file$/, csv)
  await p.getByRole('heading', { name: 'Do these match?' }).waitFor()
  await choose(p, /^Choose another file$/, join(tmp, 'photo.png'))
  check(await p.getByRole('alert').filter({ hasText: /Choose an \.xlsx or \.csv file/ }).waitFor({ timeout: 5000 }).then(() => true, () => false), 'a bad file chosen over another says so')
  check(!errors.length, `laptop: no page errors (${errors[0] ?? ''})`)
  await ctx.close()

  console.log('== on a phone')
  const pctx = await as('phone')
  const ph = await pctx.newPage()
  ph.on('pageerror', e => errors.push(e.message))
  await ph.goto(`${H}/admin/${PSLUG}/cars`, { waitUntil: 'networkidle' })
  await axe(ph, 'your cars, phone'); await fits(ph, 'your cars, phone')
  const again = join(tmp, 'phone.csv')
  writeFileSync(again, 'Type,Seats,Make,Model,Year,Colour,Plate\nVan,14+1,Toyota,Hiace,2016,White,GX 7-17\nSaloon,4,Kia,Rio,2020,Red,GX 8-21\n')
  await choose(ph, /^Upload a spreadsheet$/, again)
  await ph.getByRole('heading', { name: 'Do these match?' }).waitFor()
  await axe(ph, 'do these match, phone'); await fits(ph, 'do these match, phone'); await shot(ph, 'match-phone', false)
  await ph.getByRole('button', { name: 'Check the 2 cars' }).click()
  await axe(ph, 'check before you save, phone'); await fits(ph, 'check before you save, phone'); await shot(ph, 'check-phone', false)
  await ph.getByRole('button', { name: 'Use 14' }).click()
  await ph.getByRole('button', { name: 'Save the 2 ready' }).click()
  await ph.getByRole('heading', { name: 'What guests can choose' }).waitFor({ timeout: 20_000 })
  check(await count() === 25 && (await car('GX 7-17')).seats === 14, `two more from a phone (got ${await count()})`)
  check(!errors.length, `phone: no page errors (${errors[0] ?? ''})`)
  await pctx.close()

  console.log('== the route itself')
  const S = `/api/org/vehicles/sheet?slug=${PSLUG}`
  const good = { type: 'car', seats: 4, make: 'Kia', model: 'Rio', year: 2020, colour: 'Red', plate: 'GX 9-21', airCon: true, bigBags: 2, childSeats: 0, price: null }
  r = await person(H)('POST', S, { rows: [{ key: 'a', car: good }] }); check(r.status === 401, `signed out → 401 (got ${r.status})`)
  r = await member('POST', S, { rows: [{ key: 'a', car: good }] }); check(r.status === 403, `a team member → 403 (got ${r.status})`)
  r = await owner('POST', S, { rows: Array.from({ length: 301 }, (_, i) => ({ key: String(i), car: { ...good, plate: `GX ${i}-21` } })) }); check(r.status === 413, `more rows than System allows → 413 (got ${r.status})`)
  r = await owner('POST', S, { rows: [{ key: 'a', car: good }, { key: 'b', car: { ...good, plate: 'GX 10-21', year: 1900 } }, { key: 'c', car: good }, { key: 'd', id: randomUUID(), seenAt: new Date().toISOString(), car: { ...good, plate: 'GX 11-21' } }] })
  check(r.status === 200 && r.json.rows.map(x => x.ok).join() === 'true,false,false,false' && r.json.rows[1].problems[0].field === 'year' && /already/.test(r.json.rows[2].message), `each row answered by itself, whatever the page found (got ${r.status} ${JSON.stringify(r.json?.rows?.map(x => x.message ?? 'ok'))})`)
  const stale = await car('GX 9-21')
  r = await owner('POST', S, { rows: [{ key: 'a', id: stale.id, seenAt: '2020-01-01T00:00:00.000Z', car: { ...good, colour: 'Pink' } }] }); check(r.json?.rows[0].ok === false && (await car('GX 9-21')).colour === 'Red', 'a car changed since the page was opened isn\'t written over')
}
catch (e) { check(false, `stopped: ${e.stack?.split('\n').slice(0, 4).join(' ') ?? e}`) }
finally {
  await browser?.close()
  if (made.org) {
    await db.query('DELETE FROM vehicle WHERE organization_id = $1', [made.org])
    await db.query('DELETE FROM session WHERE user_id = ANY($1)', [made.users])
    await db.query('DELETE FROM organization WHERE id = $1', [made.org])
  }
  for (const id of made.users) await db.query('DELETE FROM "user" WHERE id = $1', [id])
  await db.end()
}
console.log(failures.length ? `\n${failures.length} FAILED\n${failures.map(f => `- ${f}`).join('\n')}` : '\nAll good')
process.exit(failures.length ? 1 : 0)
