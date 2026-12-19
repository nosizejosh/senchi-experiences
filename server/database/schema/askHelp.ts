/**
 * Ask Help (#666, D269). Platform tables (no organization_id): RLS on with no
 * policy; only the server's owner connection reads or writes them, and
 * sys-admins read them through /api/admin/ask-help.
 *
 * - `help_question`: one question and its answer. Kept 30 days, then deleted
 *   by the concierge's daily job (D239, D269), so unanswered questions show
 *   where the manual is thin. The words are kept as sent to the model, with
 *   phone numbers, emails and booking codes already taken out. `user_id` is
 *   only for the day's count per person and goes with the row.
 * - `help_spend`: what the model cost in a month, as numbers only. Ask Help's
 *   own cap (D269) is checked against it, apart from the concierge's.
 */
import { bigint, check, date, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'

/** A section the answer used, as linked under it */
export interface HelpSource { slug: string, anchor: string | null, page: string, heading: string }

export const HELP_OUTCOMES = ['answered', 'not_covered', 'error'] as const

export const helpQuestion = pgTable('help_question', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  userId: text('user_id').notNull(),
  /** Who was asking: the manual audiences they read as (tester, host, partner, sys-admin) */
  readers: text('readers').array().notNull(),
  /** The question as sent to the model, without contact details */
  question: text('question').notNull(),
  answer: text('answer'),
  sources: jsonb('sources').$type<HelpSource[]>().notNull().default([]),
  /** How many sections went with the question; 0 when search found nothing and the model wasn't asked */
  sectionsSent: integer('sections_sent').notNull().default(0),
  outcome: text('outcome').notNull(),
  inputTokens: integer('input_tokens').notNull().default(0),
  cachedTokens: integer('cached_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }).notNull().default(0),
  /** provider:model, or empty when the model wasn't asked */
  model: text('model').notNull().default(''),
  askedAt: timestamp('asked_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('help_question_asked_idx').on(t.askedAt),
  index('help_question_user_idx').on(t.userId, t.askedAt),
  check('help_question_outcome_check', sql`${t.outcome} in ('answered', 'not_covered', 'error')`)
])

export const helpSpend = pgTable('help_spend', {
  /** The first day of the month (Accra time is UTC) */
  month: date('month').primaryKey(),
  questions: integer('questions').notNull().default(0),
  answered: integer('answered').notNull().default(0),
  notCovered: integer('not_covered').notNull().default(0),
  errors: integer('errors').notNull().default(0),
  inputTokens: bigint('input_tokens', { mode: 'number' }).notNull().default(0),
  cachedTokens: bigint('cached_tokens', { mode: 'number' }).notNull().default(0),
  outputTokens: bigint('output_tokens', { mode: 'number' }).notNull().default(0),
  costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }).notNull().default(0),
  /** When the alert and cap emails went, so each goes once a month */
  alertedNearAt: timestamp('alerted_near_at', { withTimezone: true }),
  alertedCapAt: timestamp('alerted_cap_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  check('help_spend_cost_check', sql`${t.costMicroUsd} >= 0`)
])
