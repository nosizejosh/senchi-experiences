/**
 * Accept Invitation API
 * 
 * Accepts an organization invitation and adds the user as a member.
 * Requires authentication.
 */

import { trace } from '~~/layers/activity/server/utils/trace'
import { getAuthSession } from '../../../../utils/auth'
import { useDB } from '../../../../utils/db'
import { invitation, member } from '../../../../database/schema'
import { eq, and } from 'drizzle-orm'
import { isScoutRole } from '../../../../utils/permissions'
import { clearScoutAreas } from '../../../../utils/teamGate'
import { v7 as uuidv7 } from 'uuid'

export default defineEventHandler(async (event) => {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'You must be logged in to accept an invitation'
    })
  }
  
  const invitationId = getRouterParam(event, 'id')
  
  if (!invitationId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invitation ID is required'
    })
  }
  
  const db = await useDB(event)
  
  // Get invitation
  const invitations = await db
    .select()
    .from(invitation)
    .where(eq(invitation.id, invitationId))
    .limit(1)
  
  if (!invitations.length) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Invitation not found'
    })
  }
  
  const inv = invitations[0]
  
  // Verify invitation email matches user email
  if (inv.email !== session.user.email) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This invitation is for a different email address'
    })
  }
  
  // Check if invitation is expired
  if (new Date(inv.expiresAt) < new Date()) {
    throw createError({
      statusCode: 410,
      statusMessage: 'Invitation has expired'
    })
  }
  
  // Check if invitation is pending
  if (inv.status !== 'pending') {
    throw createError({
      statusCode: 400,
      statusMessage: `Invitation has already been ${inv.status}`
    })
  }
  
  // Check if user is already a member
  const existingMember = await db
    .select()
    .from(member)
    .where(and(
      eq(member.organizationId, inv.organizationId),
      eq(member.userId, session.user.id)
    ))
    .limit(1)
  
  if (existingMember.length) {
    throw createError({
      statusCode: 400,
      statusMessage: 'You are already a member of this organization'
    })
  }
  
  if (isScoutRole(inv!.role)) await clearScoutAreas(session.user.id, inv!.organizationId)

  // Add user as member
  await db.insert(member).values({
    id: uuidv7(),
    organizationId: inv.organizationId,
    userId: session.user.id,
    role: inv.role
  })
  
  // Update invitation status
  await db
    .update(invitation)
    .set({ status: 'accepted' })
    .where(eq(invitation.id, invitationId))
  
  await trace({ action: 'team.joined', subject: { type: 'organization', id: inv!.organizationId }, userId: session.user.id, facts: { role: inv!.role, person: session.user.id } })

  return {
    success: true,
    message: 'Invitation accepted successfully'
  }
})
