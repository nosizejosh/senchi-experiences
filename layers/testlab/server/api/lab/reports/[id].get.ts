import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { testReport } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireTester } from '../../../utils/tester'

/** GET /api/lab/reports/:id — one of the tester's own reports, to change it (#280); 404 for anyone else's */
export default defineEventHandler(async (event) => {
  const { tester: me } = await requireTester(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const [r] = await getAdminDB().select().from(testReport).where(and(eq(testReport.id, id), eq(testReport.testerId, me.id))).limit(1)
  if (!r) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const { reviewedBy: _r, testerId: _t, ...rest } = r
  return rest
})
