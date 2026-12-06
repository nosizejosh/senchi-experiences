import { desc } from 'drizzle-orm'
import { paymentReconciliation } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireSysAdmin } from '../../../utils/requireSysAdmin'

/**
 * GET /api/payments/reconciliations — sys-admin only (#312). The last 14
 * daily checks with Paystack: counts and what needs a person (references,
 * amounts and statuses only).
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  return getAdminDB().select().from(paymentReconciliation).orderBy(desc(paymentReconciliation.day)).limit(14)
})
