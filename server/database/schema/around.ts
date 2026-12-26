/**
 * @fileoverview People around (#935, D384, D387)
 *
 * A guest with a paid booking turns it on for that trip. Everything about the
 * trip (its days, its status, its occasion) is read from the booking each
 * time, so a cancelled or moved trip needs nothing done here.
 *
 * It belongs to no tenant: a guest's choice to meet people is not their
 * host's or a partner's to read. RLS is on with no policy, and only the
 * server reads and writes.
 *
 * Personal data: a first name and what they are up for. Both go some days
 * after the trip (`keepDays`), with their tables and asks; the day they said
 * they are 18 or over, and to which words, stays with the booking.
 * See docs/code/68-people-around.md.
 */
import { check, date, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { booking, bookingLine } from './booking'

export const aroundPerson = pgTable('around_person', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  bookingId: uuid('booking_id').notNull().unique().references(() => booking.id, { onDelete: 'cascade' }),
  /** As they gave it; empty once forgotten */
  firstName: text('first_name').notNull(),
  /** Keys of UPS, the ones they picked */
  ups: jsonb('ups').$type<string[]>().notNull(),
  /** Days before the trip others can see them */
  daysBefore: integer('days_before').notNull(),
  /** When they said they are 18 or over, and the version of the words (Josh, 26 December) */
  adultAt: timestamp('adult_at', { withTimezone: true }).notNull(),
  adultVersion: text('adult_version').notNull(),
  /** Turned off by them */
  offAt: timestamp('off_at', { withTimezone: true }),
  forgottenAt: timestamp('forgotten_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('around_person_on_idx').on(t.bookingId).where(sql`${t.offAt} is null and ${t.forgottenAt} is null`),
  check('around_person_days_check', sql`${t.daysBefore} between 0 and 14`),
  check('around_person_name_check', sql`char_length(${t.firstName}) between 1 and 30 or ${t.forgottenAt} is not null`)
])

/** An open table: seats beside someone at something they have booked. What, when and with whom come from the booking's line */
export const aroundTable = pgTable('around_table', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  personId: uuid('person_id').notNull().references(() => aroundPerson.id, { onDelete: 'cascade' }),
  lineId: uuid('line_id').notNull().references(() => bookingLine.id, { onDelete: 'cascade' }),
  /** The key of UPS it is under */
  up: text('up').notNull(),
  /** How many more people they would like */
  seats: integer('seats').notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('around_table_line_open').on(t.lineId).where(sql`${t.closedAt} is null`),
  index('around_table_person_idx').on(t.personId),
  check('around_table_seats_check', sql`${t.seats} between 1 and 10`)
])

/** Someone asking for a seat. One ask a table: a no is not asked again */
export const aroundAsk = pgTable('around_ask', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  tableId: uuid('table_id').notNull().references(() => aroundTable.id, { onDelete: 'cascade' }),
  personId: uuid('person_id').notNull().references(() => aroundPerson.id, { onDelete: 'cascade' }),
  /** The day it was on when they asked: a table that moves says so */
  forDate: date('for_date').notNull(),
  /** yes | no; null while the one who opened it hasn't said */
  answer: text('answer'),
  answeredAt: timestamp('answered_at', { withTimezone: true }),
  /** They changed their mind, or turned it off */
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('around_ask_once').on(t.tableId, t.personId),
  index('around_ask_person_idx').on(t.personId),
  check('around_ask_answer_check', sql`${t.answer} is null or ${t.answer} in ('yes', 'no')`),
  check('around_ask_answered_check', sql`(${t.answer} is null) = (${t.answeredAt} is null)`)
])
