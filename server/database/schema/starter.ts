/**
 * @fileoverview Starter places, and the places we proved (#1306, D482, D483)
 *
 * `starter_place` is a copy of open data (PlacesGH) to begin from. It is
 * nobody's truth: no guest ever sees a row, and nothing reads it but scouts'
 * phones and System → Starter places. When a scout has stood at a place and
 * proved it, our own record is made from what they saw, and what the open data
 * said is taken out of the row. Only its id stays, so another import doesn't
 * bring it back, until System → Starter places finishes and empties the table.
 *
 * `our_place` is what we proved: a name, what it is and a pin a scout took
 * there. Guests may see those. No phone number and nothing about a person.
 *
 * Row-level security is on with no policy: only the server reads them.
 * See docs/code/84-starter-places.md.
 */
import { sql } from 'drizzle-orm'
import { check, doublePrecision, foreignKey, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { fieldArea } from './field'
import { organization } from './organization'

/** Platform-wide open data, no organisation's */
export const starterPlace = pgTable('starter_place', {
  /** PlacesGH's own id */
  id: text('id').primaryKey(),
  /** What we would use it for: see | stay | market | hospital | help | road | landmark | town. Null once it is settled, as all below */
  use: text('use'),
  /** What it is, in our words: "Waterfall or sight", "Guest house" */
  what: text('what'),
  name: text('name'),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  town: text('town'),
  region: text('region'),
  readAt: timestamp('read_at', { withTimezone: true }).defaultNow().notNull(),
  /** place | prospect | not_there | have_it | double | dropped: what became of it */
  outcome: text('outcome'),
  settledAt: timestamp('settled_at', { withTimezone: true })
}, t => [
  index('starter_place_pin_idx').on(t.lat, t.lng),
  index('starter_place_use_idx').on(t.use),
  check('starter_place_use_check', sql`${t.use} is null or ${t.use} in ('see', 'stay', 'market', 'hospital', 'help', 'road', 'landmark', 'town')`),
  check('starter_place_outcome_check', sql`${t.outcome} is null or ${t.outcome} in ('place', 'prospect', 'not_there', 'have_it', 'double', 'dropped')`),
  // Settled, and nothing the open data said is left; or waiting, and whole
  check('starter_place_settled_check', sql`(${t.outcome} is null) = (${t.settledAt} is null) and (${t.outcome} is null) = (${t.name} is not null) and (${t.name} is null) = (${t.use} is null) and (${t.name} is null) = (${t.what} is null) and (${t.name} is null) = (${t.lat} is null) and (${t.name} is null) = (${t.lng} is null) and (${t.name} is not null or (${t.town} is null and ${t.region} is null))`),
  check('starter_place_pin_check', sql`${t.lat} is null or (${t.lat} between -90 and 90 and ${t.lng} between -180 and 180)`)
])

/** One time the open data was read; the newest says how it is going */
export const starterRun = pgTable('starter_run', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  startedBy: uuid('started_by').references(() => user.id, { onDelete: 'set null' }),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  /** Moves with every page read, so one that stopped half way shows */
  beatAt: timestamp('beat_at', { withTimezone: true }).defaultNow().notNull(),
  pages: integer('pages').notNull().default(0),
  added: integer('added').notNull().default(0),
  /** Rows of theirs we have no use for, or that aren't whole */
  passed: integer('passed').notNull().default(0),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  /** Our own words for why it stopped; null when it finished */
  problem: text('problem')
})

export const ourPlace = pgTable('our_place', {
  /** Made by the phone, so the same one sent twice is one place */
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  areaId: uuid('area_id').notNull(),
  use: text('use').notNull(),
  name: text('name').notNull(),
  /** Taken by a scout standing there */
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  /** Whose phone sent it first, so the same one sent again is known, whoever checked it since */
  addedBy: uuid('added_by').references(() => user.id, { onDelete: 'set null' }),
  /** Who stood there last, and when, by their phone */
  scoutId: uuid('scout_id').references(() => user.id, { onDelete: 'set null' }),
  provedAt: timestamp('proved_at', { withTimezone: true }).notNull(),
  /** Taken off by the office: guests and scouts no longer see it */
  offAt: timestamp('off_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  foreignKey({ name: 'our_place_area_same_org_fk', columns: [t.areaId, t.organizationId], foreignColumns: [fieldArea.id, fieldArea.organizationId] }).onDelete('restrict'),
  index('our_place_org_idx').on(t.organizationId),
  index('our_place_area_idx').on(t.areaId),
  check('our_place_use_check', sql`${t.use} in ('see', 'stay', 'market', 'hospital', 'help', 'road', 'landmark', 'town')`),
  check('our_place_pin_check', sql`${t.lat} between -90 and 90 and ${t.lng} between -180 and 180`)
])
