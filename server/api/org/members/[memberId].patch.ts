/**
 * Update Member Role API
 * 
 * Updates a member's role in the current active organization.
 * Requires owner role to change roles.
 */

import { trace } from '~~/layers/activity/server/utils/trace'
import { getAuthSession } from '../../../utils/auth'
import { checkOrgPermission } from '../../../utils/orgHelpers'
import { useDB } from '../../../utils/db'
import { member } from '../../../database/schema'
import { eq, and } from 'drizzle-orm'
import { isTeamRole } from '../../../utils/permissions'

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
  
  const body = await readBody(event)
  const { role } = body
  
  if (!role || !['member', 'admin', 'owner'].includes(role)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid role. Must be member, admin, or owner'
    })
  }
  
  await checkOrgPermission(event, { member: ['update'] })

  const db = await useDB(event)
  // Get the target member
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
  
  // A scout isn't on the team (#1102, D441): one is invited to it with another email, never turned into a member here
  if (!isTeamRole(targetMember[0]!.role)) throw createError({ statusCode: 409, statusMessage: 'A scout can\'t be put on the team from here. Remove them in System → Scouts, then invite them.' })

  // If demoting an owner, check there's at least one other owner
  if (targetMember[0].role === 'owner' && role !== 'owner') {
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
        statusMessage: 'Cannot demote the last owner. Promote another member first.'
      })
    }
  }
  
  // Update the role
  await db
    .update(member)
    .set({ role })
    .where(eq(member.id, memberId))
  
  await trace({ action: 'team.role_changed', subject: { type: 'organization', id: activeOrgId }, userId: session.user.id, facts: { role, roleBefore: targetMember[0]!.role, person: targetMember[0]!.userId } })

  return {
    success: true,
    message: 'Member role updated successfully'
  }
})
