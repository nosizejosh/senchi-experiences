#!/usr/bin/env node
/**
 * People around in a real browser at phone size (#935, D384, D387): the way in
 * from the booking, turning it on (the dialog's no does nothing), what others
 * are up for by keyboard and thumb, opening a table, asking, the yes and the
 * meeting place, the chat, a report and an admin reading it (#982), and turning it off. Axe at every step; nothing wider than the
 * screen, down to 320 pixels.
 *
 *   KEEP_AROUND=1 node scripts/around-check.mjs http://localhost:3000   # makes the trips
 *   node scripts/around-flow-check.mjs http://localhost:3000
 * SHOTS=<folder> keeps a picture of each step. Refuses NODE_ENV=production.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { withoutIds, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') process.exit(2)
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { trips } = JSON.parse(readFileSync('.around-keep', 'utf8'))
const [adwoa, kwesi] = trips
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
  p.setDefaultTimeout(15_000)
  return p
}
async function step(p, what, name) {
  const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(!violations.length && wide <= 0, `${what}: no axe problems and nothing wider than the screen${violations.length ? ` (${violations.map(v => `${v.id} ${v.nodes[0]?.target?.join(' ')}`).join('; ')})` : ''}${wide > 0 ? ` (${wide}px)` : ''}`)
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
}
const at = t => `${H}/around/${t.code}?token=${encodeURIComponent(t.token)}`
const h = (p, name) => p.getByRole('heading', { name, exact: true })

try {
  const p = await phone()
  await p.goto(`${H}/booking/${adwoa.code}?token=${encodeURIComponent(adwoa.token)}`, { waitUntil: 'networkidle' })
  await p.getByRole('tab', { name: 'Group' }).click()
  const way = p.getByRole('link', { name: /People around/ })
  expect(await way.isVisible(), 'the booking has the way in')
  await way.click()
  await h(p, 'Meet people on your trip').waitFor()
  expect(await p.locator('.seen').getByText('Adwoa').isVisible() && await p.getByText('somewhere in the Eastern Region').isVisible() && !(await p.content()).includes('Aroundcheck'), 'off: what others would see, with the first name only')
  await step(p, 'turning it on', '1-off')
  const go = p.getByRole('button', { name: 'Turn it on for this trip' })
  await go.click()
  await p.getByRole('alert').filter({ hasText: 'Pick at least one' }).waitFor()
  expect(await p.evaluate(() => document.activeElement?.value) === 'lake-day', 'nothing picked: it says so, and focus is on the first to pick')
  for (const u of ['Early hike', 'Dinner out', 'Lake day']) await p.locator('.chip', { hasText: u }).click()
  expect(await p.getByRole('checkbox', { name: 'Live music' }).isDisabled(), 'three picked is the most')
  await go.click()
  await h(p, 'Are you 18 or over?').waitFor()
  await step(p, 'the 18-and-over dialog', '2-adult')
  await p.getByRole('button', { name: 'Not for me' }).click()
  await h(p, 'Are you 18 or over?').waitFor({ state: 'detached' })
  await p.reload({ waitUntil: 'networkidle' })
  expect(await h(p, 'Meet people on your trip').isVisible(), '"Not for me" turns nothing on')
  for (const u of ['Early hike', 'Dinner out']) await p.locator('.chip', { hasText: u }).click()
  await go.click()
  await p.getByRole('button', { name: 'Yes, turn it on' }).click()
  await h(p, 'What are you up for?').waitFor()
  expect(await p.evaluate(() => document.activeElement?.tagName) === 'H1', 'on, and focus is on the page\'s heading')
  expect(await p.getByRole('radio', { name: /Early hike.*4 up for it/s }).isChecked(), 'it opens on what they picked, with how many are up for it')
  expect(!/Kwesi|Mansa|Fiifi|Akua/.test(await p.content()), 'and names nobody')
  await step(p, 'what others are up for', '3-on')
  const sizes = await p.locator('.bubble').evaluateAll(els => els.map((e) => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2, b.width / 2] }))
  expect(sizes.length === 5 && sizes.every(b => b[2] >= 24) && sizes.every((a, i) => sizes.every((b, j) => i === j || Math.hypot(a[0] - b[0], a[1] - b[1]) > a[2] + b[2] - 4)), 'five bubbles, big enough to tap, none over another')

  await p.getByRole('button', { name: 'Change what you\'re up for' }).click()
  await h(p, 'Change it').waitFor()
  await p.locator('.chip', { hasText: 'Live music' }).click()
  await p.getByRole('button', { name: 'Save' }).click()
  expect(await p.getByText('Early hike, Dinner out, Live music').waitFor({ timeout: 5000 }).then(() => true, () => false), 'what I\'m up for can be changed without turning it off')

  // Kwesi opens a table
  const k = await phone()
  await k.goto(at(kwesi), { waitUntil: 'networkidle' })
  await k.getByRole('button', { name: 'Open a table' }).click()
  await h(k, 'Open a table').waitFor()
  await k.locator('.chip', { hasText: '1' }).first().click()
  await step(k, 'opening a table', '4-open')
  await k.getByRole('button', { name: 'Open it' }).click()
  await h(k, 'Your table').waitFor()
  expect(await h(k, 'Zz check walk').isVisible(), 'the table is open')

  const ask = p.getByRole('button', { name: /^Ask to join Kwesi: Early hike, .* in the morning$/ })
  expect(await ask.waitFor({ timeout: 26_000 }).then(() => true, () => false), 'a page left open finds the new table by itself')
  await step(p, 'a table', '5-table')
  expect(await p.getByText('About GH₵240 a person').isVisible() && await p.getByText('1 of 1 seats left').isVisible() && !/secretmark|07:30|235/.test(withoutIds(await p.locator('.table').innerText())) && !(await p.locator('.table').innerText()).includes('Zz check walk'), 'about what it costs and its seats; not what, when, or where to meet')
  // By keyboard: the bubbles are radio buttons
  await p.getByRole('radio', { name: /Early hike/ }).focus()
  await p.keyboard.press('ArrowRight')
  expect(await h(p, 'Dinner out, while you\'re here').isVisible(), 'an arrow key moves to the next, and its tables show')
  await p.keyboard.press('ArrowLeft')
  await ask.click()
  await p.getByText('Kwesi hasn\'t answered yet.').waitFor()
  expect(await p.evaluate(() => document.activeElement?.id) === 'ar-asked', 'asked: focus goes to where it now stands')
  await k.goto(`${H}/booking/${kwesi.code}?token=${encodeURIComponent(kwesi.token)}`, { waitUntil: 'networkidle' })
  await k.getByRole('tab', { name: 'Group' }).click()
  await k.getByRole('link', { name: /Someone wants to join your table/ }).click()
  await h(k, 'Someone would like a seat').waitFor()
  await step(k, 'someone asks', '6-asked')
  await k.getByRole('button', { name: 'Yes to Adwoa' }).click()
  await k.getByText('Adwoa is joining you.').waitFor()
  await p.reload({ waitUntil: 'networkidle' })
  expect(await p.getByText('Meet at secretmark gate.').isVisible() && await h(p, 'Zz check walk').isVisible() && await p.getByText('GH₵235 a person', { exact: true }).isVisible() && /^\/plan\/lake-day-out\?with=|^\/plan\/anniversary/.test(await p.getByRole('link', { name: /^Book your place/ }).getAttribute('href')), 'after the yes: what it is, when, the price, where to meet, and the way to book')
  await step(p, 'after the yes', '7-yes')
  const small = await phone({ width: 320, height: 640 })
  await small.goto(at(adwoa), { waitUntil: 'networkidle' })
  await step(small, 'on a very small phone', '8-small')
  const lap = await phone({ width: 1280, height: 860 })
  await lap.goto(at(adwoa), { waitUntil: 'networkidle' })
  await step(lap, 'on a laptop', '9-laptop')

  // The chat after the yes (#982, D409)
  await p.getByRole('link', { name: /Write to Kwesi/ }).click()
  await h(p, 'Kwesi').waitFor()
  await step(p, 'an empty chat', '10-chat-empty')
  const say = async (who, words) => {
    await who.getByLabel(/^Message /).fill(words)
    await who.keyboard.press('Enter')
    await who.locator('.mine .say').last().filter({ hasText: words.slice(0, 12) }).waitFor()
  }
  await say(p, 'Hi! First time up there?')
  expect(await p.getByLabel(/^Message /).inputValue() === '' && await p.evaluate(() => document.activeElement?.id) === 'ar-say', 'sent: the box is empty, and still has the focus')
  await k.goto(`${H}/booking/${kwesi.code}?token=${encodeURIComponent(kwesi.token)}`, { waitUntil: 'networkidle' })
  await k.getByRole('tab', { name: 'Group' }).click()
  await k.getByRole('link', { name: /1 new message in People around/ }).click()
  await k.getByRole('link', { name: /Write to Adwoa.*1 new message/s }).click()
  await h(k, 'Adwoa').waitFor()
  await say(k, 'Yes! Call me on')
  await k.getByLabel(/^Message /).fill('It is 024 555 0199')
  await k.getByRole('button', { name: 'Send' }).click()
  await k.getByText('I left a phone number out of that message.').waitFor()
  expect(await p.getByText('I left a phone number out of that message.').waitFor({ timeout: 12_000 }).then(() => true, () => false) && !/555\s?0199/.test(await p.content()), 'a chat left open gets what they write by itself, and never the number')
  await step(p, 'a chat', '11-chat')
  for (let i = 0; i < 12; i++) await p.request.post(`${H}/api/bookings/${adwoa.code}/around/chats/${p.url().match(/chat\/([\w-]+)/)[1]}`, { data: { token: adwoa.token, act: { do: 'say', id: crypto.randomUUID(), text: `Line ${i + 1}` } } })
  await p.getByText('Line 12').waitFor()
  await p.waitForFunction(() => { const b = document.querySelector('.box-bar').getBoundingClientRect(); const m = [...document.querySelectorAll('.say')].at(-1).getBoundingClientRect(); return m.bottom <= b.top && m.top > 0 }, null, { timeout: 5000 }).then(() => expect(true, 'the newest message is above the box, not under it'), () => expect(false, 'the newest message is above the box, not under it'))
  await small.goto(p.url(), { waitUntil: 'networkidle' })
  await step(small, 'a chat on a very small phone', '12-chat-small')
  await lap.goto(p.url(), { waitUntil: 'networkidle' })
  await step(lap, 'a chat on a laptop', '13-chat-laptop')

  // Report, from a message
  await p.getByRole('button', { name: /^Report this message from Kwesi/ }).first().click()
  await h(p, 'What happened?').waitFor()
  await step(p, 'block or report', '14-report')
  await p.getByRole('button', { name: 'Report and block' }).click()
  expect(await p.getByRole('alert').filter({ hasText: 'Choose what happened' }).waitFor({ timeout: 4000 }).then(() => true, () => false), 'nothing chosen: it says so')
  await p.getByRole('radio', { name: 'They asked for money' }).check()
  await p.getByRole('button', { name: 'Report and block' }).click()
  await p.getByText('Kwesi can\'t see you or write to you').waitFor()
  expect(await p.getByLabel(/^Message /).count() === 0 && await p.evaluate(() => document.activeElement?.getAttribute('role')) === 'status', 'reported: the box is gone, and focus is on what happens next')
  await step(p, 'after a report', '15-reported')
  await k.goto(at(kwesi), { waitUntil: 'networkidle' })
  expect(await k.getByText('People around is paused for you').isVisible() && !/report/i.test(await k.locator('article > .note').innerText()), 'whoever was reported reads that it is paused, and not why')
  await step(k, 'paused', '16-paused')

  // An admin reads it
  const s = await phone({ width: 1280, height: 900 })
  const email = process.env.NUXT_SUPER_ADMIN_EMAILS.split(',')[0].trim()
  await s.request.post(`${H}/api/auth/sign-in/email`, { data: { email, password: process.env.NUXT_SUPER_ADMIN_INITIAL_PASSWORD }, headers: { origin: H } })
  await s.goto(`${H}/admin/82brands/system/people-around`, { waitUntil: 'networkidle' })
  await s.getByRole('button', { name: /^Read the chat: They asked for money, about Kwesi$/ }).click()
  await s.getByText('the message reported').waitFor()
  await step(s, 'an admin reads the chat', '17-system')
  const db0 = new pg.Client({ connectionString: process.env.NUXT_DATABASE_URL })
  await db0.connect()
  await s.getByRole('radio', { name: /Let others see them again/ }).click()
  await s.getByLabel('Why').fill('Nothing in it')
  await withTwoStep(db0, email, async () => {
    await s.getByRole('button', { name: 'Save' }).click()
    await s.getByText('Kwesi can be seen again').first().waitFor()
  })
  await db0.end()
  await k.reload({ waitUntil: 'networkidle' })
  expect(await h(k, 'What are you up for?').isVisible() && !/Adwoa/.test(await k.locator('.want, .table').allInnerTexts().then(x => x.join())), 'settled: Kwesi is back, and Adwoa isn\'t his to see')

  await k.getByRole('button', { name: 'Close this table: Zz check walk' }).click()
  await h(k, 'Your table').waitFor({ state: 'detached' })
  await p.goto(at(adwoa), { waitUntil: 'networkidle' })
  expect(await p.getByRole('link', { name: /Kwesi.*Closed. You can still read it, or report it/s }).isVisible(), 'the closed chat is still on the page')
  expect(await p.getByText('Zz check walk: the table you were joining has closed. If you booked your own place, it still stands.').isVisible(), 'closed: whoever asked reads so')
  await p.getByRole('button', { name: 'Turn off' }).click()
  await h(p, 'Meet people on your trip').waitFor()
  expect(true, 'turned off')

  // The switches
  const a = await phone({ width: 1280, height: 900 })
  await a.request.post(`${H}/api/auth/sign-in/email`, { data: { email: process.env.NUXT_SUPER_ADMIN_EMAILS.split(',')[0].trim(), password: process.env.NUXT_SUPER_ADMIN_INITIAL_PASSWORD }, headers: { origin: H } })
  await a.goto(`${H}/admin/82brands/system/planner`, { waitUntil: 'networkidle' })
  expect(await a.getByText('Others can see a guest from').isVisible(), 'System → Planner has the switch and the numbers')
  // A host's own settings, as one of its people: the check's admin joins it for this look
  const db = new pg.Client({ connectionString: process.env.NUXT_DATABASE_URL })
  await db.connect()
  const joined = (await db.query(`INSERT INTO member (id, organization_id, user_id, role) SELECT gen_random_uuid(), o.id, u.id, 'owner' FROM organization o, "user" u WHERE o.slug = 'senchi' AND u.email = $1 AND NOT EXISTS (SELECT 1 FROM member m WHERE m.organization_id = o.id AND m.user_id = u.id) RETURNING id`, [process.env.NUXT_SUPER_ADMIN_EMAILS.split(',')[0].trim()])).rows[0]
  await a.goto(`${H}/admin/senchi/settings/booking-rules`, { waitUntil: 'networkidle' })
  expect(await a.getByText('Offer it to your guests').first().waitFor({ timeout: 8000 }).then(() => true, () => false), 'and the host has its own')
  if (SHOTS) await a.screenshot({ path: `${SHOTS}/a1-host.png`, fullPage: true })
  if (joined) await db.query('DELETE FROM member WHERE id = $1', [joined.id])
  await db.end()
  expect(!errors.length, `no script error on the way${errors.length ? `: ${errors[0]}` : ''}`)
}
catch (e) {
  expect(false, `the walk ran to its end: ${e.message.split('\n').slice(0, 4).join(' ')}`)
}
await browser.close()
console.log(failed ? `\n${failed} failed` : '\nPeople around walks through')
process.exit(failed ? 1 : 0)
