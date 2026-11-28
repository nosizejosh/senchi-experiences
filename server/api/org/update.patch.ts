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

export default defineEventHandler(async (event) => {
  // Check if current user is an owner
  const { orgId: activeOrgId } = await checkOrgRole(event, ['owner'])
  const db = await useDB(event)
  
  const body = await readBody(event)
  const { name, slug, logo } = body
  
  // Validate slug format
  if (slug && !/^[a-z0-9-]+$/.test(slug)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Slug can only contain lowercase letters, numbers, and hyphens'
    })
  }
  
  // Check if slug is already taken (if changing)
  if (slug) {
    const existingOrg = await db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.slug, slug))
      .limit(1)
    
    if (existingOrg.length && existingOrg[0].id !== activeOrgId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'This URL is already taken'
      })
    }
  }
  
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
