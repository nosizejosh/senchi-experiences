/**
 * The guide (#1128, D514 to D516): the atlas's public pages. A page's words
 * are written for guests here, apart from the entry's own, which are notes
 * for staff; it is on the guide only once a person published it, and only
 * while `guideBlock()` finds nothing against it (layers/field/shared/utils/guideFacts.ts). Server
 * only: RLS on with no policy. See docs/code/95-guide.md.
 */
import { check, foreignKey, index, pgTable, text, timestamp, uniqueIndex, unique, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'
import { atlasEntry } from './atlas'
import { fieldPhoto } from './field'

export const guidePage = pgTable('guide_page', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  entryId: uuid('entry_id').notNull(),
  /** Its address, /guide/<slug>: made from the title when it is first published, and never changed after */
  slug: text('slug').unique(),
  title: text('title').notNull(),
  /** The answer, in a sentence or two: what it is */
  lead: text('lead').notNull(),
  /** What happens */
  story: text('story').notNull(),
  /** "About three hours"; null: not said */
  howLong: text('how_long'),
  /** One of its scouts' photos, chosen by a person; null: the drawing for its kind */
  photoId: uuid('photo_id').references(() => fieldPhoto.id, { onDelete: 'set null' }),
  /** What the photo shows, for who can't see it */
  photoAlt: text('photo_alt'),
  /** Null: not on the guide */
  publishedAt: timestamp('published_at', { withTimezone: true }),
  publishedBy: uuid('published_by').references(() => user.id, { onDelete: 'set null' }),
  /** When guests could first book it, as the job that tells people saw it; null while they can't */
  openedAt: timestamp('opened_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('guide_page_id_org_unique').on(t.id, t.organizationId),
  uniqueIndex('guide_page_entry_idx').on(t.entryId),
  index('guide_page_org_idx').on(t.organizationId),
  foreignKey({ name: 'guide_page_entry_same_org_fk', columns: [t.entryId, t.organizationId], foreignColumns: [atlasEntry.id, atlasEntry.organizationId] }).onDelete('cascade'),
  check('guide_page_slug_check', sql`${t.slug} is null or ${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  check('guide_page_published_check', sql`${t.publishedAt} is null or ${t.slug} is not null`)
])

/** Somebody who asked to be told when one can be booked: a number or an email, what they agreed to and when (R35) */
export const guideWait = pgTable('guide_wait', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  pageId: uuid('page_id').notNull(),
  /** +233…, as `normalisePhone()` writes it */
  phone: text('phone'),
  /** Small letters, so one address is one person */
  email: text('email'),
  /** When they ticked the box, by their phone when it was kept there first (D150) */
  consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
  /** The very sentence, and the privacy notice's version (D133) */
  consentWording: text('consent_wording').notNull(),
  consentVersion: text('consent_version').notNull(),
  /** The first time they asked. Asking again moves `consentAt`, which the count goes by, and is the same person */
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  /** Their number or email was cleared; the count stays */
  forgottenAt: timestamp('forgotten_at', { withTimezone: true })
}, t => [
  foreignKey({ name: 'guide_wait_page_same_org_fk', columns: [t.pageId, t.organizationId], foreignColumns: [guidePage.id, guidePage.organizationId] }).onDelete('cascade'),
  uniqueIndex('guide_wait_phone_idx').on(t.pageId, t.phone).where(sql`${t.phone} is not null`),
  uniqueIndex('guide_wait_email_idx').on(t.pageId, t.email).where(sql`${t.email} is not null`),
  index('guide_wait_page_idx').on(t.pageId, t.createdAt),
  // One way to reach them, or none once forgotten
  check('guide_wait_contact_check', sql`num_nonnulls(${t.phone}, ${t.email}) = case when ${t.forgottenAt} is null then 1 else 0 end`),
  check('guide_wait_email_check', sql`${t.email} = lower(${t.email})`)
])
