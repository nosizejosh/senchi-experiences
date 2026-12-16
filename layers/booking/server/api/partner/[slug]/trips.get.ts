import { partnerTrips, requirePartnerAccess } from '../../../utils/partnerPortal'

/**
 * GET /api/partner/:slug/trips?when=upcoming|past — the partner's stops by
 * day (#64, D169): from today on, or before today (newest first, last 100).
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event)
  const when = getQuery(event).when === 'past' ? 'past' : 'upcoming'
  setHeader(event, 'cache-control', 'private, no-store')
  return { when, stops: await partnerTrips(access.org.id, when) }
})
