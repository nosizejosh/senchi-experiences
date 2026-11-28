/**
 * Check Permissions API
 * 
 * Checks if the current user has specific permissions in the active organization.
 * This is the server-side validation for client permission checks.
 */

import { checkPermission, type PermissionCheck } from '../../utils/requirePermission'

export default defineEventHandler(async (event) => {
  const body = await readBody<{ permissions: PermissionCheck }>(event)
  
  if (!body?.permissions) {
    throw createError({
      statusCode: 400,
      message: 'Missing permissions in request body'
    })
  }

  const result = await checkPermission(event, body.permissions)
  
  return {
    allowed: result.allowed,
    role: result.role,
    reason: result.reason
  }
})
