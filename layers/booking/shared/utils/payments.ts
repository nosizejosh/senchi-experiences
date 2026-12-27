import { FIRST_PAYMENT } from './guestBooking'
import { sentPesewas } from './refundRules'
/**
 * Money on a booking, per payment (#104, D31 groundwork). Pure and
 * unit-tested (tests/unit/booking/payments.test.ts). A booking holds several
 * payments, each naming its payer and its own Paystack reference; totals
 * and refunds are worked out per payment, then summed. Phase 0 still has one
 * payer (the organiser), so `nextCharge` asks for the deposit, then the
 * balance; with payer shares (Phase 1) each payer is asked for their share.
 */

export interface PaymentRow {
  id: string
  payerId: string
  amountPesewas: number
  status: 'initialized' | 'success' | 'failed' | 'abandoned' | 'mismatch' | string
  /** Owed back in full and left for a person to refund (D268): counts as nothing until it is refunded */
  refundHeldAt?: Date | string | null
  /** Paid for an in-stay order (#66, D310): never part of what the trip owes */
  stayOrderId?: string | null
}

export interface RefundRow {
  paymentId: string
  /** What was owed: every sum of what is kept or still to pay counts this */
  amountPesewas: number
  /** Added so Paystack would take it (#981, D390): gone from the payment, owed by nobody */
  roundedUpPesewas?: number | null
  status: 'pending' | 'processed' | 'failed' | string
  /** Why it was made (admin, late_payment, partner_declined, cancelled, overpaid); `late_payment` and `overpaid` matter to `ownedPayments` (#655, #690) */
  reason?: string
  /** A weather change lowered the payer's share by this much (#642, D288): see `ownedAmounts` */
  weatherChangeId?: string | null
  /** Made by hand for a cheaper day (#1062, D395): how much of it has come off the price so far; null for a goodwill and any other */
  priceOffPesewas?: number | null
  /** …and the trip's price it comes off below */
  priceOffFromPesewas?: number | null
}

/**
 * Paystack reference for a payer's attempt: `<code>-<attempt>` for the
 * organiser (payer 1, as in the TRD), `<code>-P<n>-<attempt>` for others (D31).
 */
export function paymentReference(code: string, payerNumber: number, attempt: number): string {
  if (!Number.isInteger(attempt) || attempt < 1) throw new Error('attempt must be a whole number from 1')
  if (!Number.isInteger(payerNumber) || payerNumber < 1) throw new Error('payer must be a whole number from 1')
  return payerNumber === 1 ? `${code}-${attempt}` : `${code}-P${payerNumber}-${attempt}`
}

/** The booking code, payer and attempt in a reference; null for anything else (a console test, `TEST-…`) */
export function parseReference(ref: string): { code: string, payer: number, attempt: number } | null {
  const m = /^([A-Z]{2,6}-[A-HJ-NP-Z2-9]{6})(?:-P(\d{1,3}))?-(\d{1,4})$/.exec(ref)
  if (!m) return null
  const payer = m[2] ? Number(m[2]) : 1
  if (payer < 1 || (m[2] && payer === 1)) return null
  return { code: m[1]!, payer, attempt: Number(m[3]) }
}

/**
 * What a payment still has after its refunds: processed ones are gone,
 * pending ones are spoken for. A payment held for a person to refund (D268)
 * has nothing: it isn't the booking's, and only its own refund may take it.
 */
export function paymentNet(p: PaymentRow, refunds: RefundRow[]) {
  const mine = refunds.filter(r => r.paymentId === p.id)
  const refunded = mine.filter(r => r.status === 'processed').reduce((n, r) => n + r.amountPesewas, 0)
  const pending = mine.filter(r => r.status === 'pending').reduce((n, r) => n + r.amountPesewas, 0)
  const paid = p.status === 'success' && !p.refundHeldAt ? p.amountPesewas : 0
  const gone = mine.filter(r => r.status === 'processed' || r.status === 'pending').reduce((n, r) => n + sentPesewas(r), 0)
  return { paid, refunded, pending, net: paid - refunded, refundable: Math.max(0, paid - gone), /** On its way to the payer, and what they got back, each with what was added to a small refund (#981) */ onItsWay: mine.filter(r => r.status === 'pending').reduce((n, r) => n + sentPesewas(r), 0), sentBack: mine.filter(r => r.status === 'processed').reduce((n, r) => n + sentPesewas(r), 0) }
}

/** The booking's money: what came in, what went back, what's kept */
export function bookingMoney(payments: PaymentRow[], refunds: RefundRow[]) {
  const per = payments.map(p => paymentNet(p, refunds))
  const paid = per.reduce((n, x) => n + x.paid, 0)
  const refunded = per.reduce((n, x) => n + x.refunded, 0)
  const pending = per.reduce((n, x) => n + x.pending, 0)
  return { paidPesewas: paid, refundedPesewas: refunded, refundPendingPesewas: pending, netPesewas: paid - refunded }
}

/**
 * The trip's own payments and refunds, without in-stay orders' (#66, D310).
 * What the trip owes is compared with `total − in-stay`: an order's money
 * never pays a balance, and what the host still owes back for one is never
 * taken for an overpaid trip.
 */
export function tripMoney<P extends { id: string, stayOrderId?: string | null }, R extends { paymentId: string }>(payments: P[], refunds: R[]): { payments: P[], refunds: R[] } {
  const orders = new Set(payments.filter(p => p.stayOrderId).map(p => p.id))
  return { payments: payments.filter(p => !orders.has(p.id)), refunds: refunds.filter(r => !orders.has(r.paymentId)) }
}
/**
 * What counts toward a booking's whole total: the trip's own money, and the
 * in-stay orders on it, each paid by itself (#793, D366). An order that came
 * off counts for nothing from that moment, its refund sent or not, so its
 * money never hides, or pays, what the trip still owes.
 */
export function towardTotal(b: { inStayPesewas?: number | null }, payments: Parameters<typeof bookingMoney>[0], refunds: RefundRow[]) {
  const trip = tripMoney(payments, refunds)
  const m = bookingMoney(trip.payments, trip.refunds)
  return { paidPesewas: m.paidPesewas + (b.inStayPesewas ?? 0), netPesewas: m.netPesewas + (b.inStayPesewas ?? 0) }
}
/** A booking's total without its in-stay orders */
export const tripTotal = (b: { totalPesewas: number | null, inStayPesewas?: number | null }) => b.totalPesewas == null ? null : b.totalPesewas - (b.inStayPesewas ?? 0)

export interface PayerShare {
  id: string
  number: number
  sharePesewas: number | null
}

/** Refund reasons for money that never belonged to the booking (D279) */
export const NEVER_OWNED = new Set(['late_payment', 'overpaid'])

/**
 * The payments that count toward what a booking or a share has paid (D279,
 * D283): not one held for a person to refund (D268), nor one refunded in full
 * (sent, or on its way) for a reason in NEVER_OWNED. `nextCharge()`
 * starts from these; a split booking from `ownedAmounts()`.
 */
export function ownedPayments<T extends { id: string, amountPesewas: number, refundHeldAt?: Date | string | null }>(payments: T[], refunds: RefundRow[]): T[] {
  const sentBack = (p: T) => refunds.filter(r => r.paymentId === p.id && neverOwned(r)).reduce((n, r) => n + r.amountPesewas, 0) >= p.amountPesewas
  return payments.filter(p => !p.refundHeldAt && !sentBack(p))
}

/**
 * The same for a split booking (#690, D283), each payment less what went back
 * of it for such a reason: there a payer's extra goes back even when it is
 * only part of a payment (their share rose between two checkouts, D178), and
 * that part was never their share's. A weather change that lowered their share
 * takes its refund off too, sent or not (#642, D288): the share it paid is gone.
 * So does what came off the price of a refund made for a cheaper day (#1062).
 */
export function ownedAmounts<T extends { id: string, amountPesewas: number, refundHeldAt?: Date | string | null }>(payments: T[], refunds: RefundRow[]): T[] {
  const back = (p: T) => refunds.filter(r => r.paymentId === p.id).reduce((n, r) => n + (neverOwned(r) || r.weatherChangeId ? r.amountPesewas : offThePrice(r)), 0)
  return payments.filter(p => !p.refundHeldAt).map(p => ({ ...p, amountPesewas: Math.max(0, p.amountPesewas - back(p)) })).filter(p => p.amountPesewas > 0)
}

/** A refund (sent, or on its way) of money that never belonged to the booking */
export const neverOwned = (r: RefundRow) => NEVER_OWNED.has(r.reason ?? '') && (r.status === 'processed' || r.status === 'pending')

/** What has come off the price of a refund made for a cheaper day (#1062, D395): no longer part of what was paid. Nothing while Paystack has refused it: that money never went */
const offThePrice = (r: RefundRow) => r.status === 'processed' || r.status === 'pending' ? r.priceOffPesewas ?? 0 : 0

/** The price a new refund for a cheaper day comes off below (#1062): what the trip costs now, less what earlier ones still wait to take */
export const priceOffFrom = (tripPesewas: number, earlier: RefundRow[]) =>
  Math.max(0, tripPesewas - earlier.filter(r => r.priceOffPesewas != null && r.status !== 'failed').reduce((n, r) => n + r.amountPesewas - r.priceOffPesewas!, 0))

/**
 * A booking moves from a trip price to a lower one (#1062, D395): what refunds
 * made for that now have off the price, the oldest first. Each comes off only
 * below the price it was made at, so a wrong date put right takes nothing, and
 * together never more than the price fell: a guest is never asked for more
 * than before the move.
 */
export function takeOffPrice<R extends RefundRow & { id: string }>(refunds: R[], wasPesewas: number, nowPesewas: number): { id: string, paymentId: string, priceOffPesewas: number, tookPesewas: number }[] {
  let fall = Math.max(0, wasPesewas - nowPesewas)
  return refunds.filter(r => r.priceOffPesewas != null && r.status !== 'failed').flatMap((r) => {
    const off = r.priceOffPesewas!
    const tookPesewas = Math.max(0, Math.min(fall, r.amountPesewas - off, (r.priceOffFromPesewas ?? 0) - off - nowPesewas))
    fall -= tookPesewas
    return tookPesewas > 0 ? [{ id: r.id, paymentId: r.paymentId, priceOffPesewas: off + tookPesewas, tookPesewas }] : []
  })
}

/** Payments not given back whole, whatever the reason: one that has is nobody's to send back again (#997) */
export const notGivenBack = <T extends { id: string, amountPesewas: number }>(payments: T[], refunds: RefundRow[]): T[] =>
  payments.filter(p => refunds.filter(r => r.paymentId === p.id && r.status !== 'failed').reduce((n, r) => n + r.amountPesewas, 0) < p.amountPesewas)

/**
 * What was paid for the trip itself, as checkout counts it (#918, D391):
 * before refunds, so a goodwill isn't asked for again, and without money that
 * was never the booking's (`ownedPayments()`), in-stay orders', and what
 * cheaper weather changes gave back, sent or not (`changesBackPesewas`): that
 * came off the price, so a later rise in it is owed in full. So did what a
 * refund made for a cheaper day took off (#1062, D395).
 */
export function paidForTrip(payments: PaymentRow[], refunds: RefundRow[], changesBackPesewas = 0): number {
  const trip = tripMoney(payments, refunds)
  const owned = ownedPayments(trip.payments, trip.refunds).filter(p => p.status === 'success')
  const paid = owned.reduce((n, p) => n + p.amountPesewas, 0) - trip.refunds.filter(r => owned.some(p => p.id === r.paymentId)).reduce((n, r) => n + offThePrice(r), 0)
  return Math.max(0, paid - changesBackPesewas)
}

/**
 * What to charge next, and why. One payer with no share: the deposit first
 * (or the whole total when the deposit is the total), then the balance. A
 * payer with a share: what's left of their share. Nothing when it's paid.
 * Pass the booking's status: a confirmed booking is asked only for its balance.
 * Refunds don't reopen a charge: a refunded booking isn't paid again. One exception (#655): a payment that never belonged to the
 * booking, refunded in full as `late_payment` (a weather change's payment that bought nothing, D261, D71) or `overpaid` (a
 * second payment for what was already paid), counts as nothing,
 * as one still held for a person to refund does (D268), so it never lowers what the guest is asked for. Pass the booking's refunds for it.
 * What cheaper weather changes gave back is off what was paid too (`paidForTrip()`, #918): pass it.
 */
export function nextCharge(
  booking: { totalPesewas: number | null, inStayPesewas?: number | null, depositPesewas: number | null, status: string },
  payer: PayerShare,
  allPayments: PaymentRow[],
  allRefunds: RefundRow[] = [],
  changesBackPesewas = 0
): { amountPesewas: number, purpose: 'deposit' | 'balance' | 'full' | 'share' } | null {
  const b = { ...booking, totalPesewas: tripTotal(booking) }
  const { payments, refunds } = tripMoney(allPayments, allRefunds)
  if (b.totalPesewas == null || b.depositPesewas == null) return null
  if (payer.sharePesewas != null) {
    const left = payer.sharePesewas - ownedPayments(payments, refunds).filter(p => p.status === 'success' && p.payerId === payer.id).reduce((n, p) => n + p.amountPesewas, 0)
    return left > 0 ? { amountPesewas: left, purpose: 'share' } : null
  }
  const paid = paidForTrip(allPayments, allRefunds, changesBackPesewas)
  if (paid >= b.totalPesewas) return null
  // A confirmed booking whose deposit all went back for a cheaper day (#1062) owes its balance, as its page says
  if (paid === 0 && FIRST_PAYMENT.has(b.status)) return b.depositPesewas >= b.totalPesewas ? { amountPesewas: b.totalPesewas, purpose: 'full' } : { amountPesewas: b.depositPesewas, purpose: 'deposit' }
  // A gift card paid part of the deposit (#62, D170): the rest of the deposit, not the whole balance.
  // Only on a first payment (the same statuses the booking page uses, FIRST_PAYMENT): once it is confirmed, the deposit has done its job, and a move to a dearer
  // day (which recomputes the deposit from the new total) asks for the balance, never a top-up (#567)
  if (paid < b.depositPesewas && FIRST_PAYMENT.has(b.status)) return b.depositPesewas >= b.totalPesewas ? { amountPesewas: b.totalPesewas - paid, purpose: 'full' } : { amountPesewas: b.depositPesewas - paid, purpose: 'deposit' }
  return { amountPesewas: b.totalPesewas - paid, purpose: 'balance' }
}

/** The next attempt number for a payer: one more than any so far */
export const nextAttempt = (payerId: string, payments: Array<{ payerId: string, attempt: number }>) =>
  1 + payments.filter(p => p.payerId === payerId).reduce((n, p) => Math.max(n, p.attempt), 0)

/**
 * Who Paystack sends the receipt to (#36): the payer's email, or, when they
 * gave only a phone number, the site's contact address plus-tagged with the
 * booking code (TRD Payments step 1: "a generated placeholder"); Paystack
 * needs an email. Null when there is neither.
 */
export function receiptEmail(payerEmail: string | null, contactEmail: string | undefined, code: string): string | null {
  if (payerEmail) return payerEmail
  const m = /^([^@+\s]+)(?:\+[^@\s]*)?@([^@\s]+)$/.exec(contactEmail ?? '')
  return m ? `${m[1]}+${code.toLowerCase()}@${m[2]}` : null
}

/** A path on this site to come back to after paying; anything else is refused (no open redirects) */
export const isSafeReturn = (p: string) => /^\/(?!\/)[\w\-./?=&%~+]{0,300}$/.test(p) && !p.includes('\\')
