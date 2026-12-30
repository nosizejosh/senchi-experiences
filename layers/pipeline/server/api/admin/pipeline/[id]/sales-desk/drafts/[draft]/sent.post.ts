import { requireSysAdmin } from '../../../../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../../../../catalogue/server/utils/hostCatalogue'
import { z } from '../../../../../../../../../shared/app/utils/zod'
import { pipelineFail } from '../../../../../../../utils/leads'
import { markSent } from '../../../../../../../utils/salesDesk'

const body = z.object({ message: z.number().int().min(0).max(2) })

/** POST /api/admin/pipeline/:id/sales-desk/drafts/:draft/sent — { message }: a person says they sent it, themselves (#1096). Writes the time; sends nothing. Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const draft = routeId(event, 'draft')
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say which message: 0, 1 or 2.' })
  try {
    return await markSent(id, draft, b.data.message, me.id)
  }
  catch (err) {
    pipelineFail(err)
  }
})
