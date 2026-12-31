import { and, eq } from 'drizzle-orm'
import { scheduleException } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { keepHuntDay } from '~~/layers/trails/server/utils/huntTicketGuard'
import { trace } from '~~/layers/activity/server/utils/trace'

/** DELETE /api/host/:slug/products/:id/exceptions/:exId (#28) */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const productId = routeId(event)
  const exId = routeId(event, 'exId')
  const [day] = await getAdminDB().select({ onDate: scheduleException.onDate }).from(scheduleException).where(and(eq(scheduleException.id, exId), eq(scheduleException.productId, productId), eq(scheduleException.organizationId, org.id))).limit(1)
  if (day) await keepHuntDay(getAdminDB(), productId, day.onDate, 'open')
  const deleted = await getAdminDB().delete(scheduleException)
    .where(and(eq(scheduleException.id, exId), eq(scheduleException.productId, productId), eq(scheduleException.organizationId, org.id)))
    .returning({ id: scheduleException.id })
  if (!deleted.length) throw createError({ statusCode: 404, statusMessage: 'Date not found' })
  await trace({ action: 'schedule.exception.remove', userId: user.id, subject: { type: 'product', id: productId } })
  // Guests see the change on their next page load (#177)
  await clearPublicCaches()
  // The product's slots follow its schedule within a minute (#34)
  await queueSlotSync(productId)
  return { ok: true }
})
