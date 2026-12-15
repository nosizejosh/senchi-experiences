import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { buildPayouts } from '../../../../utils/payoutList'

/**
 * POST /api/host/:slug/payouts/build — builds this week's list now, as the
 * Monday job does (#46). Moves no money. The host's owners and admins, or a
 * sys-admin.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  return await buildPayouts({ orgId: access.org.id, by: access.user.id })
})
