/**
 * @fileoverview Admin Database Client (Bypasses RLS)
 *
 * Provides a database client that bypasses Row-Level Security.
 * This is used for:
 * - Better Auth internal operations (user creation, session management)
 * - System-level operations (audit logging, background jobs)
 * - Administrative functions that need full table access
 *
 * ⚠️ SECURITY WARNING: Use this client sparingly!
 * All queries bypass RLS policies, so there's no row-level protection.
 * Prefer createRLSClient() for user-facing operations.
 *
 * @module server/utils/db-admin
 * @see {@link ./db-rls.ts} for the RLS-aware client
 */

import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from '../database/schema'
import { getPgPool } from './drivers'
import { runtimeConfig } from './runtimeConfig'

/**
 * Creates an admin database connection that bypasses RLS.
 *
 * This uses the default postgres connection which has superuser privileges
 * and is not subject to RLS policies.
 */
const createAdminDB = (): NodePgDatabase<typeof schema> => {
  return drizzle({
    client: getPgPool(),
    schema
  })
}

let adminDb: NodePgDatabase<typeof schema>

/**
 * Gets the admin database client (singleton for node-server preset).
 *
 * This client bypasses all RLS policies. Use only for:
 * - Better Auth adapter operations
 * - Audit logging
 * - Background jobs
 * - Admin panel operations
 *
 * @returns Database client with full access (no RLS)
 *
 * @example
 * ```typescript
 * // For system operations that need full access
 * const db = getAdminDB()
 * const allUsers = await db.select().from(schema.user)
 *
 * // For audit logging (should not be restricted by RLS)
 * await db.insert(schema.auditLog).values({
 *   userId: someUserId,
 *   action: 'system_operation',
 *   ...
 * })
 * ```
 */
export const getAdminDB = (): NodePgDatabase<typeof schema> => {
  if (runtimeConfig.preset === 'node-server') {
    if (!adminDb) {
      adminDb = createAdminDB()
    }
    return adminDb
  } else {
    // For edge/worker deployments, create new connection per request
    return createAdminDB()
  }
}

/**
 * Executes a callback with the admin database client.
 *
 * Convenience wrapper that provides the admin DB to a callback function.
 * Useful for operations that need to be clearly marked as admin-only.
 *
 * @param callback - Function to execute with admin DB
 * @returns Result of the callback
 *
 * @example
 * ```typescript
 * const users = await withAdminDB(async (db) => {
 *   return db.select().from(schema.user).where(eq(schema.user.role, 'admin'))
 * })
 * ```
 */
export async function withAdminDB<T>(
  callback: (db: NodePgDatabase<typeof schema>) => Promise<T>
): Promise<T> {
  const db = getAdminDB()
  return callback(db)
}

/**
 * Type alias for the admin database client.
 * Useful for function signatures that accept the admin DB.
 */
export type AdminDB = NodePgDatabase<typeof schema>
