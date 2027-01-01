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
import { vehicle } from './fleet'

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
export const DUTY_CALL_KINDS = ['stop_unconfirmed', 'driver_missing', 'incident', 'field_report', 'check_out'] as const
export const dutyCall = pgTable('duty_call', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  kind: text('kind').$type<typeof DUTY_CALL_KINDS[number]>().notNull(),
  /** What it is about: stop:<line id>, incident:<id>, report:<id> of a scout's, checkin:<id> of one who isn't back (#1108) */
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
  check('duty_call_kind_check', sql`${t.kind} in ('stop_unconfirmed', 'driver_missing', 'incident', 'field_report', 'check_out') and ${t.subject} ~ '^(stop|incident|report|checkin):[0-9a-f-]{36}$'`),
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

/**
 * Which car goes for a booked ride, and who drives it (#1123, D533): one
 * standing choice for each car the ride needs. A choice is for the day it was
 * made for: a ride that moves needs choosing again. A smaller car than was
 * booked waits for the guest's yes (D534). Ended rows stay: what the guest
 * agreed to is read from them. No plate here: it is the car's own.
 */
export const rideCar = pgTable('ride_car', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The booking's host */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  bookingLineId: uuid('booking_line_id').notNull(),
  /** 1, 2…: a ride sold as two cars has two */
  no: smallint('no').notNull().default(1),
  /** Whose car it is, and the car */
  ownerId: uuid('owner_id').notNull(),
  vehicleId: uuid('vehicle_id').notNull(),
  /** Gone some days after the trip, as `trip_driver` is */
  driverName: text('driver_name'),
  driverPhone: text('driver_phone'),
  /** The day it was chosen for */
  forDate: date('for_date').notNull(),
  fit: text('fit').$type<'same' | 'bigger' | 'smaller'>().notNull(),
  /** chosen: it goes. asked: waiting for the guest. declined: they said no */
  status: text('status').$type<'chosen' | 'asked' | 'declined'>().notNull(),
  /** A smaller car's: what its owner is paid for it, what the guest gets back, and when the question closes */
  netPesewas: integer('net_pesewas'),
  backPesewas: integer('back_pesewas'),
  /** How much less than the booking's own price the ride costs its guest in this car, before any offer code, earlier yeses counted in: a second smaller car gives back only what is new */
  offPesewas: integer('off_pesewas'),
  askUntil: timestamp('ask_until', { withTimezone: true }),
  answeredAt: timestamp('answered_at', { withTimezone: true }),
  /** The requests in System → Approvals the money back waits in */
  approvals: text('approvals'),
  chosenBy: uuid('chosen_by').references(() => user.id, { onDelete: 'set null' }),
  /** Another was chosen, or the guest said no */
  endedAt: timestamp('ended_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  foreignKey({
    name: 'ride_car_line_same_org_fk',
    columns: [t.bookingLineId, t.organizationId],
    foreignColumns: [bookingLine.id, bookingLine.organizationId]
  }).onDelete('cascade'),
  foreignKey({
    name: 'ride_car_vehicle_same_owner_fk',
    columns: [t.vehicleId, t.ownerId],
    foreignColumns: [vehicle.id, vehicle.organizationId]
  }).onDelete('restrict'),
  uniqueIndex('ride_car_standing_idx').on(t.bookingLineId, t.no).where(sql`${t.endedAt} is null`),
  index('ride_car_owner_day_idx').on(t.ownerId, t.forDate),
  check('ride_car_fit_check', sql`${t.fit} in ('same', 'bigger', 'smaller') and ${t.status} in ('chosen', 'asked', 'declined') and ${t.no} between 1 and 50`),
  check('ride_car_driver_check', sql`(${t.driverName} is null) = (${t.driverPhone} is null) and (${t.driverName} is null or (char_length(${t.driverName}) between 2 and 80 and ${t.driverPhone} ~ '^\\+[1-9][0-9]{7,14}$'))`),
  // A smaller car always has its price and its question; a question is only ever about one, and a smaller car goes only once answered
  check('ride_car_smaller_check', sql`(${t.fit} = 'smaller') = (${t.askUntil} is not null) and (${t.fit} = 'smaller') = (${t.backPesewas} is not null) and (${t.fit} = 'smaller') = (${t.offPesewas} is not null) and coalesce(${t.offPesewas}, 0) >= 0 and coalesce(${t.backPesewas}, 0) >= 0 and coalesce(${t.netPesewas}, 0) >= 0 and (${t.status} = 'chosen' or ${t.fit} = 'smaller') and (${t.fit} <> 'smaller' or (${t.status} = 'asked') = (${t.answeredAt} is null))`)
])

/** What a runbook is about: a kind of trouble, or the numbers for an emergency */
export const RUNBOOK_KINDS = ['medical', 'partner_no_show', 'vehicle_breakdown', 'weather', 'late_guest', 'complaint', 'emergency'] as const
/**
 * Every version of every runbook (#1113, D476). The newest is what whoever is
 * on duty sees; none is changed or deleted, so its history is these rows. With
 * no row, the first version in code counts (`runbooks.ts`)
 */
export const runbookVersion = pgTable('runbook_version', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Always the platform organisation; the server sets it */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  kind: text('kind').$type<typeof RUNBOOK_KINDS[number]>().notNull(),
  /** 1 is the first edit; 0 is the version in code */
  version: integer('version').notNull(),
  content: jsonb('content').notNull(),
  reason: text('reason').notNull(),
  madeBy: uuid('made_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('runbook_version_once').on(t.organizationId, t.kind, t.version),
  check('runbook_version_check', sql`${t.kind} in ('medical', 'partner_no_show', 'vehicle_breakdown', 'weather', 'late_guest', 'complaint', 'emergency') and ${t.version} > 0 and char_length(${t.reason}) between 3 and 300 and jsonb_typeof(${t.content}) = 'object'`)
])

/**
 * Something that went wrong on a trip (#1113, D476). `told_at` is when somebody
 * first said so, `answered_at` when a person took it: R28 is the time between.
 * The steps are kept as they were that day. Words people typed are cleared when
 * the guest is forgotten; the rest stays for the corrective actions (#1126)
 */
export const tripIncident = pgTable('trip_incident', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host whose booking it is */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull().references(() => booking.id, { onDelete: 'restrict' }),
  bookingCode: text('booking_code').notNull(),
  lineId: uuid('line_id').notNull().references(() => bookingLine.id, { onDelete: 'restrict' }),
  /** Who ran the stop, as it was then; null for the host's own */
  partnerId: uuid('partner_id').references(() => organization.id, { onDelete: 'restrict' }),
  productId: uuid('product_id'),
  /** The stop, its day and its time, as they were */
  stop: text('stop').notNull(),
  onDate: date('on_date').notNull(),
  startTime: text('start_time').notNull(),
  kind: text('kind').notNull(),
  toldAt: timestamp('told_at', { withTimezone: true }).notNull(),
  openedBy: uuid('opened_by').references(() => user.id, { onDelete: 'set null' }),
  answeredAt: timestamp('answered_at', { withTimezone: true }),
  answeredBy: uuid('answered_by').references(() => user.id, { onDelete: 'set null' }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  closedBy: uuid('closed_by').references(() => user.id, { onDelete: 'set null' }),
  fault: text('fault'),
  /** What it came to, in a few words; never logged */
  outcome: text('outcome'),
  runbookVersion: integer('runbook_version').notNull(),
  steps: jsonb('steps').$type<Array<{ id: string, text: string, opens: string | null }>>().notNull(),
  message: text('message').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('trip_incident_open_once').on(t.lineId, t.kind).where(sql`${t.closedAt} is null`),
  index('trip_incident_told_idx').on(t.toldAt),
  index('trip_incident_partner_idx').on(t.partnerId, t.toldAt),
  check('trip_incident_check', sql`${t.kind} in ('medical', 'partner_no_show', 'vehicle_breakdown', 'weather', 'late_guest', 'complaint') and (${t.fault} is null or ${t.fault} in ('partner', 'us', 'guest', 'weather', 'nobody')) and (${t.closedAt} is null or (${t.fault} is not null and ${t.answeredAt} is not null)) and (${t.answeredAt} is null or ${t.answeredAt} >= ${t.toldAt})`)
])

/** What was done about it, in order: written once, by whom and when. `words` is what somebody typed */
export const tripIncidentEvent = pgTable('trip_incident_event', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  incidentId: uuid('incident_id').notNull().references(() => tripIncident.id, { onDelete: 'restrict' }),
  what: text('what').notNull(),
  /** The step ticked or unticked */
  step: text('step'),
  words: text('words'),
  /** An amount asked for, or how a message went */
  facts: jsonb('facts').$type<Record<string, string | number | null>>(),
  byUser: uuid('by_user').references(() => user.id, { onDelete: 'set null' }),
  at: timestamp('at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('trip_incident_event_idx').on(t.incidentId, t.at),
  check('trip_incident_event_check', sql`${t.what} in ('opened', 'answered', 'step_done', 'step_undone', 'message', 'refund_asked', 'note', 'told', 'closed', 'reopened') and (${t.words} is null or char_length(${t.words}) <= 1000)`)
])
