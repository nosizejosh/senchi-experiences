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
 * - leaving empties the member's own comments at once (D260);
 * - `?since=` answers { same } when nothing changed; a member who leaves is
 *   forgotten, their token stops working and their votes stop counting; a
 *   plan whose organisers have all left makes the next joiner one;
 * - the text names the occasion from the database, never words from the
 *   request; a number outside Ghana can't take over a member while the
 *   code is on; "00233…" is a Ghana number;
 * - a plan takes as many people as System → Groups and split payment allows
 *   (#748), and no more;
 * - who's coming (#100, D176): members put themselves on, add someone by
 *   name, skip stops (never a stay) and leave a note members alone read;
 *   only the person, whoever added them or an organiser changes them; the
 *   group size and each stop's count follow on the server, the parts add up
 *   to the total, the planner can't go below the list, and a stop nobody
 *   would go to is refused; leaving takes a member off the list;
 * - wishes for the host (#868, D377) go with the plan: members read them and a reader
 *   doesn't, organisers alone change them, saving the plan leaves them unless it sends its own,
 *   and a member who leaves takes theirs;
 * - an organiser's Remind the provider refuses says it didn't go, isn't kept
 *   for the gap, and goes when tried again (#928, D399);
 * - the site's own reminder the provider keeps refusing says nothing beside
 *   the payer while it is tried again, and "I can't reach them" once its six
 *   hours of tries are over; one that then goes says "Reminded" (#1004, D421);
 * - the nightly job forgets everyone 60 days after the trip, the list and the wishes too;
 * - no phone number in any answer or in the server log (SERVER_LOG).
 *
 * - the words under the link name the town its stops are in, its host's when
 *   none is on the map, and none otherwise (#1198);
 * - a surprise (#134, D180): organisers only; the plan locked to anyone
 *   without a token; the guest of honour's link before and on the day,
 *   sealed stops with no names, a clue, opening one and all early; their
 *   number refused; turning it off;
 * - ask to join (#1130, D428): someone without a member's key gets the day and
 *   the price, never a name, vote, comment or meeting point, from the API, the
 *   page or its link's preview; asking, letting in, not this time and taking
 *   out (#1065), a no that holds, one message for requests close together, and
 *   what is kept of them.
 *
 * Writes a second group's page address, and two surprises' group pages and
 * links (on the day, and a month ahead), to .group-page for the axe and Lighthouse steps; removes them at the end
 * unless KEEP_GROUP=1.
 *
 * Usage: SERVER_LOG=server.log node scripts/group-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, the catalogue seeds and the super-admin's sign-in
 * (NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD); the server needs
 * NUXT_SMS_PROVIDER=arkesel, NUXT_SMS_API_KEY, NUXT_SMS_SENDER_ID,
 * NUXT_SMS_API_BASE=http://localhost:4011, +233240000099 on
 * NUXT_MESSAGES_ALLOWLIST, and NUXT_GROUP_JOIN_CODE unset or true. Chrome for
 * asking to join on a phone (CHROME_PATH); SHOTS=<folder> keeps its pictures.
 * Refuses to run when NODE_ENV=production.
 */
import { createHash, createHmac, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { person, runJob, waitFor, wakeWorker } from './lib/money-test.mjs'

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
/** The stand-in says no to reminders, as Arkesel does with no credit left (#928): its 4xx with a reason */
let refuseReminders = 0
/** …and to every text, counted: the site's own reminders too (#1004) */
let refuseTexts = null
const arkesel = createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', () => {
    if (refuseTexts != null || (refuseReminders && /asks you to pay/.test(body))) {
      if (refuseTexts != null) refuseTexts++
      else refuseReminders++
      res.writeHead(402, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ status: 'error', message: 'Insufficient balance' }))
    }
    res.writeHead(req.headers['api-key'] === smsKey ? 200 : 401, { 'content-type': 'application/json' })
    if (req.headers['api-key'] !== smsKey) return res.end(JSON.stringify({ status: 'error', message: 'Invalid API key' }))
    sms.push(JSON.parse(body))
    res.end(JSON.stringify({ status: 'success', data: [{ id: `ark-${sms.length}` }] }))
  })
})
await new Promise(r => arkesel.listen(Number(new URL(smsBase).port), r))

async function call(method, path, body, token, ip) {
  const res = await fetch(H + path, { method, headers: { 'content-type': 'application/json', ...(token ? { 'x-group-member': token } : {}), ...(ip ? { 'x-real-ip': ip } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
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
let splitGroup = null
const askGroups = []
let askPage = null
const PRICED_A = `test-group-check-a-${Math.random().toString(36).slice(2, 8)}`
const PRICED_B = `test-group-check-b-${Math.random().toString(36).slice(2, 8)}`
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
  r = await call('POST', '/api/groups', { plan, wishes: [{ at: '', text: 'Travelling with 2 children' }, { at: '', text: 'A cot, please' }, { at: '15:00', text: 'my card is 4111 1111 1111 1111' }], firstName: 'Ama', phone: '024 000 0099', code: code2 })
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
  check(Array.isArray(r.json.wishes) && !r.json.wishes.length && !r.text.includes('cot'), 'a reader isn\'t shown the group\'s wishes for the host (#868)')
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

  console.log('== wishes for the host (#868, D377)')
  const wishesOf = async token => (await call('GET', `/api/groups/${groupCode}`, undefined, token)).json
  const said2 = v => v.wishes.map(w => `${w.at}|${w.text}`).join(', ')
  view = await wishesOf(kwame)
  check(said2(view) === '|Travelling with 2 children, |A cot, please' && view.wishes.every(w => Object.keys(w).join() === 'at,text'), `the wishes went with the plan and outlived a save that didn't send any; a member reads them, never who wrote them, and the card number was left out (${said2(view)})`)
  r = await act(groupCode, undefined, { do: 'wishes', wishes: { remove: [{ at: '', text: 'A cot, please' }] } })
  check(r.status === 401, `changing them needs a token (${r.status})`)
  r = await act(groupCode, kwame, { do: 'wishes', wishes: { remove: [{ at: '', text: 'A cot, please' }] } })
  check(r.status === 403 && said2(await wishesOf(ama)) === said2(view), `and an organiser's (${r.status})`)
  const wasRev = view.planRev
  r = await act(groupCode, ama, { do: 'wishes', wishes: { add: [{ at: '15:00', text: 'A nap' }], remove: [{ at: '', text: 'Travelling with 2 children' }] } })
  view = await wishesOf(ama)
  check(r.status === 200 && said2(view) === '|A cot, please, 15:00|A nap' && view.planRev === wasRev, `an organiser changes them alone, and the plan stays at its revision (${r.status} ${said2(view)})`)
  r = await act(groupCode, ama, { do: 'wishes', wishes: { add: Array.from({ length: 8 }, (_, i) => ({ at: '', text: `${i} ${'long '.repeat(38)}` })) } })
  check(r.status === 400 && said2(await wishesOf(ama)) === said2(view), `more than the host's note holds is refused, not cut (${r.status} ${r.json?.statusMessage})`)
  r = await act(groupCode, ama, { do: 'plan', version: view.planRev, wishes: { remove: [{ at: '15:00', text: 'A nap' }] }, plan: view.plan })
  view = await wishesOf(ama)
  check(r.status === 200 && said2(view) === '|A cot, please', `and with the plan, from the planner (${r.status} ${said2(view)})`)

  console.log("== who's coming (#100, D176)")
  r = await call('GET', `/api/groups/${groupCode}`)
  check(r.json.roster.length === 0 && r.json.unnamed.places === 8 && r.json.myPlace === null, 'nobody named yet: 8 places, none named')
  r = await act(groupCode, undefined, { do: 'coming' })
  check(r.status === 401, `putting yourself on the list needs a token (${r.status})`)
  r = await act(groupCode, ama, { do: 'coming' })
  check(r.status === 200, `Ama is coming (${r.status})`)
  r = await act(groupCode, ama, { do: 'coming' })
  check(r.status === 409, `on the list once (${r.status})`)
  r = await act(groupCode, kwame, { do: 'coming' })
  r = await act(groupCode, ama, { do: 'add', firstName: 'Kofi' })
  check(r.status === 200, `Ama adds Kofi, who has no link (${r.status})`)
  r = await act(groupCode, ama, { do: 'add', firstName: '0244 123' })
  check(r.status === 400, `a name with digits is refused (${r.status})`)
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, ama)).json
  check(view.roster.map(x => x.firstName).join() === 'Ama,Kwame,Kofi' && view.guests === 8 && view.unnamed.places === 5 && !!view.myPlace, 'three named of 8; filling places doesn\'t change the size')
  const kofi = view.roster.find(x => x.firstName === 'Kofi')
  const kwameP = view.roster.find(x => x.firstName === 'Kwame')
  r = await act(groupCode, kwame, { do: 'choose', person: kofi.id, stop: cruise, join: false })
  check(r.status === 403, `Kwame can't change Kofi's choices: not his, not an organiser (${r.status})`)
  r = await act(groupCode, kwame, { do: 'choose', person: kwameP.id, stop: cruise, join: false })
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, kwame)).json
  check(r.status === 200 && view.plan.stops.find(x => x.product === cruise)?.guests === 7 && view.roster.find(x => x.firstName === 'Kwame').skips.join() === cruise, `Kwame skips the cruise: it's for 7 of 8 (${r.status})`)
  const sumParts = v => v.roster.reduce((n, x) => n + (x.partPesewas ?? 0), 0) + (v.unnamed.pesewas ?? 0)
  check(view.total?.totalPesewas == null || sumParts(view) === view.total.totalPesewas, `the parts and the unnamed places add up to the total (${sumParts(view)} of ${view.total?.totalPesewas})`)
  check(view.total?.totalPesewas == null ? view.roster.every(x => x.partPesewas === null) : view.roster.find(x => x.firstName === 'Kwame').partPesewas < view.roster.find(x => x.firstName === 'Ama').partPesewas, 'parts show only for a day priced in full; then Kwame\'s is less than Ama\'s, who joins the cruise')
  r = await act(groupCode, kwame, { do: 'note', person: kwameP.id, note: 'Vegetarian, please' })
  check(r.status === 200, `Kwame leaves a note (${r.status})`)
  r = await act(groupCode, kwame, { do: 'note', person: kwameP.id, note: 'see http://x.example' })
  check(r.status === 400, `a note with a link is refused (${r.status})`)
  r = await act(groupCode, kwame, { do: 'note', person: kwameP.id, note: 'call me on 024 412 3456' })
  check(r.status === 400, `a note with a phone number is refused (${r.status})`)
  check((await call('GET', `/api/groups/${groupCode}`, undefined, ama)).json.roster.find(x => x.firstName === 'Kwame').note === 'Vegetarian, please', 'members read the note')
  r = await call('GET', `/api/groups/${groupCode}`)
  check(r.json.roster.every(x => x.note === null && !x.canEdit) && noPhone(r.text), 'a reader sees names and choices, never notes or phones')
  r = await act(groupCode, ama, { do: 'plan', version: view.planRev, plan: { ...view.plan, guests: 2 } })
  check(r.status === 409, `the planner can't make the group smaller than the list (${r.status})`)
  r = await act(groupCode, ama, { do: 'plan', version: view.planRev, plan: { ...view.plan, guests: 3, stops: view.plan.stops.map(x => ({ ...x, guests: undefined })) } })
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, ama)).json
  check(r.status === 200 && view.guests === 3 && view.plan.stops.find(x => x.product === cruise)?.guests === 2, `saved at 3, the cruise follows the choices, not the planner: 2 of 3 (${r.status})`)
  r = await act(groupCode, ama, { do: 'add', firstName: 'Yaw' })
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, ama)).json
  check(view.guests === 4 && view.unnamed.places === 0, `a fourth name with no place free makes the group 4 (${view.guests})`)
  r = await act(groupCode, ama, { do: 'drop', person: view.roster.find(x => x.firstName === 'Yaw').id })
  const yaw = (await db.query("SELECT first_name, note, removed_at FROM group_traveller t JOIN group_plan g ON g.id = t.group_id WHERE g.code = $1 AND t.removed_at IS NOT NULL", [groupCode])).rows
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, ama)).json
  check(r.status === 200 && view.guests === 3 && yaw.length === 1 && yaw[0].first_name === 'Guest', `taking Yaw off makes it 3 again, and forgets his name (${r.status})`)
  r = await act(groupCode, ama, { do: 'choose', person: view.myPlace, stop: cruise, join: false })
  r = await act(groupCode, ama, { do: 'choose', person: kofi.id, stop: cruise, join: false })
  check(r.status === 409 && /Someone has to go/.test(r.json?.statusMessage ?? ''), `nobody left on the cruise is refused (${r.status})`)
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, ama)).json
  check(view.plan.stops.find(x => x.product === cruise)?.guests === 1, 'and nothing changed: Kofi still goes')
  r = await act(groupCode, ama, { do: 'drop', person: kofi.id })
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, ama)).json
  check(r.status === 200 && !view.roster.some(x => x.firstName === 'Kofi') && view.guests === 3 && view.unnamed.places === 1 && view.plan.stops.find(x => x.product === cruise)?.guests === 1, `taking off the last on the cruise keeps his place unnamed, so the cruise isn't left empty (${r.status}, ${view.guests} people)`)
  r = await act(groupCode, ama, { do: 'note', person: view.myPlace, note: 'Driving' })
  const kwameSees = (await call('GET', `/api/groups/${groupCode}`, undefined, kwame)).json.roster
  check(r.status === 200 && kwameSees.find(x => x.firstName === 'Ama')?.note === null && kwameSees.find(x => x.firstName === 'Kwame')?.note === 'Vegetarian, please', 'a note is for the organisers and the person: Kwame reads his own, not Ama\'s')
  // A stop the planner kept small: a name fills its places, it doesn't add one (D176)
  r = await act(groupCode, ama, { do: 'plan', version: view.planRev, plan: { ...view.plannerPlan, stops: view.plannerPlan.stops.map(x => x.product === cruise ? { ...x, guests: 2 } : x) } })
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, ama)).json
  check(r.status === 200 && view.plan.stops.find(x => x.product === cruise)?.guests === 1 && view.plannerPlan.stops.find(x => x.product === cruise)?.guests === 2, `the planner sets the cruise for 2 of 3; both named skip it, so it's the 1 unnamed place (${view.plan.stops.find(x => x.product === cruise)?.guests}); the planner still shows 2`)
  r = await act(groupCode, ama, { do: 'choose', person: view.myPlace, stop: cruise, join: true })
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, ama)).json
  check(r.status === 200 && view.plan.stops.find(x => x.product === cruise)?.guests === 2, `Ama joins it: 2, the planner's count (${view.plan.stops.find(x => x.product === cruise)?.guests})`)
  r = await act(groupCode, ama, { do: 'choose', person: view.myPlace, stop: cruise, join: false })

  // A day priced in full, with two priced experiences made for this check, so each person's part is shown,
  // follows their choices and adds up to the total; and a published stay, which nobody can skip
  const host = (await db.query("SELECT organization_id FROM product WHERE slug = 'senchi-f2' LIMIT 1")).rows[0]?.organization_id
  check(!!host, 'the seeds have the Senchi host (senchi-f2)')
  for (const [slug, price] of [[PRICED_A, 41100], [PRICED_B, 25000]]) {
    await db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $1, $2, 'experience', $3, 'per_person', $4, 'on_request', 'published', true, true, current_date)`, [host, slug, `Group check ${slug.slice(-6)}`, price])
  }
  r = await call('POST', '/api/groups', { plan: { theme: 'lake-day-out', date: day, guests: 3, stops: [{ product: PRICED_A, label: 'Boat' }, { product: PRICED_B, label: 'Lunch' }] }, firstName: 'Efua', phone: '+44 7700 900210' })
  check(r.status === 201, `a plan of two priced experiences for 3 (${r.status} ${r.text.slice(0, 80)})`)
  const pc = r.json?.code
  const efua = r.json?.token
  await act(pc, efua, { do: 'coming' })
  await act(pc, efua, { do: 'add', firstName: 'Adwoa' })
  let pv = (await call('GET', `/api/groups/${pc}`, undefined, efua)).json
  r = await act(pc, efua, { do: 'choose', person: pv.roster.find(x => x.firstName === 'Adwoa').id, stop: PRICED_B, join: false })
  pv = (await call('GET', `/api/groups/${pc}`, undefined, efua)).json
  const partOf = n => pv.roster.find(x => x.firstName === n)?.partPesewas
  check(r.status === 200 && pv.plan.stops.find(x => x.product === PRICED_B)?.guests === 2 && pv.total?.totalPesewas === 3 * 41100 + 2 * 25000, `Adwoa skips lunch: lunch is for 2, the total ${pv.total?.totalPesewas} (3 × 411 + 2 × 250 cedis)`)
  check(partOf('Efua') === 66100 && partOf('Adwoa') === 41100 && pv.unnamed.pesewas === 66100 && sumParts(pv) === pv.total.totalPesewas, `the parts follow the choices and add up: Efua ${partOf('Efua')}, Adwoa ${partOf('Adwoa')}, unnamed ${pv.unnamed.pesewas}`)

  console.log('== the link names the town (#1198)')
  {
    // What WhatsApp and search read in the server's page
    const about = async (code) => {
      const html = (await call('GET', `/g/${code}`)).text
      const [d, og] = ['name="description"', 'property="og:description"'].map(k => (html.match(new RegExp(`<meta ${k} content="([^"]*)"`)) ?? [])[1])
      return d === og ? d : `different: ${d} | ${og}`
    }
    const put = (slug, lat, lng) => db.query('UPDATE product SET lat = $2, lng = $3 WHERE slug = $1', [slug, lat, lng])
    await put(PRICED_A, 6.2959, 0.051)
    await put(PRICED_B, 6.2959, 0.051)
    let said = await about(pc)
    check(/^The plan for \S+ \d+ \S+ in Akosombo\. Vote on the choices and comment\.$/.test(said ?? ''), `both stops in one town: "${said}"`)
    await put(PRICED_B, 6.21, 0.08)
    said = await about(pc)
    check(/ in Akosombo and Senchi\. Vote/.test(said ?? ''), `two towns: "${said}"`)
    // On the map, but in no town: its host's town isn't said instead
    await put(PRICED_A, 7.6, -0.5)
    await put(PRICED_B, null, null)
    said = await about(pc)
    check(/^The plan for \S+ \d+ \S+\. Vote/.test(said ?? ''), `a stop far from any town: no town: "${said}"`)
    // Neither on the map: a host of its own, so nobody else's listings count
    await put(PRICED_A, null, null)
    await put(PRICED_B, null, null)
    const own = (await db.query(`INSERT INTO organization (id, name, slug, is_host) VALUES (gen_random_uuid(), 'Group check town host', $1, true) RETURNING id`, [`group-town-${PRICED_A.slice(-6)}`])).rows[0].id
    const other = [`${PRICED_A}-c`, `${PRICED_A}-d`]
    try {
      await db.query('UPDATE product SET organization_id = $1, supplier_organization_id = $1 WHERE slug IN ($2, $3)', [own, PRICED_A, PRICED_B])
      said = await about(pc)
      check(/^The plan for \S+ \d+ \S+\. Vote/.test(said ?? ''), `no place known: no town, as before: "${said}"`)
      const list = (slug, lat, lng) => db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, lat, lng)
        VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Group check other', 'per_person', 1000, 'on_request', 'published', true, true, current_date, $3, $4)`, [own, slug, lat, lng])
      await list(other[0], 5.848, -0.174)
      said = await about(pc)
      check(/ in Aburi\. Vote/.test(said ?? ''), `the host's other listing is in Aburi: "${said}"`)
      // Another business uses the same slug, for something in Kumasi it hasn't put on sale
      await db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, lat, lng, created_at)
        VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Group check twin', 'per_person', 1000, 'on_request', 'draft', 6.6885, -1.6244, now() - interval '1 day')`, [host, PRICED_A])
      said = await about(pc)
      check(/ in Aburi\. Vote/.test(said ?? ''), `another business's draft with the same slug changes nothing: "${said}"`)
      await db.query(`DELETE FROM product WHERE slug = $1 AND organization_id = $2`, [PRICED_A, host])
      await list(other[1], 6.6885, -1.6244)
      said = await about(pc)
      check(/^The plan for \S+ \d+ \S+\. Vote/.test(said ?? ''), `the host is in two towns: neither is guessed: "${said}"`)
    }
    finally {
      await db.query('DELETE FROM product WHERE slug = ANY($1)', [other])
      await db.query(`DELETE FROM product WHERE slug = $1 AND organization_id = $2`, [PRICED_A, host])
      await db.query('UPDATE product SET organization_id = $1, supplier_organization_id = $1 WHERE slug IN ($2, $3)', [host, PRICED_A, PRICED_B])
      await db.query('DELETE FROM organization WHERE id = $1', [own])
    }
  }
  await db.query('DELETE FROM group_plan WHERE code = $1', [pc])
  const staying = exp.find(e => e.kind === 'stay_night')
  check(!!staying, `the seeds have a published stay (${staying?.slug})`)
  r = await call('POST', '/api/groups', { plan: { theme: 'lake-day-out', date: day, guests: 2, nights: 1, stops: [{ product: staying.slug, label: staying.name }] }, firstName: 'Efua', phone: '+44 7700 900211' })
  const sc = r.json?.code
  await act(sc, r.json?.token, { do: 'coming' })
  const sv = (await call('GET', `/api/groups/${sc}`, undefined, r.json?.token)).json
  r = await act(sc, r.json?.token, { do: 'choose', person: sv.myPlace, stop: staying.slug, join: false })
  check(r.status === 400 && !sv.skippable.includes(staying.slug), `a stay can't be skipped (${r.status})`)
  await db.query('DELETE FROM group_plan WHERE code = $1', [sc])

  console.log('== an organiser\'s Remind the provider refuses (#928, D399)')
  {
    // From an address of its own, which may start only so many plans an hour. Efua's plan, booked by the sys-admin as its organiser (booking isn't open to guests yet), split with Kwame, who has only his number
    await db.query(`UPDATE product SET booking_mode = 'instant' WHERE slug = $1`, [PRICED_A])
    await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) SELECT gen_random_uuid(), organization_id, id, '{0,1,2,3,4,5,6}', '{10:00}', 10, current_date FROM product WHERE slug = $1`, [PRICED_A])
    r = await call('POST', '/api/groups', { plan: { theme: 'lake-day-out', date: day, guests: 2, stops: [{ product: PRICED_A, label: 'Boat' }] }, firstName: 'Efua', phone: '+44 7700 900212' }, undefined, '10.97.0.3')
    splitGroup = r.json?.code
    const org = r.json?.token
    const friend = (await call('POST', `/api/groups/${splitGroup}/join`, { firstName: 'Kwame', phone: '+44 7700 900213' })).json?.token
    check(!!org && !!friend, 'a plan for two, and Kwame joins it')
    for (const t of [org, friend]) await act(splitGroup, t, { do: 'coming' })
    const staff = person(H)
    r = await staff('POST', '/api/auth/sign-in/email', { email: process.env.NUXT_SUPER_ADMIN_EMAILS.split(',')[0].trim(), password: process.env.NUXT_SUPER_ADMIN_INITIAL_PASSWORD }, '10.97.0.1')
    if (r.status !== 200) throw new Error(`the admin's sign-in returned ${r.status}`)
    r = await staff('POST', '/api/bookings', { theme: 'lake-day-out', date: day, guests: 2, stops: [PRICED_A], group: splitGroup, idempotencyKey: randomUUID(), contact: { name: 'Group check Efua', email: 'group-check@example.com' }, acceptTerms: true }, '10.97.0.2', { 'x-group-member': org })
    if (r.status !== 201) throw new Error(`booking the plan returned ${r.status}: ${r.text.slice(0, 200)}`)
    const split = body => call('POST', `/api/groups/${splitGroup}/split`, body, org)
    const see = async () => (await call('GET', `/api/groups/${splitGroup}`, undefined, org)).json
    const kwameIs = (await see()).members.find(m => m.firstName === 'Kwame').id
    const expect = (await split({ do: 'preview', method: 'equal', members: [kwameIs] })).json?.shares?.map(x => x.sharePesewas)
    r = await split({ do: 'start', method: 'equal', members: [kwameIs], expect })
    check(r.status === 200, `the bill is split in two (${r.status} ${r.text.slice(0, 80)})`)
    // The site's own first reminder is settled before he has a number a text reaches, or it would be among those counted here
    const jobs = new PgBoss({ connectionString: url })
    jobs.on('error', () => {})
    await jobs.start()
    await runJob(db, jobs, 'booking.split_reminders')
    await jobs.stop()
    // From here Kwame's own number is a Ghana one the outbox lets through (joining by one needs a code, and a number gets three an hour)
    await db.query(`UPDATE booking_payer SET phone = '+233240000099' WHERE number = 2 AND booking_id = (SELECT id FROM booking WHERE group_plan_id = (SELECT id FROM group_plan WHERE code = $1))`, [splitGroup])
    const texted = () => sms.filter(m => /Efua asks you to pay/.test(m.message)).length
    const row = async () => (await see()).booking.payers.find(p => p.number === 2)

    refuseReminders = 1
    r = await split({ do: 'remind', payer: 2 })
    check(refuseReminders === 2 && texted() === 0, `the provider was asked once and said no (${refuseReminders - 1}, ${texted()} sent)`)
    check(r.status === 409 && r.json?.statusMessage === 'The reminder to Kwame didn\'t go just now. Try again in a minute, or tell them yourself.', `Remind says it didn't go, not "sent" (${r.status} ${r.json?.statusMessage ?? JSON.stringify(r.json)})`)
    r = await split({ do: 'remind', payer: 'all' })
    check(r.status === 200 && r.json.sent === 0 && r.json.skipped === 0 && r.json.refused?.join() === 'Kwame' && !r.json.unreachable.length, `Remind everyone counts nobody and names him (${r.status} ${JSON.stringify(r.json)})`)
    let him = await row()
    check(him.remindedAt === null && !him.unreachable, `the organisers don't read "Reminded", nor that he can't be texted (${JSON.stringify([him.remindedAt, him.unreachable])})`)
    refuseReminders = 0
    r = await split({ do: 'remind', payer: 2 })
    him = await row()
    check(r.status === 200 && r.json.sent === 1 && texted() === 1 && !!him.remindedAt, `once the provider takes it, trying again at once goes, once (${r.status} ${r.json?.statusMessage ?? r.json?.sent}; ${texted()} sent)`)
    r = await split({ do: 'remind', payer: 2 })
    check(r.status === 409 && /had a reminder/.test(r.json?.statusMessage ?? '') && texted() === 1, `and one that went keeps its gap (${r.status} ${r.json?.statusMessage})`)

    // The site's own first reminder, refused every time (#1004, D421): as if Kwame had only just been added
    const KWAME = `(SELECT id FROM booking_payer WHERE number = 2 AND booking_id = (SELECT id FROM booking WHERE group_plan_id = (SELECT id FROM group_plan WHERE code = '${splitGroup}')))`
    const tries = async () => (await db.query(`SELECT round, channel, status FROM payer_reminder WHERE payer_id = ${KWAME} ORDER BY round, channel`)).rows.map(x => `${x.round}:${x.channel}:${x.status}`).join()
    await db.query(`DELETE FROM payer_reminder WHERE payer_id = ${KWAME}`)
    const sweep = new PgBoss({ connectionString: url })
    sweep.on('error', () => {})
    await sweep.start()
    // By his own row's last try, not by how often the provider was asked: the server's own sweep runs every five
    // minutes too and may fall in here (it did in CI, on the minute), and another check's payer may be asked as well
    const triedAt = async () => (await db.query(`SELECT updated_at FROM payer_reminder WHERE payer_id = ${KWAME} AND round = 'start' AND channel = 'sms'`)).rows[0]?.updated_at?.getTime() ?? 0
    refuseTexts = 0
    await runJob(db, sweep, 'booking.split_reminders')
    const first = await triedAt()
    await runJob(db, sweep, 'booking.split_reminders')
    const second = await triedAt()
    him = await row()
    check(first > 0 && second > first && refuseTexts >= 2 && await tries() === 'start:sms:failed', `the site's own reminder is refused, and tried again on the next run (${refuseTexts} asked; ${await tries()})`)
    check(him.remindedAt === null && !him.unreachable, `while it is being tried the row says nothing (${JSON.stringify([him.remindedAt, him.unreachable])})`)
    await db.query(`UPDATE payer_reminder SET created_at = now() - interval '6 hours 1 minute' WHERE payer_id = ${KWAME}`)
    const last = await triedAt()
    await runJob(db, sweep, 'booking.split_reminders')
    await runJob(db, sweep, 'booking.split_reminders')
    him = await row()
    check(last >= second && await triedAt() === last && await tries() === 'start:sms:failed', `six hours on it isn't tried again, by two runs (${await tries()})`)
    check(him.remindedAt === null && him.unreachable === true, `and the organisers read that I can't reach him, not nothing (${JSON.stringify([him.remindedAt, him.unreachable])})`)
    const friendSees = (await call('GET', `/api/groups/${splitGroup}`, undefined, friend)).json.booking.payers.find(p => p.number === 2)
    check(!friendSees.unreachable && friendSees.remindedAt === null, 'only the organisers read it')
    refuseTexts = null
    r = await split({ do: 'remind', payer: 2 })
    him = await row()
    check(r.status === 200 && r.json.sent === 1 && texted() === 2 && !!him.remindedAt && !him.unreachable, `a Remind that then goes says "Reminded" again (${r.status} ${r.json?.statusMessage ?? r.json?.sent}; ${JSON.stringify([!!him.remindedAt, him.unreachable])})`)
    await sweep.stop()
  }

  console.log('== organisers and leaving')
  const kwameId = view.members.find(m => m.firstName === 'Kwame').id
  r = await act(groupCode, ama, { do: 'organiser', member: kwameId })
  r = await act(groupCode, kwame, { do: 'ask', stop: stops[0].product, kind: 'keep' })
  check(r.status === 200, `Kwame, made an organiser, can ask (${r.status})`)
  await act(groupCode, kwame, { do: 'comment', target: `stop:${stops[0].product}`, body: 'Kwame was here' })
  await act(groupCode, kwame, { do: 'wishes', wishes: { add: [{ at: '', text: 'Drums for Kwame' }] } })
  await act(groupCode, ama, { do: 'comment', target: `stop:${stops[0].product}`, body: 'Ama stays' })
  r = await act(groupCode, kwame, { do: 'leave' })
  check(r.status === 200, `Kwame leaves (${r.status})`)
  const kwameSaid = (await db.query('SELECT body, deleted_at FROM group_comment WHERE member_id = $1', [kwameId])).rows
  const afterLeave = (await call('GET', `/api/groups/${groupCode}`, undefined, ama)).json
  check(kwameSaid.length >= 1 && kwameSaid.every(x => x.body === '' && x.deleted_at) && !afterLeave.comments.some(x => x.body === 'Kwame was here' || x.firstName === 'Guest') && afterLeave.comments.some(x => x.body === 'Ama stays'), `leaving empties his comments at once; Ama's stays (#603, D260) (${kwameSaid.length})`)
  check(said2(afterLeave) === '|A cot, please', `and takes his wish for the host off; Ama's stays (#868) (${said2(afterLeave)})`)
  r = await act(groupCode, kwame, { do: 'vote', question: q.id, option: 'either' })
  check(r.status === 401, `his token stops working (${r.status})`)
  const row = (await db.query('SELECT first_name, phone, token_hash FROM group_member WHERE id = $1', [kwameId])).rows[0]
  check(row.first_name === 'Guest' && row.phone === null && row.token_hash === null, 'his name and number are forgotten')
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, ama)).json
  check(!view.roster.some(x => x.firstName === 'Kwame') && view.guests === 2 && view.roster.length === 1, `leaving takes him off the list and the group becomes 2 (${view.guests})`)
  view = (await call('GET', `/api/groups/${groupCode}`)).json
  check(view.questions.every(x => x.options.every(o => !o.voters.includes(kwameId))), 'his votes no longer count')
  r = await act(groupCode, ama, { do: 'leave' })
  r = await call('POST', `/api/groups/${groupCode}/join`, { firstName: 'Abena', phone: '+44 7700 900124' })
  view = (await call('GET', `/api/groups/${groupCode}`, undefined, r.json?.token)).json
  check(view.me?.firstName === 'Abena' && view.me.organiser && view.members.length === 1, 'every organiser gone: the next to join organises')

  console.log('== a full plan (#748)')
  // Its own address, so the hour's limits on making and joining plans aren't the thing tested
  const from = '10.96.0.1'
  let full = await call('POST', '/api/groups', { plan, firstName: 'Efua', phone: '+44 7700 900300' }, undefined, from)
  const fullCode = full.json?.code
  check(full.status === 201, `a plan to fill (${full.status})`)
  // The organiser and eight more: room for one
  await db.query(`INSERT INTO group_member (id, group_id, first_name, phone, phone_checked, role, token_hash)
    SELECT gen_random_uuid(), p.id, 'T' || n, '+4477009004' || lpad(n::text, 2, '0'), false, 'member', md5(p.id::text || n)
    FROM group_plan p, generate_series(1, 8) n WHERE p.code = $1`, [fullCode])
  const groupRulesWas = (await db.query(`SELECT value FROM platform_setting WHERE key = 'rules.groups'`)).rows[0]?.value
  // How near a town counts as in it is System → Planner's (#1198): a stop 4 km from Akosombo, tried beside this wait for a setting
  const nearRulesWas = (await db.query(`SELECT value FROM platform_setting WHERE key = 'rules.near_you'`)).rows[0]?.value
  await db.query('UPDATE product SET lat = 6.26, lng = 0.051 WHERE slug = $1', [PRICED_A])
  const nearCode = (await call('POST', '/api/groups', { plan: { theme: 'lake-day-out', date: day, guests: 2, stops: [{ product: PRICED_A, label: 'Boat' }] }, firstName: 'Efua', phone: '+44 7700 900213' }, undefined, from)).json?.code
  const nearWords = async () => (await call('GET', `/g/${nearCode}`)).text.match(/name="description" content="([^"]*)"/)?.[1] ?? ''
  const nearBefore = await nearWords()
  try {
    await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('rules.groups', $1, now()) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`, [{ membersMax: 10, rosterMax: 200, surpriseOpenBeforeMinutes: 30 }])
    await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('rules.near_you', $1, now()) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`, [{ roadFactorPercent: 130, roadKmh: 60, startMinutes: 10, nameWithinKm: 25, outKm: 1, accraKm: 15 }])
    await new Promise(done => setTimeout(done, 16_000)) // the server keeps a setting 15 seconds
    const nearAfter = await nearWords()
    check(/ in \S+\. Vote/.test(nearBefore) && /^The plan for \S+ \d+ \S+\. Vote/.test(nearAfter), `4 km from a town is in it, until System → Planner says 1 km: "${nearBefore}" then "${nearAfter}"`)
    full = await call('POST', `/api/groups/${fullCode}/join`, { firstName: 'Tenth', phone: '+44 7700 900410' }, undefined, from)
    check(full.status === 200, `set to 10, the tenth joins (${full.status})`)
    full = await call('POST', `/api/groups/${fullCode}/join`, { firstName: 'Eleventh', phone: '+44 7700 900411' }, undefined, from)
    check(full.status === 409 && full.text.includes('it takes 10 people'), `the eleventh is refused (${full.status} ${full.text.slice(0, 80)})`)
  }
  finally {
    if (groupRulesWas) await db.query(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.groups'`, [groupRulesWas])
    else await db.query(`DELETE FROM platform_setting WHERE key = 'rules.groups'`)
    if (nearRulesWas) await db.query(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.near_you'`, [nearRulesWas])
    else await db.query(`DELETE FROM platform_setting WHERE key = 'rules.near_you'`)
    await db.query('DELETE FROM group_plan WHERE code = ANY($1)', [[fullCode, nearCode]])
  }

  console.log('== ask to join, letting in and taking out (#1130, #1065, D428)')
  {
    const from = '10.96.1.1'
    const GHANA = '0240000099'
    const MARK = 'secretjetty'
    const priced = (await db.query('SELECT slug FROM product WHERE slug = $1', [PRICED_A])).rows[0]?.slug
    await db.query('UPDATE product SET meeting_point = $2 WHERE slug = $1', [PRICED_A, `${MARK} by the bridge`])
    const askPlan = { theme: 'lake-day-out', name: 'Zz Kojo turns 30', date: day, guests: 4, stops: [{ product: priced, label: 'A boat' }] }
    const askFor = (c, body, token) => call('POST', `/api/groups/${c}/ask`, body, token, from)
    const join = (c, body) => call('POST', `/api/groups/${c}/join`, body, undefined, from)
    // A number is texted three codes an hour, and this needs more: made as the server makes them, with its test secret
    const hmac = x => createHmac('sha256', process.env.NUXT_BETTER_AUTH_SECRET).update(x).digest('hex')
    const codeFor = async () => {
      await db.query('DELETE FROM group_join_code')
      await db.query("INSERT INTO group_join_code (id, phone_hash, code_hash, expires_at) VALUES (gen_random_uuid(), $1, $2, now() + interval '10 minutes')", [hmac('group-phone:+233240000099'), hmac('group-code:+233240000099:424242')])
      return '424242'
    }
    const heard = (words) => sms.filter(m => m.message.includes(words)).length
    /** The job that waits some minutes, brought forward */
    const now = id => db.query("UPDATE pgboss.job SET start_after = now() WHERE name = 'groups.asks' AND data->>'group' = $1 AND state = 'created'", [id]).then(() => wakeWorker(db, 'groups.asks'))

    r = await call('GET', '/api/groups')
    check(r.status === 200 && r.json?.joinBy === 'link', `a new plan starts as anyone with the link (${r.text})`)
    r = await call('POST', '/api/groups', { plan: askPlan, firstName: 'Zzorganiser', phone: '+44 7700 900500' }, undefined, from)
    const linkCode = r.json?.code
    askGroups.push(linkCode)
    const linkOrg = r.json?.token
    let v = (await call('GET', `/api/groups/${linkCode}`)).json
    check(v.joinBy === 'link' && v.ask === null && v.door === null && v.members.length === 1 && v.name === askPlan.name, 'left alone it reads as it always did')
    check((await askFor(linkCode, { firstName: 'Zzefua', phone: '+44 7700 900501' })).status === 409, 'nobody needs to ask where anyone with the link joins')

    r = await call('POST', '/api/groups', { plan: askPlan, joinBy: 'ask', firstName: 'Zzorganiser', phone: '+44 7700 900500' }, undefined, from)
    const code = r.json?.code
    askGroups.push(code)
    const org = r.json?.token
    const id = (await db.query('SELECT id FROM group_plan WHERE code = $1', [code])).rows[0].id
    await act(code, org, { do: 'coming' })
    await act(code, org, { do: 'comment', target: `stop:${priced}`, body: 'secretcomment' })
    r = await call('GET', `/api/groups/${code}`)
    v = r.json
    const nobody = x => !x.members.length && !x.roster.length && !x.comments.length && !x.questions.length && !x.suggestions.length && !x.wishes.length && x.me === null && x.booking === null && x.guests === 0 && x.door === null
    check(r.status === 200 && nobody(v) && v.ask?.state === 'open' && v.ask.organiser === 'Zzorganiser' && v.stops.length === 1 && v.date === day && v.ask.price?.perPersonPesewas > 0, `someone outside is given the day, the price and who to ask (${JSON.stringify(v?.ask)})`)
    check(!/secretcomment/.test(r.text) && !r.text.includes(MARK), 'and no name on the list, comment or meeting point')
    r = await call('GET', `/g/${code}`)
    check(r.status === 200 && r.text.includes('Want to come?') && !/secretcomment/.test(r.text) && !r.text.includes(MARK), 'nor does the page')
    const head = r.text.slice(0, r.text.indexOf('</head>'))
    check(/<meta property="og:title"/.test(head) && !/Zzorganiser|turns 30/.test(head), 'its link names the occasion and the day, and nobody (#1130)')
    r = await join(code, { firstName: 'Zzyaw', phone: '+44 7700 900502' })
    check(r.status === 409 && !r.json?.token, `joining by the link alone is refused (${r.status})`)
    check((await join(code, { firstName: 'Zzyaw', phone: '+44 7700 900502', back: true })).status === 409, 'and so is "I\'m in already" from someone who isn\'t')

    for (const [note, why] of [['see www.evil.example', 'a link'], ['ring 024 455 5019', 'a number']]) check((await askFor(code, { firstName: 'Zzyaw', phone: '+44 7700 900502', note })).status === 400, `${why} in the line is refused`)
    await codeFor()
    check((await askFor(code, { firstName: 'Zzefua', phone: GHANA, code: '000000' })).status === 403, 'asking needs the code to the phone')
    r = await askFor(code, { firstName: 'Zzefua', phone: GHANA, code: '424242', note: 'Ama\'s cousin, from the choir' })
    const efua = r.json?.token
    check(r.status === 200 && !!efua && r.json.in === false, `Efua asks (${r.status} ${r.text.slice(0, 80)})`)
    r = await askFor(code, { firstName: 'Zzyaw', phone: '+44 7700 900502' })
    const yaw = r.json?.token
    v = (await call('GET', `/api/groups/${code}`, undefined, efua)).json
    check(nobody(v) && v.ask?.mine?.state === 'waiting' && v.ask.mine.firstName === 'Zzefua' && v.ask.mine.told === true, `she waits, and still sees nobody (${JSON.stringify(v?.ask?.mine)})`)
    check((await call('GET', `/api/groups/${code}`, undefined, yaw)).json.ask.mine.told === false, 'someone abroad is told I can\'t message them')
    check((await act(code, efua, { do: 'comment', target: `stop:${priced}`, body: 'hello' })).status === 401, 'waiting isn\'t being in: nothing she does counts (401)')
    r = await askFor(code, { firstName: 'Zzthief', phone: '+44 7700 900502' })
    check(r.status === 409, `a number nobody checked can't take over a request (${r.status})`)
    const unsaid = r.json?.statusMessage
    r = await askFor(code, { firstName: 'Zzthief', phone: '+44 7700 900500' })
    const ins = [r, await join(code, { firstName: 'Zzthief', phone: '+44 7700 900500', back: true }), await join(code, { firstName: 'Zzthief', phone: '+44 7700 900599', back: true })]
    check(!!unsaid && ins.every(x => x.status === 409 && x.json?.statusMessage === unsaid), `nor learn whether a number is in the plan, waiting or neither (${ins.map(x => x.status)})`)
    r = await call('GET', `/api/groups/${code}`, undefined, org)
    v = r.json
    check(v.door?.waiting.map(w => `${w.firstName}:${w.note ?? ''}`).join('|') === 'Zzefua:Ama\'s cousin, from the choir|Zzyaw:' && noPhone(r.text) && !/7700 ?9005/.test(r.text), `organisers see who asks and their line, never a number (${JSON.stringify(v.door?.waiting?.map(w => w.firstName))})`)

    // The organisers hear once for both
    const jobs = (await db.query("SELECT count(*)::int n FROM pgboss.job WHERE name = 'groups.asks' AND data->>'group' = $1 AND state = 'created'", [id])).rows[0].n
    check(jobs === 1, `two requests close together wait as one message (${jobs})`)
    await db.query("UPDATE group_member SET phone = '+233240000099' WHERE group_id = $1 AND role = 'organiser'", [id])
    await now(id)
    await waitFor(async () => heard('2 people ask to join'), n => n > 0, { ceilingMs: 60_000 })
    const word = sms.find(m => m.message.includes('2 people ask to join'))?.message ?? ''
    check(heard('2 people ask to join') === 1 && !/Zz|choir/.test(word) && word.includes(`/g/${code}`), `the organiser is sent one text for the two, naming nobody (${word})`)
    // Asked again after that message: the next one waits its hour
    await db.query('UPDATE group_ask SET told_at = NULL WHERE group_id = $1', [id])
    await db.query("INSERT INTO pgboss.job (name, data, policy, singleton_key) SELECT 'groups.asks', jsonb_build_object('group', $1::text), 'short', $1::text ON CONFLICT DO NOTHING", [id])
    await wakeWorker(db, 'groups.asks')
    await waitFor(async () => (await db.query("SELECT count(*)::int n FROM pgboss.job WHERE name = 'groups.asks' AND data->>'group' = $1 AND state = 'created' AND start_after > now() + interval '50 minutes'", [id])).rows[0].n, n => n === 1, { ceilingMs: 60_000 })
    const later = (await db.query("SELECT count(*)::int n FROM pgboss.job WHERE name = 'groups.asks' AND data->>'group' = $1 AND state = 'created' AND start_after > now() + interval '50 minutes'", [id])).rows[0].n
    check(later === 1 && heard('ask to join') + heard('asks to join') === 1, `the next word to the organiser waits an hour (${later})`)
    await db.query("UPDATE group_member SET phone = '+447700900500' WHERE group_id = $1 AND role = 'organiser'", [id])

    const ids = Object.fromEntries((await call('GET', `/api/groups/${code}`, undefined, org)).json.door.waiting.map(w => [w.firstName, w.id]))
    r = await act(code, org, { do: 'letin', ask: ids.Zzefua })
    v = (await call('GET', `/api/groups/${code}`, undefined, efua)).json
    check(r.status === 200 && v.me?.firstName === 'Zzefua' && !v.me.organiser && v.members.length === 2 && v.ask === null && v.door === null && v.stops[0].place.includes(MARK), `let in: the phone that asked is a member's now, and reads it all (${r.status})`)
    check((await act(code, org, { do: 'letin', ask: ids.Zzefua })).status === 409, 'answered twice: the second is refused')
    await waitFor(async () => heard('you\'re in'), n => n > 0, { ceilingMs: 60_000 })
    check(heard('you\'re in') === 1, 'and she is sent a text')
    check((await act(code, efua, { do: 'letin', ask: ids.Zzyaw })).status === 403 && (await act(code, efua, { do: 'door', by: 'link' })).status === 403 && (await act(code, efua, { do: 'takeout', member: v.me.id })).status === 403, 'a member can\'t let in, take out or change who joins (403)')
    r = await act(code, org, { do: 'notnow', ask: ids.Zzyaw })
    v = (await call('GET', `/api/groups/${code}`, undefined, yaw)).json
    check(r.status === 200 && nobody(v) && v.ask.mine?.state === 'declined', 'not this time: his page says so, and shows nobody')
    r = await askFor(code, { firstName: 'Zzyaw again', phone: '+44 7700 900502' })
    check(r.status === 409 && r.json?.statusMessage === unsaid, `that number can't ask again (${r.status} ${r.json?.statusMessage})`)
    await act(code, org, { do: 'door', by: 'link' })
    r = await join(code, { firstName: 'Zzyaw', phone: '+44 7700 900502' })
    check(r.status === 403, `nor join once anyone with the link can (${r.status})`)
    check((await call('GET', `/api/groups/${code}`)).json.members.length === 2, 'opened up: names are read by the link again')
    await act(code, org, { do: 'door', by: 'ask' })
    check(nobody((await call('GET', `/api/groups/${code}`)).json), 'and closed: they aren\'t')
    const back = (await call('GET', `/api/groups/${code}`, undefined, org)).json.door.out
    check(back.length === 1 && back[0].state === 'declined', 'the organiser sees who was told no')
    await act(code, org, { do: 'allow', ask: back[0].id })
    r = await askFor(code, { firstName: 'Zzyaw', phone: '+44 7700 900502' })
    check(r.status === 200, `and can change their mind: he may ask again (${r.status})`)
    r = await call('DELETE', `/api/groups/${code}/ask`, undefined, r.json?.token)
    check(r.status === 200 && (await db.query('SELECT count(*)::int n FROM group_ask WHERE group_id = $1', [id])).rows[0].n === 0, 'he takes it back, and nothing of it is kept')
    check((await call('DELETE', `/api/groups/${code}/ask`)).status === 401, 'nobody takes back a request without its key (401)')

    // Efua on another phone, then taken out
    await codeFor()
    r = await join(code, { firstName: 'Zzefua', phone: GHANA, back: true, code: '424242' })
    const efua2 = r.json?.token
    check(r.status === 200 && (await call('GET', `/api/groups/${code}`, undefined, efua2)).json.me?.firstName === 'Zzefua', `a member opens it on another phone (${r.status})`)
    await act(code, efua2, { do: 'coming' })
    await act(code, efua2, { do: 'comment', target: `stop:${priced}`, body: 'efua was here' })
    v = (await call('GET', `/api/groups/${code}`, undefined, org)).json
    const efuaId = v.members.find(m => m.firstName === 'Zzefua').id
    check((await act(code, org, { do: 'takeout', member: v.me.id })).status === 409, 'an organiser can\'t be taken out')
    r = await act(code, org, { do: 'takeout', member: efuaId })
    v = (await call('GET', `/api/groups/${code}`, undefined, org)).json
    check(r.status === 200 && v.members.length === 1 && !v.roster.some(x => x.firstName === 'Zzefua') && !v.comments.some(c => c.body === 'efua was here') && v.door.out[0]?.state === 'taken_out', `taken out: gone from the plan, the list and the comments (${r.status})`)
    check((await act(code, efua2, { do: 'coming' })).status === 401 && nobody((await call('GET', `/api/groups/${code}`, undefined, efua2)).json), 'her key stops working, and she reads what a stranger does')
    await codeFor()
    r = await askFor(code, { firstName: 'Zzefua', phone: GHANA, code: '424242' })
    check(r.status === 403, `the same number can't ask again (${r.status})`)
    const held = (await db.query('SELECT phone, token_hash, phone_key FROM group_ask WHERE group_id = $1', [id])).rows
    check(held.length === 1 && held[0].phone === null && held[0].token_hash === null && /^[0-9a-f]{64}$/.test(held[0].phone_key), 'the block keeps a hash of the number, never the number')
    // A plan anyone joins, #1065's own case
    r = await join(linkCode, { firstName: 'Zzabena', phone: '+44 7700 900503' })
    const abena = r.json?.memberId
    await act(linkCode, linkOrg, { do: 'takeout', member: abena })
    r = await join(linkCode, { firstName: 'Zzabena', phone: '+44 7700 900503' })
    check(r.status === 403, `taken out of a plan by link, the number can't join again (${r.status})`)

    // Waiting when it is opened up
    r = await askFor(code, { firstName: 'Zzesi', phone: '+44 7700 900504' })
    const esi = r.json?.token
    await act(code, org, { do: 'door', by: 'link' })
    const esiRow = (await db.query("SELECT state, note, token_hash FROM group_ask WHERE group_id = $1 AND first_name = 'Zzesi'", [id])).rows[0]
    check(esiRow?.state === 'opened' && esiRow.token_hash === null, 'someone waiting as it is opened up waits no more')
    check((await call('GET', `/api/groups/${code}`, undefined, esi)).json.me === null && (await join(code, { firstName: 'Zzesi', phone: '+44 7700 900504' })).status === 200, 'and can join by themselves')
    check((await db.query("SELECT count(*)::int n FROM group_ask WHERE group_id = $1 AND first_name = 'Zzesi'", [id])).rows[0].n === 0, 'after which nothing of the request is kept')
    await act(code, org, { do: 'door', by: 'ask' })

    // A name is only a name: "Guest" is seen and answered like anyone
    r = await askFor(code, { firstName: 'Guest', phone: '+44 7700 900506' })
    v = (await call('GET', `/api/groups/${code}`, undefined, org)).json
    const guest = v.door?.waiting.find(w => w.firstName === 'Guest')
    check(r.status === 200 && guest?.told === false, 'someone who writes Guest as their name is on the list, with word that I can\'t message them')
    if (guest) await act(code, org, { do: 'notnow', ask: guest.id })
    // Asked first, and then it became their surprise: the request goes, and an answer given at that moment lets nobody in
    r = await askFor(code, { firstName: 'Zzhonour', phone: '+44 7700 900505' })
    const honour = (await db.query("SELECT * FROM group_ask WHERE group_id = $1 AND first_name = 'Zzhonour'", [id])).rows[0]
    await act(code, org, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.', phone: '+44 7700 900505' })
    const dropped = (await db.query('SELECT count(*)::int n FROM group_ask WHERE id = $1', [honour.id])).rows[0].n === 0
    await db.query('INSERT INTO group_ask (id, group_id, state, first_name, phone, phone_key, token_hash) VALUES ($1, $2, \'waiting\', $3, $4, $5, $6) ON CONFLICT DO NOTHING', [honour.id, id, 'Zzhonour', honour.phone, honour.phone_key, honour.token_hash])
    const letHim = await act(code, org, { do: 'letin', ask: honour.id })
    check(dropped && letHim.status === 409 && (await db.query("SELECT count(*)::int n FROM group_member WHERE group_id = $1 AND first_name = 'Zzhonour'", [id])).rows[0].n === 0, `a surprise's guest of honour who had asked is dropped, and can't be let in (${letHim.status} ${letHim.json?.statusMessage ?? ''})`)
    await db.query('DELETE FROM group_ask WHERE id = $1', [honour.id])

    // A surprise: nothing of the day, and the guest of honour's number is told what a wrong code is told
    await act(code, org, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.', phone: '+44 7700 900505' })
    r = await call('GET', `/api/groups/${code}`)
    check(r.json.locked === true && r.json.ask?.organiser === null && r.json.ask.price === null && !r.json.stops.length && r.json.date === '' && !/Kojo|Zz/.test(r.text), 'a surprise people ask to join still shows nothing of itself (D180)')
    r = await askFor(code, { firstName: 'Kojo', phone: '+44 7700 900505' })
    check(r.status === 403 && r.json?.statusMessage.startsWith('That code didn\'t work'), `its guest of honour can't ask, told only what a wrong code is told (${r.status})`)

    // Forgetting: a no loses its name after some days, and all of it goes with the plan
    await db.query("UPDATE group_ask SET decided_at = now() - interval '15 days' WHERE group_id = $1", [id])
    const boss = new PgBoss({ connectionString: url })
    boss.on('error', () => {})
    await boss.start()
    await runJob(db, boss, 'groups.forget')
    const left = (await db.query('SELECT first_name, note, phone, token_hash, phone_key FROM group_ask WHERE group_id = $1', [id])).rows
    check(left.length === 2 && left[0].first_name === '' && !left[0].note && !left[0].phone && !!left[0].phone_key, `some days on, the block has no name on it (${left.map(x => x.first_name).join()})`)
    await db.query('UPDATE group_plan SET ends_on = current_date - 61 WHERE id = $1', [id])
    await runJob(db, boss, 'groups.forget')
    await boss.stop({ graceful: false })
    check((await db.query('SELECT count(*)::int n FROM group_ask WHERE group_id = $1', [id])).rows[0].n === 0, 'and it goes with the plan')
    check((await db.query("SELECT count(*)::int n FROM activity_event WHERE action LIKE 'group.%' AND facts->>'group' = $1 AND (level <> 'platform' OR facts::text ~ 'Zz')", [id])).rows[0].n === 0, 'its events name nobody')
    check((await db.query("SELECT count(*)::int n FROM activity_event WHERE action IN ('group.let_in','group.not_this_time','group.taken_out','group.join_changed','group.allowed_again') AND facts->>'group' = $1", [id])).rows[0].n >= 8, 'and each answer left one')
  }

  console.log('== ask to join, on a phone (#1130)')
  {
    const shots = process.env.SHOTS
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome' })
    try {
      const errors = []
      const phone = async (ip, size = { width: 390, height: 844 }) => {
        const ctx = await browser.newContext({ viewport: size, serviceWorkers: 'block', extraHTTPHeaders: { 'x-real-ip': ip } })
        const page = await ctx.newPage()
        page.on('pageerror', e => errors.push(e.message))
        return page
      }
      /** A sheet has slid in; what moves for ever (the planner's sky) isn't waited for */
      const still = page => page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity))
      const shot = async (page, n) => { if (shots) { await still(page); await page.screenshot({ path: `${shots}/${n}.png` }) } }
      const axe = async (page, where) => {
        await still(page)
        await page.evaluate(readFileSync('node_modules/axe-core/axe.min.js', 'utf8'))
        const found = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }).then(x => x.violations.map(v => `${v.id}: ${v.nodes[0].html.slice(0, 120)}`)))
        check(!found.length, `${where}: no accessibility problems (${found.join(' | ')})`)
      }
      const seen = (page, name, role = 'heading') => page.getByRole(role, { name }).first().waitFor({ timeout: 20_000 }).then(() => true, () => false)

      // Sharing a plan: both ways are read before one is chosen
      const org = await phone('10.96.3.1')
      await org.goto(`${H}/plan/lake-day-out?with=${PRICED_A}&date=${day}`, { waitUntil: 'networkidle' })
      await org.getByRole('button', { name: 'Plan it together' }).click()
      await org.getByRole('radio', { name: 'Ask to join' }).waitFor()
      check(await org.getByRole('radio', { name: 'Anyone with the link' }).isChecked() && await org.getByText('Nobody waits for you.').isVisible() && await org.getByText('They ask, and you let each one in or say no.').isVisible(), 'sharing a plan explains both ways in, and starts on anyone with the link')
      await shot(org, 'ask-1-start')
      await axe(org, 'the sheet that shares a plan')
      await org.getByRole('radio', { name: 'Ask to join' }).check()
      await org.getByLabel('First name').fill('Zzkojo')
      await org.getByLabel('Phone number').fill('+44 7700 900520')
      await org.getByRole('button', { name: 'Next' }).click()
      await org.waitForURL('**/g/*', { timeout: 20_000 })
      const code = new URL(org.url()).pathname.split('/').pop()
      askGroups.push(code)
      await org.getByText('Ask to join is on.').waitFor({ timeout: 20_000 }).catch(() => {})
      check(await org.getByText('Ask to join is on.').isVisible() && (await db.query('SELECT join_by FROM group_plan WHERE code = $1', [code])).rows[0]?.join_by === 'ask', 'the plan says which way is on')

      const friend = await phone('10.96.3.2')
      await friend.goto(`${H}/g/${code}`, { waitUntil: 'networkidle' })
      await seen(friend, 'Want to come?')
      check(!/Who's in/.test(await friend.locator('body').innerText()), 'a friend with the link sees the day and no way to who\'s in')
      await shot(friend, 'ask-2-outside')
      await friend.getByRole('button', { name: 'Ask to join' }).click()
      await friend.getByLabel('First name').fill('Zzefua')
      await friend.getByLabel('Phone number').fill('+44 7700 900521')
      await friend.getByRole('textbox', { name: /who you are/ }).fill('Ama\'s cousin, from the choir')
      await shot(friend, 'ask-3-sheet')
      await axe(friend, 'the sheet that asks')
      await friend.getByRole('button', { name: 'Next' }).click()
      check(await seen(friend, 'You\'ve asked, Zzefua'), 'she asks, and her page says she has')
      await shot(friend, 'ask-4-waiting')
      check(await seen(org, '1 person wants to join') && await org.getByText('Ama\'s cousin, from the choir').isVisible(), 'the organiser\'s open page shows it by itself')
      await shot(org, 'ask-5-requests')
      await axe(org, 'the organiser\'s page with a request')
      await org.getByRole('button', { name: 'Let in Zzefua' }).click()
      check(await friend.getByText('You\'re in, Zzefua').waitFor({ timeout: 25_000 }).then(() => true, () => false) && await friend.getByRole('button', { name: /Who's in · 2/ }).isVisible(), 'let in: her open page becomes the plan by itself')
      await shot(friend, 'ask-6-in')

      // Someone told not this time
      const other = await phone('10.96.3.3')
      await other.goto(`${H}/g/${code}`, { waitUntil: 'networkidle' })
      await other.getByRole('button', { name: 'Ask to join' }).click()
      await other.getByLabel('First name').fill('Zzyaw')
      await other.getByLabel('Phone number').fill('+44 7700 900522')
      await other.getByRole('button', { name: 'Next' }).click()
      await seen(other, 'You\'ve asked, Zzyaw')
      await org.getByRole('button', { name: 'Not this time, Zzyaw' }).click({ timeout: 20_000 })
      check(await seen(other, 'Not this time'), 'not this time: his page says so by itself')
      await shot(other, 'ask-7-no')

      // Taking someone out, and opening the plan up
      await org.reload({ waitUntil: 'networkidle' })
      await org.getByRole('button', { name: /Who's in · 2/ }).click()
      await org.getByRole('button', { name: 'Take out Zzefua' }).click()
      await shot(org, 'ask-8-take-out')
      await axe(org, 'taking someone out')
      await org.getByRole('button', { name: 'Take Zzefua out' }).click()
      check(await org.getByRole('button', { name: /Allow again.*Zzefua/ }).waitFor({ timeout: 10_000 }).then(() => true, () => false), 'taken out, and the organiser can allow her again')
      await shot(org, 'ask-9-out')
      check(await seen(friend, 'Want to come?'), 'her open page goes back to what a stranger sees')
      await org.getByRole('button', { name: 'Done' }).click()
      await org.getByRole('button', { name: 'Change who can join' }).click()
      await org.getByRole('radio', { name: 'Anyone with the link' }).check()
      check(await org.getByText('Everyone with the link will read first names and comments again').isVisible(), 'opening it up says what that opens')
      await shot(org, 'ask-10-change')
      await axe(org, 'changing who can join')
      await org.getByRole('button', { name: 'Yes, let anyone with the link join' }).click()
      check(await org.getByText('Anyone with the link can join.').waitFor({ timeout: 10_000 }).then(() => true, () => false), 'and it takes a yes')
      check(await friend.getByRole('button', { name: 'Join', exact: true }).waitFor({ timeout: 25_000 }).then(() => true, () => false), 'a page left open on it follows')
      if (shots) {
        await act(code, await org.evaluate(c => localStorage.getItem(`senchi:group:${c}`), code), { do: 'door', by: 'ask' })
        const laptop = await phone('10.96.3.4', { width: 1280, height: 800 })
        await laptop.goto(`${H}/g/${code}`, { waitUntil: 'networkidle' })
        await shot(laptop, 'ask-11-laptop')
      }
      check(!errors.length, `no errors in the browser (${errors.slice(0, 2).join(' | ')})`)
    }
    finally {
      await browser.close()
    }
  }

  console.log('== a surprise (#134, D180)')
  r = await call('POST', '/api/groups', { plan, firstName: 'Efua', phone: '+44 7700 900230' })
  surpriseGroup = r.json?.code
  const surpriseEfua = r.json?.token
  const surpriseYaw = (await call('POST', `/api/groups/${surpriseGroup}/join`, { firstName: 'Yaw', phone: '+44 7700 900231' })).json?.token
  r = await act(surpriseGroup, surpriseYaw, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.' })
  check(r.status === 403, `only organisers make it a surprise (${r.status})`)
  r = await act(surpriseGroup, surpriseEfua, { do: 'surprise', on: true, forName: 'Kojo', tease: 'x'.repeat(121) })
  check(r.status === 400, `a teaser over 120 characters is refused (${r.status})`)
  r = await act(surpriseGroup, surpriseEfua, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.', wear: 'Dress for the water', phone: '+44 7700 900231' })
  check(r.status === 409, `a guest of honour's number already in the plan is refused (${r.status})`)
  r = await act(surpriseGroup, surpriseEfua, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.', wear: 'Dress for the water', phone: '+44 7700 900232' })
  check(r.status === 200, `an organiser makes it a surprise (${r.status})`)
  r = await call('GET', `/api/groups/${surpriseGroup}`)
  check(r.status === 200 && r.json.locked === true && r.json.stops.length === 0 && r.json.members.length === 0 && r.json.name === null && r.json.date === '' && r.json.town === null && !r.text.includes('Kojo') && !r.text.includes('Keep Saturday'), 'without a token the plan shows nothing: no stops, people, name, date or teaser')
  r = await call('GET', `/g/${surpriseGroup}`)
  check(r.status === 200 && r.text.includes('Join to see the plan') && r.text.includes('content="A plan shared with you. Join to see it."') && !r.text.includes('Kojo') && !r.text.includes(plan.name), 'the page says join to see it, and names nobody and no town')
  let surpriseSv = (await call('GET', `/api/groups/${surpriseGroup}`, undefined, surpriseEfua)).json
  const link = surpriseSv.surprise?.link
  check(surpriseSv.surprise?.hasPhone === true && surpriseSv.locked === false && surpriseSv.stops.length === stops.length && surpriseSv.surprise?.forName === 'Kojo' && /^[a-hjkmnp-z2-9]{12}$/.test(link ?? '') && link !== surpriseGroup, 'an organiser sees the plan, the surprise and the guest of honour\'s own link')
  check((await call('GET', `/api/groups/${surpriseGroup}`, undefined, surpriseYaw)).json.surprise?.link === null, 'a member sees the surprise but not the link')
  r = await call('POST', `/api/groups/${surpriseGroup}/join`, { firstName: 'Kojo', phone: '+44 7700 900232' })
  check(r.status === 403 && r.json?.statusMessage === 'That code didn\'t work. Check the message, or ask for a new code.', `the guest of honour's number can't join, told only what a wrong code is told (${r.status} ${r.json?.statusMessage})`)
  const codesBefore = (await db.query('SELECT count(*)::int AS n FROM group_join_code')).rows[0].n
  r = await call('POST', '/api/groups/codes', { phone: '+44 7700 900232', group: surpriseGroup })
  const codesAfter = (await db.query('SELECT count(*)::int AS n FROM group_join_code')).rows[0].n
  check(r.status === 200 && r.json?.sent === true && codesAfter === codesBefore, `asking for a code with that number looks sent, and none is made (${r.status} ${r.text.slice(0, 60)}, codes ${codesBefore} → ${codesAfter})`)
  r = await call('GET', `/api/surprise/${link}`)
  check(r.status === 200 && r.json.tease === 'Keep Saturday free.' && r.json.wear === 'Dress for the water' && r.json.date === day && r.json.onTheDay === false && r.json.stops.length === 0, 'before the day the link shows the teaser and the date, and no stops')
  check(!r.text.includes(plan.name) && !r.text.includes('Efua') && !r.text.includes('Yaw') && !r.text.includes(surpriseGroup) && !/Pesewas/.test(r.text), 'no plan name, names, group link or prices')
  r = await call('GET', `/s/${link}`)
  check(r.status === 200 && r.text.includes('Keep Saturday free.') && r.text.includes('noindex'), 'the guest of honour\'s page is server-rendered, not indexed')
  // On the day: the trip moved to today, all at once with no time set, so every stop is sealed until an organiser opens it
  await db.query("UPDATE group_plan SET plan = jsonb_set(plan, '{date}', to_jsonb(current_date::text)) WHERE code = $1", [surpriseGroup])
  await act(surpriseGroup, surpriseEfua, { do: 'surprise', on: true, forName: 'Kojo', tease: 'Keep Saturday free.', reveal: 'all' })
  r = await act(surpriseGroup, surpriseEfua, { do: 'clue', stop: cruise, clue: 'Bring sunglasses' })
  check(r.status === 200, `an organiser sets a clue (${r.status})`)
  r = await call('GET', `/api/surprise/${link}`)
  const sealed = r.json?.stops ?? []
  check(r.json?.onTheDay === true && sealed.length === stops.length && sealed.every(x => x.open === false && !('label' in x)) && sealed.some(x => x.clue === 'Bring sunglasses'), 'on the day every stop is sealed, with no label, and the clue shows')
  check(!stops.some(x => r.text.includes(x.label)), 'no stop\'s name in the answer while sealed')
  r = await act(surpriseGroup, surpriseEfua, { do: 'open', stop: cruise })
  surpriseSv = (await call('GET', `/api/surprise/${link}`)).json
  check(surpriseSv.stops.filter(x => x.open).length === 1 && surpriseSv.stops.find(x => x.open)?.label === stops[1].label, 'an organiser opens one stop early: only that one shows')
  await act(surpriseGroup, surpriseEfua, { do: 'open', stop: 'all' })
  check((await call('GET', `/api/surprise/${link}`)).json.stops.every(x => x.open), 'Open it all now opens every stop')
  r = await act(surpriseGroup, surpriseEfua, { do: 'surprise', on: false })
  check(r.status === 200 && (await call('GET', `/api/surprise/${link}`)).status === 404 && (await call('GET', `/api/groups/${surpriseGroup}`)).json.locked === false, 'turned off: the link is gone and the plan reads as before')
  check((await call('POST', `/api/groups/${surpriseGroup}/join`, { firstName: 'Kojo', phone: '+44 7700 900232' })).status === 200, 'turned off: their number is forgotten and can join')

  console.log('== forgetting 60 days after the trip')
  const nightly = new PgBoss({ connectionString: url })
  nightly.on('error', () => {})
  await nightly.start()
  await db.query('UPDATE group_member SET flights = $2 WHERE group_id = (SELECT id FROM group_plan WHERE code = $1)', [groupCode, JSON.stringify({ in: { flight: 'KL 589', at: '08:10', date: day, people: 1, childSeats: 0, bags: 1 } })])
  await db.query('UPDATE group_plan SET ends_on = current_date - 61, wishes = $2 WHERE code = $1', [groupCode, JSON.stringify([{ at: '', text: 'A cot, please', by: null }])])
  await nightly.send('groups.forget', {})
  let gone = false
  for (let i = 0; i < 30 && !gone; i++) {
    await new Promise(res => setTimeout(res, 1000))
    gone = (await db.query('SELECT forgotten_at FROM group_plan WHERE code = $1', [groupCode])).rows[0]?.forgotten_at != null
  }
  await nightly.stop({ graceful: false })
  const left = (await db.query("SELECT count(*)::int AS n FROM group_member m JOIN group_plan g ON g.id = m.group_id WHERE g.code = $1 AND (m.first_name <> 'Guest' OR m.phone IS NOT NULL OR m.token_hash IS NOT NULL OR m.flights IS NOT NULL)", [groupCode])).rows[0].n
  const said = (await db.query("SELECT count(*)::int AS n FROM group_comment c JOIN group_plan g ON g.id = c.group_id WHERE g.code = $1 AND c.body <> ''", [groupCode])).rows[0].n
  check(gone && left === 0 && said === 0, `the nightly job forgot everyone and every comment (forgotten ${gone}, names, numbers or flights left ${left}, comments left ${said})`)
  const listed = (await db.query("SELECT count(*)::int AS n FROM group_traveller t JOIN group_plan g ON g.id = t.group_id WHERE g.code = $1 AND (t.first_name <> 'Guest' OR t.note IS NOT NULL OR t.skips <> '[]'::jsonb)", [groupCode])).rows[0].n
  check((await db.query('SELECT wishes FROM group_plan WHERE code = $1', [groupCode])).rows[0].wishes === null, 'and the wishes for the host (#868)')
  check(listed === 0, `and everyone on the list: no names, notes or choices left (${listed})`)
  r = await call('GET', `/api/groups/${groupCode}`)
  check(r.status === 404, `a forgotten plan's link is 404 (${r.status})`)
  const codes = (await db.query('SELECT phone_hash, code_hash FROM group_join_code')).rows
  check(codes.every(x => /^[0-9a-f]{64}$/.test(x.phone_hash) && /^[0-9a-f]{64}$/.test(x.code_hash)), 'codes are kept as hashes only')

  // A plan for the axe and Lighthouse steps, with a question, votes and a comment on it (a number outside Ghana needs no code)
  r = await call('POST', '/api/groups', { plan, wishes: [{ at: '', text: 'A cot, please' }, { at: '15:00', text: 'Somewhere quiet to nap' }], firstName: 'Ama', phone: '+44 7700 900200' })
  pageCode = r.json?.code
  const org = r.json?.token
  await act(pageCode, org, { do: 'ask', stop: cruise, kind: 'time', times: ['10:00', '14:00'] })
  const pq = (await call('GET', `/api/groups/${pageCode}`)).json.questions[0]
  const friend = (await call('POST', `/api/groups/${pageCode}/join`, { firstName: 'Kojo', phone: '+44 7700 900201' })).json?.token
  await act(pageCode, friend, { do: 'vote', question: pq.id, option: 't1400' })
  await act(pageCode, friend, { do: 'comment', target: `question:${pq.id}`, body: 'Later please' })
  await act(pageCode, org, { do: 'coming' })
  await act(pageCode, friend, { do: 'coming' })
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
  // A plan on Ask to join, as someone outside sees it (#1130)
  r = await call('POST', '/api/groups', { plan, joinBy: 'ask', firstName: 'Ama', phone: '+44 7700 900222' }, undefined, '10.96.1.2')
  askPage = r.json?.code
  check((await call('GET', `/g/${askPage}`)).text.includes('Ask to join'), 'a plan people ask to join for the page checks')
  writeFileSync('.group-page', `/g/${pageCode} /s/${sLink} /g/${surpriseLater} /s/${laterLink} /g/${askPage}\n`)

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
  await db.query('DELETE FROM group_plan WHERE code = ANY($1)', [askGroups.filter(Boolean)])
  if (pageCode && process.env.KEEP_GROUP !== '1') await db.query('DELETE FROM group_plan WHERE code = $1', [pageCode])
  if (process.env.KEEP_GROUP !== '1') await db.query('DELETE FROM group_plan WHERE code = ANY($1)', [[surprisePage, surpriseLater, askPage].filter(Boolean)])
  if (splitGroup) {
    await db.query('DELETE FROM payer_reminder WHERE booking_id IN (SELECT b.id FROM booking b JOIN group_plan g ON g.id = b.group_plan_id WHERE g.code = $1)', [splitGroup])
    await db.query('DELETE FROM booking WHERE group_plan_id = (SELECT id FROM group_plan WHERE code = $1)', [splitGroup])
    await db.query('DELETE FROM group_plan WHERE code = $1', [splitGroup])
    await db.query('DELETE FROM slot WHERE product_id = (SELECT id FROM product WHERE slug = $1)', [PRICED_A])
  }
  await db.query('DELETE FROM group_join_code WHERE created_at >= $1', [started])
  await db.query('DELETE FROM product WHERE slug IN ($1, $2)', [PRICED_A, PRICED_B])
  await db.end()
  arkesel.close()
}

if (failures.length) {
  console.error(`\n${failures.length} group check(s) failed`)
  process.exit(1)
}
console.log('\nAll group checks passed')
