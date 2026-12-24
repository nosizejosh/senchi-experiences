/**
 * @fileoverview Channel calendars (#65, D323)
 *
 * A stay sold on Airbnb, Booking.com or another channel as well as here:
 * the calendar link the channel gives us, the nights it shows as taken, the
 * nights we have told it are taken, and nights sold to more parties than
 * there are rooms. A channel's link opens that channel's calendar to anyone
 * who has it, so it is kept on the server, never sent to a page or a log.
 * Nothing about a guest is kept from a channel.
 *
 * RLS on with no policy: only the server reads and writes. The rules are in
 * layers/booking/shared/utils/channels.ts. See docs/code/66-channel-calendars.md.
 */
import { boolean, check, date, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { organization } from './organization'
import { product } from './catalogue'

const at = (name: string) => timestamp(name, { withTimezone: true })

export const channelFeed = pgTable('channel_feed', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull(),
  channel: text('channel', { enum: ['airbnb', 'booking', 'other'] }).notNull(),
  /** What the host calls it; the channel's own name for Airbnb and Booking.com */
  name: text('name').notNull(),
  /** Server only: anyone with it can read that calendar */
  importUrl: text('import_url').notNull(),
  /** Dates closed by hand there close them here too (Airbnb only: Booking.com can't be told apart) */
  closedCounts: boolean('closed_counts').notNull().default(true),
  /** Goes up by one to give the channel a new link of ours; the old one stops working */
  linkVersion: integer('link_version').notNull().default(1),
  lastTriedAt: at('last_tried_at'),
  lastReadAt: at('last_read_at'),
  /** Why the last read failed, in our words; never the link */
  lastError: text('last_error'),
  /** When the host was told it can't be read; cleared by the next good read */
  alertedAt: at('alerted_at'),
  /** When the channel last read ours */
  exportedAt: at('exported_at'),
  exportAlertedAt: at('export_alerted_at'),
  createdAt: at('created_at').defaultNow().notNull()
}, t => [
  foreignKey({ name: 'channel_feed_product_same_org_fk', columns: [t.productId, t.organizationId], foreignColumns: [product.id, product.organizationId] }).onDelete('cascade'),
  unique('channel_feed_id_org_unique').on(t.id, t.organizationId),
  // One listing of each on Airbnb and Booking.com; the same link never feeds two stays
  uniqueIndex('channel_feed_product_channel_idx').on(t.productId, t.channel).where(sql`${t.channel} <> 'other'`),
  uniqueIndex('channel_feed_org_url_idx').on(t.organizationId, t.importUrl),
  check('channel_feed_channel_check', sql`${t.channel} in ('airbnb', 'booking', 'other')`),
  check('channel_feed_version_check', sql`${t.linkVersion} > 0`)
])

/** A night a channel shows as taken, as of its last good read */
export const channelNight = pgTable('channel_night', {
  feedId: uuid('feed_id').notNull(),
  onDate: date('on_date').notNull(),
  organizationId: uuid('organization_id').notNull(),
  /** booking, closed, or unclear where the channel doesn't say */
  kind: text('kind', { enum: ['booking', 'closed', 'unclear'] }).notNull(),
  /** The first night of the channel's event it is in: tells two of its bookings in a row apart */
  eventOn: date('event_on').notNull(),
  firstSeenAt: at('first_seen_at').defaultNow().notNull()
}, t => [
  primaryKey({ columns: [t.feedId, t.onDate] }),
  foreignKey({ name: 'channel_night_feed_same_org_fk', columns: [t.feedId, t.organizationId], foreignColumns: [channelFeed.id, channelFeed.organizationId] }).onDelete('cascade'),
  check('channel_night_kind_check', sql`${t.kind} in ('booking', 'closed', 'unclear')`)
])

/** A night we have told a channel is taken: what tells its echo of ours from a booking of its own */
export const channelServed = pgTable('channel_served', {
  feedId: uuid('feed_id').notNull(),
  onDate: date('on_date').notNull(),
  organizationId: uuid('organization_id').notNull(),
  firstServedAt: at('first_served_at').notNull(),
  /** When we stopped saying so; null while we still do */
  droppedAt: at('dropped_at')
}, t => [
  primaryKey({ columns: [t.feedId, t.onDate] }),
  foreignKey({ name: 'channel_served_feed_same_org_fk', columns: [t.feedId, t.organizationId], foreignColumns: [channelFeed.id, channelFeed.organizationId] }).onDelete('cascade')
])

/** A night with more parties than rooms, by the stay at the top of a shared space (#274) */
export const stayClash = pgTable('stay_clash', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull(),
  onDate: date('on_date').notNull(),
  /** Who: booking codes and channels, by stay; no guest */
  parties: jsonb('parties').$type<Array<{ productId: string, name: string, via: 'here' | 'airbnb' | 'booking' | 'other', channelName?: string, code?: string }>>().notNull(),
  firstSeenAt: at('first_seen_at').defaultNow().notNull(),
  /** Set when the night fits again */
  resolvedAt: at('resolved_at'),
  /** Someone has seen to it; a change of who starts it again */
  handled: boolean('handled').notNull().default(false),
  handledBy: text('handled_by'),
  notifiedVia: text('notified_via'),
  notifiedAt: at('notified_at'),
  notifyError: text('notify_error')
}, t => [
  foreignKey({ name: 'stay_clash_product_same_org_fk', columns: [t.productId, t.organizationId], foreignColumns: [product.id, product.organizationId] }).onDelete('cascade'),
  uniqueIndex('stay_clash_open_idx').on(t.productId, t.onDate).where(sql`${t.resolvedAt} is null`),
  index('stay_clash_org_idx').on(t.organizationId, t.onDate),
  check('stay_clash_via_check', sql`${t.notifiedVia} is null or ${t.notifiedVia} in ('email', 'none')`)
])
