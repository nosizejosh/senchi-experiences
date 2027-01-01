import { requirePartnerAccess } from '../../../../../../booking/server/utils/partnerPortal'
import { partnerKit } from '../../../../utils/contentQueuePartner'

/** GET /api/partner/:slug/launch-kit — the partner's approved launch kit, or null (#1364): its words with its tagged link, and its picture. Its owners and admins; never cached */
export default defineEventHandler(async (event) => {
  const { org } = await requirePartnerAccess(event, { answer: true })
  setHeader(event, 'cache-control', 'private, no-store')
  return { kit: await partnerKit(org.id) }
})
