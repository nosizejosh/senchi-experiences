import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { product, scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { keepHuntTimes } from '~~/layers/trails/server/utils/huntTicketGuard'
import { trace } from '~~/layers/activity/server/utils/trace'

/** POST /api/host/:slug/products/:id/rules — when the product runs, e.g. Sat and Sun at 10:00 for 60 (#28); one rule per weekday for any dates (#178); a stay's rule may set the fewest nights for arrivals on its days (#215) */
const body = z.object({
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  startTimes: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).max(12),
  capacityPerSlot: z.number().int().min(1).max(10_000),
  /** Stays: the fewest nights for an arrival on these days, e.g. 2 from Friday and Saturday (#215) */
  minNights: z.number().int().min(1).max(30).nullable().optional(),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable()
})

export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the rule' })
  const r = parsed.data
  if (r.validTo && r.validTo < r.validFrom) throw createError({ statusCode: 400, statusMessage: 'The end date is before the start date' })
  const db = getAdminDB()
  // One rule per weekday for any dates: no duplicates, no two answers for a Saturday (#178)
  const days = [...new Set(r.daysOfWeek)].sort()
  const times = [...new Set(r.startTimes)].sort()
  const { p, row } = await db.transaction(async (tx) => {
    // Locked, so a partner changing its days in the same moment (#745) can't leave a weekday with two answers
    const [p] = await tx.select({ id: product.id }).from(product).where(and(eq(product.id, id), eq(product.organizationId, org.id))).for('update').limit(1)
    if (!p) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
    await keepHuntTimes(tx, p.id)
    const existing = await tx.select({ daysOfWeek: scheduleRule.daysOfWeek, startTimes: scheduleRule.startTimes, capacityPerSlot: scheduleRule.capacityPerSlot, validFrom: scheduleRule.validFrom, validTo: scheduleRule.validTo })
      .from(scheduleRule).where(and(eq(scheduleRule.productId, p.id), eq(scheduleRule.organizationId, org.id)))
    const clash = ruleClashMessage(existing, { daysOfWeek: days, startTimes: times, capacityPerSlot: r.capacityPerSlot, validFrom: r.validFrom, validTo: r.validTo })
    if (clash) throw createError({ statusCode: 409, statusMessage: clash })
    const [made] = await tx.insert(scheduleRule).values({
      organizationId: org.id,
      productId: p.id,
      daysOfWeek: days,
      startTimes: times,
      capacityPerSlot: r.capacityPerSlot,
      minNights: r.minNights ?? null,
      validFrom: r.validFrom,
      validTo: r.validTo
    }).returning({ id: scheduleRule.id })
    return { p, row: made }
  })
  await trace({ action: 'schedule.rule.add', userId: user.id, subject: { type: 'product', id: p.id } })
  // Guests see the change on their next page load (#177)
  await clearPublicCaches()
  // A ride sold from its owner's cars has as many places as cars that can go, whatever was typed (#1118)
  await syncFleetProducts({ productId: p.id, userId: user.id, reason: 'no car can go' })
  // The product's slots follow its schedule within a minute (#34)
  await queueSlotSync(p.id)
  return { id: row!.id }
})
