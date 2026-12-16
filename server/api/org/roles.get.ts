/**
 * Org Roles & Permissions Matrix API
 *
 * Returns the full role/permission matrix derived from the server-side
 * permissions config (`rolesMatrix()`). Used by the tenant Settings > Roles page.
 */

import { getAuthSession } from '../../utils/auth'
import { rolesMatrix } from '../../utils/rolesMatrix'

export default defineEventHandler(async (event) => {
  const session = await getAuthSession(event)
  if (!session?.user) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  return { success: true, data: rolesMatrix() }
})
