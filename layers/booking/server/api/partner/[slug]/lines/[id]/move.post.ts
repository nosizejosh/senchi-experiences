import { z } from 'zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requirePartnerAccess } from '../../../../../utils/partnerPortal'
import { BookingError } from '../../../../../utils/submitBooking'
import { answerMove } from '../../../../../utils/weatherPlans'

const body = z.object({ answer: z.enum(['yes', 'no']) })

/**
 * POST /api/partner/:slug/lines/:id/move — the partner answers a move the
 * guest asked for because of the weather (#135, D181). Owners and admins of
 * the partner only. { answer: 'yes' } moves the stop's places to the new
 * departure (409 if it filled up meanwhile); 'no' leaves it as it is.
 * Another partner's stop is 404; no move waiting is 409.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event, { answer: true })
  const lineId = routeId(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Answer yes or no.' })
  try {
    return await answerMove(lineId, { partnerId: access.org.id }, parsed.data.answer, { userId: access.user.id })
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
