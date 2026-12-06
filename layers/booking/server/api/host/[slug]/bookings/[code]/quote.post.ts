import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { quoteBody, sendQuote } from '../../../../../utils/sendQuote'
import { BookingError } from '../../../../../utils/submitBooking'

/**
 * POST /api/host/:slug/bookings/:code/quote — the host's owners and admins,
 * or a sys-admin (#39, D81). Body: { lines: [{ product, amountPesewas }],
 * validUntil, note? }, a price for every stop. The booking must belong to
 * the host in the address (404 otherwise) and be a request or a quote.
 * Moves no money: the guest pays the deposit through checkout (#36).
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = quoteBody.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give a price for every stop (pesewas), a valid-until date and, if you like, a note.' })
  try {
    return await sendQuote(code, parsed.data, { userId: access.user.id, organizationId: access.org.id })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
