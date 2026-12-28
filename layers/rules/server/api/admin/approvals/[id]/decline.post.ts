import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { decline } from '../../../../approvals/approvals'

const body = z.object({ reason: z.string().max(400) })

/** POST /api/admin/approvals/:id/decline — no, with why; kept, and nothing is done (#1090, D451). Sys-admins, the one who asked included: that takes it back */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  return decline(id, b.data.reason, me.id)
})
