import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { testEvidence } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { findTester } from '../../../utils/tester'

/** GET /api/lab/evidence/:id — a screenshot, for the tester who sent it and sys-admins only (D65); 404 otherwise */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const [e] = await getAdminDB().select().from(testEvidence).where(eq(testEvidence.id, id)).limit(1)
  if (!e) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (!isSystemAdmin(user.role)) {
    const me = await findTester(user.id)
    if (!me || me.id !== e.testerId) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  setResponseHeaders(event, { 'content-type': e.mime, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' })
  return e.bytes
})
