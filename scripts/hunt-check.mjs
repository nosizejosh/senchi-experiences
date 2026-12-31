#!/usr/bin/env node
/**
 * Go hunts (#934, D383, D386) against a running server and its database, on
 * the seeded test walk with a trail of its own; it takes away what it made.
 *
 * - only a sys-admin opens, lists, prints or stops one; signed out and a plain
 *   user get nothing
 * - what stops a hunt being opened is said; a second hunt on a plan is refused
 * - only the plan's members read it; before the start no hint, spot or name
 * - no answer to a player, and no log line, ever holds a word, a coordinate or
 *   the name of a treasure their team hasn't found
 * - teams: joining, full, moved by an organiser, named, still once it starts
 * - finds: only for someone who said yes, timed by the server, one wait
 *   apart, never twice, two phones at once make one, guessing is stopped
 * - it ends by the clock; called off, the players read why
 * - leaving takes a player out and leaves the team its finds; a forgotten plan
 *   keeps no name or number
 *
 *   node scripts/hunt-check.mjs http://localhost:3000
 * KEEP_HUNT=1 leaves one hunt for the browser checks (.hunt-page: its address;
 * .hunt-keep: its members' tokens). Refuses NODE_ENV=production.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, person, runJob, withTwoStep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const q = async (sql, params) => (await db.query(sql, params)).rows
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const newCode = () => [...randomBytes(12)].map(b => ALPHABET[b % ALPHABET.length]).join('')
const made = { groups: [], users: [], hunts: [], trail: null, product: null }
const admin = person(H)
const guest = person(H)

/** A plan with members, made in the database: joining has its own check (group-check.mjs) */
async function group(names, date, guests = names.length) {
  const id = randomUUID()
  const code = newCode()
  await q(`INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on) VALUES ($1, $2, 'lake-day-out', $3, $4, $4)`, [id, code, { theme: 'lake-day-out', date, guests, stops: [] }, date])
  made.groups.push(id)
  const people = []
  for (const [i, firstName] of names.entries()) {
    const token = randomBytes(32).toString('base64url')
    const mid = randomUUID()
    const phone = `+2332499${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}`
    await q(`INSERT INTO group_member (id, group_id, first_name, phone, phone_checked, role, token_hash) VALUES ($1, $2, $3, $4, true, $5, $6)`, [mid, id, firstName, phone, i ? 'member' : 'organiser', createHash('sha256').update(token).digest('hex')])
    const call = async (method, path, body) => {
      const r = await fetch(`${H}/api/hunts/${code}${path}`, { method, headers: { 'x-group-member': token, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
      const text = await r.text()
      seen.push(text)
      let json = null
      try { json = JSON.parse(text) }
      catch { /* not json */ }
      return { status: r.status, json }
    }
    people.push({ id: mid, token, phone, look: () => call('GET', ''), act: b => call('POST', '/act', b) })
  }
  return { id, code, people }
}
/** Every answer a player was given, to search at the end */
const seen = []
const at = (days, hhmm) => { const d = new Date(Date.now() + days * 86_400_000); return hhmm ? `${d.toISOString().slice(0, 10)}T${hhmm}:00Z` : d.toISOString().slice(0, 10) }
const spot = (id, name, lat, lng, more = {}) => ({ id, kind: 'story', name, hint: `Hint for ${id}`, story: `The story of ${id}, long enough to be one.`, lat, lng, byWater: false, opens: null, closes: null, photo: null, audio: null, ...more })
const NAMES = ['The secretmark well', 'The secretmark gate', 'The secretmark mango', 'The secretmark drum']
const doc = { mode: 'walk', title: 'Check hunt', intro: 'A short walk round the grounds for a check.', treasures: [spot('huntaa', NAMES[0], 6.218311, 0.087211), spot('huntab', NAMES[1], 6.218522, 0.087433), spot('huntac', NAMES[2], 6.218733, 0.087111), spot('huntad', NAMES[3], 6.218111, 0.087533), spot('huntwt', 'The secretmark jetty', 6.2185, 0.0871, { byWater: true })] }

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  // A trail nobody has published, on a product of its own
  const [walk] = await q(`SELECT organization_id, supplier_organization_id, partnership_id FROM product WHERE slug = 'test-gorge-walk'`)
  if (!walk) throw new Error('test-gorge-walk is missing: run scripts/seed-catalogue.mjs first')
  made.product = randomUUID()
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, booking_mode, net_rate_pesewas, rate_is_estimate, status, lat, lng) VALUES ($1, $2, $3, $4, 'hunt-check-walk', 'experience', 'Hunt check walk', 'per_person', 'instant', 1000, true, 'draft', 6.22, 0.09)`, [made.product, walk.organization_id, walk.supplier_organization_id, walk.partnership_id])
  await q(`INSERT INTO trail (id, organization_id, product_id, draft) VALUES ($1, $2, $3, $4)`, [randomUUID(), walk.organization_id, made.product, doc])

  const day = at(3)
  const g = await group(['Efua', 'Kwame', 'Yaa', 'Kojo', 'Ama'], day)
  const [efua, kwame, yaa, kojo, ama] = g.people
  const ask = (more = {}) => ({ trail: made.product, plan: `${H}/g/${g.code}?utm_source=whatsapp`, uses: ['huntaa', 'huntab', 'huntac', 'huntad'], title: 'Check hunt', date: day, from: '10:00', to: '12:00', teams: 2, marshals: [{ name: 'Kofi Marshal', phone: '024 777 0001' }, { name: 'Abena Marshal', phone: '024 777 0002' }], crossing: { marshal: 'Abena Marshal' }, keepAway: 'The main road, and the well', prize: 'Lunch', checks: ['walked', 'hazards', 'cards'], ...more })

  // Who may
  const out = []
  for (const [m, p, b] of [['GET', '/api/admin/hunts'], ['POST', '/api/admin/hunts/check', ask()], ['POST', '/api/admin/hunts', ask()], ['GET', `/api/admin/hunts/${randomUUID()}/cards`], ['POST', `/api/admin/hunts/${randomUUID()}/stop`, { reason: 'A reason' }]]) out.push((await guest(m, p, b)).status)
  check(out.every(s => s === 401), `signed out, nothing of the hunts page answers (${out.join(' ')})`)

  // Opening
  r = await admin('GET', '/api/admin/hunts')
  const offered = r.json?.trails?.find(t => t.id === made.product)
  check(offered?.published === false && offered.treasures.length === 5 && !JSON.stringify(r.json.trails).includes('6.2183'), 'a trail nobody has published can be hunted; the list gives no coordinates')
  r = await admin('POST', '/api/admin/hunts/check', ask({ to: '18:30', marshals: [], crossing: null, checks: [], uses: ['huntaa', 'huntwt'] }))
  const says = (r.json?.blockers ?? []).join(' | ')
  check(['Use at least 3 treasures', 'jetty is by the water', 'Keep it to 3 hours', 'End by', '5 people need 1 marshal', 'crosses a road', 'every well, drop'].every(w => says.includes(w)), `what stops a hunt is said, all of it (${r.json?.blockers?.length})`)
  r = await admin('POST', '/api/admin/hunts', ask({ checks: ['walked', 'cards'] }))
  check(r.status === 422 && r.json?.data?.blockers?.length === 1 && !(await q('SELECT 1 FROM hunt WHERE group_id = $1', [g.id])).length, 'opened without a yes to the wells and drops: refused by the server, nothing made')
  r = await admin('POST', '/api/admin/hunts/check', ask({ date: at(5) }))
  check(r.json?.blockers?.includes('That day isn\'t in the group\'s trip'), 'a day outside the trip is refused')
  r = await admin('POST', '/api/admin/hunts/check', ask({ crossing: { marshal: 'Whoever is free' } }))
  check(r.json?.blockers?.length === 1 && r.json.blockers[0].includes('which marshal stands there'), 'the crossing takes one of the marshals, by name')
  const onPlan = async (v) => { const x = await fetch(`${H}/api/groups/${g.code}${v ? `?since=${v}` : ''}`, { headers: { 'x-group-member': efua.token } }); return await x.json() }
  const planBefore = await onPlan()
  const both = await Promise.all([admin('POST', '/api/admin/hunts', ask()), admin('POST', '/api/admin/hunts', ask())])
  const id = both.find(x => x.status === 200)?.json?.id
  made.hunts.push(id)
  check(both.map(x => x.status).sort().join() === '200,409' || both.map(x => x.status).sort().join() === '200,422', `opened twice at once: one hunt (${both.map(x => x.status).join(' ')})`)
  r = await onPlan(planBefore.version)
  check(planBefore.version && !planBefore.hunt && r.hunt?.title === 'Check hunt', 'a plan page already open learns of its hunt')
  r = await admin('GET', `/api/admin/hunts/${id}/cards`)
  const cards = Object.fromEntries((r.json?.cards ?? []).map(c => [c.name, c.word]))
  const word = i => cards[NAMES[i]]
  check(Object.keys(cards).length === 4 && Object.values(cards).every(w => /^[A-Z]+ [2-9]{2}$/.test(w)), 'four cards, each with a word and a number')
  const [audit] = await q(`SELECT details FROM audit_log WHERE action = 'hunt.opened' AND target_id = $1`, [id])
  check(!!audit && !Object.values(cards).some(w => audit.details.includes(w)) && !/777/.test(audit.details), 'opening is audited, with no word and no number')

  // The lobby
  r = { status: (await fetch(`${H}/api/hunts/${g.code}`)).status }
  check(r.status === 401, 'the link alone shows nothing: a member\'s token is needed')
  const stranger = await group(['Sena'], day)
  const cross = await fetch(`${H}/api/hunts/${g.code}`, { headers: { 'x-group-member': stranger.people[0].token } })
  check(cross.status === 401 && (await stranger.people[0].look()).status === 404, 'another plan\'s member can\'t read it, and their own plan has none')
  r = await efua.look()
  check(r.json?.state === 'soon' && r.json.treasures.length === 0 && r.json.total === 4 && r.json.waiting.length === 5, 'before the start: how many treasures, and not one hint')
  check(r.json.keepAway === 'The main road, and the well' && r.json.crossing === 'Abena Marshal' && r.json.marshals.length === 2, 'where not to go, who stands at the road, and every marshal')
  const [one, two] = r.json.teams.map(t => t.id)
  // A number outside Ghana joins without a code
  const seenAt = r.json.version
  const late = await fetch(`${H}/api/groups/${g.code}/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ firstName: 'Lateef', phone: `+4477009${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}` }) }).then(x => x.json())
  const looked = await fetch(`${H}/api/hunts/${g.code}?since=${seenAt}&state=soon`, { headers: { 'x-group-member': efua.token } }).then(x => x.json())
  check(looked.waiting?.some(p => p.firstName === 'Lateef'), 'someone who joins the plan late shows in a lobby already open')
  await fetch(`${H}/api/groups/${g.code}/act`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-group-member': late.token }, body: JSON.stringify({ do: 'leave' }) })
  const [, after] = await Promise.all([efua.look(), fetch(`${H}/api/hunts/${g.code}?since=${looked.version}&state=soon`, { headers: { 'x-group-member': efua.token } }).then(x => x.json())])
  check(after.waiting?.length === 5, 'and is gone from it when they leave')
  check((await yaa.act({ do: 'move', member: ama.id, team: two })).status === 403, 'a member can\'t put someone in a team')
  await efua.act({ do: 'team', team: one })
  await kwame.act({ do: 'team', team: one })
  await yaa.act({ do: 'team', team: two })
  r = await efua.act({ do: 'move', member: kojo.id, team: two })
  check(r.status === 200 && r.json.view.teams[1].people.length === 2 && r.json.view.waiting.map(p => p.firstName).join() === 'Ama', 'an organiser puts someone in a team')
  await q(`UPDATE hunt SET rules = jsonb_set(rules, '{teamPeople}', '2') WHERE id = $1`, [id])
  check((await ama.act({ do: 'team', team: two })).status === 409, 'a full team is full')
  await q(`UPDATE hunt SET rules = jsonb_set(rules, '{teamPeople}', '4') WHERE id = $1`, [id])
  check((await kwame.act({ do: 'name', name: 'see goats.com' })).status === 422 && (await kwame.act({ do: 'name', name: 'The Lost Goats' })).status === 200 && (await yaa.act({ do: 'name', name: 'the lost goats' })).status === 409, 'a team\'s name: no links, and nobody else\'s')
  check((await efua.act({ do: 'word', word: word(0) })).status === 409, 'a word before the start finds nothing')
  check((await efua.act({ do: 'ready', yes: 2 })).status === 422 && (await efua.act({ do: 'ready', yes: 4 })).status === 200, 'ready takes a yes to every line')
  await yaa.act({ do: 'ready', yes: 4 })

  // On
  await q(`UPDATE hunt SET starts_at = now() - interval '1 minute', ends_at = now() + interval '1 hour' WHERE id = $1`, [id])
  const stale = await fetch(`${H}/api/hunts/${g.code}?since=${(await efua.look()).json.version}&state=soon`, { headers: { 'x-group-member': efua.token } }).then(x => x.json())
  check(stale.state === 'on', 'an open page learns it has started though nothing else changed')
  r = await efua.look()
  check(r.json.treasures.length === 4 && r.json.treasures.every(t => t.hint && !t.found && t.x >= 0 && t.x <= 100) && r.json.across === 70, `once it's on: hints and a drawing, about ${r.json.across} metres across`)
  check((await kwame.act({ do: 'word', word: word(0) })).status === 409, 'no yes to the safety lines, no find')
  check((await efua.act({ do: 'team', team: two })).status === 409 && (await ama.act({ do: 'team', team: two })).status === 200, 'teams stay as they are once it starts; someone in none can still join')
  const before = Date.now()
  r = await efua.act({ do: 'word', word: ` ${word(0).toLowerCase().replace(' ', '-')}. ` })
  const mine = r.json?.view?.teams[0].finds
  check(r.status === 200 && r.json.found === 'huntaa' && mine.length === 1 && Math.abs(Date.parse(mine[0].at) - before) < 5000, 'a card\'s word, however typed, is a find at the server\'s time')
  check(r.json.view.treasures.find(t => t.id === 'huntaa').found?.name === NAMES[0] && r.json.view.treasures.filter(t => t.found).length === 1, 'its story opens, and no other')
  r = await yaa.look()
  check(r.json.teams[0].finds.length === 1 && r.json.treasures.every(t => !t.found), 'the other team sees the flag go up, not what it was')
  r = await efua.act({ do: 'word', word: word(1) })
  check(r.status === 409 && /^Your next find counts from \d\d:\d\d/.test(r.json?.statusMessage ?? ''), 'a second find at once waits')
  const wrongWhileWaiting = await efua.act({ do: 'word', word: 'NOTHING 22' })
  check(wrongWhileWaiting.json?.statusMessage === r.json?.statusMessage, 'while waiting, a right word and a wrong one are answered alike')
  await q(`UPDATE hunt_find SET found_at = found_at - interval '11 minutes' WHERE hunt_id = $1`, [id])
  await kwame.act({ do: 'ready', yes: 4 })
  const pair = await Promise.all([efua.act({ do: 'word', word: word(1) }), kwame.act({ do: 'word', word: word(2) })])
  check(pair.map(x => x.status).sort().join() === '200,409', `two phones of one team at the same moment: one find (${pair.map(x => x.status).join(' ')})`)
  await q(`UPDATE hunt_find SET found_at = found_at - interval '11 minutes' WHERE hunt_id = $1`, [id])
  check((await efua.act({ do: 'word', word: word(0) })).status === 409, 'the same card twice is one find')
  const tries = []
  // A 0 is on no card (digits 2 to 9), so none of these can be right by chance (#1020)
  for (let i = 0; i < 7; i++) tries.push((await yaa.act({ do: 'word', word: `YAM ${i}0` })).status)
  check(tries.slice(0, 5).every(s => s === 422) && tries.at(-1) === 429, `guessing is stopped (${tries.join(' ')})`)
  r = await yaa.act({ do: 'word', word: word(3) })
  check(r.status === 429 && !(await q('SELECT 1 FROM hunt_find WHERE team_id = $1', [two])).length, `a right word while the team waits for guessing counts for nothing (${r.status})`)

  // Leaving, the end, calling off
  const token = efua.token
  r = await fetch(`${H}/api/groups/${g.code}/act`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-group-member': token }, body: JSON.stringify({ do: 'leave' }) })
  r = await kwame.look()
  check(r.json.teams[0].people.length === 1 && r.json.teams[0].finds.length === 2 && !(await q('SELECT 1 FROM hunt_find WHERE hunt_id = $1 AND member_id = $2', [id, efua.id])).length, 'someone who leaves is out of the team, and the team keeps its finds')
  const [member] = await q('SELECT phone FROM group_member WHERE id = $1', [kwame.id])
  const copy = await withTwoStep(db, adminEmails.split(',')[0].trim(), () => admin('POST', '/api/admin/guests/export', { q: member.phone }))
  check(copy.status === 200 && JSON.stringify(copy.json).includes('The Lost Goats'), `a guest's own copy of their data says which team they were in (${copy.status})`)
  await q(`UPDATE hunt SET ends_at = now() - interval '1 second' WHERE id = $1`, [id])
  r = await yaa.look()
  check(r.json.state === 'over' && r.json.marshals.length === 0 && !r.json.crossing && !r.json.keepAway && r.json.treasures.every(t => t.found?.story), 'over: every story opens to everyone, and the marshals are gone, the one at the crossing too')
  check((await kwame.act({ do: 'word', word: word(3) })).status === 409, 'a word after the end counts for nothing')
  check((await admin('POST', `/api/admin/hunts/${id}/stop`, { reason: 'Too late to stop it' })).status === 409, 'one that is over can\'t be called off')
  r = await admin('POST', '/api/admin/hunts/check', ask())
  check(r.json?.blockers?.length === 0, `a plan whose hunt is over can have another (${r.json?.blockers?.join(' | ')})`)
  const r2 = await admin('POST', '/api/admin/hunts', ask({ plan: stranger.code, teams: 2 }))
  made.hunts.push(r2.json?.id)
  check((await admin('POST', `/api/admin/hunts/${r2.json?.id}/stop`, { reason: 'Rain is coming: meet at the gate' })).status === 200, 'one that hasn\'t started can be')
  r = await stranger.people[0].look()
  check(r.json?.state === 'off' && r.json.stoppedReason === 'Rain is coming: meet at the gate' && r.json.treasures.length === 0, 'its players read why')
  check((await admin('POST', '/api/admin/hunts', ask({ plan: stranger.code }))).status === 200, 'and the plan can have another')

  // Forgotten with the plan, by the nightly job
  await q('UPDATE group_plan SET on_date = current_date - 90, ends_on = current_date - 90 WHERE id = $1', [g.id])
  const boss = new PgBoss({ connectionString: url, supervise: false, schedule: false })
  await boss.start()
  await runJob(db, boss, 'groups.forget')
  await boss.stop({ graceful: false })
  const [gone] = await q(`SELECT marshals::text AS m, crossing_marshal AS c, keep_away AS k, (SELECT count(*)::int FROM hunt_player p WHERE p.hunt_id = h.id) AS players, (SELECT string_agg(name, ',' ORDER BY idx) FROM hunt_team t WHERE t.hunt_id = h.id) AS teams FROM hunt h WHERE id = $1`, [id])
  check(gone.m === '[]' && gone.c === null && gone.k === null && gone.players === 0 && gone.teams === 'Team 1,Team 2', `a forgotten plan's hunt keeps no name or number (${JSON.stringify(gone)})`)

  // Settings (System → Planner)
  r = await admin('GET', '/api/admin/rules/hunts')
  check(r.status === 200 && JSON.stringify(r.json.settings).includes('"waitMinutes":10'), 'its rules are in System → Planner')

  // What went out, and what was logged
  const all = seen.join('\n')
  const leaked = [...Object.values(cards), ...Object.values(cards).map(w => w.replace(' ', '')), '6.2183', '6.2185', '0.0872', '0.0874', 'byWater'].filter(w => all.includes(w))
  check(seen.length > 30 && all.includes('Hint for huntaa') && !leaked.length, `nothing a player was sent holds a word or a coordinate (${seen.length} answers${leaked.length ? `: ${leaked.join(', ')}` : ''})`)
  if (process.env.SERVER_LOG && existsSync(process.env.SERVER_LOG)) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    check(!/\+23324777000[12]/.test(log) && !Object.values(cards).some(w => log.includes(w)) && !g.people.some(p => log.includes(p.phone)), 'no number and no word in the server log')
  }

  if (process.env.KEEP_HUNT) {
    const k = await group(['Efua', 'Kwame', 'Yaa', 'Kojo'], day)
    const made2 = await admin('POST', '/api/admin/hunts', ask({ plan: k.code, title: 'Garden hunt' }))
    const v = (await k.people[0].look()).json
    for (const [i, p] of k.people.entries()) await p.act({ do: 'team', team: v.teams[i % 2].id })
    made.groups = made.groups.filter(x => x !== k.id)
    writeFileSync('.hunt-page', `/hunt/${k.code}`)
    // For scripts/hunt-flow-check.mjs, which plays it: two members' tokens and the hunt
    writeFileSync('.hunt-keep', JSON.stringify({ code: k.code, id: made2.json.id, tokens: k.people.map(p => p.token) }))
  }
}
catch (e) {
  check(false, `the check ran to its end: ${e.stack ?? e}`)
}
finally {
  if (made.groups.length) await q('DELETE FROM group_plan WHERE id = ANY($1)', [made.groups])
  if (made.product && !process.env.KEEP_HUNT) await q('DELETE FROM product WHERE id = $1', [made.product])
  await db.end()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nGo hunts behave')
process.exit(failures.length ? 1 : 0)
