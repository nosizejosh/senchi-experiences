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
import { check, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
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
  auditId: integer('audit_id')
}, t => [
  index('activity_event_booking_idx').on(t.bookingId, t.at).where(sql`${t.bookingId} is not null`),
  index('activity_event_organization_idx').on(t.organizationId, t.at).where(sql`${t.organizationId} is not null`),
  index('activity_event_supplier_idx').on(t.supplierOrganizationId, t.at).where(sql`${t.supplierOrganizationId} is not null`),
  index('activity_event_payment_idx').on(t.paymentReference).where(sql`${t.paymentReference} is not null`),
  index('activity_event_request_idx').on(t.requestId).where(sql`${t.requestId} is not null`),
  index('activity_event_audit_idx').on(t.auditId).where(sql`${t.auditId} is not null`),
  index('activity_event_at_idx').on(t.at),
  check('activity_event_level_check', sql`${t.level} in ('tenant', 'platform')`),
  // A tenant's event says whose it is; without one nobody but 82Brands could be meant
  check('activity_event_tenant_check', sql`${t.level} = 'platform' or ${t.organizationId} is not null`),
  check('activity_event_kind_check', sql`${t.kind} in ('booking', 'money', 'partner', 'message', 'product', 'settings', 'team', 'access', 'system')`),
  check('activity_event_actor_check', sql`${t.actorKind} in ('user', 'partner', 'guest', 'agent', 'job', 'system')`),
  check('activity_event_outcome_check', sql`${t.outcome} in ('success', 'failure', 'pending', 'held')`)
])
