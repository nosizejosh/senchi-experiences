/**
 * Moving a booking to another day (#377, D145): which bookings can move, and
 * what the money looks like on the new day. Pure and unit-tested
 * (tests/unit/booking/move.test.ts); `moveBooking()` feeds it the booking,
 * what has been paid and the quote engine's price for the new day.
 */
import { splitPayment } from '../../../catalogue/shared/utils/quote'
import type { BookingStatus } from '../../../../server/database/schema/booking'

/** Bookings staff can move: a request or quote (nothing held), or one that's booked and not yet over */
export const MOVABLE: readonly BookingStatus[] = ['requested', 'quoted', 'confirmed', 'balance_due', 'paid']

/** Why a booking can't be moved, in staff words; null when it can */
export function cantMove(status: string): string | null {
  if ((MOVABLE as readonly string[]).includes(status)) return null
  if (status === 'awaiting_payment') return 'The guest is paying now. Wait until the payment is in, or its hold runs out.'
  if (status === 'awaiting_partner') return 'A partner still has to answer. Record their answer first.'
  return 'This booking has ended, so its day can\'t change.'
}

/** Was the booking priced by staff (a quote), so its prices stay with it? */
export const staffPriced = (b: { status: string, quotedAt: Date | string | null }) => b.status === 'requested' || b.status === 'quoted' || b.quotedAt != null

export interface MoveMoneyInput {
  status: BookingStatus
  /** The booking's total now, after any offer code */
  totalPesewas: number | null
  /** The offer code's amount off, kept on the new day (the code was used on this booking) */
  discountPesewas: number
  /** The quote engine's total for the stops on the new day, before any code; null when a stop has no price */
  newEnginePesewas: number | null
  /** Keep today's prices (staff priced, or staff chose to) */
  keepPrice: boolean
  /** Paid in, less refunds paid or on their way */
  netPaidPesewas: number
  policy: { depositPercent: number, balanceDaysBefore: number | null } | null
  newDate: string
  today: string
  quoteValidUntil: string | null
}

export type MoveMoney =
  | { ok: true, totalPesewas: number | null, depositPesewas: number | null, balancePesewas: number | null, balanceDueDate: string | null, status: BookingStatus, quoteValidUntil: string | null, changePesewas: number }
  | { ok: false, reason: string }

/**
 * The money on the new day. The total is today's when the price is kept,
 * else the engine's for the new day less the same offer code amount (never
 * under a cedi, as at submit). No total can drop below what the guest has
 * paid, a quote part-paid by a gift card included (#569): that would be a
 * refund, which cancelling does with its terms. The
 * deposit and balance date come from the booking's own policy for the new
 * day (D57: inside the balance window the whole total is due). Money already
 * paid stays; a booking paid in full that now costs more is confirmed again
 * with a balance to pay.
 */
export function moveMoney(i: MoveMoneyInput): MoveMoney {
  const booked = i.status !== 'requested' && i.status !== 'quoted'
  let total = i.totalPesewas
  if (!i.keepPrice) {
    if (i.newEnginePesewas == null) return { ok: false, reason: 'A stop has no price on the new day. Keep the price, or ask the guest to plan again.' }
    total = i.discountPesewas > 0 ? Math.max(100, i.newEnginePesewas - i.discountPesewas) : i.newEnginePesewas
  }
  if (total != null && total < i.netPaidPesewas) {
    return { ok: false, reason: `The new day costs less than the guest has paid. Keep the price, or cancel with the refund the terms allow.` }
  }
  const split = total == null ? { depositPesewas: null, balancePesewas: null, balanceDueDate: null } : splitPayment(total, { date: i.newDate, depositPercent: i.policy?.depositPercent ?? 100, balanceDaysBefore: i.policy?.balanceDaysBefore ?? null, today: i.today })
  let status = i.status
  if (booked && total != null) status = i.netPaidPesewas >= total ? 'paid' : (i.status === 'paid' ? 'confirmed' : i.status)
  // A quote can't be paid after its day
  const quoteValidUntil = i.status === 'quoted' && i.quoteValidUntil ? (i.quoteValidUntil > i.newDate ? i.newDate : i.quoteValidUntil) : i.quoteValidUntil
  return { ok: true, totalPesewas: total, ...split, status, quoteValidUntil, changePesewas: (total ?? 0) - (i.totalPesewas ?? 0) }
}

type NightMix = Array<{ rate: string, nights: number }> | null | undefined
/** A stay's nights by rate, as one word to compare; no rates kept is every night at the weekday rate */
const mixOf = (rates: NightMix) => rates?.length ? rates.map(r => `${r.rate}:${r.nights}`).sort().join() : 'weekday'

/**
 * What a stay's partner is paid once it moved at the new day's price (#835,
 * D364), or nothing to change. The rate it was booked at stays (D145), for as
 * many rooms as the stay has now. Where the nights are other ones than before
 * (a weekend for weekdays), it is paid for each at its rate for that night, as
 * a new booking is (D313); with a rate missing, the rate it was booked at.
 */
export function netAfterMove(
  l: { priceBasis: string | null, units: number | null, unitNetPesewas: number | null, netPesewas: number | null, nightRates: NightMix },
  now: { units: number | null, nightRates?: NightMix },
  partner: { unitNetPesewas: number | null, netPesewas: number | null } | null
): { unitNetPesewas?: number, netPesewas?: number | null } {
  if (l.priceBasis !== 'night' || l.unitNetPesewas == null) return {}
  if (mixOf(l.nightRates) === mixOf(now.nightRates)) return l.netPesewas == null || !l.units || now.units == null ? {} : { netPesewas: Math.round(l.netPesewas * now.units / l.units) }
  return partner?.unitNetPesewas == null ? { netPesewas: null } : { unitNetPesewas: partner.unitNetPesewas, netPesewas: partner.netPesewas }
}
