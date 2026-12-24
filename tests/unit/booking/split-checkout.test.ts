import { afterEach, describe, expect, it, vi } from 'vitest'
import { bySubaccount, fitShares, momoNumber, payoutHint, splittable, takeCredits, type SplitLine } from '../../../layers/booking/shared/utils/splitCheckout'
import { statementCsv, statementLines, type Statement } from '../../../layers/booking/shared/utils/payouts'
import { initializeCheckout, splitSharesOf } from '../../../layers/payments/server/utils/paystack'

// #67, D290: partners' shares at checkout
const TODAY = '2027-03-01'
const line = (o: Partial<SplitLine> = {}): SplitLine => ({ id: 'l1', partnerId: 'p1', hostId: 'h1', status: 'held', onDate: '2027-03-05', units: 2, unitNetPesewas: 20_000, partnerTerms: null, swapped: false, alreadySplit: false, ...o })
const ids = (ls: SplitLine[]) => splittable(ls, TODAY).map(l => l.id)

describe('splittable', () => {
  it('takes a stop only from the day its partner keeps everything (D9: under 7 days)', () => {
    expect(ids([line({ onDate: '2027-03-07' })])).toEqual(['l1'])
    expect(ids([line({ onDate: '2027-03-08' })])).toEqual([])
    expect(ids([line({ onDate: '2027-03-20' })])).toEqual([])
  })
  it('follows the stop\'s own terms, not the scale', () => {
    expect(ids([line({ onDate: '2027-03-31', partnerTerms: [{ minDaysBefore: 0, partnerKeepsPercent: 100 }] })])).toEqual(['l1'])
    expect(ids([line({ partnerTerms: [{ minDaysBefore: 0, partnerKeepsPercent: 80 }] })])).toEqual([])
  })
  it('sends none while any stop of the booking still waits for an answer or a price', () => {
    expect(ids([line(), line({ id: 'l2', status: 'requested' })])).toEqual([])
    expect(ids([line(), line({ id: 'l2', status: 'to_price' })])).toEqual([])
    expect(ids([line(), line({ id: 'l2', status: 'cancelled' })])).toEqual(['l1'])
  })
  it('leaves out the host\'s own stops, a stop with no rate, one swapped out, one already sent and a day gone by', () => {
    expect(ids([line({ partnerId: null })])).toEqual([])
    expect(ids([line({ partnerId: 'h1' })])).toEqual([])
    expect(ids([line({ unitNetPesewas: null })])).toEqual([])
    expect(ids([line({ swapped: true })])).toEqual([])
    expect(ids([line({ alreadySplit: true })])).toEqual([])
    expect(ids([line({ onDate: '2027-02-28' })])).toEqual([])
  })
})

describe('fitShares', () => {
  const s = (lineId: string, amountPesewas: number) => ({ lineId, partnerId: 'p', subaccount: 'ACCT_1', amountPesewas })
  it('sends shares in order until the payment less Paystack\'s fee runs out, the last one in part', () => {
    // 100.00 less 1.95% leaves 98.05
    expect(fitShares([s('a', 9805)], 10_000, 0.0195).map(x => x.lineId)).toEqual(['a'])
    expect(fitShares([s('a', 9806)], 10_000, 0.0195)).toEqual([s('a', 9805)])
    expect(fitShares([s('a', 6000), s('b', 5000), s('c', 3000)], 10_000, 0.0195)).toEqual([s('a', 6000), s('b', 3805)])
  })
  it('never sends nothing or less', () => expect(fitShares([s('a', 0)], 10_000, 0)).toEqual([]))
})

it('asks Paystack for one share per subaccount', () => {
  expect(bySubaccount([{ subaccount: 'A', amountPesewas: 100 }, { subaccount: 'B', amountPesewas: 50 }, { subaccount: 'A', amountPesewas: 25 }])).toEqual([{ subaccount: 'A', share: 125 }, { subaccount: 'B', share: 50 }])
})

it('takes credits in order, and only what a payout has left', () => {
  expect(takeCredits(500, [{ id: 'a', remaining: 300 }, { id: 'b', remaining: 0 }, { id: 'c', remaining: 400 }])).toEqual([{ id: 'a', amountPesewas: 300 }, { id: 'c', amountPesewas: 200 }])
  expect(takeCredits(0, [{ id: 'a', remaining: 300 }])).toEqual([])
})

describe('the account', () => {
  it('reads Ghana mobile numbers however they are typed, and nothing else', () => {
    for (const n of ['024 123 4567', '+233 24 123 4567', '233241234567', '024-123-4567']) expect(momoNumber(n)).toBe('0241234567')
    for (const n of ['0302123456', '24123456', '+447911123456', '02412345678', 'abc']) expect(momoNumber(n)).toBeNull()
  })
  it('is shown by its network and last three digits', () => expect(payoutHint('MTN', '0241234567')).toBe('MTN ••• 567'))
})

describe('Paystack', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('is asked for a flat split with its fee on the main account, never more than the payment', async () => {
    const fetch = vi.fn(async () => ({ status: true, message: '', data: { authorization_url: 'u', access_code: 'a', reference: 'R-1' } }))
    vi.stubGlobal('$fetch', fetch)
    const ask = (split?: { subaccount: string, share: number }[]) => initializeCheckout({ amountPesewas: 1000, email: 'a@b.c', reference: 'R-1', bookingCode: 'R', split }, 'sk_test_x')
    await ask([{ subaccount: 'ACCT_1', share: 700 }])
    expect((fetch.mock.calls[0] as unknown as [string, { body: Record<string, unknown> }])[1].body.split).toEqual({ name: 'R-1', type: 'flat', currency: 'GHS', bearer_type: 'account', subaccounts: [{ subaccount: 'ACCT_1', share: 700 }] })
    await ask([])
    expect((fetch.mock.calls[1] as unknown as [string, { body: Record<string, unknown> }])[1].body).not.toHaveProperty('split')
    await expect(ask([{ subaccount: 'ACCT_1', share: 1001 }])).rejects.toThrow('within the amount')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('is read back only from a complete record', () => {
    expect(splitSharesOf({ shares: { subaccounts: [{ subaccount_code: 'A', amount: '700' }] } })).toEqual([{ subaccount: 'A', amountPesewas: 700 }])
    for (const bad of [null, undefined, {}, { shares: {} }, { shares: { subaccounts: [] } }, { shares: { subaccounts: [{ amount: 700 }] } }, { shares: { subaccounts: [{ subaccount_code: 'A' }] } }]) expect(splitSharesOf(bad)).toBeNull()
  })
})

it('says on the statement what came at checkout and what is left', () => {
  const st: Statement = { host: 'H', partner: 'P', from: '2027-03-01', to: '2027-03-31', rows: [], totals: { owedPesewas: 0, paidPesewas: 0, stillOwedPesewas: 0 }, payouts: [{ code: 'PO-1', duePesewas: 40_000, whtRateBp: 0, withheldPesewas: 0, splitPesewas: 25_000, sentPesewas: 15_000, status: 'owed' }] }
  expect(statementCsv(st)).toContain('payout PO-1,paid at checkout,,due 400.00,,,,\'-250.00,,owed,,,sent 150.00')
  const pdf = statementLines(st).join('\n')
  expect(pdf).toMatch(/PO-1: at checkout\s+250\.00/)
  expect(pdf).toMatch(/left to send\s+150\.00/)
})
