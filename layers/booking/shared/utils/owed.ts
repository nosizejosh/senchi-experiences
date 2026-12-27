/**
 * What a booking has left to pay (#918, D391): the one sum. The booking page,
 * the back office, messages, receipts, reminders, Today and checkout all take
 * it from here, so none of them asks for money another doesn't. Pure and
 * unit-tested (tests/unit/booking/owed.test.ts); `leftFor()` on the server
 * feeds it.
 *
 * - **Paid the usual way:** the trip's total less what was paid for it
 *   (`paidForTrip()`). Money given back as a goodwill was still paid.
 * - **Paid in shares:** the trip's total less what the shares have brought
 *   in, each payer up to theirs (`paidTowardShares()`).
 * - **On a company's credit:** what it is owed in all, less what is in by
 *   Paystack and by bank after every refund (D342): there a goodwill is owed
 *   again, and its pay link asks for it.
 */
import { owedInAll } from './credit'
import { paidForTrip, tripMoney, tripTotal, type PaymentRow, type RefundRow } from './payments'
import { paidTowardShares, type SplitPayer } from './split'

const ENDED = ['cancelled', 'refunded', 'expired']

export interface OwedBooking {
  status: string
  totalPesewas: number | null
  inStayPesewas?: number | null
  split?: string | null
  onCreditAt?: Date | string | null
  cancelChargePesewas?: number | null
}

export interface OwedMoney {
  payments: PaymentRow[]
  /** The booking's refunds; paid in shares, with what cheaper weather changes still owe back (`changesOwedBack()`) */
  refunds: RefundRow[]
  payers?: SplitPayer[]
  /** What cheaper weather changes gave back, sent or not (`changesGaveBack()`): not when paid in shares, where `refunds` has it */
  changesBackPesewas?: number
  /** On credit only: everything in, less what went or is going back (`receivedFor()`) */
  receivedPesewas?: number
}

export interface Left {
  /** What counts as paid towards the total, the in-stay orders on it included (each was paid by itself, D310) */
  towardPesewas: number
  /** Null while the booking has no price */
  leftPesewas: number | null
}

export function whatIsLeft(b: OwedBooking, m: OwedMoney): Left {
  if (b.onCreditAt) {
    const got = Math.max(0, m.receivedPesewas ?? 0)
    return { towardPesewas: got, leftPesewas: Math.max(0, owedInAll({ status: b.status, totalPesewas: b.totalPesewas, cancelChargePesewas: b.cancelChargePesewas ?? null }) - got) }
  }
  const trip = tripMoney(m.payments, m.refunds)
  const paid = b.split ? paidTowardShares(m.payers ?? [], trip.payments, trip.refunds) : paidForTrip(m.payments, m.refunds, m.changesBackPesewas)
  const towardPesewas = paid + (b.inStayPesewas ?? 0)
  const total = tripTotal(b)
  if (total == null) return { towardPesewas, leftPesewas: null }
  // Checkout takes nothing on a booking that is paid or has ended
  return { towardPesewas, leftPesewas: b.status === 'paid' || ENDED.includes(b.status) ? 0 : Math.max(0, total - paid) }
}
