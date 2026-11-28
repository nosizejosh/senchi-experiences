import { and, count, desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { subscription } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { useDB } from '~~/server/utils/db'

const querySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  status: z.string().optional()
})

export default defineEventHandler(async (event) => {
  // Require admin role
  const user = await requireAuth(event)
  if (user.role !== 'admin') {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'Admin access required'
    })
  }

  const query = await getValidatedQuery(event, querySchema.parse)
  const db = await useDB(event)

  // Build filters
  const filters = []

  if (query.status) {
    filters.push(eq(subscription.status, query.status))
  }

  const whereClause = filters.length > 0 ? and(...filters) : undefined

  // Get total count
  const totalResult = await db
    .select({ count: count() })
    .from(subscription)
    .where(whereClause)
  const total = totalResult[0]?.count || 0

  // Get paginated results
  const page = query.page
  const limit = query.limit
  const offset = (page - 1) * limit

  const results = await db
    .select()
    .from(subscription)
    .where(whereClause)
    .orderBy(desc(subscription.id))
    .limit(limit)
    .offset(offset)

  return {
    data: results,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit)
  }
})
