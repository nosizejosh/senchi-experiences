/**
 * Cars for hire (#1118, D527, D528). `vehicle` is one car, minibus or bus of
 * the host or partner that runs it; `vehicle_paper` is its insurance or its
 * DVLA roadworthy certificate, with the last day it is good for. Tenants read
 * their own; only the server writes. docs/code/97-fleet.md
 */
import { sql } from 'drizzle-orm'
import { boolean, check, date, foreignKey, index, jsonb, pgTable, smallint, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { file } from './file'
import { organization } from './organization'
import type { Sold, VehiclePrice } from '../../../layers/catalogue/shared/utils/fleet'
import type { RideTerms } from '../../../layers/catalogue/shared/utils/ridePrice'

export const vehicle = pgTable('vehicle', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Who runs it: a host or a partner */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** A key in the list 82Brands keeps (the setting `fleet.types`), so never checked against a list here */
  type: text('type').notNull(),
  /** For guests: never the driver's */
  seats: smallint('seats').notNull(),
  make: text('make').notNull(),
  model: text('model').notNull(),
  year: smallint('year').notNull(),
  colour: text('colour').notNull(),
  /** As it is written on the car; its owner's and 82Brands' to read, and the guest's on the day (D205, #1123) */
  plate: text('plate').notNull(),
  /** Its letters and digits alone: one car on a list for each */
  plateKey: text('plate_key').notNull(),
  airCon: boolean('air_con').notNull().default(false),
  bigBags: smallint('big_bags').notNull().default(0),
  childSeats: smallint('child_seats').notNull().default(0),
  /** In the files layer's store (`photos/<id>/<width>.webp`), the first is the cover */
  photoIds: uuid('photo_ids').array().notNull().default(sql`'{}'::uuid[]`),
  /** The one way it is priced: by the day, by distance or on a meter (D528). Null until its owner says */
  price: jsonb('price').$type<VehiclePrice>(),
  /** Off the road since; null while it is in use */
  offRoadSince: timestamp('off_road_since', { withTimezone: true }),
  /** 82Brands' yes to what it is sold as (a host's own car has it at once). Later changes to its type, seats or price wait in `asked` */
  clearedAt: timestamp('cleared_at', { withTimezone: true }),
  clearedBy: uuid('cleared_by').references(() => user.id, { onDelete: 'set null' }),
  asked: jsonb('asked').$type<Sold>(),
  askedAt: timestamp('asked_at', { withTimezone: true }),
  /** What 82Brands said to the last one it turned down; gone with the next ask */
  askedNote: text('asked_note'),
  /** The owner no longer has it. Kept for its past trips */
  retiredAt: timestamp('retired_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('vehicle_id_org_unique').on(t.id, t.organizationId),
  uniqueIndex('vehicle_plate_idx').on(t.organizationId, t.plateKey).where(sql`${t.retiredAt} is null`),
  index('vehicle_waiting_idx').on(t.askedAt).where(sql`${t.askedAt} is not null`),
  check('vehicle_seats_check', sql`${t.seats} between 1 and 500 and ${t.bigBags} between 0 and 500 and ${t.childSeats} between 0 and 500`),
  check('vehicle_words_check', sql`char_length(${t.type}) between 2 and 31 and char_length(${t.make}) between 1 and 40 and char_length(${t.model}) between 1 and 60 and char_length(${t.colour}) between 1 and 30 and ${t.year} between 1900 and 2200`),
  check('vehicle_plate_check', sql`char_length(${t.plate}) between 4 and 20 and ${t.plateKey} ~ '^[A-Z0-9]{4,12}$'`),
  // One way, and nothing of another's (D528): the database refuses a mixed one whatever wrote it
  check('vehicle_price_check', sql`${t.price} is null or coalesce((${t.price} ->> 'mode' = 'day' and not ${t.price} ?| array['kmPesewas', 'leastPesewas', 'startPesewas']) or (${t.price} ->> 'mode' = 'km' and not ${t.price} ?| array['area', 'insidePesewas', 'outsidePesewas', 'driver', 'driverPesewas', 'startPesewas']) or (${t.price} ->> 'mode' = 'meter' and not ${t.price} ?| array['area', 'insidePesewas', 'outsidePesewas', 'driver', 'driverPesewas', 'leastPesewas']), false)`),
  // An hour of waiting is a trip's, by distance or on a meter (#1121, D531): a day's hire has its day
  check('vehicle_wait_check', sql`${t.price} is null or ${t.price} ->> 'mode' <> 'day' or not ${t.price} ? 'waitPesewas'`),
  check('vehicle_asked_check', sql`(${t.asked} is null) = (${t.askedAt} is null) and (${t.asked} is null or ${t.clearedAt} is not null) and (${t.askedNote} is null or char_length(${t.askedNote}) between 1 and 300)`)
])

export const vehiclePaper = pgTable('vehicle_paper', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  vehicleId: uuid('vehicle_id').notNull(),
  /** insurance | roadworthy (`CAR_PAPERS`, fleet.ts); another the lawyer asks for needs no migration */
  kind: text('kind').notNull(),
  /** The last day it is good for */
  expiresOn: date('expires_on').notNull(),
  /** From the owner's own Files: the database refuses another organisation's. No action, not restrict: an owner removed whole takes both in one go */
  fileId: uuid('file_id').notNull(),
  sentBy: uuid('sent_by').references(() => user.id, { onDelete: 'set null' }),
  /** Somebody looked at it: 82Brands, or a host at its own car's. Until then it counts for nothing */
  checkedAt: timestamp('checked_at', { withTimezone: true }),
  checkedBy: uuid('checked_by').references(() => user.id, { onDelete: 'set null' }),
  /** Sent back, and why, in words the owner reads */
  refusedAt: timestamp('refused_at', { withTimezone: true }),
  refusedNote: text('refused_note'),
  /** Taken off by its owner. Kept, never deleted (D166) */
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('vehicle_paper_vehicle_idx').on(t.vehicleId, t.kind),
  index('vehicle_paper_waiting_idx').on(t.createdAt).where(sql`${t.checkedAt} is null and ${t.refusedAt} is null and ${t.archivedAt} is null`),
  foreignKey({ name: 'vehicle_paper_vehicle_same_org_fk', columns: [t.vehicleId, t.organizationId], foreignColumns: [vehicle.id, vehicle.organizationId] }).onDelete('cascade'),
  foreignKey({ name: 'vehicle_paper_file_same_org_fk', columns: [t.fileId, t.organizationId], foreignColumns: [file.id, file.organizationId] }),
  check('vehicle_paper_kind_check', sql`${t.kind} ~ '^[a-z][a-z_]{2,30}$'`),
  check('vehicle_paper_answer_check', sql`not (${t.checkedAt} is not null and ${t.refusedAt} is not null) and (${t.refusedAt} is null) = (${t.refusedNote} is null) and (${t.refusedNote} is null or char_length(${t.refusedNote}) between 1 and 300)`)
])

/**
 * What an owner's trips cost, once for all its cars (#1121, D531): where they
 * start, how far they go, the share of the empty kilometres the guest pays,
 * and fixed prices for routes. One row an owner; the places are from our own
 * list of towns. A partner's change waits in `asked` while guests are priced
 * by `terms`, as a car's own price does. docs/code/98-ride-prices.md
 */
export const rideTerms = pgTable('ride_terms', {
  organizationId: uuid('organization_id').primaryKey().references(() => organization.id, { onDelete: 'cascade' }),
  /** What guests are priced by; null until 82Brands has said yes to a partner's first */
  terms: jsonb('terms').$type<RideTerms>(),
  asked: jsonb('asked').$type<RideTerms>(),
  askedAt: timestamp('asked_at', { withTimezone: true }),
  /** What 82Brands said to the last one it turned down; gone with the next ask */
  askedNote: text('asked_note'),
  clearedAt: timestamp('cleared_at', { withTimezone: true }),
  clearedBy: uuid('cleared_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('ride_terms_waiting_idx').on(t.askedAt).where(sql`${t.askedAt} is not null`),
  check('ride_terms_asked_check', sql`(${t.asked} is null) = (${t.askedAt} is null) and (${t.terms} is null) = (${t.clearedAt} is null) and (${t.askedNote} is null or char_length(${t.askedNote}) between 1 and 300)`)
])
