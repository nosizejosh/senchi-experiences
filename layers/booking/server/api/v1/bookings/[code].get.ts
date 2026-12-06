import { eq } from 'drizzle-orm'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { v1Booking } from '../../../../../catalogue/shared/utils/apiV1'
import { isBookingCode } from '../../../../shared/utils/holds'
import { bookingView } from '../../../utils/bookingView'
import { checkBookingStatusToken } from '../../../utils/bookingLink'

/**
 * GET /api/v1/bookings/:code?token=… — public with the booking's status
 * token, the agent path's status (#119, D85). That token reads the status
 * only; the booking page's own token doesn't work here, nor this one there.
 * A wrong code or token both answer 404. Never the contact details.
 */
export default defineEventHandler(async (event) => {
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const token = String(getQuery(event).token ?? '')
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code)) throw notFound()
  const [b] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingStatusToken(b.id, token)) throw notFound()
  const view = (await bookingView(b.id))!
  setHeader(event, 'cache-control', 'no-store')
  return v1Booking(view, { status: token }, geoSite(event).origin)
})
