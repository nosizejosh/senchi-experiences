/** Cancelling a booking on credit (#632, D282): what is charged, what goes back and how, and the invoice for it */
import { describe, expect, it } from 'vitest'
import { chargeDueOn, creditCancelMoney, owedInAll, paybackRefusal, transferRefusal } from '../../../layers/booking/shared/utils/credit'
import { chargeInvoice } from '../../../layers/booking/shared/utils/corporate'
import { planCancel } from '../../../layers/booking/shared/utils/cancel'
import { guestPayAmount, nextUp } from '../../../layers/booking/shared/utils/guestBooking'
import { statusAfterRefund } from '../../../layers/booking/shared/utils/settle'

const money = (termsKeepPesewas: number, paystackPesewas: number, transfersPesewas: number) => creditCancelMoney({ termsKeepPesewas, paystackPesewas, transfersPesewas })

describe('the money of a cancellation on credit', () => {
  it('nothing in: the whole charge is left', () => {
    expect(money(792_000, 0, 0)).toEqual({ chargePesewas: 792_000, refundPesewas: 0, backPesewas: 0, leftPesewas: 792_000 })
  })
  it('some in: it goes towards the charge', () => {
    expect(money(792_000, 100_000, 200_000)).toEqual({ chargePesewas: 792_000, refundPesewas: 0, backPesewas: 0, leftPesewas: 492_000 })
  })
  it('more than the charge: Paystack goes back first, transfers only above the whole charge', () => {
    expect(money(792_000, 584_000, 1_000_000)).toEqual({ chargePesewas: 792_000, refundPesewas: 584_000, backPesewas: 208_000, leftPesewas: 0 })
    expect(money(792_000, 1_000_000, 500_000)).toEqual({ chargePesewas: 792_000, refundPesewas: 708_000, backPesewas: 0, leftPesewas: 0 })
  })
  it('nothing kept: everything goes back', () => {
    expect(money(0, 300_000, 500_000)).toEqual({ chargePesewas: 0, refundPesewas: 300_000, backPesewas: 500_000, leftPesewas: 0 })
  })
  it('never loses or makes a pesewa', () => {
    for (const keep of [0, 1, 333, 792_001]) for (const card of [0, 1, 400_000, 1_584_000]) for (const bank of [0, 7, 792_001, 1_584_000]) {
      const m = money(keep, card, bank)
      expect(card + bank - m.refundPesewas - m.backPesewas + m.leftPesewas).toBe(keep)
      expect(m.refundPesewas).toBeLessThanOrEqual(card)
      expect(m.backPesewas).toBeLessThanOrEqual(bank)
      expect(m.leftPesewas === 0 || (m.refundPesewas === 0 && m.backPesewas === 0)).toBe(true)
    }
  })
  it('the charge is what the terms keep, though nothing was paid', () => {
    const plan = planCancel({ why: 'guest', status: 'confirmed', tripDate: '2027-03-20', today: '2027-03-10', policy: [{ minDaysBefore: 14, refundPercent: 100 }, { minDaysBefore: 7, refundPercent: 50 }], lines: [{ amountPesewas: 1_584_000, status: 'accepted', refundTiers: null }], payments: [], totalPesewas: 1_584_000 })
    expect(plan).toMatchObject({ termsKeepPesewas: 792_000, keptPesewas: 0, refundPesewas: 0 })
    expect(planCancel({ why: 'full_refund', status: 'confirmed', tripDate: '2027-03-20', today: '2027-03-10', policy: null, lines: [{ amountPesewas: 1_584_000, status: 'accepted', refundTiers: null }], payments: [], totalPesewas: 1_584_000 }).termsKeepPesewas).toBe(0)
  })
})

describe('when it is due, and what may be recorded', () => {
  it('the booking\'s own net days after the day it was cancelled', () => {
    expect(chargeDueOn({ onDate: '2027-03-20', nights: 2, creditDueOn: '2027-04-21' }, '2027-03-10')).toBe('2027-04-09')
    expect(chargeDueOn({ onDate: '2027-03-20', nights: null, creditDueOn: '2027-04-03' }, '2027-03-19')).toBe('2027-04-02')
  })
  it('a cancelled booking owes its charge and nothing else', () => {
    expect(owedInAll({ status: 'cancelled', totalPesewas: 1_584_000, cancelChargePesewas: 792_000 })).toBe(792_000)
    expect(owedInAll({ status: 'cancelled', totalPesewas: 1_584_000, cancelChargePesewas: null })).toBe(0)
    expect(owedInAll({ status: 'confirmed', totalPesewas: 1_584_000, cancelChargePesewas: null })).toBe(1_584_000)
  })
  it('a transfer towards the charge; none on one settled by hand', () => {
    const t = { amountPesewas: 100_000, receivedOn: '2027-03-12', reference: 'GCB FT1' }
    const b = { onCredit: true, status: 'cancelled', leftPesewas: 792_000 }
    expect(transferRefusal(t, { ...b, chargePesewas: 792_000 }, '2027-03-12')).toBeNull()
    expect(transferRefusal(t, { ...b, chargePesewas: null }, '2027-03-12')).toMatch(/nothing more is due/)
    expect(transferRefusal(t, { ...b, chargePesewas: 0 }, '2027-03-12')).toMatch(/nothing more is due/)
  })
  it('a payback up to what is owed back, once sent, with the bank\'s reference', () => {
    const t = { amountPesewas: 208_000, sentOn: '2027-03-12', reference: 'GCB OUT 1' }
    const b = { settled: true, backPesewas: 208_000 }
    expect(paybackRefusal(t, b, '2027-03-12')).toBeNull()
    expect(paybackRefusal({ ...t, amountPesewas: 208_001 }, b, '2027-03-12')).toBe('That is more than is to be paid back (GH₵2,080.00).')
    expect(paybackRefusal(t, { ...b, backPesewas: 0 }, '2027-03-12')).toMatch(/no bank transfer to pay back/)
    expect(paybackRefusal(t, { ...b, settled: false }, '2027-03-12')).toMatch(/no bank transfer to pay back/)
    expect(paybackRefusal({ ...t, sentOn: '2027-03-13' }, b, '2027-03-12')).toMatch(/future/)
    expect(paybackRefusal({ ...t, reference: 'x' }, b, '2027-03-12')).toMatch(/reference/)
  })
  it('a booking still holding the charge, or a transfer, is not called refunded when Paystack\'s part went back', () => {
    const m = { paidPesewas: 584_000, netPesewas: 0, refundPendingPesewas: 0 }
    expect(statusAfterRefund('cancelled', m, true)).toBe('cancelled')
    expect(statusAfterRefund('cancelled', m)).toBe('refunded')
  })
})

describe('what the invoice and the booking page say', () => {
  it('one line, each tax in proportion, adding up', () => {
    const i = chargeInvoice({ chargePesewas: 792_000, totalPesewas: 1_584_000, taxes: [{ label: 'VAT', rateBp: 1500, amountPesewas: 206_609 }, { label: 'NHIL', rateBp: 250, amountPesewas: 34_435 }], cancelledOn: '2027-03-19', tripDate: '2027-03-20', daysBefore: 1 })
    expect(i.lines).toHaveLength(1)
    expect(i.taxes.map(t => t.amountPesewas)).toEqual([103_305, 17_218])
    expect(i.netPesewas + 103_305 + 17_218).toBe(792_000)
    expect(i.note).toContain('was cancelled on 2027-03-19, 1 day before it')
  })
  it('the page asks for what is left of the charge, then says it is paid', () => {
    expect(guestPayAmount({ status: 'cancelled', totalPesewas: 1_584_000, depositPesewas: 0, netPesewas: 200_000, cancelCharge: { leftPesewas: 592_000 } })).toBe(592_000)
    const n = nextUp({ status: 'cancelled', today: '2027-03-12', tripDate: '2027-03-20', dueWords: 'Fri 9 Apr', charge: { total: 'GH₵7,920', left: 'GH₵5,920' } })
    expect(n).toEqual({ title: 'Pay the cancellation charge by Fri 9 Apr', line: 'The booking terms keep GH₵7,920; GH₵5,920 is left to pay.', action: 'pay' })
    expect(nextUp({ status: 'cancelled', today: '2027-03-12', tripDate: '2027-03-20', charge: { total: 'GH₵7,920', left: null } }).action).toBe('plan-again')
  })
})
