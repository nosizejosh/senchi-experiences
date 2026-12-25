import { and, eq, sql } from 'drizzle-orm'
import { booking, moneyAttention, payment, paymentRefund } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { createRefund, RefundUnclear, type CreateRefundResult } from '../../../payments/server/utils/paystack'
import { paymentNet } from '../../shared/utils/payments'
import { BookingError } from './submitBooking'
import { settleRefundRow } from './refundSettle'
import { creditCardForRefund } from './giftCardLedger'
import { raiseAttention } from './attention'

export type RefundReason = 'admin' | 'late_payment' | 'partner_declined' | 'cancelled' | 'overpaid'

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
export interface PreparedRefund { refundId: string, transactionId: number | null, reference: string, amount: number, full: boolean, giftCardId: string | null }

/**
 * A refund of this payment that was sent, or is being sent, with no answer
 * from Paystack kept, and no person has marked it resolved. Read under the
 * payment's lock, so it also sees one still waiting for Paystack.
 */
async function waitsForAnswer(tx: Tx, paymentId: string): Promise<boolean> {
  const { rows } = await tx.execute(sql`select 1 from payment_refund r where r.payment_id = ${paymentId}::uuid and r.status = 'pending' and r.paystack_refund_id is null
    and not exists (select 1 from money_attention a where a.dedupe_key = 'refund_unsent:' || r.id and a.status = 'resolved') limit 1`)
  return rows.length > 0
}

/**
 * The first half of a refund, inside the caller's transaction: the amount is
 * checked against the payment's own refunds under a row lock and a `pending`
 * refund row is written. Nothing is sent to Paystack yet (`sendRefund()`), so
 * a caller can reserve its refunds in the same transaction as the change that
 * owes them (#323): if the process stops before sending, the pending rows say
 * what is owed, and the payment sweep raises them for Josh (D83).
 * `byHand` (System → Payments): refused while an earlier refund of the
 * payment has no answer that a person has looked at, since the same part
 * would still fit in what's left (#752, D318).
 */
export async function prepareRefund(tx: Tx, paymentId: string, opts: { amountPesewas?: number, reason: RefundReason, userId?: string, byHand?: boolean }): Promise<PreparedRefund> {
  await tx.execute(sql`select id from payment where id = ${paymentId}::uuid for update`)
  const [p] = await tx.select().from(payment).where(eq(payment.id, paymentId)).limit(1)
  if (!p) throw new BookingError(404, 'Payment not found')
  // A gift card payment has no Paystack transaction: its refund goes back onto the card (#62, D170)
  if (p.status !== 'success' || (p.method === 'paystack' && !p.paystackTransactionId)) throw new BookingError(409, 'Only a successful payment can be refunded')
  if (opts.byHand && await waitsForAnswer(tx, p.id)) throw new BookingError(409, 'An earlier refund of this payment has no clear answer from Paystack yet, so it may have gone. Look for it in Paystack, then mark it resolved in card 8.')
  const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.paymentId, p.id))
  const left = paymentNet(p, refunds).refundable
  const amount = opts.amountPesewas ?? left
  if (!Number.isInteger(amount) || amount <= 0) throw new BookingError(409, 'Nothing left to refund on this payment')
  if (amount > left) throw new BookingError(409, `At most ${(left / 100).toFixed(2)} cedis can still be refunded on this payment`)
  // Trying again what a weather change gave back and Paystack refused (#642, D288): the new row takes its place, so it comes off the payer's share once
  const refused = refunds.find(r => r.status === 'failed' && r.weatherChangeId && r.amountPesewas === amount)
  if (refused) await tx.update(paymentRefund).set({ weatherChangeId: null }).where(eq(paymentRefund.id, refused.id))
  const [r] = await tx.insert(paymentRefund).values({
    weatherChangeId: refused?.weatherChangeId ?? null,
    organizationId: p.organizationId,
    bookingId: p.bookingId,
    paymentId: p.id,
    amountPesewas: amount,
    reason: opts.reason,
    requestedBy: opts.userId ?? null
  }).returning({ id: paymentRefund.id })
  return { refundId: r!.id, transactionId: p.paystackTransactionId, reference: p.reference, amount, full: amount === p.amountPesewas, giftCardId: p.method === 'gift_card' ? p.giftCardId : null }
}

/**
 * No clear answer from Paystack (#752, D318): the row stays `pending`, so the
 * money counts as going back and nothing sends it again, and a person is
 * asked to look in Paystack. The key is the payment sweep's for a refund with
 * no Paystack id, so the two raise one item between them.
 */
async function leaveUnclear(prepared: PreparedRefund, opts: { reason: RefundReason, userId?: string }, cause: unknown): Promise<RefundUnclear> {
  console.error(`[payments] No clear answer to the refund on ${prepared.reference}: ${String((cause as Error)?.message ?? cause).slice(0, 160)}`)
  const code = await getAdminDB().select({ code: booking.code }).from(paymentRefund).innerJoin(booking, eq(booking.id, paymentRefund.bookingId)).where(eq(paymentRefund.id, prepared.refundId)).limit(1).then(r => r[0]?.code ?? null, () => null)
  if (code) await logAuditEvent({ userId: opts.userId, category: 'payment', action: 'payment.refund_unclear', targetType: 'booking', targetId: code, status: 'pending', details: JSON.stringify({ amountPesewas: prepared.amount, reason: opts.reason, reference: prepared.reference }) })
  await raiseAttention({ kind: 'refund_not_started', key: `refund_unsent:${prepared.refundId}`, bookingCode: code, reference: prepared.reference, amountPesewas: prepared.amount, detail: `Paystack gave no clear answer to a refund of ${(prepared.amount / 100).toFixed(2)} cedis, so it may have gone. It counts as on its way and isn't sent again. Look for it in Paystack before anything else.` })
  return cause instanceof RefundUnclear ? cause : new RefundUnclear({ cause })
}

/**
 * The second half: asks Paystack for a prepared refund. A clear no marks the
 * row failed and throws. No clear answer leaves it pending, raises it for a
 * person and throws `RefundUnclear` (#752, D318): whoever catches that must
 * not say Paystack refused it, or make the money owed again. A gift card
 * payment's refund goes back onto the card at once, never to cash (#62,
 * D170), and the refund is processed.
 */
export async function sendRefund(prepared: PreparedRefund, opts: { reason: RefundReason, userId?: string }) {
  const db = getAdminDB()
  if (prepared.giftCardId) {
    const back = await creditCardForRefund(prepared, opts)
    await settleRefundRow(prepared.refundId, 'processed')
    return { refundId: prepared.refundId, paystackRefundId: null, amountPesewas: prepared.amount, status: 'processed', reference: prepared.reference, giftCardBalancePesewas: back.balancePesewas }
  }
  const secretKey = String(useRuntimeConfig().paystackSecretKey || '')
  let res: CreateRefundResult
  try {
    if (!secretKey) throw new BookingError(500, 'Paystack is not configured')
    // A full refund is sent without an amount, as Paystack prefers; a partial one names it
    // Its own id goes with it as the reference, so Paystack's notice can name it (#777, D341)
    res = await createRefund(prepared.transactionId!, secretKey, prepared.full ? undefined : prepared.amount, prepared.refundId)
  }
  catch (err) {
    if (err instanceof RefundUnclear) throw await leaveUnclear(prepared, opts, err.cause ?? err)
    await db.update(paymentRefund).set({ status: 'failed' }).where(eq(paymentRefund.id, prepared.refundId))
    throw err
  }
  // Paystack has taken it: a problem on our side from here never makes it failed
  try {
    await db.update(paymentRefund).set({ paystackRefundId: res.id }).where(eq(paymentRefund.id, prepared.refundId))
  }
  catch (err) {
    throw await leaveUnclear(prepared, opts, err)
  }
  await logAuditEvent({ userId: opts.userId, category: 'payment', action: 'payment.refund_requested', targetType: 'payment', targetId: prepared.reference, details: JSON.stringify({ amountPesewas: prepared.amount, reason: opts.reason, paystackRefundId: res.id }) })
  return { refundId: prepared.refundId, paystackRefundId: res.id, amountPesewas: prepared.amount, status: res.status, reference: prepared.reference }
}

/**
 * A gift card payment's refund that was reserved and never finished: the
 * server stopped before the card had its money, or before the refund was
 * marked processed (#792, D343). Safe to repeat: the card is credited once
 * per refund (`creditCardForRefund()`). A failure is raised, and the next
 * sweep tries again; once one works, its item is closed.
 */
export async function finishCardRefund(r: { refundId: string, reference: string, amount: number, giftCardId: string, reason: RefundReason, code: string }) {
  try {
    await sendRefund({ refundId: r.refundId, transactionId: null, reference: r.reference, amount: r.amount, full: false, giftCardId: r.giftCardId }, { reason: r.reason })
    await getAdminDB().update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date() }).where(and(eq(moneyAttention.dedupeKey, `gift_return:${r.refundId}`), eq(moneyAttention.status, 'open')))
  }
  catch (err) {
    console.error(`[gift cards] Could not finish a refund onto a card: ${String((err as Error).message).slice(0, 120)}`)
    await raiseAttention({ kind: 'refund_not_started', key: `gift_return:${r.refundId}`, bookingCode: r.code, reference: r.reference, amountPesewas: r.amount, detail: 'A gift card paid this, and putting its refund back onto the card failed. The next sweep tries again.' })
  }
}

/**
 * Refunds one payment (#104): the whole of what's left of it, or part. The
 * amount is checked against that payment's own refunds under a row lock, so
 * two refunds at once can never return more than was paid. The refund row
 * is written `pending` before Paystack is asked, and stays pending until
 * Paystack's refund.processed or refund.failed (#37).
 */
export async function refundPayment(paymentId: string, opts: { amountPesewas?: number, reason: RefundReason, userId?: string, byHand?: boolean }) {
  const prepared = await getAdminDB().transaction(async (tx) => {
    // The booking first, then the payment, as everywhere: a partner's no holds the booking while it reserves its refunds, and the other order would deadlock with it (#792)
    await tx.execute(sql`select id from booking where id = (select booking_id from payment where id = ${paymentId}::uuid) for update`)
    return prepareRefund(tx, paymentId, opts)
  })
  if (!prepared.giftCardId && !useRuntimeConfig().paystackSecretKey) {
    await getAdminDB().update(paymentRefund).set({ status: 'failed' }).where(eq(paymentRefund.id, prepared.refundId))
    throw new BookingError(500, 'Paystack is not configured')
  }
  return sendRefund(prepared, opts)
}
