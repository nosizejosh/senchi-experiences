import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { and, asc, count, desc, eq, gte, ilike, lte, or } from 'drizzle-orm'
import { z } from 'zod'
import { auditLog, user as userTable } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { useDB } from '~~/server/utils/db'

const querySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  category: z.string().optional(),
  status: z.enum(['success', 'failure', 'pending']).optional(),
  userId: z.string().uuid().optional(),
  search: z.string().max(100).optional(),
  // Sortable columns in System → Audit log (#79)
  sortBy: z.enum(['createdAt', 'category', 'action', 'status', 'targetType']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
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
    // action, target id or the acting user's email (#79)
    const like = `%${query.search}%`
    filters.push(or(ilike(auditLog.action, like), ilike(auditLog.targetId, like), ilike(userTable.email, like))!)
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
    .leftJoin(userTable, eq(userTable.id, auditLog.userId))
    .where(whereClause)
  const total = totalResult[0]?.count || 0

  // Get paginated results
  const page = query.page
  const limit = query.limit
  const offset = (page - 1) * limit

  const sortColumn = auditLog[query.sortBy]
  const results = await db
    .select({
      id: auditLog.id,
      userId: auditLog.userId,
      userName: userTable.name,
      userEmail: userTable.email,
      category: auditLog.category,
      action: auditLog.action,
      targetType: auditLog.targetType,
      targetId: auditLog.targetId,
      ipAddress: auditLog.ipAddress,
      status: auditLog.status,
      details: auditLog.details,
      createdAt: auditLog.createdAt
    })
    .from(auditLog)
    .leftJoin(userTable, eq(userTable.id, auditLog.userId))
    .where(whereClause)
    .orderBy(query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn), desc(auditLog.id))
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
