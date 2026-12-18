import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requirePartnerAccess } from '../../../../../utils/partnerPortal'
import { BookingError } from '../../../../../utils/submitBooking'
import { transferContact } from '../../../../../utils/liveTrip'

/**
 * GET /api/partner/:slug/lines/:id/contact — the lead guest's first name and
 * phone for a pick-up (#132, D205, amending D80 and D169 for transfers only).
 * Owners and admins of the partner, from 2 hours before the pick-up to 2
 * hours after; any other time 403, any other stop 403, another partner's
 * 404. Each view is a row in trip_contact_view; the number is never logged.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event, { answer: true })
  const lineId = routeId(event)
  setHeader(event, 'cache-control', 'private, no-store')
  try {
    return await transferContact(access.org.id, lineId, access.user.id)
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
