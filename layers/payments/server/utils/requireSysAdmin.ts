import type { H3Event } from 'h3'
import { requireAuth } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'

/**
 * Signed-in system admin only (D17). Used by the payment test endpoints until
 * slice 3, when guest checkout is started from a booking whose amount the
 * server computes (D23).
 */
export async function requireSysAdmin(event: H3Event) {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden', message: 'Admin access required' })
  }
  return user
}
