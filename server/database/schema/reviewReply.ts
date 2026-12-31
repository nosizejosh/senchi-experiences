/**
 * @fileoverview Replies to what guests wrote about a trip (#1098, D492)
 *
 * One live reply a booking, for everything it has written that nobody has
 * answered. It belongs to the host (D24): RLS on, its members read, only the
 * server writes. The words are ours, with [guest] for the name; they go when
 * the guest is forgotten. docs/code/87-review-replies.md
 */
import { sql } from 'drizzle-orm'
import { check, foreignKey, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { booking } from './booking'
import { organization } from './organization'
import { approval } from './rules'

export const reviewReply = pgTable('review_reply', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  /** What it answers: each rating with when its words were written, to the microsecond, and the stars it was drafted for. Nothing else counts as answered by it */
  covers: jsonb('covers').$type<Array<{ rating: string, at: string, stars: number }>>().notNull(),
  /** Null once dropped before a yes, or once the guest is forgotten */
  message: text('message'),
  /** written (waits for a yes, or was declined: its approval says) | ready (copied and sent by a person) | sent | dropped (they wrote again; one approved by then can still turn out to have been sent) */
  status: text('status').$type<'written' | 'ready' | 'sent' | 'dropped'>().notNull().default('written'),
  approvalId: uuid('approval_id').references(() => approval.id, { onDelete: 'set null' }),
  readyBy: uuid('ready_by').references(() => user.id, { onDelete: 'set null' }),
  readyAt: timestamp('ready_at', { withTimezone: true }),
  /** Who says they sent it */
  sentBy: uuid('sent_by').references(() => user.id, { onDelete: 'set null' }),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  uniqueIndex('review_reply_live_idx').on(t.bookingId).where(sql`${t.status} in ('written', 'ready')`),
  index('review_reply_booking_idx').on(t.bookingId, t.createdAt),
  index('review_reply_org_idx').on(t.organizationId),
  foreignKey({ name: 'review_reply_booking_same_org_fk', columns: [t.bookingId, t.organizationId], foreignColumns: [booking.id, booking.organizationId] }).onDelete('cascade'),
  check('review_reply_status_check', sql`${t.status} in ('written', 'ready', 'sent', 'dropped')`),
  check('review_reply_sent_check', sql`(${t.status} = 'sent') = (${t.sentAt} is not null)`),
  check('review_reply_message_check', sql`coalesce(char_length(${t.message}), 0) <= 1500 and (${t.status} not in ('written', 'ready') or ${t.message} is not null)`)
])
