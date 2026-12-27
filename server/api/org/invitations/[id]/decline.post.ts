/**
 * Decline Invitation API
 * 
 * Declines an organization invitation.
 * Requires authentication.
 */

import { trace } from '~~/layers/activity/server/utils/trace'
import { getAuthSession } from '../../../../utils/auth'
import { useDB } from '../../../../utils/db'
import { invitation } from '../../../../database/schema'
import { eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'You must be logged in to decline an invitation'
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
  
  // Update invitation status
  await db
    .update(invitation)
    .set({ status: 'declined' })
    .where(eq(invitation.id, invitationId))
  
  await trace({ action: 'team.invitation_declined', subject: { type: 'organization', id: inv!.organizationId }, actor: { kind: 'system' } })

  return {
    success: true,
    message: 'Invitation declined'
  }
})
