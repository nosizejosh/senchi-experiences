/**
 * Cancelling a booking at the guest's request (#323, D84). Pure, so the
 * preview staff see and the cancellation itself use the same sums.
 */
import { cancellationRefund, daysBefore as daysBetween, LAUNCH_TERMS, type RefundTier } from '../../../catalogue/shared/utils/cancellation'
import { refundByPayer } from './split'

/** guest: they asked, their terms apply. full_refund: a partner or the weather stopped the day (PRD: a full refund) */
export type CancelWhy = 'guest' | 'full_refund'

/** Statuses a booking can still be cancelled from */
export const CANCELLABLE = new Set(['requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid'])

/**
 * Terms apply once the money is in: a confirmed booking, or one paid and
 * waiting for a partner. Before that nothing was taken. A stop whose partner
 * hasn't said yes (still `requested`) keeps nothing: no partner has committed
 * to it.
 */
const TERMS_APPLY = new Set(['awaiting_partner', 'confirmed', 'balance_due', 'paid'])
const UNCOMMITTED = new Set(['requested', 'to_price', 'declined', 'cancelled'])

export interface CancelLine { amountPesewas: number | null, status: string, refundTiers: RefundTier[] | null, /** Ordered in the flat (#66): paid at its own price, so an offer code never took anything off it */ inStay?: boolean }
/** `payerId` names who paid it: with several payers (split payment, #101) each gets back their own part */
export interface CancelPayment { id: string, reference: string, paidAt: Date | string | null, /** The most that can still go back */ refundable: number, /** What it still counts for: more than `refundable` once a small refund of it was rounded up (#981, D390), so the terms never take that back from the guest. `refundable` by default */ countsPesewas?: number, payerId?: string }

export interface CancelPlan {
  /** Whole days from today to the trip's first day */
  daysBefore: number
  /** Whether the cancellation terms were applied (false: everything paid goes back) */
  termsApply: boolean
  keptPesewas: number
  refundPesewas: number
  /** What the terms keep whatever was paid: on credit, the charge the company owes (#632, D287) */
  termsKeepPesewas: number
  /** The refund split over the payments, newest first, each up to what it still has */
  perPayment: Array<{ id: string, reference: string, amountPesewas: number }>
}

/** The booking runs on its partners' own terms and a stop has none on file: staff must set them before a guest cancellation */
export class CancelTermsMissing extends Error {
  constructor() { super('This booking runs on each partner\'s own terms, and a stop has none on file. Add them to the product, or cancel with a full refund.') }
}

/** Today's date in Ghana (GMT, no daylight saving) */
export const ghanaToday = (now = new Date()) => now.toISOString().slice(0, 10)

/**
 * What cancelling refunds and from which payments. A guest's cancellation
 * on a confirmed booking keeps, line by line, what each line's own terms
 * (or the booking's policy) keep, and refunds what was paid above that
 * (`cancellationRefund()`, D75). Before anything was paid, or for a full
 * refund, everything still refundable goes back. Stops a partner hasn't
 * confirmed, and ones already declined or cancelled, keep nothing.
 */
export function planCancel(o: { why: CancelWhy, status: string, tripDate: string, today: string, policy: RefundTier[] | null | undefined, /** The launch terms the booking was made under (#659); null for one made before: the terms as built */ launchTerms?: RefundTier[] | null, usesPartnerTerms?: boolean, lines: CancelLine[], payments: CancelPayment[], /** The trip's total, without in-stay orders */ totalPesewas?: number | null, /** The part of that total ordered in the flat on a company's credit (#723) */ ordersPesewas?: number, discountPesewas?: number, /** Kept already by stops swapped out for the weather (#590, D261): their terms were applied on the day of the swap, and their partners are paid it */ keptAlreadyPesewas?: number }): CancelPlan {
  const paid = o.payments.reduce((n, p) => n + Math.max(0, p.countsPesewas ?? p.refundable), 0)
  const room = o.payments.reduce((n, p) => n + Math.max(0, p.refundable), 0)
  const days = daysBetween(o.tripDate, o.today)
  const termsApply = o.why === 'guest' && TERMS_APPLY.has(o.status)
  const standing = o.lines.filter(l => !UNCOMMITTED.has(l.status))
  // A policy that runs on each partner's own terms has no scale of its own: a stop without its own terms can't be priced (D84)
  if (termsApply && !o.policy?.length && o.usesPartnerTerms && standing.some(l => l.amountPesewas && !l.refundTiers?.length)) {
    throw new CancelTermsMissing()
  }
  // `keptPesewas` is the whole of what the terms keep; it is cut to what was paid below
  const { keptPesewas, refundPesewas: owed } = termsApply
    ? cancellationRefund({
        daysBefore: days,
        paidPesewas: paid,
        // An offer code's discount (#275, D100) shrinks every stop alike, so the terms apply to what the guest paid
        lines: standing.map(l => ({ amountPesewas: l.inStay ? l.amountPesewas : discounted(l.amountPesewas, o.totalPesewas == null ? null : o.totalPesewas - Math.max(0, o.ordersPesewas ?? 0), o.discountPesewas), terms: l.refundTiers })),
        // No policy scale: the launch terms the booking was made under (#659), the default every occasion is sold under (D9)
        policy: o.policy?.length ? o.policy : o.launchTerms?.length ? o.launchTerms : LAUNCH_TERMS
      })
    : { keptPesewas: 0, refundPesewas: paid }
  const refundPesewas = Math.min(owed, room)
  // A stop swapped out for the weather already kept its share: a guest's cancellation never gives that back (it's on the partner's payout list)
  const already = termsApply ? Math.max(0, o.keptAlreadyPesewas ?? 0) : 0
  const termsKeepPesewas = Math.min(keptPesewas + already, Math.max(o.totalPesewas ?? 0, 0) + already)
  if (already > 0) return { daysBefore: days, termsApply, termsKeepPesewas, keptPesewas: Math.min(keptPesewas + already, paid), refundPesewas: Math.min(Math.max(0, owed - already), room), perPayment: splitRefund(Math.min(Math.max(0, owed - already), room), o.payments) }
  return { daysBefore: days, termsApply, termsKeepPesewas, keptPesewas: Math.min(keptPesewas, paid), refundPesewas, perPayment: splitRefund(refundPesewas, o.payments) }
}

/** A line's share of what was paid after an offer code: its amount × total ÷ (total + discount), rounded down */
function discounted(amount: number | null, total: number | null | undefined, discount: number | undefined) {
  if (amount == null || !discount || total == null || total + discount <= 0) return amount
  return Math.floor(amount * total / (total + discount))
}

/**
 * Spreads a refund over payments, newest first, each up to what it still
 * has, so at most one is refunded in part. With several payers (split
 * payment, #101, D179) the refund is first shared over the payers in
 * proportion to what each still has to refund (`refundByPayer()`), then
 * spread over each payer's own payments the same way. Payers come in the order
 * they first paid. The order the payments are given in changes nothing: the
 * database promises none, and with it would go who gets an odd pesewa and whose
 * refund is asked for first (#1310).
 */
export function splitRefund(amount: number, given: CancelPayment[]): CancelPlan['perPayment'] {
  const payments = [...given].sort(byPaid)
  const payers = [...new Set(payments.map(p => p.payerId ?? ''))]
  if (payers.length > 1) {
    const byPayer = refundByPayer(amount, payers.map(id => ({ payerId: id, refundable: payments.filter(p => (p.payerId ?? '') === id).reduce((n, p) => n + Math.max(0, p.refundable), 0) })))
    return payers.flatMap(id => newestFirst(byPayer.get(id) ?? 0, payments.filter(p => (p.payerId ?? '') === id)))
  }
  return newestFirst(amount, payments)
}

const paidTime = (p: CancelPayment) => p.paidAt ? new Date(p.paidAt).getTime() : 0
/** Oldest first; two paid in the same moment by their ids */
const byPaid = (a: CancelPayment, b: CancelPayment) => paidTime(a) - paidTime(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

function newestFirst(amount: number, payments: CancelPayment[]): CancelPlan['perPayment'] {
  const out: CancelPlan['perPayment'] = []
  let left = amount
  for (const p of [...payments].sort((a, b) => byPaid(b, a))) {
    if (left <= 0) break
    const take = Math.min(left, Math.max(0, p.refundable))
    if (take > 0) out.push({ id: p.id, reference: p.reference, amountPesewas: take })
    left -= take
  }
  return out
}
