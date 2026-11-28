/**
 * Get Current Organization API
 * 
 * Returns the current active organization details.
 */

import { useDB } from '../../utils/db'
import { organization } from '../../database/schema'
import { eq } from 'drizzle-orm'
import { getActiveOrgId } from '../../utils/orgHelpers'

export default defineEventHandler(async (event) => {
  const activeOrgId = await getActiveOrgId(event)
  const db = await useDB(event)
  const orgs = await db
    .select()
    .from(organization)
    .where(eq(organization.id, activeOrgId))
    .limit(1)
  
  if (!orgs.length) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Organization not found'
    })
  }
  
  return {
    success: true,
    data: orgs[0]
  }
})
