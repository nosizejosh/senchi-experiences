import type { H3Event } from 'h3'
import { requireAuth } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'

/** System → Test Lab: sys-admins only (D27, D64); 401 signed out, 403 otherwise */
export async function requireLabAdmin(event: H3Event) {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  return user
}
