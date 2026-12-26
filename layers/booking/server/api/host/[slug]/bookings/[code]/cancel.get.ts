import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { previewCancel } from '../../../../../utils/cancelBooking'
import { BookingError } from '../../../../../utils/submitBooking'

/**
 * GET /api/host/:slug/bookings/:code/cancel?why=guest|full_refund — the
 * host's members, or a sys-admin (#323, D84). What cancelling today would
 * keep and refund, and from which payments; changes nothing. The booking
 * must belong to the host in the address (404 otherwise).
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const why = getQuery(event).why === 'full_refund' ? 'full_refund' : 'guest'
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  setHeader(event, 'cache-control', 'no-store')
  try {
    const p = await previewCancel(code, why, access.org.id)
    return { ...p, perPayment: p.perPayment.map(({ reference, amountPesewas, roundedUpPesewas, tooSmall }) => ({ reference, amountPesewas, roundedUpPesewas, tooSmall })) }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
