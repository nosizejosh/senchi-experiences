import { and, eq } from 'drizzle-orm'
import { z } from '../../../../../../../../../shared/app/utils/zod'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireHostAccess } from '../../../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../../../shared/utils/holds'
import { BookingError } from '../../../../../../../utils/submitBooking'
import { answerChange } from '../../../../../../../utils/weatherChanges'

const body = z.object({ answer: z.enum(['yes', 'no']), supplier: z.string().uuid() })

/**
 * POST /api/host/:slug/bookings/:code/weather-changes/:id/answer — the host's
 * owners and admins, or a sys-admin, record one supplier's answer to a
 * weather change (#590, D261): a partner with no login (staff call them), the
 * host's own stay or stop, or any partner who answered by phone (D229).
 * { answer, supplier } (the supplier's organisation id, one of the change's).
 * One no ends it; the last yes holds the places. Another host's booking is
 * 404; nothing waiting, or already answered, is 409.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!isBookingCode(code) || !/^[0-9a-f-]{36}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Answer yes or no, for one of the change\'s suppliers.' })
  // Another host's booking is 404 before anything else is said about it
  const [b] = await getAdminDB().select({ id: booking.id }).from(booking).where(and(eq(booking.code, code), eq(booking.organizationId, access.org.id))).limit(1)
  if (!b) throw createError({ statusCode: 404, statusMessage: 'Booking not found' })
  try {
    return await answerChange(id, { hostId: access.org.id, supplierId: parsed.data.supplier, bookingId: b.id }, parsed.data.answer, { userId: access.user.id })
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
