import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { sendBookingMessage } from '../../../../../utils/bookingMessages'
import { BookingError } from '../../../../../utils/submitBooking'

const body = z.object({ kind: z.enum(['quote', 'booking']) })

/**
 * POST /api/host/:slug/bookings/:code/messages — sends the guest their
 * quote or their booking again (#378, D146), by email (else SMS), through the
 * outbox (D88). Body: { kind: 'quote' | 'booking' }. The host's owners and
 * admins, or a sys-admin. The same kind within two minutes is 429. Recorded
 * in the history; the address and the text are never logged.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say which to send: quote or booking.' })
  try {
    return await sendBookingMessage(access.org.id, code, parsed.data.kind, { userId: access.user.id })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
