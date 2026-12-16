import { partnerMoney, requirePartnerAccess } from '../../../utils/partnerPortal'

/**
 * GET /api/partner/:slug/money — the partner's payouts from every host they
 * supply, and the months with a statement (#64, D169, D124). Read-only.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await partnerMoney(access.org.id)
})
