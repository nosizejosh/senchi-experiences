/**
 * @fileoverview Scouts in the field (#1102, D441, D442)
 *
 * An area is a place on the map with a radius, opened by a sys-admin. A
 * scout belongs to areas, and keeps prospects: businesses that could sell
 * with us, each with a pin, a contact and every visit made. All of it belongs
 * to the organisation the scout works for (82Brands today).
 *
 * Personal data: a prospect's contact name and phone, and what the scout
 * wrote; who took a photo, and what a licence says. Only its scout and the
 * organisation's owners and admins read them; none is ever in a log or an
 * event. See docs/code/74-scouts.md.
 */
import { sql } from 'drizzle-orm'
import { boolean, check, date, doublePrecision, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { product } from './catalogue'
import { organization } from './organization'

export const fieldArea = pgTable('field_area', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  radiusMetres: integer('radius_metres').notNull(),
  /** Closed: nobody adds a prospect there; the ones in it are still worked on */
  closedAt: timestamp('closed_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  // What a prospect's foreign key points at, so its area is always its own organisation's
  unique('field_area_id_org_unique').on(t.id, t.organizationId),
  uniqueIndex('field_area_name_idx').on(t.organizationId, sql`lower(${t.name})`),
  check('field_area_pin_check', sql`${t.lat} between -90 and 90 and ${t.lng} between -180 and 180`),
  check('field_area_radius_check', sql`${t.radiusMetres} between 100 and 100000`)
])

/** Which scouts work an area */
export const fieldAreaScout = pgTable('field_area_scout', {
  areaId: uuid('area_id').notNull(),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  primaryKey({ name: 'field_area_scout_pk', columns: [t.areaId, t.userId] }),
  foreignKey({ name: 'field_area_scout_area_same_org_fk', columns: [t.areaId, t.organizationId], foreignColumns: [fieldArea.id, fieldArea.organizationId] }).onDelete('cascade'),
  index('field_area_scout_user_idx').on(t.userId)
])

export const fieldProspect = pgTable('field_prospect', {
  /** Made by the phone, so the same one sent twice is one prospect */
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  areaId: uuid('area_id').notNull(),
  /** Whose it is; null once that person is deleted, and then only the office sees it */
  scoutId: uuid('scout_id').references(() => user.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  category: text('category').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  contactName: text('contact_name'),
  /** +233…, as `normalisePhone()` writes it: the duplicate check compares it as it is */
  contactPhone: text('contact_phone'),
  note: text('note'),
  /** found | talking | agreed | declined */
  status: text('status').notNull().default('found'),
  /** Counts up on every change, so a phone that was offline can tell its copy is old */
  version: integer('version').notNull().default(1),
  /** When the scout added it, by their phone; `createdAt` is when it reached us */
  foundAt: timestamp('found_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('field_prospect_id_org_unique').on(t.id, t.organizationId),
  foreignKey({ name: 'field_prospect_area_same_org_fk', columns: [t.areaId, t.organizationId], foreignColumns: [fieldArea.id, fieldArea.organizationId] }).onDelete('restrict'),
  index('field_prospect_scout_idx').on(t.scoutId, t.updatedAt),
  index('field_prospect_phone_idx').on(t.organizationId, t.contactPhone),
  index('field_prospect_area_idx').on(t.areaId),
  check('field_prospect_status_check', sql`${t.status} in ('found', 'talking', 'agreed', 'declined')`),
  check('field_prospect_pin_check', sql`${t.lat} between -90 and 90 and ${t.lng} between -180 and 180`)
])

/** One visit to a prospect. Never changed or removed: the history is the point */
export const fieldVisit = pgTable('field_visit', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  prospectId: uuid('prospect_id').notNull(),
  scoutId: uuid('scout_id').references(() => user.id, { onDelete: 'set null' }),
  /** met | away | agreed | declined */
  outcome: text('outcome').notNull(),
  note: text('note'),
  visitedAt: timestamp('visited_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  foreignKey({ name: 'field_visit_prospect_same_org_fk', columns: [t.prospectId, t.organizationId], foreignColumns: [fieldProspect.id, fieldProspect.organizationId] }).onDelete('cascade'),
  index('field_visit_prospect_idx').on(t.prospectId, t.visitedAt),
  check('field_visit_outcome_check', sql`${t.outcome} in ('met', 'away', 'agreed', 'declined')`)
])

/** One line of what a business charges */
export interface PackRate { label: string, pesewas: number, basis: 'per_person' | 'group' | 'car' | 'night' }

/**
 * A prospect's pack (#1103, D444): what we need before one thing they offer
 * can be sold. Filled in as the scout learns it, so everything may be empty;
 * what must be there before it is sent is a setting, checked by the server.
 * No payout details, ever: the business gives those itself once it has joined.
 */
export const fieldPack = pgTable('field_pack', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  prospectId: uuid('prospect_id').notNull(),
  /** One of the catalogue's product kinds, or `other`: nothing we can sell yet */
  kind: text('kind'),
  /** instant | on_request | quote, as a product's */
  bookingMode: text('booking_mode'),
  /** water | tour | neither: water and tour products need the operator's papers */
  outing: text('outing'),
  rates: jsonb('rates').$type<PackRate[]>().notNull().default([]),
  included: jsonb('included').$type<string[]>().notNull().default([]),
  /** 0 is Sunday, as the schedule's */
  days: jsonb('days').$type<number[]>().notNull().default([]),
  /** Guests, or groups, they can take each time */
  places: integer('places'),
  noticeHours: integer('notice_hours'),
  meetingLat: doublePrecision('meeting_lat'),
  meetingLng: doublePrecision('meeting_lng'),
  meetingNote: text('meeting_note'),
  /** What the partner says happens, in their own words, typed by the scout (#1104) */
  words: text('words'),
  /** draft | submitted */
  status: text('status').notNull().default('draft'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  uniqueIndex('field_pack_prospect_idx').on(t.prospectId),
  foreignKey({ name: 'field_pack_prospect_same_org_fk', columns: [t.prospectId, t.organizationId], foreignColumns: [fieldProspect.id, fieldProspect.organizationId] }).onDelete('cascade'),
  check('field_pack_kind_check', sql`${t.kind} is null or ${t.kind} in ('experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on', 'other')`),
  check('field_pack_booking_mode_check', sql`${t.bookingMode} is null or ${t.bookingMode} in ('instant', 'on_request', 'quote')`),
  check('field_pack_outing_check', sql`${t.outing} is null or ${t.outing} in ('water', 'tour', 'neither')`),
  check('field_pack_numbers_check', sql`(${t.places} is null or ${t.places} > 0) and (${t.noticeHours} is null or ${t.noticeHours} >= 0)`),
  check('field_pack_meeting_check', sql`(${t.meetingLat} is null) = (${t.meetingLng} is null) and (${t.meetingLat} is null or (${t.meetingLat} between -90 and 90 and ${t.meetingLng} between -180 and 180))`),
  check('field_pack_status_check', sql`${t.status} in ('draft', 'submitted') and (${t.status} = 'submitted') = (${t.submittedAt} is not null)`)
])

/** What the Supply desk read off a photo of a paper (#1104, D489): each null when it couldn't say. `written` is the day as the paper has it; `look` says what a person should mind, from a fixed list */
export interface PaperReading { paper: string | null, expiresOn: string | null, written: string | null, look: string[] }

/**
 * A photo of a prospect, or of its papers. The picture is in the files
 * layer's private store at `org/<organisation>/scout/<prospect>/<id>.webp`,
 * drawn again by the server (D296); this row is what makes it readable.
 */
export const fieldPhoto = pgTable('field_photo', {
  /** Made by the phone, so the same one sent twice is one photo */
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  prospectId: uuid('prospect_id').notNull(),
  /** photo | licence | insurance */
  kind: text('kind').notNull(),
  /** Who took it, as the scout typed it; null when the scout did */
  takenBy: text('taken_by'),
  /** A paper alone (#1104, D489). Whether the AI may look at it: only one photographed with an app whose privacy notice already said so, which the phone tells us */
  deskMayRead: boolean('desk_may_read').notNull().default(false),
  /** What the Supply desk read off it, for a person to confirm. Never used by itself */
  reading: jsonb('reading').$type<PaperReading>(),
  readAt: timestamp('read_at', { withTimezone: true }),
  /** What a person says it is, having looked: gta_licence | boat_registration | insurance | vehicle_roadworthy | food_hygiene | other */
  paper: text('paper'),
  /** The last day it is good for, as a person confirmed it; null when it shows none */
  expiresOn: date('expires_on'),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  confirmedBy: uuid('confirmed_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  foreignKey({ name: 'field_photo_prospect_same_org_fk', columns: [t.prospectId, t.organizationId], foreignColumns: [fieldProspect.id, fieldProspect.organizationId] }).onDelete('cascade'),
  index('field_photo_prospect_idx').on(t.prospectId),
  check('field_photo_kind_check', sql`${t.kind} in ('photo', 'licence', 'insurance')`),
  check('field_photo_paper_check', sql`(${t.paper} is null or ${t.paper} in ('gta_licence', 'boat_registration', 'insurance', 'vehicle_roadworthy', 'food_hygiene', 'other')) and (${t.kind} <> 'photo' or (${t.reading} is null and ${t.paper} is null))`),
  // Nothing is a paper's kind or its last day until a person said so
  check('field_photo_confirmed_check', sql`(${t.confirmedAt} is null) = (${t.paper} is null) and (${t.expiresOn} is null or ${t.confirmedAt} is not null)`)
])

/** What a desk drafted from the partner's words, or a person confirmed of it (#1104) */
export interface PackWording { title: string, what: string, included: string[], bring: string[], /** What the desk said to ask or look at; empty once confirmed */ check: string }

/**
 * One time a pack was sent to us, and what we made of it (#1106, D456): a
 * call, then a test in person. The database makes the row when a pack is
 * sent and ends it when the scout takes the pack back, so whatever sends one,
 * it is in the queue. Docs: docs/code/78-verify-and-test.md.
 */
export const fieldVerify = pgTable('field_verify', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  prospectId: uuid('prospect_id').notNull(),
  /** Who brought the partner, as it was when the pack was sent: never the one who checks or tries it */
  scoutId: uuid('scout_id').references(() => user.id, { onDelete: 'set null' }),
  /** call | test | passed | returned | taken_back */
  stage: text('stage').notNull().default('call'),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
  /** Calls nobody answered */
  tries: integer('tries').notNull().default(0),
  lastTryAt: timestamp('last_try_at', { withTimezone: true }),
  calledAt: timestamp('called_at', { withTimezone: true }),
  calledBy: uuid('called_by').references(() => user.id, { onDelete: 'set null' }),
  /** The day booked for the test, and who goes */
  testDay: date('test_day'),
  testerId: uuid('tester_id').references(() => user.id, { onDelete: 'set null' }),
  /** The day it was tried, which can be before it was written down */
  testedOn: date('tested_on'),
  testedAt: timestamp('tested_at', { withTimezone: true }),
  /** Who wrote down how it went */
  recordedBy: uuid('recorded_by').references(() => user.id, { onDelete: 'set null' }),
  /** The checklist as it was asked that day: its words, and which lines a no sends back. A later setting or pack never rewrites it */
  asked: jsonb('asked').$type<Array<{ key: string, part: string, ask: string, must: boolean, na: boolean }>>().notNull().default([]),
  /** The checklist's answers, by its items' keys: yes | no | na */
  answers: jsonb('answers').$type<Record<string, 'yes' | 'no' | 'na'>>().notNull().default({}),
  testNote: text('test_note'),
  /** Sent back to the scout: from which check, what failed by its key, and what we wrote to them */
  failedAt: text('failed_at'),
  failed: jsonb('failed').$type<string[]>().notNull().default([]),
  failedNote: text('failed_note'),
  /** When it passed, went back or was taken back */
  endedAt: timestamp('ended_at', { withTimezone: true }),
  /** When the scout's fee for this partner was earned (#1107 pays it): once a prospect */
  feeEarnedAt: timestamp('fee_earned_at', { withTimezone: true }),
  /** The host's product it became */
  productId: uuid('product_id').references(() => product.id, { onDelete: 'set null' }),
  listedAt: timestamp('listed_at', { withTimezone: true }),
  listedBy: uuid('listed_by').references(() => user.id, { onDelete: 'set null' }),
  /** What the Supply desk drafted, and what a person confirmed of it (#1104). A draft is never used by itself */
  draft: jsonb('draft').$type<PackWording>(),
  draftedAt: timestamp('drafted_at', { withTimezone: true }),
  wording: jsonb('wording').$type<PackWording>(),
  wordingAt: timestamp('wording_at', { withTimezone: true }),
  wordingBy: uuid('wording_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  foreignKey({ name: 'field_verify_prospect_same_org_fk', columns: [t.prospectId, t.organizationId], foreignColumns: [fieldProspect.id, fieldProspect.organizationId] }).onDelete('cascade'),
  index('field_verify_prospect_idx').on(t.prospectId, t.sentAt),
  index('field_verify_stage_idx').on(t.organizationId, t.stage),
  uniqueIndex('field_verify_open_idx').on(t.prospectId).where(sql`${t.stage} in ('call', 'test')`),
  uniqueIndex('field_verify_fee_idx').on(t.prospectId).where(sql`${t.feeEarnedAt} is not null`),
  check('field_verify_stage_check', sql`${t.stage} in ('call', 'test', 'passed', 'returned', 'taken_back') and (${t.stage} in ('call', 'test')) = (${t.endedAt} is null)`),
  // Whoever brought the partner never tests it, nor writes down that it passed (D456)
  check('field_verify_tester_check', sql`${t.scoutId} is null or ((${t.testerId} is null or ${t.testerId} <> ${t.scoutId}) and (${t.calledBy} is null or ${t.calledBy} <> ${t.scoutId}) and (${t.recordedBy} is null or ${t.recordedBy} <> ${t.scoutId}))`),
  // Nothing passes without both checks
  check('field_verify_passed_check', sql`${t.stage} <> 'passed' or (${t.calledAt} is not null and ${t.testedOn} is not null)`),
  check('field_verify_failed_check', sql`(${t.stage} = 'returned') = (${t.failedAt} is not null) and (${t.failedAt} is null or ${t.failedAt} in ('call', 'test', 'passed'))`)
])
