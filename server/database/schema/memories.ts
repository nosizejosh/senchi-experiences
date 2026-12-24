/**
 * @fileoverview Memories: a group trip's private album (#133, D208 to D211, D240 to D243)
 *
 * One album per shared trip plan (group_plan), for the people on the trip
 * and no one else: not the host's staff, not partners, not a sys-admin
 * screen. Nothing here belongs to an organisation, so there is no
 * organization_id; RLS is on with no policy, like the group tables, and only
 * the server (owner connection) reads and writes.
 *
 * Personal data: the photos and clips themselves (kept in the private
 * store under memories/<group id>/, never in the `file` table), when each was
 * taken, and which album member added, hearted or hid it. memory_member holds
 * no name or number: the credit's first name is read from group_member while
 * D160 keeps it, then reads "a friend". Everything is destroyed 13 months (by default)
 * after the trip's last day (D210), and an item only ever by destroyMemory().
 * See docs/code/49-memories.md.
 */

import { boolean, check, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { groupMember, groupPlan } from './group'
import { organization } from './organization'

/**
 * A person in an album (D210): one row per group member, issued the first
 * time they open the album with their group token. Holds no name or number:
 * the credit's first name is read from group_member while D160 keeps it.
 * `role` is the group role copied at issue. Their phones' keys are in
 * memory_key (D243).
 */
export const memoryMember = pgTable('memory_member', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'cascade' }),
  /** The group member this is; the row stays after D160 forgets their name (then "a friend") */
  groupMemberId: uuid('group_member_id').references(() => groupMember.id, { onDelete: 'set null' }),
  role: text('role').notNull().default('member'),
  /**
   * The guest of honour of a surprise (D180, D258): not a group member, so no
   * group_member row; let in by an organiser's one-time invite. At most one an
   * album. Their credit is the surprise's first name while the plan keeps it.
   */
  honour: boolean('honour').notNull().default(false),
  /**
   * The photographer (#587, D208's second slice): the partner organisation
   * whose set this is. Never has a key; its items are on the partner shelf.
   */
  partnerOrganizationId: uuid('partner_organization_id').references(() => organization.id, { onDelete: 'restrict' }),
  /** Show them in the main album (#587): this person sees the photographer's set on the wall too, on every phone */
  showPartnerInMain: boolean('show_partner_in_main').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('memory_member_group_idx').on(t.groupId),
  unique('memory_member_group_member_unique').on(t.groupId, t.groupMemberId),
  uniqueIndex('memory_member_honour_unique').on(t.groupId).where(sql`${t.honour}`),
  unique('memory_member_partner_unique').on(t.groupId, t.partnerOrganizationId),
  check('memory_member_partner_check', sql`${t.partnerOrganizationId} is null or (${t.groupMemberId} is null and not ${t.honour} and ${t.role} = 'member')`),
  check('memory_member_role_check', sql`${t.role} in ('organiser', 'member')`),
  check('memory_member_honour_check', sql`not ${t.honour} or (${t.groupMemberId} is null and ${t.role} = 'member')`)
])

/**
 * An organiser's invite to the album for a surprise's guest of honour (D258):
 * a link that works once, on the phone that taps Open the album, for the album's invite days (7 by default, #662)
 * (never past the album's end). Kept hashed. A new invite ends the album's
 * unused ones. Opening the link's page uses nothing; only the tap does, so a
 * chat app's link preview can't spend it.
 */
export const memoryInvite = pgTable('memory_invite', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  /** The organiser's album member who made it */
  madeBy: uuid('made_by').references(() => memoryMember.id, { onDelete: 'set null' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('memory_invite_group_idx').on(t.groupId)
])

/**
 * One phone's album key (D210, D243), kept hashed: 32 random bytes only that
 * phone holds. A person may open the album on several phones (up to
 * MEMBER_MAX_KEYS); a new phone adds a key and never stops another's. Works
 * until the album is destroyed, so it outlives D160's forgetting of
 * group tokens.
 */
export const memoryKey = pgTable('memory_key', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  memberId: uuid('member_id').notNull().references(() => memoryMember.id, { onDelete: 'cascade' }),
  keyHash: text('key_hash').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('memory_key_member_idx').on(t.memberId)
])

/**
 * One photo or clip in an album. Two stored objects: the full size (a photo
 * redrawn on the phone at 2048 px, or the clip as taken) and the small copy
 * for the wall (320 px; a clip's first frame when the phone could make one).
 * Deleted only by destroyMemory(), which deletes both objects first (D210).
 */
export const memoryItem = pgTable('memory_item', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  // restrict: nothing may delete a plan out from under its album's stored objects
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'restrict' }),
  memberId: uuid('member_id').notNull().references(() => memoryMember.id, { onDelete: 'restrict' }),
  /** photo | clip */
  kind: text('kind').notNull(),
  /** group: the people's own; partner: the photographer's set (D208, second slice) */
  shelf: text('shelf').notNull().default('group'),
  /** The photographer's organisation, on the partner shelf only (#587): the only one who may take it back */
  supplierOrganizationId: uuid('supplier_organization_id').references(() => organization.id, { onDelete: 'restrict' }),
  /** The stop it was taken at (a product slug in the plan), worked out from `taken_at`; null outside every stop */
  stop: text('stop'),
  /** When the phone says it was taken, kept only if it falls in the trip; else when it was added */
  takenAt: timestamp('taken_at', { withTimezone: true }).notNull(),
  /** A clip's length in seconds */
  seconds: integer('seconds'),
  width: integer('width'),
  height: integer('height'),
  size: integer('size').notNull(),
  type: text('type').notNull(),
  objectKey: text('object_key').notNull(),
  smallKey: text('small_key'),
  /** The phone's own id for this item, so a retry after no signal never adds it twice (D209) */
  clientId: text('client_id').notNull(),
  /** Not in our story (D210): any member sets it; the one who set it, or an organiser, clears it */
  hiddenFromStory: boolean('hidden_from_story').notNull().default(false),
  hiddenBy: uuid('hidden_by').references(() => memoryMember.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('memory_item_group_idx').on(t.groupId),
  index('memory_item_member_idx').on(t.memberId),
  unique('memory_item_member_client_unique').on(t.memberId, t.clientId),
  check('memory_item_kind_check', sql`${t.kind} in ('photo', 'clip')`),
  check('memory_item_shelf_check', sql`${t.shelf} in ('group', 'partner')`),
  check('memory_item_supplier_check', sql`(${t.shelf} = 'partner') = (${t.supplierOrganizationId} is not null)`),
  check('memory_item_hidden_check', sql`${t.hiddenFromStory} or ${t.hiddenBy} is null`)
])

/** A heart: one per item and member */
export const memoryHeart = pgTable('memory_heart', {
  itemId: uuid('item_id').notNull().references(() => memoryItem.id, { onDelete: 'cascade' }),
  memberId: uuid('member_id').notNull().references(() => memoryMember.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('memory_heart_item_member_unique').on(t.itemId, t.memberId),
  index('memory_heart_member_idx').on(t.memberId)
])

/**
 * Remind me on this phone (D211): a phone's push address for the album's
 * one note on the first anniversary of the trip's last day. `allowlisted`
 * is whether the member's number was on NUXT_MESSAGES_ALLOWLIST when they
 * tapped, read then because the number is forgotten by the anniversary
 * (D242); outside live mode only those phones are sent to. `sent_at` marks
 * the one note as claimed, so a second run sends nothing.
 */
export const memoryReminder = pgTable('memory_reminder', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  groupId: uuid('group_id').notNull().references(() => groupPlan.id, { onDelete: 'cascade' }),
  memberId: uuid('member_id').notNull().references(() => memoryMember.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  allowlisted: boolean('allowlisted').notNull().default(false),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  /** sent, held (the outbox), gone (the push service ended it), failed */
  outcome: text('outcome'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('memory_reminder_member_endpoint_unique').on(t.memberId, t.endpoint),
  index('memory_reminder_group_idx').on(t.groupId),
  check('memory_reminder_outcome_check', sql`${t.outcome} is null or ${t.outcome} in ('sent', 'held', 'gone', 'failed')`)
])
