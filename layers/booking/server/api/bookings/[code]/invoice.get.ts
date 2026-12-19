import { eq } from 'drizzle-orm'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { textPdf } from '~~/server/utils/simplePdf'
import { isBookingCode } from '../../../../shared/utils/holds'
import { checkBookingToken } from '../../../utils/bookingLink'
import { invoiceDocument } from '../../../utils/corporate'
import { corporateFail } from '../../../utils/corporateRoute'

/**
 * GET /api/bookings/:code/invoice?token=… — the booking's invoice in force,
 * as PDF (#63, D224), for the company paying it: public with the booking's
 * signed token, like the booking page. A wrong code or token, or no invoice,
 * is 404. Rate-limited per address. Names the company, never the guest.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`invoice-read:${clientIp(event)}`, 30, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const token = getQuery(event).token as string | undefined
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Not found' })
  if (!isBookingCode(code)) throw notFound()
  const [b] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, token)) throw notFound()
  try {
    const doc = await invoiceDocument({ bookingId: b.id })
    setHeader(event, 'cache-control', 'private, no-store')
    setHeader(event, 'content-type', 'application/pdf')
    setHeader(event, 'content-disposition', `attachment; filename="Invoice ${doc.number}.pdf"`)
    return textPdf({ title: `Invoice ${doc.number}`, lines: doc.lines, footer: doc.footer })
  }
  catch (err) {
    corporateFail(err)
  }
})
