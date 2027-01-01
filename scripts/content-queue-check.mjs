#!/usr/bin/env node
/**
 * The content queue (#1101, D512, D513), against a running server started
 * with the concierge on and a stand-in model on this port, as
 * sales-desk-check.mjs. The stand-in does as it is scripted, good and bad, so
 * what is checked is the site:
 *
 * - who may: 401 signed out, 403 for a host's admin, a partner's owner, a
 *   member of 82Brands who isn't a sys-admin, and a sys-admin without two-step
 *   sign-in, on every route that opens or changes something;
 * - off, as it starts: no guest is asked, and nothing is written;
 * - only whoever added a photo allows it, to the words they read; a photo
 *   nobody allowed answers as one that isn't there, whatever its address;
 * - not before the trip is over, never from a quiet occasion;
 * - the desk gets what a colleague says is in the picture: never the photo, a
 *   name, the day or a tool that writes; what breaks a rule is asked for once
 *   more, then thrown away and left for a person;
 * - nothing is downloaded or copied before a yes, to the words that were read;
 * - AI is said in the file's name and in all there is to copy, and a guest who
 *   said so can't be overruled;
 * - a take-back, anyone's Not in our story, a removal and leaving the plan
 *   each stop it at once, ready or not; what was written goes, and an approval
 *   never held it; what someone stopped, only they can let be allowed again;
 * - a new partner's kit: its own photo, words, and its tagged link; the
 *   partner's owner and admins take it from their Home once it is approved,
 *   nobody else does, and it goes when it can't be used (#1364);
 * - nothing is posted or sent, and no log or event has a name or a word of it.
 *
 * Usage: node scripts/content-queue-check.mjs http://localhost:3000. SERVER_LOG
 * names the server's log; SHOTS a folder for screenshots; ONLY_SERVER=1 leaves
 * the browser out. Removes what it made. Refuses to run when
 * NODE_ENV=production or off a local database.
 */
import { createServer } from 'node:http'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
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
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) {
  console.error('Run this only against a local database: it resets the content queue when it ends')
  process.exit(2)
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const UPLOADS = process.env.NUXT_LOCAL_UPLOAD_DIR || './uploads'
const { check, failures } = checker()
const same = (a, b, what) => check(JSON.stringify(a) === JSON.stringify(b), `${what} (${JSON.stringify(a)})`)
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (sql, params) => (await db.query(sql, params)).rows
const s = randomUUID().slice(0, 6)
/** The same in letters, for words: a number nothing gave them is refused */
const w0 = [...s].map(c => 'abcdefghijklmnop'[parseInt(c, 16)]).join('')
const adminEmail = adminEmails.split(',')[0].trim()
const C = '/api/admin/content-queue'
const started = new Date()
const pictures = JSON.parse(readFileSync(new URL('./lib/memories-photos.json', import.meta.url), 'utf8'))
const jpeg = n => Buffer.from(pictures[`p${n}`], 'base64')
/** The version of the words a guest reads, from the code the server was built from */
const WORDS_VERSION = /PHOTO_USE_VERSION = '([^']+)'/.exec(readFileSync(new URL('../layers/memories/shared/utils/contentQueueYes.ts', import.meta.url), 'utf8'))[1]
const users = [], groups = [], photoIds = [], orgs = [], products = []
let browser, ready = false, ip = 0

/* ---------- The stand-in model ---------- */
const seen = []
/** What it says next; the last is said again */
let says = []
const model = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    const body = JSON.parse(raw || '{}')
    seen.push({ raw, tools: (body.tools ?? []).map(t => t.name) })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ content: [{ type: 'text', text: (says.length > 1 ? says.shift() : says[0]) ?? 'Nothing.' }], usage: { input_tokens: 900, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 200 } }))
  })
})
await new Promise(r => model.listen(Number(process.env.CONCIERGE_STANDIN_PORT || 4013), '127.0.0.1', r))
const POST = (o = {}) => { const w = { CAPTION: `The breeze picks up once the pier is behind you, says post${w0}.`, 'CARD TITLE': 'A day on the river', CARD: 'Green hills on both sides and nowhere else to be.', GUIDE: 'Sit on the side with the view and bring something for your head. The morning is the quiet part of the day.', NOTE: 'none', ...o }; return Object.entries(w).map(([k, v]) => `${k}: ${v}`).join('\n') }
const KIT = 'MESSAGE: You can now book a morning with us online. The link below opens the page.\nNOTE: Their page says little.'

/* ---------- People, trips and photos ---------- */
const admin = person(H), anon = person(H)
const twice = work => withTwoStep(db, adminEmail, work)
const password = `Cq-${s}-Passw0rd!`
async function someone(name, slug, role) {
  const email = `content-${name}-${s}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Content check ${name}`, role: 'user' })
  const [u] = await q(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])
  users.push(u.id)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $2, $3, now() FROM organization WHERE slug = $1`, [slug, u.id, role])
  const who = person(H)
  const r = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.140.0.${++ip}`)
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  return who
}
const sha = t => createHash('sha256').update(t).digest('hex')
const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789'
const STOP = (await q(`SELECT slug, name FROM product WHERE status = 'published' AND kind = 'experience' AND in_stay <> 'only' ORDER BY slug LIMIT 1`))[0]
/** A trip that ended `ago` days back, with its people's album keys */
async function trip(ago, names, theme = 'lake-day-out') {
  const code = Array.from(randomBytes(12), b => ALPHA[b % ALPHA.length]).join('')
  const date = inDays(-ago)
  const plan = { theme, name: `${names[0]}'s 30th ${s}`, date, guests: names.length, stops: [{ product: STOP.slug, label: STOP.name, at: '10:00' }] }
  const [g] = await q('INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on) VALUES (gen_random_uuid(), $1, $2, $3, $4, $4) RETURNING id', [code, theme, plan, date])
  groups.push(g.id)
  const people = {}
  for (const [i, name] of names.entries()) {
    const token = randomBytes(32).toString('base64url')
    await q(`INSERT INTO group_member (id, group_id, first_name, phone, role, token_hash, created_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6::date - 7)`, [g.id, name, `+23324000${String(1000 + groups.length * 10 + i)}`, i ? 'member' : 'organiser', sha(token), date])
    const r = await fetch(`${H}/api/memories/${code}/key`, { method: 'POST', headers: { 'x-group-member': token } })
    people[name] = (await r.json()).key
    if (!people[name]) throw new Error(`no album key for ${name}: ${r.status}`)
  }
  return { id: g.id, code, date, people }
}
async function add(t, who, n, at = '10:20') {
  const f = new FormData()
  f.append('clientId', `cq-${randomUUID()}`)
  f.append('file', new Blob([jpeg(n)], { type: 'image/jpeg' }), 'x')
  f.append('small', new Blob([jpeg(n)], { type: 'image/jpeg' }), 'small')
  f.append('takenAt', `${t.date}T${at}:00Z`)
  const r = await fetch(`${H}/api/memories/${t.code}/items`, { method: 'POST', headers: { 'x-memory-key': t.people[who] }, body: f })
  const id = (await r.json()).id
  if (!id) throw new Error(`photo not added: ${r.status}`)
  return id
}
async function act(t, who, body) {
  const r = await fetch(`${H}/api/memories/${t.code}/act`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-memory-key': t.people[who] }, body: JSON.stringify(body) })
  return { status: r.status, json: await r.json().catch(() => null) }
}
const allow = (t, who, item, o = {}) => act(t, who, { do: 'allow', item, words: WORDS_VERSION, ai: false, ...o })
const album = async (t, who) => (await fetch(`${H}/api/memories/${t.code}`, { headers: { 'x-memory-key': t.people[who] } })).json()
const inAlbum = async (t, who, id) => (await album(t, who)).items.find(i => i.id === id)

const page = async () => (await admin('GET', C)).json
const itemFor = async id => (await page()).items.find(i => i.id === id)
const ABOUT = { shows: 'Three people from behind at the rail of a boat, green hills', people: 'none', made: 'camera' }
const draft = (photo, o = {}) => twice(() => admin('POST', `${C}/photos/${photo}/draft`, { ...ABOUT, ...o }))
const doing = (id, what) => twice(() => admin('POST', `${C}/items/${id}/${what}`))
const yes = (a, seal = a.seal) => twice(() => admin('POST', `/api/admin/approvals/${a.id}/approve`, { seal }))
const change = (i, words) => twice(() => admin('POST', `${C}/items/${i.id}/words`, { seal: i.approval.seal, words }))
/** The bytes too: person() reads an answer as text */
let session = ''
const bytes = path => twice(async () => {
  const r = await fetch(H + path, { headers: { cookie: session } })
  return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) }
})
const saveRule = async (key, settings) => {
  const now = (await admin('GET', `/api/admin/rules/${key}`)).json
  const r = await twice(() => admin('PUT', `/api/admin/rules/${key}`, { settings: { ...now.settings, ...settings }, reason: 'Content queue check', basedOn: now.updatedAt }))
  if (r.status !== 200) throw new Error(`${key} not saved: ${r.status} ${r.text.slice(0, 200)}`)
}
/** A photo from yes to ready */
async function approved(photo, o = {}) {
  says = [POST()]
  const d = await draft(photo, o)
  if (d.status !== 200) throw new Error(`not drafted: ${d.status} ${d.text.slice(0, 200)}`)
  const r = await yes((await itemFor(d.json.id)).approval)
  if (r.json?.status !== 'approved') throw new Error(`not approved: ${r.status} ${r.text.slice(0, 200)}`)
  return d.json.id
}
async function inboxLooks() {
  const [{ id }] = await q(`INSERT INTO pgboss.job (name, data) VALUES ('rules.approvals', '{}') RETURNING id`)
  await wakeWorker(db, 'rules.approvals')
  const state = await waitFor(async () => (await q('SELECT state FROM pgboss.job WHERE id = $1', [id]))[0]?.state, v => ['completed', 'failed', 'cancelled'].includes(v), { ceilingMs: 90_000 })
  if (state !== 'completed') throw new Error(`the inbox's look ended ${state}`)
}
async function nightly() {
  const [{ id }] = await q(`INSERT INTO pgboss.job (name, data) VALUES ('memories.retention', '{}') RETURNING id`)
  await wakeWorker(db, 'memories.retention')
  const state = await waitFor(async () => (await q('SELECT state FROM pgboss.job WHERE id = $1', [id]))[0]?.state, v => ['completed', 'failed', 'cancelled'].includes(v), { ceilingMs: 90_000 })
  if (state !== 'completed') throw new Error(`the albums' night ended ${state}`)
}
const KEYS = ['rules.ai-desk-growth', 'rules.content-queue']
const settingsBefore = await q(`SELECT key, value FROM platform_setting WHERE key = ANY($1)`, [KEYS])

try {
  if ((await q(`SELECT 1 FROM ai_desk_spend WHERE desk = 'growth' UNION ALL SELECT 1 FROM ai_desk_task WHERE desk = 'growth' UNION ALL SELECT 1 FROM content_item UNION ALL SELECT 1 FROM memory_item WHERE public_ok_at IS NOT NULL`)).length) throw new Error('The Growth desk or the content queue has work here already: run this on a fresh database')
  ready = true
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const signed = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': H, 'x-forwarded-for': '10.141.0.1' }, body: JSON.stringify({ email: adminEmail, password: adminPassword }) })
  session = signed.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
  const A = await trip(3, ['Kojo', 'Esi', 'Yaw'])
  const first = await add(A, 'Esi', 1)
  const priv = await add(A, 'Esi', 2)

  console.log('== who may')
  const some = randomUUID()
  const changes = [['GET', `${C}/photos/${first}`], ['POST', `${C}/photos/${first}/draft`, ABOUT], ['POST', `${C}/kits`, { partner: some, product: some, photo: some, made: 'camera' }], ['GET', `${C}/items/${some}/picture`], ['POST', `${C}/items/${some}/words`, { seal: 'x', words: { caption: 'Hello' } }], ...['again', 'ask', 'out', 'used'].map(w => ['POST', `${C}/items/${some}/${w}`])]
  const routes = [['GET', C], ...changes]
  const hostAdmin = await someone('host-admin', 'senchi', 'admin')
  const partnerOwner = await someone('partner-owner', 'dodi-world', 'owner')
  const staff = await someone('platform-member', '82brands', 'admin')
  for (const [who, call, want, on] of [['signed out', anon, 401, routes], ['a host\'s admin', hostAdmin, 403, routes], ['a partner\'s owner', partnerOwner, 403, routes], ['82Brands\' own admin who isn\'t a sys-admin', staff, 403, routes], ['a sys-admin without two-step sign-in', admin, 403, changes]]) {
    const got = []
    for (const [m, p, b] of on) got.push((await call(m, p, b)).status)
    check(got.every(x => x === want), `${who}: ${want} on ${on === routes ? 'all' : 'the'} ${on.length} routes (got ${got.join()})`)
  }

  console.log('== switched off, as it starts')
  // The server may hold a run's settings from just before this one for 15 seconds
  let p = await waitFor(page, x => !x.on && !x.desk.on, { ceilingMs: 20_000 })
  check(p.on === false && p.desk.on === false && !p.photos.length && !p.partners.length && !p.items.length, 'the page says so and lists nothing')
  let mine = await inAlbum(A, 'Esi', first)
  check(mine.canAllow === false && mine.publicOk === false, 'no guest is asked about a photo')
  r = await allow(A, 'Esi', first)
  check(r.status === 409, `and one who asks anyway is refused (${r.status} ${r.json?.statusMessage})`)
  r = await draft(first)
  check(r.status === 409 && /switched off/.test(r.json?.statusMessage) && !seen.length, `nothing is written, and no model asked (${r.status} ${r.json?.statusMessage})`)
  await saveRule('content-queue', { switch: 'on' })
  await waitFor(async () => (await inAlbum(A, 'Esi', first)).canAllow, v => v === true, { ceilingMs: 30_000 })

  console.log('== a guest\'s yes')
  mine = await inAlbum(A, 'Esi', first)
  const kojos = await inAlbum(A, 'Kojo', first)
  check(mine.canAllow && !kojos.canAllow, 'whoever added it is asked; the organiser isn\'t')
  r = await allow(A, 'Kojo', first); check(r.status === 403, `the organiser can't say yes for her (${r.status} ${r.json?.statusMessage})`)
  r = await allow(A, 'Yaw', first); check(r.status === 403, `nor can anyone else (${r.status})`)
  r = await allow(A, 'Esi', first, { words: 'photo-use-2020-01-01-00000000' }); check(r.status === 409, `a yes to other words isn't one (${r.status} ${r.json?.statusMessage})`)
  r = await allow(A, 'Esi', first, { ai: undefined }); check(r.status === 409, `nor one that doesn't say about AI (${r.status})`)
  r = await fetch(`${H}/api/memories/${A.code}/act`, { method: 'POST', headers: { 'content-type': 'application/json', 'cookie': `senchi_album=${A.people.Esi}` }, body: JSON.stringify({ do: 'allow', item: first, words: WORDS_VERSION, ai: false }) })
  check(r.status === 401, `the cookie alone can't say it (${r.status})`)
  let seenByStaff = await bytes(`${C}/photos/${first}`)
  const nowhere = await bytes(`${C}/photos/${randomUUID()}`)
  check(seenByStaff.status === 404 && nowhere.status === 404, `not allowed yet: the team can't open it, and it answers as one that isn't there (${seenByStaff.status} ${nowhere.status})`)
  const saidOf = x => /"statusMessage":\s*"([^"]*)"/.exec(x.buf.toString())?.[1]
  check(!!saidOf(nowhere) && saidOf(seenByStaff) === saidOf(nowhere), `in the same words (${saidOf(nowhere)})`)
  r = await allow(A, 'Esi', first); check(r.status === 200, `she says yes (${r.status})`)
  const [row] = await q('SELECT public_ok_words, public_ok_ai FROM memory_item WHERE id = $1', [first])
  check(row.public_ok_words === WORDS_VERSION && row.public_ok_ai === false, `kept with the version of the words (${row.public_ok_words})`)
  mine = await inAlbum(A, 'Esi', first)
  const yaws = await inAlbum(A, 'Yaw', first)
  check(mine.canTakeBack && !mine.canAllow && yaws.publicOk && !yaws.canTakeBack, 'everyone on the trip sees it; only she can take it back')
  const wall = await (await fetch(`${H}/g/${A.code}/memories`, { headers: { cookie: `senchi_album=${A.people.Yaw}` } })).text()
  check(wall.includes('1 photo may be used publicly') && wall.includes('our team can open that one'), 'and the wall says our team can open that one')
  seenByStaff = await bytes(`${C}/photos/${first}?small=1`)
  check(/^inline; filename="not-approved-[0-9a-f]{6}\.jpg"$/.test(seenByStaff.headers.get('content-disposition')), `saved from there, its name says nobody approved it (${seenByStaff.headers.get('content-disposition')})`)
  check(seenByStaff.status === 200 && seenByStaff.headers.get('cache-control') === 'private, no-store' && seenByStaff.headers.get('x-content-type-options') === 'nosniff', `the team opens it, never cached (${seenByStaff.status} ${seenByStaff.headers.get('cache-control')})`)
  check((await bytes(`${C}/photos/${priv}`)).status === 404, 'and nothing else in the album')
  p = await page()
  check(p.photos.length === 1 && p.photos[0].id === first && p.photos[0].place === STOP.name && !JSON.stringify(p).includes('Esi') && !JSON.stringify(p).includes(A.code) && !JSON.stringify(p).includes(`30th ${s}`), `it is in the queue by what it is of: no name, no trip, no address (${JSON.stringify(p.photos)})`)

  console.log('== which trips')
  const Today = await trip(0, ['Afia'])
  const soon = await add(Today, 'Afia', 1, '00:01')
  check((await allow(Today, 'Afia', soon)).status === 200, 'on the trip\'s last day a guest can say yes')
  p = await page()
  check(p.early === 1 && !p.photos.some(x => x.id === soon), `and it waits for the trip to be over (${p.early} early)`)
  r = await draft(soon); check(r.status === 409 && /can enter from/.test(r.json?.statusMessage), `nothing is written for it (${r.status} ${r.json?.statusMessage})`)
  const Quiet = await trip(3, ['Adwoa'], 'funeral-weekend')
  const quiet = await add(Quiet, 'Adwoa', 1)
  check((await inAlbum(Quiet, 'Adwoa', quiet)).canAllow === false && (await allow(Quiet, 'Adwoa', quiet)).status === 409, 'a family at a funeral weekend is never asked')
  await q(`UPDATE memory_item SET public_ok_at = now(), public_ok_words = 'x' WHERE id = $1`, [quiet])
  check((await bytes(`${C}/photos/${quiet}`)).status === 404 && (await draft(quiet)).status === 409, 'and one from there can\'t enter, even marked')

  console.log('== the Growth desk off')
  r = await draft(first)
  let tasks = await q(`SELECT why FROM ai_desk_task WHERE desk = 'growth'`)
  check(r.status === 409 && /switched off/.test(r.json?.statusMessage) && !seen.length && tasks[0]?.why === 'switched_off', `refused in words, no model asked, and a person has the task (${r.status} ${r.json?.statusMessage})`)
  let it = (await page()).items[0]
  check(it?.state === 'failed' && !it.parts.length, 'it is there, left for a person')
  await saveRule('ai-desk-growth', { switch: 'on' })
  await waitFor(async () => (await page()).desk.on, v => v === true, { ceilingMs: 30_000 })
  r = await doing(it.id, 'out'); check(r.status === 200 && !(await page()).items.length && (await page()).photos[0]?.id === first, `taken out, it can be picked again (${r.status})`)

  console.log('== what a person says first')
  await q(`INSERT INTO group_traveller (id, group_id, first_name, added_by) SELECT gen_random_uuid(), group_id, 'Abla', id FROM group_member WHERE group_id = $1 AND role = 'organiser'`, [A.id])
  for (const [what, o, why] of [['a guest\'s name', { shows: 'Kojo and two friends at the rail of a boat' }, /names/], ['a child on the list, by name', { shows: 'Little Abla at the front of a boat' }, /names/], ['too little', { shows: 'A boat' }, /10 to 300/], ['a phone number', { shows: 'A boat, ring 024 555 0177 to ask' }, /phone numbers/], ['a name the plan doesn\'t know', { shows: 'Kwame Mensah and his daughter on a boat' }, /names/], ['agreed, and nowhere it is kept', { people: 'agreed' }, /written agreements/]]) {
    r = await draft(first, o)
    check(r.status === 422 && why.test(r.json?.statusMessage) && !seen.length, `${what}: refused before a model is asked (${r.status} ${r.json?.statusMessage})`)
  }
  r = await twice(() => admin('POST', `${C}/photos/${first}/draft`, { shows: ABOUT.shows, made: 'camera' }))
  check(r.status === 400, `who can be recognised has to be answered (${r.status})`)
  r = await twice(() => admin('POST', `${C}/photos/${first}/draft`, { shows: ABOUT.shows, people: 'none' }))
  check(r.status === 400, `and whether AI was used (${r.status})`)

  console.log('== what the desk writes')
  says = [POST({ CARD: 'Only GH₵99 a person.' }), POST({ CAPTION: '"Best day of my life," she said.' })]
  r = await draft(first)
  tasks = await q(`SELECT title, note FROM ai_desk_task WHERE desk = 'growth' AND why = 'drafted'`)
  check(r.status === 422 && seen.length === 2 && /quotation marks/.test(r.json?.statusMessage), `a price, then an invented quote: asked twice, thrown away, and why (${r.status} ${r.json?.statusMessage})`)
  check(tasks.length === 1 && !/99|Best day|quotation/.test(JSON.stringify(tasks)), `a person has the task, without its words (${tasks[0]?.note})`)
  it = (await page()).items[0]
  check(it.state === 'failed' && !(await q(`SELECT words::text FROM content_item WHERE id = $1`, [it.id]))[0].words.includes('Best'), 'and nothing it wrote is kept')
  seen.length = 0
  says = [POST({ CARD: 'Only GH₵99 a person.' }), POST({ NOTE: 'The page says little about the food.' })]
  r = await doing(it.id, 'again')
  it = await itemFor(it.id)
  check(r.status === 200 && seen.length === 2 && it.state === 'waiting' && it.parts.length === 4 && it.note === 'The page says little about the food.', `asked again, the second answer is kept and waits for a yes, the note apart (${r.status} ${it.state})`)
  const raw = seen.map(x => x.raw).join('\n')
  check(!/Esi|Kojo|Yaw|30th/.test(raw) && !raw.includes(A.date) && !raw.includes(A.code) && !/"type":"image"|base64/.test(raw), 'the model got no photo, no name, no day and no trip')
  check(raw.includes('<outside-content') && raw.includes(STOP.name) && seen.every(x => x.tools.length && !x.tools.some(t => /open_task|change|link/.test(t))), `the place's page went as something to read, with reading tools alone (${seen[0].tools.join()})`)
  r = await draft(first); check(r.status === 409, `one photo is in the queue once (${r.status} ${r.json?.statusMessage})`)

  console.log('== a yes, to what was read')
  const inbox = async () => (await admin('GET', '/api/admin/approvals')).json.waiting.filter(a => a.kind === 'Words and a picture to publish')
  const [inInbox] = await inbox()
  check(/Approve it in System → Content queue/.test(inInbox?.cannot), `the inbox shows neither picture nor words, so it says where to approve (${inInbox?.cannot})`)
  /** All that is kept of an approval: a guest's no can't reach there, so nothing it could take back may be there */
  const keptOf = async id => (await q(`SELECT row_to_json(a)::text AS t FROM approval a WHERE id = $1`, [id]))[0].t
  const hers = new RegExp(`says (?:post|edit)${w0}|rail of a boat|Photo agreements|breeze picks up`)
  check(!hers.test(await keptOf(it.approval.id)), 'and what is kept of it holds no word of the draft, nor what is in the picture')
  check(inInbox?.door === 'Publishing' && /nobody in the photo can be recognised/.test(inInbox.will) && /you post it yourself/.test(inInbox.will), `the inbox says what a yes says: who is in it, and that nothing is posted (${inInbox?.will.slice(0, 160)})`)
  check(!it.copies.length && (await bytes(`${C}/items/${it.id}/picture`)).status === 409, 'before it, there is nothing to copy or download')
  r = await admin('POST', `/api/admin/approvals/${it.approval.id}/approve`, { seal: it.approval.seal }); check(r.status === 403, `a yes needs two-step sign-in (${r.status})`)
  const words = Object.fromEntries(it.parts.map(x => [x.key, x.text]))
  const old = it.approval
  r = await change(it, { ...words, card: '' }); check(r.status === 400, `a part left empty isn't a change (${r.status} ${r.json?.statusMessage})`)
  r = await change(it, { ...words, card: 'Yours for 95 each.' })
  it = await itemFor(it.id)
  check(r.status === 409 && /reads as a price/.test(r.json?.statusMessage) && it.approval.seal === old.seal && !it.parts.some(x => x.text.includes('Yours for')), `a price a person types isn't taken either (${r.status} ${r.json?.statusMessage})`)
  r = await change(it, { ...words, card: `Bring one person, says edit${w0}.` })
  check(r.status === 200 && (await itemFor(it.id)).parts.some(x => x.text.includes(`says edit${w0}`)), `their own words are, and the page shows them (${r.status} ${r.json?.statusMessage ?? ''})`)
  check(!hers.test(await keptOf(it.approval.id)), 'the approval holds none of those either')
  r = await twice(() => admin('POST', `${C}/items/${it.id}/words`, { seal: old.seal, words: { ...words, card: 'Mine, from before.' } }))
  check(r.status === 409 && /Somebody changed it/.test(r.json?.statusMessage) && (await itemFor(it.id)).parts.some(x => x.text.includes(`says edit${w0}`)), `a change to the words as they were doesn't write over it (${r.status} ${r.json?.statusMessage})`)
  r = await yes(old); check(r.status === 409, `a yes to the words as they were is refused (${r.status})`)
  await twice(() => admin('POST', `/api/admin/approvals/${it.approval.id}/decline`, { reason: 'Later' }))
  it = await itemFor(it.id)
  check(it.state === 'declined' && it.parts.some(x => x.text.includes(`says edit${w0}`)), `declined, a person's change is still there (${it.state})`)
  const asks = await twice(() => Promise.all([1, 2].map(() => admin('POST', `${C}/items/${it.id}/ask`))))
  r = asks.find(x => x.status === 200) ?? asks[0]
  check(asks.map(x => x.status).sort().join() === '200,409' && (await inbox()).length === 1, `two people ask again: one question in the inbox (${asks.map(x => x.status)})`)
  check(r.status === 200 && (await itemFor(it.id)).state === 'waiting' && (await itemFor(it.id)).parts.some(x => x.text.includes(`says edit${w0}`)), `and asked for again, it is what waits (${r.status})`)
  it = await itemFor(it.id)
  r = await yes(it.approval)
  it = await itemFor(it.id)
  check(r.json?.status === 'approved' && it.state === 'ready' && it.copies.length === 3 && it.copies.find(c => c.key === 'card').text.includes(`says edit${w0}`), `the words that were read are ready to copy (${r.json?.status} ${it.state})`)
  check(/https?:\/\/[^/\s]+\/experiences\/\S+utm_source=social&utm_medium=guest-photo$/m.test(it.copies.find(c => c.key === 'caption').text) && it.copies.find(c => c.key === 'card').text.includes('utm_source=whatsapp') && !it.copies.some(c => /\bAI\b/.test(c.text)), 'with our own tagged link, and nothing about AI where none was used')
  let pic = await bytes(`${C}/items/${it.id}/picture`)
  let meta = await sharp(pic.buf).metadata()
  check(pic.status === 200 && pic.headers.get('content-type') === 'image/jpeg' && meta.format === 'jpeg' && !meta.exif && !meta.xmp && !meta.iptc && pic.headers.get('content-disposition') === `attachment; filename="${it.file}"` && it.file.startsWith(STOP.slug) && !/ai/.test(it.file.replace(STOP.slug, '')), `the picture is a JPEG with nothing hidden, named for what it is of (${pic.status} ${it.file})`)
  r = await doing(it.id, 'used'); check(r.status === 200 && (await itemFor(it.id)).usedAt, `a person says they published it (${r.status})`)
  r = await doing(it.id, 'again'); check(r.status === 409, `approved words aren't written over (${r.status} ${r.json?.statusMessage})`)

  console.log('== AI is always said')
  const ai = await add(A, 'Esi', 3)
  await allow(A, 'Esi', ai, { ai: true })
  r = await draft(ai); check(r.status === 422 && /says AI was used/.test(r.json?.statusMessage), `a guest who said so can't be overruled (${r.status} ${r.json?.statusMessage})`)
  let aiItem = await itemFor(await approved(ai, { made: 'ai_edited', people: 'agreed', peopleWhere: 'Drive, Photo agreements, March' }))
  pic = await bytes(`${C}/items/${aiItem.id}/picture`)
  check(aiItem.copies.length === 3 && aiItem.copies.every(c => c.text.includes('Image edited with AI.')) && /-ai-edited-[0-9a-f]{6}\.jpg"$/.test(pic.headers.get('content-disposition')), `in all there is to copy, and in the file's name (${pic.headers.get('content-disposition')})`)
  check(/agreed in writing/.test(aiItem.people) && /Photo agreements/.test(aiItem.where) && !hers.test(await keptOf((await q('SELECT approval_id AS id FROM content_item WHERE id = $1', [aiItem.id]))[0].id)), 'and where the agreements are kept is on record, with the photo and not in the approval')

  console.log('== a no counts at once')
  const stopped = async (id, photo, what) => {
    const now = await itemFor(id)
    const b = await bytes(`${C}/items/${id}/picture`)
    const look = await bytes(`${C}/photos/${photo}`)
    const kept = (await q(`SELECT status, words::text || coalesce(edited::text, '') || coalesce(shows, '') || coalesce(note, '') || coalesce(people_where, '') AS w FROM content_item WHERE id = $1`, [id]))[0]
    check(!now?.copies.length && !now?.parts.length && [404, 409].includes(b.status) && look.status === 404, `${what}: nothing to copy or download, and the team can't open it (${now?.state ?? 'gone'} ${b.status} ${look.status})`)
    return kept
  }
  /** …and nothing written for it is kept, now rather than tonight */
  const cleared = async (id, photo, what) => {
    const kept = await stopped(id, photo, what)
    check(!kept || (kept.status === 'off' && kept.w === '{}'), `and what was written for it is gone (${kept ? `${kept.status} ${kept.w}` : 'no row'})`)
  }
  await act(A, 'Esi', { do: 'take_back', item: ai })
  await cleared(aiItem.id, ai, 'she takes it back, approved as it was')
  check((await inAlbum(A, 'Esi', ai)).canAllow && !(await page()).photos.some(x => x.id === ai), 'the photo stays in the album, private again')
  const by = async (what, stop) => {
    const photo = await add(A, 'Esi', 4)
    await allow(A, 'Esi', photo)
    const id = await approved(photo)
    await stop(photo)
    await cleared(id, photo, what)
    return photo
  }
  const hidden = await by('someone else marks it Not in our story', photo => act(A, 'Yaw', { do: 'hide', item: photo }))
  await act(A, 'Kojo', { do: 'unhide', item: hidden })
  mine = await inAlbum(A, 'Esi', hidden)
  r = await allow(A, 'Esi', hidden)
  check(!mine.publicOk && !mine.canAllow && mine.publicStopped && r.status === 409 && (await bytes(`${C}/photos/${hidden}`)).status === 404, `put back in the story by an organiser, it still can't be allowed: that is for whoever stopped it (${r.status})`)
  check(!(await inAlbum(A, 'Kojo', hidden)).publicStopped, 'and only she is told that someone did')
  for (const who of ['Kojo', 'Esi']) for (const what of ['hide', 'unhide']) await act(A, who, { do: what, item: hidden })
  check(!(await inAlbum(A, 'Esi', hidden)).canAllow, 'nor does the organiser, or she herself, lift it by marking it and putting it back')
  await act(A, 'Yaw', { do: 'hide', item: hidden })
  await act(A, 'Yaw', { do: 'unhide', item: hidden })
  check((await inAlbum(A, 'Esi', hidden)).canAllow, 'he puts it back himself, and she may be asked again')
  await by('she removes it', photo => act(A, 'Esi', { do: 'remove', item: photo }))
  const waiting = await add(A, 'Esi', 1)
  await allow(A, 'Esi', waiting)
  says = [POST()]
  const w = (await draft(waiting)).json.id
  const itsApproval = (await itemFor(w)).approval
  await act(A, 'Esi', { do: 'take_back', item: waiting })
  r = await yes(itsApproval)
  check(r.status === 409 && (await q('SELECT status FROM approval WHERE id = $1', [itsApproval.id]))[0].status === 'withdrawn', `taken back while it waited: a yes finds nothing to do (${r.status} ${r.json?.statusMessage})`)
  const later = await add(A, 'Esi', 2)
  await allow(A, 'Esi', later)
  const l = (await draft(later)).json.id
  const lapp = (await itemFor(l)).approval
  await act(A, 'Yaw', { do: 'hide', item: later })
  await inboxLooks()
  check((await q('SELECT status FROM approval WHERE id = $1', [lapp.id]))[0].status === 'withdrawn', 'and the inbox closes one nobody answered')
  const Gone = await trip(4, ['Akua', 'Mansa'])
  const left = await add(Gone, 'Mansa', 1)
  await allow(Gone, 'Mansa', left)
  const leftItem = await approved(left)
  await q(`UPDATE group_member SET left_at = now() WHERE group_id = $1 AND first_name = 'Mansa'`, [Gone.id])
  await stopped(leftItem, left, 'she leaves the plan, so she can\'t reach it to take it back')
  check(/has left/.test((await itemFor(leftItem)).stopped), 'and the page says why')
  await nightly()
  await cleared(leftItem, left, 'after the night\'s job')

  console.log('== a no from before this was here')
  const before = await add(A, 'Esi', 4)
  await act(A, 'Yaw', { do: 'hide', item: before })
  // As production's rows are: who hid it, and nothing else. Then the migration's own line, 0166_content_queue.sql
  await q(`UPDATE memory_item SET public_no_by = '{}' WHERE id = $1`, [before])
  const carries = readFileSync(new URL('../supabase/migrations/0166_content_queue.sql', import.meta.url), 'utf8').split('--> statement-breakpoint').filter(x => /^\s*UPDATE /.test(x))
  for (const x of carries) await q(x)
  await act(A, 'Kojo', { do: 'unhide', item: before })
  check(carries.length === 1 && !(await inAlbum(A, 'Esi', before)).canAllow, 'somebody\'s Not in our story from before the queue counts too, whoever puts the photo back')
  await act(A, 'Esi', { do: 'remove', item: before })

  console.log('== two at once, and the most a trip may have')
  const twoAt = await add(A, 'Yaw', 3)
  await allow(A, 'Yaw', twoAt)
  says = [POST()]
  const both = await twice(() => Promise.all([1, 2].map(() => admin('POST', `${C}/photos/${twoAt}/draft`, ABOUT))))
  check(both.map(x => x.status).sort().join() === '200,409', `two people pick the same photo: one writes (${both.map(x => x.status)})`)
  const here = (await q(`SELECT count(*)::int AS n FROM content_item c JOIN memory_item m ON m.id = c.memory_item_id WHERE m.group_id = $1 AND c.status <> 'off'`, [A.id]))[0].n
  await saveRule('content-queue', { tripPhotos: here + 1 })
  const more = [await add(A, 'Yaw', 1), await add(A, 'Yaw', 2)]
  for (const x of more) await allow(A, 'Yaw', x)
  const limited = await waitFor(async () => (await page()).tripPhotos, n => n === here + 1)
  const race = await twice(() => Promise.all(more.map(x => admin('POST', `${C}/photos/${x}/draft`, ABOUT))))
  check(race.map(x => x.status).sort().join() === '200,409' && race.some(x => /the most one may have/.test(x.json?.statusMessage ?? '')), `two of its photos for one place: one gets it (${race.map(x => x.status)}, at most ${limited})`)

  console.log('== a new partner\'s launch kit')
  const [host] = await q(`SELECT id FROM organization WHERE slug = 'senchi'`)
  const [partner] = await q(`INSERT INTO organization (id, name, slug, is_partner, is_host, partner_since, created_at) VALUES (gen_random_uuid(), $1, $2, true, false, now(), now()) RETURNING id`, [`Check Kayaks ${s}`, `check-kayaks-${s}`])
  orgs.push(partner.id)
  await q(`INSERT INTO partnership (id, host_organization_id, partner_organization_id) VALUES (gen_random_uuid(), $1, $2)`, [host.id, partner.id])
  const [{ id: agreement }] = await q(`SELECT id FROM partnership WHERE partner_organization_id = $1`, [partner.id])
  const photoId = randomUUID()
  photoIds.push(photoId)
  mkdirSync(join(UPLOADS, 'photos', photoId), { recursive: true })
  writeFileSync(join(UPLOADS, 'photos', photoId, '1600.webp'), await sharp(jpeg(1)).webp().toBuffer())
  const [kayak] = await q(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, guest_price_pesewas, status, rate_in_writing, terms_on_file, tested_on, photos)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Check kayak morning', 'per_person', 30000, 'draft', true, true, current_date, $5) RETURNING id`, [host.id, partner.id, agreement, `check-kayak-${s}`, JSON.stringify([{ src: 'https://images.example/x.jpg', alt: 'A link' }, { src: `/api/photos/${photoId}/1600.webp`, alt: 'Two kayaks on flat water' }])])
  products.push(kayak.id)
  // The upload's own row, as the partner's form leaves one: without it the address is nobody's to see
  await q(`INSERT INTO product_photo (id, organization_id, partner_organization_id) VALUES ($1, $2, $3)`, [photoId, host.id, partner.id])
  check(!(await page()).partners.some(x => x.id === partner.id), 'nothing of theirs on sale yet: no kit offered')
  await q(`UPDATE product SET status = 'published' WHERE id = $1`, [kayak.id])
  const offered = (await page()).partners.find(x => x.id === partner.id)
  check(offered?.products[0].photos.length === 1 && offered.products[0].photos[0].id === photoId, 'on sale, they are; with the photo they uploaded, not the one by link')
  says = [KIT]
  seen.length = 0
  r = await twice(() => admin('POST', `${C}/kits`, { partner: partner.id, product: kayak.id, photo: photoId, made: 'ai_made' }))
  const kit = r.json?.id
  it = await itemFor(kit)
  check(r.status === 200 && it.state === 'waiting' && it.people === null && seen[0].raw.includes('Two kayaks on flat water'), `written, and waits for a yes (${r.status} ${it?.state})`)
  // The partner's own people, and who isn't (#1364)
  const theirs = `/api/partner/check-kayaks-${s}/launch-kit`
  const [theirOwner, theirAdmin, theirMember] = [await someone('kit-owner', `check-kayaks-${s}`, 'owner'), await someone('kit-admin', `check-kayaks-${s}`, 'admin'), await someone('kit-member', `check-kayaks-${s}`, 'member')]
  const kitOf = async (who = theirOwner) => (await who('GET', theirs)).json?.kit
  const kitFile = async (who = theirOwner) => { const x = await fetch(H + `${theirs}/picture`, { headers: { cookie: who.cookies() } }); return { status: x.status, headers: x.headers, buf: Buffer.from(await x.arrayBuffer()) } }
  same([await kitOf(), (await kitFile()).status], [null, 404], 'before a yes its owner has no kit, and no picture')
  r = await yes(it.approval)
  it = await itemFor(kit)
  pic = await bytes(`${C}/items/${kit}/picture`)
  const taken = await kitOf()
  const file = await kitFile(theirAdmin)
  check(taken?.message === it.copies[0].text && taken.link === `${taken.message.split('\n').at(-1)}` && taken.link.endsWith(`?ref=check-kayaks-${s}`) && taken.message.includes('Image made with AI.'), `approved, its owner has the same words as the team, with the line about AI and their tagged link (${taken?.link})`)
  check(file.status === 200 && file.headers.get('content-disposition') === pic.headers.get('content-disposition') && /-ai-made-/.test(file.headers.get('content-disposition')) && file.headers.get('cache-control') === 'private, no-store' && (await sharp(file.buf).metadata()).format === 'jpeg', `and its admin the picture, under the name that says AI made it (${file.headers.get('content-disposition')})`)
  for (const [who, call, want] of [['signed out', anon, 401], ['its member who is neither', theirMember, 403], ['another partner\'s owner', partnerOwner, 403], ['a host\'s admin', hostAdmin, 403], ['a sys-admin who isn\'t one of them', admin, 403]]) {
    const got = [(await call('GET', theirs)).status, (await call('GET', `${theirs}/picture`)).status]
    same(got, [want, want], `${who}: ${want}, the kit and its picture`)
  }
  r = await partnerOwner('GET', '/api/partner/dodi-world/launch-kit')
  same([r.status, r.json], [200, { kit: null }], 'another partner has its own page, and no kit on it')
  check(/https?:\/\/[^/\s]+\/partners\//.test(it.copies[0]?.text) && it.copies[0].text.endsWith(`/partners/check-kayaks-${s}?ref=check-kayaks-${s}`) && it.copies[0].text.includes('Image made with AI.') && pic.status === 200 && pic.headers.get('content-disposition').includes(`check-kayak-${s}-ai-made-`), `image, words and link, and AI said twice (${pic.headers.get('content-disposition')})`)
  check((await sharp(pic.buf).metadata()).format === 'jpeg', 'a JPEG: WhatsApp makes a sticker of a WebP')
  r = await twice(() => admin('POST', `${C}/kits`, { partner: partner.id, product: kayak.id, photo: photoId, made: 'camera' })); check(r.status === 409, `one kit a partner (${r.status} ${r.json?.statusMessage})`)
  await q(`UPDATE product SET status = 'draft' WHERE id = $1`, [kayak.id])
  check(/isn't on sale/.test((await itemFor(kit)).stopped) && (await bytes(`${C}/items/${kit}/picture`)).status === 409, 'off sale, the kit can\'t be used')
  same([await kitOf(), (await kitFile()).status], [null, 404], 'and the partner has none either')
  await q(`UPDATE product SET status = 'published', photos = '[]' WHERE id = $1`, [kayak.id])
  same([await kitOf(), (await kitFile()).status], [null, 404], 'nor with its photo taken down')
  await q(`UPDATE product SET photos = $2 WHERE id = $1`, [kayak.id, JSON.stringify([{ src: `/api/photos/${photoId}/1600.webp`, alt: 'Two kayaks on flat water' }])])
  check(!!await kitOf(), 'back on sale with its photo, it is there again')

  if (!process.env.ONLY_SERVER) {
    console.log('== on a phone and a laptop')
    await saveRule('content-queue', { tripPhotos: 30 })
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
    const errors = []
    for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1280, height: 860 }]]) {
      const ctx = await browser.newContext({ viewport, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...(size === 'phone' ? { hasTouch: true, isMobile: true } : {}) })
      const tab = await ctx.newPage()
      tab.on('pageerror', e => errors.push(`${size}: ${e.message}`))
      const looks = async (what, within) => {
        await tab.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running' || x.effect?.target?.closest?.('[data-slot=progress],[role=status],[role=alert],ol')), null, { timeout: 10_000 }).catch(() => {})
        const wide = await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        const { violations } = await new AxeBuilder({ page: tab }).include(within).analyze()
        check(wide <= 1 && !violations.length, `${size}: ${what} fits, with no axe problems (${wide}px over; ${violations.map(v => `${v.id}: ${v.nodes[0]?.html.slice(0, 90)}`).join() || 'none'})`)
        if (SHOTS) await tab.screenshot({ path: `${SHOTS}/${size}-${what.replace(/\W+/g, '-')}.png` })
      }
      // The guest: on her own photo
      const G = await trip(5, ['Naa', 'Kofi'])
      const hers = await add(G, 'Naa', size === 'phone' ? 1 : 2)
      await ctx.addCookies([{ name: 'senchi_album', value: G.people.Naa, url: `${H}/g/${G.code}/memories` }, { name: 'senchi_album', value: G.people.Naa, url: `${H}/api/memories/${G.code}` }])
      await tab.addInitScript(([c, k]) => { if (location.pathname.includes(c)) localStorage.setItem(`senchi:album:${c}`, JSON.stringify({ key: k, keptUntil: '2099-01-01' })) }, [G.code, G.people.Naa])
      await tab.goto(`${H}/g/${G.code}/memories`, { waitUntil: 'networkidle' })
      await tab.locator('button.tile').first().click()
      await tab.getByRole('button', { name: 'Allow public use…' }).waitFor({ timeout: 15_000 })
      await looks('a photo of hers', '.m-view')
      await tab.getByRole('button', { name: 'Allow public use…' }).click()
      const sheet = tab.getByRole('dialog', { name: 'May this photo be used publicly?' })
      await sheet.waitFor()
      await looks('what a yes means', '.m-sheet')
      await sheet.getByRole('button', { name: 'Keep it private' }).click()
      await tab.getByRole('button', { name: 'Allow public use…' }).waitFor()
      check(!(await inAlbum(G, 'Naa', hers)).publicOk && await tab.locator('.m-view').isVisible(), `${size}: Keep it private changes nothing, and leaves the photo open`)
      await tab.getByRole('button', { name: 'Allow public use…' }).click()
      await sheet.getByRole('button', { name: 'Yes, it may be used' }).click()
      await tab.getByRole('button', { name: /Take it back/ }).waitFor({ timeout: 10_000 })
      check((await inAlbum(G, 'Kofi', hers)).publicOk, `${size}: she says yes in two taps`)
      await looks('she said yes', '.m-view')

      // The partner, on its own Home
      const shop = await browser.newContext({ viewport, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...(size === 'phone' ? { hasTouch: true, isMobile: true } : {}) })
      await shop.addCookies(theirOwner.cookies().split('; ').map((c) => { const i = c.indexOf('='); return { name: c.slice(0, i), value: c.slice(i + 1), url: H } }))
      const home = await shop.newPage()
      home.on('pageerror', e => errors.push(`${size}, the partner: ${e.message}`))
      await home.goto(`${H}/admin/check-kayaks-${s}`, { waitUntil: 'networkidle' })
      const card1 = home.getByRole('region', { name: 'Tell your customers' })
      await card1.waitFor({ timeout: 15_000 })
      await card1.scrollIntoViewIfNeeded()
      const wide = await home.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      const { violations } = await new AxeBuilder({ page: home }).include('section[aria-labelledby="launch-kit"]').analyze()
      check(wide <= 1 && !violations.length, `${size}: the partner's kit fits, with no axe problems (${wide}px over; ${violations.map(v => v.id).join() || 'none'})`)
      check(await waitFor(() => card1.locator('img').evaluate(i => i.complete && i.naturalWidth > 0), v => v, { ceilingMs: 10_000 }), `${size}: with its picture showing`)
      if (SHOTS) await card1.screenshot({ path: `${SHOTS}/${size}-partner-launch-kit.png` })
      await card1.getByRole('button', { name: 'Copy the message' }).click()
      check(await waitFor(() => home.evaluate(() => navigator.clipboard.readText()), t => t === taken.message, { ceilingMs: 5000 }) === taken.message, `${size}: they copy the message whole`)
      const [got] = await Promise.all([home.waitForEvent('download'), card1.getByRole('button', { name: 'Download the picture' }).click()])
      check(/-ai-made-[0-9a-f]{6}\.jpg$/.test(got.suggestedFilename()), `${size}: and download the picture (${got.suggestedFilename()})`)
      await q(`UPDATE product SET status = 'draft' WHERE id = $1`, [kayak.id])
      await card1.getByRole('button', { name: 'Download the picture' }).click()
      await card1.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
      check(!await card1.count() && await home.getByText('This kit can\'t be used any more').count() > 0, `${size}: off sale with the page open: no file, and it leaves the page`)
      await q(`UPDATE product SET status = 'published' WHERE id = $1`, [kayak.id])
      await shop.close()

      // The team
      const signedIn = await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { 'origin': H, 'x-forwarded-for': `10.142.0.${++ip}` } })
      if (!signedIn.ok()) throw new Error(`browser sign-in ${signedIn.status()}`)
      says = [POST()]
      await twice(async () => {
        await tab.goto(`${H}/admin/82brands/system/content-queue`, { waitUntil: 'networkidle' })
        await tab.locator('[data-photos] li button').first().click()
        const form = tab.getByRole('dialog')
        await form.getByLabel('What is in the picture').fill(ABOUT.shows)
        await form.getByText('Nobody can be recognised').click()
        check(await form.getByRole('button', { name: 'Write the words' }).isDisabled(), `${size}: nothing is written until AI is answered`)
        await form.getByText('A photo changed with AI').click()
        await looks('what a person says first', '[role=dialog]')
        await form.getByRole('button', { name: 'Write the words' }).click()
        const mineNow = tab.locator('[data-open] [data-state=waiting]').first()
        await form.waitFor({ state: 'hidden', timeout: 20_000 })
        await mineNow.waitFor({ timeout: 20_000 })
        const id = await mineNow.getAttribute('data-content')
        const card = tab.locator(`[data-content="${id}"]`)
        check(await waitFor(() => card.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight / 2 }), v => v, { ceilingMs: 5000 }), `${size}: what was written is on the screen, without scrolling for it`)
        await looks('waits for a yes', '[data-content-queue]')
        await card.getByRole('button', { name: 'Approve' }).click()
        await tab.locator(`[data-ready] [data-content="${id}"]`).waitFor({ timeout: 15_000 })
        await card.getByRole('button', { name: 'Copy: WhatsApp card' }).click()
        const copied = await tab.evaluate(() => navigator.clipboard.readText())
        check(/Image edited with AI\./.test(copied) && /utm_source=whatsapp/.test(copied), `${size}: copied whole, with AI and our link (${copied.slice(-120).replace(/\n/g, ' ')})`)
        const [file] = await Promise.all([tab.waitForEvent('download'), card.getByRole('button', { name: 'Download the picture' }).click()])
        check(/-ai-edited-[0-9a-f]{6}\.jpg$/.test(file.suggestedFilename()), `${size}: downloaded, its name saying AI was used (${file.suggestedFilename()})`)
        await card.scrollIntoViewIfNeeded()
        await looks('approved and ready', '[data-content-queue]')
        await act(G, 'Naa', { do: 'take_back', item: hers })
        await card.getByRole('button', { name: 'Download the picture' }).click()
        await card.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
        check(!await card.count(), `${size}: taken back with the page open: no file, and it leaves the page`)
      })
      await ctx.close()
    }
    check(!errors.length, `no page errors (${errors.join('; ')})`)
  }

  console.log('== switched off again')
  const last = await add(A, 'Kojo', 3)
  await allow(A, 'Kojo', last)
  const lastItem = await approved(last)
  await saveRule('content-queue', { switch: 'off' })
  await waitFor(async () => (await bytes(`${C}/items/${lastItem}/picture`)).status, v => v === 409, { ceilingMs: 30_000 })
  check((await bytes(`${C}/items/${lastItem}/picture`)).status === 409 && !(await itemFor(lastItem)).copies.length && (await bytes(`${C}/photos/${last}`)).status !== 200, 'what was approved can\'t be downloaded, copied or opened')
  same([await kitOf(), (await kitFile()).status], [null, 404], 'nor does a partner have its kit')
  await waitFor(async () => (await inAlbum(A, 'Kojo', first)).canAllow, v => v === false, { ceilingMs: 30_000 })
  r = await act(A, 'Kojo', { do: 'take_back', item: last })
  check(r.status === 200 && !(await inAlbum(A, 'Kojo', last)).publicOk, `and a guest can still take a photo back (${r.status})`)

  await saveRule('content-queue', { switch: 'on' })
  check(!!await waitFor(kitOf, Boolean, { ceilingMs: 30_000 }), 'on again, the partner has its kit back')
  r = await twice(() => admin('POST', `${C}/items/${kit}/out`))
  same([r.status, await kitOf(), (await kitFile()).status], [200, null, 404], 'and taken out of the queue, it is gone')

  console.log('== nothing sent, nobody named')
  const events = await q(`SELECT action, level, row_to_json(e)::text || coalesce((SELECT row_to_json(w)::text FROM activity_words w WHERE w.event_id = e.id), '') AS row FROM activity_event e WHERE at >= $1 AND (action LIKE 'content.%' OR action LIKE 'memory.p%' OR (subject_type = 'approval' AND e.facts->>'tool' = 'content'))`, [started])
  const did = new Set(events.map(e => e.action))
  check(['memory.public_allowed', 'memory.public_taken_back', 'memory.public_stopped', 'memory.photo_opened', 'content.written', 'content.ready', 'content.downloaded', 'content.used', 'content.taken_out'].every(k => did.has(k)), `each step leaves its event (${[...did].join()})`)
  const told = new RegExp(`Esi|Kojo|Yaw|says post${w0}|says edit${w0}|rail of a boat|Photo agreements`)
  check(events.every(e => e.level === 'platform') && !events.some(e => told.test(e.row)), `all 82Brands' own, with no name, word or picture in them (${events.find(e => told.test(e.row))?.row ?? 'none'})`)
  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(!new RegExp(`says post${w0}|says edit${w0}|rail of a boat|Photo agreements|\\+23324000\\d{4}`).test(log), 'nor has the server\'s log')
  }
}
catch (err) {
  console.error(err)
  failures.push(`stopped: ${err.message}`)
}
finally {
  await browser?.close().catch(() => {})
  if (ready) {
    await q(`DELETE FROM content_item`)
    await q(`DELETE FROM approval WHERE kind = 'content'`)
    await q(`DELETE FROM ai_desk_task WHERE desk = 'growth'`)
    await q(`DELETE FROM ai_desk_spend WHERE desk = 'growth'`)
    await q(`DELETE FROM platform_setting WHERE key = ANY($1)`, [KEYS])
    for (const x of settingsBefore) await q(`INSERT INTO platform_setting (key, value) VALUES ($1, $2)`, [x.key, x.value])
    await q(`DELETE FROM setting_change WHERE key = ANY($1) AND created_at >= $2`, [KEYS, started])
  }
  for (const g of groups) rmSync(join(UPLOADS, 'memories', g), { recursive: true, force: true })
  for (const id of photoIds) rmSync(join(UPLOADS, 'photos', id), { recursive: true, force: true })
  await q(`DELETE FROM memory_item WHERE group_id = ANY($1)`, [groups])
  await q(`DELETE FROM group_plan WHERE id = ANY($1)`, [groups])
  await q(`DELETE FROM product WHERE id = ANY($1)`, [products])
  await q(`DELETE FROM product_photo WHERE id = ANY($1)`, [photoIds])
  // The partner's own people were signed in to it
  await q(`DELETE FROM session WHERE user_id = ANY($1)`, [users])
  await q(`DELETE FROM organization WHERE id = ANY($1)`, [orgs])
  await q(`DELETE FROM "user" WHERE id = ANY($1)`, [users])
  await db.end()
  model.close()
}
if (failures.length) {
  console.error(`\n${failures.length} content queue checks failed:\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
console.log('\nAll content queue checks passed')
