import { eq } from 'drizzle-orm'
import { user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { moveBody, moveBooking } from '../../../../../utils/moveBooking'
import { BookingError } from '../../../../../utils/submitBooking'

/**
 * POST /api/host/:slug/bookings/:code/move — moves a booking to another day
 * (#377, D145). Body: { date, reason, keepPrice?,
 * partnersAgreed?, ordersOff? }. The
 * host's owners and admins, or a sys-admin. Prices, places and the balance
 * date come from the server; money already paid for the trip stays and nothing
 * is charged. What the guest ordered in the flat moves too; the orders named
 * in `ordersOff`, which the preview said can't, are cancelled and refunded
 * (#793, D366): at once when whoever moves it has two-step sign-in on (D104,
 * as D312), else owed until an owner or admin sends it from Today. The reason
 * is kept in the history.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = moveBody.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the new day (YYYY-MM-DD) and why it changes (3 to 200 characters).' })
  const [me] = await getAdminDB().select({ twoStep: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, access.user.id)).limit(1)
  try {
    return await moveBooking(access.org.id, code, parsed.data, { userId: access.user.id, mayRefund: !!me?.twoStep })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
