/**
 * The place service's own tables (#1270, D467). Platform tables with no
 * organisation, guest, phone or address in them: RLS is on with no policy, and
 * only the server reads and writes them (layers/catalogue/server/utils/placeCache.ts).
 */
import { check, date, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'

/**
 * What a map company answered, for as long as its terms let us keep it
 * (`PLACE_TERMS`): suggestions, and a chosen place's point. `key` is a hash:
 * what a guest typed is never here in words.
 */
export const placeAnswer = pgTable('place_answer', {
  provider: text('provider').notNull(),
  /** suggest | locate | reverse */
  kind: text('kind').notNull(),
  key: text('key').notNull(),
  answer: jsonb('answer').notNull(),
  /** Null: no limit. Past it, the row is never read, and goes that night */
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  primaryKey({ name: 'place_answer_pk', columns: [t.provider, t.kind, t.key] }),
  index('place_answer_expires_idx').on(t.expiresAt).where(sql`${t.expiresAt} is not null`),
  check('place_answer_check', sql`${t.provider} in ('osm', 'mapbox', 'google') and ${t.kind} in ('suggest', 'locate', 'reverse') and ${t.key} ~ '^[0-9a-f]{64}$'`)
])

/** Minutes and km by road between two points: the start to about a kilometre, the end to about 100 metres */
export const roadTime = pgTable('road_time', {
  provider: text('provider').notNull(),
  /** "5.6,-0.19" */
  fromPoint: text('from_point').notNull(),
  toPoint: text('to_point').notNull(),
  minutes: integer('minutes').notNull(),
  km: real('km').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  primaryKey({ name: 'road_time_pk', columns: [t.provider, t.fromPoint, t.toPoint] }),
  index('road_time_expires_idx').on(t.expiresAt).where(sql`${t.expiresAt} is not null`),
  check('road_time_check', sql`${t.provider} in ('osm', 'mapbox', 'google') and ${t.minutes} >= 0 and ${t.km} >= 0`)
])

/** How many look-ups a month went to a company that charges for them, each road counted as one: what R39 is held against. Our own OpenStreetMap server's aren't counted */
export const placeUse = pgTable('place_use', {
  /** The first day of the month (Accra's, GMT) */
  month: date('month').notNull(),
  provider: text('provider').notNull(),
  /** suggest | locate | reverse | roads */
  kind: text('kind').notNull(),
  count: integer('count').notNull().default(0)
}, t => [
  primaryKey({ name: 'place_use_pk', columns: [t.month, t.provider, t.kind] }),
  check('place_use_check', sql`${t.provider} in ('osm', 'mapbox', 'google') and ${t.kind} in ('suggest', 'locate', 'reverse', 'roads') and ${t.count} >= 0`)
])
