/**
 * Remove Member from Organization API
 * 
 * Removes a member from the current active organization.
 * Requires owner or admin role. Cannot remove the last owner.
 */

import { trace } from '~~/layers/activity/server/utils/trace'
import { getAuthSession } from '../../../utils/auth'
import { useDB } from '../../../utils/db'
import { member } from '../../../database/schema'
import { eq, and } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
  
  const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId
  
  if (!activeOrgId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'No active organization'
    })
  }
  
  const memberId = getRouterParam(event, 'memberId')
  
  if (!memberId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Member ID is required'
    })
  }
  
  // Check if current user has permission (owner or admin)
  const db = await useDB(event)
  const currentMember = await db
    .select({ role: member.role })
    .from(member)
    .where(and(
      eq(member.organizationId, activeOrgId),
      eq(member.userId, session.user.id)
    ))
    .limit(1)
  
  if (!currentMember.length || !['owner', 'admin'].includes(currentMember[0].role)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'You do not have permission to remove members'
    })
  }
  
  // Get the member to be removed
  const targetMember = await db
    .select({ id: member.id, role: member.role, userId: member.userId })
    .from(member)
    .where(and(
      eq(member.id, memberId),
      eq(member.organizationId, activeOrgId)
    ))
    .limit(1)
  
  if (!targetMember.length) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Member not found'
    })
  }
  
  // Cannot remove yourself
  if (targetMember[0].userId === session.user.id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'You cannot remove yourself. Transfer ownership first.'
    })
  }
  
  // If removing an owner, check there's at least one other owner
  if (targetMember[0].role === 'owner') {
    const ownerCount = await db
      .select({ id: member.id })
      .from(member)
      .where(and(
        eq(member.organizationId, activeOrgId),
        eq(member.role, 'owner')
      ))
    
    if (ownerCount.length <= 1) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Cannot remove the last owner. Transfer ownership first.'
      })
    }
  }
  
  // Remove the member
  await db
    .delete(member)
    .where(eq(member.id, memberId))
  
  await trace({ action: 'team.left', subject: { type: 'organization', id: activeOrgId }, userId: session.user.id, facts: { role: targetMember[0]!.role, person: targetMember[0]!.userId } })

  return {
    success: true,
    message: 'Member removed successfully'
  }
})
