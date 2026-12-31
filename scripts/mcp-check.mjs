#!/usr/bin/env node
/**
 * The MCP server end to end (#120, D152), against a running server and its
 * database, as an assistant's client calls it.
 *
 * - legacy clients: initialize (no session id), the initialized notice (202),
 *   tools/list; modern ones: server/discover, header checks, an unknown
 *   version (400 -32022), an unknown method (404);
 * - the read tools answer what /api/v1 answers, with no private fields;
 * - build_quote prices like POST /api/v1/quotes; hold_and_get_payment_link
 *   holds 15 minutes, gives the person's page link and a status token, never
 *   the contact back, is the same booking for the same key and refused for a
 *   changed request; get_booking_status needs the token;
 * - refusals come back as tool errors with the API's sentence;
 * - each tool call counts once in ai_traffic as `mcp` under the assistant its
 *   user agent names, never as `api` (#413);
 * - GET is 405, the preflight allows the MCP headers, and the 120-a-minute
 *   budget is shared with /api/v1.
 *
 * Usage: node scripts/mcp-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the catalogue seeds. Removes what it
 * made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, inDays } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { unpublishThenClear } from './lib/public-cache.mjs'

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
const suffix = randomUUID().slice(0, 6)
const STOP = `test-mcp-stop-${suffix}`
const codes = new Set()
let productId = null
let cookie = ''
let nextId = 1

const MODERN = '2026-07-28'
/** One JSON-RPC message to /mcp. `modern` adds the 2026-07-28 _meta and headers; `ip` is the caller's address */
async function mcp(method, params, { modern = false, ip = '10.90.0.1', headers = {}, signedIn = false, id = nextId++ } = {}) {
  const h = { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream', 'origin': 'https://agent.example', 'x-forwarded-for': ip, 'user-agent': 'Claude-User (mcp-check)', ...headers }
  let p = params
  if (modern) {
    p = { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': MODERN, 'io.modelcontextprotocol/clientInfo': { name: 'mcp-check', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } }
    Object.assign(h, { 'mcp-protocol-version': MODERN, 'mcp-method': method, ...(method === 'tools/call' ? { 'mcp-name': params.name } : {}) }, headers)
  }
  // A signed-in sys-admin's client is not a browser on another site: no Origin (one from another site drops the session)
  if (signedIn && cookie) { h.cookie = cookie; delete h.origin; Object.assign(h, headers) }
  const body = id === null ? { jsonrpc: '2.0', method, ...(p ? { params: p } : {}) } : { jsonrpc: '2.0', id, method, ...(p ? { params: p } : {}) }
  const res = await fetch(`${H}/mcp`, { method: 'POST', headers: h, body: JSON.stringify(body) })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* empty */ }
  return { status: res.status, text, json, headers: res.headers }
}
/** A tool call: the answer's structuredContent, whether it was an error, and the raw text */
async function tool(name, args, opts = {}) {
  const r = await mcp('tools/call', { name, arguments: args }, opts)
  return { status: r.status, out: r.json?.result?.structuredContent, isError: r.json?.result?.isError, text: r.text, error: r.json?.error }
}
const trip = (o = {}) => ({ theme: 'lake-day-out', date: inDays(33), guests: 2, stops: [STOP], contact: { name: 'MCP check guest', phone: '024 000 0007', email: 'mcp-check@example.test' }, agent: { name: 'Claude' }, ...o })

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, description, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'MCP check kayak', 'A quiet paddle for the check', 'per_person', 25000, 'instant', 'published', true, true, current_date) RETURNING id`,
  [host, STOP])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{09:00}', 10, current_date)`, [host, productId])

  console.log('== a legacy client: initialize, the notice, the tools')
  let r = await mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'mcp-check', version: '1' } })
  check(r.status === 200 && r.json?.result?.protocolVersion === '2025-06-18' && r.json.result.capabilities?.tools && !r.headers.get('mcp-session-id'), `initialize → 2025-06-18, tools, no session (got ${r.status})`)
  check(/paymentUrl/.test(r.json?.result?.instructions ?? ''), 'the instructions say the person pays on the page')
  r = await mcp('notifications/initialized', undefined, { id: null })
  check(r.status === 202 && r.text === '', `the initialized notice → 202, no body (got ${r.status})`)
  r = await mcp('tools/list', undefined, { headers: { 'mcp-protocol-version': '2025-06-18' } })
  const names = r.json?.result?.tools?.map(t => t.name) ?? []
  check(names.join() === 'list_occasions,get_occasion,search_experiences,search_stays,get_experience,check_availability,build_quote,hold_and_get_payment_link,get_booking_status', `nine tools (${names.join(', ')})`)

  console.log('== a modern client: discover, headers, versions')
  r = await mcp('server/discover', {}, { modern: true })
  check(r.status === 200 && r.json?.result?.supportedVersions?.[0] === MODERN && r.json.result.resultType === 'complete', `server/discover lists ${r.json?.result?.supportedVersions?.join(', ')}`)
  r = await mcp('tools/list', {}, { modern: true, headers: { 'mcp-method': 'tools/call' } })
  check(r.status === 400 && r.json?.error?.code === -32020, `Mcp-Method not matching the body → 400 HeaderMismatch (got ${r.status} ${r.json?.error?.code})`)
  r = await mcp('tools/list', {}, { modern: true, headers: { 'mcp-protocol-version': '2099-01-01' } })
  check(r.status === 400 && r.json?.error?.code === -32020, `a version header not matching _meta → 400 (got ${r.status})`)
  r = await mcp('prompts/list', {}, { modern: true })
  check(r.status === 404 && r.json?.error?.code === -32601, `an unknown method → 404 Method not found (got ${r.status})`)

  console.log('== reading: occasions, search, one experience, availability')
  let t = await tool('list_occasions', {}, { modern: true })
  check(t.out?.occasions?.some(o => o.slug === 'lake-day-out'), 'list_occasions includes the Lake day-out')
  t = await tool('get_occasion', { slug: 'lake-day-out' })
  check(t.out?.slug === 'lake-day-out' && t.out?.policy && Array.isArray(t.out?.stops), 'get_occasion has its policy and stops')
  t = await tool('get_occasion', { slug: 'no-such-occasion' })
  check(t.isError === true && t.out?.error?.statusCode === 404, `an unknown occasion is a tool error, 404 (got ${JSON.stringify(t.out)})`)
  // The list is v1's (published records, cached 10 minutes), so search the seeded flats rather than this run's kayak
  t = await tool('search_experiences', { query: 'FOR two flat', kind: 'stay_night' })
  const flats = (await (await fetch(`${H}/api/v1/experiences?kind=stay_night`)).json()).experiences.filter(e => /flat for two/i.test(e.name))
  check(flats.length >= 2 && JSON.stringify(t.out?.experiences) === JSON.stringify(flats), `search finds the flats for two by their words, as v1 lists them (${t.out?.experiences?.map(e => e.slug).join(', ')})`)
  // By road from a place (#1270, D469): the tools answer what v1 does
  const near = await (await fetch(`${H}/api/v1/stays?near=accra`)).json()
  t = await tool('search_stays', { near: 'accra', limit: 50 })
  check(near.stays?.length >= 2 && near.stays.some(s => s.travel?.minutes > 0) && JSON.stringify(t.out) === JSON.stringify({ ...near, stays: near.stays.slice(0, 50) }), `search_stays near Accra answers what GET /api/v1/stays does (${t.out?.stays?.map(s => `${s.slug} ${s.travel?.minutes}`).join(', ')})`)
  // F2 is 20 minutes from Akosombo: a limit that was dropped would bring it back
  const close = await (await fetch(`${H}/api/v1/stays?near=akosombo&within_minutes=15`)).json()
  t = await tool('search_stays', { near: 'akosombo', within_minutes: 15, limit: 50 })
  check(close.stays?.length > 0 && !close.stays.some(s => s.slug === 'senchi-f2') && near.stays.some(s => s.slug === 'senchi-f2') && JSON.stringify(t.out) === JSON.stringify(close), `search_stays within 15 minutes answers what v1 does, without F2 (${t.out?.stays?.map(s => s.slug).join(', ')})`)
  t = await tool('search_stays', { near: 'akosombo', within_minutes: 60, query: 'chalet' })
  check(t.out?.near?.name === 'Akosombo' && t.out.stays.length > 0 && t.out.stays.every(s => /chalet/i.test(`${s.name} ${s.description}`) && s.travel.minutes <= 60), `search_stays keeps the words and the minutes together (${t.out?.stays?.map(s => s.slug).join(', ')})`)
  t = await tool('search_experiences', { near: '5.6037,-0.187', limit: 50 })
  const mins = (t.out?.experiences ?? []).filter(e => e.travel).map(e => e.travel.minutes)
  check(t.out?.near?.lat === 5.6 && mins.length > 1 && mins.every((m, i) => !i || m >= mins[i - 1]), `search_experiences near a spot: rounded to about a kilometre, nearest first (${mins.join(', ')})`)
  t = await tool('search_stays', { near: 'No Such Town 12' })
  check(t.isError === true && t.out?.error?.statusCode === 400 && !/such/i.test(t.text), `a place we don't know is the API's 400, without repeating it (got ${t.text})`)
  t = await tool('search_experiences', { kind: 'boat' })
  check(t.isError === true && /kind is one of/.test(t.text), 'a kind that isn\'t one is the API\'s 400 sentence')
  const v1 = await (await fetch(`${H}/api/v1/experiences/${STOP}`)).json()
  t = await tool('get_experience', { slug: STOP })
  check(JSON.stringify(t.out) === JSON.stringify(v1), 'get_experience answers exactly what GET /api/v1/experiences/{slug} does')
  check(!/netRate|markup|organizationId|"id"/.test(JSON.stringify(t.out)), 'no private fields')
  t = await tool('check_availability', { product: STOP, date: inDays(33), days: 2, guests: 3 })
  check(t.out?.days?.length === 2 && t.out.days[0].availability === 'open' && t.out.days[0].amountPesewas === 75000, `availability: open, 3 × 250.00 (got ${t.out?.days?.[0]?.availability} ${t.out?.days?.[0]?.amountPesewas})`)
  const v1a = await (await fetch(`${H}/api/v1/availability?product=${STOP}&date=${inDays(33)}&days=2&guests=3`, { headers: { 'x-forwarded-for': '10.90.1.2' } })).json()
  check(JSON.stringify(t.out) === JSON.stringify(v1a), 'check_availability answers exactly what GET /api/v1/availability does')
  t = await tool('list_occasions', {})
  const v1t = await (await fetch(`${H}/api/v1/themes`, { headers: { 'x-forwarded-for': '10.90.1.3' } })).json()
  check(JSON.stringify(t.out?.occasions) === JSON.stringify(v1t.themes), 'list_occasions answers what GET /api/v1/themes does')
  t = await tool('check_availability', { product: STOP })
  check(t.isError === true && /Give product/.test(t.text), 'availability without a date → the API\'s sentence')

  console.log('== a quote, then the hold and the person\'s link')
  t = await tool('build_quote', { theme: 'lake-day-out', date: inDays(33), guests: 2, stops: [STOP] }, { modern: true })
  const v1q = await (await fetch(`${H}/api/v1/quotes`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.90.1.1' }, body: JSON.stringify({ theme: 'lake-day-out', date: inDays(33), guests: 2, stops: [STOP] }) })).json()
  check(t.out?.totalPesewas === 50000 && JSON.stringify(t.out) === JSON.stringify(v1q), `build_quote: 500.00, the same as POST /api/v1/quotes (got ${t.out?.totalPesewas})`)
  const key = `mcp-${randomUUID()}`
  t = await tool('hold_and_get_payment_link', { ...trip(), idempotencyKey: key }, { ip: '10.90.2.1' })
  if (t.isError && t.out?.error?.statusCode === 403) {
    check(/Booking opens/.test(t.text), 'before booking opens a stranger\'s hold is refused (403); the rest runs as the sys-admin')
    const res = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: H }, body: JSON.stringify({ email: adminEmails.split(',')[0].trim(), password: adminPassword }) })
    if (res.status !== 200) throw new Error(`admin sign-in returned ${res.status}`)
    cookie = (res.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ')
    t = await tool('hold_and_get_payment_link', { ...trip(), idempotencyKey: randomUUID() }, { ip: '10.90.2.9', signedIn: true, headers: { origin: 'https://agent.example' } })
    if (t.out?.code) codes.add(t.out.code) // removed at the end even if the check below fails
    check(t.isError === true && t.out?.error?.statusCode === 403, 'the sys-admin\'s session from another site\'s page doesn\'t count: still 403')
    t = await tool('hold_and_get_payment_link', { ...trip(), idempotencyKey: key }, { ip: '10.90.2.1', signedIn: true })
  }
  const b = t.out
  if (b?.code) codes.add(b.code)
  const hold = Date.parse(b?.holdExpiresAt)
  check(t.isError === false && b?.status === 'awaiting_payment' && b.totalPesewas === 50000 && hold > Date.now() + 14 * 60_000 && hold < Date.now() + 16 * 60_000 && b.held === true && b.retried === false, `held until ${b?.holdExpiresAt}, 500.00, awaiting payment`)
  check(/\/booking\/SNCH-[A-Z0-9]{6}\?token=/.test(b?.paymentUrl) && b?.token && new URL(b.paymentUrl).searchParams.get('token') !== b.token, 'the person\'s page link, and a separate status token for the agent')
  check(!/MCP check guest|mcp-check@|0240000007|\+233240000007|"contact"/.test(t.text), 'no contact details back')
  const row = (await db.query(`SELECT created_via, agent_name, terms_accepted_at FROM booking WHERE code = $1`, [b?.code])).rows[0]
  check(row?.created_via === 'agent' && row?.agent_name === 'Claude' && row?.terms_accepted_at === null, `stored: via agent, by Claude, terms not agreed (${JSON.stringify(row)})`)
  t = await tool('hold_and_get_payment_link', { ...trip(), idempotencyKey: key }, { ip: '10.90.2.2', signedIn: true })
  check(t.out?.code === b.code && t.out?.retried === true, `the same key is the same booking (${t.out?.code}, retried ${t.out?.retried})`)
  t = await tool('hold_and_get_payment_link', { ...trip({ guests: 3 }), idempotencyKey: key }, { ip: '10.90.2.3', signedIn: true })
  check(t.isError === true && t.out?.error?.statusCode === 409, `the key with a changed request is refused, 409 (got ${t.out?.error?.statusCode})`)
  t = await tool('hold_and_get_payment_link', { ...trip(), idempotencyKey: 'short' }, { ip: '10.90.2.4', signedIn: true })
  check(t.isError === true && /Send idempotencyKey/.test(t.text) && !/header/.test(t.text), 'a key that is too short → the sentence names the argument, not a header')
  t = await tool('hold_and_get_payment_link', { ...trip({ contact: { name: 'No way to reach' } }), idempotencyKey: randomUUID() }, { ip: '10.90.2.5', signedIn: true })
  check(t.isError === true && /phone number or email/.test(t.text), 'no phone or email → the API\'s sentence')

  t = await tool('hold_and_get_payment_link', { ...trip({ theme: 'team-day-out', guests: 25, stops: undefined }), idempotencyKey: randomUUID() }, { ip: '10.90.2.6', signedIn: true })
  if (t.out?.code) codes.add(t.out.code)
  check(t.isError === false && t.out?.status === 'requested' && t.out?.held === false && t.out?.holdExpiresAt === null, `a day the host prices: requested, held false (got ${t.out?.status}, held ${t.out?.held})`)

  console.log('== status by code and token')
  t = await tool('get_booking_status', { code: b.code, token: b.token })
  check(t.out?.status === 'awaiting_payment' && t.out?.paymentUrl === null && !/MCP check guest|mcp-check@/.test(t.text), `awaiting_payment, no payment link, no contact (got ${t.out?.status})`)
  t = await tool('get_booking_status', { code: b.code, token: new URL(b.paymentUrl).searchParams.get('token') })
  check(t.isError === true && t.out?.error?.statusCode === 404, 'the page\'s token doesn\'t read the status → 404')
  t = await tool('get_booking_status', { code: b.code, token: 'wrong.token' })
  check(t.isError === true && t.out?.error?.statusCode === 404, 'a wrong token → 404')

  console.log('== each tool call counts once under its assistant, as mcp, never as api (#413, D113)')
  // Read as System → AI and agents does, which writes any calls still counted in memory first (#414)
  if (!cookie) {
    const res = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: H }, body: JSON.stringify({ email: adminEmails.split(',')[0].trim(), password: adminPassword }) })
    if (res.status !== 200) throw new Error(`admin sign-in returned ${res.status}`)
    cookie = (res.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ')
  }
  const month = `${new Date().toISOString().slice(0, 7)}-01`
  const counts = async () => {
    const r = await (await fetch(`${H}/api/admin/ai-traffic`, { headers: { cookie } })).json()
    const of = kind => (r.calls ?? []).filter(c => c.month === month && c.kind === kind && c.who === 'claude.ai').reduce((n, c) => n + c.count, 0)
    return { mcp: of('mcp'), api: of('api') }
  }
  const settled = async () => { await new Promise(res => setTimeout(res, 500)); return counts() }
  const c0 = await settled() // earlier calls in this check, counted without waiting, have landed
  await tool('list_occasions', {}, { ip: '10.90.4.1' })
  await tool('get_experience', { slug: STOP }, { ip: '10.90.4.1', modern: true })
  await mcp('tools/list', undefined, { ip: '10.90.4.1' })
  await mcp('tools/call', { name: 'no_such_tool', arguments: {} }, { ip: '10.90.4.1' })
  const c1 = await settled()
  check(c1.mcp - c0.mcp === 2 && c1.api === c0.api, `two tool calls from Claude-User: mcp +${c1.mcp - c0.mcp} (2), api +${c1.api - c0.api} (0); listing and an unknown tool count nothing`)

  console.log('== unknown tools, methods, preflight, the shared budget')
  r = await mcp('tools/call', { name: 'cancel_booking', arguments: {} })
  check(r.json?.error?.code === -32602, `an unknown tool → invalid params (got ${r.json?.error?.code})`)
  let res = await fetch(`${H}/mcp`)
  check(res.status === 405 && res.headers.get('allow') === 'POST, OPTIONS', `GET /mcp → 405, Allow POST (got ${res.status})`)
  res = await fetch(`${H}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.90.3.2' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { pad: 'x'.repeat(70_000) } }) })
  check(res.status === 413, `a message over 64 KB → 413 (got ${res.status})`)
  res = await fetch(`${H}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.90.3.1' }, body: '{not json' })
  check(res.status === 400 && (await res.json())?.error?.code === -32700, `a body that isn't JSON → 400 parse error (got ${res.status})`)
  res = await fetch(`${H}/mcp`, { method: 'OPTIONS', headers: { 'origin': 'https://agent.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type, mcp-protocol-version, mcp-method, mcp-name' } })
  check(res.status === 204 && /Mcp-Name/i.test(res.headers.get('access-control-allow-headers') ?? '') && res.headers.get('access-control-allow-origin') === '*', `the preflight allows the MCP headers from any site (got ${res.status})`)
  const ip = '10.90.9.9'
  for (let i = 0; i < 120; i++) await fetch(`${H}/api/v1/themes`, { headers: { 'x-forwarded-for': ip } })
  r = await mcp('tools/list', undefined, { ip })
  check(r.status === 429 && r.headers.get('retry-after') === '60', `120 /api/v1 calls, then /mcp from the same address → 429 (got ${r.status})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  if (ids.length) await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  if (productId) {
    // Unpublish through the API first: it clears the guest caches, which a SQL delete doesn't, and llms-check runs next (#521)
    if (!cookie) {
      try {
        const res = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: H }, body: JSON.stringify({ email: adminEmails.split(',')[0].trim(), password: adminPassword }) })
        if (res.status === 200) cookie = (res.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ')
      }
      catch { /* the unpublish below is skipped */ }
    }
    await unpublishThenClear(H, cookie, productId)
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} MCP check(s) failed`)
  process.exit(1)
}
console.log('\nAll MCP checks passed')
