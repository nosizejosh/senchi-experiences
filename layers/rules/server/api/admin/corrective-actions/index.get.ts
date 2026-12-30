import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { correctiveFail, theCorrectiveActions } from '../../../utils/correctiveActions'

/** GET /api/admin/corrective-actions — every record that isn't over, the late ones first, and the last that are (#1126). Sys-admins only; guests by booking code */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  return theCorrectiveActions().catch(correctiveFail)
})
