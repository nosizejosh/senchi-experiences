import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { makeAgreement } from '../../../../../utils/agreementMake'
import { requireScout } from '../../../../../utils/scoutAccess'

/** POST /api/scout/:slug/prospects/:id/agreement — makes the link one of their own partners signs with (#1105, D505). Every word comes from the standard text and the pack: the request carries none */
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  return await makeAgreement({ orgId: org.id, userId: user.id }, routeId(event))
})
