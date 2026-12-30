import { requirePartnerAccess } from '../../../../../../booking/server/utils/partnerPortal'
import { partnerPickups } from '../../../../utils/tripDrivers'

/** GET /api/partner/:slug/drivers — the partner's own pick-ups from today on, each with its driver (#1112, R27). Its members; booking codes only, never a guest */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { canEdit: access.canAnswer, ...await partnerPickups(access.org.id) }
})
