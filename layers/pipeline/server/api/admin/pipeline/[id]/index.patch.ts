import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { leadFields } from '../../../../utils/leadBody'
import { changeLead, pipelineFail } from '../../../../utils/leads'

/** PATCH /api/admin/pipeline/:id — changes only the fields sent: the stage from the board, the rest from the lead's page (#1095, D439). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const parsed = leadFields.partial().safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'One of those fields can\'t be read. Reload the page and try again.' })
  try {
    return await changeLead(id, parsed.data, me.id)
  }
  catch (err) {
    pipelineFail(err)
  }
})
