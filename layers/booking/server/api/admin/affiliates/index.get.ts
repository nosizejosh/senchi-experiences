import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { listAffiliates } from '../../../utils/referrals'

/** GET /api/admin/affiliates — affiliates with their link, own share, bookings and what's owed (D171). Never a payout number. Sys-admins only */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await listAffiliates()
})
