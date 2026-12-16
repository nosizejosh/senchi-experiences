#!/usr/bin/env node
/**
 * Shared trip plans (#99, D160, D161), against a running server, its
 * database and a stand-in Arkesel on NUXT_SMS_API_BASE:
 *
 * - starting a plan needs the SMS code for a Ghana mobile: a wrong code and a
 *   used code are refused; a number the outbox holds gets no code and can't
 *   join; a number outside Ghana joins without one (D161);
 * - anyone with the link reads the plan, with first names and never a phone;
 * - members vote, comment and suggest; organiser moves are refused to them
 *   (403), every move without a token is 401;
 * - organisers ask (one open question a stop), settle (the plan changes and
 *   voting closes), add a suggestion, take back a comment, make an organiser,
 *   and replace the plan only from the revision they started on (409 after);
 * - `?since=` answers { same } when nothing changed; a member who leaves is
 *   forgotten, their token stops working and their votes stop counting; a
 *   plan whose organisers have all left makes the next joiner one;
 * - the text names the occasion from the database, never words from the
 *   request; a number outside Ghana can't take over a member while the
 *   code is on; "00233…" is a Ghana number;
 * - the nightly job forgets everyone 60 days after the trip;
 * - no phone number in any answer or in the server log (SERVER_LOG).
 *
 * - a surprise (#134, D180): organisers only; the plan locked to anyone
 *   without a token; the guest of honour's link before and on the day,
 *   sealed stops with no names, a clue, opening one and all early; their
 *   number refused; turning it off.
 *
 * Writes a second group's page address, and two surprises' group pages and
 * links (on the day, and a month ahead), to .group-page for the axe and Lighthouse steps; removes them at the end
 * unless KEEP_GROUP=1.
 *
 * Usage: SERVER_LOG=server.log node scripts/group-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL and the catalogue seeds; the server needs
 * NUXT_SMS_PROVIDER=arkesel, NUXT_SMS_API_KEY, NUXT_SMS_SENDER_ID,
 * NUXT_SMS_API_BASE=http://localhost:4011, +233240000099 on
 * NUXT_MESSAGES_ALLOWLIST, and NUXT_GROUP_JOIN_CODE unset or true.
 * Refuses to run when NODE_ENV=production.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SMS_API_BASE: smsBase, NUXT_SMS_API_KEY: smsKey } = process.env
if (!url || !smsBase?.startsWith('http://localhost:') || !smsKey) {
  console.error('Set NUXT_DATABASE_URL, NUXT_SMS_API_BASE=http://localhost:4011 and NUXT_SMS_API_KEY (here and on the server)')
  process.exit(2)
}

const failures = []
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}
const PHONES = ['0240000099', '233240000099', '+447700900123', '447700900123', '0240000098', '233240000098']
const noPhone = (text) => !PHONES.some(p => text.includes(p))

const sms = []
const arkesel = createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', () => {
    res.writeHead(req.headers['api-key'] === smsKey ? 200 : 401, { 'content-type': 'application/json' })
    if (req.headers['api-key'] !== smsKey) return res.end(JSON.stringify({ status: 'error', message: 'Invalid API key' }))
    sms.push(JSON.parse(body))
    res.end(JSON.stringify({ status: 'success', data: [{ id: `ark-${sms.length}` }] }))
  })
})
await new Promise(r => arkesel.listen(Number(new URL(smsBase).port), r))

async function call(method, path, body, token) {
  const res = await fetch(H + path, { method, headers: { 'content-type': 'application/json', ...(token ? { 'x-group-member': token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  }
  catch { /* not JSON */ }
  return { status: res.status, json, text }
}
const lastCode = () => (sms.at(-1)?.message.match(/^(\d{6}) /) ?? [])[1]
const act = (code, token, body) => call('POST', `/api/groups/${code}/act`, body, token)

const started = new Date()
const db = new pg.Client({ connectionString: url })
await db.connect()
let groupCode = null
let pageCode = null
let surpriseGroup = null
let surprisePage = null
let surpriseLater = null
try {
  // A plan the planner could make: the lake day-out's published stops, a month ahead, for 6
  const exp = (await call('GET', '/api/experiences')).json
  const day = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
  const theme = (await call('GET', '/api/themes/lake-day-out')).json
  // The occasion's own stops may be shared whether or not they're on sale yet (D41)
  const stops = theme.bundle.slice(0, 3).map(b => ({ product: b.product, label: b.label }))
  check(stops.length >= 2, `the lake day-out has stops to share (${stops.length})`)
  const plan = { theme: 'lake-day-out', name: 'Kojo\'s 30th', date: day, guests: 6, stops }
  // Something on sale to suggest: an experience, meal or day pass not in the plan, else a stay
  const extra = exp.find(e => !stops.some(s => s.product === e.slug) && e.kind !== 'stay_night') ?? exp.find(e => !stops.some(s => s.product === e.slug))
  check(!!extra, `something on sale to suggest (${extra?.slug})`)

  console.log('== starting a plan needs the SMS code (D161)')
  let r = await call('POST', '/api/groups/codes', { phone: '024 000 0099', name: 'Visit http://x.example' })
  check(r.status === 400 && !sms.length, `a code with no occasion or group is refused, and nothing is texted (${r.status})`)
  r = await call('POST', '/api/groups/codes', { phone: '00233 24 000 0099', theme: 'lake-day-out', name: 'Visit http://x.example' })
  check(r.status === 200 && r.json?.sent === true, `a code is texted to an allowlisted Ghana mobile written 00233… (${r.status} ${r.text.slice(0, 80)})`)
  const smsCode = lastCode()
  check(/^\d{6}$/.test(smsCode ?? '') && sms.at(-1)?.recipients?.[0] === '233240000099', 'the text carries a 6-digit code, to that number')
  check(sms.at(-1)?.message === `${smsCode} is your code to plan a Lake day-out together. It works for 10 minutes.` && !sms.at(-1).message.includes('http'), `the words are the site's, not the request's: "${sms.at(-1)?.message}"`)
  r = await call('POST', '/api/groups', { plan, firstName: 'Ama', phone: '024 000 0099', code: smsCode === '000000' ? '111111' : '000000' })
  check(r.status === 403, `a wrong code is refused (${r.status})`)
  r = await call('POST', '/api/groups', { plan, firstName: 'Ama', phone: '024 000 0099' })
  check(r.status === 403, `no code is refused while the switch is on (${r.status})`)
  r = await call('POST', '/api/groups', { plan: { ...plan, stops: [{ product: 'not-a-product', label: 'x' }] }, firstName: 'Ama', phone: '024 000 0099', code: smsCode })
  check(r.status >= 400 && r.status < 500, `a plan the quote engine refuses is never stored (${r.status})`)
  r = await call('POST', '/api/groups/codes', { phone: '024 000 0099', theme: 'lake-day-out' })
  const code2 = lastCode()
  r = await call('POST', '/api/groups', { plan, firstName: 'Ama', phone: '024 000 0099', code: code2 })
  check(r.status === 201 && /^[a-hjkmnp-z2-9]{12}$/.test(r.json?.code ?? '') && r.json?.token?.length >= 40, `the right code shares the plan (${r.status})`)
  groupCode = r.json.code
  const ama = r.json.token
  r = await call('POST', `/api/groups/${groupCode}/join`, { firstName: 'Ama', phone: '024 000 0099', code: code2 })
  check(r.status === 403, `a used code doesn't work twice (${r.status})`)

  console.log('== reading needs only the link; first names, never phones')
  r = await call('GET', `/api/groups/${groupCode}`)
  check(r.status === 200 && r.json.me === null && r.json.members.length === 1 && r.json.members[0].firstName === 'Ama' && r.json.members[0].organiser, 'a reader sees the plan, one organiser, no "me"')
  check(r.json.stops.length === stops.length && r.json.stops.every(s => /^\d{2}:\d{2}$/.test(s.time)), 'every stop has a time from the layout')
  check(noPhone(r.text), 'no phone number in the plan')
  const v1 = r.json.version
  r = await call('GET', `/api/groups/${groupCode}?since=${v1}`)
  check(r.status === 200 && r.json?.same === true, 'nothing changed: { same: true }')
  r = await call('GET', '/api/groups/abcdefghjkmn')
  check(r.status === 404, `an unknown code is 404 (${r.status})`)
  r = await call('GET', `/g/${groupCode}`)
  check(r.status === 200 && r.text.includes('Join to vote and comment') && r.text.includes('noindex') && noPhone(r.text), 'the page is server-rendered, not indexed, with no phone')

  console.log('== joining')
  r = await call('POST', '/api/groups/codes', { phone: '024 000 0098', group: groupCode })
  check(r.status === 200 && r.json?.sent === false && r.json.why === 'held', `a number the outbox holds gets no code (${r.text.slice(0, 60)})`)
  r = await call('POST', `/api/groups/${groupCode}/join`, { firstName: 'Esi', phone: '024 000 0098' })
  check(r.status === 403, `so it can't join without one (${r.status})`)
  r = await call('POST', `/api/groups/${groupCode}/join`, { firstName: 'Kwame', phone: '+44 7700 900123' })
  check(r.status === 200 && r.json?.token, `a number outside Ghana joins without a code (${r.status})`)
  const kwame = r.json.token
  r = await call('POST', `/api/groups/${groupCode}/join`, { firstName: 'K2', phone: 'not a number' })
  check(r.status === 400, `a bad number is 400 (${r.status})`)
  r = await call('GET', `/api/groups/${groupCode}`, undefined, kwame)
  check(r.json.me?.firstName === 'Kwame' && r.json.me.organiser === false && noPhone(r.text), 'with the token, "me" is Kwame, a member, and still no phones')
  r = await call('POST', `/api/groups/${groupCode}/join`, { firstName: 'Not Kwame', phone: '+44 7700 900123' })
  check(r.status === 409, `with the code on, someone else typing Kwame's number can't take his place (${r.status})`)

  console.log('== who may do what')
  r = await act(groupCode, undefined, { do: 'vote', question: '00000000-0000-7000-8000-000000000000', option: 'either' })
  check(r.status === 401, `no token: 401 (${r.status})`)
  const cruise = stops[1].product
  r = await act(groupCode, kwame, { do: 'ask', stop: cruise, kind: 'time', times: ['10:00', '14:00'] })
  check(r.status === 403, `a member can't ask (${r.status})`)
  r = await act(groupCode, ama, { do: 'ask', stop: cruise, kind: 'time', times: ['10:00'] })
  check(r.status === 400, `one time isn't a question (${r.status})`)
  r = await act(groupCode, ama, { do: 'ask', stop: cruise, kind: 'time', times: ['14:00', '10:00'] })
  check(r.status === 200 && r.json?.ok, `an organiser asks: which time (${r.status})`)
  r = await act(groupCode, ama, { do: 'ask', stop: cruise, kind: 'keep' })
  check(r.status === 409, `one open question a stop (${r.status})`)
  let view = (await call('GET', `/api/groups/${groupCode}`, undefined, kwame)).json
  const q = view.questions[0]
  check(q?.open && q.options.map(o => o.id).join() === 't1000,t1400' && q.mine === null, 'the question is open with 10:00 and 14:00')

  console.log('== votes, comments, suggestions')
  r = await act(groupCode, kwame, { do: 'vote', question: q.id, option: 't1400' })
  check(r.status === 200, `Kwame votes 14:00 (${r.status})`)
  r = await act(groupCode, kwame, { do: 'vote', question: q.id, option: 'nope' })
  check(r.status === 400, `not an option: 400 (${r.status})`)
  r = await act(groupCode, ama, { do: 'vote', question: q.id, option: 'either' })
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, kwame)).json
  check(view.questions[0].leading === 't1400' && view.questions[0].mine === 't1400' && view.questions[0].either.length === 1, 'the count: 14:00 leads, Kwame\'s vote shows, one "either"')
  r = await act(groupCode, kwame, { do: 'comment', target: `stop:${cruise}`, body: 'Later please, I finish work late Friday' })
  check(r.status === 200, `Kwame comments on the cruise (${r.status})`)
  r = await act(groupCode, kwame, { do: 'comment', target: `stop:${cruise}`, body: 'x'.repeat(501) })
  check(r.status === 400, `501 characters is too long (${r.status})`)
  r = await act(groupCode, kwame, { do: 'comment', target: 'stop:not-in-plan', body: 'hi' })
  check(r.status === 400, `a comment on a stop not in the plan is refused (${r.status})`)
  view = (await call('GET', `/api/groups/${groupCode}`)).json
  const c = view.comments.find(x => x.firstName === 'Kwame')
  check(!!c, 'a reader sees the comment under Kwame\'s first name')
  r = await act(groupCode, ama, { do: 'uncomment', comment: c.id })
  check(r.status === 200 && !(await call('GET', `/api/groups/${groupCode}`)).json.comments.length, `an organiser takes it back (${r.status})`)
  if (extra) {
    r = await act(groupCode, kwame, { do: 'suggest', product: extra.slug })
    check(r.status === 200, `Kwame suggests ${extra.slug} (${r.status})`)
    r = await act(groupCode, kwame, { do: 'suggest', product: extra.slug })
    check(r.status === 409, `the same suggestion twice: 409 (${r.status})`)
    const sg = (await call('GET', `/api/groups/${groupCode}`)).json.suggestions[0]
    r = await act(groupCode, kwame, { do: 'decide', suggestion: sg.id, add: true })
    check(r.status === 403, `a member can't add it (${r.status})`)
    r = await act(groupCode, ama, { do: 'decide', suggestion: sg.id, add: true })
    view = (await call('GET', `/api/groups/${groupCode}`)).json
    check(r.status === 200 && view.plan.stops.some(s => s.product === extra.slug) && !view.suggestions.length, `an organiser adds it to the plan (${r.status})`)
  }

  console.log('== settling, and changing the plan')
  const before = (await call('GET', `/api/groups/${groupCode}`)).json
  r = await act(groupCode, ama, { do: 'settle', question: q.id, option: 't1400' })
  view = (await call('GET', `/api/groups/${groupCode}`)).json
  check(r.status === 200 && view.plan.stops.find(s => s.product === cruise)?.at === '14:00' && view.questions[0].settledOption === 't1400' && !view.questions[0].open, `settling sets the cruise to 14:00 and closes the vote (${r.status})`)
  check(view.stops.find(s => s.product === cruise)?.time === '14:00', 'the laid-out day shows it at 14:00')
  r = await act(groupCode, kwame, { do: 'vote', question: q.id, option: 't1000' })
  check(r.status === 409, `voting after it's settled: 409 (${r.status})`)
  r = await act(groupCode, ama, { do: 'plan', version: before.planRev, plan: { ...view.plan, guests: 8 } })
  check(r.status === 409, `replacing the plan from an old revision: 409 (${r.status})`)
  r = await act(groupCode, ama, { do: 'plan', version: view.planRev, plan: { ...view.plan, guests: 8 } })
  view = (await call('GET', `/api/groups/${groupCode}`)).json
  check(r.status === 200 && view.guests === 8, `from the current revision it's saved: 8 people (${r.status})`)
  r = await act(groupCode, ama, { do: 'plan', version: view.planRev, plan: { ...view.plan, theme: 'funeral-weekend' } })
  check(r.status === 400 && r.json?.statusMessage === 'A group plan keeps its occasion.', `a plan can't change its occasion (${r.status} ${r.json?.statusMessage})`)

  console.log('== organisers and leaving')
  const kwameId = view.members.find(m => m.firstName === 'Kwame').id
  r = await act(groupCode, ama, { do: 'organiser', member: kwameId })
  r = await act(groupCode, kwame, { do: 'ask', stop: stops[0].product, kind: 'keep' })
  check(r.status === 200, `Kwame, made an organiser, can ask (${r.status})`)
  r = await act(groupCode, kwame, { do: 'leave' })
  check(r.status === 200, `Kwame leaves (${r.status})`)
  r = await act(groupCode, kwame, { do: 'vote', question: q.id, option: 'either' })
  check(r.status === 401, `his token stops working (${r.status})`)
  const row = (await db.query('SELECT first_name, phone, token_hash FROM group_member WHERE id = $1', [kwameId])).rows[0]
  check(row.first_name === 'Guest' && row.phone === null && row.token_hash === null, 'his name and number are forgotten')
  view = (await call('GET', `/api/groups/${groupCode}`)).json
  check(view.questions.every(x => x.options.every(o => !o.voters.includes(kwameId))), 'his votes no longer count')
  r = await act(groupCode, ama, { do: 'leave' })
  r = await call('POST', `/api/groups/${groupCode}/join`, { firstName: 'Abena', phone: '+44 7700 900124' })
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, r.json?.token)).json
  check(view.me?.firstName === 'Abena' && view.me.organiser && view.members.length === 1, 'every organiser gone: the next to join organises')

  console.log('== a surprise (#134, D180)')
  r = await call('POST', '/api/groups', { plan, firstName: 'Efua', phone: '+44 7700 900210' })
  surpriseGroup = r.json?.code
  const efua = r.json?.token
  const yaw = (await call('POST', `/api/groups/${surpriseGroup}/join`, { firstName: 'Yaw', phone: '+44 7700 900211' })).json?.token
  r = await act(surpriseGroup, yaw, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.' })
  check(r.status === 403, `only organisers make it a surprise (${r.status})`)
  r = await act(surpriseGroup, efua, { do: 'surprise', on: true, forName: 'Kojo', tease: 'x'.repeat(121) })
  check(r.status === 400, `a teaser over 120 characters is refused (${r.status})`)
  r = await act(surpriseGroup, efua, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.', wear: 'Dress for the water', phone: '+44 7700 900211' })
  check(r.status === 409, `a guest of honour's number already in the plan is refused (${r.status})`)
  r = await act(surpriseGroup, efua, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.', wear: 'Dress for the water', phone: '+44 7700 900212' })
  check(r.status === 200, `an organiser makes it a surprise (${r.status})`)
  r = await call('GET', `/api/groups/${surpriseGroup}`)
  check(r.status === 200 && r.json.locked === true && r.json.stops.length === 0 && r.json.members.length === 0 && r.json.name === null && r.json.date === '' && !r.text.includes('Kojo') && !r.text.includes('Keep Saturday'), 'without a token the plan shows nothing: no stops, people, name, date or teaser')
  r = await call('GET', `/g/${surpriseGroup}`)
  check(r.status === 200 && r.text.includes('Join to see the plan') && !r.text.includes('Kojo') && !r.text.includes(plan.name), 'the page says join to see it, and names nobody')
  let sv = (await call('GET', `/api/groups/${surpriseGroup}`, undefined, efua)).json
  const link = sv.surprise?.link
  check(sv.surprise?.hasPhone === true && sv.locked === false && sv.stops.length === stops.length && sv.surprise?.forName === 'Kojo' && /^[a-hjkmnp-z2-9]{12}$/.test(link ?? '') && link !== surpriseGroup, 'an organiser sees the plan, the surprise and the guest of honour\'s own link')
  check((await call('GET', `/api/groups/${surpriseGroup}`, undefined, yaw)).json.surprise?.link === null, 'a member sees the surprise but not the link')
  r = await call('POST', `/api/groups/${surpriseGroup}/join`, { firstName: 'Kojo', phone: '+44 7700 900212' })
  check(r.status === 403 && r.json?.statusMessage === 'That code didn\'t work. Check the text, or ask for a new code.', `the guest of honour's number can't join, told only what a wrong code is told (${r.status} ${r.json?.statusMessage})`)
  const codesBefore = (await db.query('SELECT count(*)::int AS n FROM group_join_code')).rows[0].n
  r = await call('POST', '/api/groups/codes', { phone: '+44 7700 900212', group: surpriseGroup })
  const codesAfter = (await db.query('SELECT count(*)::int AS n FROM group_join_code')).rows[0].n
  check(r.status === 200 && r.json?.sent === true && codesAfter === codesBefore, `asking for a code with that number looks sent, and none is made (${r.status} ${r.text.slice(0, 60)}, codes ${codesBefore} → ${codesAfter})`)
  r = await call('GET', `/api/surprise/${link}`)
  check(r.status === 200 && r.json.tease === 'Keep Saturday free.' && r.json.wear === 'Dress for the water' && r.json.date === day && r.json.onTheDay === false && r.json.stops.length === 0, 'before the day the link shows the teaser and the date, and no stops')
  check(!r.text.includes(plan.name) && !r.text.includes('Efua') && !r.text.includes('Yaw') && !r.text.includes(surpriseGroup) && !/Pesewas/.test(r.text), 'no plan name, names, group link or prices')
  r = await call('GET', `/s/${link}`)
  check(r.status === 200 && r.text.includes('Keep Saturday free.') && r.text.includes('noindex'), 'the guest of honour\'s page is server-rendered, not indexed')
  // On the day: the trip moved to today, all at once with no time set, so every stop is sealed until an organiser opens it
  await db.query("UPDATE group_plan SET plan = jsonb_set(plan, '{date}', to_jsonb(current_date::text)) WHERE code = $1", [surpriseGroup])
  await act(surpriseGroup, efua, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.', reveal: 'all' })
  r = await act(surpriseGroup, efua, { do: 'clue', stop: cruise, clue: 'Bring sunglasses' })
  check(r.status === 200, `an organiser sets a clue (${r.status})`)
  r = await call('GET', `/api/surprise/${link}`)
  const sealed = r.json?.stops ?? []
  check(r.json?.onTheDay === true && sealed.length === stops.length && sealed.every(x => x.open === false && !('label' in x)) && sealed.some(x => x.clue === 'Bring sunglasses'), 'on the day every stop is sealed, with no label, and the clue shows')
  check(!stops.some(x => r.text.includes(x.label)), 'no stop\'s name in the answer while sealed')
  r = await act(surpriseGroup, efua, { do: 'open', stop: cruise })
  sv = (await call('GET', `/api/surprise/${link}`)).json
  check(sv.stops.filter(x => x.open).length === 1 && sv.stops.find(x => x.open)?.label === stops[1].label, 'an organiser opens one stop early: only that one shows')
  await act(surpriseGroup, efua, { do: 'open', stop: 'all' })
  check((await call('GET', `/api/surprise/${link}`)).json.stops.every(x => x.open), 'Open it all now opens every stop')
  r = await act(surpriseGroup, efua, { do: 'surprise', on: false })
  check(r.status === 200 && (await call('GET', `/api/surprise/${link}`)).status === 404 && (await call('GET', `/api/groups/${surpriseGroup}`)).json.locked === false, 'turned off: the link is gone and the plan reads as before')
  check((await call('POST', `/api/groups/${surpriseGroup}/join`, { firstName: 'Kojo', phone: '+44 7700 900212' })).status === 200, 'turned off: their number is forgotten and can join')

  console.log('== forgetting 60 days after the trip')
  const nightly = new PgBoss({ connectionString: url })
  nightly.on('error', () => {})
  await nightly.start()
  await db.query("UPDATE group_plan SET ends_on = current_date - 61 WHERE code = $1", [groupCode])
  await nightly.send('groups.forget', {})
  let gone = false
  for (let i = 0; i < 30 && !gone; i++) {
    await new Promise(res => setTimeout(res, 1000))
    gone = (await db.query('SELECT forgotten_at FROM group_plan WHERE code = $1', [groupCode])).rows[0]?.forgotten_at != null
  }
  await nightly.stop({ graceful: false })
  const left = (await db.query("SELECT count(*)::int AS n FROM group_member m JOIN group_plan g ON g.id = m.group_id WHERE g.code = $1 AND (m.first_name <> 'Guest' OR m.phone IS NOT NULL OR m.token_hash IS NOT NULL)", [groupCode])).rows[0].n
  const said = (await db.query("SELECT count(*)::int AS n FROM group_comment c JOIN group_plan g ON g.id = c.group_id WHERE g.code = $1 AND c.body <> ''", [groupCode])).rows[0].n
  check(gone && left === 0 && said === 0, `the nightly job forgot everyone and every comment (forgotten ${gone}, names or numbers left ${left}, comments left ${said})`)
  r = await call('GET', `/api/groups/${groupCode}`)
  check(r.status === 404, `a forgotten plan's link is 404 (${r.status})`)
  const codes = (await db.query('SELECT phone_hash, code_hash FROM group_join_code')).rows
  check(codes.every(x => /^[0-9a-f]{64}$/.test(x.phone_hash) && /^[0-9a-f]{64}$/.test(x.code_hash)), 'codes are kept as hashes only')

  // A plan for the axe and Lighthouse steps, with a question, votes and a comment on it (a number outside Ghana needs no code)
  r = await call('POST', '/api/groups', { plan, firstName: 'Ama', phone: '+44 7700 900200' })
  pageCode = r.json?.code
  const org = r.json?.token
  await act(pageCode, org, { do: 'ask', stop: cruise, kind: 'time', times: ['10:00', '14:00'] })
  const pq = (await call('GET', `/api/groups/${pageCode}`)).json.questions[0]
  const friend = (await call('POST', `/api/groups/${pageCode}/join`, { firstName: 'Kojo', phone: '+44 7700 900201' })).json?.token
  await act(pageCode, friend, { do: 'vote', question: pq.id, option: 't1400' })
  await act(pageCode, friend, { do: 'comment', target: `question:${pq.id}`, body: 'Later please' })
  check(r.status === 201 && (await call('GET', `/g/${pageCode}`)).status === 200, 'a plan for the page checks')
  // A surprise's page for the same steps (#134): its link on its first day, one stop opened
  r = await call('POST', '/api/groups', { plan: { ...plan, date: new Date().toISOString().slice(0, 10) }, firstName: 'Efua', phone: '+44 7700 900220' })
  surprisePage = r.json?.code
  await act(surprisePage, r.json?.token, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.', wear: 'Dress for the water', reveal: 'all' })
  await act(surprisePage, r.json?.token, { do: 'clue', stop: cruise, clue: 'Bring sunglasses' })
  await act(surprisePage, r.json?.token, { do: 'open', stop: stops[0].product })
  const sLink = (await call('GET', `/api/groups/${surprisePage}`, undefined, r.json?.token)).json?.surprise?.link
  check((await call('GET', `/s/${sLink}`)).status === 200, 'a surprise for the page checks')
  // and one a month ahead: its locked group page and the countdown before the day
  r = await call('POST', '/api/groups', { plan, firstName: 'Efua', phone: '+44 7700 900221' })
  surpriseLater = r.json?.code
  await act(surpriseLater, r.json?.token, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.', wear: 'Dress for the water' })
  const laterLink = (await call('GET', `/api/groups/${surpriseLater}`, undefined, r.json?.token)).json?.surprise?.link
  check((await call('GET', `/s/${laterLink}`)).text.includes('Come back on the day'), 'a surprise before the day for the page checks')
  writeFileSync('.group-page', `/g/${pageCode} /s/${sLink} /g/${surpriseLater} /s/${laterLink}\n`)

  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, 'utf8')
    const tag = createHash('sha256').update(`group-log:${groupCode}`).digest('hex').slice(0, 8)
    check(!['447700900123', '0240000099', '233240000099'].some(p => log.includes(p)) && log.includes(`[groups] new group ${tag}`) && !log.split('\n').some(l => l.includes('[groups]') && l.includes(groupCode)), 'the server log has no phone, and its group lines a tag, not the code')
  }
}
finally {
  // The check's own groups only; the page's group stays for axe and Lighthouse with KEEP_GROUP=1
  if (groupCode) await db.query('DELETE FROM group_plan WHERE code = $1', [groupCode])
  if (surpriseGroup) await db.query('DELETE FROM group_plan WHERE code = $1', [surpriseGroup])
  if (pageCode && process.env.KEEP_GROUP !== '1') await db.query('DELETE FROM group_plan WHERE code = $1', [pageCode])
  if (process.env.KEEP_GROUP !== '1') await db.query('DELETE FROM group_plan WHERE code = ANY($1)', [[surprisePage, surpriseLater].filter(Boolean)])
  await db.query('DELETE FROM group_join_code WHERE created_at >= $1', [started])
  await db.end()
  arkesel.close()
}

if (failures.length) {
  console.error(`\n${failures.length} group check(s) failed`)
  process.exit(1)
}
console.log('\nAll group checks passed')
