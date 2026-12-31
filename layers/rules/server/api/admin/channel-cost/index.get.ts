import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { channelCostPage } from '../../../utils/channelCost'

/** GET /api/admin/channel-cost — sys-admins only (#1097, D501). What each campaign, and each product on each channel, costs to win a booking against its limit; whether Meta is connected, by the names of what is missing and never a value */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return channelCostPage()
})
