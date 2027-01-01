/**
 * @fileoverview Public hunts sold by the ticket (#1114, D517)
 *
 * A `hunt_ticket` is one dated hunt on sale: a product of its own, priced per
 * player, on one day, with a least and a most number. The bookings, holds,
 * payments and refunds are the booking layer's; this keeps what was promised
 * (what happens when too few have paid by the cutoff) and what became of it.
 * `hunt_ticket_booking` is the list of bookings to move or refund, written
 * once the day has closed and before any is touched, so a server that stops
 * half way goes on where it was.
 *
 * Only the server reads and writes: RLS is on with no policy. No guest's
 * name or contact is kept here. docs/code/67-go-hunts.md
 */
import { boolean, check, date, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { booking } from './booking'
import { product } from './catalogue'
import { organization } from './organization'

/** `moving` and `refunding`: decided, and its bookings are being gone through */
export const HUNT_TICKET_STATUSES = ['on_sale', 'going', 'moving', 'refunding', 'refunded'] as const
export type HuntTicketStatus = typeof HUNT_TICKET_STATUSES[number]

export const huntTicket = pgTable('hunt_ticket', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host that sells it, as its product's and its bookings' */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  productId: uuid('product_id').notNull(),
  status: text('status').$type<HuntTicketStatus>().notNull().default('on_sale'),
  onDate: date('on_date').notNull(),
  /** 'HH:MM', Ghana time */
  starts: text('starts').notNull(),
  ends: text('ends').notNull(),
  least: integer('least').notNull(),
  most: integer('most').notNull(),
  /** When it is decided whether enough have paid */
  decideAt: timestamp('decide_at', { withTimezone: true }).notNull(),
  /** What happens when too few have: said before anyone pays, and never changed after */
  ifShort: text('if_short').$type<'move' | 'refund'>().notNull(),
  moveTo: date('move_to'),
  /** The day it was first sold for, once it has moved. It moves once: short again, everyone is refunded */
  movedFrom: date('moved_from'),
  /** Said on its page before anyone buys (#1336) */
  prize: text('prize'),
  /** The settings it was put on sale under (System → Planner, Hunts by the ticket) */
  rules: jsonb('rules').$type<Record<string, number | string>>().notNull(),
  /** Tickets paid for when it was decided */
  soldThen: integer('sold_then'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  /** It goes ahead, and every ticket holder has been told so, as its page promised (#1336) */
  goingToldAt: timestamp('going_told_at', { withTimezone: true }),
  /** Called off by a person: why, as the ticket holders read it */
  calledOff: text('called_off'),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  foreignKey({ name: 'hunt_ticket_product_same_org_fk', columns: [t.productId, t.organizationId], foreignColumns: [product.id, product.organizationId] }).onDelete('restrict'),
  // One a product at a time; `openTicket()` sees to one that is going ahead, whose day ends it
  uniqueIndex('hunt_ticket_one_standing').on(t.productId).where(sql`${t.status} in ('on_sale', 'moving', 'refunding')`),
  index('hunt_ticket_decide_idx').on(t.status, t.decideAt),
  check('hunt_ticket_status_check', sql`${t.status} in ('on_sale', 'going', 'moving', 'refunding', 'refunded')`),
  check('hunt_ticket_numbers_check', sql`${t.least} between 2 and ${t.most} and ${t.most} <= 60`),
  check('hunt_ticket_times_check', sql`${t.starts} ~ '^[0-2][0-9]:[0-5][0-9]$' and ${t.ends} > ${t.starts}`),
  check('hunt_ticket_short_check', sql`${t.ifShort} in ('move', 'refund') and (${t.ifShort} = 'move') = (${t.moveTo} is not null) and (${t.moveTo} is null or ${t.moveTo} > ${t.onDate})`)
])

export const huntTicketBooking = pgTable('hunt_ticket_booking', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  ticketId: uuid('ticket_id').notNull().references(() => huntTicket.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull().references(() => booking.id, { onDelete: 'restrict' }),
  toDo: text('to_do').$type<'move' | 'refund'>().notNull(),
  /** The day the booking was for when it was decided */
  fromDate: date('from_date').notNull(),
  /** `due`: still to do. `raised`: a person does it, and it says why in money that needs attention */
  state: text('state').$type<'due' | 'done' | 'raised'>().notNull().default('due'),
  /** It had been paid for, in part or whole, when it was decided */
  paid: boolean('paid').notNull(),
  tries: integer('tries').notNull().default(0),
  triedAt: timestamp('tried_at', { withTimezone: true }),
  /** The guest was told, or can't be; null while a message is still to go */
  toldAt: timestamp('told_at', { withTimezone: true }),
  doneAt: timestamp('done_at', { withTimezone: true }),
  /** Moved, and the guest asked for their money back in time (#1336): they have no ticket from then, and all of it goes back whenever staff cancel it */
  askedBackAt: timestamp('asked_back_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('hunt_ticket_booking_once').on(t.ticketId, t.bookingId, t.fromDate),
  index('hunt_ticket_booking_state_idx').on(t.state, t.toldAt),
  index('hunt_ticket_booking_booking_idx').on(t.bookingId),
  check('hunt_ticket_booking_check', sql`${t.toDo} in ('move', 'refund') and ${t.state} in ('due', 'done', 'raised') and (${t.state} = 'due') = (${t.doneAt} is null)`)
])
