import { and, eq, like, or } from 'drizzle-orm'
import { z } from 'zod'
import { moneyAttention, payment } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { BookingError } from '../../../../booking/server/utils/submitBooking'
import { refundPayment } from '../../../../booking/server/utils/refundPayment'
import { MIN_REFUND_PESEWAS, REFUND_RULES } from '../../../../booking/shared/utils/refundRules'
import { tellAttention } from '../../../../booking/server/utils/attention'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { refundOnce, RefundUnclear, verifyTransaction, type RefundOutcome } from '../../utils/paystack'
import { requireMoneyAdmin } from '../../utils/requireSysAdmin'
import { paystackError } from '../../utils/paystackError'

/**
 * POST /api/payments/refunds — admin only (D23).
 * Refunds a successful Paystack charge, in full or in part. The outcome
 * arrives later on the webhook (refund.processed / refund.failed).
 * A booking's payment is refunded through `refundPayment()` (#104): checked
 * against that payment's own refunds and recorded on the booking. A console
 * test charge (`TEST-…`) has no payment row and goes straight to Paystack.
 * When Paystack gives no clear answer, even when asked for it by our own
 * reference (#752, D318; #778, D368), the refund may have gone:
 * it is raised for a person, and nothing more is refunded on that payment
 * here until the item is marked resolved.
 */
const bodySchema = z.object({
  // Paystack accepts letters, digits, - . = _ only; reject early with a clear message
  reference: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9._=-]+$/, 'Reference can only contain letters, numbers, - . = and _'),
  /** Optional partial refund in pesewas; omit for a full refund. */
  amountPesewas: z.number().int().positive().optional(),
  /** What it is for (#1062, D395); left out, as System → Bookings says. A console test charge has no booking, so it says nothing there */
  madeFor: z.enum(['goodwill', 'cheaper_day']).optional()
})

const mayHaveGone = () => createError({ statusCode: 502, statusMessage: 'No clear answer', message: 'Paystack didn\'t answer clearly, so the refund may have gone. Look for it in Paystack; don\'t send it again. It is in card 8.' })

/** A refund with no clear answer that nobody has looked at yet, of a payment with no booking: a console test charge or a gift card's purchase. A booking's is checked under its lock, in `prepareRefund()` */
async function waitsForAPerson(reference: string) {
  return await getAdminDB().$count(moneyAttention, and(eq(moneyAttention.reference, reference), eq(moneyAttention.status, 'open'), or(like(moneyAttention.dedupeKey, 'console_refund_unclear:%'), like(moneyAttention.dedupeKey, 'gift_refund_unclear:%')))) > 0
}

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
      const r = await refundPayment(own.id, { amountPesewas: body.amountPesewas, reason: 'admin', userId: user.id, byHand: true, madeFor: body.madeFor ?? (await rulesNow(REFUND_RULES)).byHand })
      return { reference: body.reference, id: r.paystackRefundId, amount: r.amountPesewas, currency: 'GHS', status: r.status }
    }
    catch (err) {
      if (err instanceof RefundUnclear) throw mayHaveGone()
      if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: 'Not refundable', message: err.message })
      return paystackError(err)
    }
  }

  if (await waitsForAPerson(body.reference)) {
    throw createError({ statusCode: 409, statusMessage: 'Check Paystack first', message: 'Paystack gave no clear answer to an earlier refund of this payment, so it may have gone. Look for it in Paystack, then mark it resolved in card 8.' })
  }
  const tx = await verifyTransaction(body.reference, secretKey).catch(paystackError)
  if (tx.status !== 'success') {
    throw createError({ statusCode: 409, statusMessage: 'Not refundable', message: `Payment ${body.reference} is ${tx.status}, not successful` })
  }
  if (body.amountPesewas && body.amountPesewas > tx.amount) {
    throw createError({ statusCode: 400, statusMessage: 'Too much', message: 'Refund is larger than the payment' })
  }

  if ((body.amountPesewas ?? tx.amount) < MIN_REFUND_PESEWAS) {
    throw createError({ statusCode: 400, statusMessage: 'Too small', message: 'Paystack sends nothing under 1.00 cedis. Refund 1.00 or more.' })
  }

  // On record before Paystack is asked (#847, D368): there is no booking to keep it on, so a stop here would lose it. Its item
  // goes again when Paystack answers; left behind, the payment sweep sends it to Josh. Its id is the refund's reference (D341)
  const amount = body.amountPesewas ?? tx.amount
  const db = getAdminDB()
  const [note] = await db.insert(moneyAttention).values({
    kind: 'refund_not_started',
    // A key of its own each time: once a person has resolved one, a later one is raised too
    dedupeKey: `console_refund_unclear:${body.reference}:${Date.now()}`,
    reference: body.reference,
    amountPesewas: amount,
    detail: `Paystack gave no clear answer to a refund of ${(amount / 100).toFixed(2)} cedis on a payment with no booking (a console test charge or a gift card), so it may have gone. Look for it in Paystack before anything else.`
  }).returning({ id: moneyAttention.id })
  const answered = () => db.delete(moneyAttention).where(eq(moneyAttention.id, note!.id))
  let refund: RefundOutcome
  try {
    refund = await refundOnce({ transactionId: tx.transactionId, amountPesewas: amount, full: !body.amountPesewas, reference: note!.id }, secretKey)
  }
  catch (err) {
    if (err instanceof RefundUnclear) {
      await tellAttention(note!.id)
      throw mayHaveGone()
    }
    await answered()
    return paystackError(err)
  }
  await answered()

  await logAuditEvent({
    userId: user.id,
    category: 'payment',
    action: 'refund_requested',
    targetType: 'payment',
    targetId: body.reference,
    status: 'pending',
    details: JSON.stringify({ refundId: refund.id, amountPesewas: amount, status: refund.status, ...(refund.how === 'sent' ? {} : { how: refund.how }) })
  })

  const { how: _how, ...answer } = refund
  return { reference: body.reference, ...answer }
})
