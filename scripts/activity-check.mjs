#!/usr/bin/env node
/**
 * The one event log end to end (#990, D402), against a running server, its
 * database and a stand-in Paystack (scripts/lib).
 *
 * - a booking's story is in it once: booked, checkout, paid, partner asked,
 *   partner's yes, a message, each at the host's level, with who did it;
 * - one key pulls the rest: the payment reference and Paystack's notice lead
 *   to every event that job wrote, and the run is the same on each;
 * - no name, number, email or typed words in any of its rows, though the
 *   guest gave all of them and staff typed a reason;
 * - a partner is named only on what it may see, and those rows hold no money;
 * - the booking's page shows the events with staff's reason beside them, a
 *   message kept under the booking's id, and what was written before the log,
 *   once each; another host's booking has none of it;
 * - forgetting the guest leaves every event as it was;
 * - the log failing never stops the work it is about.
 *
 * Usage: node scripts/activity-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY,
 * NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD, and the
 * catalogue seeds. Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { checker, fakePaystack, handled, inDays, notify, person, runJob, waitFor, withTwoStep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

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
const boss = new PgBoss({ connectionString: url, schema: 'pgboss', supervise: false, schedule: false })
boss.on('error', () => {})
await boss.start()

const admin = person(H)
const adminEmail = adminEmails.split(',')[0].trim()
const suffix = randomUUID().slice(0, 6)
const PSLUG = `activity-partner-${suffix}`
const ASK = `test-activity-ask-${suffix}`
const GUEST = `Yaa Traceable${suffix}`
const PHONE = '024 000 0077'
const EMAIL = `yaa-${suffix}@example.com`
/** Anything the guest or staff gave that must never be in the log */
const PERSONAL = new RegExp(['Yaa', 'Traceable', '240000077', '24 000 0077', EMAIL.replace('.', '\\.'), '@', 'vegetarian', 'Goodwill'].join('|'), 'i')
const codes = []
const eventKeys = []
const userIds = []
let partnerId = null
let productId = null
let ip = 0

const one = async (q, p) => (await db.query(q, p)).rows[0]
const eventsOf = async code => (await db.query('SELECT * FROM activity_event WHERE booking_code = $1 ORDER BY at, id', [code])).rows
const line = es => es.map(e => e.action).join(' → ')

try {
  const host = await one(`SELECT id, name FROM organization WHERE slug = 'senchi'`)
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  partnerId = randomUUID()
  const pship = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug, is_partner, joined_as) VALUES ($1, $2, $3, true, 'partner')`, [partnerId, `Activity partner ${suffix}`, PSLUG])
  await db.query(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES ($1, $2, $3, 'net_rate')`, [pship, host.id, partnerId])
  await db.query(`INSERT INTO partner_profile (id, organization_id, partner_type, whatsapp_contact) VALUES (gen_random_uuid(), $1, 'restaurant', '+233205550107')`, [partnerId])
  productId = (await one(`
    INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', 'Activity check lunch', 'per_person', 20000, 26300, 'on_request', 'published', true, true, current_date) RETURNING id`, [host.id, partnerId, pship, ASK])).id
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{12:30}', 20, current_date)`, [host.id, productId])

  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const adminId = (await one('SELECT id FROM "user" WHERE email = $1', [adminEmail])).id
  const signedIn = async (name, org, role) => {
    const email = `activity-${role}-${name.toLowerCase()}-${suffix}@example.com`
    const password = `Aa-${suffix}-Passw0rd!`
    const c = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Activity ${name}`, role: 'user' })
    if (c.status !== 200) throw new Error(`create-user returned ${c.status}: ${c.text.slice(0, 200)}`)
    const { id } = await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])
    userIds.push(id)
    await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), org, id, role])
    const who = person(H)
    const s = await who('POST', '/api/auth/sign-in/email', { email, password }, `10.92.0.${++ip}`)
    if (s.status !== 200) throw new Error(`sign-in returned ${s.status}`)
    return { who, id }
  }
  const partnerOwner = await signedIn('Kojo', partnerId, 'owner')
  const hostAdmin = await signedIn('Esi', host.id, 'admin')

  const book = async () => {
    const b = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(30), guests: 2, stops: [ASK], idempotencyKey: randomUUID(), contact: { name: GUEST, phone: PHONE, email: EMAIL }, wishes: ['A vegetarian lunch'], acceptTerms: true }, `10.90.0.${++ip}`)
    if (b.status !== 201) throw new Error(`booking returned ${b.status}: ${b.text.slice(0, 200)}`)
    codes.push(b.json.code)
    return b.json
  }

  console.log('== booked and paid: the story, once, with the keys it is pulled by')
  const b = await book()
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.91.0.${++ip}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  let es = await eventsOf(b.code)
  check(['booking.submitted', 'payment.checkout_started', 'payment.received', 'booking.awaiting_partner'].every(a => es.filter(e => e.action === a).length === 1), `booked, checkout, paid, waiting on the partner, each once (${line(es)})`)
  const own = await one('SELECT id, organization_id FROM booking WHERE code = $1', [b.code])
  check(es.every(e => e.level === 'tenant' && e.organization_id === own.organization_id && e.booking_id === own.id), 'each at the host\'s level, and the host\'s')
  const paid = es.find(e => e.action === 'payment.received')
  const notice = await one('SELECT id FROM payment_event WHERE event_key = $1', [`charge.success:${id}`])
  check(paid?.payment_reference === c.json.reference && paid.facts?.amountPesewas === c.json.amountPesewas && paid.facts.channel === 'mobile_money' && paid.kind === 'money', `the payment, its amount and how it was paid (${JSON.stringify(paid?.facts)})`)
  check(paid?.webhook_event_id === notice?.id && paid?.actor_kind === 'job' && paid.actor_ref === 'payments.event' && !!paid.job_run_id, `written by the notice's own job (${paid?.actor_kind} ${paid?.actor_ref})`)
  const run = (await db.query('SELECT action FROM activity_event WHERE job_run_id = $1', [paid?.job_run_id])).rows.map(x => x.action)
  check(run.includes('payment.received') && run.includes('booking.awaiting_partner'), `the run pulls everything it did (${run.join(', ')})`)
  const booked = es.find(e => e.action === 'booking.submitted')
  const checkout = es.find(e => e.action === 'payment.checkout_started')
  check(!!booked?.request_id && !!checkout?.request_id && booked.request_id !== checkout.request_id && !booked.job_run_id, 'each request has its own id, and a request is no job')
  check(checkout?.actor_kind === 'guest' && checkout.actor_user_id === null, `the guest at checkout is the guest, by the booking alone (${checkout?.actor_kind})`)

  console.log('== the partner is told and says yes')
  let asked = null
  for (let i = 0; i < 25 && !asked; i++) {
    asked = (await eventsOf(b.code)).find(e => e.action === 'partner.ask_told')
    if (!asked) await runJob(db, boss, 'bookings.partner-timeouts')
  }
  check(asked?.supplier_organization_id === partnerId && asked.actor_kind === 'job' && asked.kind === 'partner', `the ask is the partner's to see too (${asked?.actor_ref})`)
  const { id: lineId } = await one('SELECT l.id FROM booking_line l WHERE l.booking_id = $1', [own.id])
  r = await partnerOwner.who('POST', `/api/partner/${PSLUG}/lines/${lineId}/answer`, { answer: 'accept' })
  es = await eventsOf(b.code)
  const yes = es.find(e => e.action === 'booking.line_accepted')
  check(r.status === 200 && yes?.actor_kind === 'partner' && yes.actor_user_id === partnerOwner.id && yes.actor_organization_id === partnerId && yes.supplier_organization_id === partnerId, `the partner's yes, by its own person, for the partner (${r.status}, ${yes?.actor_kind})`)
  const theirs = es.filter(e => e.supplier_organization_id)
  check(theirs.length >= 2 && theirs.every(e => !/Pesewas/.test(JSON.stringify(e.facts))), `what the partner may see holds no money (${line(theirs)})`)
  check(['booking.submitted', 'payment.checkout_started', 'payment.received', 'booking.confirmed'].every(a => es.filter(e => e.action === a).every(e => e.supplier_organization_id === null)), 'the guest\'s payment and the booking itself aren\'t the partner\'s')

  console.log('== staff send a message and give a reason; neither\'s words are kept')
  r = await hostAdmin.who('POST', `/api/host/senchi/bookings/${b.code}/messages`, { kind: 'booking' })
  check(r.status === 200, `the booking sent again (${r.status} ${r.json?.result})`)
  await withTwoStep(db, adminEmail, async () => {
    r = await admin('POST', `/api/host/senchi/bookings/${b.code}/cancel`, { why: 'full_refund', expectRefundPesewas: c.json.amountPesewas, reason: 'Goodwill for Yaa, a vegetarian' })
  })
  check(r.status === 200, `cancelled, everything back, with a reason staff typed (${r.status} ${r.text.slice(0, 120)})`)
  es = await eventsOf(b.code)
  const sent = es.find(e => e.action === 'booking.message_sent')
  check(sent?.actor_user_id === hostAdmin.id && sent.kind === 'message' && sent.facts?.result === 'held', `who sent it, by what way, what became of it (${JSON.stringify(sent?.facts)})`)
  const terms = es.find(e => e.action === 'booking.refund_override')
  check(terms?.actor_user_id === adminId && terms.facts?.refundPesewas === c.json.amountPesewas && !('reason' in terms.facts), `the refund, without the reason they typed (${JSON.stringify(terms?.facts)})`)
  const refund = es.find(e => e.action === 'payment.refund_requested')
  check(refund?.payment_reference === c.json.reference && refund.booking_id === own.id, `the refund, kept under its payment, is on its booking (${refund?.payment_reference})`)
  const leak = es.map(e => JSON.stringify(e)).find(t => PERSONAL.test(t))
  check(es.length >= 9 && !leak, `no name, number, email or typed words in ${es.length} rows (${leak ?? 'none'})`)

  console.log('== the booking\'s page')
  // A message kept under the booking's id, as WhatsApp's are, and two from before the log began: under the code, and under the id
  for (const [action, target, at] of [['push_trip', own.id, '2 days'], ['booking.quoted', b.code, '3 days']]) {
    await db.query(`INSERT INTO audit_log (user_id, category, action, target_type, target_id, status, details, created_at) VALUES ($1, $2, $3, 'booking', $4, 'success', $5, (now() at time zone 'utc') - $6::interval)`, [adminId, action.startsWith('push') ? 'messages' : 'booking', action, target, JSON.stringify({ totalPesewas: 52600, contactPhone: '+233240000077' }), at])
  }
  r = await hostAdmin.who('GET', `/api/host/senchi/bookings/${b.code}`)
  const h = r.json?.history ?? []
  const said = h.map(x => x.action)
  check(r.status === 200 && ['booking.submitted', 'payment.received', 'partner.ask_told', 'booking.line_accepted', 'booking.message_sent', 'payment.refund_requested'].every(a => said.filter(x => x === a).length === 1), `each event once (${said.join(' → ')})`)
  check(said.filter(a => a === 'push_trip').length === 1 && said.filter(a => a === 'booking.quoted').length === 1 && said.indexOf('booking.quoted') < said.indexOf('push_trip'), 'what was written before the log, once each, in its place')
  check(h.every((x, i) => i === 0 || h[i - 1].at <= x.at), 'oldest first, as the page is given it')
  const by = a => h.find(x => x.action === a)?.by
  check(by('booking.message_sent') === 'Activity Esi' && by('booking.line_accepted') === `Activity partner ${suffix}` && by('payment.checkout_started') === 'the guest' && by('payment.received') === null, `a colleague by name, a partner's person as the partner, the guest as the guest (${by('booking.message_sent')}, ${by('booking.line_accepted')}, ${by('payment.checkout_started')})`)
  const kept = h.find(x => x.action === 'booking.refund_override')
  check(/Goodwill/.test(kept?.details?.reason ?? ''), `the reason staff typed is still read, from the row beside it (${kept?.details?.reason})`)
  const keys = h.find(x => x.action === 'payment.received')?.keys
  check(keys?.payment === c.json.reference && keys.notice === notice.id && keys.job === 'payments.event' && !!keys.run, `the payment, notice, job and run behind a line (${JSON.stringify(keys)})`)
  check(!/240000077|24 000 0077|Kojo/.test(JSON.stringify(h)), 'no number in it, and the partner\'s person isn\'t named')

  console.log('== the guest is forgotten: the log stays whole')
  const b2 = await book()
  const before = await eventsOf(b2.code)
  await db.query(`UPDATE booking SET status = 'expired', hold_expires_at = NULL, on_date = current_date - 3 WHERE code = $1`, [b2.code])
  await db.query(`UPDATE booking SET on_date = current_date - 3 WHERE code = $1`, [b.code])
  await db.query(`UPDATE booking_line SET on_date = current_date - 3 WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])
  await db.query(`UPDATE payment_refund SET status = 'processed', processed_at = now() WHERE booking_id = $1`, [own.id])
  await withTwoStep(db, adminEmail, async () => {
    r = await admin('POST', '/api/admin/guests/forget', { q: PHONE, expect: { bookings: codes.length, signups: 0 } })
  })
  check(r.status === 200, `forgotten (${r.status} ${r.text.slice(0, 160)})`)
  const after = await eventsOf(b2.code)
  check(before.length > 0 && JSON.stringify(after.slice(0, before.length)) === JSON.stringify(before), `its ${before.length} events are as they were`)
  const all = (await db.query('SELECT * FROM activity_event WHERE booking_code = ANY($1) OR (action LIKE \'guest.%\' AND at > now() - interval \'10 minutes\')', [codes])).rows
  check(!all.some(e => PERSONAL.test(JSON.stringify(e))), `and none of ${all.length} rows ever named them`)

  console.log('== the log failing never stops the work')
  // Every insert refused while one booking is made: the booking is what matters
  await db.query(`ALTER TABLE activity_event ADD CONSTRAINT activity_check_refuses CHECK (false) NOT VALID`)
  let b3 = null
  try { b3 = await book() }
  finally { await db.query('ALTER TABLE activity_event DROP CONSTRAINT activity_check_refuses') }
  check(!!b3?.code && (await eventsOf(b3.code)).length === 0 && !!(await one('SELECT id FROM audit_log WHERE target_id = $1', [b3.code])), `booked all the same (${b3?.code})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err.message))
}
finally {
  // Bookings keep their payments and lines (restrict): newest things first. The events stay behind nothing: they go by code
  try {
    await waitFor(async () => (await one(`SELECT count(*)::int AS n FROM payment_event WHERE state = 'received'`)).n, n => n === 0, { ceilingMs: 5_000 })
    const ids = (await db.query('SELECT id FROM booking WHERE code = ANY($1)', [codes])).rows.map(x => x.id)
    await db.query('DELETE FROM activity_event WHERE booking_id = ANY($1)', [ids])
    await db.query('DELETE FROM audit_log WHERE target_id = ANY($1)', [[...codes, ...ids]])
    await db.query('DELETE FROM money_attention WHERE booking_code = ANY($1)', [codes])
    for (const t of ['receipt', 'message_log', 'booking_note', 'payment_refund', 'payment']) await db.query(`DELETE FROM ${t} WHERE booking_id = ANY($1)`, [ids])
    await db.query('DELETE FROM payment_event WHERE event_key = ANY($1)', [eventKeys])
    await db.query('DELETE FROM payout_item WHERE booking_line_id IN (SELECT id FROM booking_line WHERE booking_id = ANY($1))', [ids])
    await db.query('DELETE FROM booking WHERE id = ANY($1)', [ids])
    if (productId) {
      await db.query('DELETE FROM slot WHERE product_id = $1', [productId])
      await db.query('DELETE FROM schedule_rule WHERE product_id = $1', [productId])
      await db.query('DELETE FROM product WHERE id = $1', [productId])
    }
    await db.query('DELETE FROM "user" WHERE id = ANY($1)', [userIds])
    if (partnerId) await db.query('DELETE FROM organization WHERE id = $1', [partnerId])
  }
  catch (err) { console.error('Clean-up:', err.message); failures.push(`clean-up: ${err.message}`) }
  await boss.stop({ graceful: false })
  await db.end()
  paystack.close()
}

if (failures.length) {
  console.error(`\n${failures.length} FAILED:\n${failures.map(f => `  ${f}`).join('\n')}`)
  process.exit(1)
}
console.log('\nAll activity checks passed')
