import { z } from '../../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { saveRuleOwner } from '../../../../utils/rulebook'

const body = z.object({ owner: z.string().min(1).max(60), reason: z.string().max(300), basedOn: z.string().max(40).nullable() })

/** PUT /api/admin/rulebook/:id/owner — gives a rule to another sys-admin (#1086): two-step sign-in, a reason and the version read, kept in its history */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the owner, a reason and the version you read' })
  return saveRuleOwner(getRouterParam(event, 'id'), b.data.owner, { userId: user.id, reason: b.data.reason, basedOn: b.data.basedOn })
})
