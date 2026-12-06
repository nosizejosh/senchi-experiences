import { eq, sql } from 'drizzle-orm'
import { payment, paymentRefund } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { createRefund } from '../../../payments/server/utils/paystack'
import { paymentNet } from '../../shared/utils/payments'
import { BookingError } from './submitBooking'

export type RefundReason = 'admin' | 'late_payment' | 'partner_declined' | 'cancelled' | 'overpaid'

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
export interface PreparedRefund { refundId: string, transactionId: string, reference: string, amount: number, full: boolean }

/**
 * The first half of a refund, inside the caller's transaction: the amount is
 * checked against the payment's own refunds under a row lock and a `pending`
 * refund row is written. Nothing is sent to Paystack yet (`sendRefund()`), so
 * a caller can reserve its refunds in the same transaction as the change that
 * owes them (#323): if the process stops before sending, the pending rows say
 * what is owed, and the payment sweep raises them for Josh (D83).
 */
export async function prepareRefund(tx: Tx, paymentId: string, opts: { amountPesewas?: number, reason: RefundReason, userId?: string }): Promise<PreparedRefund> {
  await tx.execute(sql`select id from payment where id = ${paymentId}::uuid for update`)
  const [p] = await tx.select().from(payment).where(eq(payment.id, paymentId)).limit(1)
  if (!p) throw new BookingError(404, 'Payment not found')
  if (p.status !== 'success' || !p.paystackTransactionId) throw new BookingError(409, 'Only a successful payment can be refunded')
  const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.paymentId, p.id))
  const left = paymentNet(p, refunds).refundable
  const amount = opts.amountPesewas ?? left
  if (!Number.isInteger(amount) || amount <= 0) throw new BookingError(409, 'Nothing left to refund on this payment')
  if (amount > left) throw new BookingError(409, `At most ${(left / 100).toFixed(2)} cedis can still be refunded on this payment`)
  const [r] = await tx.insert(paymentRefund).values({
    organizationId: p.organizationId,
    bookingId: p.bookingId,
    paymentId: p.id,
    amountPesewas: amount,
    reason: opts.reason,
    requestedBy: opts.userId ?? null
  }).returning({ id: paymentRefund.id })
  return { refundId: r!.id, transactionId: p.paystackTransactionId, reference: p.reference, amount, full: amount === p.amountPesewas }
}

/** The second half: asks Paystack for a prepared refund. A refusal marks the row failed and throws */
export async function sendRefund(prepared: PreparedRefund, opts: { reason: RefundReason, userId?: string }) {
  const db = getAdminDB()
  const secretKey = String(useRuntimeConfig().paystackSecretKey || '')
  try {
    if (!secretKey) throw new BookingError(500, 'Paystack is not configured')
    // A full refund is sent without an amount, as Paystack prefers; a partial one names it
    const res = await createRefund(prepared.transactionId, secretKey, prepared.full ? undefined : prepared.amount)
    await db.update(paymentRefund).set({ paystackRefundId: res.id }).where(eq(paymentRefund.id, prepared.refundId))
    await logAuditEvent({ userId: opts.userId, category: 'payment', action: 'payment.refund_requested', targetType: 'payment', targetId: prepared.reference, details: JSON.stringify({ amountPesewas: prepared.amount, reason: opts.reason, paystackRefundId: res.id }) })
    return { refundId: prepared.refundId, paystackRefundId: res.id, amountPesewas: prepared.amount, status: res.status, reference: prepared.reference }
  }
  catch (err) {
    await db.update(paymentRefund).set({ status: 'failed' }).where(eq(paymentRefund.id, prepared.refundId))
    throw err
  }
}

/**
 * Refunds one payment (#104): the whole of what's left of it, or part. The
 * amount is checked against that payment's own refunds under a row lock, so
 * two refunds at once can never return more than was paid. The refund row
 * is written `pending` before Paystack is asked, and stays pending until
 * Paystack's refund.processed or refund.failed (#37).
 */
export async function refundPayment(paymentId: string, opts: { amountPesewas?: number, reason: RefundReason, userId?: string }) {
  if (!useRuntimeConfig().paystackSecretKey) throw new BookingError(500, 'Paystack is not configured')
  const prepared = await getAdminDB().transaction(tx => prepareRefund(tx, paymentId, opts))
  return sendRefund(prepared, opts)
}
