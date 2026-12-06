import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { tester } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireTester } from '../../utils/tester'
import { devicesSchema, momoShape } from '../../utils/testerFields'

/**
 * PATCH /api/lab/me — an active tester with two-step sign-in updates their own
 * devices and MoMo details (#279). Status, agreement and notes are the
 * sys-admin's. Audited by field name only.
 */
const body = z.object({ devices: devicesSchema, ...momoShape }).partial().strict()

export default defineEventHandler(async (event) => {
  const { user, tester: me } = await requireTester(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the details' })
  const changes = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined))
  if (!Object.keys(changes).length) throw createError({ statusCode: 400, statusMessage: 'Nothing to change' })
  await getAdminDB().update(tester).set(changes).where(eq(tester.id, me.id))
  await logAuditEvent({ userId: user.id, category: 'platform', action: 'testlab.tester.self-update', targetType: 'tester', targetId: me.id, status: 'success', details: JSON.stringify({ fields: Object.keys(changes) }) })
  return { ok: true }
})
