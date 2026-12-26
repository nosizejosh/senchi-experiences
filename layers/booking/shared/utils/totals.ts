/**
 * Monthly totals by occasion (#47, D125): the sums Finance copies into Money
 * OS, kept pure so they are unit-tested. Integer pesewas; no guest details.
 */
import { PAYSTACK_FEE_GH } from '../../../catalogue/shared/utils/pricing'
import { csvRow, plainCedis } from './payouts'

export interface TotalsCell {
  month: string
  theme: string
  bookings: number
  guests: number
  takingsPesewas: number
  /** The part of takings that came by bank transfer (#726, D319): no Paystack fee on it */
  transfersPesewas?: number
  /** The part of takings paid with gift cards (#802, D370): Paystack took its fee when the card was sold, so none here */
  giftCardsPesewas?: number
  refundsPesewas: number
  partnersOwedPesewas: number
  partnersPaidPesewas: number
  /** Affiliates' shares of 82Brands' margin on trips that fell in the month (#609, D228); paid, by the day they were paid */
  affiliatesOwedPesewas?: number
  affiliatesPaidPesewas?: number
  /** What 82Brands owes the host for its own stops that month, and paid it (#730, D328) */
  hostOwedPesewas?: number
  hostPaidPesewas?: number
  /** 82Brands' commission on those stops, already off what the host is owed (#731, D329) */
  commissionPesewas?: number
  /** The taxes in what came in, less the taxes in refunds (#549, D215): each payment's share of its booking's taxes */
  taxesPesewas?: number
}

export interface TotalsRow extends TotalsCell {
  transfersPesewas: number
  giftCardsPesewas: number
  /** Paystack's fee on takings less bank transfers and gift cards (1.95% in Ghana): an estimate until the settlement statement */
  feesPesewas: number
  /** Takings less refunds, fees, taxes and what partners, affiliates and the host itself are owed for that month's trips (#609, #730), and the host's subscription (#731) */
  keptPesewas: number
  taxesPesewas: number
  affiliatesOwedPesewas: number
  affiliatesPaidPesewas: number
  hostOwedPesewas: number
  hostPaidPesewas: number
  commissionPesewas: number
  /** The host's subscription for the month (#731): on the month's total only, since it belongs to no occasion */
  subscriptionPesewas: number
}

const add = (a: TotalsCell, b: TotalsCell): TotalsCell => ({
  month: a.month,
  theme: a.theme,
  bookings: a.bookings + b.bookings,
  guests: a.guests + b.guests,
  takingsPesewas: a.takingsPesewas + b.takingsPesewas,
  transfersPesewas: (a.transfersPesewas ?? 0) + (b.transfersPesewas ?? 0),
  giftCardsPesewas: (a.giftCardsPesewas ?? 0) + (b.giftCardsPesewas ?? 0),
  refundsPesewas: a.refundsPesewas + b.refundsPesewas,
  partnersOwedPesewas: a.partnersOwedPesewas + b.partnersOwedPesewas,
  partnersPaidPesewas: a.partnersPaidPesewas + b.partnersPaidPesewas,
  affiliatesOwedPesewas: (a.affiliatesOwedPesewas ?? 0) + (b.affiliatesOwedPesewas ?? 0),
  affiliatesPaidPesewas: (a.affiliatesPaidPesewas ?? 0) + (b.affiliatesPaidPesewas ?? 0),
  hostOwedPesewas: (a.hostOwedPesewas ?? 0) + (b.hostOwedPesewas ?? 0),
  hostPaidPesewas: (a.hostPaidPesewas ?? 0) + (b.hostPaidPesewas ?? 0),
  commissionPesewas: (a.commissionPesewas ?? 0) + (b.commissionPesewas ?? 0),
  taxesPesewas: (a.taxesPesewas ?? 0) + (b.taxesPesewas ?? 0)
})
const zero = (month: string, theme: string): TotalsCell => ({ month, theme, bookings: 0, guests: 0, takingsPesewas: 0, refundsPesewas: 0, partnersOwedPesewas: 0, partnersPaidPesewas: 0 })
const finish = (c: TotalsCell, fee: number, subscriptionPesewas = 0): TotalsRow => {
  const transfersPesewas = c.transfersPesewas ?? 0
  const giftCardsPesewas = c.giftCardsPesewas ?? 0
  const feesPesewas = Math.round((c.takingsPesewas - transfersPesewas - giftCardsPesewas) * fee)
  const taxesPesewas = c.taxesPesewas ?? 0
  const affiliatesOwedPesewas = c.affiliatesOwedPesewas ?? 0
  const affiliatesPaidPesewas = c.affiliatesPaidPesewas ?? 0
  const hostOwedPesewas = c.hostOwedPesewas ?? 0
  const hostPaidPesewas = c.hostPaidPesewas ?? 0
  return { ...c, transfersPesewas, giftCardsPesewas, feesPesewas, taxesPesewas, affiliatesOwedPesewas, affiliatesPaidPesewas, hostOwedPesewas, hostPaidPesewas, commissionPesewas: c.commissionPesewas ?? 0, subscriptionPesewas, keptPesewas: subscriptionPesewas + c.takingsPesewas - c.refundsPesewas - feesPesewas - taxesPesewas - c.partnersOwedPesewas - affiliatesOwedPesewas - hostOwedPesewas }
}

/** Every month in the range: an `all` row (always there, zeros included), then each occasion that had anything */
/** `fee`: Paystack's fee as a fraction, or the fee in force in each month (System → Payments, #659) */
export function totalsRows(months: string[], cells: TotalsCell[], fee: number | ((month: string) => number) = PAYSTACK_FEE_GH, subscription: (month: string) => number = () => 0): TotalsRow[] {
  const feeOf = (month: string) => typeof fee === 'number' ? fee : fee(month)
  return months.flatMap((month) => {
    const mine = cells.filter(c => c.month === month).sort((a, b) => a.theme.localeCompare(b.theme))
    return [finish({ ...mine.reduce(add, zero(month, 'all')), month, theme: 'all' }, feeOf(month), subscription(month)), ...mine.map(c => finish(c, feeOf(month)))]
  })
}

/** Months from YYYY-MM to YYYY-MM, at most 24; null when they make no sense */
export function monthSpan(from: string, to: string): { from: string, to: string } | null {
  const ok = /^\d{4}-(0[1-9]|1[0-2])$/
  if (!ok.test(from) || !ok.test(to) || from > to) return null
  const [fy, fm] = from.split('-').map(Number)
  const [ty, tm] = to.split('-').map(Number)
  return (ty! - fy!) * 12 + (tm! - fm!) < 24 ? { from, to } : null
}

/** The totals as CSV for Money OS: one row per month and occasion, `all` the month's total, amounts in cedis */
export function totalsCsv(rows: TotalsRow[]): string {
  return [
    // Each column added later is last, so a sheet reading the first ones by position still reads them: taxes, the affiliates' two (#549, #609), bank transfers (#726), the host's two (#730), the commission and subscription (#731), gift cards (#802)
    csvRow(['month', 'occasion', 'bookings', 'guests', 'takings_ghs', 'refunds_ghs', 'paystack_fees_est_ghs', 'partners_owed_ghs', 'kept_ghs', 'partners_paid_ghs', 'taxes_ghs', 'affiliates_owed_ghs', 'affiliates_paid_ghs', 'by_bank_transfer_ghs', 'host_owed_ghs', 'host_paid_ghs', 'commission_ghs', 'subscription_ghs', 'by_gift_card_ghs']),
    ...rows.map(r => csvRow([r.month, r.theme, r.bookings, r.guests, plainCedis(r.takingsPesewas), plainCedis(r.refundsPesewas), plainCedis(r.feesPesewas), plainCedis(r.partnersOwedPesewas), plainCedis(r.keptPesewas), plainCedis(r.partnersPaidPesewas), plainCedis(r.taxesPesewas), plainCedis(r.affiliatesOwedPesewas), plainCedis(r.affiliatesPaidPesewas), plainCedis(r.transfersPesewas), plainCedis(r.hostOwedPesewas), plainCedis(r.hostPaidPesewas), plainCedis(r.commissionPesewas), plainCedis(r.subscriptionPesewas), plainCedis(r.giftCardsPesewas)]))
  ].join('\r\n') + '\r\n'
}
