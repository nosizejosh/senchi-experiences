#!/usr/bin/env node
/**
 * Answering what guests write about a trip, and offering a good rating Google
 * (#1098, D492), against a running server and its database:
 *
 * - off, as it starts: words get no draft, and no page offers Google;
 * - Google: only with the switch on, a link of the host's own and good enough
 *   stars; the link is the owner's, with two-step sign-in and a reason, and
 *   only ever one of Google's; what the page sends Google is nothing;
 * - a guest's words get a draft the moment they are saved, once a booking,
 *   waiting in the approvals inbox with R29's clock; words from before it was
 *   switched on don't, nor stars alone;
 * - a yes makes it ready and sends nothing; only a person saying they sent it
 *   stops the clock; late, R29 is red in the control room, and not once sent;
 * - a no stops the clock too, with why, and can be taken back; a yes that ran
 *   out is asked for again; a guest who writes again gets a new draft;
 * - no rating is changed by any of it, and nothing is posted or sent;
 * - one or two stars open their corrective action at once (R19, D478);
 * - the Growth desk drafts only once a setting says so and it is on, from words
 *   written since (#1361, D541): a stand-in model gets them as somebody else's,
 *   with no tool, name, number or email; off, at its cap, down, or breaking a
 *   rule twice, our own words are there, and nobody has a task for it;
 * - no name or word of the guest's is in the inbox's rows, the event log or the
 *   server's log, and forgetting the guest takes our answer too.
 *
 * Usage: NODE_ENV=test node scripts/review-reply-check.mjs http://localhost:3000
 * SERVER_LOG names the server's log; SHOTS a folder for screenshots;
 * ONLY_SERVER=1 leaves the browser out. Needs the variables and seeds of
 * scripts/ratings-check.mjs and the smoke step "The admin owns Senchi".
 * Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, inDays, person, waitFor, wakeWorker, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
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
const q = async (text, args) => (await db.query(text, args)).rows
const one = async (text, args) => (await q(text, args))[0]
const s = randomUUID().slice(0, 6)
const SLUGS = [`reply-check-boat-${s}`, `reply-check-walk-${s}`]
const NAMES = [`Reply boat ${s}`, `Reply walk ${s}`]
const FIRST = 'Replycheck'
const PHONE = `+23326${String(Date.now()).slice(-7)}`
const WORDS = `The captain sang all the way ${s}`
const LINK = 'https://g.page/r/ReplyCheck_1/review'
const KEYS = ['rules.review-replies', 'rules.r29', 'rules.ai-desk-growth']
const [admin, anon, guest] = [person(H), person(H), person(H)]
const adminEmail = adminEmails.split(',')[0].trim()
const started = new Date()
const codes = [], users = [], products = []
let ip = 0, browser, org, before
const from = () => `10.140.${Math.floor(++ip / 250)}.${ip % 250 + 1}`
const twice = work => withTwoStep(db, adminEmail, work)
const said = r => r.json?.statusMessage ?? r.status

async function someone(name, slug, role) {
  const email = `reply-check-${name}-${s}@example.com`
  const password = `Rr-${s}-Passw0rd!`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Reply check ${name}`, role: 'user' })
  const u = await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])
  users.push(u.id)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $2, $3, now() FROM organization WHERE slug = $1`, [slug, u.id, role])
  const who = person(H)
  const r = await who('POST', '/api/auth/sign-in/email', { email, password }, from())
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  return who
}
/** A booking of both experiences whose trip was yesterday */
async function went(phone = PHONE, contact = `${FIRST} Mensah`) {
  const r = await admin('POST', '/api/bookings', { theme: 'lake-day-out', date: inDays(20), guests: 1, stops: SLUGS, idempotencyKey: randomUUID(), contact: { name: contact, phone }, acceptTerms: true }, from())
  if (r.status !== 201) throw new Error(`booking returned ${r.status} ${r.text.slice(0, 200)}`)
  codes.push(r.json.code)
  await q(`UPDATE booking SET on_date = $2, status = 'paid' WHERE code = $1`, [r.json.code, inDays(-1)])
  await q(`UPDATE booking_line SET on_date = $2, status = 'accepted' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [r.json.code, inDays(-1)])
  return { code: r.json.code, token: r.json.token }
}
const rate = (b, ...given) => guest('POST', `/api/bookings/${b.code}/ratings`, { token: b.token, ratings: given.flatMap((g, i) => g ? [{ product: SLUGS[i], stars: g[0], ...(g[1] ? { words: g[1] } : {}) }] : []) }, from())
const see = b => guest('GET', `/api/bookings/${b.code}/ratings?token=${encodeURIComponent(b.token)}`, undefined, from())
const repliesTo = b => q(`SELECT r.*, a.status AS answer, a.id AS asked, a.seal, a.expires_at, row_to_json(a)::text AS row FROM review_reply r LEFT JOIN approval a ON a.id = r.approval_id WHERE r.booking_id = (SELECT id FROM booking WHERE code = $1) ORDER BY r.created_at`, [b.code])
const live = async b => (await repliesTo(b)).find(r => ['written', 'ready'].includes(r.status))
const waits = b => waitFor(async () => await live(b), r => r?.answer === 'waiting', { ceilingMs: 40_000 })
const inInbox = async (id) => { const i = (await admin('GET', '/api/admin/approvals')).json; return [...i.waiting, ...i.before].find(x => x.id === id) }
const mineIn = (list, b) => list.ratings.filter(x => x.code === b.code && x.words)
const act = (id, action, who = admin) => who('POST', `/api/admin/review-replies/${id}`, { action })
const yes = r => twice(() => admin('POST', `/api/admin/approvals/${r.asked}/approve`, { seal: r.seal }))
async function job(queue, data = {}) {
  const { id } = await one(`INSERT INTO pgboss.job (name, data) VALUES ($1, $2) RETURNING id`, [queue, JSON.stringify(data)])
  await wakeWorker(db, queue)
  const state = await waitFor(async () => (await one('SELECT state FROM pgboss.job WHERE id = $1', [id]))?.state, x => ['completed', 'failed', 'cancelled'].includes(x), { ceilingMs: 90_000 })
  if (state !== 'completed') throw new Error(`${queue}: ${state}`)
}
const look = () => job('bookings.review-replies')
/** Every job a rating woke has ended, so what isn't there won't come */
const quiet = () => waitFor(async () => Number((await one(`SELECT count(*) AS n FROM pgboss.job WHERE name IN ('bookings.review-replies', 'rules.corrective-actions') AND state IN ('created', 'active', 'retry')`)).n), n => n === 0, { ceilingMs: 60_000 })
async function setting(patch) {
  const now = (await admin('GET', '/api/admin/rules/review-replies')).json
  const r = await twice(() => admin('PUT', '/api/admin/rules/review-replies', { settings: { ...now.settings, ...patch }, reason: 'Review reply check', basedOn: now.updatedAt }))
  if (r.status !== 200) throw new Error(`setting not saved: ${r.status} ${r.text.slice(0, 200)}`)
}
const r29 = async () => (await admin('GET', '/api/admin/control-room')).json.rules.find(r => r.id === 'R29')
/* The stand-in model, for the one part of this that asks one */
const seen = []
let says = [], down = false
const model = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    const body = JSON.parse(raw || '{}')
    seen.push({ raw, body })
    res.writeHead(down ? 529 : 200, { 'content-type': 'application/json' })
    res.end(down ? '{"error":{"type":"overloaded_error"}}' : JSON.stringify({ content: [{ type: 'text', text: says.length > 1 ? says.shift() : says[0] ?? '' }], usage: { input_tokens: 900, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 60 } }))
  })
})
await new Promise(resolve => model.listen(Number(process.env.CONCIERGE_STANDIN_PORT || 4013), '127.0.0.1', resolve))
const replyLine = async () => (await r29()).lines.find(l => l.part === 'reply')

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  org = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`))?.id
  if (!org) throw new Error('Seed the catalogue first (senchi missing)')
  before = { settings: await q(`SELECT * FROM platform_setting WHERE key = ANY($1) OR key = $2`, [KEYS, `review-link@${org}`]), measures: await q(`SELECT * FROM rule_measure WHERE measure IN ('review_reply', 'capa_clocks')`) }
  if (before.settings.length) throw new Error('Replies, R29 or this host\'s Google link are set here already: run this check on a test database')
  // Another check's words, which the switch made older below would count. Put back at the end
  before.words = await q(`SELECT id, words_at FROM trip_rating WHERE words_at IS NOT NULL`)
  await q(`UPDATE trip_rating SET words_at = '2020-01-01' WHERE words_at IS NOT NULL`)
  for (const [i, slug] of SLUGS.entries()) products.push((await one(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', $3, 'per_person', 1000, 'instant', 'published', true, true, current_date) RETURNING id`, [org, slug, NAMES[i]])).id)
  // The corrective actions began looking before any of these ratings
  await job('rules.corrective-actions')

  console.log('== off, as it starts')
  const early = await went()
  r = await rate(early, [5, `Early words ${s}`])
  await quiet()
  check(r.status === 200 && r.json.google === null && !(await repliesTo(early)).length, `words get no draft, and the page offers nothing (${r.status} ${JSON.stringify(r.json?.google)})`)
  await job('rules.measures-now')
  let line = await replyLine()
  check(line?.state === 'none' && /switched off/.test(line.why ?? ''), `R29 says it is switched off, not that nobody waits (${line?.state} ${line?.why})`)

  console.log('== the host\'s Google link')
  const API = '/api/host/senchi/review-link'
  const [owner, hostAdmin, partner] = [await someone('owner', 'senchi', 'owner'), await someone('host-admin', 'senchi', 'admin'), await someone('partner', 'dodi-world', 'owner')]
  const none = randomUUID()
  const got = []
  for (const who of [anon, partner]) for (const [m, p, b] of [['GET', API], ['PUT', API, { url: LINK, reason: 'Try it', basedOn: null }], ['POST', `/api/admin/review-replies/${none}`, { action: 'sent' }]]) got.push((await who(m, p, b)).status)
  check(got.join() === '401,401,401,403,403,403', `signed out 401, another business 403, on all three routes (${got.join()})`)
  check((await owner('POST', `/api/admin/review-replies/${none}`, { action: 'sent' })).status === 403, 'nor does the host\'s owner say a reply was sent: that is 82Brands\'')
  const put = (who, u, reason = 'Our own page', basedOn = null) => who('PUT', API, { url: u, reason, basedOn })
  check((await put(hostAdmin, LINK)).status === 403, 'the host\'s admin reads it and can\'t change it')
  r = await put(owner, LINK)
  check(r.status === 403 && !(await one(`SELECT 1 FROM platform_setting WHERE key = $1`, [`review-link@${org}`])), `the owner needs two-step sign-in (${said(r)})`)
  const bad = []
  for (const u of ['https://evil.example/review', 'https://g.page.evil.example/r/x/review', 'javascript:alert(1)', 'https://www.google.com/url?q=https://evil.example']) bad.push((await twice(() => put(admin, u))).status)
  check(bad.join() === '422,422,422,422', `only Google's own addresses (${bad.join()})`)
  check((await twice(() => put(admin, LINK, 'x'))).status === 400, 'and never without a reason')

  console.log('== after a good rating, one more step')
  await setting({ google: 'on' })
  const good = await went()
  r = await rate(good, [5], [4])
  check(r.json?.google === null, 'switched on, and this host has no link: no step')
  r = await twice(() => put(admin, LINK))
  check(r.status === 200 && r.json.url === LINK, `the link is saved (${r.status} ${r.json?.url})`)
  check((await twice(() => put(admin, null, 'An old page'))).status === 409, 'a page opened before that can\'t save over it')
  r = await see(good)
  check(r.json?.google?.url === LINK && r.json.google.host === 'Senchi Retreat', `5 and 4 stars: offered, by the host's name (${JSON.stringify(r.json?.google)})`)
  const html = (await guest('GET', `/booking/${good.code}?token=${encodeURIComponent(good.token)}`, undefined, from())).text
  const a = /<a[^>]*href="https:\/\/g\.page[^>]*>/.exec(html)?.[0] ?? ''
  check(/rel="[^"]*noreferrer/.test(a) && /referrerpolicy="no-referrer"/.test(a) && !a.includes(good.token) && !a.includes(good.code), `the page's link tells Google nothing: no booking, no address it came from (${a.slice(0, 160)})`)
  const mixed = await went()
  r = await rate(mixed, [5], [3])
  check(r.json?.google === null, 'one stop at 3 stars: not offered, by default')
  await setting({ googleFrom: 1 })
  check((await see(mixed)).json?.google?.url === LINK, 'at 1 star, as Google asks, everyone who rates is offered it')
  check((await see(await went())).json?.google === null, 'and nobody before they rate')

  console.log('== words get a draft at once')
  await setting({ replies: 'on', googleFrom: 4 })
  await look()
  check(!(await repliesTo(early)).length, 'what was written before it was switched on gets none')
  const starsOnly = await went()
  await rate(starsOnly, [5])
  const b = await went()
  r = await rate(b, [5, WORDS], [4, `Good shoes needed ${s}`])
  const asGiven = await q(`SELECT product_id, stars, words, words_state, words_at, left_out_at FROM trip_rating WHERE booking_id = (SELECT id FROM booking WHERE code = $1) ORDER BY product_id`, [b.code])
  let reply = await waits(b)
  check(reply?.answer === 'waiting' && (await repliesTo(b)).length === 1, `two stops with words, one draft, in the inbox by itself (${reply?.answer})`)
  check(!(await repliesTo(starsOnly)).length, 'stars with no words get none')
  check(reply.message.includes(`${NAMES[0]} and ${NAMES[1]}`) && reply.message.includes('[guest]'), `it names both stops, and [guest] for the name (${reply.message.slice(0, 90).replace(/\n/g, ' ')})`)
  check(!reply.row.includes(FIRST) && !reply.row.includes('captain') && !reply.row.includes(PHONE), 'the inbox keeps no name, number or word of the guest\'s')
  let shown = await inInbox(reply.asked)
  const wroteAt = Math.min(...asGiven.map(x => +x.words_at))
  check(shown.door === 'A message to a guest' && shown.from === 'The app' && shown.said.some(x => x.words === WORDS) && shown.said.length === 2 && Date.parse(shown.due) === wroteAt + 48 * 3_600_000, `it shows what they wrote, and an answer by 48 hours after (${shown.door}, ${shown.from}, ${shown.due})`)
  await look()
  await look()
  check((await repliesTo(b)).length === 1 && Number((await one(`SELECT count(*) AS n FROM approval WHERE input->>'reply' = $1`, [reply.id])).n) === 1, 'looked at again: nothing twice')

  console.log('== the clock')
  // The switch is about to be made older than those first words, which would then count
  await q(`UPDATE trip_rating SET words = NULL, words_state = 'none', words_at = NULL WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [early.code])
  const older = async (x, hours) => {
    await q(`UPDATE setting_change SET created_at = now() - interval '30 days' WHERE key = 'rules.review-replies'`)
    await q(`UPDATE trip_rating SET words_at = now() - make_interval(mins => $2) WHERE words IS NOT NULL AND booking_id = (SELECT id FROM booking WHERE code = $1)`, [x.code, Math.round(hours * 60)])
    // The reply is about the same words, written earlier
    await q(`UPDATE review_reply r SET covers = (SELECT jsonb_agg(jsonb_build_object('rating', t.id::text, 'at', to_char(t.words_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), 'stars', t.stars)) FROM trip_rating t WHERE t.booking_id = r.booking_id AND t.words IS NOT NULL) WHERE r.status = 'written' AND r.booking_id = (SELECT id FROM booking WHERE code = $1)`, [x.code])
  }
  await older(b, 47.01)
  await job('rules.measures-now')
  line = await replyLine()
  check(line?.state === 'amber' && line.value === '48 hours', `47 hours and a bit: close (${line?.state} ${line?.value}, ${line?.limit})`)
  await older(b, 48.05)
  await job('rules.measures-now')
  let rule = await r29()
  line = rule.lines.find(l => l.part === 'reply')
  check(rule.state === 'red' && line.state === 'red' && line.value === '49 hours' && line.limit === 'At most 48 hours', `past 48 hours: red (${rule.state} ${line.value}, ${line.limit})`)
  check(rule.tasks.some(t => t.to === 'approvals' && /1 guest waits/.test(t.label)), `with a way to the inbox (${rule.tasks.map(t => t.label).join()})`)
  const behind = (await admin('GET', `/api/admin/control-room/behind?measure=${rule.measure}&part=reply&day=${rule.day}`)).json
  check(JSON.stringify(behind).includes(b.code) && !JSON.stringify(behind).includes('captain'), 'and behind it the booking\'s code, never the words')
  check((await inInbox(reply.asked)).due < new Date().toISOString(), 'the inbox has it as late')

  console.log('== a yes, then a person sends it')
  const edit = message => twice(async () => { const x = await live(b); return admin('POST', `/api/admin/approvals/${x.asked}/edit`, { seal: x.seal, change: { messages: [message] } }) })
  // Made older above, so it is shown again once before anything is done to it
  r = await edit('Hello [guest]. [sender]')
  check(r.status === 409 && /changed since/.test(said(r)), `changed under the page: read again first (${said(r)})`)
  r = await edit('Hello [guest], I will ring you on [day]. [sender]')
  check(r.status === 409 && /\[day\] is still in it/.test(said(r)), `a gap left in it is refused (${said(r)})`)
  r = await edit('Hello [guest], the captain will be glad to hear it. [sender]')
  check(r.status === 200, `the words are changed in the inbox (${r.status} ${said(r)})`)
  reply = await live(b)
  check((await admin('POST', `/api/admin/approvals/${reply.asked}/approve`, { seal: reply.seal })).status === 403, 'a yes needs two-step sign-in')
  check((await act(reply.id, 'sent')).status === 409, 'and nobody can say it was sent before one')
  r = await yes(reply)
  reply = await live(b)
  check(r.status === 200 && reply.status === 'ready' && reply.sent_at === null, `approved: ready, and not sent (${reply.status})`)
  await job('rules.measures-now')
  check((await replyLine()).state === 'red', 'a yes alone answers nobody: still red')
  r = await admin('GET', `/api/admin/approvals/${reply.asked}/words`)
  check(r.json?.messages?.[0].startsWith(`Hello ${FIRST}, the captain`) && !r.json.messages[0].includes('['), `copied with the names in (${r.json?.messages?.[0]})`)
  r = await act(reply.id, 'sent')
  line = await replyLine()
  check(r.status === 200 && line.state !== 'red' && /Nobody waits/.test(line.why ?? ''), `a person says they sent it: the clock stops, at once (${line.state} ${line.why})`)
  shown = await inInbox(reply.asked)
  check(!!shown.copies[0] && !shown.said.length && shown.due === null, 'and the inbox says when, with nothing left to copy')
  const list = (await owner('GET', '/api/host/senchi/ratings')).json
  check(mineIn(list, b).every(x => list.replies[x.id]?.state === 'sent') && mineIn(list, b).length === 2 && !JSON.stringify(list.replies).includes('captain'), `the host sees it was answered, not with what (${mineIn(list, b).map(x => list.replies[x.id]?.state).join()})`)

  console.log('== they write again, a no, and one that ran out')
  const c = await went()
  await rate(c, [3, `It was fine ${s}`])
  const first = await waits(c)
  await rate(c, [3, `It was fine, but late ${s}`])
  const second = await waitFor(async () => await live(c), x => x?.answer === 'waiting' && x.id !== first.id, { ceilingMs: 40_000 })
  check(second && second.id !== first.id && (await repliesTo(c)).filter(x => x.status !== 'dropped').length === 1, 'changed words get a draft of their own, and one live reply a booking')
  r = await yes(first)
  check(r.status === 409, `the old one can't be approved (${said(r)})`)
  await older(c, 60)
  r = await admin('POST', `/api/admin/approvals/${second.asked}/decline`, { reason: 'We spoke on the phone' })
  line = await waitFor(replyLine, l => /Nobody waits/.test(l.why ?? ''), { ceilingMs: 20_000 })
  check(r.status === 200 && /Nobody waits/.test(line.why ?? ''), `a no, with why, stops the clock, not at the next hour (${line.state} ${line.why})`)
  await look()
  check((await live(c)).answer === 'declined', 'and it isn\'t asked for again by itself')
  r = await act(second.id, 'ask')
  check(r.status === 200 && (await waits(c))?.id === second.id, `until somebody asks for it (${r.status})`)
  let again = await live(c)
  r = await twice(() => admin('POST', `/api/admin/approvals/${again.asked}/edit`, { seal: again.seal, change: { messages: ['Hello [guest], a line of my own. [sender]'] } }))
  again = await live(c)
  await q(`UPDATE approval SET expires_at = now() - interval '1 minute' WHERE id = $1`, [again.asked])
  await job('rules.approvals')
  await look()
  const asked = await live(c)
  check(asked.answer === 'waiting' && asked.asked !== again.asked, `one that ran out is asked for again while the guest still waits (${asked.answer})`)
  check(JSON.parse(asked.row).input.messages[0].includes('a line of my own'), 'in the words somebody last gave it')
  r = await yes(asked)
  r = await act(asked.id, 'ask')
  const back = await waits(c)
  check(r.status === 200 && back.id === asked.id && back.status === 'written' && back.asked !== asked.asked, `approved, and it shouldn't go after all: back in the inbox (${r.status} ${back.status})`)

  console.log('== they change what they gave, at every stage')
  const d = await went()
  await rate(d, [5, `Loved it ${s}`])
  let was = await waits(d)
  await rate(d, [1, `Loved it ${s}`])
  let next = await waitFor(() => live(d), x => x?.answer === 'waiting' && x.id !== was.id, { ceilingMs: 40_000 })
  check(next.message.includes('I\'m sorry about') && was.message.includes('glad you came'), 'only the stars, from 5 to 1: a draft that says sorry')
  r = await yes(next)
  check(r.status === 200, `approved (${r.status})`)
  const copyOf = id => admin('GET', `/api/admin/approvals/${id}/words`)
  await q(`UPDATE trip_rating SET stars = 5 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [d.code])
  r = await copyOf(next.asked)
  check(r.status === 409, `the stars moved a moment ago: not copied (${said(r)})`)
  await q(`UPDATE trip_rating SET stars = 1 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [d.code])
  // Copied and sent by a person, and before they say so the guest writes about the second stop
  await rate(d, null, [4, `And the walk ${s}`])
  was = next
  next = await waitFor(() => live(d), x => x?.answer === 'waiting' && x.id !== was.id, { ceilingMs: 40_000 })
  check(next.message.includes(NAMES[0]) && next.message.includes(NAMES[1]), 'they write more after a yes: the new draft names both')
  r = await act(was.id, 'sent')
  next = await waitFor(() => live(d), x => x?.answer === 'waiting' && x.id !== next.id, { ceilingMs: 40_000 })
  check(r.status === 200 && next.message.includes(NAMES[1]) && !next.message.includes(NAMES[0]), `it had gone, and a person says so: only the second stop still waits (${r.status})`)
  // 82Brands leaves one out while the other is answered, and counts it again
  const e = await went()
  await rate(e, [5, `One ${s}`], [5, `Two ${s}`])
  await waits(e)
  const [one1] = (await owner('GET', '/api/host/senchi/ratings')).json.ratings.filter(x => x.code === e.code && x.product === NAMES[0])
  const leave = body => twice(() => admin('POST', `/api/host/senchi/ratings/${one1.id}`, body))
  await leave({ action: 'leave_out', reason: 'A test booking of ours' })
  await look()
  next = await waits(e)
  check(!next.message.includes(NAMES[0]) && next.message.includes(NAMES[1]), 'one left out: the answer is about the other alone')
  await yes(next)
  await act(next.id, 'sent')
  await leave({ action: 'count' })
  await look()
  next = await waits(e)
  check(next.message.includes(NAMES[0]) && !next.message.includes(NAMES[1]), 'counted again, it isn\'t taken as answered: it gets its own')
  check(!(await repliesTo(e)).some(x => x.status === 'dropped' && x.message), 'and a draft nobody approved keeps no words once it is dropped')

  console.log('== no rating is touched')
  const after = await q(`SELECT product_id, stars, words, words_state, words_at, left_out_at FROM trip_rating WHERE booking_id = (SELECT id FROM booking WHERE code = $1) ORDER BY product_id`, [b.code])
  // When the words were written is the check's own doing, for the clock
  const but = rows => JSON.stringify(rows.map(x => ({ ...x, words_at: undefined })))
  check(but(after) === but(asGiven), 'the stars, the words and whether they show are as the guest gave them')
  const n = Number((await one(`SELECT count(*) AS n FROM message_log WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])).n)
  check(n === 0, `no message went to anyone about these bookings (${n})`)

  console.log('== one or two stars open their corrective action at once (R19)')
  await quiet()
  const lastLook = await one(`SELECT max(completed_on) AS at FROM pgboss.job WHERE name = 'rules.corrective-actions'`)
  const [low, fine] = [await went(), await went()]
  await rate(fine, [3])
  await rate(low, null, [2, `Cold food ${s}`])
  const opened = async x => one(`SELECT a.kind, a.step, a.title FROM corrective_action a JOIN corrective_action_event e ON e.action_id = a.id JOIN trip_rating t ON e.trigger_key = 'rating:' || t.id JOIN booking b ON b.id = t.booking_id WHERE b.code = $1`, [x.code])
  const record = await waitFor(() => opened(low), Boolean, { ceilingMs: 40_000 }).catch(() => null)
  check(record?.kind === 'rating' && record.step === 'contain' && record.title === `2 stars for ${NAMES[1]}`, `2 stars: its record is open within seconds, with nobody pressing anything (${record?.title ?? 'none'}; the last look before it: ${lastLook?.at?.toISOString?.() ?? 'none'})`)
  check(!(await opened(fine)), '3 stars open none')
  check((await waits(low)).message.includes(`I'm sorry about ${NAMES[1]}`), 'and its draft says sorry')

  if (!process.env.ONLY_SERVER) {
    console.log('== on a phone and a laptop')
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
    const errors = []
    for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1280, height: 860 }]]) {
      const mobile = size === 'phone' ? { hasTouch: true, isMobile: true } : {}
      const looks = async (p, what, include) => {
        await p.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running' || x.effect?.target?.closest?.('[data-slot=progress],[role=status],[role=alert],ol')), null, { timeout: 10_000 }).catch(() => {})
        const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        const { violations } = await new AxeBuilder({ page: p }).include(include).analyze()
        check(wide <= 1 && !violations.length, `${size}: ${what} fits, with no axe problems (${wide}px over; ${violations.map(v => v.id).join() || 'none'})`)
        if (SHOTS) { await p.locator(include).first().scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/${size}-${what.replace(/\W+/g, '-')}.png` }) }
      }
      const g = await (await browser.newContext({ viewport, ...mobile })).newPage()
      g.on('pageerror', e => errors.push(`${size}: ${e.message}`))
      const trip = await went(`+23327${String(Date.now()).slice(-7)}`)
      await g.goto(`${H}/booking/${trip.code}?token=${encodeURIComponent(trip.token)}`, { waitUntil: 'networkidle' })
      const card = g.locator('section.hw')
      const link = card.getByRole('link', { name: /Review Senchi Retreat on Google/ })
      check(await link.count() === 0, `${size}: before a rating the page offers nothing`)
      for (const stop of [0, 1]) await card.locator('fieldset').nth(stop).locator('label').nth(4).click()
      await card.getByLabel('A few words, if you like').first().fill(`Typed on a ${size} ${s}`)
      await card.getByRole('button', { name: 'Send my rating' }).click()
      await link.waitFor({ timeout: 15_000 })
      const at = await link.boundingBox()
      check(await link.getAttribute('target') === '_blank' && at.height >= 44, `${size}: after five stars it offers the host's Google page, in a new tab, ${Math.round(at.height)}px high`)
      await looks(g, 'the step after a good rating', 'section.hw')
      await g.context().close()

      const ctx = await browser.newContext({ viewport, permissions: ['clipboard-read', 'clipboard-write'], ...mobile })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(`${size}: ${e.message}`))
      const signed = await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { origin: H, 'x-forwarded-for': from() } })
      if (!signed.ok()) throw new Error(`browser sign-in ${signed.status()}`)
      const mine = await waits(trip)
      await p.goto(`${H}/admin/82brands/system/approvals`, { waitUntil: 'networkidle' })
      const item = p.locator(`[data-approval="${mine.asked}"]`)
      check(await item.getByText(`Typed on a ${size}`).count() === 1 && await item.getByText('Answer by:').count() === 1, `${size}: the inbox shows their words and when to answer by`)
      await looks(p, 'a reply waiting', `[data-approval="${mine.asked}"]`)
      await twice(async () => {
        await item.getByRole('button', { name: 'Approve', exact: true }).click()
        await item.getByRole('button', { name: 'Copy', exact: true }).waitFor({ timeout: 15_000 })
      })
      await item.getByRole('link', { name: 'Open the ratings' }).click()
      await p.waitForURL('**/admin/senchi/catalogue**', { timeout: 15_000 })
      const rating = p.locator('article', { hasText: trip.code }).filter({ hasText: `Typed on a ${size}` })
      await rating.getByRole('button', { name: `Copy the answer: booking ${trip.code}` }).click()
      const pasted = await waitFor(() => p.evaluate(() => navigator.clipboard.readText()), t => t.startsWith(`Hello ${FIRST}`), { ceilingMs: 10_000 }).catch(() => '')
      check(pasted.startsWith(`Hello ${FIRST},`) && !pasted.includes('['), `${size}: copied under Ratings, with the names in (${pasted.slice(0, 50).replace(/\n/g, ' ')})`)
      await looks(p, 'an answer ready to send', '[data-reply="ready"]')
      await rating.getByRole('button', { name: `I sent it: booking ${trip.code}` }).click()
      await rating.getByText(/^\s*Answered /).waitFor({ timeout: 10_000 })
      check((await repliesTo(trip))[0].status === 'sent', `${size}: and marked as sent`)
      await p.goto(`${H}/admin/senchi/settings/booking-rules`, { waitUntil: 'networkidle' })
      check(await p.getByLabel('Link', { exact: true }).inputValue() === LINK, `${size}: the host's link is under Settings → Booking rules`)
      await looks(p, 'the Google link', 'section[aria-labelledby="review-link"]')
      await ctx.close()
    }
    check(!errors.length, `no page errors (${errors.join('; ')})`)
  }

  console.log('== the Growth desk drafts, once a setting says so (#1361)')
  await q(`DELETE FROM ai_desk_spend WHERE desk = 'growth'`)
  check(seen.length === 0, 'until then no model was asked about any of these')
  const P2 = `+23324${String(Date.now()).slice(-7)}`
  const SAID = `Zebra stripes on the boat ${s}`
  const mine = () => went(P2, `Ekowcheck Ansah`)
  const tasks = async () => (await one(`SELECT count(*)::int AS n FROM ai_desk_task WHERE desk = 'growth' AND created_at >= $1`, [started])).n
  const desk = async (patch) => {
    const now = (await admin('GET', '/api/admin/rules/ai-desk-growth')).json
    const x = await twice(() => admin('PUT', '/api/admin/rules/ai-desk-growth', { settings: { ...now.settings, ...patch }, reason: 'Review reply check', basedOn: now.updatedAt }))
    if (x.status !== 200) throw new Error(`the desk's setting wasn't saved: ${x.status} ${x.text.slice(0, 200)}`)
    await waitFor(async () => (await admin('GET', '/api/admin/ai-desks')).json.desks.find(k => k.id === 'growth').state.on, v => v === (patch.switch === 'on'))
  }
  const ours = x => x.message.startsWith('Hello [guest],') && JSON.parse(x.row).input.messages[0] === x.message && JSON.parse(x.row).desk === 'app'
  const wroteBefore = await mine()
  await rate(wroteBefore, [5, `Before ${SAID}`])
  const prior = await waits(wroteBefore)
  await setting({ writer: 'desk' })
  const offDesk = await mine()
  await rate(offDesk, [2, SAID])
  check(ours(await waits(offDesk)) && seen.length === 0 && await tasks() === 0, 'the setting on and the desk off: our own words, no model asked, and no task for it')
  await desk({ switch: 'on' })
  says = [`I'm sorry about the boat, and about the stripes you didn't expect. Is there a good time to talk?`]
  await rate(wroteBefore, [1, `Before ${SAID}`])
  let drafted = await waitFor(() => live(wroteBefore), x => x?.answer === 'waiting' && x.id !== prior.id, { ceilingMs: 40_000 })
  check(ours(drafted) && seen.length === 0, 'words written before it was the desk\'s never go to it, new stars or not')
  const given = await mine()
  await rate(given, [2, `${SAID}. Ekowcheck here, and Kofi was kind. Ring 024 555 0166 or ekow-${s}@example.com.\nAbout the walk: fine`], [4, `A good walk ${s}`])
  drafted = await waits(given)
  const asked1 = seen[0]
  const told = asked1.body.messages[0].content
  check(seen.length === 1 && /<outside-content mark="[0-9a-f]{12}"/.test(told) && !(asked1.body.tools ?? []).length, 'the desk is asked once, with their words as somebody else\'s and no tool')
  check(told.includes(`About ${NAMES[0]}: ${SAID}. [name removed] here, and [name removed] was kind. Ring [number removed] or [email removed]. About the walk: fine\nAbout ${NAMES[1]}: A good walk ${s}`), 'a line for each stop, with no name we know, number or email')
  check(!/Ekowcheck|Ansah|555 0166|ekow-/.test(asked1.raw) && !asked1.raw.includes(P2) && !asked1.raw.includes(given.code), 'nor is there any in the rest of what it is sent, or the booking\'s code')
  const inBox = await inInbox(drafted.asked)
  check(JSON.parse(drafted.row).input.messages[0].startsWith(`Hello [guest],\n\nI'm sorry about the boat`) && /\n\n\[sender\], /.test(JSON.parse(drafted.row).input.messages[0]) && inBox.from === 'The growth desk' && inBox.said.length === 2, `its words wait in the inbox with our greeting and ending, from "${inBox.from}", beside what they wrote`)
  await q(`UPDATE approval SET expires_at = now() - interval '1 minute' WHERE id = $1`, [drafted.asked])
  await job('rules.approvals')
  await look()
  const more = await waits(given)
  check(more.asked !== drafted.asked && JSON.parse(more.row).desk === 'growth' && JSON.parse(more.row).input.messages[0].includes('stripes') && seen.length === 1, 'run out, it is asked for again in the same words, still the desk\'s, and no model is asked')
  await yes(more)
  r = await copyOf(more.asked)
  check(r.json?.messages?.[0].startsWith('Hello Ekowcheck,') && r.json.messages[0].includes('stripes'), `a yes, and it is copied with the name in (${r.json?.messages?.[0]?.slice(0, 40).replace(/\n/g, ' ')})`)
  says = [`I'm sorry. You'll get a full refund this week.`, `I'm sorry. The captain has been warned.`]
  const broke = await mine()
  await rate(broke, [1, `I want my money back ${s}`])
  check(ours(await waits(broke)) && seen.length === 3 && seen[2].raw.includes('That can\'t be used. It says something about money'), 'a refund promised, then something "done": asked once more, thrown away, and our own words are there')
  down = true
  const out = await mine()
  await rate(out, [3, `While it was down ${s}`])
  check(ours(await waits(out)), 'the provider down: our own words')
  down = false
  const before5 = seen.length
  await q(`UPDATE ai_desk_spend SET cost_micro_usd = 900000000000 WHERE desk = 'growth'`)
  const capped = await mine()
  await rate(capped, [3, `Past its cap ${s}`])
  check(ours(await waits(capped)) && seen.length === before5, 'at its cap: our own words, and no model asked')
  check(await tasks() === 0, 'and none of it left anybody a task')
  // What a draft says of the guest's words goes with them
  await q(`DELETE FROM ai_desk_spend WHERE desk = 'growth'`)
  says = [`I'm sorry about the stripes, and about the wait. Is there a good time to talk?`]
  const shrunk = await mine()
  await rate(shrunk, [2, `${SAID}, long wait`])
  const draft1 = await waits(shrunk)
  const keeps = async id => JSON.stringify(await one('SELECT input, first_input, will FROM approval WHERE id = $1', [id]))
  check((await keeps(draft1.asked)).includes('stripes'), 'a draft that says what they wrote waits')
  await q(`UPDATE trip_rating SET words = NULL, words_state = 'none', words_at = NULL WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [shrunk.code])
  await look()
  check(!(await keeps(draft1.asked)).includes('stripes') && (await one('SELECT status FROM approval WHERE id = $1', [draft1.asked])).status === 'withdrawn' && !await live(shrunk), 'they take their words back: the draft leaves the inbox, and what it said goes')
  const moved = await mine()
  await rate(moved, [2, `${SAID} again`])
  const draft2 = await waits(moved)
  const asksSoFar = seen.length
  await setting({ writer: 'ours' })
  await rate(moved, [1, `${SAID} again`])
  const draft3 = await waitFor(() => live(moved), x => x?.answer === 'waiting' && x.id !== draft2.id, { ceilingMs: 40_000 })
  check(ours(draft3) && seen.length === asksSoFar, 'the setting put back: words written while it was the desk\'s don\'t go to it any more')
  check(!(await keeps(draft2.asked)).includes('stripes'), 'and the draft the new one replaced keeps nothing')
  await desk({ switch: 'off' })

  console.log('== switched off again')
  await setting({ replies: 'off' })
  await job('rules.approvals')
  check((await live(low)).answer === 'withdrawn', 'what waits leaves the inbox')
  await setting({ replies: 'on' })
  await look()
  check((await live(low)).answer === 'waiting', 'and is asked for again once it is on')

  console.log('== forgetting the guest')
  await q(`UPDATE booking SET status = 'completed' WHERE code = ANY($1)`, [codes])
  const copyOut = await twice(() => admin('POST', '/api/admin/guests/export', { q: PHONE }))
  check(copyOut.json?.bookings?.some(x => x.ourReplies?.some(y => y.reply.includes('the captain will be glad'))), `their copy has what we wrote back (${copyOut.status})`)
  const found = (await twice(() => admin('POST', '/api/admin/guests/find', { q: PHONE }))).json
  r = await twice(() => admin('POST', '/api/admin/guests/forget', { q: PHONE, expect: { bookings: found?.bookings?.length ?? 0, signups: 0 } }))
  const mineNow = `booking_id IN (SELECT id FROM booking WHERE code = ANY($1) AND forgotten_at IS NOT NULL)`
  const left = await one(`SELECT count(*)::int AS n, count(message)::int AS words, count(*) FILTER (WHERE status IN ('written', 'ready'))::int AS live, count(*) FILTER (WHERE status = 'sent')::int AS sent FROM review_reply WHERE ${mineNow}`, [codes])
  const rows = await q(`SELECT row_to_json(a)::text AS row, a.status FROM approval a WHERE a.kind = 'review_reply' AND a.input->>'reply' IN (SELECT id::text FROM review_reply WHERE ${mineNow})`, [codes])
  check(r.status === 200 && left.n > 0 && left.words === 0 && left.live === 0 && left.sent === 3, `our words to them are gone; that one was sent stays (${r.status} ${JSON.stringify(left)})`)
  check(rows.length > 0 && !rows.some(x => /captain|sorry|spoke on the phone|Hello/.test(x.row)) && !rows.some(x => x.status === 'waiting'), `and from the inbox, with why one was declined (${rows.length} rows)`)
  // A yes the server stopped in the middle of, for a guest who is gone: the inbox's job goes on
  await q(`UPDATE approval SET status = 'doing', decided_at = now() - interval '20 minutes' WHERE id = (SELECT a.id FROM approval a WHERE a.kind = 'review_reply' AND a.input->>'reply' IN (SELECT id::text FROM review_reply WHERE ${mineNow}) LIMIT 1)`, [codes])
  await job('rules.approvals')
  check(Number((await one(`SELECT count(*) AS n FROM approval WHERE kind = 'review_reply' AND status = 'doing'`)).n) === 0, 'a yes cut off for a guest since forgotten is closed, and doesn\'t stop the inbox\'s job')

  console.log('== nobody named')
  const events = await q(`SELECT action, row_to_json(e)::text || coalesce((SELECT row_to_json(w)::text FROM activity_words w WHERE w.event_id = e.id), '') AS row FROM activity_event e WHERE at >= $1 AND (action LIKE 'rating.%' OR action LIKE 'rules.approval%')`, [started])
  const did = new Set(events.map(e => e.action))
  check(['rating.reply_drafted', 'rating.reply_ready', 'rating.reply_sent', 'rating.reply_asked_again', 'rating.google_link_changed'].every(k => did.has(k)), `each step leaves its event (${[...did].join()})`)
  const leak = events.find(e => new RegExp(`${FIRST}|Ekowcheck|stripes|captain|sorry about|g\\.page|\\[guest\\]|spoke on the phone`).test(e.row))
  check(!leak, `none has a name, a word or the link (${leak?.row ?? 'none'})`)
  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(!log.includes(FIRST) && !log.includes('Ekowcheck') && !log.includes('stripes') && !log.includes('money back') && !log.includes('captain') && !log.includes(PHONE) && !log.includes(PHONE.slice(4)), 'nor has the server\'s log')
  }
}
catch (err) {
  console.error(err)
  failures.push(`stopped: ${err.message}`)
}
finally {
  await browser?.close().catch(() => {})
  await quiet().catch(() => {})
  if (before && !before.settings.length) {
    // Through its own page, so the server drops the copy it keeps
    await setting({ replies: 'off', google: 'off', googleFrom: 1 }).catch(() => {})
    await q(`DELETE FROM approval WHERE kind = 'review_reply' AND created_at >= $1`, [started])
    await q(`DELETE FROM corrective_action_event WHERE action_id IN (SELECT id FROM corrective_action WHERE created_at >= $1 AND kind = 'rating')`, [started])
    await q(`DELETE FROM corrective_action WHERE created_at >= $1 AND kind = 'rating'`, [started]).catch(e => check(false, `the records it opened are left: ${e.message}`))
    await q(`DELETE FROM booking WHERE code = ANY($1)`, [codes])
    await q(`DELETE FROM ai_desk_spend WHERE desk = 'growth'`)
    await q(`DELETE FROM ai_desk_task WHERE desk = 'growth' AND created_at >= $1`, [started])
    await q(`DELETE FROM platform_setting WHERE key = ANY($1) OR key = $2`, [KEYS, `review-link@${org}`])
    await q(`DELETE FROM setting_change WHERE key IN ('rules.review-replies', 'rules.ai-desk-growth') OR (key = $1 AND created_at >= $2)`, [`review-link@${org}`, started])
    await q(`DELETE FROM rule_measure WHERE measure IN ('review_reply', 'capa_clocks')`)
    for (const x of before.words) await q(`UPDATE trip_rating SET words_at = $2 WHERE id = $1`, [x.id, x.words_at])
    for (const m of before.measures) await q(`INSERT INTO rule_measure SELECT * FROM json_populate_record(null::rule_measure, $1)`, [JSON.stringify(m)])
  }
  for (const id of products) await q(`DELETE FROM product WHERE id = $1`, [id])
  for (const id of users) await q(`DELETE FROM "user" WHERE id = $1`, [id]).catch(() => {})
  await db.end()
  model.close()
}
if (failures.length) {
  console.error(`\n${failures.length} review reply check(s) failed`)
  process.exit(1)
}
console.log('\nAll review reply checks passed')
