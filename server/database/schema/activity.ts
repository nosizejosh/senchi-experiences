/**
 * Traceability (#989, #990, D402): one row for everything that happens,
 * written once by `trace()` (layers/activity/server/utils/trace.ts) and read
 * at two levels: what a host or a partner may see of its own (`tenant`), and
 * everything (82Brands). docs/code/69-traceability.md
 *
 * No personal data, by construction: ids, codes, days, amounts and yes or no
 * only, never a name, number, email, address or typed words. There is no
 * column for an IP address or for free text on purpose.
 *
 * No foreign keys on purpose: an event outlives what it is about, and a key
 * would stop an applicant's removal (#729, D330) or change old rows. The ids
 * are written by the server from rows it has just read.
 */
import { check, date, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'

/** One field that changed. A field whose value can't be kept (typed words, a contact) says only that it changed */
export interface ActivityChange { field: string, before?: string | number | boolean | null, after?: string | number | boolean | null, kept?: false }
export type ActivityFacts = Record<string, string | number | boolean>

export const activityEvent = pgTable('activity_event', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  at: timestamp('at', { withTimezone: true }).defaultNow().notNull(),
  /** tenant: the host or the partner may see it; platform: 82Brands only */
  level: text('level').$type<'tenant' | 'platform'>().notNull(),
  /** booking | money | partner | message | product | settings | team | access | system: the filter, and what decides how long it is kept (slice 3) */
  kind: text('kind').notNull(),
  /** The organisation it concerns: the host for a booking or a product, else the organisation itself */
  organizationId: uuid('organization_id'),
  /** The partner it concerns too, set only when the row holds nothing the partner may not read */
  supplierOrganizationId: uuid('supplier_organization_id'),
  /** user | partner | guest | agent | job | system */
  actorKind: text('actor_kind').notNull(),
  /** Who, when a person was signed in: an id, never a name */
  actorUserId: uuid('actor_user_id'),
  /** The organisation they acted for, from the address of the request */
  actorOrganizationId: uuid('actor_organization_id'),
  /** The job, the provider or the way in (api, mcp) when nobody was signed in */
  actorRef: text('actor_ref'),
  action: text('action').notNull(),
  /** success | failure | pending | held */
  outcome: text('outcome').notNull().default('success'),
  subjectType: text('subject_type'),
  subjectId: text('subject_id'),
  change: jsonb('change').$type<ActivityChange[]>(),
  facts: jsonb('facts').$type<ActivityFacts>(),
  // The keys a whole story is pulled by
  bookingId: uuid('booking_id'),
  bookingCode: text('booking_code'),
  paymentReference: text('payment_reference'),
  requestId: uuid('request_id'),
  jobRunId: uuid('job_run_id'),
  /** The stored notice (`payment_event.id`) being worked through */
  webhookEventId: uuid('webhook_event_id'),
  /** The starter's audit row written beside it (`logAuditEvent()`), until every caller has moved (#989, slice 5) */
  auditId: integer('audit_id'),
  /** When it was written, by the database's own clock (a trigger sets it): its day is the day it is checked and kept by. `at` can be earlier, for a payment found late */
  writtenAt: timestamp('written_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('activity_event_booking_idx').on(t.bookingId, t.at).where(sql`${t.bookingId} is not null`),
  index('activity_event_organization_idx').on(t.organizationId, t.at).where(sql`${t.organizationId} is not null`),
  index('activity_event_supplier_idx').on(t.supplierOrganizationId, t.at).where(sql`${t.supplierOrganizationId} is not null`),
  index('activity_event_payment_idx').on(t.paymentReference).where(sql`${t.paymentReference} is not null`),
  index('activity_event_request_idx').on(t.requestId).where(sql`${t.requestId} is not null`),
  index('activity_event_actor_idx').on(t.actorUserId).where(sql`${t.actorUserId} is not null`),
  index('activity_event_subject_idx').on(t.subjectId).where(sql`${t.subjectId} is not null`),
  index('activity_event_audit_idx').on(t.auditId).where(sql`${t.auditId} is not null`),
  index('activity_event_at_idx').on(t.at),
  index('activity_event_written_idx').on(t.writtenAt),
  index('activity_event_run_idx').on(t.jobRunId).where(sql`${t.jobRunId} is not null`),
  index('activity_event_notice_idx').on(t.webhookEventId).where(sql`${t.webhookEventId} is not null`),
  check('activity_event_level_check', sql`${t.level} in ('tenant', 'platform')`),
  // A tenant's event says whose it is; without one nobody but 82Brands could be meant
  check('activity_event_tenant_check', sql`${t.level} = 'platform' or ${t.organizationId} is not null`),
  check('activity_event_kind_check', sql`${t.kind} in ('booking', 'money', 'partner', 'message', 'product', 'settings', 'team', 'access', 'system')`),
  check('activity_event_actor_check', sql`${t.actorKind} in ('user', 'partner', 'guest', 'agent', 'job', 'system')`),
  check('activity_event_outcome_check', sql`${t.outcome} in ('success', 'failure', 'pending', 'held')`)
])

/**
 * The words staff typed beside an event, and what went wrong in a provider's
 * words (#1036, D426): why a refund was given, which stop was taken off.
 * They can hold a guest's name, so they are never in the log: this table can
 * be changed, forgetting a guest clears its bookings' rows, and a row goes
 * with its event. 82Brands and, on a booking's own page, its host read them.
 */
export const eventWords = pgTable('activity_words', {
  /** The event they are about. No foreign key, as the log has none (D330) */
  eventId: uuid('event_id').primaryKey(),
  bookingId: uuid('booking_id'),
  /** What it was about when only words say it: a stop staff typed, a company */
  about: text('about'),
  reason: text('reason'),
  error: text('error')
}, t => [
  index('activity_words_booking_idx').on(t.bookingId).where(sql`${t.bookingId} is not null`)
])

/**
 * One row a day for each class of event (#1035, D425): how many there were
 * and one hash over all of them, so a row changed, added or taken out later
 * shows. A trigger keeps the day, the count and the hash as first written;
 * only what a check found, and that the day's events were cleared when their
 * time was up, may be added. Never deleted.
 */
export const activityDigest = pgTable('activity_digest', {
  /** The day the events were written, by Ghana's clock (GMT all year) */
  day: date('day').notNull(),
  /** money | access | rest: how long they are kept (`activityClass()`) */
  keptAs: text('kept_as').$type<'money' | 'access' | 'rest'>().notNull(),
  events: integer('events').notNull(),
  hash: text('hash').notNull(),
  madeAt: timestamp('made_at', { withTimezone: true }).defaultNow().notNull(),
  checkedAt: timestamp('checked_at', { withTimezone: true }).defaultNow().notNull(),
  /** The last check found something else: since when, and how many events there were */
  problemAt: timestamp('problem_at', { withTimezone: true }),
  problemEvents: integer('problem_events'),
  /** The events went when their time was up; the count and the hash stay */
  clearedAt: timestamp('cleared_at', { withTimezone: true })
}, t => [
  primaryKey({ columns: [t.day, t.keptAs] }),
  index('activity_digest_checked_idx').on(t.checkedAt).where(sql`${t.clearedAt} is null`),
  check('activity_digest_kept_as_check', sql`${t.keptAs} in ('money', 'access', 'rest')`),
  check('activity_digest_events_check', sql`${t.events} >= 0`)
])

/**
 * What the team is told about the log itself, once each (`key`): a day that
 * doesn't match its digest (#1035), a jump in refunds, exports, failed
 * sign-ins or guests forgotten (#1036). Counts only.
 */
export const activityAlert = pgTable('activity_alert', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  key: text('key').notNull().unique(),
  /** digest | refunds | exports | sign_ins | forgets | gift_cards (the day's sales passed their alert, #62; slice 5) */
  kind: text('kind').notNull(),
  day: date('day').notNull(),
  /** How many there were, and how many is usual */
  count: integer('count').notNull(),
  usual: integer('usual'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  /** email (handed to Resend, or held by the outbox, D88) | none (no address, or no email set up) */
  notifiedVia: text('notified_via'),
  notifiedAt: timestamp('notified_at', { withTimezone: true }),
  notifyError: text('notify_error')
}, t => [
  index('activity_alert_day_idx').on(t.day),
  index('activity_alert_unsent_idx').on(t.createdAt).where(sql`${t.notifiedAt} is null`),
  check('activity_alert_kind_check', sql`${t.kind} in ('digest', 'refunds', 'exports', 'sign_ins', 'forgets', 'gift_cards')`),
  check('activity_alert_via_check', sql`${t.notifiedVia} is null or ${t.notifiedVia} in ('email', 'none')`)
])

/** AI agents' calls to the public API and the MCP server, a number a day (#1036; Josh, 27 December: counts, not events). No address, page or person */
export const agentCallDay = pgTable('agent_call_day', {
  day: date('day').notNull(),
  /** api | mcp */
  way: text('way').notNull(),
  /** The assistant its user agent names, or other (`aiCaller()`) */
  client: text('client').notNull(),
  count: integer('count').notNull().default(0)
}, t => [
  primaryKey({ columns: [t.day, t.way, t.client] }),
  check('agent_call_day_way_check', sql`${t.way} in ('api', 'mcp')`),
  check('agent_call_day_client_check', sql`${t.client} ~ '^[a-z0-9._-]{1,40}$'`),
  check('agent_call_day_count_check', sql`${t.count} >= 0`)
])
