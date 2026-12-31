import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { scoutAgreement } from '../../../../../utils/agreementMake'
import { requireScout } from '../../../../../utils/scoutAccess'

/** GET /api/scout/:slug/prospects/:id/agreement — where the agreement of one of their own stands, its link while it can be signed, and what is in the way of one (#1105, D505) */
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event)
  return await scoutAgreement({ orgId: org.id, userId: user.id }, routeId(event))
})
