/**
 * Delete Organization API
 *
 * Deleting an organisation is a one-way door (D88, docs/code/35-one-way-doors.md):
 * the database cascades it to members, catalogue, partnerships and files.
 * 82Brands, hosts and partners are never deleted here (409); bookings and
 * payments also refuse it at the database (`on delete restrict`). Only an
 * organisation that is none of these (one made by mistake) can be deleted,
 * by its owner; not one 82Brands is reading or has declined (#68), whose
 * application is the record of that; nor one that is an affiliate (#747). Better-Auth's own delete endpoint is switched off.
 */

import { useDB } from '../../utils/db'
import { getAdminDB } from '../../utils/db-admin'
import { affiliate, file, organiserProfile, organization, orgApplication, session } from '../../database/schema'
import { eq } from 'drizzle-orm'
import { checkOrgRole } from '../../utils/orgHelpers'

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

  // In one go, so an application sent meanwhile is never lost (#68). A session on this organisation points at it (#728)
  const gone = await getAdminDB().transaction(async (tx) => {
    const [a] = await tx.select({ status: orgApplication.status }).from(orgApplication).where(eq(orgApplication.organizationId, activeOrgId)).for('update').limit(1)
    if (a && a.status !== 'draft') return 'sent' as const
    // Archived ones too: a file kept as evidence outlives nothing it belongs to (D190)
    const [f] = await tx.select({ id: file.id }).from(file).where(eq(file.organizationId, activeOrgId)).limit(1)
    if (f) return 'files' as const
    // An organiser's photo (#892) is a stored copy: removing them for good deletes it too (#729)
    const [face] = await tx.select({ photoId: organiserProfile.photoId }).from(organiserProfile).where(eq(organiserProfile.organizationId, activeOrgId)).limit(1)
    if (face?.photoId) return 'files' as const
    // Its payments as an affiliate, and their tax, are filed under it (#747, D320)
    const [aff] = await tx.select({ id: affiliate.id }).from(affiliate).where(eq(affiliate.partnerOrganizationId, activeOrgId)).limit(1)
    if (aff) return 'affiliate' as const
    await tx.update(session).set({ activeOrganizationId: null }).where(eq(session.activeOrganizationId, activeOrgId))
    await tx.delete(organization).where(eq(organization.id, activeOrgId))
    return 'deleted' as const
  })
  if (gone !== 'deleted') {
    throw createError({
      statusCode: 409,
      statusMessage: 'This organisation can\'t be deleted',
      message: gone === 'sent' ? 'It has sent 82Brands an application. Ask 82Brands to remove it instead.' : gone === 'affiliate' ? 'It is an affiliate of 82Brands, and its payments are filed under it. Ask 82Brands to close it instead.' : 'It has files, archived ones included. Ask 82Brands to remove it instead.'
    })
  }

  return {
    success: true,
    message: 'Organization deleted successfully'
  }
})
