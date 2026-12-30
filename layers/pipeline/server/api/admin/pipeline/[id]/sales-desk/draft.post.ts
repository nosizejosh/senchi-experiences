import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { z } from '../../../../../../../shared/app/utils/zod'
import { DRAFT_KINDS } from '../../../../../../shared/utils/salesDesk'
import { pipelineFail } from '../../../../../utils/leads'
import { draftByHand } from '../../../../../utils/salesDesk'

const body = z.object({ kind: z.enum(DRAFT_KINDS), code: z.string().trim().toUpperCase().max(20).optional(), again: z.boolean().optional() })

/** POST /api/admin/pipeline/:id/sales-desk/draft — { kind, code?, again? }: writes a first contact, a follow-up, or the quote for a linked request, into the approvals inbox (#1096, D472). `again` throws away one nobody sent. Sends nothing. Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say what to draft: approach, follow_up or quote.' })
  try {
    return await draftByHand(id, b.data, me.id)
  }
  catch (err) {
    pipelineFail(err)
  }
})
