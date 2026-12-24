import { and, asc, eq, like, sql } from 'drizzle-orm'
import { booking, bookingLine, moneyAttention, payment, paymentRefund, weatherChange } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { paymentNet, tripTotal } from '../../shared/utils/payments'
import { CANCELLABLE, CancelTermsMissing, ghanaToday, planCancel, type CancelPlan, type CancelWhy } from '../../shared/utils/cancel'
import { prepareRefund, sendRefund, type PreparedRefund } from './refundPayment'
import { BookingError } from './submitBooking'
import { releasePlaces } from './partnerAnswers'
import { raiseAttention } from './attention'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

async function loadPlan(db: Db | Tx, bookingId: string, why: CancelWhy, today: string) {
  const [b] = await db.select().from(booking).where(eq(booking.id, bookingId)).limit(1)
  const [lines, payments, refunds, swaps] = await Promise.all([
    db.select().from(bookingLine).where(eq(bookingLine.bookingId, bookingId)).orderBy(asc(bookingLine.sortOrder)),
    db.select().from(payment).where(eq(payment.bookingId, bookingId)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, bookingId)),
    db.select({ lineId: weatherChange.lineId, refund: weatherChange.refundPesewas }).from(weatherChange).where(and(eq(weatherChange.bookingId, bookingId), eq(weatherChange.kind, 'swap'), eq(weatherChange.status, 'applied')))
  ])
  // What each stop swapped out for the weather kept on the day of the swap (#590, D261)
  const keptAlreadyPesewas = swaps.reduce((n, sw) => n + Math.max(0, (lines.find(l => l.id === sw.lineId)?.amountPesewas ?? 0) - sw.refund), 0)
  let plan
  try {
    plan = planCancel({
    why,
    status: b!.status,
    tripDate: b!.onDate,
    today,
    policy: b!.policy?.refundTiers,
    launchTerms: b!.launchTerms,
    usesPartnerTerms: b!.policy?.usesPartnerTerms,
    totalPesewas: tripTotal(b!),
    discountPesewas: b!.discountPesewas,
    keptAlreadyPesewas,
    lines: lines.map(l => ({ amountPesewas: l.amountPesewas, status: l.status, refundTiers: l.refundTiers ?? null, inStay: !!l.stayOrderId })),
    payments: payments.filter(p => p.status === 'success').map(p => ({ id: p.id, reference: p.reference, paidAt: p.paidAt, refundable: paymentNet(p, refunds).refundable, payerId: p.payerId }))
    })
  }
  catch (err) {
    if (err instanceof CancelTermsMissing) throw new BookingError(409, err.message)
    throw err
  }
  return { b: b!, plan }
}

async function find(db: Db | Tx, code: string, organizationId?: string) {
  const [found] = await db.select({ id: booking.id, organizationId: booking.organizationId }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!found || (organizationId && found.organizationId !== organizationId)) throw new BookingError(404, 'Booking not found')
  return found
}

/** What cancelling would refund today, for staff to read before they confirm (#323) */
export async function previewCancel(code: string, why: CancelWhy, organizationId?: string) {
  const db = getAdminDB()
  const found = await find(db, code, organizationId)
  const { b, plan } = await loadPlan(db, found.id, why, ghanaToday())
  return { code: b.code, status: b.status, cancellable: CANCELLABLE.has(b.status), why, ...plan }
}

/**
 * Cancels a booking at the guest's request or for a full refund (#323, D84).
 * The guest asks on the booking page or on WhatsApp and staff action it
 * (PRD, Changes and cancellations). Under locks on the booking and its
 * payments: the refund is worked out by `planCancel()`, the same sums as the
 * preview; when the caller names the refund it saw and today's sums differ
 * (the day turned over, a payment landed), nothing changes and the answer is
 * 409. Every standing line is cancelled, its places go back, the booking is
 * `cancelled` with its reason and time, and each payment's share is reserved
 * as a pending refund row in the same transaction (D70), so what is owed is
 * on record even if the process stops before Paystack is asked. After the
 * commit each share is sent; a refusal is raised for Josh (D83).
 * Refund.processed makes a booking with nothing kept `refunded`; one that
 * keeps something stays `cancelled`.
 */
export async function cancelBooking(code: string, opts: { why: CancelWhy, expectRefundPesewas?: number, userId?: string, organizationId?: string }) {
  const db = getAdminDB()
  const done = await db.transaction(async (tx) => {
    const found = await find(tx, code, opts.organizationId)
    await tx.execute(sql`select id from booking where id = ${found.id}::uuid for update`)
    // Payments are locked too, so a refund racing this one waits and the sums stay true
    await tx.execute(sql`select id from payment where booking_id = ${found.id}::uuid order by id for update`)
    const { b, plan } = await loadPlan(tx, found.id, opts.why, ghanaToday())
    if (!CANCELLABLE.has(b.status)) throw new BookingError(409, `The booking is ${b.status}; it can't be cancelled.`)
    if (opts.expectRefundPesewas != null && opts.expectRefundPesewas !== plan.refundPesewas) {
      throw new BookingError(409, `The refund is now ${(plan.refundPesewas / 100).toFixed(2)} cedis, not ${(opts.expectRefundPesewas / 100).toFixed(2)}. Check it and cancel again.`, { refundPesewas: plan.refundPesewas })
    }
    await tx.update(bookingLine).set({ status: 'cancelled' })
      .where(sql`${bookingLine.bookingId} = ${b.id}::uuid and ${bookingLine.status} not in ('declined', 'cancelled')`)
    await releasePlaces(tx, b.id)
    await tx.update(booking).set({ status: 'cancelled', cancelReason: opts.why, cancelledAt: new Date(), holdExpiresAt: null }).where(eq(booking.id, b.id))
    // Refused in-stay items' money is in this refund (#66, D313): nobody is asked to send it again
    await tx.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: opts.userId ?? null }).where(and(eq(moneyAttention.bookingCode, b.code), eq(moneyAttention.status, 'open'), like(moneyAttention.dedupeKey, 'in_stay_cant:%')))
    const shares: Array<{ share: CancelPlan['perPayment'][number], prepared: PreparedRefund }> = []
    for (const share of plan.perPayment) {
      shares.push({ share, prepared: await prepareRefund(tx, share.id, { amountPesewas: share.amountPesewas, reason: 'cancelled', userId: opts.userId }) })
    }
    return { code: b.code, from: b.status, plan, shares }
  })

  await logAuditEvent({ userId: opts.userId, category: 'booking', action: 'booking.cancelled', targetType: 'booking', targetId: done.code, details: JSON.stringify({ from: done.from, reason: opts.why, daysBefore: done.plan.daysBefore, termsApply: done.plan.termsApply, keptPesewas: done.plan.keptPesewas, refundPesewas: done.plan.refundPesewas }) })
  const started: string[] = []
  const notStarted: string[] = []
  for (const { share, prepared } of done.shares) {
    try {
      await sendRefund(prepared, { reason: 'cancelled', userId: opts.userId })
      started.push(share.reference)
    }
    catch (err) {
      notStarted.push(share.reference)
      console.error(`[bookings] Refund after cancelling ${done.code} did not start: ${(err as Error).message}`)
      await logAuditEvent({ userId: opts.userId, category: 'payment', action: 'payment.refund_not_started', targetType: 'booking', targetId: done.code, status: 'failure', details: JSON.stringify({ reason: opts.why, reference: share.reference }) })
      await raiseAttention({ kind: 'refund_not_started', key: `refund_not_started:${share.id}`, bookingCode: done.code, reference: share.reference, amountPesewas: share.amountPesewas, detail: `The booking was cancelled (${opts.why}) but Paystack refused the refund of ${(share.amountPesewas / 100).toFixed(2)} cedis on ${share.reference}: ${String((err as Error).message).slice(0, 150)}` })
    }
  }
  return { code: done.code, status: 'cancelled' as const, reason: opts.why, ...done.plan, refundsStarted: started, refundsNotStarted: notStarted }
}
