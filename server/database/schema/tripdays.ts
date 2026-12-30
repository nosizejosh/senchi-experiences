/**
 * @fileoverview Trip days (#1112, D474, D475): who is on duty, who was called
 * and whether they answered, and who drives each pick-up.
 *
 * The roster and the calls are 82Brands' own. A driver belongs to a booking's
 * stop, so to its host. All have RLS on and no policy: only the server reads
 * them. Names and numbers here are never logged. docs/code/82-trip-days.md
 */
import { sql } from 'drizzle-orm'
import { boolean, check, date, foreignKey, index, integer, jsonb, pgTable, smallint, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'
import { booking, bookingLine } from './booking'

/** Someone who can be on duty: one of 82Brands' team, called in this order on these days of the week. Taken off, the row ends and stays, so an old call still says who it was */
export const dutyPerson = pgTable('duty_person', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Always the platform organisation; the server sets it */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  userId: uuid('user_id').references(() => user.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  /** Where a call goes, as +233…; never logged, and gone once they are off the roster */
  phone: text('phone'),
  /** 1 is called first */
  position: smallint('position').notNull(),
  /** 0 = Sunday … 6 = Saturday */
  weekdays: smallint('weekdays').array().notNull().default(sql`'{0,1,2,3,4,5,6}'::smallint[]`),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  uniqueIndex('duty_person_once').on(t.organizationId, t.userId).where(sql`${t.endedAt} is null`),
  check('duty_person_check', sql`char_length(${t.name}) between 1 and 120 and (${t.endedAt} is not null or ${t.phone} is not null) and (${t.phone} is null or ${t.phone} ~ '^\\+[1-9][0-9]{7,14}$') and ${t.position} between 1 and 50`),
  check('duty_person_weekdays_check', sql`cardinality(${t.weekdays}) between 1 and 7 and ${t.weekdays} <@ array[0,1,2,3,4,5,6]::smallint[]`)
])

/** One day whose order isn't the usual one: a swap, a holiday */
export const dutyDay = pgTable('duty_day', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  onDate: date('on_date').notNull(),
  /** duty_person ids, first called first */
  people: jsonb('people').$type<string[]>().notNull(),
  setBy: uuid('set_by').references(() => user.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('duty_day_once').on(t.organizationId, t.onDate),
  check('duty_day_people_check', sql`jsonb_typeof(${t.people}) = 'array' and jsonb_array_length(${t.people}) between 1 and 50`)
])

/**
 * A call to whoever is on duty, about one thing. `step` counts the calls made;
 * the next goes to the next person at `next_at` until somebody takes it.
 *
 * calling | taken | nobody (everyone was called as often as the settings say)
 * | over (sorted by itself before anyone took it)
 */
export const DUTY_CALL_STATUSES = ['calling', 'taken', 'nobody', 'over'] as const
export const DUTY_CALL_KINDS = ['stop_unconfirmed', 'driver_missing', 'incident'] as const
export const dutyCall = pgTable('duty_call', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  kind: text('kind').$type<typeof DUTY_CALL_KINDS[number]>().notNull(),
  /** What it is about: stop:<line id>, incident:<id> */
  subject: text('subject').notNull(),
  bookingId: uuid('booking_id').references(() => booking.id, { onDelete: 'set null' }),
  /** The playbook's run that asked for it (`rule_run.id`); null when a person did */
  runId: uuid('run_id').unique(),
  /** What the call says: the stop and the booking's code, never a guest */
  title: text('title').notNull(),
  what: text('what').notNull(),
  status: text('status').$type<typeof DUTY_CALL_STATUSES[number]>().notNull().default('calling'),
  /** Who is called and in which order, as the roster was when it began */
  people: jsonb('people').$type<string[]>().notNull(),
  /** The settings it began under */
  waitMinutes: smallint('wait_minutes').notNull(),
  rounds: smallint('rounds').notNull(),
  step: integer('step').notNull().default(0),
  nextAt: timestamp('next_at', { withTimezone: true }),
  takenBy: uuid('taken_by').references(() => user.id, { onDelete: 'set null' }),
  takenAt: timestamp('taken_at', { withTimezone: true }),
  /** The team was told that nobody answered */
  toldAt: timestamp('told_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  // One call about one thing at a time, whoever else asks for it
  uniqueIndex('duty_call_once').on(t.kind, t.subject).where(sql`${t.status} = 'calling'`),
  index('duty_call_subject_idx').on(t.subject, t.createdAt),
  check('duty_call_kind_check', sql`${t.kind} in ('stop_unconfirmed', 'driver_missing', 'incident') and ${t.subject} ~ '^(stop|incident):[0-9a-f-]{36}$'`),
  check('duty_call_status_check', sql`${t.status} in ('calling', 'taken', 'nobody', 'over') and (${t.status} = 'taken') = (${t.takenAt} is not null)`),
  check('duty_call_counts_check', sql`${t.waitMinutes} between 1 and 240 and ${t.rounds} between 1 and 20 and ${t.step} >= 0`)
])

/** Who drives one pick-up (R27). A change is a new version, so the guest is told again; taken away some days after the trip */
export const tripDriver = pgTable('trip_driver', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The booking's host */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  bookingLineId: uuid('booking_line_id').notNull().unique(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  /** "White Toyota Hiace, GR 1234-24" */
  car: text('car').notNull(),
  version: integer('version').notNull().default(1),
  /** The version the guest has, and how: sent, or a person said it */
  toldVersion: integer('told_version'),
  /** The day of the pick-up they were told: a trip that has moved since needs telling again */
  toldFor: date('told_for'),
  toldAt: timestamp('told_at', { withTimezone: true }),
  toldByHand: boolean('told_by_hand').notNull().default(false),
  byPartner: boolean('by_partner').notNull().default(false),
  enteredBy: uuid('entered_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  foreignKey({
    name: 'trip_driver_line_same_org_fk',
    columns: [t.bookingLineId, t.organizationId],
    foreignColumns: [bookingLine.id, bookingLine.organizationId]
  }).onDelete('cascade'),
  check('trip_driver_words_check', sql`char_length(${t.name}) between 2 and 80 and ${t.phone} ~ '^\\+[1-9][0-9]{7,14}$' and char_length(${t.car}) between 2 and 80`)
])
