import { z } from '../../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { finishOpsDraft } from '../../../../../utils/opsDrafts'

/** POST /api/admin/ops/drafts/:id/done { as: 'used' | 'dropped' } — a person has seen to a draft (#1092). Nothing is sent by it. Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = z.uuid().safeParse(getRouterParam(event, 'id'))
  const input = z.object({ as: z.enum(['used', 'dropped']) }).safeParse(await readBody(event).catch(() => null))
  if (!id.success) throw createError({ statusCode: 404, statusMessage: 'No such draft' })
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Say whether it was used or dropped.' })
  return await finishOpsDraft(me.id, id.data, input.data.as)
})
