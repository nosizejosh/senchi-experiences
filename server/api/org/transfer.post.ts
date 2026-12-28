/**
 * Transfer Organization Ownership API
 * 
 * Transfers ownership of the organization to another member.
 * Requires owner role.
 */

import { trace } from '~~/layers/activity/server/utils/trace'
import { getAuthSession } from '../../utils/auth'
import { useDB } from '../../utils/db'
import { member, user } from '../../database/schema'
import { onTheTeam } from '../../utils/teamGate'
import { eq, and } from 'drizzle-orm'
import { checkOrgRole } from '../../utils/orgHelpers'

export default defineEventHandler(async (event) => {
  // Check if current user is an owner
  const { orgId: activeOrgId } = await checkOrgRole(event, ['owner'])
  
  const session = await getAuthSession(event)
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
  
  const db = await useDB(event)
  
  const body = await readBody(event)
  const { email } = body
  
  if (!email) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Email is required'
    })
  }
  
  // Find the user by email
  const targetUser = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email))
    .limit(1)
  
  // Check if target user is a member of this organization
  const targetMember = await db
    .select({ id: member.id, role: member.role })
    .from(member)
    .where(and(
      eq(member.organizationId, activeOrgId),
      eq(member.userId, targetUser[0]?.id ?? session.user.id),
      // A scout is in the organisation but not on its team, so never its owner (#1102, D441)
      onTheTeam
    ))
    .limit(1)
  
  // One answer for no account and no membership: this never tells whether an address has an account (#68)
  if (!targetUser.length || !targetMember.length) {
    throw createError({
      statusCode: 400,
      statusMessage: 'User must be a member of this organization'
    })
  }
  
  // Cannot transfer to yourself
  if (targetUser[0].id === session.user.id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Cannot transfer ownership to yourself'
    })
  }
  
  // Promote target user to owner
  await db
    .update(member)
    .set({ role: 'owner' })
    .where(eq(member.id, targetMember[0].id))
  
  // Demote current user to admin
  const currentMember = await db
    .select({ id: member.id })
    .from(member)
    .where(and(
      eq(member.organizationId, activeOrgId),
      eq(member.userId, session.user.id)
    ))
    .limit(1)
  
  await db
    .update(member)
    .set({ role: 'admin' })
    .where(eq(member.id, currentMember[0].id))
  
  await trace({ action: 'team.role_changed', subject: { type: 'organization', id: activeOrgId }, userId: session.user.id, facts: { role: 'owner', roleBefore: targetMember[0]!.role, person: targetUser[0]!.id } })
  await trace({ action: 'team.role_changed', subject: { type: 'organization', id: activeOrgId }, userId: session.user.id, facts: { role: 'admin', roleBefore: 'owner', person: session.user.id } })

  return {
    success: true,
    message: 'Ownership transferred successfully'
  }
})
