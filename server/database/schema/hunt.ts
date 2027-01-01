/**
 * @fileoverview Go hunts (#934, D383, D386)
 *
 * A hunt is made by 82Brands for one group's shared plan, or for the
 * bookings of a public hunt's tickets (#1336, D524), from a finished trail. It keeps its own copy of the treasures, each with the word on its
 * card, so the trail can change (or never be published) without touching a
 * hunt. Players only get what `huntView()` builds: never a word, a
 * coordinate or a treasure's name before they find it.
 *
 * Like the shared plan it belongs to no tenant: RLS is on with no policy, and
 * only the server reads and writes.
 *
 * Personal data: the marshals' names and numbers (shown to the group until
 * the hunt ends), the teams' names, and which member said yes and found
 * what. All of it goes when the plan is forgotten. A ticket holder is a first
 * name and a phone's key, hashed; both go as a plan's do, and the day they said
 * 18 or over stays with nobody's name on it. See docs/code/67-go-hunts.md.
 */
import { check, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { booking } from './booking'
import { product } from './catalogue'
import { groupMember, groupPlan } from './group'
import { huntTicket } from './huntTicket'

export const hunt = pgTable('hunt', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The plan whose members play; null for a hunt by the ticket */
  groupId: uuid('group_id').references(() => groupPlan.id, { onDelete: 'cascade' }),
  /** The public hunt whose ticket holders play (#1336) */
  ticketId: uuid('ticket_id').references(() => huntTicket.id, { onDelete: 'restrict' }),
  /** Whose trail it was made from; the hunt goes on without it */
  productId: uuid('product_id').references(() => product.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  /** The treasures as they were when it was opened, each with its card's word (`HuntTreasure`) */
  treasures: jsonb('treasures').$type<Array<Record<string, unknown>>>().notNull(),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  /** The rules it was opened under (System → Planner, Go hunts) */
  rules: jsonb('rules').$type<Record<string, number | string>>().notNull(),
  /** Name and number of each marshal; emptied when the plan is forgotten */
  marshals: jsonb('marshals').$type<Array<{ name: string, phone: string }>>().notNull(),
  /** Who stands where a road or a drive is crossed; null: nobody crosses one */
  crossingMarshal: text('crossing_marshal'),
  /** Where nobody goes, told to every player: the main road, the well */
  keepAway: text('keep_away'),
  prize: text('prize'),
  /** What the person who opened it said yes to (HUNT_CHECKS) */
  checks: jsonb('checks').$type<string[]>().notNull(),
  /** Goes up on every change, so open pages know to refresh */
  version: integer('version').notNull().default(1),
  /** Clips shared from it: a number a phone adds one to, with no clip and nothing of who (#1337). Null: not counted, which is never 0 (D518) */
  clipsShared: integer('clips_shared'),
  stoppedAt: timestamp('stopped_at', { withTimezone: true }),
  /** Shown to the players */
  stoppedReason: text('stopped_reason'),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  // One that stands a plan: `openHunt` sees to it under the plan's row, since "stands" also ends by the clock
  index('hunt_group_idx').on(t.groupId),
  index('hunt_starts_at_idx').on(t.startsAt),
  // A public hunt is played once: called off before its start, it is refunded and over
  uniqueIndex('hunt_one_a_ticket').on(t.ticketId).where(sql`${t.ticketId} is not null`),
  check('hunt_for_one_check', sql`(${t.groupId} is null) <> (${t.ticketId} is null)`),
  check('hunt_times_check', sql`${t.endsAt} > ${t.startsAt}`),
  check('hunt_stopped_check', sql`(${t.stoppedAt} is null) = (${t.stoppedReason} is null)`)
])

export const huntTeam = pgTable('hunt_team', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  huntId: uuid('hunt_id').notNull().references(() => hunt.id, { onDelete: 'cascade' }),
  /** 0 to 5: its colour */
  idx: integer('idx').notNull(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('hunt_team_idx_unique').on(t.huntId, t.idx),
  check('hunt_team_idx_check', sql`${t.idx} between 0 and 5`),
  check('hunt_team_name_check', sql`char_length(${t.name}) between 1 and 24`)
])

/**
 * Someone in a team: a member of the plan, or one ticket of a booking
 * (#1336). Every ticket has its row from the moment the hunt is opened, so
 * friends keep their places together; it is somebody once a phone took it,
 * which it can't without saying 18 or over (D383).
 */
export const huntPlayer = pgTable('hunt_player', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  huntId: uuid('hunt_id').notNull().references(() => hunt.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').notNull().references(() => huntTeam.id, { onDelete: 'cascade' }),
  memberId: uuid('member_id').references(() => groupMember.id, { onDelete: 'cascade' }),
  bookingId: uuid('booking_id').references(() => booking.id, { onDelete: 'cascade' }),
  /** What their team calls them; null until somebody takes the ticket, and again once forgotten */
  firstName: text('first_name'),
  /** sha256 of the key their phone keeps */
  tokenHash: text('token_hash'),
  /** The day they said they were 18 or over, and which wording (HUNT_ADULT_VERSION) */
  adultAt: timestamp('adult_at', { withTimezone: true }),
  adultVersion: text('adult_version'),
  /** When they said yes to the safety lines, and which wording */
  readyAt: timestamp('ready_at', { withTimezone: true }),
  safetyVersion: text('safety_version'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('hunt_player_member_unique').on(t.huntId, t.memberId),
  index('hunt_player_team_idx').on(t.teamId),
  index('hunt_player_booking_idx').on(t.bookingId),
  uniqueIndex('hunt_player_token_unique').on(t.tokenHash).where(sql`${t.tokenHash} is not null`),
  check('hunt_player_who_check', sql`(${t.memberId} is null) <> (${t.bookingId} is null)`),
  check('hunt_player_adult_check', sql`(${t.adultAt} is null) = (${t.adultVersion} is null) and (${t.adultAt} is not null or (${t.firstName} is null and ${t.tokenHash} is null and (${t.bookingId} is null or ${t.readyAt} is null)))`),
  check('hunt_player_name_check', sql`${t.firstName} is null or char_length(${t.firstName}) between 1 and 40`),
  check('hunt_player_ready_check', sql`(${t.readyAt} is null) = (${t.safetyVersion} is null)`)
])

export const huntFind = pgTable('hunt_find', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  huntId: uuid('hunt_id').notNull().references(() => hunt.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').notNull().references(() => huntTeam.id, { onDelete: 'cascade' }),
  /** The treasure's id in the hunt's own copy */
  treasure: text('treasure').notNull(),
  /** Who typed the word; null once they leave or are forgotten */
  memberId: uuid('member_id').references(() => groupMember.id, { onDelete: 'set null' }),
  /** The server's clock, never the phone's */
  foundAt: timestamp('found_at', { withTimezone: true }).notNull()
}, t => [
  unique('hunt_find_once').on(t.teamId, t.treasure),
  index('hunt_find_hunt_idx').on(t.huntId)
])
