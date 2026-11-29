import { z } from 'zod'
import { latestKindRequest, orgProfile, requireOrgAccess } from '../../utils/orgKinds'
import { isTenantSignupEnabled } from '../../utils/tenantSignup'

/**
 * GET /api/org/profile?slug=… — an organisation's kinds and join history for
 * its members (D25). Drives the dashboard menu and Settings → Organization.
 */
const querySchema = z.object({ slug: z.string().min(1).max(80) })

export default defineEventHandler(async (event) => {
  const { slug } = await getValidatedQuery(event, querySchema.parse)
  const { org, role } = await requireOrgAccess(event, slug)
  const request = await latestKindRequest(org.id)
  return {
    ...orgProfile(org),
    myRole: role,
    hostRequest: request ? { id: request.id, status: request.status, createdAt: request.createdAt, decidedAt: request.decidedAt } : null,
    hostRequestsAutoApproved: isTenantSignupEnabled()
  }
})
