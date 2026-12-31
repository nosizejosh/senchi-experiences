/**
 * @fileoverview Starter places (#1306, D482)
 *
 * A copy of PlacesGH's open data: places and towns in Ghana nobody of ours has
 * checked. Leads for scouts, never listings. Their data and ours stay apart,
 * which is what its licence (ODbL) turns on: a row is written only by the
 * reader (layers/field/server/utils/baseRead.ts), nobody edits one, and
 * nothing of it is copied into a prospect, the atlas or a product. A prospect
 * started from a row points at it, and that is all.
 *
 * Platform-wide, with no organisation, person, phone or email in it: RLS is on
 * with no policy, and only the server reads them. Docs: docs/code/84-starter-places.md.
 */
import { sql } from 'drizzle-orm'
import { check, doublePrecision, index, integer, pgTable, real, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'

export const basePlace = pgTable('base_place', {
  /** Theirs, which never changes: gh_pl_… */
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** Theirs, as they write it: tourism.hotel */
  kind: text('kind').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  town: text('town'),
  district: text('district'),
  region: text('region'),
  /** How sure they are it is there, 0 to 1 */
  confidence: real('confidence').notNull(),
  /** Theirs: unverified | corroborated | official | field_verified. Never ours */
  verification: text('verification').notNull(),
  source: text('source').notNull().default('placesgh'),
  licence: text('licence').notNull().default('ODbL-1.0'),
  /** When we read it as it is here; a later read that finds it the same leaves it */
  readAt: timestamp('read_at', { withTimezone: true }).notNull(),
  /** Their list had it no more; back in it, this is empty again */
  goneAt: timestamp('gone_at', { withTimezone: true })
}, t => [
  // The scouts' list: some kinds, in a box round an area
  index('base_place_kind_idx').on(t.kind, t.lat, t.lng),
  check('base_place_id_check', sql`${t.id} ~ '^gh_pl_[0-9a-z]{12}$'`),
  check('base_place_pin_check', sql`${t.lat} between -90 and 90 and ${t.lng} between -180 and 180`)
])

/** Kept for finding a place by name, which waits for the lawyer (#1306): nothing reads it yet */
export const baseTown = pgTable('base_town', {
  /** Theirs: gh_lc_… */
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** city | town | village | hamlet | suburb | neighbourhood | quarter */
  kind: text('kind').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  /** The town a neighbourhood is in */
  town: text('town'),
  district: text('district'),
  region: text('region'),
  population: integer('population'),
  source: text('source').notNull().default('placesgh'),
  licence: text('licence').notNull().default('ODbL-1.0'),
  readAt: timestamp('read_at', { withTimezone: true }).notNull(),
  goneAt: timestamp('gone_at', { withTimezone: true })
}, t => [
  check('base_town_id_check', sql`${t.id} ~ '^gh_lc_[0-9a-z]{12}$'`),
  check('base_town_pin_check', sql`${t.lat} between -90 and 90 and ${t.lng} between -180 and 180`)
])

/** Their ids of places not to offer again: a business that asked us to delete it (#1139). The id alone says which row of theirs; nothing of the business is here, and it outlives taking the list out */
export const baseSkip = pgTable('base_skip', {
  basePlaceId: text('base_place_id').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
})

/** Each time we read their list, or took it all out */
export const baseRead = pgTable('base_read', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** running | done | failed | stopped | removed */
  status: text('status').notNull().default('running'),
  /** Null: the monthly job */
  startedBy: uuid('started_by').references(() => user.id, { onDelete: 'set null' }),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  /** What their list held, or what was taken out */
  places: integer('places').notNull().default(0),
  towns: integer('towns').notNull().default(0),
  added: integer('added').notNull().default(0),
  changed: integer('changed').notNull().default(0),
  gone: integer('gone').notNull().default(0),
  /** Rows of theirs we couldn't read */
  skipped: integer('skipped').notNull().default(0),
  /** Why it failed: BASE_READ_FAILURES */
  reason: text('reason')
}, t => [
  // One at a time
  uniqueIndex('base_read_running_idx').on(t.status).where(sql`${t.status} = 'running'`),
  index('base_read_started_idx').on(t.startedAt),
  check('base_read_status_check', sql`${t.status} in ('running', 'done', 'failed', 'stopped', 'removed') and (${t.status} = 'running') = (${t.endedAt} is null) and (${t.status} = 'failed') = (${t.reason} is not null)`)
])
