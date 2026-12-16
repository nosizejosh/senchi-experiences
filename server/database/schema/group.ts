/**
 * @fileoverview Shared trip plans (#99, D160, D161)
 *
 * One plan, many people (D31). An organiser shares the planner's plan and it
 * lives here from then on, behind an unguessable code: anyone with the link
 * can read it; taking part (votes, comments, suggestions) needs a first name
 * and a phone number, checked by an SMS code while NUXT_GROUP_JOIN_CODE is on.
 * A group has one or more organisers and never assumes one planner.
 *
 * Nothing here belongs to a tenant yet: a plan can name stops from any host
 * until it is booked, so there is no organization_id. RLS is on with no
 * policy; only the server (owner connection) reads and writes.
 *
 * Personal data is the first name and phone of each member, and the words
 * of their comments. Phones are never returned by any route and never
 * logged; a member who leaves, and every member 60 days after the trip, is
 * forgotten (name "Guest", phone gone, comments emptied). See docs/code/44-groups.md.
 */

import { boolean, check, date, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'

/** A stop as the planner keeps it (`SavedPlan` in usePlanStore) */
export interface GroupPlanStop { product: string, label: string, at?: string, day?: number, guests?: number, auto?: boolean }
/** The plan itself, the same shape the planner saves on the phone */
export interface GroupPlanBody { theme: string, name?: string, date: string, guests: number, nights?: number, stops: GroupPlanStop[] }

/**
 * Surprise mode (#134, D180), set by the organisers. `forName` is the guest
 * of honour's first name; `tease` and `wear` are what their link says before
 * the day; `showDate` and `showPickup` say whether it gives the date and the
 * pick-up time. `reveal` is `each` (a stop opens 30 minutes before it starts)
 * or `all` (everything opens at `revealTime`, Ghana time on the first day).
 * `opened` lists stops an organiser opened early (`all` opens every one);
 * `clues` are the organisers' hints on sealed stops, by product slug.
 */
export interface GroupSurprise {
  forName: string
  tease: string
  wear?: string
  showDate: boolean
  showPickup: boolean
  reveal: 'each' | 'all'
  revealTime?: string
  opened: string[]
  clues: Record<string, string>
}

export const groupPlan = pgTable('group_plan', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The link's code: 12 letters and digits without look-alikes, unguessable */
  code: text('code').notNull().unique(),
  themeSlug: text('theme_slug').notNull(),
  plan: jsonb('plan').$type<GroupPlanBody>().notNull(),
  /** The trip's first day and last day, for forgetting members 60 days after (D160) */
  onDate: date('on_date').notNull(),
  endsOn: date('ends_on').notNull(),
  /** Goes up by one on every change anyone makes, so open pages know to refresh */
  version: integer('version').notNull().default(1),
  /** Goes up only when the plan's stops, date or group change: what an organiser editing in the planner must still have */
  planRev: integer('plan_rev').notNull().default(1),
  forgottenAt: timestamp('forgotten_at', { withTimezone: true }),
  /**
   * Surprise mode (#134, D180): who it's for, the teaser, clues and how the
   * day is revealed. Null when the plan isn't a surprise. While set, the plan
   * is shown only to members, and the guest of honour reads /s/<surprise_code>.
   */
  surprise: jsonb('surprise').$type<GroupSurprise>(),
  /** The guest of honour's link: 12 letters and digits like the group's own, a different code; null when not a surprise */
  surpriseCode: text('surprise_code').unique(),
  /** HMAC of the guest of honour's number when an organiser gave it: that number can't join or get a code */
  surprisePhoneKey: text('surprise_phone_key'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('group_plan_ends_on_idx').on(t.endsOn),
  check('group_plan_surprise_code_check', sql`(${t.surprise} is null) = (${t.surpriseCode} is null)`)
])

export const groupMember = pgTable('group_member', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'cascade' }),
  firstName: text('first_name').notNull(),
  /** +233… or another E.164 number; null once forgotten. Never returned or logged */
  phone: text('phone'),
  /** true when the number answered an SMS code (D161) */
  phoneChecked: boolean('phone_checked').notNull().default(false),
  role: text('role').notNull().default('member'),
  /** sha256 of the member's token, which only their phone holds */
  tokenHash: text('token_hash').unique(),
  leftAt: timestamp('left_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('group_member_group_phone_unique').on(t.groupId, t.phone),
  index('group_member_group_idx').on(t.groupId),
  check('group_member_role_check', sql`${t.role} in ('organiser', 'member')`),
  check('group_member_first_name_check', sql`char_length(${t.firstName}) between 1 and 30`)
])

/** One option of a question: a time for the stop, another product in its place, or keep / skip */
export interface GroupOption { id: string, label: string, at?: string, product?: string }

export const groupQuestion = pgTable('group_question', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'cascade' }),
  /** The stop it is about (a product slug in the plan) */
  stop: text('stop').notNull(),
  /** time: which time; swap: which of these; keep: keep or skip */
  kind: text('kind').notNull(),
  options: jsonb('options').$type<GroupOption[]>().notNull(),
  closesAt: timestamp('closes_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => groupMember.id, { onDelete: 'set null' }),
  settledOption: text('settled_option'),
  settledBy: uuid('settled_by').references(() => groupMember.id, { onDelete: 'set null' }),
  settledAt: timestamp('settled_at', { withTimezone: true }),
  /** An organiser took it back without settling */
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('group_question_group_idx').on(t.groupId),
  // One question a stop until it is settled or taken back (D160); the database enforces it
  uniqueIndex('group_question_one_per_stop').on(t.groupId, t.stop).where(sql`${t.settledOption} is null and ${t.withdrawnAt} is null`),
  check('group_question_kind_check', sql`${t.kind} in ('time', 'swap', 'keep')`)
])

export const groupVote = pgTable('group_vote', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  questionId: uuid('question_id').notNull().references(() => groupQuestion.id, { onDelete: 'cascade' }),
  memberId: uuid('member_id').notNull().references(() => groupMember.id, { onDelete: 'cascade' }),
  /** An option's id, or `either` */
  option: text('option').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('group_vote_question_member_unique').on(t.questionId, t.memberId)
])

export const groupComment = pgTable('group_comment', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'cascade' }),
  memberId: uuid('member_id').references(() => groupMember.id, { onDelete: 'set null' }),
  /** stop:<slug> or question:<id> */
  target: text('target').notNull(),
  body: text('body').notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('group_comment_group_idx').on(t.groupId),
  check('group_comment_body_check', sql`char_length(${t.body}) <= 500`)
])

export const groupSuggestion = pgTable('group_suggestion', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'cascade' }),
  memberId: uuid('member_id').references(() => groupMember.id, { onDelete: 'set null' }),
  product: text('product').notNull(),
  label: text('label').notNull(),
  status: text('status').notNull().default('open'),
  decidedBy: uuid('decided_by').references(() => groupMember.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('group_suggestion_group_idx').on(t.groupId),
  check('group_suggestion_status_check', sql`${t.status} in ('open', 'added', 'declined')`)
])

/**
 * An SMS code sent to a phone to join or start a group (D161). Only hashes
 * are kept (the phone keyed with the auth secret, the code with the phone);
 * it lasts 10 minutes and takes 5 tries.
 */
export const groupJoinCode = pgTable('group_join_code', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  phoneHash: text('phone_hash').notNull(),
  codeHash: text('code_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  attempts: integer('attempts').notNull().default(0),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('group_join_code_phone_idx').on(t.phoneHash)
])
