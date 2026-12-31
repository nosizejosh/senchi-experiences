import { describe, expect, it } from 'vitest'
import { monthSpan, totalsCsv, totalsRows, type TotalsCell } from '../../../layers/booking/shared/utils/totals'

const cell = (o: Partial<TotalsCell> & Pick<TotalsCell, 'month' | 'theme'>): TotalsCell => ({ bookings: 0, guests: 0, takingsPesewas: 0, refundsPesewas: 0, partnersOwedPesewas: 0, partnersPaidPesewas: 0, ...o })

describe('monthly totals (#47, D125)', () => {
  const rows = totalsRows(['2027-02', '2027-03'], [
    cell({ month: '2027-03', theme: 'lake-day-out', bookings: 2, guests: 4, takingsPesewas: 300_000, partnersOwedPesewas: 140_000, partnersPaidPesewas: 70_000 }),
    cell({ month: '2027-03', theme: 'anniversary-or-birthday', bookings: 1, guests: 2, takingsPesewas: 115_800, refundsPesewas: 50_000, partnersOwedPesewas: 35_000 })
  ])

  it('each month starts with its total, even an empty one, then each occasion in order', () => {
    expect(rows.map(r => `${r.month} ${r.theme}`)).toEqual(['2027-02 all', '2027-03 all', '2027-03 anniversary-or-birthday', '2027-03 lake-day-out'])
    expect(rows[0]).toMatchObject({ bookings: 0, takingsPesewas: 0, feesPesewas: 0, keptPesewas: 0 })
  })

  it('fees are 1.95% of takings; kept is takings less refunds, fees and partners owed', () => {
    const lake = rows.find(r => r.theme === 'lake-day-out')!
    expect(lake.feesPesewas).toBe(5850)
    expect(lake.keptPesewas).toBe(300_000 - 5850 - 140_000)
    const anniversary = rows.find(r => r.theme === 'anniversary-or-birthday')!
    expect(anniversary.feesPesewas).toBe(2258)
    expect(anniversary.keptPesewas).toBe(115_800 - 50_000 - 2258 - 35_000)
    const all = rows.find(r => r.month === '2027-03' && r.theme === 'all')!
    expect(all).toMatchObject({ bookings: 3, guests: 6, takingsPesewas: 415_800, refundsPesewas: 50_000, feesPesewas: 8108, partnersOwedPesewas: 175_000, partnersPaidPesewas: 70_000, keptPesewas: 182_692 })
  })

  it('the CSV has one row per month and occasion, in cedis', () => {
    expect(totalsCsv(rows).split('\r\n')).toEqual([
      'month,occasion,bookings,guests,takings_ghs,refunds_ghs,paystack_fees_est_ghs,partners_owed_ghs,kept_ghs,partners_paid_ghs,taxes_ghs,affiliates_owed_ghs,affiliates_paid_ghs,by_bank_transfer_ghs,host_owed_ghs,host_paid_ghs,commission_ghs,subscription_ghs,by_gift_card_ghs',
      '2027-02,all,0,0,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00',
      '2027-03,all,3,6,4158.00,500.00,81.08,1750.00,1826.92,700.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00',
      '2027-03,anniversary-or-birthday,1,2,1158.00,500.00,22.58,350.00,285.42,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00',
      '2027-03,lake-day-out,2,4,3000.00,0.00,58.50,1400.00,1541.50,700.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00',
      ''
    ])
  })

  it('taxes in what came in come out of kept, and add up in the month (#549, D215)', () => {
    const taxed = totalsRows(['2027-03'], [
      cell({ month: '2027-03', theme: 'lake-day-out', takingsPesewas: 60_000, partnersOwedPesewas: 20_000, taxesPesewas: 10_000 }),
      cell({ month: '2027-03', theme: 'anniversary-or-birthday', takingsPesewas: 12_000, taxesPesewas: 2_000 })
    ])
    expect(taxed.find(r => r.theme === 'lake-day-out')).toMatchObject({ taxesPesewas: 10_000, keptPesewas: 60_000 - 1170 - 10_000 - 20_000 })
    expect(taxed.find(r => r.theme === 'all')).toMatchObject({ taxesPesewas: 12_000 })
    expect(totalsCsv(taxed).split('\r\n')[1]).toMatch(/,120\.00,0\.00,0\.00,0\.00,0\.00,0\.00,0\.00,0\.00,0\.00$/)
  })

  it('affiliates owed come off kept and are added up; the CSV has them after taxes (#609, D228)', () => {
    const aff = totalsRows(['2027-03'], [
      cell({ month: '2027-03', theme: 'lake-day-out', takingsPesewas: 60_000, partnersOwedPesewas: 20_000, affiliatesOwedPesewas: 3_000, affiliatesPaidPesewas: 1_000 }),
      cell({ month: '2027-03', theme: 'anniversary-or-birthday', takingsPesewas: 12_000, affiliatesOwedPesewas: 500 })
    ])
    expect(aff.find(r => r.theme === 'lake-day-out')).toMatchObject({ affiliatesOwedPesewas: 3_000, keptPesewas: 60_000 - 1170 - 20_000 - 3_000 })
    expect(aff.find(r => r.theme === 'all')).toMatchObject({ affiliatesOwedPesewas: 3_500, affiliatesPaidPesewas: 1_000 })
    expect(totalsCsv(aff).split('\r\n')[0]).toMatch(/,taxes_ghs,affiliates_owed_ghs,affiliates_paid_ghs,by_bank_transfer_ghs,host_owed_ghs,host_paid_ghs,commission_ghs,subscription_ghs,by_gift_card_ghs$/)
    expect(totalsCsv(aff).split('\r\n')[1]).toMatch(/,0\.00,35\.00,10\.00,0\.00,0\.00,0\.00,0\.00,0\.00,0\.00$/)
  })

  it('what the host is owed for its own stops comes off kept, apart from partners (#730, D328)', () => {
    const own = totalsRows(['2027-03'], [
      cell({ month: '2027-03', theme: 'lake-day-out', takingsPesewas: 60_000, partnersOwedPesewas: 20_000, hostOwedPesewas: 25_000, hostPaidPesewas: 25_000 }),
      cell({ month: '2027-03', theme: 'anniversary-or-birthday', takingsPesewas: 12_000, hostOwedPesewas: 12_000 })
    ])
    expect(own.find(r => r.theme === 'lake-day-out')).toMatchObject({ partnersOwedPesewas: 20_000, hostOwedPesewas: 25_000, keptPesewas: 60_000 - 1170 - 20_000 - 25_000 })
    expect(own.find(r => r.theme === 'all')).toMatchObject({ hostOwedPesewas: 37_000, hostPaidPesewas: 25_000 })
    expect(totalsCsv(own).split('\r\n')[1]).toMatch(/,370\.00,250\.00,0\.00,0\.00,0\.00$/)
  })

  it('a commission is shown, already off what the host is owed; a subscription is on the month\'s total only, and kept (#731, D329)', () => {
    const charged = totalsRows(['2027-03'], [cell({ month: '2027-03', theme: 'lake-day-out', takingsPesewas: 60_000, hostOwedPesewas: 57_000, commissionPesewas: 3_000 })], 0, m => m === '2027-03' ? 20_000 : 0)
    expect(charged.find(r => r.theme === 'lake-day-out')).toMatchObject({ commissionPesewas: 3_000, subscriptionPesewas: 0, keptPesewas: 3_000 })
    expect(charged.find(r => r.theme === 'all')).toMatchObject({ commissionPesewas: 3_000, subscriptionPesewas: 20_000, keptPesewas: 23_000 })
    expect(totalsCsv(charged).split('\r\n')[1]).toMatch(/,570\.00,0\.00,30\.00,200\.00,0\.00$/)
  })

  it('money by bank transfer is in takings, with no Paystack fee on it, and in the CSV\'s by_bank_transfer_ghs column (#726, D319)', () => {
    const bank = totalsRows(['2027-03'], [
      cell({ month: '2027-03', theme: 'team-day-out', takingsPesewas: 1_584_000, transfersPesewas: 1_000_000, refundsPesewas: 208_000 }),
      cell({ month: '2027-03', theme: 'lake-day-out', takingsPesewas: 60_000 })
    ])
    // 1.95% of the GH₵5,840 by card, not of the GH₵15,840
    expect(bank.find(r => r.theme === 'team-day-out')).toMatchObject({ feesPesewas: 11_388, keptPesewas: 1_584_000 - 208_000 - 11_388 })
    expect(bank.find(r => r.theme === 'lake-day-out')).toMatchObject({ transfersPesewas: 0, feesPesewas: 1_170 })
    expect(bank.find(r => r.theme === 'all')).toMatchObject({ takingsPesewas: 1_644_000, transfersPesewas: 1_000_000, feesPesewas: 12_558 })
    expect(totalsCsv(bank).split('\r\n')[1]).toMatch(/,10000\.00,0\.00,0\.00,0\.00,0\.00,0\.00$/)
  })

  it('money by gift card is in takings, with no Paystack fee on it: that was taken when the card was sold (#802, D370)', () => {
    const cards = totalsRows(['2027-03'], [
      cell({ month: '2027-03', theme: 'lake-day-out', takingsPesewas: 160_000, giftCardsPesewas: 100_000 }),
      cell({ month: '2027-03', theme: 'team-day-out', takingsPesewas: 50_000, transfersPesewas: 20_000, giftCardsPesewas: 30_000 })
    ])
    // 1.95% of the GH₵600 by Paystack, not of the GH₵1,600
    expect(cards.find(r => r.theme === 'lake-day-out')).toMatchObject({ feesPesewas: 1_170, keptPesewas: 160_000 - 1_170 })
    expect(cards.find(r => r.theme === 'team-day-out')).toMatchObject({ feesPesewas: 0 })
    expect(cards.find(r => r.theme === 'all')).toMatchObject({ takingsPesewas: 210_000, giftCardsPesewas: 130_000, feesPesewas: 1_170 })
    expect(totalsCsv(cards).split('\r\n')[1]).toMatch(/,1300\.00$/)
  })

  it('a span is YYYY-MM to YYYY-MM, in order, at most 24 months', () => {
    expect(monthSpan('2027-01', '2027-03')).toEqual({ from: '2027-01', to: '2027-03' })
    expect(monthSpan('2026-01', '2027-12')).toEqual({ from: '2026-01', to: '2027-12' })
    expect(monthSpan('2026-01', '2028-01')).toBeNull()
    expect(monthSpan('2027-03', '2027-01')).toBeNull()
    expect(monthSpan('2027-13', '2027-14')).toBeNull()
  })
})
