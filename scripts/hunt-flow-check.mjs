#!/usr/bin/env node
/**
 * A hunt in a real browser at phone size (#934, D383): the way in from the
 * plan, the lobby, saying yes, the start by the server's clock on a phone
 * whose own is wrong, a card's word, the two views, the result, one called
 * off, and 82Brands' page with its cards. Axe at every step; nothing wider
 * than the screen.
 *
 *   KEEP_HUNT=1 node scripts/hunt-check.mjs http://localhost:3000   # makes the hunt
 *   node scripts/hunt-flow-check.mjs http://localhost:3000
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
const { code, id, tokens } = JSON.parse(readFileSync('.hunt-keep', 'utf8'))
const db = new pg.Client({ connectionString: process.env.NUXT_DATABASE_URL })
await db.connect()
const q = async (sql, params) => (await db.query(sql, params)).rows
let failed = 0
const expect = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const SHOTS = process.env.SHOTS
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const errors = []
async function phone(token, size = { width: 390, height: 844 }) {
  const c = await browser.newContext({ viewport: size, hasTouch: size.width < 500, isMobile: size.width < 500, serviceWorkers: 'block' })
  await c.route(/images\.unsplash\.com/, r => r.abort())
  if (token) await c.addInitScript(([k, v]) => localStorage.setItem(k, v), [`senchi:group:${code}`, token])
  const p = await c.newPage()
  p.on('pageerror', e => errors.push(e.message))
  return p
}
async function step(p, what, name) {
  const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(!violations.length && wide <= 0, `${what}: no axe problems and nothing wider than the screen${violations.length ? ` (${violations.map(v => `${v.id} ${v.nodes[0]?.target?.join(' ')}`).join('; ')})` : ''}${wide > 0 ? ` (${wide}px)` : ''}`)
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` })
}
const h1 = (p, t) => p.getByRole('heading', { name: t, exact: true })

try {
  const words = (await q('SELECT treasures FROM hunt WHERE id = $1', [id]))[0].treasures.map(t => t.word)
  await q(`UPDATE hunt SET starts_at = now() + interval '20 minutes', ends_at = now() + interval '80 minutes', version = version + 1 WHERE id = $1`, [id])

  const out = await phone(null)
  await out.goto(`${H}/hunt/${code}`, { waitUntil: 'networkidle' })
  expect(await out.getByText('Only the people in the plan can see its hunt.').isVisible() && !(await out.content()).includes('Garden hunt'), 'without a place in the plan: how to join, and not even its name')
  await step(out, 'outside the plan', '0-outside')

  const p = await phone(tokens[0])
  await p.goto(`${H}/g/${code}`, { waitUntil: 'networkidle' })
  const way = p.getByRole('link', { name: /Garden hunt/ })
  expect(await way.isVisible(), 'the plan\'s page has the way in')
  await way.click()
  await h1(p, 'Garden hunt').waitFor()
  expect(/^1\d:\d\d$|^20:00$/.test((await p.getByRole('timer').innerText()).trim()), `the lobby counts down (${await p.getByRole('timer').innerText()})`)
  await step(p, 'the lobby', '1-lobby')
  const ready = p.getByRole('button', { name: 'I\'m ready' })
  expect(await ready.isDisabled(), 'ready waits for a yes to every line')
  for (const b of await p.getByRole('checkbox').all()) await b.check()
  await ready.click()
  await p.getByText('You\'re ready.').waitFor()
  expect(true, 'ready said, and shown')
  await p.getByRole('button', { name: 'Rename' }).click()
  await p.getByLabel('Your team\'s name').fill('Team 2')
  await p.getByRole('button', { name: 'Save' }).click()
  expect(await p.getByText('Another team has that name.').waitFor({ timeout: 4000 }).then(() => true, () => false), 'a refusal says why, on the page')
  await p.getByLabel('Your team\'s name').fill('The Lost Goats')
  await p.getByRole('button', { name: 'Save' }).click()
  await h1(p, 'The Lost Goats').waitFor()
  expect(true, 'the team has its name')

  // The start: this phone's clock is 7 minutes slow, and the page still turns at the server's second
  const slow = await phone(tokens[1])
  await slow.addInitScript(() => { const now = Date.now.bind(Date); Date.now = () => now() - 7 * 60_000 })
  await slow.goto(`${H}/hunt/${code}`, { waitUntil: 'networkidle' })
  for (const b of await slow.getByRole('checkbox').all()) await b.check()
  await slow.getByRole('button', { name: 'I\'m ready' }).click()
  await slow.getByText('You\'re ready.').waitFor()
  await q(`UPDATE hunt SET starts_at = now() + interval '6 seconds', version = version + 1 WHERE id = $1`, [id])
  await Promise.all([p.reload(), slow.reload()])
  const t0 = Date.now()
  await Promise.all([p, slow].map(x => x.getByRole('button', { name: 'I found a card' }).waitFor({ timeout: 14_000 }).catch(() => {})))
  expect(await slow.getByRole('button', { name: 'I found a card' }).isVisible() && Date.now() - t0 < 11_000, `it starts at the server's second, on a phone 7 minutes slow too (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
  await h1(p, 'No flags yet').waitFor()
  await step(p, 'the Hunt view', '2-hunt')
  const spots = await p.locator('.spot').evaluateAll(els => els.map((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height] }))
  expect(spots.length === 4 && spots.every(b => b[2] >= 44 && b[3] >= 44) && spots.every((a, i) => spots.every((b, j) => i === j || Math.hypot(a[0] - b[0], a[1] - b[1]) > 40)), 'four spots, each big enough to tap and apart from the next')
  const [bar, line] = await p.evaluate(() => ['.dock', '.says'].map(s => document.querySelector(s).getBoundingClientRect())).then(([d, s]) => [d.top, s.bottom])
  expect(line < bar, `what a spot says is above the bar (${Math.round(line)} of ${Math.round(bar)})`)
  expect(await p.getByText('Cross the road only where Abena Marshal stands.').isVisible() && await p.getByRole('link', { name: /^Call (Kofi|Abena) Marshal/ }).count() === 2, 'while it is on: where to cross, what to keep away from, and every marshal to call')
  await p.locator('.spot').first().tap()
  expect(await p.locator('.says').getByText('Hint for huntaa').isVisible(), 'a spot tapped gives its hint')

  await p.getByRole('button', { name: 'I found a card' }).click()
  const box = p.getByLabel('Stop, then type its word and number.')
  await box.fill('goat 11')
  await p.getByRole('button', { name: 'We found it' }).click()
  await p.getByRole('alert').filter({ hasText: 'isn\'t on a card' }).waitFor()
  await step(p, 'a wrong word', '3-word')
  await box.fill(words[0].toLowerCase())
  await box.press('Enter')
  await p.getByText('Found. Your flag is up.').waitFor()
  expect(await p.evaluate(() => document.activeElement?.id) === 'w-h', 'a find opens its story, and focus is on its name')
  await step(p, 'a find', '4-found')
  await p.getByRole('button', { name: 'Back to the hunt' }).click()
  const wait = p.getByRole('button', { name: /^Your next find counts from \d\d:\d\d$/ })
  await wait.waitFor()
  expect(await wait.isDisabled(), 'the next one waits, and the button says until when')
  await p.getByRole('button', { name: 'Leaderboard' }).click()
  expect(await h1(p, 'You\'re ahead by one').isVisible(), 'Leaderboard says how we stand')
  await step(p, 'the Leaderboard view', '5-board')
  await p.getByRole('button', { name: 'Hunt', exact: true }).click()
  expect(await h1(p, 'Three treasures have no flag yet').isVisible(), 'and back to Hunt: the same hunt')
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/6-flag.png` })

  // A clip (#1337): filmed with a stand-in camera and shared to a stand-in share sheet
  const filming = await phone(tokens[0])
  const sent = []
  filming.on('request', y => { if (y.method() !== 'GET') sent.push(`${y.method()} ${new URL(y.url()).pathname} ${y.postData() ?? ''}`.trim()) })
  await filming.addInitScript(() => {
    window.__shared = []
    const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => { window.lastStream = await ask(c); return window.lastStream }
    window.__refuse = true
    navigator.canShare = () => true
    navigator.share = async (d) => {
      if (window.__refuse) {
        window.__closed = true
        throw new DOMException('closed', 'AbortError')
      }
      window.__shared.push({ text: d.text, type: d.files[0].type, name: d.files[0].name, size: d.files[0].size })
    }
  })
  await filming.goto(`${H}/hunt/${code}`, { waitUntil: 'networkidle' })
  const clips = async () => (await q('SELECT clips_shared AS n FROM hunt WHERE id = $1', [id]))[0].n
  await h1(filming, 'Film where you found it').waitFor()
  expect(await clips() === 0, 'a hunt starts its count at nought')
  await filming.getByRole('button', { name: 'Film a clip' }).scrollIntoViewIfNeeded()
  await step(filming, 'the way to film', 'c1-film')
  await filming.getByRole('button', { name: 'Film a clip' }).click()
  const rec = filming.getByRole('button', { name: 'Record a clip, up to 20 seconds, no sound' })
  await rec.waitFor()
  await filming.waitForFunction(() => !document.querySelector('.rec')?.disabled)
  await rec.click()
  await filming.getByText('2 of 20 seconds').waitFor({ timeout: 15_000 })
  await step(filming, 'filming', 'c2-camera')
  await filming.getByRole('button', { name: 'Stop recording' }).click()
  await h1(filming, 'Your clip').waitFor()
  const dark = () => filming.evaluate(() => window.lastStream.getTracks().every(t => t.readyState === 'ended') && !window.lastStream.getAudioTracks().length)
  expect(await dark(), 'with a clip made, the camera is off')
  expect(await filming.getByText('I never get the clip, or who shared it.').isVisible() && await filming.getByRole('button', { name: 'Add to our album' }).count() === 0, 'its sheet says what is counted')
  await step(filming, 'the clip', 'c3-clip')
  await filming.getByRole('button', { name: 'Share it' }).click()
  await filming.waitForFunction(() => window.__closed)
  expect(await clips() === 0 && !sent.length, 'the share sheet closed again: nothing counted, nothing sent')
  await filming.evaluate(() => { window.__refuse = false })
  const counted = filming.waitForResponse(y => y.url().endsWith('/clip'))
  await filming.getByRole('button', { name: 'Share it' }).click()
  expect((await counted).status() === 204, 'counted once it was shared')
  await filming.getByRole('button', { name: 'Share it' }).click()
  await filming.waitForFunction(() => window.__shared.length === 2)
  const [went] = await filming.evaluate(() => window.__shared)
  expect(/^video\//.test(went.type) && went.size > 1000 && went.text.startsWith('Our treasure hunt, Garden hunt: http'), `the phone shares the clip itself (${went.type}, ${went.text})`)
  expect(await clips() === 1 && sent.join() === `POST /api/hunts/${code}/clip`, `one clip, shared twice, counts once, and only that leaves the phone (${await clips()}; ${sent.join(', ')})`)
  await filming.getByRole('button', { name: 'Throw it away and go back' }).click()
  await rec.waitFor()
  await filming.waitForFunction(() => !document.querySelector('.rec')?.disabled)
  expect(!await dark(), 'thrown away, it is on again')
  await filming.getByRole('button', { name: 'Close the camera' }).click()
  expect(await filming.waitForFunction(() => window.lastStream.getTracks().every(t => t.readyState === 'ended'), null, { timeout: 5000 }).then(() => true, () => false), 'and off once it closes')
  expect(await h1(filming, 'Film where you found it').isVisible() && await filming.evaluate(() => document.activeElement?.textContent?.includes('Film a clip')), 'closed: back at the hunt, where they were')

  const lap = await phone(tokens[0], { width: 1280, height: 860 })
  await lap.goto(`${H}/hunt/${code}`, { waitUntil: 'networkidle' })
  await h1(lap, 'Three treasures have no flag yet').waitFor()
  await step(lap, 'on a laptop', '7-laptop')

  await q(`UPDATE hunt SET ends_at = now() - interval '1 second', version = version + 1 WHERE id = $1`, [id])
  await p.reload({ waitUntil: 'networkidle' })
  await h1(p, 'You win it').waitFor()
  expect(await p.getByText('Lunch').isVisible() && await p.locator('.story').count() === 4, 'the result: who won, the prize and every story')
  expect(await p.getByRole('heading', { name: 'Film your team' }).isVisible(), 'and a clip of the team')
  await step(p, 'the result', '8-over', true)

  await q(`UPDATE hunt SET ends_at = now() + interval '1 hour', stopped_at = now(), stopped_reason = 'Rain is coming: meet at the gate', version = version + 1 WHERE id = $1`, [id])
  await p.reload({ waitUntil: 'networkidle' })
  expect(await p.getByText('Rain is coming: meet at the gate').isVisible(), 'called off: the reason')
  await step(p, 'one called off', '9-off')

  // 82Brands' side
  const a = await phone(null, { width: 1280, height: 900 })
  await a.request.post(`${H}/api/auth/sign-in/email`, { data: { email: process.env.NUXT_SUPER_ADMIN_EMAILS.split(',')[0].trim(), password: process.env.NUXT_SUPER_ADMIN_INITIAL_PASSWORD }, headers: { origin: H } })
  await a.goto(`${H}/admin/82brands/system/hunts`, { waitUntil: 'networkidle' })
  await a.getByRole('heading', { name: 'Open a hunt' }).waitFor()
  await a.getByRole('combobox', { name: 'From this trail' }).click()
  await a.getByRole('option', { name: /Check hunt/ }).first().click()
  await a.getByText('Paste the link of the group\'s shared plan').waitFor()
  expect(await a.getByRole('button', { name: 'Open the hunt' }).isDisabled() && await a.getByText('by the water, never in a hunt').isVisible(), 'what is still in the way shows as the form is filled, and the button waits for it')
  await step(a, 'opening a hunt', 'a1-open')
  await a.goto(`${H}/admin/82brands/system/hunts/${id}`, { waitUntil: 'networkidle' })
  expect(await a.locator('.hunt-card').count() === 4 && await a.locator('.hunt-word', { hasText: words[0] }).isVisible(), 'a card for each treasure')
  await step(a, 'the cards', 'a2-cards')
  await a.emulateMedia({ media: 'print' })
  const printed = await a.evaluate(() => [...document.querySelectorAll('aside, nav, header, button')].filter(e => getComputedStyle(e).visibility === 'visible' && e.getBoundingClientRect().width > 0).length)
  expect(printed === 0, `printed: the list and the cards, none of the site around them (${printed})`)
  if (SHOTS) await a.pdf({ path: `${SHOTS}/a3-cards.pdf`, format: 'A4', printBackground: true })
  expect(!errors.length, `no script error on the way${errors.length ? `: ${errors[0]}` : ''}`)
}
catch (e) {
  expect(false, `the walk ran to its end: ${e.message.split('\n').slice(0, 3).join(' ')}`)
}
await browser.close()
await q('DELETE FROM group_plan WHERE code = $1', [code])
await q(`DELETE FROM product WHERE slug = 'hunt-check-walk'`)
await db.end()
console.log(failed ? `\n${failed} failed` : '\nA hunt plays through')
process.exit(failed ? 1 : 0)
