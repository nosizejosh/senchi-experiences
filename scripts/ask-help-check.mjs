#!/usr/bin/env node
/**
 * Ask Help end to end (#666, D269), against a running server started with
 * Ask Help on and the concierge's stand-in model on this port:
 *   NUXT_HELP_ASK_ENABLED=true NUXT_CONCIERGE_API_KEY=<anything>
 *   NUXT_CONCIERGE_API_BASE=http://localhost:4013
 * The stand-in speaks Anthropic's Messages API and answers by the question,
 * so what is checked is the site: who is offered it, what reaches the model
 * (the question without contact details and sections this reader may read,
 * nothing else), an answer linking real sections, "not covered" from the
 * model and without it, a provider failure, the day's limit, the cap, the
 * counters, the Origin, and System → Concierge's Ask Help with its audited
 * list and two-step sign-in to change.
 *
 * Usage: node scripts/ask-help-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD. Removes the people it made and their
 * questions, and puts the month's counters back. Refuses to run when
 * NODE_ENV=production.
 */
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, person } from './lib/money-test.mjs'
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
// It puts the month's counters back as they were: only on a database of its own (CI's, or a local one)
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) {
  console.error('Run this only against a local database: it resets the month\'s Ask Help counters when it ends')
  process.exit(2)
}
const PORT = Number(process.env.CONCIERGE_STANDIN_PORT || 4013)
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const suffix = randomUUID().slice(0, 6)
const month = `${new Date().toISOString().slice(0, 7)}-01`
const PHONE = '024 555 0177'

/* The stand-in model: every request kept; answers by the question's words */
const seen = []
const model = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    const body = JSON.parse(raw || '{}')
    seen.push({ path: req.url, key: req.headers['x-api-key'], raw, body })
    const said = String(body.messages?.at(-1)?.content ?? '')
    const question = said.slice(said.lastIndexOf('Question:'))
    const send = (text, status = 200, stop = 'end_turn') => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(status === 200 ? { stop_reason: stop, content: [{ type: 'text', text }], usage: { input_tokens: 2400, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 90 } } : { error: { type: 'overloaded_error' } }))
    }
    if (question.includes('break')) return send('', 529)
    if (question.includes('stops short')) return send('1. Open the report [1]', 200, 'max_tokens')
    if (question.includes('moon')) return send('NOT_COVERED')
    if (question.includes('invent')) return send('Just press the big green button.')
    return send('1. Open the report screen for the test [1].\n2. Add up to 5 screenshots of where it went wrong [1] [9].')
  })
})
await new Promise(r => model.listen(PORT, '127.0.0.1', r))

const admin = person(H)
const tester = person(H)
const host = person(H)
const signedOut = person(H)
const made = []
let savedSpend
let savedSetting
let twoStepWas = true
let saved = false
let r

async function makePerson(call, email, ip) {
  r = await admin('POST', '/api/auth/admin/create-user', { email, password: 'Ask-Help-Passw0rd!', name: `Ask ${suffix}`, role: 'user' }, '10.66.0.1')
  if (r.status !== 200) throw new Error(`create-user ${email}: ${r.status} ${r.text.slice(0, 120)}`)
  const id = (await db.query(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).rows[0]?.id
  if (!id) throw new Error(`no user for ${email}`)
  made.push(id)
  r = await call('POST', '/api/auth/sign-in/email', { email, password: 'Ask-Help-Passw0rd!' }, ip)
  if (r.status !== 200) throw new Error(`sign-in ${email}: ${r.status}`)
  return id
}
const ask = (call, question, ip, more) => call('POST', '/api/manual/ask', { question }, ip, more)

try {
  savedSpend = (await db.query(`SELECT * FROM help_spend WHERE month = $1`, [month])).rows[0] ?? null
  savedSetting = (await db.query(`SELECT value FROM platform_setting WHERE key IN ('help.ask', 'rules.ask_help')`)).rows[0]?.value ?? null
  if (savedSetting) throw new Error('Ask Help settings are already saved on this database: run this check on a test database only')

  console.log('== migration 0082 keeps settings saved before the move (#670, D278)')
  // 0082's own SQL on a stored help.ask and its history, inside a transaction that is rolled back
  await db.query('BEGIN')
  try {
    const old = { capCedis: 125, alertPercent: 83, perPersonPerDay: 7, testers: false, hosts: true, partners: false }
    await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('help.ask', $1, now())`, [old])
    await db.query(`INSERT INTO setting_change (id, key, before, after, reason) VALUES (gen_random_uuid(), 'help.ask', NULL, $1, 'ask-help-check migration')`, [old])
    for (const statement of readFileSync(new URL('../supabase/migrations/0082_ask_help_rules.sql', import.meta.url), 'utf8').split('--> statement-breakpoint')) await db.query(statement)
    const copied = (await db.query(`SELECT value FROM platform_setting WHERE key = 'rules.ask_help'`)).rows[0]?.value
    const want = { capCedis: 125, alertPercent: 83, perPersonPerDay: 7, testers: 'off', hosts: 'on', partners: 'off' }
    check(JSON.stringify(Object.keys(want).map(k => copied?.[k])) === JSON.stringify(Object.values(want)) && Object.keys(copied ?? {}).length === 6, `the values are copied, true and false as on and off (got ${JSON.stringify(copied)})`)
    const history = (await db.query(`SELECT before, after FROM setting_change WHERE key = 'rules.ask_help' AND reason = 'ask-help-check migration'`)).rows
    check(history.length === 1 && history[0].before === null && history[0].after?.hosts === 'on' && history[0].after?.testers === 'off', `the history is copied (got ${JSON.stringify(history)})`)
    for (const statement of readFileSync(new URL('../supabase/migrations/0082_ask_help_rules.sql', import.meta.url), 'utf8').split('--> statement-breakpoint')) await db.query(statement)
    const twice = Number((await db.query(`SELECT count(*) FROM setting_change WHERE key = 'rules.ask_help'`)).rows[0].count)
    check(twice === 1, `run again, it copies nothing more (got ${twice} history rows)`)
  }
  finally {
    await db.query('ROLLBACK')
  }
  r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword }, '10.66.0.1')
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const testerId = await makePerson(tester, `ask-tester-${suffix}@example.test`, '10.66.1.1')
  await db.query(`INSERT INTO tester (id, user_id, status) VALUES (gen_random_uuid(), $1, 'active')`, [testerId])
  const hostId = await makePerson(host, `ask-host-${suffix}@example.test`, '10.66.2.1')
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $1, 'owner', now() FROM organization WHERE slug = 'senchi'`, [hostId])

  console.log('== who may ask')
  r = await signedOut('GET', '/api/manual/ask')
  check(r.status === 401, `signed out: status 401 (got ${r.status})`)
  r = await signedOut('POST', '/api/manual/ask', { question: 'how do I report' })
  check(r.status === 401, `signed out: asking 401 (got ${r.status})`)
  r = await tester('GET', '/api/manual/ask', undefined, '10.66.1.1')
  check(r.status === 200 && r.json?.on === true && r.json.provider === 'Anthropic', `a tester is offered it, with the provider's name (got ${r.text})`)
  r = await host('GET', '/api/manual/ask', undefined, '10.66.2.1')
  check(r.status === 200 && r.json?.on === false && !('why' in (r.json ?? {})), `a host isn't offered it by default, and isn't told why (got ${r.text})`)
  let n = seen.length
  r = await ask(host, 'how do I refund a guest', '10.66.2.1')
  check(r.status === 200 && r.json?.ended === 'off' && seen.length === n, `a host asking anyway: off, and the model isn't asked (got ${r.text})`)
  await db.query(`UPDATE tester SET status = 'paused' WHERE user_id = $1`, [testerId])
  r = await tester('GET', '/api/manual/ask', undefined, '10.66.1.1')
  check(r.json?.on === false, `a paused tester isn't offered it (got ${r.text})`)
  n = seen.length
  r = await ask(tester, 'how do I add a screenshot to my report', '10.66.1.1')
  check(r.json?.ended === 'off' && seen.length === n, `a paused tester asking anyway: off, no model call (got ${r.text})`)
  r = await tester('GET', '/api/manual/search?q=screenshot', undefined, '10.66.1.1')
  check(r.json?.results?.some(x => x.slug === 'lab-reporting'), 'a paused tester still reads and searches their pages')
  await db.query(`UPDATE tester SET status = 'active' WHERE user_id = $1`, [testerId])
  r = await tester('POST', '/api/manual/ask', { question: 'how do I report' }, '10.66.1.1', { origin: 'https://elsewhere.example' })
  check(r.status === 403, `asking from another site's page: 403 (got ${r.status})`)

  console.log('== an answer from the manual, linking real sections')
  n = seen.length
  r = await ask(tester, `how do I add a screenshot to my report? call me on ${PHONE}`, '10.66.1.1')
  const sent = seen[n]
  check(r.status === 200 && r.json?.covered === true && /went wrong \[1\]\.$/.test(r.json.text) && !r.json.text.includes('[9]'), `an answer with its citations, a citation to a section it wasn't given taken out (got ${r.text.slice(0, 200)})`)
  check(r.json?.sources?.length === 1 && r.json.sources[0].n === 1 && r.json.sources[0].slug === 'lab-reporting' && r.json.sources[0].anchor === 'screenshots-and-recordings', `the source is Reporting a test › Screenshots and recordings (got ${JSON.stringify(r.json?.sources)})`)
  r = await tester('GET', `/api/manual/${r.json?.sources?.[0]?.slug}`, undefined, '10.66.1.1')
  check(r.status === 200 && String(r.json?.html).includes('id="screenshots-and-recordings"'), `the linked section is a real section the tester can open (got ${r.status})`)
  check(!!sent && sent.path === '/v1/messages' && sent.key === 'ci-concierge-dummy' && !('tools' in sent.body), `one call to the concierge's provider with its key, and no tools (got ${sent?.path})`)
  const message = String(sent?.body?.messages?.at(-1)?.content ?? '')
  check(message.includes('[1] Reporting a test, and a failure with evidence › Screenshots and recordings') && message.includes('Question: how do I add a screenshot'), 'the model got the section and the question')
  check(!message.includes('555 0177') && !message.includes('0177') && message.includes('[number removed]'), 'the phone number was taken out before it went')
  check(!/ask-tester-|Ask [0-9a-f]{6}|tester_id|user_id|example\.test/.test(sent?.raw ?? '') && !sent?.raw?.includes(testerId), 'nothing about the person reached the model: no name, email or id')
  check(!/Payments console|Platform switches|Audit log|NUXT_|82Brands\)/.test(message), 'no staff page or staff section reached the model for a tester')
  const stored = (await db.query(`SELECT question, outcome, sources, sections_sent, cost_micro_usd FROM help_question WHERE user_id = $1 ORDER BY asked_at DESC LIMIT 1`, [testerId])).rows[0]
  check(stored?.outcome === 'answered' && !stored.question.includes('0177') && stored.sources.length === 1 && stored.sections_sent >= 1 && Number(stored.cost_micro_usd) > 0, `kept: the question without the number, answered, its section and cost (got ${JSON.stringify(stored)})`)

  console.log('== not covered: from the model, a reply that cites nothing, and when search finds nothing')
  n = seen.length
  r = await ask(tester, 'how do I report the moon landing', '10.66.1.1')
  check(r.status === 200 && r.json?.covered === false && r.json.text === 'The manual doesn\'t cover that yet.' && r.json.sources?.length === 0 && seen.length === n + 1, `the model asked, and its NOT_COVERED: the fixed line (got ${r.text}, ${seen.length - n} calls)`)
  n = seen.length
  r = await ask(tester, 'invent a report step for me', '10.66.1.1')
  check(r.status === 200 && r.json?.covered === false && seen.length === n + 1, `the model asked, and a reply that cites no section is not shown (got ${r.text}, ${seen.length - n} calls)`)
  n = seen.length
  r = await ask(tester, 'zzqx flibbert quorble', '10.66.1.1')
  check(r.status === 200 && r.json?.covered === false && seen.length === n, `nothing in the manual: not covered, and the model isn't asked (got ${r.text})`)
  const nc = (await db.query(`SELECT count(*)::int AS n FROM help_question WHERE user_id = $1 AND outcome = 'not_covered'`, [testerId])).rows[0].n
  check(nc === 3, `all three kept as not covered, to show where the manual is thin (got ${nc})`)

  console.log('== a provider failure')
  r = await ask(tester, 'how do I report when it will break', '10.66.1.1')
  check(r.status === 200 && r.json?.ended === 'error' && /couldn't answer/.test(r.json.message), `a fixed line, not an error page (got ${r.text})`)

  r = await ask(admin, 'how do I report when it stops short', '10.66.0.1') // not the tester: six questions a minute each
  check(r.status === 200 && r.json?.ended === 'error', `an answer that stopped part way is no answer, and doesn't say the manual lacks it (#1280) (got ${r.text})`)

  console.log('== the day\'s limit and the month\'s cap')
  await db.query(`INSERT INTO help_question (id, user_id, readers, question, outcome) SELECT gen_random_uuid(), $1, '{tester}', 'filler', 'not_covered' FROM generate_series(1, 20)`, [testerId])
  n = seen.length
  r = await ask(tester, 'how do I add a screenshot to my report', '10.66.1.1')
  check(r.status === 200 && r.json?.ended === 'limit' && seen.length === n, `past 20 today: the fixed line, no model call (got ${r.text})`)
  await db.query(`DELETE FROM help_question WHERE user_id = $1 AND question = 'filler'`, [testerId])
  const spend = (await db.query(`SELECT questions, answered, not_covered, errors, cost_micro_usd FROM help_spend WHERE month = $1`, [month])).rows[0]
  const before = savedSpend ?? { questions: 0, answered: 0, not_covered: 0, errors: 0 }
  check(spend && spend.questions - before.questions === 6 && spend.answered - before.answered === 1 && spend.not_covered - before.not_covered === 3 && spend.errors - before.errors === 2, `the month counted 6 questions: 1 answered, 3 not covered, 2 failed (got ${JSON.stringify(spend)})`)
  await db.query(`UPDATE help_spend SET cost_micro_usd = 100000000000 WHERE month = $1`, [month])
  r = await tester('GET', '/api/manual/ask', undefined, '10.66.1.1')
  check(r.json?.on === false, `over the cap: the box goes (got ${r.text})`)
  n = seen.length
  r = await ask(tester, 'how do I add a screenshot to my report', '10.66.1.1')
  check(r.status === 200 && r.json?.ended === 'cap' && /search the manual/i.test(r.json.message) && seen.length === n, `over the cap: search instead, no model call (got ${r.text})`)
  r = await tester('GET', '/api/manual/search?q=screenshot', undefined, '10.66.1.1')
  check(r.status === 200 && r.json?.results?.length > 0, 'search still works at the cap')

  console.log('== System → Concierge: Ask Help')
  r = await signedOut('GET', '/api/admin/ask-help')
  check(r.status === 401, `signed out: 401 (got ${r.status})`)
  r = await tester('GET', '/api/admin/ask-help', undefined, '10.66.1.1')
  check(r.status === 403, `a tester: 403 (got ${r.status})`)
  const audit0 = Number((await db.query(`SELECT count(*) FROM audit_log WHERE action = 'help.questions_read'`)).rows[0].count)
  r = await admin('GET', '/api/admin/ask-help', undefined, '10.66.0.1')
  check(r.status === 200 && r.json?.status?.enabled === true && r.json.status.standIn === true && r.json.month?.state === 'over' && r.json.month.capPesewas === 10_000, `the figures: on, stand-in, over the default GH₵100 cap (got ${r.status} ${r.text.slice(0, 200)})`)
  check(r.json?.questions?.some(q => q.question.includes('moon') && q.outcome === 'not_covered') && !r.text.includes('555 0177') && !r.text.includes('5550177') && !r.text.includes('ci-concierge-dummy'), 'the unanswered questions are listed; no number, no key')
  const audit1 = Number((await db.query(`SELECT count(*) FROM audit_log WHERE action = 'help.questions_read'`)).rows[0].count)
  check(audit1 === audit0 + 1, 'opening the list is in the audit log')
  const adminEmail = adminEmails.split(',')[0].trim()
  twoStepWas = (await db.query(`SELECT two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])).rows[0]?.two_factor_enabled === true
  // The settings are `rules.ask_help` on D268's pattern (#670, D278)
  r = await signedOut('GET', '/api/admin/rules/ask_help')
  check(r.status === 401 || r.status === 403, `the settings signed out: refused (got ${r.status})`)
  r = await tester('GET', '/api/admin/rules/ask_help', undefined, '10.66.1.1')
  check(r.status === 403, `the settings for a tester: 403 (got ${r.status})`)
  r = await admin('GET', '/api/admin/rules/ask_help', undefined, '10.66.0.1')
  check(r.status === 200 && r.json?.settings?.capCedis === 100 && r.json.settings.testers === 'on' && r.json.settings.hosts === 'off' && r.json.settings.partners === 'off' && r.json.fields?.length === 6, `the settings: the defaults, six fields (got ${r.status} ${r.text.slice(0, 200)})`)
  const basedOn = r.json?.updatedAt ?? null
  const next = { capCedis: 150, alertPercent: 80, perPersonPerDay: 20, testers: 'on', hosts: 'on', partners: 'off' }
  if (!twoStepWas) {
    r = await admin('PUT', '/api/admin/rules/ask_help', { settings: next, reason: 'ask-help-check', basedOn }, '10.66.0.1')
    check(r.status === 403, `without two-step sign-in: 403 (got ${r.status})`)
    // The rest needs a sys-admin with two-step sign-in: the flag the server reads, set for this check and put back
    await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  }
  r = await admin('PUT', '/api/admin/rules/ask_help', { settings: { ...next, capCedis: 5001 }, reason: 'ask-help-check', basedOn }, '10.66.0.1')
  check(r.status === 422 && /Monthly cap/.test(r.text), `a cap out of bounds: 422 (got ${r.status} ${r.text.slice(0, 100)})`)
  r = await admin('PUT', '/api/admin/rules/ask_help', { settings: { ...next, hosts: true }, reason: 'ask-help-check', basedOn }, '10.66.0.1')
  check(r.status === 422, `a setting of the wrong kind: 422, not the default (got ${r.status})`)
  r = await admin('PUT', '/api/admin/rules/ask_help', { settings: { capCedis: 150 }, reason: 'ask-help-check', basedOn }, '10.66.0.1')
  check(r.status === 422, `every setting must be sent: 422 (got ${r.status})`)
  r = await admin('PUT', '/api/admin/rules/ask_help', { settings: next, reason: 'ask-help-check', basedOn: '2020-01-01T00:00:00.000Z' }, '10.66.0.1')
  check(r.status === 409, `a stale version: 409 (got ${r.status})`)
  r = await admin('PUT', '/api/admin/rules/ask_help', { settings: next, reason: 'ask-help-check', basedOn }, '10.66.0.1')
  const said = (r.json?.changes ?? []).map(c => `${c.label}: ${c.before} → ${c.after}`)
  check(r.status === 200 && said.includes('Monthly cap: GH₵100 → GH₵150') && said.includes('Offered to hosts: Off → On'), `a save: 200 with its changes (got ${r.status} ${r.text.slice(0, 160)})`)
  saved = true
  r = await admin('GET', '/api/admin/rules/ask_help', undefined, '10.66.0.1')
  check(r.json?.settings?.capCedis === 150 && r.json.history?.[0]?.reason === 'ask-help-check' && r.json.history[0].changes.length === 2, `the history has who, why and what changed (got ${JSON.stringify(r.json?.history?.[0])})`)
  r = await admin('GET', '/api/admin/ask-help', undefined, '10.66.0.1')
  check(r.json?.month?.capPesewas === 15_000, `the month's figures follow the new cap (got ${r.json?.month?.capPesewas})`)
  r = await admin('PUT', '/api/admin/ask-help', { settings: next, reason: 'ask-help-check', basedOn: null }, '10.66.0.1')
  check(r.status === 404 || r.status === 405, `the old address no longer saves (got ${r.status})`)
  const audited = Number((await db.query(`SELECT count(*) FROM audit_log WHERE action = 'rules.settings_changed' AND target_id = 'rules.ask_help' AND details LIKE '%ask-help-check%'`)).rows[0].count)
  check(audited >= 1, 'the save is in the audit log')
  // The host is offered it within 15 seconds (each process keeps the settings that long)
  await new Promise(res => setTimeout(res, 16_000))
  await db.query(`UPDATE help_spend SET cost_micro_usd = 0 WHERE month = $1`, [month])
  r = await host('GET', '/api/manual/ask', undefined, '10.66.2.1')
  check(r.json?.on === true, `with hosts switched on, the host is offered it (got ${r.text})`)
  r = await admin('GET', '/admin/82brands/system/concierge', undefined, '10.66.0.1')
  check(r.status === 200 && r.text.includes('Ask Help'), `System → Concierge shows Ask Help (got ${r.status})`)
}
catch (e) {
  check(false, `Ask Help check stopped: ${e.message}`)
}
finally {
  if (!twoStepWas) await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmails.split(',')[0].trim()])
  if (saved && !savedSetting) {
    await db.query(`DELETE FROM platform_setting WHERE key = 'rules.ask_help'`)
    await db.query(`DELETE FROM setting_change WHERE key = 'rules.ask_help' AND reason = 'ask-help-check'`)
  }
  if (made.length) {
    await db.query(`DELETE FROM help_question WHERE user_id = ANY($1::text[])`, [made])
    await db.query(`DELETE FROM help_question WHERE question LIKE '%stops short%'`) // the admin's, who stays
    await db.query(`DELETE FROM member WHERE user_id = ANY($1::uuid[])`, [made])
    await db.query(`DELETE FROM tester WHERE user_id = ANY($1::uuid[])`, [made])
    await db.query(`DELETE FROM session WHERE user_id = ANY($1::uuid[])`, [made]).catch(() => {})
    await db.query(`DELETE FROM account WHERE user_id = ANY($1::uuid[])`, [made]).catch(() => {})
    await db.query(`DELETE FROM "user" WHERE id = ANY($1::uuid[])`, [made]).catch(() => {})
  }
  if (savedSpend) {
    await db.query(`UPDATE help_spend SET questions = $2, answered = $3, not_covered = $4, errors = $5, input_tokens = $6, cached_tokens = $7, output_tokens = $8, cost_micro_usd = $9, alerted_near_at = $10, alerted_cap_at = $11 WHERE month = $1`,
      [month, savedSpend.questions, savedSpend.answered, savedSpend.not_covered, savedSpend.errors, savedSpend.input_tokens, savedSpend.cached_tokens, savedSpend.output_tokens, savedSpend.cost_micro_usd, savedSpend.alerted_near_at, savedSpend.alerted_cap_at])
  }
  else await db.query(`DELETE FROM help_spend WHERE month = $1`, [month])
  await db.end()
  model.close()
}

if (failures.length) {
  console.error(`\n${failures.length} Ask Help check(s) failed`)
  process.exit(1)
}
console.log('\nAsk Help checks passed')
