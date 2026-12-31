import { describe, expect, it } from 'vitest'
import { CancelTermsMissing, ghanaToday, planCancel, splitRefund } from '../../../layers/booking/shared/utils/cancel'
import { LAUNCH_TERMS, ownTerms } from '../../../layers/catalogue/shared/utils/cancellation'

const pay = (id: string, refundable: number, paidAt: string) => ({ id, reference: `SNCH-ABCDEF-${id}`, paidAt, refundable })
// A lunch whose partner keeps 50% at 3+ days and everything under 3: the guest gets half back, then nothing
const lunchTerms = ownTerms([{ minDaysBefore: 3, partnerKeepsPercent: 50 }, { minDaysBefore: 0, partnerKeepsPercent: 100 }])
const day = [
  { amountPesewas: 80_000, status: 'held', refundTiers: null },
  { amountPesewas: 20_000, status: 'accepted', refundTiers: lunchTerms }
]
const base = { why: 'guest' as const, status: 'paid', tripDate: '2027-03-20', policy: LAUNCH_TERMS, lines: day }

describe('cancelling at the guest\'s request (#323, D84)', () => {
  it('refunds everything at 14 days or more, except a stop whose own terms keep half', () => {
    const p = planCancel({ ...base, today: '2027-03-01', payments: [pay('1', 100_000, '2027-02-01T10:00:00Z')] })
    expect(p.daysBefore).toBe(19)
    expect(p.termsApply).toBe(true)
    expect(p.keptPesewas).toBe(10_000)
    expect(p.refundPesewas).toBe(90_000)
    expect(p.perPayment).toEqual([{ id: '1', reference: 'SNCH-ABCDEF-1', amountPesewas: 90_000 }])
  })

  it('keeps half the day and all the lunch at 7 to 13 days', () => {
    const p = planCancel({ ...base, today: '2027-03-10', payments: [pay('1', 100_000, '2027-02-01T10:00:00Z')] })
    expect(p.daysBefore).toBe(10)
    expect(p.keptPesewas).toBe(40_000 + 10_000)
    expect(p.refundPesewas).toBe(50_000)
  })

  it('within 7 days keeps the day; a stop with longer own terms still gives its share back', () => {
    const p = planCancel({ ...base, today: '2027-03-15', payments: [pay('1', 100_000, '2027-02-01T10:00:00Z')] })
    expect(p.refundPesewas).toBe(10_000)
    const q = planCancel({ ...base, today: '2027-03-18', payments: [pay('1', 100_000, '2027-02-01T10:00:00Z')] })
    expect(q.refundPesewas).toBe(0)
    expect(q.perPayment).toEqual([])
  })

  it('takes the refund from the newest payment first, so only one is refunded in part', () => {
    const p = planCancel({ ...base, today: '2027-03-10', payments: [pay('dep', 50_000, '2027-02-01T10:00:00Z'), pay('bal', 50_000, '2027-03-06T10:00:00Z')] })
    expect(p.perPayment.map(x => [x.id, x.amountPesewas])).toEqual([['bal', 50_000]])
    const q = planCancel({ ...base, today: '2027-03-01', payments: [pay('dep', 50_000, '2027-02-01T10:00:00Z'), pay('bal', 50_000, '2027-02-20T10:00:00Z')] })
    expect(q.perPayment.map(x => [x.id, x.amountPesewas])).toEqual([['bal', 50_000], ['dep', 40_000]])
  })

  it('refunds nothing from a deposit smaller than what is kept, and asks for nothing more', () => {
    const p = planCancel({ ...base, today: '2027-03-10', payments: [pay('dep', 30_000, '2027-02-01T10:00:00Z')] })
    expect(p.keptPesewas).toBe(30_000)
    expect(p.refundPesewas).toBe(0)
  })

  it('counts what was already refunded: only what a payment still has can go back', () => {
    const p = planCancel({ ...base, today: '2027-03-01', payments: [pay('1', 60_000, '2027-02-01T10:00:00Z')] })
    expect(p.refundPesewas).toBe(50_000)
  })

  it('leaves declined and cancelled stops out of what is kept', () => {
    const lines = [day[0]!, { ...day[1]!, status: 'cancelled' }]
    const p = planCancel({ ...base, lines, today: '2027-03-01', payments: [pay('1', 80_000, '2027-02-01T10:00:00Z')] })
    expect(p.keptPesewas).toBe(0)
    expect(p.refundPesewas).toBe(80_000)
  })

  it('uses the launch terms when the booking has no policy snapshot', () => {
    const p = planCancel({ ...base, policy: null, today: '2027-03-10', payments: [pay('1', 100_000, '2027-02-01T10:00:00Z')] })
    expect(p.refundPesewas).toBe(50_000)
  })

  it('while a partner is asked, the confirmed stop keeps its share and the asked one keeps nothing', () => {
    const lines = [{ amountPesewas: 80_000, status: 'held', refundTiers: null }, { amountPesewas: 20_000, status: 'requested', refundTiers: null }]
    const p = planCancel({ ...base, status: 'awaiting_partner', lines, today: '2027-03-10', payments: [pay('1', 100_000, '2027-02-01T10:00:00Z')] })
    expect(p.termsApply).toBe(true)
    expect(p.keptPesewas).toBe(40_000)
    expect(p.refundPesewas).toBe(60_000)
  })

  it('a booking on its partners\' own terms can\'t be cancelled on terms a stop doesn\'t have', () => {
    const lines = [{ amountPesewas: 80_000, status: 'held', refundTiers: null }]
    expect(() => planCancel({ ...base, policy: [], usesPartnerTerms: true, lines, today: '2027-03-10', payments: [pay('1', 80_000, '2027-02-01T10:00:00Z')] })).toThrow(CancelTermsMissing)
    // With the stop's own terms it can; and a full refund never needs them
    const own = planCancel({ ...base, policy: [], usesPartnerTerms: true, lines: [{ ...lines[0]!, refundTiers: lunchTerms }], today: '2027-03-10', payments: [pay('1', 80_000, '2027-02-01T10:00:00Z')] })
    expect(own.refundPesewas).toBe(40_000)
    expect(planCancel({ ...base, why: 'full_refund', policy: [], usesPartnerTerms: true, lines, today: '2027-03-10', payments: [pay('1', 80_000, '2027-02-01T10:00:00Z')] }).refundPesewas).toBe(80_000)
  })

  it('refunds everything before anything was confirmed or paid for', () => {
    for (const status of ['awaiting_payment', 'quoted', 'requested']) {
      const p = planCancel({ ...base, status, today: '2027-03-18', payments: [pay('1', 100_000, '2027-02-01T10:00:00Z')] })
      expect(p.termsApply).toBe(false)
      expect(p.refundPesewas).toBe(100_000)
    }
  })

  it('refunds everything for a full refund (a partner or the weather stopped the day)', () => {
    const p = planCancel({ ...base, why: 'full_refund', today: '2027-03-19', payments: [pay('dep', 50_000, '2027-02-01T10:00:00Z'), pay('bal', 50_000, '2027-03-06T10:00:00Z')] })
    expect(p.termsApply).toBe(false)
    expect(p.keptPesewas).toBe(0)
    expect(p.refundPesewas).toBe(100_000)
    expect(p.perPayment).toHaveLength(2)
  })

  it('refunds nothing on or after the trip day under the terms', () => {
    expect(planCancel({ ...base, today: '2027-03-21', payments: [pay('1', 100_000, '2027-02-01T10:00:00Z')] }).refundPesewas).toBe(0)
  })
})

describe('splitting a refund over payments', () => {
  it('never takes more than a payment still has', () => {
    expect(splitRefund(70_000, [pay('a', 30_000, '2027-01-01T00:00:00Z'), pay('b', 30_000, '2027-01-02T00:00:00Z')]).map(x => x.amountPesewas)).toEqual([30_000, 30_000])
  })
  it('skips payments with nothing left', () => {
    expect(splitRefund(10_000, [pay('a', 0, '2027-01-03T00:00:00Z'), pay('b', 30_000, '2027-01-02T00:00:00Z')]).map(x => x.id)).toEqual(['b'])
  })
  it('with several payers (split payment, #101, D179), each gets back their own part, in proportion', () => {
    const payments = [
      { ...pay('a1', 20_000, '2027-01-01T00:00:00Z'), payerId: 'ama' },
      { ...pay('a2', 20_000, '2027-01-03T00:00:00Z'), payerId: 'ama' },
      { ...pay('k1', 40_000, '2027-01-02T00:00:00Z'), payerId: 'kwame' },
      { ...pay('e1', 20_000, '2027-01-04T00:00:00Z'), payerId: 'esi' }
    ]
    // Half of 100,000 paid goes back: 20,000 to Ama (newest first), 20,000 to Kwame, 10,000 to Esi
    expect(splitRefund(50_000, payments)).toEqual([
      { id: 'a2', reference: 'SNCH-ABCDEF-a2', amountPesewas: 20_000 },
      { id: 'k1', reference: 'SNCH-ABCDEF-k1', amountPesewas: 20_000 },
      { id: 'e1', reference: 'SNCH-ABCDEF-e1', amountPesewas: 10_000 }
    ])
  })
  it('one payer, several payments: unchanged, newest first', () => {
    expect(splitRefund(25_000, [{ ...pay('a', 30_000, '2027-01-01T00:00:00Z'), payerId: 'p1' }, { ...pay('b', 30_000, '2027-01-02T00:00:00Z'), payerId: 'p1' }]).map(x => [x.id, x.amountPesewas])).toEqual([['b', 25_000]])
  })
  it('comes out the same whatever order the payments are read in (#1310)', () => {
    const at = '2027-01-02T00:00:00Z'
    const three = [
      { ...pay('a', 10_000, '2027-01-01T00:00:00Z'), payerId: 'ama' },
      { ...pay('k', 10_000, at), payerId: 'kwame' },
      { ...pay('e', 10_000, at), payerId: 'esi' }
    ]
    const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
    // 100.01 over three equal payers: who paid first is asked for first, and the two odd pesewas go to the first two
    for (const o of orders) expect(splitRefund(10_001, o.map(i => three[i]!)).map(x => [x.id, x.amountPesewas]), o.join()).toEqual([['a', 3_334], ['e', 3_334], ['k', 3_333]])
    // One payer, two payments in the same moment: always the same one is refunded in part
    const two = [pay('x', 5_000, at), pay('y', 5_000, at)]
    for (const list of [two, [...two].reverse()]) expect(splitRefund(7_000, list).map(x => [x.id, x.amountPesewas])).toEqual([['y', 5_000], ['x', 2_000]])
  })
  it('one with no day it was paid counts as the oldest, in either order (#1310)', () => {
    const none = { ...pay('n', 10_000, null as never), payerId: 'nobody' }
    const dated = { ...pay('a', 10_000, '2027-01-01T00:00:00Z'), payerId: 'ama' }
    for (const list of [[none, dated], [dated, none]]) expect(splitRefund(10_001, list).map(x => [x.id, x.amountPesewas])).toEqual([['n', 5_001], ['a', 5_000]])
  })
  it('gives the date in Ghana', () => {
    expect(ghanaToday(new Date('2027-03-01T23:30:00Z'))).toBe('2027-03-01')
  })
})

describe('an offer code shrinks every stop alike for the terms (#275, D100)', () => {
  it('half back at 10 days is half of what was paid, not of the full price', () => {
    // Lines 1000.00, launch code 150.00 off: 850.00 paid in full. At 10 days half is kept: 425.00 back
    const lines = [{ amountPesewas: 100_000, status: 'held', refundTiers: null }]
    const p = planCancel({ ...base, lines, today: '2027-03-10', totalPesewas: 85_000, discountPesewas: 15_000, payments: [pay('1', 85_000, '2027-02-01T10:00:00Z')] })
    expect(p.keptPesewas).toBe(42_500)
    expect(p.refundPesewas).toBe(42_500)
  })
})

describe('planCancel after a weather swap (#590, D261)', () => {
  it('a guest cancellation keeps what a swapped-out stop already kept, and only then refunds', () => {
    const base = { why: 'guest' as const, status: 'paid', tripDate: '2027-03-14', today: '2027-02-01', policy: [{ minDaysBefore: 0, refundPercent: 100 }], lines: [{ amountPesewas: 20_000, status: 'accepted', refundTiers: null }], payments: [{ id: 'p1', reference: 'R-1', paidAt: '2027-01-01', refundable: 52_600 }], totalPesewas: 52_600 }
    expect(planCancel(base)).toMatchObject({ keptPesewas: 0, refundPesewas: 52_600 })
    expect(planCancel({ ...base, keptAlreadyPesewas: 32_600 })).toMatchObject({ keptPesewas: 32_600, refundPesewas: 20_000, perPayment: [{ id: 'p1', amountPesewas: 20_000 }] })
  })
  it('a full refund still gives everything back', () => {
    const r = planCancel({ why: 'full_refund', status: 'paid', tripDate: '2027-03-14', today: '2027-02-01', policy: null, lines: [], payments: [{ id: 'p1', reference: 'R-1', paidAt: null, refundable: 5_000 }], keptAlreadyPesewas: 3_000 })
    expect(r).toMatchObject({ keptPesewas: 0, refundPesewas: 5_000 })
  })
})


describe('an in-stay order when the booking is cancelled (#66, D310)', () => {
  it('keeps its own price: an offer code took nothing off it', () => {
    // GH₵1,000 stay with GH₵100 off, and a GH₵300 dinner; everything is kept on the day
    const keepAll = [{ minDaysBefore: 0, refundPercent: 0 }]
    const half = [{ minDaysBefore: 0, refundPercent: 100 }]
    const p = planCancel({ why: 'guest', status: 'paid', tripDate: '2027-03-15', today: '2027-03-15', policy: keepAll, totalPesewas: 90_000, discountPesewas: 10_000,
      lines: [{ amountPesewas: 100_000, status: 'accepted', refundTiers: null }, { amountPesewas: 30_000, status: 'accepted', refundTiers: half, inStay: true }],
      payments: [{ id: '1', reference: 'r1', paidAt: '2027-03-01', refundable: 90_000 }, { id: '2', reference: 'r2', paidAt: '2027-03-15', refundable: 30_000 }] })
    expect([p.keptPesewas, p.refundPesewas]).toEqual([90_000, 30_000])
  })
  it('on a company\'s credit is in the total, but the money off still never touched it (#723)', () => {
    const keepAll = [{ minDaysBefore: 0, refundPercent: 0 }]
    // The same stay on credit: GH₵900 after the money off, and a GH₵300 dinner on the bill
    const p = planCancel({ why: 'guest', status: 'confirmed', tripDate: '2027-03-15', today: '2027-03-15', policy: keepAll, totalPesewas: 120_000, ordersPesewas: 30_000, discountPesewas: 10_000,
      lines: [{ amountPesewas: 100_000, status: 'accepted', refundTiers: null }, { amountPesewas: 30_000, status: 'accepted', refundTiers: [{ minDaysBefore: 0, refundPercent: 100 }], inStay: true }], payments: [] })
    expect(p.termsKeepPesewas).toBe(90_000)
  })
})
