/**
 * The risk register and the calendar of dated papers (#1125, D447, D448):
 * what could hurt the business, how likely and how badly, who watches it and
 * which rules are its warning signs; and what has to be renewed or filed, and
 * when. 82Brands' own: every row is the platform organisation's, RLS is on
 * with no policy, and only the server reads or writes them, for sys-admins.
 *
 * Nothing is deleted: a risk or a paper is closed, and each change keeps who,
 * when and why in `risk_change`. docs/code/75-control-room.md
 */
import { sql } from 'drizzle-orm'
import { check, date, index, integer, jsonb, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'

export const risk = pgTable('risk', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Always the platform organisation; the server sets it */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  /** The plan's own risks have one, so a restart never adds one again, whatever it was renamed to; null for those people add */
  seed: text('seed'),
  name: text('name').notNull(),
  category: text('category').notNull(),
  likelihood: smallint('likelihood').notNull(),
  impact: smallint('impact').notNull(),
  /** Null: the platform's owner, as for a rule (D430) */
  ownerId: uuid('owner_id').references(() => user.id, { onDelete: 'set null' }),
  /** Ids in the rulebook. One of them red makes the risk red */
  warningRules: text('warning_rules').array().notNull().default(sql`'{}'::text[]`),
  /** Signs no rule measures, in words */
  signs: text('signs'),
  mitigations: text('mitigations').notNull(),
  /** The day someone last looked at it and said so */
  reviewedOn: date('reviewed_on').notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('risk_seed_idx').on(t.organizationId, t.seed),
  uniqueIndex('risk_name_open_idx').on(t.organizationId, sql`lower(${t.name})`).where(sql`${t.closedAt} is null`),
  check('risk_category_check', sql`${t.category} in ('demand', 'money', 'tax_law', 'supply', 'safety', 'people', 'platforms', 'competitors', 'ai', 'security', 'fraud')`),
  check('risk_score_check', sql`${t.likelihood} between 1 and 5 and ${t.impact} between 1 and 5`),
  check('risk_text_check', sql`char_length(${t.name}) between 3 and 120 and coalesce(char_length(${t.signs}), 0) <= 600 and char_length(${t.mitigations}) between 3 and 1200`)
])

/** A licence, a registration, a cover or a filing with a day it lapses or falls due. No date means nobody has said: never taken as fine */
export const riskObligation = pgTable('risk_obligation', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  seed: text('seed'),
  name: text('name').notNull(),
  kind: text('kind').notNull(),
  lapsesOn: date('lapses_on'),
  /** Comes round again after so many months; null when the next date is only known once it is renewed */
  everyMonths: smallint('every_months'),
  ownerId: uuid('owner_id').references(() => user.id, { onDelete: 'set null' }),
  note: text('note'),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('risk_obligation_seed_idx').on(t.organizationId, t.seed),
  index('risk_obligation_lapses_idx').on(t.organizationId, t.lapsesOn).where(sql`${t.closedAt} is null`),
  check('risk_obligation_kind_check', sql`${t.kind} in ('licence', 'registration', 'insurance', 'tax', 'other')`),
  check('risk_obligation_every_check', sql`${t.everyMonths} is null or ${t.everyMonths} between 1 and 60`),
  check('risk_obligation_text_check', sql`char_length(${t.name}) between 3 and 120 and coalesce(char_length(${t.note}), 0) <= 600`)
])

/** Every change to a risk or a paper: what it was and is, by whom, and why. Written with the change, never edited */
export const riskChange = pgTable('risk_change', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  riskId: uuid('risk_id').references(() => risk.id, { onDelete: 'restrict' }),
  obligationId: uuid('obligation_id').references(() => riskObligation.id, { onDelete: 'restrict' }),
  /** added | changed | reviewed | closed | opened | renewed */
  what: text('what').notNull(),
  changes: jsonb('changes').$type<Array<{ field: string, before: string, after: string }>>().notNull().default([]),
  reason: text('reason'),
  changedBy: uuid('changed_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('risk_change_risk_idx').on(t.riskId, t.createdAt),
  index('risk_change_obligation_idx').on(t.obligationId, t.createdAt),
  check('risk_change_one_check', sql`(${t.riskId} is null) <> (${t.obligationId} is null)`),
  check('risk_change_what_check', sql`${t.what} in ('added', 'changed', 'reviewed', 'closed', 'opened', 'renewed')`)
])

/** A review or a renewal that is due, for its owner to do (R38). One waits for each risk or paper at a time; doing it ends it */
export const riskTask = pgTable('risk_task', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  riskId: uuid('risk_id').references(() => risk.id, { onDelete: 'restrict' }),
  obligationId: uuid('obligation_id').references(() => riskObligation.id, { onDelete: 'restrict' }),
  /** Days since the review, or to the date, when it was opened */
  days: integer('days').notNull(),
  openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow().notNull(),
  doneAt: timestamp('done_at', { withTimezone: true }),
  doneBy: uuid('done_by').references(() => user.id, { onDelete: 'set null' })
}, t => [
  uniqueIndex('risk_task_risk_waiting').on(t.riskId).where(sql`${t.doneAt} is null`),
  uniqueIndex('risk_task_obligation_waiting').on(t.obligationId).where(sql`${t.doneAt} is null`),
  check('risk_task_one_check', sql`(${t.riskId} is null) <> (${t.obligationId} is null)`)
])
