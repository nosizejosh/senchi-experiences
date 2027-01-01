/**
 * Pin the gate (#1307, D484). `gate` is where to go for the last hundred
 * metres: a business's own, one product's that meets somewhere else, or a
 * guest's own for one pick-up. `gate_ask` is a link that lets whoever has it
 * pin one gate. docs/code/85-gates.md
 */
import { check, date, doublePrecision, foreignKey, index, integer, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { bookingLine } from './booking'
import { product } from './catalogue'
import { organization } from './organization'

export const gate = pgTable('gate', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The business it belongs to; for a product's, and a guest's, the host */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** business | product | guest */
  kind: text('kind').notNull(),
  productId: uuid('product_id'),
  bookingLineId: uuid('booking_line_id').references(() => bookingLine.id, { onDelete: 'cascade' }),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  /** How sure the phone was, in metres; null for a pin that was typed */
  withinMetres: integer('within_metres'),
  /** The place near it everybody knows, and its own pin when somebody stood there too */
  landmark: text('landmark'),
  landmarkLat: doublePrecision('landmark_lat'),
  landmarkLng: doublePrecision('landmark_lng'),
  landmarkWithin: integer('landmark_within'),
  /** before | across | after | lane, and left | right, for somebody coming from `from_town` */
  place: text('place'),
  side: text('side'),
  fromTown: text('from_town'),
  toTown: text('to_town'),
  /** One line: what to look for, or do */
  look: text('look'),
  /** Its photo in the files layer's store (`photos/<id>/<width>.webp`), and where in it the gate is, in hundredths */
  photoId: uuid('photo_id'),
  spotX: smallint('spot_x'),
  spotY: smallint('spot_y'),
  /** The day somebody stood there and their phone was sure: partner | scout | host | guest. Both null for a pin that was typed */
  checkedOn: date('checked_on'),
  checkedBy: text('checked_by'),
  /** The day its pin last moved further than the setting */
  movedOn: date('moved_on'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  foreignKey({ name: 'gate_product_same_org_fk', columns: [t.productId, t.organizationId], foreignColumns: [product.id, product.organizationId] }).onDelete('cascade'),
  // One gate each
  uniqueIndex('gate_business_idx').on(t.organizationId).where(sql`${t.kind} = 'business'`),
  uniqueIndex('gate_product_idx').on(t.productId).where(sql`${t.productId} is not null`),
  uniqueIndex('gate_line_idx').on(t.bookingLineId).where(sql`${t.bookingLineId} is not null`),
  uniqueIndex('gate_photo_idx').on(t.photoId).where(sql`${t.photoId} is not null`),
  check('gate_kind_check', sql`${t.kind} in ('business', 'product', 'guest') and (${t.kind} = 'product') = (${t.productId} is not null) and (${t.kind} = 'guest') = (${t.bookingLineId} is not null)`),
  check('gate_pin_check', sql`${t.lat} between -90 and 90 and ${t.lng} between -180 and 180 and (${t.withinMetres} is null or ${t.withinMetres} >= 0)`),
  check('gate_landmark_check', sql`(${t.landmarkLat} is null) = (${t.landmarkLng} is null) and (${t.landmarkLat} is null or (${t.landmark} is not null and ${t.landmarkLat} between -90 and 90 and ${t.landmarkLng} between -180 and 180)) and (${t.landmarkWithin} is null or (${t.landmarkLat} is not null and ${t.landmarkWithin} >= 0)) and char_length(${t.landmark}) between 1 and 60 and char_length(${t.look}) between 1 and 80`),
  // A side and a before or after mean nothing without the end of the road they are told from
  check('gate_road_check', sql`(${t.place} is null or (${t.place} in ('before', 'across', 'after', 'lane') and ${t.landmark} is not null)) and (${t.side} is null or ${t.side} in ('left', 'right')) and (${t.side} is not null) = (${t.place} is not null and ${t.place} <> 'lane') and (${t.side} is not null) = (${t.fromTown} is not null) and (${t.toTown} is null or ${t.fromTown} is not null)`),
  check('gate_spot_check', sql`(${t.spotX} is null) = (${t.spotY} is null) and (${t.spotX} is null or (${t.photoId} is not null and ${t.spotX} between 0 and 100 and ${t.spotY} between 0 and 100))`),
  check('gate_checked_check', sql`(${t.checkedOn} is null) = (${t.checkedBy} is null) and (${t.checkedBy} is null or ${t.checkedBy} in ('partner', 'scout', 'host', 'guest'))`)
])

/** A link to pin one gate, for somebody with no login here. Only its hash is kept; a new one for the same gate stops the one before */
export const gateAsk = pgTable('gate_ask', {
  id: uuid('id').primaryKey(),
  /** The host that asked */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** The product it was asked from: its own gate when `for_business` is null, else that business's */
  productId: uuid('product_id').notNull(),
  forBusiness: uuid('for_business').references(() => organization.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  askedBy: uuid('asked_by').references(() => user.id, { onDelete: 'set null' }),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  stoppedAt: timestamp('stopped_at', { withTimezone: true }),
  /** When a gate was last pinned with it */
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  foreignKey({ name: 'gate_ask_product_same_org_fk', columns: [t.productId, t.organizationId], foreignColumns: [product.id, product.organizationId] }).onDelete('cascade'),
  uniqueIndex('gate_ask_token_idx').on(t.tokenHash),
  index('gate_ask_product_idx').on(t.productId, t.createdAt)
])
