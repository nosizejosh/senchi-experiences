import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { and, count, desc, eq, gte, ilike, lte } from 'drizzle-orm'
import { z } from 'zod'
import { auditLog } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { useDB } from '~~/server/utils/db'

const querySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  category: z.string().optional(),
  status: z.enum(['success', 'failure', 'pending']).optional(),
  userId: z.string().uuid().optional(),
  search: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional()
})

export default defineEventHandler(async (event) => {
  // Require admin role
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) {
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

  if (query.category) {
    filters.push(eq(auditLog.category, query.category))
  }

  if (query.status) {
    filters.push(eq(auditLog.status, query.status))
  }

  if (query.userId) {
    filters.push(eq(auditLog.userId, query.userId))
  }

  if (query.search) {
    filters.push(ilike(auditLog.action, `%${query.search}%`))
  }

  if (query.startDate) {
    filters.push(gte(auditLog.createdAt, new Date(query.startDate)))
  }

  if (query.endDate) {
    filters.push(lte(auditLog.createdAt, new Date(query.endDate)))
  }

  const whereClause = filters.length > 0 ? and(...filters) : undefined

  // Get total count
  const totalResult = await db
    .select({ count: count() })
    .from(auditLog)
    .where(whereClause)
  const total = totalResult[0]?.count || 0

  // Get paginated results
  const page = query.page
  const limit = query.limit
  const offset = (page - 1) * limit

  const results = await db
    .select()
    .from(auditLog)
    .where(whereClause)
    .orderBy(desc(auditLog.createdAt))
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
