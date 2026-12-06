import { z } from 'zod'
import { testRound } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'

/** POST /api/admin/lab/rounds — sys-admins only (#282): a new round, open, with a due date */
const body = z.object({
  name: z.string().trim().min(3).max(120),
  kind: z.enum(['full', 'regression', 'spot']),
  source: z.string().trim().max(120).nullable().optional(),
  dueOn: z.iso.date()
}).strict()

export default defineEventHandler(async (event) => {
  const admin = await requireLabAdmin(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the round' })
  const [row] = await getAdminDB().insert(testRound).values({ ...parsed.data, source: parsed.data.source || null, createdBy: admin.id }).returning({ id: testRound.id })
  await logAuditEvent({ userId: admin.id, category: 'platform', action: 'testlab.round.create', targetType: 'test_round', targetId: row!.id, status: 'success' })
  setResponseStatus(event, 201)
  return { id: row!.id }
})
