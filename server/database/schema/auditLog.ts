/**
 * @fileoverview Audit Log Database Schema
 *
 * Defines the audit_log table for tracking user actions, system events,
 * and debugging throughout the application.
 *
 * @module server/database/schema/auditLog
 * @see {@link ../../utils/auditLogger.ts} for the logging function
 */

import { pgTable, serial, text, timestamp, uuid } from 'drizzle-orm/pg-core'

/**
 * Audit log table schema for tracking application events.
 *
 * Categories include:
 * - `auth` - Authentication events (login, signup, password reset)
 * - `email` - Email sending events
 * - `payment` - Payment/subscription events
 * - `file` - File operations (upload, delete)
 * - `payout` - Bulk disbursement events
 * - `infra` - Infrastructure events (Redis failures, etc.)
 */
export const auditLog = pgTable('audit_log', {
  id: serial('id').primaryKey(),
  userId: uuid('user_id'),
  category: text('category').notNull(), // e.g., 'auth', 'email', 'payment'
  action: text('action').notNull(), // e.g., 'login', 'register', 'verification'
  targetType: text('target_type'), // e.g., 'user', 'email'
  targetId: text('target_id'), // ID of the target entity
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  status: text('status').notNull().default('success'), // e.g., 'success', 'failure', 'pending'
  details: text('details'), // Additional details or error messages
  createdAt: timestamp('created_at').notNull().$default(() => new Date())
})
