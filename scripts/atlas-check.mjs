#!/usr/bin/env node
/**
 * The atlas (#1109, D453 to D455), against a running server and its database:
 *
 * - who may: signed out 401; a host's admin, 82Brands' own admin and a scout,
 *   none of them a sys-admin, 403 on every route and no page;
 * - an entry: added from a name alone, heard of until it has a pin and a
 *   contact, then located, verified, tried and bookable, each worked out;
 * - a scout's prospect is an entry at once; the same experience is merged by
 *   name with its place or phone, also when two arrive at once; what only
 *   might be the same is asked; said to be two, it stays two; a merge undone
 *   gives each its own answers back;
 * - the grid counts located and bookable against R23, and its measure agrees;
 * - the kinds are data: a new one reaches the scout's phone, a retired one
 *   keeps what is in it;
 * - a contact is on no list or page: each look is an event with who looked,
 *   and so is each download, which needs two-step sign-in and a reason;
 * - **no contact, rate or test note in anything a guest can open:** every
 *   public GET route and page is read signed out for words only the atlas
 *   has, while the product tied to the entry is there to be found;
 * - a business that is cleared takes its entry with it, unless it is on sale;
 * - the pages on a phone and a laptop, with axe.
 *
 * Usage: node scripts/atlas-check.mjs http://localhost:3000. SERVER_LOG names
 * the server's log; SHOTS a folder for screenshots. Removes what it made.
 * Refuses to run when NODE_ENV=production.
 */
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { checker, person, waitFor, withTwoStep } from './lib/money-test.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, SHOTS, SERVER_LOG } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const adminEmail = adminEmails.split(',')[0].trim()
const A = '/api/admin/atlas'
const s = randomUUID().slice(0, 6)
const password = `At-${s}-Passw0rd!`
const started = new Date()
const users = [], entries = [], areas = [], kinds = []
let ip = 0
let browser
const admin = person(H), anon = person(H)
/** Words nobody but the atlas may hold, looked for in everything a guest can open */
const WHO = `Abena Quarshie ${s}`, PHONE = `+23355${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`, RATE = `Loom hour ${s}`, TRIED = `The step at the door is loose ${s}`, WHOSE = `Nana Osei ${s}`, HEARD = `A driver told us ${s}`
const SECRETS = [WHO, PHONE, PHONE.replace('+233', '0'), RATE, TRIED, WHOSE, HEARD]
const typed = PHONE.replace('+233', '0')
const PLACE = { lat: 6.45, lng: 0.21 }
const north = m => ({ lat: PLACE.lat + m / 111_195, lng: PLACE.lng })

async function someone(name, slug, role) {
  const email = `atlas-${name}-${s}@example.com`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Atlas check ${name}`, role: 'user' })
  const u = await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])
  users.push(u.id)
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $2, $3, now() FROM organization WHERE slug = $1`, [slug, u.id, role])
  const who = person(H)
  const r = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.130.0.${++ip}`)
  if (r.status !== 200) throw new Error(`${name} sign-in returned ${r.status}`)
  return { who, id: u.id }
}
async function add(body) {
  const r = await admin('POST', A, body)
  if (r.json?.id && !entries.includes(r.json.id)) entries.push(r.json.id)
  return r
}
const change = (id, body) => admin('PATCH', `${A}/${id}`, body)
const entry = async id => (await admin('GET', `${A}/${id}`)).json
const office = async () => (await admin('GET', A)).json
const events = async (action, id) => q(`SELECT e.actor_user_id AS who, e.facts, e.change, w.reason FROM activity_event e LEFT JOIN activity_words w ON w.event_id = e.id WHERE e.action = $1 AND e.at >= $2 AND ($3::text IS NULL OR e.subject_id = $3) ORDER BY e.at`, [action, started, id ?? null])

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const adminId = (await one(`SELECT id FROM "user" WHERE email = $1`, [adminEmail])).id
  const platform = (await one(`SELECT id FROM organization WHERE is_platform`)).id
  const host = await someone('host-admin', 'senchi', 'admin')
  const staff = await someone('platform-admin', '82brands', 'admin')
  const ama = await someone('scout-ama', '82brands', 'scout')
  const kojo = await someone('scout-kojo', '82brands', 'scout')
  const area = (await admin('POST', '/api/admin/scouts/areas', { name: `Atlas check ${s}`, ...PLACE, radiusMetres: 3000 })).json.id
  areas.push(area)
  await admin('PUT', `/api/admin/scouts/areas/${area}/scouts`, { scouts: [ama.id, kojo.id] })
  const prospect = (who, more = {}) => who('POST', '/api/scout/82brands/prospects', { id: randomUUID(), name: `Atlas prospect ${s}`, category: 'craft', ...PLACE, ...more })
  const entryOf = async p => (await one('SELECT id, merged_into AS into, merged_how AS how FROM atlas_entry WHERE prospect_id = $1', [p]))

  console.log('== an entry')
  const NAME = `Atlas Loom House ${s}`
  r = await add({ name: 'x', category: 'craft' }); check(r.status === 422, `a name of one letter → 422 (got ${r.status})`)
  r = await add({ name: NAME, category: 'nothing' }); check(r.status === 422, `a kind there isn't → 422 (got ${r.status})`)
  r = await add({ name: ` ${NAME} `, category: 'craft', sourceNote: HEARD, areaId: area })
  const a = r.json?.id
  let e = await entry(a)
  check(r.status === 200 && !r.json.merged && e.name === NAME && e.stage === 'heard' && e.next === 'Needs a pin and a contact.' && e.area === `Atlas check ${s}`, `added from a name: ${e.stage}, ${e.next} (${r.status})`)
  r = await change(a, { ...north(0), areaId: null }); e = await entry(a)
  check(e.stage === 'heard' && e.next === 'Needs a contact.' && e.areaId === area, `with a pin it is still heard of, and in the area its pin is in (${e.stage}, ${e.next})`)
  r = await change(a, { contactPhone: '0241' }); check(r.status === 422, `a phone that isn't one → 422 (got ${r.status})`)
  r = await change(a, { contactName: WHO, contactPhone: typed }); e = await entry(a)
  check(r.status === 200 && e.stage === 'located' && e.hasContact, `with a contact it is located (${e.stage})`)
  r = await change(a, { triedOn: '2099-01-01', triedResult: 'good' }); check(r.status === 422, `tried in the future → 422 (got ${r.status})`)
  r = await change(a, { verifiedOn: started.toISOString().slice(0, 10) }); e = await entry(a)
  check(e.stage === 'verified' && !!e.by.verified, `checked: ${e.stage}, by ${e.by.verified}`)
  r = await change(a, { triedOn: started.toISOString().slice(0, 10), triedResult: 'good', triedNote: TRIED, rates: [{ label: RATE, pesewas: 12_345, basis: 'per_person' }], rateInWriting: true, consentWho: WHOSE, consent: 'yes', notSold: 'The oldest loom', months: [11, 12, 1] }); e = await entry(a)
  check(r.status === 200 && e.stage === 'tried' && e.facts.rates[0].pesewas === 12_345 && e.facts.triedNote === TRIED && String(e.facts.months) === '1,11,12', `tried, with its rate, season and who said yes (${e.stage})`)
  r = await change(a, { rates: [{ label: RATE, pesewas: 12_345.5, basis: 'per_person' }] }); check(r.status === 422, `a rate that isn't whole pesewas → 422 (got ${r.status})`)
  r = await change(a, { payout: 'MoMo' }); check(r.status === 400, `an answer there isn't → 400 (got ${r.status})`)
  const moves = (await events('atlas.changed', a)).map(x => x.facts && `${x.facts.from} ${x.facts.to}`).filter(Boolean)
  check(String(moves) === 'heard located,located verified,verified tried', `each stage it reached is an event (${moves})`)
  check((await events('atlas.changed', a)).every(x => x.change.length && x.change.every(c => c.kept === false && !('before' in c) && !('after' in c))), 'which names the answers changed, never what they say')

  console.log('== who may')
  const routes = [['GET', A], ['POST', A, { name: 'Mine', category: 'craft' }], ['GET', `${A}/${a}`], ['PATCH', `${A}/${a}`, { name: 'Mine' }], ['POST', `${A}/${a}/contact`], ['POST', `${A}/${a}/merge`, { into: randomUUID() }], ['POST', `${A}/${a}/apart`, { from: randomUUID() }], ['POST', `${A}/export`, { reason: 'Because' }], ['POST', `${A}/categories`, { name: 'Mine' }], ['PATCH', `${A}/categories/craft`, { name: 'Mine' }]]
  for (const [name, who, want] of [['signed out', anon, 401], ['a host\'s admin', host.who, 403], ['82Brands\' admin who isn\'t a sys-admin', staff.who, 403], ['a scout', ama.who, 403]]) {
    const got = []
    for (const [m, p, b] of routes) { const x = await who(m, p, b); got.push(x.status); if (SECRETS.some(w => x.text.includes(w))) got.push('LEAK') }
    check(got.every(x => x === want), `${name}: ${want} on all ${routes.length} routes (${[...new Set(got)]})`)
  }
  for (const p of ['/admin/82brands/system/atlas', `/admin/82brands/system/atlas/${a}`]) {
    const got = [await anon('GET', p), await staff.who('GET', p), await ama.who('GET', p)]
    check(got.every(x => x.status !== 200 && !x.text.includes(NAME)), `${p.replace(a, '…')} isn't drawn for them (${got.map(x => x.status)})`)
  }

  console.log('== a contact, one look at a time')
  const lists = [await admin('GET', A), await admin('GET', `${A}/${a}`), await admin('GET', `/admin/82brands/system/atlas`), await admin('GET', `/admin/82brands/system/atlas/${a}`)]
  check(lists.every(x => x.status === 200 && x.text.includes(NAME) && ![WHO, PHONE, typed].some(w => x.text.includes(w))), `it is on no list, page or answer (${lists.map(x => x.status)})`)
  for (let i = 0; i < 2; i++) r = await admin('POST', `${A}/${a}/contact`)
  let looks = await events('atlas.contact_opened', a)
  check(r.json?.contactPhone === PHONE && r.json.contactName === WHO && looks.length === 2 && looks.every(x => x.who === adminId), `asked for, it is given, and each of 2 looks says who looked (${looks.length})`)
  const pid = randomUUID()
  r = await prospect(ama.who, { id: pid, name: `Atlas pottery ${s}`, contactName: WHO, contactPhone: null })
  const scouts = await admin('GET', '/api/admin/scouts')
  check(r.status === 200 && scouts.json.prospects.some(p => p.id === pid && p.hasContact) && !scouts.text.includes(WHO), 'nor is a prospect\'s on System → Scouts')
  r = await admin('POST', `/api/admin/scouts/prospects/${pid}/contact`); looks = await events('prospect.contact_opened', pid)
  check(r.json?.contactName === WHO && looks.length === 1 && looks[0].who === adminId, `where a look is written down too (${looks.length})`)
  for (const [w, want] of [[anon, 401], [staff.who, 403], [ama.who, 403]]) { r = await w('POST', `/api/admin/scouts/prospects/${pid}/contact`); check(r.status === want, `and refused to anyone else → ${want} (got ${r.status})`) }

  console.log('== a scout\'s prospect is an entry')
  let p = await entryOf(pid); e = await entry(p.id)
  check(!!p && !p.into && e.stage === 'located' && e.reports[0].scout === 'Atlas check scout-ama' && e.areaId === area, `at once, located, with whose it is (${e.stage})`)
  await ama.who('POST', `/api/scout/82brands/prospects/${pid}/visits`, { id: randomUUID(), outcome: 'met' })
  await q(`INSERT INTO field_pack (id, organization_id, prospect_id, status, submitted_at, rates, days, places) VALUES (gen_random_uuid(), $1, $2, 'submitted', now(), '[{"label":"Adult","pesewas":5000,"basis":"per_person"}]', '[1]', 6)`, [platform, pid])
  e = await entry(p.id)
  check(e.stage === 'located' && e.facts.rates[0]?.pesewas === 5000 && e.facts.places === 6, `its pack is in: its rate is the entry's, and it isn't verified yet (${e.stage})`)
  r = await admin('POST', `/api/admin/verify/${(await one('SELECT id FROM field_verify WHERE prospect_id = $1', [pid])).id}/call`, { answered: true, points: { rates: true, days: true, agreed: true } })
  e = await entry(p.id)
  check(r.status === 200 && e.stage === 'verified', `our call about it makes it verified (#1106: ${e.stage})`)
  r = await ama.who('PATCH', `/api/scout/82brands/prospects/${pid}`, { change: { name: `Atlas potters ${s}` }, was: { name: `Atlas pottery ${s}` } })
  check((await entry(p.id)).name === `Atlas potters ${s}`, 'the scout\'s correction shows at once')
  await change(p.id, { name: `Atlas clay house ${s}` })
  check((await entry(p.id)).name === `Atlas clay house ${s}` && (await ama.who('GET', '/api/scout/82brands/home')).json.prospects.find(x => x.id === pid).name === `Atlas potters ${s}`, 'the office\'s name is the entry\'s, and the scout\'s stays theirs')
  r = await change(p.id, { name: null }); check(r.status === 200 && (await entry(p.id)).name === `Atlas potters ${s}`, 'taken off again, the scout\'s is back')
  await ama.who('POST', `/api/scout/82brands/prospects/${pid}/visits`, { id: randomUUID(), outcome: 'declined' })
  e = await entry(p.id); check(e.off && e.next === 'They said no.', `a no takes it out of its area's count (${e.next})`)

  console.log('== the same thing twice')
  const twin = randomUUID()
  r = await prospect(ama.who, { id: twin, name: NAME.toUpperCase(), ...north(60), contactPhone: typed })
  p = await entryOf(twin); e = await entry(a)
  check(r.status === 200 && p.into === a && p.how === 'phone' && e.reports.length === 2, `a scout finds one we have: the same name, place and phone make it one (${p.how}, ${e.reports.length} reports)`)
  check(!SECRETS.concat(a, 'merged').some(w => w !== PHONE && r.text.includes(w)), 'the scout\'s answer doesn\'t say so')
  check((await entry(p.id)).id === a, 'its own address opens the one it was merged into')
  r = await change(p.id, { name: 'Late' }); check(r.status === 409, `changing it from a page opened before → 409 (got ${r.status})`)
  r = await admin('POST', `${A}/${p.id}/apart`, { from: a })
  check(r.status === 200 && !(await entryOf(twin)).into && (await entry(a)).reports.length === 1 && (await entry(a)).facts.rates.length === 1, `separated, each has its own answers again (${r.status})`)
  await ama.who('PATCH', `/api/scout/82brands/prospects/${twin}`, { change: north(50), was: north(60) })
  check(!(await entryOf(twin)).into && !(await office()).pairs.some(x => [x.a.id, x.b.id].includes(p.id) && [x.a.id, x.b.id].includes(a)), 'and is never merged or asked about again, however it changes')
  const fix = randomUUID()
  await prospect(ama.who, { id: fix, name: NAME, ...north(20), contactPhone: null })
  const was = await entryOf(fix)
  r = await ama.who('PATCH', `/api/scout/82brands/prospects/${fix}`, { change: { name: `Atlas ferry kiosk ${s}` }, was: { name: NAME } })
  check(was.into === a && r.status === 200 && !(await entryOf(fix)).into, 'a scout who corrects the name it was merged by has an entry of its own again')
  await ama.who('POST', `/api/scout/82brands/prospects/${fix}/visits`, { id: randomUUID(), outcome: 'declined' })
  r = await admin('POST', `${A}/${p.id}/merge`, { into: a }); check(r.status === 200 && (await entryOf(twin)).how === 'person', `until somebody says so (${r.status})`)
  r = await admin('POST', `${A}/${a}/merge`, { into: p.id }); check(r.status === 200 && !(await one('SELECT merged_into FROM atlas_entry WHERE id = $1', [a])).merged_into, `merged the other way round as well, nothing goes round in a ring (${r.status})`)
  const rules = (await add({ name: `Atlas rules ${s}`, category: 'farm', ...north(-300), contactName: 'Kofi', notForSale: true, notPhotographed: 'The drums', consent: 'no' })).json.id
  const loom = (await add({ name: `Atlas harvest ${s}`, category: 'farm', ...north(-2000), contactName: 'Efua', consent: 'yes', consentOn: '2026-01-01', notPhotographed: 'The well' })).json.id
  await admin('POST', `${A}/${rules}/merge`, { into: loom }); e = await entry(loom)
  check(e.off && e.facts.consent === 'no' && e.facts.notPhotographed === 'The well\nThe drums', `merged, the newer no and every rule still stand (${e.facts.consent}, ${JSON.stringify(e.facts.notPhotographed)})`)
  const tries = [await change(loom, { notForSale: false }), await change(loom, { notPhotographed: 'The well' })]
  check(tries.every(x => x.status === 422 && x.json?.statusMessage.includes(`Atlas rules ${s}, merged into this one`)), `an edit it would hide is refused, naming it (${tries.map(x => x.status)})`)
  r = await change(loom, { notPhotographed: 'The well and its rope\nThe drums' })
  check(r.status === 200 && (await one('SELECT not_photographed AS t FROM atlas_entry WHERE id = $1', [loom])).t === 'The well and its rope', 'and a line that is its own is changed, the other left where it was')
  const both = await Promise.all(Array.from({ length: 6 }, () => add({ name: `Atlas twins ${s}`, category: 'food', ...north(900), contactPhone: '0201112223' })))
  const roots = (await q(`SELECT count(*) FILTER (WHERE merged_into IS NULL)::int AS roots, count(*)::int AS n FROM atlas_entry WHERE name = $1`, [`Atlas twins ${s}`]))[0]
  check(both.every(x => x.status === 200) && roots.n === 6 && roots.roots === 1, `six at once are one entry with six reports (${roots.roots} of ${roots.n})`)
  r = await add({ name: `Atlas twin ${s}`, category: 'food', ...north(910) })
  const might = r.json.id
  check(!r.json.merged && (await office()).pairs.some(x => [x.a.id, x.b.id].includes(might)), 'a name only like it is asked about, not merged')
  const pair = (await office()).pairs.find(x => [x.a.id, x.b.id].includes(might))
  await admin('POST', `${A}/${pair.a.id}/apart`, { from: pair.b.id })
  check(!(await office()).pairs.some(x => [x.a.id, x.b.id].includes(might)), 'said to be two, it isn\'t asked about again')
  r = await add({ name: `Atlas twins ${s}`, category: 'food', ...north(5000), contactPhone: '0201112224' }); check(!r.json.merged, 'the same name 4 km away with another phone is another one')

  console.log('== on sale')
  const kente = await one(`SELECT p.id, p.slug, p.name, o.slug AS partner FROM product p JOIN organization o ON o.id = p.supplier_organization_id WHERE p.status = 'published' AND p.in_stay <> 'only' AND p.kind IN ('experience', 'meal', 'day_pass') AND NOT EXISTS (SELECT 1 FROM atlas_entry e WHERE e.product_id = p.id) ORDER BY p.slug LIMIT 1`)
  if (!kente) throw new Error('no published product to tie an entry to')
  check((await office()).unlisted.some(x => x.id === kente.id), `${kente.name} is on sale and in no entry, so it is asked for`)
  const count = async () => { const c = (await office()).coverage; const x = c.rows.find(y => y.areaId === area).cells.find(y => y.category === 'craft'); return [x.located, x.bookable, x.gap].join(' ') }
  const before = await count()
  check(before === '1 0 located', `the grid before: 1 located of 3, none bookable (${before})`)
  r = await change(a, { productId: kente.id }); e = await entry(a)
  check(r.status === 200 && e.stage === 'bookable' && await count() === '1 1 located', `tied to a product guests can book, it is bookable (${e.stage}, ${await count()})`)
  r = await change(a, { notForSale: true }); check(r.status === 422, `then it can't be marked not for sale → 422 (got ${r.status})`)
  r = await add({ name: `Atlas second ${s}`, category: 'craft', productId: kente.id }); check(r.status === 409, `one product is one entry → 409 (got ${r.status})`)
  await q(`UPDATE product SET status = 'unpublished' WHERE id = $1`, [kente.id])
  check((await entry(a)).stage === 'tried', 'taken off sale, it is tried again and no more')
  await q(`UPDATE product SET status = 'published' WHERE id = $1`, [kente.id])
  for (let i = 0; i < 2; i++) await add({ name: `Atlas ${['basket', 'smithy'][i]} ${s}`, category: 'craft', ...north(300 + i * 400), contactName: 'Kofi' })
  check(await count() === '3 1 ', `with two more located the area has enough (${await count()})`)
  const o = await office()
  check(o.limits.located === 3 && o.limits.bookable === 1 && o.coverage.cells === o.coverage.rows.length * o.categories.filter(c => !c.retired).length, `held against R23's own limits (${o.limits.located}, ${o.limits.bookable}), ${o.coverage.covered} of ${o.coverage.cells} covered`)

  console.log('== places to stay (#1318, D486)')
  const INN = `Atlas inn ${s}`, inn = randomUUID()
  const theirs = (await ama.who('GET', '/api/scout/82brands/home')).json.categories.filter(c => !c.retired)
  check(theirs.some(c => c.key === 'stay' && c.name === 'Places to stay'), `the scout's phone has Places to stay (${theirs.map(c => c.key)})`)
  r = await prospect(ama.who, { id: inn, name: INN, category: 'stay', ...north(-1100), contactName: WHO, contactPhone: null })
  const its = r.status === 200 ? await entry((await entryOf(inn)).id) : null
  check(its?.category === 'stay' && its.stage === 'located' && its.kind !== 'bookable', `a guest house a scout adds is an entry of that kind (${r.status}, ${its?.category}, ${its?.stage})`)
  const stayCell = (await office()).coverage.rows.find(x => x.areaId === area).cells.find(c => c.category === 'stay')
  check(stayCell?.located === 1 && stayCell.bookable === 0 && stayCell.gap === 'located', `and the grid holds its kind against R23 (${JSON.stringify(stayCell)})`)

  console.log('== nothing of it where a guest can look')
  /** Every public GET route there is, by its file, so a new one is read here too */
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'server/api', 'server/routes', 'layers'], { encoding: 'utf8' }).split('\n').filter(f => /\/server\/(?:api|routes)\/.*\.get\.ts$|^server\/(?:api|routes)\/.*\.get\.ts$/.test(f))
  const value = { 'experiences/[slug]': kente.slug, 'partners/[slug]': kente.partner, 'themes/[slug]': 'lake-day-out' }
  const fill = path => path.replace(/([a-z0-9-]+)\/\[([^\]]+)\]/g, (whole, parent, name) => `${parent}/${value[`${parent}/[${name}]`] ?? (name === 'slug' || name === 'product' ? kente.slug : randomUUID())}`)
  const api = [...new Set(files.map(f => { const m = /server\/(api|routes)\/(.+?)(?:\/index)?\.get\.ts$/.exec(f); return `/${m[1] === 'api' ? 'api/' : ''}${m[2]}` }).filter(x => !/^\/api\/(?:admin|host|partner|org|scout|lab|auth)\b/.test(x)).map(fill))]
  const sitemap = (await anon('GET', '/sitemap.xml')).text
  const pages = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => new URL(m[1]).pathname)
  const search = [`/api/v1/experiences?q=${encodeURIComponent(NAME)}`, '/api/v1/experiences', '/api/v1/partners', '/api/v1/openapi.json', '/llms.txt', '/llms-full.txt', '/robots.txt']
  const seen = new Set(), leaks = [], ok = []
  for (const path of [...api, ...pages, ...search, `/experiences/${kente.slug}`, `/partners/${kente.partner}`]) {
    if (seen.has(path)) continue
    seen.add(path)
    const x = await anon('GET', path, undefined, `10.131.${seen.size % 250}.${seen.size % 200 + 1}`)
    if (x.status === 200) ok.push({ path, text: x.text })
    const found = [...SECRETS, a, NAME, INN].filter(w => x.text.includes(w))
    if (found.length) leaks.push(`${path}: ${found}`)
  }
  check(ok.length > 40 && !leaks.length, `no contact, rate, test note or entry in any of ${seen.size} public routes and pages, ${ok.length} of them answered (${leaks.join('; ') || 'none'})`)
  const told = ok.filter(x => x.text.includes(kente.name)).map(x => x.path)
  check(told.length > 1 && told.some(x => x.startsWith('/api/')), `while the product it is tied to is in ${told.length} of them, so they were read`)
  check((await admin('GET', `${A}/${a}`)).text.includes(RATE), 'and the rate looked for is there for a sys-admin')

  console.log('== the file')
  r = await admin('POST', `${A}/export`, { reason: 'Atlas check' }); check(r.status === 403 && !r.text.includes(WHO), `without two-step sign-in → 403 (got ${r.status})`)
  await withTwoStep(db, adminEmail, async () => {
    r = await admin('POST', `${A}/export`, { reason: ' ' }); check(r.status === 400, `without a reason → 400 (got ${r.status})`)
    r = await admin('POST', `${A}/export`, { reason: `Atlas check ${s}`, ids: [a] })
    const lines = r.text.trim().split('\r\n')
    check(r.status === 200 && lines.length === 2 && [NAME, WHO, RATE, 'GH₵123.45', TRIED, 'Nov to Jan'].every(w => lines[1].includes(w)), `the entries asked for, with contact, rate and test notes (${r.status}, ${lines.length - 1} line)`)
    const took = await events('atlas.exported')
    check(took.length === 1 && took[0].who === adminId && took[0].facts.items === 1 && took[0].reason === `Atlas check ${s}`, `the download is an event, with who, how many and why (${took.length})`)
    const now = (await admin('GET', '/api/admin/rules/atlas')).json
    r = await admin('PUT', '/api/admin/rules/atlas', { settings: { ...now.settings, nearMetres: 5000 }, reason: 'Atlas check', basedOn: now.updatedAt }); check(r.status === 422, `a setting past its bounds → 422 (got ${r.status})`)
  })

  console.log('== the kinds are data')
  const KIND = `Wellness ${s}`
  r = await admin('POST', `${A}/categories`, { name: KIND }); const key = r.json?.key; kinds.push(key)
  check(r.status === 200 && /^wellness-/.test(key), `a new kind (${key})`)
  r = await admin('POST', `${A}/categories`, { name: KIND.toUpperCase() }); check(r.status === 409, `the same name again → 409 (got ${r.status})`)
  check((await ama.who('GET', '/api/scout/82brands/home')).json.categories.some(c => c.key === key && c.name === KIND), 'it is on the scout\'s phone')
  const spa = randomUUID()
  r = await prospect(ama.who, { id: spa, name: `Atlas spa ${s}`, category: key, ...north(-800) }); check(r.status === 200 && (await entry((await entryOf(spa)).id)).category === key, `and can be chosen (${r.status})`)
  r = await admin('PATCH', `${A}/categories/${key}`, { retired: true })
  check((await add({ name: `Atlas late ${s}`, category: key })).status === 422, 'retired, it can\'t be chosen here')
  const grid = (await office()).coverage.rows.find(x => x.areaId === area).cells.find(c => c.category === key)
  check(r.status === 200 && grid && grid.gap === null, 'retired, what is in it stays and nothing more is asked for')

  console.log('== cleared')
  const gone = (await entryOf(pid)).id
  await q('DELETE FROM field_prospect WHERE id = $1', [pid])
  check(!(await one('SELECT 1 FROM atlas_entry WHERE id = $1', [gone])), 'a business that is cleared takes its entry with it')
  const sold = randomUUID()
  await prospect(kojo.who, { id: sold, name: `Atlas sold ${s}`, ...north(-1500), contactName: WHO, contactPhone: '0209998887' })
  const kept = (await entryOf(sold)).id
  entries.push(kept)
  await change(a, { productId: null })
  await change(kept, { productId: kente.id })
  await q('DELETE FROM field_prospect WHERE id = $1', [sold])
  e = await entry(kept)
  check(e?.name === `Atlas sold ${s}` && e.stage === 'bookable' && !e.hasContact, `one that is on sale stays, by its name, without its contact (${e?.stage}, ${e?.hasContact})`)
  await change(kept, { productId: null })
  // The scout's entry first, with an answer and a contact typed on it, and what is on sale merged into it
  const first = randomUUID()
  await prospect(kojo.who, { id: first, name: `Atlas first ${s}`, ...north(-2500), contactPhone: '0209998886' })
  const root = (await entryOf(first)).id
  entries.push(root)
  await change(root, { contactName: WHO, ...north(-2490), notPhotographed: 'The altar' })
  const onSale = (await add({ name: `Atlas listed ${s}`, category: 'craft', productId: kente.id })).json.id
  await admin('POST', `${A}/${onSale}/merge`, { into: root })
  check((await entry(root)).products.some(x => x.id === kente.id), 'what a merged entry is sold as can be seen in the menu')
  r = await change(root, { productId: null }); check(r.status === 422, `and isn't taken off from the first one → 422 (got ${r.status})`)
  await q('DELETE FROM field_prospect WHERE id = $1', [first])
  const left = await one('SELECT name, contact_name, contact_phone, lat, not_photographed AS rule FROM atlas_entry WHERE id = $1', [root])
  check(left?.name === `Atlas first ${s}` && left.rule === 'The altar' && !left.contact_name && !left.contact_phone && left.lat === null && (await entry(root)).stage === 'bookable', `cleared while something merged into it is on sale, it keeps its rules and loses contact and pin (${JSON.stringify(left)})`)
  await change(onSale, { productId: null })
  await admin('POST', `${A}/${onSale}/apart`, { from: root })
  await change(onSale, { productId: null })
  await change(a, { productId: kente.id })

  console.log('== on the screen')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  const errors = []
  for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1366, height: 768 }]]) {
    const ctx = await browser.newContext({ viewport, hasTouch: size === 'phone', isMobile: size === 'phone', serviceWorkers: 'block' })
    const page = await ctx.newPage()
    page.on('pageerror', x => errors.push(`${size}: ${x.message}`))
    await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: { email: adminEmail, password: adminPassword }, headers: { origin: H, 'x-forwarded-for': `10.132.0.${++ip}` } })
    const looksFine = async (what) => {
      await page.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running'))
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      check(!violations.length && wide <= 0, `${size}, ${what}: no axe problems, nothing wider than the screen${violations.map(v => ` (${v.id}: ${v.nodes[0]?.target?.join(' ')})`).join('')}${wide > 0 ? ` (${wide}px)` : ''}`)
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${size}-${what.replace(/\W+/g, '-')}.png`, fullPage: false })
    }
    const goto = async (path) => { await page.goto(H + path, { waitUntil: 'networkidle' }); await page.waitForFunction(() => window.useNuxtApp?.()?.isHydrating === false || document.querySelector('#__nuxt')?.__vue_app__, null, { timeout: 30_000 }) }
    await goto('/admin/82brands/system/atlas')
    await looksFine('the grid')
    const stayButton = page.getByRole('button', { name: new RegExp(`^Places to stay, Atlas check ${s}: 1 located`) })
    check(await stayButton.count() === 1, `${size}: the grid has a row for Places to stay`)
    if (SHOTS && await stayButton.count()) { await stayButton.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/${size}-the-grid-places-to-stay.png` }) }
    await page.getByRole('button', { name: new RegExp(`^Craft, Atlas check ${s}: 3 located · 1 bookable`) }).click()
    await page.waitForURL(/kind=craft/)
    const links = await page.getByRole('list', { name: 'Experiences' }).getByRole('link').allTextContents()
    check(links.includes(NAME) && !links.includes(`Atlas twins ${s}`), `${size}: a cell opens what is in it (${links.length})`)
    const top = await page.evaluate(() => [document.scrollingElement.scrollTop, ...[...document.querySelectorAll('*')].filter(e => e.scrollTop > 0 && !/auto|scroll/.test(getComputedStyle(e).overflowY)).map(e => e.scrollTop)].reduce((a, b) => a + b, 0))
    check(top === 0 && await page.getByRole('heading', { name: 'Experiences' }).isVisible(), `${size}: and scrolls the page alone, never the app's own header away (${top}px)`)
    await looksFine('the list')
    await page.getByRole('button', { name: 'Add an experience' }).click()
    await page.getByRole('dialog').waitFor()
    await looksFine('adding one')
    await page.keyboard.press('Escape')
    await goto(`/admin/82brands/system/atlas/${a}`)
    check(!(await page.content()).includes(PHONE), `${size}: the page opens without the contact`)
    await looksFine('an entry')
    const had = (await events('atlas.contact_opened', a)).length
    await page.getByRole('button', { name: 'Show contact' }).click()
    await page.getByLabel('Phone', { exact: true }).waitFor()
    check(await page.getByLabel('Phone', { exact: true }).inputValue() === PHONE && (await events('atlas.contact_opened', a)).length === had + 1, `${size}: a tap shows it, and is written down`)
    // Typed and not saved, then the contact is saved: what was typed is still there, and still saves
    await page.getByLabel('Price 1 in cedis').fill('150.50')
    await page.getByLabel('Name', { exact: true }).last().fill(`${WHO} ${size}`)
    await page.locator('form').filter({ has: page.getByLabel('Phone', { exact: true }) }).getByRole('button', { name: 'Save', exact: true }).click()
    await waitFor(async () => (await one('SELECT contact_name AS n FROM atlas_entry WHERE id = $1', [a])).n, v => v === `${WHO} ${size}`, { ceilingMs: 10_000 })
    await page.getByRole('button', { name: 'Show contact' }).waitFor()
    const about = `Weaving since 1962, ${size} ${s}`
    await page.getByLabel('What happens there').fill(about)
    await page.getByRole('button', { name: 'Save', exact: true }).last().click()
    const saved = await waitFor(async () => (await one('SELECT about, name FROM atlas_entry WHERE id = $1', [a])).about, v => v === about, { ceilingMs: 10_000 })
    const rate = (await one('SELECT rates FROM atlas_entry WHERE id = $1', [a])).rates[0].pesewas
    check(saved === about && rate === 15_050, `${size}: what is typed is saved, a price typed before the contact was saved too (${saved}, ${rate})`)
    await change(a, { rates: [{ label: RATE, pesewas: 12_345, basis: 'per_person' }] })
    await page.getByRole('button', { name: 'Undo' }).waitFor({ state: 'hidden', timeout: 10_000 }).then(() => check(true, `${size}: and there is nothing left to save`), () => check(false, `${size}: Save goes away once saved`))
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${size}-an-entry-whole.png`, fullPage: true })
    await ctx.close()
  }
  check(!errors.length, `no page errors (${errors.join('; ')})`)

  console.log('== what is written down')
  const log = await q(`SELECT e.facts::text || coalesce(e.change::text, '') || coalesce(w.about, '') || coalesce(w.reason, '') || coalesce(w.error, '') AS t FROM activity_event e LEFT JOIN activity_words w ON w.event_id = e.id WHERE e.at >= $1`, [started])
  check(log.length > 20 && !log.some(x => [...SECRETS, NAME, INN].some(w => x.t?.includes(w))), `no name, number, rate or note in ${log.length} events`)
  if (SERVER_LOG) { const t = readFileSync(SERVER_LOG, 'utf8'); check(!SECRETS.some(w => t.includes(w)), 'nor in the server\'s log') }
}
catch (err) {
  console.error(err)
  failures.push(String(err))
}
finally {
  await browser?.close()
  await q('DELETE FROM field_prospect WHERE scout_id = ANY($1)', [users])
  await q('DELETE FROM atlas_entry WHERE id = ANY($1) OR created_by = ANY($2) OR name LIKE $3', [entries, users, `Atlas %${s}`])
  await q('DELETE FROM atlas_category WHERE key = ANY($1)', [kinds])
  await q('DELETE FROM field_area WHERE id = ANY($1)', [areas])
  await q('DELETE FROM "user" WHERE id = ANY($1)', [users])
  await db.end()
}
console.log(failures.length ? `\n${failures.length} failed:\n${failures.map(f => `  - ${f}`).join('\n')}` : '\nAll atlas checks passed')
process.exit(failures.length ? 1 : 0)
