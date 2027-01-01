/**
 * @fileoverview What scouts report from the field, and their days out
 * (#1108, D495, D496). Both belong to the organisation the scout works for
 * (82Brands today). RLS on, no policy: only the server reads them, for the
 * scout who wrote them and for whoever may answer.
 *
 * Personal data: where a scout was, where they said they were going and the
 * number to ring them on, deleted after some days; what was typed and the
 * photo, deleted some months after a report is closed. Both are settings
 * (`FIELD_REPORT_RULES`). None is ever in a log or an event.
 * docs/code/88-field-reports.md
 */
import { sql } from 'drizzle-orm'
import { boolean, check, doublePrecision, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { user } from './auth'
import { organization } from './organization'

export const fieldReport = pgTable('field_report', {
  /** Made by the phone, so the same one sent twice is one report */
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  scoutId: uuid('scout_id').references(() => user.id, { onDelete: 'set null' }),
  /** safety | guest | partner | site */
  kind: text('kind').notNull(),
  /** now | today | later; safety is always now */
  urgency: text('urgency').notNull(),
  note: text('note'),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  /** The scout took a photo: it follows the report, never holds it up */
  photoDue: boolean('photo_due').notNull().default(false),
  /** The picture in the files layer's private store, once it is here */
  photoId: uuid('photo_id'),
  /** When it was written, by the phone; `created_at` is when it reached us, and every clock counts from that */
  saidAt: timestamp('said_at', { withTimezone: true }).notNull(),
  /** Answered by then, under the settings as it arrived */
  dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
  /** Whoever is on duty was called about it, so they may read it */
  pagedAt: timestamp('paged_at', { withTimezone: true }),
  answeredAt: timestamp('answered_at', { withTimezone: true }),
  answeredBy: uuid('answered_by').references(() => user.id, { onDelete: 'set null' }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  closedBy: uuid('closed_by').references(() => user.id, { onDelete: 'set null' }),
  closeNote: text('close_note'),
  /** The GitHub issue it became, and when one was last asked for: two presses open one */
  issueNumber: integer('issue_number'),
  issueAskedAt: timestamp('issue_asked_at', { withTimezone: true }),
  /** What was typed and the photo were deleted, their time being up */
  clearedAt: timestamp('cleared_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('field_report_org_idx').on(t.organizationId, t.createdAt),
  index('field_report_scout_idx').on(t.scoutId, t.createdAt),
  check('field_report_kind_check', sql`${t.kind} in ('safety', 'guest', 'partner', 'site') and ${t.urgency} in ('now', 'today', 'later') and (${t.kind} <> 'safety' or ${t.urgency} = 'now')`),
  check('field_report_words_check', sql`coalesce(char_length(${t.note}), 0) <= 1000 and coalesce(char_length(${t.closeNote}), 0) <= 1000`),
  check('field_report_pin_check', sql`(${t.lat} is null) = (${t.lng} is null) and (${t.lat} is null or (${t.lat} between -90 and 90 and ${t.lng} between -180 and 180))`),
  check('field_report_closed_check', sql`${t.closedAt} is null or ${t.answeredAt} is not null`),
  // A safety report never closes without saying what was done (D495)
  check('field_report_safety_check', sql`${t.kind} <> 'safety' or ${t.closedAt} is null or ${t.clearedAt} is not null or coalesce(char_length(btrim(${t.closeNote})), 0) >= 3`),
  check('field_report_issue_check', sql`${t.issueNumber} is null or ${t.kind} = 'site'`)
])

/** One day out: in, and out again. Open while `out_at` is null, one at a time for a scout */
export const fieldCheckIn = pgTable('field_check_in', {
  /** Made by the phone */
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  scoutId: uuid('scout_id').references(() => user.id, { onDelete: 'set null' }),
  /** Null once their time is up, as the place and the number are */
  going: text('going'),
  phone: text('phone'),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  /** By the phone */
  inAt: timestamp('in_at', { withTimezone: true }).notNull(),
  backBy: timestamp('back_by', { withTimezone: true }).notNull(),
  /** They hadn't checked out, and whoever is on duty was called */
  missedAt: timestamp('missed_at', { withTimezone: true }),
  outAt: timestamp('out_at', { withTimezone: true }),
  /** scout | again (they checked in anew) | desk (somebody reached them) */
  outHow: text('out_how'),
  outBy: uuid('out_by').references(() => user.id, { onDelete: 'set null' }),
  /** What whoever reached them wrote */
  outNote: text('out_note'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('field_check_in_open_once').on(t.organizationId, t.scoutId).where(sql`${t.outAt} is null`),
  index('field_check_in_scout_idx').on(t.scoutId, t.createdAt),
  check('field_check_in_words_check', sql`coalesce(char_length(${t.going}), 0) <= 200 and coalesce(char_length(${t.outNote}), 0) <= 1000`),
  check('field_check_in_pin_check', sql`(${t.lat} is null) = (${t.lng} is null) and (${t.lat} is null or (${t.lat} between -90 and 90 and ${t.lng} between -180 and 180))`),
  check('field_check_in_out_check', sql`(${t.outAt} is null) = (${t.outHow} is null) and (${t.outHow} is null or ${t.outHow} in ('scout', 'again', 'desk')) and (${t.outHow} is distinct from 'desk' or ${t.outNote} is not null)`)
])
