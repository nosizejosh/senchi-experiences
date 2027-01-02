#!/usr/bin/env node
/**
 * A listing drafted from a partner's words (#1104, D457), against a running
 * server started with a stand-in model on this port, as ai-desks-check.mjs:
 *   NUXT_CONCIERGE_ENABLED=true NUXT_CONCIERGE_API_KEY=<anything>
 *   NUXT_CONCIERGE_API_BASE=http://localhost:4013
 * What is checked is the site, whatever a model says:
 * - the scout writes the words on the phone, and they go with the pack;
 * - sys-admins alone draft, only from a pack that passed, never while the
 *   Supply desk is off, and then the page says why and the form still works;
 * - the model gets the words as someone else's, with no phone number, no tool
 *   and none of the pack's rates;
 * - a draft changes no product and no answer; one with a price in it, or that
 *   isn't the five lines, is refused in words;
 * - a tap puts it in the form, a person changes it, and the product carries
 *   what they confirmed at the pack's own price.
 *
 * Usage: SITE_URL=http://localhost:3000 node scripts/pack-draft-check.mjs
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Removes what it
 * made. SHOTS=<folder> keeps pictures. Refuses to run when
 * NODE_ENV=production or off a local database.
 */
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, deskOff, person, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.env.SITE_URL ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) {
  console.error('Run this only against a local database: it resets the Supply desk when it ends')
  process.exit(2)
}
const adminEmail = adminEmails.split(',')[0].trim()
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (sql, args) => (await db.query(sql, args)).rows
const one = async (sql, args) => (await q(sql, args))[0]
const s = randomUUID().slice(0, 6)
const V = '/api/admin/verify'
const S = '/api/scout/82brands/prospects'
const password = 'Pack-Draft-Passw0rd!'
const today = new Date().toISOString().slice(0, 10)
const started = new Date()

/* The stand-in model: says what it is told to next, and keeps what it was sent */
const seen = []
let next = ''
const FIVE = 'Title: Make your own clay bowl\nWhat happens: You sit at the wheel and shape a bowl with help. It takes 90 minutes, and it is safe. You take it home after two days.\nIncluded: a cloth apron\nBring: old clothes; a hat\nCheck: Ask if small children can join.'
const model = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    seen.push({ raw, body: JSON.parse(raw || '{}') })
    res.writeHead(next ? 200 : 529, { 'content-type': 'application/json' })
    res.end(JSON.stringify(next ? { content: [{ type: 'text', text: next }], usage: { input_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 90 } } : { error: { type: 'overloaded_error' } }))
  })
})
await new Promise(r => model.listen(Number(process.env.CONCIERGE_STANDIN_PORT || 4013), '127.0.0.1', r))

const users = [], products = []
let area, browser, ready = false, ip = 0
const admin = person(H), anon = person(H)
async function someone(name, slug, role, platformRole = 'user') {
  const email = `draft-${name}-${s}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Draft ${name}`, role: 'user' })
  const u = await one(`UPDATE "user" SET email_verified = true, role = $2 WHERE email = $1 RETURNING id`, [email, platformRole])
  users.push(u.id)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $2, $3, now() FROM organization WHERE slug = $1`, [slug, u.id, role])
  const who = person(H)
  const r = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.151.0.${++ip}`)
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  return { who, id: u.id, email }
}
const NUMBER = '024 555 0190'
const HELD = `+23355${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`
const WORDS = `We sit you at the wheel and you make a bowl.\nNinety minutes, it is safe. Call my sister on ${NUMBER}. For you I can do 77 cedis.`
const PACK = { kind: 'experience', bookingMode: 'on_request', outing: 'neither', rates: [{ label: 'Adult', pesewas: 18_350, basis: 'per_person' }], included: ['Clay'], days: [2, 4], places: 8, noticeHours: 24, meeting: { lat: 6.72, lng: 0.34 }, meetingNote: 'The kiln by the road' }
let north = 0
async function pack(scout, name, over = {}) {
  const id = randomUUID()
  north += 400
  let r = await scout.who('POST', S, { id, name: `${name} ${s}`, category: 'craft', lat: 6.72 + north / 111_195, lng: 0.34, contactName: null, contactPhone: null })
  if (r.status !== 200) throw new Error(`adding ${name} returned ${r.status} ${r.text}`)
  r = await scout.who('PATCH', `${S}/${id}/pack`, { change: { ...PACK, ...over }, was: { outing: null, rates: [], included: [], days: [] } })
  if (r.status !== 200) throw new Error(`filling ${name}'s pack returned ${r.status} ${r.text}`)
  await q(`INSERT INTO field_photo (id, organization_id, prospect_id, kind) SELECT gen_random_uuid(), organization_id, id, 'photo' FROM field_prospect, generate_series(1, 3) WHERE id = $1`, [id])
  return id
}
const send = async (scout, id) => { const r = await scout.who('POST', `${S}/${id}/pack/send`); if (r.status !== 200) throw new Error(`sending returned ${r.status} ${r.text}`) }
const round = async prospect => (await one('SELECT id FROM field_verify WHERE prospect_id = $1 ORDER BY sent_at DESC LIMIT 1', [prospect]))?.id
const page = async id => (await admin('GET', `${V}/${id}`)).json
// Its own sys-admin: one person may ask for ten drafts a minute, and the pages below ask as the other
let asker = admin
const draft = id => asker('POST', `${V}/${id}/draft`, {})
async function pass(id, tester) {
  let r = await admin('POST', `${V}/${id}/call`, { answered: true, points: { rates: true, days: true, agreed: true } })
  if (r.status !== 200) throw new Error(`the call returned ${r.status} ${r.text}`)
  r = await admin('POST', `${V}/${id}/test`, { on: today, tester, answers: Object.fromEntries((await page(id)).asked.map(i => [i.key, i.na ? 'na' : 'yes'])) })
  if (r.status !== 200) throw new Error(`the test returned ${r.status} ${r.text}`)
}

try {
  if ((await q(`SELECT 1 FROM platform_setting WHERE key = 'rules.ai-desk-supply' UNION ALL SELECT 1 FROM ai_desk_spend WHERE desk = 'supply' UNION ALL SELECT 1 FROM ai_desk_task WHERE desk = 'supply'`)).length) throw new Error('The Supply desk has been used on this database: run this check on a test database only')
  ready = true
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const scout = await someone('scout', '82brands', 'scout')
  const staff = await someone('staff', '82brands', 'admin')
  asker = (await someone('asker', '82brands', 'admin', 'sys-admin')).who
  area = (await admin('POST', '/api/admin/scouts/areas', { name: `Draft check ${s}`, lat: 6.72, lng: 0.34, radiusMetres: 20_000 })).json.id
  await admin('PUT', `/api/admin/scouts/areas/${area}/scouts`, { scouts: [scout.id] })

  console.log('== the words, on the scout\'s phone')
  const kiln = await pack(scout, 'Draft kiln')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  const errors = []
  const looksFine = async (what, on) => {
    await on.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running'))
    const { violations } = await new AxeBuilder({ page: on }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    const wide = await on.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    check(!violations.length && wide <= 0, `${what}: no axe problems, nothing wider than the screen${violations.map(v => ` (${v.id}: ${v.nodes[0]?.target?.join(' ')})`).join('')}${wide > 0 ? ` (${wide}px)` : ''}`)
    if (SHOTS) await on.screenshot({ path: `${SHOTS}/draft-${what.replace(/\W+/g, '-')}.png` })
  }
  const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }
  const ctx = await browser.newContext(PHONE)
  await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: scout.email, password }, headers: { origin: H, 'x-forwarded-for': `10.152.0.${++ip}` } })
  const phone = await ctx.newPage()
  phone.on('pageerror', x => errors.push(`scout: ${x.message}`))
  await phone.goto(`${H}/scout/82brands`, { waitUntil: 'networkidle' })
  await phone.getByRole('button', { name: new RegExp(`Draft kiln ${s}`) }).click()
  await phone.getByRole('button', { name: /7 of 7 there/ }).click()
  await phone.getByRole('button', { name: /^In their own words/ }).click()
  await phone.getByLabel(/What happens there, as they tell it/).fill(WORDS)
  await looksFine('scout, their words', phone)
  const arrived = phone.waitForResponse(x => x.request().method() === 'PATCH' && x.url().endsWith(`${kiln}/pack`))
  await phone.getByRole('button', { name: 'Save', exact: true }).click()
  await arrived
  await phone.getByRole('button', { name: /^In their own words/ }).waitFor()
  check((await one('SELECT words FROM field_pack WHERE prospect_id = $1', [kiln])).words === WORDS, 'written on the phone, their words are in the pack, line for line')
  await ctx.close()
  r = await scout.who('PATCH', `${S}/${kiln}/pack`, { change: { words: 'x'.repeat(2001) }, was: { words: WORDS } })
  check(r.status === 422 || r.status === 400, `over 2,000 characters is refused (got ${r.status})`)
  await send(scout, kiln)
  const id = await round(kiln)
  check((await admin('GET', '/api/admin/scouts')).status === 200 && (await page(id)).pack.words === WORDS, 'whoever rings reads them on the pack\'s page')

  console.log('== who may draft, and when')
  await deskOff(admin, 'supply')
  next = FIVE
  r = await draft(id); check(r.status === 409, `not before it has passed → 409 (got ${r.status})`)
  await pass(id, staff.id)
  const before = [await anon('POST', `${V}/${id}/draft`, {}), await scout.who('POST', `${V}/${id}/draft`, {}), await staff.who('POST', `${V}/${id}/draft`, {})]
  check(before.map(x => x.status).join() === '401,403,403', `401 signed out, 403 for a scout and for someone on the team who isn't a sys-admin (${before.map(x => x.status)})`)
  r = await draft(id)
  let p = await page(id)
  check(r.status === 200 && /It is switched off/.test(r.json.why) && !r.json.draft && !p.listing.draft && p.listing.deskOff && seen.length === 0, `the desk is off: it says so, and no model is asked (${r.json?.why})`)
  await q(`DELETE FROM ai_desk_task WHERE desk = 'supply'`)

  console.log('== the desk on, with a stand-in model')
  await withTwoStep(db, adminEmail, async () => {
    r = await admin('PUT', '/api/admin/rules/ai-desk-supply', { settings: { switch: 'on', capCedis: 200, alertPercent: 80, modelCalls: 6, maxOutputTokens: 800, timeoutSeconds: 45, photos: 'off', mostPhotos: 2, photoMegabytes: 4 }, reason: 'pack draft check', basedOn: null })
  })
  if (r.status !== 200) throw new Error(`switching the desk on returned ${r.status} ${r.text}`)
  const state = async () => JSON.stringify([await one('SELECT * FROM field_pack WHERE prospect_id = $1', [kiln]), await one('SELECT stage, wording, product_id FROM field_verify WHERE id = $1', [id]), await one('SELECT count(*)::int AS n FROM product')])
  const was = await state()
  r = await draft(id)
  check(r.status === 200 && r.json.draft?.title === 'Make your own clay bowl' && r.json.draft.included.join() === 'a cloth apron' && r.json.draft.bring.join() === 'old clothes,a hat', `a draft comes back in its parts (${r.text.slice(0, 160)})`)
  const asked = seen.at(-1)
  const said = asked.body.messages.at(-1).content
  const inside = String(typeof said === 'string' ? said : said.map(x => x.text).join('')).split(/<\/?outside-content[^>]*>/)
  check(inside[3]?.includes('We sit you at the wheel') && inside.at(-1).trim() === 'Draft the five lines from what the partner said.' && !inside.at(-1).includes('wheel'), 'the partner\'s words go between marks, apart from what we ask')
  check(!asked.raw.includes(NUMBER) && asked.raw.includes('[number removed]') && !/18350|183\.5/.test(asked.raw) && !asked.body.tools?.length, 'with no phone number, none of the pack\'s rates, and no tool')
  check(await state() === was, 'and nothing changed: not the pack, not a product, nothing confirmed')
  p = await page(id)
  check(p.listing.draft.look.join('|') === '"2" isn\'t a number they gave.|"safe" is their word. Leave it out unless you checked it.', `the page says what to look at in it (${p.listing.draft.look})`)
  const trail = await q(`SELECT action, subject_id AS about, facts, change FROM activity_event WHERE action IN ('prospect.listing_drafted', 'ai.answered') AND at >= $1`, [started])
  check(['prospect.listing_drafted', 'ai.answered'].every(a => trail.filter(x => x.action === a).length === 1) && trail.find(x => x.action === 'prospect.listing_drafted').about === kiln && !/wheel|bowl/.test(JSON.stringify(trail)), `the question and the draft are each on record once, with no word of either (${trail.map(x => x.action)})`)
  for (const [what, reply, why] of [['a price in it', FIVE.replace('You sit', 'For GH₵77 you sit'), /wrote a price/], ['something else', 'Sure! Here is a lovely listing for you.', /couldn't be read/], ['no answer', '', /didn't answer/]]) {
    next = reply
    r = await draft(id)
    check(r.status === 200 && why.test(r.json.why) && !r.json.draft && (await page(id)).listing.draft.title === 'Make your own clay bowl', `${what}: refused in words, and the last good draft stays (${r.json?.why})`)
  }
  next = FIVE

  console.log('== on the screen: a suggestion, then a person\'s')
  const bare = await pack(scout, 'Draft bare')
  await send(scout, bare)
  await pass(await round(bare), staff.id)
  r = await draft(await round(bare)); check(r.status === 422 && /didn't write down/.test(r.json.statusMessage), `a pack with none of their words has nothing to draft from → 422 (got ${r.status})`)
  const deal = await one(`SELECT ps.id, p.name FROM partnership ps JOIN organization h ON h.id = ps.host_organization_id JOIN organization p ON p.id = ps.partner_organization_id WHERE ps.status = 'active' AND h.is_host AND ps.rate_basis = 'net_rate' ORDER BY p.name LIMIT 1`)
  for (const [size, options] of [['phone', PHONE], ['laptop', { viewport: { width: 1366, height: 900 }, serviceWorkers: 'block' }]]) {
    const c = await browser.newContext(options)
    await c.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { origin: H, 'x-forwarded-for': `10.152.0.${++ip}` } })
    const pg1 = await c.newPage()
    pg1.on('pageerror', x => errors.push(`${size}: ${x.message}`))
    if (size === 'phone') {
      await pg1.goto(`${H}/admin/82brands/system/verify/${await round(bare)}`, { waitUntil: 'networkidle' })
      check(await pg1.getByText('there is nothing to draft from').isVisible() && await pg1.getByRole('button', { name: /^Draft it/ }).count() === 0 && await pg1.getByLabel('What guests do').isVisible(), 'phone: with none of their words, it says so, and the form is there to write')
    }
    await pg1.goto(`${H}/admin/82brands/system/verify/${id}`, { waitUntil: 'networkidle' })
    await pg1.getByRole('button', { name: 'Draft it again' }).click()
    await pg1.getByText('A draft to read').first().waitFor()
    const name = pg1.getByLabel('Name', { exact: true })
    check(await name.inputValue() === `Draft kiln ${s}` && await pg1.getByLabel('What guests do').inputValue() === '', `${size}: a draft alone fills in nothing`)
    await pg1.getByRole('heading', { name: 'A draft from their words' }).scrollIntoViewIfNeeded()
    await looksFine(`${size}, the draft`, pg1)
    await pg1.getByRole('button', { name: 'Put it in the form' }).click()
    check(await name.inputValue() === 'Make your own clay bowl' && await pg1.getByLabel('What to bring').inputValue() === 'old clothes\na hat', `${size}: a tap puts it in the form`)
    next = FIVE.replace('Bring: old clothes; a hat', 'Bring: none')
    await pg1.getByLabel('What guests do').fill('My own words for it.')
    await pg1.getByRole('button', { name: 'Draft it again' }).click()
    await pg1.getByRole('button', { name: 'Replace what you wrote with it' }).waitFor()
    await pg1.waitForFunction(() => !document.querySelector('[aria-labelledby="draft-h"] dl')?.textContent.includes('a hat'))
    check(await pg1.getByLabel('What guests do').inputValue() === 'My own words for it.', `${size}: another draft leaves what a person typed, and says that using it replaces that`)
    await pg1.getByRole('button', { name: 'Replace what you wrote with it' }).click()
    check(await pg1.getByLabel('What to bring').inputValue() === '' && (await pg1.getByLabel('What guests do').inputValue()).startsWith('You sit at the wheel'), `${size}: used, it leaves nothing of the first draft behind`)
    next = FIVE
    await pg1.getByLabel('What to bring').fill('old clothes\na hat')
    await pg1.getByLabel('What to bring').scrollIntoViewIfNeeded()
    await looksFine(`${size}, the draft in the form`, pg1)
    check(!(await one('SELECT wording FROM field_verify WHERE id = $1', [id])).wording, `${size}: and still nothing is saved`)
    if (size === 'laptop') {
      const TITLE = `Clay bowl ${s}`, WHAT = 'You sit at the wheel and shape a bowl with help. It takes 90 minutes.'
      await pg1.getByLabel('The partner\'s agreement').click()
      await pg1.getByRole('option', { name: new RegExp(`^${deal.name}, for`) }).first().click()
      await name.fill(TITLE)
      await pg1.getByLabel('What guests do').fill(WHAT)
      await pg1.getByLabel('How many hours it takes').fill('1.5')
      await pg1.getByLabel('Start times').fill('10:00')
      await pg1.getByRole('button', { name: 'Make the draft', exact: true }).click()
      await pg1.getByRole('heading', { name: 'In Catalogue' }).waitFor()
      const v = await one('SELECT v.*, u.email FROM field_verify v LEFT JOIN "user" u ON u.id = v.wording_by WHERE v.id = $1', [id])
      products.push(v.product_id)
      const g = await one('SELECT name, description, included, net_rate_pesewas AS net, status FROM product WHERE id = $1', [v.product_id])
      check(g.name === TITLE && g.description === `${WHAT}\n\nBring: old clothes, a hat.` && String(g.included) === 'Clay,a cloth apron' && g.status === 'draft', `the draft product says what the person left in the form (${JSON.stringify(g)})`)
      check(g.net === 18_350, `at the pack's own GH₵183.50, to the pesewa (${g.net})`)
      check(v.wording?.title === TITLE && v.wording.what === WHAT && v.draft?.title === 'Make your own clay bowl' && v.email === adminEmail, 'what they confirmed is kept beside what the desk wrote, with who')
    }
    await c.close()
  }
  const bareId = await round(bare)
  const give = { partnershipId: deal.id, name: `Bare ${s}`, description: '', rate: 0, groups: 1, excluded: [], meetingPoint: 'By the road', durationMinutes: 60, minGuests: 1, maxGuests: 8, times: ['10:00'], outdoors: false }
  r = await admin('POST', `${V}/${bareId}/product`, { ...give, bring: ['old clothes, a hat, water, and shoes you can walk in'] })
  check(r.status === 422 && /at least 40/.test(r.json.statusMessage), `what to bring never stands in for what guests do → 422 (got ${r.status})`)
  r = await admin('POST', `${V}/${bareId}/product`, { ...give, description: 'You walk to the kiln, see it fired and come back the same way.' })
  if (r.json?.productId) products.push(r.json.productId)
  check(r.status === 200, `a page open since before the new parts still makes its product (got ${r.status})`)
  await q('UPDATE field_prospect SET contact_phone = $2 WHERE id = $1', [kiln, HELD])
  const copy = await withTwoStep(db, adminEmail, async () => await admin('POST', '/api/admin/guests/export', { q: HELD }))
  check(copy.status === 200 && copy.text.includes('Make your own clay bowl') && copy.text.includes(`Clay bowl ${s}`) && !copy.text.includes(adminEmail), `the person's own copy has the draft and what was confirmed, never who (${copy.status})`)
  r = await draft(id); check(r.status === 409, `once it is in Catalogue there is no more drafting → 409 (got ${r.status})`)
  check(!errors.length, `no errors on any page (${errors.join('; ') || 'none'})`)
}
catch (e) {
  failures.push(String(e))
  console.error(e)
}
finally {
  await browser?.close().catch(() => {})
  model.close()
  if (area) await q('DELETE FROM field_prospect WHERE area_id = $1', [area]).catch(() => {})
  await q('DELETE FROM atlas_entry WHERE name LIKE $1', [`Draft %${s}`]).catch(e => console.error(`left atlas entries: ${e.message}`))
  for (const g of products) await q('DELETE FROM product WHERE id = $1', [g]).catch(e => console.error(`left product ${g}: ${e.message}`))
  await q('DELETE FROM partner_listing WHERE details->>\'name\' LIKE $1', [`%${s}`]).catch(() => {})
  if (area) await q('DELETE FROM field_area WHERE id = $1', [area]).catch(() => {})
  if (ready) {
    for (const t of ['ai_desk_task', 'ai_desk_spend']) await q(`DELETE FROM ${t} WHERE desk = 'supply'`).catch(() => {})
    for (const t of ['platform_setting', 'setting_change']) await q(`DELETE FROM ${t} WHERE key = 'rules.ai-desk-supply'`).catch(() => {})
  }
  for (const u of users) await q('DELETE FROM "user" WHERE id = $1', [u]).catch(() => {})
  await db.end()
}
console.log(failures.length ? `\n${failures.length} FAILED:\n- ${failures.join('\n- ')}` : '\nAll draft checks passed')
process.exit(failures.length ? 1 : 0)
