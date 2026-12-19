import { and, eq } from 'drizzle-orm'
import { z } from '../../../../../../../../../shared/app/utils/zod'
import { booking, bookingLine } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireHostAccess } from '../../../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../../../shared/utils/holds'
import { BookingError } from '../../../../../../../utils/submitBooking'
import { answerMove } from '../../../../../../../utils/weatherPlans'

const body = z.object({ answer: z.enum(['yes', 'no']), day: z.number().int().min(0).max(60).default(0) })

/**
 * POST /api/host/:slug/bookings/:code/lines/:product/move — the host's owners
 * and admins, or a sys-admin, record the answer to a move the guest asked for
 * because of the weather (#536, D229): for a partner with no login yet (staff
 * call them), the host's own stops, or any partner who answered by phone, as
 * staff record asks (D80). { answer: 'yes' | 'no', day } (the stop's day of
 * the trip, 0 by default). Yes moves the places to the new departure (409 if
 * it filled up); no keeps the time. Either way the guest is told by text and
 * email. Another host's booking is 404; no move waiting is 409.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const product = String(getRouterParam(event, 'product') ?? '')
  if (!isBookingCode(code) || !/^[a-z0-9-]{2,80}$/.test(product)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Answer yes or no.' })
  // Another host's booking is 404 before anything else is said about it (as on answer and cancel)
  const [l] = await getAdminDB().select({ id: bookingLine.id }).from(bookingLine).innerJoin(booking, eq(booking.id, bookingLine.bookingId))
    .where(and(eq(booking.code, code), eq(booking.organizationId, access.org.id), eq(bookingLine.productSlug, product), eq(bookingLine.day, parsed.data.day))).limit(1)
  if (!l) throw createError({ statusCode: 404, statusMessage: 'Booking not found' })
  try {
    return await answerMove(l.id, { hostId: access.org.id }, parsed.data.answer, { userId: access.user.id })
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
