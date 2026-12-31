import { and, eq } from 'drizzle-orm'
import { scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { keepHuntTimes } from '~~/layers/trails/server/utils/huntTicketGuard'
import { trace } from '~~/layers/activity/server/utils/trace'

/** DELETE /api/host/:slug/products/:id/rules/:ruleId (#28) */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const productId = routeId(event)
  const ruleId = routeId(event, 'ruleId')
  await keepHuntTimes(getAdminDB(), productId)
  const deleted = await getAdminDB().delete(scheduleRule)
    .where(and(eq(scheduleRule.id, ruleId), eq(scheduleRule.productId, productId), eq(scheduleRule.organizationId, org.id)))
    .returning({ id: scheduleRule.id })
  if (!deleted.length) throw createError({ statusCode: 404, statusMessage: 'Rule not found' })
  await trace({ action: 'schedule.rule.remove', userId: user.id, subject: { type: 'product', id: productId } })
  // Guests see the change on their next page load (#177)
  await clearPublicCaches()
  // The product's slots follow its schedule within a minute (#34)
  await queueSlotSync(productId)
  return { ok: true }
})
