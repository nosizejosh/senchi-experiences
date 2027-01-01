import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { organization, partnership } from '../../database/schema'
import { getAdminDB } from '../../utils/db-admin'
import { latestKindRequest, orgProfile, requireOrgAccess } from '../../utils/orgKinds'
import { applicationOf } from '../../utils/orgApplications'
import { mayWorkTripDays } from '../../../layers/tripdays/server/utils/dutyRoster'

/** How many hosts sell what this partner offers */
const hostsOf = (partnerId: string) => getAdminDB().$count(partnership, and(eq(partnership.partnerOrganizationId, partnerId), inArray(partnership.hostOrganizationId, getAdminDB().select({ id: organization.id }).from(organization).where(eq(organization.isHost, true)))))

/**
 * GET /api/org/profile?slug=… — an organisation's kinds and join history for
 * its members (D25). Drives the dashboard menu and Settings → Organization.
 */
const querySchema = z.object({ slug: z.string().min(1).max(80) })

export default defineEventHandler(async (event) => {
  const { slug } = await getValidatedQuery(event, querySchema.parse)
  const { user, org, role } = await requireOrgAccess(event, slug)
  const [request, application] = await Promise.all([latestKindRequest(org.id), org.joinedVia === 'self_signup' ? applicationOf(org.id) : null])
  return {
    ...orgProfile(org),
    myRole: role,
    hostRequest: request ? { id: request.id, status: request.status, createdAt: request.createdAt, decidedAt: request.decidedAt } : null,
    /** 82Brands' own: whether the trip-day board is this person's to open (#1112) */
    tripDays: org.isPlatform && await mayWorkTripDays(user),
    /** Hires out cars and works with 82Brands alone (#1120, D530): nothing about experiences sold through a host is theirs */
    carOwner: application?.kind === 'rides' && org.isPartner && !org.isHost && !(await hostsOf(org.id)),
    /** A business that signed itself up: where its application stands (#68, D291); null for the rest */
    application: application ? { status: application.status, kind: application.kind } : null
  }
})
