import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { booking, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireHostAccess } from '../../../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../../../shared/utils/holds'
import { answerLine } from '../../../../../../../utils/partnerAnswers'
import { BookingError } from '../../../../../../../utils/submitBooking'

const body = z.object({ answer: z.enum(['accept', 'decline']) })

/**
 * POST /api/host/:slug/bookings/:code/lines/:product/answer — the host's
 * owners and admins, or a sys-admin (#38, D80). Records the partner's
 * answer on an asked line: { answer: 'accept' | 'decline' }. A decline
 * cancels the booking and refunds it in full, so whoever declines needs
 * two-step sign-in, as on every money route (D61, D84; #45 put the button
 * in hosts' hands, D104). The booking must belong to the host in the
 * address (404 otherwise).
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const product = String(getRouterParam(event, 'product') ?? '')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!isBookingCode(code) || !/^[a-z0-9-]{2,80}$/.test(product)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Answer accept or decline.' })
  // Another host's booking is 404 before anything else is said about it (as on cancel)
  const [own] = await getAdminDB().select({ id: booking.id }).from(booking).where(and(eq(booking.code, code), eq(booking.organizationId, access.org.id))).limit(1)
  if (!own) throw createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (parsed.data.answer === 'decline') {
    const [row] = await getAdminDB().select({ on: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, access.user.id)).limit(1)
    if (!row?.on) throw createError({ statusCode: 403, statusMessage: 'Two-step sign-in required', message: 'Turn on two-step sign-in in Settings → Security before a decline refunds a guest' })
  }
  try {
    return await answerLine(code, product, parsed.data.answer, { userId: access.user.id, organizationId: access.org.id })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
