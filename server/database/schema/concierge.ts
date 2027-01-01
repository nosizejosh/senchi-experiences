/**
 * The AI concierge on the web (#61, D237 to D239, D248 to D252). Platform
 * tables (no organization_id): RLS on with no policy; only the server's owner
 * connection reads or writes them, and sys-admins read them through
 * /api/admin/concierge.
 *
 * - `concierge_conversation`: one chat in the planner. Kept 30 days (by default) from its
 *   last message, then deleted by the daily job (D239). The guest's words are
 *   stored as sent to the model (`scrubGuest()`), so with phone numbers,
 *   emails, booking codes and the names we can tell already removed (#1201);
 *   never an IP.
 *   The phone or browser is a hash of a random id the browser keeps, used
 *   only to count 5 conversations a day (D237).
 * - `concierge_spend`: what the model cost in a month, as numbers only. The
 *   cap (System → Concierge, D251) is checked against it.
 */
import { bigint, check, date, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'

/** One message as kept: who, the words (scrubbed), and for the model's tool calls the tool's name and answer in short */
export interface ConciergeStoredMessage {
  from: 'guest' | 'concierge' | 'tool'
  text: string
  /** For a tool step: which tool */
  tool?: string
  at: string
}

/** How a conversation ended, for the System page */
export const CONCIERGE_OUTCOMES = ['open', 'plan_changed', 'plan_link', 'person', 'english_only', 'limit', 'cap', 'error'] as const

export const conciergeConversation = pgTable('concierge_conversation', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** sha256 of the token the browser holds; the token itself is never stored */
  tokenHash: text('token_hash').notNull(),
  /** sha256 of the browser's own random id, for the 5-a-day count */
  deviceHash: text('device_hash').notNull(),
  /** The occasion the planner was on */
  theme: text('theme').notNull(),
  turns: integer('turns').notNull().default(0),
  messages: jsonb('messages').$type<ConciergeStoredMessage[]>().notNull().default([]),
  outcome: text('outcome').notNull().default('open'),
  inputTokens: integer('input_tokens').notNull().default(0),
  cachedTokens: integer('cached_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  /** What the model cost, in millionths of a US dollar, at the rates set when each turn ran */
  costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }).notNull().default(0),
  /** provider:model, e.g. anthropic:claude-haiku-5-5 */
  model: text('model').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  lastAt: timestamp('last_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('concierge_conversation_last_idx').on(t.lastAt),
  index('concierge_conversation_device_idx').on(t.deviceHash, t.startedAt),
  check('concierge_conversation_outcome_check', sql`${t.outcome} in ('open', 'plan_changed', 'plan_link', 'person', 'english_only', 'limit', 'cap', 'error')`),
  // The top of System → Concierge's "Messages in one conversation" (conciergeRules.ts); a unit test keeps them the same (#714)
  check('concierge_conversation_turns_max_check', sql`${t.turns} >= 0 and ${t.turns} <= 50`)
])

export const conciergeSpend = pgTable('concierge_spend', {
  /** The first day of the month (Accra time is UTC) */
  month: date('month').primaryKey(),
  conversations: integer('conversations').notNull().default(0),
  turns: integer('turns').notNull().default(0),
  modelCalls: integer('model_calls').notNull().default(0),
  inputTokens: bigint('input_tokens', { mode: 'number' }).notNull().default(0),
  cachedTokens: bigint('cached_tokens', { mode: 'number' }).notNull().default(0),
  outputTokens: bigint('output_tokens', { mode: 'number' }).notNull().default(0),
  costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }).notNull().default(0),
  /** Answers that fell back to the planner because the provider failed or was slow */
  fallbacks: integer('fallbacks').notNull().default(0),
  /** When the 80% and 100% emails went, so each goes once a month */
  alertedNearAt: timestamp('alerted_near_at', { withTimezone: true }),
  alertedCapAt: timestamp('alerted_cap_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  check('concierge_spend_cost_check', sql`${t.costMicroUsd} >= 0`)
])
