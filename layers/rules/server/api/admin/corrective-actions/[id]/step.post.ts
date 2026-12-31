import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { readCorrective, stepBody } from '../../../../utils/correctiveActionBody'
import { correctiveFail, takeStep } from '../../../../utils/correctiveActions'

/** POST /api/admin/corrective-actions/:id/step — does the step it is at (#1126, D478). The last closes it, and only with something lasting that changed. Sys-admins only */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  return takeStep(id, await readCorrective(event, stepBody), me.id).catch(correctiveFail)
})
