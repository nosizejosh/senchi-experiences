import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { testCase, testPlan } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'

/** GET /api/admin/lab/plans/:id — sys-admins only (#279): the plan and every test, retired ones marked */
export default defineEventHandler(async (event) => {
  await requireLabAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const db = getAdminDB()
  const [plan] = await db.select().from(testPlan).where(eq(testPlan.id, id)).limit(1)
  if (!plan) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const cases = await db.select().from(testCase).where(eq(testCase.planId, id)).orderBy(asc(testCase.sortOrder), asc(testCase.number))
  return { ...plan, cases }
})
