/**
 * The AI desks (#1093, D435). Platform tables (no organization_id): RLS on
 * with no policy; only the server's owner connection reads or writes them,
 * and sys-admins read them through /api/admin/ai-desks. The guests' desk and
 * Help keep their own counters (`concierge_spend`, `help_spend`).
 *
 * - `ai_desk_spend`: what a staff desk's calls cost in a month, as numbers
 *   only. Its cap (System → AI desks) is checked against it.
 * - `ai_desk_task`: work left for a person: what a desk couldn't do (it was
 *   off, at its cap, or refused), or what a desk left with `open_task`. Words
 *   go in without phone numbers, emails or codes; a done task is deleted
 *   after 30 days.
 */
import { bigint, check, date, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'

export const aiDeskSpend = pgTable('ai_desk_spend', {
  desk: text('desk').notNull(),
  /** The first day of the month (Accra time is UTC) */
  month: date('month').notNull(),
  /** Pieces of work that reached the model */
  jobs: integer('jobs').notNull().default(0),
  modelCalls: integer('model_calls').notNull().default(0),
  inputTokens: bigint('input_tokens', { mode: 'number' }).notNull().default(0),
  cachedTokens: bigint('cached_tokens', { mode: 'number' }).notNull().default(0),
  outputTokens: bigint('output_tokens', { mode: 'number' }).notNull().default(0),
  /** Millionths of a US dollar, at the rates set when each call ran */
  costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }).notNull().default(0),
  /** Work the provider failed, or that ran out of calls or time */
  failed: integer('failed').notNull().default(0),
  /** When the alert and cap emails went, so each goes once a month */
  alertedNearAt: timestamp('alerted_near_at', { withTimezone: true }),
  alertedCapAt: timestamp('alerted_cap_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  primaryKey({ columns: [t.desk, t.month] }),
  check('ai_desk_spend_cost_check', sql`${t.costMicroUsd} >= 0`)
])

export const aiDeskTask = pgTable('ai_desk_task', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  desk: text('desk').notNull(),
  /** The same work asked for again while it waits is one task, counted in `times` */
  workKey: text('work_key').notNull(),
  /** Why a person has it: a refusal's code, `failed`, or `drafted` when a desk left it */
  why: text('why').notNull(),
  title: text('title').notNull(),
  note: text('note'),
  /** What it is about, by our own id or code */
  subjectType: text('subject_type'),
  subjectId: text('subject_id'),
  times: integer('times').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastAt: timestamp('last_at', { withTimezone: true }).defaultNow().notNull(),
  doneAt: timestamp('done_at', { withTimezone: true }),
  doneBy: uuid('done_by').references(() => user.id, { onDelete: 'set null' })
}, t => [
  uniqueIndex('ai_desk_task_waiting').on(t.workKey).where(sql`${t.doneAt} is null`),
  index('ai_desk_task_desk_idx').on(t.desk, t.lastAt)
])
