/**
 * Get Invitation Details API
 * 
 * Returns invitation details for the accept invitation page.
 * Public endpoint - no auth required.
 */

import { useDB } from '../../../utils/db'
import { invitation, organization, user } from '../../../database/schema'
import { eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const invitationId = getRouterParam(event, 'id')
  
  if (!invitationId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invitation ID is required'
    })
  }
  
  const db = await useDB(event)
  
  // Get invitation with organization and inviter details
  const invitations = await db
    .select({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      organizationId: invitation.organizationId,
      organizationName: organization.name,
      organizationSlug: organization.slug,
      organizationLogo: organization.logo,
      inviterName: user.name,
      inviterEmail: user.email
    })
    .from(invitation)
    .innerJoin(organization, eq(invitation.organizationId, organization.id))
    .innerJoin(user, eq(invitation.inviterId, user.id))
    .where(eq(invitation.id, invitationId))
    .limit(1)
  
  if (!invitations.length) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Invitation not found'
    })
  }
  
  const inv = invitations[0]!
  
  // Check if the invited email already has an account
  const existingUsers = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, inv.email))
    .limit(1)
  
  const userExists = existingUsers.length > 0
  
  // Check if invitation is expired
  if (new Date(inv.expiresAt) < new Date()) {
    throw createError({
      statusCode: 410,
      statusMessage: 'Invitation has expired'
    })
  }
  
  // Check if invitation is not pending
  if (inv.status !== 'pending') {
    throw createError({
      statusCode: 400,
      statusMessage: `Invitation has already been ${inv.status}`
    })
  }
  
  return {
    success: true,
    data: {
      id: inv.id,
      email: inv.email,
      role: inv.role,
      status: inv.status,
      expiresAt: inv.expiresAt,
      userExists,
      organization: {
        id: inv.organizationId,
        name: inv.organizationName,
        slug: inv.organizationSlug,
        logo: inv.organizationLogo
      },
      inviter: {
        name: inv.inviterName,
        email: inv.inviterEmail
      }
    }
  }
})
