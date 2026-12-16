import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { moveBody, moveBooking } from '../../../../../utils/moveBooking'
import { BookingError } from '../../../../../utils/submitBooking'

/**
 * POST /api/host/:slug/bookings/:code/move — moves a booking to another day
 * (#377, D145). Body: { date, reason, keepPrice?, partnersAgreed? }. The
 * host's owners and admins, or a sys-admin. Prices, places and the balance
 * date come from the server; money already paid stays and nothing is charged
 * or refunded. The reason is kept in the history.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = moveBody.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the new day (YYYY-MM-DD) and why it changes (3 to 200 characters).' })
  try {
    return await moveBooking(access.org.id, code, parsed.data, { userId: access.user.id })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
