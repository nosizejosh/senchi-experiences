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
 * logged; a member who leaves, and every member 60 days (by default) after the trip, is
 * forgotten (name "Guest", phone gone, comments emptied). See docs/code/44-groups.md.
 */

import { boolean, check, date, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { organization } from './organization'

/** A stop as the planner keeps it (`SavedPlan` in usePlanStore) */
export interface GroupPlanStop {
  product: string
  label: string
  at?: string
  day?: number
  guests?: number
  auto?: boolean
  /** The planner's own count for this stop (null: the whole group), kept once a list of who's coming sets `guests` (D176) */
  planned?: number | null
}
/** The plan itself, the same shape the planner saves on the phone */
export interface GroupPlanBody { theme: string, name?: string, date: string, guests: number, nights?: number, stops: GroupPlanStop[] }

/**
 * Surprise mode (#134, D180), set by the organisers. `forName` is the guest
 * of honour's first name; `tease` and `wear` are what their link says before
 * the day; `showDate` and `showPickup` say whether it gives the date and the
 * pick-up time. `reveal` is `each` (a stop opens `openBefore` minutes, 30 by default, before it starts)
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
  /** Minutes a stop opens before it starts (`each`), as System had them when the surprise was made (#662, D276); missing on one made before: 30 */
  openBefore?: number
}

/** A company's budget for a team trip (#103, D219): per person, or for the whole team (divided by the group) */
export interface GroupBudget { company: string, perPersonPesewas: number | null, totalPesewas: number | null }

export const groupPlan = pgTable('group_plan', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The link's code: 12 letters and digits without look-alikes, unguessable */
  code: text('code').notNull().unique(),
  themeSlug: text('theme_slug').notNull(),
  plan: jsonb('plan').$type<GroupPlanBody>().notNull(),
  /** The trip's first day and last day, for forgetting members 60 days (by default) after (D160) */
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
  /** Split payment (#102, D217): members see each other's amounts only when an organiser shows them; who has paid is always shown */
  showAmounts: boolean('show_amounts').notNull().default(false),
  /** What the group would like from its host (#868, D377), as an organiser left it in the planner; null when nothing. Cleared when the plan is forgotten */
  wishes: jsonb('wishes').$type<GroupWish[]>(),
  /**
   * Who can join (#1130, D428). `link`: whoever has the link reads the plan and
   * joins by themselves (D160). `ask`: they are shown the day alone, and an
   * organiser lets each one in. A tour organiser's trip has its own way (D416)
   */
  joinBy: text('join_by').notNull().default('link'),
  /** A team budget (#103, D219): the company pays up to an allowance per person; null when none */
  budget: jsonb('budget').$type<GroupBudget>(),
  /** The album's limits as they were when its first photo or clip came (#662, D276); null until then, or for an album filled before, which reads as the defaults */
  memoryRules: jsonb('memory_rules').$type<Record<string, number | string>>(),
  /**
   * A tour organiser's trip, open to join by link (#892, D416). `openedAt` is
   * set the first time and never cleared: from then on someone who hasn't
   * joined is never shown who has. `openNow` is the organiser's own switch.
   */
  organiserId: uuid('organiser_id').references(() => organization.id, { onDelete: 'set null' }),
  openedAt: timestamp('opened_at', { withTimezone: true }),
  /** The member who opened it: their key and the organiser's sign-in together change it or read a number; when they leave it takes nobody new */
  openedBy: uuid('opened_by'),
  openNow: boolean('open_now').notNull().default(false),
  /** People the list can name while it is a trip to join */
  openPlaces: integer('open_places'),
  /** The last day to join, Ghana time */
  openUntil: date('open_until'),
  /** Shown on their page; off, only people with the link find it */
  openListed: boolean('open_listed').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('group_plan_ends_on_idx').on(t.endsOn),
  index('group_plan_organiser_idx').on(t.organiserId, t.onDate),
  check('group_plan_join_by_check', sql`${t.joinBy} in ('link', 'ask')`),
  check('group_plan_open_check', sql`not ${t.openNow} or (${t.openedAt} is not null and ${t.openPlaces} between 1 and 200 and ${t.openUntil} is not null and ${t.surprise} is null)`),
  check('group_plan_surprise_code_check', sql`(${t.surprise} is null) = (${t.surpriseCode} is null)`)
])

/** A wish on a shared plan (#868, D377): `at` is the gap it is for (HH:MM), or empty for the whole trip; `by` the organiser who wrote it, never shown, so forgetting them takes it too */
export interface GroupWish { at: string, text: string, by: string | null }

/** One flight as a member gives it (#644): its own date, so moving the plan never moves the flight */
export interface MemberFlight { flight: string, at: string, date: string, people: number, childSeats: number, bags: number }
export interface MemberFlights { in?: MemberFlight, out?: MemberFlight }

export const groupMember = pgTable('group_member', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'cascade' }),
  firstName: text('first_name').notNull(),
  /** +233… or another E.164 number; null once forgotten. Never returned or logged */
  phone: text('phone'),
  /** true when the number answered an SMS code (D161) */
  phoneChecked: boolean('phone_checked').notNull().default(false),
  role: text('role').notNull().default('member'),
  /** They let the tour organiser of this trip have their number (#892, D417); false until they tick it */
  sharePhone: boolean('share_phone').notNull().default(false),
  /** sha256 of the member's token, which only their phone holds */
  tokenHash: text('token_hash').unique(),
  /** Their own flights in and home (#644, D298): seen by them and the organisers only; null once they leave or are forgotten */
  flights: jsonb('flights').$type<MemberFlights>(),
  leftAt: timestamp('left_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('group_member_group_phone_unique').on(t.groupId, t.phone),
  index('group_member_group_idx').on(t.groupId),
  check('group_member_role_check', sql`${t.role} in ('organiser', 'member')`),
  check('group_member_first_name_check', sql`char_length(${t.firstName}) between 1 and 30`)
])

/**
 * Someone who asked to join a plan, or may not (#1130, #1065, D428):
 * `waiting` for an organiser; `opened`, waiting when the organisers let anyone
 * with the link join, kept only until they are told; `declined`, not this time;
 * `taken_out`, a member an organiser took out. The last two hold that number
 * out of this plan, by its keyed hash, for as long as the plan is kept. Letting
 * someone in makes them a member and deletes this row.
 *
 * Personal data: the first name, the line they wrote for the organisers, and
 * the number, which is needed to tell them the answer and to make them a
 * member. The number goes a day after the answer; a name and a line some days after
 * the answer (System → Groups and split payment), and all of it with the plan.
 */
export const groupAsk = pgTable('group_ask', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'cascade' }),
  state: text('state').$type<'waiting' | 'opened' | 'declined' | 'taken_out'>().notNull().default('waiting'),
  firstName: text('first_name').notNull(),
  /** For the organisers alone: who they are, in their own words. No links or numbers (cleanNote) */
  note: text('note'),
  /** +233… or another E.164 number, until a day after they are answered. Never returned or logged */
  phone: text('phone'),
  phoneChecked: boolean('phone_checked').notNull().default(false),
  /** Keyed hash of the number (phoneKey), which is what a no holds for */
  phoneKey: text('phone_key').notNull(),
  /** sha256 of the key on the phone that asked: it becomes their member's token when they are let in */
  tokenHash: text('token_hash').unique(),
  /** When the organisers were sent word of it */
  toldAt: timestamp('told_at', { withTimezone: true }),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  // One word a number for a plan, whatever it is: a no can't be asked round
  unique('group_ask_group_phone_unique').on(t.groupId, t.phoneKey),
  index('group_ask_phone_idx').on(t.phoneKey),
  check('group_ask_state_check', sql`${t.state} in ('waiting', 'opened', 'declined', 'taken_out')`),
  check('group_ask_first_name_check', sql`char_length(${t.firstName}) <= 30 and (${t.firstName} <> '' or ${t.state} in ('declined', 'taken_out'))`),
  check('group_ask_note_check', sql`${t.note} is null or char_length(${t.note}) <= 200`)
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

/**
 * Who is coming (#100, D176): the trip's headcount by name. A member who
 * taps "I'm coming" is on it as themselves; any member can add someone
 * without a phone (a child, a friend who isn't on the link) by first name.
 * Each person's choices are the stops they skip (`skips`, product slugs;
 * everyone joins every stop unless they skip it) and a short note for the
 * organisers. The plan's group size and each stop's headcount follow it on
 * the server (`applyRoster()`), so the prices do too.
 *
 * Personal data: a first name, the choices and the note. No phone is kept
 * here (a member's is on group_member). Someone dropping out is forgotten at
 * once (name "Guest", note and choices emptied, `removed_at` set), and the
 * whole list 60 days (by default) after the trip with the rest of the plan.
 */
export const groupTraveller = pgTable('group_traveller', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'cascade' }),
  /** The member this person is, when they put themselves on; null for someone added by name */
  memberId: uuid('member_id').references(() => groupMember.id, { onDelete: 'set null' }),
  /** Who put them on: themselves, or the member who added them */
  addedBy: uuid('added_by').references(() => groupMember.id, { onDelete: 'set null' }),
  firstName: text('first_name').notNull(),
  /** Stops this person skips: product slugs in the plan (never stays, which the whole group shares) */
  skips: jsonb('skips').$type<string[]>().notNull().default([]),
  /** Up to 200 characters for the organisers ("no fish", "arriving late"); members only, never link readers */
  note: text('note'),
  removedAt: timestamp('removed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('group_traveller_group_idx').on(t.groupId),
  // A member is on the list once (D176); the database keeps it so two taps at once can't add them twice
  uniqueIndex('group_traveller_one_per_member').on(t.groupId, t.memberId).where(sql`${t.memberId} is not null and ${t.removedAt} is null`),
  check('group_traveller_first_name_check', sql`char_length(${t.firstName}) between 1 and 30`),
  check('group_traveller_note_check', sql`${t.note} is null or char_length(${t.note}) <= 200`)
])
