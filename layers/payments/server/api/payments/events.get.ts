import { desc, eq } from 'drizzle-orm'
import { paymentEvent } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireSysAdmin } from '../../utils/requireSysAdmin'

/**
 * GET /api/payments/events — admin only (D23).
 * The last 25 Paystack notices the server accepted (#37: stored, then
 * processed by a job), with what processing found. References, amounts and
 * statuses only, never guest contact details.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const rows = await getAdminDB()
    .select()
    .from(paymentEvent)
    .where(eq(paymentEvent.provider, 'paystack'))
    .orderBy(desc(paymentEvent.receivedAt))
    .limit(25)

  return rows.map(r => ({
    eventType: r.eventType,
    processedAt: r.processedAt ?? r.receivedAt,
    receivedAt: r.receivedAt,
    reference: r.reference,
    amountPesewas: r.amountPesewas,
    currency: r.currency,
    status: r.providerStatus,
    /** received (waiting for the job), processed, ignored (not a booking payment) or failed */
    state: r.state,
    note: r.note
  }))
})
