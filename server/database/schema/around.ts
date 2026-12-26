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
 * after the trip (`keepDays`), with their tables, asks and chats (#982); the
 * day they said they are 18 or over, and to which words, stays with the
 * booking, and so do who they blocked and what became of a report.
 * See docs/code/68-people-around.md.
 */
import { boolean, check, date, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { booking, bookingLine } from './booking'
import { user } from './auth'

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
  /** The first yes, kept whatever comes after: from then on the two have a chat, open or not (#982) */
  firstYesAt: timestamp('first_yes_at', { withTimezone: true }),
  /** When each last had the chat open (#982): what came since is new to them */
  askerReadAt: timestamp('asker_read_at', { withTimezone: true }),
  openerReadAt: timestamp('opener_read_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('around_ask_once').on(t.tableId, t.personId),
  index('around_ask_person_idx').on(t.personId),
  check('around_ask_answer_check', sql`${t.answer} is null or ${t.answer} in ('yes', 'no')`),
  check('around_ask_answered_check', sql`(${t.answer} is null) = (${t.answeredAt} is null)`)
])

/** What is left out of a message before it is kept (D409) */
export const AROUND_LEFT_OUT = ['number', 'email', 'link'] as const

/** A message between the two people of an ask that was given a yes (#982). Kept without the numbers, emails and links in it, which are kept nowhere */
export const aroundMessage = pgTable('around_message', {
  /** Made on the phone that sends it, so that a send tried again is one message */
  id: uuid('id').primaryKey(),
  askId: uuid('ask_id').notNull().references(() => aroundAsk.id, { onDelete: 'cascade' }),
  personId: uuid('person_id').notNull().references(() => aroundPerson.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  leftOut: jsonb('left_out').$type<Array<typeof AROUND_LEFT_OUT[number]>>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('around_message_ask_idx').on(t.askId, t.createdAt),
  check('around_message_body_check', sql`char_length(${t.body}) between 1 and 1000`)
])

/**
 * One person keeping another away: neither sees the other, on this trip or
 * another. Never undone by a guest. Held by keyed hashes of the numbers and
 * emails both booked with, which outlast the rows they came from: a new trip
 * by email alone, or a guest forgotten since, changes nothing.
 */
export const aroundBlock = pgTable('around_block', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  byPersonId: uuid('by_person_id').notNull().references(() => aroundPerson.id, { onDelete: 'cascade' }),
  aboutPersonId: uuid('about_person_id').notNull().references(() => aroundPerson.id, { onDelete: 'cascade' }),
  byKeys: jsonb('by_keys').$type<string[]>().notNull(),
  aboutKeys: jsonb('about_keys').$type<string[]>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('around_block_once').on(t.byPersonId, t.aboutPersonId),
  index('around_block_about_idx').on(t.aboutPersonId)
])

/**
 * A report, read by 82Brands' admins (#982, D409). Whoever it is about is out
 * of sight from the moment it is written until an outcome is given, and for
 * good after `off`. The chat may be gone before the row: the reason, the
 * outcome and who gave it stay, and name nobody.
 */
export const aroundReport = pgTable('around_report', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  askId: uuid('ask_id').references(() => aroundAsk.id, { onDelete: 'set null' }),
  /** The message it was made from; null from the top of the chat */
  messageId: uuid('message_id').references(() => aroundMessage.id, { onDelete: 'set null' }),
  byPersonId: uuid('by_person_id').notNull().references(() => aroundPerson.id, { onDelete: 'cascade' }),
  aboutPersonId: uuid('about_person_id').notNull().references(() => aroundPerson.id, { onDelete: 'cascade' }),
  /** Whoever it is about, by keyed hashes, as a block is */
  aboutKeys: jsonb('about_keys').$type<string[]>().notNull(),
  /** They are out of sight while it waits. Not for one more report by someone whose last about them came to nothing: it is read, and hides nobody */
  hides: boolean('hides').notNull().default(true),
  /** A key of REPORT_REASONS */
  reason: text('reason').notNull(),
  /** The first admin to open the chat: no outcome before it */
  openedAt: timestamp('opened_at', { withTimezone: true }),
  /** back: seen again; off: kept off. Null while it waits */
  outcome: text('outcome'),
  note: text('note'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decidedBy: uuid('decided_by').references(() => user.id, { onDelete: 'set null' }),
  /** email (handed on, or held by the outbox, D88) | none (nowhere to send) */
  notifiedVia: text('notified_via'),
  notifiedAt: timestamp('notified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('around_report_waiting').on(t.askId, t.byPersonId).where(sql`${t.outcome} is null`),
  index('around_report_about_idx').on(t.aboutPersonId),
  check('around_report_outcome_check', sql`${t.outcome} is null or ${t.outcome} in ('back', 'off')`),
  check('around_report_decided_check', sql`(${t.outcome} is null) = (${t.decidedAt} is null)`)
])
