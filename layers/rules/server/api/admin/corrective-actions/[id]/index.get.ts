import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { correctiveFail, oneCorrectiveAction } from '../../../../utils/correctiveActions'

/** GET /api/admin/corrective-actions/:id — one record with all that happened to it (#1126). Sys-admins only */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  return oneCorrectiveAction(routeId(event)).catch(correctiveFail)
})
