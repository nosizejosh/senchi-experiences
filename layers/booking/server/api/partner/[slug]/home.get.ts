import { partnerHome, requirePartnerAccess } from '../../../utils/partnerPortal'

/**
 * GET /api/partner/:slug/home — the partner's Home (#64, D169): asks to
 * answer (soonest deadline first), the next 7 days, and what they're owed.
 * The partner's members; a sys-admin reads. Their own stops only, no guest details.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { ...(await partnerHome(access.org.id)), canAnswer: access.canAnswer, partner: access.org.name }
})
