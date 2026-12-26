import { and, eq, sql } from 'drizzle-orm'
import { booking, payment, paymentEvent, paymentRefund, stayOrderItem } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { bookingMoney } from '../../shared/utils/payments'
import { statusAfterRefund } from '../../shared/utils/settle'
import { raiseAttention } from './attention'
import { queueReceipt } from './receipts'
import { transfersPesewas } from './transfers'

/**
 * A refund row is processed or failed: Paystack's notice for a card or
 * mobile-money refund, or at once for money that went back onto a gift card
 * (#62, D170). An ended booking with nothing kept becomes refunded; the
 * guest's receipt is queued (D101); a failure raises money attention (D83).
 * `onlyPending`: a refund picked by its amount (#777) settles only if nothing
 * settled it since it was picked. `noticeId` keeps on the notice which refund
 * it settled, in the same transaction, so a job that stops before the receipt
 * or the alert below picks the same one when it is tried again.
 */
export async function settleRefundRow(refundId: string, status: 'processed' | 'failed', ref: { paystackRefundId?: number, onlyPending?: boolean, noticeId?: string } = {}): Promise<string> {
  const db = getAdminDB()
  const [r] = await db.select().from(paymentRefund).where(eq(paymentRefund.id, refundId)).limit(1)
  if (!r) return 'not ours'
  const out = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from booking where id = ${r.bookingId}::uuid for update`)
    if (ref.onlyPending && !await tx.$count(paymentRefund, and(eq(paymentRefund.id, r.id), eq(paymentRefund.status, 'pending')))) return null
    if (ref.noticeId) await tx.update(paymentEvent).set({ data: sql`${paymentEvent.data} || jsonb_build_object('refundId', ${r.id}::text)` }).where(eq(paymentEvent.id, ref.noticeId))
    await tx.update(paymentRefund).set({ status, ...(status === 'processed' ? { processedAt: sql`coalesce(${paymentRefund.processedAt}, now())` } : {}) }).where(eq(paymentRefund.id, r.id))
    // An in-stay item's refund that failed is owed again (#66, D312): Today asks for it, and the guest isn't told it's on its way
    if (status === 'failed') await tx.update(stayOrderItem).set({ refundId: null }).where(eq(stayOrderItem.refundId, r.id))
    const [b] = await tx.select().from(booking).where(eq(booking.id, r.bookingId)).limit(1)
    const payments = await tx.select().from(payment).where(eq(payment.bookingId, r.bookingId))
    const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, r.bookingId))
    const next = statusAfterRefund(b!.status, bookingMoney(payments, refunds), !!b!.cancelChargePesewas || (b!.cancelChargePesewas != null && await transfersPesewas(tx, b!.id) > 0))
    if (next !== b!.status) await tx.update(booking).set({ status: next }).where(eq(booking.id, b!.id))
    return { code: b!.code, from: b!.status, to: next }
  })
  if (!out) return 'already settled'
  await logAuditEvent({ category: 'payment', action: `payment.refund_${status}`, targetType: 'booking', targetId: out.code, status: status === 'processed' ? 'success' : 'failure', details: JSON.stringify({ paystackRefundId: ref.paystackRefundId ?? null, amountPesewas: r.amountPesewas }) })
  if (status === 'processed') await queueReceipt('refund', r.id)
  if (status === 'failed') await raiseAttention({ kind: 'refund_failed', key: `refund_failed:${ref.paystackRefundId ?? r.id}`, bookingCode: out.code, amountPesewas: r.amountPesewas, detail: `Paystack says refund ${ref.paystackRefundId ?? ''} failed. The guest hasn't got this money back yet.` })
  if (out.to !== out.from) await logAuditEvent({ category: 'booking', action: `booking.${out.to}`, targetType: 'booking', targetId: out.code, details: JSON.stringify({ from: out.from }) })
  return status === 'processed' ? (out.to !== out.from ? `refund processed; booking ${out.to}` : 'refund processed') : 'refund failed'
}
