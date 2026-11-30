import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { product, scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'

/** POST /api/host/:slug/products/:id/rules — when the product runs, e.g. Sat and Sun at 10:00 for 60 (#28) */
const body = z.object({
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  startTimes: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).max(12),
  capacityPerSlot: z.number().int().min(1).max(10_000),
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
  const [p] = await db.select({ id: product.id }).from(product).where(and(eq(product.id, id), eq(product.organizationId, org.id))).limit(1)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  const [row] = await db.insert(scheduleRule).values({
    organizationId: org.id,
    productId: p.id,
    daysOfWeek: [...new Set(r.daysOfWeek)].sort(),
    startTimes: [...new Set(r.startTimes)].sort(),
    capacityPerSlot: r.capacityPerSlot,
    validFrom: r.validFrom,
    validTo: r.validTo
  }).returning({ id: scheduleRule.id })
  await logAuditEvent({ userId: user.id, category: 'catalogue', action: 'schedule.rule.add', targetType: 'product', targetId: p.id, status: 'success' })
  return { id: row!.id }
})
