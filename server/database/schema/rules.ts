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
import { bigint, boolean, check, date, index, integer, jsonb, pgTable, smallint, text, timestamp, unique, uniqueIndex, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'
import { paymentRefund } from './booking'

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

/**
 * Something that waits for a yes (#1090, D451): what a playbook prepared at
 * level 3, a desk drafted, or a person asked for. Approving does what `title`
 * and `will` say and nothing else: `seal` is a hash over them, the input and
 * what they stand on (`now`), worked out again before anything is done.
 *
 * waiting | doing (claimed by a yes) | approved | failed | unsure (it may have
 * been done: a person looks, nothing does it again) | declined | expired |
 * withdrawn (nothing was left to approve)
 *
 * Declines and edits stay, with why, so a rule's level can be judged on them.
 * Always 82Brands' own. RLS on with no policy: only the server reads it, for
 * sys-admins. docs/code/76-playbooks.md
 */
export const APPROVAL_STATUSES = ['waiting', 'doing', 'approved', 'failed', 'unsure', 'declined', 'expired', 'withdrawn'] as const
export const approval = pgTable('approval', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Always the platform organisation; the server sets it */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  /** One of KINDS (layers/rules/server/approvals/kinds.ts) */
  kind: text('kind').notNull(),
  input: jsonb('input').$type<Record<string, unknown>>().notNull(),
  /** As it was asked, when an approver has changed it */
  firstInput: jsonb('first_input').$type<Record<string, unknown>>(),
  title: text('title').notNull(),
  will: text('will').notNull(),
  why: jsonb('why').$type<string[]>().notNull(),
  now: jsonb('now').$type<Record<string, unknown>>(),
  seal: text('seal').notNull(),
  /** One more each time it is shown again as something else */
  version: integer('version').notNull().default(1),
  /** playbook | desk | person */
  source: text('source').notNull(),
  runId: uuid('run_id').references(() => ruleRun.id, { onDelete: 'restrict' }),
  desk: text('desk'),
  /** The refund a yes reserved, in the same transaction: what came of it is read from there */
  refundId: uuid('refund_id').references(() => paymentRefund.id, { onDelete: 'set null' }),
  requestedBy: uuid('requested_by').references(() => user.id, { onDelete: 'set null' }),
  editedBy: uuid('edited_by').references(() => user.id, { onDelete: 'set null' }),
  status: text('status').$type<typeof APPROVAL_STATUSES[number]>().notNull().default('waiting'),
  /** Why somebody said no, in their words */
  reason: text('reason'),
  /** What came of it, in ours */
  result: text('result'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  decidedBy: uuid('decided_by').references(() => user.id, { onDelete: 'set null' }),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  /** When the team was told of its latest news */
  toldAt: timestamp('told_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  /** One at a time for a run: tried again after it didn't work, it is a new one */
  uniqueIndex('approval_run_once').on(t.runId).where(sql`${t.status} in ('waiting', 'doing')`),
  index('approval_waiting_idx').on(t.organizationId, t.status, t.expiresAt),
  check('approval_status_check', sql`${t.status} in ('waiting', 'doing', 'approved', 'failed', 'unsure', 'declined', 'expired', 'withdrawn')`),
  check('approval_source_check', sql`(${t.source} = 'playbook' and ${t.runId} is not null) or (${t.source} = 'desk' and ${t.desk} is not null) or ${t.source} = 'person'`),
  check('approval_words_check', sql`${t.kind} ~ '^[a-z][a-z_]{2,60}$' and ${t.seal} ~ '^[0-9a-f]{64}$' and coalesce(char_length(${t.reason}), 0) <= 300`)
])

/**
 * What the money rules need and the app can't know (#1091, D432): fixed costs
 * by month and line, cash by day and account, ad spend by day, channel and
 * campaign, typed or from a CSV by a sys-admin. An entry is never changed: a
 * correction ends it and adds a new one, so who said what and when is kept.
 * Entered only when somebody entered it: a missing one is missing, never 0.
 * 82Brands' own. RLS on with no policy.
 */
export const ruleEntry = pgTable('rule_entry', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  /** cost | cash | spend */
  kind: text('kind').notNull(),
  /** The day it is for; a cost's is the first of its month */
  day: date('day').notNull(),
  /** A cost's line (people, scouts, …), a cash account (bank, paystack), or the channel, as bookings' links name it (instagram) */
  line: text('line').notNull(),
  /** Ad spend's campaign, as the link names it; '' when it is for the channel as a whole, and for the other kinds */
  campaign: text('campaign').notNull().default(''),
  amountPesewas: bigint('amount_pesewas', { mode: 'number' }).notNull(),
  /** typed | csv */
  how: text('how').notNull(),
  enteredBy: uuid('entered_by').references(() => user.id, { onDelete: 'set null' }),
  enteredAt: timestamp('entered_at', { withTimezone: true }).defaultNow().notNull(),
  /** Corrected or taken off: no longer counts */
  endedAt: timestamp('ended_at', { withTimezone: true }),
  endedBy: uuid('ended_by').references(() => user.id, { onDelete: 'set null' })
}, t => [
  uniqueIndex('rule_entry_one_live_idx').on(t.organizationId, t.kind, t.day, t.line, t.campaign).where(sql`${t.endedAt} is null`),
  index('rule_entry_day_idx').on(t.kind, t.day),
  check('rule_entry_kind_check', sql`(${t.kind} = 'cost' and ${t.line} in ('people', 'scouts', 'marketing', 'tools', 'legal', 'one_offs') and extract(day from ${t.day}) = 1) or (${t.kind} = 'cash' and ${t.line} in ('bank', 'paystack')) or (${t.kind} = 'spend' and ${t.line} ~ '^[a-z0-9._-]{1,60}$')`),
  check('rule_entry_campaign_check', sql`${t.campaign} ~ '^[a-z0-9._-]{0,60}$' and (${t.kind} = 'spend' or ${t.campaign} = '')`),
  check('rule_entry_amount_check', sql`${t.amountPesewas} between 0 and 100000000000`),
  check('rule_entry_how_check', sql`${t.how} in ('typed', 'csv')`)
])
