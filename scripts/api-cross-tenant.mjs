#!/usr/bin/env node
/**
 * Cross-tenant check through the API (#74), against a running server.
 *
 * Makes a second host (xt-host-b) with its own owner, signs in as that owner
 * and tries every back-office route that takes an id with Senchi Retreat's
 * ids: products, schedule rules and exceptions, partners, members,
 * invitations, profile, host requests, files and the active organisation. Each must
 * be refused and leave Senchi's rows unchanged. Then checks that someone
 * removed from an organisation stops reading it at once (#265).
 *
 * Usage: node scripts/api-cross-tenant.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD (as in smoke.yml) and the catalogue seed.
 * Removes everything it made. Refuses to run when NODE_ENV=production.
 *
 * Add a check here for every new back-office route and list its file in
 * scripts/api-cross-tenant-routes.mjs; a unit test fails a route under
 * /api/host or /api/org that is in neither of its lists.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { requireFreshBuild } from './lib/fresh-build.mjs'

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

const db = new pg.Client({ connectionString: url })
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const failures = []
const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) failures.push(label)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** A tiny cookie jar per person */
function person() {
  const jar = new Map()
  async function call(method, path, body) {
    const headers = { origin: H }
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';')
      const i = pair.indexOf('=')
      jar.set(pair.slice(0, i), pair.slice(i + 1))
    }
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* pages and empty bodies */ }
    return { status: res.status, text, json }
  }
  return { call }
}

async function signIn(who, email, password) {
  // Sign-in is rate limited (D21); wait out the window once if refused
  for (let i = 0; i < 3; i++) {
    const r = await who.call('POST', '/api/auth/sign-in/email', { email, password })
    if (r.status === 200) return
    if (r.status !== 429) throw new Error(`sign-in for ${email} returned ${r.status}`)
    await sleep(11_000)
  }
  throw new Error(`sign-in for ${email} kept returning 429`)
}

const suffix = randomUUID().slice(0, 8)
const ownerEmail = `xt-b-${suffix}@example.com`
const leaverEmail = `xt-leaver-${suffix}@example.com`
const password = `Xt-${suffix}-Passw0rd!`
const made = { userIds: [], orgId: null, ruleId: null, exceptionId: null, invitationId: null }

await db.connect()
try {
  const admin = person()
  await signIn(admin, adminEmails.split(',')[0].trim(), adminPassword)
  for (const email of [ownerEmail, leaverEmail]) {
    const r = await admin.call('POST', '/api/auth/admin/create-user', { email, password, name: 'Cross-tenant check', role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const u = await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])
    made.userIds.push(u.id)
  }
  const [ownerId, leaverId] = made.userIds

  // Host B, its owner and one product with a rule
  const senchi = await one(`SELECT id FROM organization WHERE slug = 'senchi'`)
  if (!senchi) throw new Error('Senchi Retreat is missing: run scripts/seed-catalogue.mjs first')
  made.orgId = randomUUID()
  await q(`INSERT INTO organization (id, name, slug, is_host) VALUES ($1, 'Cross-tenant host B', $2, true)`, [made.orgId, `xt-host-b-${suffix}`])
  const bSlug = `xt-host-b-${suffix}`
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'owner', now())`, [randomUUID(), made.orgId, ownerId])
  const bProduct = randomUUID()
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis)
           VALUES ($1, $2, $2, $3, 'experience', 'Host B outing', 'per_person')`, [bProduct, made.orgId, `xt-b-${suffix}`])

  // Senchi's rows to aim at
  const sProduct = await one(`SELECT id, name FROM product WHERE organization_id = $1 ORDER BY slug LIMIT 1`, [senchi.id])
  const sDeal = await one(`SELECT id FROM partnership WHERE host_organization_id = $1 LIMIT 1`, [senchi.id])
  made.ruleId = randomUUID()
  await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from, valid_to)
           VALUES ($1, $2, $3, '{0}', '{}', 3, '2031-01-01', '2031-01-31')`, [made.ruleId, senchi.id, sProduct.id])
  made.exceptionId = randomUUID()
  await q(`INSERT INTO schedule_exception (id, organization_id, product_id, on_date, closed) VALUES ($1, $2, $3, '2031-01-05', true)`, [made.exceptionId, senchi.id, sProduct.id])
  // A Senchi booking with a stop waiting for its partner (#38)
  made.bookingId = randomUUID()
  made.bookingCode = `XT-${suffix.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, 'A').padEnd(6, 'A').slice(0, 6)}`
  // Sent by an assistant's link (#409), so Senchi's assistants card has something to count
  await q(`INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, contact_name, contact_phone, terms_accepted_at, source, medium)
           VALUES ($1, $2, $3, $4, 'x', 'xt', 'awaiting_partner', '2031-01-06', 2, 'XT guest', '+233200000000', now(), 'chatgpt.com', 'ai')`, [made.bookingId, senchi.id, made.bookingCode, randomUUID()])
  made.lineId = randomUUID()
  await q(`INSERT INTO booking_line (id, organization_id, booking_id, product_id, product_slug, label, booking_mode, sort_order, on_date, status, asked)
           VALUES ($1, $2, $3, $4, 'xt-stop', 'XT stop', 'on_request', 0, '2031-01-06', 'requested', true)`, [made.lineId, senchi.id, made.bookingId, sProduct.id])
  made.invitationId = randomUUID()
  const admin0 = await one(`SELECT id FROM "user" WHERE email = $1`, [adminEmails.split(',')[0].trim()])
  await q(`INSERT INTO invitation (id, organization_id, email, inviter_id, expires_at) VALUES ($1, $2, $3, $4, now() + interval '1 day')`,
    [made.invitationId, senchi.id, `xt-invitee-${suffix}@example.com`, admin0.id])
  const sMember = randomUUID()
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'member', now())`, [sMember, senchi.id, leaverId])

  const b = person()
  await signIn(b, ownerEmail, password)
  // As the back office does when the owner opens /admin/<their slug>
  const active = await b.call('POST', '/api/auth/organization/set-active', { organizationId: made.orgId })
  if (active.status !== 200) throw new Error(`set-active for host B returned ${active.status}`)
  const refused = r => r.status >= 400 && r.status < 500
  let r

  console.log(`== host B's owner and Senchi Retreat's catalogue`)
  for (const path of ['/api/host/senchi/products', `/api/host/senchi/products/${sProduct.id}`, '/api/host/senchi/partners', `/api/host/senchi/partners/${sDeal.id}`]) {
    r = await b.call('GET', path); check(r.status === 403, `GET ${path} → 403 (got ${r.status})`)
  }
  r = await b.call('PATCH', `/api/host/senchi/products/${sProduct.id}`, { name: 'Taken over' }); check(r.status === 403, `PATCH Senchi's product under Senchi's address → 403 (got ${r.status})`)

  const base = `/api/host/${bSlug}`
  r = await b.call('GET', `${base}/products/${sProduct.id}`); check(r.status === 404, `GET Senchi's product under host B's address → 404 (got ${r.status})`)
  r = await b.call('PATCH', `${base}/products/${sProduct.id}`, { name: 'Taken over' }); check(r.status === 404, `PATCH Senchi's product under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/products/${sProduct.id}/rules`, { daysOfWeek: [1], startTimes: ['09:00'], capacityPerSlot: 5, validFrom: '2031-02-01', validTo: '2031-02-28' })
  check(r.status === 404, `POST a rule on Senchi's product → 404 (got ${r.status})`)
  r = await b.call('DELETE', `${base}/products/${sProduct.id}/rules/${made.ruleId}`); check(r.status === 404, `DELETE Senchi's rule → 404 (got ${r.status})`)
  r = await b.call('DELETE', `${base}/products/${bProduct}/rules/${made.ruleId}`); check(r.status === 404, `DELETE Senchi's rule through host B's own product → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/products/${sProduct.id}/exceptions`, { onDate: '2031-01-06', closed: true, capacity: null, note: null })
  check(r.status === 404, `POST an exception on Senchi's product → 404 (got ${r.status})`)
  r = await b.call('DELETE', `${base}/products/${sProduct.id}/exceptions/${made.exceptionId}`); check(r.status === 404, `DELETE Senchi's exception → 404 (got ${r.status})`)
  r = await b.call('DELETE', `${base}/products/${bProduct}/exceptions/${made.exceptionId}`); check(r.status === 404, `DELETE Senchi's exception through host B's own product → 404 (got ${r.status})`)
  // Channel calendars and nights sold twice (#65)
  made.feedId = randomUUID()
  const feedLink = `https://www.airbnb.com/calendar/ical/xt-${suffix}.ics`
  await q(`INSERT INTO channel_feed (id, organization_id, product_id, channel, name, import_url) VALUES ($1, $2, $3, 'other', 'XT', $4)`, [made.feedId, senchi.id, sProduct.id, feedLink])
  made.clashId = randomUUID()
  await q(`INSERT INTO stay_clash (id, organization_id, product_id, on_date, parties) VALUES ($1, $2, $3, '2031-01-07', '[]')`, [made.clashId, senchi.id, sProduct.id])
  // The calendar of every stay (#145): host B's own stay, and nothing of Senchi's feeds or clashes
  const bStay = randomUUID()
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, status) VALUES ($1, $2, $2, $3, 'stay_night', 'Host B room', 'night', 'draft')`, [bStay, made.orgId, `xt-b-room-${suffix}`])
  await q(`INSERT INTO channel_feed (id, organization_id, product_id, channel, name, import_url) VALUES (gen_random_uuid(), $1, $2, 'other', 'Host B channel', $3)`, [made.orgId, bStay, `https://calendar.example.com/xt-b-${suffix}.ics`])
  await q(`INSERT INTO channel_night (feed_id, on_date, organization_id, kind, event_on) SELECT id, '2031-01-08', organization_id, 'booking', '2031-01-08' FROM channel_feed WHERE product_id = $1`, [bStay])
  // 82Brands' pipeline (#1095, D439): a host's owner reads and changes no lead, by any address
  made.leadId = randomUUID()
  await q(`INSERT INTO pipeline_lead (id, organization_id, kind, name) SELECT $1, id, 'company', $2 FROM organization WHERE is_platform`, [made.leadId, `XT lead ${suffix}`])
  for (const [m, path, body] of [['GET', ''], ['POST', '', { kind: 'company', name: 'XT taken' }], ['POST', '/import', { csv: 'name,kind\nXT taken,company', confirm: true }], ['GET', `/${made.leadId}`], ['PATCH', `/${made.leadId}`, { stage: 'lost' }], ['POST', `/${made.leadId}/company`, { host: bSlug, company: { name: 'XT taken' } }], ['POST', `/${made.leadId}/quotes`, { code: 'SNCH-7KQ2MD' }], ['DELETE', `/${made.leadId}/quotes/SNCH-7KQ2MD`],
    // …nor its Sales desk (#1096, D471): no card read, nothing drafted
    ['GET', `/${made.leadId}/sales-desk`], ['POST', `/${made.leadId}/sales-desk/read`, { pages: [{ url: 'https://example.com', text: 'x'.repeat(100) }] }], ['POST', `/${made.leadId}/sales-desk/draft`, { kind: 'approach' }], ['POST', `/${made.leadId}/sales-desk/drafts/${randomUUID()}/ask`], ['POST', `/${made.leadId}/sales-desk/drafts/${randomUUID()}/sent`, { message: 0 }]]) {
    r = await b.call(m, `/api/admin/pipeline${path}`, body)
    check(r.status === 403 && !r.text.includes('XT lead'), `${m} 82Brands' pipeline${path && ` ${path.split('/').at(-1) === made.leadId ? 'lead' : path.split('/').filter(p => p && p !== made.leadId).join('/')}`} → 403 (got ${r.status})`)
  }
  const leads = await q(`SELECT name, stage FROM pipeline_lead WHERE id = $1 OR name = 'XT taken'`, [made.leadId])
  const drafted = await q(`SELECT 1 FROM sales_draft WHERE lead_id = $1 UNION ALL SELECT 1 FROM sales_card WHERE lead_id = $1`, [made.leadId])
  check(leads.length === 1 && leads[0].stage === 'found' && !drafted.length, `and the pipeline is as it was (${JSON.stringify(leads)}, ${drafted.length} drafts)`)
  // The content queue (#1101, D512): a host's owner sees no guest's photo and no kit, by any address
  for (const [m, path, body] of [['GET', ''], ['GET', `/photos/${randomUUID()}`], ['POST', `/photos/${randomUUID()}/draft`, { shows: 'Two people on a boat', people: 'none', made: 'camera' }], ['POST', '/kits', { partner: randomUUID(), product: randomUUID(), photo: randomUUID(), made: 'camera' }], ['GET', `/items/${randomUUID()}/picture`], ['POST', `/items/${randomUUID()}/words`, { seal: 'x', words: { caption: 'XT taken' } }], ...['again', 'ask', 'out', 'used'].map(w => ['POST', `/items/${randomUUID()}/${w}`])]) {
    r = await b.call(m, `/api/admin/content-queue${path}`, body)
    check(r.status === 403, `${m} the content queue${path && ` ${path.split('/').filter(p => p && !/^[0-9a-f-]{36}$/.test(p)).join('/')}`} → 403 (got ${r.status})`)
  }
  r = await b.call('POST', '/api/admin/sales-desk/look'); check(r.status === 403, `the Sales desk's look → 403 (got ${r.status})`)
  r = await b.call('GET', '/api/host/senchi/calendar'); check(r.status === 403, `Senchi's calendar → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/calendar?from=2031-01-01`)
  check(r.status === 200 && r.json?.stays.map(x => x.id).join() === bStay && r.json?.channels.map(x => x.name).join() === 'Host B channel' && r.json?.clashes.length === 0, `host B's calendar holds its own stay and channel, and none of Senchi's (got ${r.status}, ${r.json?.stays?.length} stays, ${r.json?.channels?.length} channels, ${r.json?.clashes?.length} clashes)`)
  for (const [at, want] of [['/api/host/senchi', 403], [base, 404]]) {
    // Where guests meet (#1307, D484): neither read, set nor asked for
    r = await b.call('GET', `${at}/products/${sProduct.id}/gate`); check(r.status === want, `GET Senchi's gate under ${at} → ${want} (got ${r.status})`)
    r = await b.call('POST', `${at}/products/${sProduct.id}/gate`, { pin: { lat: 6.2, lng: 0.1 } }); check(r.status === want, `POST a gate for Senchi's product under ${at} → ${want} (got ${r.status})`)
    r = await b.call('DELETE', `${at}/products/${sProduct.id}/gate?seen=1`); check(r.status === want, `take it off under ${at} → ${want} (got ${r.status})`)
    r = await b.call('POST', `${at}/products/${sProduct.id}/gate/ask`, { send: true }); check(r.status === want, `ask Senchi's partner to pin it under ${at} → ${want} (got ${r.status})`)
    r = await b.call('GET', `${at}/products/${sProduct.id}/channels`); check(r.status === want, `GET Senchi's channel calendars under ${at} → ${want} (got ${r.status})`)
    r = await b.call('POST', `${at}/products/${sProduct.id}/channels`, { channel: 'airbnb', importUrl: 'https://www.airbnb.com/calendar/ical/1.ics' }); check(r.status === want, `POST a channel on Senchi's stay under ${at} → ${want} (got ${r.status})`)
    r = await b.call('PATCH', `${at}/products/${sProduct.id}/channels/${made.feedId}`, { newLink: true }); check(r.status === want, `PATCH Senchi's channel under ${at} → ${want} (got ${r.status})`)
    r = await b.call('DELETE', `${at}/products/${sProduct.id}/channels/${made.feedId}`); check(r.status === want, `DELETE Senchi's channel under ${at} → ${want} (got ${r.status})`)
    r = await b.call('PATCH', `${at}/clashes/${made.clashId}`); check(r.status === want, `mark Senchi's night sold twice under ${at} → ${want} (got ${r.status})`)
  }
  r = await b.call('PATCH', `${base}/products/${bProduct}/channels/${made.feedId}`, { newLink: true }); check(r.status === 404, `PATCH Senchi's channel through host B's own product → 404 (got ${r.status})`)
  r = await b.call('DELETE', `${base}/products/${bProduct}/channels/${made.feedId}`); check(r.status === 404, `DELETE Senchi's channel through host B's own product → 404 (got ${r.status})`)
  r = await b.call('GET', `${base}/partners/${sDeal.id}`); check(r.status === 404, `GET Senchi's partner under host B's address → 404 (got ${r.status})`)
  r = await b.call('PATCH', `${base}/partners/${sDeal.id}`, { name: 'Taken over' }); check(r.status === 404, `PATCH Senchi's partner under host B's address → 404 (got ${r.status})`)
  await q(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [ownerId])
  r = await b.call('PUT', `/api/host/senchi/partners/${sDeal.id}/answer-hours`, { hours: 2, was: null, reason: 'Taken over' }); check(r.status === 403, `PUT Senchi's partner's time to answer under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('PUT', `${base}/partners/${sDeal.id}/answer-hours`, { hours: 2, was: null, reason: 'Taken over' }); check(r.status === 404, `…and under host B's own address → 404 (got ${r.status})`)
  r = await b.call('PUT', `/api/host/senchi/partners/${sDeal.id}/paper-copy`, { own: 'not_needed', was: null, reason: 'Taken over' }); check(r.status === 403, `PUT whether Senchi's partner needs a copy of its agreement under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('PUT', `${base}/partners/${sDeal.id}/paper-copy`, { own: 'not_needed', was: null, reason: 'Taken over' }); check(r.status === 403, `…and under host B's own address, a sys-admin's alone to say → 403 (got ${r.status})`)
  await q(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [ownerId])
  r = await b.call('POST', `${base}/products`, { partnershipId: sDeal.id, name: 'Borrowed partner', slug: `xt-borrow-${suffix}`, kind: 'meal', priceBasis: 'per_person' })
  check(r.status === 404, `POST a product under Senchi's partnership → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/partners`, { name: 'Senchi Retreat', slug: 'senchi', partnerType: 'other' })
  check(r.status === 403, `POST a new partner as a host owner → 403, only 82Brands adds partners (got ${r.status})`)
  r = await b.call('GET', `${base}/products`)
  check(r.status === 200 && r.json?.products?.length === 2 && r.json.products.every(p => [bProduct, bStay].includes(p.id)), `host B's product list holds only its own two products (got ${r.status}, ${r.json?.products?.length})`)
  r = await b.call('GET', `${base}/partners`)
  check(r.status === 200 && !r.text.includes(sDeal.id), `host B's partner list holds none of Senchi's partners (got ${r.status})`)

  console.log(`== host B's owner and Senchi Retreat's bookings (#38)`)
  r = await b.call('POST', `/api/host/senchi/bookings/${made.bookingCode}/lines/xt-stop/answer`, { answer: 'decline' })
  check(r.status === 403, `answer a stop on Senchi's booking under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/lines/xt-stop/answer`, { answer: 'decline' })
  check(r.status === 404, `answer a stop on Senchi's booking under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `/api/host/senchi/bookings/${made.bookingCode}/lines/xt-stop/move`, { answer: 'yes', day: 0 })
  check(r.status === 403, `record a weather move on Senchi's booking under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/lines/xt-stop/move`, { answer: 'yes', day: 0 })
  check(r.status === 404, `record a weather move on Senchi's booking under host B's address → 404 (got ${r.status})`)
  const quote = { lines: [{ product: 'xt-stop', amountPesewas: 100 }], validUntil: '2031-01-01' }
  r = await b.call('POST', `/api/host/senchi/bookings/${made.bookingCode}/quote`, quote)
  check(r.status === 403, `quote Senchi's booking under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/quote`, quote)
  check(r.status === 404, `quote Senchi's booking under host B's address → 404 (got ${r.status})`)
  // Moving a booking's day (#377, D145)
  const move = { date: '2031-02-01', reason: 'Cross-tenant check' }
  r = await b.call('POST', `/api/host/senchi/bookings/${made.bookingCode}/move`, move)
  check(r.status === 403, `move Senchi's booking under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/move`, move)
  check(r.status === 404, `move Senchi's booking under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `/api/host/senchi/bookings/${made.bookingCode}/messages`, { kind: 'booking' })
  check(r.status === 403, `send Senchi's guest a message under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/messages`, { kind: 'booking' })
  check(r.status === 404, `send Senchi's guest a message under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `/api/host/senchi/bookings/${made.bookingCode}/notes`, { body: 'cross-tenant note' })
  check(r.status === 403, `note on Senchi's booking under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/notes`, { body: 'cross-tenant note' })
  check(r.status === 404, `note on Senchi's booking under host B's address → 404 (got ${r.status})`)
  r = await b.call('GET', `${base}/bookings/${made.bookingCode}/move?date=2031-02-01`)
  check(r.status === 404, `preview a move of Senchi's booking under host B's address → 404 (got ${r.status})`)
  // Guests' WhatsApp chats (#61, D302): each host's own, under either address
  const chatId = randomUUID()
  await db.query(`INSERT INTO whatsapp_chat (id, contact, contact_hash, organization_id, state, reason, waiting_since, messages) VALUES ($1, '+233200000000', $2, (SELECT id FROM organization WHERE slug = 'senchi'), 'person', 'asked', now(), '[{"from":"guest","text":"XT words","at":"2026-01-01T00:00:00Z"}]')`, [chatId, `xt-${chatId}`])
  for (const [m, path, body] of [['GET', '/chats'], ['GET', `/chats/${chatId}`], ['POST', `/chats/${chatId}/reply`, { text: 'cross-tenant' }], ['POST', `/chats/${chatId}/done`, {}]]) {
    r = await b.call(m, `/api/host/senchi${path}`, body)
    check(r.status === 403 && !r.text.includes('XT words'), `${m} Senchi's ${path.split('/').filter(x => x !== chatId).join('/')} under Senchi's address → 403 (got ${r.status})`)
    r = await b.call(m, `${base}${path}`, body)
    check(!r.text.includes('XT words') && !(r.json?.chats ?? []).length && r.status === (path === '/chats' ? 200 : 404), `${m} ${path.split('/').filter(x => x !== chatId).join('/')} under host B's address finds none of Senchi's (got ${r.status})`)
  }
  await db.query(`DELETE FROM whatsapp_chat WHERE id = $1`, [chatId])
  r = await b.call('GET', '/api/host/senchi/today')
  check(r.status === 403, `Senchi's Today → 403 (got ${r.status})`)
  // A host's own rules (#658): another host reads and changes only its own
  r = await b.call('GET', '/api/host/senchi/rules/partner-answers')
  check(r.status === 403, `Senchi's booking rules → 403 (got ${r.status})`)
  r = await b.call('PUT', '/api/host/senchi/rules/partner-answers', { settings: { openHour: 7, closeHour: 20, answerHours: 2, nextMorningHour: 10 }, reason: 'cross-tenant', basedOn: null })
  check(r.status === 403, `change Senchi's booking rules → 403 (got ${r.status})`)
  r = await b.call('DELETE', '/api/host/senchi/rules/partner-answers', { reason: 'cross-tenant', basedOn: '2026-01-01T00:00:00.000Z' })
  check(r.status === 403, `clear Senchi's booking rules → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/rules/partner-answers`)
  check(r.status === 200 && r.json?.own === false, `host B reads its own booking rules, the platform's (got ${r.status} ${r.json?.own})`)
  // Home's card for assistants (#409): another host's figures never show; Senchi's own admin sees them
  const span = `from=${new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)}&to=${new Date().toISOString().slice(0, 10)}`
  r = await admin.call('GET', `/api/host/senchi/assistants?${span}`)
  check(r.status === 200 && r.json?.sent?.bookings >= 1 && !r.text.includes('XT guest') && !r.text.includes(made.bookingCode), `Senchi's assistants card, as Senchi's sys-admin: counts the booking, names no one (got ${r.status}, ${JSON.stringify(r.json?.sent)})`)
  r = await b.call('GET', `/api/host/senchi/assistants?${span}`)
  check(r.status === 403, `Senchi's assistants card → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/assistants?${span}`)
  check(r.status === 200 && r.json?.made?.bookings === 0 && r.json?.sent?.bookings === 0, `host B's assistants card counts none of Senchi's (got ${r.status}, ${JSON.stringify(r.json?.made)})`)
  r = await b.call('GET', '/api/host/senchi/home?from=2026-01-01&to=2026-12-31')
  check(r.status === 403 && !r.text.includes('XT guest'), `Senchi's Home figures → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/today`)
  check(r.status === 200 && !r.text.includes(made.bookingCode), `host B's Today holds none of Senchi's bookings (got ${r.status})`)
  r = await b.call('GET', `/api/host/senchi/bookings?q=${made.bookingCode}`)
  check(r.status === 403, `Senchi's booking list → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/bookings?when=all&q=${made.bookingCode}`)
  check(r.status === 200 && r.json?.total === 0, `host B's booking search finds none of Senchi's (got ${r.status}, ${r.json?.total})`)
  // The guests list (#383, D128): another host's guests never show, under either address; Senchi's own admin sees them
  r = await admin.call('GET', '/api/host/senchi/guests?q=XT')
  check(r.status === 200 && r.json?.total >= 1 && r.text.includes('+233200000000'), `Senchi's guests, as Senchi's sys-admin → found (got ${r.status}, ${r.json?.total})`)
  r = await b.call('GET', '/api/host/senchi/guests?q=XT')
  check(r.status === 403 && !r.text.includes('+233200000000'), `Senchi's guests → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/guests?q=XT`)
  check(r.status === 200 && r.json?.total === 0 && !r.text.includes('+233200000000'), `host B's guests hold none of Senchi's (got ${r.status}, ${r.json?.total})`)
  r = await b.call('GET', `/api/host/senchi/bookings/${made.bookingCode}`)
  check(r.status === 403, `open Senchi's booking under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/bookings/${made.bookingCode}`)
  check(r.status === 404 && !r.text.includes('+233200000000') && !r.text.includes('XT guest'), `open Senchi's booking under host B's address → 404 (got ${r.status})`)
  r = await b.call('GET', `/api/host/senchi/bookings/${made.bookingCode}/cancel`)
  check(r.status === 403, `preview cancelling Senchi's booking under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/bookings/${made.bookingCode}/cancel`)
  check(r.status === 404, `preview cancelling Senchi's booking under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `/api/host/senchi/bookings/${made.bookingCode}/cancel`, { why: 'full_refund', expectRefundPesewas: 0, reason: 'Cross-tenant check' })
  check(r.status === 403, `cancel Senchi's booking under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/cancel`, { why: 'full_refund', expectRefundPesewas: 0, reason: 'Cross-tenant check' })
  check(r.status === 404, `cancel Senchi's booking under host B's address → 404 (got ${r.status})`)
  const line = await one(`SELECT status FROM booking_line WHERE booking_id = $1`, [made.bookingId])
  check(line.status === 'requested', `Senchi's stop is still waiting (${line.status})`)

  const after = await one(`SELECT name FROM product WHERE id = $1`, [sProduct.id])
  check(after.name === sProduct.name, `Senchi's product name unchanged (${after.name})`)
  check(!!(await one(`SELECT 1 AS x FROM schedule_rule WHERE id = $1`, [made.ruleId])), `Senchi's rule still there`)
  check(!!(await one(`SELECT 1 AS x FROM schedule_exception WHERE id = $1`, [made.exceptionId])), `Senchi's exception still there`)
  check((await one(`SELECT count(*)::int AS n FROM schedule_rule WHERE product_id = $1 AND valid_from = '2031-02-01'`, [sProduct.id])).n === 0, `no rule added to Senchi's product`)

  console.log(`== host B's owner and Senchi Retreat's payouts (#46)`)
  const sPartner = (await one(`SELECT partner_organization_id AS id FROM partnership WHERE id = $1`, [sDeal.id])).id
  made.payoutId = randomUUID()
  await q(`INSERT INTO payout (id, organization_id, partner_organization_id, code, week_of, amount_pesewas) VALUES ($1, $2, $3, $4, current_date, 1234)`, [made.payoutId, senchi.id, sPartner, `PO-XT-${suffix}`])
  r = await b.call('GET', '/api/host/senchi/payouts'); check(r.status === 403, `GET Senchi's payouts under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/payouts`); check(r.status === 200 && !r.text.includes(`PO-XT-${suffix}`) && !r.text.includes(sPartner), `host B's payout list holds none of Senchi's payouts or partners (got ${r.status})`)
  r = await b.call('GET', `${base}/payouts/${made.payoutId}`); check(r.status === 404, `GET Senchi's payout under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/payouts/${made.payoutId}/paid`, { reference: 'XT12345', expectPesewas: 1234 }); check(r.status === 404, `mark Senchi's payout paid under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/payouts/${made.payoutId}/check`); check(r.status === 404, `check Senchi's payout under host B's address → 404 (got ${r.status})`)
  for (const [path, body] of [[`${base}/payouts/${made.payoutId}/send`, { expectPesewas: 1234 }], [`${base}/payouts/${made.payoutId}/otp`, { otp: '123456' }], [`${base}/payouts/recipients`, { partnerId: sPartner, name: 'Taken over', phone: '0240000000', network: 'MTN' }], [`${base}/payouts/shares/${made.payoutId}`, { outcome: 'made', note: 'Taken over', confirm: true }]]) {
    r = await b.call('POST', path, body); check(refused(r), `POST ${path.replace(base, '…')} as host B's owner → refused (got ${r.status})`)
  }
  r = await b.call('GET', `${base}/payouts/statement?partner=${sPartner}&month=2027-01&format=csv`); check(r.status === 404, `Senchi's partner's statement under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/payouts/build`); check(r.status === 200 && r.json?.stops === 0, `host B builds its own list: nothing of Senchi's (got ${r.status})`)
  check((await one(`SELECT status, amount_pesewas FROM payout WHERE id = $1`, [made.payoutId]))?.status === 'owed', `Senchi's payout unchanged`)
  // Where Senchi is paid for its own stops, and what it is paid (#730, D328)
  r = await b.call('GET', '/api/host/senchi/payouts/account'); check(r.status === 403 && !r.text.includes('hint'), `read where Senchi is paid → 403 (got ${r.status})`)
  r = await b.call('PUT', '/api/host/senchi/payouts/account', { name: 'Taken over', phone: '0240000000', network: 'MTN' }); check(r.status === 403, `change where Senchi is paid → 403 (got ${r.status})`)
  r = await b.call('POST', `${base}/payouts/recipients`, { partnerId: senchi.id, name: 'Taken over', phone: '0240000000', network: 'MTN' }); check(refused(r), `register Senchi's account under host B's address → refused (got ${r.status})`)
  r = await b.call('GET', `${base}/payouts/statement?partner=${senchi.id}&month=2027-01&format=csv`); check(r.status === 404, `Senchi's own statement under host B's address → 404 (got ${r.status})`)
  check(!(await one(`SELECT 1 AS x FROM host_payout_account WHERE organization_id = $1 AND hint LIKE '%000'`, [senchi.id])), `Senchi's account not taken over`)
  // An affiliate with an earning on Senchi's booking, on an affiliate payout of Senchi's (#533, D228)
  made.affiliateId = (await one(`INSERT INTO affiliate (id, slug, name) VALUES (gen_random_uuid(), $1, 'XT affiliate') RETURNING id`, [`xt-aff-${suffix}`])).id
  made.affPayoutId = randomUUID()
  await q(`INSERT INTO payout (id, organization_id, affiliate_id, code, week_of, amount_pesewas) VALUES ($1, $2, $3, $4, current_date, 5000)`, [made.affPayoutId, senchi.id, made.affiliateId, `PO-XA-${suffix}`])
  await q(`INSERT INTO affiliate_earning (id, affiliate_id, booking_id, booking_code, on_date, margin_pesewas, amount_pesewas, payout_id) VALUES (gen_random_uuid(), $1, $2, $3, '2027-01-10', 5000, 5000, $4)`, [made.affiliateId, made.bookingId, made.bookingCode, made.affPayoutId])
  r = await b.call('GET', `${base}/payouts/statement?affiliate=${made.affiliateId}&month=2027-01&format=csv`); check(r.status === 404 && !r.text.includes(made.bookingCode), `Senchi's affiliate's statement under host B's address → 404 (got ${r.status})`)
  r = await b.call('GET', `${base}/payouts`); check(r.status === 200 && !r.text.includes(`PO-XA-${suffix}`) && !r.text.includes(made.affiliateId), `host B's payout list holds none of Senchi's affiliate payouts or affiliates (got ${r.status})`)
  r = await b.call('GET', `${base}/payouts/${made.affPayoutId}`); check(r.status === 404, `GET Senchi's affiliate payout under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/payouts/${made.affPayoutId}/paid`, { reference: 'XT12345', expectPesewas: 5000 }); check(r.status === 404, `mark Senchi's affiliate payout paid under host B's address → 404 (got ${r.status})`)
  check((await one(`SELECT status FROM payout WHERE id = $1`, [made.affPayoutId]))?.status === 'owed', `Senchi's affiliate payout unchanged`)

  console.log(`== host B's owner and Senchi Retreat's companies, rate cards and invoices (#63)`)
  made.accountId = randomUUID()
  made.cardId = randomUUID()
  made.invoiceNumber = `INV-1999-${String(Math.floor(Math.random() * 9000) + 1000)}`
  await q(`INSERT INTO corporate_account (id, organization_id, name) VALUES ($1, $2, $3)`, [made.accountId, senchi.id, `XT company ${suffix}`])
  await q(`INSERT INTO rate_card (id, organization_id, account_id, valid_from, valid_to) VALUES ($1, $2, $3, '2031-01-01', '2031-06-30')`, [made.cardId, senchi.id, made.accountId])
  await q(`INSERT INTO invoice (id, organization_id, booking_id, account_id, year, seq, number, content, total_pesewas) VALUES ($1, $2, $3, $4, 1999, $5, $6, '{}', 1234)`, [randomUUID(), senchi.id, made.bookingId, made.accountId, Number(made.invoiceNumber.slice(-4)), made.invoiceNumber])
  r = await b.call('GET', '/api/host/senchi/companies'); check(r.status === 403, `Senchi's companies under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('POST', '/api/host/senchi/companies', { name: `XT added ${suffix}` }); check(r.status === 403, `add a company to Senchi under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/companies`); check(r.status === 200 && !r.text.includes(`XT company ${suffix}`), `host B's companies hold none of Senchi's (got ${r.status})`)
  r = await b.call('GET', `${base}/companies/${made.accountId}`); check(r.status === 404, `GET Senchi's company under host B's address → 404 (got ${r.status})`)
  r = await b.call('PUT', `${base}/companies/${made.accountId}`, { name: 'Taken over' }); check(r.status === 404, `change Senchi's company under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/companies/${made.accountId}/cards`, { validFrom: '2031-07-01', validTo: '2031-12-31', prices: [{ productId: bProduct, unitPricePesewas: 1000 }] }); check(r.status === 404, `add a card to Senchi's company under host B's address → 404 (got ${r.status})`)
  r = await b.call('PUT', `${base}/companies/${made.accountId}/cards/${made.cardId}`, { validFrom: '2031-01-01', validTo: '2031-06-30', prices: [{ productId: bProduct, unitPricePesewas: 1000 }] }); check(r.status === 404, `change Senchi's card under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/company`, { accountId: null }); check(r.status === 404, `change Senchi's booking's company under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/invoices`, {}); check(r.status === 404, `invoice Senchi's booking under host B's address → 404 (got ${r.status})`)
  r = await b.call('GET', `${base}/invoices/${made.invoiceNumber}`); check(r.status === 404, `download Senchi's invoice under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/invoices/${made.invoiceNumber}/void`, { reason: 'Taken over' }); check(r.status === 404, `void Senchi's invoice under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/invoices/${made.invoiceNumber}/send`, { confirm: true }); check(r.status === 404, `email Senchi's invoice under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/companies/${made.accountId}/link`); check(r.status === 404, `make a booking link for Senchi's company under host B's address → 404 (got ${r.status})`)
  r = await b.call('DELETE', `${base}/companies/${made.accountId}/link`); check(r.status === 404, `end Senchi's company's link under host B's address → 404 (got ${r.status})`)
  check((await one(`SELECT count(*)::int AS n FROM company_link WHERE account_id = $1`, [made.accountId]))?.n === 0, `no link was made for Senchi's company`)
  check((await one(`SELECT status FROM invoice WHERE number = $1`, [made.invoiceNumber]))?.status === 'issued' && (await one(`SELECT name FROM corporate_account WHERE id = $1`, [made.accountId]))?.name === `XT company ${suffix}`, `Senchi's company and invoice unchanged`)
  // Credit terms (#583, D254): another host's company, booking or transfer is 404 before any role or two-step check
  made.transferId = randomUUID()
  await q(`INSERT INTO bank_transfer (id, organization_id, booking_id, amount_pesewas, received_on, bank_reference) VALUES ($1, $2, $3, 100, current_date, 'XT-REF')`, [made.transferId, senchi.id, made.bookingId])
  r = await b.call('PUT', `${base}/companies/${made.accountId}/credit`, { credit: { days: 60, limitPesewas: 100000000 } }); check(r.status === 404, `grant Senchi's company credit under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/credit`, { confirm: true, expectPesewas: 1234 }); check(r.status === 404, `put Senchi's booking on credit under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/transfers`, { amountPesewas: 100, receivedOn: '2026-01-01', reference: 'XT-REF', seen: true }); check(r.status === 404, `record a transfer on Senchi's booking under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/paybacks`, { amountPesewas: 100, sentOn: '2026-01-01', reference: 'XT-REF', sent: true }); check(r.status === 404, `record money paid back on Senchi's booking under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/bookings/${made.bookingCode}/charge-shares`, { on: true }); check(r.status === 404, `put shares of Senchi's booking on the payout list under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `${base}/transfers/${made.transferId}/reverse`, { reason: 'Taken over' }); check(r.status === 404, `reverse Senchi's transfer under host B's address → 404 (got ${r.status})`)
  check((await one(`SELECT credit_days FROM corporate_account WHERE id = $1`, [made.accountId]))?.credit_days == null && (await one(`SELECT status FROM bank_transfer WHERE id = $1`, [made.transferId]))?.status === 'received' && (await one(`SELECT on_credit_at FROM booking WHERE id = $1`, [made.bookingId]))?.on_credit_at == null, `Senchi's company, booking and transfer unchanged`)

  console.log(`== host B's owner and Senchi Retreat's host brand and its invoices (#142)`)
  made.brandNumber = `BRD-1999-${String(Math.floor(Math.random() * 9000) + 1000)}`
  made.brandOrg = (await q(`INSERT INTO host_brand (organization_id, billing_name, accent, accent_ink, heading_font, radius) VALUES ($1, $2, '#1F4E79', '#FFFFFF', 'Fraunces', '0rem') ON CONFLICT (organization_id) DO NOTHING RETURNING organization_id`, [senchi.id, `XT brand ${suffix}`])).length ? senchi.id : null
  await q(`INSERT INTO brand_invoice (id, organization_id, year, seq, number, content, total_pesewas) VALUES ($1, $2, 1999, $3, $4, '{}', 1234)`, [randomUUID(), senchi.id, Number(made.brandNumber.slice(-4)), made.brandNumber])
  r = await b.call('GET', '/api/host/senchi/brand'); check(r.status === 403, `Senchi's brand under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('PUT', '/api/host/senchi/brand', { accent: '#1F4E79', accentInk: '#FFFFFF', headingFont: 'Fraunces', radius: '0rem' }); check(r.status === 403, `change Senchi's brand → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/brand`); check(r.status === 200 && !r.text.includes(`XT brand ${suffix}`) && !r.text.includes(made.brandNumber), `host B's brand page holds nothing of Senchi's (got ${r.status})`)
  r = await b.call('GET', `${base}/brand/invoices/${made.brandNumber}`); check(r.status === 404, `download Senchi's brand invoice under host B's address → 404 (got ${r.status})`)
  for (const [path, body] of [['/switch', { on: true, reason: 'Taken over' }], ['/invoices', { amountPesewas: 100, from: '2031-01-01', to: '2031-01-31' }], [`/invoices/${made.brandNumber}/paid`, { paidOn: '2026-01-01', reference: 'XT-REF', seen: true }], [`/invoices/${made.brandNumber}/void`, { reason: 'Taken over' }]]) {
    r = await b.call('POST', `/api/host/senchi/brand${path}`, body); check(r.status === 403, `POST Senchi's brand ${path.split('/').pop()} as host B → 403 (got ${r.status})`)
    r = await b.call('POST', `${base}/brand${path}`, body); check(r.status === 403, `and under host B's own address, not a sys-admin → 403 (got ${r.status})`)
  }
  check((await one(`SELECT status FROM brand_invoice WHERE number = $1`, [made.brandNumber]))?.status === 'issued', `Senchi's brand invoice unchanged`)

  r = await b.call('GET', '/api/host/senchi/reports/monthly?from=2027-01&to=2027-02'); check(r.status === 403, `Senchi's monthly totals under Senchi's address → 403 (got ${r.status})`)
  const thisMonth = new Date().toISOString().slice(0, 7)
  r = await b.call('GET', `${base}/reports/monthly?from=${thisMonth}&to=${thisMonth}`); check(r.status === 200 && r.json?.rows?.length === 1 && r.json.rows[0].bookings === 0, `host B's monthly totals this month: nothing of Senchi's (got ${r.status})`)
  // Taps on Plan it with your group (#320, D293): each host's own counts
  r = await b.call('GET', `/api/host/senchi/reports/group-taps?from=${thisMonth}&to=${thisMonth}`); check(r.status === 403, `Senchi's group taps under Senchi's address → 403 (got ${r.status})`)
  // A count of Senchi's own, on an occasion no booking has, so the next lines can fail
  made.tapTheme = 'xt-tap-occasion'
  await q(`INSERT INTO group_share_tap (id, organization_id, on_date, theme_slug, count) VALUES (gen_random_uuid(), $1, date_trunc('month', now() at time zone 'UTC')::date, $2, 2), (gen_random_uuid(), $1, (now() at time zone 'UTC')::date + 40, $2, 5)`, [senchi.id, made.tapTheme])
  r = await b.call('GET', `${base}/reports/group-taps?from=${thisMonth}&to=${thisMonth}`); check(r.status === 200 && r.json?.rows?.length === 0, `host B's group taps this month: nothing of Senchi's (got ${r.status} ${JSON.stringify(r.json?.rows)})`)
  r = await admin.call('GET', `/api/host/senchi/reports/group-taps?from=${thisMonth}&to=${thisMonth}`); check(r.status === 200 && JSON.stringify(r.json?.rows?.filter(x => x.theme === made.tapTheme)) === JSON.stringify([{ month: thisMonth, theme: made.tapTheme, taps: 2 }]), `Senchi's own: this month's count and no later one (got ${r.status} ${JSON.stringify(r.json?.rows)})`)
  for (const path of ['/api/admin/guests/find', '/api/admin/guests/export', '/api/admin/guests/forget']) {
    r = await b.call('POST', path, { q: '0240000000', expect: { bookings: 0, signups: 0 } }); check(r.status === 403, `POST ${path} as a host owner → 403 (got ${r.status})`)
  }

  // Hunts and the words on their cards (#934, D386): sys-admins only
  for (const [method, path] of [['GET', '/api/admin/hunts'], ['POST', '/api/admin/hunts'], ['POST', '/api/admin/hunts/check'], ['GET', `/api/admin/hunts/${randomUUID()}/cards`], ['POST', `/api/admin/hunts/${randomUUID()}/stop`],
    // Hunts by the ticket and their sponsors (#1114)
    ['GET', '/api/admin/hunts/tickets'], ['POST', '/api/admin/hunts/tickets'], ['POST', '/api/admin/hunts/tickets/check'], ['POST', `/api/admin/hunts/tickets/${randomUUID()}/off`], ['POST', `/api/admin/hunts/tickets/${randomUUID()}/keep`],
    ['GET', '/api/admin/hunts/sponsors'], ['POST', '/api/admin/hunts/sponsors'], ['PUT', `/api/admin/hunts/sponsors/${randomUUID()}`], ['POST', `/api/admin/hunts/sponsors/${randomUUID()}/switch`], ['POST', '/api/admin/hunts/sponsored'], ['DELETE', `/api/admin/hunts/sponsored/${randomUUID()}`], ['POST', `/api/admin/hunts/sponsored/${randomUUID()}/paid`],
    ['PUT', `/api/admin/hunts/sponsors/${randomUUID()}/billing`], ['POST', `/api/admin/hunts/sponsored/${randomUUID()}/invoices`], ['POST', `/api/admin/hunts/sponsored/${randomUUID()}/invoices/void`], ['GET', `/api/admin/hunts/sponsored/${randomUUID()}/invoices/SPN-2027-0001`]]) {
    r = await b.call(method, path, method === 'POST' || method === 'PUT' ? {} : undefined); check(r.status === 403, `${method} ${path.replace(/[0-9a-f-]{36}/, ':id')} as a host owner → 403 (got ${r.status})`)
  }

  // The 82Brands Home (#524, D188): every host's figures, sys-admins only; a host owner and a signed-out caller are refused
  const phQuery = `from=2026-01-01&to=${new Date().toISOString().slice(0, 10)}`
  r = await b.call('GET', `/api/admin/platform/home?${phQuery}`)
  check(r.status === 403 && !r.text.includes(made.bookingCode), `82Brands' platform Home as a host owner → 403 (got ${r.status})`)
  r = await person().call('GET', `/api/admin/platform/home?${phQuery}`)
  check(r.status === 401, `82Brands' platform Home signed out → 401 (got ${r.status})`)
  r = await admin.call('GET', '/api/admin/platform/home?from=2026-12-31&to=2026-01-01')
  check(r.status === 400, `82Brands' platform Home with the dates the wrong way round → 400 (got ${r.status})`)
  // Figures, worked out by hand: a paid partner booking (GH₵500 in), GH₵1,200 of stops at 4 × GH₵220 to the partner,
  // GH₵100 off with an offer code: margin 120000 - 4 × 22000 - 10000 = 22000 pesewas. Read as a change on what's there already
  const homeBefore = (await admin.call('GET', `/api/admin/platform/home?${phQuery}`)).json
  made.marginBookingId = randomUUID()
  const marginCode = `XM-${suffix.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, 'A').padEnd(6, 'A').slice(0, 6)}`
  await q(`INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, contact_name, contact_phone, terms_accepted_at, promo_code, discount_pesewas, total_pesewas)
           VALUES ($1, $2, $3, $4, 'x', 'xt', 'paid', '2031-01-07', 4, 'XM guest', '+233200000001', now(), 'XMCODE', 10000, 110000)`, [made.marginBookingId, senchi.id, marginCode, randomUUID()])
  const marginPartner = (await one(`SELECT partner_organization_id AS id FROM partnership WHERE host_organization_id = $1 LIMIT 1`, [senchi.id])).id
  await q(`INSERT INTO booking_line (id, organization_id, booking_id, supplier_organization_id, product_slug, label, booking_mode, sort_order, on_date, status, units, amount_pesewas, unit_net_pesewas)
           VALUES ($1, $2, $3, $4, 'xm-stop', 'XM stop', 'instant', 0, '2031-01-07', 'accepted', 4, 120000, 22000)`, [randomUUID(), senchi.id, made.marginBookingId, marginPartner])
  const marginPayer = randomUUID()
  await q(`INSERT INTO booking_payer (id, organization_id, booking_id, number, is_organiser) VALUES ($1, $2, $3, 1, true)`, [marginPayer, senchi.id, made.marginBookingId])
  await q(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paystack_transaction_id, paid_at)
           VALUES (gen_random_uuid(), $1, $2, $3, 'deposit', 1, $4, 50000, 'success', 7, now())`, [senchi.id, made.marginBookingId, marginPayer, `${marginCode}-1`])
  r = await admin.call('GET', `/api/admin/platform/home?${phQuery}`)
  const homeAfter = r.json
  check(r.status === 200 && homeAfter?.bookings?.value === homeBefore.bookings.value + 1 && homeAfter.collected.pesewas === homeBefore.collected.pesewas + 50000 && homeAfter.margin.pesewas === homeBefore.margin.pesewas + 22000,
    `82Brands' platform Home as a sys-admin: one paid partner booking adds 1 booking, GH₵500 collected and GH₵220 margin, after the offer code (got ${r.status}, ${JSON.stringify(homeAfter && { b: homeAfter.bookings.value - homeBefore.bookings.value, c: homeAfter.collected.pesewas - homeBefore.collected.pesewas, m: homeAfter.margin.pesewas - homeBefore.margin.pesewas })})`)
  check(homeAfter?.latest?.some(x => x.code === marginCode && x.hostSlug === 'senchi' && x.totalPesewas === 110000) && homeAfter.latest.every(x => x.hostSlug && !('contactName' in x) && !('contactPhone' in x) && !('contactEmail' in x)) && !r.text.includes('XM guest') && !r.text.includes('XT guest') && !r.text.includes('+233200000001'),
    `and the table lists it under its host, with no guest details (got ${homeAfter?.latest?.length} rows)`)
  check(homeAfter?.series?.reduce((n, d) => n + d.collectedPesewas, 0) === homeAfter?.collected.pesewas && homeAfter.series.reduce((n, d) => n + d.marginPesewas, 0) === homeAfter.margin.pesewas, `and the chart adds up to the cards`)
  await q(`DELETE FROM payment WHERE booking_id = $1`, [made.marginBookingId])
  await q(`DELETE FROM booking WHERE id = $1`, [made.marginBookingId])
  made.marginBookingId = null
  r = await b.call('GET', '/api/admin/files/archived?slug=senchi'); check(r.status === 403, `GET archived files as a host owner → 403 (got ${r.status})`)
  r = await b.call('POST', '/api/admin/files/destroy', { slug: 'senchi', id: '00000000-0000-4000-8000-000000000000', expectName: 'x' }); check(r.status === 403, `POST destroy a file as a host owner → 403 (got ${r.status})`)

  console.log(`== partner logins (#64): another organisation's partner pages and stops`)
  const sPartnerOrg = await one(`SELECT id, slug FROM organization WHERE id = $1`, [sPartner])
  await q(`UPDATE booking_line SET supplier_organization_id = $2, unit_net_pesewas = 1500 WHERE id = $1`, [made.lineId, sPartner])
  const pBase = `/api/partner/${sPartnerOrg.slug}`
  for (const path of [`${pBase}/home`, `${pBase}/trips`, `${pBase}/money`, `${pBase}/statement?host=${senchi.id}&month=2027-01&format=csv`]) {
    r = await b.call('GET', path); check(r.status === 403 && !r.text.includes(made.bookingCode), `GET ${path} as host B's owner → 403 (got ${r.status})`)
  }
  // Its launch kit (#1364): approved for that business alone
  for (const path of [`${pBase}/launch-kit`, `${pBase}/launch-kit/picture`]) { r = await b.call('GET', path); check(r.status === 403, `GET ${path} as host B's owner → 403 (got ${r.status})`) }
  // Who is driving (#1112, D474): another organisation's owner neither reads nor says it
  const aDriver = { name: 'Kofi Check', phone: '024 000 0086', car: 'White Hiace' }
  const aRideCar = { no: 1, vehicle: made.lineId, name: 'Kofi Check', phone: '024 000 0086' }
  r = await b.call('GET', `${pBase}/drivers`); check(r.status === 403 && !r.text.includes(made.bookingCode), `read Senchi's partner's pick-ups → 403 (got ${r.status})`)
  r = await b.call('PUT', `${pBase}/drivers/${made.lineId}`, aDriver); check(r.status === 403, `say who drives one → 403 (got ${r.status})`)
  r = await b.call('POST', `${pBase}/drivers/${made.lineId}/gate`); check(r.status === 403, `open a guest's own gate → 403 (got ${r.status})`)
  // Which car goes on it, and who drives (#1123)
  r = await b.call('GET', `${pBase}/drivers/${made.lineId}/cars`); check(r.status === 403, `read which of a partner's cars can go on one → 403 (got ${r.status})`)
  r = await b.call('PUT', `${pBase}/drivers/${made.lineId}/cars`, aRideCar); check(r.status === 403, `choose the car on one → 403 (got ${r.status})`)
  // The partner's gate (#1307, D484)
  r = await b.call('GET', `${pBase}/gate`); check(r.status === 403, `read Senchi's partner's gate → 403 (got ${r.status})`)
  r = await b.call('POST', `${pBase}/gate`, { pin: { lat: 6.2, lng: 0.1 } }); check(r.status === 403, `pin it → 403 (got ${r.status})`)
  r = await b.call('POST', `${pBase}/gate/landmark`, { pin: { lat: 6.2, lng: 0.1 } }); check(r.status === 403, `pin its landmark → 403 (got ${r.status})`)
  // Where a partner is paid (#67, D290): another organisation's owner neither reads nor changes it
  r = await b.call('GET', `${pBase}/payout-details`); check(r.status === 403 && !r.text.includes('hint'), `read where Senchi's partner is paid → 403 (got ${r.status})`)
  r = await b.call('PUT', `${pBase}/payout-details`, { name: 'Taken over', phone: '0240000000', network: 'MTN' }); check(r.status === 403, `change where Senchi's partner is paid → 403 (got ${r.status})`)
  r = await b.call('POST', `${pBase}/lines/${made.lineId}/answer`, { answer: 'accept' }); check(r.status === 403, `answer Senchi's partner's stop under that partner's address → 403 (got ${r.status})`)
  r = await b.call('POST', `${pBase}/lines/${made.lineId}/move`, { answer: 'yes' }); check(r.status === 403, `answer a weather move on Senchi's partner's stop under that partner's address → 403 (got ${r.status})`)
  r = await b.call('POST', `${pBase}/lines/${made.lineId}/status`, { kind: 'boarding' }); check(r.status === 403, `tap a status on Senchi's partner's stop under that partner's address → 403 (got ${r.status})`)
  r = await b.call('GET', `${pBase}/lines/${made.lineId}/contact`); check(r.status === 403 && !r.text.includes('+233'), `read the guest's number on Senchi's partner's stop under that partner's address → 403 (got ${r.status})`)
  // The photographer's set (#587): another organisation's sets, items and take-back
  const fakeItem = '00000000-0000-4000-8000-000000000000'
  for (const [m, path] of [['GET', `${pBase}/photo-sets`], ['GET', `${pBase}/photo-sets/${made.lineId}`], ['POST', `${pBase}/photo-sets/${made.lineId}/items`], ['GET', `${pBase}/photo-sets/${made.lineId}/items/${fakeItem}`], ['DELETE', `${pBase}/photo-sets/${made.lineId}/items/${fakeItem}`]]) {
    r = await b.call(m, path, m === 'POST' ? {} : undefined); check(r.status === 403, `${m} ${path.replace(pBase, 'Senchi\'s partner')} as host B's owner → 403 (got ${r.status})`)
  }
  // Treasure trails (#128, D306): another organisation's, under its address and under host B's
  const aTrail = { trail: { mode: 'walk', title: 'Taken over', intro: '', treasures: [] }, version: 0 }
  for (const [m, path, body] of [['GET', `${pBase}/trails`], ['GET', `${pBase}/trails/${sProduct.id}`], ['PUT', `${pBase}/trails/${sProduct.id}`, aTrail], ['GET', `/api/host/senchi/trails/${sProduct.id}`], ['PUT', `/api/host/senchi/trails/${sProduct.id}`, aTrail], ['POST', `/api/host/senchi/trails/${sProduct.id}/publish`, { on: true, version: 1, walked: true }]]) {
    r = await b.call(m, path, body); check(r.status === 403, `${m} ${path.replace(sProduct.id, 'Senchi\'s product')} as host B's owner → 403 (got ${r.status})`)
  }
  for (const [m, path, body] of [['GET', `${base}/trails/${sProduct.id}`], ['PUT', `${base}/trails/${sProduct.id}`, aTrail], ['POST', `${base}/trails/${sProduct.id}/publish`, { on: true, version: 1, walked: true }]]) {
    r = await b.call(m, path, body); check(r.status === 404, `${m} the trail of Senchi's product under host B's address → 404 (got ${r.status})`)
  }
  check(Number((await one(`SELECT count(*)::int AS n FROM trail WHERE product_id = $1 AND draft->>'title' = 'Taken over'`, [sProduct.id])).n) === 0, 'no trail was written on Senchi\'s product')
  // Its listings (#138, D292), under its own address and, once host B is a partner too, under host B's; and the host's side
  const listingId = randomUUID()
  const emptyListing = { name: 'Taken over', description: '', kind: 'experience', priceBasis: 'per_person', pricePesewas: null, included: [], excluded: [], meetingPoint: '', durationMinutes: null, minGuests: 1, maxGuests: null, noticeHours: 24, outdoors: false, days: [], times: [], places: null }
  await q(`INSERT INTO partner_listing (id, organization_id, partner_organization_id, partnership_id, kind, status, details, rate_basis, submitted_at) VALUES ($1, $2, $3, $4, 'new', 'submitted', $5, 'net_rate', now())`, [listingId, senchi.id, sPartner, sDeal.id, JSON.stringify({ ...emptyListing, name: `XT listing ${suffix}` })])
  // A product it supplies to Senchi, with a date it closed itself
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  const pProductId = randomUUID()
  const closedId = randomUUID()
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis) VALUES ($1, $2, $3, $4, $5, 'experience', $6, 'per_person')`, [pProductId, senchi.id, sPartner, sDeal.id, `xt-days-${suffix}`, `XT listing ${suffix}`])
  await q(`INSERT INTO schedule_exception (id, organization_id, product_id, on_date, closed, closed_by_organization_id) VALUES ($1, $2, $3, $4, true, $5)`, [closedId, senchi.id, pProductId, tomorrow, sPartner])
  const listingCalls = p => [['GET', `${p}/listings`], ['POST', `${p}/listings`, { partnershipId: sDeal.id }], ['GET', `${p}/listings/${listingId}`], ['PUT', `${p}/listings/${listingId}`, emptyListing], ['POST', `${p}/listings/${listingId}/submit`, { declare: true }], ['POST', `${p}/listings/${listingId}/withdraw`], ['DELETE', `${p}/listings/${listingId}`], ['POST', `${p}/listings/${listingId}/photos`, {}],
    // Its product's days and closed dates (#745, D325)
    ['GET', `${p}/products/${pProductId}/schedule`], ['PUT', `${p}/products/${pProductId}/schedule`, { version: 'x', rules: [] }], ['POST', `${p}/products/${pProductId}/closed`, { from: tomorrow, to: tomorrow }], ['DELETE', `${p}/products/${pProductId}/closed/${closedId}`]]
  for (const [m, path, body] of listingCalls(pBase)) {
    r = await b.call(m, path, body); check(r.status === 403 && !r.text.includes('XT listing'), `${m} ${path.replace(pBase, 'Senchi\'s partner').replace(listingId, ':id')} as host B's owner → 403 (got ${r.status})`)
  }
  await q(`UPDATE organization SET is_partner = true WHERE id = $1`, [made.orgId])
  for (const [m, path, body] of listingCalls(`/api/partner/${bSlug}`)) {
    r = await b.call(m, path, body); const list = m === 'GET' && path.endsWith('/listings')
    check(r.status === (list ? 200 : 404) && !r.text.includes('XT listing'), `${m} it under host B's own partner address → ${list ? 'none of it' : '404'} (${path.replace(listingId, ':id').split('/').slice(4).join('/')}, got ${r.status})`)
  }
  await q(`UPDATE organization SET is_partner = false WHERE id = $1`, [made.orgId])
  r = await b.call('GET', '/api/host/senchi/listings'); check(r.status === 403 && !r.text.includes('XT listing'), `read what partners sent Senchi → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/listings`); check(r.status === 200 && !r.text.includes('XT listing'), `host B's own list holds none of it (got ${r.status})`)
  for (const p of ['/api/host/senchi', base]) {
    r = await b.call('POST', `${p}/listings/${listingId}`, { action: 'decline', readAt: new Date().toISOString(), note: 'Taken over by host B' }); check(r.status === (p === base ? 404 : 403), `answer it ${p === base ? 'under host B\'s own address → 404' : 'as Senchi → 403'} (got ${r.status})`)
  }
  check((await one(`SELECT status FROM partner_listing WHERE id = $1`, [listingId])).status === 'submitted', `Senchi's partner's listing is as it was`)
  check((await q(`SELECT 1 FROM schedule_exception WHERE product_id = $1`, [pProductId])).length === 1, 'and the date it closed is still closed, and no other')
  await q(`DELETE FROM product WHERE id = $1`, [pProductId])
  await q(`DELETE FROM partner_listing WHERE id = $1`, [listingId])

  // What guests said about its stops (#742, D334)
  const ratingId = randomUUID()
  await q(`INSERT INTO trip_rating (id, organization_id, booking_id, product_id, stars, words, words_state, words_at) SELECT $1, b.organization_id, b.id, $2, 2, $3, 'waiting', now() FROM booking b WHERE b.id = $4`, [ratingId, sProduct.id, `XT words ${suffix}`, made.bookingId])
  for (const [p, want] of [['/api/host/senchi', 403], [base, 200]]) { r = await b.call('GET', `${p}/ratings`); check(r.status === want && !r.text.includes('XT words'), `GET ratings ${want === 403 ? 'as Senchi → 403' : 'under host B\'s own address: none of Senchi\'s'} (got ${r.status})`) }
  for (const [p, want] of [['/api/host/senchi', 403], [base, 404]]) { r = await b.call('POST', `${p}/ratings/${ratingId}`, { action: 'show', wordsAt: new Date().toISOString() }); check(r.status === want, `read a guest's words ${want === 403 ? 'as Senchi → 403' : 'under host B\'s address → 404'} (got ${r.status})`) }
  check((await one(`SELECT words_state FROM trip_rating WHERE id = $1`, [ratingId]))?.words_state === 'waiting', 'the words still wait for Senchi')
  await q(`DELETE FROM trip_rating WHERE id = $1`, [ratingId])
  // The Google page its guests are offered (#1098, D492)
  r = await b.call('GET', '/api/host/senchi/review-link'); check(r.status === 403, `GET Senchi's review link → 403 (got ${r.status})`)
  r = await b.call('PUT', '/api/host/senchi/review-link', { url: 'https://g.page/r/HostB/review', reason: 'Taken over by host B', basedOn: null }); check(r.status === 403, `send Senchi's guests to another Google page → 403 (got ${r.status})`)

  r = await b.call('GET', `/api/partner/${bSlug}/home`); check(r.status === 404, `host B is no partner: its partner Home → 404 (got ${r.status})`)
  // Host B becomes a partner too: still never sees or answers another partner's stop
  await q(`UPDATE organization SET is_partner = true WHERE id = $1`, [made.orgId])
  r = await b.call('POST', `/api/partner/${bSlug}/lines/${made.lineId}/answer`, { answer: 'accept' }); check(r.status === 404, `answer Senchi's partner's stop under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('POST', `/api/partner/${bSlug}/lines/${made.lineId}/answer`, { answer: 'decline', reason: 'full', confirm: true }); check(r.status === 404, `say no to it under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('POST', `/api/partner/${bSlug}/lines/${made.lineId}/move`, { answer: 'yes' }); check(r.status === 404, `answer a weather move on it under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('POST', `/api/partner/${bSlug}/lines/${made.lineId}/status`, { kind: 'boarding' }); check(r.status === 404, `tap a status on it under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('GET', `/api/partner/${bSlug}/lines/${made.lineId}/contact`); check(r.status === 404 && !r.text.includes('+233'), `read the guest's number on it under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('PUT', `/api/partner/${bSlug}/drivers/${made.lineId}`, aDriver); check(r.status === 404, `say who drives it under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('POST', `/api/partner/${bSlug}/drivers/${made.lineId}/gate`); check(r.status === 404, `open the guest's own gate on it under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('GET', `/api/partner/${bSlug}/drivers/${made.lineId}/cars`); check(r.status === 404, `read its cars under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('PUT', `/api/partner/${bSlug}/drivers/${made.lineId}/cars`, aRideCar); check(r.status === 404, `choose its car under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('GET', `/api/partner/${bSlug}/trails/${sProduct.id}`); check(r.status === 404, `the trail of Senchi's product under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('PUT', `/api/partner/${bSlug}/trails/${sProduct.id}`, aTrail); check(r.status === 404, `writing it there → 404 (got ${r.status})`)
  r = await b.call('GET', `/api/partner/${bSlug}/photo-sets/${made.lineId}`); check(r.status === 404, `Senchi's partner's stop as a photo set under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('GET', `/api/partner/${bSlug}/photo-sets/${made.lineId}/items/${fakeItem}`); check(r.status === 404, `an item of it under host B's partner address → 404 (got ${r.status})`)
  check(Number((await one(`SELECT count(*)::int AS n FROM trip_event WHERE booking_line_id = $1`, [made.lineId])).n) === 0, `no status tap was kept on Senchi's partner's stop`)
  // A weather change on Senchi's booking (#590, D261): host B (a host and a partner now) never answers it or sends its refund
  // The booking is confirmed while the change is open: the server's own minute job ends an open change on a booking that
  // isn't (reason booking_ended), which made the check below fail one run in a few (#805). Put back right after it
  await q(`UPDATE booking SET status = 'confirmed' WHERE id = $1`, [made.bookingId])
  made.changeId = randomUUID()
  await q(`INSERT INTO weather_change (id, organization_id, booking_id, line_id, kind, from_date, from_time, to_date, to_time, to_day, quantity, added_pesewas, difference_pesewas, total_before_pesewas, total_after_pesewas, back_pesewas, priced, suppliers)
           VALUES ($1, $2, $3, $4, 'next_day', '2031-01-06', '10:00', '2031-01-07', '10:00', 1, 2, 0, 0, 1000, 1000, 0, '{}', $5::jsonb)`,
  [made.changeId, senchi.id, made.bookingId, made.lineId, JSON.stringify([{ organizationId: sPartner, role: 'stop', name: 'XT partner', answer: null, answeredAt: null, by: null }])])
  r = await b.call('POST', `${pBase}/weather-changes/${made.changeId}`, { answer: 'yes' }); check(r.status === 403, `answer a weather change on Senchi's booking under its partner's address → 403 (got ${r.status})`)
  r = await b.call('POST', `/api/partner/${bSlug}/weather-changes/${made.changeId}`, { answer: 'yes' }); check(r.status === 404, `answer it under host B's partner address → 404 (got ${r.status})`)
  r = await b.call('POST', `/api/host/senchi/bookings/${made.bookingCode}/weather-changes/${made.changeId}/answer`, { answer: 'yes', supplier: sPartner }); check(r.status === 403, `record an answer to it under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('POST', `/api/host/${bSlug}/bookings/${made.bookingCode}/weather-changes/${made.changeId}/answer`, { answer: 'yes', supplier: sPartner }); check(r.status === 404, `record an answer to it under host B's address → 404 (got ${r.status})`)
  r = await b.call('POST', `/api/host/senchi/bookings/${made.bookingCode}/weather-changes/${made.changeId}/refund`, { confirm: true }); check(r.status === 403, `send its refund under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('POST', `/api/host/${bSlug}/bookings/${made.bookingCode}/weather-changes/${made.changeId}/refund`, { confirm: true }); check(r.status === 404, `send its refund under host B's address → 404 (got ${r.status})`)
  const wc = await one(`SELECT status, suppliers->0->>'answer' AS answer, refund_sent_at FROM weather_change WHERE id = $1`, [made.changeId])
  check(wc.status === 'asked' && wc.answer === null && wc.refund_sent_at === null, `the weather change is untouched: still asked, unanswered, nothing sent (got ${wc.status}, ${wc.answer})`)
  await q(`UPDATE booking SET status = 'awaiting_partner' WHERE id = $1`, [made.bookingId])
  // In-stay ordering (#66): a flat's card and an order in it at Senchi; host B never reads, taps, refuses, refunds or changes them
  const sFlat = await one(`SELECT id FROM product WHERE organization_id = $1 AND slug = 'senchi-f2'`, [senchi.id])
  await q(`INSERT INTO stay_unit (id, organization_id, product_id, label, code) VALUES (gen_random_uuid(), $1, $2, 'F2', 'XTCHECKXTCHE') ON CONFLICT (product_id) DO NOTHING`, [senchi.id, sFlat.id])
  const sUnit = await one(`SELECT id, code FROM stay_unit WHERE product_id = $1`, [sFlat.id])
  made.orderId = randomUUID()
  const orderItem = randomUUID()
  await q(`INSERT INTO stay_order (id, organization_id, booking_id, unit_id, idempotency_key, request_hash, status, applied_payment_id, total_pesewas, note, hold_until, paid_at) VALUES ($1, $2, $3, $4, gen_random_uuid(), 'x', 'paid', gen_random_uuid(), 15000, 'XT note', now(), now())`, [made.orderId, senchi.id, made.bookingId, sUnit.id])
  await q(`INSERT INTO stay_order_item (id, organization_id, order_id, booking_id, product_id, supplier_organization_id, product_slug, label, price_basis, on_date, people, units, unit_label, unit_price_pesewas, amount_pesewas, status) VALUES ($1, $2, $3, $4, $5, $2, 'xt', 'XT breakfast', 'per_person', current_date, 1, 1, 'person', 15000, 15000, 'new')`, [orderItem, senchi.id, made.orderId, made.bookingId, sFlat.id])
  const mine = { user: ownerId, taps: [{ id: randomUUID(), kind: 'done', item: orderItem, at: new Date().toISOString() }] }
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/xt', keys: { p256dh: 'x', auth: 'x' } }
  const inStay = [['GET', '/day'], ['GET', '/setup'], ['POST', '/taps', mine], ['POST', '/push', sub], ['DELETE', '/push', { endpoint: sub.endpoint }], ['POST', `/items/${orderItem}/cant`, { reason: 'cook', confirm: true }], ['POST', `/items/${orderItem}/refund`, { confirm: true }], ['PUT', `/units/${sFlat.id}`, { active: false, label: 'F2' }], ['POST', `/units/${sFlat.id}/code`, {}], ['PUT', `/menu/${sFlat.id}`, { inStay: 'no' }]]
  for (const [m, p, body] of inStay) { r = await b.call(m, `/api/host/senchi/in-stay${p}`, body); check(r.status === 403, `${m} in-stay${p.replace(/[0-9a-f-]{36}/, ':id')} under Senchi's address → 403 (got ${r.status})`) }
  for (const [m, p, body] of inStay.filter(x => /[0-9a-f-]{36}/.test(x[1]))) { r = await b.call(m, `/api/host/${bSlug}/in-stay${p}`, body); check(r.status === 404 || r.status === 403, `${m} in-stay${p.replace(/[0-9a-f-]{36}/, ':id')} under host B's address → 404, or 403 without two-step sign-in (got ${r.status})`) }
  r = await b.call('POST', `/api/host/${bSlug}/in-stay/taps`, mine); check(r.json?.results?.[0]?.result === 'gone', `tap Senchi's order under host B's address → not theirs (got ${r.status} ${r.text.slice(0, 80)})`)
  for (const p of ['/day', '/setup']) { r = await b.call('GET', `/api/host/${bSlug}/in-stay${p}`); check(r.status === 200 && !/XT breakfast|XT note/.test(r.text) && !r.text.includes(sUnit.code), `host B's own in-stay${p} holds none of Senchi's (got ${r.status})`) }
  const xi = await one(`SELECT i.status, u.active, u.code FROM stay_order_item i JOIN stay_order o ON o.id = i.order_id JOIN stay_unit u ON u.id = o.unit_id WHERE i.id = $1`, [orderItem])
  check(xi.status === 'new' && xi.active && xi.code === sUnit.code, `Senchi's order and card are untouched (got ${JSON.stringify(xi)})`)
  for (const path of [`/api/partner/${bSlug}/home`, `/api/partner/${bSlug}/trips?when=upcoming`, `/api/partner/${bSlug}/money`]) {
    r = await b.call('GET', path); check(r.status === 200 && !r.text.includes(made.bookingCode) && !r.text.includes('PO-XT-'), `GET ${path.replace(bSlug, 'host-b')} holds none of Senchi's partner's stops or payouts (got ${r.status})`)
  }
  r = await b.call('GET', `/api/partner/${bSlug}/statement?host=${senchi.id}&month=2027-01&format=csv`); check(r.status === 404, `Senchi's statement under host B's partner address → 404 (got ${r.status})`)
  check((await one(`SELECT status FROM booking_line WHERE id = $1`, [made.lineId])).status === 'requested', `Senchi's partner's stop is still waiting`)
  await q(`UPDATE organization SET is_partner = false WHERE id = $1`, [made.orgId])

  console.log(`== host B's owner and Senchi Retreat's organisation`)
  r = await b.call('GET', '/api/org/profile?slug=senchi'); check(r.status === 403, `GET Senchi's profile → 403 (got ${r.status})`)
  // Its activity (#991, D403): refused as a page and as a file, and none of it under host B's own address, as a host or as a partner
  const eventId = randomUUID()
  await q(`INSERT INTO activity_event (id, level, kind, organization_id, supplier_organization_id, actor_kind, action, booking_code) VALUES ($1, 'tenant', 'booking', $2, $3, 'guest', 'booking.submitted', $4)`, [eventId, senchi.id, sPartner, made.bookingCode])
  for (const org of ['senchi', sPartnerOrg.slug]) for (const extra of ['', '&format=csv']) {
    r = await b.call('GET', `/api/org/activity?slug=${org}${extra}`); check(r.status === 403 && !r.text.includes(made.bookingCode), `GET ${org === 'senchi' ? 'Senchi' : 'Senchi\'s partner'}'s activity${extra} → 403 (got ${r.status})`)
  }
  for (const [set, as] of [['is_host = true, is_partner = false', 'a host'], ['is_host = true, is_partner = true', 'both'], ['is_host = false, is_partner = true', 'a partner']]) {
    await q(`UPDATE organization SET ${set} WHERE id = $1`, [made.orgId])
    for (const extra of ['', `&q=${made.bookingCode}`, `&after=${eventId}`, '&format=csv']) {
      r = await b.call('GET', `/api/org/activity?slug=${bSlug}${extra}`); check(r.status === 200 && !r.text.includes(made.bookingCode) && !r.text.includes(eventId), `host B's own activity as ${as}${extra.replace(made.bookingCode, ':code').replace(eventId, ':id')} holds none of Senchi's (got ${r.status})`)
    }
  }
  await q(`UPDATE organization SET is_host = true, is_partner = false WHERE id = $1`, [made.orgId])
  await q(`SET session_replication_role = replica; DELETE FROM activity_event WHERE id = '${eventId}'; SET session_replication_role = DEFAULT`) // the log refuses any other way (#1035)
  // Applications (#68, D291): another business's is refused before anything is said about it, and only 82Brands decides
  const noFields = { kind: 'host', businessType: null, registrationNumber: null, about: 'Taken over', area: null, contactName: null, contactPhone: null, licence: null, licenceFileId: null }
  r = await b.call('GET', '/api/org/application?slug=senchi'); check(r.status === 403, `GET Senchi's application → 403 (got ${r.status})`)
  r = await b.call('PUT', '/api/org/application', { slug: 'senchi', ...noFields }); check(r.status === 403, `PUT Senchi's application → 403 (got ${r.status})`)
  r = await b.call('POST', '/api/org/application/submit', { slug: 'senchi', declare: true }); check(r.status === 403, `send Senchi's application → 403 (got ${r.status})`)
  r = await b.call('GET', '/api/admin/organizations/applications'); check(r.status === 403, `GET every application as a host owner → 403 (got ${r.status})`)
  r = await b.call('POST', '/api/org/host-request', { slug: 'senchi' }); check(r.status === 403, `POST a host request for Senchi → 403 (got ${r.status})`)
  r = await b.call('POST', '/api/auth/organization/set-active', { organizationId: senchi.id }); check(refused(r), `make Senchi the active organisation → refused (got ${r.status})`)
  // A refused switch leaves no organisation active; switch back as the back office would
  r = await b.call('POST', '/api/auth/organization/set-active', { organizationId: made.orgId }); check(r.status === 200, `host B active again (got ${r.status})`)
  r = await b.call('GET', '/api/org/members'); check(r.status === 200 && !r.text.includes(leaverEmail), `member list shows none of Senchi's members (got ${r.status})`)
  r = await b.call('GET', '/api/org/current'); check(r.status === 200 && r.json?.data?.id === made.orgId, `current organisation is host B (got ${r.status})`)
  r = await b.call('PATCH', `/api/org/members/${sMember}`, { role: 'admin' }); check(refused(r), `PATCH a Senchi member's role → refused (got ${r.status})`)
  r = await b.call('DELETE', `/api/org/members/${sMember}`); check(refused(r), `DELETE a Senchi member → refused (got ${r.status})`)
  check((await one(`SELECT role FROM member WHERE id = $1`, [sMember]))?.role === 'member', `Senchi's member unchanged`)
  r = await b.call('DELETE', `/api/org/invitations/${made.invitationId}`); check(refused(r), `DELETE Senchi's invitation → refused (got ${r.status})`)
  r = await b.call('POST', `/api/org/invitations/${made.invitationId}/accept`); check(refused(r), `accept an invitation to someone else → refused (got ${r.status})`)
  check((await one(`SELECT status FROM invitation WHERE id = $1`, [made.invitationId]))?.status === 'pending', `Senchi's invitation unchanged`)

  console.log(`== host B's owner and Senchi Retreat's partner checks (#136)`)
  const sDealRow = await one(`SELECT id, partner_organization_id FROM partnership WHERE id = $1`, [sDeal.id])
  made.checkId = randomUUID()
  await q(`INSERT INTO partner_check (id, organization_id, partnership_id, partner_organization_id, kind, checked_on, expires_on)
           VALUES ($1, $2, $3, $4, 'life_jackets', current_date, current_date + 10)`, [made.checkId, senchi.id, sDeal.id, sDealRow.partner_organization_id])
  const checkBody = { kind: 'life_jackets', checkedOn: new Date().toISOString().slice(0, 10), expiresOn: '2031-01-01' }
  r = await b.call('POST', `/api/host/senchi/partners/${sDeal.id}/checks`, checkBody); check(r.status === 403, `record a check for Senchi's partner under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('POST', `${base}/partners/${sDeal.id}/checks`, checkBody); check(r.status === 404, `record a check for Senchi's partner under host B's address → 404 (got ${r.status})`)
  r = await b.call('DELETE', `/api/host/senchi/partners/${sDeal.id}/checks/${made.checkId}`); check(r.status === 403, `archive Senchi's check under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('DELETE', `${base}/partners/${sDeal.id}/checks/${made.checkId}`); check(r.status === 404, `archive Senchi's check under host B's address → 404 (got ${r.status})`)
  r = await b.call('GET', '/api/host/senchi/checks'); check(r.status === 403, `Senchi's checks running out → 403 (got ${r.status})`)
  r = await b.call('GET', `${base}/checks`); check(r.status === 200 && r.json?.items?.length === 0, `host B's checks running out: none of Senchi's (got ${r.status})`)
  check((await one(`SELECT archived_at FROM partner_check WHERE id = $1`, [made.checkId]))?.archived_at === null, `Senchi's check unchanged`)
  check(Number((await one(`SELECT count(*) AS n FROM partner_check WHERE partnership_id = $1`, [sDeal.id])).n) === 1, `no check was added to Senchi's partner`)

  console.log(`== host B's owner and Senchi Retreat's files (#267)`)
  made.fileId = randomUUID()
  await q(`INSERT INTO file (id, organization_id, original_name, file_name, mime_type, file_type, size, path, storage_provider)
           VALUES ($1, $2, 'XT licence.pdf', $3, 'application/pdf', 'application', 5, $3, 'local')`, [made.fileId, senchi.id, `org/${senchi.id}/xt/${made.fileId}.pdf`])
  r = await b.call('GET', '/api/org/files?slug=senchi'); check(r.status === 403, `GET Senchi's files → 403 (got ${r.status})`)
  r = await b.call('GET', `/api/org/files/${made.fileId}?slug=senchi`); check(r.status === 403, `open Senchi's file under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('GET', `/api/org/files/${made.fileId}?slug=${bSlug}`); check(r.status === 404, `open Senchi's file under host B's address → 404 (got ${r.status})`)
  r = await b.call('DELETE', `/api/org/files/${made.fileId}?slug=${bSlug}`); check(r.status === 404, `remove Senchi's file under host B's address → 404 (got ${r.status})`)
  r = await b.call('DELETE', `/api/org/files/${made.fileId}?slug=senchi`); check(r.status === 403, `remove Senchi's file under Senchi's address → 403 (got ${r.status})`)
  r = await b.call('GET', `/api/org/files?slug=${bSlug}`); check(r.status === 200 && !r.text.includes(made.fileId), `host B's file list holds none of Senchi's files (got ${r.status})`)
  check((await one(`SELECT is_active FROM file WHERE id = $1`, [made.fileId]))?.is_active === true, `Senchi's file unchanged`)

  console.log('== cars for hire (#1118): another organisation neither reads nor changes them, and their plates')
  const [carId, carPhoto, carPaper] = [randomUUID(), randomUUID(), randomUUID()]
  made.carId = carId
  await q(`INSERT INTO vehicle (id, organization_id, type, seats, make, model, year, colour, plate, plate_key, photo_ids, cleared_at) VALUES ($1, $2, 'car', 4, 'XT', 'car', 2020, 'White', 'XT 9911-20', 'XT991120', $3, now())`, [carId, senchi.id, [carPhoto]])
  await q(`INSERT INTO vehicle_paper (id, organization_id, vehicle_id, kind, expires_on, file_id) VALUES ($1, $2, $3, 'insurance', current_date, $4)`, [carPaper, senchi.id, carId, made.fileId])
  const aCar = { type: 'car', seats: 4, make: 'XT', model: 'taken', year: 2020, colour: 'Red', plate: 'XT 9912-20', airCon: true, bigBags: 2, childSeats: 0, price: null }
  const soon = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10)
  const carCalls = at => [
    ['GET', `/api/org/vehicles/${carId}?slug=${at}`],
    ['PATCH', `/api/org/vehicles/${carId}?slug=${at}`, { offRoad: true, seenAt: new Date().toISOString() }],
    ['DELETE', `/api/org/vehicles/${carId}?slug=${at}`],
    ['POST', `/api/org/vehicles/${carId}/papers?slug=${at}`, { kind: 'insurance', expiresOn: soon, fileId: made.fileId }],
    ['DELETE', `/api/org/vehicles/${carId}/papers/${carPaper}?slug=${at}`],
    ['POST', `/api/org/vehicles/${carId}/photos?slug=${at}`, {}],
    ['GET', `/api/org/vehicles/${carId}/photos/${carPhoto}?slug=${at}`],
    ['DELETE', `/api/org/vehicles/${carId}/photos/${carPhoto}?slug=${at}`]
  ]
  r = await b.call('GET', '/api/org/vehicles?slug=senchi'); check(r.status === 403 && !r.text.includes('XT 9911'), `GET Senchi's cars → 403 (got ${r.status})`)
  r = await b.call('POST', '/api/org/vehicles?slug=senchi', aCar); check(r.status === 403, `add a car to Senchi's list → 403 (got ${r.status})`)
  r = await b.call('POST', '/api/org/vehicles/sheet?slug=senchi', { rows: [{ key: 'a', car: aCar }] }); check(r.status === 403, `save a sheet of cars to Senchi's list → 403 (got ${r.status})`)
  r = await b.call('POST', `/api/org/vehicles/sheet?slug=${bSlug}`, { rows: [{ key: 'a', id: carId, seenAt: (await q('SELECT updated_at FROM vehicle WHERE id = $1', [carId]))[0].updated_at.toISOString(), car: aCar }] }); check(r.status === 200 && r.json?.rows?.[0]?.ok === false && /isn't on this list/.test(r.json.rows[0].message), `a sheet with Senchi's car in it, as it is now, under host B's address: that row isn't saved, because it isn't theirs (got ${r.status} ${r.json?.rows?.[0]?.message})`)
  // What an owner's trips cost (#1121): its own team's alone
  const terms = { baseId: 'tema', reachKm: 200, comePercent: 0, homePercent: 50, routes: [], seenAt: null }
  for (const [method, path, body] of [['GET', '/api/org/ride-terms?slug=senchi'], ['PUT', '/api/org/ride-terms?slug=senchi', terms], ['POST', '/api/org/ride-terms/roads?slug=senchi', { baseId: 'tema', fromId: 'accra', toId: 'ho' }]]) {
    r = await b.call(method, path, body); check(r.status === 403, `${method} ${path} → 403 (got ${r.status})`)
  }
  for (const [at, want] of [['senchi', 403], [bSlug, 404]]) {
    for (const [method, path, body] of carCalls(at)) { r = await b.call(method, path, body); check(r.status === want && !r.text.includes('XT 9911'), `${method} ${path.replace(carId, ':car')} as host B's owner → ${want} (got ${r.status})`) }
  }
  r = await b.call('GET', `/api/org/vehicles?slug=${bSlug}`); check(r.status === 200 && !r.text.includes('XT 9911'), `host B's own list holds none of Senchi's cars (got ${r.status})`)
  for (const [method, path, body] of [['GET', '/api/admin/vehicles'], ['POST', '/api/admin/vehicles/answer', { cars: [{ id: carId, seenAt: new Date().toISOString() }], yes: true }], ['POST', `/api/admin/vehicles/papers/${carPaper}`, { ok: true, expiresOn: soon }], ['GET', `/api/admin/vehicles/papers/${carPaper}/file`], ['GET', '/api/admin/fleet/types'], ['PUT', '/api/admin/fleet/areas', { value: {}, reason: 'taken', basedOn: null }]]) {
    r = await b.call(method, path, body); check(r.status === 403, `${method} ${path.replace(carPaper, ':paper')} as a host owner → 403 (got ${r.status})`)
    r = await person().call(method, path, body); check(r.status === 401, `${method} ${path.replace(carPaper, ':paper')} signed out → 401 (got ${r.status})`)
  }
  const carRow = await one(`SELECT colour, off_road_since, retired_at, cardinality(photo_ids) AS photos, (SELECT count(*)::int FROM vehicle_paper WHERE vehicle_id = v.id AND archived_at IS NULL AND checked_at IS NULL) AS papers FROM vehicle v WHERE id = $1`, [carId])
  check(carRow.colour === 'White' && !carRow.off_road_since && !carRow.retired_at && carRow.photos === 1 && carRow.papers === 1, `Senchi's car unchanged (${JSON.stringify(carRow)})`)
  await q(`DELETE FROM vehicle WHERE id = $1`, [carId])
  for (const page of ['/admin/senchi', '/admin/senchi/catalogue', '/admin/senchi/files']) {
    r = await b.call('GET', page); check(r.status !== 200, `${page} not served to host B's owner (got ${r.status})`)
  }

  console.log('== removed from an organisation, refused at once (#265)')
  const leaver = person()
  await signIn(leaver, leaverEmail, password)
  r = await leaver.call('POST', '/api/auth/organization/set-active', { organizationId: senchi.id }); check(r.status === 200, `a member makes Senchi active (got ${r.status})`)
  r = await leaver.call('GET', '/api/org/current'); check(r.status === 200 && r.json?.data?.id === senchi.id, `a member reads Senchi as current (got ${r.status})`)
  r = await leaver.call('GET', '/api/org/files?slug=senchi'); check(r.status === 403, `a member (not an owner or admin) → GET Senchi's files 403 (got ${r.status})`)
  r = await leaver.call('GET', `/api/org/files/${made.fileId}?slug=senchi`); check(r.status === 403, `a member opens Senchi's file → 403 (got ${r.status})`)
  r = await leaver.call('GET', '/api/host/senchi/calendar'); check(r.status === 200 && r.json?.canEdit === false && !/@|\/api\/calendar\//.test(r.text), `a member reads Senchi's calendar and can't change it: no email, no calendar link (got ${r.status}, ${r.json?.canEdit})`)
  r = await leaver.call('PATCH', `/api/host/senchi/clashes/${made.clashId}`); check(r.status === 403, `a member marks a night dealt with → 403 (got ${r.status})`)
  r = await leaver.call('GET', '/admin/senchi/files'); check(r.status === 404, `a member is refused /admin/senchi/files → 404 (got ${r.status})`)
  await q(`DELETE FROM member WHERE id = $1`, [sMember])
  r = await leaver.call('GET', '/api/org/members'); check(r.status === 403, `after removal, GET /api/org/members → 403 (got ${r.status})`)
  r = await leaver.call('GET', '/api/org/current'); check(r.status === 403, `after removal, GET /api/org/current → 403 (got ${r.status})`)
  r = await leaver.call('GET', '/api/org/invitations'); check(refused(r), `after removal, GET /api/org/invitations → refused (got ${r.status})`)
} finally {
  if (made.tapTheme) await q(`DELETE FROM group_share_tap WHERE theme_slug = $1`, [made.tapTheme])
  if (made.checkId) await q(`DELETE FROM partner_check WHERE id = $1`, [made.checkId])
  if (made.carId) await q(`DELETE FROM vehicle WHERE id = $1`, [made.carId])
  if (made.fileId) await q(`DELETE FROM file WHERE id = $1`, [made.fileId])
  if (made.payoutId) await q(`DELETE FROM payout WHERE id = $1`, [made.payoutId])
  if (made.affiliateId) {
    await q(`DELETE FROM affiliate_earning WHERE affiliate_id = $1`, [made.affiliateId])
    await q(`DELETE FROM payout WHERE affiliate_id = $1`, [made.affiliateId])
    await q(`DELETE FROM affiliate WHERE id = $1`, [made.affiliateId])
  }
  if (made.marginBookingId) { await q(`DELETE FROM payment WHERE booking_id = $1`, [made.marginBookingId]); await q(`DELETE FROM booking WHERE id = $1`, [made.marginBookingId]) }
  if (made.accountId) {
    await q(`DELETE FROM invoice WHERE account_id = $1`, [made.accountId])
    await q(`DELETE FROM rate_card WHERE account_id = $1`, [made.accountId])
  }
  if (made.orderId) { await q(`DELETE FROM stay_order_item WHERE order_id = $1`, [made.orderId]); await q(`DELETE FROM stay_order WHERE id = $1`, [made.orderId]) }
  if (made.bookingId) await q(`DELETE FROM weather_change WHERE booking_id = $1`, [made.bookingId])
  if (made.transferId) await q(`DELETE FROM bank_transfer WHERE id = $1`, [made.transferId])
  if (made.brandNumber) await q(`DELETE FROM brand_invoice WHERE number = $1`, [made.brandNumber])
  if (made.brandOrg) await q(`DELETE FROM host_brand WHERE organization_id = $1`, [made.brandOrg])
  if (made.accountId) await q(`DELETE FROM company_link WHERE account_id = $1`, [made.accountId])
  if (made.bookingId) await q(`DELETE FROM booking WHERE id = $1`, [made.bookingId])
  if (made.accountId) await q(`DELETE FROM corporate_account WHERE id = $1`, [made.accountId])
  if (made.leadId) await q(`DELETE FROM pipeline_lead WHERE id = $1`, [made.leadId])
  if (made.feedId) await q(`DELETE FROM channel_feed WHERE id = $1`, [made.feedId])
  if (made.clashId) await q(`DELETE FROM stay_clash WHERE id = $1`, [made.clashId])
  if (made.ruleId) await q(`DELETE FROM schedule_rule WHERE id = $1`, [made.ruleId])
  if (made.exceptionId) await q(`DELETE FROM schedule_exception WHERE id = $1`, [made.exceptionId])
  if (made.invitationId) await q(`DELETE FROM invitation WHERE id = $1`, [made.invitationId])
  for (const uid of made.userIds) {
    await q(`DELETE FROM member WHERE user_id = $1`, [uid])
    await q(`DELETE FROM session WHERE user_id = $1`, [uid])
    await q(`DELETE FROM account WHERE user_id = $1`, [uid])
  }
  if (made.orgId) await q(`DELETE FROM organization WHERE id = $1`, [made.orgId])
  for (const uid of made.userIds) {
    await q(`DELETE FROM "user" WHERE id = $1`, [uid]).catch(() => {}) // audit rows may keep a reference
  }
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} API cross-tenant check(s) failed`)
  process.exit(1)
}
console.log('\nAll API cross-tenant checks passed')
