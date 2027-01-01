#!/usr/bin/env node
/**
 * Come-back messages end to end (#1099, D510, D511), with a stand-in for
 * Meta's Cloud API. Starts its own copy of the production build with WhatsApp
 * on: no other server may run on this database.
 *
 * - who is due: only a guest whose number has a dated yes to offers, in words
 *   that name WhatsApp. Skipped: no sign-up, no tick, a yes taken back, a yes
 *   to email alone, a sign-up forgotten, a STOP, a funeral weekend, a trip
 *   still to come, a second trip since;
 * - booking asks too (#1331, D542), in a box of its own that starts empty: a
 *   tick makes them due, an empty box takes an earlier yes back and the other
 *   way round, and nothing is kept where nobody was asked (an assistant, a
 *   sys-admin or anybody from a team, no number, a funeral weekend, words that have
 *   changed). Hosts never see it, the
 *   guest's copy has it, and forgetting clears it;
 * - every rule off: nothing is asked, claimed or sent; words Meta hasn't
 *   approved: nothing either;
 * - the first of each rule waits for a yes, though R11 says act; a run made to
 *   look like a plain task is refused too; a yes to a list that has changed is
 *   refused; then exactly those people are written to;
 * - one the outbox holds doesn't leave, and doesn't open the door;
 * - later ones follow the rule's level: at 2 it acts by itself;
 * - once a year each, whatever asks, and again the year after;
 * - a reply ends the rule for them, by number or by what it quotes;
 * - an undo, a switch turned off and a yes taken back each stop what hasn't gone;
 * - switched off while it waits, a yes does nothing; nobody answering is asked again;
 * - a wait changed since, or a stop as Meta was asked: sent once, or counted as gone;
 * - somebody declined for is passed over, and the next one due is a new task;
 * - the guest's own copy has it, and forgetting them keeps only a reply;
 * - no number in the log, the events, the runs or the approvals.
 *
 * Usage: SERVER_LOG=server.log NODE_ENV=test node scripts/come-back-check.mjs
 * Needs the smoke test's environment and the catalogue seeds, and the system Chrome
 * (CHROME_PATH elsewhere); SHOTS=<folder> keeps pictures of the box. Removes what it made.
 */
import { spawn } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { AxeBuilder } from '@axe-core/playwright'
import { chromium } from 'playwright-core'
import { checker, inDays, person, runJob, waitFor, withTwoStep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { clearEvents } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD')
  process.exit(2)
}
if (await fetch(`${H}/api/health`).catch(() => null)) {
  console.error('Stop the server on port 3000 first: its jobs would take these messages')
  process.exit(2)
}

const { check, failures } = checker()
const LOG = process.env.SERVER_LOG ?? '/tmp/come-back-check.log'
const logFrom = (() => { try { return readFileSync(LOG, 'utf8').length } catch { return 0 } })()
const PHONE_ID = '100200300400500'
const TOKEN = 'ci-whatsapp-access-token'
const SECRET = 'ci-whatsapp-app-secret'
const s = randomUUID().slice(0, 6)
/* Every number of this check is +2332400007xx */
const phone = n => `+2332400007${String(n).padStart(2, '0')}`
const WHO = {
  anniversary: phone(1), noSignup: phone(2), noTick: phone(3), tookBack: phone(4), emailOnly: phone(5), forgotten: phone(6), upcoming: phone(7), funeral: phone(8),
  quiet: phone(9), twice: phone(10), company: phone(11), held: phone(12), stopped: phone(13), late: phone(14), later: phone(15), undone: phone(16), off: phone(17), withdrew: phone(18), nextDay: phone(19), tooOld: phone(20), tooSoon: phone(21), hidden: phone(22), moved: phone(23), crashed: phone(24)
}
/* Who books here, for the box on the Book sheet (#1331) */
const BOOKS = { ticked: phone(25), empty: phone(26), notAsked: phone(27), then: phone(28), oldWords: phone(29), staff: phone(30), sheet: phone(31), team: phone(32), funeral: phone(33), later: phone(34), slowClock: phone(35), twoBookings: phone(36) }
const OFFERS = 'Also send me occasional offers on WhatsApp. I can stop them at any time. (Optional)'
const NAME = `Come Back Guest ${s}`

/* Meta: each message kept, the templates it has approved, and one it can say to slow down on (its code for that, 130429) */
const wa = []
const approved = new Set()
let busy = false
const meta = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)) }
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: { code: 190, message: 'Bad token' } })
    if (req.url.includes('/message_templates')) return send(200, { data: [...approved].map(name => ({ name, status: 'APPROVED' })) })
    const body = JSON.parse(raw)
    if (busy) return send(400, { error: { code: 130429, message: 'Rate limit hit' } })
    const id = `wamid.cb${s}${wa.length}`
    wa.push({ id, ...body })
    send(200, { messages: [{ id }] })
  })
})
await new Promise(r => meta.listen(4014, '127.0.0.1', r))
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (text, args = []) => (await db.query(text, args)).rows
const one = async (text, args = []) => (await q(text, args))[0]
const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
boss.on('error', () => {})

const startedAt = (await one('SELECT now() AS t')).t
const MINE = `key IN ('rules.r11', 'rules.playbooks', 'rules.come_backs')`
const before = await q(`SELECT key, value, updated_by, updated_at FROM platform_setting WHERE ${MINE}`)
await q(`DELETE FROM platform_setting WHERE ${MINE}`)

const log = openSync(LOG, 'a')
const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: {
    ...process.env, NODE_ENV: 'production', PORT: '3000', NUXT_APP_URL: H, NUXT_PUBLIC_BOOKING_OPEN: 'true', NUXT_MESSAGES_LIVE: 'false',
    NUXT_MESSAGES_ALLOWLIST: Object.entries(WHO).filter(([k]) => k !== 'held').map(([, p]) => p).join(','),
    NUXT_CONCIERGE_ENABLED: 'false', NUXT_CONCIERGE_WHATSAPP_ENABLED: 'false',
    NUXT_WHATSAPP_ENABLED: 'true', NUXT_WHATSAPP_ACCESS_TOKEN: TOKEN, NUXT_WHATSAPP_PHONE_NUMBER_ID: PHONE_ID, NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID: '900800700600', NUXT_WHATSAPP_APP_SECRET: SECRET,
    NUXT_WHATSAPP_VERIFY_TOKEN: 'ci-whatsapp-verify-token-0123', NUXT_WHATSAPP_API_BASE: 'http://localhost:4014'
  },
  stdio: ['ignore', log, log]
})
const exited = new Promise(resolve => server.once('exit', resolve))
const [admin, guest] = [person(H), person(H)]
const adminEmail = adminEmails.split(',')[0].trim()
const said = r => r.json?.statusMessage ?? r.status
let ip = 0
const made = { bookings: [], company: null, product: null }

const setting = (key, value) => q('INSERT INTO platform_setting (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()', [key, JSON.stringify(value)])
const switchOn = (...ids) => setting('rules.playbooks', Object.fromEntries(ids.map(id => [`come-back-${id}`, 'on'])))
const look = () => runJob(db, boss, 'rules.playbooks')
/** The minute's own job, twice: a run the schedule began just before could have read an older row */
const sweep = async () => { await runJob(db, boss, 'whatsapp.sweep'); await runJob(db, boss, 'whatsapp.sweep') }
const runs = rule => q('SELECT * FROM rule_run WHERE playbook = $1 AND created_at >= $2 ORDER BY created_at', [`come-back-${rule}`, startedAt])
const last = async rule => (await runs(rule)).at(-1)
const inboxOf = run => one(`SELECT * FROM approval WHERE run_id = $1 ORDER BY created_at DESC LIMIT 1`, [run.id])
const got = p => wa.filter(m => m.to === p.slice(1) && m.template?.name.startsWith('come_back_'))
/** The keyed hash the server knows a number by */
const hashOf = p => createHmac('sha256', process.env.NUXT_BETTER_AUTH_SECRET || 'whatsapp').update(`whatsapp-contact:${p}`).digest('hex')
const kept = (p, rule) => one('SELECT * FROM come_back WHERE person_hash = $1 AND rule = $2', [hashOf(p), rule])
const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`))?.id
if (!host) throw new Error('Seed the catalogue first')

/** A trip that happened, `ago` a Postgres interval before today, as the app leaves one */
async function trip(p, ago, o = {}) {
  const id = randomUUID()
  await q(`INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, total_pesewas, contact_name, contact_phone, terms_accepted_at, corporate_account_id, created_at)
    VALUES ($1, $2, $3, gen_random_uuid(), 'x', $4, $5, ((now() at time zone 'UTC')::date - $6::interval)::date, 2, 10000, $7, $8, now() - $6::interval - interval '20 days', $9, now() - greatest($6::interval, interval '0') - interval '20 days')`,
  [id, host, `CBCK-${s.slice(0, 3).toUpperCase()}${String(made.bookings.length).padStart(3, '0')}`, o.theme ?? 'lake-day-out', o.status ?? 'completed', ago, NAME, p, o.company ?? null])
  made.bookings.push(id)
  return id
}
/** "Tell me when", as the page sends it: the sentence ticked is the server's own */
async function signUp(p, offers = true, theme = 'lake-day-out') {
  const r = await guest('POST', '/api/interest', { theme, phone: p, consent: true, offers }, `10.96.0.${++ip}`)
  if (r.status !== 200) throw new Error(`sign-up returned ${r.status}: ${r.text.slice(0, 200)}`)
}
async function hook(value) {
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, ...value } }] }] })
  return (await fetch(`${H}/api/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}` }, body: raw })).status
}
/** Meta's own id for somebody, all we get of one who hides their number */
const metaId = p => `GH.${p.slice(-9)}`
/** Words from a number; `quotes` is the message they answered; with `hidden`, Meta gives its own id for them and no number (its webhook page, "business-scoped user ids") */
const says = (p, body, { quotes, hidden } = {}) => hook({ messages: [{ ...(hidden ? {} : { from: p.slice(1) }), from_user_id: metaId(p), id: `wamid.in.${randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body }, ...(quotes ? { context: { id: quotes } } : {}) }] })
/** As if a year and a day had gone by since a rule wrote to them, with a trip due today */
async function aYearLater(p, rule, booking, ago) {
  // Its message's own name in the ledger has the day it was due, a year ago now too
  await q(`UPDATE message_log SET subject = split_part(subject, ':', 1) || ':' || (split_part(subject, ':', 2)::date - 366) WHERE kind = 'come_back' AND subject LIKE $1`, [`${(await kept(p, rule)).id}:%`])
  await q(`UPDATE come_back SET claimed_at = claimed_at - interval '366 days', due_on = due_on - 366, sent_at = sent_at - interval '366 days' WHERE person_hash = $1 AND rule = $2`, [hashOf(p), rule])
  await q(`UPDATE booking SET on_date = ((now() at time zone 'UTC')::date - $2::interval)::date WHERE id = $1`, [booking, ago])
}
const yes = async (run, seal) => admin('POST', `/api/admin/approvals/${(await inboxOf(run)).id}/approve`, { seal: seal ?? (await inboxOf(run)).seal })

const dueNow = async () => {
  await runJob(db, boss, 'rules.measures-now')
  return Object.fromEntries((await q(`SELECT part, value FROM rule_measure WHERE measure = 'come_backs_due' AND day = (now() at time zone 'UTC')::date`)).map(x => [x.part, Number(x.value)]))
}

/** The box for offers on the Book sheet (#1331, D542): guests who book for real, signed out, with booking open */
async function asTheyBook() {
  console.log('== the box for offers, as they book')
  const slug = `test-come-back-${s}`
  made.product = (await one(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Come back check cruise', 'per_person', 10000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, slug])).id
  await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 50, current_date)`, [host, made.product])
  const version = /PRIVACY_VERSION = '([^']+)'/.exec(readFileSync('layers/themes/shared/utils/wording.ts', 'utf8'))[1]
  const ids = {}
  const book = async (who, offers, o = {}) => {
    const body = { theme: o.theme ?? 'lake-day-out', date: inDays(30), guests: 1, stops: [slug], idempotencyKey: o.key ?? randomUUID(), contact: { name: NAME, ...(BOOKS[who] && !o.emailOnly ? { phone: BOOKS[who] } : { email: `come-back-${s}-${who}@example.com` }) }, acceptTerms: true, ...(offers === undefined ? {} : { offers: { agreed: offers, words: o.words ?? OFFERS } }) }
    const r = await (o.as ?? guest)('POST', '/api/bookings', body, `10.96.1.${++ip}`)
    if (![200, 201].includes(r.status)) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
    const row = await one('SELECT id, code, offers_agreed AS agreed, offers_at AS at, offers_wording AS words, offers_version AS version FROM booking WHERE code = $1', [r.json.code])
    ids[who] = row.id
    if (!made.bookings.includes(row.id)) made.bookings.push(row.id)
    return { ...row, json: r.json, status: r.status }
  }
  const nothing = b => [b.agreed, b.at, b.words, b.version].every(x => x === null)

  let b = await book('ticked', true)
  check(b.agreed === true && b.words === OFFERS && b.version?.startsWith(version) && Date.now() - new Date(b.at).getTime() < 60_000, `ticked: kept with its day, its words and their version (${JSON.stringify([b.agreed, b.words, b.version])})`)
  check(!/offers/i.test(JSON.stringify(b.json)), 'the booking itself says nothing of it')
  const atHost = await admin('GET', `/api/host/senchi/bookings/${b.code}`)
  check(atHost.status === 200 && !/offers(?:Agreed|At|Wording|Version)/.test(atHost.text), `nor does the host's page (${atHost.status})`)
  await signUp(BOOKS.empty)
  b = await book('empty', false)
  check(b.agreed === false && b.at !== null && b.status === 201, `left empty: booked all the same, and the no is kept (${b.status} ${b.agreed})`)
  await signUp(BOOKS.notAsked)
  check(nothing(await book('notAsked')), 'a booking that wasn\'t asked keeps nothing')
  await book('then', true)
  await signUp(BOOKS.then, false)
  check(nothing(await book('oldWords', true, { words: 'Also send me offers.' })), 'a yes to words that have changed since is none')
  check((await book('oldWords', false, { words: 'Also send me offers.' })).agreed === false, 'a no to them is still a no')
  check(nothing(await book('byEmail', true, { emailOnly: true })), 'ticked with an email alone: booked, and nothing kept')
  check(nothing(await book('staff', true, { as: admin })), 'a system administrator can\'t say yes for a guest')
  check(nothing(await book('funeral', true, { theme: 'funeral-weekend' })), 'nobody is asked as they book a funeral weekend')
  // Somebody of a host's own team, signed in, books for a guest on the phone
  made.staffEmail = `come-back-${s}-team@example.com`
  const password = `${randomUUID()}Aa1!`
  await admin('POST', '/api/auth/admin/create-user', { email: made.staffEmail, password, name: 'Come back team', role: 'user' })
  const userId = (await one('UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id', [made.staffEmail])).id
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'owner', now())`, [host, userId])
  const team = person(H)
  const inside = await team('POST', '/api/auth/sign-in/email', { email: made.staffEmail, password }, `10.96.3.${++ip}`)
  check(inside.status === 200 && nothing(await book('team', true, { as: team })), `nor can a host's own team, signed in (${inside.status})`)
  // Sent again with the same key, as Try again does: what they said last
  const key = randomUUID()
  const first = await book('sheet', true, { key })
  b = await book('sheet', false, { key })
  check(b.status === 200 && b.id === first.id && first.agreed === true && b.agreed === false, `tried again with the box cleared: the same booking, and a no (${b.status} ${b.agreed})`)
  b = await book('sheet', undefined, { key })
  check(b.agreed === false, 'again without a word of it: as it was')
  // A first try that was slow on the way: the answer it brings is the older one
  await q(`UPDATE booking SET offers_at = now() + interval '1 minute' WHERE id = $1`, [first.id])
  check((await book('sheet', true, { key })).agreed === false, 'an answer sent before the one it has changes nothing')
  // Booked with it empty, a yes on a list, and the same booking tried again, still empty
  const again = randomUUID()
  await book('later', false, { key: again })
  await signUp(BOOKS.later)
  await book('later', false, { key: again })

  // A yes as they book, then a no on a list from a phone whose clock is three hours slow
  await book('slowClock', true)
  await guest('POST', '/api/interest', { theme: 'lake-day-out', phone: BOOKS.slowClock, consent: true, offers: false, agreedAt: new Date(Date.now() - 3 * 3_600_000).toISOString() }, `10.96.0.${++ip}`)

  // As if each had gone ninety days ago, asked as they were
  await q(`UPDATE booking SET status = 'completed', on_date = (now() at time zone 'UTC')::date - 90 WHERE id = ANY($1)`, [Object.values(ids)])
  let n = (await dueNow()).quiet
  check(n === 2, `due: whoever ticked it, and whoever said yes on a list and wasn't asked. Not an empty box after a yes, nor a list without the tick after one, from a slow clock too, nor an empty box said again (${n} of ${Object.keys(ids).length})`)
  await q(`UPDATE booking SET offers_at = now() - interval '1 hour' WHERE id = $1`, [ids.ticked])
  await book('ticked', false)
  await q(`UPDATE booking SET status = 'cancelled' WHERE id = $1`, [ids.ticked])
  n = (await dueNow()).quiet
  check(n === 1, `a later booking with the box left empty takes the yes back, even once it is cancelled (${n})`)
  await q(`UPDATE booking SET offers_at = now() - interval '2 hours' WHERE id = $1`, [ids.ticked])
  n = (await dueNow()).quiet
  check(n === 2, `and the later answer is the one that counts, whichever booking it is on (${n})`)

  // Their copy has both; forgetting clears both
  let r = await admin('POST', '/api/admin/guests/export', { q: BOOKS.ticked })
  check(r.status === 200 && (r.text.match(/"agreed":\s*(?:true|false)/g) ?? []).length === 2 && r.text.includes(OFFERS), `their copy has each answer and its words (${r.status})`)
  await q(`UPDATE booking SET status = 'completed', on_date = (now() at time zone 'UTC')::date - 90 WHERE contact_phone = $1`, [BOOKS.ticked])
  r = await admin('POST', '/api/admin/guests/forget', { q: BOOKS.ticked, confirm: BOOKS.ticked, reason: 'Come-back check', expect: { bookings: 2, signups: 0, plans: 0, surprises: 0, asks: 0, albumItems: 0 } })
  const left = await q('SELECT 1 FROM booking WHERE id = ANY($1) AND forgotten_at IS NOT NULL AND (offers_agreed, offers_at, offers_wording, offers_version) IS NULL', [made.bookings])
  check(r.status === 200 && left.length === 2 && (await dueNow()).quiet === 1, `forgotten: nothing of it stays, and they aren't due (${r.status} ${left.length})`)

  // Two bookings by one number, the later a no with an email on it: forgotten by that email, the first one's yes stays gone
  await book('twoBookings', true)
  const second = await book('twoBookings', false)
  await q(`UPDATE booking SET status = 'completed', on_date = (now() at time zone 'UTC')::date - 90 WHERE contact_phone = $1`, [BOOKS.twoBookings])
  const email = `come-back-${s}-two@example.com`
  await q(`UPDATE booking SET contact_email = $2 WHERE id = $1`, [second.id, email])
  r = await admin('POST', '/api/admin/guests/forget', { q: email, confirm: email, reason: 'Come-back check', expect: { bookings: 1, signups: 0, plans: 0, surprises: 0, asks: 0, albumItems: 0 } })
  const other = await one('SELECT offers_agreed AS agreed, contact_phone AS phone FROM booking WHERE contact_phone = $1', [BOOKS.twoBookings])
  check(r.status === 200 && other?.phone && other.agreed === null && (await dueNow()).quiet === 1, `forgotten by email: the number's other booking keeps no yes to count again (${r.status} ${other?.agreed})`)

  await onThePage()
  await q('DELETE FROM booking WHERE id = ANY($1)', [made.bookings])
  await q('DELETE FROM interest_signup WHERE phone = ANY($1)', [Object.values(BOOKS)])
  made.bookings = []
}

/** The box itself, on a phone and a laptop, signed out */
async function onThePage() {
  const chrome = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  try {
    for (const [device, size] of [['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ['laptop', { viewport: { width: 1280, height: 900 } }]]) {
      const ctx = await chrome.newContext({ ...size, serviceWorkers: 'block', extraHTTPHeaders: { 'x-forwarded-for': `10.96.2.${++ip}` } })
      await ctx.route(/images\.unsplash\.com/, r => r.abort())
      const page = await ctx.newPage()
      let sent = null
      // Sent for real, and read on its way; what follows (the payment) isn't part of this
      await page.route('**/api/bookings', async (r) => { sent = r.request().postDataJSON(); await r.continue() })
      const day = new Date(`${inDays(device === 'phone' ? 50 : 64)}T00:00:00Z`)
      day.setUTCDate(day.getUTCDate() + ((2 - day.getUTCDay() + 7) % 7))
      await page.goto(`${H}/plan/lake-day-out?stay=test-weekend-cabin&date=${day.toISOString().slice(0, 10)}&guests=2&nights=1`, { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: /^Book$/ }).click({ timeout: 15_000 })
      const box = page.getByRole('checkbox', { name: OFFERS })
      const terms = page.getByRole('checkbox', { name: /I agree to the booking terms/ })
      await terms.waitFor({ timeout: 15_000 })
      check(await box.count() === 1 && !await box.isChecked() && await terms.count() === 1, `${device}: a box of its own, beside the terms' and empty`)
      const shot = async (name) => {
        if (!process.env.SHOTS) return
        await box.scrollIntoViewIfNeeded()
        await page.screenshot({ path: `${process.env.SHOTS}/offers-box-${name}-${device}.png` })
      }
      await page.getByLabel('Your name').fill(NAME)
      await page.getByLabel('Or email').fill(`come-back-${s}-sheet@example.com`)
      await terms.check()
      await shot('empty')
      await box.check()
      check(await page.getByText('Add your WhatsApp number above').isVisible(), `${device}: ticked with no number, it asks for one`)
      await shot('ticked')
      const { violations } = await new AxeBuilder({ page }).include('dialog[open]').analyze()
      check(violations.length === 0, `${device}: no axe problem in the open sheet (${violations.map(v => v.id)})`)
      await page.getByLabel('Phone (WhatsApp)').fill(BOOKS.sheet)
      check(!await page.getByText('Add your WhatsApp number above').isVisible(), `${device}: with a number it doesn't`)
      // One books with it ticked, the other left as it came
      if (device === 'laptop') await box.uncheck()
      await page.getByRole('button', { name: /^Hold my places and pay/ }).click()
      await waitFor(() => page.evaluate(() => JSON.parse(localStorage.getItem('senchi:last-booking') ?? 'null')).catch(() => null), Boolean)
      const code = await page.evaluate(() => JSON.parse(localStorage.getItem('senchi:last-booking') ?? 'null')?.code).catch(() => null) ?? null
      const row = (code && await one('SELECT id, offers_agreed AS agreed, offers_wording AS words FROM booking WHERE code = $1', [code])) || null
      if (row) made.bookings.push(row.id)
      check(row?.agreed === (device === 'phone') && row.words === OFFERS && sent?.offers?.agreed === row.agreed, `${device}: booked with it ${device === 'phone' ? 'ticked' : 'empty'}, and that is what is kept (${JSON.stringify([code, row?.agreed])})`)
      await page.goto(`${H}/plan/funeral-weekend?stay=test-weekend-cabin&date=${day.toISOString().slice(0, 10)}&guests=2&nights=1`, { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: /^Book$/ }).click({ timeout: 15_000 })
      await terms.waitFor({ timeout: 15_000 })
      check(await box.count() === 0, `${device}: a funeral weekend's sheet has the terms and no box for offers`)
      await ctx.close()
    }
  }
  finally {
    await chrome.close()
  }
}

async function work() {
  await asTheyBook()
  console.log('== who is due')
  const trips = {}
  trips.anniversary = await trip(WHO.anniversary, '12 months', { theme: 'anniversary-or-birthday' })
  for (const who of ['noSignup', 'noTick', 'tookBack', 'emailOnly', 'forgotten', 'upcoming', 'stopped']) await trip(WHO[who], '12 months', { theme: 'anniversary-or-birthday' })
  await trip(WHO.upcoming, '-20 days', { status: 'confirmed' })
  await trip(WHO.tooOld, '13 months', { theme: 'anniversary-or-birthday' })
  await trip(WHO.tooSoon, '11 months', { theme: 'anniversary-or-birthday' })
  trips.quiet = await trip(WHO.quiet, '90 days')
  await trip(WHO.held, '91 days')
  await trip(WHO.funeral, '90 days', { theme: 'funeral-weekend' })
  await trip(WHO.twice, '90 days')
  await trip(WHO.twice, '40 days')
  made.company = (await one(`INSERT INTO corporate_account (id, organization_id, name) VALUES (gen_random_uuid(), $1, $2) RETURNING id`, [host, `Come back company ${s}`])).id
  trips.company = await trip(WHO.company, '11 months', { theme: 'team-day-out', company: made.company })
  for (const who of ['anniversary', 'tookBack', 'emailOnly', 'forgotten', 'upcoming', 'stopped', 'quiet', 'held', 'funeral', 'twice', 'company', 'tooOld', 'tooSoon']) await signUp(WHO[who])
  await signUp(WHO.noTick, false)
  await signUp(WHO.tookBack, false, 'graduation')
  // One email, two numbers (#1347): the second one's yes is its own. And a number that joins by an email already there takes back its own yes
  const shared = `come-back-${s}@example.com`
  const join = async (body) => { const r = await guest('POST', '/api/interest', { theme: 'graduation', consent: true, offers: false, email: shared, ...body }, `10.96.0.${++ip}`); if (r.status !== 200) throw new Error(`sign-up returned ${r.status}`) }
  await join({ phone: WHO.noTick })
  await join({ phone: WHO.company, offers: true })
  await join({ offers: true })
  const byNumber = Object.fromEntries((await q(`SELECT phone, consent_offers AS yes FROM interest_signup WHERE email = $1`, [shared])).map(x => [x.phone, x.yes]))
  check(byNumber[WHO.noTick] === false && byNumber[WHO.company] === true, `a yes stays with the number that gave it (${Object.values(byNumber)})`)
  await q(`UPDATE interest_signup SET consent_wording = 'Email me when it opens.' WHERE phone = $1`, [WHO.emailOnly])
  await q(`UPDATE interest_signup SET forgotten_at = now() WHERE phone = $1`, [WHO.forgotten])
  await q(`INSERT INTO whatsapp_stop (contact_hash) VALUES ($1) ON CONFLICT DO NOTHING`, [hashOf(WHO.stopped)])
  await runJob(db, boss, 'rules.measures-now')
  const counts = Object.fromEntries((await q(`SELECT part, value FROM rule_measure WHERE measure = 'come_backs_due' AND day = (now() at time zone 'UTC')::date`)).map(x => [x.part, Number(x.value)]))
  check(counts.anniversary === 1 && counts.quiet === 2 && counts.company === 1, `one anniversary, two quiet, one company, of ${made.bookings.length} trips (${JSON.stringify(counts)})`)

  console.log('== off, as it ships')
  await look()
  await sweep()
  check(!(await runs('anniversary')).length && !(await runs('quiet')).length && !(await runs('company')).length && !(await q('SELECT 1 FROM come_back')).length && !wa.length, `nothing asked, claimed or sent (${wa.length})`)
  let r = await admin('GET', '/api/admin/playbooks')
  const mine = r.json.playbooks.filter(p => p.rule === 'R11')
  check(mine.length === 3 && mine.every(p => !p.on && p.firstWaits), `three playbooks, all off, each one's first waits (${mine.map(p => `${p.id} ${p.on}`)})`)

  console.log('== words Meta hasn\'t approved')
  // R11 says act by itself: the first still waits
  await setting('rules.r11', { level: 2, companiesLevel: 2 })
  await switchOn('anniversary')
  await look()
  let run = await last('anniversary')
  check(run?.status === 'nothing' && /Meta hasn't approved/.test(run.result), `nothing to do yet: ${run?.result}`)
  for (const t of ['come_back_anniversary', 'come_back_company', 'come_back_quiet']) approved.add(t)

  console.log('== the first waits for a yes')
  await look()
  run = await last('anniversary')
  let a = await inboxOf(run)
  check(run.status === 'waiting' && run.level === 3 && a?.status === 'waiting', `approved by Meta: it waits in the inbox at level ${run.level}, with R11 at 2`)
  check(/^Write to 1 guest: an anniversary/.test(a.title) && /You celebrated with/.test(a.will) && /said yes to offers/.test(a.will), `it says how many and the words: ${a.title}`)
  check(JSON.stringify(a.now.on) === JSON.stringify([trips.anniversary]), 'sealed over exactly whose trip it is about')
  await sweep()
  check(!wa.length && !(await q('SELECT 1 FROM come_back')).length, 'nobody is claimed or written to')
  // Made to look like a plain task: doing it only asks for the yes
  const reset = () => q(`UPDATE rule_run SET level = 3, status = 'waiting', created_at = now(), result = NULL, decided_by = NULL, decided_at = NULL WHERE id = $1`, [run.id])
  await q(`UPDATE rule_run SET level = 1, status = 'open' WHERE id = $1`, [run.id])
  r = await admin('POST', `/api/admin/playbooks/runs/${run.id}/accept`, {})
  run = await last('anniversary')
  check(r.json?.status === 'waiting' && run.status === 'waiting' && run.level === 3 && !(await q('SELECT 1 FROM come_back')).length, `pressed as a task: ${r.json?.result}`)
  // …and like one the app was doing by itself when it stopped: taken up again, and refused
  await q(`UPDATE rule_run SET level = 2, status = 'acting', created_at = now() - interval '6 minutes' WHERE id = $1`, [run.id])
  await look()
  run = await one('SELECT * FROM rule_run WHERE id = $1', [run.id])
  check(run.status === 'failed' && /waits for somebody to approve it/.test(run.result) && !(await q('SELECT 1 FROM come_back')).length, `done without a yes: refused (${run.result})`)
  await reset()

  console.log('== a yes, to exactly what was shown')
  const old = (await inboxOf(run)).seal
  await trip(WHO.late, '12 months', { theme: 'anniversary-or-birthday' })
  await signUp(WHO.late)
  r = await yes(run, old)
  check(r.status === 409 && !(await q('SELECT 1 FROM come_back')).length, `somebody else is due since: ${said(r)}`)
  a = await inboxOf(run)
  check(/^Write to 2 guests: /.test(a.title), `shown again: ${a.title}`)
  await q('UPDATE "user" SET two_factor_enabled = false WHERE email = $1', [adminEmail])
  r = await yes(run)
  check(r.status === 403, `a yes needs two-step sign-in: ${r.status}`)
  await q('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [adminEmail])
  const both = await Promise.all([yes(run), yes(run)])
  check(both.map(x => x.status).sort().join() === '200,409', `two taps, one yes (${both.map(x => x.status)})`)
  await sweep()
  const [m] = got(WHO.anniversary)
  const values = m?.template.components.find(c => c.type === 'body').parameters.map(p => p.text) ?? []
  check(got(WHO.anniversary).length === 1 && got(WHO.late).length === 1 && m.template.name === 'come_back_anniversary' && values.length === 2 && /^[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]+ \d{4}$/.test(values[1]), `each hears once, with their own day (${values.join(' · ')})`)
  check(m?.template.components.find(c => c.type === 'button')?.parameters[0].text === 'anniversary-or-birthday', 'the button opens the occasion')
  check(wa.length === 2 && !['noSignup', 'noTick', 'tookBack', 'emailOnly', 'forgotten', 'upcoming', 'stopped', 'tooOld', 'tooSoon'].some(k => got(WHO[k]).length), `a guest without a standing yes to offers is skipped, whoever approves (${wa.length} sent)`)
  const row = await kept(WHO.anniversary, 'anniversary')
  const logged = await q(`SELECT * FROM message_log WHERE kind = 'come_back' AND subject LIKE $1`, [`${row.id}:%`])
  check(row.state === 'sent' && row.sent_at && row.booking_id === trips.anniversary && logged.length === 1 && logged[0].status === 'sent' && logged[0].cover_text === null, `kept as sent, once, with no text to cover it (${row.state})`)

  console.log('== the outbox holds one that may not leave')
  await switchOn('anniversary', 'quiet')
  await look()
  run = await last('quiet')
  check(run.status === 'waiting' && run.level === 3 && /^Write to 2 guests: /.test(run.title), `another rule's first waits too: ${run.title}`)
  // Only the one the outbox holds: the other's sign-up is taken back a moment
  await q(`UPDATE interest_signup SET consent_offers = false WHERE phone = $1`, [WHO.quiet])
  r = await yes(run)
  check(r.status === 409, `one took the yes back since: ${said(r)}`)
  r = await yes(run)
  await sweep()
  check(r.status === 200 && (await kept(WHO.held, 'quiet'))?.state === 'held' && !got(WHO.held).length, `held, nothing left (${(await kept(WHO.held, 'quiet'))?.state})`)
  await q(`UPDATE interest_signup SET consent_offers = true WHERE phone = $1`, [WHO.quiet])
  // Due before any look saw the last one over: a run of its own all the same
  await look()
  run = await last('quiet')
  check((await runs('quiet')).length === 2 && run.status === 'waiting' && run.level === 3, `none has really gone, so the next is still the first (${run.status}, level ${run.level})`)
  await yes(run)
  await sweep()
  check(got(WHO.quiet).length === 1 && got(WHO.quiet)[0].template.components.find(c => c.type === 'button')?.parameters[0].text === 'plan', 'approved: it goes, and its button builds a day')

  console.log('== later ones follow the rule\'s level')
  await look()
  trips.later = await trip(WHO.later, '90 days')
  await signUp(WHO.later)
  await look()
  run = await last('quiet')
  check(run.status === 'done' && run.level === 2 && !(await inboxOf(run)) && run.decided_by === null, `at level 2 it acts by itself: ${run.result}`)
  await sweep()
  check(got(WHO.later).length === 1, 'and the message goes')

  console.log('== once a year each')
  const count = wa.length
  await Promise.all([look(), look()])
  await sweep()
  check(wa.length === count, `looked at again: nobody twice (${wa.length})`)
  await q(`UPDATE booking SET on_date = on_date - 1 WHERE id = $1`, [trips.later])
  await look()
  await sweep()
  check(got(WHO.later).length === 1, 'nor when the same trip is due another day')
  const again = await db.query(`INSERT INTO come_back (id, organization_id, rule, person_hash, due_on) SELECT gen_random_uuid(), organization_id, rule, person_hash, due_on FROM come_back WHERE person_hash = $1`, [hashOf(WHO.later)]).then(() => 'taken', e => e.code)
  check(again === '23505', `the database refuses a second row for a person and a rule (${again})`)
  await aYearLater(WHO.later, 'quiet', trips.later, '90 days')
  await look()
  await sweep()
  check(got(WHO.later).length === 2, `the year after, once more (${got(WHO.later).length})`)

  console.log('== a reply ends the rule for them')
  check(await says(WHO.later, 'Thank you, not this time') === 200, 'they write back')
  check(!!(await waitFor(() => kept(WHO.later, 'quiet'), x => x?.stopped_at))?.stopped_at, 'kept, as it arrives')
  await aYearLater(WHO.later, 'quiet', trips.later, '90 days')
  await look()
  await sweep()
  check(got(WHO.later).length === 2, 'a year on, nothing more from it')
  trips.hidden = await trip(WHO.hidden, '90 days')
  await signUp(WHO.hidden)
  await look()
  await sweep()
  await says(WHO.hidden, 'START')
  check(!(await kept(WHO.hidden, 'quiet')).stopped_at, 'START alone isn\'t a reply')
  await says(WHO.hidden, 'STOP', { hidden: true, quotes: got(WHO.hidden)[0]?.id })
  check(!!(await waitFor(() => kept(WHO.hidden, 'quiet'), x => x?.stopped_at))?.stopped_at, 'somebody who hides their number is known by what they quote')
  check((await q('SELECT 1 FROM whatsapp_stop WHERE contact_hash = $1', [hashOf(WHO.hidden)])).length === 1, 'and their STOP is kept for the number we wrote to')
  // With nothing quoted (#1350): a message from their number told us their id, and a STOP under the id alone ends the number's rules
  await says(WHO.anniversary, 'START')
  await says(WHO.anniversary, 'STOP', { hidden: true })
  check(!!(await waitFor(() => kept(WHO.anniversary, 'anniversary'), x => x?.stopped_at))?.stopped_at, 'a STOP that quotes nothing ends it too, once we know whose the id is')
  await says(WHO.anniversary, 'START', { hidden: true })

  console.log('== stopped before it goes')
  busy = true
  trips.undone = await trip(WHO.undone, '90 days')
  await signUp(WHO.undone)
  await look()
  await sweep()
  check((await kept(WHO.undone, 'quiet')).state === 'waiting', 'Meta says to slow down: it waits')
  r = await admin('POST', `/api/admin/playbooks/runs/${(await last('quiet')).id}/undo`, {})
  check(r.status === 200 && /^1 guest won't/.test(r.json.result), `undone: ${r.json?.result}`)
  await look()
  trips.withdrew = await trip(WHO.withdrew, '90 days')
  await signUp(WHO.withdrew)
  await look()
  await sweep()
  await signUp(WHO.withdrew, false)
  trips.off = await trip(WHO.off, '12 months', { theme: 'anniversary-or-birthday' })
  await signUp(WHO.off)
  await look()
  await sweep()
  check((await kept(WHO.off, 'anniversary'))?.state === 'waiting', 'two more wait')
  // Two more: one whose day the settings would no longer give, and one the server stopped on after asking Meta
  for (const who of ['moved', 'crashed']) { await trip(WHO[who], '90 days'); await signUp(WHO[who]) }
  await look()
  await sweep()
  await q(`UPDATE booking SET on_date = on_date + 40 WHERE contact_phone = $1`, [WHO.moved])
  await q(`UPDATE message_log SET status = 'sending', retry = false, updated_at = now() - interval '11 minutes' WHERE kind = 'come_back' AND subject LIKE $1`, [`${(await kept(WHO.crashed, 'quiet')).id}:%`])
  await switchOn('quiet')
  busy = false
  // The ten minutes before another try, gone by
  await q(`UPDATE come_back SET tried_at = date_trunc('milliseconds', now() - interval '11 minutes') WHERE state = 'waiting'`)
  await sweep()
  check(got(WHO.moved).length === 1 && (await kept(WHO.moved, 'quiet')).state === 'sent', 'a wait changed since doesn\'t take back one already asked for')
  const cut = await kept(WHO.crashed, 'quiet')
  check(!got(WHO.crashed).length && cut.state === 'sent' && cut.sent_at, `cut off as Meta was asked: counted as gone, never sent twice (${cut.state})`)
  const states = [await kept(WHO.undone, 'quiet'), await kept(WHO.withdrew, 'quiet'), await kept(WHO.off, 'anniversary')].map(x => x.state)
  check(states.join() === 'dropped,dropped,dropped' && ![WHO.undone, WHO.withdrew, WHO.off].some(p => got(p).length), `undone, a yes taken back, its rule switched off: none goes (${states})`)

  console.log('== declined: passed over, and nobody waits behind it')
  await switchOn('company')
  await look()
  run = await last('company')
  await setting('rules.playbooks', {})
  r = await yes(run)
  check(r.status === 409 && /switched off/.test(said(r)) && !(await kept(WHO.company, 'company')), `switched off while it waits: a yes does nothing (${said(r)})`)
  await switchOn('company')
  await look()
  run = await last('company')
  await q(`UPDATE approval SET expires_at = now() - interval '1 minute' WHERE run_id = $1`, [run.id])
  await runJob(db, boss, 'rules.approvals')
  check((await last('company')).status === 'expired', 'nobody answers in its time')
  await look()
  check((await last('company')).id !== run.id && (await last('company')).status === 'waiting', 'it is asked again: no answer isn\'t a no')
  run = await last('company')
  a = await inboxOf(run)
  check(run.status === 'waiting' && /Your company's day with/.test(a.will), `a company's first: ${a.title}`)
  r = await admin('POST', `/api/admin/approvals/${a.id}/decline`, { reason: 'Not this year' })
  await look()
  check(r.status === 200 && (await last('company')).ended_at !== null && !(await kept(WHO.company, 'company')), 'declined: over, and not asked again')
  await q(`UPDATE rule_run SET decided_at = now() - interval '5 days' WHERE id = $1`, [run.id])
  // Due well before that no, whatever a short month does to eleven months
  await q(`UPDATE booking SET on_date = on_date - 6 WHERE id = $1`, [trips.company])
  await trip(WHO.nextDay, '11 months', { theme: 'team-day-out', company: made.company })
  await signUp(WHO.nextDay)
  await look()
  run = await last('company')
  check(run.status === 'waiting' && /^Write to 1 guest: /.test(run.title), `the next day's is a task of its own, for one: ${run.title}`)

  console.log('== their own copy, and being forgotten')
  r = await admin('POST', '/api/admin/guests/export', { q: WHO.later })
  check(r.status === 200 && /"comeBackMessages":\s*\[\s*\{/.test(r.text) && r.text.includes('endedByYourReply'), `the copy says what they were sent (${r.status})`)
  await q(`UPDATE booking SET status = 'completed' WHERE contact_phone = ANY($1)`, [[WHO.later, WHO.quiet]])
  for (const p of [WHO.later, WHO.quiet]) {
    const f = await admin('POST', '/api/admin/guests/find', { q: p })
    r = await admin('POST', '/api/admin/guests/forget', { q: p, confirm: p, reason: 'Come-back check', expect: { bookings: f.json?.bookings?.length, signups: f.json?.signups?.length, plans: 0, surprises: 0, asks: 0, albumItems: 0 } })
    if (r.status !== 200) check(false, `forgetting returned ${r.status}: ${r.text.slice(0, 200)}`)
  }
  const replied = await kept(WHO.later, 'quiet')
  check(!(await kept(WHO.quiet, 'quiet')) && replied?.stopped_at && replied.booking_id === null, 'forgotten: the row goes; a reply stays, as a hash with no trip')

  console.log('== nobody is named')
  const people = /24 ?000 ?07(?:0[1-9]|[1-3]\d)/
  const out = readFileSync(LOG, 'utf8').slice(logFrom)
  check(!people.test(out) && !out.includes(NAME) && !out.includes(TOKEN), 'the server log')
  const events = await q(`SELECT e.*, w.about, w.reason, w.error FROM activity_event e LEFT JOIN activity_words w ON w.event_id = e.id WHERE e.at >= $1 AND (e.action LIKE 'come_back%' OR e.action LIKE 'rules.%')`, [startedAt])
  const has = action => events.some(e => e.action === action)
  check(!people.test(JSON.stringify(events)) && ['come_back', 'come_back.queued', 'come_back.dropped', 'come_back.replied', 'rules.approval_approved'].every(has), `the events (${events.length})`)
  check(!people.test(JSON.stringify([await q('SELECT * FROM rule_run'), await q('SELECT * FROM approval'), await q('SELECT * FROM come_back'), await q(`SELECT * FROM rule_measure WHERE measure = 'come_backs_due'`)])), 'the runs, the approvals and what is kept')
}

try {
  await waitFor(() => fetch(`${H}/api/health`).then(x => x.ok, () => false), Boolean, { ceilingMs: 60_000 })
  await boss.start()
  // On a database no server has run on, its queues come a moment after it answers
  const QUEUES = ['rules.playbooks', 'rules.measures-now', 'rules.approvals', 'whatsapp.sweep']
  await waitFor(() => q('SELECT name FROM pgboss.queue WHERE name = ANY($1)', [QUEUES]).catch(() => []), x => x.length === QUEUES.length, { ceilingMs: 60_000 })
  const r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  await withTwoStep(db, adminEmail, work)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  await boss.stop({ graceful: false }).catch(() => {})
  server.kill('SIGTERM')
  if (!await Promise.race([exited.then(() => true), waitFor(() => server.exitCode !== null, Boolean, { ceilingMs: 15_000 })])) server.kill('SIGKILL')
  closeSync(log)
  const mine = `(SELECT id FROM rule_run WHERE playbook LIKE 'come-back-%' AND created_at >= '${startedAt.toISOString()}')`
  await clearEvents(db, `at >= $1 AND (action LIKE 'come_back%' OR subject_id IN (SELECT id::text FROM rule_run WHERE playbook LIKE 'come-back-%') OR subject_id IN (SELECT id::text FROM approval WHERE run_id IN ${mine}))`, [startedAt])
  await q(`DELETE FROM approval WHERE run_id IN ${mine}`)
  await q(`DELETE FROM come_back`)
  await q(`DELETE FROM rule_run WHERE id IN ${mine}`)
  await q(`DELETE FROM rule_measure WHERE measure = 'come_backs_due'`)
  await q(`DELETE FROM message_log WHERE kind = 'come_back'`)
  await q(`DELETE FROM whatsapp_chat WHERE contact = ANY($1)`, [Object.values(WHO).flatMap(p => [p, metaId(p)])])
  await q('DELETE FROM whatsapp_event')
  await q('DELETE FROM whatsapp_stop WHERE contact_hash = ANY($1)', [Object.values(WHO).flatMap(p => [hashOf(p), hashOf(metaId(p))])])
  await q('DELETE FROM platform_setting WHERE key = ANY($1)', [Object.values(WHO).map(p => `whatsapp.id:${hashOf(metaId(p))}`)])
  await q(`DELETE FROM interest_signup WHERE phone = ANY($1) OR email LIKE 'come-back-%@example.com' OR (phone IS NULL AND email IS NULL AND created_at >= $2)`, [[...Object.values(WHO), ...Object.values(BOOKS)], startedAt])
  await q('DELETE FROM booking WHERE id = ANY($1) OR contact_phone = ANY($2)', [made.bookings, Object.values(BOOKS)])
  if (made.staffEmail) await q('DELETE FROM "user" WHERE email = $1', [made.staffEmail])
  if (made.product) {
    await q('DELETE FROM slot WHERE product_id = $1', [made.product])
    await q('DELETE FROM product WHERE id = $1', [made.product])
  }
  if (made.company) await q('DELETE FROM corporate_account WHERE id = $1', [made.company])
  await q(`DELETE FROM platform_setting WHERE ${MINE}`)
  for (const b of before) await q('INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, $4)', [b.key, JSON.stringify(b.value), b.updated_by, b.updated_at])
  await db.end()
  meta.close()
}
if (failures.length) {
  console.error(`\n${failures.length} come-back checks failed`)
  process.exit(1)
}
console.log('\nAll come-back checks passed')
process.exit(0)
