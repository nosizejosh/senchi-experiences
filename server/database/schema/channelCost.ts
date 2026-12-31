/**
 * What ads cost and what they are for (#1097, D501, D502). `ad_campaign` says
 * which product a channel's campaign sells, under the names its links carry,
 * so its spend can be held against what that product's own bookings leave us.
 * `ad_spend` is what Meta says each of its days cost; what a person typed or
 * loaded is in `rule_entry` and stands before it (D432).
 *
 * 82Brands' own. RLS on with no policy: only the server reads them, for
 * sys-admins. No guest is in either. docs/code/90-channel-cost.md
 */
import { sql } from 'drizzle-orm'
import { bigint, check, date, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { product } from './catalogue'
import { organization } from './organization'

export const adCampaign = pgTable('ad_campaign', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Always the platform organisation; the server sets it */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  /** The channel and the campaign as bookings keep them from their links (utm_source, utm_campaign) */
  channel: text('channel').notNull(),
  campaign: text('campaign').notNull(),
  /** What it sells; null once that product is deleted, and then nobody can say what it may cost */
  productId: uuid('product_id').references(() => product.id, { onDelete: 'set null' }),
  /** The ratings it had when this was logged, and how many R9 asked for then */
  ratings: integer('ratings').notNull(),
  ratingsNeeded: integer('ratings_needed').notNull(),
  startedOn: date('started_on').notNull(),
  /** The last day it ran; empty while it runs */
  endedOn: date('ended_on'),
  /** Its ad set at Meta, when the app may read and pause it */
  adSetId: text('ad_set_id'),
  /** The last day Meta's spend was read for, and what went wrong with the last try, in our words */
  readTo: date('read_to'),
  readAt: timestamp('read_at', { withTimezone: true }),
  readProblem: text('read_problem'),
  loggedBy: uuid('logged_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  endedBy: uuid('ended_by').references(() => user.id, { onDelete: 'set null' })
}, t => [
  uniqueIndex('ad_campaign_one_live_idx').on(t.organizationId, t.channel, t.campaign).where(sql`${t.endedOn} is null`),
  uniqueIndex('ad_campaign_one_ad_set_idx').on(t.organizationId, t.adSetId).where(sql`${t.endedOn} is null and ${t.adSetId} is not null`),
  index('ad_campaign_product_idx').on(t.productId),
  check('ad_campaign_names_check', sql`${t.channel} ~ '^[a-z0-9._-]{1,60}$' and ${t.campaign} ~ '^[a-z0-9._-]{1,60}$'`),
  check('ad_campaign_ad_set_check', sql`${t.adSetId} is null or ${t.adSetId} ~ '^[0-9]{5,25}$'`),
  check('ad_campaign_days_check', sql`${t.endedOn} is null or ${t.endedOn} >= ${t.startedOn}`),
  // R9 (D430): never logged with fewer ratings than were asked for
  check('ad_campaign_ratings_check', sql`${t.ratingsNeeded} >= 1 and ${t.ratings} >= ${t.ratingsNeeded}`)
])

export const adSpend = pgTable('ad_spend', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  campaignId: uuid('campaign_id').notNull().references(() => adCampaign.id, { onDelete: 'cascade' }),
  day: date('day').notNull(),
  amountPesewas: bigint('amount_pesewas', { mode: 'number' }).notNull(),
  /** As Meta said it, in millionths of the ad account's own money */
  micros: bigint('micros', { mode: 'number' }).notNull(),
  currency: text('currency').notNull(),
  readAt: timestamp('read_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('ad_spend_once').on(t.campaignId, t.day),
  check('ad_spend_amount_check', sql`${t.amountPesewas} between 0 and 100000000000 and ${t.micros} >= 0`),
  check('ad_spend_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`)
])
