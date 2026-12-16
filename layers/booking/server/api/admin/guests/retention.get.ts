import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { retentionSweep } from '../../../utils/guestData'

/**
 * GET /api/admin/guests/retention — what the monthly retention job (#433,
 * D134) would forget if it ran now: counts only, changes nothing. Sys-admins.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await retentionSweep({ dryRun: true })
})
