/**
 * @fileoverview Ratings from guests who went (#742, D334)
 *
 * One rating a booking for each product on it, given on the booking page
 * after the trip. It belongs to the host (D24): RLS on, its members read,
 * only the server writes. It holds no name or contact; the booking does.
 * docs/code/34-bookings.md
 */
import { sql } from 'drizzle-orm'
import { check, foreignKey, index, pgTable, smallint, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { booking } from './booking'
import { product } from './catalogue'
import { organization } from './organization'

export const tripRating = pgTable('trip_rating', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  productId: uuid('product_id').notNull(),
  stars: smallint('stars').notNull(),
  /** The stars it counts for in what guests see (#1202, D523): null until it is in, and its old ones after a change, until several move together */
  shownStars: smallint('shown_stars'),
  /** The guest's own words, phone numbers and emails taken out. Cleared when the guest is forgotten (D125); never logged */
  words: text('words'),
  /** none | waiting (to be read) | shown | private */
  wordsState: text('words_state').notNull().default('none'),
  /** names_someone | abusive | not_about_it, for words kept private */
  privateReason: text('private_reason'),
  /** When the words were written: whoever reads them answers for these, not newer ones */
  wordsAt: timestamp('words_at', { withTimezone: true }),
  readBy: uuid('read_by').references(() => user.id, { onDelete: 'set null' }),
  readAt: timestamp('read_at', { withTimezone: true }),
  /** Not a real guest's (a test booking): left out of the average by 82Brands, with why */
  leftOutAt: timestamp('left_out_at', { withTimezone: true }),
  leftOutReason: text('left_out_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('trip_rating_once').on(t.bookingId, t.productId),
  foreignKey({ name: 'trip_rating_booking_same_org_fk', columns: [t.bookingId, t.organizationId], foreignColumns: [booking.id, booking.organizationId] }).onDelete('cascade'),
  foreignKey({ name: 'trip_rating_product_same_org_fk', columns: [t.productId, t.organizationId], foreignColumns: [product.id, product.organizationId] }).onDelete('cascade'),
  index('trip_rating_product_idx').on(t.productId, t.createdAt),
  index('trip_rating_waiting_idx').on(t.organizationId).where(sql`${t.wordsState} = 'waiting'`),
  check('trip_rating_stars_check', sql`${t.stars} between 1 and 5`),
  check('trip_rating_shown_stars_check', sql`${t.shownStars} between 1 and 5`),
  check('trip_rating_words_check', sql`(${t.wordsState} = 'none') = (${t.words} is null) and coalesce(char_length(${t.words}), 0) <= 400 and ${t.wordsState} in ('none', 'waiting', 'shown', 'private')`),
  check('trip_rating_private_check', sql`(${t.wordsState} = 'private') = (${t.privateReason} is not null) and (${t.privateReason} is null or ${t.privateReason} in ('names_someone', 'abusive', 'not_about_it'))`),
  check('trip_rating_left_out_check', sql`(${t.leftOutAt} is null) = (${t.leftOutReason} is null)`)
])
