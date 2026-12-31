import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { tipPayouts } from '../../../utils/tipPayouts'
import { tipsOffice } from '../../../utils/tips'

/** GET /api/admin/tips — the tips that wait, the longest first, those answered lately, the spotters and their cash (#1110, D507). Never a phone. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { ...await tipsOffice(), payouts: await tipPayouts() }
})
