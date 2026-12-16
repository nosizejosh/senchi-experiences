/**
 * @fileoverview File Storage Database Schema
 *
 * Defines the file table for tracking uploaded files and their metadata.
 * Supports multiple storage providers (local, S3, Cloudflare R2).
 *
 * @module server/database/schema/file
 * @see {@link ../../services/file/fileService.ts} for the file service
 */

import { relations } from 'drizzle-orm'
import { boolean, index, integer, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'

/**
 * File table schema for tracking uploaded files.
 *
 * Files are stored with:
 * - Original filename (user-provided)
 * - Generated filename (YYYY-MM-DD/uuid.ext format)
 * - Storage provider metadata
 * - Soft delete via isActive flag
 * - The organisation whose store it is in (#267, D164). Null for the
 *   platform-wide uploads made before organisation stores existed; those
 *   are read only by sys-admins. RLS lets members read their organisation's
 *   rows; the server routes allow owners and admins only.
 */
export const file = pgTable('file', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  originalName: text('original_name').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  fileType: text('file_type').notNull(),
  size: integer('size').notNull(),
  path: text('path').notNull(),
  url: text('url'),
  storageProvider: text('storage_provider').notNull(),
  uploadedBy: uuid('uploaded_by'),
  organizationId: uuid('organization_id').references(() => organization.id, { onDelete: 'restrict' }),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, t => [
  index('file_organization_idx').on(t.organizationId, t.createdAt),
  // Lets a tenant table point at a file of its own organisation only (#136)
  unique('file_id_org_unique').on(t.id, t.organizationId)
])

/**
 * File table relations for Drizzle ORM.
 *
 * Defines the relationship between files and users for relational queries.
 */
export const fileRelations = relations(file, ({ one }) => ({
  uploadedByUser: one(user, {
    fields: [file.uploadedBy],
    references: [user.id]
  })
}))
