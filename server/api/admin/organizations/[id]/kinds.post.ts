import { z } from 'zod'
import { requireAuth } from '../../../../utils/auth'
import { isSystemAdmin } from '../../../../utils/isSystemAdmin'
import { decideKindRequest, setOrgKinds } from '../../../../utils/orgKinds'

/**
 * POST /api/admin/organizations/:id/kinds — 82Brands decides a host request,
 * or sets an organisation's kinds directly (D25). Every change is audited and
 * the join history (joined_as, joined_via) is never altered.
 */
const bodySchema = z.union([
  z.object({ action: z.enum(['approve', 'decline']), requestId: z.uuid() }),
  z.object({ action: z.literal('set'), isHost: z.boolean().optional(), isPartner: z.boolean().optional() })
])

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  const id = getRouterParam(event, 'id')!
  const body = await readValidatedBody(event, bodySchema.parse)
  if (body.action === 'set') {
    const org = await setOrgKinds(id, { isHost: body.isHost, isPartner: body.isPartner }, user.id, 'set by 82Brands')
    return { id, isHost: org.isHost, isPartner: org.isPartner }
  }
  const req = await decideKindRequest(body.requestId, body.action === 'approve', user.id)
  return { id, request: req.status }
})
