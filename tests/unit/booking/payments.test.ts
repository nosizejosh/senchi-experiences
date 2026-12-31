import { describe, expect, it } from 'vitest'
import { bookingMoney, nextAttempt, nextCharge, notGivenBack, parseReference, paymentNet, paymentReference, towardTotal } from '../../../layers/booking/shared/utils/payments'

describe('payment references (#104, D31)', () => {
  it('keeps <code>-<attempt> for the organiser and adds P<n> for other payers', () => {
    expect(paymentReference('SNCH-7KQ2MD', 1, 1)).toBe('SNCH-7KQ2MD-1')
    expect(paymentReference('SNCH-7KQ2MD', 3, 2)).toBe('SNCH-7KQ2MD-P3-2')
    expect(() => paymentReference('SNCH-7KQ2MD', 1, 0)).toThrow()
  })

  it('reads its own references back and nothing else', () => {
    expect(parseReference('SNCH-7KQ2MD-1')).toEqual({ code: 'SNCH-7KQ2MD', payer: 1, attempt: 1 })
    expect(parseReference('SNCH-7KQ2MD-P3-2')).toEqual({ code: 'SNCH-7KQ2MD', payer: 3, attempt: 2 })
    expect(parseReference('SNCH-7KQ2MD-P1-2')).toBeNull()
    expect(parseReference('TEST-MX1QXZ5A-1')).toBeNull()
    expect(parseReference('SNCH-7KQ2MD')).toBeNull()
  })
})

describe('money per payment (#104)', () => {
  const pay = (id: string, amount: number, status = 'success', payerId = 'p1') => ({ id, payerId, amountPesewas: amount, status })

  it('nets each payment by its processed refunds and counts pending ones as spoken for', () => {
    const refunds = [{ paymentId: 'a', amountPesewas: 1000, status: 'processed' }, { paymentId: 'a', amountPesewas: 500, status: 'pending' }, { paymentId: 'a', amountPesewas: 200, status: 'failed' }]
    expect(paymentNet(pay('a', 5000), refunds)).toEqual({ paid: 5000, refunded: 1000, pending: 500, net: 4000, refundable: 3500, onItsWay: 500, sentBack: 1000 })
  })

  it('a payment that never succeeded has nothing to refund', () => {
    expect(paymentNet(pay('b', 5000, 'failed'), []).refundable).toBe(0)
  })

  it('sums payments into the booking, per payer as well as in total', () => {
    const m = bookingMoney([pay('a', 30000), pay('b', 70000, 'success', 'p2'), pay('c', 30000, 'abandoned')], [{ paymentId: 'b', amountPesewas: 70000, status: 'processed' }])
    expect(m).toEqual({ paidPesewas: 100000, refundedPesewas: 70000, refundPendingPesewas: 0, netPesewas: 30000 })
  })
})

describe('what to charge next (#104)', () => {
  const b = { totalPesewas: 100000, depositPesewas: 30000, status: 'awaiting_payment' }
  const organiser = { id: 'p1', number: 1, sharePesewas: null }

  it('asks one payer for the deposit, then the balance, then nothing', () => {
    expect(nextCharge(b, organiser, [])).toEqual({ amountPesewas: 30000, purpose: 'deposit' })
    expect(nextCharge(b, organiser, [{ id: 'a', payerId: 'p1', amountPesewas: 30000, status: 'abandoned' }])).toEqual({ amountPesewas: 30000, purpose: 'deposit' })
    expect(nextCharge(b, organiser, [{ id: 'a', payerId: 'p1', amountPesewas: 30000, status: 'success' }])).toEqual({ amountPesewas: 70000, purpose: 'balance' })
    expect(nextCharge(b, organiser, [{ id: 'a', payerId: 'p1', amountPesewas: 30000, status: 'success' }, { id: 'b', payerId: 'p1', amountPesewas: 70000, status: 'success' }])).toBeNull()
  })

  it('asks for the whole total when paying in full (D57)', () => {
    expect(nextCharge({ totalPesewas: 100000, depositPesewas: 100000, status: 'awaiting_payment' }, organiser, [])).toEqual({ amountPesewas: 100000, purpose: 'full' })
  })

  it('asks a payer with a share for what is left of it', () => {
    const p2 = { id: 'p2', number: 2, sharePesewas: 25000 }
    expect(nextCharge(b, p2, [{ id: 'a', payerId: 'p1', amountPesewas: 30000, status: 'success' }])).toEqual({ amountPesewas: 25000, purpose: 'share' })
    expect(nextCharge(b, p2, [{ id: 'b', payerId: 'p2', amountPesewas: 25000, status: 'success' }])).toBeNull()
  })

  it('charges nothing while the booking has no total (quote path)', () => {
    expect(nextCharge({ totalPesewas: null, depositPesewas: null, status: 'requested' }, organiser, [])).toBeNull()
  })

  it('a confirmed booking moved to a dearer day asks for the balance, not a top-up of the larger deposit (#567)', () => {
    // Deposit GH₵120 paid on a GH₵400 day; the move makes it GH₵500 with a GH₵150 deposit
    const moved = { totalPesewas: 50000, depositPesewas: 15000, status: 'confirmed' }
    const paid = [{ id: 'a', payerId: 'p1', amountPesewas: 12000, status: 'success' }]
    expect(nextCharge(moved, organiser, paid)).toEqual({ amountPesewas: 38000, purpose: 'balance' })
    expect(nextCharge({ ...moved, status: 'balance_due' }, organiser, paid)).toEqual({ amountPesewas: 38000, purpose: 'balance' })
    // Not yet confirmed: a card that paid part of the deposit still leaves the rest of the deposit first (D170)
    expect(nextCharge({ ...moved, status: 'awaiting_payment' }, organiser, paid)).toEqual({ amountPesewas: 3000, purpose: 'deposit' })
    expect(nextCharge({ ...moved, status: 'quoted' }, organiser, paid)).toEqual({ amountPesewas: 3000, purpose: 'deposit' })
  })

  it('numbers attempts per payer', () => {
    expect(nextAttempt('p1', [])).toBe(1)
    expect(nextAttempt('p1', [{ payerId: 'p1', attempt: 1 }, { payerId: 'p2', attempt: 4 }, { payerId: 'p1', attempt: 2 }])).toBe(3)
  })
})

describe('checkout details (#36)', () => {
  it('sends the receipt to the payer, or to the contact address tagged with the code', async () => {
    const { receiptEmail } = await import('../../../layers/booking/shared/utils/payments')
    expect(receiptEmail('guest@example.com', 'hello@site.test', 'SNCH-7KQ2MD')).toBe('guest@example.com')
    expect(receiptEmail(null, 'hello@site.test', 'SNCH-7KQ2MD')).toBe('hello+snch-7kq2md@site.test')
    expect(receiptEmail(null, 'hello+old@site.test', 'SNCH-7KQ2MD')).toBe('hello+snch-7kq2md@site.test')
    expect(receiptEmail(null, '', 'SNCH-7KQ2MD')).toBeNull()
  })

  it('comes back only to a path on this site', async () => {
    const { isSafeReturn } = await import('../../../layers/booking/shared/utils/payments')
    expect(isSafeReturn('/booking/SNCH-7KQ2MD?token=a.b-c_d')).toBe(true)
    expect(isSafeReturn('/admin/82brands/system/payments?booking=SNCH-7KQ2MD&token=x')).toBe(true)
    for (const bad of ['//evil.example.com', 'https://evil.example.com', '/\\evil.example.com', 'javascript:alert(1)', '/a b']) expect(isSafeReturn(bad)).toBe(false)
  })
})

describe('a payment held for a person to refund (#651, D268)', () => {
  const held = { id: 'h', payerId: 'p1', amountPesewas: 60000, status: 'success', refundHeldAt: '2026-12-19T20:00:00Z' }
  const kept = { id: 'k', payerId: 'p1', amountPesewas: 100000, status: 'success' }
  it('counts as nothing on the booking and is no source for another refund', () => {
    expect(paymentNet(held, [])).toEqual({ paid: 0, refunded: 0, pending: 0, net: 0, refundable: 0, onItsWay: 0, sentBack: 0 })
    expect(bookingMoney([kept, held], []).netPesewas).toBe(100000)
  })
  it('lowers nothing the guest is asked for', () => {
    expect(nextCharge({ totalPesewas: 200000, depositPesewas: 60000, status: 'balance_due' }, { id: 'p1', number: 1, sharePesewas: null }, [kept, held])).toEqual({ amountPesewas: 100000, purpose: 'balance' })
  })
  it('counts again once its hold comes off (its refund row then takes it)', () => {
    const off = { ...held, refundHeldAt: null }
    expect(paymentNet(off, [{ paymentId: 'h', amountPesewas: 60000, status: 'pending' }]).refundable).toBe(0)
    expect(paymentNet(off, [{ paymentId: 'h', amountPesewas: 60000, status: 'processed' }]).net).toBe(0)
  })
})

describe('a change payment refunded by itself lowers nothing the guest is asked for (#655)', () => {
  const b = { totalPesewas: 200000, depositPesewas: 60000, status: 'balance_due' }
  const organiser = { id: 'p1', number: 1, sharePesewas: null }
  const kept = { id: 'k', payerId: 'p1', amountPesewas: 100000, status: 'success' }
  const change = { id: 'c', payerId: 'p1', amountPesewas: 60000, status: 'success' }
  const refund = (status: string, reason: string, amountPesewas = 60000) => ({ paymentId: 'c', amountPesewas, status, reason })
  it('a late payment refunded in full, processed or on its way, counts as nothing', () => {
    for (const status of ['processed', 'pending']) {
      expect(nextCharge(b, organiser, [kept, change], [refund(status, 'late_payment')])).toEqual({ amountPesewas: 100000, purpose: 'balance' })
    }
  })
  it('a late payment whose refund failed still stands where it was, so the host sees it', () => {
    expect(nextCharge(b, organiser, [kept, change], [refund('failed', 'late_payment')])).toEqual({ amountPesewas: 40000, purpose: 'balance' })
  })
  it('a second payment for what was already paid, refunded as overpaid, counts as nothing too', () => {
    expect(nextCharge(b, organiser, [kept, change], [refund('processed', 'overpaid')])).toEqual({ amountPesewas: 100000, purpose: 'balance' })
  })
  it('only money that never belonged to the booking: any other refund keeps the rule that a refund never reopens a charge', () => {
    expect(nextCharge(b, organiser, [kept, change], [refund('processed', 'admin')])).toEqual({ amountPesewas: 40000, purpose: 'balance' })
    expect(nextCharge(b, organiser, [kept, change], [refund('processed', 'cancelled')])).toEqual({ amountPesewas: 40000, purpose: 'balance' })
  })
  it('only a refund in full: part of a late payment refunded leaves it in', () => {
    expect(nextCharge(b, organiser, [kept, change], [refund('processed', 'late_payment', 20000)])).toEqual({ amountPesewas: 40000, purpose: 'balance' })
  })
  it('a payer\'s share ignores it the same way', () => {
    const share = { id: 'p2', number: 2, sharePesewas: 50000 }
    const mine = { id: 'c', payerId: 'p2', amountPesewas: 50000, status: 'success' }
    expect(nextCharge(b, share, [mine], [refund('processed', 'late_payment', 50000)])).toEqual({ amountPesewas: 50000, purpose: 'share' })
  })
})

describe('in-stay orders and the trip\'s balance (#66, D310)', () => {
  const payer = { id: 'p1', number: 1, sharePesewas: null }
  const trip = { id: 'a', payerId: 'p1', amountPesewas: 50_000, status: 'success' }
  const order = { id: 'o', payerId: 'p1', amountPesewas: 30_000, status: 'success', stayOrderId: 'x' }
  it('an order\'s payment never pays what the trip still owes', () => {
    // GH₵1,000 trip with half paid, and a GH₵300 dinner ordered in the flat
    expect(nextCharge({ totalPesewas: 130_000, inStayPesewas: 30_000, depositPesewas: 50_000, status: 'confirmed' }, payer, [trip, order])).toEqual({ amountPesewas: 50_000, purpose: 'balance' })
  })
  it('nor does a dinner still owed back make the trip look paid', () => {
    expect(nextCharge({ totalPesewas: 100_000, inStayPesewas: 0, depositPesewas: 50_000, status: 'confirmed' }, payer, [trip, order])).toEqual({ amountPesewas: 50_000, purpose: 'balance' })
  })
  it('what counts toward the total is the trip\'s money and the orders on it, never one that came off (#793)', () => {
    expect(towardTotal({ inStayPesewas: 30_000 }, [trip, order], [])).toEqual({ paidPesewas: 80_000, netPesewas: 80_000 })
    // Came off, its refund not sent, on its way, or back: the same
    for (const refunds of [[], [{ paymentId: 'o', amountPesewas: 30_000, status: 'pending' }], [{ paymentId: 'o', amountPesewas: 30_000, status: 'processed' }]]) expect(towardTotal({ inStayPesewas: 0 }, [trip, order], refunds)).toEqual({ paidPesewas: 50_000, netPesewas: 50_000 })
    expect(towardTotal({ inStayPesewas: 0 }, [trip], [{ paymentId: 'a', amountPesewas: 5_000, status: 'processed' }])).toEqual({ paidPesewas: 50_000, netPesewas: 45_000 })
  })
})

describe('a second payment after a goodwill (#997)', () => {
  const p = (id: string, amountPesewas: number) => ({ id, payerId: 'p1', amountPesewas, status: 'success' })
  it('one given back whole counts no more; one given back in part, or whose refund failed, still does', () => {
    const payments = [p('a', 100), p('b', 100), p('c', 100)]
    const refunds = [{ paymentId: 'a', amountPesewas: 100, status: 'processed' }, { paymentId: 'b', amountPesewas: 40, status: 'pending' }, { paymentId: 'c', amountPesewas: 100, status: 'failed' }]
    expect(notGivenBack(payments, refunds).map(x => x.id)).toEqual(['b', 'c'])
  })
})
