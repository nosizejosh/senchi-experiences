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
import { boolean, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'

/**
 * File table schema for tracking uploaded files.
 *
 * Files are stored with:
 * - Original filename (user-provided)
 * - Generated filename (YYYY-MM-DD/uuid.ext format)
 * - Storage provider metadata
 * - Soft delete via isActive flag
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
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
})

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
