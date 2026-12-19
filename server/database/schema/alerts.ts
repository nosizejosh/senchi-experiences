/**
 * Today items that turned red, each told once (#397, D129): a partner's
 * answer, a quote request, a quote or a balance past its time. One row per
 * thing that went late, so a run that finds it again sends nothing. The
 * booking code and what is late only, never the guest's contact. Emailed to
 * the attention addresses (D83) until WhatsApp alerts exist (#43).
 */
import { check, date, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { organization } from './organization'

export const LATE_KINDS = ['partner', 'quote_request', 'quote', 'balance'] as const

export const lateAlert = pgTable('late_alert', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host whose Today it is */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** What went late and when it was due, e.g. balance:SNCH-7KQ2MD:2027-01-02 */
  itemKey: text('item_key').notNull(),
  kind: text('kind', { enum: LATE_KINDS }).notNull(),
  bookingCode: text('booking_code').notNull(),
  /** What the email says is late: a stop, an occasion, a price, money left; no contact */
  what: text('what').notNull(),
  due: text('due').notNull(),
  /** email (handed to Resend, or held by the outbox, D88) | none (no address or no email set up) */
  notifiedVia: text('notified_via'),
  notifiedAt: timestamp('notified_at', { withTimezone: true }),
  notifyError: text('notify_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('late_alert_org_item_unique').on(t.organizationId, t.itemKey),
  index('late_alert_unsent_idx').on(t.organizationId).where(sql`${t.notifiedAt} is null`),
  check('late_alert_kind_check', sql`${t.kind} in ('partner', 'quote_request', 'quote', 'balance')`),
  check('late_alert_via_check', sql`${t.notifiedVia} is null or ${t.notifiedVia} in ('email', 'none')`)
])

export const CHECK_REMINDER_STAGES = ['warn', 'day'] as const

/**
 * A partner check's reminders, each told once (#518, D189): 30 days before
 * it runs out (`warn`) and on the day (`day`). One row per partner, kind,
 * expiry day and stage, so a run that finds it again sends nothing and a
 * renewed check (a new expiry day) starts its own two. Holds no document, no
 * note and no file name: the email is built from Catalogue when it is sent.
 * Emailed to the attention addresses (D83), else the host's owners, through
 * the outbox (D88).
 */
export const checkReminder = pgTable('check_reminder', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host that keeps the check */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** e.g. warn:<partner organisation id>:insurance:2027-02-01 */
  itemKey: text('item_key').notNull(),
  stage: text('stage', { enum: CHECK_REMINDER_STAGES }).notNull(),
  partnerOrganizationId: uuid('partner_organization_id').notNull(),
  kind: text('kind').notNull(),
  expiresOn: date('expires_on').notNull(),
  /** email (handed to Resend, or held by the outbox, D88) | none (no address, no email set up, or the check was renewed or archived before it was told) */
  notifiedVia: text('notified_via'),
  notifiedAt: timestamp('notified_at', { withTimezone: true }),
  notifyError: text('notify_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('check_reminder_org_item_unique').on(t.organizationId, t.itemKey),
  index('check_reminder_unsent_idx').on(t.organizationId).where(sql`${t.notifiedAt} is null`),
  check('check_reminder_stage_check', sql`${t.stage} in ('warn', 'day')`),
  check('check_reminder_via_check', sql`${t.notifiedVia} is null or ${t.notifiedVia} in ('email', 'none')`)
])

/**
 * A bookable theme that lost a bundle product, told to the attention
 * addresses (#485, D265): once when it is first missing and once more if
 * it still is a few days later. One row per theme and product while the gap
 * lasts (`cleared_at` null); when the product is on sale again the row is
 * cleared, and a later loss starts a new row. Platform-wide, like themes
 * (D121): no organisation. Theme and product addresses only: no guest, no
 * partner contact.
 */
export const themeBundleAlert = pgTable('theme_bundle_alert', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  themeSlug: text('theme_slug').notNull(),
  productSlug: text('product_slug').notNull(),
  /** The item's label in the bundle and why it can't be sold, as the email says them */
  label: text('label').notNull(),
  reason: text('reason').notNull(),
  /** When this run first found it missing */
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).defaultNow().notNull(),
  /** The first email: email (handed to Resend, or held by the outbox, D88) | none (no address, no email set up, or it was back on sale before it was told) */
  notifiedVia: text('notified_via'),
  notifiedAt: timestamp('notified_at', { withTimezone: true }),
  notifyError: text('notify_error'),
  /** The one reminder, when it was still missing THEME_BUNDLE_AGAIN_DAYS after the first email */
  remindedAt: timestamp('reminded_at', { withTimezone: true }),
  /** Back on sale (or out of the bundle, or the theme no longer bookable) */
  clearedAt: timestamp('cleared_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('theme_bundle_alert_open_unique').on(t.themeSlug, t.productSlug).where(sql`${t.clearedAt} is null`),
  index('theme_bundle_alert_unsent_idx').on(t.firstSeenAt).where(sql`${t.notifiedAt} is null and ${t.clearedAt} is null`),
  check('theme_bundle_alert_via_check', sql`${t.notifiedVia} is null or ${t.notifiedVia} in ('email', 'none')`)
])
