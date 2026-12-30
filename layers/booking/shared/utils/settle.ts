/**
 * Where a booking goes when money arrives (#37, TRD booking states). Pure
 * and unit-tested (tests/unit/booking/settle.test.ts); `settleCharge()`
 * calls it inside the transaction that locked the booking.
 */
import type { BookingStatus } from '../../../../server/database/schema/booking'

export type ChargeOutcome =
  /** Move to `status`, passing through `steps` (each audited) */
  | { kind: 'advance', status: BookingStatus, steps: BookingStatus[] }
  /** The booking can't take this money: give it back in full */
  | { kind: 'refund', reason: 'late_payment' | 'overpaid' | 'cancelled' }

/**
 * - Awaiting payment, a quote being paid (#39), or expired (a late payment
 *   whose places were taken again): to `awaiting_partner` if a line still needs the partner's yes,
 *   otherwise `confirmed`, and on to `paid` when the whole total is in.
 * - Confirmed or balance due: to `paid` once the whole total is in.
 * - Awaiting the partner: stays there; the money is kept.
 * - Split payment (#101, D178): a share on a booking awaiting payment keeps
 *   it waiting, places held, until the whole total is in; then as above.
 *   A share for a split booking that ended (expired) goes back: the group
 *   didn't pay in full by the deadline.
 * - Paid or completed: this is a second payment for the same thing, so it
 *   goes back (`overpaid`). Cancelled or refunded: it goes back (`cancelled`).
 * `placesTaken` says whether the holds were (re)taken; false on a late
 * payment whose places went to someone else.
 */
export function outcomeOfCharge(
  current: BookingStatus,
  o: { placesTaken: boolean, anyRequested: boolean, paidPesewas: number, totalPesewas: number | null, split?: boolean, splitReady?: boolean }
): ChargeOutcome {
  const full = o.totalPesewas != null && o.paidPesewas >= o.totalPesewas
  // Split payment (#101, D178): the booking waits, places held, until what it needs is in (every share, or with a deposit split every deposit part, #548); one that ended keeps nothing
  if (o.split && current === 'expired') return { kind: 'refund', reason: 'late_payment' }
  // A split quote (#534, D221) waits as a quote the same way
  if (o.split && (current === 'awaiting_payment' || current === 'quoted') && !(o.splitReady ?? full)) return { kind: 'advance', status: current, steps: [] }
  switch (current) {
    case 'awaiting_payment':
    case 'quoted':
    case 'expired': {
      if (!o.placesTaken) return { kind: 'refund', reason: 'late_payment' }
      if (o.anyRequested) return { kind: 'advance', status: 'awaiting_partner', steps: ['awaiting_partner'] }
      return full ? { kind: 'advance', status: 'paid', steps: ['confirmed', 'paid'] } : { kind: 'advance', status: 'confirmed', steps: ['confirmed'] }
    }
    case 'confirmed':
    case 'balance_due':
      return full ? { kind: 'advance', status: 'paid', steps: ['paid'] } : { kind: 'advance', status: current, steps: [] }
    case 'awaiting_partner':
      return { kind: 'advance', status: 'awaiting_partner', steps: [] }
    case 'paid':
    case 'completed':
      return { kind: 'refund', reason: 'overpaid' }
    default:
      return { kind: 'refund', reason: 'cancelled' }
  }
}

/**
 * After a refund is processed: a booking that ended (expired or cancelled)
 * with nothing kept is `refunded`. Anything else keeps its status, as does
 * one on credit with a cancellation charge or a company's bank transfers
 * still held (`stillHeld`, #632, D287): Paystack's money went back, not all of it.
 */
export function statusAfterRefund(current: BookingStatus, money: { paidPesewas: number, netPesewas: number, refundPendingPesewas: number }, stillHeld = false): BookingStatus {
  if (stillHeld) return current
  if ((current === 'expired' || current === 'cancelled') && money.paidPesewas > 0 && money.netPesewas <= 0 && money.refundPendingPesewas === 0) return 'refunded'
  return current
}

/** Only these Paystack notices are stored (TRD Payments step 3) */
export const PAYSTACK_EVENTS = ['charge.success', 'refund.processed', 'refund.failed', 'transfer.success', 'transfer.failed', 'transfer.reversed', 'charge.dispute.create'] as const

/**
 * The parts of a notice we keep: ids, references, amounts and statuses. The
 * customer's email, phone, name and card never get past here (D23, D27).
 * `key` is what makes a repeat a repeat. A refund notice may have no id
 * (#777, D341): then it is our own reference on the refund, or null when the
 * notice has neither, since a second refund of the same amount looks the same.
 */
export function noticeData(event: string, data: Record<string, unknown>) {
  const tx = (data.transaction ?? null) as { id?: number, reference?: string } | number | null
  const str = (v: unknown) => (typeof v === 'string' && v.length <= 120 ? v : null)
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  // Paystack's documented refund notice gives its amount as text, "10000" (#777)
  const amount = (v: unknown) => (typeof v === 'string' && /^\d{1,10}$/.test(v) ? Number(v) : num(v))
  const refund = event.startsWith('refund.')
  // A chargeback (#1126, D478) names its payment as a refund does. With it come the guest's email, phone and card, which stay out as ever
  const dispute = event.startsWith('charge.dispute.')
  const about = refund || dispute
  const kept = {
    id: (typeof data.id === 'number' || typeof data.id === 'string') ? data.id : '',
    reference: str(data.reference),
    amount: dispute ? amount(data.refund_amount) ?? (tx && typeof tx === 'object' ? amount((tx as { amount?: unknown }).amount) : null) : amount(data.amount),
    currency: str(data.currency),
    status: str(data.status),
    channel: str(data.channel),
    paidAt: str(data.paid_at ?? data.paidAt),
    transactionReference: about ? str(data.transaction_reference) ?? (tx && typeof tx === 'object' ? str(tx.reference) : null) : null,
    refundReference: refund ? str(data.refund_reference) : null,
    transactionId: about ? (typeof tx === 'number' ? tx : tx && typeof tx === 'object' ? num(tx.id) : null) : null,
    transferCode: event.startsWith('transfer.') ? str(data.transfer_code) : null
  }
  // The payment a notice is about: a refund names the payment it returns, and a chargeback the one it takes
  const reference = about ? (kept.transactionReference ?? kept.reference) : kept.reference
  const key = kept.id !== '' ? `${event}:${kept.id}` : kept.refundReference ? `${event}:ref:${kept.refundReference}` : null
  return { key, reference, data: kept }
}
