import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { tester } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'
import { devicesSchema, momoShape } from '../../../../utils/testerFields'

/**
 * PATCH /api/admin/lab/testers/:id — sys-admins only (#279). Status, the
 * agreement date, notes, devices and MoMo details. Audited by field name,
 * never by value.
 */
const body = z.object({
  status: z.enum(['active', 'paused', 'ended']),
  agreementSignedOn: z.iso.date().nullable(),
  notes: z.string().trim().max(1000).nullable(),
  devices: devicesSchema,
  ...momoShape
}).partial().strict()

export default defineEventHandler(async (event) => {
  const admin = await requireLabAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the details' })
  const changes = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined))
  if (!Object.keys(changes).length) throw createError({ statusCode: 400, statusMessage: 'Nothing to change' })
  const [row] = await getAdminDB().update(tester).set(changes).where(eq(tester.id, id)).returning({ id: tester.id })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await logAuditEvent({ userId: admin.id, category: 'platform', action: 'testlab.tester.update', targetType: 'tester', targetId: id, status: 'success', details: JSON.stringify({ fields: Object.keys(changes) }) })
  return { ok: true }
})
