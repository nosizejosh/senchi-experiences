import { z } from '../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requirePartnerAccess } from '../../../../utils/partnerPortal'
import { BookingError } from '../../../../utils/submitBooking'
import { answerChange } from '../../../../utils/weatherChanges'

const body = z.object({ answer: z.enum(['yes', 'no']) })

/**
 * POST /api/partner/:slug/weather-changes/:id — the partner answers a weather
 * change the guest asked for (#590, D261): the stop on the next day, one more
 * night, or the swap's stop. Owners and admins of the partner only, for every
 * role they hold on it. One no ends it; the last yes holds the places
 * (refused if they filled up). Another partner's change is 404; one not
 * waiting, or already answered, is 409.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event, { answer: true })
  const id = routeId(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Answer yes or no.' })
  try {
    return await answerChange(id, { partnerId: access.org.id }, parsed.data.answer, { userId: access.user.id })
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
