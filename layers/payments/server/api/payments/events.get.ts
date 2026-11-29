import { desc, eq } from 'drizzle-orm'
import { processedWebhook } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireSysAdmin } from '../../utils/requireSysAdmin'

/**
 * GET /api/payments/events — admin only (D23).
 * The last 25 Paystack webhook events the server accepted and processed,
 * for checking tests from the dashboard instead of Railway logs.
 * Returns references and amounts only, never guest contact details.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const db = getAdminDB()
  const rows = await db
    .select()
    .from(processedWebhook)
    .where(eq(processedWebhook.provider, 'paystack'))
    .orderBy(desc(processedWebhook.processedAt))
    .limit(25)

  return rows.map((r) => {
    let p: Record<string, any> = {}
    try {
      p = typeof r.payload === 'string' ? JSON.parse(r.payload) : (r.payload as any) ?? {}
    } catch { /* keep empty */ }
    return {
      eventType: r.eventType,
      processedAt: r.processedAt,
      reference: p.reference ?? p.transaction_reference ?? null,
      amountPesewas: typeof p.amount === 'number' ? p.amount : null,
      currency: p.currency ?? null,
      status: p.status ?? null
    }
  })
})
