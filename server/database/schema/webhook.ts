/**
 * Webhook Processing Schema
 * 
 * Tracks processed webhook events for idempotency.
 */

import { check, date, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'

export const processedWebhook = pgTable('processed_webhook', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull(),
  provider: text('provider').notNull(), // 'paystack' | 'resend' | 'custom'
  eventType: text('event_type').notNull(),
  payload: jsonb('payload'),
  processedAt: timestamp('processed_at').defaultNow().notNull()
})

/**
 * A Paystack notice as received (#37, TRD Payments step 3): stored after the
 * signature check, answered 200 at once, processed by the `payments.event`
 * job. `event_key` (event name and Paystack's data id) is unique, so a repeat
 * delivery is stored once and processed once. `data` keeps only references,
 * amounts, ids and statuses: never the customer's email, phone or card.
 * Platform table: RLS on, no policy; only the server reads it.
 */
export const paymentEvent = pgTable('payment_event', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  provider: text('provider').notNull().default('paystack'),
  eventKey: text('event_key').notNull().unique(),
  eventType: text('event_type').notNull(),
  reference: text('reference'),
  amountPesewas: integer('amount_pesewas'),
  currency: text('currency'),
  /** Paystack's own status in the notice */
  providerStatus: text('provider_status'),
  data: jsonb('data').$type<PaymentEventData>().notNull(),
  /** received | processed | ignored (not ours, e.g. a console test) | failed (gave up after retries) */
  state: text('state').notNull().default('received'),
  attempts: integer('attempts').notNull().default(0),
  /** What processing found: "paid", "late payment refunded", an error message (no personal data) */
  note: text('note'),
  receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true })
}, t => [
  index('payment_event_state_idx').on(t.state, t.receivedAt),
  index('payment_event_reference_idx').on(t.reference),
  check('payment_event_state_check', sql`${t.state} in ('received', 'processed', 'ignored', 'failed')`)
])

/** The fields of a notice the job needs; nothing personal */
export interface PaymentEventData {
  /** Empty when the notice had none, as Paystack's documented refund notice (#777) */
  id: number | string
  reference?: string | null
  amount?: number | null
  currency?: string | null
  status?: string | null
  channel?: string | null
  paidAt?: string | null
  /** Refund events: the payment they refund */
  transactionReference?: string | null
  transactionId?: number | null
  /** …and the refund's own reference: ours when Paystack gives back the one we sent (#777, D341) */
  refundReference?: string | null
  /** …and which of ours it settled, when it was picked by payment and amount: a retry settles the same one */
  refundId?: string
  /** Transfer events */
  transferCode?: string | null
}

/** One thing the daily check with Paystack found (#312); references and amounts only */
export interface ReconciliationProblem {
  /** unknown_reference | amount_mismatch | missed_notice | paid_here_not_there | missing_at_paystack */
  kind: string
  reference: string
  /** Our amount and status, when we have a payment row */
  ours?: { amountPesewas: number, currency: string, status: string } | null
  /** Paystack's */
  theirs?: { amountPesewas: number, currency: string, status: string } | null
  note: string
}

/**
 * The nightly check of one day's Paystack transactions against our payments
 * (#312, TRD Payments step 6). One row a day (a re-run replaces it).
 * Platform table: RLS on, no policy; only the server and System → Payments
 * read it. No customer details: references, amounts and statuses.
 */
export const paymentReconciliation = pgTable('payment_reconciliation', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The Accra day checked (GMT) */
  day: date('day').notNull().unique(),
  /** ok | problems | failed */
  status: text('status').notNull(),
  /** schedule | admin */
  ranBy: text('ran_by').notNull().default('schedule'),
  transactions: integer('transactions').notNull().default(0),
  matched: integer('matched').notNull().default(0),
  /** Payments the check found paid at Paystack and applied (their notice never arrived) */
  settled: integer('settled').notNull().default(0),
  /** Transactions that aren't booking payments (console tests) */
  other: integer('other').notNull().default(0),
  problems: jsonb('problems').$type<ReconciliationProblem[]>().notNull().default([]),
  error: text('error'),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true })
}, t => [
  check('payment_reconciliation_status_check', sql`${t.status} in ('ok', 'problems', 'failed')`),
  check('payment_reconciliation_ran_by_check', sql`${t.ranBy} in ('schedule', 'admin')`)
])

/** What needs Josh: the kinds raised by the money code (#313, D83) */
export const ATTENTION_KINDS = [
  'payment_refunded', 'payment_mismatch', 'notice_mismatch', 'notice_failed',
  'partner_declined', 'partner_timeout', 'refund_not_started', 'refund_failed',
  'reconciliation_problem', 'reconciliation_failed', 'payout_problem'
] as const

/**
 * Money that needs a person (#313, D83): one row per thing, with a unique
 * key so a job that runs again doesn't raise it twice. Josh is told by
 * email as each is raised (WhatsApp joins with #43) and resolves it in
 * System → Payments. Booking code, reference and amount only, never guest
 * details. Platform table: RLS on, no policy.
 */
export const moneyAttention = pgTable('money_attention', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  kind: text('kind').notNull(),
  /** Stops the same thing being raised twice, e.g. notice_failed:<event id> */
  dedupeKey: text('dedupe_key').notNull().unique(),
  bookingCode: text('booking_code'),
  reference: text('reference'),
  amountPesewas: integer('amount_pesewas'),
  /** What happened, in a sentence; no personal data */
  detail: text('detail').notNull(),
  /** open | resolved */
  status: text('status').notNull().default('open'),
  /** email | none (nothing configured to send with) */
  notifiedVia: text('notified_via'),
  notifiedAt: timestamp('notified_at', { withTimezone: true }),
  notifyError: text('notify_error'),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  resolvedBy: text('resolved_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('money_attention_open_idx').on(t.createdAt).where(sql`${t.status} = 'open'`),
  check('money_attention_status_check', sql`${t.status} in ('open', 'resolved')`),
  check('money_attention_kind_check', sql`${t.kind} in ('payment_refunded', 'payment_mismatch', 'notice_mismatch', 'notice_failed', 'partner_declined', 'partner_timeout', 'refund_not_started', 'refund_failed', 'reconciliation_problem', 'reconciliation_failed', 'payout_problem')`)
])
