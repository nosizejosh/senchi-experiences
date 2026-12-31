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
 *
 * content_item, at the end, is 82Brands' own (#1101, D512, D513): the words the
 * Growth desk drafts for a photo its owner said may be used publicly, and new
 * partners' launch kits. It keeps no copy of a photo. docs/code/94-content-queue.md
 */

import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { groupMember, groupPlan } from './group'
import { organization } from './organization'
import { product } from './catalogue'
import { user } from './auth'
import { approval } from './rules'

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
  /** When whoever added this photo said it may be used publicly (#1101, D512); null: private, as every item starts */
  publicOkAt: timestamp('public_ok_at', { withTimezone: true }),
  /** The version of the words they said yes to (PHOTO_USE_VERSION) */
  publicOkWords: text('public_ok_words'),
  /** They said AI was used to make or change it: it is never used without saying so */
  publicOkAi: boolean('public_ok_ai').notNull().default(false),
  /** Who else on the trip said Not in our story, each by their own id. While one is here it can't be allowed, whoever puts it back in the story: only they take their own out (D512) */
  publicNoBy: uuid('public_no_by').array().notNull().default(sql`'{}'::uuid[]`),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('memory_item_group_idx').on(t.groupId),
  index('memory_item_member_idx').on(t.memberId),
  unique('memory_item_member_client_unique').on(t.memberId, t.clientId),
  check('memory_item_kind_check', sql`${t.kind} in ('photo', 'clip')`),
  check('memory_item_shelf_check', sql`${t.shelf} in ('group', 'partner')`),
  check('memory_item_supplier_check', sql`(${t.shelf} = 'partner') = (${t.supplierOrganizationId} is not null)`),
  check('memory_item_hidden_check', sql`${t.hiddenFromStory} or ${t.hiddenBy} is null`),
  index('memory_item_public_idx').on(t.publicOkAt).where(sql`${t.publicOkAt} is not null`),
  // A guest's own photo, never a clip or the photographer's set, and never without the words they read
  check('memory_item_public_check', sql`${t.publicOkAt} is null or (${t.kind} = 'photo' and ${t.shelf} = 'group' and ${t.publicOkWords} is not null)`)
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

/**
 * The content queue (#1101, D512, D513): one photo a guest allowed, or one new
 * partner's launch kit, with the words the Growth desk drafted for it.
 * 82Brands' own (`organization_id` is the platform's), RLS on with no policy,
 * so only the server reads a row, for sys-admins.
 *
 * A guest's photo is never copied here: the row names the album's item, and
 * goes with it when it is removed or the album ends. No guest's name is kept.
 */
export const contentItem = pgTable('content_item', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  /** post: a guest's photo; kit: a new partner's launch kit */
  kind: text('kind').$type<'post' | 'kit'>().notNull(),
  memoryItemId: uuid('memory_item_id').references(() => memoryItem.id, { onDelete: 'cascade' }),
  /** A kit's partner, the product its picture and link are of, and the picture (product_photo's id) */
  partnerOrganizationId: uuid('partner_organization_id').references(() => organization.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').references(() => product.id, { onDelete: 'cascade' }),
  photoId: uuid('photo_id'),
  /** camera | ai_edited | ai_made, as a person said: what is made or changed with AI says so in its file's name and its words */
  made: text('made').$type<'camera' | 'ai_edited' | 'ai_made'>().notNull(),
  /** A guest's photo: nobody in it can be recognised, or everyone who can has agreed in writing, and where that is kept */
  people: text('people').$type<'none' | 'agreed'>(),
  peopleWhere: text('people_where'),
  /** What a colleague says is in the picture: the desk can't see it */
  shows: text('shows'),
  /** The parts, as the desk wrote them, then as they were approved */
  words: jsonb('words').$type<Record<string, string>>().notNull().default({}),
  /** A person's change to them. An approval holds a fingerprint of the ones it is about, never the words, so they go when this row does */
  edited: jsonb('edited').$type<Record<string, string>>(),
  /** What the desk wants a colleague to know. Never published */
  note: text('note'),
  /** One more each time it is written: a yes to an older writing finds nothing to do */
  version: integer('version').notNull().default(0),
  /** writing (the model is asked) | written (waits for a yes) | ready | failed (a person has the task) | off (taken out by hand) */
  status: text('status').$type<'writing' | 'written' | 'ready' | 'failed' | 'off'>().notNull().default('writing'),
  approvalId: uuid('approval_id').references(() => approval.id, { onDelete: 'set null' }),
  askedBy: uuid('asked_by').references(() => user.id, { onDelete: 'set null' }),
  readyBy: uuid('ready_by').references(() => user.id, { onDelete: 'set null' }),
  readyAt: timestamp('ready_at', { withTimezone: true }),
  /** When a person said they had posted it or sent it: the app never does */
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  // One at a time for each photo and each partner, however many people ask at once
  uniqueIndex('content_item_photo_idx').on(t.memoryItemId).where(sql`${t.status} <> 'off'`),
  uniqueIndex('content_item_partner_idx').on(t.partnerOrganizationId).where(sql`${t.status} <> 'off'`),
  index('content_item_org_idx').on(t.organizationId, t.createdAt),
  check('content_item_kind_check', sql`(${t.kind} = 'post' and ${t.memoryItemId} is not null and (${t.people} is not null or ${t.status} = 'off') and ${t.partnerOrganizationId} is null and ${t.productId} is null and ${t.photoId} is null) or (${t.kind} = 'kit' and ${t.memoryItemId} is null and ${t.people} is null and ${t.partnerOrganizationId} is not null and ${t.productId} is not null and ${t.photoId} is not null)`),
  check('content_item_made_check', sql`${t.made} in ('camera', 'ai_edited', 'ai_made')`),
  check('content_item_people_check', sql`${t.people} is null or (${t.people} = 'none' and ${t.peopleWhere} is null) or (${t.people} = 'agreed' and ${t.peopleWhere} is not null)`),
  check('content_item_status_check', sql`${t.status} in ('writing', 'written', 'ready', 'failed', 'off')`)
])
