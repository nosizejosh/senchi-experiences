import {
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { user } from './auth'
import { file } from './file'

/** One step of a partner's cancellation scale (D9) */
export interface CancellationTier {
  /** Applies when the guest cancels at least this many days before */
  minDaysBefore: number
  /** Share of the net rate the partner keeps */
  partnerKeepsPercent: number
}

/** The launch agreement's scale (D9): nothing at 14+ days, 50% at 7 to 13, 100% under 7 */
export const D9_SCALE: CancellationTier[] = [
  { minDaysBefore: 14, partnerKeepsPercent: 0 },
  { minDaysBefore: 7, partnerKeepsPercent: 50 },
  { minDaysBefore: 0, partnerKeepsPercent: 100 }
]

/**
 * Organization table
 * Stores organization/workspace data for multi-tenant support
 */
export const organization = pgTable('organization', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').unique(),
  logo: text('logo'),
  metadata: text('metadata'),
  /** Its TIN for 82Brands' withholding tax return when it is a payee (#606, D257); set by a sys-admin, never logged */
  taxId: text('tax_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  // What this organisation is on the platform (D24). One business can be
  // both a host and a partner; exactly one organisation is the platform.
  /** 82Brands, the platform operator; home of the sys-admins */
  isPlatform: boolean('is_platform').default(false).notNull(),
  /** A tenant that sells stays and packages on the site, e.g. Senchi Retreat */
  isHost: boolean('is_host').default(false).notNull(),
  /** Supplies experiences, meals or transfers to one or more hosts */
  isPartner: boolean('is_partner').default(false).notNull(),
  // How the organisation joined, kept as history (D25): never changed after
  // creation, even when the organisation later becomes a host
  /** platform | host | partner: what it signed up as */
  joinedAs: text('joined_as').default('host').notNull(),
  /** bootstrap | platform (created by 82Brands) | self_signup */
  joinedVia: text('joined_via').default('platform').notNull(),
  /** When it became a host (null if never) */
  hostSince: timestamp('host_since'),
  /** When it became a partner (null if never) */
  partnerSince: timestamp('partner_since'),
  /**
   * Where a host or partner is (#1270, D467): its own pin, both or neither, and its place in words, as on a product.
   * Set by the business or by 82Brands, never by a map company
   */
  placeLat: doublePrecision('place_lat'),
  placeLng: doublePrecision('place_lng'),
  placeTown: text('place_town'),
  placeRegion: text('place_region'),
  placeCountry: text('place_country'),
  placeLabel: text('place_label')
}, t => [
  check('organization_place_check', sql`(${t.placeLat} is null) = (${t.placeLng} is null) and (${t.placeLat} is null or (${t.placeLat} between -90 and 90 and ${t.placeLng} between -180 and 180))`),
  check('organization_place_words_check', sql`char_length(${t.placeTown}) between 1 and 80 and char_length(${t.placeRegion}) between 1 and 80 and char_length(${t.placeLabel}) between 1 and 120 and ${t.placeCountry} ~ '^[A-Z]{2}$'`)
])

/**
 * Member table
 * Links users to organizations with roles
 */
export const member = pgTable('member', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  role: text('role').notNull().default('member'),
  createdAt: timestamp('created_at').defaultNow().notNull()
})

/**
 * Invitation table
 * Stores pending invitations to organizations
 */
export const invitation = pgTable('invitation', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  role: text('role').notNull().default('member'),
  status: text('status').notNull().default('pending'),
  inviterId: uuid('inviter_id')
    .notNull()
    .references(() => user.id),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
})

/**
 * Session table
 * Better Auth session with active organization tracking
 */
export const session = pgTable('session', {
  id: uuid('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at')
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: uuid('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  activeOrganizationId: uuid('active_organization_id')
    .references(() => organization.id),
  // Better-Auth admin plugin: set while a sys-admin impersonates a user (D22)
  impersonatedBy: uuid('impersonated_by')
    .references(() => user.id, { onDelete: 'set null' })
})

/**
 * Partnership (D24)
 * A partner organisation supplying a host organisation. A partner can serve
 * several hosts; the agreement terms and rate card (D8) hang off this record
 * in slice 1.
 */
export const partnership = pgTable('partnership', {
  id: uuid('id').primaryKey(),
  hostOrganizationId: uuid('host_organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  partnerOrganizationId: uuid('partner_organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  /** active, paused or ended */
  status: text('status').notNull().default('active'),
  signedOn: date('signed_on'),
  // Agreement terms (D8, D9): the one-page partner agreement and its
  // Schedule A. Product rows carry the per-item rates.
  /** net_rate (we pay the partner a net rate) | commission (partner sets the public price; we keep a %) */
  rateBasis: text('rate_basis').notNull().default('net_rate'),
  /** Commission % when rate_basis = commission */
  commissionPercent: integer('commission_percent'),
  /** Rates fixed until this date (31 July 2027 in the launch agreement) */
  ratesFixedUntil: date('rates_fixed_until'),
  /** Unused since #677 (D280): nothing ever read it; `answerHours` replaced it. Kept because migrations only add (D29) */
  confirmationWindowHours: integer('confirmation_window_hours').notNull().default(4),
  /** Hours this partner has to answer an ask made in the day, when its agreement says so (#677, D280); null follows the host's window (D271) */
  answerHours: integer('answer_hours'),
  /** Its instant booking is paused since then: its stops are sold on request, whatever each says (#1089, D450). Only `pauseInstant()` and `resumeInstant()` set it */
  instantPausedAt: timestamp('instant_paused_at', { withTimezone: true }),
  /**
   * What the partner keeps when a guest cancels (D9), longest notice first:
   * [{ minDaysBefore, partnerKeepsPercent }]. Guest terms may never refund
   * more than this lets us recover.
   */
  cancellationScale: jsonb('cancellation_scale').$type<CancellationTier[]>().notNull().default(D9_SCALE),
  /** Days the partner may keep guest details (D8: 30) */
  guestDataDays: integer('guest_data_days').notNull().default(30),
  /** The signed agreement (file table) */
  agreementFileId: uuid('agreement_file_id').references(() => file.id, { onDelete: 'set null' }),
  /** Whether a paper agreement of this one partner needs a photo or scan, when a sys-admin said so (#1436, D538); null goes by its kind. Only `savePaperCopy()` writes it */
  paperCopy: text('paper_copy').$type<'needed' | 'not_needed'>(),
  /** The agreement's rates are estimates until Build and Operations has written ones */
  ratesAreEstimates: boolean('rates_are_estimates').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  uniqueIndex('partnership_host_partner_idx').on(t.hostOrganizationId, t.partnerOrganizationId),
  // Lets a product prove its partnership links its host and its supplier
  unique('partnership_id_host_partner_unique').on(t.id, t.hostOrganizationId, t.partnerOrganizationId),
  check('partnership_paper_copy_check', sql`${t.paperCopy} in ('needed', 'not_needed')`)
])

/**
 * Organisation kind request (D25)
 * A partner asking to become a host (a full tenant). 82Brands approves or
 * declines it in System → Organisations, whether or not self sign-up is on (#68, D291).
 */
export const orgKindRequest = pgTable('org_kind_request', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  /** host (the only kind requested today) */
  requestedKind: text('requested_kind').notNull(),
  /** pending | approved | declined */
  status: text('status').notNull().default('pending'),
  note: text('note'),
  requestedBy: uuid('requested_by').references(() => user.id, { onDelete: 'set null' }),
  decidedBy: uuid('decided_by').references(() => user.id, { onDelete: 'set null' }),
  decidedAt: timestamp('decided_at'),
  createdAt: timestamp('created_at').defaultNow().notNull()
})

/**
 * A business's application to sell on the platform (#68, D291): what it told
 * 82Brands when it signed itself up, and what 82Brands decided in System →
 * Organisations. One per organisation. Until it is approved the organisation
 * is no host (`organization.is_host` stays false), so every host route and page
 * refuses it; nothing here gives access by itself.
 */
export const orgApplication = pgTable('org_application', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .unique()
    .references(() => organization.id, { onDelete: 'cascade' }),
  /** What it applied to be: host, creator (#138), rides (#1120: cars for hire, 82Brands' own partner) or organiser (#892), who becomes neither a host nor a partner */
  kind: text('kind').notNull().default('host'),
  /** draft (being filled in) | submitted | changes (sent back with a note) | approved | declined */
  status: text('status').notNull().default('draft'),
  /** person | registered: a person selling under their own name, or a registered business */
  businessType: text('business_type'),
  /** The Registrar's number of a registered business */
  registrationNumber: text('registration_number'),
  /** What it wants to sell, in its own words */
  about: text('about'),
  /** Town and region */
  area: text('area'),
  /** Who 82Brands talks to: a business contact, never shown to guests or logged */
  contactName: text('contact_name'),
  contactPhone: text('contact_phone'),
  /** A car owner's (#1120): the city or region, from 82Brands' list, its day prices are inside; and how far it goes: town | region | anywhere */
  homeArea: text('home_area'),
  reach: text('reach'),
  /** Ghana Tourism Authority licence: have | applied | none */
  licence: text('licence'),
  /** The licence, in the organisation's own Files */
  licenceFileId: uuid('licence_file_id'),
  /** Who said it is true and that they may act for the business, and when */
  submittedBy: uuid('submitted_by').references(() => user.id, { onDelete: 'set null' }),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  /** What 82Brands told the business with its decision */
  decisionNote: text('decision_note'),
  decidedBy: uuid('decided_by').references(() => user.id, { onDelete: 'set null' }),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('org_application_status_idx').on(t.status, t.submittedAt),
  foreignKey({
    name: 'org_application_licence_same_org_fk',
    columns: [t.licenceFileId, t.organizationId],
    foreignColumns: [file.id, file.organizationId]
  }).onDelete('restrict'),
  check('org_application_status_check', sql`${t.status} in ('draft', 'submitted', 'changes', 'approved', 'declined')`),
  check('org_application_business_check', sql`${t.businessType} is null or ${t.businessType} in ('person', 'registered')`),
  check('org_application_reach_check', sql`${t.reach} is null or ${t.reach} in ('town', 'region', 'anywhere')`),
  check('org_application_licence_check', sql`${t.licence} is null or ${t.licence} in ('have', 'applied', 'none')`)
])

/**
 * A tour organiser (#892, D415): the public side of someone whose application
 * of kind `organiser` was approved. They stay neither host nor partner, so
 * every back-office route refuses them. Name and address are the
 * organisation's; what else their page `/o/<slug>` shows is here. RLS is on
 * with no policy: only the server reads and writes.
 */
export const organiserProfile = pgTable('organiser_profile', {
  organizationId: uuid('organization_id').primaryKey().references(() => organization.id, { onDelete: 'cascade' }),
  /** Their photo as we drew it (D323's rule), kept as `organisers/<org>/<photo>.webp`; served to others only while their page is live */
  photoId: uuid('photo_id'),
  /** What they do, in a line: no links or numbers */
  line: text('line'),
  /** Keys of ORGANISER_GROUPS: who they take out */
  takes: jsonb('takes').$type<string[]>().notNull().default([]),
  /** The organiser agreement they agreed to when they sent the application, and when */
  agreedVersion: text('agreed_version'),
  agreedAt: timestamp('agreed_at', { withTimezone: true }),
  /** 82Brands paused them: nobody new joins, their page is closed, people already in keep their plan */
  pausedAt: timestamp('paused_at', { withTimezone: true }),
  /** Why, as they were told; System shows it too */
  pausedReason: text('paused_reason'),
  pausedBy: uuid('paused_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('organiser_profile_line_check', sql`${t.line} is null or char_length(${t.line}) <= 160`)
])
