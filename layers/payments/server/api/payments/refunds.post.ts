import { z } from 'zod'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { createRefund, verifyTransaction } from '../../utils/paystack'
import { requireMoneyAdmin } from '../../utils/requireSysAdmin'
import { paystackError } from '../../utils/paystackError'

/**
 * POST /api/payments/refunds — admin only (D23).
 * Refunds a successful Paystack charge, in full or in part. The outcome
 * arrives later on the webhook (refund.processed / refund.failed).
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
