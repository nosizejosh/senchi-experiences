import { describe, expect, it } from 'vitest'
import { isOwnRefundReference, matchRefund, type RefundOnPayment } from '../../../layers/booking/shared/utils/refundNotice'
import { noticeData } from '../../../layers/booking/shared/utils/settle'

/** The sample in Paystack's docs (https://paystack.com/docs/payments/refunds/, read 25 Dec 2026), its customer included */
const DOCUMENTED = {
  status: 'pending', transaction_reference: 'SNCH-7KQ2MD-1', refund_reference: null, amount: '10000', currency: 'GHS', processor: 'instant-transfer',
  customer: { first_name: 'Ama', last_name: 'Mensah', email: 'ama@example.com' }, integration: 412829, domain: 'live'
}
const OURS = '019b5a6e-1c2d-7e3f-8a4b-5c6d7e8f9a0b'

describe('a refund notice as Paystack documents it (#777, D341)', () => {
  it('has no id, and its text amount is read as pesewas', () => {
    const n = noticeData('refund.processed', DOCUMENTED)
    expect(n.data.amount).toBe(10000)
    expect(n.reference).toBe('SNCH-7KQ2MD-1')
    expect(n.data.id).toBe('')
    expect(JSON.stringify(n)).not.toMatch(/Ama|Mensah|ama@/)
  })
  it('has a key only when something in it is this refund\'s own', () => {
    expect(noticeData('refund.processed', DOCUMENTED).key).toBeNull()
    expect(noticeData('refund.processed', { ...DOCUMENTED, refund_reference: OURS }).key).toBe(`refund.processed:ref:${OURS}`)
    expect(noticeData('refund.processed', { ...DOCUMENTED, id: 7, refund_reference: OURS }).key).toBe('refund.processed:7')
  })
  it('never reads words, parts or signs as an amount', () => {
    for (const amount of ['', '100.00', '-5', 'GHS 100', '1e3', ' 100', null, undefined, {}]) expect(noticeData('refund.processed', { ...DOCUMENTED, amount }).data.amount, String(amount)).toBeNull()
  })
  it('knows our own reference from Paystack\'s', () => {
    expect(isOwnRefundReference(OURS)).toBe(true)
    for (const s of [null, undefined, '', 'TRF_x1', 'SNCH-7KQ2MD-1']) expect(isOwnRefundReference(s)).toBe(false)
  })
})

describe('which refund it is about', () => {
  const row = (id: string, status: string, amountPesewas = 1000, paystackRefundId: number | null = 1): RefundOnPayment => ({ id, status, amountPesewas, paystackRefundId })
  const paid = { status: 'processed' as const, paystackRefundId: null, amountPesewas: 1000 }
  const failed = { ...paid, status: 'failed' as const }

  it('the one of that amount still on its way, the oldest first', () => {
    expect(matchRefund(paid, [row('a', 'pending', 2000), row('b', 'pending'), row('c', 'pending')])).toEqual({ kind: 'settle', refundId: 'b' })
    expect(matchRefund(failed, [row('b', 'pending')])).toEqual({ kind: 'settle', refundId: 'b' })
  })
  it('a try after one that failed is settled by its own news', () => {
    expect(matchRefund(paid, [row('a', 'failed'), row('b', 'pending')])).toEqual({ kind: 'settle', refundId: 'b' })
    // Refused outright, so Paystack never sent news of it
    expect(matchRefund(failed, [row('a', 'failed', 1000, null), row('b', 'pending')])).toEqual({ kind: 'settle', refundId: 'b' })
  })
  it('never settles a second one on what may be the first one\'s news again', () => {
    expect(matchRefund(paid, [row('a', 'processed'), row('b', 'pending')])).toEqual({ kind: 'unsure', refundId: 'b', why: 'repeat' })
    expect(matchRefund(failed, [row('a', 'failed'), row('b', 'pending')])).toEqual({ kind: 'unsure', refundId: 'b', why: 'repeat' })
    expect(matchRefund(paid, [row('a', 'processed')])).toEqual({ kind: 'done' })
  })
  it('one Paystack never answered (D318): paid back closes it, failed is for a person', () => {
    expect(matchRefund(paid, [row('a', 'pending', 1000, null)])).toEqual({ kind: 'settle', refundId: 'a' })
    expect(matchRefund(paid, [row('a', 'pending', 1000, null), row('b', 'pending')])).toEqual({ kind: 'settle', refundId: 'b' })
    expect(matchRefund(failed, [row('a', 'pending', 1000, null)])).toEqual({ kind: 'unsure', refundId: 'a', why: 'unanswered' })
    // …even beside one it took: which of the two failed can't be told
    expect(matchRefund(failed, [row('a', 'pending', 1000, null), row('b', 'pending')])).toEqual({ kind: 'unsure', refundId: 'a', why: 'unanswered' })
  })
  it('an id we don\'t know is never a refund with another id', () => {
    expect(matchRefund({ ...paid, paystackRefundId: 9 }, [row('a', 'pending')])).toEqual({ kind: 'none' })
    expect(matchRefund({ ...paid, paystackRefundId: 9 }, [row('a', 'pending', 1000, null)])).toEqual({ kind: 'settle', refundId: 'a' })
  })
  it('another amount than the one on its way is said, not dropped; nothing of ours is nothing', () => {
    expect(matchRefund({ ...paid, amountPesewas: 1500 }, [row('a', 'pending')])).toEqual({ kind: 'unsure', refundId: 'a', why: 'amount' })
    expect(matchRefund({ ...paid, amountPesewas: null }, [row('a', 'pending')])).toEqual({ kind: 'unsure', refundId: 'a', why: 'amount' })
    expect(matchRefund(paid, [])).toEqual({ kind: 'none' })
  })
})
