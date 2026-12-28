/**
 * What the business rules are tested against (#1087, D431): one row for each
 * measure, organisation, day and part, worked out by the jobs in
 * layers/rules/server/plugins/measures.ts and never typed. 82Brands' rows are
 * the whole platform's; a host's are its own bookings'. A measure that can't
 * be worked out has no value and says why, never 0.
 *
 * Numbers and ids only: a partner, product or company is its id, a guest is
 * nobody. RLS on with no policy: only the server reads it, for sys-admins.
 * docs/code/71-rulebook.md
 */
import { bigint, boolean, check, date, index, jsonb, pgTable, smallint, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'

export const ruleMeasure = pgTable('rule_measure', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** The measure's name in the rulebook: kept_share_30d */
  measure: text('measure').notNull(),
  /** The day it is for: a measure over dates ends on it, one of how things stand was read on it */
  day: date('day').notNull(),
  /** '' for the whole; else which part: guests, partner:<id>, channel:airbnb */
  part: text('part').notNull().default(''),
  value: bigint('value', { mode: 'number' }),
  /** bp (hundredths of a percent) | pesewas | count | days | hours | hundredths */
  unit: text('unit').notNull(),
  /** What a share is of, so a person can check it: kept over spent */
  top: bigint('top', { mode: 'number' }),
  bottom: bigint('bottom', { mode: 'number' }),
  /** Why there is no value: a word of ours, WHY_NOT in layers/rules/shared/measures/sums.ts */
  why: text('why'),
  workedAt: timestamp('worked_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('rule_measure_once').on(t.organizationId, t.measure, t.day, t.part),
  index('rule_measure_day_idx').on(t.measure, t.day),
  check('rule_measure_value_check', sql`(${t.value} is null) = (${t.why} is not null)`),
  check('rule_measure_words_check', sql`${t.measure} ~ '^[a-z][a-z0-9_]{2,60}$' and ${t.part} ~ '^[a-z0-9_.:-]{0,140}$' and (${t.why} is null or ${t.why} ~ '^[a-z_]{3,40}$')`),
  check('rule_measure_unit_check', sql`${t.unit} in ('bp', 'pesewas', 'count', 'days', 'hours', 'hundredths')`)
])

/** One limit a run was over when it started, as it was read: kept, so a run still says why once the number has moved */
export interface RunCrossed { measure: string, part: string, day: string, value: number | null, why?: string, unit: string, limit: number, says: string }

/**
 * A playbook's run (#1089, D449): one for each breach, not for each look. The
 * row is the breach: `ended_at` empty while the number is over its limit, and
 * one open row at most for a playbook and what it is about. It is also the
 * run's own state, so nothing is ever decided by searching the event log.
 *
 * open (level 1, a task) | waiting (level 3, a yes) | acting | done | failed |
 * declined | undone | passed (the number came back before anyone acted) |
 * nothing (there was nothing left to do) | expired (nobody approved it in its
 * time, #1090: here from the start, since a check can't be changed later, D173)
 *
 * Always 82Brands' own. Businesses by id and name, never a guest. RLS on with
 * no policy: only the server reads it, for sys-admins. docs/code/76-playbooks.md
 */
export const RUN_STATUSES = ['open', 'waiting', 'acting', 'done', 'failed', 'declined', 'undone', 'passed', 'nothing', 'expired'] as const
export const ruleRun = pgTable('rule_run', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Always the platform organisation; the server sets it */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  playbook: text('playbook').notNull(),
  ruleId: text('rule_id').notNull(),
  /** '' for the platform's own number, else partner:<id> or company:<id> */
  subject: text('subject').notNull().default(''),
  /** The level it ran at: what the rule was at then */
  level: smallint('level').notNull(),
  action: text('action').notNull(),
  status: text('status').$type<typeof RUN_STATUSES[number]>().notNull(),
  crossed: jsonb('crossed').$type<RunCrossed[]>().notNull(),
  title: text('title').notNull(),
  /** What acting on it does, as the owner was shown it */
  will: text('will').notNull(),
  /** What stood before it acted, for the undo: a company's credit terms */
  before: jsonb('before').$type<Record<string, unknown>>(),
  /** The owner did what it suggested, as it was: counted before a rule may go to level 2 */
  accepted: boolean('accepted').notNull().default(false),
  /** Why the owner said no, in their words */
  reason: text('reason'),
  /** What came of it, or went wrong, in our words */
  result: text('result'),
  decidedBy: uuid('decided_by').references(() => user.id, { onDelete: 'set null' }),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  doneAt: timestamp('done_at', { withTimezone: true }),
  undoneBy: uuid('undone_by').references(() => user.id, { onDelete: 'set null' }),
  undoneAt: timestamp('undone_at', { withTimezone: true }),
  /** When the owner was told */
  toldAt: timestamp('told_at', { withTimezone: true }),
  /** When the number was back inside its limit */
  endedAt: timestamp('ended_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('rule_run_once_a_breach').on(t.organizationId, t.playbook, t.subject).where(sql`${t.endedAt} is null`),
  index('rule_run_status_idx').on(t.organizationId, t.status, t.createdAt),
  index('rule_run_rule_idx').on(t.organizationId, t.ruleId),
  check('rule_run_status_check', sql`${t.status} in ('open', 'waiting', 'acting', 'done', 'failed', 'declined', 'undone', 'passed', 'nothing', 'expired')`),
  check('rule_run_level_check', sql`${t.level} between 1 and 3`),
  check('rule_run_words_check', sql`${t.playbook} ~ '^[a-z][a-z0-9-]{2,60}$' and ${t.ruleId} ~ '^R[1-9][0-9]{0,2}$' and ${t.subject} ~ '^[a-z0-9:-]{0,80}$' and ${t.action} ~ '^[a-z][a-z_]{2,60}$' and coalesce(char_length(${t.reason}), 0) <= 300`),
  check('rule_run_undone_check', sql`(${t.status} = 'undone') = (${t.undoneAt} is not null)`)
])
