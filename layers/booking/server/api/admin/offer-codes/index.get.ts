import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { listOfferCodes } from '../../../utils/referrals'

/** GET /api/admin/offer-codes — offer codes (D100) with their uses; set here since D171. Sys-admins only */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await listOfferCodes()
})
