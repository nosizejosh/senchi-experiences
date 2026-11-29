import type { H3Event } from 'h3'
import { requireAuth } from './auth'
import { isSystemAdmin } from './isSystemAdmin'

/**
 * Tables the generic admin list/count routes may read (D27). Anything else,
 * in particular account (password hashes), session (sign-in tokens), jwks
 * (signing keys) and verification (one-time codes), is never readable
 * through an API, not even by a sys-admin.
 */
export const ADMIN_READABLE_TABLES = ['user', 'organization', 'member', 'invitation', 'auditLog', 'file'] as const

export function isAdminReadableTable(name: string): boolean {
  return (ADMIN_READABLE_TABLES as readonly string[]).includes(name)
}

/** Signed-in sys-admin and an allow-listed table, or 401/403/404. */
export async function requireAdminTable(event: H3Event, tableName: string | undefined) {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  }
  if (!tableName || !isAdminReadableTable(tableName)) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  return user
}
