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
import { bigint, check, date, index, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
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
