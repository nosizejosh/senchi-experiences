import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { count, desc } from 'drizzle-orm'
import { z } from 'zod'
import { user } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { useDB } from '~~/server/utils/db'

const querySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20)
})

export default defineEventHandler(async (event) => {
  // Require admin role
  const currentUser = await requireAuth(event)
  if (!isSystemAdmin(currentUser.role)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'Admin access required'
    })
  }

  const query = await getValidatedQuery(event, querySchema.parse)
  const db = await useDB(event)

  // Get total count
  const totalResult = await db.select({ count: count() }).from(user)
  const total = totalResult[0]?.count || 0

  // Get paginated results
  const page = query.page
  const limit = query.limit
  const offset = (page - 1) * limit

  const results = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      image: user.image,
      role: user.role,
      banned: user.banned,
      banReason: user.banReason,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt
    })
    .from(user)
    .orderBy(desc(user.createdAt))
    .limit(limit)
    .offset(offset)

  return {
    data: results,
    total,
    page,
    limit
  }
})
