/**
 * List Organization Invitations API
 *
 * Returns all invitations for the active org.
 * Requires invitation.create permission (owner / admin).
 */

import { useDB } from '../../utils/db'
import { invitation, user } from '../../database/schema'
import { eq, desc } from 'drizzle-orm'
import { checkOrgPermission, getActiveOrgId } from '../../utils/orgHelpers'

export default defineEventHandler(async (event) => {
  await checkOrgPermission(event, { invitation: ['create'] })
  const activeOrgId = await getActiveOrgId(event)
  const db = await useDB(event)

  const invitations = await db
    .select({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
      inviterName: user.name,
      inviterEmail: user.email
    })
    .from(invitation)
    .innerJoin(user, eq(invitation.inviterId, user.id))
    .where(eq(invitation.organizationId, activeOrgId))
    .orderBy(desc(invitation.createdAt))

  return {
    success: true,
    data: invitations
  }
})
