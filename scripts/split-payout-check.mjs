#!/usr/bin/env node
/**
 * Paystack split payouts and partners' own payout details (#67, D290), against
 * a running server, its database and a stand-in Paystack (scripts/lib).
 *
 * - a partner's owner sets where it is paid, with two-step sign-in: the number
 *   goes to Paystack only; signed out, members, a sys-admin and another
 *   partner are refused; a change waits before money goes to it;
 * - off by default: a checkout sends partners nothing;
 * - on: the payment that completes a booking sends the partner its share, only
 *   when it would keep all of it; never on a deposit, with a stop still to be
 *   answered, or to an account that is waiting;
 * - a share counts only as Paystack's record shows it; an unclear one holds the
 *   payout until a sys-admin says what happened;
 * - the payout list asks only for the rest; a refunded booking's share comes
 *   off the next payout, unless it came back.
 *
 * Usage: node scripts/split-payout-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_PAYOUTS_ENABLED=true,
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
if (!url || !sk?.startsWith('sk_test_') || !adminEmails || !adminPassword || process.env.NUXT_PAYOUTS_ENABLED !== 'true') {
  console.error('NUXT_DATABASE_URL, a test NUXT_PAYSTACK_SECRET_KEY, NUXT_PAYOUTS_ENABLED=true, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}

const { check, failures } = checker()
const paystack = await fakePaystack(sk)
const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const q = (text, values) => db.query(text, values).then(r => r.rows)
const one = (text, values) => q(text, values).then(r => r[0])
const admin = person(H)
const suffix = randomUUID().slice(0, 6)
const slugOf = { a: `test-split-a-${suffix}`, b: `test-split-b-${suffix}` }
const STOP = `test-split-stop-${suffix}`
const STOP_B = `test-split-other-${suffix}`
const ASK = `test-split-ask-${suffix}`
const KEEP = `test-split-keep-${suffix}`
const MOMO = '0240000067'
const MOMO2 = '0540000068'
const KEY = 'rules.partner-payouts'
const org = {}
const codes = new Set()
const eventKeys = []
const productIds = []
const userIds = []
let ip = 0
const started = new Date()
let adminId = null
let hadTwoFactor = null
let savedRule = null

const day = d => new Date(d).toISOString().slice(0, 10)
const plus = (date, n) => day(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000)
const today = day(Date.now())
const monday = plus(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
const delivered = plus(monday, -3)

async function book(stops, days = 3, guests = 2) {
  const r = await admin('POST', '/api/bookings', { theme: 'anniversary-or-birthday', date: inDays(days), guests, stops, idempotencyKey: randomUUID(), contact: { name: 'Split check guest', phone: '024 000 0009' }, acceptTerms: true }, `10.80.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  if (r.status !== 201) throw new Error(`booking returned ${r.status}: ${r.text.slice(0, 200)}`)
  return r.json
}
async function checkout(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.81.0.${++ip}`)
  if (c.status !== 200) throw new Error(`checkout returned ${c.status}: ${c.text.slice(0, 200)}`)
  return { ...c.json, init: paystack.state.inits.findLast(i => i.reference === c.json.reference) }
}
async function paid(c, record = {}) {
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.reference, { amount: c.amountPesewas, status: 'success', id, ...record })
  await notify(H, sk, 'charge.success', { id, reference: c.reference, amount: c.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  return await handled(db, `charge.success:${id}`, 80)
}
async function happened(b) {
  await q(`UPDATE booking SET on_date = $2 WHERE code = $1`, [b.code, delivered])
  await q(`UPDATE booking_line SET on_date = $2 WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [b.code, delivered])
}
const sharesOf = b => q(`SELECT s.id, s.status, s.amount_pesewas, s.partner_organization_id AS partner FROM payment_split s JOIN booking_line l ON l.id = s.booking_line_id JOIN booking b ON b.id = l.booking_id WHERE b.code = $1 ORDER BY s.created_at`, [b.code])
const build = () => admin('POST', '/api/host/senchi/payouts/build')
const payoutOf = b => one(`SELECT p.* FROM payout p JOIN payout_item i ON i.payout_id = p.id WHERE i.booking_code = $1 AND p.partner_organization_id = $2`, [b.code, org.a])
const details = (who, slug = slugOf.a) => who('GET', `/api/partner/${slug}/payout-details`)
const setDetails = (who, phone = MOMO, network = 'MTN', slug = slugOf.a) => who('PUT', `/api/partner/${slug}/payout-details`, { name: 'Split Check Partner', phone, network })
const decide = (id, outcome, who = admin, amountPesewas = 40000) => who('POST', `/api/host/senchi/payouts/shares/${id}`, { outcome, ...(outcome === 'made' ? { amountPesewas } : {}), note: 'Looked in Paystack', confirm: true })
const twoStep = (id, on) => q(`UPDATE "user" SET two_factor_enabled = $2 WHERE id = $1`, [id, on])

try {
  const host = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`))?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  savedRule = await one(`SELECT value FROM platform_setting WHERE key = $1`, [KEY])
  await q(`DELETE FROM platform_setting WHERE key = $1`, [KEY])
  const pships = {}
  for (const k of ['a', 'b']) {
    org[k] = randomUUID()
    pships[k] = randomUUID()
    await q(`INSERT INTO organization (id, name, slug, is_partner) VALUES ($1, $2, $3, true)`, [org[k], `Split check partner ${k} ${suffix}`, slugOf[k]])
    await q(`INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis) VALUES ($1, $2, $3, 'net_rate')`, [pships[k], host, org[k]])
    await q(`INSERT INTO partner_profile (id, organization_id, partner_type) VALUES (gen_random_uuid(), $1, 'cruise')`, [org[k]])
  }
  // 200.00 net a person, sold at 250.00; partner b at 100.00; one of a's on request
  for (const [slug, k, net, mode] of [[STOP, 'a', 20000, 'instant'], [STOP_B, 'b', 10000, 'instant'], [ASK, 'a', 20000, 'on_request'], [KEEP, 'a', 20000, 'instant']]) {
    const id = (await one(`
      INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis, net_rate_pesewas, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'experience', $5, 'per_person', $6, 25000, $7, 'published', true, true, current_date) RETURNING id`,
    [host, org[k], pships[k], slug, `Split check ${slug.split('-')[2]}`, net, mode])).id
    productIds.push(id)
    // One whose own terms keep everything from any day, so only the kind of payment can stop its share
    if (slug === KEEP) await q(`UPDATE product SET partner_cancellation = '[{"minDaysBefore":0,"partnerKeepsPercent":100}]' WHERE id = $1`, [id])
    await q(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES (gen_random_uuid(), $1, $2, '{0,1,2,3,4,5,6}', '{10:00}', 40, current_date)`, [host, id])
  }
  const adminEmail = adminEmails.split(',')[0].trim()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  ;({ id: adminId, two_factor_enabled: hadTwoFactor } = await one(`SELECT id, two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail]))
  await twoStep(adminId, true)
  const staff = {}
  for (const [role, k] of [['owner', 'a'], ['member', 'a'], ['owner', 'b']]) {
    const email = `split-${role}-${k}-${suffix}@example.com`
    const password = `Sp-${suffix}-Passw0rd!`
    r = await admin('POST', '/api/auth/admin/create-user', { email, password, name: `Split check ${role}`, role: 'user' })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    const id = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).id
    userIds.push(id)
    await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, now())`, [randomUUID(), org[k], id, role])
    const who = `${role}${k}`
    staff[who] = { id, call: person(H) }
    r = await staff[who].call('POST', '/api/auth/sign-in/email', { email, password }, `10.82.0.${userIds.length}`)
    if (r.status !== 200) throw new Error(`sign-in as ${who} returned ${r.status}`)
  }
  const owner = staff.ownera.call

  console.log('== who may set where a partner is paid')
  const anon = person(H)
  check((await details(anon)).status === 401 && (await setDetails(anon)).status === 401, 'signed out: reading and setting are 401')
  r = await details(staff.membera.call)
  check(r.status === 200 && r.json.set === false && r.json.canEdit === false, `a member reads, and can't edit (${r.text})`)
  check((await setDetails(staff.membera.call)).status === 403, 'a member can\'t set it (403)')
  r = await setDetails(owner)
  check(r.status === 403 && /Two-step/.test(r.text), `an owner without two-step sign-in can't (got ${r.status})`)
  await twoStep(staff.ownera.id, true)
  await twoStep(staff.ownerb.id, true)
  check((await setDetails(admin)).status === 403, 'a sys-admin can\'t set it as the partner (403)')
  check((await setDetails(staff.ownerb.call)).status === 403 && (await details(staff.ownerb.call)).status === 403, 'another partner\'s owner is refused, reading and setting (403)')
  check(paystack.state.recipients.length === 0 && paystack.state.subaccounts.length === 0, 'nothing reached Paystack from any of them')
  r = await setDetails(owner, '030 212 3456')
  check(r.status === 400 && paystack.state.recipients.length === 0, `a landline is refused before Paystack is asked (got ${r.status})`)

  console.log('== the partner sets it: Paystack has the number, we keep its codes and three digits')
  r = await setDetails(owner, '+233 24 000 0067')
  const prof = await one(`SELECT * FROM partner_profile WHERE organization_id = $1`, [org.a])
  check(r.status === 200 && r.json.hint === 'MTN ••• 067' && r.json.usableFrom === null && r.json.splitReady === true, `set, and paid straight away the first time (${r.status} ${r.text})`)
  check(/^RCP_/.test(prof.payout_recipient_ref) && /^ACCT_/.test(prof.payout_subaccount_ref) && paystack.state.recipients.at(-1).account_number === MOMO && paystack.state.subaccounts.at(-1).account_number === MOMO && paystack.state.subaccounts.at(-1).settlement_bank === 'MTN', `a recipient and a subaccount at Paystack, for the same number (${prof.payout_recipient_ref}, ${prof.payout_subaccount_ref})`)
  check(!r.text.includes('ACCT_') && !r.text.includes('RCP_') && !(await details(owner)).text.includes('ACCT_'), 'Paystack\'s codes never reach the browser')
  const kept = JSON.stringify(prof) + JSON.stringify(await q(`SELECT * FROM audit_log WHERE target_id = $1`, [org.a]))
  check(!kept.includes('240000067') && !kept.includes('Split Check Partner'), 'neither the number nor the name is in any row or audit entry')
  check((await q(`SELECT 1 FROM audit_log WHERE target_id = $1 AND action = 'payout.account_told'`, [org.a])).length === 1, 'the partner\'s owners were told by email (through the outbox)')

  console.log('== off by default: checkout sends partners nothing')
  let c = await checkout(await book([STOP]))
  check(!c.init.split, `no split in the checkout (${JSON.stringify(c.init.split)})`)

  console.log('== switching it on: System → Payments, two-step sign-in, a reason')
  r = await admin('GET', '/api/admin/rules/partner-payouts')
  const rule = { splitAtCheckout: 'on', changeHoldHours: 24 }
  check(r.status === 200 && r.json.settings.splitAtCheckout === 'off' && r.json.settings.changeHoldHours === 24, `off, and a 24-hour wait, as built (${JSON.stringify(r.json?.settings)})`)
  check((await owner('PUT', '/api/admin/rules/partner-payouts', { settings: rule, reason: 'Split check', basedOn: null })).status === 403, 'a partner can\'t switch it on (403)')
  r = await admin('PUT', '/api/admin/rules/partner-payouts', { settings: rule, reason: 'Split check', basedOn: null })
  check(r.status === 200, `switched on (${r.status} ${r.text.slice(0, 120)})`)

  console.log('== the payment that completes a booking sends the partner its share')
  const b1 = await book([STOP, STOP_B])
  c = await checkout(b1)
  check(JSON.stringify(c.init.split?.subaccounts) === JSON.stringify([{ subaccount: prof.payout_subaccount_ref, share: 40000 }]) && c.init.split.type === 'flat' && c.init.split.bearer_type === 'account', `3 days before: 2 × 200.00 to partner a, Paystack's fee on us; partner b has set no account (${JSON.stringify(c.init.split)})`)
  check(!c.init.subaccount && c.init.amount === c.amountPesewas && c.amountPesewas > 40000, `the guest pays the same total (${c.amountPesewas})`)
  check((await sharesOf(b1)).map(s => s.status).join() === 'pending', 'kept as pending until the guest pays')
  const again = await checkout(b1)
  check(again.reference === c.reference && (await sharesOf(b1)).length === 1, 'a second tap opens the same checkout: still one share')
  let ev = await paid(c)
  check((await sharesOf(b1))[0].status === 'settled' && /paid|confirmed/.test(ev?.note ?? ''), `Paystack's record shows it: the partner has it (${ev?.note})`)
  r = await admin('GET', '/api/host/senchi/payouts')
  let share = r.json.shares.find(s => s.bookingCode === b1.code)
  check(share?.state === 'ahead' && share.leftPesewas === 40000, `Payouts lists it as paid ahead of the day (${JSON.stringify(share)})`)
  const guestView = (await admin('GET', `/api/bookings/${b1.code}?token=${encodeURIComponent(b1.token)}`)).text
  check(guestView.includes(b1.code) && !/ACCT_|splitPesewas|partnersPesewas|\b40000\b/.test(guestView), 'the guest\'s booking says nothing of the partner\'s share')

  console.log('== no share goes out on a deposit, with an answer still to come, or for a trip the guest could still cancel')
  const far = await book([KEEP], 30)
  c = await checkout(far)
  check(c.purpose === 'deposit' && !c.init.split, `a deposit, though the partner keeps everything from any day: none (${c.purpose})`)
  await paid(c)
  c = await checkout(far)
  check(c.purpose === 'balance' && c.amountPesewas === 35000 && c.init.split?.subaccounts[0]?.share === 34317, `its balance, 350.00, completes the booking: 343.17 of the 400.00 share goes with it, all that is left after Paystack's 6.83 (${c.amountPesewas} ${c.purpose} ${JSON.stringify(c.init.split?.subaccounts)})`)
  c = await checkout(await book([STOP], 30))
  check(!c.init.split, 'a stop the guest could still cancel for less: none')
  const asked = await book([STOP, ASK], 3)
  c = await checkout(asked)
  check(!c.init.split, 'a stop still to be answered could refund it all: none')

  console.log('== the list counts it: nothing left to send')
  await happened(b1)
  r = await build()
  let po = await payoutOf(b1)
  check(r.status === 200 && po.status === 'paid' && po.method === null && po.split_pesewas === po.amount_pesewas - po.withheld_pesewas && po.split_pesewas === 40000, `the payout is paid by what they had at checkout (${po?.status} ${po?.amount_pesewas} − ${po?.withheld_pesewas} − ${po?.split_pesewas})`)
  r = await admin('GET', `/api/host/senchi/payouts/statement?partner=${org.a}&month=${delivered.slice(0, 7)}&format=csv`)
  check(r.text.split('\r\n').find(l => l.includes(b1.code))?.includes(`,paid,${today},Paystack at checkout,`) && r.text.includes('paid at checkout'), 'the statement says it was paid by Paystack at checkout')
  const b1b = await one(`SELECT p.status, p.split_pesewas FROM payout p JOIN payout_item i ON i.payout_id = p.id WHERE i.booking_code = $1 AND p.partner_organization_id = $2`, [b1.code, org.b])
  check(b1b.status === 'owed' && b1b.split_pesewas === 0, 'partner b is paid from the list as before')
  await build()
  check((await q(`SELECT 1 FROM payout_credit c JOIN payment_split s ON s.id = c.payment_split_id WHERE s.partner_organization_id = $1`, [org.a])).length === 1, 'building again counts it once')

  console.log('== Paystack\'s record shows no split: the payout waits for a person')
  const b2 = await book([STOP])
  c = await checkout(b2)
  await paid(c, { split: null })
  let s2 = (await sharesOf(b2))[0]
  check(s2.status === 'unclear', `unclear, never guessed (${s2.status})`)
  check((await q(`SELECT 1 FROM money_attention WHERE dedupe_key LIKE 'split_unclear:%' AND booking_code = $1`, [b2.code])).length === 1, 'Josh is told once')
  await happened(b2)
  await build()
  po = await payoutOf(b2)
  const left = po.amount_pesewas - po.withheld_pesewas - po.split_pesewas
  check(po.status === 'owed' && po.split_pesewas === 0, `its payout is owed, nothing counted yet (${po.status})`)
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'MM670001', expectPesewas: left })
  check(r.status === 409 && /Paid at checkout/.test(r.text), `it can't be marked paid (409, got ${r.status})`)
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/send`, { expectPesewas: left })
  check(r.status === 409 && paystack.state.transfers.size === 0, `nor sent (409, got ${r.status})`)
  check((await decide(s2.id, 'returned')).status === 409, 'an unclear share can\'t be "returned" (409)')
  check((await decide(s2.id, 'made', owner)).status === 403, 'the partner can\'t say so (403)')
  await twoStep(adminId, false)
  check((await decide(s2.id, 'made')).status === 403, 'nor a sys-admin without two-step sign-in (403)')
  await twoStep(adminId, true)
  r = await decide(s2.id, 'not_made')
  po = await payoutOf(b2)
  check(r.status === 200 && po.status === 'owed' && po.split_pesewas === 0, `it never left: all of it is owed (${r.status} ${po.status})`)
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'MM670001', expectPesewas: left })
  check(r.status === 200, `and can be paid by hand (${r.status})`)
  const b3 = await book([STOP])
  c = await checkout(b3)
  await paid(c, { split: [{ subaccount: prof.payout_subaccount_ref, share: 100 }] })
  s2 = (await sharesOf(b3))[0]
  check(s2.status === 'unclear', `another amount than we asked is unclear too (${s2.status})`)
  await happened(b3)
  check((await decide(s2.id, 'made', admin, 40001)).status === 400, 'more than the share can\'t have reached them (400)')
  r = await decide(s2.id, 'made', admin, 100)
  po = await payoutOf(b3)
  check(r.status === 200 && po?.status === 'owed' && po.split_pesewas === 100, `1.00 reached them: only that counts, the rest is owed (${r.status} ${po?.status} ${po?.split_pesewas})`)
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'MM670003', expectPesewas: 39900 })
  check(r.status === 200, `and is paid by hand (${r.status})`)
  check((await decide(s2.id, 'returned')).status === 409, 'once a paid payout has counted all of it, it can\'t be taken back (409)')
  const b3b = await book([STOP])
  c = await checkout(b3b)
  await paid(c, { split: null })
  await happened(b3b)
  r = await decide((await sharesOf(b3b))[0].id, 'made')
  po = await payoutOf(b3b)
  check(r.status === 200 && po?.status === 'paid' && po.split_pesewas === 40000, `all of it reached them: the list is built again and it is paid (${r.status} ${po?.status})`)

  console.log('== a refunded booking\'s share comes off the next payout')
  const b4 = await book([STOP], 3, 1)
  c = await checkout(b4)
  await paid(c)
  r = await admin('GET', `/api/host/senchi/bookings/${b4.code}/cancel?why=full_refund`)
  r = await admin('POST', `/api/host/senchi/bookings/${b4.code}/cancel`, { why: 'full_refund', reason: 'Split check', expectRefundPesewas: r.json.refundPesewas })
  check(r.status === 200, `cancelled with a full refund (${r.status} ${r.text.slice(0, 120)})`)
  r = await admin('GET', '/api/host/senchi/payouts')
  share = r.json.shares.find(s => s.bookingCode === b4.code)
  check(share?.state === 'unearned' && share.leftPesewas === 20000, `listed as coming off their next payout (${JSON.stringify(share)})`)
  // The next stop is sold while shares are off, so the list owes all of it
  const version = (await admin('GET', '/api/admin/rules/partner-payouts')).json.updatedAt
  await admin('PUT', '/api/admin/rules/partner-payouts', { settings: { ...rule, splitAtCheckout: 'off' }, reason: 'Split check', basedOn: version })
  const b5 = await book([STOP])
  c = await checkout(b5)
  check(!c.init.split, 'switched off again: the next checkout sends none')
  await paid(c)
  await happened(b5)
  await build()
  po = await payoutOf(b5)
  check(po.status === 'owed' && po.split_pesewas === 20000 && po.amount_pesewas === 40000, `400.00 due, 200.00 already with them (${po.amount_pesewas} − ${po.split_pesewas})`)
  r = await owner('GET', `/api/partner/${slugOf.a}/money`)
  check(r.json.owedPesewas === 20000 - po.withheld_pesewas, `the partner's own page says what is left (${r.json.owedPesewas})`)
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'MM670002', expectPesewas: 40000 })
  check(r.status === 409, `the full amount is refused (409, got ${r.status})`)
  r = await decide(share.id, 'returned')
  po = await payoutOf(b5)
  check(r.status === 200 && po.split_pesewas === 0 && po.status === 'owed', `Paystack took it back with the refund: all of it is owed (${r.status} ${po.split_pesewas})`)

  console.log('== pay now sends only what is left')
  const b6 = await book([STOP], 3, 1)
  await admin('PUT', '/api/admin/rules/partner-payouts', { settings: rule, reason: 'Split check', basedOn: (await admin('GET', '/api/admin/rules/partner-payouts')).json.updatedAt })
  c = await checkout(b6)
  await paid(c)
  r = await admin('GET', `/api/host/senchi/bookings/${b6.code}/cancel?why=full_refund`)
  await admin('POST', `/api/host/senchi/bookings/${b6.code}/cancel`, { why: 'full_refund', reason: 'Split check', expectRefundPesewas: r.json.refundPesewas })
  await build()
  po = await payoutOf(b5)
  const rest = po.amount_pesewas - po.withheld_pesewas - po.split_pesewas
  check(po.split_pesewas === 20000, `200.00 comes off (${po.split_pesewas})`)
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/send`, { expectPesewas: rest })
  let row = await one(`SELECT status, reference FROM payout WHERE id = $1`, [po.id])
  check(r.status === 200 && row.status === 'awaiting_otp' && paystack.state.transfers.get(row.reference)?.amount === rest, `the transfer is for the rest, ${rest} (${row.status}, ${paystack.state.transfers.get(row.reference)?.amount})`)
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/otp`, { otp: '123456' })
  check((await one(`SELECT status FROM payout WHERE id = $1`, [po.id])).status === 'paid', `and Paystack's record of the rest marks it paid (${r.text})`)

  console.log('== a share that lands late, twice, or on a payout that failed')
  const late = await book([STOP])
  const lateCheckout = await checkout(late)
  // A second checkout while the first link can still be paid: the stop's share goes out once at most
  await q(`UPDATE payment SET created_at = now() - interval '31 minutes' WHERE reference = $1`, [lateCheckout.reference])
  c = await checkout(late)
  check(lateCheckout.init.split && c.reference !== lateCheckout.reference && !c.init.split, 'a second checkout carries no share while the first link can still be paid')
  await paid(c)
  await happened(late)
  await build()
  po = await payoutOf(late)
  const all = po.amount_pesewas - po.withheld_pesewas
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/send`, { expectPesewas: all })
  check(r.status === 200, `its payout is sent whole (${r.status})`)
  await paid(lateCheckout)
  check((await q(`SELECT 1 FROM money_attention WHERE dedupe_key LIKE 'split_twice:%' AND booking_code = $1`, [late.code])).length === 1, 'the first link is paid after all: Josh is told the partner may have been paid twice')
  // Paystack fails the transfer: the payout is owed again, less what they now have
  row = await one(`SELECT reference FROM payout WHERE id = $1`, [po.id])
  paystack.state.transfers.get(row.reference).status = 'failed'
  await admin('POST', `/api/host/senchi/payouts/${po.id}/check`)
  po = await payoutOf(late)
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/paid`, { reference: 'MM670004', expectPesewas: all })
  check(po.status === 'failed' && r.status === 409 && /Build the list again/.test(r.text), `failed, and it can't be paid beside the share (${po.status} ${r.status})`)
  await build()
  po = await payoutOf(late)
  check(po.status === 'paid' && po.split_pesewas === all, `a build counts the share on the failed payout: nothing left to send (${po.status} ${po.split_pesewas})`)

  console.log('== a booking whose share has gone can\'t move')
  const moving = await book([STOP])
  c = await checkout(moving)
  await paid(c)
  r = await admin('GET', `/api/host/senchi/bookings/${moving.code}/move?date=${inDays(20)}`)
  check(r.status === 409 && /already been paid/.test(r.text), `its day can't change (409, got ${r.status})`)

  console.log('== Paystack refuses the split: the guest still pays')
  paystack.state.refuseSplits = true
  c = await checkout(await book([STOP]))
  paystack.state.refuseSplits = false
  check(!c.init.split && c.init.amount === c.amountPesewas, 'the checkout opens without the share')
  check((await q(`SELECT 1 FROM payment_split s JOIN payment p ON p.id = s.payment_id WHERE p.reference = $1`, [c.reference])).length === 0, 'and no share is kept for it')

  console.log('== nothing else sets the account, or shows its codes')
  const partnerList = (await admin('GET', '/api/host/senchi/partners')).json
  const deal = pships.a
  r = await admin('GET', `/api/host/senchi/partners/${deal}`)
  check(r.status === 200 && !/RCP_|ACCT_/.test(r.text) && r.json.profile.payoutHint === 'MTN ••• 067' && !/RCP_|ACCT_/.test(JSON.stringify(partnerList)), 'the partner\'s page shows its last three digits, never a code')
  const codeBefore = (await one(`SELECT payout_recipient_ref AS r FROM partner_profile WHERE organization_id = $1`, [org.a])).r
  await admin('PATCH', `/api/host/senchi/partners/${deal}`, { profile: { payoutRecipientRef: 'RCP_taken', status: 'active' } })
  check((await one(`SELECT payout_recipient_ref AS r FROM partner_profile WHERE organization_id = $1`, [org.a])).r === codeBefore, 'the partner form can\'t change it')
  const logs = JSON.stringify(await q(`SELECT details FROM audit_log WHERE (action LIKE 'split.%' OR action LIKE 'payout.%') AND created_at >= $1`, [started]))
  check(!logs.includes('ACCT_'), 'no subaccount code in the audit log')

  console.log('== a changed account waits: no share, no transfer')
  r = await setDetails(owner, MOMO2, 'Telecel')
  const waits = Date.parse(r.json?.usableFrom ?? '') - Date.now()
  check(r.status === 200 && r.json.hint === 'Telecel ••• 068' && waits > 23 * 3_600_000 && waits <= 24 * 3_600_000, `changed: can be paid in 24 hours (${r.text})`)
  const b7 = await book([STOP])
  c = await checkout(b7)
  check(!c.init.split, 'no share goes to it at checkout meanwhile')
  await paid(c)
  await happened(b7)
  await build()
  po = await payoutOf(b7)
  const sentBefore = paystack.state.transfers.size
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/send`, { expectPesewas: po.amount_pesewas - po.withheld_pesewas - po.split_pesewas })
  check(r.status === 409 && /changed its payout account/.test(r.text) && paystack.state.transfers.size === sentBefore, `pay now is refused (409, got ${r.status})`)
  await q(`UPDATE partner_profile SET payout_usable_from = now() - interval '1 minute' WHERE organization_id = $1`, [org.a])
  r = await admin('POST', `/api/host/senchi/payouts/${po.id}/send`, { expectPesewas: po.amount_pesewas - po.withheld_pesewas - po.split_pesewas })
  row = await one(`SELECT reference FROM payout WHERE id = $1`, [po.id])
  const now = await one(`SELECT payout_recipient_ref FROM partner_profile WHERE organization_id = $1`, [org.a])
  check(r.status === 200 && paystack.state.transfers.get(row.reference)?.recipient === now.payout_recipient_ref && now.payout_recipient_ref !== prof.payout_recipient_ref, `after the wait it goes to the new account (${r.status})`)

  console.log('== Paystack refuses a subaccount: the partner is still set up, paid from the list')
  paystack.state.refuseSubaccounts = true
  r = await setDetails(owner)
  const p2 = await one(`SELECT payout_recipient_ref, payout_subaccount_ref FROM partner_profile WHERE organization_id = $1`, [org.a])
  check(r.status === 200 && r.json.splitReady === false && p2.payout_subaccount_ref === null && p2.payout_recipient_ref !== now.payout_recipient_ref, `saved without one, and never the old account's (${p2.payout_subaccount_ref})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err.message))
}
finally {
  const ids = [org.a, org.b].filter(Boolean)
  const list = [...codes]
  await q(`DELETE FROM payout_credit WHERE payment_split_id IN (SELECT id FROM payment_split WHERE partner_organization_id = ANY($1))`, [ids])
  await q(`DELETE FROM payment_split WHERE partner_organization_id = ANY($1)`, [ids])
  await q(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [list])
  await q(`DELETE FROM payout_item WHERE booking_code = ANY($1)`, [list])
  await q(`DELETE FROM payout WHERE partner_organization_id = ANY($1)`, [ids])
  await q(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  const bookings = `(SELECT id FROM booking WHERE code = ANY($1))`
  await q(`DELETE FROM receipt WHERE booking_id IN ${bookings}`, [list]).catch(() => {})
  await q(`UPDATE slot s SET booked = 0, held = 0 WHERE s.product_id = ANY($1)`, [productIds])
  for (const t of ['hold', 'payment_refund', 'payment', 'booking_line', 'booking_payer']) await q(`DELETE FROM ${t} WHERE booking_id IN ${bookings}`, [list])
  await q(`DELETE FROM booking WHERE code = ANY($1)`, [list])
  for (const t of ['slot', 'schedule_rule']) await q(`DELETE FROM ${t} WHERE product_id = ANY($1)`, [productIds])
  await q(`DELETE FROM product WHERE id = ANY($1)`, [productIds])
  await q(`DELETE FROM member WHERE user_id = ANY($1)`, [userIds])
  await q(`DELETE FROM "user" WHERE id = ANY($1)`, [userIds])
  await q(`DELETE FROM organization WHERE id = ANY($1)`, [ids])
  await q(`DELETE FROM platform_setting WHERE key = $1`, [KEY])
  await q(`DELETE FROM setting_change WHERE key = $1 AND reason = 'Split check'`, [KEY])
  if (savedRule) await q(`INSERT INTO platform_setting (key, value) VALUES ($1, $2)`, [KEY, savedRule.value])
  if (adminId) await twoStep(adminId, hadTwoFactor)
  await db.end()
  paystack.close()
}
if (failures.length) {
  console.error(`\n${failures.length} split payout checks failed`)
  process.exit(1)
}
console.log('\nAll split payout checks passed')
