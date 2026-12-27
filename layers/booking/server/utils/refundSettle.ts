import { and, eq, sql } from 'drizzle-orm'
import type { BookingStatus } from '~~/server/database/schema'
import { booking, payment, paymentEvent, paymentRefund, stayOrderItem } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { bookingMoney, paymentNet } from '../../shared/utils/payments'
import { owedInAll } from '../../shared/utils/credit'
import { sentPesewas } from '../../shared/utils/refundRules'
import { statusAfterRefund } from '../../shared/utils/settle'
import { raiseAttention } from './attention'
import { queueReceipt } from './receipts'
import { leftFor } from './owed'
import { receivedFor, transfersPesewas } from './transfers'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * A booking on credit is Paid only while everything is in (#899, D342): any
 * refund of it is owed again, so one that starts makes it confirmed, and its
 * pay link, reminders and Today ask for the money; one that fails makes it
 * Paid again. The same sum as the pay link and the credit check. A second
 * payment sent back leaves it Paid. `reason`: a late payment whose refund
 * failed is still to go back, so it never makes the booking Paid. Under the
 * booking's lock.
 */
export async function matchCreditPaid(tx: Tx, bookingId: string, reason: string): Promise<{ code: string, from: BookingStatus, to: BookingStatus } | null> {
  const [b] = await tx.select().from(booking).where(eq(booking.id, bookingId)).limit(1)
  if (!b?.onCreditAt || b.totalPesewas == null || !['paid', 'confirmed', 'balance_due'].includes(b.status)) return null
  const left = owedInAll(b) - await receivedFor(tx, b.id)
  const to = b.status === 'paid' ? (left > 0 ? 'confirmed' : null) : left <= 0 && reason !== 'late_payment' ? 'paid' : null
  if (!to) return null
  await tx.update(booking).set({ status: to }).where(eq(booking.id, b.id))
  return { code: b.code, from: b.status, to }
}

/**
 * …and one paid the usual way, when some of a refund made for a cheaper day is
 * off its price (#1062, D395): that money counts as paid again when Paystack
 * refuses the refund, and is owed once it is sent again. Any other refund
 * leaves the status alone (D391).
 */
export async function matchPaid(tx: Tx, bookingId: string, r: { reason: string, priceOffPesewas: number | null }): ReturnType<typeof matchCreditPaid> {
  const [b] = await tx.select().from(booking).where(eq(booking.id, bookingId)).limit(1)
  if (b?.onCreditAt) return matchCreditPaid(tx, bookingId, r.reason)
  if (!b || !r.priceOffPesewas || !['paid', 'confirmed', 'balance_due'].includes(b.status)) return null
  const { leftPesewas } = await leftFor(tx, { ...b, status: 'confirmed' })
  if (leftPesewas == null || (b.status === 'paid') === (leftPesewas === 0)) return null
  const to = leftPesewas === 0 ? 'paid' as const : 'confirmed' as const
  await tx.update(booking).set({ status: to }).where(eq(booking.id, b.id))
  return { code: b.code, from: b.status, to }
}

/** Its audit line, after the change is saved */
export async function auditCreditPaid(m: { code: string, from: BookingStatus, to: BookingStatus } | null) {
  if (m) await logAuditEvent({ category: 'booking', action: `booking.${m.to}`, targetType: 'booking', targetId: m.code, details: JSON.stringify({ from: m.from, by: m.to === 'paid' ? 'refund failed' : 'refund' }) })
}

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
    const money = bookingMoney(payments, refunds)
    // Nothing left on any payment is all of it back, though a rounded-up refund leaves pesewas in the sum (#981, D390)
    const nothingLeft = payments.every(p => paymentNet(p, refunds).refundable <= 0)
    const next = statusAfterRefund(b!.status, nothingLeft ? { ...money, netPesewas: Math.min(0, money.netPesewas) } : money, !!b!.cancelChargePesewas || (!!b!.onCreditAt && await transfersPesewas(tx, b!.id) > 0))
    if (next !== b!.status) await tx.update(booking).set({ status: next }).where(eq(booking.id, b!.id))
    const credit = await matchPaid(tx, b!.id, r)
    return { code: b!.code, from: b!.status, to: credit?.to ?? next }
  })
  if (!out) return 'already settled'
  await logAuditEvent({ category: 'payment', action: `payment.refund_${status}`, targetType: 'booking', targetId: out.code, status: status === 'processed' ? 'success' : 'failure', details: JSON.stringify({ paystackRefundId: ref.paystackRefundId ?? null, amountPesewas: sentPesewas(r) }) })
  if (status === 'processed') await queueReceipt('refund', r.id)
  if (status === 'failed') await raiseAttention({ kind: 'refund_failed', key: `refund_failed:${ref.paystackRefundId ?? r.id}`, bookingCode: out.code, amountPesewas: r.amountPesewas, detail: `Paystack says refund ${ref.paystackRefundId ?? ''} failed. The guest hasn't got this money back yet.` })
  if (out.to !== out.from) await logAuditEvent({ category: 'booking', action: `booking.${out.to}`, targetType: 'booking', targetId: out.code, details: JSON.stringify({ from: out.from }) })
  return status === 'processed' ? (out.to !== out.from ? `refund processed; booking ${out.to}` : 'refund processed') : 'refund failed'
}
