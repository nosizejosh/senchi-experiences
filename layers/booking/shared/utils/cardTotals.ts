/**
 * Gift card monthly totals for Finance (#538, D170, D227): what was sold
 * (with the taxes in sales of cards taxed at the sale, D215), given as
 * referral rewards, spent on trips, refunded back onto cards, refunded to
 * buyers (and the taxes in those cards), expired with money on them, and still held at the month's end.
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
  /** Net of any Paystack turned down (taken back in the month it was turned down) */
  refundedToBuyersPesewas: number
  /** The taxes in cards refunded to their buyers (taxed at the sale), taken off the taxes in sales */
  taxesRefundedPesewas: number
  cardsExpired: number
  expiredPesewas: number
  /** On cards still valid after the month's last day, as it stood then (the current month: so far) */
  heldPesewas: number
  /** Paystack's fee on the cards sold that month (#802, D370): an estimate at the fee then in force. A refund to a buyer doesn't bring it back */
  saleFeesPesewas: number
  /** Last month's held plus this month's movements equals this month's held */
  addsUp: boolean
}

export const emptyCardMonth = (month: string): CardMonth => ({ month, cardsSold: 0, soldPesewas: 0, saleTaxesPesewas: 0, rewardsPesewas: 0, spentPesewas: 0, refundedBackPesewas: 0, refundedToBuyersPesewas: 0, taxesRefundedPesewas: 0, cardsExpired: 0, expiredPesewas: 0, heldPesewas: 0, saleFeesPesewas: 0, addsUp: true })

/** Every month in the range, oldest first, zeros where nothing happened */
export function cardMonths(months: string[], cells: Array<Partial<Omit<CardMonth, 'addsUp'>> & { month: string }>): CardMonth[] {
  return [...months].sort().map(m => cells.filter(c => c.month === m).reduce<CardMonth>((a, c) => {
    for (const k of Object.keys(c) as Array<keyof CardMonth>) if (k !== 'month' && k !== 'addsUp') (a[k] as number) += Number(c[k] ?? 0)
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

/**
 * Mark each month that adds up from the one before (`heldFromMoves`), then
 * drop the month before the range, which was read only for the first check.
 */
export function markAddsUp(before: string, rows: CardMonth[]): CardMonth[] {
  const marked = rows.map((r, i) => ({ ...r, addsUp: i === 0 || heldFromMoves(rows[i - 1]!.heldPesewas, r) === r.heldPesewas }))
  return marked.filter(r => r.month !== before)
}

/** The CSV for Finance's hub/experiences: one row per month, amounts in cedis. The fee came later (#802), so it is last */
export function cardMonthsCsv(rows: CardMonth[]): string {
  return [
    csvRow(['month', 'cards_sold', 'sold_ghs', 'sale_taxes_ghs', 'referral_rewards_ghs', 'spent_ghs', 'refunded_back_ghs', 'refunded_to_buyers_ghs', 'taxes_refunded_ghs', 'cards_expired', 'expired_ghs', 'held_at_month_end_ghs', 'adds_up', 'paystack_fees_est_ghs']),
    ...rows.map(r => csvRow([r.month, r.cardsSold, plainCedis(r.soldPesewas), plainCedis(r.saleTaxesPesewas), plainCedis(r.rewardsPesewas), plainCedis(r.spentPesewas), plainCedis(r.refundedBackPesewas), plainCedis(r.refundedToBuyersPesewas), plainCedis(r.taxesRefundedPesewas), r.cardsExpired, plainCedis(r.expiredPesewas), plainCedis(r.heldPesewas), r.addsUp ? 'yes' : 'check', plainCedis(r.saleFeesPesewas)]))
  ].join('\r\n') + '\r\n'
}
