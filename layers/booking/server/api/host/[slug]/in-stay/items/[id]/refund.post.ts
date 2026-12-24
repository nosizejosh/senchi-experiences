import { and, eq } from 'drizzle-orm'
import { z } from '../../../../../../../../shared/app/utils/zod'
import { stayOrderItem } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { paystackError } from '../../../../../../../../payments/server/utils/paystackError'
import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { refundItem } from '../../../../../../utils/inStayHost'
import { BookingError } from '../../../../../../utils/submitBooking'
import { requireTwoStep } from '../../../../../../utils/twoStep'

/**
 * POST /api/host/:slug/in-stay/items/:id/refund — the host's owners and
 * admins, or a sys-admin, with two-step sign-in (D61, D104): sends back what
 * was paid for an item the host couldn't do (#66, D313), once. The amount is
 * the item's own; { confirm: true } only.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  if (!z.object({ confirm: z.literal(true) }).strict().safeParse(await readBody(event).catch(() => null)).success) throw createError({ statusCode: 400, statusMessage: 'Confirm the refund.' })
  // Another host's item is 404 before anything else is said about it
  const [i] = await getAdminDB().select({ id: stayOrderItem.id }).from(stayOrderItem).where(and(eq(stayOrderItem.id, id), eq(stayOrderItem.organizationId, access.org.id))).limit(1)
  if (!i) throw createError({ statusCode: 404, statusMessage: 'Order not found' })
  await requireTwoStep(access.user.id, 'send a refund')
  try {
    return await refundItem(access.org.id, id, { userId: access.user.id })
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    return paystackError(e)
  }
})
