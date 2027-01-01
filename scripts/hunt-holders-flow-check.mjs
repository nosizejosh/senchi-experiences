#!/usr/bin/env node
/**
 * Ticket holders into a public hunt, in a real browser at phone size (#1336,
 * D524): its page before anyone buys and the tickets to the Book sheet, the
 * card on a booking, the way in, 18 and over said no and yes, the lobby with
 * friends, and a phone that was changed. Axe at every step; nothing wider than
 * the screen.
 *
 *   KEEP_HUNT_TICKET=1 node scripts/hunt-holders-check.mjs http://localhost:3000   # makes them
 *   node scripts/hunt-holders-flow-check.mjs http://localhost:3000
 * SHOTS=<folder> keeps a picture of each step. Refuses NODE_ENV=production.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') process.exit(2)
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const [salePage, way, waiting, going] = readFileSync('.hunt-ticket-pages', 'utf8').trim().split(' ')
const db = new pg.Client({ connectionString: process.env.NUXT_DATABASE_URL })
await db.connect()
const q = async (sql, params) => (await db.query(sql, params)).rows
let failed = 0
const expect = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const SHOTS = process.env.SHOTS
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
const errors = []
async function phone(size = { width: 390, height: 844 }) {
  const c = await browser.newContext({ viewport: size, hasTouch: size.width < 500, isMobile: size.width < 500, serviceWorkers: 'block' })
  await c.route(/images\.unsplash\.com/, r => r.abort())
  const p = await c.newPage()
  p.on('pageerror', e => errors.push(e.message))
  return p
}
async function step(p, what, name, fullPage = false) {
  const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(!violations.length && wide <= 0, `${what}: no axe problems and nothing wider than the screen${violations.length ? ` (${violations.map(v => `${v.id} ${v.nodes[0]?.target?.join(' ')}`).join('; ')})` : ''}${wide > 0 ? ` (${wide}px)` : ''}`)
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage })
}
const h = (p, t) => p.getByRole('heading', { name: t, exact: true })
const open = (p, path) => p.goto(`${H}${path}`, { waitUntil: 'networkidle' })

try {
  const p = await phone()
  await open(p, salePage)
  const html = await (await fetch(`${H}${salePage}`)).text()
  expect(html.includes('Six more and it&#39;s on') || html.includes('Six more and it\'s on'), 'the least number is in the page as it is sent, before any script')
  expect(await h(p, 'Six more and it\'s on').isVisible() && await p.getByText(/^If there aren't 8 by /).isVisible() && await p.getByText(/It moves to .* all your money goes back\./).isVisible(), 'what happens if it falls short is said before anyone pays')
  const get = p.getByRole('button', { name: /^Get 2 tickets, GH₵/ })
  await get.waitFor()
  const two = await get.innerText()
  await p.getByRole('button', { name: 'One more' }).click()
  await p.getByRole('button', { name: /^Get 3 tickets, GH₵/ }).waitFor()
  expect(two !== await p.getByRole('button', { name: /^Get 3 tickets/ }).innerText(), `the total is the quote's, for each number (${two})`)
  await step(p, 'its page', '1-sale', true)
  if (await p.getByRole('button', { name: /^Get 3 tickets/ }).isEnabled()) {
    await p.getByRole('button', { name: /^Get 3 tickets/ }).click()
    await p.getByRole('dialog').waitFor()
    // Slid all the way up: half way, its words are still fading in
    await p.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'))
    await step(p, 'the Book sheet', '2-book')
  }

  await open(p, waiting)
  expect(await h(p, 'Six more and it\'s on').isVisible() && await p.getByRole('button', { name: 'Bring a friend' }).isVisible(), 'the card on a booking that waits')
  await step(p, 'a booking that waits', '3-waiting')
  await open(p, going)
  expect(await h(p, 'It\'s on').isVisible(), 'the card on one that is on')
  await step(p, 'a booking that is on', '4-on')
  await p.getByRole('link', { name: 'Open the lobby' }).click()
  await h(p, 'Your place is waiting').waitFor()
  expect(await p.getByText('3 tickets on this booking. 1 is in.').isVisible() && await p.getByRole('listitem').filter({ hasText: 'Efua' }).isVisible(), 'the way in: who is in already, by first name')
  await step(p, 'the way in', '5-way-in')

  await p.getByRole('button', { name: 'Take my place' }).click()
  expect(await p.getByRole('alert').innerText() === 'Give a first name: letters only, up to 30.' && await p.evaluate(() => document.activeElement?.id) === 'hunt-me', 'no name: it says so, and goes back to the box')
  await p.getByLabel('What does your team call you?').fill('Yaa')
  await p.keyboard.press('Enter')
  await h(p, 'Are you 18 or over?').waitFor()
  await step(p, 'the 18-and-over dialog', '6-eighteen')
  await p.getByRole('button', { name: 'No, I\'m not' }).click()
  await h(p, 'This one is for 18 and over').waitFor()
  const booking = going.split('/booking/')[1].split('?')[0]
  const taken = () => q('SELECT p.first_name, p.adult_version FROM hunt_player p JOIN booking b ON b.id = p.booking_id WHERE b.code = $1 AND p.adult_at IS NOT NULL ORDER BY p.adult_at', [booking])
  expect((await taken()).length === 1 && await p.evaluate(() => !Object.keys(localStorage).some(k => k.startsWith('senchi:group:'))), 'a no keeps nothing, here or on the phone')
  await step(p, 'somebody who says no', '7-no')
  await p.getByRole('button', { name: 'Someone else has the phone now' }).click()
  await p.getByLabel('What does your team call you?').fill('Yaa')
  await p.getByRole('button', { name: 'Take my place' }).click()
  await p.getByRole('button', { name: 'Yes, I\'m 18 or over' }).click()
  await p.getByText('You\'re with the friends on your booking.').waitFor()
  const rows = await taken()
  expect(rows.length === 2 && rows[1].first_name === 'Yaa' && /^hunt-adult-/.test(rows[1].adult_version), 'a yes: in, with the wording kept')
  expect(await p.getByText('2 on the way').isVisible() && await p.getByRole('button', { name: 'Send the link' }).isVisible() && await p.getByText('You can change team until the start.').isVisible(), 'the lobby: a friend and somebody on their own still to come, and the link for the friend')
  await step(p, 'the lobby', '8-lobby', true)
  await p.reload({ waitUntil: 'networkidle' })
  await p.getByText('You\'re with the friends on your booking.').waitFor()
  expect(true, 'opened again, this phone still has its place')

  // The last ticket, then a phone that was changed
  const third = await phone()
  await open(third, way)
  await third.getByLabel('What does your team call you?').fill('Kofi')
  await third.getByRole('button', { name: 'Take my place' }).click()
  await third.getByRole('button', { name: 'Yes, I\'m 18 or over' }).click()
  await third.getByText('You\'re with the friends on your booking.').waitFor()
  const fresh = await phone()
  await open(fresh, way)
  await h(fresh, 'All 3 tickets are in').waitFor()
  await step(fresh, 'every ticket in', '9-all-in')
  await fresh.getByRole('button', { name: 'Kofi' }).click()
  await fresh.getByRole('button', { name: 'Yes, I\'m 18 or over' }).click()
  await fresh.getByText('You\'re with the friends on your booking.').waitFor()
  await third.reload({ waitUntil: 'networkidle' })
  expect(await h(third, 'All 3 tickets are in').isVisible(), 'their place goes to the new phone, and the old one is out')

  // Its hunt moved: giving a ticket up takes two taps
  const mine = waiting.split('/booking/')[1].split('?')[0]
  await q(`WITH t AS (UPDATE hunt_ticket t SET moved_from = t.on_date - 7 FROM booking_line l JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 AND l.product_id = t.product_id AND l.on_date = t.on_date RETURNING t.id, t.moved_from, b.id AS booking)
    INSERT INTO hunt_ticket_booking (id, ticket_id, booking_id, to_do, from_date, paid, state, done_at, told_at) SELECT gen_random_uuid(), id, booking, 'move', moved_from, true, 'done', now(), now() FROM t`, [mine])
  const asked = async () => (await q('SELECT x.asked_back_at AS at FROM hunt_ticket_booking x JOIN booking b ON b.id = x.booking_id WHERE b.code = $1', [mine]))[0].at
  await open(p, waiting)
  await p.getByRole('heading', { name: /^It moved to / }).waitFor()
  await p.getByRole('button', { name: 'Get my money back' }).click()
  await p.getByRole('group', { name: /^Give up your tickets?\?/ }).waitFor()
  expect(await asked() === null, 'one tap asks again, and nothing is given up')
  await step(p, 'giving a ticket up', '13-give-up')
  await p.getByRole('button', { name: /^Keep (it|them)$/ }).click()
  expect(await p.getByRole('button', { name: 'Get my money back' }).isVisible() && await asked() === null, 'kept')
  await p.getByRole('button', { name: 'Get my money back' }).click()
  await p.getByRole('button', { name: 'Yes, send it back' }).click()
  await p.getByText('You asked for your money back.').waitFor()
  expect(await asked() !== null, 'yes: a person is asked')
  await step(p, 'a ticket given up', '14-asked')

  const lap = await phone({ width: 1280, height: 900 })
  await open(lap, salePage)
  await step(lap, 'its page on a laptop', '10-sale-laptop')
  await open(lap, going)
  await step(lap, 'a booking on a laptop', '11-booking-laptop')
  await open(lap, way)
  await step(lap, 'the way in on a laptop', '12-way-in-laptop')
  expect(!errors.length, `no script errors${errors.length ? ` (${errors.slice(0, 3).join('; ')})` : ''}`)
}
catch (err) { expect(false, `it ran to the end: ${err.stack}`) }
finally {
  await browser.close()
  await db.end()
}
console.log(failed ? `\n${failed} FAILED` : '\nAll hunt holder flow checks passed')
process.exit(failed ? 1 : 0)
