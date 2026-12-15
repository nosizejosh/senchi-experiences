import { requireHostAccess } from '../../../../../catalogue/server/utils/hostCatalogue'
import { todayForHost } from '../../../utils/staffBookings'

/**
 * GET /api/host/:slug/today — what needs action (#45, D104): stops waiting
 * on a partner with the time left, quote requests, quotes out, balances due
 * within a week, holds about to lapse, and today's and tomorrow's trips.
 * The host's members, or a sys-admin; another host's address is refused.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await todayForHost(access.org.id)
})
