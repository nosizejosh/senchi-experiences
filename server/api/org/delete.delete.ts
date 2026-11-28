/**
 * Delete Organization API
 * 
 * Permanently deletes the current active organization.
 * Requires owner role.
 */

import { useDB } from '../../utils/db'
import { organization } from '../../database/schema'
import { eq } from 'drizzle-orm'
import { checkOrgRole } from '../../utils/orgHelpers'

export default defineEventHandler(async (event) => {
  // Check if current user is an owner
  const { orgId: activeOrgId } = await checkOrgRole(event, ['owner'])
  const db = await useDB(event)
  
  // Delete organization (cascade will handle members, invitations, etc.)
  await db
    .delete(organization)
    .where(eq(organization.id, activeOrgId))
  
  return {
    success: true,
    message: 'Organization deleted successfully'
  }
})
