#!/usr/bin/env node
/**
 * Companies, annual rate cards and invoices (#63, D223, D224), against a
 * running server, its database and a stand-in Paystack (scripts/lib):
 *
 * - who may: signed out 401; a member reads and can't change (403);
 * - a company: added, a name twice refused, a bad TIN refused; its billing
 *   email never reaches the audit log;
 * - a rate card: a year at most, never overlapping, never below what a
 *   product costs us (422 names the lowest price);
 * - a team day-out named for the company: the staff view carries the card's
 *   prices; quoting at them needs no reason, another price does;
 * - invoices: none before a price; INV-<year>-<n> once quoted; the same again
 *   is refused; the company can't change while one is in force; the PDF
 *   names the company, its TIN, the PO, each stop and the deposit; the
 *   guest's link gets it with the token only; a new quote and a new invoice
 *   void the old one, naming the new; paying the deposit makes it part paid;
 *   voiding needs a reason and the guest's page then offers none.
 *
 * Usage: node scripts/corporate-check.mjs http://localhost:3000. Removes what
 * it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { checker, fakePaystack, handled, inDays, notify, person, withTwoStep } from './lib/money-test.mjs'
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
const admin = person(H)
const member = person(H)
const anon = person(H)
const suffix = randomUUID().slice(0, 6)
const codes = new Set()
const eventKeys = []
const userIds = []
const accountIds = []
let hiddenId = null
const started = new Date()
let ip = 0
const year = new Date().toISOString().slice(0, 4)
const B = '/api/host/senchi'

async function book(body) {
  const r = await admin('POST', '/api/bookings', { idempotencyKey: randomUUID(), contact: { name: 'Corporate check guest', email: 'corporate-check@example.com' }, acceptTerms: true, ...body }, `10.95.0.${++ip}`)
  if (r.json?.code) codes.add(r.json.code)
  return r
}
async function payNow(b) {
  const c = await admin('POST', `/api/bookings/${b.code}/pay`, { token: b.token }, `10.96.0.${++ip}`)
  const id = paystack.state.nextId++
  paystack.state.charges.set(c.json.reference, { amount: c.json.amountPesewas, status: 'success', id })
  await notify(H, sk, 'charge.success', { id, reference: c.json.reference, amount: c.json.amountPesewas, currency: 'GHS', status: 'success' })
  eventKeys.push(`charge.success:${id}`)
  await handled(db, `charge.success:${id}`, 80)
  return c.json
}
/** The text of a PDF from the server: its Courier lines, unescaped */
const pdfText = r => (r.text ?? '').replace(/\\\(/g, '(').replace(/\\\)/g, ')')

try {
  const host = (await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)).rows[0]?.id
  if (!host) throw new Error('Seed the catalogue first (no senchi organisation)')
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const email = `corp-member-${suffix}@example.com`
  const password = `Co-${suffix}-Passw0rd!`
  await admin('POST', '/api/auth/admin/create-user', { email, password, name: 'Corporate check member', role: 'user' })
  const memberId = (await db.query(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).rows[0].id
  userIds.push(memberId)
  await db.query(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'member', now())`, [randomUUID(), host, memberId])
  r = await member('POST', '/api/auth/sign-in/email', { email, password }, '10.97.0.1')
  if (r.status !== 200) throw new Error(`member sign-in returned ${r.status}`)

  console.log('== who may')
  r = await anon('GET', `${B}/companies`)
  check(r.status === 401, `signed out: 401 (got ${r.status})`)
  r = await member('GET', `${B}/companies`)
  check(r.status === 200 && r.json.canEdit === false, `a member reads the list, can't edit (got ${r.status})`)
  r = await member('POST', `${B}/companies`, { name: 'Member Co' })
  check(r.status === 403, `a member can't add a company (got ${r.status})`)

  console.log('== a company')
  const name = `Acme Ghana ${suffix} Ltd`
  r = await admin('POST', `${B}/companies`, { name, address: '12 Ring Road\nAccra', tin: 'c001 234 5678', billingEmail: `hr-${suffix}@acme.example`, notes: 'POs from finance' })
  const acme = r.json?.id
  if (acme) accountIds.push(acme)
  check(r.status === 200 && !!acme, `added (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', `${B}/companies`, { name: name.toUpperCase() })
  check(r.status === 409, `the same name twice is refused (got ${r.status})`)
  r = await admin('POST', `${B}/companies`, { name: 'Bad TIN Co', tin: 'C00/1' })
  check(r.status === 422 && /TIN/.test(r.text), `a bad TIN is refused (got ${r.status})`)
  r = await admin('GET', `${B}/companies/${acme}`)
  check(r.json?.account?.tin === 'C0012345678' && r.json.account.billingEmail === `hr-${suffix}@acme.example`, `kept tidy: TIN C0012345678 (${r.json?.account?.tin})`)
  const m = await member('GET', `${B}/companies/${acme}`)
  check(m.status === 200 && m.json.account.billingEmail === null, 'a member reads it without the billing email')
  const audit = (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE created_at >= $1 AND details LIKE $2`, [started, `%hr-${suffix}%`])).rows[0].n
  check(audit === 0, `the billing email is in no audit entry (${audit})`)

  console.log('== a rate card')
  const products = r.json.products
  const stops = ['group-transfer-accra-return', 'resort-day-pass-lunch', 'dodi-island-cruise']
  const ps = stops.map(s => products.find(p => p.slug === s))
  // The seeds' team-day stops are drafts priced by quote: the cruise has a net rate (so a floor), the others none yet
  check(ps.every(Boolean) && ps[2].floorPesewas > 35000 && ps[0].floorPesewas === null && ps[1].floorPesewas === null, `the team day-out's three products are offered, the cruise with its floor (${ps.map(p => p?.floorPesewas).join(', ')})`)
  const cardPrice = [250000, 30000, ps[2].floorPesewas + 1000]
  const card = { validFrom: inDays(0), validTo: inDays(364), note: 'Agreed with HR', reason: 'Corporate check', prices: ps.map((p, i) => ({ productId: p.id, priceBasis: p.priceBasis, unitPricePesewas: cardPrice[i] })) }
  r = await admin('POST', `${B}/companies/${acme}/cards`, { ...card, validTo: inDays(400) })
  check(r.status === 422 && /year at most/.test(r.text), `more than a year is refused (got ${r.status})`)
  r = await admin('POST', `${B}/companies/${acme}/cards`, { ...card, prices: [{ productId: ps[2].id, priceBasis: ps[2].priceBasis, unitPricePesewas: ps[2].floorPesewas - 100 }] })
  check(r.status === 422 && r.json?.data?.below?.[0]?.minPesewas === ps[2].floorPesewas, `a price under what it costs us is refused, naming the lowest (${r.json?.data?.below?.[0]?.minPesewas})`)
  const hidden = (await db.query(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, status) VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Corporate check unpublished', 'per_person', 'unpublished') RETURNING id`, [host, `test-corp-off-${suffix}`])).rows[0].id
  hiddenId = hidden
  r = await admin('POST', `${B}/companies/${acme}/cards`, { ...card, prices: [{ productId: hidden, unitPricePesewas: 10000 }] })
  check(r.status === 422 && /unpublished/.test(r.text), `an unpublished product is refused on a card (got ${r.status})`)
  r = await member('POST', `${B}/companies/${acme}/cards`, card)
  check(r.status === 403, `a member can't add a card (got ${r.status})`)
  r = await withTwoStep(db, adminEmails.split(',')[0].trim(), () => admin('POST', `${B}/companies/${acme}/cards`, card))
  const cardId = r.json?.id
  check(r.status === 200 && !!cardId, `saved (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', `${B}/companies/${acme}/cards`, { ...card, validFrom: inDays(364), validTo: inDays(500) })
  check(r.status === 422 && /overlaps/.test(r.text), `a card overlapping it is refused (got ${r.status})`)
  r = await admin('GET', `${B}/companies`)
  check(r.json.companies.find(c => c.id === acme)?.card?.validTo === inDays(364), 'the list shows the card in force')

  console.log('== a team day-out for the company')
  r = await book({ theme: 'team-day-out', date: inDays(40), guests: 20 })
  const t = r.json
  check(r.status === 201 && t.status === 'requested', `requested (${t?.status})`)
  r = await admin('POST', `${B}/bookings/${t.code}/invoices`, {})
  check(r.status === 409 && /company/.test(r.text), `no invoice before a company is named (got ${r.status})`)
  // Naming the company is what lets a booking (a team trip too, #614, D253) bill the company: owners and admins only
  r = await anon('POST', `${B}/bookings/${t.code}/company`, { accountId: acme })
  check(r.status === 401, `signed out can't name the company (got ${r.status})`)
  r = await member('POST', `${B}/bookings/${t.code}/company`, { accountId: acme })
  check(r.status === 403, `a member can't name the company (got ${r.status})`)
  r = await admin('POST', `${B}/bookings/${t.code}/company`, { accountId: acme })
  check(r.status === 200 && r.json?.company === name, `named for ${name} (got ${r.status})`)
  let s = await admin('GET', `${B}/bookings/${t.code}`)
  // 20 people: the cruise and day pass by the person, the transfer one group
  check(s.json?.company?.name === name && stops.every((p, i) => s.json.cardPrices[p]?.unitPesewas === cardPrice[i]) && JSON.stringify(stops.map(p => s.json.cardPrices[p].units)) === '[1,20,20]', `the staff view carries the card's prices and each stop's units (${JSON.stringify(s.json?.cardPrices)})`)
  r = await admin('POST', `${B}/bookings/${t.code}/invoices`, {})
  check(r.status === 409 && /Quote it first/.test(r.text), `no invoice before a price (got ${r.status})`)
  const units = Object.fromEntries(stops.map(p => [p, s.json.cardPrices[p].units]))
  const atCard = stops.map((p, i) => ({ product: p, amountPesewas: cardPrice[i] * units[p] }))
  r = await admin('POST', `${B}/bookings/${t.code}/quote`, { lines: atCard.map((l, i) => i === 1 ? { ...l, amountPesewas: l.amountPesewas + 500 } : l), validUntil: inDays(7) })
  check(r.status === 400 && r.json?.data?.needReason?.[0] === stops[1], `off the card price needs a reason (got ${r.status} ${JSON.stringify(r.json?.data)})`)
  r = await admin('POST', `${B}/bookings/${t.code}/quote`, { lines: atCard, validUntil: inDays(7), note: 'Your agreed rates.' })
  const total = atCard.reduce((n, l) => n + l.amountPesewas, 0)
  check(r.status === 200 && r.json.totalPesewas === total, `at the card's prices: no reason needed, total ${total} (got ${r.status} ${r.json?.totalPesewas})`)

  console.log('== invoices')
  r = await member('POST', `${B}/bookings/${t.code}/invoices`, {})
  check(r.status === 403, `a member can't issue one (got ${r.status})`)
  r = await admin('POST', `${B}/bookings/${t.code}/invoices`, { po: '<script>' })
  check(r.status === 400, `a PO number with odd characters is refused (got ${r.status})`)
  r = await admin('POST', `${B}/bookings/${t.code}/invoices`, { po: 'PO 2027/114' })
  const first = r.json?.number
  check(r.status === 200 && new RegExp(`^INV-${year}-\\d{4,}$`).test(first ?? '') && r.json.totalPesewas === total, `issued ${first} for ${total} (got ${r.status} ${r.json?.statusMessage ?? ''})`)
  r = await admin('POST', `${B}/bookings/${t.code}/invoices`, { po: 'PO 2027/114' })
  check(r.status === 409 && r.json?.data?.number === first, `the same again is refused, naming ${first} (got ${r.status})`)
  r = await admin('POST', `${B}/bookings/${t.code}/company`, { accountId: null })
  check(r.status === 409 && r.text.includes(first), `the company can't change while ${first} is in force (got ${r.status})`)

  console.log('== emailing the invoice (#584, D255)')
  r = await anon('POST', `${B}/invoices/${first}/send`, { confirm: true })
  check(r.status === 401, `signed out can't email it (got ${r.status})`)
  r = await member('POST', `${B}/invoices/${first}/send`, { confirm: true })
  check(r.status === 403, `a member can't email it (got ${r.status})`)
  r = await admin('POST', `${B}/invoices/${first}/send`, {})
  check(r.status === 400, `only with confirm (got ${r.status})`)
  const logBefore = process.env.SERVER_LOG ? (await import('node:fs')).readFileSync(process.env.SERVER_LOG, 'utf8').length : 0
  r = await admin('POST', `${B}/invoices/${first}/send`, { confirm: true })
  check(r.status === 200 && r.json?.result === 'held', `to the billing email, not on the allowlist: held in the outbox (got ${r.status} ${r.json?.result})`)
  if (process.env.SERVER_LOG) {
    const added = (await import('node:fs')).readFileSync(process.env.SERVER_LOG, 'utf8').slice(logBefore)
    check(added.includes('[outbox]') && added.includes(t.code) && !added.includes(`hr-${suffix}`), `the outbox line names the booking, never the address`)
  }
  r = await admin('POST', `${B}/invoices/${first}/send`, { confirm: true })
  check(r.status === 409 && /Wait 10 minutes/.test(r.text), `not twice in 10 minutes (got ${r.status})`)
  // Two taps at once: one goes, the other is refused, and it counts once
  await db.query(`UPDATE invoice SET last_sent_at = now() - interval '11 minutes' WHERE number = $1`, [first])
  const both = await Promise.all([admin('POST', `${B}/invoices/${first}/send`, { confirm: true }), admin('POST', `${B}/invoices/${first}/send`, { confirm: true })])
  const counted = (await db.query(`SELECT sent_count FROM invoice WHERE number = $1`, [first])).rows[0].sent_count
  check(both.map(x => x.status).sort().join() === '200,409' && counted === 2, `two taps at once send once (got ${both.map(x => x.status)}, count ${counted})`)
  s = await admin('GET', `${B}/bookings/${t.code}`)
  const sentRow = s.json?.invoices?.find(i => i.number === first)
  check(!!sentRow?.lastSentAt && sentRow.sentCount === 2 && sentRow.lastSendResult === 'held' && s.json.company?.billingEmail === `hr-${suffix}@acme.example`, `the card shows it was held in the outbox, twice, and where it goes (${sentRow?.sentCount}, ${sentRow?.lastSendResult})`)
  const sentAudit = (await db.query(`SELECT details FROM audit_log WHERE action = 'invoice.sent' AND target_id = $1`, [t.code])).rows
  check(sentAudit.length === 2 && sentAudit.every(a => a.details.includes('"result":"held"') && !a.details.includes('@')), 'audited as held, with no address')
  check((await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'invoice.sent' AND target_id = $1 AND status = 'held'`, [t.code])).rows[0].n === 2, 'its audit status is held, not sent')
  r = await member('GET', `${B}/bookings/${t.code}`)
  check(r.status === 200 && r.json?.company?.billingEmail === null, 'a member sees no billing email on the booking')
  // An allowed address goes to the email provider; with none set up in CI it says which setting, and gives the claim back
  await db.query(`UPDATE corporate_account SET billing_email = $1 WHERE id = $2`, [adminEmails.split(',')[0].trim(), acme])
  await db.query(`UPDATE invoice SET last_sent_at = now() - interval '11 minutes' WHERE number = $1`, [first])
  r = await admin('POST', `${B}/invoices/${first}/send`, { confirm: true })
  let after = (await db.query(`SELECT sent_count FROM invoice WHERE number = $1`, [first])).rows[0]
  check(r.status === 409 && /NUXT_RESEND_API_KEY/.test(r.text) && after.sent_count === 2, `email not set up: it names the setting, and nothing is counted (got ${r.status}, ${after.sent_count})`)
  r = await admin('POST', `${B}/invoices/${first}/send`, { confirm: true })
  after = (await db.query(`SELECT sent_count FROM invoice WHERE number = $1`, [first])).rows[0]
  check(r.status === 409 && /NUXT_RESEND_API_KEY/.test(r.text) && !/Wait 10 minutes/.test(r.text) && after.sent_count === 2, `and it can be tried again at once (got ${r.status} ${r.json?.statusMessage})`)
  await db.query(`UPDATE corporate_account SET billing_email = $1 WHERE id = $2`, [`hr-${suffix}@acme.example`, acme])
  r = await admin('GET', `${B}/invoices/${first}`)
  let text = pdfText(r)
  check(r.status === 200 && text.startsWith('%PDF') && text.includes(`Invoice ${first}`) && text.includes(`To:   ${name}, TIN C0012345678`) && text.includes('Purchase order: PO 2027/114') && text.includes('Deposit') && text.includes(t.code), `the PDF names the company, TIN, PO, booking and deposit (got ${r.status})`)
  check(!text.includes(`hr-${suffix}`) && !text.includes('Corporate check guest'), 'it carries neither the billing email nor the guest\'s name')
  const labels = s.json.lines.map(l => l.label)
  check(labels.length === 3 && labels.every(l => text.includes(l.slice(0, 38))), `it lists each stop (${labels.join(', ')})`)
  check(text.includes('Pay by mobile money or card at:') && text.includes('token='), 'the owner\'s copy carries the pay link')
  r = await member('GET', `${B}/invoices/${first}`)
  check(r.status === 200 && !pdfText(r).includes('token='), `a member downloads it without the pay link (got ${r.status})`)
  let v = await admin('GET', `/api/bookings/${t.code}?token=${encodeURIComponent(t.token)}`)
  check(v.json?.invoice === first, `the guest's page offers ${first} (${v.json?.invoice})`)
  r = await anon('GET', `/api/bookings/${t.code}/invoice?token=${encodeURIComponent(t.token)}`)
  check(r.status === 200 && pdfText(r).includes(`Invoice ${first}`), `the company downloads it with the booking's token (got ${r.status})`)
  r = await anon('GET', `/api/bookings/${t.code}/invoice?token=nope`)
  check(r.status === 404, `a wrong token is 404 (got ${r.status})`)

  console.log('== the booking changes: a new invoice voids the old one')
  r = await admin('POST', `${B}/bookings/${t.code}/quote`, { lines: atCard.map((l, i) => i === 0 ? { ...l, amountPesewas: l.amountPesewas + 20000, reason: 'Bigger coach' } : l), validUntil: inDays(7) })
  check(r.status === 200, `quoted again with a bigger coach (got ${r.status})`)
  // The invoice in force no longer says the total: it can't be emailed until it's issued again (#584, D255)
  await db.query(`UPDATE invoice SET last_sent_at = null WHERE number = $1`, [first])
  r = await admin('POST', `${B}/invoices/${first}/send`, { confirm: true })
  s = await admin('GET', `${B}/bookings/${t.code}`)
  check(r.status === 409 && /Issue it again first/.test(r.text) && s.json.invoices.find(i => i.number === first)?.emailable === false, `an invoice that no longer says the total isn't emailed, and the card offers no Email it (got ${r.status})`)
  r = await admin('POST', `${B}/bookings/${t.code}/invoices`, { po: 'PO 2027/114' })
  const second = r.json?.number
  check(r.status === 200 && r.json.replaced === first && Number(second.split('-')[2]) === Number(first.split('-')[2]) + 1 && r.json.totalPesewas === total + 20000, `${second} replaces ${first}, the next number (got ${r.status} ${second})`)
  s = await admin('GET', `${B}/bookings/${t.code}`)
  const old = s.json.invoices.find(i => i.number === first)
  check(old?.status === 'void' && old.replacedBy === second && s.json.invoices.filter(i => i.status === 'issued').length === 1, `${first} is void and names ${second}`)
  r = await admin('GET', `${B}/invoices/${first}`)
  check(pdfText(r).includes('VOID') && pdfText(r).includes(`Replaced by ${second}`), 'the void one still downloads, marked VOID')

  console.log('== paying makes it part paid')
  await payNow(t)
  s = await admin('GET', `${B}/bookings/${t.code}`)
  const now = s.json.invoices.find(i => i.number === second)
  check(s.json.status === 'confirmed' && now?.paid?.state === 'part' && now.paid.leftPesewas === total + 20000 - s.json.depositPesewas, `deposit paid: ${second} is part paid, ${now?.paid?.leftPesewas} left (${now?.paid?.state})`)

  console.log('== voiding')
  r = await admin('POST', `${B}/invoices/${second}/void`, { reason: '' })
  check(r.status === 400, `a void needs a reason (got ${r.status})`)
  r = await admin('POST', `${B}/invoices/${second}/void`, { reason: 'Company asked for a new PO' })
  check(r.status === 200, `voided with a reason (got ${r.status})`)
  r = await admin('POST', `${B}/invoices/${second}/void`, { reason: 'Again' })
  check(r.status === 409, `voiding twice is refused (got ${r.status})`)
  v = await admin('GET', `/api/bookings/${t.code}?token=${encodeURIComponent(t.token)}`)
  r = await anon('GET', `/api/bookings/${t.code}/invoice?token=${encodeURIComponent(t.token)}`)
  check(v.json?.invoice === null && r.status === 404, `the guest's page offers none and the link is 404 (got ${v.json?.invoice}, ${r.status})`)
  console.log('== an ended booking: nothing more due, no pay link')
  r = await admin('POST', `${B}/bookings/${t.code}/invoices`, { po: 'PO 2027/115' })
  const third = r.json?.number
  await db.query(`UPDATE booking SET status = 'cancelled', cancel_reason = 'guest', cancelled_at = now() WHERE code = $1`, [t.code])
  r = await admin('GET', `${B}/invoices/${third}`)
  s = await admin('GET', `${B}/bookings/${t.code}`)
  check(pdfText(r).includes('This booking has ended') && !pdfText(r).includes('Pay by mobile money') && s.json.invoices.find(i => i.number === third)?.paid?.state === 'ended', `${third} on a cancelled booking: "has ended", no pay link, nothing left (${s.json.invoices.find(i => i.number === third)?.paid?.state})`)
  const history = (await db.query(`SELECT action FROM audit_log WHERE target_type = 'booking' AND target_id = $1 ORDER BY created_at`, [t.code])).rows.map(x => x.action)
  check(['booking.company_set', 'invoice.issued', 'invoice.voided'].every(a => history.includes(a)), `the history has the company and each invoice (${history.filter(a => /company|invoice/.test(a)).join(', ')})`)
}
catch (err) {
  check(false, `crashed: ${err.stack ?? err}`)
}
finally {
  const ids = [...codes]
  if (ids.length) {
    await db.query(`DELETE FROM invoice WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM receipt WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM money_attention WHERE booking_code = ANY($1)`, [ids])
    await db.query(`DELETE FROM payment_refund WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM hold WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking_line WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking_payer WHERE booking_id IN (SELECT id FROM booking WHERE code = ANY($1))`, [ids])
    await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [ids])
  }
  for (const a of accountIds) {
    await db.query(`DELETE FROM rate_card_price WHERE rate_card_id IN (SELECT id FROM rate_card WHERE account_id = $1)`, [a])
    await db.query(`DELETE FROM rate_card WHERE account_id = $1`, [a])
    await db.query(`DELETE FROM setting_change WHERE key = $1`, [`company.prices@${a}`])
    await db.query(`DELETE FROM corporate_account WHERE id = $1`, [a])
  }
  if (hiddenId) await db.query(`DELETE FROM product WHERE id = $1`, [hiddenId])
  if (eventKeys.length) await db.query(`DELETE FROM payment_event WHERE event_key = ANY($1)`, [eventKeys])
  for (const id of userIds) {
    await db.query(`DELETE FROM member WHERE user_id = $1`, [id])
    await db.query(`DELETE FROM session WHERE user_id = $1`, [id]).catch(() => {})
    await db.query(`DELETE FROM "user" WHERE id = $1`, [id]).catch(() => {})
  }
  await db.end()
  paystack.close()
}
if (failures.length) {
  console.error(`${failures.length} corporate check(s) failed`)
  process.exit(1)
}
console.log('All company and invoice checks passed')
