#!/usr/bin/env node
/**
 * The AI concierge end to end (#61, D248 to D252), against a running server
 * started with the concierge on and a stand-in model on this port:
 *   NUXT_CONCIERGE_ENABLED=true NUXT_CONCIERGE_API_KEY=<anything>
 *   NUXT_CONCIERGE_API_BASE=http://localhost:4013
 * The stand-in speaks Anthropic's Messages API and follows a script keyed on
 * the guest's words, so what is checked is the site: the switch, the plan
 * the model sees, contact details taken out before it does, the tools and
 * the engine's prices, the plan change the planner gets, the limits, the cap
 * and its alert, the counters, System → Concierge and its audited reads.
 *
 * Usage: node scripts/concierge-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Removes what it
 * made and puts the settings and the month's counters back. Refuses to run
 * when NODE_ENV=production.
 */
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, inDays, person, sleep } from './lib/money-test.mjs'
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
const PORT = Number(process.env.CONCIERGE_STANDIN_PORT || 4013)

const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const suffix = randomUUID().slice(0, 6)
const STOP = `test-concierge-stop-${suffix}`
const PHONE = '024 555 0193'
const NAME = 'Kwabena Darkwah'
const EMAIL = `concierge-${suffix}@example.test`
const month = `${new Date().toISOString().slice(0, 7)}-01`

/* The stand-in model: every request kept, answers scripted by the guest's last words */
const seen = []
function lastGuestText(body) {
  const users = body.messages.filter(m => m.role === 'user' && typeof m.content === 'string')
  return users.at(-1)?.content ?? ''
}
const model = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    const body = JSON.parse(raw || '{}')
    seen.push({ path: req.url, key: req.headers['x-api-key'], body: raw })
    const usage = { input_tokens: 300, cache_read_input_tokens: 5900, cache_creation_input_tokens: 0, output_tokens: 40 }
    const send = (content, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(status === 200 ? { content, usage } : { error: { type: 'overloaded_error' } }))
    }
    const last = body.messages.at(-1)
    // After a tool: answer with the amount the engine gave, exactly
    if (Array.isArray(last?.content) && last.content[0]?.type === 'tool_result') {
      const out = JSON.parse(last.content[0].content)
      if (out.nowOnScreen) return send([{ type: 'text', text: `For three it comes to ${out.nowOnScreen.total}.` }])
      if (out.shown) return send([{ type: 'text', text: 'A person can help: tap the button.' }])
      return send([{ type: 'text', text: `The tool said: ${JSON.stringify(out).slice(0, 80)}` }])
    }
    const said = lastGuestText(body)
    if (said.includes('price it')) return send([{ type: 'tool_use', id: 'tu_1', name: 'change_plan', input: { guests: 3, stops: [STOP] } }])
    if (said.includes('a person')) return send([{ type: 'tool_use', id: 'tu_2', name: 'ask_a_person', input: {} }])
    if (said.includes('break')) return send(null, 529)
    return send([{ type: 'text', text: 'Happy to help.' }])
  })
})
await new Promise(r => model.listen(PORT, '127.0.0.1', r))

const guest = person(H)
const admin = person(H)
const signedOut = person(H)
const device = randomUUID()
const plan = (o = {}) => ({ date: inDays(32), guests: 2, stops: [{ product: STOP }], ...o })
const chat = (body, ip = '10.61.0.1') => guest('POST', '/api/concierge/chat', { theme: 'lake-day-out', device, plan: plan(), ...body }, ip)
let productId = null
let savedSettings
let savedSpend
const made = new Set()
/** System → Concierge's limits as they were, put back (#665) */
let limitsWas

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  savedSettings = (await db.query(`SELECT value FROM platform_setting WHERE key = 'concierge'`)).rows[0]?.value ?? null
  savedSpend = (await db.query(`SELECT * FROM concierge_spend WHERE month = $1`, [month])).rows[0] ?? null
  if (savedSettings) {
    await db.query(`DELETE FROM platform_setting WHERE key = 'concierge'`)
    await sleep(16_000) // each server process keeps the settings 15 seconds
  }
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Concierge check boat', 'per_person', 30000, 'instant', 'published', true, true, current_date) RETURNING id`, [host, STOP])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 20, current_date)`, [host, productId])

  console.log('== on, and who runs the model')
  let r = await guest('GET', '/api/concierge/status')
  check(r.status === 200 && r.json?.on === true && r.json.provider?.name === 'Anthropic' && Object.keys(r.json).sort().join() === 'keepDays,on,provider', `status: on, Anthropic, nothing else (got ${r.status} ${r.text.slice(0, 120)})`)
  r = await guest('GET', '/privacy')
  check(r.status === 200 && r.text.includes('id="concierge"') && r.text.includes('Anthropic'), 'the privacy notice names the provider in use')

  console.log('== a message: the engine\'s price, contact details never sent')
  r = await guest('POST', '/api/concierge/chat', { theme: 'lake-day-out', device, plan: plan(), message: 'x'.repeat(2001) }, '10.61.0.1')
  check(r.status === 400, `a message over 2,000 characters (the setting's top) is refused (got ${r.status})`)
  r = await chat({ message: `I'm ${NAME}, it's my wife Xanthe's birthday. Please price it for three of us. Call me on ${PHONE} or ${EMAIL}, my booking SNCH-AB12CD` })
  const quote = await guest('POST', '/api/plan/quote', { theme: 'lake-day-out', date: inDays(32), guests: 3, stops: [STOP] }, '10.61.0.2')
  const total = quote.json?.totalPesewas
  check(quote.status === 200 && total === 90000, `the engine prices 3 × GH₵300 at GH₵900 (got ${quote.status} ${total})`)
  check(r.status === 200 && r.json?.reply === 'For three it comes to GH₵900.', `the reply carries the engine's total as the tool wrote it (got ${r.status} ${r.text.slice(0, 160)})`)
  check(r.json?.plan?.guests === 3 && r.json.plan.stops?.[0]?.product === STOP && r.json.plan.labels?.[STOP] === 'Concierge check boat', 'the plan change comes back for the planner, with the engine\'s names')
  check(typeof r.json?.conversation?.id === 'string' && typeof r.json.conversation.token === 'string' && r.json.turnsLeft === 19, 'a new conversation and its token, 19 messages left')
  check(JSON.stringify(r.json?.removed?.slice().sort()) === JSON.stringify(['code', 'email', 'name', 'phone']), `the guest is told contact details and names were taken out (got ${JSON.stringify(r.json?.removed)})`)
  const convo = r.json?.conversation
  if (convo?.id) made.add(convo.id)
  const allSent = seen.map(s => s.body).join('\n')
  check(seen.length === 2 && seen.every(s => s.path === '/v1/messages' && s.key === process.env.NUXT_CONCIERGE_API_KEY), `two model calls, to the stand-in, with the key (got ${seen.length})`)
  check(!allSent.includes('555 0193') && !allSent.includes('5550193') && !allSent.includes(EMAIL) && !allSent.includes('AB12CD'), 'no phone number, email or booking code reached the model')
  check(!/Kwabena|Darkwah|Xanthe/i.test(allSent) && allSent.includes('I\'m [name removed], it\'s my wife [name removed]\'s birthday'), 'nor the guest\'s name or the one they gave for somebody else (#1201)')
  check(allSent.includes('[number removed]') && allSent.includes('[email removed]'), 'the model was told they were removed')
  check(allSent.includes('It is not on the water') && allSent.includes('Concierge check boat (' + STOP + ')'), 'the model got the instructions and the plan on screen, as the engine names it')
  check(allSent.includes('"payNow":"GH₵900"') || allSent.includes('GH₵900'), 'the tool answer gave the amount as GH₵, from the engine')

  console.log('== the conversation goes on, by its token only')
  r = await chat({ conversation: { id: convo.id, token: 'x'.repeat(32) }, message: 'hello' })
  check(r.status === 404, `a wrong token is 404 (got ${r.status})`)
  // As a conversation begun before names were taken out has it
  await db.query(`UPDATE concierge_conversation SET messages = jsonb_set(messages, '{0,text}', to_jsonb('This is ${NAME}, for three'::text)) WHERE id = $1`, [convo.id])
  const sentBefore = seen.length
  r = await chat({ conversation: convo, message: 'Can I talk to a person?' })
  check(seen.length > sentBefore && !/Kwabena|Darkwah/.test(seen.slice(sentBefore).map(s => s.body).join()) && seen.at(-1).body.includes('This is [name removed], for three'), 'a name kept in an earlier message doesn\'t go either')
  await db.query(`UPDATE concierge_conversation SET messages = jsonb_set(messages, '{0,text}', to_jsonb('I''m [name removed], [number removed]'::text)) WHERE id = $1`, [convo.id])
  check(r.status === 200 && r.json?.person === true && r.json.reply === 'A person can help: tap the button.' && !r.json.plan, `ask_a_person shows the WhatsApp button (got ${r.text.slice(0, 120)})`)
  check(!r.json?.conversation?.token, 'the token is given once only')

  console.log('== the provider fails: the planner answers instead')
  r = await chat({ conversation: convo, message: 'break please' })
  check(r.status === 200 && r.json?.ended === 'error' && !r.json.reply, `a provider error ends as error, no reply (got ${r.text.slice(0, 120)})`)

  console.log('== what was kept, and counted')
  const row = (await db.query(`SELECT * FROM concierge_conversation WHERE id = $1`, [convo.id])).rows[0]
  const kept = JSON.stringify(row?.messages ?? [])
  check(row?.turns === 3 && row.outcome === 'error' && row.theme === 'lake-day-out' && row.model === 'anthropic:claude-haiku-5-5', `3 messages, the model named, the last ended in a fallback (got ${row?.turns} ${row?.outcome} ${row?.model})`)
  check(!kept.includes('555 0193') && !kept.includes(EMAIL) && kept.includes('[number removed]') && kept.includes('change_plan'), 'kept without contact details, with the tool steps')
  check(!JSON.stringify(row).includes(device), 'the browser\'s id is kept only as a hash')
  const spend = (await db.query(`SELECT * FROM concierge_spend WHERE month = $1`, [month])).rows[0]
  const before = savedSpend ?? { conversations: 0, turns: 0, model_calls: 0, cost_micro_usd: 0, fallbacks: 0 }
  // 4 calls that answered (2 a message, then the failed one used none), each 300 fresh, 5,900 cached and 40 out at Haiku 5.5's prices: 30 + 59 + 20 = 109 millionths
  check(spend && spend.conversations - before.conversations === 1 && spend.turns - before.turns === 3 && spend.model_calls - before.model_calls === 4 && Number(spend.cost_micro_usd) - Number(before.cost_micro_usd) === 436 && spend.fallbacks - before.fallbacks === 1, `the month counts 1 conversation, 3 messages, 4 calls, US$0.000436, 1 fallback (got ${JSON.stringify(spend && { c: spend.conversations, t: spend.turns, calls: spend.model_calls, cost: spend.cost_micro_usd, f: spend.fallbacks })})`)

  console.log('== 20 messages a conversation')
  await db.query(`UPDATE concierge_conversation SET turns = 20 WHERE id = $1`, [convo.id])
  const calls = seen.length
  r = await chat({ conversation: convo, message: 'one more' }, '10.61.0.3')
  check(r.status === 200 && r.json?.ended === 'limit' && /as far as I can chat/.test(r.json.reply) && r.json.turnsLeft === 0 && seen.length === calls, `the 21st message gets the fixed line, no model call (got ${r.text.slice(0, 120)})`)

  console.log('== 5 new conversations a browser a day')
  const other = randomUUID()
  let sixth = null
  for (let i = 0; i < 6; i++) {
    sixth = await guest('POST', '/api/concierge/chat', { theme: 'lake-day-out', device: other, plan: plan(), message: 'hello there' }, `10.61.1.${i + 1}`)
    if (sixth.json?.conversation?.id) made.add(sixth.json.conversation.id)
  }
  check(sixth?.json?.ended === 'limit' && !sixth.json.conversation, `the 6th new conversation from one browser gets the fixed line (got ${sixth?.text.slice(0, 120)})`)

  console.log('== the limits are System → Concierge\'s settings (#665, D277)')
  limitsWas = (await db.query(`SELECT value FROM platform_setting WHERE key = 'rules.concierge_limits'`)).rows[0]?.value ?? null
  await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('rules.concierge_limits', $1, now()) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`, [{ ...(limitsWas ?? {}), turnsPerConversation: 5, conversationsPerDevice: 2 }])
  // The server keeps a group of rules 15 seconds
  await sleep(16_000)
  await db.query(`UPDATE concierge_conversation SET turns = 4 WHERE id = $1`, [convo.id])
  r = await chat({ conversation: convo, message: 'the fifth' }, '10.61.5.1')
  check(r.status === 200 && r.json?.ended !== 'limit' && r.json?.turnsLeft === 0, `with 5 set, the 5th message goes to the model and none are left (got ${r.text.slice(0, 120)})`)
  r = await chat({ conversation: convo, message: 'the sixth' }, '10.61.5.2')
  check(r.json?.ended === 'limit' && /as far as I can chat/.test(r.json.reply ?? ''), `the 6th gets the fixed line (got ${r.text.slice(0, 120)})`)
  // The setting's top, 50, must be one the database takes too (#714): the 41st message used to fail with a 500
  await db.query(`UPDATE platform_setting SET value = $1, updated_at = now() WHERE key = 'rules.concierge_limits'`, [{ ...(limitsWas ?? {}), turnsPerConversation: 50, conversationsPerDevice: 2 }])
  await sleep(16_000)
  // 40 is the most the old check took
  await db.query(`UPDATE concierge_conversation SET turns = 40 WHERE id = $1`, [convo.id])
  r = await chat({ conversation: convo, message: 'the forty-first' }, '10.61.5.3')
  check(r.status === 200 && r.json?.ended !== 'limit' && r.json?.turnsLeft === 9, `with 50 set, the 41st message is answered (got ${r.status} ${r.text.slice(0, 120)})`)
  const third = randomUUID()
  let three = null
  for (let i = 0; i < 3; i++) {
    three = await guest('POST', '/api/concierge/chat', { theme: 'lake-day-out', device: third, plan: plan(), message: 'hello there' }, `10.61.6.${i + 1}`)
    if (three.json?.conversation?.id) made.add(three.json.conversation.id)
  }
  check(three?.json?.ended === 'limit' && !three.json.conversation, `with 2 set, a browser's 3rd conversation of the day gets the fixed line (got ${three?.text.slice(0, 120)})`)
  if (limitsWas === null) await db.query(`DELETE FROM platform_setting WHERE key = 'rules.concierge_limits'`)
  else await db.query(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.concierge_limits'`, [limitsWas])
  limitsWas = undefined
  await sleep(16_000)

  console.log('== 10 messages a minute from one address')
  let limited = null
  for (let i = 0; i < 11; i++) limited = await guest('POST', '/api/concierge/chat', { theme: 'lake-day-out', device: randomUUID(), plan: plan(), message: 'hi' }, '10.61.2.1')
  check(limited?.status === 429, `the 11th message in a minute from one address is 429 (got ${limited?.status})`)
  for (const id of (await db.query(`SELECT id FROM concierge_conversation WHERE last_at > now() - interval '5 minutes'`)).rows.map(x => x.id)) made.add(id)

  console.log('== the cap: an email once, then the planner without the chat')
  await db.query(`INSERT INTO platform_setting (key, value) VALUES ('concierge', $1) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`, [JSON.stringify({ capCedis: 1, alertPercent: 80, inputUsdPerMillion: 100, cachedUsdPerMillion: 100, outputUsdPerMillion: 100, usdToCedis: 12.8 })])
  await db.query(`UPDATE concierge_spend SET cost_micro_usd = 0, alerted_near_at = NULL, alerted_cap_at = NULL WHERE month = $1`, [month])
  await sleep(16_000)
  r = await chat({ message: 'hello again' }, '10.61.3.1')
  if (r.json?.conversation?.id) made.add(r.json.conversation.id)
  check(r.status === 200 && r.json?.reply === 'Happy to help.', `under the cap it answers (got ${r.text.slice(0, 100)})`)
  const capped = (await db.query(`SELECT alerted_cap_at FROM concierge_spend WHERE month = $1`, [month])).rows[0]
  check(!!capped?.alerted_cap_at, 'one turn past GH₵1 stamps the cap email for the month')
  const n = seen.length
  r = await chat({ message: 'and now?' }, '10.61.3.2')
  check(r.status === 200 && r.json?.ended === 'limit' && seen.length === n, `over the cap: the fixed line and no model call (got ${r.text.slice(0, 100)})`)

  console.log('== System → Concierge')
  r = await signedOut('GET', '/api/admin/concierge')
  check(r.status === 401, `signed out: 401 (got ${r.status})`)
  r = await signedOut('GET', `/api/admin/concierge/${convo.id}`)
  check(r.status === 401, `a conversation, signed out: 401 (got ${r.status})`)
  r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword }, '10.61.4.1')
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  r = await admin('GET', '/api/admin/concierge', undefined, '10.61.4.1')
  check(r.status === 200 && r.json?.status?.keySet === true && r.json.status.standIn === true && r.json.month?.state === 'over' && r.json.conversations?.some(c => c.id === convo.id), `the page's figures: on, stand-in, over the cap, the conversation listed (got ${r.status} ${r.text.slice(0, 160)})`)
  check(!r.text.includes(process.env.NUXT_CONCIERGE_API_KEY ?? '§none§') && !r.text.includes('[number removed]'), 'no key, and no words in the list')
  // Another check may have turned on the admin's two-step sign-in: then the stale version is what refuses it
  const twoStep = (await db.query(`SELECT two_factor_enabled FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])).rows[0]?.two_factor_enabled === true
  r = await admin('PUT', '/api/admin/concierge', { settings: { capCedis: 600 }, reason: 'check', basedOn: null }, '10.61.4.1')
  check(r.status === (twoStep ? 409 : 403), `changing the cap needs two-step sign-in and the version read (got ${r.status}, two-step ${twoStep})`)
  const auditBefore = Number((await db.query(`SELECT count(*) FROM audit_log WHERE action = 'concierge.conversation_read' AND target_id = $1`, [convo.id])).rows[0].count)
  r = await admin('GET', `/api/admin/concierge/${convo.id}`, undefined, '10.61.4.1')
  check(r.status === 200 && r.json?.messages?.some(m => m.from === 'tool' && m.tool === 'change_plan') && !r.text.includes('555 0193'), `one conversation, read: its steps, no number (got ${r.status})`)
  const auditAfter = Number((await db.query(`SELECT count(*) FROM audit_log WHERE action = 'concierge.conversation_read' AND target_id = $1`, [convo.id])).rows[0].count)
  check(auditAfter === auditBefore + 1, 'reading it is in the audit log')
  r = await admin('GET', '/admin/82brands/system/concierge', undefined, '10.61.4.1')
  check(r.status === 200 && r.text.includes('Concierge'), `the page renders for a sys-admin (got ${r.status})`)
}
catch (e) {
  check(false, `concierge check stopped: ${e.message}`)
}
finally {
  if (limitsWas === null) await db.query(`DELETE FROM platform_setting WHERE key = 'rules.concierge_limits'`).catch(() => {})
  else if (limitsWas) await db.query(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.concierge_limits'`, [limitsWas]).catch(() => {})
  if (made.size) await db.query(`DELETE FROM concierge_conversation WHERE id = ANY($1::uuid[])`, [[...made]])
  if (savedSettings) await db.query(`INSERT INTO platform_setting (key, value) VALUES ('concierge', $1) ON CONFLICT (key) DO UPDATE SET value = $1`, [JSON.stringify(savedSettings)])
  else await db.query(`DELETE FROM platform_setting WHERE key = 'concierge'`)
  if (savedSpend) {
    await db.query(`UPDATE concierge_spend SET conversations = $2, turns = $3, model_calls = $4, input_tokens = $5, cached_tokens = $6, output_tokens = $7, cost_micro_usd = $8, fallbacks = $9, alerted_near_at = $10, alerted_cap_at = $11 WHERE month = $1`,
      [month, savedSpend.conversations, savedSpend.turns, savedSpend.model_calls, savedSpend.input_tokens, savedSpend.cached_tokens, savedSpend.output_tokens, savedSpend.cost_micro_usd, savedSpend.fallbacks, savedSpend.alerted_near_at, savedSpend.alerted_cap_at])
  }
  else await db.query(`DELETE FROM concierge_spend WHERE month = $1`, [month])
  if (productId) {
    await db.query(`DELETE FROM schedule_rule WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.end()
  model.close()
}

if (failures.length) {
  console.error(`\n${failures.length} concierge check(s) failed`)
  process.exit(1)
}
console.log('\nConcierge checks passed')
