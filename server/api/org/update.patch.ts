/**
 * Update Organization API
 * 
 * Updates the current active organization's settings.
 * Requires owner role.
 */

import { useDB } from '../../utils/db'
import { organization } from '../../database/schema'
import { eq } from 'drizzle-orm'
import { checkOrgRole } from '../../utils/orgHelpers'
import { orgChangeProblem } from '../../utils/orgApplications'

export default defineEventHandler(async (event) => {
  // Check if current user is an owner
  const { orgId: activeOrgId } = await checkOrgRole(event, ['owner'])
  const db = await useDB(event)
  
  const body = await readBody(event)
  const { name, slug, logo } = body
  
  // The same rules for a name and an address as at sign-up (#68)
  const problem = await orgChangeProblem(activeOrgId, { name: name || undefined, slug: slug || undefined, logo })
  if (problem) throw createError({ statusCode: 400, statusMessage: problem })

  // Update organization
  const updateData: Partial<typeof organization.$inferInsert> = {}
  if (name) updateData.name = name
  if (slug) updateData.slug = slug
  if (logo !== undefined) updateData.logo = logo
  
  await db
    .update(organization)
    .set(updateData)
    .where(eq(organization.id, activeOrgId))
  
  return {
    success: true,
    message: 'Organization updated successfully'
  }
})
