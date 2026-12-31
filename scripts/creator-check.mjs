#!/usr/bin/env node
/**
 * Guides, cooks and makers who sell through a host (#138, D292), end to end:
 *
 * - one signs up, applies, and is no partner until 82Brands approves it with a host chosen;
 * - it writes an experience: unfinished, too big or by a member is refused; another
 *   partner's, and the host's answer route, are closed to it; it never sees the guest price;
 * - the host sends it back, a stale answer or a price under another agreement is refused, and taking it on makes a draft
 *   guests can't see, which still needs every publishing check (D2: tried in person; D7: licence and insurance);
 * - published, a guest books it, the partner says yes, and its share is on the payout list;
 * - a change waits for the host while guests see the old one, then changes the price;
 *   the booking already made keeps its rate;
 * - its pages draw at phone and laptop width with no axe problems (SHOTS=<folder> keeps pictures);
 * - no contact details in the audit log.
 *
 * Usage: node scripts/creator-check.mjs http://localhost:3000
 * Needs a production build, NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, a test NUXT_PAYSTACK_SECRET_KEY, Chrome
 * (CHROME_PATH) and the catalogue seeds. SERVER_LOG adds its server's log to
 * a file. Removes what it made. Refuses NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, fakePaystack, handled, inDays, notify, person as call } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { signupServer } from './lib/signup-server.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const MAIN = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(MAIN)
const { NUXT_DATABASE_URL: url, NUXT_PAYSTACK_SECRET_KEY: sk, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const server = await signupServer({ main: MAIN, port: process.env.SIGNUP_CHECK_PORT ?? '3018' })
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const q = (text, values) => db.query(text, values).then(r => r.rows)
const one = (text, values) => q(text, values).then(r => r[0])
const suffix = randomUUID().slice(0, 6)
const slug = k => `test-creator-${k}-${suffix}`
const email = k => `signup-${k}-${suffix}@example.com`
const password = `Su-${suffix}-Passw0rd!`
const NAME = `Creator check walk ${suffix}`
const GUEST_PHONE = '024 000 0007'
let ip = 0
let adminId = null
let hadTwoFactor = null
let productId = null
const made = { codes: [], eventKeys: [] }
const orgOf = k => one(`SELECT * FROM organization WHERE slug = $1`, [slug(k)])
const listing = { name: NAME, description: 'Walk up to the ridge with me for the sunrise, then breakfast my aunt cooks.', kind: 'experience', priceBasis: 'per_person', pricePesewas: 20_000, included: ['Breakfast'], excluded: ['Bring water'], meetingPoint: 'The lorry park at Atimpoku', durationMinutes: 150, minGuests: 2, maxGuests: 8, noticeHours: 24, outdoors: true, days: [0, 1, 2, 3, 4, 5, 6], times: ['06:00'], places: 8 }

async function join(k) {
  const who = server.person()
  const r = await who('POST', '/api/auth/sign-up/email', { name: `Creator ${k} person`, email: email(k), password, companyName: `Creator check ${k} ${suffix}`, companySlug: slug(k) }, `10.93.0.${++ip}`)
  if (r.status !== 200) throw new Error(`sign-up returned ${r.status}: ${r.text.slice(0, 200)}`)
  await q(`UPDATE "user" SET email_verified = true WHERE email = $1`, [email(k)])
  await who('POST', '/api/auth/sign-in/email', { email: email(k), password }, `10.94.0.${++ip}`)
  await who('PUT', '/api/org/application', { slug: slug(k), kind: 'creator', businessType: 'person', registrationNumber: null, about: 'I guide sunrise walks to the ridge, and my aunt cooks breakfast for us.', area: 'Atimpoku, Eastern Region', contactName: `Creator ${k}`, contactPhone: '+233 24 000 0068', licence: 'applied', licenceFileId: null })
  await who('POST', '/api/org/application/submit', { slug: slug(k), declare: true })
  return who
}

try {
  await server.up()
  const admin = call(MAIN)
  const adminEmail = adminEmails.split(',')[0].trim()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}: ${r.text.slice(0, 200)}`)
  ;({ id: adminId, two_factor_enabled: hadTwoFactor } = await one(`SELECT id, two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail]))
  await q(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  const senchi = await one(`SELECT id FROM organization WHERE slug = 'senchi'`)

  console.log('== a guide applies, and is no partner until 82Brands approves')
  const guide = await join('g')
  const base = `/api/partner/${slug('g')}/listings`
  let org = await orgOf('g')
  check(!org.is_partner && !org.is_host && org.joined_as === 'partner', `joins as a partner, and is none yet (partner ${org.is_partner})`)
  check((await guide('GET', base)).status === 404 && (await guide('POST', base, { partnershipId: randomUUID() })).status === 404, 'its listings are closed (404)')
  const approve = async (k, extra) => admin('POST', `/api/admin/organizations/${(await orgOf(k)).id}/application`, { action: 'approve', checks: { identity: true, licence: true, agreement: true }, readAt: (await one(`SELECT submitted_at FROM org_application WHERE organization_id = $1`, [(await orgOf(k)).id])).submitted_at.toISOString(), ...extra })
  check((await approve('g', {})).status === 400 && (await approve('g', { hostId: org.id })).status === 400 && !(await orgOf('g')).is_partner, 'approving needs a host, and a real one (400)')
  r = await approve('g', { hostId: senchi.id })
  org = await orgOf('g')
  const deal = await one(`SELECT * FROM partnership WHERE partner_organization_id = $1`, [org.id])
  check(r.status === 200 && org.is_partner && !org.is_host && deal?.host_organization_id === senchi.id && deal.status === 'active', `approved: a partner of Senchi Retreat, and no host (${r.status})`)
  check((await one(`SELECT whatsapp_contact FROM partner_profile WHERE organization_id = $1`, [org.id])).whatsapp_contact === '+233240000068', 'the number it gave is where bookings to answer are texted')
  check((await guide('GET', `/api/host/${slug('g')}/products`)).status === 404, 'host pages stay closed (404)')

  console.log('== writing an experience')
  r = await guide('GET', base)
  check(r.status === 200 && r.json.hosts.length === 1 && r.json.hosts[0].name && !r.json.listings.length, 'it can write for its host')
  r = await guide('POST', base, { partnershipId: deal.id })
  const id = r.json?.id
  const at = `${base}/${id}`
  check(r.status === 200 && id, `started (${r.status})`)
  r = await guide('POST', `${at}/submit`, { declare: true })
  check(r.status === 422 && r.json?.data?.problems?.length === 9, `unfinished: 422 with what's missing (${r.status}, ${r.json?.data?.problems?.length})`)
  check((await guide('PUT', at, { ...listing, pricePesewas: 200_000_000 })).status === 400 && (await guide('PUT', at, { ...listing, name: 'Win at www.evil.example' })).status === 400 && (await guide('PUT', at, { ...listing, times: ['25:00'] })).status === 400, 'a price or a time that can\'t be, or a link in the name, is refused (400)')
  r = await guide('PUT', at, listing)
  check(r.status === 200 && r.json.details.name === NAME && r.json.status === 'draft', `saved (${r.status})`)
  check((await admin('GET', '/api/host/senchi/listings')).json?.listings.every(l => l.id !== id), 'the host doesn\'t see a draft')
  check((await guide('POST', `${at}/submit`, {})).status === 400, 'sending needs the declaration (400)')
  // Someone else's: another partner, a member, and the host's side
  const other = await join('o')
  check((await approve('o', { hostId: senchi.id })).status === 200 && (await other('GET', `/api/partner/${slug('o')}/listings`)).status === 200, 'a second partner, approved')
  const oBase = `/api/partner/${slug('o')}/listings`
  check((await other('GET', at)).status === 403 && (await other('GET', `${oBase}/${id}`)).status === 404 && (await other('PUT', `${oBase}/${id}`, listing)).status === 404 && (await other('DELETE', `${oBase}/${id}`)).status === 404 && (await other('POST', `${oBase}/${id}/submit`, { declare: true })).status === 404, 'another partner can\'t read, change, send or delete it')
  check((await other('POST', oBase, { partnershipId: deal.id })).status === 404, 'nor write under its agreement (404)')
  check((await admin('PUT', at, listing)).status === 403, 'nor can a sys-admin write as the partner (403)')
  const oUser = (await one(`SELECT id FROM "user" WHERE email = $1`, [email('o')])).id
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (gen_random_uuid(), $1, $2, 'member', now())`, [org.id, oUser])
  check((await other('GET', at)).status === 200 && (await other('PUT', at, listing)).status === 403 && (await other('POST', `${at}/submit`, { declare: true })).status === 403, 'its members read it and can\'t change or send it')
  const race = await Promise.all([1, 2].map(() => guide('POST', `${at}/submit`, { declare: true })))
  check(race.map(x => x.status).sort().join() === '200,409', `sent once, even clicked twice (${race.map(x => x.status).join(' ')})`)
  check((await q(`SELECT 1 FROM audit_log WHERE action = 'listing.host_told' AND target_id = $1 AND details::text !~ 'no_address|not_configured' AND created_at > now() - interval '1 minute'`, [senchi.id])).length >= 1, 'the host\'s owners and admins are emailed (without a mail key here, one on the allowlist is tried and refused)')
  check((await guide('PUT', at, listing)).status === 409 && (await guide('DELETE', at)).status === 409, 'it stands while the host reads it (409)')

  console.log('== the host answers')
  const host = '/api/host/senchi/listings'
  const mine = async () => (await admin('GET', host)).json?.listings.find(l => l.name.startsWith('Creator check walk'))
  let l = await mine()
  check(l?.kind === 'new' && l.guestPricePesewas > 20_000 && l.rows.some(x => x.value.includes('GH₵200 per person')), `the host reads it, with what guests would pay (${l?.guestPricePesewas})`)
  const first = l.submittedAt
  check((await guide('POST', `${host}/${id}`, { action: 'accept', readAt: first })).status === 403, 'the partner can\'t answer for the host (403)')
  check((await admin('POST', `${host}/${id}`, { action: 'changes', readAt: first, note: 'no' })).status === 400, 'sending it back needs a reason (400)')
  r = await admin('POST', `${host}/${id}`, { action: 'changes', readAt: first, note: 'Say what happens if it rains, please.' })
  check(r.status === 200 && (await guide('GET', at)).json?.decisionNote === 'Say what happens if it rains, please.', 'sent back, and the partner reads why')
  await guide('PUT', at, { ...listing, description: `${listing.description} If it rains we go to the caves.` })
  await guide('POST', `${at}/submit`, { declare: true })
  check((await admin('POST', `${host}/${id}`, { action: 'accept', readAt: first })).status === 409, 'the first one can\'t be taken on once another was sent (409)')
  l = await mine()
  check((await admin('POST', `${host}/${id}`, { action: 'accept', readAt: l.submittedAt })).status === 400, 'taking it on asks whether it needs a licence (400)')
  await q(`UPDATE partnership SET rate_basis = 'commission' WHERE id = $1`, [deal.id])
  check((await admin('POST', `${host}/${id}`, { action: 'accept', readAt: l.submittedAt, needsLicence: true })).status === 409, 'a price set under another agreement is refused (409)')
  await q(`UPDATE partnership SET rate_basis = 'net_rate' WHERE id = $1`, [deal.id])
  const both = await Promise.all([1, 2].map(() => admin('POST', `${host}/${id}`, { action: 'accept', readAt: l.submittedAt, needsLicence: true })))
  check(both.map(x => x.status).sort().join() === '200,409', `taken on once, even clicked twice (${both.map(x => x.status).join(' ')})`)
  productId = both.find(x => x.status === 200)?.json.productId
  const p = await one(`SELECT * FROM product WHERE id = $1`, [productId])
  check((await q(`SELECT 1 FROM product WHERE name = $1`, [NAME])).length === 1 && p.status === 'draft' && p.organization_id === senchi.id && p.supplier_organization_id === org.id && p.booking_mode === 'on_request' && p.net_rate_pesewas === 20_000 && p.rate_in_writing && !p.rate_is_estimate && !p.tested_on, 'one draft of the host\'s, on request, at the partner\'s written price, not yet tried')
  check((await q(`SELECT 1 FROM schedule_rule WHERE product_id = $1 AND start_times = '{06:00}' AND capacity_per_slot = 8`, [productId])).length === 1, 'with its days and times')
  const anon = call(MAIN)
  check((await anon('GET', `/api/v1/experiences/${p.slug}`)).status === 404, 'guests can\'t see it (404)')
  const patch = b => admin('PATCH', `/api/host/senchi/products/${productId}`, b)
  r = await patch({ status: 'published' })
  check(r.status === 422 && r.json?.data?.blockers?.some(b => /tested in person/.test(b)), `and it can't be published before the host has tried it (${r.status})`)
  r = await patch({ tested: true, termsOnFile: true, status: 'published' })
  check(r.status === 422 && r.json?.data?.blockers?.some(b => /licence/i.test(b)) && r.json.data.blockers.some(b => /insurance/i.test(b)), `nor before its licence and insurance are on file (${r.status} ${r.json?.data?.blockers?.join('; ')})`)
  const file = (kind, until) => q(`INSERT INTO partner_check (id, organization_id, partnership_id, partner_organization_id, kind, checked_on, expires_on) VALUES (gen_random_uuid(), $1, $2, $3, $4, current_date, current_date + $5::int)`, [senchi.id, deal.id, org.id, kind, until])
  await file('gta_licence', 300)
  await file('insurance', 300)
  r = await patch({ tested: true, termsOnFile: true, status: 'published' })
  check(r.status === 200 && (await anon('GET', `/api/v1/experiences/${p.slug}`)).status === 200, `tried, papers in date, and published: guests see it (${r.status})`)

  console.log('== a guest books it, and the guide is paid by the same payouts')
  await new Promise(done => setTimeout(done, 1000))
  for (let i = 0; i < 90 && !(await one(`SELECT 1 FROM slot WHERE product_id = $1 LIMIT 1`, [productId])); i++) await new Promise(done => setTimeout(done, 1000))
  const date = inDays(30)
  // As the sys-admin: guests can't book before booking opens
  r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date, guests: 2, stops: [p.slug], idempotencyKey: randomUUID(), contact: { name: 'Creator check guest', phone: GUEST_PHONE }, acceptTerms: true }, `10.95.0.${++ip}`)
  const booking = r.json
  if (booking?.code) made.codes.push(booking.code)
  check(r.status === 201, `booked (${r.status} ${r.status === 201 ? '' : r.text.slice(0, 200)})`)
  r = await admin('POST', `/api/bookings/${booking.code}/pay`, { token: booking.token }, `10.95.0.${++ip}`)
  const charge = paystack.state.nextId++
  paystack.state.charges.set(r.json.reference, { amount: r.json.amountPesewas, status: 'success', id: charge })
  await notify(MAIN, sk, 'charge.success', { id: charge, reference: r.json.reference, amount: r.json.amountPesewas, currency: 'GHS', status: 'success' })
  made.eventKeys.push(`charge.success:${charge}`)
  await handled(db, `charge.success:${charge}`, 80)
  r = await guide('GET', `/api/partner/${slug('g')}/home`)
  const line = await one(`SELECT id, status, unit_net_pesewas FROM booking_line WHERE booking_id = (SELECT id FROM booking WHERE code = $1) AND product_slug = $2`, [booking.code, p.slug])
  check(r.status === 200 && r.text.includes(line.id) && !r.text.includes('Creator check guest'), 'the guide is asked, with no guest\'s name')
  r = await guide('POST', `/api/partner/${slug('g')}/lines/${line.id}/answer`, { answer: 'accept' })
  check(r.status === 200, `and says yes (${r.status})`)

  console.log('== a change waits for the host')
  r = await guide('POST', base, { productId })
  const change = r.json?.id
  check(r.status === 200 && (await guide('POST', base, { productId })).json?.id === change, 'one change at a time: asking again opens the same one')
  check((await other('POST', oBase, { productId })).status === 404, 'another partner can\'t change it (404)')
  const c = `${base}/${change}`
  check((await guide('POST', `${c}/submit`, { declare: true })).status === 422, 'nothing changed: 422')
  const now = (await guide('GET', c)).json.details
  check(!('guestPricePesewas' in now) && !JSON.stringify((await guide('GET', base)).json).includes(String(p.guest_price_pesewas)), 'the partner never sees the guest price')
  await guide('PUT', c, { ...now, pricePesewas: 25_000, name: `${NAME} and breakfast`, kind: 'meal' })
  await guide('POST', `${c}/submit`, { declare: true })
  const live = () => one(`SELECT name, kind, net_rate_pesewas, guest_price_pesewas, status, description FROM product WHERE id = $1`, [productId])
  const before = await live()
  check(before.net_rate_pesewas === 20_000 && before.name === NAME, 'guests still see it as it was')
  const opened = (await admin('GET', `/api/host/senchi/products/${productId}`)).json.product.updatedAt
  await patch({ description: 'The host tidied these words while the change waited, and they stay.' })
  l = await mine()
  check(l.kind === 'change' && l.changes.map(x => x.key).sort().join() === 'name,pricePesewas' && l.guestPriceNow === before.guest_price_pesewas && l.guestPricePesewas > l.guestPriceNow, `the host sees what the partner changed beside what it is now, and not its own edit (${l.changes.map(x => x.key).join()})`)
  let seenPrice = l.guestPricePesewas
  const takeOn = (reason = 'Breakfast costs more now') => admin('POST', `${host}/${change}`, { action: 'accept', readAt: l.submittedAt, guestPriceSeen: seenPrice, ...(reason ? { reason } : {}) })
  const refusals = [(await takeOn('')).status]
  await q(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  refusals.push((await takeOn()).status)
  await q(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  check(refusals.join() === '400,403' && (await live()).net_rate_pesewas === 20_000, `taking on a new price needs a reason (400) and two-step sign-in (403), and changes nothing without (${refusals.join(' ')})`)
  await q(`UPDATE product SET price_basis = 'group' WHERE id = $1`, [productId])
  check((await takeOn()).status === 409 && (await live()).net_rate_pesewas === 20_000, 'a price a person is never written as a price a group (409)')
  await q(`UPDATE product SET price_basis = 'per_person' WHERE id = $1`, [productId])
  await q(`UPDATE partner_check SET archived_at = now() WHERE partner_organization_id = $1 AND kind = 'insurance'`, [org.id])
  r = await takeOn()
  check(r.status === 422 && r.json?.data?.blockers?.some(b => /insurance/i.test(b)) && (await live()).net_rate_pesewas === 20_000, `with its insurance gone, no new price goes on sale (${r.status})`)
  await q(`UPDATE partner_check SET archived_at = NULL WHERE partner_organization_id = $1`, [org.id])
  seenPrice -= 100
  check((await takeOn()).status === 409 && (await live()).net_rate_pesewas === 20_000, 'nor a guest price the host didn\'t read (409)')
  seenPrice += 100
  r = await takeOn()
  const after = await live()
  check(r.status === 200 && after.net_rate_pesewas === 25_000 && after.guest_price_pesewas > before.guest_price_pesewas && after.name.endsWith('and breakfast') && after.kind === 'experience' && after.status === 'published' && after.description.startsWith('The host tidied'), `taken on: the new price and name, the host's own words kept, still on sale (${r.status})`)
  const kept = (await admin('GET', `/api/host/senchi/products/${productId}`)).json.priceHistory
  check(kept.length === 1 && kept[0].reason === 'Breakfast costs more now' && kept[0].changes.some(c => c.field === 'netRatePesewas' && c.before === 'GH₵200' && c.after === 'GH₵250'), `the price history says what it was, what it is and why (${JSON.stringify(kept[0]?.changes)})`)
  check((await patch({ seenAt: opened, netRatePesewas: 20_000 })).status === 409 && (await live()).net_rate_pesewas === 25_000, 'a page the host opened before can\'t put the old price back (409)')
  check((await one(`SELECT unit_net_pesewas AS n FROM booking_line WHERE id = $1`, [line.id])).n === 20_000, 'the booking already made keeps its rate')

  // The trip happened before last Sunday: the list pays the guide 2 × GH₵200 less any tax withheld
  const today = new Date()
  const lastSunday = new Date(Date.now() - ((today.getUTCDay() + 6) % 7 + 1) * 86_400_000)
  const on = new Date(lastSunday.getTime() - 2 * 86_400_000).toISOString().slice(0, 10)
  await q(`UPDATE booking SET on_date = $2 WHERE code = $1`, [booking.code, on])
  await q(`UPDATE booking_line SET on_date = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [booking.code, on])
  r = await admin('POST', '/api/host/senchi/payouts/build')
  const owed = await one(`SELECT amount_pesewas FROM payout WHERE partner_organization_id = $1`, [org.id])
  check(r.status === 200 && owed?.amount_pesewas === 40_000, `the guide is on the payout list for 2 × GH₵200 (${owed?.amount_pesewas})`)
  check((await guide('GET', `/api/partner/${slug('g')}/money`)).json?.payouts?.length === 1, 'and sees it under Your money')

  console.log('== giving up, and an agreement that ends')
  r = await guide('POST', base, { partnershipId: deal.id })
  const spare = r.json.id
  await guide('PUT', `${base}/${spare}`, listing)
  await guide('POST', `${base}/${spare}/submit`, { declare: true })
  check((await guide('POST', `${base}/${spare}/withdraw`)).status === 200 && (await guide('DELETE', `${base}/${spare}`)).status === 200 && !(await one(`SELECT 1 FROM partner_listing WHERE id = $1`, [spare])), 'taken back before the host answers, and deleted')
  await q(`UPDATE partnership SET status = 'ended' WHERE id = $1`, [deal.id])
  check(!(await guide('GET', base)).json.products.some(x => x.canChange), 'and is offered no change')
  check((await guide('POST', base, { partnershipId: deal.id })).status === 404 && (await guide('POST', base, { productId })).status === 404, 'with the agreement ended it can write nothing new (404)')
  await q(`UPDATE partnership SET status = 'active' WHERE id = $1`, [deal.id])

  console.log('== the pages, on a phone and a laptop')
  const o = await other('POST', oBase, { partnershipId: (await one(`SELECT id FROM partnership WHERE partner_organization_id = $1`, [(await orgOf('o')).id])).id })
  await other('PUT', `${oBase}/${o.json.id}`, { ...listing, name: `Creator check cook ${suffix}` })
  const hostIp = () => `10.96.0.${++ip}`
  await server.look([[`/admin/${slug('g')}/partner/experiences`, 'With your host', 'list']], { check, hide: suffix, ip: hostIp, as: { email: email('g'), password } })
  await server.look([[`/admin/${slug('o')}`, 'Start here', 'first-steps'], [`/admin/${slug('o')}/partner/experiences/${o.json.id}`, 'What is it called?', 'form']], { check, hide: suffix, ip: hostIp, as: { email: email('o'), password } })
  // Each day's words tick their own box
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome' })
  const page = await (await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: 'block' })).newPage()
  await page.request.post(`${server.H}/api/auth/sign-in/email`, { data: { email: email('o'), password }, headers: { 'origin': MAIN, 'x-real-ip': hostIp() } })
  await page.goto(`${server.H}/admin/${slug('o')}/partner/experiences/${o.json.id}`, { waitUntil: 'networkidle' })
  await page.getByText('Saturday', { exact: true }).click()
  const ticks = await page.getByRole('checkbox', { name: /day$/ }).evaluateAll(boxes => boxes.map(x => x.getAttribute('aria-checked')))
  check(ticks.length === 7 && ticks.join() === 'true,true,true,true,true,false,true', `tapping Saturday's words changes Saturday only (${ticks.join(' ')})`)
  await page.getByText('This is right, the price is mine, and I may use these photos').click()
  await page.getByRole('button', { name: 'Send to your host' }).click()
  check(await page.getByText('With your host', { exact: true }).waitFor({ timeout: 10_000 }).then(() => true, () => false) && !(await page.getByText('Not sent yet').count()), 'sent from the page, which then says it\'s with the host')
  await browser.close()
  await q(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  await server.look([['/admin/senchi/catalogue?tab=listings', `Creator check cook ${suffix}`, 'from-partners']], { check, ip: hostIp, as: { email: adminEmail, password: adminPassword } })

  const rows = await q(`SELECT details, target_id FROM audit_log WHERE action LIKE 'listing.%' OR action LIKE 'application.%'`)
  const logged = JSON.stringify(rows)
  check(rows.length > 8 && !logged.includes('0000068') && !logged.includes('000 0068') && !logged.includes(`${suffix}@example.com`), 'no number or address in the audit log')
}
catch (err) {
  console.error(err)
  failures.push(String(err.message))
}
finally {
  const slugs = ['g', 'o'].map(slug)
  const orgs = `(SELECT id FROM organization WHERE slug = ANY($1))`
  const book = `(SELECT id FROM booking WHERE code = ANY($1))`
  const clean = (sql, v) => q(sql, v).catch(e => console.error(`clean-up: ${e.message}`))
  await clean(`DELETE FROM payout_item WHERE payout_id IN (SELECT id FROM payout WHERE partner_organization_id IN ${orgs})`, [slugs])
  await clean(`DELETE FROM payout WHERE partner_organization_id IN ${orgs}`, [slugs])
  await clean(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [made.eventKeys])
  for (const t of ['payment_refund', 'payment', 'booking_payer', 'booking_line']) await clean(`DELETE FROM ${t} WHERE booking_id IN ${book}`, [made.codes])
  await clean(`DELETE FROM booking WHERE code = ANY($1)`, [made.codes])
  await clean(`DELETE FROM partner_listing WHERE partner_organization_id IN ${orgs}`, [slugs])
  await clean(`DELETE FROM partner_check WHERE partner_organization_id IN ${orgs}`, [slugs])
  await clean(`DELETE FROM setting_change WHERE key IN (SELECT 'product.price@' || id FROM product WHERE supplier_organization_id IN ${orgs})`, [slugs])
  await clean(`DELETE FROM product WHERE supplier_organization_id IN ${orgs}`, [slugs])
  await clean(`UPDATE session SET active_organization_id = NULL WHERE active_organization_id IN ${orgs}`, [slugs])
  await clean(`DELETE FROM organization WHERE slug = ANY($1)`, [slugs])
  await clean(`DELETE FROM "user" WHERE email = ANY($1)`, [['g', 'o'].map(email)])
  if (adminId) await clean(`UPDATE "user" SET two_factor_enabled = $2 WHERE id = $1`, [adminId, hadTwoFactor])
  await db.end()
  await paystack.close()
  await server.stop()
}
if (failures.length) {
  console.error(`\n${failures.length} guide and creator checks failed`)
  process.exit(1)
}
console.log('\nAll guide and creator checks passed')
