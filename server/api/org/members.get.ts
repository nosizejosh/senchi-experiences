/**
 * Get Organization Members API
 * 
 * Returns the list of members for the current active organization.
 * Uses Better Auth's organization system.
 */

import { useDB } from '../../utils/db'
import { member, user } from '../../database/schema'
import { eq } from 'drizzle-orm'
import { getActiveOrgId } from '../../utils/orgHelpers'

export default defineEventHandler(async (event) => {
  const activeOrgId = await getActiveOrgId(event)
  const db = await useDB(event)
  
  // Get all members for this organization with user details
  const members = await db
    .select({
      id: member.id,
      role: member.role,
      createdAt: member.createdAt,
      userId: user.id,
      name: user.name,
      email: user.email,
      image: user.image
    })
    .from(member)
    .innerJoin(user, eq(member.userId, user.id))
    .where(eq(member.organizationId, activeOrgId))
  
  return {
    success: true,
    data: members.map(m => ({
      id: m.id,
      userId: m.userId,
      name: m.name || 'Unknown',
      email: m.email,
      role: m.role,
      createdAt: m.createdAt,
      avatar: m.image ? { src: m.image } : { alt: m.name?.[0]?.toUpperCase() || 'U' }
    }))
  }
})
