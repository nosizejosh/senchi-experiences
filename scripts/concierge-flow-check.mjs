#!/usr/bin/env node
/**
 * The AI concierge in the planner, in a real browser (#61, D248), against a
 * server started with the concierge on and a stand-in model on port 4013
 * (as for scripts/concierge-check.mjs):
 *
 * - nothing changes as the page loads (the hint and no AI line), so the speed
 *   bar is untouched; the line and the new hint come when the talk box is used;
 * - words the planner can't do go to the concierge: "You asked", the reply,
 *   the stop it added with New, and the reply's total is the dock's total
 *   (the quote engine's); axe finds nothing on the way;
 * - Undo takes the stop and its mark away;
 * - words the planner can do ("lunch at 2") are never sent;
 * - after the first message the line doesn't come back on this phone;
 * - in the chat start (?chat=1) the line shows too, before anything is sent.
 *
 * Usage: node scripts/concierge-flow-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, the catalogue seeds and Chrome (CHROME_PATH, else
 * /usr/bin/google-chrome). Removes what it made. Refuses NODE_ENV=production.
 */
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { AxeBuilder } from '@axe-core/playwright'
import { checker } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
if (!process.env.NUXT_DATABASE_URL) {
  console.error('NUXT_DATABASE_URL must be set')
  process.exit(2)
}
const { check, failures } = checker()
const db = new pg.Client({ connectionString: process.env.NUXT_DATABASE_URL })
await db.connect()
const STOP = `test-concierge-flow-${randomUUID().slice(0, 6)}`

/* The stand-in model: adds STOP to the plan on screen when asked for something special, and reports the engine's total */
let calls = 0
const model = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    calls++
    const body = JSON.parse(raw || '{}')
    const last = body.messages.at(-1)
    const usage = { input_tokens: 300, cache_read_input_tokens: 5900, output_tokens: 40 }
    res.writeHead(200, { 'content-type': 'application/json' })
    if (Array.isArray(last?.content) && last.content[0]?.type === 'tool_result') {
      const out = JSON.parse(last.content[0].content)
      return res.end(JSON.stringify({ content: [{ type: 'text', text: out.nowOnScreen ? `I added the flow boat. Your day is now ${out.nowOnScreen.total}.` : 'I couldn\'t change that.' }], usage }))
    }
    const said = typeof last?.content === 'string' ? last.content : ''
    const onScreen = [...said.matchAll(/\(([a-z0-9-]+)(?:, day \d+)?\)/g)].map(m => m[1])
    if (/special/i.test(said)) return res.end(JSON.stringify({ content: [{ type: 'tool_use', id: 'tu_1', name: 'change_plan', input: { stops: [...onScreen, STOP] } }], usage }))
    res.end(JSON.stringify({ content: [{ type: 'text', text: 'Happy to help.' }], usage }))
  })
})
await new Promise(r => model.listen(Number(process.env.CONCIERGE_STANDIN_PORT || 4013), '127.0.0.1', r))

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROME || '/usr/bin/google-chrome' })
let productId = null
const axe = async (p, label) => {
  const r = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  check(r.violations.length === 0, `${label}: no axe problems (got ${r.violations.map(v => v.id).join(', ') || 'none'})`)
}
const cedisIn = s => (String(s).match(/GH₵[\d,]+(?:\.\d{2})?/) ?? [null])[0]

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Concierge flow boat', 'per_person', 25000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, STOP])).rows[0].id

  for (const [w, h, name] of [[390, 844, 'phone'], [1280, 900, 'laptop']]) {
    console.log(`== ${name}`)
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, extraHTTPHeaders: { 'x-forwarded-for': `10.62.0.${w === 390 ? 1 : 2}` } })
    const p = await ctx.newPage()
    await p.goto(`${H}/plan/lake-day-out`, { waitUntil: 'networkidle' })
    const box = p.getByLabel('Change the plan in your own words')
    check(await box.getAttribute('placeholder') === 'Move lunch to 3pm' && await p.getByText('I\'m an AI helper').count() === 0, 'nothing about the concierge as the page loads')
    await box.focus()
    await p.getByText('I\'m an AI helper').waitFor({ timeout: 10_000 })
    check(await box.getAttribute('placeholder') === 'Ask me anything about your day', 'the talk box used: the new hint')
    const named = await p.getByText(/goes to Anthropic \(in the United States\)/).count()
    const gotIt = await p.locator('.dock').getByRole('button', { name: 'Got it' }).count()
    check(named === 1 && gotIt === 1, `the first-use line names the provider, with Got it (got ${named} and ${gotIt})`)
    await axe(p, `${name}, the first-use line`)

    const before = calls
    await box.fill('lunch at 2')
    await box.press('Enter')
    await p.waitForTimeout(600)
    check(calls === before && await p.getByText('You asked:').count() === 0, 'what the planner can do is never sent')

    await box.fill('Can we have something special in the evening?')
    await box.press('Enter')
    await p.getByText('You asked:').waitFor({ timeout: 15_000 })
    await p.waitForFunction(() => !document.querySelector('.dock')?.textContent?.includes('Pricing your day'), null, { timeout: 15_000 })
    await p.waitForTimeout(800)
    const dock = await p.locator('.dock').innerText()
    const reply = dock.split('\n').find(l => l.startsWith('I added')) ?? ''
    const total = (dock.match(/GH₵[\d,]+(?:\.\d{2})?(?= (so far )?for \d)/) ?? [null])[0]
    check(/I added the flow boat/.test(reply), `the reply shows (got ${reply.slice(0, 80)})`)
    check(!!total && cedisIn(reply) === total, `the reply's amount is the dock's total from the engine (${cedisIn(reply)} and ${total})`)
    check(await p.locator('.concierge-new').count() === 1 && await p.getByText('Concierge flow boat').count() >= 1, 'the stop it added is on the sky, marked New')
    check(await p.getByText('I\'m an AI helper').count() === 0, 'the line goes once a message is sent')
    await axe(p, `${name}, the answer`)
    await p.getByRole('button', { name: 'Undo' }).click()
    await p.waitForTimeout(500)
    check(await p.locator('.concierge-new').count() === 0 && await p.getByText('Put back as it was.').count() === 1, 'Undo takes it back')

    await p.reload({ waitUntil: 'networkidle' })
    await p.getByLabel('Change the plan in your own words').focus()
    await p.waitForTimeout(800)
    check(await p.getByText('I\'m an AI helper').count() === 0, 'after the first message the line doesn\'t come back on this phone')
    await ctx.close()
  }

  console.log('== the chat start, a fresh phone')
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { 'x-forwarded-for': '10.62.0.3' } })
  const p = await ctx.newPage()
  await p.goto(`${H}/plan/lake-day-out?chat=1`, { waitUntil: 'networkidle' })
  check(await p.getByText('I\'m an AI helper').count() === 0, 'chat start: nothing about the concierge as the page loads')
  await p.getByLabel('Change the plan in your own words').focus()
  await p.getByText('I\'m an AI helper').waitFor({ timeout: 10_000 }).catch(() => {})
  check(await p.getByText('I\'m an AI helper').count() === 1, 'chat start: the first-use line shows when the talk box is used, before anything is sent')
  await axe(p, 'phone, the chat start with the line')
  await ctx.close()
}
catch (e) {
  check(false, `concierge flow check stopped: ${e.message}`)
}
finally {
  await browser.close()
  model.close()
  await db.query(`DELETE FROM concierge_conversation WHERE messages::text LIKE '%something special%' OR messages::text LIKE '%Concierge flow boat%'`)
  if (productId) await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} concierge flow check(s) failed`)
  process.exit(1)
}
console.log('\nConcierge flow checks passed')
