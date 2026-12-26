import { and, asc, eq, like, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { booking, bookingLine, moneyAttention, payment, paymentRefund, weatherChange } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { paymentNet, tripTotal } from '../../shared/utils/payments'
import { CANCELLABLE, CancelTermsMissing, ghanaToday, planCancel, splitRefund, type CancelPayment, type CancelPlan, type CancelWhy } from '../../shared/utils/cancel'
import { byHandMoney, chargeDueOn, creditCancelMoney, type CreditCancelMoney } from '../../shared/utils/credit'
import { COMPANY_RULES } from '../../shared/utils/companyRules'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { auditCreditCancel, CorporateError, settleCreditCancel } from './corporate'
import { changesOwedBack } from './changesOwedBack'
import { raiseTransferBack } from './transferBack'
import { transfersPesewas } from './transfers'
import { RefundUnclear } from '../../../payments/server/utils/paystack'
import { addedTo, prepareRefund, sendRefund, type PreparedRefund } from './refundPayment'
import { MIN_REFUND_PESEWAS } from '../../shared/utils/refundRules'
import { BookingError } from './submitBooking'
import { releasePlaces } from './partnerAnswers'
import { raiseAttention } from './attention'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** How cancelling settles a booking on credit (#632, D287): the app invoices the charge, or Finance does it by hand (the amounts are then only for them to read) */
export type CreditCancelPlan = CreditCancelMoney & { mode: 'by_hand' | 'invoice', dueOn: string | null }

/** Who settles a cancelled booking on credit, now (System → Bookings); read before a transaction so it never waits on a second connection */
export const creditCancelMode = async () => (await rulesNow(COMPANY_RULES)).cancelCharge

async function loadPlan(db: Db | Tx, bookingId: string, why: CancelWhy, today: string, mode: CreditCancelPlan['mode']) {
  const [b] = await db.select().from(booking).where(eq(booking.id, bookingId)).limit(1)
  const [lines, payments, refunds, swaps] = await Promise.all([
    db.select().from(bookingLine).where(eq(bookingLine.bookingId, bookingId)).orderBy(asc(bookingLine.sortOrder)),
    db.select().from(payment).where(eq(payment.bookingId, bookingId)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, bookingId)),
    db.select({ lineId: weatherChange.lineId, refund: weatherChange.refundPesewas }).from(weatherChange).where(and(eq(weatherChange.bookingId, bookingId), eq(weatherChange.kind, 'swap'), eq(weatherChange.status, 'applied')))
  ])
  // What each stop swapped out for the weather kept on the day of the swap (#590, D261)
  const keptAlreadyPesewas = swaps.reduce((n, sw) => n + Math.max(0, (lines.find(l => l.id === sw.lineId)?.amountPesewas ?? 0) - sw.refund), 0)
  // Paid in shares (#642, D288): what a cheaper weather change already owes each payer is theirs whatever the terms keep, so it is set aside first and sent with the rest
  const owedBack = b!.split ? await changesOwedBack(db, bookingId) : []
  const aside = (id: string) => owedBack.filter(x => x.paymentId === id).reduce((n, x) => n + x.amountPesewas, 0)
  const paid: CancelPayment[] = payments.filter(p => p.status === 'success').map(p => ({ id: p.id, reference: p.reference, paidAt: p.paidAt, refundable: Math.max(0, paymentNet(p, refunds).refundable - aside(p.id)), payerId: p.payerId }))
  let plan: CancelPlan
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
    // On a company's credit, orders are in that total (#723); the booking's money off was never on them
    ordersPesewas: lines.filter(l => l.stayOrderId && l.status === 'accepted').reduce((n, l) => n + (l.amountPesewas ?? 0), 0) - b!.inStayPesewas,
    discountPesewas: b!.discountPesewas,
    keptAlreadyPesewas,
    lines: lines.map(l => ({ amountPesewas: l.amountPesewas, status: l.status, refundTiers: l.refundTiers ?? null, inStay: !!l.stayOrderId })),
    payments: paid
    })
  }
  catch (err) {
    if (err instanceof CancelTermsMissing) throw new BookingError(409, err.message)
    throw err
  }
  if (owedBack.length) {
    const back = new Map(plan.perPayment.map(x => [x.id, x]))
    for (const p of payments) {
      const more = Math.min(aside(p.id), paymentNet(p, refunds).refundable)
      if (more > 0) back.set(p.id, { id: p.id, reference: p.reference, amountPesewas: (back.get(p.id)?.amountPesewas ?? 0) + more })
    }
    const perPayment = [...back.values()]
    plan = { ...plan, perPayment, refundPesewas: perPayment.reduce((n, x) => n + x.amountPesewas, 0) }
  }
  // On credit (#632, D287): the company owes what the terms keep, whatever is in, and its bank transfers count towards it
  let credit: CreditCancelPlan | null = null
  if (b!.onCreditAt && b!.creditDueOn) {
    const transfers = await transfersPesewas(db, bookingId)
    const paystack = paid.reduce((n, p) => n + Math.max(0, p.refundable), 0)
    const sums = { termsKeepPesewas: plan.termsKeepPesewas, paystackPesewas: paystack, transfersPesewas: transfers }
    // By hand, Paystack's refund stays as D254 built it, so the sums for Finance start from it
    const money = mode === 'invoice' ? creditCancelMoney(sums) : byHandMoney({ ...sums, refundPesewas: plan.refundPesewas })
    credit = { mode, ...money, dueOn: money.leftPesewas > 0 ? chargeDueOn({ onDate: b!.onDate, nights: b!.nights, creditDueOn: b!.creditDueOn }, today) : null }
    if (mode === 'invoice') plan = { ...plan, keptPesewas: Math.min(money.chargePesewas, paystack + transfers), refundPesewas: money.refundPesewas, perPayment: splitRefund(money.refundPesewas, paid) }
  }
  // Under what Paystack sends (#981, D390): what is added so it goes, or that a person pays it. `prepareRefund()` works out the same
  const perPayment = await Promise.all(plan.perPayment.map(async (x) => {
    const p = payments.find(p => p.id === x.id)!
    const roundedUpPesewas = p.method === 'gift_card' ? 0 : await addedTo(db, x.amountPesewas, paymentNet(p, refunds).refundable)
    return { ...x, roundedUpPesewas, tooSmall: p.method !== 'gift_card' && x.amountPesewas + roundedUpPesewas < MIN_REFUND_PESEWAS }
  }))
  return { b: b!, plan: { ...plan, perPayment, /** What goes back in all: the refund, and what rounding adds */ sendsPesewas: perPayment.reduce((n, x) => n + (x.tooSmall ? 0 : x.amountPesewas + x.roundedUpPesewas), 0) }, credit }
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
  const { b, plan, credit } = await loadPlan(db, found.id, why, ghanaToday(), await creditCancelMode())
  return { code: b.code, status: b.status, cancellable: CANCELLABLE.has(b.status), why, ...plan, credit }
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
 *
 * A booking on credit (#632, D287), when System → Bookings has the app settle
 * it: the charge its terms keep is invoiced in the same transaction, the
 * charge the caller saw must still be the charge (409), and bank transfers
 * above it wait for a sys-admin to pay back (`recordPayback()`).
 */
export async function cancelBooking(code: string, opts: { why: CancelWhy, expectRefundPesewas?: number, /** The charge the preview showed; needed when the app will invoice one */ expectChargePesewas?: number, userId?: string, organizationId?: string }) {
  const db = getAdminDB()
  const mode = await creditCancelMode()
  const done = await db.transaction(async (tx) => {
    const found = await find(tx, code, opts.organizationId)
    await tx.execute(sql`select id from booking where id = ${found.id}::uuid for update`)
    // Payments are locked too, so a refund racing this one waits and the sums stay true
    await tx.execute(sql`select id from payment where booking_id = ${found.id}::uuid order by id for update`)
    const { b, plan, credit } = await loadPlan(tx, found.id, opts.why, ghanaToday(), mode)
    if (!CANCELLABLE.has(b.status)) throw new BookingError(409, `The booking is ${b.status}; it can't be cancelled.`)
    if (opts.expectRefundPesewas != null && opts.expectRefundPesewas !== plan.refundPesewas) {
      throw new BookingError(409, `The refund is now ${(plan.refundPesewas / 100).toFixed(2)} cedis, not ${(opts.expectRefundPesewas / 100).toFixed(2)}. Check it and cancel again.`, { refundPesewas: plan.refundPesewas })
    }
    const settle = credit?.mode === 'invoice' ? credit : null
    if (settle && settle.chargePesewas !== (opts.expectChargePesewas ?? 0)) {
      throw new BookingError(409, `The company is charged ${(settle.chargePesewas / 100).toFixed(2)} cedis for cancelling. Check it and cancel again.`, { chargePesewas: settle.chargePesewas })
    }
    await tx.update(bookingLine).set({ status: 'cancelled' })
      .where(sql`${bookingLine.bookingId} = ${b.id}::uuid and ${bookingLine.status} not in ('declined', 'cancelled')`)
    await releasePlaces(tx, b.id)
    await tx.update(booking).set({ status: 'cancelled', cancelReason: opts.why, cancelledAt: new Date(), holdExpiresAt: null }).where(eq(booking.id, b.id))
    // Refused in-stay items' money is in this refund (#66, D312): nobody is asked to send it again
    await tx.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: opts.userId ?? null }).where(and(eq(moneyAttention.bookingCode, b.code), eq(moneyAttention.status, 'open'), or(like(moneyAttention.dedupeKey, 'in_stay_cant:%'), like(moneyAttention.dedupeKey, 'in_stay_credit_over:%'))))
    // What weather changes still owed back goes with these refunds (#642)
    if (b.split) await tx.update(weatherChange).set({ refundSentAt: new Date(), refundSentBy: opts.userId ?? null }).where(and(eq(weatherChange.bookingId, b.id), eq(weatherChange.status, 'applied'), isNotNull(weatherChange.backs), isNull(weatherChange.refundSentAt)))
    const shares: Array<{ share: Awaited<ReturnType<typeof loadPlan>>['plan']['perPayment'][number], prepared: PreparedRefund }> = []
    for (const share of plan.perPayment) {
      shares.push({ share, prepared: await prepareRefund(tx, share.id, { amountPesewas: share.amountPesewas, reason: 'cancelled', userId: opts.userId }) })
    }
    let settled: Awaited<ReturnType<typeof settleCreditCancel>> | null = null
    try {
      if (settle) settled = await settleCreditCancel(tx, b, settle.chargePesewas, opts.userId ?? null)
    }
    catch (err) {
      if (err instanceof CorporateError) throw new BookingError(err.statusCode, err.message)
      throw err
    }
    return { code: b.code, from: b.status, plan, shares, credit, settled }
  })

  await logAuditEvent({ userId: opts.userId, category: 'booking', action: 'booking.cancelled', targetType: 'booking', targetId: done.code, details: JSON.stringify({ from: done.from, reason: opts.why, daysBefore: done.plan.daysBefore, termsApply: done.plan.termsApply, keptPesewas: done.plan.keptPesewas, refundPesewas: done.plan.refundPesewas, ...(done.settled ? { chargePesewas: done.credit!.chargePesewas, payBackByBankPesewas: done.credit!.backPesewas } : {}) }) })
  if (done.settled) await auditCreditCancel(done.code, done.settled, opts.userId ?? null)
  if (done.settled && done.credit!.backPesewas > 0) await raiseTransferBack(done.code, done.credit!.backPesewas)
  const started: string[] = []
  const notStarted: string[] = []
  // No clear answer (#752): it may have gone, so it counts as on its way and `sendRefund()` has raised it
  const unclear: string[] = []
  for (const { share, prepared } of done.shares) {
    try {
      await sendRefund(prepared, { reason: 'cancelled', userId: opts.userId })
      started.push(share.reference)
    }
    catch (err) {
      if (err instanceof RefundUnclear) {
        unclear.push(share.reference)
        continue
      }
      notStarted.push(share.reference)
      console.error(`[bookings] Refund after cancelling ${done.code} did not start: ${(err as Error).message}`)
      await logAuditEvent({ userId: opts.userId, category: 'payment', action: 'payment.refund_not_started', targetType: 'booking', targetId: done.code, status: 'failure', details: JSON.stringify({ reason: opts.why, reference: share.reference }) })
      await raiseAttention({ kind: 'refund_not_started', key: `refund_not_started:${share.id}`, bookingCode: done.code, reference: share.reference, amountPesewas: share.amountPesewas, detail: `The booking was cancelled (${opts.why}) but ${share.tooSmall ? 'its refund can\'t go by Paystack:' : 'Paystack refused the refund of'} ${(share.amountPesewas / 100).toFixed(2)} cedis on ${share.reference}: ${String((err as Error).message).slice(0, 150)}` })
    }
  }
  return { code: done.code, status: 'cancelled' as const, reason: opts.why, ...done.plan, credit: done.credit, invoice: done.settled?.invoice?.number ?? null, refundsStarted: started, refundsNotStarted: notStarted, refundsUnclear: unclear }
}
