import { requireSysAdmin } from '../../../../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../../../../catalogue/server/utils/hostCatalogue'
import { pipelineFail } from '../../../../../../../utils/leads'
import { askAgain } from '../../../../../../../utils/salesDesk'

/** POST /api/admin/pipeline/:id/sales-desk/drafts/:draft/ask — asks for the yes again on a draft that was declined or ran out (#1096). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const id = routeId(event)
  const draft = routeId(event, 'draft')
  try {
    return await askAgain(id, draft)
  }
  catch (err) {
    pipelineFail(err)
  }
})
