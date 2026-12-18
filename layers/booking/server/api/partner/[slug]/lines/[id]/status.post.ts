import { z } from 'zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requirePartnerAccess } from '../../../../../utils/partnerPortal'
import { BookingError } from '../../../../../utils/submitBooking'
import { partnerTap } from '../../../../../utils/liveTrip'

const body = z.object({
  kind: z.enum(['on_my_way', 'here', 'picked_up', 'guests_arrived', 'boarding', 'back']).optional(),
  minutes: z.number().int().nullable().optional(),
  /** Take back the partner's own last tap on this stop, within 2 minutes */
  undo: z.string().uuid().optional()
}).refine(b => !!b.kind !== !!b.undo, 'kind or undo')

/**
 * POST /api/partner/:slug/lines/:id/status — the partner taps a stop's
 * status on the day (#132, D205): On my way (with 10, 20, 30, 40 or 60
 * minutes), Here, Picked up on a transfer; Guests arrived, Boarding, Back on
 * any other stop; or undoes its last tap within 2 minutes. Owners and admins
 * of the partner. Another partner's stop is 404; a stop not booked or not
 * today is 409; a tap that doesn't fit the stop is 400.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event, { answer: true })
  const lineId = routeId(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say which status, or which tap to undo.' })
  setHeader(event, 'cache-control', 'no-store')
  try {
    return await partnerTap(access.org.id, lineId, parsed.data, access.user.id)
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
