/**
 * @fileoverview The atlas (#1109, D453, D454, D455)
 *
 * Every experience 82Brands knows of, from heard-of to bookable. A scout's
 * prospect is an entry by itself: the database makes one for each (a trigger,
 * migration 0150), and the entry reads the prospect's own answers rather than
 * keeping copies. What is typed here is what the office knows better.
 *
 * Two entries that are the same experience are merged, never deleted: the one
 * merged points at the other, so a merge can be undone and nothing is lost.
 *
 * Where an entry stands (heard of … bookable) isn't kept: `atlasStage()`
 * works it out, so it can't say something the facts don't.
 *
 * Personal data: a contact's name and phone, who may say yes, and notes. Only
 * sys-admins read them, through the server: row-level security is on with no
 * policy. See docs/code/77-atlas.md.
 */
import { sql } from 'drizzle-orm'
import { boolean, check, date, doublePrecision, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { product } from './catalogue'
import { fieldArea, fieldProspect, type PackRate } from './field'
import { organization } from './organization'
import type { LeadReport } from '../../../layers/field/shared/utils/atlasDiscovery'

/** What an experience is. Platform-wide, as themes are: the scouts' phones, the atlas and its grid all read these */
export const atlasCategory = pgTable('atlas_category', {
  /** Never changes and never used again: prospects and entries hold it */
  key: text('key').primaryKey(),
  name: text('name').notNull(),
  position: integer('position').notNull(),
  /** Offered to nobody any more; what is in it stays */
  retiredAt: timestamp('retired_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  uniqueIndex('atlas_category_name_idx').on(sql`lower(${t.name})`),
  check('atlas_category_key_check', sql`${t.key} ~ '^[a-z][a-z0-9-]{1,39}$'`)
])

/** A paper the office has seen: what it is, and the day it runs out (null: not said) */
export interface AtlasPaper { kind: 'licence' | 'insurance' | 'other', until: string | null }

export const atlasEntry = pgTable('atlas_entry', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** scout | tip | lead | office | catalogue */
  source: text('source').notNull(),
  /** Who told us, or where it was read */
  sourceNote: text('source_note'),
  /** The scout's prospect it is; what isn't answered here is read from it */
  prospectId: uuid('prospect_id'),
  name: text('name'),
  category: text('category').references(() => atlasCategory.key, { onDelete: 'restrict' }),
  /** Where roughly, for one with no pin */
  areaId: uuid('area_id'),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  contactName: text('contact_name'),
  /** +233…, as `normalisePhone()` writes it */
  contactPhone: text('contact_phone'),
  /** What happens there, and its story */
  about: text('about'),
  rates: jsonb('rates').$type<PackRate[]>().notNull().default([]),
  /** They gave these rates in writing */
  rateInWriting: boolean('rate_in_writing').notNull().default(false),
  /** 0 is Sunday */
  days: jsonb('days').$type<number[]>().notNull().default([]),
  places: integer('places'),
  papers: jsonb('papers').$type<AtlasPaper[]>().notNull().default([]),
  meetingLat: doublePrecision('meeting_lat'),
  meetingLng: doublePrecision('meeting_lng'),
  meetingNote: text('meeting_note'),
  /** The months it is on, 1 to 12; none: not said */
  months: jsonb('months').$type<number[]>().notNull().default([]),
  seasonNote: text('season_note'),
  /** The road, the steps, the path when it rains, who would struggle */
  accessNote: text('access_note'),
  /** Who may say yes to guests coming: an owner, a chief, a family */
  consentWho: text('consent_who'),
  /** not_asked | yes | no */
  consent: text('consent').notNull().default('not_asked'),
  consentOn: date('consent_on'),
  /** None of it is for sale, whoever asks */
  notForSale: boolean('not_for_sale').notNull().default(false),
  /** The parts that aren't for sale */
  notSold: text('not_sold'),
  /** What must not be photographed */
  notPhotographed: text('not_photographed'),
  /** not_asked | ours | allowed | refused */
  photoRights: text('photo_rights').notNull().default('not_asked'),
  photoRightsNote: text('photo_rights_note'),
  verifiedOn: date('verified_on'),
  verifiedBy: uuid('verified_by').references(() => user.id, { onDelete: 'set null' }),
  triedOn: date('tried_on'),
  triedBy: uuid('tried_by').references(() => user.id, { onDelete: 'set null' }),
  /** good | again | no */
  triedResult: text('tried_result'),
  triedNote: text('tried_note'),
  /** What guests can book of it */
  productId: uuid('product_id').references(() => product.id, { onDelete: 'set null' }),
  /** The entry this one is the same experience as */
  mergedInto: uuid('merged_into'),
  /** phone | name | person: what made them one */
  mergedHow: text('merged_how'),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('atlas_entry_id_org_unique').on(t.id, t.organizationId),
  uniqueIndex('atlas_entry_prospect_idx').on(t.prospectId),
  uniqueIndex('atlas_entry_product_idx').on(t.productId),
  index('atlas_entry_org_idx').on(t.organizationId),
  index('atlas_entry_merged_idx').on(t.mergedInto),
  // Clearing a business a scout found clears its entry (#1139); one that is on sale is kept by the trigger first
  foreignKey({ name: 'atlas_entry_prospect_same_org_fk', columns: [t.prospectId, t.organizationId], foreignColumns: [fieldProspect.id, fieldProspect.organizationId] }).onDelete('cascade'),
  foreignKey({ name: 'atlas_entry_area_same_org_fk', columns: [t.areaId, t.organizationId], foreignColumns: [fieldArea.id, fieldArea.organizationId] }).onDelete('restrict'),
  foreignKey({ name: 'atlas_entry_merged_into_fk', columns: [t.mergedInto], foreignColumns: [t.id] }).onDelete('set null'),
  check('atlas_entry_source_check', sql`${t.source} in ('scout', 'tip', 'lead', 'office', 'catalogue') and (${t.prospectId} is null or ${t.source} = 'scout')`),
  // Its own name and kind, or a prospect's to read them from
  check('atlas_entry_named_check', sql`${t.prospectId} is not null or (${t.name} is not null and ${t.category} is not null)`),
  check('atlas_entry_pin_check', sql`(${t.lat} is null) = (${t.lng} is null) and (${t.lat} is null or (${t.lat} between -90 and 90 and ${t.lng} between -180 and 180))`),
  check('atlas_entry_meeting_check', sql`(${t.meetingLat} is null) = (${t.meetingLng} is null) and (${t.meetingLat} is null or (${t.meetingLat} between -90 and 90 and ${t.meetingLng} between -180 and 180))`),
  check('atlas_entry_places_check', sql`${t.places} is null or ${t.places} > 0`),
  check('atlas_entry_words_check', sql`${t.consent} in ('not_asked', 'yes', 'no') and ${t.photoRights} in ('not_asked', 'ours', 'allowed', 'refused') and (${t.mergedHow} is null or ${t.mergedHow} in ('phone', 'name', 'person'))`),
  check('atlas_entry_tried_check', sql`(${t.triedOn} is null) = (${t.triedResult} is null) and (${t.triedResult} is null or ${t.triedResult} in ('good', 'again', 'no'))`),
  // What nobody may sell is never tied to something on sale
  check('atlas_entry_sale_check', sql`not (${t.notForSale} and ${t.productId} is not null)`),
  check('atlas_entry_merged_check', sql`${t.mergedInto} is null or ${t.mergedInto} <> ${t.id}`)
])

/** Two entries somebody said are two things, so they are never merged or suggested again. The smaller id first */
export const atlasApart = pgTable('atlas_apart', {
  a: uuid('a').notNull().references(() => atlasEntry.id, { onDelete: 'cascade' }),
  b: uuid('b').notNull().references(() => atlasEntry.id, { onDelete: 'cascade' }),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  saidBy: uuid('said_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  primaryKey({ name: 'atlas_apart_pk', columns: [t.a, t.b] }),
  check('atlas_apart_order_check', sql`${t.a} < ${t.b}`)
])

/* ---- Leads (#1111, D499, D500) ---- */

/**
 * A public page somebody pasted for the Supply desk to read (D471, D499). Its
 * words wait here, without numbers and emails, until the desk has read them,
 * and are cleared then. The address stays, to say when to paste it again.
 */
export const atlasLeadPage = pgTable('atlas_lead_page', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** register | listing | festival | post */
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  url: text('url').notNull(),
  /** Null once read */
  words: text('words'),
  /** Days after it was read that it is worth pasting again; null: once is enough */
  againDays: integer('again_days'),
  pastedBy: uuid('pasted_by').references(() => user.id, { onDelete: 'set null' }),
  pastedAt: timestamp('pasted_at', { withTimezone: true }).defaultNow().notNull(),
  readAt: timestamp('read_at', { withTimezone: true }),
  /** When the desk last tried it: those never tried, or longest ago, go first */
  triedAt: timestamp('tried_at', { withTimezone: true }),
  /** Times the desk tried and gave nothing that could be read */
  tries: integer('tries').notNull().default(0),
  /** What came of the last reading */
  found: integer('found'),
  known: integer('known'),
  dropped: integer('dropped')
}, t => [
  index('atlas_lead_page_org_idx').on(t.organizationId, t.pastedAt),
  check('atlas_lead_page_kind_check', sql`${t.kind} in ('register', 'listing', 'festival', 'post')`),
  check('atlas_lead_page_words_check', sql`${t.words} is null or length(${t.words}) <= 12000`),
  check('atlas_lead_page_again_check', sql`${t.againDays} is null or ${t.againDays} between 7 and 400`)
])

/**
 * Something the atlas might want, for a person to say yes or no to. It is no
 * entry, and counts nowhere, until a yes makes it one that is heard of. A no
 * is kept, so the same thing isn't proposed again.
 */
export const atlasLead = pgTable('atlas_lead', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** page | guests | desk */
  side: text('side').notNull(),
  name: text('name').notNull(),
  /** The name as two are compared (nameKey()): one lead for each */
  key: text('key').notNull(),
  category: text('category').references(() => atlasCategory.key, { onDelete: 'restrict' }),
  /** Why it is here, in a sentence or two */
  why: text('why').notNull(),
  /** The page it was read on; none for what guests asked for */
  sourceUrl: text('source_url'),
  /** The page's own words */
  quote: text('quote'),
  place: text('place'),
  season: text('season'),
  status: text('status').notNull().default('waiting'),
  /** have_it | not_there | not_for_us */
  no: text('no'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decidedBy: uuid('decided_by').references(() => user.id, { onDelete: 'set null' }),
  /** The entry a yes made */
  entryId: uuid('entry_id').references(() => atlasEntry.id, { onDelete: 'set null' })
}, t => [
  uniqueIndex('atlas_lead_key_idx').on(t.organizationId, t.key),
  index('atlas_lead_status_idx').on(t.organizationId, t.status, t.createdAt),
  check('atlas_lead_side_check', sql`${t.side} in ('page', 'guests', 'desk') and (${t.side} = 'guests' or ${t.sourceUrl} is not null)`),
  check('atlas_lead_status_check', sql`${t.status} in ('waiting', 'accepted', 'declined') and (${t.status} = 'waiting') = (${t.decidedAt} is null) and (${t.status} = 'declined') = (${t.no} is not null) and (${t.no} is null or ${t.no} in ('have_it', 'not_there', 'not_for_us'))`)
])

/**
 * One guest looked for one thing and found nothing (D500): which
 * on our own list, or `other`, and a hash that only tells two phones apart.
 * Deleted after its days; no message, phone, name or booking.
 */
export const atlasAsk = pgTable('atlas_ask', {
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  topic: text('topic').notNull(),
  asker: text('asker').notNull(),
  /** planner | whatsapp */
  via: text('via').notNull(),
  /** The month it is in, by its first day: one line a month, so each goes by its own age */
  month: date('month').notNull(),
  /** The first day in that month they looked */
  onDate: date('on_date').notNull()
}, t => [
  primaryKey({ name: 'atlas_ask_pk', columns: [t.organizationId, t.topic, t.asker, t.month] }),
  index('atlas_ask_date_idx').on(t.onDate),
  check('atlas_ask_words_check', sql`length(${t.topic}) between 3 and 40 and ${t.asker} ~ '^[0-9a-f]{64}$' and ${t.via} in ('planner', 'whatsapp') and ${t.month} = date_trunc('month', ${t.onDate})::date`)
])

/** A month's report, kept as it was made: what it was made from is deleted (D500) */
export const atlasLeadReport = pgTable('atlas_lead_report', {
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** Its first day */
  month: date('month').notNull(),
  report: jsonb('report').$type<LeadReport>().notNull(),
  madeAt: timestamp('made_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  primaryKey({ name: 'atlas_lead_report_pk', columns: [t.organizationId, t.month] })
])
