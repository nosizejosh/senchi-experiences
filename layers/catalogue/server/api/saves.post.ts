import { and, eq, sql, ne } from 'drizzle-orm'
import { z } from 'zod'
import { product, productSaveDay } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'

/**
 * POST /api/saves — public (#229, D51). A guest's heart on a product adds
 * one to today's count (or, taken off, one to today's "unsaves"), so hosts
 * and partners can see interest. Nothing about the guest is stored or
 * logged: no address, device or list name, only the product and the day.
 * Published products only; anything else is quietly ignored. 60 a minute
 * from one address, so a script can't inflate the counts much.
 */
const body = z.object({
  product: z.string().regex(/^[a-z0-9-]{2,80}$/),
  saved: z.boolean()
})

export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Send a product and whether it was saved.' })
  if (!allowRequest(`saves:${clientIp(event)}`, 60, 60_000)) {
    setResponseStatus(event, 204)
    return null
  }
  const db = getAdminDB()
  const [p] = await db.select({ id: product.id, org: product.organizationId }).from(product)
    .where(and(eq(product.slug, parsed.data.product), and(eq(product.status, 'published'), ne(product.inStay, 'only')))).limit(1)
  if (p) {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Accra' })
    const add = parsed.data.saved ? { saves: 1, unsaves: 0 } : { saves: 0, unsaves: 1 }
    await db.insert(productSaveDay).values({ organizationId: p.org, productId: p.id, onDate: today, ...add })
      .onConflictDoUpdate({
        target: [productSaveDay.productId, productSaveDay.onDate],
        set: { saves: sql`${productSaveDay.saves} + ${add.saves}`, unsaves: sql`${productSaveDay.unsaves} + ${add.unsaves}` }
      })
  }
  setResponseStatus(event, 204)
  return null
})
