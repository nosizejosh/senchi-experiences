import {
  pgTable,
  text,
  timestamp,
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
  createdAt: timestamp('created_at').defaultNow().notNull()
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
