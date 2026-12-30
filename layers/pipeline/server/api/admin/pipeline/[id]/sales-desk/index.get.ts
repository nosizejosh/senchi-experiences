import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { pipelineFail } from '../../../../../utils/leads'
import { salesDeskPage } from '../../../../../utils/salesDesk'

/** GET /api/admin/pipeline/:id/sales-desk — the lead's research card and drafts, and whether the desk is on (#1096, D471, D472). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  try {
    return await salesDeskPage(id, me.id)
  }
  catch (err) {
    pipelineFail(err)
  }
})
