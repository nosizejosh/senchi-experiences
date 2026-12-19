import { partnerHome, requirePartnerAccess } from '../../../utils/partnerPortal'
import { partnerMoves } from '../../../utils/weatherPlans'
import { partnerChanges } from '../../../utils/weatherChanges'
import { partnerToday } from '../../../utils/liveTrip'

/**
 * GET /api/partner/:slug/home — the partner's Home (#64, D169): asks to
 * answer (soonest deadline first), moves guests asked for because of the
 * weather (#135), today's stops with their status taps (#132), the next 7
 * days, and what they're owed.
 * The partner's members; a sys-admin reads. Their own stops only, no guest details.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { ...(await partnerHome(access.org.id)), moves: await partnerMoves(access.org.id), changes: await partnerChanges(access.org.id), today: await partnerToday(access.org.id), canAnswer: access.canAnswer, partner: access.org.name }
})
