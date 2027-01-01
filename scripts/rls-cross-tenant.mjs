#!/usr/bin/env node
/**
 * Cross-tenant check for every tenant-owned table (issues #22 and #74).
 *
 * Builds two hosts (A, B) and one partner (P, supplying A only) inside one
 * transaction, then reads every catalogue table as each member through the
 * `authenticated` role, the way the RLS client does. Also proves the
 * database refuses rows that mix organisations. Everything is rolled back,
 * so it leaves no data behind.
 *
 * Usage: NUXT_DATABASE_URL=postgres://… node scripts/rls-cross-tenant.mjs
 * Runs in CI (smoke.yml) against a throwaway database. Refuses to run when
 * NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const url = process.env.NUXT_DATABASE_URL
if (!url) {
  console.error('NUXT_DATABASE_URL is not set')
  process.exit(2)
}

const client = new pg.Client({ connectionString: url })
const failures = []
const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) failures.push(label)
}

const id = () => randomUUID()
const A = id(), B = id(), P = id()
const uA = id(), uB = id(), uP = id(), uNone = id()
const partnershipAP = id()
const prodAOwn = id(), prodAP = id(), prodB = id()

/** Count rows of `table` visible to `userId` through RLS (null = signed out) */
async function visible(table, userId) {
  await client.query('SAVEPOINT look')
  try {
    if (userId) {
      await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId])
      await client.query('SET LOCAL ROLE authenticated')
    } else {
      await client.query(`SELECT set_config('request.jwt.claim.sub', '', true)`)
      await client.query('SET LOCAL ROLE anon')
    }
    const { rows } = await client.query(`SELECT count(*)::int AS n FROM "${table}"`)
    return rows[0].n
  } catch (e) {
    return `error: ${e.message}`
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT look')
  }
}

/** True if the statement is refused by the database */
async function refused(sql, params) {
  await client.query('SAVEPOINT bad')
  try {
    await client.query(sql, params)
    return false
  } catch {
    return true
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT bad')
  }
}

await client.connect()
await client.query('BEGIN')
try {
  // Fixture
  for (const [org, name, host, partner] of [[A, 'Host A', true, false], [B, 'Host B', true, false], [P, 'Partner P', false, true]]) {
    await client.query(
      `INSERT INTO organization (id, name, slug, is_host, is_partner) VALUES ($1, $2, $3, $4, $5)`,
      [org, name, `rls-${org.slice(0, 8)}`, host, partner]
    )
  }
  for (const [u, org] of [[uA, A], [uB, B], [uP, P], [uNone, null]]) {
    await client.query(`INSERT INTO "user" (id, name, email) VALUES ($1, 'RLS check', $2)`, [u, `rls-${u}@example.invalid`])
    if (org) await client.query(`INSERT INTO member (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'owner')`, [id(), org, u])
  }
  await client.query(`INSERT INTO partnership (id, host_organization_id, partner_organization_id) VALUES ($1, $2, $3)`, [partnershipAP, A, P])
  await client.query(`INSERT INTO partner_profile (id, organization_id, partner_type) VALUES ($1, $2, 'cruise')`, [id(), P])
  const product = (pid, org, supplier, partnership, slug) => client.query(
    `INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis)
     VALUES ($1, $2, $3, $4, $5, 'experience', $5, 'per_person')`,
    [pid, org, supplier, partnership, slug]
  )
  await product(prodAOwn, A, A, null, 'a-own')
  await product(prodAP, A, P, partnershipAP, 'a-from-p')
  await product(prodB, B, B, null, 'b-own')
  const slotOf = {}
  for (const [pid, org] of [[prodAOwn, A], [prodAP, A], [prodB, B]]) {
    await client.query(
      `INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
       VALUES ($1, $2, $3, '{6}', '{09:00}', 10, current_date)`,
      [id(), org, pid]
    )
    await client.query(
      `INSERT INTO schedule_exception (id, organization_id, product_id, on_date) VALUES ($1, $2, $3, current_date)`,
      [id(), org, pid]
    )
    slotOf[pid] = id()
    await client.query(
      `INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity) VALUES ($1, $2, $3, current_date, '09:00', 10)`,
      [slotOf[pid], org, pid]
    )
    await client.query(
      `INSERT INTO product_save_day (id, organization_id, product_id, on_date, saves) VALUES ($1, $2, $3, current_date, 1)`,
      [id(), org, pid]
    )
    // A treasure trail (#128, D306): the host's and the supplying partner's members read it, drafts included
    await client.query(`INSERT INTO trail (id, organization_id, product_id, draft) VALUES ($1, $2, $3, '{}')`, [id(), org, pid])
  }
  // Organisation tables (#74): an invitation from A, P's request to become a
  // host, a file and an audit row of A's owner
  const invitee = id()
  await client.query(`INSERT INTO "user" (id, name, email) VALUES ($1, 'RLS invitee', $2)`, [invitee, `rls-${invitee}@example.invalid`])
  const invA = id()
  await client.query(
    `INSERT INTO invitation (id, organization_id, email, inviter_id, expires_at) VALUES ($1, $2, $3, $4, now() + interval '1 day')`,
    [invA, A, `rls-${invitee}@example.invalid`, uA]
  )
  await client.query(`INSERT INTO org_kind_request (id, organization_id, requested_kind, requested_by) VALUES ($1, $2, 'host', $3)`, [id(), P, uP])
  await client.query(
    `INSERT INTO file (id, original_name, file_name, mime_type, file_type, size, path, storage_provider, uploaded_by)
     VALUES ($1, 'a.pdf', 'a.pdf', 'application/pdf', 'document', 1, 'rls/a.pdf', 'local', $2)`,
    [id(), uA]
  )
  // Organisation stores (#267): B's and P's files are read through membership. One in B's store
  // was uploaded by A's member (as if they had left B): uploading it gives no read
  for (const [org, by] of [[B, null], [P, null], [B, uA]]) {
    await client.query(
      `INSERT INTO file (id, organization_id, original_name, file_name, mime_type, file_type, size, path, storage_provider, uploaded_by)
       VALUES ($1, $2, 'licence.pdf', 'l.pdf', 'application/pdf', 'application', 1, 'rls/l.pdf', 'local', $3)`,
      [id(), org, by]
    )
  }
  // Partner checks (#136): host A keeps one for P, with a document from A's own store
  const fileA = id()
  await client.query(`INSERT INTO file (id, organization_id, original_name, file_name, mime_type, file_type, size, path, storage_provider)
    VALUES ($1, $2, 'gta.pdf', 'g.pdf', 'application/pdf', 'application', 1, 'rls/g.pdf', 'local')`, [fileA, A])
  await client.query(`INSERT INTO partner_check (id, organization_id, partnership_id, partner_organization_id, kind, checked_on, expires_on, file_id)
    VALUES ($1, $2, $3, $4, 'gta_licence', current_date, current_date + 365, $5)`, [id(), A, partnershipAP, P, fileA])
  const fileB = id()
  await client.query(`INSERT INTO file (id, organization_id, original_name, file_name, mime_type, file_type, size, path, storage_provider)
    VALUES ($1, $2, 'b.pdf', 'b.pdf', 'application/pdf', 'application', 1, 'rls/b.pdf', 'local')`, [fileB, B])
  await client.query(`INSERT INTO audit_log (user_id, category, action, created_at) VALUES ($1, 'rls', 'check', now())`, [uA])

  // Bookings (#35): A's booking has its own stop and one P supplies; B has its own
  const bookingA = id()
  const bookingB = id()
  for (const [bid, org, code] of [[bookingA, A, 'RLSA-AAAAAA'], [bookingB, B, 'RLSB-BBBBBB']]) {
    await client.query(
      `INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, contact_name, contact_phone, terms_accepted_at)
       VALUES ($1, $2, $3, $4, 'x', 'rls', 'requested', current_date, 2, 'RLS guest', '+233200000000', now())`,
      [bid, org, code, id()]
    )
  }
  // Payers, payments and refunds (#104)
  for (const [bid, org, code] of [[bookingA, A, 'RLSA-AAAAAA'], [bookingB, B, 'RLSB-BBBBBB']]) {
    const payer = id()
    const pay = id()
    await client.query(`INSERT INTO booking_payer (id, organization_id, booking_id, number, is_organiser) VALUES ($1, $2, $3, 1, true)`, [payer, org, bid])
    await client.query(
      `INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paystack_transaction_id)
       VALUES ($1, $2, $3, $4, 'full', 1, $5, 1000, 'success', 1)`,
      [pay, org, bid, payer, `${code}-1`]
    )
    await client.query(`INSERT INTO payment_refund (id, organization_id, booking_id, payment_id, amount_pesewas, reason) VALUES ($1, $2, $3, $4, 100, 'admin')`, [id(), org, bid, pay])
    // Staff notes (#379)
    await client.query(`INSERT INTO booking_note (id, organization_id, booking_id, author_id, body) VALUES ($1, $2, $3, $4, 'RLS note')`, [id(), org, bid, org === A ? uA : uB])
    // Split payers' reminders (#102)
    await client.query(`INSERT INTO payer_reminder (id, organization_id, booking_id, payer_id, round, channel, status) VALUES ($1, $2, $3, $4, 'start', 'sms', 'sent')`, [id(), org, bid, payer])
    // Receipts (#41)
    await client.query(`INSERT INTO receipt (id, organization_id, booking_id, kind, subject_id, status) VALUES ($1, $2, $3, 'payment', $4, 'sent')`, [id(), org, bid, pay])
    await client.query(`INSERT INTO message_log (id, organization_id, booking_id, audience, kind, subject, channel) VALUES ($1, $2, $3, 'guest', 'payment_receipt', $4, 'whatsapp')`, [id(), org, bid, code])
    await client.query(`INSERT INTO whatsapp_chat (id, organization_id, contact, contact_hash) VALUES ($1, $2, '+233200000001', $3)`, [id(), org, `rls-${code}`])
    // Today items that turned red (#397)
    await client.query(`INSERT INTO late_alert (id, organization_id, item_key, kind, booking_code, what, due) VALUES ($1, $2, $3, 'quote_request', $4, 'x', '2026-01-01')`, [id(), org, `quote_request:${code}`, code])
    // A partner check's reminders (#518)
    await client.query(`INSERT INTO check_reminder (id, organization_id, item_key, stage, partner_organization_id, kind, expires_on) VALUES ($1, $2, $3, 'warn', $4, 'insurance', '2026-01-31')`, [id(), org, `warn:${P}:insurance:${code}`, P])
    // Channel calendars (#65): the server's alone, because a channel's link opens its calendar to anyone
    const feed = id()
    const stay = org === A ? prodAOwn : prodB
    await client.query(`INSERT INTO channel_feed (id, organization_id, product_id, channel, name, import_url) VALUES ($1, $2, $3, 'airbnb', 'Airbnb', $4)`, [feed, org, stay, `https://www.airbnb.com/calendar/ical/${code}.ics`])
    await client.query(`INSERT INTO channel_night (feed_id, on_date, organization_id, kind, event_on) VALUES ($1, current_date, $2, 'booking', current_date)`, [feed, org])
    await client.query(`INSERT INTO channel_served (feed_id, on_date, organization_id, first_served_at) VALUES ($1, current_date, $2, now())`, [feed, org])
    await client.query(`INSERT INTO stay_clash (id, organization_id, product_id, on_date, parties) VALUES ($1, $2, $3, current_date, '[]')`, [id(), org, stay])
    // Push reminders (#246): the phone's subscription is the server's alone; the host sees which reminders went
    await client.query(`INSERT INTO push_subscription (id, organization_id, booking_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4, 'k', 'a')`, [id(), org, bid, `https://fcm.googleapis.com/fcm/send/${code}`])
    await client.query(`INSERT INTO push_reminder (id, organization_id, booking_id, kind, due_on, status) VALUES ($1, $2, $3, 'trip', '2026-01-01', 'sent')`, [id(), org, bid])    // Share my trip (#132): the link's hash is the server's alone
    await client.query(`INSERT INTO trip_share (id, organization_id, booking_id, token_hash, ends_at) VALUES ($1, $2, $3, $4, now() + interval '1 day')`, [id(), org, bid, `rls-${code}`])
  }
  const lineOf = {}
  for (const [bid, org, pid, supplier, n] of [[bookingA, A, prodAOwn, A, 0], [bookingA, A, prodAP, P, 1], [bookingB, B, prodB, B, 0]]) {
    const lineId = id()
    lineOf[pid] = lineId
    await client.query(
      `INSERT INTO booking_line (id, organization_id, booking_id, product_id, supplier_organization_id, product_slug, label, booking_mode, sort_order, on_date, status)
       VALUES ($1, $2, $3, $4, $5, 'x', 'x', 'instant', $6, current_date, 'held')`,
      [lineId, org, bid, pid, supplier, n]
    )
    await client.query(
      `INSERT INTO hold (id, organization_id, booking_id, booking_line_id, slot_id, quantity, expires_at) VALUES ($1, $2, $3, $4, $5, 2, now() + interval '15 minutes')`,
      [id(), org, bid, lineId, slotOf[pid]]
    )
  }

  // Weather changes (#590, D261): one per host, on its own booking's stop; the partner never reads them
  for (const [bid, org, pid] of [[bookingA, A, prodAP], [bookingB, B, prodB]]) {
    await client.query(
      `INSERT INTO weather_change (id, organization_id, booking_id, line_id, kind, from_date, from_time, to_date, to_time, to_day, quantity, added_pesewas, difference_pesewas, total_before_pesewas, total_after_pesewas, priced, suppliers)
       VALUES ($1, $2, $3, $4, 'next_day', current_date, '10:00', current_date + 1, '10:00', 1, 2, 0, 0, 1000, 1000, '{}', '[]')`,
      [id(), org, bid, lineOf[pid]]
    )
  }

  // Ratings from guests (#742, D334): each host's own; never the partner whose stop it was
  for (const [bid, org, pid] of [[bookingA, A, prodAP], [bookingB, B, prodB]]) await client.query(`INSERT INTO trip_rating (id, organization_id, booking_id, product_id, stars, words, words_state) VALUES ($1, $2, $3, $4, 5, 'RLS check', 'waiting')`, [id(), org, bid, pid])
  for (const [bid, org] of [[bookingA, A], [bookingB, B]]) await client.query(`INSERT INTO review_reply (id, organization_id, booking_id, covers, message) VALUES ($1, $2, $3, '[]', 'RLS check')`, [id(), org, bid])

  // Where each host is paid (#730, D328)
  for (const org of [A, B]) await client.query(`INSERT INTO host_payout_account (id, organization_id, recipient_ref, hint, changed_at, usable_from) VALUES ($1, $2, 'RCP_RLS', 'MTN ••• 000', now(), now()) ON CONFLICT DO NOTHING`, [id(), org])

  // In-stay ordering (#66, D309 to D311): a card, an order, its item and a tap each; host_push is the server's only
  for (const [bid, org, pid, code] of [[bookingA, A, prodAP, 'RLSRLSRLSRLA'], [bookingB, B, prodB, 'RLSRLSRLSRLB']]) {
    const [unit, order, item] = [id(), id(), id()]
    await client.query(`INSERT INTO stay_unit (id, organization_id, product_id, label, code) VALUES ($1, $2, $3, 'F2', $4)`, [unit, org, pid, code])
    await client.query(`INSERT INTO stay_order (id, organization_id, booking_id, unit_id, idempotency_key, request_hash, total_pesewas, hold_until) VALUES ($1, $2, $3, $4, $5, 'x', 1000, now())`, [order, org, bid, unit, id()])
    await client.query(`INSERT INTO stay_order_item (id, organization_id, order_id, booking_id, product_id, supplier_organization_id, product_slug, label, price_basis, on_date, people, units, unit_label, unit_price_pesewas, amount_pesewas) VALUES ($1, $2, $3, $4, $5, $2, 'x', 'X', 'group', current_date, 1, 1, 'order', 1000, 1000)`, [item, org, order, bid, pid])
    await client.query(`INSERT INTO stay_tap (id, organization_id, booking_id, item_id, kind, tapped_at, result) VALUES ($1, $2, $3, $4, 'seen', now(), 'applied')`, [id(), org, bid, item])
  }

  // Payouts (#46): each host owes P one, with one stop on it
  for (const [org, pid, code] of [[A, prodAP, 'PO-RLS-A'], [B, prodB, 'PO-RLS-B']]) {
    const po = id()
    await client.query(`INSERT INTO payout (id, organization_id, partner_organization_id, code, week_of, amount_pesewas) VALUES ($1, $2, $3, $4, current_date, 500)`, [po, org, P, `${code}-${po.slice(0, 8)}`])
    await client.query(
      `INSERT INTO payout_item (id, organization_id, payout_id, booking_line_id, kind, booking_code, label, on_date, units, unit_net_pesewas, amount_pesewas)
       VALUES ($1, $2, $3, $4, 'delivered', 'X', 'x', current_date, 1, 500, 500)`,
      [id(), org, po, lineOf[pid]]
    )
    // Its share at checkout, counted on that payout (#67, D290)
    const pay = (await client.query(`SELECT id FROM payment WHERE organization_id = $1 LIMIT 1`, [org])).rows[0]?.id
    const share = id()
    await client.query(`INSERT INTO payment_split (id, organization_id, payment_id, booking_line_id, partner_organization_id, subaccount_ref, amount_pesewas, status) VALUES ($1, $2, $3, $4, $5, 'ACCT_RLS', 100, 'settled')`, [share, org, pay, lineOf[pid], P])
    await client.query(`INSERT INTO payout_credit (id, organization_id, payout_id, payment_split_id, amount_pesewas) VALUES ($1, $2, $3, $4, 100)`, [id(), org, po, share])
  }

  // A month's subscription each host owes, taken off a payout (#731, D329)
  for (const org of [A, B]) {
    const charge = id()
    await client.query(`INSERT INTO host_charge (id, organization_id, month, amount_pesewas) VALUES ($1, $2, '2027-01-01', 1000)`, [charge, org])
    const { rows: [po] } = await client.query(`SELECT id FROM payout WHERE organization_id = $1 LIMIT 1`, [org])
    await client.query(`INSERT INTO host_charge_take (id, organization_id, payout_id, host_charge_id, amount_pesewas) VALUES ($1, $2, $3, $4, 1000)`, [id(), org, po.id, charge])
  }

  // The trip on the day (#132): each host's taps and contact views; never the partner through RLS (the server reads for it)
  for (const [org, pid, bid] of [[A, prodAP, bookingA], [B, prodB, bookingB]]) {
    await client.query(`INSERT INTO trip_event (id, organization_id, booking_id, booking_line_id, kind, source) VALUES ($1, $2, $3, $4, 'boarding', 'partner')`, [id(), org, bid, lineOf[pid]])
    await client.query(`INSERT INTO trip_contact_view (id, organization_id, booking_line_id, partner_organization_id) VALUES ($1, $2, $3, $4)`, [id(), org, lineOf[pid], P])
  }

  // Companies, their rate cards and invoices (#63, D223, D224): each host's own; never the partner
  for (const [org, pid, bid, n] of [[A, prodAOwn, bookingA, 1], [B, prodB, bookingB, 2]]) {
    const acct = id()
    const card = id()
    await client.query(`INSERT INTO corporate_account (id, organization_id, name) VALUES ($1, $2, 'RLS company')`, [acct, org])
    await client.query(`INSERT INTO rate_card (id, organization_id, account_id, valid_from, valid_to) VALUES ($1, $2, $3, current_date, current_date + 30)`, [card, org, acct])
    await client.query(`INSERT INTO rate_card_price (id, organization_id, rate_card_id, product_id, unit_price_pesewas) VALUES ($1, $2, $3, $4, 1000)`, [id(), org, card, pid])
    await client.query(`INSERT INTO invoice (id, organization_id, booking_id, account_id, year, seq, number, content, total_pesewas) VALUES ($1, $2, $3, $4, 1999, $5, $6, '{}', 1000)`, [id(), org, bid, acct, n, `INV-1999-${String(n).padStart(4, '0')}`])
    // A bank transfer on credit (#583, D254): each host's own
    await client.query(`INSERT INTO bank_transfer (id, organization_id, booking_id, amount_pesewas, received_on, bank_reference) VALUES ($1, $2, $3, 1000, current_date, 'RLS-REF')`, [id(), org, bid])
    // A company's booking link (#585, D256): each host's own
    await client.query(`INSERT INTO company_link (id, organization_id, account_id, token_hash, expires_on) VALUES ($1, $2, $3, $4, current_date + 30)`, [id(), org, acct, `rls-${id()}`])
    // Taps on Plan it with your group (#320, D293): each host's own
    await client.query(`INSERT INTO group_share_tap (id, organization_id, on_date, theme_slug, count) VALUES ($1, $2, current_date, 'rls-check', 1)`, [id(), org])
  }

  // The host brand add-on and its invoices (#142, D304): each host's own; never the partner
  for (const [org, n] of [[A, 1], [B, 2]]) {
    await client.query(`INSERT INTO host_brand (organization_id, accent, accent_ink, heading_font, radius) VALUES ($1, '#000000', '#FFFFFF', 'Outfit', '0rem')`, [org])
    await client.query(`INSERT INTO brand_invoice (id, organization_id, year, seq, number, content, total_pesewas) VALUES ($1, $2, 1999, $3, $4, '{}', 1000)`, [id(), org, n, `BRD-1999-${String(n).padStart(4, '0')}`])
  }

  // A business's own application (#68, D291): its members only
  for (const org of [A, B]) await client.query(`INSERT INTO org_application (id, organization_id, about) VALUES ($1, $2, 'RLS check')`, [id(), org])
  // The rules' measures (#1087): only the server reads them
  for (const org of [A, B]) await client.query(`INSERT INTO rule_measure (id, organization_id, measure, day, unit, value) VALUES ($1, $2, 'kept_share_30d', '1999-01-01', 'bp', 1)`, [id(), org])
  // What the rules asked or did (#1089, D449): 82Brands' own, whoever's id a row carried: only the server reads it
  for (const org of [A, B]) await client.query(`INSERT INTO rule_run (id, organization_id, playbook, rule_id, level, action, status, crossed, title, will) VALUES ($1, $2, 'rls-check', 'R5', 1, 'raise_flag', 'open', '[]', 'RLS check', 'x')`, [id(), org])
  // Who was written to about coming back (#1099, D510): only the server reads it
  for (const org of [A, B]) await client.query(`INSERT INTO come_back (id, organization_id, rule, person_hash, due_on) VALUES ($1, $2, 'rls_check', encode(sha256($3::bytea), 'hex'), '1999-01-01')`, [id(), org, org])
  for (const org of [A, B]) await client.query(`INSERT INTO approval (id, organization_id, kind, input, title, will, why, seal, source, expires_at) VALUES ($1, $2, 'refund', '{}', 'RLS check', 'x', '[]', repeat('0', 64), 'person', now())`, [id(), org])
  // Who is on duty, who was called and who drives (#1112): numbers of 82Brands' people and of drivers, so only the server reads them
  for (const org of [A, B]) {
    await client.query(`INSERT INTO duty_person (id, organization_id, name, phone, position) VALUES ($1, $2, 'RLS check', '+233200000000', 1)`, [id(), org])
    await client.query(`INSERT INTO duty_day (id, organization_id, on_date, people) VALUES ($1, $2, '1999-01-01', '["x"]')`, [id(), org])
    await client.query(`INSERT INTO duty_call (id, organization_id, kind, subject, title, what, people, wait_minutes, rounds) VALUES ($1, $2, 'incident', $3, 'RLS check', 'x', '[]', 10, 3)`, [id(), org, `incident:${id()}`])
    await client.query(`INSERT INTO runbook_version (id, organization_id, kind, version, content, reason) VALUES ($1, $2, 'weather', 1, '{}', 'RLS check')`, [id(), org])
  }
  // Scouts' reports and days out (#1108): where they were and what they wrote, read by the server alone
  for (const org of [A, B]) {
    await client.query(`INSERT INTO field_report (id, organization_id, kind, urgency, note, said_at, due_at) VALUES ($1, $2, 'safety', 'now', 'RLS check', now(), now())`, [id(), org])
    await client.query(`INSERT INTO field_check_in (id, organization_id, going, phone, in_at, back_by) VALUES ($1, $2, 'RLS check', '+233200000000', now(), now())`, [id(), org])
  }
  await client.query(`INSERT INTO rule_entry (id, organization_id, kind, day, line, amount_pesewas, how) VALUES ($1, $2, 'cost', '2020-01-01', 'tools', 1, 'typed')`, [id(), A])
  // What ads sell and cost (#1097): 82Brands' own, and only the server reads them
  for (const org of [A, B]) {
    const c = id()
    await client.query(`INSERT INTO ad_campaign (id, organization_id, channel, campaign, ratings, ratings_needed, started_on) VALUES ($1, $2, 'rls-check', 'rls-check', 5, 5, '2020-01-01')`, [c, org])
    await client.query(`INSERT INTO ad_spend (id, organization_id, campaign_id, day, amount_pesewas, micros, currency) VALUES ($1, $2, $3, '2020-01-01', 1, 1, 'GHS')`, [id(), org, c])
  }
  // The risk register and its papers (#1125): 82Brands' own, and only the server reads them
  for (const org of [A, B]) {
    const [r, o] = [id(), id()]
    await client.query(`INSERT INTO risk (id, organization_id, name, category, likelihood, impact, mitigations, reviewed_on) VALUES ($1, $2, 'RLS check', 'money', 1, 1, 'None', '2020-01-01')`, [r, org])
    await client.query(`INSERT INTO risk_obligation (id, organization_id, name, kind) VALUES ($1, $2, 'RLS check', 'other')`, [o, org])
    await client.query(`INSERT INTO risk_change (id, organization_id, risk_id, what) VALUES ($1, $2, $3, 'added')`, [id(), org, r])
    await client.query(`INSERT INTO risk_task (id, organization_id, obligation_id, days) VALUES ($1, $2, $3, 1)`, [id(), org, o])
  }
  // The corrective actions (#1126, D478): 82Brands' own, and only the server reads them
  for (const org of [A, B]) {
    const a = id()
    await client.query(`INSERT INTO corrective_action (id, organization_id, number, kind, title) VALUES ($1, $2, 999999, 'rule', 'RLS check')`, [a, org])
    await client.query(`INSERT INTO corrective_action_event (id, organization_id, action_id, round, what) VALUES ($1, $2, $3, 1, 'opened')`, [id(), org, a])
    await client.query(`INSERT INTO corrective_review (id, organization_id, cause, records) VALUES ($1, $2, 'partner', 3)`, [id(), org])
    await client.query(`INSERT INTO corrective_rule_day (id, organization_id, rule_id, day, state) VALUES ($1, $2, 'R5', '1999-01-01', 'red')`, [id(), org])
    await client.query('INSERT INTO corrective_look (organization_id) VALUES ($1)', [org])
  }
  // A tour organiser's page (#892): only the server reads it
  for (const org of [A, B]) await client.query(`INSERT INTO organiser_profile (organization_id, line) VALUES ($1, 'RLS check')`, [org])
  // The pipeline (#1095, D439): 82Brands' own, whoever's id a row carried: only the server reads it
  for (const org of [A, B]) {
    const lead = id()
    await client.query(`INSERT INTO pipeline_lead (id, organization_id, kind, name) VALUES ($1, $2, 'company', 'RLS check')`, [lead, org])
    await client.query(`INSERT INTO pipeline_quote (id, organization_id, lead_id, booking_id, asked_at) SELECT $1, $2, $3, b.id, now() FROM booking b WHERE b.organization_id = $2 LIMIT 1`, [id(), org, lead])
    // …and its Sales desk's cards, drafts and batches (#1096, D471)
    await client.query(`INSERT INTO sales_card (id, organization_id, lead_id, facts) VALUES ($1, $2, $3, '[]')`, [id(), org, lead])
    await client.query(`INSERT INTO sales_draft (id, organization_id, lead_id, kind, about) VALUES ($1, $2, $3, 'approach', 'approach')`, [id(), org, lead])
    await client.query(`INSERT INTO sales_batch (organization_id, week, quotes_out, quotes_wanted, lead_ids) VALUES ($1, '2027-01-04', 0, 1, '[]')`, [org])
    // …and the content queue (#1101, D512): a launch kit, which needs no album
    await client.query(`INSERT INTO content_item (id, organization_id, kind, partner_organization_id, product_id, photo_id, made, status) SELECT $1, $2, 'kit', p.supplier_organization_id, p.id, $1, 'camera', 'off' FROM product p LIMIT 1`, [id(), org])
  }

  // A partner's listings (#138, D292): both for the partner, only the sent one for the host
  // …and the photos uploaded to each (#744, D324): the same
  for (const status of ['draft', 'submitted']) {
    const listing = id()
    await client.query(`INSERT INTO partner_listing (id, organization_id, partner_organization_id, partnership_id, kind, status, details, rate_basis) VALUES ($1, $2, $3, $4, 'new', $5, '{}', 'net_rate')`, [listing, A, P, partnershipAP, status])
    await client.query(`INSERT INTO product_photo (id, organization_id, partner_organization_id, listing_id) VALUES ($1, $2, $3, $4)`, [id(), A, P, listing])
  }

  // Gates (#1307, D484): each business its own, A's product one of its own, and a guest's on A's line
  for (const org of [A, B, P]) await client.query(`INSERT INTO gate (id, organization_id, kind, lat, lng) VALUES ($1, $2, 'business', 6.2, 0.1)`, [id(), org])
  await client.query(`INSERT INTO gate (id, organization_id, kind, product_id, lat, lng) VALUES ($1, $2, 'product', $3, 6.2, 0.1)`, [id(), A, prodAP])
  await client.query(`INSERT INTO gate (id, organization_id, kind, booking_line_id, lat, lng) SELECT $1, $2, 'guest', id, 5.6, -0.1 FROM booking_line WHERE organization_id = $2 LIMIT 1`, [id(), A])
  await client.query(`INSERT INTO gate_ask (id, organization_id, product_id, token_hash, ends_at) VALUES ($1, $2, $3, 'rls-check', now() + interval '1 day')`, [id(), A, prodAP])

  // Cars for hire (#1118, D527): each owner its own cars and their papers; a host never its partner's, whose plates are in them
  const carOf = {}
  for (const org of [A, B, P]) {
    const [car, doc] = [id(), id()]
    carOf[org] = car
    await client.query(`INSERT INTO file (id, organization_id, original_name, file_name, mime_type, file_type, size, path, storage_provider) VALUES ($1, $2, 'car.pdf', 'c.pdf', 'application/pdf', 'application', 1, 'rls/c.pdf', 'local')`, [doc, org])
    await client.query(`INSERT INTO vehicle (id, organization_id, type, seats, make, model, year, colour, plate, plate_key) VALUES ($1, $2, 'car', 4, 'RLS', 'check', 2020, 'White', 'GT 1-20', 'GT120')`, [car, org])
    await client.query(`INSERT INTO vehicle_paper (id, organization_id, vehicle_id, kind, expires_on, file_id) VALUES ($1, $2, $3, 'insurance', current_date, $4)`, [id(), org, car, doc])
    await client.query(`INSERT INTO ride_terms (organization_id, asked, asked_at) VALUES ($1, '{}', now())`, [org])
  }

  // Scouts (#1102, D441): A's two scouts, each with a prospect; A's owner reads both, its member none
  const uS1 = id(), uS2 = id(), uAdmin = id(), uTwo = id(), uPlain = id()
  for (const [u, role] of [[uS1, 'scout'], [uS2, 'scout'], [uAdmin, 'admin'], [uTwo, 'member,scout'], [uPlain, 'member']]) {
    await client.query(`INSERT INTO "user" (id, name, email) VALUES ($1, 'RLS check', $2)`, [u, `rls-${u}@example.com`])
    await client.query(`INSERT INTO member (id, organization_id, user_id, role) VALUES ($1, $2, $3, $4)`, [id(), A, u, role])
  }
  const area = id()
  await client.query(`INSERT INTO field_area (id, organization_id, name, lat, lng, radius_metres) VALUES ($1, $2, 'RLS check', 6.2, 0.1, 1000), ($3, $2, 'RLS check 2', 6.3, 0.1, 1000)`, [area, A, id()])
  for (const u of [uS1, uS2]) {
    await client.query(`INSERT INTO field_area_scout (area_id, organization_id, user_id) VALUES ($1, $2, $3)`, [area, A, u])
    const prospect = id()
    await client.query(`INSERT INTO field_prospect (id, organization_id, area_id, scout_id, name, category, lat, lng, found_at) VALUES ($1, $2, $3, $4, 'RLS check', 'craft', 6.2, 0.1, now())`, [prospect, A, area, u])
    // A place a scout proved (#1306, D483): guests read it by our server alone
    await client.query(`INSERT INTO our_place (id, organization_id, area_id, use, name, lat, lng, scout_id, proved_at) VALUES ($1, $2, $3, 'see', 'RLS check', 6.2, 0.1, $4, now())`, [id(), A, area, u])
    await client.query(`INSERT INTO field_visit (id, organization_id, prospect_id, scout_id, outcome, visited_at) VALUES ($1, $2, $3, $4, 'met', now())`, [id(), A, prospect, u])
    await client.query(`INSERT INTO field_pack (id, organization_id, prospect_id) VALUES ($1, $2, $3)`, [id(), A, prospect])
    await client.query(`INSERT INTO field_photo (id, organization_id, prospect_id, kind) VALUES ($1, $2, $3, 'licence')`, [id(), A, prospect])
    // Sent, so the database puts it in the queue (#1106, D456); only the server reads that
    await client.query(`UPDATE field_pack SET status = 'submitted', submitted_at = now() WHERE prospect_id = $1`, [prospect])
  }
  // What a scout earned (#1107, D503): the server's alone
  const payee = id()
  await client.query(`INSERT INTO affiliate (id, slug, name, scout_id, active) VALUES ($1, $2, 'RLS check', $3, false)`, [payee, `s-${uS1}`, uS1])
  await client.query(`INSERT INTO scout_pay_line (id, organization_id, affiliate_id, kind, on_date, amount_pesewas) VALUES ($1, $2, $3, 'partner', current_date, 8000)`, [id(), A, payee])
  // Who signed for a partner, and a scout's own number (#1105, D505): the server's alone
  await client.query(`INSERT INTO partner_agreement (id, organization_id, version, body, schedule, seller, party, phone, text_hash, opens_until) VALUES ($1, $2, '1', 'RLS', '[]', 'RLS', 'RLS check', '+233240000001', repeat('a', 64), now())`, [id(), A])
  await client.query(`INSERT INTO scout_phone (user_id, organization_id, phone) VALUES ($1, $2, '+233240000002')`, [uS1, A])
  // The atlas (#1109, D455): an entry for each of those by itself, and one with a contact; only the server reads any
  const atlas = await client.query(`INSERT INTO atlas_entry (id, organization_id, source, name, category, contact_phone) VALUES ($1, $2, 'office', 'RLS check', 'craft', '+233200000000'), ($3, $4, 'office', 'RLS check', 'craft', NULL) RETURNING id`, [id(), A, id(), B])
  check((await client.query(`SELECT count(*)::int AS n FROM field_verify WHERE organization_id = $1 AND stage = 'call'`, [A])).rows[0].n === 2, 'a pack that is sent waits for its call')
  check((await client.query(`SELECT count(*)::int AS n FROM atlas_entry WHERE organization_id = $1`, [A])).rows[0].n >= 3, 'the atlas has an entry for every prospect')
  await client.query(`INSERT INTO atlas_apart (a, b, organization_id) SELECT least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), $3`, [atlas.rows[0].id, atlas.rows[1].id, A])
  // Leads for it (#1111, D499, D500): 82Brands' own
  await client.query(`INSERT INTO atlas_lead_page (id, organization_id, kind, title, url) VALUES ($1, $2, 'register', 'RLS check', 'https://example.com')`, [id(), A])
  await client.query(`INSERT INTO atlas_lead (id, organization_id, side, name, key, why) VALUES ($1, $2, 'guests', 'RLS check', 'rls check', 'x')`, [id(), A])
  await client.query(`INSERT INTO atlas_ask (organization_id, topic, asker, via, month, on_date) VALUES ($1, 'rls check', repeat('a', 64), 'planner', date_trunc('month', current_date), current_date)`, [A])
  await client.query(`INSERT INTO atlas_lead_report (organization_id, month, report) VALUES ($1, '2026-01-01', '{}')`, [A])

  // A spotter's tip and its reward (#1110, D507): only the server reads who sent it
  const [spotter, tip] = [id(), id()]
  await client.query(`INSERT INTO tip_spotter (id, organization_id, contact, contact_hash) VALUES ($1, $2, '+233200000000', $3)`, [spotter, A, `rls-${spotter}`])
  await client.query(`INSERT INTO tip (id, organization_id, spotter_id, message_key, name) VALUES ($1, $2, $3, $4, 'RLS check')`, [tip, A, spotter, `rls-${tip}`])
  await client.query(`INSERT INTO tip_reward (id, organization_id, tip_id, spotter_id, what, amount_pesewas) VALUES ($1, $2, $3, $4, 'new', 2000)`, [id(), A, tip, spotter])

  // The guide (#1128, D516): who asked to be told is for the server alone
  const guide = id()
  await client.query(`INSERT INTO guide_page (id, organization_id, entry_id, title, lead, story) VALUES ($1, $2, $3, 'RLS check', 'x', 'x')`, [guide, A, atlas.rows[0].id])
  await client.query(`INSERT INTO guide_wait (id, organization_id, page_id, phone, consent_at, consent_wording, consent_version) VALUES ($1, $2, $3, '+233200000000', now(), 'x', 'x')`, [id(), A, guide])

  // Open data to begin from (#1306, D482): no organisation's, and nobody's to read
  await client.query(`INSERT INTO starter_place (id, use, what, name, lat, lng) VALUES ('gh_pl_rlscheck0001', 'see', 'Sight', 'RLS check', 6.2, 0.1)`)
  await client.query(`INSERT INTO starter_run (id) VALUES ($1)`, [id()])

  // A hunt by the ticket and its sponsor (#1114): a host's own product, and still not the host's to read
  const [ticketId, sponsorId, sponsoredId] = [id(), id(), id()]
  await client.query(`INSERT INTO hunt_ticket (id, organization_id, product_id, on_date, starts, ends, least, most, decide_at, if_short, rules) VALUES ($1, $2, $3, current_date + 30, '10:00', '12:00', 8, 24, now() + interval '27 days', 'refund', '{}')`, [ticketId, A, prodAOwn])
  await client.query(`INSERT INTO hunt_ticket_booking (id, ticket_id, booking_id, to_do, from_date, paid) SELECT $1, $2, b.id, 'refund', current_date + 30, true FROM booking b WHERE b.organization_id = $3 LIMIT 1`, [id(), ticketId, A])
  await client.query(`INSERT INTO sponsor (id, organization_id, kind, name) VALUES ($1, $2, 'mall', 'RLS check')`, [sponsorId, A])
  await client.query(`INSERT INTO hunt_sponsor (id, organization_id, sponsor_id, ticket_id, title, on_date, places, funds_pesewas) VALUES ($1, $2, $3, $4, 'RLS check', current_date + 30, '["cards"]', 0)`, [sponsoredId, A, sponsorId, ticketId])
  await client.query(`INSERT INTO sponsor_invoice (id, organization_id, hunt_sponsor_id, year, seq, number, content, total_pesewas) VALUES ($1, $2, $3, 1999, 1, 'SPN-1999-0001', '{}', 100)`, [id(), A, sponsoredId])

  const themeId = id()
  await client.query(`INSERT INTO theme (id, slug, name) VALUES ($1, $2, 'RLS check')`, [themeId, `rls-${themeId}`])
  await client.query(
    `INSERT INTO interest_signup (id, theme_id, phone, consent_at) VALUES ($1, $2, '+233200000000', now())`,
    [id(), themeId]
  )

  // Who sees what: [table, A's member, B's member, P's member, no organisation]
  const expected = [
    ['org_application', 1, 1, 0, 0],
    ['rule_measure', 0, 0, 0, 0],
    ['rule_run', 0, 0, 0, 0],
    ['approval', 0, 0, 0, 0],
    ['come_back', 0, 0, 0, 0],
    ['rule_entry', 0, 0, 0, 0],
    ['ad_campaign', 0, 0, 0, 0],
    ['ad_spend', 0, 0, 0, 0],
    ['duty_person', 0, 0, 0, 0],
    ['duty_day', 0, 0, 0, 0],
    ['duty_call', 0, 0, 0, 0],
    ['field_report', 0, 0, 0, 0],
    ['field_check_in', 0, 0, 0, 0],
    ['trip_driver', 0, 0, 0, 0],
    ['ride_car', 0, 0, 0, 0],
    ['runbook_version', 0, 0, 0, 0],
    ['trip_incident', 0, 0, 0, 0],
    ['trip_incident_event', 0, 0, 0, 0],
    ['risk', 0, 0, 0, 0],
    ['risk_obligation', 0, 0, 0, 0],
    ['risk_change', 0, 0, 0, 0],
    ['risk_task', 0, 0, 0, 0],
    ['corrective_action', 0, 0, 0, 0],
    ['corrective_action_event', 0, 0, 0, 0],
    ['corrective_review', 0, 0, 0, 0],
    ['corrective_rule_day', 0, 0, 0, 0],
    ['corrective_look', 0, 0, 0, 0],
    ['organiser_profile', 0, 0, 0, 0],
    ['pipeline_lead', 0, 0, 0, 0],
    ['pipeline_quote', 0, 0, 0, 0],
    ['field_verify', 0, 0, 0, 0],
    ['scout_pay_line', 0, 0, 0, 0],
    ['partner_agreement', 0, 0, 0, 0], ['scout_phone', 0, 0, 0, 0],
    ['sales_card', 0, 0, 0, 0],
    ['sales_draft', 0, 0, 0, 0],
    ['sales_batch', 0, 0, 0, 0],
    ['content_item', 0, 0, 0, 0],
    ['atlas_entry', 0, 0, 0, 0],
    ['atlas_apart', 0, 0, 0, 0],
    ['atlas_category', 0, 0, 0, 0],
    ['tip', 0, 0, 0, 0],
    ['tip_reward', 0, 0, 0, 0],
    ['tip_spotter', 0, 0, 0, 0],
    ['guide_page', 0, 0, 0, 0],
    ['guide_wait', 0, 0, 0, 0],
    ['atlas_lead_page', 0, 0, 0, 0],
    ['atlas_lead', 0, 0, 0, 0],
    ['atlas_ask', 0, 0, 0, 0],
    ['atlas_lead_report', 0, 0, 0, 0],
    ['our_place', 0, 0, 0, 0],
    ['starter_place', 0, 0, 0, 0],
    ['starter_run', 0, 0, 0, 0],
    ['hunt_ticket', 0, 0, 0, 0],
    ['hunt_ticket_booking', 0, 0, 0, 0],
    ['sponsor', 0, 0, 0, 0],
    ['hunt_sponsor', 0, 0, 0, 0],
    ['sponsor_invoice', 0, 0, 0, 0],
    ['partner_listing', 1, 0, 2, 0],
    ['product_photo', 1, 0, 2, 0],
    ['product', 2, 1, 1, 0],
    ['schedule_rule', 2, 1, 1, 0],
    ['schedule_exception', 2, 1, 1, 0],
    ['slot', 2, 1, 1, 0],
    ['product_save_day', 2, 1, 1, 0],
    ['trail', 2, 1, 1, 0],
    ['partner_profile', 1, 0, 1, 0],
    ['partnership', 1, 0, 1, 0],
    ['interest_signup', 0, 0, 0, 0],
    ['organization', 1, 1, 1, 0],
    ['member', 6, 1, 1, 0], // A's owner and the five above
    ['invitation', 1, 0, 0, 0],
    ['org_kind_request', 0, 0, 1, 0],
    // A's own legacy upload (no organisation), not the one A's member put in B's store, and A's
    // check document; B's two and its own document; P's one, by membership (#267, #136); each a car's paper (#1118)
    ['file', 3, 4, 2, 0],
    // Partner checks: the host that keeps them; never the partner or another host (#136)
    ['partner_check', 1, 0, 0, 0],
    ['audit_log', 1, 0, 0, 0],
    // The partner sees the line it supplies, never the booking (guest contact) or its holds
    ['booking', 1, 1, 0, 0],
    ['booking_line', 2, 1, 1, 0],
    ['hold', 2, 1, 0, 0],
    ['booking_payer', 1, 1, 0, 0],
    ['payment', 1, 1, 0, 0],
    ['payment_refund', 1, 1, 0, 0],
    // Weather changes: each host's own; never the partner (it reads its asks through the server, #590)
    ['weather_change', 1, 1, 0, 0],
    // In-stay orders, cards and taps: each host's own; the partner hears of its items through the server (#66)
    ['trip_rating', 1, 1, 0, 0],
    ['review_reply', 1, 1, 0, 0],
    ['stay_unit', 1, 1, 0, 0],
    ['stay_order', 1, 1, 0, 0],
    ['stay_order_item', 1, 1, 0, 0],
    ['stay_tap', 1, 1, 0, 0],
    ['host_push', 0, 0, 0, 0],
    // Gates (#1307, D484): each business's own and its products'; a guest's own and the links that pin one are the server's alone
    ['gate', 2, 1, 1, 0],
    ['gate_ask', 0, 0, 0, 0],
    ['vehicle', 1, 1, 1, 0],
    ['vehicle_paper', 1, 1, 1, 0],
    ['ride_terms', 1, 1, 1, 0],
    ['receipt', 1, 1, 0, 0],
    ['payer_reminder', 1, 1, 0, 0],
    // Staff notes: each host's own; never the partner (#379)
    ['booking_note', 1, 1, 0, 0],
    // The host's payouts: the partner has no login yet (#64), so it sees none
    ['payout', 1, 1, 0, 0],
    ['payout_item', 1, 1, 0, 0],
    ['payment_split', 1, 1, 0, 0],
    ['payout_credit', 1, 1, 0, 0],
    // Where a host is paid holds Paystack's code: the server's only (#730)
    ['host_payout_account', 0, 0, 0, 0],
    ['host_charge', 1, 1, 0, 0],
    ['host_charge_take', 1, 1, 0, 0],
    ['late_alert', 1, 1, 0, 0],
    ['check_reminder', 1, 1, 0, 0],
    ['push_subscription', 0, 0, 0, 0],
    ['channel_feed', 0, 0, 0, 0],
    ['channel_night', 0, 0, 0, 0],
    ['channel_served', 0, 0, 0, 0],
    ['stay_clash', 0, 0, 0, 0],
    ['push_reminder', 1, 1, 0, 0],
    ['trip_event', 1, 1, 0, 0],
    ['trip_share', 0, 0, 0, 0],
    ['trip_contact_view', 1, 1, 0, 0],
    // Companies, rate cards and invoices: each host's own (#63)
    ['corporate_account', 1, 1, 0, 0],
    ['rate_card', 1, 1, 0, 0],
    ['rate_card_price', 1, 1, 0, 0],
    ['invoice', 1, 1, 0, 0],
    ['bank_transfer', 1, 1, 0, 0],
    ['company_link', 1, 1, 0, 0],
    ['host_brand', 1, 1, 0, 0],
    ['brand_invoice', 1, 1, 0, 0],
    // WhatsApp (#43, #61, D299, D302): the server's alone; hosts read chats through its own routes
    ['message_log', 0, 0, 0, 0],
    ['whatsapp_chat', 0, 0, 0, 0],
    // Taps on Plan it with your group: each host's own counts (#320)
    ['group_share_tap', 1, 1, 0, 0]
  ]
  for (const [table, ...counts] of expected) {
    const users = [uA, uB, uP, uNone]
    const names = ['host A', 'host B', 'partner P', 'no organisation']
    for (let i = 0; i < users.length; i++) {
      const n = await visible(table, users[i])
      check(n === counts[i], `${table}: ${names[i]} sees ${counts[i]} (got ${n})`)
    }
  }
  // A scout reads their own work and nothing else of the organisation they are in (#1102, D441)
  for (const [table, n] of [['field_area', 1], ['field_area_scout', 1], ['field_prospect', 1], ['field_visit', 1], ['field_pack', 1], ['field_photo', 1]]) {
    const got = [await visible(table, uS1), await visible(table, uAdmin), await visible(table, uPlain), await visible(table, uB)]
    check(got[0] === n && got[1] === 2 && got[2] === 0 && got[3] === 0, `${table}: a scout sees their own ${n}, the organisation's admin 2, its member and another host 0 (got ${got})`)
  }
  for (const [table] of expected.filter(([t]) => !['organization', 'member', 'invitation', 'file', 'audit_log'].includes(t))) {
    const got = await visible(table, uS1)
    check(got === 0, `${table}: a scout sees 0 (got ${got})`)
  }
  for (const table of ['organization', 'member', 'invitation', 'file']) check(await visible(table, uS1) === 0, `${table}: a scout sees 0, not even the team they are listed in`)
  check(await visible('booking', uTwo) === 1 && await visible('field_prospect', uTwo) === 0, 'someone on the team who scouts too keeps what the team reads')
  await client.query(`DELETE FROM member WHERE user_id = $1`, [uS1])
  check(await visible('field_prospect', uS1) === 0 && await visible('field_area_scout', uS1) === 0 && await visible('field_pack', uS1) === 0 && await visible('field_photo', uS1) === 0, 'taken off, a scout reads none of it')

  // The event log (#990, #991, D403): a host its own, a partner its own and those it is named on, 82Brands' own events nobody
  const events = [
    ['tenant', 'booking', A, null, 'booking.submitted'], ['tenant', 'partner', A, P, 'booking.line_accepted'], ['tenant', 'booking', B, null, 'booking.submitted'], ['tenant', 'team', P, null, 'team.joined'],
    ['platform', 'money', A, null, 'payment.reconciliation_failed'], ['platform', 'money', A, P, 'payment.reconciliation_failed'], ['platform', 'system', null, null, 'auth.sign-in.email']
  ]
  for (const [level, kind, org, supplier, action] of events) await client.query(`INSERT INTO activity_event (id, level, kind, organization_id, supplier_organization_id, actor_kind, action) VALUES ($1, $2, $3, $4, $5, 'system', $6)`, [id(), level, kind, org, supplier, action])
  for (const [user, who, n] of [[uA, 'host A', 2], [uB, 'host B', 1], [uP, 'partner P', 2], [uNone, 'no organisation', 0]]) {
    const got = await visible('activity_event', user)
    check(got === n, `activity_event: ${who} sees ${n} (got ${got})`)
  }
  const signedOut = await visible('activity_event', null)
  check(signedOut === 0 || String(signedOut).startsWith('error: permission denied'), `activity_event: signed out sees nothing (got ${signedOut})`)
  for (const [what, sql] of [['who it was by id', 'SELECT actor_user_id FROM activity_event'], ['a payment reference', 'SELECT payment_reference FROM activity_event'], ['what it was about, by id', 'SELECT subject_id FROM activity_event'], ['its facts', 'SELECT facts FROM activity_event'], ['a change\'s values', 'SELECT change FROM activity_event'], ['a change to one', `UPDATE activity_event SET action = 'x'`], ['a new one', `INSERT INTO activity_event (id, level, kind, organization_id, actor_kind, action) VALUES ('${id()}', 'tenant', 'booking', '${A}', 'guest', 'x')`], ['a delete', 'DELETE FROM activity_event']]) {
    await client.query('SAVEPOINT ev')
    await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uA])
    await client.query('SET LOCAL ROLE authenticated')
    let said = 'allowed'
    try { await client.query(sql) }
    catch (e) { said = e.message }
    await client.query('ROLLBACK TO SAVEPOINT ev')
    check(/permission denied/.test(said), `activity_event: ${what} is refused (${said})`)
  }
  check(await visible('interest_signup', null) === 0, 'interest_signup: signed out sees nothing')
  check(await visible('product', null) === 0 || String(await visible('product', null)).startsWith('error'), 'product: signed out sees nothing')
  check((await visible('theme', null)) >= 1, 'theme: signed out can read themes')

  // Tenants cannot write through RLS (the server writes after its own checks)
  await client.query('SAVEPOINT w')
  await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uA])
  await client.query('SET LOCAL ROLE authenticated')
  // No write policy: an update is either refused or changes no rows
  let changed = 0
  await client.query('SAVEPOINT u')
  try {
    changed = (await client.query(`UPDATE product SET name = 'x' WHERE id = $1`, [prodAOwn])).rowCount
  } catch {
    changed = 0
  }
  await client.query('ROLLBACK TO SAVEPOINT u')
  check(changed === 0, `product: a tenant connection changes no rows (changed ${changed})`)
  await client.query('ROLLBACK TO SAVEPOINT w')

  // Another tenant's owner cannot change or delete A's organisation rows (#74)
  const asB = async (sql, params) => {
    await client.query('SAVEPOINT xb')
    try {
      await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uB])
      await client.query('SET LOCAL ROLE authenticated')
      return (await client.query(sql, params)).rowCount
    } catch {
      return 0
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT xb')
    }
  }
  check(await asB(`UPDATE organization SET name = 'x' WHERE id = $1`, [A]) === 0, 'organization: host B\'s owner cannot rename host A')
  check(await asB(`DELETE FROM organization WHERE id = $1`, [A]) === 0, 'organization: host B\'s owner cannot delete host A')
  check(await asB(`UPDATE member SET role = 'member' WHERE organization_id = $1`, [A]) === 0, 'member: host B\'s owner cannot change host A\'s members')
  check(await asB(`DELETE FROM member WHERE organization_id = $1`, [A]) === 0, 'member: host B\'s owner cannot remove host A\'s members')
  check(await asB(`UPDATE invitation SET status = 'accepted' WHERE id = $1`, [invA]) === 0, 'invitation: host B\'s owner cannot accept host A\'s invitation')
  check(await asB(`DELETE FROM invitation WHERE id = $1`, [invA]) === 0, 'invitation: host B\'s owner cannot cancel host A\'s invitation')
  check(await asB(`INSERT INTO member (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'owner')`, [id(), A, uB]) === 0, 'member: host B\'s owner cannot add themselves to host A')
  // The RLS client also sets the email claim; the invitee sees their own invitation by it
  await client.query('SAVEPOINT inv')
  await client.query(`SELECT set_config('request.jwt.claim.email', $1, true)`, [`rls-${invitee}@example.invalid`])
  check(await visible('invitation', invitee) === 1, 'invitation: the invited person sees their own invitation')
  await client.query(`SELECT set_config('request.jwt.claim.email', $1, true)`, [`rls-${uB}@example.invalid`])
  check(await visible('invitation', uB) === 0, 'invitation: someone else\'s email sees none of it')
  await client.query('ROLLBACK TO SAVEPOINT inv')

  // Cars for hire (#1118): a paper stays with its car and its owner's own files, and a car has one way of pricing
  check(await refused(`INSERT INTO vehicle_paper (id, organization_id, vehicle_id, kind, expires_on, file_id) VALUES ($1, $2, $3, 'insurance', current_date, $4)`, [id(), A, carOf[A], fileB]), 'a car\'s paper with another organisation\'s document is refused')
  check(await refused(`INSERT INTO vehicle_paper (id, organization_id, vehicle_id, kind, expires_on, file_id) VALUES ($1, $2, $3, 'insurance', current_date, $4)`, [id(), A, carOf[P], fileA]), 'a paper on another organisation\'s car is refused')
  check(await refused(`INSERT INTO vehicle (id, organization_id, type, seats, make, model, year, colour, plate, plate_key) VALUES ($1, $2, 'car', 4, 'RLS', 'check', 2020, 'White', 'GT-1-20', 'GT120')`, [id(), A]), 'the same plate twice on one owner\'s list is refused')
  check(await refused(`UPDATE vehicle SET price = '{"mode": "km", "kmPesewas": 900, "leastPesewas": 15000, "insidePesewas": 90000}' WHERE id = $1`, [carOf[A]]), 'a car priced two ways at once is refused')
  check(await refused(`UPDATE vehicle SET price = '{"mode": "day", "area": "Accra", "insidePesewas": 90000, "driver": "always", "waitPesewas": 4000}' WHERE id = $1`, [carOf[A]]), 'an hour of waiting on a price by the day is refused')

  // Partner checks (#136): the database refuses mixed or impossible ones
  check(await refused(`INSERT INTO partner_check (id, organization_id, partnership_id, partner_organization_id, kind, checked_on, expires_on, file_id)
    VALUES ($1, $2, $3, $4, 'insurance', current_date, current_date + 365, $5)`, [id(), A, partnershipAP, P, fileB]), 'a partner check with another organisation\'s document is refused')
  check(await refused(`INSERT INTO partner_check (id, organization_id, partnership_id, partner_organization_id, kind, checked_on, expires_on)
    VALUES ($1, $2, $3, $4, 'insurance', current_date, current_date + 365)`, [id(), B, partnershipAP, P]), 'a partner check filed under a host not in the partnership is refused')
  check(await refused(`INSERT INTO partner_check (id, organization_id, partnership_id, partner_organization_id, kind, checked_on, expires_on)
    VALUES ($1, $2, $3, $4, 'insurance', current_date, current_date - 1)`, [id(), A, partnershipAP, P]), 'a partner check that runs out before it was checked is refused')
  check(await refused(`UPDATE product SET required_checks = '{fire_report}' WHERE id = $1`, [prodAP]), 'a required check of an unknown kind is refused')

  // Through RLS, no one puts a file into another organisation's store, even as its uploader (#267)
  for (const [org, label] of [[B, 'host B\'s store'], [null, 'no organisation (their own upload)']]) {
    await client.query('SAVEPOINT fileput')
    let ok
    try {
      await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uA])
      await client.query('SET LOCAL ROLE authenticated')
      await client.query(`INSERT INTO file (id, organization_id, original_name, file_name, mime_type, file_type, size, path, storage_provider, uploaded_by)
        VALUES ($1, $2, 'x.pdf', 'x.pdf', 'application/pdf', 'application', 1, 'rls/x.pdf', 'local', $3)`, [id(), org, uA])
      ok = true
    } catch { ok = false } finally { await client.query('ROLLBACK TO SAVEPOINT fileput') }
    check(org ? !ok : ok, `host A's member inserting a file into ${label} is ${org ? 'refused' : 'allowed'}`)
  }

  // The database refuses rows that mix organisations
  check(await refused(
    `INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
     VALUES ($1, $2, $3, '{1}', '{}', 5, current_date)`, [id(), B, prodAOwn]
  ), 'schedule_rule for host A\'s product filed under host B is refused')
  check(await refused(
    `INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis)
     VALUES ($1, $2, $3, $4, 'b-from-p', 'meal', 'x', 'per_person')`, [id(), B, P, partnershipAP]
  ), 'host B cannot list P\'s product under host A\'s partnership')
  check(await refused(
    `INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis)
     VALUES ($1, $2, $3, 'p-no-deal', 'meal', 'x', 'per_person')`, [id(), A, P]
  ), 'a partner\'s product without a partnership is refused')
  check(await refused(
    `INSERT INTO booking_line (id, organization_id, booking_id, product_slug, label, booking_mode, sort_order, on_date, status)
     VALUES ($1, $2, $3, 'x', 'x', 'instant', 9, current_date, 'held')`, [id(), B, bookingA]
  ), 'a line on host A\'s booking filed under host B is refused')
  check(await refused(
    `INSERT INTO booking_line (id, organization_id, booking_id, product_id, product_slug, label, booking_mode, sort_order, on_date, status)
     VALUES ($1, $2, $3, $4, 'x', 'x', 'instant', 9, current_date, 'held')`, [id(), B, bookingB, prodAOwn]
  ), 'host B\'s booking cannot sell host A\'s product')
  check(await refused(`DELETE FROM slot WHERE id = $1`, [slotOf[prodAOwn]]), 'a slot with a hold cannot be deleted')
  check(await refused(`UPDATE product SET status = 'published' WHERE id = $1`, [prodAOwn]),
    'publishing without a written rate, terms, test and price is refused')
} finally {
  await client.query('ROLLBACK')
  await client.end()
}

if (failures.length) {
  console.error(`\n${failures.length} cross-tenant check(s) failed`)
  process.exit(1)
}
console.log('\nAll cross-tenant checks passed')
