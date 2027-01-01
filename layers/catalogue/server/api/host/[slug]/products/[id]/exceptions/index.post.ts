import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { product, scheduleException } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { keepHuntDay } from '~~/layers/trails/server/utils/huntTicketGuard'
import { trace } from '~~/layers/activity/server/utils/trace'

/** POST /api/host/:slug/products/:id/exceptions — a closed date or changed capacity (#28) */
const body = z.object({
  onDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  closed: z.boolean(),
  capacity: z.number().int().min(0).max(10_000).nullable(),
  note: z.string().trim().max(200).nullable()
})

export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the date' })
  const x = parsed.data
  if (!x.closed && x.capacity == null) throw createError({ statusCode: 400, statusMessage: 'Give the capacity for that day, or mark it closed' })
  const db = getAdminDB()
  const [p] = await db.select({ id: product.id, fromFleet: product.fromFleet }).from(product).where(and(eq(product.id, id), eq(product.organizationId, org.id))).limit(1)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  if (!x.closed && p.fromFleet) throw createError({ statusCode: 400, statusMessage: 'Its places follow the list of cars, so a day is open with those or closed.' })
  if (!x.closed) await keepHuntDay(db, p.id, x.onDate, 'places')
  // The host's now, whoever closed it before (#745)
  const values = { closed: x.closed, capacity: x.closed ? null : x.capacity, note: x.note, closedByOrganizationId: null }
  const [row] = await db.insert(scheduleException)
    .values({ organizationId: org.id, productId: p.id, onDate: x.onDate, ...values })
    .onConflictDoUpdate({ target: [scheduleException.productId, scheduleException.onDate], set: values })
    .returning({ id: scheduleException.id })
  await trace({ action: 'schedule.exception.set', userId: user.id, subject: { type: 'product', id: p.id } })
  // Guests see the change on their next page load (#177)
  await clearPublicCaches()
  // The product's slots follow its schedule within a minute (#34)
  await queueSlotSync(p.id)
  return { id: row!.id }
})
