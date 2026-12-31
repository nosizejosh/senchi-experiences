/**
 * @fileoverview The ops API (#1092, D497, D498)
 *
 * Platform tables (no organization_id), as the AI desks' are: RLS on with no
 * policy, so only the server reads them, for sys-admins.
 *
 * - `ops_token`: one desk's way in. The token itself is shown once and never
 *   kept: only its sha256 is. It names its tools, runs out, and can be revoked.
 * - `ops_draft`: words a desk left for a person. Nothing reads one to send or
 *   publish it: a person copies it, then says it was used, or drops it. Kept
 *   without phone numbers, emails or codes.
 */
import { sql } from 'drizzle-orm'
import { check, date, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'

export const opsToken = pgTable('ops_token', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** One of the staff desks (AI_DESKS) */
  desk: text('desk').notNull(),
  /** What it is for, as whoever made it wrote it */
  label: text('label').notNull(),
  /** The tools it may call, by name (OPS_TOOLS). One that is no longer there opens nothing */
  tools: jsonb('tools').$type<string[]>().notNull(),
  /** sha256 of the token, in hex */
  tokenHash: text('token_hash').notNull(),
  /** Its last four characters, to tell two apart */
  ending: text('ending').notNull(),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revokedBy: uuid('revoked_by').references(() => user.id, { onDelete: 'set null' }),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  calls: integer('calls').notNull().default(0),
  /** What it has left today, and which day that is: counted in the statement that lets one more through */
  leftOn: date('left_on'),
  leftToday: integer('left_today').notNull().default(0)
}, t => [
  uniqueIndex('ops_token_hash_idx').on(t.tokenHash),
  check('ops_token_hash_check', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
  check('ops_token_tools_check', sql`jsonb_typeof(${t.tools}) = 'array' and jsonb_array_length(${t.tools}) > 0`),
  check('ops_token_expires_check', sql`${t.expiresAt} > ${t.createdAt}`)
])

export const opsDraft = pgTable('ops_draft', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  desk: text('desk').notNull(),
  tokenId: uuid('token_id').references(() => opsToken.id, { onDelete: 'set null' }),
  /** brief | post | message | listing | answer | note */
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  /** The public page it rests on, if it named one */
  sourceUrl: text('source_url'),
  /** waiting | used | dropped: a person's to change, on System → Ops access */
  status: text('status').notNull().default('waiting'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  doneAt: timestamp('done_at', { withTimezone: true }),
  doneBy: uuid('done_by').references(() => user.id, { onDelete: 'set null' })
}, t => [
  index('ops_draft_status_idx').on(t.status, t.createdAt),
  check('ops_draft_kind_check', sql`${t.kind} in ('brief', 'post', 'message', 'listing', 'answer', 'note')`),
  check('ops_draft_status_check', sql`${t.status} in ('waiting', 'used', 'dropped') and (${t.status} = 'waiting') = (${t.doneAt} is null)`),
  check('ops_draft_words_check', sql`length(${t.title}) between 1 and 120 and length(${t.body}) between 1 and 8000`)
])
