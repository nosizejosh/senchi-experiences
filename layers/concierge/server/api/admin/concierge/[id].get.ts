import { eq } from 'drizzle-orm'
import { conciergeConversation } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'

/**
 * GET /api/admin/concierge/:id — one conversation, for fixing mistakes (#61,
 * D239, D251): sys-admins only, and each read is in the audit log. The words
 * are as the model got them (contact details already taken out), each tool's
 * answer in short, and the replies. Gone after the days it is kept (System → Guests and data).
 */
export default defineEventHandler(async (event) => {
  const admin = await requireSysAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const [c] = await getAdminDB().select().from(conciergeConversation).where(eq(conciergeConversation.id, id)).limit(1)
  if (!c) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await logAuditEvent({ userId: admin.id, category: 'platform', action: 'concierge.conversation_read', targetType: 'concierge_conversation', targetId: c.id, status: 'success' })
  return { id: c.id, theme: c.theme, turns: c.turns, outcome: c.outcome, model: c.model, startedAt: c.startedAt.toISOString(), lastAt: c.lastAt.toISOString(), messages: c.messages }
})
