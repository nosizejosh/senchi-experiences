import { describe, expect, it } from 'vitest'
import { commissionAt, hostStops, subscriptionFor, takeCharges, termsKept, type HostPayBooking, type HostPayLine } from '../../../layers/booking/shared/utils/hostPay'
import { HOST_CHARGE_DEFAULTS } from '../../../layers/booking/shared/utils/hostPayRules'
import { planCancel } from '../../../layers/booking/shared/utils/cancel'
import { DEFAULT_TAX_SETTINGS } from '../../../layers/catalogue/shared/utils/tax'
import { LAUNCH_TERMS } from '../../../layers/catalogue/shared/utils/cancellation'

const line = (o: Partial<HostPayLine> = {}): HostPayLine => ({ id: 'a', own: true, kind: 'stay_night', night: true, amountPesewas: 60_000, inStay: false, terms: null, swapKeptPesewas: null, ...o })
const booking = (o: Partial<HostPayBooking> = {}): HostPayBooking => ({ kind: 'delivered', discountPesewas: 0, totalPesewas: 60_000, tripTotalPesewas: 60_000, founding: false, taxTerms: null, policy: LAUNCH_TERMS, daysBefore: 0, heldPesewas: 1_000_000, lines: [line()], ...o })
const taxed = { ...structuredClone(DEFAULT_TAX_SETTINGS) }
for (const k of ['vat', 'nhil', 'getfund', 'tourism'] as const) taxed.lines[k].on = true

describe('what a host is paid for its own stops (#730, D328)', () => {
  it('its whole price, and never a partner\'s stop', () => {
    expect(hostStops(booking({ lines: [line(), line({ id: 'p', own: false, amountPesewas: 40_000 })] })))
      .toEqual([{ lineId: 'a', grossPesewas: 60_000, taxesPesewas: 0, keepsPercent: 100, chargePesewas: 0, amountPesewas: 60_000 }])
  })

  it('less the taxes in it, which 82Brands pays: 600.00 at 21% holds 104.14 of tax', () => {
    const [s] = hostStops(booking({ taxTerms: taxed }))
    expect(s).toMatchObject({ grossPesewas: 60_000, taxesPesewas: 10_414, amountPesewas: 49_586 })
    // A transfer carries no tourism levy
    expect(hostStops(booking({ taxTerms: taxed, lines: [line({ kind: 'transfer', night: false })] }))[0]!.amountPesewas).toBe(50_000)
  })

  it('an offer code comes out of 82Brands\' margin, never the host\'s price (D100)', () => {
    expect(hostStops(booking({ discountPesewas: 15_000 }))[0]!.amountPesewas).toBe(60_000)
  })

  it('a founding guest\'s offer is the host\'s own: it comes off its rooms and nothing else (D315)', () => {
    const got = hostStops(booking({ founding: true, discountPesewas: 25_001, lines: [line({ amountPesewas: 60_000 }), line({ id: 'b', amountPesewas: 40_000 }), line({ id: 'meal', kind: 'meal', night: false, amountPesewas: 10_000 }), line({ id: 'p', own: false, night: false, amountPesewas: 30_000 })] }))
    expect(got.map(s => [s.lineId, s.amountPesewas])).toEqual([['a', 45_000], ['b', 29_999], ['meal', 10_000]])
  })
})

describe('money that went back to the guest after a trip that happened', () => {
  it('is shared in proportion: 1.00 of 600.00 is 1.00, half is half, all of it leaves nothing', () => {
    const at = (heldPesewas: number) => hostStops(booking({ heldPesewas })).map(s => s.amountPesewas)
    expect([at(59_900), at(30_000), at(0)]).toEqual([[59_900], [30_000], []])
  })
  it('with 82Brands\' code, what is in is the discounted total: nothing is cut', () => {
    expect(hostStops(booking({ discountPesewas: 15_000, totalPesewas: 45_000, tripTotalPesewas: 45_000, heldPesewas: 45_000 }))[0]!.amountPesewas).toBe(60_000)
  })
})

describe('a guest\'s late cancellation', () => {
  const lines = [line({ amountPesewas: 60_000 }), line({ id: 'p', own: false, night: false, amountPesewas: 40_000 })]
  it('the share its terms keep: nothing at 14 days, half at 10, all at 3', () => {
    const at = (daysBefore: number) => hostStops(booking({ kind: 'late_cancel', daysBefore, lines })).map(s => [s.amountPesewas, s.keepsPercent])
    expect(at(14)).toEqual([])
    expect(at(10)).toEqual([[30_000, 50]])
    expect(at(3)).toEqual([[60_000, 100]])
  })

  it('its own terms before the booking\'s', () => {
    expect(hostStops(booking({ kind: 'late_cancel', daysBefore: 20, lines: [line({ terms: [{ minDaysBefore: 0, refundPercent: 75 }] })] }))[0]!.amountPesewas).toBe(15_000)
  })

  it('a deposit smaller than what is kept is shared: never more than is in', () => {
    const deposit = 30_000
    const plan = planCancel({ why: 'guest', status: 'confirmed', tripDate: '2027-03-10', today: '2027-03-07', policy: LAUNCH_TERMS, totalPesewas: 100_000, lines: lines.map(l => ({ amountPesewas: l.amountPesewas, status: 'held', refundTiers: null })), payments: [{ id: '1', reference: 'R-1', paidAt: null, refundable: deposit }] })
    expect(plan.keptPesewas).toBe(30_000)
    const [s] = hostStops(booking({ kind: 'late_cancel', daysBefore: plan.daysBefore, heldPesewas: plan.keptPesewas, lines }))
    expect(s!.amountPesewas).toBe(18_000)
  })

  it('with an offer code: the terms kept are cancelling\'s own, and the host\'s part isn\'t cut by 82Brands\' code (D100)', () => {
    const b = booking({ kind: 'late_cancel', daysBefore: 10, discountPesewas: 10_000, tripTotalPesewas: 90_000, lines })
    const plan = planCancel({ why: 'guest', status: 'paid', tripDate: '2027-03-20', today: '2027-03-10', policy: LAUNCH_TERMS, totalPesewas: 90_000, discountPesewas: 10_000, lines: lines.map(l => ({ amountPesewas: l.amountPesewas, status: 'held', refundTiers: null })), payments: [{ id: '1', reference: 'R-1', paidAt: null, refundable: 90_000 }] })
    expect(plan.keptPesewas).toBe(45_000)
    expect(termsKept(b)).toBe(45_000)
    expect(hostStops({ ...b, heldPesewas: plan.keptPesewas })[0]!.amountPesewas).toBe(30_000)
  })

  it('nothing in, nothing owed', () => {
    expect(hostStops(booking({ kind: 'late_cancel', daysBefore: 0, heldPesewas: 0, lines }))).toEqual([])
    expect(hostStops(booking({ kind: 'late_cancel', daysBefore: 0, heldPesewas: -500, lines }))).toEqual([])
  })

  it('every split of any deposit stays inside it', () => {
    for (let held = 0; held <= 100_000; held += 777) {
      const own = [line({ amountPesewas: 33_333 }), line({ id: 'b', amountPesewas: 66_667 })]
      const sum = hostStops(booking({ kind: 'late_cancel', daysBefore: 1, heldPesewas: held, lines: own })).reduce((n, s) => n + s.amountPesewas, 0)
      expect(sum).toBeLessThanOrEqual(held)
    }
  })
})

it('a stop swapped out for the weather: only what the guest didn\'t get back', () => {
  expect(hostStops(booking({ lines: [line({ swapKeptPesewas: 20_000 }), line({ id: 'b', amountPesewas: 50_000 })] })).map(s => [s.amountPesewas, s.keepsPercent])).toEqual([[20_000, 33], [50_000, 100]])
  expect(hostStops(booking({ lines: [line({ swapKeptPesewas: 0 })] }))).toEqual([])
})

describe('what 82Brands charges on a stop (#731, D329)', () => {
  it('nothing until a commission is set', () => {
    expect(hostStops(booking())[0]).toMatchObject({ chargePesewas: 0, amountPesewas: 60_000 })
  })
  it('a percent of the price before taxes, to the pesewa', () => {
    expect(hostStops(booking({ commissionPercent: 5 }))[0]).toMatchObject({ chargePesewas: 3_000, amountPesewas: 57_000 })
    // 600.00 holds 104.14 of tax at 21%: 5% of 495.86 is 24.79
    expect(hostStops(booking({ commissionPercent: 5, taxTerms: taxed }))[0]).toMatchObject({ grossPesewas: 60_000, taxesPesewas: 10_414, chargePesewas: 2_479, amountPesewas: 47_107 })
  })
  it('on a late cancellation, of what was kept', () => {
    expect(hostStops(booking({ commissionPercent: 10, kind: 'late_cancel', daysBefore: 10 }))[0]).toMatchObject({ grossPesewas: 30_000, chargePesewas: 3_000, amountPesewas: 27_000 })
  })
})

describe('the commission a booking carries (#731, D329)', () => {
  const at = (changes: [string, { chargeBy: string, commissionPercent: number, monthlyCedis: number }][]) => (d: Date) => changes.filter(([on]) => new Date(on) <= d).at(-1)?.[1] ?? HOST_CHARGE_DEFAULTS
  const five = { chargeBy: 'commission', commissionPercent: 5, monthlyCedis: 0 }
  const monthly = { chargeBy: 'subscription', commissionPercent: 5, monthlyCedis: 200 }
  it('the percent set when it was made', () => {
    const rules = at([['2027-02-10', five], ['2027-02-20', { ...five, commissionPercent: 8 }]])
    expect(['2027-02-09', '2027-02-11', '2027-02-21'].map(d => commissionAt(rules, new Date(d)))).toEqual([0, 5, 8])
  })
  it('moving to a subscription in a month keeps that month on commission: never neither', () => {
    const rules = at([['2027-01-01', five], ['2027-02-10', monthly]])
    expect([commissionAt(rules, new Date('2027-02-11')), subscriptionFor('2027-02-01', { hostSince: null, at: rules })]).toEqual([5, 0])
    expect([commissionAt(rules, new Date('2027-03-01')), subscriptionFor('2027-03-01', { hostSince: null, at: rules })]).toEqual([0, 20_000])
  })
  it('moving to commission in a month keeps that month on the subscription: never both', () => {
    const rules = at([['2027-01-01', monthly], ['2027-02-10', five]])
    expect([commissionAt(rules, new Date('2027-02-11')), subscriptionFor('2027-02-01', { hostSince: null, at: rules })]).toEqual([0, 20_000])
    expect([commissionAt(rules, new Date('2027-03-01')), subscriptionFor('2027-03-01', { hostSince: null, at: rules })]).toEqual([5, 0])
  })
})

describe('taking a subscription off a payout (#731, D329)', () => {
  const due = [{ id: 'jan', remaining: 20_000 }, { id: 'feb', remaining: 20_000 }]
  it('the oldest month first, and never more than there is to send', () => {
    expect(takeCharges(50_000, due)).toEqual([{ id: 'jan', amountPesewas: 20_000 }, { id: 'feb', amountPesewas: 20_000 }])
    expect(takeCharges(25_000, due)).toEqual([{ id: 'jan', amountPesewas: 20_000 }, { id: 'feb', amountPesewas: 5_000 }])
    expect(takeCharges(0, due)).toEqual([])
    expect(takeCharges(-1, due)).toEqual([])
  })
})

describe('the subscription for a month (#731, D329)', () => {
  const sub = (monthlyCedis: number) => ({ chargeBy: 'subscription', commissionPercent: 0, monthlyCedis })
  it('is what was set when the month began: one set during it starts with the next', () => {
    expect(subscriptionFor('2027-02-01', { hostSince: null, at: d => d < new Date('2027-02-10') ? HOST_CHARGE_DEFAULTS : sub(200) })).toBe(0)
    expect(subscriptionFor('2027-03-01', { hostSince: null, at: () => sub(200) })).toBe(20_000)
  })
  it('nothing for a host that joined during it, on commission, or at 0', () => {
    expect(subscriptionFor('2027-03-01', { hostSince: new Date('2027-03-02'), at: () => sub(200) })).toBe(0)
    expect(subscriptionFor('2027-03-01', { hostSince: null, at: () => ({ ...sub(200), chargeBy: 'commission' }) })).toBe(0)
    expect(subscriptionFor('2027-03-01', { hostSince: null, at: () => sub(0) })).toBe(0)
  })
})
