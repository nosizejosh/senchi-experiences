import {
  boolean,
  date,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core'
import { user } from './auth'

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
  partnerSince: timestamp('partner_since')
})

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
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  uniqueIndex('partnership_host_partner_idx').on(t.hostOrganizationId, t.partnerOrganizationId)
])

/**
 * Organisation kind request (D25)
 * A partner asking to become a host (a full tenant). 82Brands approves or
 * declines it in System → Organisations; approved at once when tenant self
 * sign-up is switched on (NUXT_TENANT_SIGNUP_ENABLED).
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
