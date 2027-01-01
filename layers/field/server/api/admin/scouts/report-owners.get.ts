import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { reportOwnersView } from '../../../utils/fieldReportOwnersNow'

/** GET /api/admin/scouts/report-owners — who has which kind of field report (#1108). Sys-admins only */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  return await reportOwnersView()
})
