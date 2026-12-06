/**
 * @fileoverview RLS-Aware Database Client
 *
 * Provides a database client that sets Postgres session variables
 * before executing queries, enabling Row-Level Security (RLS) policies
 * to access the current user's context.
 *
 * @module server/utils/db-rls
 * @see {@link ./db.ts} for the base database connection
 * @see {@link ../database/migrations/0001_rls_foundation.sql} for RLS setup
 */

import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { H3Event } from 'h3'
import { sql } from 'drizzle-orm'
import type * as schema from '../database/schema'
import { getAuthSession } from './auth'
import { useDB } from './db'

/**
 * JWT payload structure for RLS context.
 * These claims are set as Postgres session variables.
 */
export interface RLSContext {
  /** User ID (maps to auth.user_id()) */
  userId: string
  /** User role (maps to auth.user_role()) */
  role: string
  /** User email (maps to auth.user_email()) */
  email: string
  /** Active organization ID (maps to auth.org_id()) - optional */
  orgId?: string
}

/**
 * RLS client interface returned by createRLSClient.
 */
export interface RLSClient {
  /**
   * Execute queries with RLS context applied.
   * All queries within the callback will have RLS policies enforced.
   *
   * @example
   * ```typescript
   * const client = await createRLSClient(event)
   * const files = await client.rls(tx => tx.select().from(schema.file))
   * // Only returns files where uploaded_by = current user
   * ```
   */
  rls: <T>(
    callback: (tx: NodePgDatabase<typeof schema>) => Promise<T>
  ) => Promise<T>

  /**
   * Execute queries bypassing RLS (admin mode).
   * Use sparingly - only for system operations that need full access.
   *
   * @example
   * ```typescript
   * const client = await createRLSClient(event)
   * const allUsers = await client.admin.select().from(schema.user)
   * // Returns all users regardless of RLS policies
   * ```
   */
  admin: NodePgDatabase<typeof schema>

  /**
   * The RLS context extracted from the session.
   * Null if user is not authenticated.
   */
  context: RLSContext | null

  /**
   * Whether the current request is authenticated.
   */
  isAuthenticated: boolean
}

/**
 * Creates an RLS-aware database client for the current request.
 *
 * This function:
 * 1. Extracts the user session from the H3 event
 * 2. Returns a client with `rls()` method that sets session variables
 * 3. RLS policies can then use auth.user_id(), auth.user_role(), etc.
 *
 * @param event - The H3 event from the request handler
 * @returns RLS client with rls() and admin methods
 *
 * @example
 * ```typescript
 * export default defineEventHandler(async (event) => {
 *   const client = await createRLSClient(event)
 *
 *   // This query has RLS applied - only returns user's own files
 *   const myFiles = await client.rls(tx =>
 *     tx.select().from(schema.file)
 *   )
 *
 *   // This query bypasses RLS - returns all files (use carefully!)
 *   const allFiles = await client.admin.select().from(schema.file)
 *
 *   return { myFiles, allFiles }
 * })
 * ```
 */
export async function createRLSClient(event: H3Event): Promise<RLSClient> {
  const db = await useDB(event)
  const session = await getAuthSession(event)

  // Extract RLS context from session
  // Cast to extended types that include our custom fields
  type ExtendedUser = { id: string; email: string; role?: string }
  type ExtendedSession = { activeOrganizationId?: string }
  const user = session?.user as ExtendedUser | undefined
  const sessionData = session?.session as ExtendedSession | undefined
  const context: RLSContext | null = user
    ? {
        userId: user.id,
        role: user.role || 'user',
        email: user.email,
        orgId: sessionData?.activeOrganizationId
      }
    : null

  return {
    context,
    isAuthenticated: context !== null,
    admin: db,

    rls: async <T>(
      callback: (tx: NodePgDatabase<typeof schema>) => Promise<T>
    ): Promise<T> => {
      return await db.transaction(async (tx) => {
        if (context) {
          // Set authenticated user context
          // These values are read by auth.user_id(), auth.user_role(), etc.
          // Note: Each set_config must be a separate statement (PG limitation)
          await tx.execute(sql`SELECT set_config('request.jwt.claim.sub', ${context.userId}, true)`)
          await tx.execute(sql`SELECT set_config('request.jwt.claim.role', ${context.role}, true)`)
          await tx.execute(sql`SELECT set_config('request.jwt.claim.email', ${context.email}, true)`)

          // Set organization context if available
          if (context.orgId) {
            await tx.execute(sql`SELECT set_config('request.jwt.claim.org_id', ${context.orgId}, true)`)
          }

          // Switch to authenticated role for RLS
          await tx.execute(sql`SET LOCAL ROLE authenticated`)
        } else {
          // Unauthenticated - use anon role
          await tx.execute(sql`SET LOCAL ROLE anon`)
        }

        try {
          // Execute the callback with RLS context set
          return await callback(tx as NodePgDatabase<typeof schema>)
        } finally {
          // Reset role after transaction completes
          // This is technically not needed since transaction ends,
          // but included for explicitness and safety
          await tx.execute(sql`RESET ROLE`)
        }
      })
    }
  }
}

/**
 * Convenience function to get an RLS client and execute a single query.
 *
 * @param event - The H3 event from the request handler
 * @param callback - Query callback to execute with RLS
 * @returns Query result
 *
 * @example
 * ```typescript
 * const files = await withRLS(event, tx =>
 *   tx.select().from(schema.file)
 * )
 * ```
 */
export async function withRLS<T>(
  event: H3Event,
  callback: (tx: NodePgDatabase<typeof schema>) => Promise<T>
): Promise<T> {
  const client = await createRLSClient(event)
  return client.rls(callback)
}

/**
 * Convenience function to check if user is authenticated and get RLS client.
 * Throws 401 error if not authenticated.
 *
 * @param event - The H3 event from the request handler
 * @returns RLS client (guaranteed to have context)
 * @throws 401 Unauthorized if not authenticated
 *
 * @example
 * ```typescript
 * const client = await requireRLSClient(event)
 * // client.context is guaranteed to be non-null here
 * const files = await client.rls(tx => tx.select().from(schema.file))
 * ```
 */
export async function requireRLSClient(event: H3Event): Promise<RLSClient & { context: RLSContext }> {
  const client = await createRLSClient(event)

  if (!client.isAuthenticated || !client.context) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Authentication required for this operation'
    })
  }

  return client as RLSClient & { context: RLSContext }
}
