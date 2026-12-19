/**
 * Gift card monthly totals for Finance (#538, D170, D227): what was sold
 * (with the taxes in sales of cards taxed at the sale, D215), given as
 * referral rewards, spent on trips, refunded back onto cards, refunded to
 * buyers, expired with money on them, and still held at the month's end.
 * Counts and cedis only, never a code, a buyer or a guest. Integer pesewas.
 */
import { csvRow, plainCedis } from './payouts'

export interface CardMonth {
  month: string
  cardsSold: number
  soldPesewas: number
  /** The taxes in this month's sales of cards taxed at the sale; 0 while cards are taxed when spent */
  saleTaxesPesewas: number
  rewardsPesewas: number
  spentPesewas: number
  refundedBackPesewas: number
  refundedToBuyersPesewas: number
  cardsExpired: number
  expiredPesewas: number
  /** On cards still valid after the month's last day, as it stood then (the current month: so far) */
  heldPesewas: number
}

export const emptyCardMonth = (month: string): CardMonth => ({ month, cardsSold: 0, soldPesewas: 0, saleTaxesPesewas: 0, rewardsPesewas: 0, spentPesewas: 0, refundedBackPesewas: 0, refundedToBuyersPesewas: 0, cardsExpired: 0, expiredPesewas: 0, heldPesewas: 0 })

/** Every month in the range, oldest first, zeros where nothing happened */
export function cardMonths(months: string[], cells: Array<Partial<CardMonth> & { month: string }>): CardMonth[] {
  return [...months].sort().map(m => cells.filter(c => c.month === m).reduce<CardMonth>((a, c) => {
    for (const k of Object.keys(c) as Array<keyof CardMonth>) if (k !== 'month') (a[k] as number) += Number(c[k] ?? 0)
    return a
  }, emptyCardMonth(m)))
}

/**
 * What a month's movements say the money on cards should have become: last
 * month's held, plus sold and rewards and what came back onto cards, less
 * spent, refunded to buyers and expired. Equal to `heldPesewas` when every
 * movement is in the ledger, so Finance can check the month adds up.
 */
export const heldFromMoves = (before: number, m: CardMonth) => before + m.soldPesewas + m.rewardsPesewas + m.refundedBackPesewas - m.spentPesewas - m.refundedToBuyersPesewas - m.expiredPesewas

/** The CSV for Finance's hub/experiences: one row per month, amounts in cedis */
export function cardMonthsCsv(rows: CardMonth[]): string {
  return [
    csvRow(['month', 'cards_sold', 'sold_ghs', 'sale_taxes_ghs', 'referral_rewards_ghs', 'spent_ghs', 'refunded_back_ghs', 'refunded_to_buyers_ghs', 'cards_expired', 'expired_ghs', 'held_at_month_end_ghs']),
    ...rows.map(r => csvRow([r.month, r.cardsSold, plainCedis(r.soldPesewas), plainCedis(r.saleTaxesPesewas), plainCedis(r.rewardsPesewas), plainCedis(r.spentPesewas), plainCedis(r.refundedBackPesewas), plainCedis(r.refundedToBuyersPesewas), r.cardsExpired, plainCedis(r.expiredPesewas), plainCedis(r.heldPesewas)]))
  ].join('\r\n') + '\r\n'
}
