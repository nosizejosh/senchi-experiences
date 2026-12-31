import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { metaAdSets } from '../../../utils/channelCost'

/** GET /api/admin/channel-cost/ad-sets — sys-admins only (#1097, D502). The ad account's ad sets at Meta, to name one for a campaign */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return metaAdSets()
})
