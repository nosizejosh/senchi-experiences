/**
 * @fileoverview Go hunts (#934, D383, D386)
 *
 * A hunt is made by 82Brands for one group's shared plan, from a finished
 * trail. It keeps its own copy of the treasures, each with the word on its
 * card, so the trail can change (or never be published) without touching a
 * hunt. Players only get what `huntView()` builds: never a word, a
 * coordinate or a treasure's name before they find it.
 *
 * Like the shared plan it belongs to no tenant: RLS is on with no policy, and
 * only the server reads and writes.
 *
 * Personal data: the marshals' names and numbers (shown to the group until
 * the hunt ends), the teams' names, and which member said yes and found
 * what. All of it goes when the plan is forgotten. See docs/code/67-go-hunts.md.
 */
import { check, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { product } from './catalogue'
import { groupMember, groupPlan } from './group'

export const hunt = pgTable('hunt', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'cascade' }),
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

export const huntPlayer = pgTable('hunt_player', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  huntId: uuid('hunt_id').notNull().references(() => hunt.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').notNull().references(() => huntTeam.id, { onDelete: 'cascade' }),
  memberId: uuid('member_id').notNull().references(() => groupMember.id, { onDelete: 'cascade' }),
  /** When they said yes to the safety lines, and which wording */
  readyAt: timestamp('ready_at', { withTimezone: true }),
  safetyVersion: text('safety_version'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('hunt_player_member_unique').on(t.huntId, t.memberId),
  index('hunt_player_team_idx').on(t.teamId),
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
