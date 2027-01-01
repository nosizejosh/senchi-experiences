import { z } from '../../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { revokeOpsToken } from '../../../../../utils/opsTokens'

/** POST /api/admin/ops/tokens/:id/revoke — stops a token at once (#1092, D498). Any sys-admin, without two-step sign-in: shutting a door never waits */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = z.uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw createError({ statusCode: 404, statusMessage: 'No such token' })
  return await revokeOpsToken(me.id, id.data)
})
