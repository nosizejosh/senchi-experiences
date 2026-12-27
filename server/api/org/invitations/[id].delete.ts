/**
 * Cancel Org Invitation API
 *
 * Cancels a pending invitation. Requires invitation.cancel permission.
 */

import { trace } from '~~/layers/activity/server/utils/trace'
import { useDB } from '../../../utils/db'
import { invitation } from '../../../database/schema'
import { eq, and } from 'drizzle-orm'
import { checkOrgPermission, getActiveOrgId } from '../../../utils/orgHelpers'

export default defineEventHandler(async (event) => {
  await checkOrgPermission(event, { invitation: ['cancel'] })
  const activeOrgId = await getActiveOrgId(event)
  const invitationId = getRouterParam(event, 'id')

  if (!invitationId) {
    throw createError({ statusCode: 400, statusMessage: 'Invitation ID is required' })
  }

  const db = await useDB(event)

  const existing = await db
    .select({ id: invitation.id, status: invitation.status })
    .from(invitation)
    .where(and(
      eq(invitation.id, invitationId),
      eq(invitation.organizationId, activeOrgId)
    ))
    .limit(1)

  if (!existing.length) {
    throw createError({ statusCode: 404, statusMessage: 'Invitation not found' })
  }

  if (existing[0].status !== 'pending') {
    throw createError({ statusCode: 400, statusMessage: 'Only pending invitations can be cancelled' })
  }

  await db
    .update(invitation)
    .set({ status: 'cancelled' })
    .where(eq(invitation.id, invitationId))

  await trace({ action: 'team.invitation_cancelled', subject: { type: 'organization', id: activeOrgId } })

  return { success: true, message: 'Invitation cancelled' }
})
