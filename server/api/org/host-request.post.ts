import { z } from 'zod'
import { createKindRequest, latestKindRequest, requireOrgAccess } from '../../utils/orgKinds'
import { applicationOf } from '../../utils/orgApplications'
import { logAuditEvent } from '../../utils/auditLogger'

/**
 * POST /api/org/host-request — a partner's owner or admin asks to become a
 * host (a full tenant) (D25). 82Brands decides in System → Organisations,
 * whether or not self sign-up is on (#68, D291).
 */
const bodySchema = z.object({ slug: z.string().min(1).max(80), note: z.string().max(500).optional() })

export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, bodySchema.parse)
  const { user, org, role } = await requireOrgAccess(event, body.slug)
  if (role !== 'owner' && role !== 'admin') {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden', message: 'Only the organisation\'s owner or an admin can ask' })
  }
  if (org.isHost) throw createError({ statusCode: 409, statusMessage: 'Already a host' })
  const last = await latestKindRequest(org.id)
  // A business that signed itself up has an application for this (#68): two ways to ask would be two reviews
  const application = await applicationOf(org.id)
  if (application && application.status !== 'approved') throw createError({ statusCode: 409, statusMessage: 'This organisation already has an application' })
  if (last?.status === 'pending') throw createError({ statusCode: 409, statusMessage: 'Already requested', message: 'A request is already waiting for 82Brands' })

  await createKindRequest(org.id, user.id, body.note)
  await logAuditEvent({ userId: user.id, category: 'organization', action: 'host_requested', targetType: 'organization', targetId: org.id, status: 'pending' })

  return { status: 'pending' }
})
