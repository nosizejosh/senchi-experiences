#!/usr/bin/env node
/**
 * The agent path through the public API end to end (#119, D34, D85), against
 * a running server, its database and a stand-in Paystack (scripts/lib).
 *
 * - POST /api/v1/quotes prices a day with no private fields, and says when
 *   the host prices it instead;
 * - POST /api/v1/bookings needs booking open (or a sys-admin), an
 *   Idempotency-Key and the agent's name; it holds for 15 minutes, records
 *   who booked, leaves the terms unagreed and never echoes the contact; a
 *   retry with the key returns the same booking, a changed request is 409;
 * - GET /api/v1/bookings/:code needs the token;
 * - the person must agree to the terms on the pay route before Paystack
 *   opens; once paid the status says so;
 * - one contact keeps at most 3 bookings waiting to be paid on a product
 *   (#496, D230), by phone or email;
 * - a product's gate, its pin, photo and link (#1359, D484), in the API and
 *   the MCP server while it is on sale, and nothing of it once it isn't;
 * - methods, CORS preflight and the 10-a-minute booking limit.
 *
 * Usage: node scripts/agent-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const stranger = person(H)
const suffix = randomUUID().slice(0, 6)
const STOP = `test-agent-stop-${suffix}`
const codes = new Set()
const eventKeys = []
let productId = null
let twinHost = null

let cookie = ''
/** A request as an agent sends it: its own origin, an Idempotency-Key, no cookies (unless signed in as the sys-admin before booking opens) */
async function call(method, path, body, key, ip, { signedIn = true } = {}) {
  const headers = { 'content-type': 'application/json', origin: 'https://agent.example' }
  if (key) headers['idempotency-key'] = key
  if (ip) headers['x-forwarded-for'] = ip
  if (signedIn && cookie) headers.cookie = cookie
  const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* empty */ }
  return { status: res.status, text, json, headers: res.headers }
}
const trip = (o = {}) => ({ theme: 'lake-day-out', date: inDays(32), guests: 2, stops: [STOP], contact: { name: 'Agent check guest', phone: '024 000 0004', email: 'agent-check@example.test' }, agent: { name: 'Claude' }, ...o })

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  productId = (await db.query(`
    INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, partner_cancellation, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Agent check boat', 'per_person', 30000, 'instant', $3, 'published', true, true, current_date) RETURNING id`,
  [host, STOP, JSON.stringify([{ minDaysBefore: 3, partnerKeepsPercent: 50 }, { minDaysBefore: 0, partnerKeepsPercent: 100 }])])).rows[0].id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 10, current_date)`, [host, productId])

  console.log('== a quote')
  let r = await call('POST', '/api/v1/quotes', { theme: 'lake-day-out', date: inDays(32), guests: 2, stops: [STOP] })
  const line = r.json?.lines?.[0]
  check(r.status === 200 && r.json.totalPesewas === 60000 && r.json.depositPesewas === 60000 && r.json.needsQuote === false && r.json.bookable === true, `2 guests × 300.00, paid in full (got ${r.status} ${r.json?.totalPesewas})`)
  check(JSON.stringify(line?.ownTerms) === JSON.stringify([{ minDaysBefore: 3, refundPercent: 50 }, { minDaysBefore: 0, refundPercent: 0 }]) && r.json.policy?.refundTiers?.length > 0, 'the stop\'s own terms and the policy are in it')
  check(!/netRate|markup|organizationId|"id"/.test(r.text), 'no private fields')
  check(r.headers.get('access-control-allow-origin') === '*', 'open to any site (CORS *)')
  r = await call('POST', '/api/v1/quotes', { theme: 'team-day-out', date: inDays(32), guests: 25 })
  check(r.status === 200 && r.json.needsQuote === true, `a team day-out: the host prices it (needsQuote ${r.json?.needsQuote})`)
  r = await call('POST', '/api/v1/quotes', { theme: 'lake-day-out' })
  check(r.status === 400, `a quote without date and guests → 400 (got ${r.status})`)

  console.log('== booking needs booking open, a key and the agent\'s name')
  r = await call('POST', '/api/v1/bookings', trip(), randomUUID())
  if (r.status === 403) {
    check(/Booking opens/.test(r.text), 'before booking opens a stranger is refused (403); the rest runs as the sys-admin')
    const res = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: H }, body: JSON.stringify({ email: adminEmails.split(',')[0].trim(), password: adminPassword }) })
    if (res.status !== 200) throw new Error(`admin sign-in returned ${res.status}`)
    cookie = (res.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ')
  }
  else {
    check(r.status === 201, `booking is open: a stranger books (got ${r.status})`)
    codes.add(r.json?.code)
  }

  r = await call('POST', '/api/v1/bookings', trip())
  check(r.status === 400 && /Idempotency-Key/.test(r.text), `no Idempotency-Key → 400 (got ${r.status})`)
  r = await call('POST', '/api/v1/bookings', trip({ agent: undefined }), randomUUID())
  check(r.status === 400 && /agent/.test(r.text), `no agent name → 400 (got ${r.status})`)
  r = await call('POST', '/api/v1/bookings', trip({ contact: { name: 'No way to reach' } }), randomUUID())
  check(r.status === 400 && /phone number or email/.test(r.text), `no phone or email → 400 (got ${r.status})`)

  console.log('== an agent books: held 15 minutes, terms not yet agreed, no contact back')
  const key = `agent-${randomUUID()}`
  const before = Date.now()
  r = await call('POST', '/api/v1/bookings', trip(), key, '10.80.0.1')
  const b = r.json
  if (b?.code) codes.add(b.code)
  const hold = Date.parse(b?.holdExpiresAt)
  check(r.status === 201 && b.status === 'awaiting_payment' && b.totalPesewas === 60000 && hold > before + 14 * 60_000 && hold < Date.now() + 16 * 60_000, `201, awaiting_payment, held until ${b?.holdExpiresAt}`)
  check(b?.termsAccepted === false && /\/booking\/SNCH-[A-Z0-9]{6}\?token=/.test(b?.paymentUrl) && b?.token, `the person agrees and pays at ${b?.paymentUrl?.replace(/token=.*/, 'token=…')}`)
  const pageToken = new URL(b.paymentUrl).searchParams.get('token')
  check(pageToken && b.token && pageToken !== b.token, 'the agent keeps a status token, not the page\'s')
  check(!/Agent check guest|agent-check@|0240000004|\+233240000004|contact|Claude/.test(r.text), 'no contact details or attribution back')
  const page = await call('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(new URL(b.paymentUrl).searchParams.get('token'))}`, undefined, undefined, undefined, { signedIn: false })
  check(page.status === 200 && page.json?.termsAccepted === false && !/agentName|createdVia|Claude/.test(page.text), 'the booking page sees termsAccepted false and no attribution')
  check(JSON.stringify(b?.lines?.[0]?.ownTerms) === JSON.stringify([{ minDaysBefore: 3, refundPercent: 50 }, { minDaysBefore: 0, refundPercent: 0 }]), 'the line carries its own terms')
  const row = (await db.query(`SELECT created_via, agent_name, terms_accepted_at FROM booking WHERE code = $1`, [b?.code])).rows[0]
  check(row?.created_via === 'agent' && row?.agent_name === 'Claude' && row?.terms_accepted_at === null, `stored: via agent, by Claude, terms not agreed (${JSON.stringify(row)})`)

  r = await call('POST', '/api/v1/bookings', trip(), key, '10.80.0.2')
  check(r.status === 200 && r.json?.code === b.code, `a retry with the key returns the same booking (${r.status} ${r.json?.code})`)
  r = await call('POST', '/api/v1/bookings', trip({ guests: 3 }), key, '10.80.0.3')
  check(r.status === 409 && /different details/.test(r.text), `the key with a different request → 409 (got ${r.status})`)
  r = await call('POST', '/api/v1/bookings', trip({ agent: { name: 'Another assistant' } }), key, '10.80.0.5')
  if (r.json?.code) codes.add(r.json.code)
  check(r.status === 201 && r.json?.code !== b.code, `another agent's same key is its own booking (${r.status} ${r.json?.code})`)

  console.log('== status by code and token')
  r = await call('GET', `/api/v1/bookings/${b.code}?token=${encodeURIComponent(b.token)}`, undefined, undefined, undefined, { signedIn: false })
  check(r.status === 200 && r.json.status === 'awaiting_payment' && !/Agent check guest|agent-check@/.test(r.text), `200, awaiting_payment, no contact (got ${r.status})`)
  r = await call('GET', `/api/v1/bookings/${b.code}?token=wrong.token`, undefined, undefined, undefined, { signedIn: false })
  check(r.status === 404, `a wrong token → 404 (got ${r.status})`)
  r = await call('GET', `/api/v1/bookings/${b.code}`, undefined, undefined, undefined, { signedIn: false })
  check(r.status === 404, `no token → 404 (got ${r.status})`)
  r = await call('GET', `/api/v1/bookings/${b.code}?token=${encodeURIComponent(pageToken)}`, undefined, undefined, undefined, { signedIn: false })
  check(r.status === 404, `the page's token doesn't read the API status → 404 (got ${r.status})`)
  r = await stranger('GET', `/api/bookings/${b.code}?token=${encodeURIComponent(b.token)}`)
  check(r.status === 404, `the status token doesn't open the booking page's data → 404 (got ${r.status})`)

  console.log('== the person agrees to the terms, then pays')
  r = await fetch(`${H}/api/bookings/${b.code}/pay`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://agent.example', 'x-forwarded-for': '10.81.0.9' }, body: JSON.stringify({ token: pageToken, acceptTerms: true }) })
  check(r.status === 403 && paystack.state.inits.length === 0, `the terms ticked from anywhere but the booking page → 403, Paystack not asked (got ${r.status})`)
  r = await stranger('POST', `/api/bookings/${b.code}/pay`, { token: pageToken }, '10.81.0.1')
  check(r.status === 409 && r.json?.data?.needsTerms === true && paystack.state.inits.length === 0, `paying before agreeing → 409 needsTerms, Paystack not asked (got ${r.status})`)
  r = await stranger('POST', `/api/bookings/${b.code}/pay`, { token: pageToken, acceptTerms: true, termsVersion: 'terms-2000-01-01-00000000' }, '10.81.0.3')
  check(r.status === 409 && r.json?.data?.termsChanged === true && paystack.state.inits.length === 0, `a booking page opened before the terms changed: refused, reload, Paystack not asked (#439, got ${r.status})`)
  r = await stranger('POST', `/api/bookings/${b.code}/pay`, { token: pageToken, acceptTerms: true }, '10.81.0.2')
  check(r.status === 200 && r.json?.amountPesewas === 60000 && /checkout/.test(r.json?.authorizationUrl), `with the terms agreed: Paystack checkout for 600.00 (got ${r.status})`)
  const agreedRow = (await db.query(`SELECT terms_accepted_at, terms_version FROM booking WHERE code = $1`, [b.code])).rows[0]
  const agreed = agreedRow?.terms_accepted_at
  const audit = (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'booking.terms_accepted' AND target_id = $1`, [b.code])).rows[0]?.n
  check(agreed && audit === 1, `the agreement is recorded once (${agreed ? 'at ' + new Date(agreed).toISOString() : 'missing'}, ${audit} audit row)`)
  // #439, D133: with the version of the terms agreed on the booking page
  check(/^terms-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}$/.test(agreedRow?.terms_version ?? ''), `with the terms' version (${agreedRow?.terms_version})`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(r.json.reference, { amount: 60000, status: 'success', id })
  const sent = await notify(H, sk, 'charge.success', { id, reference: r.json.reference, amount: 60000, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  const ev = await handled(db, `charge.success:${id}`, 80)
  check(sent.status === 200 && ev?.state === 'processed', `Paystack's notice is handled (${sent.status}, ${ev?.state}: ${ev?.note})`)
  r = await call('GET', `/api/v1/bookings/${b.code}?token=${encodeURIComponent(b.token)}`, undefined, undefined, undefined, { signedIn: false })
  check(r.json?.status === 'paid' && r.json?.paidPesewas === 60000 && r.json?.termsAccepted === true && r.json?.holdExpiresAt === null, `the agent reads paid, 600.00 in (${r.json?.status})`)

  console.log('== a day that needs a quote goes to the host')
  r = await call('POST', '/api/v1/bookings', trip({ theme: 'team-day-out', guests: 25, stops: undefined }), randomUUID(), '10.80.0.4')
  if (r.json?.code) codes.add(r.json.code)
  check(r.status === 201 && r.json.status === 'requested' && r.json.holdExpiresAt === null, `requested, nothing held (got ${r.status} ${r.json?.status})`)

  console.log('== one contact keeps at most 3 bookings waiting to be paid on a product (#496, D230)')
  // A person of its own, so earlier steps (and booking being open) never change the count
  const capContact = { name: 'Cap check guest', phone: '024 000 0044', email: 'cap-check@example.test' }
  const one = (o = {}) => trip({ guests: 1, contact: capContact, ...o })
  const extra = []
  for (let i = 0; i < 3; i++) {
    r = await call('POST', '/api/v1/bookings', one(), randomUUID(), `10.85.0.${i + 1}`)
    if (r.json?.code) codes.add(r.json.code)
    extra.push(r.json)
    check(r.status === 201 && r.json.status === 'awaiting_payment', `booking ${i + 1} waiting to be paid for the same person (${r.status})`)
  }
  r = await call('POST', '/api/v1/bookings', one(), randomUUID(), '10.85.0.4')
  if (r.json?.code) codes.add(r.json.code)
  const capped = x => x.status === 409 && x.json?.data?.heldCap?.includes(STOP)
  check(capped(r) && /already have 3 bookings waiting to be paid for Agent check boat/.test(r.text), `a fourth for the same person → 409, says why, names the stop (${r.status} ${r.json?.statusMessage ?? r.text.slice(0, 80)})`)
  r = await call('POST', '/api/v1/bookings', one({ contact: { name: 'Cap check guest', phone: '+233 24 000 0044', email: 'other@example.test' } }), randomUUID(), '10.85.0.5')
  if (r.json?.code) codes.add(r.json.code)
  check(capped(r), `the same phone written another way, another email → 409 heldCap (${r.status})`)
  r = await call('POST', '/api/v1/bookings', one({ contact: { name: 'Cap check guest', phone: '024 000 0099', email: 'CAP-CHECK@example.test' } }), randomUUID(), '10.85.0.6')
  if (r.json?.code) codes.add(r.json.code)
  check(capped(r), `the same email in capitals, another phone → 409 heldCap (${r.status})`)
  r = await call('POST', '/api/v1/bookings', one({ contact: { name: 'Someone else', phone: '024 000 0098' } }), randomUUID(), '10.85.0.7')
  if (r.json?.code) codes.add(r.json.code)
  check(r.status === 201, `someone else books the same departure (${r.status})`)
  await db.query(`UPDATE hold SET expires_at = now() - interval '1 second' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [extra[0]?.code])
  r = await call('POST', '/api/v1/bookings', one(), randomUUID(), '10.85.0.8')
  if (r.json?.code) codes.add(r.json.code)
  check(r.status === 201, `once one of the 3 lets go, the person can book again (${r.status})`)

  console.log('== the gate, only while the product is on sale (#1359, D484)')
  const own = { lat: 6.20361, lng: 0.08912 }
  const photoId = randomUUID()
  const at = `/at/senchi/${STOP}`
  const bare = await call('GET', `/api/v1/experiences/${STOP}`, undefined, undefined, '10.86.0.1', { signedIn: false })
  check(bare.status === 200 && bare.json.gate === null, `no gate pinned yet: null (got ${JSON.stringify(bare.json?.gate)})`)
  await db.query(`INSERT INTO gate (id, organization_id, kind, product_id, lat, lng, within_metres, landmark, landmark_lat, landmark_lng, landmark_within, place, side, from_town, to_town, look, photo_id, spot_x, spot_y, checked_on, checked_by)
    VALUES (gen_random_uuid(), $1, 'product', $2, $3, $4, 7, 'Agent check station', 6.20286, 0.08912, 5, 'after', 'left', 'Accra', 'Akosombo', 'Blue gate. Hoot twice', $5, 50, 55, current_date, 'host')`, [host, productId, own.lat, own.lng, photoId])
  if (!cookie) {
    const res = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: H }, body: JSON.stringify({ email: adminEmails.split(',')[0].trim(), password: adminPassword }) })
    if (res.status !== 200) throw new Error(`admin sign-in returned ${res.status}`)
    cookie = (res.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ')
  }
  /** As the host changes it in the back office, which also clears what the lists are kept from */
  const change = async (body) => {
    const res = await fetch(`${H}/api/host/senchi/products/${productId}`, { method: 'PATCH', headers: { 'content-type': 'application/json', cookie, origin: H }, body: JSON.stringify(body) })
    if (res.status !== 200) throw new Error(`could not change the product (${res.status}): ${(await res.text()).slice(0, 200)}`)
  }
  const tool = async (name, args) => (await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, undefined, '10.86.0.2', { signedIn: false })).json?.result
  /** Every public answer that could name it */
  const places = async () => {
    const get = path => call('GET', path, undefined, undefined, '10.86.0.3', { signedIn: false })
    const [one, list, partner, found, got] = [await get(`/api/v1/experiences/${STOP}`), await get('/api/v1/experiences'), await get('/api/v1/partners/senchi'), await tool('search_experiences', { query: 'Agent check boat' }), await tool('get_experience', { slug: STOP })]
    return { one, list, partner, found, got, text: [one.text, list.text, partner.text, JSON.stringify(found), JSON.stringify(got)].join('\n') }
  }
  // Another host sells something under the same slug, made later, whose name comes first, with a gate of its own: the product's page,
  // the gate's link and every list go by the oldest
  twinHost = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_host, joined_as) VALUES ($1, 'Agent check host', $2, true, 'host')`, [twinHost, `agent-check-${suffix}`])
  const twin = (await db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, created_at)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'A boat before it', 'per_person', 10000, 'instant', 'published', true, true, current_date, now() + interval '1 minute') RETURNING id`, [twinHost, STOP])).rows[0].id
  await db.query(`INSERT INTO gate (id, organization_id, kind, product_id, lat, lng) VALUES (gen_random_uuid(), $1, 'product', $2, 5.9, 0.1)`, [twinHost, twin])
  await change({ durationMinutes: 90 })
  let p = await places()
  const want = JSON.stringify({ url: `${H}${at}`, pin: own, photo: { src: `${H}/api/gates/photo/${photoId}/1600.webp`, alt: 'The gate. Blue gate. Hoot twice.' } })
  check(p.one.status === 200 && JSON.stringify(p.one.json.gate) === want, `on sale: the gate's link, pin and photo (${JSON.stringify(p.one.json?.gate)})`)
  const inList = (rows = []) => JSON.stringify(rows.find(x => x.slug === STOP)?.gate)
  check(inList(p.list.json?.experiences) === want && inList(p.partner.json?.experiences) === want, 'the same in the list and under its partner')
  check(JSON.stringify(p.got?.structuredContent?.gate) === want && inList(p.found?.structuredContent?.experiences) === want, 'the same from the MCP server, one and searched for')
  check(!/Agent check station|checkedBy|within|"version"|landmark/.test(p.one.text), 'not how sure the pin was, who checked it or its parts')
  const opened = await fetch(`${H}${at}`)
  // Its photo isn't drawn here: gate-check.mjs takes and opens a real one
  check(opened.status === 200 && (await opened.text()).includes('Blue gate'), `its link opens that gate, signed out (${opened.status})`)
  await db.query('DELETE FROM product WHERE id = $1', [twin])
  const nothing = async (said) => {
    p = await places()
    const left = [at, photoId, String(own.lat), 'Hoot twice'].filter(x => p.text.includes(x))
    check(p.one.status === 404 && p.got?.isError === true && !left.length, `${said}: 404, refused, and nothing of its gate anywhere (${p.one.status}${left.length ? `, still there: ${left.join(', ')}` : ''})`)
  }
  const menu = async (inStay) => {
    const res = await fetch(`${H}/api/host/senchi/in-stay/menu/${productId}`, { method: 'PUT', headers: { 'content-type': 'application/json', cookie, origin: H }, body: JSON.stringify({ inStay }) })
    if (res.status !== 200) throw new Error(`could not change where it sells (${res.status}): ${(await res.text()).slice(0, 200)}`)
  }
  await menu('only')
  await nothing('sold only in the flats')
  await menu('no')
  await change({ status: 'unpublished' })
  await nothing('off sale')

  console.log('== methods, preflight and the booking limit')
  r = await call('GET', '/api/v1/bookings')
  check(r.status === 405 && r.headers.get('allow') === 'POST, OPTIONS', `GET /bookings → 405, Allow POST (got ${r.status})`)
  r = await call('PUT', '/api/v1/quotes', {})
  check(r.status === 405, `PUT /quotes → 405 (got ${r.status})`)
  const pre = await fetch(`${H}/api/v1/bookings`, { method: 'OPTIONS', headers: { origin: 'https://agent.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type, idempotency-key' } })
  check(pre.status === 204 && /Idempotency-Key/i.test(pre.headers.get('access-control-allow-headers') ?? '') && /POST/.test(pre.headers.get('access-control-allow-methods') ?? ''), `preflight allows POST and Idempotency-Key (got ${pre.status})`)
  let last = null
  for (let i = 0; i < 11; i++) last = await call('POST', '/api/v1/bookings', { nothing: true }, randomUUID(), '10.82.0.1')
  check(last.status === 429 && last.headers.get('retry-after') === '60', `the 11th booking in a minute from one address → 429 (got ${last.status})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  if (productId) {
    await db.query(`DELETE FROM slot WHERE product_id = $1`, [productId])
    await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  }
  if (twinHost) {
    await db.query(`DELETE FROM product WHERE organization_id = $1`, [twinHost])
    await db.query(`DELETE FROM organization WHERE id = $1`, [twinHost])
  }
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} agent check(s) failed`)
  process.exit(1)
}
console.log('\nAll agent checks passed')
