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
 * - a payment the server stopped before writing is written by the retry, once;
 *   a payout is the partner's to see, a setting's change is kept by field;
 * - forgetting the guest leaves every event as it was, and its host reads that it happened;
 * - who looked: a guest's details, the list of guests, a file, a statement, once each (#1035);
 * - 82Brands reads all of it and pulls a story by a code, a payment, Paystack's number, a run or
 *   a request; its file needs two-step sign-in and a reason; a jump is told once a day; AI
 *   assistants' calls are a number (#1036);
 * - the log can't be changed: not by its owner, nor sooner than the law allows with the
 *   retention job's own word; a night's work counts the days, takes out what is past its time
 *   and keeps a day someone changed, which the team is told of once (#1035);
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

// It switches the log's guard off for itself and clears the seals: only ever a database on this machine
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
  console.error('Refusing to run on a database that isn\'t on this machine')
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
const PHONE = '024 000 0095'
const EMAIL = `yaa-${suffix}@example.com`
/** Anything the guest or staff gave that must never be in the log */
const PERSONAL = new RegExp(['Yaa', 'Traceable', '240000095', '24 000 0095', EMAIL.replace('.', '\\.'), '@', 'vegetarian', 'Goodwill'].join('|'), 'i')
const codes = []
const started = new Date()
const eventKeys = []
const userIds = []
let partnerId = null
let productId = null
let payoutId = null
let ip = 0

const one = async (q, p) => (await db.query(q, p)).rows[0]
const eventsOf = async code => (await db.query('SELECT * FROM activity_event WHERE booking_code = $1 ORDER BY at, id', [code])).rows
const line = es => es.map(e => e.action).join(' → ')
/** The log refuses to be changed (#1035): the check's own clearing up, and acting out someone who gets round it, switch the triggers off for this connection alone */
const unguarded = async (work) => {
  await db.query('SET session_replication_role = replica')
  try { return await work() }
  finally { await db.query('SET session_replication_role = DEFAULT') }
}
const forgetEvents = (where, params) => unguarded(() => db.query(`WITH gone AS (DELETE FROM activity_event WHERE ${where} RETURNING id) DELETE FROM activity_words WHERE event_id IN (SELECT id FROM gone)`, params))
/** The lines the jumps' part set aside, whether it finished or not */
const putBack = () => unguarded(async () => {
  if (!(await one(`SELECT to_regclass('pg_temp.set_aside') AS t`)).t) return
  await db.query('INSERT INTO activity_event SELECT * FROM set_aside')
  await db.query('DROP TABLE set_aside')
})
const refused = async (q, p) => { try { return (await db.query(q, p)).rowCount } catch (e) { return e.code } }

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

  console.log('== moved to another day, then cancelled: the partner reads both, the host each once (#1034)')
  // Another partner's stop, taken off while it was a quote: it never heard of this booking
  const dodi = (await one(`SELECT id FROM organization WHERE slug = 'dodi-world'`)).id
  const lineFor = (booking, org, status, amount) => db.query(`INSERT INTO booking_line (id, organization_id, booking_id, supplier_organization_id, product_slug, label, booking_mode, sort_order, on_date, status, amount_pesewas) SELECT gen_random_uuid(), organization_id, id, $2, 'activity-other-stop', 'Activity other stop', 'instant', 9, on_date, $3, $4 FROM booking WHERE id = $1`, [booking, org, status, amount])
  await lineFor(own.id, dodi, 'cancelled', null)
  const linesOf = async (action) => (await eventsOf(b.code)).filter(e => e.action === action)
  r = await admin('POST', `/api/host/senchi/bookings/${b.code}/move`, { date: inDays(31), reason: 'Rain, says Yaa on 024 000 0095', partnersAgreed: true })
  const [movedFor] = await linesOf('partner.booking_moved')
  check(r.status === 200 && (await linesOf('partner.booking_moved')).length === 1 && movedFor.supplier_organization_id === partnerId && movedFor.organization_id === host.id && movedFor.facts?.from === inDays(30) && movedFor.facts.to === inDays(31) && Object.keys(movedFor.facts).length === 2, `moved: the partner has a line of its own, the two days and no more (${r.status} ${r.text.slice(0, 100)}, ${JSON.stringify(movedFor?.facts)})`)

  console.log('== one partner says no: the other hears it is off, not who said no')
  const two = await book()
  const twoPay = await admin('POST', `/api/bookings/${two.code}/pay`, { token: two.token }, `10.91.0.${++ip}`)
  const twoId = paystack.state.nextId++
  paystack.state.charges.set(twoPay.json.reference, { amount: twoPay.json.amountPesewas, status: 'success', id: twoId })
  await notify(H, sk, 'charge.success', { id: twoId, reference: twoPay.json.reference, amount: twoPay.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${twoId}`)
  await handled(db, `charge.success:${twoId}`, 80)
  const twoRow = await one('SELECT b.id, l.id AS line FROM booking b JOIN booking_line l ON l.booking_id = b.id WHERE b.code = $1', [two.code])
  await lineFor(twoRow.id, dodi, 'held', 5000)
  r = await partnerOwner.who('POST', `/api/partner/${PSLUG}/lines/${twoRow.line}/answer`, { answer: 'decline', reason: 'full', confirm: true })
  const offs = (await eventsOf(two.code)).filter(e => e.action === 'partner.booking_off')
  check(r.status === 200 && offs.length === 1 && offs[0].supplier_organization_id === dodi && offs[0].actor_kind === 'system' && !JSON.stringify(offs[0]).includes(partnerId) && !JSON.stringify(offs[0]).includes(partnerOwner.id), `one line, for the other partner, with nothing of the one that said no (${r.status} ${r.text.slice(0, 80)}, ${offs.length}, ${offs[0]?.actor_kind})`)

  console.log('== staff send a message and give a reason; neither\'s words are kept')
  r = await hostAdmin.who('POST', `/api/host/senchi/bookings/${b.code}/messages`, { kind: 'booking' })
  check(r.status === 200, `the booking sent again (${r.status} ${r.json?.result})`)
  await withTwoStep(db, adminEmail, async () => {
    r = await admin('POST', `/api/host/senchi/bookings/${b.code}/cancel`, { why: 'full_refund', expectRefundPesewas: c.json.amountPesewas, reason: 'Goodwill for Yaa, a vegetarian, on 024 000 0095' })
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

  console.log('== written once, even when the server stopped before it could be')
  await forgetEvents(`payment_reference = $1 AND action = 'payment.received'`, [c.json.reference])
  await db.query(`UPDATE payment SET paid_at = now() - interval '2 hours' WHERE reference = $1`, [c.json.reference])
  await db.query(`UPDATE payment_event SET state = 'received' WHERE id = $1`, [notice.id])
  await runJob(db, boss, 'payments.event', { id: notice.id })
  await runJob(db, boss, 'payments.event', { id: notice.id })
  const again = (await eventsOf(b.code)).filter(e => e.action === 'payment.received')
  check(again.length === 1 && Math.abs(Date.now() - 2 * 3_600_000 - again[0].at.getTime()) < 120_000, `the retry writes the payment, once, at the time it was paid (${again.length}, ${again[0]?.at?.toISOString()})`)

  console.log('== a payout, and a setting')
  const day = new Date().toISOString().slice(0, 10).replaceAll('-', '')
  const payoutCode = `PO-${day}-${String(900 + Math.floor(Math.random() * 99))}`
  payoutId = (await one(`INSERT INTO payout (id, organization_id, partner_organization_id, code, week_of, amount_pesewas) VALUES (gen_random_uuid(), $1, $2, $3, current_date, 40000) RETURNING id`, [host.id, partnerId, payoutCode])).id
  await withTwoStep(db, adminEmail, async () => {
    r = await admin('POST', `/api/host/senchi/payouts/${payoutId}/paid`, { reference: 'YAA-TRANSFER', expectPesewas: 40000, confirm: true })
  })
  const payout = await one(`SELECT * FROM activity_event WHERE subject_id = $1 AND action = 'payout.marked_paid'`, [payoutCode])
  check(r.status === 200 && payout?.organization_id === host.id && payout.supplier_organization_id === partnerId && payout.facts?.amountPesewas === 40000, `the payout is the host's and the partner's to see, with its amount (${r.status} ${r.text.slice(0, 80)}, ${JSON.stringify(payout?.facts)})`)
  check(!/YAA/.test(JSON.stringify(payout)), 'not the reference staff typed')
  const RULES = '/api/admin/rules/host-bookings'
  await withTwoStep(db, adminEmail, async () => {
    const was = (await admin('GET', RULES)).json
    const hours = was.settings.quoteLateHours
    r = await admin('PUT', RULES, { settings: { ...was.settings, quoteLateHours: hours + 1 }, reason: 'Activity check', basedOn: was.updatedAt })
    const set = await one(`SELECT * FROM activity_event WHERE action = 'rules.settings_changed' ORDER BY at DESC, id DESC LIMIT 1`)
    check(r.status === 200 && JSON.stringify(set?.change) === JSON.stringify([{ after: hours + 1, field: 'quoteLateHours', before: hours }]) && set.level === 'platform' && set.actor_user_id === adminId, `a setting's change is kept field by field, without the reason (${r.status}, ${JSON.stringify(set?.change)})`)
    const back = await admin('PUT', RULES, { settings: was.settings, reason: 'Activity check, put back', basedOn: r.json?.updatedAt })
    check(back.status === 200, `put back (${back.status})`)
  })

  console.log('== the booking\'s page')
  // A message kept under the booking's id, as WhatsApp's are, and two from before the log began: under the code, and under the id
  for (const [action, target, at] of [['push_trip', own.id, '2 days'], ['booking.quoted', b.code, '3 days']]) {
    await db.query(`INSERT INTO audit_log (user_id, category, action, target_type, target_id, status, details, created_at) VALUES ($1, $2, $3, 'booking', $4, 'success', $5, (now() at time zone 'utc') - $6::interval)`, [adminId, action.startsWith('push') ? 'messages' : 'booking', action, target, JSON.stringify({ totalPesewas: 52600, contactPhone: '+233240000095' }), at])
  }
  // And one written while both logs were: its words are in the old one's row (#1037)
  const oldRow = (await one(`INSERT INTO audit_log (user_id, category, action, target_type, target_id, status, details, created_at) VALUES ($1, 'booking', 'booking.requoted', 'booking', $2, 'success', $3, now()) RETURNING id`, [adminId, b.code, JSON.stringify({ totalPesewas: 52600, reason: 'Old words for Yaa' })])).id
  await db.query(`INSERT INTO activity_event (id, level, kind, organization_id, actor_kind, actor_user_id, action, booking_id, booking_code, audit_id) VALUES (gen_random_uuid(), 'tenant', 'booking', $1, 'user', $2, 'booking.requoted', $3, $4, $5)`, [host.id, adminId, own.id, b.code, oldRow])
  r = await hostAdmin.who('GET', `/api/host/senchi/bookings/${b.code}`)
  check(r.json?.history?.find(x => x.action === 'booking.requoted')?.details?.reason === 'Old words for Yaa', `a reason from before the old log stopped is still read (${JSON.stringify(r.json?.history?.find(x => x.action === 'booking.requoted')?.details)})`)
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
  check(!/240000095|24 000 0095|Kojo/.test(JSON.stringify(h)), 'no number in it, and the partner\'s person isn\'t named')

  console.log('== Settings → Activity: the host and the partner, each their own')
  const feed = async (who, org, extra = '') => (await who('GET', `/api/org/activity?slug=${org}${extra}`)).json
  const got = (f, action, code) => f?.lines?.find(l => l.action === action && (!code || l.about.includes(code)))
  const [offFor] = await linesOf('partner.booking_off')
  const pf = await feed(partnerOwner.who, PSLUG)
  check((await linesOf('partner.booking_off')).length === 1 && offFor.supplier_organization_id === partnerId && offFor.facts === null && !!got(pf, 'partner.booking_off', b.code) && !!got(pf, 'partner.booking_moved', b.code) && !got(pf, 'booking.cancelled'), `the partner reads that it moved and that it is off, never why (${pf?.lines?.slice(0, 5).map(l => l.action).join(', ')})`)
  const hf = await feed(hostAdmin.who, 'senchi', `&q=${b.code.slice(0, 9).toLowerCase()}`)
  check(!!got(hf, 'booking.cancelled', b.code) && !got(hf, 'partner.booking_off') && !got(hf, 'partner.booking_moved'), 'the host reads each once')
  check(hf?.as === 'host' && hf.mayDownload && got(hf, 'payment.received', b.code)?.details?.amountPesewas === c.json.amountPesewas && got(hf, 'payment.received')?.booking === b.code, `the host finds the booking by the start of its code, payment and all (${hf?.lines?.length} lines)`)
  check(got(hf, 'booking.line_accepted')?.by === `Activity partner ${suffix}` && got(hf, 'booking.message_sent')?.by === 'Activity Esi' && got(hf, 'payment.checkout_started')?.by === 'the guest' && got(hf, 'payment.received')?.by === null, `the partner as its business, a colleague by name, the guest as the guest (${got(hf, 'booking.line_accepted')?.by})`)
  check(got(hf, 'booking.line_accepted')?.about.includes('Activity check lunch'), `the stop by its name (${got(hf, 'booking.line_accepted')?.about})`)
  const acts = pf?.lines?.map(l => l.action) ?? []
  check(pf?.as === 'partner' && ['partner.ask_told', 'booking.line_accepted', 'payout.marked_paid'].every(x => acts.includes(x)), `the partner sees what it was asked, answered and paid (${[...new Set(acts)].join(', ')})`)
  check(!acts.some(x => /^(payment\.|booking\.(submitted|cancelled|message_sent|quoted|refund))/.test(x)), 'never the guest\'s payments, messages or refunds')
  check(got(pf, 'booking.line_accepted')?.by === 'Activity Kojo' && got(pf, 'payout.marked_paid')?.by === 'the host' && got(pf, 'payout.marked_paid')?.details?.amountPesewas === 40000, `its own person by name, the host as the host, its payout with the amount (${got(pf, 'payout.marked_paid')?.by})`)
  check(pf.lines.filter(l => !l.action.startsWith('payout.')).every(l => !Object.keys({ ...l.details }).some(k => /Pesewas$|^reference$/.test(k)) && !l.booking) && !JSON.stringify(pf).includes('Activity Esi') && !JSON.stringify(pf).includes(c.json.reference), 'no other money, no payment, nobody of the host\'s')
  check(!pf.people.some(x => x.name === 'Activity Esi') && !hf.people.some(x => x.name === 'Activity Kojo'), 'and each chooses from its own people')
  const sneaky = await feed(partnerOwner.who, PSLUG, `&who=${adminId}`)
  check(sneaky?.lines?.length === 0, `asking by a host person's id finds nothing (${sneaky?.lines?.length})`)

  console.log('== whose name: a WhatsApp answer, the host\'s staff on the partner\'s own event, 82Brands')
  // As trace() writes them: an answer by WhatsApp has no person; an email to the partner while the host answers its listing is the partner's event, by the host's person
  const outside = (await one(`SELECT id FROM organization WHERE is_platform`)).id
  for (const [org, supplier, kind, person, acting, action] of [[host.id, partnerId, 'partner', null, partnerId, 'booking.move_accepted'], [partnerId, null, 'user', hostAdmin.id, host.id, 'listing.partner_told'], [partnerId, null, 'user', adminId, null, 'payout.recipient_registered']]) {
    await db.query(`INSERT INTO activity_event (id, level, kind, organization_id, supplier_organization_id, actor_kind, actor_user_id, actor_organization_id, action) VALUES (gen_random_uuid(), 'tenant', 'partner', $1, $2, $3, $4, $5, $6)`, [org, supplier, kind, person, acting, action])
  }
  const named = await feed(partnerOwner.who, PSLUG)
  check(got(named, 'booking.move_accepted')?.by === `Activity partner ${suffix}`, `an answer by WhatsApp is the business's (${got(named, 'booking.move_accepted')?.by})`)
  check(got(named, 'listing.partner_told')?.by === 'the host' && !JSON.stringify(named).includes('Activity Esi'), `the host's person on the partner's own event is the host (${got(named, 'listing.partner_told')?.by})`)
  const brand = (await one('SELECT name FROM organization WHERE id = $1', [outside])).name
  check(got(named, 'payout.recipient_registered')?.by === brand && named.platform === brand, `82Brands' staff are 82Brands (${got(named, 'payout.recipient_registered')?.by})`)
  const staffed = await feed(partnerOwner.who, PSLUG, '&who=platform')
  check(staffed.lines.length > 0 && staffed.lines.every(l => l.by === brand), `and are found by it (${staffed.lines.length})`)
  const hosts = await feed(partnerOwner.who, PSLUG, '&who=other')
  check(hosts.lines.length > 0 && hosts.lines.every(l => l.by === 'the host'), `the host's lines by The host (${hosts.lines.length})`)

  console.log('== filters, pages, and the file')
  const money = await feed(hostAdmin.who, 'senchi', `&kind=money&q=${b.code}`)
  check(money.lines.length > 0 && money.lines.every(l => l.kind === 'money'), `one kind (${money.lines.length})`)
  const esi = await feed(hostAdmin.who, 'senchi', `&who=${hostAdmin.id}`)
  check(esi.lines.length > 0 && esi.lines.every(l => l.by === 'Activity Esi'), `one person (${esi.lines.length})`)
  const byPartners = await feed(hostAdmin.who, 'senchi', `&who=other&q=${b.code}`)
  check(byPartners.lines.length > 0 && byPartners.lines.every(l => l.by === `Activity partner ${suffix}`), `the partners (${byPartners.lines.length})`)
  const lunch = await feed(hostAdmin.who, 'senchi', '&q=activity%20check%20LUNCH')
  check(!!got(lunch, 'booking.line_accepted'), `words in a product's name (${lunch.lines.length})`)
  const wild = await feed(hostAdmin.who, 'senchi', '&q=%25')
  check(wild.lines.length === 0, 'a % finds a %, not everything')
  const past = await feed(hostAdmin.who, 'senchi', `&to=${inDays(-1)}`)
  check(past.lines.every(l => l.at.slice(0, 10) <= inDays(-1)), 'up to yesterday leaves today out')
  for (const bad of ['&from=2027-02-30', '&kind=nope', '&who=ama', '&from=2027-02-02&to=2027-02-01']) {
    r = await hostAdmin.who('GET', `/api/org/activity?slug=senchi${bad}`)
    check(r.status === 400, `${bad} → 400 (${r.status})`)
  }
  // 120 events in one moment: a page of 50 ends in the middle of it
  await db.query(`INSERT INTO activity_event (id, at, level, kind, organization_id, actor_kind, action) SELECT gen_random_uuid(), '2020-01-02T03:04:05.123456Z', 'tenant', 'team', $1, 'system', 'team.invited' FROM generate_series(1, 120)`, [partnerId])
  const pages = []
  for (let after = '', i = 0; i < 4 && after !== null; i++) {
    const p = await feed(partnerOwner.who, PSLUG, `&from=2020-01-02&to=2020-01-02${after ? `&after=${after}` : ''}`)
    pages.push(p.lines.map(l => l.id))
    after = p.next
  }
  check(pages.map(p => p.length).join() === '50,50,20' && new Set(pages.flat()).size === 120, `older lines, none missed or twice (${pages.map(p => p.length)})`)
  r = await hostAdmin.who('GET', `/api/org/activity?slug=senchi&q=${b.code}&format=csv`)
  const rows = r.text.trim().split('\r\n')
  const cedis = `GH₵${(c.json.amountPesewas / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`
  check(r.status === 200 && r.text.includes('Day,Time (Accra),Kind,What happened,Outcome,Who,About,Details') && rows.some(x => x.includes('Payment received') && x.includes(b.code) && x.includes(cedis)), `the file, in words and cedis (${r.status}, ${rows.length} rows)`)
  check(!PERSONAL.test(r.text), 'and nobody in it but the team')
  const left = await one(`SELECT * FROM activity_event WHERE action = 'activity.exported' AND actor_user_id = $1`, [hostAdmin.id])
  check(left?.kind === 'access' && left.level === 'tenant' && left.organization_id === host.id && left.facts?.items === rows.length - 1, `downloading it is an event too (${JSON.stringify(left?.facts)})`)
  const member = await signedIn('Abla', host.id, 'member')
  r = await member.who('GET', '/api/org/activity?slug=senchi')
  const file = await member.who('GET', '/api/org/activity?slug=senchi&format=csv')
  check(r.status === 200 && r.json.mayDownload === false && file.status === 403, `a member reads it and can't download it (${r.status}, ${file.status})`)
  r = await person(H)('GET', '/api/org/activity?slug=senchi')
  check(r.status === 401, `signed out → 401 (${r.status})`)

  console.log('== the team, and a price')
  await hostAdmin.who('POST', '/api/auth/organization/set-active', { organizationId: host.id })
  const abla = await one('SELECT id FROM member WHERE user_id = $1', [member.id])
  r = await hostAdmin.who('PATCH', `/api/org/members/${abla.id}`, { role: 'admin' })
  const off = await hostAdmin.who('DELETE', `/api/org/members/${abla.id}`)
  let team = await feed(hostAdmin.who, 'senchi', '&kind=team')
  const role = got(team, 'team.role_changed', 'Activity Abla')
  check(r.status === 200 && role?.by === 'Activity Esi' && role.details.role === 'admin' && role.details.roleBefore === 'member', `whose role changed, from what to what, by whom (${r.status}, ${JSON.stringify(role)})`)
  check(off.status === 200 && got(team, 'team.left', 'Activity Abla')?.by === 'Activity Esi' && team.people.some(x => x.name === 'Activity Abla'), `who left, still in the list to choose from (${off.status})`)
  await withTwoStep(db, adminEmail, async () => {
    r = await admin('PATCH', `/api/host/senchi/products/${productId}`, { netRatePesewas: 21000, rateIsEstimate: false, description: 'Ask Yaa on +233240000095', reason: 'New rate from the partner', seenAt: (await one('SELECT updated_at AS at FROM product WHERE id = $1', [productId])).at.toISOString() })
  })
  const price = got(await feed(hostAdmin.who, 'senchi', '&kind=product'), 'product.update', 'Activity check lunch')
  const field = f => price?.change?.find(x => x.field === f)
  check(r.status === 200 && field('netRatePesewas')?.before === 20000 && field('netRatePesewas').after === 21000 && !!field('guestPricePesewas') && field('description')?.kept === false, `a product's price before and after, and that its words changed, never the words (${r.status} ${JSON.stringify(r.json?.data ?? r.json?.statusMessage)}, ${JSON.stringify(price?.change)})`)
  check(!got(await feed(partnerOwner.who, PSLUG), 'product.update'), 'the partner isn\'t shown what the host sells it at')

  console.log('== an invitation declined and a team left, by Better-Auth\'s own routes; dates closed; a business that is both')
  const guestOf = await signedIn('Yao', partnerId, 'member')
  const invited = randomUUID()
  await db.query(`INSERT INTO invitation (id, organization_id, email, role, status, inviter_id, expires_at) VALUES ($1, $2, $3, 'member', 'pending', $4, now() + interval '1 day')`, [invited, host.id, `activity-member-yao-${suffix}@example.com`, hostAdmin.id])
  r = await guestOf.who('POST', '/api/auth/organization/reject-invitation', { invitationId: invited })
  team = await feed(hostAdmin.who, 'senchi', '&kind=team')
  check(r.status === 200 && got(team, 'team.invitation_declined')?.by === null && !JSON.stringify(team).includes('Activity Yao'), `declined, without naming who (${r.status} ${r.text.slice(0, 80)}, ${JSON.stringify(got(team, 'team.invitation_declined')?.by)})`)
  r = await guestOf.who('POST', '/api/auth/organization/leave', { organizationId: partnerId })
  team = await feed(partnerOwner.who, PSLUG, '&kind=team')
  check(r.status === 200 && got(team, 'team.left')?.by === 'Activity Yao', `someone who left by themselves (${r.status} ${r.text.slice(0, 80)}, ${got(team, 'team.left')?.by})`)
  r = await partnerOwner.who('POST', `/api/partner/${PSLUG}/products/${productId}/closed`, { from: inDays(50), to: inDays(52) })
  const shut = got(await feed(partnerOwner.who, PSLUG, '&kind=product'), 'schedule.partner_closed')
  check(r.status === 200 && shut?.details.from === inDays(50) && shut.details.to === inDays(52), `which days were closed (${r.status}, ${JSON.stringify(shut?.details)})`)
  // One event for each kind of thing a line can be about, by its real row: each is said by its name, and none stops the page
  const listing = randomUUID()
  const company = randomUUID()
  await db.query(`INSERT INTO partner_listing (id, organization_id, partner_organization_id, partnership_id, kind, status, details, rate_basis, submitted_at) VALUES ($1, $2, $3, $4, 'new', 'submitted', $5, 'net_rate', now())`, [listing, host.id, partnerId, pship, JSON.stringify({ name: 'Activity check walk' })])
  await db.query(`INSERT INTO corporate_account (id, organization_id, name) VALUES ($1, $2, 'Activity check company')`, [company, host.id])
  for (const [type, about, action, to] of [['partner_listing', listing, 'listing.submitted', partnerId], ['partnership', pship, 'partner.update', null], ['corporate_account', company, 'company.added', null], ['organization', partnerId, 'partner.create', null]]) {
    await db.query(`INSERT INTO activity_event (id, level, kind, organization_id, supplier_organization_id, actor_kind, action, subject_type, subject_id) VALUES (gen_random_uuid(), 'tenant', 'partner', $1, $2, 'system', $3, $4, $5)`, [host.id, to, action, type, about])
  }
  const things = await feed(hostAdmin.who, 'senchi')
  const mine = await feed(partnerOwner.who, PSLUG)
  check(got(things, 'listing.submitted', 'Activity check walk') && got(mine, 'listing.submitted', 'Activity check walk') && got(things, 'partner.update', `Activity partner ${suffix}`) && got(things, 'partner.create', `Activity partner ${suffix}`) && got(things, 'company.added', 'Activity check company'), `a listing, a deal, a company and a partner, each by its name (${things?.lines?.slice(0, 4).map(l => l.about.join('+')).join('; ')})`)
  r = await partnerOwner.who('POST', `/api/partner/${PSLUG}/listings/${listing}/withdraw`)
  const back = [got(await feed(hostAdmin.who, 'senchi'), 'listing.withdrawn', 'Activity check walk'), got(await feed(partnerOwner.who, PSLUG), 'listing.withdrawn', 'Activity check walk')]
  check(r.status === 200 && back[0]?.by === `Activity partner ${suffix}` && back[1]?.by === 'Activity Kojo', `an experience taken back, by its business for the host and by its person for the partner (${r.status} ${r.text.slice(0, 80)}, ${back.map(x => x?.by)})`)
  // A flat's card made again
  const flat = randomUUID()
  await db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status) VALUES ($1, $2, $2, $3, 'stay_night', 'Activity check flat', 'night', 10000, 11800, 'instant', 'draft')`, [flat, host.id, `activity-flat-${suffix}`])
  const card = (await one(`INSERT INTO stay_unit (id, organization_id, product_id, label, code) VALUES (gen_random_uuid(), $1, $2, $3, $4) RETURNING id`, [host.id, flat, `Z${suffix.slice(0, 6)}`, Array.from({ length: 12 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('')])).id
  r = await hostAdmin.who('POST', `/api/host/senchi/in-stay/units/${flat}/code`)
  const madeAgain = got(await feed(hostAdmin.who, 'senchi'), 'in_stay.code_changed', `Z${suffix.slice(0, 6)}`)
  check(r.status === 200 && madeAgain?.by === 'Activity Esi', `which flat's card was made again (${r.status} ${r.text.slice(0, 80)}, ${JSON.stringify(madeAgain?.about)})`)
  await db.query('DELETE FROM stay_unit WHERE id = $1', [card])
  await db.query('DELETE FROM product WHERE id = $1', [flat])
  await forgetEvents('subject_id = ANY($1)', [[listing, pship, company, card, flat]])
  await db.query('DELETE FROM partner_listing WHERE id = $1', [listing])
  await db.query('DELETE FROM corporate_account WHERE id = $1', [company])
  r = await partnerOwner.who('GET', `/api/org/activity?slug=${PSLUG}&format=csv`)
  check(!/[0-9a-f]{8}-[0-9a-f]{4}-7?[0-9a-f]{3}/.test(r.text), 'no raw id in the file')
  await db.query('UPDATE organization SET is_host = true WHERE id = $1', [partnerId])
  const bothSides = await feed(partnerOwner.who, PSLUG)
  check(bothSides.as === 'host' && bothSides.both && got(bothSides, 'booking.line_accepted')?.as === 'partner' && got(bothSides, 'team.left')?.as === 'host', `a business that is both: its answers as a partner's, its own as a host's (${got(bothSides, 'booking.line_accepted')?.as})`)
  await db.query('UPDATE organization SET is_host = false WHERE id = $1', [partnerId])

  console.log('== System → Activity: everything, and a story by any of its keys')
  const all82 = async (extra = '') => (await admin('GET', `/api/admin/activity?${extra}`)).json
  const acts82 = f => f?.lines?.map(l => l.action) ?? []
  const whole = await all82(`q=${b.code.toLowerCase()}`)
  const count = (await eventsOf(b.code)).length
  check(whole?.lines?.length === Math.min(count, 50) && whole.lines.every(l => l.bookingCode === b.code) && whole.lines.some(l => l.organization?.slug === 'senchi'), `a booking by its code, all ${count} lines (${whole?.lines?.length})`)
  check(got(whole, 'booking.line_accepted')?.by === `Activity Kojo (Activity partner ${suffix})` && got(whole, 'payment.checkout_started')?.by === 'the guest' && got(whole, 'payment.received')?.by === 'the site: payments.event', `people as they are, the guest as the guest, a job by its name (${got(whole, 'booking.line_accepted')?.by})`)
  // Another booking the same request or job run touched isn't this payment's
  const other = await book()
  await db.query(`UPDATE booking SET status = 'expired', hold_expires_at = NULL, on_date = current_date - 3 WHERE code = $1`, [other.code])
  await db.query(`INSERT INTO activity_event (id, level, kind, organization_id, actor_kind, action, booking_id, booking_code, job_run_id) SELECT gen_random_uuid(), 'tenant', 'booking', $1, 'job', 'booking.expired', id, code, $3 FROM booking WHERE code = $2`, [host.id, other.code, paid.job_run_id])
  // Money put back on a gift card names the payment alone: another booking's, in the same run, isn't this one's either
  await db.query(`INSERT INTO activity_event (id, level, kind, actor_kind, action, payment_reference, job_run_id) VALUES (gen_random_uuid(), 'platform', 'money', 'job', 'gift_card.refund_back', $1, $2)`, [`${other.code}-1-GC`, paid.job_run_id])
  const byPayment = await all82(`q=${encodeURIComponent(`ref: ${c.json.reference}.`)}`)
  check(['payment.checkout_started', 'payment.received', 'booking.awaiting_partner', 'payment.refund_requested'].every(a => acts82(byPayment).includes(a)) && byPayment.lines.every(l => l.bookingCode === b.code || l.bookingCode === null) && !acts82(byPayment).includes('gift_card.refund_back'), `a payment, and what its own run did, for its booking alone (${[...new Set(acts82(byPayment))].join(', ')})`)
  check(JSON.stringify(acts82(await all82(`q=${id}`))) === JSON.stringify(acts82(byPayment)), `the same by Paystack's own number (${id})`)
  await db.query(`UPDATE payment_refund SET paystack_refund_id = 77${id} WHERE booking_id = $1`, [own.id])
  check(JSON.stringify(acts82(await all82(`q=%2377${id}`))) === JSON.stringify(acts82(byPayment)), 'and by a refund\'s')
  await db.query(`UPDATE payment_refund SET paystack_refund_id = NULL WHERE booking_id = $1`, [own.id])
  for (const [what, key] of [['a notice', notice.id], ['a job run', again[0].job_run_id], ['a request', booked.request_id], ['a line', booked.id]]) {
    const f = await all82(`q=${key}`)
    check(f.lines.length > 0 && f.lines.every(l => l.keys.some(k => k.value === key)), `${what} pulls its own (${f.lines.length})`)
  }
  const esi82 = await all82('q=Activity%20Esi')
  check((await all82(`q=${encodeURIComponent(`activity partner ${suffix}`)}`)).lines.some(l => l.partner === `Activity partner ${suffix}`) && esi82.lines.length > 0 && esi82.lines.every(l => l.by?.startsWith('Activity Esi')) && (await all82('q=activity%20check%20lunch')).lines.length > 0, 'a business, a person and a product by name')
  await person(H)('POST', '/api/auth/sign-in/email', { email: adminEmail, password: 'Not-the-passw0rd!' }, `10.92.1.${++ip}`)
  const failed82 = await waitFor(() => all82('outcome=failure&q=auth.'), f => f.lines.length > 0, { ceilingMs: 5_000 }), only82 = await all82('level=platform'), theirs82 = await all82(`org=${partnerId}`)
  check(failed82.lines.length > 0 && failed82.lines.every(l => l.outcome === 'failure') && got(failed82, 'auth.sign-in.email')?.by === 'someone not signed in' && only82.lines.length > 0 && only82.lines.every(l => l.level === 'platform') && theirs82.lines.length > 0 && theirs82.lines.every(l => l.partner === `Activity partner ${suffix}` || l.organization?.name === `Activity partner ${suffix}`), `by outcome, by who sees it, by business (${failed82.lines.length}, ${only82.lines.length}, ${theirs82.lines.length})`)
  check((await all82('q=%25')).lines.length === 0 && (await all82('q=zzz%5C')).lines.length === 0, 'a % finds a %, and a backslash breaks nothing')
  check(got(whole, 'booking.refund_override')?.reason === 'Goodwill for Yaa, a vegetarian, on [number]', `the reason staff typed, its phone number masked (${got(whole, 'booking.refund_override')?.reason})`)
  check(!PERSONAL.test(JSON.stringify(whole.lines.map(l => ({ ...l, reason: null })))), 'and no guest in anything but what they typed')
  for (const [who, name, want] of [[hostAdmin.who, 'a host', 403], [partnerOwner.who, 'a partner', 403], [person(H), 'nobody signed in', 401]]) {
    const said = [await who('GET', '/api/admin/activity'), await who('POST', '/api/admin/activity/export', { reason: 'Let me' }), await who('GET', '/api/admin/activity/agents')].map(x => x.status)
    check(said.every(x => x === want), `${name} → ${want} (${said})`)
  }
  r = await admin('GET', '/api/admin/activity?from=2027-02-30')
  check(r.status === 400, `a day that isn't one → 400 (${r.status})`)

  console.log('== the file, with two-step sign-in and a reason')
  const file82 = body => admin('POST', '/api/admin/activity/export', body)
  const plain82 = await file82({ filter: { q: b.code }, reason: `Asked by the auditor ${suffix}` })
  await withTwoStep(db, adminEmail, async () => {
    r = await file82({ filter: { q: b.code }, reason: ' ' })
    const taken = await file82({ filter: { q: b.code }, reason: `Asked by the auditor ${suffix}` })
    const rows82 = taken.text.trim().split('\r\n')
    check(plain82.status === 403 && r.status === 400 && taken.status === 200 && rows82.length === (await all82(`q=${b.code}`)).lines.length + 1 && rows82.some(x => x.includes('Payment received') && x.includes(cedis) && x.includes(c.json.reference)), `refused without two-step, refused without a reason, then the lines (${plain82.status}, ${r.status}, ${taken.status}, ${rows82.length} rows)`)
    check(!PERSONAL.test(taken.text), 'and no guest in it, nor what staff typed on a booking')
  })
  const took = (await db.query(`SELECT e.*, w.reason FROM activity_event e JOIN activity_words w ON w.event_id = e.id WHERE e.action = 'activity.exported' AND e.actor_user_id = $1 AND e.at >= $2`, [adminId, started])).rows
  check(took.length === 1 && took[0].level === 'platform' && took[0].reason === `Asked by the auditor ${suffix}` && !JSON.stringify({ ...took[0], reason: null }).includes('auditor'), `the download is a line, the reason beside it and not in it (${took.length})`)
  check(got(await all82('q=activity.exported'), 'activity.exported')?.reason === `Asked by the auditor ${suffix}`, 'and 82Brands reads both')

  console.log('== a jump is told once a day')
  const put = (n, action, more = {}) => db.query(`INSERT INTO activity_event (id, level, kind, actor_kind, action, outcome, facts, actor_ref, payment_reference, request_id, job_run_id, at) SELECT gen_random_uuid(), 'platform', $2, 'system', $3, $4, $5, $6, $7 || n, CASE WHEN $8 THEN NULL ELSE gen_random_uuid() END, CASE WHEN $8 THEN gen_random_uuid() END, now() - make_interval(days => $9) FROM generate_series(1, $1) n`, [n, more.kind ?? 'system', action, more.outcome ?? 'success', more.facts ?? null, `check-${suffix}`, more.reference ?? null, !!more.job, more.daysAgo ?? 0])
  const alerts = async kind => (await db.query(`SELECT * FROM activity_alert WHERE kind = $1 AND created_at >= $2`, [kind, started])).rows
  // Other checks share this database and this day: their lines are set aside while it counts, and put back as they were
  const COUNTED = `action LIKE 'auth.%' OR action LIKE 'guest.%' OR action LIKE '%export%' OR action LIKE '%refund%'`
  await unguarded(async () => {
    await db.query(`CREATE TEMP TABLE set_aside AS SELECT * FROM activity_event WHERE ${COUNTED}`)
    await db.query(`DELETE FROM activity_event WHERE ${COUNTED}`)
  })
  await db.query(`DELETE FROM activity_alert WHERE kind <> 'digest'`)
  await put(4, 'guest.forgotten', { kind: 'access', facts: { reason: 'request' } })
  await put(30, 'guest.forgotten', { kind: 'access', facts: { reason: 'retention' }, job: true })
  await put(40, 'auth.sign-in.email')
  await runJob(db, boss, 'activity.jumps')
  check((await alerts('forgets')).length === 0 && (await alerts('sign_ins')).length === 0, 'four forgotten on request, thirty by the monthly job and forty good sign-ins are no jump')
  await put(1, 'guest.forgotten', { kind: 'access', facts: { reason: 'request' } })
  await put(20, 'auth.sign-in.email', { outcome: 'failure' })
  // The same refund said twice is one
  for (let i = 0; i < 2; i++) await put(6, 'payment.refund_requested', { kind: 'money', reference: `SNCH-JUMP${suffix.slice(0, 2).toUpperCase()}-` })
  await runJob(db, boss, 'activity.jumps')
  await runJob(db, boss, 'activity.jumps')
  const [fg, si, rf] = [await alerts('forgets'), await alerts('sign_ins'), await alerts('refunds')]
  check(fg.length === 1 && fg[0].count === 5 && si.length === 1 && si[0].count === 20 && rf.length === 1 && rf[0].count === 6 && [fg, si, rf].every(x => x[0].notified_at), `each at its least, told once, a refund counted once (${fg[0]?.count}, ${si[0]?.count}, ${rf[0]?.count})`)
  // What came after yesterday's last look is told today
  await put(25, 'activity.exported', { kind: 'access', daysAgo: 1 })
  await runJob(db, boss, 'activity.jumps')
  const [late] = (await alerts('exports')).filter(a => a.count === 25)
  check(late?.key === `exports:${new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)}`, `yesterday's too, once it is over (${late?.key})`)
  await unguarded(async () => {
    await db.query('DELETE FROM activity_alert WHERE kind <> \'digest\'')
    // A usual day of ten makes sixteen no jump
    await db.query(`INSERT INTO activity_event (id, at, level, kind, actor_kind, action, outcome, actor_ref) SELECT gen_random_uuid(), now() - make_interval(days => 1 + n % 28), 'platform', 'team', 'system', 'auth.sign-in.email', 'failure', $1 FROM generate_series(1, 280) n`, [`check-${suffix}`])
  })
  await runJob(db, boss, 'activity.jumps')
  check((await alerts('sign_ins')).length === 0 && (await alerts('forgets')).length === 1, 'where ten is a usual day, twenty is no jump')
  await unguarded(async () => {
    await db.query('DELETE FROM activity_alert WHERE created_at >= $1', [started])
    await db.query('DELETE FROM activity_event WHERE actor_ref = $1', [`check-${suffix}`])
  })
  await putBack()

  console.log('== AI assistants\' calls are a number a day, not lines')
  const calls = async () => (await admin('GET', '/api/admin/activity/agents')).json.days.find(d => d.day === new Date().toISOString().slice(0, 10)) ?? { api: 0, mcp: 0, assistants: '' }
  const [callsBefore, linesBefore] = [await calls(), (await one('SELECT count(*)::int AS n FROM activity_event')).n]
  for (let i = 0; i < 3; i++) await person(H)('GET', '/api/v1/themes', undefined, `10.93.0.${++ip}`, { 'user-agent': 'Mozilla/5.0; compatible; ChatGPT-User/1.0; +https://openai.com/bot' })
  const callsAfter = await calls()
  check(callsAfter.api === callsBefore.api + 3 && /chatgpt/i.test(callsAfter.assistants) && (await one('SELECT count(*)::int AS n FROM activity_event')).n === linesBefore, `three calls, counted, with the assistant's name (${callsBefore.api} → ${callsAfter.api}, ${callsAfter.assistants})`)

  console.log('== who looked')
  const looksAt = async (action, id = hostAdmin.id) => (await db.query('SELECT * FROM activity_event WHERE action = $1 AND actor_user_id = $2 AND at >= $3 ORDER BY at, id', [action, id, started])).rows
  const settle = (read, ok) => waitFor(read, ok, { ceilingMs: 5_000 })
  // The page above was opened once already: again now is the same look
  r = await hostAdmin.who('GET', `/api/host/senchi/bookings/${b.code}`)
  await hostAdmin.who('GET', `/api/host/senchi/bookings/${b.code}/?x=?&y=1`)
  let seen = await settle(() => looksAt('booking.contact_opened'), x => x.length > 0)
  check(seen.length === 1 && seen[0].kind === 'access' && seen[0].level === 'tenant' && seen[0].booking_code === b.code && seen[0].organization_id === host.id && seen[0].supplier_organization_id === null, `a guest's details opened three times in an hour are one look, on that booking, for the host (${seen.length}, ${seen[0]?.kind})`)
  await hostAdmin.who('GET', '/api/host/senchi/guests?q=yaa')
  await hostAdmin.who('GET', '/api/host/senchi/guests')
  await settle(() => looksAt('guest.list_read'), x => x.length > 0)
  await hostAdmin.who('GET', '/api/host/senchi/guests')
  for (const f of ['csv', 'pdf']) await hostAdmin.who('GET', `/api/host/senchi/payouts/statement?partner=${partnerId}&month=2027-01&format=${f}`)
  seen = await settle(() => looksAt('statement.exported'), x => x.length > 1)
  check(seen.length === 2 && seen.every(e => e.kind === 'access' && e.facts.partner === partnerId && e.facts.month === '2027-01'), `every download counts, with whose and which month (${seen.length}, ${JSON.stringify(seen[0]?.facts)})`)
  // Two later looks are written by now, so a second one of the list would be too
  seen = await looksAt('guest.list_read')
  check(seen.length === 1 && seen[0].organization_id === host.id && !PERSONAL.test(JSON.stringify(seen)), `the list of guests, without what was searched for (${seen.length})`)
  await hostAdmin.who('GET', '/api/host/senchi/reports/monthly?from=2027-01&to=2027-02')
  await hostAdmin.who('GET', '/api/host/senchi/reports/monthly/?from=2027-01&to=2027-02&x=?&format=csv')
  seen = await settle(() => looksAt('report.exported'), x => x.length > 0)
  check(seen.length === 1 && seen[0].facts.from === '2027-01-01' && seen[0].facts.to === '2027-02-01', `the totals as a file, not as a page (${seen.length}, ${JSON.stringify(seen[0]?.facts)})`)
  r = await hostAdmin.who('GET', '/api/host/senchi/bookings/SNCH-ZZZZZZ')
  await partnerOwner.who('GET', `/api/host/senchi/bookings/${b.code}`)
  await admin('POST', '/api/admin/guests/find', { q: PHONE })
  seen = await settle(() => looksAt('guest.looked_up', adminId), x => x.some(e => e.level === 'platform') && x.some(e => e.booking_code === b.code))
  check(seen.filter(e => e.level === 'platform' && !e.booking_id).length === 1 && seen.filter(e => e.booking_code === b.code && e.level === 'tenant' && e.organization_id === host.id).length === 1 && !PERSONAL.test(JSON.stringify(seen)), `a guest looked up by 82Brands, without the number, and said on their booking to its host (${seen.length})`)
  check(r.status === 404 && (await looksAt('booking.contact_opened')).length === 1 && (await looksAt('booking.contact_opened', partnerOwner.id)).length === 0, 'nothing seen, nothing written: not found, or refused')
  // A file, uploaded and opened by the same person, by its real row
  const jar = []
  const inAgain = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: H, 'x-forwarded-for': `10.92.1.${++ip}` }, body: JSON.stringify({ email: `activity-owner-kojo-${suffix}@example.com`, password: `Aa-${suffix}-Passw0rd!` }) })
  for (const x of inAgain.headers.getSetCookie()) jar.push(x.split(';')[0])
  const form = new FormData()
  form.append('file', new Blob([Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')], { type: 'application/pdf' }), 'Kojo Mensah licence.pdf')
  const up = await fetch(`${H}/api/org/files?slug=${PSLUG}`, { method: 'POST', headers: { origin: H, cookie: jar.join('; ') }, body: form })
  const fileId = (await one('SELECT id FROM file WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 1', [partnerId]))?.id
  r = await partnerOwner.who('GET', `/api/org/files/${fileId}?slug=${PSLUG}`)
  seen = await settle(() => looksAt('file.opened', partnerOwner.id), x => x.length > 0)
  check(up.ok && r.status === 200 && seen.length === 1 && seen[0].organization_id === partnerId && seen[0].subject_id === fileId && !/Mensah/.test(JSON.stringify(seen)), `a file opened, by its id, never its name (${up.status}, ${r.status}, ${seen.length})`)
  const lookers = await feed(hostAdmin.who, 'senchi', '&kind=access')
  check(['booking.contact_opened', 'guest.list_read', 'statement.exported', 'report.exported'].every(a => got(lookers, a)?.by === 'Activity Esi') && got(lookers, 'statement.exported').about.includes(`Activity partner ${suffix}`), `the host reads who looked, and whose statement (${[...new Set(lookers.lines.map(l => l.action))].join(', ')})`)
  r = await hostAdmin.who('GET', `/api/host/senchi/bookings/${b.code}`)
  check(r.json.history.filter(x => x.action === 'booking.contact_opened').length === 1, 'and on the booking\'s own history')
  await db.query('DELETE FROM file WHERE organization_id = $1', [partnerId])

  console.log('== the log can\'t be changed')
  const [mine1] = await eventsOf(b.code)
  const word = `SELECT set_config('activity.retention', 'on', false)`
  check(await refused('UPDATE activity_event SET facts = NULL WHERE id = $1', [mine1.id]) === '42501' && await refused('DELETE FROM activity_event WHERE id = $1', [mine1.id]) === '42501', 'its owner can\'t change or delete a row')
  await db.query(word)
  check(await refused('DELETE FROM activity_event WHERE id = $1', [mine1.id]) === '42501' && await refused('UPDATE activity_event SET facts = NULL WHERE id = $1', [mine1.id]) === '42501', 'not with the retention job\'s word either, while it is young')
  const aged = async (kind, ago) => {
    const eid = randomUUID()
    await unguarded(() => db.query(`INSERT INTO activity_event (id, at, written_at, level, kind, actor_kind, action, actor_ref) VALUES ($1, now() - $3::interval, now() - $3::interval, 'platform', $2, 'system', 'activity.check_row', $4)`, [eid, kind, ago, `check-${suffix}`]))
    return eid
  }
  const edge = []
  for (const [kind, young, old] of [['money', '6 years -2 days', '6 years 2 days'], ['access', '12 months -2 days', '12 months 2 days'], ['booking', '24 months -2 days', '24 months 2 days']]) edge.push(kind, await refused('DELETE FROM activity_event WHERE id = $1', [await aged(kind, young)]), await refused('DELETE FROM activity_event WHERE id = $1', [await aged(kind, old)]))
  check(edge.join() === 'money,42501,1,access,42501,1,booking,42501,1', `its word counts only past the law's floor: six years, twelve months, twenty-four (${edge})`)
  await db.query(`SELECT set_config('activity.retention', 'off', false)`)
  const backdated = await one(`INSERT INTO activity_event (id, at, written_at, level, kind, actor_kind, action, actor_ref) VALUES (gen_random_uuid(), '2001-01-01', '2001-01-01', 'platform', 'money', 'system', 'activity.check_row', $1) RETURNING written_at`, [`check-${suffix}`])
  check(Date.now() - backdated.written_at.getTime() < 60_000, `when it was written is the database's to say (${backdated.written_at.toISOString()})`)
  const owner = await one(`SELECT array_to_string(relacl, ' ') AS acl FROM pg_class WHERE relname = 'activity_event'`)
  check(/(^| )postgres=ard\//.test(owner.acl) && !/(service_role|anon|rls_client)=/.test(owner.acl), `insert-only: its owner reads, adds and clears, the others nothing (${owner.acl})`)

  console.log('== a night\'s work: counted, checked, cleared')
  await unguarded(async () => {
    await db.query('DELETE FROM activity_digest')
    await db.query(`DELETE FROM activity_event WHERE actor_ref = $1`, [`check-${suffix}`])
  })
  const rows3 = { oldMoney: await aged('money', '85 months'), midMoney: await aged('money', '3 years'), midLook: await aged('access', '3 years'), midRest: await aged('booking', '3 years'), yearLook: await aged('access', '13 months'), yearRest: await aged('team', '13 months'), changed: await aged('settings', '30 months') }
  const dayOf3 = {}
  for (const [k, v] of Object.entries(rows3)) dayOf3[k] = (await one(`SELECT (written_at AT TIME ZONE 'UTC')::date::text AS d FROM activity_event WHERE id = $1`, [v])).d
  // Counted and checked by the button, which clears nothing; then one old day is changed by someone who got round the trigger
  r = await admin('POST', '/api/admin/activity/check')
  const left3 = async () => { const have = new Set((await db.query('SELECT id FROM activity_event WHERE id = ANY($1)', [Object.values(rows3)])).rows.map(x => x.id)); return Object.keys(rows3).filter(k => have.has(rows3[k])) }
  check(r.status === 200 && r.json.problems.length === 0 && r.json.checked > 7000 && (await left3()).length === Object.keys(rows3).length, `every day counted and checked, nothing gone (${r.status}, ${r.json?.checked} parts of days, ${r.json?.problems?.length} wrong)`)
  await unguarded(() => db.query(`UPDATE activity_event SET action = 'activity.other' WHERE id = $1`, [rows3.changed]))
  // The button pressed while the night's work runs: neither sees the other half done
  await Promise.all([runJob(db, boss, 'activity.log'), ...Array.from({ length: 3 }, () => admin('POST', '/api/admin/activity/check'))])
  const stayed = await left3()
  check(stayed.join() === 'midMoney,yearRest,changed', `past its time goes, money stays seven years, a changed day stays (${stayed})`)
  const gone = (await db.query(`SELECT facts, level FROM activity_event WHERE action = 'activity.cleared' AND at > now() - interval '5 minutes'`)).rows
  check(['money', 'access', 'rest'].every(k => gone.some(e => e.facts.keptAs === k && e.facts.items === 1 && /^\d{4}-\d\d-\d\d$/.test(e.facts.date))) && gone.every(e => e.level === 'platform'), `and says what it took out (${JSON.stringify(gone.map(e => e.facts))})`)
  const seal = async id => one(`SELECT d.* FROM activity_digest d WHERE d.day = $1::date AND d.kept_as = $2`, id)
  const cleared3 = await seal([dayOf3.oldMoney, 'money'])
  check(cleared3.events === 1 && !!cleared3.cleared_at && /^[0-9a-f]{64}$/.test(cleared3.hash), `how many there were, and their seal, stay (${cleared3.events})`)
  const wrong = await seal([dayOf3.changed, 'rest'])
  const told3 = (await db.query(`SELECT * FROM activity_alert WHERE kind = 'digest'`)).rows
  check(!!wrong.problem_at && wrong.problem_events === 1 && !wrong.cleared_at && told3.length === 1 && !!told3[0].notified_at, `the changed day is marked, and the team told (${told3.length}, ${told3[0]?.notified_via})`)
  check(await refused(`UPDATE activity_digest SET hash = 'x' WHERE day = $1`, [wrong.day]) === '42501' && await refused('DELETE FROM activity_digest WHERE day = $1', [wrong.day]) === '42501', 'nor can a seal be changed to fit')
  r = await admin('GET', '/api/admin/activity/log')
  check(r.json?.problems?.length === 1 && r.json.problems[0].keptAs === 'rest', `System → Activity says which day (${JSON.stringify(r.json?.problems)})`)
  await runJob(db, boss, 'activity.log')
  check((await db.query(`SELECT 1 FROM activity_alert WHERE kind = 'digest'`)).rowCount === 1 && (await db.query(`SELECT 1 FROM activity_event WHERE action = 'activity.digest_mismatch' AND at > now() - interval '5 minutes'`)).rowCount === 1, 'told once, however many nights')
  await unguarded(() => db.query(`UPDATE activity_event SET action = 'activity.check_row' WHERE id = $1`, [rows3.changed]))
  r = await admin('POST', '/api/admin/activity/check')
  check(r.json?.problems?.length === 0, `put right, it fits again (${r.json?.problems?.length})`)
  await runJob(db, boss, 'activity.log')
  check((await left3()).join() === 'midMoney,yearRest', `and then goes, as its time is up (${await left3()})`)
  const forged = await aged('money', '85 months')
  r = await admin('POST', '/api/admin/activity/check')
  check(r.json?.problems?.length === 1 && r.json.problems[0].events === 0 && r.json.problems[0].found === 1, `a row put back on a day that was cleared shows (${JSON.stringify(r.json?.problems)})`)
  await unguarded(() => db.query('DELETE FROM activity_event WHERE id = $1', [forged]))
  r = await admin('POST', '/api/admin/activity/check')
  check(r.json?.problems?.length === 0, 'and is gone once it is')
  r = await hostAdmin.who('GET', '/api/admin/activity/log')
  const pressed = await hostAdmin.who('POST', '/api/admin/activity/check')
  const out = await person(H)('GET', '/api/admin/activity/log')
  check(r.status === 403 && pressed.status === 403 && out.status === 401, `a host can't read or press it, nor anyone signed out (${r.status}, ${pressed.status}, ${out.status})`)
  await unguarded(async () => {
    await db.query('DELETE FROM activity_digest')
    await db.query(`DELETE FROM activity_event WHERE actor_ref = $1 OR action IN ('activity.cleared', 'activity.digest_mismatch')`, [`check-${suffix}`])
    await db.query(`DELETE FROM activity_alert WHERE kind = 'digest'`)
  })

  console.log('== the guest is forgotten: the log stays whole')
  const b2 = await book()
  const before = await eventsOf(b2.code)
  await db.query(`INSERT INTO activity_words (event_id, booking_id, reason) VALUES ($1, $2, 'Yaa asked for it')`, [before[0].id, before[0].booking_id])
  await db.query(`UPDATE booking SET status = 'expired', hold_expires_at = NULL, on_date = current_date - 3 WHERE code = $1`, [b2.code])
  await db.query(`UPDATE booking SET on_date = current_date - 3 WHERE code = $1`, [b.code])
  await db.query(`UPDATE booking_line SET on_date = current_date - 3 WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [codes])
  await db.query(`UPDATE payment_refund SET status = 'processed', processed_at = now() WHERE booking_id = ANY($1)`, [[own.id, twoRow.id]])
  await db.query(`UPDATE booking SET on_date = current_date - 3 WHERE code = $1`, [two.code])
  await withTwoStep(db, adminEmail, async () => {
    r = await admin('POST', '/api/admin/guests/forget', { q: PHONE, expect: { bookings: codes.length, signups: 0 } })
  })
  check(r.status === 200, `forgotten (${r.status} ${r.text.slice(0, 160)})`)
  const after = await eventsOf(b2.code)
  check(before.length > 0 && JSON.stringify(after.slice(0, before.length)) === JSON.stringify(before), `its ${before.length} events are as they were`)
  const said3 = (await eventsOf(b2.code)).filter(e => e.action === 'guest.forgotten')
  check((await one(`SELECT count(*)::int AS n FROM activity_words WHERE booking_id = ANY(SELECT id FROM booking WHERE code = ANY($1))`, [codes])).n === 0, 'the words staff typed beside its events went with them')
  const oldKept = (await one('SELECT details FROM audit_log WHERE id = $1', [oldRow])).details
  check(oldKept === JSON.stringify({ totalPesewas: 52600 }), `and what was typed in the old log, the rest kept (${oldKept})`)
  const once = (await db.query(`SELECT * FROM activity_event WHERE action = 'guest.forgotten' AND level = 'platform' AND request_id = $1`, [said3[0]?.request_id])).rows
  check(once.length === 1 && once[0].facts?.bookings === codes.length && once[0].booking_id === null, `one line for 82Brands says it, however many bookings (${once.length}, ${JSON.stringify(once[0]?.facts)})`)
  check(said3.length === 1 && said3[0].level === 'tenant' && said3[0].organization_id === host.id && said3[0].kind === 'access' && said3[0].facts.reason === 'request', `and its host reads that its guest was forgotten (${said3.length}, ${JSON.stringify(said3[0]?.facts)})`)
  const all = (await db.query('SELECT * FROM activity_event WHERE booking_code = ANY($1) OR (action LIKE \'guest.%\' AND at > now() - interval \'10 minutes\')', [codes])).rows
  check(!all.some(e => PERSONAL.test(JSON.stringify(e))), `and none of ${all.length} rows ever named them`)

  console.log('== the log failing never stops the work')
  // Every insert refused while one booking is made: the booking is what matters
  await db.query(`ALTER TABLE activity_event ADD CONSTRAINT activity_check_refuses CHECK (false) NOT VALID`)
  let b3 = null
  try { b3 = await book() }
  finally { await db.query('ALTER TABLE activity_event DROP CONSTRAINT activity_check_refuses') }
  check(!!b3?.code && (await eventsOf(b3.code)).length === 0 && !!(await one('SELECT id FROM booking WHERE code = $1', [b3.code])), `booked all the same (${b3?.code})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err.message))
}
finally {
  await putBack().catch(err => failures.push(`the lines set aside: ${err.message}`))
  // Bookings keep their payments and lines (restrict): newest things first. The events stay behind nothing: they go by code
  try {
    await waitFor(async () => (await one(`SELECT count(*)::int AS n FROM payment_event WHERE state = 'received'`)).n, n => n === 0, { ceilingMs: 5_000 })
    const ids = (await db.query('SELECT id FROM booking WHERE code = ANY($1)', [codes])).rows.map(x => x.id)
    await forgetEvents('booking_id = ANY($1)', [ids])
    await db.query('DELETE FROM audit_log WHERE target_id = ANY($1)', [[...codes, ...ids]])
    await db.query('DELETE FROM money_attention WHERE booking_code = ANY($1)', [codes])
    for (const t of ['receipt', 'message_log', 'booking_note', 'payment_refund', 'payment']) await db.query(`DELETE FROM ${t} WHERE booking_id = ANY($1)`, [ids])
    await db.query('DELETE FROM payment_event WHERE event_key = ANY($1)', [eventKeys])
    await db.query('DELETE FROM payout_item WHERE booking_line_id IN (SELECT id FROM booking_line WHERE booking_id = ANY($1))', [ids])
    await db.query('DELETE FROM booking WHERE id = ANY($1)', [ids])
    if (payoutId) {
      await forgetEvents('subject_id = (SELECT code FROM payout WHERE id = $1)', [payoutId])
      await db.query('DELETE FROM payout WHERE id = $1', [payoutId])
    }
    if (productId) {
      await db.query('DELETE FROM slot WHERE product_id = $1', [productId])
      await db.query('DELETE FROM schedule_rule WHERE product_id = $1', [productId])
      await db.query('DELETE FROM product WHERE id = $1', [productId])
    }
    await db.query('DELETE FROM invitation WHERE inviter_id = ANY($1)', [userIds])
    await forgetEvents('actor_user_id = ANY($1) OR subject_id = $2', [userIds, String(productId)])
    await db.query('DELETE FROM "user" WHERE id = ANY($1)', [userIds])
    if (partnerId) {
      await forgetEvents('organization_id = $1 OR supplier_organization_id = $1', [partnerId])
      await db.query('DELETE FROM organization WHERE id = $1', [partnerId])
    }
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
