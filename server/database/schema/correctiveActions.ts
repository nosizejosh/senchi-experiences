/**
 * Corrective and preventive actions (#1126, D478, D479): a failure in
 * operations, opened by the app when something it measures says so, and
 * closed only when something lasting has changed. 82Brands' own: every row is
 * the platform organisation's, RLS is on with no policy, and only the server
 * reads or writes them, for sys-admins.
 *
 * **No guest is here.** A booking is its code; a partner, product, company or
 * rule its id. Typed words are refused when they hold a phone, an email or the
 * booking's guest's name (`correctiveActions.ts`). docs/code/83-corrective-actions.md
 */
import { sql } from 'drizzle-orm'
import { check, date, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'

/**
 * One failure. `step` is what is to be done next: contain, cause, correct,
 * prevent, then `check` (closed, and waiting to see that it held), `held` (it
 * did), or `void` (what opened it never happened: a test booking's rating).
 *
 * It coming back is the same row again, one more `round`: the clocks start
 * again and the columns below are the round's own. What was done in an
 * earlier round stays in `corrective_action_event`.
 */
export const correctiveAction = pgTable('corrective_action', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Always the platform organisation; the server sets it */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  /** What people call it: 1, 2, 3… */
  number: integer('number').notNull(),
  kind: text('kind').notNull(),
  /** What it is about, for telling the same failure from another: partner:<id>, product:<id>, rule:R5, entry:<id>, finding:<mark>. None: nothing can say it came back */
  subjects: text('subjects').array().notNull().default(sql`'{}'::text[]`),
  bookingCode: text('booking_code'),
  /** In our words, never typed */
  title: text('title').notNull(),
  step: text('step').notNull().default('contain'),
  round: integer('round').notNull().default(1),
  /** When this round opened: every clock counts from here */
  openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow().notNull(),
  containedAt: timestamp('contained_at', { withTimezone: true }),
  causeAt: timestamp('cause_at', { withTimezone: true }),
  /** One of ours, so three with the same one can be seen */
  cause: text('cause'),
  correctedAt: timestamp('corrected_at', { withTimezone: true }),
  /** When the preventive action was kept, which is what closes it */
  closedAt: timestamp('closed_at', { withTimezone: true }),
  /** What lasting thing changed: rule_limit | setting | partner_status | test | runbook_step | checklist_item */
  changedKind: text('changed_kind'),
  /** Which one: the history line's id, the agreement's id, or its name */
  changedRef: text('changed_ref'),
  /** From when it can be said that it held */
  checkFrom: timestamp('check_from', { withTimezone: true }),
  /** When its owner was asked whether it held, because nothing measures it */
  askedAt: timestamp('asked_at', { withTimezone: true }),
  heldAt: timestamp('held_at', { withTimezone: true }),
  /** The news its owner was last told, so each is told once */
  told: text('told'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('corrective_action_number_idx').on(t.organizationId, t.number),
  index('corrective_action_step_idx').on(t.organizationId, t.step),
  check('corrective_action_kind_check', sql`${t.kind} in ('rating', 'refund', 'chargeback', 'rule', 'test', 'security', 'answer', 'incident')`),
  check('corrective_action_step_check', sql`${t.step} in ('contain', 'cause', 'correct', 'prevent', 'check', 'held', 'void')`),
  check('corrective_action_cause_check', sql`${t.cause} is null or ${t.cause} in ('partner', 'no_instruction', 'not_followed', 'wrong_information', 'software', 'price_or_terms', 'too_many', 'outside', 'dishonesty', 'something_else')`),
  // The rule of the whole table: nothing is closed without something lasting that changed, whoever writes it
  check('corrective_action_closed_check', sql`(${t.step} in ('check', 'held')) = (${t.closedAt} is not null) and (${t.closedAt} is null or (${t.containedAt} is not null and ${t.causeAt} is not null and ${t.cause} is not null and ${t.correctedAt} is not null and ${t.changedKind} is not null and coalesce(char_length(btrim(${t.changedRef})), 0) >= 3 and ${t.checkFrom} is not null))`),
  check('corrective_action_changed_check', sql`${t.changedKind} is null or ${t.changedKind} in ('rule_limit', 'setting', 'partner_status', 'test', 'runbook_step', 'checklist_item')`),
  check('corrective_action_held_check', sql`(${t.step} = 'held') = (${t.heldAt} is not null)`),
  check('corrective_action_text_check', sql`char_length(${t.title}) between 3 and 240 and ${t.round} >= 1`)
])

/**
 * Everything that happened to one, never edited: what fired, what was done at
 * each step and by whom. `trigger_key` is the one thing that fired, so nothing
 * opens or reopens a record twice, whoever is looking.
 */
export const correctiveActionEvent = pgTable('corrective_action_event', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  actionId: uuid('action_id').notNull().references(() => correctiveAction.id, { onDelete: 'restrict' }),
  round: integer('round').notNull(),
  /** opened | again (while open) | before (it happened before the fix) | recurred | contained | cause | corrected | prevented | asked | held | void */
  what: text('what').notNull(),
  triggerKey: text('trigger_key'),
  /** The day what fired happened */
  happenedOn: date('happened_on'),
  /** Numbers and ids of ours, for showing it: stars, pesewas, an issue's number */
  facts: jsonb('facts').$type<Record<string, string | number>>().notNull().default({}),
  /** What somebody typed about the step */
  words: text('words'),
  pullRequest: text('pull_request'),
  /** Null: the app did it */
  doneBy: uuid('done_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('corrective_action_event_trigger_idx').on(t.organizationId, t.triggerKey),
  index('corrective_action_event_action_idx').on(t.actionId, t.createdAt),
  check('corrective_action_event_what_check', sql`${t.what} in ('opened', 'again', 'before', 'recurred', 'contained', 'cause', 'corrected', 'prevented', 'asked', 'held', 'void')`),
  check('corrective_action_event_text_check', sql`coalesce(char_length(${t.words}), 0) <= 1000 and (${t.pullRequest} is null or ${t.pullRequest} ~ '^https://[^/ ]+/[^/ ]+/[^/ ]+/pull/[0-9]+$')`)
])

/** Three records with one cause: somebody looks at what they have in common. One waits for each cause at a time */
export const correctiveReview = pgTable('corrective_review', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  cause: text('cause').notNull(),
  /** How many had it when it opened */
  records: integer('records').notNull(),
  openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow().notNull(),
  toldAt: timestamp('told_at', { withTimezone: true }),
  doneAt: timestamp('done_at', { withTimezone: true }),
  doneBy: uuid('done_by').references(() => user.id, { onDelete: 'set null' }),
  /** What was found and changed */
  words: text('words')
}, t => [
  uniqueIndex('corrective_review_waiting_idx').on(t.organizationId, t.cause).where(sql`${t.doneAt} is null`),
  check('corrective_review_done_check', sql`${t.doneAt} is null or char_length(btrim(coalesce(${t.words}, ''))) between 3 and 1000`)
])

/** Each rule's colour on each day it was looked at, the worst of the day: "red for 14 days" and "a third breach" are read from here, never from the event log (D402) */
export const correctiveRuleDay = pgTable('corrective_rule_day', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  ruleId: text('rule_id').notNull(),
  day: date('day').notNull(),
  /** red | clear | unknown */
  state: text('state').notNull(),
  seenAt: timestamp('seen_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('corrective_rule_day_once').on(t.organizationId, t.ruleId, t.day),
  check('corrective_rule_day_check', sql`${t.state} in ('red', 'clear', 'unknown') and ${t.ruleId} ~ '^R[1-9][0-9]{0,2}$'`)
])

/** When the app started looking (nothing from before it opens a record) and when it last read the rules and the security scan */
export const correctiveLook = pgTable('corrective_look', {
  organizationId: uuid('organization_id').primaryKey().references(() => organization.id, { onDelete: 'restrict' }),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  rulesAt: timestamp('rules_at', { withTimezone: true }),
  scanAt: timestamp('scan_at', { withTimezone: true }),
  /** Why the scan's findings couldn't be read last time, in our words */
  scanProblem: text('scan_problem')
})
