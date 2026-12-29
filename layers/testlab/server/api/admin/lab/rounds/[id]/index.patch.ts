import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { testRound } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '~~/layers/activity/server/utils/trace'
import { requireLabAdmin } from '../../../../../utils/requireLabAdmin'

/** PATCH /api/admin/lab/rounds/:id — sys-admins only (#282): rename, move the due date, close or reopen */
const body = z.object({ name: z.string().trim().min(3).max(120), dueOn: z.iso.date(), status: z.enum(['open', 'closed']) }).partial().strict()

export default defineEventHandler(async (event) => {
  const admin = await requireLabAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success || !Object.keys(parsed.data).length) throw createError({ statusCode: 400, statusMessage: 'Nothing to change' })
  const [row] = await getAdminDB().update(testRound).set(parsed.data).where(eq(testRound.id, id)).returning({ id: testRound.id })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await trace({ action: 'testlab.round.update', userId: admin.id, subject: { type: 'test_round', id }, facts: { status: parsed.data.status }, change: Object.keys(parsed.data).map(field => ({ field })) })
  return { ok: true }
})
