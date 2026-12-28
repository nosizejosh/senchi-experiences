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
import { check, doublePrecision, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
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
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  foreignKey({ name: 'field_photo_prospect_same_org_fk', columns: [t.prospectId, t.organizationId], foreignColumns: [fieldProspect.id, fieldProspect.organizationId] }).onDelete('cascade'),
  index('field_photo_prospect_idx').on(t.prospectId),
  check('field_photo_kind_check', sql`${t.kind} in ('photo', 'licence', 'insurance')`)
])
