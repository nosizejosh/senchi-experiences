/**
 * Which refund a Paystack notice is about (#777, D341). Paystack's documented
 * refund notice has no id: it names the payment (`transaction_reference`),
 * the amount as text, and `refund_reference`, null in the sample. Pure and
 * unit-tested (tests/unit/booking/refund-notice.test.ts); `settleRefund()`
 * calls it when neither Paystack's id nor our own reference found the row.
 */

export interface RefundOnPayment { id: string, amountPesewas: number, status: 'pending' | 'processed' | 'failed' | string, paystackRefundId: number | null }

export type RefundMatch =
  /** This one: settle it */
  | { kind: 'settle', refundId: string }
  /** Already as the notice says: a repeat */
  | { kind: 'done' }
  /** One of ours may be meant, but settling it would be a guess: a person looks */
  | { kind: 'unsure', refundId: string, why: 'repeat' | 'unanswered' | 'amount' }
  /** No refund of ours */
  | { kind: 'none' }

/**
 * By the payment and the amount. `rows` are the payment's refunds, oldest
 * first. Two of the same amount on one payment are worth the same, so the
 * first notice settles the oldest; but once one of them stands as the notice
 * says, the next is either the other's or the same one sent again, and
 * nothing in it tells which. Money is never marked back on a guess.
 */
export function matchRefund(notice: { status: 'processed' | 'failed', paystackRefundId: number | null, amountPesewas: number | null }, rows: RefundOnPayment[]): RefundMatch {
  // A notice with an id that found no row is not about a refund that has another id
  const open = rows.filter(r => r.status === 'pending' && (notice.paystackRefundId == null || r.paystackRefundId == null))
  const same = rows.filter(r => r.amountPesewas === notice.amountPesewas)
  const waiting = open.filter(r => r.amountPesewas === notice.amountPesewas)
  // Stands as the notice says, by Paystack's word: one it refused outright never had a notice
  const settled = same.some(r => r.status === notice.status && (notice.status === 'processed' || r.paystackRefundId != null))
  if (!waiting.length) {
    if (settled) return { kind: 'done' }
    // Something is on its way on this payment, for another amount: say so rather than leave it unread
    return open.length && notice.paystackRefundId == null ? { kind: 'unsure', refundId: open[0]!.id, why: 'amount' } : { kind: 'none' }
  }
  if (settled && notice.paystackRefundId == null) return { kind: 'unsure', refundId: waiting[0]!.id, why: 'repeat' }
  // One Paystack is known to have taken comes before one it never answered (D318)
  const taken = waiting.find(r => r.paystackRefundId != null)
  if (taken) return { kind: 'settle', refundId: taken.id }
  // "Failed" may be about another try: making this one owed again could send the money twice (D318)
  if (notice.status === 'failed') return { kind: 'unsure', refundId: waiting[0]!.id, why: 'unanswered' }
  return { kind: 'settle', refundId: waiting[0]!.id }
}

/** Our own reference on a refund is its row's id (or, for a gift card's buyer, its ledger entry's), so anything else isn't ours */
export const isOwnRefundReference = (s: string | null | undefined): s is string => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s ?? '')
