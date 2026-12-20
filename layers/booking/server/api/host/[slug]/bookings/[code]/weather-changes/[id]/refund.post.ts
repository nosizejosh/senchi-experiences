import { and, eq } from 'drizzle-orm'
import { z } from '../../../../../../../../../shared/app/utils/zod'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireHostAccess } from '../../../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../../../shared/utils/holds'
import { BookingError } from '../../../../../../../utils/submitBooking'
import { requireTwoStep } from '../../../../../../../utils/twoStep'
import { refundChangePayment, sendChangeRefund } from '../../../../../../../utils/weatherChanges'

const body = z.object({ confirm: z.literal(true), paymentId: z.string().uuid().optional() })

/**
 * POST /api/host/:slug/bookings/:code/weather-changes/:id/refund — the
 * host's owners and admins, or a sys-admin, with two-step sign-in (D61,
 * D104), send what a weather change owes the guest back (#590, D261), once.
 * The amount is the change's, worked out by the server when it applied;
 * { confirm: true } only. Another host's booking is 404; nothing owed, or
 * already sent, is 409. Paystack refusing it is raised for Josh (D83).
 * With `paymentId`: refunds in full a payment for this change that bought
 * nothing, when System → Weather left it for a person (D268).
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!isBookingCode(code) || !/^[0-9a-f-]{36}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Confirm the refund.' })
  // Another host's booking is 404 before anything else is said about it, two-step sign-in included
  const [b] = await getAdminDB().select({ id: booking.id }).from(booking).where(and(eq(booking.code, code), eq(booking.organizationId, access.org.id))).limit(1)
  if (!b) throw createError({ statusCode: 404, statusMessage: 'Booking not found' })
  await requireTwoStep(access.user.id, 'send a refund')
  try {
    if (parsed.data.paymentId) return await refundChangePayment(code, id, parsed.data.paymentId, access.org.id, { userId: access.user.id })
    return await sendChangeRefund(code, id, access.org.id, { userId: access.user.id })
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
