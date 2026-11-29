import { z } from 'zod'
import { createKindRequest, decideKindRequest, latestKindRequest, requireOrgAccess } from '../../utils/orgKinds'
import { isTenantSignupEnabled } from '../../utils/tenantSignup'
import { logAuditEvent } from '../../utils/auditLogger'

/**
 * POST /api/org/host-request — a partner's owner or admin asks to become a
 * host (a full tenant) (D25). 82Brands approves in System → Organisations;
 * approved at once when NUXT_TENANT_SIGNUP_ENABLED=true.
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
  if (last?.status === 'pending') throw createError({ statusCode: 409, statusMessage: 'Already requested', message: 'A request is already waiting for 82Brands' })

  const requestId = await createKindRequest(org.id, user.id, body.note)
  await logAuditEvent({ userId: user.id, category: 'organization', action: 'host_requested', targetType: 'organization', targetId: org.id, status: 'pending' })

  if (isTenantSignupEnabled()) {
    await decideKindRequest(requestId, true, null)
    return { status: 'approved' }
  }
  return { status: 'pending' }
})
