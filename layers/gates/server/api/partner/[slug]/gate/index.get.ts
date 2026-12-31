import { requirePartnerAccess } from '../../../../../../booking/server/utils/partnerPortal'
import { pinPage } from '../../../../utils/pinPage'

/** GET /api/partner/:slug/gate — the business's own gate, its link and what it shows on (#1307, D484). Its members read it */
export default defineEventHandler(async (event) => {
  const { org, canAnswer } = await requirePartnerAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { canEdit: canAnswer, page: await pinPage({ kind: 'business', organizationId: org.id }, { business: org.name, place: null, town: null }) }
})
