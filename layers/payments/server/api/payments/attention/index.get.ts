import { desc, eq } from 'drizzle-orm'
import { moneyAttention } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireSysAdmin } from '../../../utils/requireSysAdmin'

/**
 * GET /api/payments/attention?status=open|all — sys-admin only (#313).
 * Money that needs a person, newest first (50): kind, booking code,
 * reference, amount, what happened, whether Josh was told. No guest details.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const all = getQuery(event).status === 'all'
  const q = getAdminDB().select().from(moneyAttention)
  return (all ? q : q.where(eq(moneyAttention.status, 'open'))).orderBy(desc(moneyAttention.createdAt)).limit(50)
})
