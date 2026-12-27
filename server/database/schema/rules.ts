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
import { bigint, check, date, index, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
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
  check('rule_measure_words_check', sql`${t.measure} ~ '^[a-z][a-z0-9_]{2,60}$' and ${t.part} ~ '^[a-z0-9_.:-]{0,120}$' and (${t.why} is null or ${t.why} ~ '^[a-z_]{3,40}$')`),
  check('rule_measure_unit_check', sql`${t.unit} in ('bp', 'pesewas', 'count', 'days', 'hours', 'hundredths')`)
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
