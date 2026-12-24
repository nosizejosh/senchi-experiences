/**
 * Delete Organization API
 *
 * Deleting an organisation is a one-way door (D88, docs/code/35-one-way-doors.md):
 * the database cascades it to members, catalogue, partnerships and files.
 * 82Brands, hosts and partners are never deleted here (409); bookings and
 * payments also refuse it at the database (`on delete restrict`). Only an
 * organisation that is none of these (one made by mistake) can be deleted,
 * by its owner; not one 82Brands is reading or has declined (#68), whose
 * application is the record of that. Better-Auth's own delete endpoint is switched off.
 */

import { useDB } from '../../utils/db'
import { organization } from '../../database/schema'
import { eq } from 'drizzle-orm'
import { checkOrgRole } from '../../utils/orgHelpers'
import { applicationOf } from '../../utils/orgApplications'

export default defineEventHandler(async (event) => {
  // Check if current user is an owner
  const { orgId: activeOrgId } = await checkOrgRole(event, ['owner'])
  const db = await useDB(event)

  const [org] = await db
    .select({ isPlatform: organization.isPlatform, isHost: organization.isHost, isPartner: organization.isPartner })
    .from(organization)
    .where(eq(organization.id, activeOrgId))
  if (org && (org.isPlatform || org.isHost || org.isPartner)) {
    throw createError({
      statusCode: 409,
      statusMessage: 'This organisation can\'t be deleted',
      message: '82Brands, hosts and partners are never deleted: their catalogue, partners and bookings would go with them. Ask 82Brands to close it instead.'
    })
  }

  const application = await applicationOf(activeOrgId)
  if (application && application.status !== 'draft') {
    throw createError({ statusCode: 409, statusMessage: 'This organisation can\'t be deleted', message: 'It has sent 82Brands an application. Ask 82Brands to remove it instead.' })
  }

  // Delete organization (cascade will handle members, invitations, etc.)
  await db
    .delete(organization)
    .where(eq(organization.id, activeOrgId))

  return {
    success: true,
    message: 'Organization deleted successfully'
  }
})
