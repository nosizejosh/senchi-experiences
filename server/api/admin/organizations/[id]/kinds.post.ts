import { z } from 'zod'
import { requireMoneyAdmin, requireSysAdmin } from '../../../../../layers/payments/server/utils/requireSysAdmin'
import { applicationOf } from '../../../../utils/orgApplications'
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
  const user = await requireSysAdmin(event)
  const id = getRouterParam(event, 'id')!
  const body = await readValidatedBody(event, bodySchema.parse)
  // Making a host lets a business sell to guests: two-step sign-in, as for an application (#68, D291)
  if (body.action === 'approve' || (body.action === 'set' && body.isHost)) await requireMoneyAdmin(event)
  if (body.action === 'set') {
    // A business that signed itself up becomes a host by its application, never around it (#68, D291)
    const application = body.isHost ? await applicationOf(id) : null
    if (application && application.status !== 'approved') throw createError({ statusCode: 409, statusMessage: 'This business applied to sell. Decide its application instead.' })
    const org = await setOrgKinds(id, { isHost: body.isHost, isPartner: body.isPartner }, user.id, 'set by 82Brands')
    return { id, isHost: org.isHost, isPartner: org.isPartner }
  }
  const req = await decideKindRequest(body.requestId, body.action === 'approve', user.id)
  return { id, request: req.status }
})
