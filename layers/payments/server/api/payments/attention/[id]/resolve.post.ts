import { and, eq } from 'drizzle-orm'
import { moneyAttention } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '~~/layers/activity/server/utils/trace'
import { requireSysAdmin } from '../../../../utils/requireSysAdmin'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** POST /api/payments/attention/:id/resolve — sys-admin only (#313): mark an item handled */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!UUID.test(id)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const [row] = await getAdminDB().update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: user.id })
    .where(and(eq(moneyAttention.id, id), eq(moneyAttention.status, 'open'))).returning({ kind: moneyAttention.kind, code: moneyAttention.bookingCode })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found or already resolved' })
  await trace({ action: 'payment.attention_resolved', userId: user.id, subject: { type: 'attention', id }, facts: { kind: row.kind, booking: row.code } })
  return { resolved: true }
})
