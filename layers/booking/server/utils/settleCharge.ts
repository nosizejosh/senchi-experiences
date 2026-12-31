import { foundingStays, promoUses } from '../../../catalogue/server/utils/planQuote'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { lockFounding } from './founding'
import { lockSlotsAndKin, placesFit, takeQuotedNights } from './staySpace'
import { booking, bookingLine, bookingPayer, payment, paymentEvent, paymentRefund } from '~~/server/database/schema'
import type { BookingStatus, PaymentEventData } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace, tracePaymentIn } from '../../../activity/server/utils/trace'
import { settleTransfer } from './payoutList'
import { RefundUnclear, verifyTransaction, type VerifyTransactionResult } from '../../../payments/server/utils/paystack'
import { bookingMoney, notGivenBack, ownedAmounts, paidForTrip, paymentNet, towardTotal, tripMoney } from '../../shared/utils/payments'
import { overpaidBy, paidTowardShares, splitDue } from '../../shared/utils/split'
import { splitPaysOf } from './splitPayment'
import { outcomeOfCharge } from '../../shared/utils/settle'
import { isOwnRefundReference, matchRefund } from '../../shared/utils/refundNotice'
import { startPartnerClocks } from './partnerClock'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { PARTNER_ANSWER_RULES, type PartnerAnswerRules } from '../../shared/utils/partnerAnswerRules'
import { prepareRefund, refundTooSmall, sendRefund, type PreparedRefund, type RefundReason } from './refundPayment'
import { neverGoes, TOO_SMALL } from '../../shared/utils/refundRules'
import { raiseAttention } from './attention'
import { queueReceipt } from './receipts'
import { settleRefundRow } from './refundSettle'
import { settleBuyerRefund, settleGiftPurchase } from './giftCards'
import { changeLatePayment, changePaymentExtra, changePaymentRefund, settleChangePayment } from './weatherChanges'
import { orderPaymentRefund, settleOrderPayment, tellHostOrders } from './inStayOrders'
import { changesGaveBack, changesOwedBack, changesUnsent } from './changesOwedBack'
import { receivedFor, transfersPesewas } from './transfers'
import { settleShares } from './splitCheckout'
import { applyOrganiserReward } from '../../../organisers/server/utils/organiserReward'

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

const secret = () => {
  const k = String(useRuntimeConfig().paystackSecretKey || '')
  if (!k) throw new Error('Paystack is not configured')
  return k
}

/**
 * Processes one stored Paystack notice (#37, TRD Payments steps 3 and 4).
 * Runs in the `payments.event` job; safe to run twice (a processed notice is
 * skipped, and each step checks the state it moves from). Throws to make
 * pg-boss retry, e.g. when Paystack can't be reached.
 */
export async function processPaymentEvent(eventId: string): Promise<string> {
  try {
    return await processOnce(eventId)
  }
  catch (err) {
    // Kept for System → Payments: our own messages carry references and amounts, never personal data
    await getAdminDB().update(paymentEvent).set({ note: `retrying: ${String((err as Error).message).slice(0, 200)}` }).where(eq(paymentEvent.id, eventId)).catch(() => {})
    throw err
  }
}

async function processOnce(eventId: string): Promise<string> {
  const db = getAdminDB()
  const [e] = await db.select().from(paymentEvent).where(eq(paymentEvent.id, eventId)).limit(1)
  if (!e) return 'gone'
  if (e.state !== 'received') return e.state
  await db.update(paymentEvent).set({ attempts: sql`${paymentEvent.attempts} + 1` }).where(eq(paymentEvent.id, e.id))

  let state: 'processed' | 'ignored' = 'processed'
  let note: string
  if (e.eventType === 'charge.success') {
    if (!e.reference) {
      state = 'ignored'
      note = 'no reference'
    }
    else {
      const verified = await verifyTransaction(e.reference, secret())
      if (verified.status !== 'success') throw new Error(`Paystack says ${e.reference} is ${verified.status}`)
      if (verified.amount !== e.amountPesewas || verified.currency !== e.currency) {
        note = 'the notice disagrees with Paystack; not applied'
        await trace({ action: 'payment.notice_mismatch', subject: { type: 'payment', id: e.reference }, outcome: 'failure', facts: { noticePesewas: e.amountPesewas, verifiedPesewas: verified.amount } })
        await raiseAttention({ kind: 'notice_mismatch', key: `notice_mismatch:${e.id}`, reference: e.reference, amountPesewas: verified.amount, detail: `Paystack's notice said ${e.amountPesewas} pesewas ${e.currency}; Paystack's own record says ${verified.amount} ${verified.currency}. Nothing was changed.` })
      }
      else {
        // A gift card's purchase (#62, D170): issued only here, after Paystack's own record agreed
        const r = e.reference.startsWith('GC-') ? await settleGiftPurchase(e.reference, verified) : await settleCharge(e.reference, verified)
        if (r === 'not ours') state = 'ignored'
        note = r
      }
    }
  }
  else if (e.eventType === 'refund.processed' || e.eventType === 'refund.failed') {
    note = await settleRefund({ id: e.id, data: e.data, reference: e.reference, amountPesewas: e.amountPesewas }, e.eventType === 'refund.processed' ? 'processed' : 'failed')
    if (note === 'not ours') state = 'ignored'
  }
  else if (e.eventType === 'charge.dispute.create') {
    // A chargeback (#1126, D478) moves nothing here: the money is Paystack's to take, and the answer is given in Paystack. The corrective actions' look reads the notice and opens a record
    note = 'charged back: answer it in Paystack'
  }
  else {
    // Partner payouts (#46, D124): checked with Paystack, then the payout is marked paid or owed again
    const code = typeof (e.data as { transferCode?: unknown }).transferCode === 'string' ? (e.data as { transferCode: string }).transferCode : null
    note = await settleTransfer(e.reference, code)
    if (note === 'not ours') state = 'ignored'
  }
  await db.update(paymentEvent).set({ state, note, processedAt: new Date() }).where(eq(paymentEvent.id, e.id))
  return note
}

/**
 * Applies a charge Paystack confirmed (step 4): checks it against our payment
 * row, marks the payment paid, and moves the booking on. Holds become
 * bookings; a late payment takes its places again if they're still free,
 * otherwise it's refunded in full. Money a booking can't take (a second
 * payment, or a cancelled booking) is refunded too. Returns what happened.
 */
export async function settleCharge(reference: string, verified: VerifyTransactionResult): Promise<string> {
  const db = getAdminDB()
  const [p] = await db.select({ id: payment.id, host: booking.organizationId }).from(payment).leftJoin(booking, eq(booking.id, payment.bookingId)).where(eq(payment.reference, reference)).limit(1)
  if (!p) return 'not ours'
  // The host's partner answer window (#658), read before the transaction so it never waits on a second connection
  const answerWindow = p.host ? await rulesNow(PARTNER_ANSWER_RULES, p.host) : undefined

  let arrived = null as PreparedRefund | null
  const result = await db.transaction(async (tx) => {
    // Booking first, then payment: the same order everywhere that locks both
    const [{ booking_id: bookingId }] = (await tx.execute(sql`select booking_id from payment where id = ${p.id}::uuid`)).rows as Array<{ booking_id: string }>
    await tx.execute(sql`select id from booking where id = ${bookingId}::uuid for update`)
    await tx.execute(sql`select id from payment where id = ${p.id}::uuid for update`)
    const [pay] = await tx.select().from(payment).where(eq(payment.id, p.id)).limit(1)
    const [b] = await tx.select().from(booking).where(eq(booking.id, bookingId)).limit(1)
    if (!pay || !b) return { note: 'not ours' }
    if (pay.status === 'success') return { note: 'already applied' }
    if (verified.amount !== pay.amountPesewas || verified.currency !== pay.currency) {
      await tx.update(payment).set({ status: 'mismatch', paystackTransactionId: verified.transactionId }).where(eq(payment.id, pay.id))
      return { note: 'amount or currency differs from the payment; not applied', audit: { action: 'payment.mismatch', code: b.code } }
    }
    await tx.update(payment).set({
      status: 'success',
      paystackTransactionId: verified.transactionId,
      channel: verified.channel || null,
      paidAt: verified.paidAt ? new Date(verified.paidAt) : new Date()
    }).where(eq(payment.id, pay.id))

    // The difference for a weather change (#590, D261): it applies only here, after Paystack's own record agreed
    if (pay.weatherChangeId) return await settleChangePayment(tx, b, { id: pay.id, payerId: pay.payerId, amountPesewas: pay.amountPesewas, coversRest: pay.coversRest, weatherChangeId: pay.weatherChangeId, paidAt: verified.paidAt ? new Date(verified.paidAt) : new Date() })
    // An order from the flat (#66, D310): it joins the booking only here, after Paystack's own record agreed
    if (pay.stayOrderId) return await settleOrderPayment(tx, b, { id: pay.id, stayOrderId: pay.stayOrderId, paidAt: verified.paidAt ? new Date(verified.paidAt) : new Date() })
    // Paid before a cancellation that never saw it (its notice came after, #1114): `refundIfOwed()` takes the cancellation to have
    // counted it, so all of it is put down to go back here. On credit the charge, or Finance, settles it
    const unseen = ['cancelled', 'refunded'].includes(b.status) && !b.onCreditAt && !!b.cancelledAt && !!verified.paidAt && new Date(verified.paidAt).getTime() <= b.cancelledAt.getTime()
    if (unseen) arrived = await prepareRefund(tx, pay.id, { amountPesewas: pay.amountPesewas, reason: 'cancelled' })
    return await advanceAfterPayment(tx, b, answerWindow)
  })
  if (!('audit' in result && result.audit)) await tracePaymentIn(reference, verified) // #990

  if ('audit' in result && result.audit) {
    await trace({ action: result.audit.action, subject: { type: 'booking', id: result.audit.code }, outcome: 'failure', facts: { reference, verifiedPesewas: verified.amount } })
    await raiseAttention({ kind: 'payment_mismatch', key: `mismatch:${reference}`, bookingCode: result.audit.code, reference, amountPesewas: verified.amount, detail: `Paystack took ${verified.amount} pesewas ${verified.currency}, which isn't what this payment was for. The payment is marked mismatch and the booking wasn't changed.` })
  }
  if ('steps' in result && result.steps) {
    let from = result.from
    for (const to of result.steps) {
      await trace({ action: `booking.${to}`, subject: { type: 'booking', id: result.code }, facts: { from, reference, late: result.late || undefined } })
      from = to
    }
  }
  // Partners' shares at checkout (#67, D290): counted only as Paystack's own record shows them. Safe on a retry
  await settleShares(p.id, { reference, bookingCode: 'code' in result && result.code ? result.code : reference.replace(/-(P\d+-)?\d+$/, ''), shares: verified.splitShares })
  // Outside the transaction: Paystack is called, and the payment is already committed as paid.
  // Also runs on a retry ('already applied'), so a refund that failed to start is started again
  // No clear answer (#752): the refund is pending and raised for a person, so the rest of this goes on and nothing is sent again
  let unclear = false
  let small = false
  const back = await (arrived ? sendUnseen(arrived, reference) : refundIfOwed(p.id)).catch(async (err) => {
    // Under what Paystack sends (#981, D390): a person's from now on, so the rest of this goes on and nothing asks again
    const tiny = refundTooSmall(err)
    if (tiny) {
      small = true
      await raiseAttention({ kind: 'refund_not_started', key: `refund_not_started:${tiny.refundId}`, bookingCode: 'code' in result ? result.code ?? null : null, reference, amountPesewas: tiny.amountPesewas, detail: `${(tiny.amountPesewas / 100).toFixed(2)} cedis of this payment is to go back. ${TOO_SMALL}` })
      return null
    }
    if (!(err instanceof RefundUnclear)) throw err
    unclear = true
    return null
  })
  // The host's phones hear of a paid order at once (D311); the minute job tells any this missed
  if (result.note === 'in-stay order paid') await tellHostOrders().catch(err => console.error('[in-stay] Could not tell the host:', String((err as Error).message).slice(0, 160)))
  // The guest's receipt, once Paystack has confirmed the money (#41, D101); sent once whatever the retries
  if (result.note === 'already applied' || ('code' in result && result.code && !('audit' in result && result.audit))) await queueReceipt('payment', p.id)
  await refundOrganiserPlace(p.id)
  if (small) return `${result.note}; its refund is under GH₵1, which Paystack doesn't send, see card 8`
  if (unclear) return `${result.note}; Paystack gave no clear answer to its refund, see card 8`
  return back ? `${result.note}; refund of ${back.reason} started` : result.note
}

/** Sends back a payment its booking's cancellation never saw, reserved as the payment was applied */
async function sendUnseen(prepared: PreparedRefund, reference: string): Promise<{ reason: RefundReason } | null> {
  const code = reference.replace(/-(P\d+-)?\d+$/, '')
  try {
    await sendRefund(prepared, { reason: 'cancelled' })
  }
  catch (err) {
    if (err instanceof RefundUnclear || refundTooSmall(err)) throw err
    // Refused: a person's now. Trying the notice again would find a payment the cancellation is taken to have counted, and send nothing
    await raiseAttention({ kind: 'refund_not_started', key: `refund_unseen:${reference}`, bookingCode: code, reference, amountPesewas: prepared.amount, detail: 'It was paid just before its booking was cancelled and reached us after, so all of it goes back. Paystack refused the refund: send it again from the booking.' })
    return null
  }
  await trace({ action: 'booking.payment_refunded', subject: { type: 'booking', id: code }, outcome: 'pending', facts: { reference, reason: 'cancelled', late: true } })
  await raiseAttention({ kind: 'payment_refunded', key: `refund_unseen:${reference}`, bookingCode: code, reference, amountPesewas: prepared.amount, detail: 'It was paid just before its booking was cancelled and reached us after, so it was refunded in full (cancelled).' })
  return { reason: 'cancelled' }
}

type PaymentRow = typeof payment.$inferSelect
type RefundRow = Pick<typeof paymentRefund.$inferSelect, 'paymentId' | 'amountPesewas' | 'status'> & { reason?: string, weatherChangeId?: string | null, priceOffPesewas?: number | null }

/** A payer's payments toward their share, as checkout counts them (`ownedAmounts()`, #690, #997): a goodwill given back since is still paid, so it never hides a second payment; one held for a person, one given back whole and in-stay orders' (D310) are no part of it, and what a weather change gave back stays off it even if Paystack refused it (#642) */
const kept = (payments: PaymentRow[], refunds: RefundRow[], payerId: string) => ownedAmounts(notGivenBack(payments.filter(p => !p.stayOrderId), refunds), refunds).filter(p => p.payerId === payerId)

/**
 * Sends back what a booking can't keep of a payment, a part or all of it,
 * once (#632, #1255): the amount is worked out under the booking's lock and
 * reserved there as a pending refund, and only while the payment has none. So
 * Paystack's notice and our own check of the same payment at the same moment
 * send it once, never twice. The amount sent, or 0.
 */
async function refundExtraOnce(paymentId: string, reason: RefundReason, extraOf: (tx: Tx, now: { bookingId: string, payments: PaymentRow[], refunds: RefundRow[] }) => Promise<number>): Promise<number> {
  const prepared = await getAdminDB().transaction(async (tx) => {
    const [pay] = await tx.select().from(payment).where(eq(payment.id, paymentId)).limit(1)
    await tx.execute(sql`select id from booking where id = ${pay!.bookingId}::uuid for update`)
    const payments = await tx.select().from(payment).where(eq(payment.bookingId, pay!.bookingId))
    const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, pay!.bookingId))
    if (refunds.some(r => r.paymentId === paymentId && (r.status !== 'failed' || neverGoes(r)))) return null
    const extra = Math.min(await extraOf(tx, { bookingId: pay!.bookingId, payments, refunds }), pay!.amountPesewas)
    return extra > 0 ? prepareRefund(tx, paymentId, { amountPesewas: extra, reason }) : null
  })
  if (!prepared) return 0
  await sendRefund(prepared, { reason })
  return prepared.amount
}

/**
 * A whole payment's refund, reserved only if nothing has reserved one since we
 * looked: the minute's sweep on a split that ended, or this notice and our own
 * check of the payment at once, may get there first. That is done, not an error
 * that sends the notice round again (#1255). Whether this run sent it.
 */
const refundWholeOnce = async (pay: PaymentRow, reason: RefundReason) => await refundExtraOnce(pay.id, reason, async () => pay.amountPesewas) > 0

/**
 * Sends the organiser back what they had paid of a place that is now free
 * (#1100, D493): what is over their share, from their newest payment first,
 * never more than is left to refund of each, so one with a goodwill on it
 * still gives the rest. Worked out and reserved in one transaction under the
 * booking's lock, so any number of notices send it once. Asked after every
 * payment of a rewarded booking, so a stop half way is finished by the next.
 * Never throws: one that doesn't go is raised for a person, never sent again
 * from here (D83), and whoever's payment led here still gets their receipt.
 */
export async function refundOrganiserPlace(paymentId: string): Promise<void> {
  const db = getAdminDB()
  const done = await db.transaction(async (tx) => {
    const [pay] = await tx.select({ bookingId: payment.bookingId }).from(payment).where(eq(payment.id, paymentId)).limit(1)
    if (!pay) return null
    await tx.execute(sql`select id from booking where id = ${pay.bookingId}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, pay.bookingId)).limit(1)
    // One that ended gives everything back by its own way
    if (!b?.organiserRewardPesewas || ['expired', 'cancelled', 'refunded'].includes(b.status)) return null
    const [organiser] = await tx.select().from(bookingPayer).where(and(eq(bookingPayer.bookingId, b.id), eq(bookingPayer.number, 1))).limit(1)
    const payments = await tx.select().from(payment).where(eq(payment.bookingId, b.id))
    const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id))
    let extra = overpaidBy(organiser!, kept(payments, [...refunds, ...await changesOwedBack(tx, b.id)], organiser!.id))
    const prepared: Awaited<ReturnType<typeof prepareRefund>>[] = []
    for (const p of payments.filter(x => x.payerId === organiser!.id && x.status === 'success' && !x.stayOrderId && !x.weatherChangeId).sort((x, y) => (y.paidAt?.getTime() ?? 0) - (x.paidAt?.getTime() ?? 0))) {
      // Refused once: raised then, and a person's from there
      if (extra <= 0 || refunds.some(r => r.paymentId === p.id && r.status === 'failed')) continue
      const amountPesewas = Math.min(extra, paymentNet(p, refunds).refundable)
      if (amountPesewas <= 0) continue
      prepared.push(await prepareRefund(tx, p.id, { amountPesewas, reason: 'overpaid' }))
      extra -= amountPesewas
    }
    return { code: b.code, prepared }
  })
  for (const r of done?.prepared ?? []) {
    const raise = (kind: 'payment_refunded' | 'refund_not_started', detail: string) => raiseAttention({ kind, key: `${kind}:${r.refundId}`, bookingCode: done!.code, reference: r.reference, amountPesewas: r.amount, detail })
    const why = 'Enough of the group had paid, so the organiser\'s place is free'
    try {
      await sendRefund(r, { reason: 'overpaid' })
      await trace({ action: 'booking.payment_refunded', subject: { type: 'booking', id: done!.code }, outcome: 'pending', facts: { reference: r.reference, reason: 'overpaid' } })
      await raise('payment_refunded', `${why}: ${(r.amount / 100).toFixed(2)} cedis they had paid was refunded (overpaid).`)
    }
    catch (err) {
      // No clear answer (#752): `sendRefund()` has raised it
      if (err instanceof RefundUnclear) continue
      await raise('refund_not_started', `${why}, and ${(r.amount / 100).toFixed(2)} cedis they had paid is to go back. ${refundTooSmall(err) ? TOO_SMALL : `The refund was refused: ${String((err as Error).message).slice(0, 150)}`}`)
    }
  }
}

/**
 * Gives a payment back in full when its booking can't keep it: a booking
 * that ended (expired, cancelled, refunded) keeps nothing, any other keeps
 * its total. Only a payment with no refund yet, and only when the extra
 * money covers all of it.
 */
export async function refundIfOwed(paymentId: string): Promise<{ reason: RefundReason } | null> {
  const db = getAdminDB()
  const [pay] = await db.select().from(payment).where(eq(payment.id, paymentId)).limit(1)
  if (!pay || pay.status !== 'success') return null
  const [b] = await db.select().from(booking).where(eq(booking.id, pay.bookingId)).limit(1)
  const payments = await db.select().from(payment).where(eq(payment.bookingId, pay.bookingId))
  const refunds = await db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, pay.bookingId))
  if (refunds.some(r => r.paymentId === pay.id && (r.status !== 'failed' || neverGoes(r)))) return null
  // A weather change's difference that didn't apply (paid after its deadline, its places gone, or paid twice) goes back in full (#590, D261)
  if (pay.weatherChangeId) {
    if (!await changePaymentRefund(db, pay)) {
      // Kept, but the organiser paid for everyone while someone paid their own part (#642, D288): what it brought above the parts goes back
      if (await changePaymentExtra(db, pay) <= 0) return null
      const extra = await refundExtraOnce(pay.id, 'overpaid', tx => changePaymentExtra(tx, pay))
      if (!extra) return null
      await trace({ action: 'booking.payment_refunded', subject: { type: 'booking', id: b!.code }, outcome: 'pending', facts: { reference: pay.reference, reason: 'overpaid', weatherChange: true } })
      await raiseAttention({ kind: 'payment_refunded', key: `refund:${pay.id}`, bookingCode: b!.code, reference: pay.reference, amountPesewas: extra, detail: `The organiser paid every part left of a weather change while someone else paid their own, so ${(extra / 100).toFixed(2)} cedis of it was refunded (overpaid).` })
      return { reason: 'overpaid' }
    }
    // System → Weather may leave it for the host's owners and admins to refund (D268): raised once, nothing sent here
    if (await changeLatePayment(db, { weatherChangeId: pay.weatherChangeId, paidAt: pay.paidAt }) === 'raise') {
      // Held: it counts as nothing on the booking (paymentNet) until a person refunds it
      await db.update(payment).set({ refundHeldAt: new Date() }).where(and(eq(payment.id, pay.id), isNull(payment.refundHeldAt)))
      await raiseAttention({ kind: 'refund_not_started', key: `change_late:${pay.id}`, bookingCode: b!.code, reference: pay.reference, amountPesewas: pay.amountPesewas, detail: 'It paid for a weather change after its deadline, or a change already paid. System → Weather leaves it for the host\'s owners and admins to refund on the booking\'s page.' })
      return null
    }
    if (!await refundWholeOnce(pay, 'late_payment')) return null
    await trace({ action: 'booking.payment_refunded', subject: { type: 'booking', id: b!.code }, outcome: 'pending', facts: { reference: pay.reference, reason: 'late_payment', weatherChange: true } })
    await raiseAttention({ kind: 'payment_refunded', key: `refund:${pay.id}`, bookingCode: b!.code, reference: pay.reference, amountPesewas: pay.amountPesewas, detail: 'It paid for a weather change that had ended (its time ran out or its places went) or was already paid, so it was refunded in full (late_payment).' })
    return { reason: 'late_payment' }
  }
  // An in-stay order's payment (#66, D310): kept only by the order it paid; anything else (paid after its places went, or twice) goes back in full
  if (pay.stayOrderId) {
    if (!await orderPaymentRefund(db, pay)) return null
    if (!await refundWholeOnce(pay, 'late_payment')) return null
    await trace({ action: 'booking.payment_refunded', subject: { type: 'booking', id: b!.code }, outcome: 'pending', facts: { reference: pay.reference, reason: 'late_payment', inStay: true } })
    await raiseAttention({ kind: 'payment_refunded', key: `refund:${pay.id}`, bookingCode: b!.code, reference: pay.reference, amountPesewas: pay.amountPesewas, detail: 'It paid for an in-stay order that had ended (its time ran out and its places went) or was already paid, so it was refunded in full (late_payment).' })
    return { reason: 'late_payment' }
  }
  // The trip's own money: in-stay orders are paid, kept and refunded by themselves (D310)
  const trip = tripMoney(payments, refunds)
  const money = bookingMoney(trip.payments, trip.refunds)
  // A booking on credit: bank transfers recorded by a sys-admin count as received (#583, D254), so a card payment on top goes back
  // …less what a cheaper weather change owes back and nobody has sent yet (#925): that goes by itself
  money.netPesewas += b!.onCreditAt ? await transfersPesewas(db, b!.id) - await changesUnsent(db, b!.id) : 0
  const ended = ['expired', 'cancelled', 'refunded'].includes(b!.status)
  // Cancelled on credit (#632, D287): the booking keeps its charge, and what this payment brought above it goes back, even when that is only part of it
  if (['cancelled', 'refunded'].includes(b!.status) && b!.cancelChargePesewas != null) {
    const charge = b!.cancelChargePesewas
    const reason: RefundReason = charge ? 'overpaid' : 'cancelled'
    const extra = await refundExtraOnce(pay.id, reason, async (tx, now) => bookingMoney(now.payments, now.refunds).netPesewas - bookingMoney(now.payments, now.refunds).refundPendingPesewas + await transfersPesewas(tx, now.bookingId) - charge)
    if (!extra) return null
    await trace({ action: 'booking.payment_refunded', subject: { type: 'booking', id: b!.code }, outcome: 'pending', facts: { reference: pay.reference, reason, cancellationCharge: true } })
    await raiseAttention({ kind: 'payment_refunded', key: `refund:${pay.id}`, bookingCode: b!.code, reference: pay.reference, amountPesewas: extra, detail: `The booking was cancelled and owes ${charge ? 'only its cancellation charge' : 'nothing'}, so ${(extra / 100).toFixed(2)} cedis of this payment was refunded (${reason}).` })
    return { reason }
  }
  // Paid before a cancellation: the cancellation already decided what goes back (D84), so a retry here refunds nothing more
  if (ended && b!.cancelledAt && pay.paidAt && pay.paidAt.getTime() <= b!.cancelledAt.getTime()) return null
  const keep = ended ? 0 : (b!.totalPesewas ?? 0) - b!.inStayPesewas
  // A split booking still running (#101): a payer's second payment for the same share goes back to them, whatever the others owe
  const payer = b!.split && !ended ? (await db.select().from(bookingPayer).where(eq(bookingPayer.id, pay.payerId)).limit(1))[0] : null
  const ownExtra = payer ? overpaidBy(payer, kept(payments, [...refunds, ...await changesOwedBack(db, b!.id)], payer.id)) : 0
  // What it has towards `keep`, as checkout counts it (#918, D391): a goodwill given back earlier never makes a second payment look needed.
  // Ended, or on credit, every refund counts
  const has = ended || b!.onCreditAt ? money.netPesewas - money.refundPendingPesewas : paidForTrip(notGivenBack(payments, refunds), refunds, await changesGaveBack(db, b!.id))
  // A split payer's extra goes back even when it's only part of this payment (their share rose between two checkouts)
  if (payer ? ownExtra <= 0 : has - keep < pay.amountPesewas) return null
  let partial = payer && ownExtra < pay.amountPesewas ? ownExtra : undefined
  const reason: RefundReason = b!.status === 'expired' ? 'late_payment' : ended ? 'cancelled' : 'overpaid'
  if (partial) {
    // Worked out again under the lock: a notice and a check of the same payment at once must not each send this part
    const sent = await refundExtraOnce(pay.id, reason, async (tx, now) => {
      const [fresh] = await tx.select().from(bookingPayer).where(eq(bookingPayer.id, payer!.id)).limit(1)
      return overpaidBy(fresh!, kept(now.payments, [...now.refunds, ...await changesOwedBack(tx, now.bookingId)], payer!.id))
    })
    if (!sent) return null
    partial = sent
  }
  else if (!await refundWholeOnce(pay, reason)) return null
  await trace({ action: 'booking.payment_refunded', subject: { type: 'booking', id: b!.code }, outcome: 'pending', facts: { reference: pay.reference, reason } })
  const why = reason === 'late_payment' ? (b!.split ? 'It was a share paid after the group\'s deadline' : 'It was paid after its hold ran out and its places had gone') : reason === 'overpaid' ? (payer?.number === 1 && b!.organiserRewardPesewas ? 'Enough of the group had paid, so the organiser\'s place is free' : payer ? 'It was a second payment for a share already paid' : 'It was a second payment for a booking already paid') : 'It arrived for a booking that had ended'
  await raiseAttention({ kind: 'payment_refunded', key: `refund:${pay.id}`, bookingCode: b!.code, reference: pay.reference, amountPesewas: partial ?? pay.amountPesewas, detail: `${why}, so ${partial ? `${(partial / 100).toFixed(2)} cedis of it was` : 'it was'} refunded (${reason}).` })
  return { reason }
}

/**
 * Turns a booking's holds into booked places, under the locks on what they
 * touch (`lockSlotsAndKin()`). A hold still live has its place, whatever was
 * sold since (a quote paid for the same night, #274); a run-out one (a late
 * payment) needs the space to be free again, not counting this booking's own
 * holds. All or nothing: if any slot can't take it, nothing changes except
 * that the holds are let go, and the answer is false.
 */
export async function takePlaces(tx: Tx, bookingId: string): Promise<boolean> {
  const holds = (await tx.execute(sql`
    select id, slot_id, quantity, status, (status = 'active' and expires_at > now()) as live
    from hold where booking_id = ${bookingId}::uuid and status in ('active', 'expired')
  `)).rows as Array<{ id: string, slot_id: string, quantity: number, status: string, live: boolean }>
  if (!holds.length) {
    // Its places were let go when an earlier late payment didn't fit: a second one doesn't bring it back without them
    const [gone] = (await tx.execute(sql`select 1 from hold h join booking b on b.id = h.booking_id where b.id = ${bookingId}::uuid and b.status = 'expired' and h.status = 'released' limit 1`)).rows
    // A quote held nothing: its stays take their nights now (#274)
    return !gone && await takeQuotedNights(tx, bookingId)
  }
  await lockSlotsAndKin(tx, [...new Set(holds.map(h => h.slot_id))])
  const fits = await placesFit(tx, holds.filter(h => !h.live).map(h => ({ slotId: h.slot_id, quantity: h.quantity })), { bookingId, heldOnly: true })
  for (const h of holds) {
    const wasActive = h.status === 'active'
    if (fits) {
      await tx.execute(sql`update slot set booked = booked + ${h.quantity}, held = greatest(0, held - ${wasActive ? h.quantity : 0}), updated_at = now() where id = ${h.slot_id}::uuid`)
      await tx.execute(sql`update hold set status = 'converted', updated_at = now() where id = ${h.id}::uuid`)
    }
    else {
      if (wasActive) await tx.execute(sql`update slot set held = greatest(0, held - ${h.quantity}), updated_at = now() where id = ${h.slot_id}::uuid`)
      await tx.execute(sql`update hold set status = 'released', updated_at = now() where id = ${h.id}::uuid`)
    }
  }
  return fits
}

type BookingRow = typeof booking.$inferSelect
export type AdvanceResult = { note: string, code?: string, steps?: BookingStatus[], from?: BookingStatus, late?: boolean }

/**
 * Moves a booking on after a payment was marked paid inside `tx`, which holds
 * the booking's lock: a Paystack charge (`settleCharge()`) or a gift card
 * (#62, D170). Holds become bookings, the partner's clock starts (D80), the
 * booking goes on to paid. While a booking that holds places has less than
 * its deposit in (a gift card paid part of it), nothing moves: its holds
 * stay, and it waits for the rest by Paystack (`nextCharge()` asks for it).
 */
export async function advanceAfterPayment(tx: Tx, was: BookingRow, answerWindow?: PartnerAnswerRules): Promise<AdvanceResult> {
  // Enough of a shared plan's people have paid: the organiser's place comes off before anything asks what is still to pay (#1100, D493)
  const b = await applyOrganiserReward(tx, was)
  // Towards the charge of a cancelled booking on credit (#632, D287): the booking stays cancelled
  if (b.status === 'cancelled' && b.cancelChargePesewas) return { note: 'paid towards the cancellation charge', code: b.code }
  const payments = await tx.select().from(payment).where(eq(payment.bookingId, b.id))
  const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id))
  const money = towardTotal(b, payments, refunds)
  const lines = await tx.select({ status: bookingLine.status }).from(bookingLine).where(eq(bookingLine.bookingId, b.id))
  // A split booking takes its places only when the last share makes the total, and never after it ended (#101, D178).
  // Each payer counts up to their share: someone paying twice never stands in for someone who hasn't paid
  // Shares a weather change made smaller: what it owes back counts as gone (#642)
  const shareRefunds = b.split ? [...refunds, ...await changesOwedBack(tx, b.id)] : refunds
  const splitPayers = b.split ? await tx.select().from(bookingPayer).where(eq(bookingPayer.bookingId, b.id)) : []
  // A booking on credit counts the bank transfers a sys-admin recorded too (#583, D254), and what went or is going back as owed again (#899, D342)
  // Any other counts what checkout counted when it asked (#918, D391)
  // An order from the flat is paid by itself: no part of a share, and in the total by its own amount (#66, #965)
  const shareMoney = tripMoney(payments, shareRefunds)
  const toward = b.split ? paidTowardShares(splitPayers, shareMoney.payments, shareMoney.refunds) + b.inStayPesewas : b.onCreditAt ? await receivedFor(tx, b.id) : paidForTrip(payments, refunds, await changesGaveBack(tx, b.id)) + b.inStayPesewas
  // What a split booking needs before it confirms (#548, D192): every share, or with a deposit split every deposit part
  const splitReady = b.split ? splitDue(b, splitPaysOf(b), splitPayers, shareMoney.payments, shareMoney.refunds).ready : true
  // Past its deadline the split booking has ended, even before the minute sweep marks it (D178): a share then never takes the places
  const [{ past }] = b.split ? (await tx.execute(sql`select (${b.holdExpiresAt?.toISOString() ?? null}::timestamptz <= now()) as past`)).rows as Array<{ past: boolean }> : [{ past: false }]
  // A split quote (#534, D221) is collected the same way, before its own deadline
  const collecting = b.status === 'awaiting_payment' || b.status === 'quoted'
  const splitEnded = !!b.split && (b.status === 'expired' || (collecting && !!past))
  const splitWaiting = !!b.split && (splitEnded || (collecting ? !splitReady : toward < (b.totalPesewas ?? 0)))
  const takingPlaces = !splitWaiting && (b.status === 'awaiting_payment' || b.status === 'quoted' || b.status === 'expired')
  // Part of a deposit (a gift card that didn't cover it): keep the holds, wait for the rest (#62), as checkout counts it (#918). Expired, net of refunds, so a
  // late payment after the card's part went back onto the card doesn't revive an expired booking short of its deposit
  if (takingPlaces && b.depositPesewas != null && (b.status === 'expired' ? money.netPesewas : toward) < b.depositPesewas) return { note: 'part of the deposit paid; waiting for the rest', code: b.code }
  // A late payment on an expired booking with an offer code: its use went back when the hold ran out,
  // so it only comes back to life if the code still has one free (#275, D100); otherwise it is refunded like a lost place
  // An affiliate link's money off has no uses to count (#62, D171)
  // Nor does a hold that has run out and isn't swept yet: its use already went back (#65)
  const [{ over }] = (await tx.execute(sql`select coalesce(${b.holdExpiresAt?.toISOString() ?? null}::timestamptz <= now(), false) as over`)).rows as Array<{ over: boolean }>
  const codeFree = (b.status === 'expired' || (b.status === 'awaiting_payment' && over)) && b.promoCode && b.codeTerms?.kind !== 'affiliate' ? await promoStillFree(tx, b.promoCode, b.id) : true
  const placesTaken = takingPlaces ? codeFree && await takePlaces(tx, b.id) : true
  const outcome = outcomeOfCharge(splitEnded ? 'expired' : b.status, { placesTaken, anyRequested: lines.some(l => l.status === 'requested'), paidPesewas: toward, totalPesewas: b.totalPesewas, split: !!b.split, splitReady })

  if (outcome.kind === 'refund') {
    // Its places are gone, so the booking has ended even if the sweep hasn't reached it yet
    if (outcome.reason === 'late_payment' && b.status !== 'expired') {
      await tx.update(booking).set({ status: 'expired' }).where(eq(booking.id, b.id))
      return { note: 'refunding: late_payment', code: b.code, steps: ['expired'] as BookingStatus[], from: b.status as BookingStatus, late: true }
    }
    return { note: `refunding: ${outcome.reason}`, code: b.code }
  }
  if (takingPlaces) {
    await tx.update(bookingLine).set({ status: 'accepted' }).where(sql`${bookingLine.bookingId} = ${b.id} and ${bookingLine.status} in ('held', 'quoted')`)
  }
  if (outcome.status !== b.status) await tx.update(booking).set({ status: outcome.status }).where(eq(booking.id, b.id))
  // The partner's clock starts when the money is in (D8, D80): their answer is due by the host's window, or their own hours (#658, #677; stored, so the ask keeps it)
  if (outcome.status === 'awaiting_partner') {
    await startPartnerClocks(tx, b, new Date(), answerWindow ?? await rulesNow(PARTNER_ANSWER_RULES, b.organizationId))
  }
  return { note: outcome.steps.length ? `booking ${outcome.status}` : `payment added; booking stays ${b.status}`, steps: outcome.steps, from: b.status as BookingStatus, code: b.code, late: b.status === 'expired' }
}

/**
 * A refund notice (#37, #777, D341): finds the refund it is about and settles
 * it. By Paystack's id; by our own reference, which `sendRefund()` puts on
 * each refund; or, since the documented notice has no id and may have no
 * reference, by its payment and amount (`matchRefund()`). What isn't sure is
 * raised for a person and changes nothing. A gift card sent back to its
 * buyer is found the same ways (`settleBuyerRefund()`).
 */
export async function settleRefund(notice: { id: string, data: PaymentEventData, reference: string | null, amountPesewas: number | null }, status: 'processed' | 'failed'): Promise<string> {
  const db = getAdminDB()
  const paystackRefundId = Number(notice.data.id) || null
  // Said in the note, so System → Payments, card 5, shows what Paystack really sends
  const noId = paystackRefundId ? '' : '; the notice had no id'
  if (paystackRefundId) {
    const [r] = await db.select({ id: paymentRefund.id }).from(paymentRefund).where(eq(paymentRefund.paystackRefundId, paystackRefundId)).limit(1)
    if (r) return `${await settleRefundRow(r.id, status, { paystackRefundId })} (by Paystack's id)`
  }
  // Tried again after a stop: the refund it settled before, whatever else has come in since
  if (notice.data.refundId) return settleRefundRow(notice.data.refundId, status)
  const ours = [notice.data.refundReference, notice.data.reference].find(isOwnRefundReference) ?? null
  if (ours) {
    const [r] = await db.select({ id: paymentRefund.id, paystackRefundId: paymentRefund.paystackRefundId }).from(paymentRefund).where(eq(paymentRefund.id, ours)).limit(1)
    if (r) return `${await settleRefundRow(r.id, status, { paystackRefundId: r.paystackRefundId ?? undefined })} (by our own reference${noId})`
  }
  const card = await settleBuyerRefund({ paystackRefundId, ours, reference: notice.reference, amountPesewas: notice.amountPesewas }, status)
  if (card !== 'not ours' || !notice.reference) return card

  // Two notices at once can pick the same refund: the second looks again once the first has settled it
  for (let i = 0; i < 5; i++) {
    // By what Paystack was asked for, so with what was added to a small one (#981)
    const rows = await db.select({ id: paymentRefund.id, amountPesewas: sql<number>`(${paymentRefund.amountPesewas} + ${paymentRefund.roundedUpPesewas})::int`, status: paymentRefund.status, paystackRefundId: paymentRefund.paystackRefundId, code: booking.code }).from(paymentRefund)
      .innerJoin(payment, eq(payment.id, paymentRefund.paymentId)).innerJoin(booking, eq(booking.id, paymentRefund.bookingId))
      .where(eq(payment.reference, notice.reference)).orderBy(paymentRefund.createdAt, paymentRefund.id)
    const m = matchRefund({ status, paystackRefundId, amountPesewas: notice.amountPesewas }, rows)
    if (m.kind === 'none') return 'not ours'
    if (m.kind === 'done') return 'already settled'
    const row = rows.find(r => r.id === m.refundId)!
    if (m.kind === 'settle') {
      const note = await settleRefundRow(row.id, status, { paystackRefundId: row.paystackRefundId ?? undefined, onlyPending: true, noticeId: notice.id })
      if (note !== 'already settled') return `${note} (by its payment and amount${noId})`
      continue
    }
    const said = `Paystack says a refund on this payment ${status === 'failed' ? 'failed' : 'was paid back'}`
    const about = { bookingCode: row.code, reference: notice.reference, amountPesewas: row.amountPesewas }
    if (m.why === 'unanswered') {
      await raiseAttention({ kind: 'refund_failed', key: `refund_failed_unclear:${paystackRefundId ?? row.id}`, ...about, detail: `${said}, and an earlier one got no clear answer, so it is probably that one: the guest may not have this money. The booking still counts it as on its way.` })
      return 'a refund with no clear answer may have failed; raised'
    }
    await raiseAttention({ kind: 'notice_mismatch', key: `refund_unmatched:${row.id}:${status}:${m.why}`, ...about, detail: m.why === 'repeat'
      ? `${said}, but not which one: one of the same amount already is, so this is either that news again or the one still on its way. Look for both in Paystack. The booking still counts this one as on its way.`
      : `${said}, for ${notice.amountPesewas == null ? 'an amount that can\'t be read' : `${(notice.amountPesewas / 100).toFixed(2)} cedis`}, but the one on its way is for ${(row.amountPesewas / 100).toFixed(2)}. Look for it in Paystack. The booking still counts it as on its way.` })
    return `a refund on this payment can't be told apart (${m.why}); raised`
  }
  throw new Error('A refund kept changing while its notice was read')
}

/** Whether a code has a use left for this booking, counted under a lock on the code's row (#275, D100) */
async function promoStillFree(tx: Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0], code: string, bookingId: string) {
  const [row] = (await tx.execute(sql`select max_uses, kind, active, founding from promo_code where code = ${code} for update`)).rows as Array<{ max_uses: number, kind: string, active: boolean, founding: boolean }>
  // A friend's referral code has no use limit (#62, D171): it still applies while it is on
  if (row?.kind === 'referral') return row.active
  // A founding invitation (#65): still unused, and a stay left under the terms this booking was made with
  if (row?.founding) {
    await lockFounding(tx)
    const [b] = (await tx.execute(sql`select (code_terms->>'maxStays')::int as max from booking where id = ${bookingId}::uuid`)).rows as Array<{ max: number }>
    return await promoUses(tx, code, bookingId) === 0 && await foundingStays(tx, bookingId) < (b?.max ?? 0)
  }
  return !!row && await promoUses(tx, code, bookingId) < row.max_uses
}
