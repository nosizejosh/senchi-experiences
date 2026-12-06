import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { payment } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { BookingError } from '../../../../booking/server/utils/submitBooking'
import { refundPayment } from '../../../../booking/server/utils/refundPayment'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { createRefund, verifyTransaction } from '../../utils/paystack'
import { requireMoneyAdmin } from '../../utils/requireSysAdmin'
import { paystackError } from '../../utils/paystackError'

/**
 * POST /api/payments/refunds — admin only (D23).
 * Refunds a successful Paystack charge, in full or in part. The outcome
 * arrives later on the webhook (refund.processed / refund.failed).
 * A booking's payment is refunded through `refundPayment()` (#104): checked
 * against that payment's own refunds and recorded on the booking. A console
 * test charge (`TEST-…`) has no payment row and goes straight to Paystack.
 */
const bodySchema = z.object({
  // Paystack accepts letters, digits, - . = _ only; reject early with a clear message
  reference: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9._=-]+$/, 'Reference can only contain letters, numbers, - . = and _'),
  /** Optional partial refund in pesewas; omit for a full refund. */
  amountPesewas: z.number().int().positive().optional()
})

export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const body = await readValidatedBody(event, bodySchema.parse)

  const secretKey = (useRuntimeConfig() as any).paystackSecretKey as string | undefined
  if (!secretKey) {
    throw createError({ statusCode: 500, statusMessage: 'Paystack is not configured' })
  }

  const [own] = await getAdminDB().select({ id: payment.id }).from(payment).where(eq(payment.reference, body.reference)).limit(1)
  if (own) {
    try {
      const r = await refundPayment(own.id, { amountPesewas: body.amountPesewas, reason: 'admin', userId: user.id })
      return { reference: body.reference, id: r.paystackRefundId, amount: r.amountPesewas, currency: 'GHS', status: r.status }
    }
    catch (err) {
      if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: 'Not refundable', message: err.message })
      return paystackError(err)
    }
  }

  const tx = await verifyTransaction(body.reference, secretKey).catch(paystackError)
  if (tx.status !== 'success') {
    throw createError({ statusCode: 409, statusMessage: 'Not refundable', message: `Payment ${body.reference} is ${tx.status}, not successful` })
  }
  if (body.amountPesewas && body.amountPesewas > tx.amount) {
    throw createError({ statusCode: 400, statusMessage: 'Too much', message: 'Refund is larger than the payment' })
  }

  const refund = await createRefund(tx.transactionId, secretKey, body.amountPesewas).catch(paystackError)

  await logAuditEvent({
    userId: user.id,
    category: 'payment',
    action: 'refund_requested',
    targetType: 'payment',
    targetId: body.reference,
    status: 'pending',
    details: JSON.stringify({ refundId: refund.id, amountPesewas: refund.amount, status: refund.status })
  })

  return { reference: body.reference, ...refund }
})
