import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { isIsoDate } from '../../../../../../../catalogue/shared/utils/quote'
import { planMove } from '../../../../../utils/moveBooking'
import { BookingError } from '../../../../../utils/submitBooking'

/**
 * GET /api/host/:slug/bookings/:code/move?date=&keepPrice= — what moving a
 * booking to another day would do (#377, D145): the new total from the
 * server, what's paid and left, the balance date, each stop's new date, and
 * whether the partners must agree first. Changes nothing. The host's owners
 * and admins, or a sys-admin; another host's booking is 404.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const q = getQuery(event)
  const date = String(q.date ?? '')
  if (!isIsoDate(date)) throw createError({ statusCode: 400, statusMessage: 'Give the new day as date=YYYY-MM-DD' })
  setHeader(event, 'cache-control', 'private, no-store')
  try {
    return (await planMove(access.org.id, code, { date, keepPrice: q.keepPrice === 'true' || q.keepPrice === '1' })).preview
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
