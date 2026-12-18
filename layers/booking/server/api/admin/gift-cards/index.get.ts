import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { listGiftCards } from '../../../utils/giftCards'

/**
 * GET /api/admin/gift-cards — this month's sales, what cards still hold,
 * and the cards by their last four characters (D170). Never a full code or
 * the buyer's contact. Sys-admins only.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await listGiftCards()
})
