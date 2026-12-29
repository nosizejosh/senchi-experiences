import { z } from '../../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { declineRun } from '../../../../../playbooks/run'

const body = z.object({ reason: z.string().max(400) })

/** POST /api/admin/playbooks/runs/:id/decline — says no to a task, with why; kept, and nothing is done (#1089, D449). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  return declineRun(id, b.data.reason, me.id)
})
