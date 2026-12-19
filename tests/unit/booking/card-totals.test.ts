import { describe, expect, it } from 'vitest'
import { cardMonths, cardMonthsCsv, heldFromMoves } from '../../../layers/booking/shared/utils/cardTotals'

describe('gift card monthly totals (#538, D227)', () => {
  const rows = cardMonths(['2027-02', '2027-01'], [
    { month: '2027-01', cardsSold: 2, soldPesewas: 80000, heldPesewas: 80000 },
    { month: '2027-02', cardsSold: 1, soldPesewas: 30000, saleTaxesPesewas: 4462, rewardsPesewas: 5000, spentPesewas: 45000, refundedBackPesewas: 10000, refundedToBuyersPesewas: 30000, cardsExpired: 1, expiredPesewas: 5000, heldPesewas: 45000 }
  ])
  it('lists every month oldest first, zeros where nothing happened', () => {
    expect(rows.map(r => r.month)).toEqual(['2027-01', '2027-02'])
    expect(rows[0]).toMatchObject({ rewardsPesewas: 0, spentPesewas: 0, expiredPesewas: 0 })
    expect(cardMonths(['2027-03'], [])[0]).toEqual({ month: '2027-03', cardsSold: 0, soldPesewas: 0, saleTaxesPesewas: 0, rewardsPesewas: 0, spentPesewas: 0, refundedBackPesewas: 0, refundedToBuyersPesewas: 0, cardsExpired: 0, expiredPesewas: 0, heldPesewas: 0 })
  })
  it('adds up: last month\'s held, plus sold, rewards and refunds back, less spent, refunds to buyers and expired', () => {
    expect(heldFromMoves(rows[0]!.heldPesewas, rows[1]!)).toBe(45000)
    expect(heldFromMoves(rows[0]!.heldPesewas, { ...rows[1]!, spentPesewas: 40000 })).not.toBe(rows[1]!.heldPesewas)
  })
  it('writes one CSV row a month, in cedis, with nothing about a card or a buyer', () => {
    expect(cardMonthsCsv(rows).split('\r\n')).toEqual([
      'month,cards_sold,sold_ghs,sale_taxes_ghs,referral_rewards_ghs,spent_ghs,refunded_back_ghs,refunded_to_buyers_ghs,cards_expired,expired_ghs,held_at_month_end_ghs',
      '2027-01,2,800.00,0.00,0.00,0.00,0.00,0.00,0,0.00,800.00',
      '2027-02,1,300.00,44.62,50.00,450.00,100.00,300.00,1,50.00,450.00',
      ''
    ])
  })
})
