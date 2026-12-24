import { z } from 'zod'
import { applicationOf, applicationView } from '../../../utils/orgApplications'
import { requireOrgAccess } from '../../../utils/orgKinds'

/**
 * GET /api/org/application?slug= — the organisation's application to sell on
 * the platform (#68, D291), for its members and sys-admins. 404 when it never
 * applied (82Brands added it).
 */
export default defineEventHandler(async (event) => {
  const { slug } = await getValidatedQuery(event, z.object({ slug: z.string().min(1).max(80) }).parse)
  const { org, role } = await requireOrgAccess(event, slug)
  setHeader(event, 'cache-control', 'private, no-store')
  const a = await applicationOf(org.id)
  if (!a) throw createError({ statusCode: 404, statusMessage: 'This organisation has no application' })
  return { ...applicationView(a), canEdit: role === 'owner' || role === 'admin' }
})
