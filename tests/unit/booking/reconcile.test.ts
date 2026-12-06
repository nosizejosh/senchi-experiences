import { describe, expect, it } from 'vitest'
import { compareDay } from '../../../layers/booking/shared/utils/reconcile'

const tx = (reference: string, amount = 1000, status = 'success', currency = 'GHS') => ({ reference, amount, currency, status })
const ours = (reference: string, amountPesewas = 1000, status = 'success', paidOnDay = true) => ({ reference, amountPesewas, currency: 'GHS', status, paidOnDay })

describe('the daily check with Paystack (#312)', () => {
  it('matches what agrees and leaves console tests aside', () => {
    const r = compareDay([tx('SNCH-7KQ2MD-1'), tx('TEST-MX1QXZ5A-1')], [ours('SNCH-7KQ2MD-1')])
    expect(r).toEqual({ matched: 1, other: 1, findings: [], toSettle: [] })
  })

  it('settles a payment whose notice never came, and says so', () => {
    const r = compareDay([tx('SNCH-7KQ2MD-2')], [ours('SNCH-7KQ2MD-2', 1000, 'initialized', false)])
    expect(r.toSettle).toEqual(['SNCH-7KQ2MD-2'])
    expect(r.findings.map(f => f.kind)).toEqual(['missed_notice'])
  })

  it('flags a different amount, an unknown reference, and money paid here but not there', () => {
    const r = compareDay(
      [tx('SNCH-7KQ2MD-1', 999), tx('SNCH-AAAAAA-1'), tx('SNCH-BBBBBB-P2-1', 1000, 'reversed')],
      [ours('SNCH-7KQ2MD-1'), ours('SNCH-BBBBBB-P2-1')]
    )
    expect(r.findings.map(f => f.kind)).toEqual(['amount_mismatch', 'unknown_reference', 'paid_here_not_there'])
    expect(r.matched).toBe(0)
  })

  it('flags a payment paid here that day that Paystack does not list, but not one from another day', () => {
    const r = compareDay([], [ours('SNCH-7KQ2MD-1'), ours('SNCH-7KQ2MD-2', 1000, 'success', false)])
    expect(r.findings).toHaveLength(1)
    expect(r.findings[0]!.kind).toBe('missing_at_paystack')
  })

  it('a failed or abandoned attempt that was never paid here is fine', () => {
    expect(compareDay([tx('SNCH-7KQ2MD-1', 1000, 'abandoned')], [ours('SNCH-7KQ2MD-1', 1000, 'initialized', false)]).findings).toEqual([])
  })
})
