import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { listReferralCodes } from '../../../utils/referrals'

/** GET /api/admin/codes/referrals — guests' referral codes: first name, bookings it brought, gift cards it earned (D171). Sys-admins only */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await listReferralCodes()
})
