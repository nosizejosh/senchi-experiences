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
import { slugProblem } from '../../utils/orgSlug'

export default defineEventHandler(async (event) => {
  // Check if current user is an owner
  const { orgId: activeOrgId } = await checkOrgRole(event, ['owner'])
  const db = await useDB(event)
  
  const body = await readBody(event)
  const { name, slug, logo } = body
  
  // A new address follows the same rule as at sign-up (#68)
  if (slug) {
    const [current] = await db.select({ slug: organization.slug }).from(organization).where(eq(organization.id, activeOrgId)).limit(1)
    const problem = slug === current?.slug ? null : await slugProblem(String(slug))
    if (problem) throw createError({ statusCode: 400, statusMessage: problem })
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
