/**
 * Get User Role API
 * 
 * Returns the current user's role in the active organization.
 */

import { getUserRole } from '../../utils/requirePermission'

export default defineEventHandler(async (event) => {
  const result = await getUserRole(event)
  
  if (!result) {
    return {
      role: null,
      orgId: null,
      message: 'Not authenticated or no active organization'
    }
  }
  
  return {
    role: result.role,
    orgId: result.orgId
  }
})
