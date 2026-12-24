import { z } from 'zod'
import { latestKindRequest, orgProfile, requireOrgAccess } from '../../utils/orgKinds'
import { applicationOf } from '../../utils/orgApplications'

/**
 * GET /api/org/profile?slug=… — an organisation's kinds and join history for
 * its members (D25). Drives the dashboard menu and Settings → Organization.
 */
const querySchema = z.object({ slug: z.string().min(1).max(80) })

export default defineEventHandler(async (event) => {
  const { slug } = await getValidatedQuery(event, querySchema.parse)
  const { org, role } = await requireOrgAccess(event, slug)
  const [request, application] = await Promise.all([latestKindRequest(org.id), org.joinedVia === 'self_signup' ? applicationOf(org.id) : null])
  return {
    ...orgProfile(org),
    myRole: role,
    hostRequest: request ? { id: request.id, status: request.status, createdAt: request.createdAt, decidedAt: request.decidedAt } : null,
    /** A business that signed itself up: where its application stands (#68, D291); null for the rest */
    application: application ? { status: application.status, kind: application.kind } : null
  }
})
