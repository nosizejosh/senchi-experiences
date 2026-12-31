import { and, asc, eq, gt, inArray, like, isNull, or, sql } from 'drizzle-orm'
import { booking, bookingLine, moneyAttention, payment, paymentRefund, weatherChange } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { paymentNet, tripMoney, tripTotal } from '../../shared/utils/payments'
import { CANCELLABLE, CancelTermsMissing, ghanaToday, planCancel, splitRefund, type CancelPayment, type CancelPlan, type CancelWhy } from '../../shared/utils/cancel'
import { byHandMoney, chargeDueOn, creditCancelMoney, type CreditCancelMoney } from '../../shared/utils/credit'
import { COMPANY_RULES } from '../../shared/utils/companyRules'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { auditCreditCancel, CorporateError, settleCreditCancel } from './corporate'
import { owedBackAlready } from './changesOwedBack'
import { raiseTransferBack } from './transferBack'
import { transfersPesewas } from './transfers'
import { RefundUnclear } from '../../../payments/server/utils/paystack'
import { prepareRefund, sendPlan, sendRefund, type PreparedRefund } from './refundPayment'
import { BookingError } from './submitBooking'
import { promisedInFull } from '../../../trails/server/utils/huntTicketGuard'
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
    db.select().from(payment).where(eq(payment.bookingId, bookingId)).orderBy(asc(payment.paidAt), asc(payment.id)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, bookingId)),
    db.select({ lineId: weatherChange.lineId, refund: weatherChange.refundPesewas }).from(weatherChange).where(and(eq(weatherChange.bookingId, bookingId), eq(weatherChange.kind, 'swap'), eq(weatherChange.status, 'applied')))
  ])
  // What each stop swapped out for the weather kept on the day of the swap (#590, D261)
  const keptAlreadyPesewas = swaps.reduce((n, sw) => n + Math.max(0, (lines.find(l => l.id === sw.lineId)?.amountPesewas ?? 0) - sw.refund), 0)
  // What is owed back already (a refused in-stay order, a cheaper weather change) is the guest's whatever the terms keep, so it is set aside first and sent with the rest (#924, D392; in shares, #642, D288)
const left = (p: typeof payments[number]) => paymentNet(p, refunds).refundable
  const owedBack = await owedBackAlready(db, b!, {
    refundable: id => payments.filter(p => p.id === id && p.status === 'success').reduce((n, p) => n + left(p), 0),
    spread: n => splitRefund(n, tripMoney(payments, refunds).payments.filter(p => p.status === 'success').map(p => ({ id: p.id, reference: p.reference, paidAt: p.paidAt, refundable: left(p) })))
  })
  const aside = (id: string) => owedBack.filter(x => x.paymentId === id).reduce((n, x) => n + x.amountPesewas, 0)
  const paid: CancelPayment[] = payments.filter(p => p.status === 'success').map(p => ({ id: p.id, reference: p.reference, paidAt: p.paidAt, refundable: Math.max(0, paymentNet(p, refunds).refundable - aside(p.id)), countsPesewas: Math.max(0, paymentNet(p, refunds).net - paymentNet(p, refunds).pending - aside(p.id)), payerId: p.payerId }))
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
    const paystack = paid.reduce((n, p) => n + p.countsPesewas!, 0)
    const sums = { termsKeepPesewas: plan.termsKeepPesewas, paystackPesewas: paystack, transfersPesewas: transfers }
    // By hand, Paystack's refund stays as D254 built it, so the sums for Finance start from it
    const money = mode === 'invoice' ? creditCancelMoney(sums) : byHandMoney({ ...sums, refundPesewas: plan.refundPesewas })
    credit = { mode, ...money, dueOn: money.leftPesewas > 0 ? chargeDueOn({ onDate: b!.onDate, nights: b!.nights, creditDueOn: b!.creditDueOn }, today) : null }
    if (mode === 'invoice') plan = { ...plan, keptPesewas: Math.min(money.chargePesewas, paystack + transfers), refundPesewas: Math.min(money.refundPesewas, paid.reduce((n, p) => n + p.refundable, 0)), perPayment: splitRefund(money.refundPesewas, paid) }
  }
  // Under what Paystack sends (#981, D390): what is added so it goes, or that a person pays it. `prepareRefund()` works out the same
  const owedAlreadyPesewas = payments.reduce((n, p) => n + Math.min(aside(p.id), paymentNet(p, refunds).refundable), 0)
  const { parts: perPayment, sendsPesewas } = await sendPlan(db, plan.perPayment, payments, refunds)
  return { b: b!, plan: { ...plan, perPayment, /** What goes back in all: the refund, and what rounding adds */ sendsPesewas, /** Of the refund, what was owed back before (#924): the terms keep none of it */ owedAlreadyPesewas }, credit, owedBack }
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
  const promised = await promisedInFull(db, found.id)
  const { b, plan, credit } = await loadPlan(db, found.id, promised ? 'full_refund' : why, ghanaToday(), await creditCancelMode())
  return { code: b.code, status: b.status, cancellable: CANCELLABLE.has(b.status), why, /** Its hunt moved, so all of it goes back whoever asks, until then (D517) */ promisedUntil: promised?.toISOString() ?? null, ...plan, credit }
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
export async function cancelBooking(code: string, asked: { why: CancelWhy, expectRefundPesewas?: number, /** The charge the preview showed; needed when the app will invoice one */ expectChargePesewas?: number, userId?: string, organizationId?: string }) {
  const db = getAdminDB()
  const mode = await creditCancelMode()
  const opts = { ...asked }
  const done = await db.transaction(async (tx) => {
    const found = await find(tx, code, opts.organizationId)
    await tx.execute(sql`select id from booking where id = ${found.id}::uuid for update`)
    // Moved with its hunt, it was promised everything back if the new day didn't suit (#1114, D517): the terms don't apply
    if (opts.why === 'guest' && await promisedInFull(tx, found.id)) opts.why = 'full_refund'
    // Payments are locked too, so a refund racing this one waits and the sums stay true
    await tx.execute(sql`select id from payment where booking_id = ${found.id}::uuid order by id for update`)
    const { b, plan, credit, owedBack } = await loadPlan(tx, found.id, opts.why, ghanaToday(), mode)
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
    const closed = await tx.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: opts.userId ?? null }).where(and(eq(moneyAttention.bookingCode, b.code), eq(moneyAttention.status, 'open'), or(like(moneyAttention.dedupeKey, 'in_stay_cant:%'), like(moneyAttention.dedupeKey, 'in_stay_credit_over:%')))).returning({ key: moneyAttention.dedupeKey })
    // Nor one of theirs, or a weather change's, that Paystack had refused (#924): sent again by hand, it would go twice
    const ids = owedBack.map(x => x.paymentId)
    const again = ids.length ? (await tx.select({ id: paymentRefund.id, paystack: paymentRefund.paystackRefundId, change: paymentRefund.weatherChangeId, order: payment.stayOrderId }).from(paymentRefund).innerJoin(payment, eq(payment.id, paymentRefund.paymentId)).where(and(inArray(paymentRefund.paymentId, ids), eq(paymentRefund.status, 'failed')))).filter(r => r.change || r.order) : []
    if (again.length) await tx.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: opts.userId ?? null }).where(and(eq(moneyAttention.status, 'open'), inArray(moneyAttention.dedupeKey, again.flatMap(r => [`refund_failed:${r.id}`, `refund_not_started:${r.id}`, ...(r.paystack ? [`refund_failed:${r.paystack}`] : [])]))))
    // What weather changes still owed back goes with these refunds (#642, #924); on credit, the cancellation settles it with the rest
    await tx.update(weatherChange).set({ refundSentAt: new Date(), refundSentBy: opts.userId ?? null }).where(and(eq(weatherChange.bookingId, b.id), eq(weatherChange.status, 'applied'), gt(weatherChange.backPesewas, 0), isNull(weatherChange.refundSentAt)))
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
    return { code: b.code, from: b.status, plan, shares, credit, settled, overOpen: closed.some(x => x.key.startsWith('in_stay_credit_over:')) }
  })

  await trace({ action: 'booking.cancelled', userId: opts.userId, subject: { type: 'booking', id: done.code }, facts: { from: done.from, reason: opts.why, daysBefore: done.plan.daysBefore, termsApply: done.plan.termsApply, keptPesewas: done.plan.keptPesewas, refundPesewas: done.plan.refundPesewas, ...(done.settled ? { chargePesewas: done.credit!.chargePesewas, payBackByBankPesewas: done.credit!.backPesewas } : {}) } })
  if (done.settled) await auditCreditCancel(done.code, done.settled, opts.userId ?? null)
  if (done.settled && done.credit!.backPesewas > 0) await raiseTransferBack(done.code, done.credit!.backPesewas)
  // Settled by hand (D287), the alert that said to pay the company back is closed above: one for what is owed now takes its place (#926)
  if (done.overOpen && done.credit?.mode === 'by_hand' && done.credit.backPesewas > 0) await raiseAttention({ kind: 'refund_not_started', key: `transfer_back_by_hand:${done.code}`, bookingCode: done.code, amountPesewas: done.credit.backPesewas, detail: `The company had paid more than this stay cost, and the booking is now cancelled. It is settled by hand (System → Bookings): by its terms GH₵${(done.credit.backPesewas / 100).toFixed(2)} is to go back by bank. Finance checks it, pays it, records it on the booking's Company card, then marks this resolved.` })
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
      await trace({ action: 'payment.refund_not_started', userId: opts.userId, subject: { type: 'booking', id: done.code }, outcome: 'failure', facts: { reason: opts.why, reference: share.reference } })
      await raiseAttention({ kind: 'refund_not_started', key: `refund_not_started:${share.id}`, bookingCode: done.code, reference: share.reference, amountPesewas: share.amountPesewas, detail: `The booking was cancelled (${opts.why}) but ${share.tooSmall ? 'its refund can\'t go by Paystack:' : 'Paystack refused the refund of'} ${(share.amountPesewas / 100).toFixed(2)} cedis on ${share.reference}: ${String((err as Error).message).slice(0, 150)}` })
    }
  }
  return { code: done.code, status: 'cancelled' as const, reason: opts.why, ...done.plan, credit: done.credit, invoice: done.settled?.invoice?.number ?? null, refundsStarted: started, refundsNotStarted: notStarted, refundsUnclear: unclear }
}
